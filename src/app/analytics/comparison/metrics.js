import { binaryMetrics, probabilityMetrics } from '../classification-evaluation.js';
export const classifyScore = (score, threshold) =>
  score > threshold.value || (score === threshold.value && threshold.tie === 'positive') ? 1 : 0;
export function rankingMetrics(actual, scores) {
  if (
    actual.length !== scores.length ||
    actual.some((y) => ![0, 1].includes(y)) ||
    scores.some((s) => !Number.isFinite(s))
  )
    throw Error('順位評価の入力が不正です');
  const positive = actual.filter(Boolean).length,
    negative = actual.length - positive;
  const ordered = scores
    .map((score, i) => ({ score, y: actual[i] }))
    .sort((a, b) => b.score - a.score);
  const roc = [{ x: 0, y: 0, threshold: null }],
    pr = [{ x: 0, y: 1, threshold: null }];
  let tp = 0,
    fp = 0,
    auc = 0,
    ap = 0;
  for (let i = 0; i < ordered.length;) {
    let j = i;
    const prevTP = tp,
      prevFP = fp;
    while (j < ordered.length && ordered[j].score === ordered[i].score) {
      if (ordered[j].y) tp++;
      else fp++;
      j++;
    }
    if (positive && negative) auc += (((fp - prevFP) / negative) * (tp + prevTP)) / (2 * positive);
    if (positive) ap += (((tp - prevTP) / positive) * tp) / (tp + fp);
    roc.push({
      x: negative ? fp / negative : null,
      y: positive ? tp / positive : null,
      threshold: ordered[i].score,
    });
    pr.push({ x: positive ? tp / positive : null, y: tp / (tp + fp), threshold: ordered[i].score });
    i = j;
  }
  return {
    auc: positive && negative ? Math.min(1, Math.max(0, auc)) : null,
    averagePrecision: positive ? Math.min(1, Math.max(0, ap)) : null,
    roc,
    pr,
    aucReason: positive && negative ? '' : '評価側に対象・対象外の両方が必要です',
    apReason: positive ? '' : '評価側に対象が必要です',
  };
}
export function summarizeFolds(folds) {
  const keys = [
    'accuracy',
    'balancedAccuracy',
    'precision',
    'recall',
    'specificity',
    'f1',
    'auc',
    'averagePrecision',
  ];
  return Object.fromEntries(
    keys.map((key) => {
      const values = folds.map((f) => f.metrics[key]).filter(Number.isFinite);
      const mean = values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
      return [
        key,
        {
          mean,
          std:
            values.length > 1
              ? Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1))
              : null,
          validFolds: values.length,
        },
      ];
    }),
  );
}
export function scoreComparisonModel(model, threshold) {
  if (model.status === 'failed') return model;
  const predictions = model.predictions.map((p) => ({
    ...p,
    predicted: classifyScore(p.score, threshold),
  }));
  const actual = predictions.map((p) => p.actual),
    scores = predictions.map((p) => p.score);
  const ranking = rankingMetrics(actual, scores);
  const foldResults = model.foldResults.map((f) => {
    const rows = predictions.filter((p) => p.fold === f.fold),
      y = rows.map((p) => p.actual),
      s = rows.map((p) => p.score),
      rank = rankingMetrics(y, s);
    return {
      ...f,
      metrics: {
        ...binaryMetrics(
          y,
          rows.map((p) => p.predicted),
        ),
        auc: rank.auc,
        averagePrecision: rank.averagePrecision,
      },
    };
  });
  return {
    ...model,
    threshold: { ...threshold },
    predictions,
    metrics: {
      ...binaryMetrics(
        actual,
        predictions.map((p) => p.predicted),
      ),
      auc: ranking.auc,
      averagePrecision: ranking.averagePrecision,
    },
    ranking,
    foldResults,
    summary: summarizeFolds(foldResults),
    ...(model.scoreKind === 'estimated-probability'
      ? { probability: probabilityMetrics(actual, scores) }
      : {}),
  };
}
export function rescoreComparison(result, config) {
  return {
    ...result,
    thresholdAdjusted: true,
    options: { ...result.options, comparison: config },
    models: result.models.map((m) => scoreComparisonModel(m, config.thresholds[m.id])),
  };
}
