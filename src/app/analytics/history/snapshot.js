import { prepareDataset, datasetFingerprint } from '../core/fingerprint.js';
import { AnalysisError } from '../core/contracts.js';
import { methodKeys, categoryValues, producerValues } from '../datasets/builder.js';
import {
  observedVoices,
  observedGenres,
  observedMoods,
  observedCreators,
} from '../observations.js';
export const SNAPSHOT_VERSION = 1;
const BASE_KEYS = ['id', 'title', 'status'];
function numericSources(options, definition) {
  const fields = new Set();
  for (const key of methodKeys(options)) {
    if (['mylistRate', 'commentRate', 'likeRate'].includes(key)) {
      fields.add('views');
      fields.add({ mylistRate: 'mylists', commentRate: 'comments', likeRate: 'likes' }[key]);
    } else if (['published', 'ageDays', 'viewsPerDay'].includes(key)) {
      fields.add('published_at');
      if (key === 'viewsPerDay') fields.add('views');
    } else if (['views', 'comments', 'mylists', 'likes', 'duration'].includes(key)) fields.add(key);
  }
  if (options.method === 'rules')
    for (const field of ['views', 'duration', 'published_at']) fields.add(field);
  if (
    options.treeTarget === 'views' &&
    (options.snapshotClassificationTargets === true ||
      ['tree', 'logistic', 'svm', 'forest'].includes(options.method))
  )
    fields.add('views');
  const s = definition?.scope;
  if (s?.publishedFrom || s?.publishedTo) fields.add('published_at');
  if (s && s.viewsMin !== '') fields.add('views');
  return fields;
}
export function projectSnapshotRows(rows, options, definition) {
  const fields = numericSources(options, definition);
  return rows.map((row) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
    const out = {};
    for (const key of [...BASE_KEYS, ...fields]) if (Object.hasOwn(row, key)) out[key] = row[key];
    out.analyticsObserved = {
      schemaVersion: 1,
      voice: observedVoices(row),
      genre: observedGenres(row),
      mood: observedMoods(row),
      creator: observedCreators(row),
      producer: producerValues(row),
      categories: Object.fromEntries(
        ['voice', 'genre', 'mood', 'tag', 'producer', 'uploader', 'playlist'].map((k) => [
          k,
          categoryValues(row, k),
        ]),
      ),
    };
    if (row.tags != null) out.tags = row.tags;
    if (row.uploader != null) out.uploader = row.uploader;
    if (Array.isArray(row.memberships))
      out.memberships = row.memberships.map((p) => ({
        id: p.id,
        ...(p.name != null ? { name: p.name } : {}),
        ...(p.present !== undefined ? { present: p.present } : {}),
        ...((options.snapshotRegistrationTimes === true ||
          definition?.scope?.addedFrom ||
          definition?.scope?.addedTo) &&
        p.added_at != null
          ? { added_at: p.added_at }
          : {}),
      }));
    const meta = {};
    if (methodKeys(options).includes('rating') || definition?.scope?.ratingMin)
      if (row.userMeta?.rating !== undefined) meta.rating = row.userMeta.rating;
    if (
      options.treeTarget === 'favorite' &&
      (options.snapshotClassificationTargets === true ||
        ['tree', 'logistic', 'svm', 'forest'].includes(options.method)) &&
      row.userMeta?.favorite !== undefined
    )
      meta.favorite = row.userMeta.favorite;
    if (Object.keys(meta).length) out.userMeta = meta;
    return out;
  });
}
export async function captureSnapshot(rows, options, definition = null) {
  if (!Array.isArray(rows) || rows.length > 10000)
    throw new AnalysisError('INVALID_SNAPSHOT', '入力は1万行以内にしてください');
  const projected = prepareDataset(projectSnapshotRows(rows, options, definition)).rows;
  const snapshot = {
    schemaVersion: 1,
    projectionVersion: 1,
    rows: projected,
    ids: [...new Set(projected.filter((r) => r?.id).map((r) => String(r.id)))].sort(),
    capturedAt: new Date().toISOString(),
    sourceAsOf: null,
  };
  snapshot.hash = await datasetFingerprint([
    { schemaVersion: 1, projectionVersion: 1, rows: projected },
  ]);
  return snapshot;
}
export async function validateSnapshot(value) {
  if (
    !value ||
    value.schemaVersion !== 1 ||
    value.projectionVersion !== 1 ||
    !Array.isArray(value.rows) ||
    value.rows.length > 10000 ||
    !Array.isArray(value.ids) ||
    !/^sha256:[a-f0-9]{64}$/.test(value.hash || '')
  )
    throw new AnalysisError('INVALID_SNAPSHOT', '入力データの形式・版を確認できません');
  const rows = prepareDataset(value.rows).rows;
  const allowed = new Set([
    ...BASE_KEYS,
    'views',
    'comments',
    'mylists',
    'likes',
    'duration',
    'published_at',
    'analyticsObserved',
    'tags',
    'uploader',
    'memberships',
    'userMeta',
  ]);
  const list = (x) =>
    Array.isArray(x) &&
    x.length <= 500 &&
    x.every((s) => typeof s === 'string' && s.length <= 1000);
  for (const r of rows) {
    if (r === null) continue;
    if (typeof r !== 'object' || Array.isArray(r) || Object.keys(r).some((k) => !allowed.has(k)))
      throw new AnalysisError('INVALID_SNAPSHOT', '対応しない入力列が含まれています');
    if (
      r.id != null &&
      (typeof r.id !== 'string' || (r.id && !/^(?:(?:sm|nm|so)?[0-9]+)$/.test(r.id)))
    )
      throw new AnalysisError('INVALID_SNAPSHOT', '動画IDの形式を確認してください');
    for (const key of ['title', 'status', 'uploader', 'published_at'])
      if (r[key] != null && (typeof r[key] !== 'string' || r[key].length > 20000))
        throw new AnalysisError('INVALID_SNAPSHOT', '文字列の入力列を確認してください');
    for (const key of ['views', 'comments', 'mylists', 'likes', 'duration'])
      if (r[key] != null && !['string', 'number', 'boolean'].includes(typeof r[key]))
        throw new AnalysisError('INVALID_SNAPSHOT', '数値の入力列を確認してください');
    if (
      r.tags != null &&
      !(
        (typeof r.tags === 'string' && r.tags.length <= 16384) ||
        (Array.isArray(r.tags) &&
          r.tags.length <= 100 &&
          r.tags.every((x) => typeof x === 'string' && x.length <= 1000))
      )
    )
      throw new AnalysisError('INVALID_SNAPSHOT', 'タグの形式を確認してください');
    if (
      r.memberships != null &&
      (!Array.isArray(r.memberships) ||
        r.memberships.length > 100 ||
        r.memberships.some(
          (p) =>
            !p ||
            typeof p.id !== 'string' ||
            p.id.length > 100 ||
            Object.keys(p).some((k) => !['id', 'name', 'present', 'added_at'].includes(k)) ||
            (p.name != null && (typeof p.name !== 'string' || p.name.length > 1000)) ||
            (p.present !== undefined && typeof p.present !== 'boolean') ||
            (p.added_at != null && typeof p.added_at !== 'string'),
        ))
    )
      throw new AnalysisError('INVALID_SNAPSHOT', '所属情報の形式を確認してください');
    if (
      r.userMeta &&
      Object.entries(r.userMeta).some(
        ([k, v]) => v != null && !['string', 'number', 'boolean'].includes(typeof v),
      )
    )
      throw new AnalysisError('INVALID_SNAPSHOT', '個人属性の形式を確認してください');
    const o = r.analyticsObserved;
    if (
      !o ||
      o.schemaVersion !== 1 ||
      !['voice', 'genre', 'mood', 'creator', 'producer'].every((k) => list(o[k])) ||
      !o.categories ||
      !['voice', 'genre', 'mood', 'tag', 'producer', 'uploader', 'playlist'].every(
        (k) => o.categories[k] === null || list(o.categories[k]),
      )
    )
      throw new AnalysisError('INVALID_SNAPSHOT', 'カテゴリ列の形式を確認できません');
    if (r.userMeta && Object.keys(r.userMeta).some((k) => !['rating', 'favorite'].includes(k)))
      throw new AnalysisError('INVALID_SNAPSHOT', '保存対象外の個人列が含まれています');
  }
  const hash = await datasetFingerprint([{ schemaVersion: 1, projectionVersion: 1, rows }]);
  const ids = [...new Set(rows.filter((r) => r?.id).map((r) => String(r.id)))].sort();
  if (hash !== value.hash || JSON.stringify(ids) !== JSON.stringify(value.ids))
    throw new AnalysisError('SNAPSHOT_CHANGED', '保存した入力のハッシュまたは動画IDが一致しません');
  if (typeof value.capturedAt !== 'string' || !Number.isFinite(Date.parse(value.capturedAt)))
    throw new AnalysisError('INVALID_SNAPSHOT', '取得日時を確認できません');
  return {
    schemaVersion: 1,
    projectionVersion: 1,
    rows,
    ids,
    hash,
    capturedAt: new Date(value.capturedAt).toISOString(),
    sourceAsOf:
      value.sourceAsOf === null
        ? null
        : typeof value.sourceAsOf === 'string' && Number.isFinite(Date.parse(value.sourceAsOf))
          ? new Date(value.sourceAsOf).toISOString()
          : null,
  };
}
