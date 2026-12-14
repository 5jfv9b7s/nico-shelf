export const COMPARISON_ID = 'comparison.classifiers';
import { COMPARISON_MODELS, comparisonConfig } from './state.js';
export { COMPARISON_MODELS, comparisonConfig, comparisonDefaults } from './state.js';
export function validateComparisonConfig(input) {
  if (
    input?.pcaComponents !== undefined &&
    (!Number.isInteger(input.pcaComponents) || input.pcaComponents < 0 || input.pcaComponents > 8)
  )
    throw Error('学習側PCAの成分数を確認してください');
  if (
    !input ||
    input.schemaVersion !== 1 ||
    !Array.isArray(input.models) ||
    input.models.length < 2 ||
    input.models.length > 5 ||
    new Set(input.models).size !== input.models.length ||
    input.models.some((k) => !Object.hasOwn(COMPARISON_MODELS, k))
  )
    throw Error('比較するモデルを2〜5種類選択してください');
  if (
    !['cv', 'holdout', 'time'].includes(input.evaluation) ||
    ![3, 5, 10].includes(input.folds) ||
    ![0.2, 0.3].includes(input.holdout) ||
    typeof input.timePlaylist !== 'string' ||
    input.timePlaylist.length > 100
  )
    throw Error('評価方法・分割数・評価割合を確認してください');
  const thresholds = {};
  for (const [id, m] of Object.entries(COMPARISON_MODELS)) {
    const t = input.thresholds?.[id] || { value: m.cutoff, tie: m.tie };
    if (
      !t ||
      !Number.isFinite(t.value) ||
      !['positive', 'negative'].includes(t.tie) ||
      (m.scoreKind === 'margin' ? Math.abs(t.value) > 1e6 : t.value < 0 || t.value > 1)
    )
      throw Error('判定の閾値と同点の扱いを確認してください');
    thresholds[id] = { value: t.value, tie: t.tie };
  }
  return {
    schemaVersion: 1,
    models: [...input.models],
    evaluation: input.evaluation,
    folds: input.folds,
    holdout: input.holdout,
    timePlaylist: input.timePlaylist,
    thresholds,
    ...(input.pcaComponents ? { pcaComponents: input.pcaComponents } : {}),
  };
}
