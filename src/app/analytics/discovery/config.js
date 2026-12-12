import { CATEGORY_FIELDS } from '../exploration/config.js';
export const tokyoToday = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Tokyo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
export const ADVANCED_METHODS = Object.freeze([
  {
    id: 'mca',
    label: '多重対応分析（MCA）',
    goal: '複数のカテゴリをまとめる',
    description: '2〜3属性のカテゴリを均等に重み付けし、曲とカテゴリの座標を調べます。',
    type: 'latent-categories',
  },
  {
    id: 'dbscan',
    label: 'DBSCAN',
    goal: '密集した曲群とノイズを探す',
    description: '距離の半径と最低曲数から、グループ数を指定せずに分類します。',
    type: 'density',
  },
]);
export const DISCOVERY_METHODS = Object.freeze([
  {
    id: 'profile',
    label: '嗜好プロファイル',
    goal: '選んだリストの傾向を比べる',
    description: '歌唱者やタグの構成を、現在の分析対象全体と比較します。',
    type: 'profile',
  },
  {
    id: 'rediscover',
    label: '楽曲の再発見',
    goal: '最近の傾向から以前の登録曲を探す',
    description: '実際の登録日時を使い、最近の構成に近い古い登録曲を探します。',
    type: 'rediscovery',
  },
  {
    id: 'timeline',
    label: '嗜好の変遷',
    goal: '期間ごとの構成の違いを見る',
    description: '登録日または投稿日で区切り、曲数・多様性・構成差を確認します。',
    type: 'temporal',
  },
  {
    id: 'supporters',
    label: '支持が高い曲の候補',
    goal: '再生規模を考慮して反応を探す',
    description: '再生数・投稿経過を考慮した回帰残差から、反応が高い候補を探します。',
    type: 'supporters',
  },
]);
export const NEW_METHODS = [...ADVANCED_METHODS, ...DISCOVERY_METHODS];
export const discoveryParams = (kind) => {
  if (!NEW_METHODS.some((m) => m.id === kind)) return null;
  const params = {
    mca: {
      rowField: 'voice',
      columnField: 'playlist',
      thirdField: '',
      minCount: 2,
      maxItems: 15,
      components: 2,
    },
    dbscan: { eps: 0.8, minPts: 5, scale: 'standard' },
    profile: { field: 'voice', playlistId: '', maxItems: 30 },
    rediscover: {
      field: 'voice',
      playlistId: '',
      referenceDate: '',
      recentDays: 90,
      oldDays: 180,
      limit: 30,
    },
    timeline: {
      field: 'voice',
      playlistId: '',
      referenceDate: '',
      timeSource: 'registered',
      binMonths: 12,
      minWindow: 10,
    },
    supporters: {
      reaction: 'mylists',
      referenceDate: '',
      minViews: 1000,
      minAgeDays: 30,
      limit: 30,
    },
  }[kind];
  if (params.referenceDate !== undefined) params.referenceDate = tokyoToday();
  return params;
};
export function validateDiscoveryParams(kind, p) {
  if (!NEW_METHODS.some((m) => m.id === kind)) return;
  const integer = (k, lo, hi) => {
    if (!Number.isInteger(p[k]) || p[k] < lo || p[k] > hi)
      throw Error('設定の範囲を確認してください：' + k);
  };
  const field = (k) => {
    if (!Object.hasOwn(CATEGORY_FIELDS, p[k])) throw Error('カテゴリ属性を選択してください');
  };
  if (kind === 'mca') {
    field('rowField');
    field('columnField');
    if (p.thirdField) field('thirdField');
    const f = [p.rowField, p.columnField, p.thirdField].filter(Boolean);
    if (new Set(f).size !== f.length) throw Error('MCAは異なる2〜3属性を選択してください');
    integer('minCount', 1, 3000);
    integer('maxItems', 2, 20);
    integer('components', 1, 8);
  }
  if (kind === 'dbscan') {
    integer('minPts', 2, 50);
    if (!(p.eps > 0 && p.eps <= 100) || !['standard', 'none'].includes(p.scale))
      throw Error('半径（0超〜100）と尺度を確認してください');
  }
  if (['profile', 'rediscover', 'timeline'].includes(kind)) {
    field('field');
    if (p.playlistId && !/^[a-zA-Z0-9_-]{1,80}$/.test(p.playlistId))
      throw Error('マイリストIDを確認してください');
  }
  if (p.referenceDate !== undefined) {
    const t = Date.parse(p.referenceDate + 'T00:00:00+09:00');
    if (
      !/^20\d{2}-\d{2}-\d{2}$/.test(p.referenceDate) ||
      !Number.isFinite(t) ||
      new Date(t + 9 * 3600000).toISOString().slice(0, 10) !== p.referenceDate
    )
      throw Error('基準日を2000〜2099年の有効な日付で指定してください');
  }
  if (kind === 'profile') integer('maxItems', 5, 50);
  if (kind === 'rediscover') {
    integer('recentDays', 1, 3650);
    integer('oldDays', 1, 10000);
    integer('limit', 1, 100);
    if (p.oldDays < p.recentDays) throw Error('過去候補の境界日数は最近の期間以上にしてください');
  }
  if (kind === 'timeline') {
    integer('minWindow', 1, 100);
    if (![1, 3, 6, 12].includes(p.binMonths) || !['registered', 'published'].includes(p.timeSource))
      throw Error('期間幅と日時の種類を確認してください');
  }
  if (kind === 'supporters') {
    integer('minViews', 1, 1000000000);
    integer('minAgeDays', 1, 10000);
    integer('limit', 1, 100);
    if (!['mylists', 'comments', 'likes'].includes(p.reaction))
      throw Error('反応指標を選んでください');
  }
}
