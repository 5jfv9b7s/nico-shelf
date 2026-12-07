// Metadata has no numeric algorithm imports, so UI navigation remains light.
const entries = [
  [
    'correlation',
    'exploration.correlation',
    '相関分析',
    'exploration',
    'pairwise',
    'correlation-result',
  ],
  [
    'regression',
    'regression.simple',
    '回帰分析',
    'regression',
    'complete-case',
    'regression-result',
  ],
  [
    'multiple',
    'regression.multiple',
    '重回帰分析',
    'regression',
    'complete-case',
    'regression-result',
  ],
  [
    'logistic',
    'classification.logistic',
    'ロジスティック回帰',
    'binary-classification',
    'classification',
    'classification-result',
  ],
  [
    'svm',
    'classification.svm',
    'SVM',
    'binary-classification',
    'classification',
    'classification-result',
  ],
  [
    'pca',
    'decomposition.pca',
    '主成分分析',
    'decomposition',
    'complete-case',
    'decomposition-result',
  ],
  [
    'factor',
    'decomposition.factor',
    '因子分析',
    'decomposition',
    'complete-case',
    'decomposition-result',
  ],
  [
    'rules',
    'patterns.association',
    '相関ルール',
    'patterns',
    'observed-items',
    'association-result',
  ],
  [
    'clusters',
    'clustering.groups',
    'クラスタリング',
    'clustering',
    'complete-case',
    'clustering-result',
  ],
  [
    'tree',
    'classification.tree',
    '決定木',
    'binary-classification',
    'classification',
    'classification-result',
  ],
  [
    'forest',
    'classification.forest',
    'アンサンブル学習',
    'binary-classification',
    'classification',
    'classification-result',
  ],
];
export const METHOD_CATALOG = Object.freeze(
  entries.map(([legacyId, id, label, task, profile, type]) =>
    Object.freeze({
      id,
      legacyId,
      label,
      task,
      profile,
      version: 1,
      inputTypes: Object.freeze(['dataset']),
      outputTypes: Object.freeze(task === 'binary-classification' ? [type, 'predictions'] : [type]),
      capabilities: Object.freeze({
        localOnly: true,
        legacyCompatible: true,
        cooperativeProgress: false,
        checkpoint: false,
      }),
    }),
  ),
);
export const methodMetadata = (id) =>
  ['pipeline.dag', 'pipeline'].includes(id)
    ? { id: 'pipeline.dag', legacyId: 'pipeline', label: '分析パイプライン', version: 1 }
    : ['comparison.classifiers', 'comparison'].includes(id)
      ? { id: 'comparison.classifiers', legacyId: 'comparison', label: 'モデル比較', version: 1 }
      : METHOD_CATALOG.find((m) => m.id === id || m.legacyId === id) || null;
