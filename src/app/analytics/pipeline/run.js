import { dbscanAnalysis } from '../discovery/dbscan.js';
import { mcaAnalysis } from '../discovery/mca.js';
import { profileAnalysis, rediscoverAnalysis, timelineAnalysis } from '../discovery/profiles.js';
import { supporterAnalysis } from '../discovery/supporters.js';
import { correspondenceAnalysis } from '../exploration/correspondence.js';
import { cooccurrenceNetwork } from '../exploration/network.js';
import { nearestNeighbors } from '../exploration/neighbors.js';
import { outlierAnalysis } from '../exploration/isolation-forest.js';
import { explorationIds, validateExplorationData } from '../exploration/contracts.js';
import {
  createCheckpoint,
  validateCheckpoint,
  artifactFingerprint,
  canonical,
  unitBudget,
} from './checkpoint.js';
import { PIPELINE_KINDS } from './config.js';
import { eligibleRows, completeData } from '../data.js';
import { buildDataset } from '../datasets/builder.js';
import { standardize, squaredDistance } from '../numeric.js';
import { fitPcaTransform } from './pca-transform.js';
import { kmeans } from '../kmeans.js';
import { fitGaussianMixture } from '../gaussian-mixture.js';
import { regressionAnalysis } from '../regression.js';
import { mineRules } from '../rules.js';
import { runComparison } from '../comparison/run.js';
import { comparisonConfig } from '../comparison/config.js';
import { validateEnvelope } from '../core/contracts.js';
function scoped(cp) {
  const { options, definition } = cp.configuration;
  return definition
    ? buildDataset(cp.snapshot.rows, options, definition)
    : eligibleRows(cp.snapshot.rows, options);
}
export function joinPipelineRows(rows, ids) {
  const byId = new Map();
  for (const row of rows) {
    if (!row?.id || byId.has(row.id)) throw Error('入力IDが重複または欠損しています');
    byId.set(row.id, row);
  }
  if (new Set(ids).size !== ids.length || ids.some((id) => !byId.has(id)))
    throw Error('動画ID結合に重複・欠損・範囲外があります');
  return ids.map((id) => byId.get(id));
}
function numeric(parent, rows, options) {
  if (['numeric', 'latent-categories'].includes(parent.type))
    return { ids: parent.data.ids, values: parent.data.values, keys: parent.data.keys };
  const data = completeData(rows, options.features, options.logCounts, options.datasetPreprocess);
  return { ids: data.videos.map((v) => v.id), values: data.values, keys: [...options.features] };
}
async function calculate(cp, node, parent, budget) {
  const scope = scoped(cp),
    options = scope.options || cp.configuration.options;
  if (node.kind === 'source')
    return {
      ids: scope.rows.map((r) => r.id),
      n: scope.rows.length,
      excluded: scope.excluded,
      summary: 'IDで重複を除いた入力。元の数値・タグは変更しません',
    };
  const rows = joinPipelineRows(scope.rows, parent.data.ids),
    p = node.params;
  if (node.kind === 'mca') return mcaAnalysis(rows, p, budget);
  if (node.kind === 'dbscan') {
    const data = numeric(parent, rows, options);
    return {
      ...dbscanAnalysis(data, p, budget),
      dropped: parent.data.ids.length - data.ids.length,
    };
  }
  if (node.kind === 'profile') return profileAnalysis(rows, p, options, budget);
  if (node.kind === 'rediscover') return rediscoverAnalysis(rows, p, budget);
  if (node.kind === 'timeline') return timelineAnalysis(rows, p, budget);
  if (node.kind === 'supporters') return supporterAnalysis(rows, p, budget);
  if (node.kind === 'ca') return correspondenceAnalysis(rows, p, budget);
  if (node.kind === 'network') return cooccurrenceNetwork(rows, p, budget);
  if (node.kind === 'neighbors') return nearestNeighbors(rows, p, options, budget);
  if (node.kind === 'outliers') {
    const data = numeric(parent, rows, options);
    return {
      ...outlierAnalysis(data, p, cp.configuration.pipeline.seed, budget),
      dropped: parent.data.ids.length - data.ids.length,
    };
  }
  if (node.kind === 'extract') {
    const ids = explorationIds(parent.kind, parent.data, p.mode, p.index, p.limit);
    joinPipelineRows(rows, ids);
    return {
      ids,
      summary: '探索成果物の' + p.mode + '条件から抽出。次の分析には元の数値をIDで渡します',
    };
  }
  if (node.kind === 'pca') {
    const data = numeric(parent, rows, options),
      fit = fitPcaTransform(data.values, p.components);
    budget.work += Math.min(budget.limit, data.values.length * Math.max(1, data.keys.length ** 3));
    return {
      ids: data.ids,
      keys: Array.from({ length: p.components }, (_, i) => 'PC' + (i + 1)),
      values: fit.values,
      model: fit.model,
      inputKeys: data.keys,
      dropped: parent.data.ids.length - data.ids.length,
      summary: '全入力で学習した探索用PCA。分類検証の入力には接続できません',
    };
  }
  if (node.kind === 'kmeans' || node.kind === 'em') {
    const data = numeric(parent, rows, options),
      scaled =
        p.scale === 'standard'
          ? standardize(data.values)
          : { values: data.values, kept: data.keys.map((_, i) => i), means: [], scales: [] };
    if (scaled.values.length < Math.max(3, p.k) || !scaled.kept.length)
      throw Error('有効な曲数・数値項目が不足しています');
    const keys = scaled.kept.map((i) => data.keys[i]);
    let model, records;
    if (node.kind === 'kmeans') {
      model = kmeans(scaled.values, p.k, {
        seed: cp.configuration.pipeline.seed,
        onWork: (n) => {
          if (budget.work + n > budget.limit) throw Error('このステップの計算量上限です');
          budget.work += n;
        },
      });
      records = data.ids.map((id, i) => ({
        id,
        group: model.labels[i],
        distance: Math.sqrt(squaredDistance(scaled.values[i], model.centers[model.labels[i]])),
        outlier: Math.sqrt(squaredDistance(scaled.values[i], model.centers[model.labels[i]])),
      }));
    } else {
      model = fitGaussianMixture(
        scaled.values,
        p.k,
        {
          covariance: 'diag',
          regularization: 1e-4,
          maxIterations: p.iterations,
          starts: p.starts,
          seed: cp.configuration.pipeline.seed,
        },
        budget,
      );
      records = data.ids.map((id, i) => ({
        id,
        group: model.labels[i],
        responsibilities: model.responsibilities[i],
        logDensity: model.scores[i],
        outlier: -model.scores[i],
      }));
    }
    return {
      ids: data.ids,
      keys,
      records,
      model,
      scale: p.scale,
      scaling: { means: scaled.means, scales: scaled.scales, kept: scaled.kept },
      converged: model.converged,
      dropped: parent.data.ids.length - data.ids.length,
      summary: 'グループ番号はこの実行内だけの識別子です。別の実行と同じ意味とは限りません',
    };
  }
  if (node.kind === 'regression') {
    const result = regressionAnalysis(rows, { ...options, x: p.x, y: p.y }, false);
    budget.work += Math.min(budget.limit, rows.length * 100);
    return {
      ids: result.points.map((v) => v.id),
      records: result.points.map((v) => ({
        id: v.id,
        actual: v.y,
        fitted: v.fitted,
        residual: v.residual,
      })),
      result,
      summary: '同じ曲に当てはめた探索残差です。OOF残差・予測精度ではありません',
    };
  }
  if (node.kind === 'rules') {
    const groups =
      parent.type === 'clusters' ? new Map(parent.data.records.map((r) => [r.id, r.group])) : null;
    const input = groups
      ? rows.map((r) => ({
          ...r,
          tags: [...(Array.isArray(r.tags) ? r.tags : []), 'PIPELINE_CLUSTER_' + groups.get(r.id)],
        }))
      : rows;
    const result = mineRules(input, {
      ...options,
      ruleMode: 'apriori',
      ruleFields: groups ? ['voice', 'tag'] : options.ruleFields,
      support: p.support,
      confidence: p.confidence,
      ruleMinCount: p.minCount,
      ruleMaxSize: 3,
      ruleLimit: 50,
    });
    budget.work += Math.min(budget.limit, result.candidates || input.length * 100);
    return {
      ids: parent.data.ids,
      result,
      summary: groups
        ? 'PIPELINE_CLUSTER_n はこの実行で得た派生タグ。元のタグへは保存しません'
        : '曲IDごとの共起を探索。因果関係ではありません',
    };
  }
  if (node.kind === 'evaluate') {
    const comparison = {
      ...comparisonConfig(),
      models: [p.model, p.model === 'tree' ? 'logistic' : 'tree'],
      folds: p.folds,
      ...(p.pcaComponents ? { pcaComponents: p.pcaComponents } : {}),
    };
    const envelope = await runComparison(
      rows,
      { options: cp.configuration.options, definition: cp.configuration.definition, comparison },
      { runId: 'pipeline-eval-' + node.id, ownerGeneration: 0, workLimit: budget.limit },
    );
    const result = envelope.artifacts.find((a) => a.type === 'legacy-result').data;
    budget.work = Math.min(
      budget.limit,
      result.models.reduce((s, m) => s + m.work + m.scans, 0),
    );
    return {
      ids: result.plan.evaluationIds,
      result,
      summary: p.pcaComponents
        ? 'PCA・補完・尺度を各学習側だけで計算したOOF評価。全曲PCAは使いません'
        : '入力に直接接続した共通foldのOOF評価',
    };
  }
  let ids = [],
    records = [],
    summary = '';
  if (parent.type === 'clusters' && p.strategy === 'group') {
    if (!parent.data.records.some((r) => r.group === p.group))
      throw Error('この実行には指定したグループがありません');
    ids = parent.data.records.filter((r) => r.group === p.group).map((r) => r.id);
    summary = 'この実行のグループ' + p.group + 'を抽出';
  } else if (parent.type === 'rules') {
    const rule = parent.data.result.rules[p.ruleIndex];
    if (!rule) throw Error('指定したルールがありません');
    ids = rule.ids;
    summary = 'ルール' + (p.ruleIndex + 1) + 'の該当曲';
  } else {
    if (parent.type === 'clusters') {
      records = parent.data.records.map((r) => ({ id: r.id, score: r.outlier }));
      summary = '同じ入力に学習した距離/負の対数密度で探索。異なるモデル間の絶対値比較はしません';
    } else if (parent.type === 'residuals') {
      records = parent.data.records.map((r) => ({
        id: r.id,
        score: p.metric === 'signed' ? r.residual : Math.abs(r.residual),
      }));
      summary = '探索残差の' + (p.metric === 'signed' ? '符号付き値' : '絶対値') + '順';
    } else {
      const model =
        p.model === 'first'
          ? parent.data.result.models[0]
          : parent.data.result.models.find((m) => m.id === p.model);
      if (!model || model.status === 'failed') throw Error('抽出に使う評価モデルがありません');
      records = model.predictions.map((r) => ({
        id: r.id,
        score: r.score,
        actual: r.actual,
        predicted: r.predicted,
      }));
      summary = model.label + 'のOOFスコアで探索。曲の好みの確率ではありません';
    }
    records.sort(
      (a, b) =>
        (p.order === 'high' ? b.score - a.score : a.score - b.score) || a.id.localeCompare(b.id),
    );
    records = records.slice(0, p.limit);
    ids = records.map((r) => r.id);
  }
  joinPipelineRows(rows, ids);
  return { ids, records, summary: summary + '。次のステップは抽出したIDの元の数値を使います' };
}
export async function runPipelineUnit(payload, context) {
  const cp = payload.checkpoint
    ? await validateCheckpoint(payload.checkpoint, payload.configuration)
    : await createCheckpoint(payload.rows, payload.configuration, context.runId);
  const completed = new Map(cp.completed.map((a) => [a.nodeId, a])),
    node = cp.configuration.pipeline.nodes.find((n) => !completed.has(n.id));
  if (!node) return { checkpoint: cp, envelope: finalizePipeline(cp, context) };
  const parent = completed.get(node.parent),
    budget = { work: 0, limit: unitBudget(node.kind) };
  let data,
    status = 'succeeded',
    error = '';
  const start = performance.now();
  try {
    if (parent && ['failed', 'blocked'].includes(parent.status)) {
      status = 'blocked';
      data = { ids: [], summary: '上流が未完了のため未計算です' };
    } else {
      data = await calculate(cp, node, parent, budget);
      validateExplorationData(node.kind, data);
      if (
        data.converged === false ||
        data.result?.partial === true ||
        data.result?.comparisonComplete === false
      )
        status = 'partial';
    }
  } catch (e) {
    status = 'failed';
    error = e.message || 'このステップを完了できませんでした';
    data = { ids: [], summary: error };
  }
  if (node.kind === 'source' && status === 'failed') throw Error(error);
  const artifact = canonical({
    schemaVersion: 1,
    nodeId: node.id,
    kind: node.kind,
    type: PIPELINE_KINDS[node.kind].type,
    status,
    definitionHash: cp.definitionHash,
    sourceHash: cp.snapshot.hash,
    parentFingerprint: parent?.fingerprint || null,
    data,
    work: Math.min(budget.limit, budget.work),
    elapsedMs: Math.max(0, performance.now() - start),
  });
  artifact.fingerprint = await artifactFingerprint(artifact);
  cp.completed.push(artifact);
  // Validate every ID/row/reference before a completed unit is accepted as a checkpoint.
  const checked = await validateCheckpoint(cp, payload.configuration);
  return {
    checkpoint: checked,
    envelope:
      checked.completed.length === checked.configuration.pipeline.nodes.length
        ? finalizePipeline(checked, context)
        : null,
  };
}
export function finalizePipeline(cp, context) {
  const source = cp.completed.find((a) => a.kind === 'source'),
    options = {
      ...cp.configuration.options,
      method: 'pipeline',
      pipeline: cp.configuration.pipeline,
    };
  const result = {
    schemaVersion: 1,
    method: 'pipeline',
    n: source.data.ids.length,
    steps: cp.completed,
    partial: cp.completed.some((a) => a.status !== 'succeeded'),
    scope: {
      total: cp.snapshot.rows.length,
      available: source.data.ids.length,
      excluded: source.data.excluded,
    },
    options,
    warnings: [
      '探索で得た全曲PCA・クラスタ・残差を分類の検証へ流用していません。成果物はこの入力・定義・版に属します',
    ],
  };
  const envelope = {
    schemaVersion: 1,
    methodId: 'pipeline.dag',
    legacyMethodId: 'pipeline',
    methodVersion: 1,
    runId: context.runId,
    ownerGeneration: context.ownerGeneration,
    datasetHash: cp.snapshot.hash,
    status: result.partial ? 'partial' : 'succeeded',
    configuration: cp.configuration,
    effectiveParams: options,
    seedPolicy: 'pipeline-fixed-seed',
    counts: {
      input: cp.snapshot.rows.length,
      eligible: result.n,
      used: result.n,
      missing: null,
      excluded: source.data.excluded,
    },
    metrics: {},
    warnings: result.warnings,
    timings: { elapsedMs: cp.completed.reduce((s, a) => s + a.elapsedMs, 0) },
    artifacts: [
      { type: 'dataset-snapshot', schemaVersion: 1, data: cp.snapshot },
      { type: 'legacy-result', schemaVersion: 1, data: result },
      {
        type: 'pipeline-result',
        schemaVersion: 1,
        data: result,
        provenance: { definitionHash: cp.definitionHash, algorithmVersion: cp.algorithmVersion },
      },
    ],
  };
  validateEnvelope(envelope);
  return envelope;
}
