import { analysisDefaults, ANALYSIS_METHODS } from '../data.js';
export const LEGACY_UI_FIELDS = [
  'result',
  'busy',
  'error',
  'selection',
  'ruleBinsOpen',
  'treeExpansion',
];
export function normalizeLegacyOptions(input = {}) {
  const defaults = analysisDefaults();
  const options = Object.fromEntries(
    Object.keys(defaults)
      .filter((key) => !LEGACY_UI_FIELDS.includes(key))
      .map((key) => [key, input[key] ?? defaults[key]]),
  );
  if (!Object.hasOwn(ANALYSIS_METHODS, options.method))
    throw new Error('分析方法を選択してください');
  options.playlists = [...new Set(options.playlists.map(String))];
  return options;
}
export function legacyResult(result, source, options) {
  return {
    ...result,
    scope: { total: source.total, available: source.rows.length, excluded: source.excluded },
    options: {
      ...options,
      playlists: [...options.playlists],
      features: [...options.features],
      ruleFields: Array.isArray(options.ruleFields) ? [...options.ruleFields] : [],
      treeCategories: Array.isArray(options.treeCategories) ? [...options.treeCategories] : [],
    },
  };
}
export function unwrapStudioResult(envelope) {
  const artifact = envelope.artifacts.find((a) => a.type === 'legacy-result');
  if (!artifact || artifact.data.method !== envelope.legacyMethodId)
    throw new Error('互換結果を確認できませんでした');
  return artifact.data;
}
