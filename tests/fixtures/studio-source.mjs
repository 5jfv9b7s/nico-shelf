export function studioRows() {
  const rows = Array.from({ length: 120 }, (_, i) => ({
    id: 'sm' + (i + 1),
    title: i ? '検証曲 ' + i : '=式ではない,<曲名>',
    views: 500 + ((i * 7919) % 19000),
    comments: 2 + ((i * 13) % 127) + (i < 60 ? 200 : 0),
    mylists: 3 + ((i * 37) % 293),
    likes: i % 7 ? i * 3 : null,
    duration: 90 + ((i * 29) % 271),
    published_at: 2010 + (i % 16) + '-01-02T03:00:00Z',
    voices: [i % 2 ? '初音ミク' : '音街ウナ'],
    tags: [i % 2 ? '特徴A' : '特徴B'],
    memberships: [{ id: i < 60 ? 'a' : 'b', name: '同じ名前', present: true }],
    userMeta: { favorite: i % 3 === 0, rating: 1 + (i % 5) },
  }));
  rows[0].comments = null;
  rows[2].views = null;
  rows[5].mylists = 0;
  return [
    ...rows,
    { ...rows[0] },
    { ...rows[3], id: 'sm901', status: 'deleted' },
    { ...rows[4], id: 'sm902', status: 'private' },
  ];
}
export const studioCases = [
  ['correlation', {}],
  ['pearson', { method: 'correlation', correlation: 'pearson' }],
  ['regression', {}],
  ['multiple', {}],
  ['logistic', {}],
  ['svm', {}],
  ['rbf', { method: 'svm', svmKernel: 'rbf' }],
  ['pca', {}],
  ['factor', {}],
  ['rules', {}],
  [
    'apriori',
    {
      method: 'rules',
      ruleMode: 'apriori',
      ruleFields: ['tag', 'views', 'playlist'],
      support: 0.1,
    },
  ],
  ['clusters', {}],
  ['hierarchical', { method: 'clusters', clusterMethod: 'hierarchical' }],
  ['gmm', { method: 'clusters', clusterMethod: 'gmm' }],
  ['tree', {}],
  ['forest', {}],
];
