import { AnalysisError } from '../core/contracts.js';
export const classifierMethod = (method) => ['tree', 'forest', 'logistic', 'svm'].includes(method);
export const fixedScaling = (method) =>
  ['pca', 'factor', 'clusters', 'logistic', 'svm', 'rules'].includes(method);
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const x = (sorted.length - 1) * p,
    lo = Math.floor(x),
    hi = Math.ceil(x);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
}
export function fitColumn(values, { scale = 'method', log = false } = {}) {
  const clean = values
    .filter((x) => x !== null && Number.isFinite(x))
    .map((x) => (log ? Math.log1p(x) : x))
    .sort((a, b) => a - b);
  if (clean.some((x) => !Number.isFinite(x)))
    throw new AnalysisError('INVALID_TRANSFORM', '対数変換できない値があります');
  if (!clean.length) return { log, offset: 0, divisor: 1, constant: true, empty: true };
  const anchor = Math.max(1, ...clean.map(Math.abs));
  const mean = clean.reduce((s, x) => s + x / anchor, 0) / clean.length;
  let offset = 0,
    divisor = 1;
  if (scale === 'standard') {
    offset = mean * anchor;
    divisor =
      Math.sqrt(
        clean.reduce((s, x) => s + (x / anchor - mean) ** 2, 0) / Math.max(1, clean.length - 1),
      ) * anchor;
  } else if (scale === 'minmax') {
    offset = clean[0];
    divisor = clean.at(-1) - clean[0];
  } else if (scale === 'robust') {
    offset = quantile(clean, 0.5);
    divisor = quantile(clean, 0.75) - quantile(clean, 0.25);
  }
  return { log, offset, divisor: divisor || 1, constant: clean[0] === clean.at(-1), empty: false };
}
export function transformColumn(value, fitted) {
  if (value === null) return null;
  const v = ((fitted.log ? Math.log1p(value) : value) - fitted.offset) / fitted.divisor;
  if (!Number.isFinite(v))
    throw new AnalysisError('INVALID_TRANSFORM', '前処理後の値が数値範囲を超えています');
  return v;
}
export function fitMatrix(values, config) {
  const fitted =
    values[0]?.map((_, j) =>
      fitColumn(
        values.map((r) => r[j]),
        config,
      ),
    ) || [];
  return { fitted, values: values.map((r) => r.map((v, j) => transformColumn(v, fitted[j]))) };
}
