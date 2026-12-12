import { discoveryParams, validateDiscoveryParams } from '../discovery/config.js';
import { validateExplorationParams } from '../exploration/config.js';
export const PIPELINE_ID = 'pipeline.dag';
export const PIPELINE_VERSION = '3';
export const PIPELINE_APP_VERSION = '0.34.0';
export const PIPELINE_LIMITS = Object.freeze({
  nodes: 12,
  rows: 3000,
  work: 600000000,
  attempts: 60,
  unitMs: 60000,
});
export const PIPELINE_KINDS = Object.freeze({
  mca: { label: '多重対応分析（MCA）', type: 'latent-categories', accept: ['dataset'] },
  dbscan: { label: 'DBSCAN', type: 'density', accept: ['dataset', 'numeric', 'latent-categories'] },
  profile: { label: '嗜好プロファイル', type: 'profile', accept: ['dataset'] },
  rediscover: { label: '楽曲の再発見', type: 'rediscovery', accept: ['dataset'] },
  timeline: { label: '嗜好の変遷', type: 'temporal', accept: ['dataset'] },
  supporters: { label: '支持が高い曲の候補', type: 'supporters', accept: ['dataset'] },
  ca: { label: '対応分析', type: 'correspondence', accept: ['dataset'] },
  network: { label: '共起ネットワーク', type: 'network', accept: ['dataset'] },
  neighbors: { label: '近傍検索（kNN）', type: 'neighbors', accept: ['dataset'] },
  outliers: {
    label: '外れ値探索',
    type: 'outliers',
    accept: ['dataset', 'numeric', 'latent-categories'],
  },
  extract: {
    label: '探索結果から曲を選ぶ',
    type: 'dataset',
    accept: [
      'correspondence',
      'network',
      'neighbors',
      'outliers',
      'latent-categories',
      'density',
      'profile',
      'rediscovery',
      'temporal',
      'supporters',
    ],
  },
  source: { label: '入力データ', type: 'dataset', accept: [] },
  pca: {
    label: '主成分得点',
    type: 'numeric',
    accept: ['dataset', 'numeric', 'latent-categories'],
  },
  kmeans: {
    label: 'k-means',
    type: 'clusters',
    accept: ['dataset', 'numeric', 'latent-categories'],
  },
  em: { label: 'EM', type: 'clusters', accept: ['dataset', 'numeric', 'latent-categories'] },
  regression: { label: '回帰の残差（探索）', type: 'residuals', accept: ['dataset'] },
  rules: { label: '相関ルール', type: 'rules', accept: ['dataset', 'clusters'] },
  evaluate: { label: '分類の検証（学習側PCA可）', type: 'predictions', accept: ['dataset'] },
  select: {
    label: '条件に合う曲を次へ',
    type: 'dataset',
    accept: ['clusters', 'residuals', 'rules', 'predictions'],
  },
});
export const nodeParameters = (kind) =>
  discoveryParams(kind) ||
  {
    ca: { rowField: 'voice', columnField: 'playlist', minCount: 2, maxItems: 20 },
    network: {
      rowField: 'voice',
      columnField: 'tag',
      minCount: 3,
      maxItems: 30,
      metric: 'jaccard',
      minScore: 0.1,
    },
    neighbors: {
      queryId: '',
      categoryField: 'voice',
      numericWeight: 0.5,
      metric: 'jaccard',
      k: 20,
    },
    outliers: { trees: 64, sampleSize: 128, threshold: 0.6 },
    extract: { mode: 'rank', index: 0, limit: 20 },
    pca: { components: 2 },
    kmeans: { k: 4, scale: 'standard' },
    em: { k: 4, scale: 'standard', iterations: 200, starts: 2 },
    regression: { x: 'views', y: 'mylists' },
    rules: { support: 0.02, confidence: 0.5, minCount: 3 },
    evaluate: { pcaComponents: 0, model: 'logistic', folds: 5 },
    select: {
      group: 0,
      ruleIndex: 0,
      limit: 20,
      order: 'high',
      model: 'first',
      strategy: 'group',
      metric: 'absolute',
    },
  }[kind] ||
  {};
export const pipelineDefinition = () => ({
  schemaVersion: 1,
  mode: 'exploration',
  seed: 517,
  nodes: [{ id: 'source', kind: 'source', parent: null, params: {} }],
});
export const pipelineDefaults = () => ({
  definition: pipelineDefinition(),
  checkpoint: null,
  envelope: null,
  state: 'idle',
  busy: false,
  error: '',
  notice: '',
  currentNode: null,
  selected: 'source',
  inputOverride: null,
  stale: false,
});
export function validatePipelineDefinition(value) {
  if (
    !value ||
    value.schemaVersion !== 1 ||
    !['exploration', 'validation'].includes(value.mode) ||
    !Number.isSafeInteger(value.seed) ||
    value.seed < 0 ||
    value.seed > 4294967295 ||
    !Array.isArray(value.nodes) ||
    value.nodes.length < 1 ||
    value.nodes.length > 12
  )
    throw Error('パイプラインの版・モード・ステップ数を確認してください');
  const seen = new Set(),
    nodes = [];
  for (const n of value.nodes) {
    if (
      !n ||
      typeof n.id !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,60}$/.test(n.id) ||
      seen.has(n.id) ||
      !Object.hasOwn(PIPELINE_KINDS, n.kind) ||
      !n.params ||
      typeof n.params !== 'object' ||
      Array.isArray(n.params)
    )
      throw Error('ステップID・種類・設定が不正です');
    seen.add(n.id);
    const defaults = nodeParameters(n.kind),
      params = {};
    for (const k of Object.keys(defaults)) {
      const v = n.params[k] ?? defaults[k];
      if (
        typeof v !== typeof defaults[k] ||
        (typeof v === 'number' && !Number.isFinite(v)) ||
        (typeof v === 'string' && v.length > 100)
      )
        throw Error('ステップの設定値を確認してください');
      params[k] = v;
    }
    if (Object.keys(n.params).some((k) => !Object.hasOwn(defaults, k)))
      throw Error('対応していないステップ設定です');
    const integer = (k, min, max) => {
      if (!Number.isInteger(params[k]) || params[k] < min || params[k] > max)
        throw Error('ステップの数値が指定範囲外です');
    };
    validateExplorationParams(n.kind, params);
    validateDiscoveryParams(n.kind, params);
    if (n.kind === 'pca') integer('components', 1, 8);
    if (['kmeans', 'em'].includes(n.kind)) {
      integer('k', 2, 8);
      if (!['standard', 'none'].includes(params.scale)) throw Error('尺度を選択してください');
    }
    if (n.kind === 'em') {
      integer('iterations', 1, 500);
      integer('starts', 1, 3);
    }
    if (n.kind === 'rules') {
      if (
        params.support < 0 ||
        params.support > 1 ||
        params.confidence < 0 ||
        params.confidence > 1
      )
        throw Error('支持度・確信度は0〜1です');
      integer('minCount', 1, 3000);
    }
    if (n.kind === 'evaluate') {
      integer('pcaComponents', 0, 8);
      if (
        ![3, 5, 10].includes(params.folds) ||
        !['logistic', 'tree', 'svm-linear', 'svm-rbf', 'forest'].includes(params.model)
      )
        throw Error('分類モデルと分割数を確認してください');
    }
    if (n.kind === 'select') {
      integer('group', 0, 7);
      integer('ruleIndex', 0, 49);
      integer('limit', 1, 500);
      if (
        !['group', 'rank'].includes(params.strategy) ||
        !['absolute', 'signed'].includes(params.metric) ||
        !['high', 'low'].includes(params.order) ||
        !['first', 'logistic', 'tree', 'svm-linear', 'svm-rbf', 'forest'].includes(params.model)
      )
        throw Error('抽出条件を確認してください');
    }
    if (n.kind === 'source' ? n.id !== 'source' || n.parent !== null : typeof n.parent !== 'string')
      throw Error('入力ステップまたは接続先が不正です');
    if (value.mode === 'validation' && !['source', 'evaluate', 'select'].includes(n.kind))
      throw Error(
        '検証モードでは、入力→分類の検証→曲の抽出を使用してください。PCAは検証ステップの中で学習側ごとに計算します',
      );
    nodes.push({ id: n.id, kind: n.kind, parent: n.parent, params });
  }
  if (nodes.filter((n) => n.kind === 'source').length !== 1)
    throw Error('入力ステップは1つ必要です');
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes)
    if (n.parent) {
      const p = byId.get(n.parent);
      if (!p || !PIPELINE_KINDS[n.kind].accept.includes(PIPELINE_KINDS[p.kind].type))
        throw Error('接続する成果物の型が対応していません');
      if (n.kind === 'evaluate' && p.kind !== 'source')
        throw Error(
          '分類の検証に全曲PCA・残差・抽出結果を流用できません。入力へ直接接続し、学習側PCAを指定してください',
        );
    }
  const ordered = [],
    done = new Set();
  while (ordered.length < nodes.length) {
    const ready = nodes.filter((n) => !done.has(n.id) && (!n.parent || done.has(n.parent)));
    if (!ready.length) throw Error('パイプラインに循環があります');
    for (const n of ready) {
      ordered.push(n);
      done.add(n.id);
    }
  }
  return { schemaVersion: 1, mode: value.mode, seed: value.seed, nodes: ordered };
}
