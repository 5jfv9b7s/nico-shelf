import { FEATURE_REGISTRY } from '../core/feature-registry.js';
import { SCATTER_METRICS, metricValue } from '../../scatter.js';
export const EXTRA_METRICS = Object.freeze({
  ageDays: Object.freeze({
    label: '投稿からの経過日数',
    unit: '日',
    dependencies: ['published_at', 'referenceDate'],
  }),
  viewsPerDay: Object.freeze({
    label: '再生数 / 経過日数',
    unit: '回/日',
    dependencies: ['views', 'ageDays'],
  }),
});
export const ALL_METRICS = Object.freeze({ ...SCATTER_METRICS, ...EXTRA_METRICS });
export function analysisMetricValue(row, key) {
  return Object.hasOwn(EXTRA_METRICS, key)
    ? (row.analyticsDerived?.[key] ?? null)
    : metricValue(row, key);
}
export function addDerived(row, referenceDate) {
  const published = Date.parse(row.published_at),
    reference = Date.parse(referenceDate + 'T23:59:59.999Z');
  const ageDays =
    Number.isFinite(published) && published <= reference
      ? Math.floor((reference - published) / 86400000)
      : null;
  const views = metricValue(row, 'views');
  return {
    ...row,
    analyticsDerived: {
      ageDays,
      viewsPerDay: ageDays === null || views === null ? null : views / Math.max(1, ageDays),
    },
  };
}

export const DATASET_FEATURE_REGISTRY = Object.freeze({
  ...FEATURE_REGISTRY,
  ...Object.fromEntries(
    Object.entries(EXTRA_METRICS).map(([id, m]) => [
      id,
      Object.freeze({
        ...m,
        id,
        type: 'number',
        source: 'fixed-reference-derived',
        version: 1,
        missingPolicy: 'unknown/future publication => null; same UTC day denominator 1',
        extract: (row) => analysisMetricValue(row, id),
      }),
    ]),
  ),
});
export function blockedDatasetFeatures(target) {
  const roots = new Set(target === 'views' ? ['views'] : target === 'playlist' ? ['playlist'] : []);
  const depends = (key, seen = new Set()) =>
    roots.has(key) ||
    (!seen.has(key) &&
      (seen.add(key),
      (DATASET_FEATURE_REGISTRY[key]?.dependencies || []).some((d) => depends(d, seen))));
  return Object.keys(DATASET_FEATURE_REGISTRY).filter((k) => depends(k));
}
