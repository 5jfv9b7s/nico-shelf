import { buildDataset, methodUse, categoryValues, CATEGORY_COLUMNS } from './builder.js';
import { fitColumn, transformColumn, classifierMethod } from './processing.js';
import { ALL_METRICS, analysisMetricValue } from './derived.js';
import {
  fitTreeFeatures,
  transformTreeFeatures,
  targetRecords,
  classificationNumeric,
} from '../classification-data.js';
import { COUNT_METRICS } from '../data.js';
import { datasetFingerprint } from '../core/fingerprint.js';

export async function prepareDatasetPreview(rows, options, definition) {
  const dataset = buildDataset(rows, options, definition),
    o = dataset.options,
    p = dataset.definition.preprocessing;
  const keys =
    o.method === 'rules'
      ? ['views', 'published', 'duration'].filter(
          (k) => o.ruleMode === 'apriori' && o.ruleFields.includes(k),
        )
      : dataset.keys;
  const classifier = classifierMethod(o.method);
  const targetRows = classifier ? targetRecords(dataset.rows, o) : null;
  const targetMap = new Map(targetRows?.records.map((r) => [r.row.id, r.target]) || []);
  const values = dataset.rows.map((row) =>
    keys.map((key) =>
      classifier ? classificationNumeric(row, key) : analysisMetricValue(row, key),
    ),
  );
  const complete = values
    .map((row, i) => (row.every((v) => v !== null) ? i : -1))
    .filter((i) => i >= 0);
  const modelComplete = !classifier && !['correlation', 'rules'].includes(o.method);
  const fitRows = modelComplete ? complete.map((i) => values[i]) : values;
  const columnFits = keys.map((key, j) =>
    fitColumn(
      fitRows.map((r) => r[j]),
      {
        scale: p.scale,
        log:
          o.method !== 'rules' &&
          COUNT_METRICS.has(key) &&
          (p.transform === 'method'
            ? !['tree', 'forest'].includes(o.method) && o.logCounts
            : p.transform === 'log-counts'),
      },
    ),
  );
  const columns = keys.map((key, j) => {
    const observed = values.map((r) => r[j]).filter((v) => v !== null),
      transformed = observed.map((v) => transformColumn(v, columnFits[j]));
    return {
      id: key,
      label: ALL_METRICS[key].label,
      type: 'number',
      unit: ALL_METRICS[key].unit,
      source:
        key === 'rating'
          ? 'userMeta.rating'
          : key === 'membershipCount'
            ? 'memberships'
            : key === 'ageDays' || key === 'viewsPerDay'
              ? 'fixed-reference-derived'
              : 'video.' + key,
      dependencies: ALL_METRICS[key].dependencies || [],
      version: 1,
      invalid: dataset.rows.filter((row) => {
        const v = key === 'rating' ? row.userMeta?.rating : row[key];
        return (
          v !== null &&
          v !== undefined &&
          v !== '' &&
          (typeof v === 'boolean' || !Number.isFinite(Number(v)) || Number(v) < 0)
        );
      }).length,
      missing: values.length - observed.length,
      missingRate: values.length ? (values.length - observed.length) / values.length : null,
      min: observed.length ? Math.min(...observed) : null,
      max: observed.length ? Math.max(...observed) : null,
      constant: observed.length > 0 && observed.every((v) => v === observed[0]),
      afterMin: transformed.length ? Math.min(...transformed) : null,
      afterMax: transformed.length ? Math.max(...transformed) : null,
    };
  });
  const categories = Object.entries(CATEGORY_COLUMNS).map(([id, label]) => {
    const counts = new Map();
    let missing = 0,
      empty = 0;
    for (const row of dataset.rows) {
      const vs = categoryValues(row, id);
      if (vs === null) missing++;
      else if (!vs.length) empty++;
      for (const v of new Set(vs || [])) counts.set(v, (counts.get(v) || 0) + 1);
    }
    return {
      id,
      label,
      type: 'multivalue',
      source:
        id === 'producer'
          ? 'recorded composer/producer; uploader excluded'
          : id === 'playlist'
            ? 'membership.id'
            : id,
      missing,
      empty,
      distinct: counts.size,
      frequencies: [...counts]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 40)
        .map(([value, count]) => ({ value, count })),
    };
  });
  const records = dataset.rows
    .map((row, i) => ({
      id: row.id,
      title: row.title || row.id,
      published_at: row.published_at || null,
      target: classifier ? (targetMap.get(row.id) ?? null) : null,
      raw: Object.fromEntries(keys.map((key, j) => [key, values[i][j]])),
      values: Object.fromEntries(
        keys.map((key, j) => [key, transformColumn(values[i][j], columnFits[j])]),
      ),
      categories: Object.fromEntries(
        Object.keys(CATEGORY_COLUMNS).map((key) => [key, categoryValues(row, key)]),
      ),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  let classification = null;
  if (classifier && dataset.rows.length) {
    const target = targetRecords(dataset.rows, o);
    const fitted = fitTreeFeatures(target.records, o),
      transformed = transformTreeFeatures(target.records, fitted);
    classification = {
      scope: 'exploration-only; never reused for training folds',
      positive: target.records.filter((r) => r.target === 1).length,
      negative: target.records.filter((r) => r.target === 0).length,
      missingTarget: target.missingTarget,
      features: fitted.features.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        median: f.median ?? null,
        preprocessing: f.preprocessing ?? null,
      })),
      imputed: transformed.imputed,
      unknownCategoryPolicy:
        '学習側の語彙にないカテゴリは対応する列を作りません。0はその特徴が観測されないことを示します。',
      categoryMin: p.categoryMin,
      categoryLimit: p.categoryLimit,
    };
  }
  const source = {
    schemaVersion: 1,
    definition: dataset.definition,
    options: o,
    records,
    sourceHash: await datasetFingerprint(rows),
  };
  const hash = await datasetFingerprint([source]);
  const audit = methodUse(dataset);
  const preview = {
    ...source,
    hash,
    capturedAt: new Date().toISOString(),
    sourceAsOf: null,
    columns,
    categories,
    classification,
    audit,
    counts: {
      input: rows.length,
      scoped: dataset.rows.length,
      methodInput: audit.filter((a) => ['used', 'pairwise'].includes(a.use)).length,
      excluded: dataset.excluded,
    },
    blocked: dataset.blocked,
    notes: [
      '日時の期間指定と経過日数の計算はUTCです。登録日時の未取得を登録順から推測しません。',
      '当日投稿は分母1日、未来の投稿は経過日数欠損です。再生数/日数は実測された再生速度ではありません。',
      classifier
        ? '中央値・語彙・尺度のプレビューは全体を用いた探索用です。分類の評価では各foldの学習側から再計算します。'
        : '前処理の統計はこの分析対象で計算します。分類モデルの学習には流用しません。',
      '主成分・因子・クラスタ・ロジスティック・SVMには手法内の尺度処理が別途あります。',
    ],
  };
  return { dataset, preview };
}
