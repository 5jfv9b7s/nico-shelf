import { targetRecords, fitTreeFeatures, transformTreeFeatures } from './classification-data.js';
import { binaryMetrics, stratifiedFolds } from './classification-evaluation.js';
import { fitLogisticScaling, scaleLogisticValues } from './logistic-regression.js';
import { fitSvm, svmDecision, SVM_WORK_LIMIT } from './svm.js';

export function svmAnalysis(rows, options) {
  const target = targetRecords(rows, options),
    records = target.records;
  if (records.length < 10 || records.length > 2000)
    throw new Error(
      'SVMは分類対象が分かる10〜2000曲で分析してください。対象マイリストや歌唱者で範囲を絞れます',
    );
  records.sort((a, b) => String(a.row.id).localeCompare(String(b.row.id)));
  const { folds, k, reduced } = stratifiedFolds(records, options.treeFolds);
  const budget = { work: 0, limit: SVM_WORK_LIMIT };
  function train(training, testing) {
    const fitted = fitTreeFeatures(training, options);
    const raw = transformTreeFeatures(training, fitted);
    const scaling = fitLogisticScaling(raw.values, fitted.features, options.logCounts);
    const values = scaleLogisticValues(raw.values, fitted.features, scaling, options.logCounts);
    const model = fitSvm(
      values,
      training.map((r) => r.target),
      {
        C: Number(options.svmC),
        kernel: options.svmKernel,
        gamma: options.svmGamma,
        maxIterations: Number(options.svmIterations),
      },
      budget,
    );
    const testValues = scaleLogisticValues(
      transformTreeFeatures(testing, fitted).values,
      fitted.features,
      scaling,
      options.logCounts,
    );
    return {
      model,
      fitted,
      scaling,
      values,
      imputed: raw.imputed,
      scores: testValues.map((v) => svmDecision(model, v, budget)),
    };
  }
  const predictions = [],
    foldResults = [];
  for (let fold = 0; fold < k; fold++) {
    const testing = folds[fold],
      training = folds.filter((_, i) => i !== fold).flat();
    const trained = train(training, testing);
    const baseline = training.filter((r) => r.target).length > training.length / 2 ? 1 : 0;
    const output = testing.map((r, i) => ({
      id: r.row.id,
      title: r.row.title || r.row.id,
      actual: r.target,
      score: trained.scores[i],
      predicted: trained.scores[i] >= 0 ? 1 : 0,
      baseline,
      fold: fold + 1,
    }));
    predictions.push(...output);
    foldResults.push({
      fold: fold + 1,
      trainN: training.length,
      testN: testing.length,
      features: trained.fitted.features.length,
      support: trained.model.support.length,
      updates: trained.model.iterations,
      converged: trained.model.converged,
      gamma: trained.model.gamma,
      kktGap: trained.model.kktGap,
      metrics: binaryMetrics(
        output.map((p) => p.actual),
        output.map((p) => p.predicted),
      ),
    });
  }
  predictions.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const full = train(records, []),
    positive = records.filter((r) => r.target).length;
  const actual = predictions.map((p) => p.actual);
  const support = full.model.support.map((s) => {
    const r = records[s.index],
      score = svmDecision(full.model, full.values[s.index], budget);
    return {
      id: r.row.id,
      title: r.row.title || r.row.id,
      actual: r.target,
      alpha: s.alpha,
      values: [...s.values],
      score,
      margin: (r.target ? 1 : -1) * score,
    };
  });
  const coefficients =
    full.model.weights?.map((weight, i) => ({
      label: full.scaling[i].label,
      type: full.fitted.features[i].type,
      coefficient: weight,
      comparison:
        full.fitted.features[i].type === 'category' ? weight / full.scaling[i].scale : weight,
    })) || [];
  const warnings = [];
  if (reduced) warnings.push('少数側の件数に合わせ、交差検証を' + k + '分割に減らしました。');
  if (records.length < 100)
    warnings.push('対象が100曲未満で、評価値は分割に左右されやすい目安です。');
  if (Math.min(positive, records.length - positive) / records.length < 0.1)
    warnings.push(
      '対象・対象外の件数に偏りがあります。多数派の基準・バランス正解率・再現率も確認してください。',
    );
  if (!full.model.converged)
    warnings.push(
      '全曲の説明用SVMが未収束です。サポートベクトルや係数は途中の値です。C・項目・更新回数を見直してください。',
    );
  const unfinished = foldResults.filter((f) => !f.converged).length;
  if (unfinished)
    warnings.push('交差検証の' + unfinished + '分割が未収束で、途中のモデルによる評価です。');
  if (!full.fitted.features.length)
    warnings.push('有効な説明項目がなく、切片だけのモデルになりました。');
  const near = [...predictions]
    .sort(
      (a, b) => Math.abs(a.score) - Math.abs(b.score) || String(a.id).localeCompare(String(b.id)),
    )
    .slice(0, 20);
  return {
    method: 'svm',
    n: records.length,
    missing: target.missingTarget,
    target: { ...target, records: undefined },
    positive,
    negative: records.length - positive,
    folds: k,
    foldResults,
    predictions,
    metrics: binaryMetrics(
      actual,
      predictions.map((p) => p.predicted),
    ),
    baseline: binaryMetrics(
      actual,
      predictions.map((p) => p.baseline),
    ),
    support,
    coefficients,
    near,
    model: {
      kernel: full.model.kernel,
      C: full.model.C,
      gamma: full.model.gamma,
      intercept: full.model.intercept,
      converged: full.model.converged,
      updates: full.model.iterations,
      kktGap: full.model.kktGap,
      primal: full.model.primal,
      dual: full.model.dual,
      dualityGap: full.model.dualityGap,
      equalityResidual: full.model.equalityResidual,
    },
    features: full.fitted.features.map((f, i) => ({
      ...f,
      label: full.scaling[i].label,
      mean: full.scaling[i].mean,
      scale: full.scaling[i].scale,
    })),
    blocked: full.fitted.blocked,
    dropped: full.fitted.dropped,
    imputed: full.imputed,
    groups: [
      { label: '予測：対象', ids: predictions.filter((p) => p.predicted).map((p) => p.id) },
      { label: '予測：対象外', ids: predictions.filter((p) => !p.predicted).map((p) => p.id) },
      {
        label: '誤分類',
        ids: predictions.filter((p) => p.actual !== p.predicted).map((p) => p.id),
      },
      { label: '境界に近い20曲', ids: near.map((p) => p.id) },
    ],
    warnings,
    work: budget.work,
  };
}
