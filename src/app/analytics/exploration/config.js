export const CATEGORY_FIELDS = Object.freeze({
  voice: '歌唱者',
  genre: 'ジャンル',
  mood: '雰囲気',
  producer: '作者',
  uploader: '投稿者',
  tag: 'タグ',
  playlist: '所属マイリスト',
});
export const EXPLORATION_METHODS = Object.freeze([
  {
    id: 'ca',
    label: '対応分析',
    goal: 'カテゴリの関係を地図にする',
    description: '歌唱者×所属リストなどのクロス表と座標を調べます。',
    type: 'correspondence',
  },
  {
    id: 'network',
    label: '共起ネットワーク',
    goal: '一緒に現れる特徴を結ぶ',
    description: '共起曲数・Jaccard・cosine・liftで特徴のつながりを見ます。',
    type: 'network',
  },
  {
    id: 'neighbors',
    label: '近傍検索（kNN）',
    goal: '基準曲と似たメタデータを探す',
    description: '数値の距離とカテゴリの共通点から、ライブラリ内の曲を探します。',
    type: 'neighbors',
  },
  {
    id: 'outliers',
    label: '外れ値探索',
    goal: '数値の組み合わせが珍しい曲を探す',
    description: 'Isolation Forestで、選んだ数値空間での外れ度を調べます。',
    type: 'outliers',
  },
]);
export function validateExplorationParams(kind, p) {
  const integer = (k, lo, hi) => {
    if (!Number.isInteger(p[k]) || p[k] < lo || p[k] > hi)
      throw Error('探索設定の範囲を確認してください：' + k);
  };
  const field = (k) => {
    if (!Object.hasOwn(CATEGORY_FIELDS, p[k])) throw Error('カテゴリ属性を選択してください');
  };
  if (['ca', 'network'].includes(kind)) {
    field('rowField');
    field('columnField');
    integer('minCount', 1, 3000);
    integer('maxItems', 2, kind === 'ca' ? 30 : 40);
    if (kind === 'ca' && p.rowField === p.columnField)
      throw Error('対応分析は異なる2種類の属性を選択してください');
  }
  if (
    kind === 'network' &&
    (!['count', 'jaccard', 'cosine', 'lift'].includes(p.metric) ||
      p.minScore < 0 ||
      p.minScore > 3000)
  )
    throw Error('辺の指標・下限を確認してください');
  if (kind === 'neighbors') {
    field('categoryField');
    integer('k', 1, 100);
    if (
      !['jaccard', 'cosine'].includes(p.metric) ||
      p.numericWeight < 0 ||
      p.numericWeight > 1 ||
      (p.queryId && !/^(?:(?:sm|nm|so)?[0-9]+)$/.test(p.queryId))
    )
      throw Error('基準動画ID・距離の重みを確認してください');
  }
  if (kind === 'outliers') {
    integer('trees', 16, 200);
    integer('sampleSize', 8, 256);
    if (p.threshold <= 0 || p.threshold > 1) throw Error('外れ度のしきい値は0より大きく1以下です');
  }
  if (kind === 'extract') {
    integer('index', 0, 2999);
    integer('limit', 1, 500);
    if (
      ![
        'row',
        'column',
        'cell',
        'edge',
        'node',
        'rank',
        'flagged',
        'category',
        'group',
        'noise',
        'window',
      ].includes(p.mode)
    )
      throw Error('抽出方法を選択してください');
  }
}
