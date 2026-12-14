import { analysisMetricValue, ALL_METRICS } from './datasets/derived.js';
import { fitMatrix } from './datasets/processing.js';
import { METHOD_CATALOG } from './methods/catalog.js';
import { SCATTER_METRICS, metricValue } from '../scatter.js';
import { scatterExclusionReason } from '../scatter-availability.js';
import { observedVoices } from './observations.js';

export const ANALYSIS_METHODS = Object.freeze(
  Object.fromEntries(METHOD_CATALOG.map((m) => [m.legacyId, m.label])),
);
export { analysisDefaults, DEFAULT_FEATURES } from './core/defaults.js';
export const COUNT_METRICS = new Set(['views', 'comments', 'mylists', 'likes']);
export { SCATTER_METRICS as METRICS };

/** Unique videos, never playlist occurrences; missing availability is not deletion. */
export function eligibleRows(rows, options = {}) {
  const selectedIds =
    Array.isArray(options.playlists) && options.playlists.length
      ? new Set(options.playlists.map(String))
      : new Set(options.playlist ? [String(options.playlist)] : []);
  const seen = new Set();
  const selected = [];
  const excluded = {
    duplicate: 0,
    scope: 0,
    deleted: 0,
    private: 0,
    unconfirmed: 0,
  };
  for (const video of rows) {
    if (!video?.id || seen.has(video.id)) {
      excluded.duplicate++;
      continue;
    }
    seen.add(video.id);
    if (
      (selectedIds.size &&
        !video.memberships?.some((p) => p.present !== false && selectedIds.has(String(p.id)))) ||
      (options.voice && !observedVoices(video).includes(options.voice))
    ) {
      excluded.scope++;
      continue;
    }
    const reason = scatterExclusionReason(video);
    if (reason) {
      excluded[reason]++;
      continue;
    }
    selected.push(video);
  }
  return { rows: selected, excluded, total: rows.length };
}

export function valueFor(video, key, logCounts = true) {
  const value = analysisMetricValue(video, key);
  return value === null ? null : logCounts && COUNT_METRICS.has(key) ? Math.log1p(value) : value;
}
export function metricLabel(key, logCounts = true, preprocessing = null) {
  return (
    (ALL_METRICS[key]?.label || key) +
    (logCounts && COUNT_METRICS.has(key) ? ' [ln(1+件数)]' : '') +
    (preprocessing?.scale && preprocessing.scale !== 'method'
      ? ' [' + preprocessing.scale + ']'
      : '')
  );
}
export function validateFeatures(keys, minimum = 1) {
  const unique = [...new Set(keys || [])];
  if (
    unique.length < minimum ||
    unique.length > 13 ||
    unique.some((key) => !Object.hasOwn(ALL_METRICS, key))
  )
    throw new Error('分析項目を' + minimum + '〜13個選択してください');
  return unique;
}
export function completeData(rows, keys, logCounts = true, preprocessing = null) {
  validateFeatures(keys);
  const videos = [],
    values = [];
  for (const video of rows) {
    const vector = keys.map((key) => valueFor(video, key, logCounts));
    if (vector.every((value) => value !== null && Number.isFinite(value))) {
      videos.push({ id: video.id, title: video.title || video.id });
      values.push(vector);
    }
  }
  return {
    videos,
    values:
      preprocessing?.scale && preprocessing.scale !== 'method' && values.length
        ? fitMatrix(values, preprocessing).values
        : values,
    n: values.length,
    missing: rows.length - values.length,
    keys,
  };
}

export { ALL_METRICS };
