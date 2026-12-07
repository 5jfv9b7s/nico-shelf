import { normalizeLegacyOptions } from '../compat/v027.js';
import { captureSnapshot } from '../history/snapshot.js';
import { prepareDataset } from '../core/fingerprint.js';
import { eligibleRows } from '../data.js';
import { buildDataset } from '../datasets/builder.js';
import { targetRecords, fitTreeFeatures, transformTreeFeatures } from '../classification-data.js';
import { fitDecisionTree, predictDecisionTree } from '../decision-tree.js';
import {
  fitLogistic,
  logisticProbability,
  fitLogisticScaling,
  scaleLogisticValues,
} from '../logistic-regression.js';
import { fitSvm, svmDecision } from '../svm.js';
import {
  fitRandomForest,
  predictRandomForest,
  forestSettings,
  FOREST_SEED,
} from '../random-forest.js';
import { requireRunIdentity, validateEnvelope } from '../core/contracts.js';
import { comparisonPlan } from './splits.js';
import { COMPARISON_ID, COMPARISON_MODELS, validateComparisonConfig } from './config.js';
import { scoreComparisonModel } from './metrics.js';
import { fitPcaTransform, transformPcaValues } from '../pipeline/pca-transform.js';

function trainPredict(id, training, testing, options, budget, fold, pcaComponents = 0) {
  const fitted = fitTreeFeatures(training, options),
    raw = transformTreeFeatures(training, fitted),
    test = transformTreeFeatures(testing, fitted),
    labels = training.map((r) => r.target);
  let values = raw.values,
    testValues = test.values,
    scaling = null,
    model,
    output,
    converged = true,
    params;
  let transformedFeatures = fitted.features,
    pca = null;
  if (pcaComponents) {
    const fit = fitPcaTransform(values, pcaComponents);
    pca = fit.model;
    values = fit.values;
    testValues = transformPcaValues(testValues, pca);
    transformedFeatures = Array.from({ length: pcaComponents }, (_, i) => ({
      key: 'pipeline.pc' + (i + 1),
      label: '第' + (i + 1) + '主成分',
      type: 'numeric',
    }));
  }
  if (id === 'logistic' || id.startsWith('svm-')) {
    scaling = fitLogisticScaling(values, transformedFeatures, options.logCounts);
    testValues = scaleLogisticValues(testValues, transformedFeatures, scaling, options.logCounts);
    values = scaleLogisticValues(values, transformedFeatures, scaling, options.logCounts);
  }
  if (id === 'logistic') {
    params = {
      lambda: Number(options.logisticLambda),
      maxIterations: Number(options.logisticIterations),
    };
    model = fitLogistic(values, labels, params, budget);
    converged = model.converged;
    output = testValues.map((v) => logisticProbability(model, v));
  } else if (id.startsWith('svm-')) {
    params = {
      C: Number(options.svmC),
      gamma: options.svmGamma,
      kernel: id === 'svm-rbf' ? 'rbf' : 'linear',
      maxIterations: Number(options.svmIterations),
    };
    model = fitSvm(values, labels, params, budget);
    converged = model.converged;
    output = testValues.map((v) => svmDecision(model, v, budget));
    params = { ...params, fittedGamma: model.gamma };
  } else if (id === 'tree') {
    params = {
      depth: Number(options.treeDepth),
      leaf: Number(options.treeMinLeaf),
      alpha: Number(options.treeAlpha),
      criterion: options.treeCriterion,
    };
    if (
      !Number.isInteger(params.depth) ||
      params.depth < 1 ||
      params.depth > 8 ||
      !Number.isInteger(params.leaf) ||
      params.leaf < 1 ||
      params.leaf > 1000 ||
      !Number.isFinite(params.alpha) ||
      params.alpha < 0 ||
      params.alpha > 1 ||
      !['gini', 'entropy'].includes(params.criterion)
    )
      throw Error('決定木の深さ・葉件数・枝刈りを確認してください');
    model = fitDecisionTree(values, labels, params, budget);
    output = testValues.map((v) => predictDecisionTree(model, v).score);
  } else {
    params = {
      ...forestSettings({ ...options, forestImportance: false }),
      seed: FOREST_SEED + fold,
    };
    model = fitRandomForest(values, labels, params, budget);
    output = testValues.map((v) => predictRandomForest(model, v, budget).score);
  }
  if (output.length !== testing.length || output.some((s) => !Number.isFinite(s)))
    throw Error('全モデル共通の評価曲へ予測を返せませんでした');
  return {
    output,
    converged,
    params,
    audit: {
      features: fitted.features,
      blocked: fitted.blocked,
      dropped: fitted.dropped,
      omittedCategories: fitted.omitted,
      imputedTraining: raw.imputed,
      imputedTesting: test.imputed,
      scaling,
      ...(pca ? { pca, outputFeatures: transformedFeatures } : {}),
    },
  };
}
export async function runComparison(rows, input, context) {
  requireRunIdentity(context.runId, context.ownerGeneration);
  const started = performance.now(),
    config = validateComparisonConfig(input.comparison);
  const options = normalizeLegacyOptions({ ...input.options, method: 'logistic' }),
    prepared = prepareDataset(rows);
  const snapshot = await captureSnapshot(
    prepared.rows,
    { ...options, snapshotRegistrationTimes: config.evaluation === 'time' },
    input.definition,
  );
  if (context.datasetHash && context.datasetHash !== snapshot.hash)
    throw Error('保存した入力と内容が一致しません');
  const dataset = input.definition ? buildDataset(snapshot.rows, options, input.definition) : null;
  const source = dataset
    ? { rows: dataset.rows, total: rows.length, excluded: dataset.excluded }
    : eligibleRows(snapshot.rows, options);
  const target = targetRecords(source.rows, options),
    records = target.records.sort((a, b) => a.row.id.localeCompare(b.row.id));
  const cap = config.models.some((id) => id.startsWith('svm-')) ? 2000 : 3000;
  if (records.length < 10 || records.length > cap)
    throw Error(
      '比較対象は分類が分かる10〜' + cap + '曲にしてください。モデルごとに曲を間引くことはしません',
    );
  const plan = comparisonPlan(records, config),
    byId = new Map(records.map((r) => [r.row.id, r]));
  const baseOptions = dataset?.options || options,
    models = [],
    baselinePredictions = [];
  for (const split of plan.splits) {
    const train = split.trainIds.map((id) => byId.get(id)),
      score = train.filter((r) => r.target).length / train.length;
    for (const id of split.testIds) {
      const r = byId.get(id);
      baselinePredictions.push({
        id,
        title: r.row.title || id,
        actual: r.target,
        score,
        fold: split.fold,
      });
    }
  }
  const baseline = scoreComparisonModel(
    {
      id: 'baseline',
      label: '学習側の多数派',
      status: 'succeeded',
      scoreKind: 'training-prevalence',
      predictions: baselinePredictions.sort((a, b) => a.id.localeCompare(b.id)),
      foldResults: plan.splits.map((s) => ({
        fold: s.fold,
        trainN: s.trainIds.length,
        testN: s.testIds.length,
      })),
      warnings: [],
    },
    { value: 0.5, tie: 'negative' },
  );
  let finished = 0,
    remainingWork = context.workLimit ?? Infinity;
  for (const id of config.models) {
    const start = performance.now(),
      budget = {
        work: 0,
        scans: 0,
        limit: Math.max(0, Math.min(remainingWork, id === 'tree' ? 20000000 : 60000000)),
      },
      predictions = [],
      foldResults = [],
      warnings = [];
    let status = 'succeeded',
      error = '';
    try {
      for (const split of plan.splits) {
        context.reportProgress?.({
          phase: 'comparison',
          model: id,
          fold: split.fold,
          completedUnits: finished,
          totalUnits: config.models.length * plan.splits.length,
        });
        const train = split.trainIds.map((x) => byId.get(x)),
          test = split.testIds.map((x) => byId.get(x));
        const fitted = trainPredict(
          id,
          train,
          test,
          baseOptions,
          budget,
          split.fold,
          config.pcaComponents || 0,
        );
        if (!fitted.converged) {
          status = 'partial';
          warnings.push('分割' + split.fold + 'が未収束です。途中のモデルで評価しています');
        }
        predictions.push(
          ...test.map((r, i) => ({
            id: r.row.id,
            title: r.row.title || r.row.id,
            actual: r.target,
            score: fitted.output[i],
            fold: split.fold,
          })),
        );
        foldResults.push({
          fold: split.fold,
          trainN: train.length,
          testN: test.length,
          converged: fitted.converged,
          params: fitted.params,
          preprocessing: fitted.audit,
        });
        finished++;
      }
      if (
        predictions.length !== plan.evaluationIds.length ||
        new Set(predictions.map((p) => p.id)).size !== plan.evaluationIds.length ||
        predictions.some((p) => !plan.evaluationIds.includes(p.id))
      )
        throw Error('モデルの評価対象が共通分割と一致しません');
    } catch (e) {
      status = 'failed';
      error = e instanceof Error ? e.message : 'モデルの計算を完了できませんでした';
      predictions.length = 0;
      foldResults.length = 0;
      warnings.push('このモデルは共通の全評価曲を完了していないため比較値を表示しません');
    }
    remainingWork -= budget.work + budget.scans;
    models.push(
      scoreComparisonModel(
        {
          id,
          label: COMPARISON_MODELS[id].label,
          scoreKind: COMPARISON_MODELS[id].scoreKind,
          status,
          error,
          predictions: predictions.sort((a, b) => a.id.localeCompare(b.id)),
          foldResults,
          warnings,
          elapsedMs: Math.max(0, performance.now() - start),
          work: budget.work,
          scans: budget.scans,
        },
        config.thresholds[id],
      ),
    );
  }
  const warnings = [];
  if (plan.reduced)
    warnings.push(
      '少数側の曲数に合わせ、全モデル共通で' + plan.splits.length + '分割に減らしました',
    );
  if (records.length < 100) warnings.push('100曲未満のため、評価値は分割に左右されやすい目安です');
  if (config.evaluation === 'time')
    warnings.push(
      '登録日時が不明な' +
        plan.excludedMissingTime.length +
        '曲は評価計画から除外しました。同じ登録日時は分けません。現在取得の反応数を使うため、過去時点の予測精度を保証しません',
    );
  if (models.some((m) => m.status !== 'succeeded'))
    warnings.push('未完了・未収束のモデルがあります。勝者を断定できません');
  warnings.push(
    '同じ評価曲で閾値や設定を選んだ結果は探索用です。最終評価には別の評価データまたは入れ子の交差検証が必要です',
  );
  const effective = { ...baseOptions, method: 'comparison', comparison: config };
  const result = {
    schemaVersion: 1,
    method: 'comparison',
    n: plan.evaluationIds.length,
    partial: models.some((m) => m.status !== 'succeeded'),
    comparisonComplete: models.every((m) => m.status === 'succeeded'),
    plan,
    models,
    baseline,
    target: {
      label: target.label,
      kind: target.kind,
      playlistId: target.playlistId,
      missingTarget: target.missingTarget,
    },
    labels: records.map((r) => ({ id: r.row.id, actual: r.target })),
    scope: { total: rows.length, available: records.length, excluded: source.excluded },
    options: effective,
    warnings,
  };
  const envelope = {
    schemaVersion: 1,
    methodId: COMPARISON_ID,
    methodVersion: 1,
    legacyMethodId: 'comparison',
    runId: context.runId,
    ownerGeneration: context.ownerGeneration,
    datasetHash: snapshot.hash,
    status: result.partial ? 'partial' : 'succeeded',
    effectiveParams: effective,
    configuration: {
      schemaVersion: 1,
      options,
      definition: dataset?.definition || null,
      comparison: config,
    },
    seedPolicy: 'fixed-ID-stratified-and-legacy-model-seeds',
    counts: {
      input: rows.length,
      eligible: records.length,
      used: result.n,
      missing: target.missingTarget,
      excluded: source.excluded,
    },
    warnings,
    metrics: {},
    timings: { elapsedMs: Math.max(0, performance.now() - started) },
    artifacts: [
      { type: 'dataset-snapshot', schemaVersion: 1, data: snapshot },
      { type: 'legacy-result', schemaVersion: 1, data: result },
      {
        type: 'comparison-result',
        schemaVersion: 1,
        data: result,
        provenance: {
          runId: context.runId,
          datasetHash: snapshot.hash,
          evaluation: config.evaluation,
        },
      },
    ],
  };
  validateEnvelope(envelope);
  return envelope;
}
