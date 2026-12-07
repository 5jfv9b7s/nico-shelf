import { validateComparisonConfig, COMPARISON_MODELS } from './config.js';
import { classifyScore } from './metrics.js';
export function validateComparisonResult(r) {
  const config = validateComparisonConfig(r?.options?.comparison);
  const plan = r?.plan;
  const ids = (x) =>
    Array.isArray(x) &&
    x.length <= 10000 &&
    x.every((id) => typeof id === 'string' && /^(?:(?:sm|nm|so)?\d+)$/.test(id)) &&
    new Set(x).size === x.length;
  if (
    !plan ||
    plan.schemaVersion !== 1 ||
    plan.mode !== config.evaluation ||
    !ids(plan.populationIds) ||
    !ids(plan.evaluationIds) ||
    !Array.isArray(plan.splits) ||
    plan.splits.length < 1 ||
    plan.splits.length > 10 ||
    new Set(plan.splits.map((s) => s.fold)).size !== plan.splits.length ||
    r.n !== plan.evaluationIds.length ||
    r.scope.available !== plan.populationIds.length ||
    !Array.isArray(r.models) ||
    r.models.length !== config.models.length
  )
    throw Error('比較結果の分割・件数を確認できません');
  const population = new Set(plan.populationIds),
    seen = new Set();
  for (const s of plan.splits) {
    if (
      !Number.isSafeInteger(s.fold) ||
      !ids(s.trainIds) ||
      !ids(s.testIds) ||
      !s.trainIds.length ||
      !s.testIds.length ||
      s.trainIds.some((id) => !population.has(id) || s.testIds.includes(id))
    )
      throw Error('学習・評価の分割が不正です');
    for (const id of s.testIds) {
      if (!population.has(id) || seen.has(id)) throw Error('評価IDが重複しています');
      seen.add(id);
    }
  }
  if (seen.size !== plan.evaluationIds.length || plan.evaluationIds.some((id) => !seen.has(id)))
    throw Error('評価対象が一致しません');
  if (plan.mode === 'cv' && seen.size !== population.size)
    throw Error('交差検証の評価対象が欠けています');
  if (
    !Array.isArray(r.labels) ||
    r.labels.length !== population.size ||
    new Set(r.labels.map((x) => x?.id)).size !== population.size ||
    r.labels.some((x) => !population.has(x?.id) || ![0, 1].includes(x.actual))
  )
    throw Error('分類ラベルを確認できません');
  const labels = new Map(r.labels.map((x) => [x.id, x.actual]));
  const candidates = [...r.models, r.baseline];
  if (r.baseline?.id !== 'baseline' || r.baseline.status !== 'succeeded')
    throw Error('多数派の基準を確認できません');
  if (
    new Set(r.models.map((m) => m.id)).size !== config.models.length ||
    r.models.some((m) => !config.models.includes(m.id))
  )
    throw Error('比較モデルが一致しません');
  for (const m of candidates) {
    if (
      !m ||
      !['succeeded', 'partial', 'failed'].includes(m.status) ||
      !Array.isArray(m.predictions) ||
      !Array.isArray(m.foldResults) ||
      !Array.isArray(m.warnings)
    )
      throw Error('比較モデルの形式が不正です');
    if (m.id !== 'baseline' && m.scoreKind !== COMPARISON_MODELS[m.id]?.scoreKind)
      throw Error('スコアの種類が不正です');
    if (m.status === 'failed') {
      if (m.predictions.length) throw Error('未完了モデルに評価値があります');
      continue;
    }
    const threshold =
      m.id === 'baseline' ? { value: 0.5, tie: 'negative' } : config.thresholds[m.id];
    if (
      !m.threshold ||
      m.threshold.value !== threshold.value ||
      m.threshold.tie !== threshold.tie ||
      m.foldResults.length !== plan.splits.length ||
      plan.splits.some(
        (s) =>
          !m.foldResults.some(
            (f) =>
              f.fold === s.fold && f.trainN === s.trainIds.length && f.testN === s.testIds.length,
          ),
      )
    )
      throw Error('閾値または分割ごとの件数が一致しません');
    if (
      m.predictions.length !== seen.size ||
      new Set(m.predictions.map((p) => p.id)).size !== seen.size ||
      m.predictions.some(
        (p) =>
          !seen.has(p.id) ||
          p.actual !== labels.get(p.id) ||
          !Number.isFinite(p.score) ||
          (m.scoreKind !== 'margin' && (p.score < 0 || p.score > 1)) ||
          ![0, 1].includes(p.predicted) ||
          p.predicted !== classifyScore(p.score, threshold) ||
          !plan.splits.some((s) => s.fold === p.fold && s.testIds.includes(p.id)) ||
          typeof p.title !== 'string',
      ) ||
      !m.metrics ||
      m.metrics.n !== seen.size ||
      Object.values(m.metrics).some((v) => v !== null && !Number.isFinite(v))
    )
      throw Error('モデルの共通評価曲・値が不正です');
  }
  if (
    r.comparisonComplete !== r.models.every((m) => m.status === 'succeeded') ||
    r.partial !== !r.comparisonComplete
  )
    throw Error('比較の完了状態が不正です');
  return r;
}
