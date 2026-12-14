export const COMPARISON_MODELS = Object.freeze({
  logistic: {
    label: 'ロジスティック回帰',
    scoreKind: 'estimated-probability',
    cutoff: 0.5,
    tie: 'positive',
  },
  tree: { label: '決定木', scoreKind: 'uncalibrated-leaf-share', cutoff: 0.5, tie: 'negative' },
  'svm-linear': { label: '線形SVM', scoreKind: 'margin', cutoff: 0, tie: 'positive' },
  'svm-rbf': { label: 'RBF SVM', scoreKind: 'margin', cutoff: 0, tie: 'positive' },
  forest: {
    label: 'ランダムフォレスト',
    scoreKind: 'uncalibrated-leaf-share',
    cutoff: 0.5,
    tie: 'negative',
  },
});
export const comparisonConfig = () => ({
  schemaVersion: 1,
  models: Object.keys(COMPARISON_MODELS),
  evaluation: 'cv',
  folds: 5,
  holdout: 0.2,
  timePlaylist: '',
  thresholds: Object.fromEntries(
    Object.entries(COMPARISON_MODELS).map(([k, v]) => [k, { value: v.cutoff, tie: v.tie }]),
  ),
});
export const comparisonDefaults = () => ({
  config: comparisonConfig(),
  result: null,
  busy: false,
  error: '',
  progress: null,
  filter: 'all',
  page: 0,
});
