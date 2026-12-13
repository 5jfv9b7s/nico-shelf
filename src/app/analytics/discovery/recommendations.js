import { csvParse } from '../../../lib.js';
import { csvCell } from '../../csv-export.js';
import { categoryValues } from '../datasets/builder.js';
import { availableForScatter as scatterEligible } from '../../scatter-availability.js';
import { datasetFingerprint, prepareDataset } from '../core/fingerprint.js';

export const CANDIDATE_LIMIT = 2000;
export const CANDIDATE_BYTES = 4 * 1024 * 1024;
export {
  RECOMMENDATION_FIELDS,
  recommendationConfig,
  recommendationDefaults,
} from './recommendation-state.js';
import { RECOMMENDATION_FIELDS, recommendationConfig } from './recommendation-state.js';
const fail = (message) => {
  throw new Error(message);
};
const idPattern = /^(?:sm|nm|so)[1-9]\d{0,11}$/;
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const text = (x, limit, name) =>
  typeof x === 'string' && x.length <= limit ? x : fail(name + 'の文字数・形式を確認してください');
function safeJson(value) {
  const json = prepareDataset([value], CANDIDATE_BYTES).rows[0];
  const walk = (v) => {
    if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        if (['__proto__', 'constructor', 'prototype'].includes(k)) fail('対応しないJSONキーです');
        walk(x);
      }
  };
  walk(json);
  return json;
}
export function validateRecommendationConfig(value) {
  const c = safeJson(value);
  if (
    !c ||
    !Array.isArray(c.fields) ||
    !c.fields.length ||
    c.fields.length > 4 ||
    new Set(c.fields).size !== c.fields.length ||
    c.fields.some((k) => !Object.hasOwn(RECOMMENDATION_FIELDS, k)) ||
    !Number.isFinite(c.diversity) ||
    c.diversity < 0 ||
    c.diversity > 0.8 ||
    !Number.isInteger(c.limit) ||
    c.limit < 1 ||
    c.limit > 100 ||
    typeof c.useLikes !== 'boolean'
  )
    fail('推薦条件を確認してください');
  return {
    playlistId: text(c.playlistId, 100, 'リストID'),
    fields: [...c.fields].sort(compare),
    diversity: c.diversity,
    limit: c.limit,
    useLikes: c.useLikes,
  };
}
export function validateCandidatePool(value) {
  const p = safeJson(value);
  if (
    !p ||
    p.format !== 'nico-shelf-candidates' ||
    p.schemaVersion !== 1 ||
    !Array.isArray(p.records) ||
    p.records.length > CANDIDATE_LIMIT
  )
    fail('候補は所定の形式で2000件以内にしてください');
  const source = text(p.source, 200, '入手元').trim();
  if (!source) fail('候補の入手元を記入してください');
  const records = p.records.map((r) => {
    if (
      !r ||
      !idPattern.test(r.id) ||
      !['public', 'private', 'deleted', 'unknown'].includes(r.status)
    )
      fail('動画IDまたはstatusを確認してください（public/private/deleted/unknown）');
    const x = { id: r.id, title: text(r.title ?? r.id, 1000, '曲名'), status: r.status };
    for (const k of ['voices', 'tags', 'producers']) {
      const a = r[k] ?? null;
      if (
        a !== null &&
        (!Array.isArray(a) ||
          a.length > 100 ||
          a.some((v) => typeof v !== 'string' || v.length > 200))
      )
        fail(k + 'は200字以内の文字列を100個以内にしてください');
      x[k] =
        a === null
          ? null
          : [
              ...new Set(
                a
                  .map((v) => {
                    const normalized = v.normalize('NFKC').trim();
                    if (normalized.length > 200) fail(k + 'は正規化後も200字以内にしてください');
                    return normalized;
                  })
                  .filter(Boolean),
              ),
            ].sort(compare);
    }
    x.uploader = r.uploader == null ? null : text(r.uploader, 200, '投稿者');
    return x;
  });
  return { format: p.format, schemaVersion: 1, source, records };
}
export function validateFeedback(input) {
  const value = safeJson(input);
  if (!Array.isArray(value) || value.length > CANDIDATE_LIMIT)
    fail('記録は2000件以内にしてください');
  const seen = new Set();
  return value
    .map((r) => {
      if (
        !r ||
        !idPattern.test(r.id) ||
        seen.has(r.id) ||
        !['like', 'dismiss', 'later'].includes(r.value) ||
        typeof r.updatedAt !== 'string' ||
        !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.updatedAt) ||
        !Number.isFinite(Date.parse(r.updatedAt)) ||
        new Date(r.updatedAt).toISOString() !== r.updatedAt
      )
        fail('曲への記録の形式を確認してください');
      seen.add(r.id);
      return { id: r.id, value: r.value, updatedAt: r.updatedAt };
    })
    .sort((a, b) => compare(a.id, b.id));
}
export function validateRecommendationBundle(value) {
  const p = safeJson(value);
  if (p?.format !== 'nico-shelf-recommendations' || p.schemaVersion !== 1)
    fail('候補・記録JSONの形式や版が対応していません');
  const pool = validateCandidatePool(p.pool),
    feedback = validateFeedback(p.feedback),
    config = validateRecommendationConfig(p.config);
  const ids = new Set(pool.records.map((r) => r.id));
  if (feedback.some((r) => !ids.has(r.id))) fail('候補に含まれない曲の記録があります');
  return { format: p.format, schemaVersion: 1, pool, feedback, config };
}
export function parseCandidates(input, source) {
  if (typeof input !== 'string' || new TextEncoder().encode(input).length > CANDIDATE_BYTES)
    fail('候補ファイルは4MB以内にしてください');
  const s = input.replace(/^\uFEFF/, '').trim();
  if (s.startsWith('{') || s.startsWith('[')) {
    let p;
    try {
      p = JSON.parse(s);
    } catch {
      fail('JSONを読み取れませんでした');
    }
    if (p?.format === 'nico-shelf-recommendations') return validateRecommendationBundle(p);
    return {
      pool: validateCandidatePool(
        Array.isArray(p)
          ? { format: 'nico-shelf-candidates', schemaVersion: 1, source, records: p }
          : p,
      ),
      feedback: [],
      config: recommendationConfig(),
    };
  }
  const rows = csvParse(s);
  const records = rows.map((r) => ({
    ...r,
    voices: r.voices ? r.voices.split('|') : null,
    tags: r.tags ? r.tags.split('|') : null,
    producers: r.producers ? r.producers.split('|') : null,
    uploader: r.uploader || null,
  }));
  return {
    pool: validateCandidatePool({
      format: 'nico-shelf-candidates',
      schemaVersion: 1,
      source,
      records,
    }),
    feedback: [],
    config: recommendationConfig(),
  };
}
export function recommendationBundle(state) {
  return validateRecommendationBundle({
    format: 'nico-shelf-recommendations',
    schemaVersion: 1,
    pool: state.pool,
    feedback: state.feedback,
    config: state.config,
  });
}
function tokens(row, fields) {
  return fields.flatMap((field) =>
    [
      ...new Set(
        (categoryValues(row, field) || [])
          .map((v) => String(v).normalize('NFKC').trim().slice(0, 200))
          .filter(Boolean),
      ),
    ]
      .slice(0, 100)
      .map((v) => JSON.stringify([field, v])),
  );
}
export async function rankCandidates(libraryInput, poolInput, configInput, feedbackInput = []) {
  if (!Array.isArray(libraryInput) || libraryInput.length > 10000)
    fail('ライブラリは1万曲以内にしてください');
  const library = prepareDataset(libraryInput).rows,
    pool = validateCandidatePool(poolInput),
    config = validateRecommendationConfig(configInput),
    feedback = validateFeedback(feedbackInput);
  const allIds = new Set(library.map((r) => r.id)),
    states = new Map(feedback.map((r) => [r.id, r.value]));
  const byId = new Map(),
    duplicate = new Set();
  for (const r of pool.records) {
    if (byId.has(r.id)) duplicate.add(r.id);
    else byId.set(r.id, r);
  }
  const counts = {
    input: pool.records.length,
    duplicate: pool.records.length - byId.size,
    registered: 0,
    unavailable: 0,
    dismissed: 0,
    noFeatures: 0,
    noOverlap: 0,
    eligible: 0,
    references: 0,
    referenceNoFeatures: 0,
    likedReferences: 0,
  };
  let references = [
    ...new Map(
      library
        .filter(
          (r) =>
            scatterEligible(r) &&
            (!config.playlistId ||
              r.memberships?.some(
                (p) => p.present !== false && String(p.id) === config.playlistId,
              )),
        )
        .map((r) => [r.id, r]),
    ).values(),
  ].sort((a, b) => compare(a.id, b.id));
  if (config.useLikes)
    for (const r of [...byId.values()].sort((a, b) => compare(a.id, b.id)))
      if (
        states.get(r.id) === 'like' &&
        r.status === 'public' &&
        !duplicate.has(r.id) &&
        !allIds.has(r.id)
      ) {
        references.push(r);
        counts.likedReferences++;
      }
  if (references.length > 3000) fail('比較基準は3000曲以内に絞ってください');
  const projected = [];
  let incidences = 0;
  for (const row of references) {
    const t = tokens(row, config.fields);
    incidences += t.length;
    if (incidences > 200000) fail('比較基準のカテゴリが多すぎます。属性や曲数を減らしてください');
    projected.push(t);
  }
  counts.references = references.length;
  counts.referenceNoFeatures = projected.filter((t) => !t.length).length;
  const fitted = projected.filter((t) => t.length),
    df = new Map();
  for (const t of fitted) for (const k of t) df.set(k, (df.get(k) || 0) + 1);
  if (df.size > 30000) fail('比較基準のカテゴリ種類が多すぎます。属性や曲数を減らしてください');
  const vocab = [...df].sort((a, b) => b[1] - a[1] || compare(a[0], b[0])).slice(0, 1500);
  const weights = new Map(vocab.map(([k, n]) => [k, Math.log((1 + fitted.length) / (1 + n)) + 1]));
  let operations = 0;
  const charge = (n) => {
    operations += n;
    if (operations > 50000000) fail('計算量の上限です。候補数・表示件数を減らしてください');
  };
  const vector = (t) => {
    const a = t.filter((k) => weights.has(k)).map((k) => [k, weights.get(k)]),
      norm = Math.hypot(...a.map(([, v]) => v));
    return new Map(a.map(([k, v]) => [k, v / norm]));
  };
  const dot = (a, b) => {
    charge(Math.min(a.size, b.size));
    if (a.size > b.size) [a, b] = [b, a];
    let s = 0;
    for (const [k, v] of a) s += v * (b.get(k) || 0);
    return Math.max(0, Math.min(1, s));
  };
  const center = new Map();
  for (const t of fitted)
    for (const [k, v] of vector(t)) center.set(k, (center.get(k) || 0) + v / fitted.length);
  const norm = Math.hypot(...center.values());
  for (const [k, v] of center) center.set(k, v / norm);
  const ready = [];
  for (const r of byId.values()) {
    if (allIds.has(r.id)) {
      counts.registered++;
      continue;
    }
    // Conflicting/duplicate records are excluded conservatively, including public/private conflicts.
    if (duplicate.has(r.id) || r.status !== 'public') {
      counts.unavailable++;
      continue;
    }
    if (states.get(r.id) === 'dismiss') {
      counts.dismissed++;
      continue;
    }
    const t = tokens(r, config.fields),
      v = vector(t);
    if (!t.length) {
      counts.noFeatures++;
      continue;
    }
    if (!v.size || !center.size) {
      counts.noOverlap++;
      continue;
    }
    const relevance = dot(v, center);
    if (relevance <= 0) {
      counts.noOverlap++;
      continue;
    }
    const reasons = [...v]
      .map(([k, w]) => ({
        field: JSON.parse(k)[0],
        value: JSON.parse(k)[1],
        contribution: w * (center.get(k) || 0),
      }))
      .sort((a, b) => b.contribution - a.contribution || compare(a.value, b.value))
      .slice(0, 3);
    ready.push({
      id: r.id,
      title: r.title,
      relevance,
      reasons,
      unknownItems: t.filter((k) => !weights.has(k)).length,
      feedback: states.get(r.id) || '',
      v,
      redundancy: 0,
    });
  }
  ready.sort((a, b) => b.relevance - a.relevance || compare(a.id, b.id));
  counts.eligible = ready.length;
  const baseline = ready.slice(0, config.limit).map((r) => r.id),
    baseRanks = new Map(ready.map((r, i) => [r.id, i + 1]));
  const remaining = [...ready],
    selected = [];
  while (remaining.length && selected.length < config.limit) {
    remaining.sort(
      (a, b) =>
        (1 - config.diversity) * b.relevance -
          config.diversity * b.redundancy -
          ((1 - config.diversity) * a.relevance - config.diversity * a.redundancy) ||
        compare(a.id, b.id),
    );
    const next = remaining.shift();
    const selectionScore =
      (1 - config.diversity) * next.relevance - config.diversity * next.redundancy;
    selected.push({ ...next, selectionScore, baselineRank: baseRanks.get(next.id) });
    for (const r of remaining) r.redundancy = Math.max(r.redundancy, dot(r.v, next.v));
  }
  const records = selected.map(({ v, ...r }, i) => ({ ...r, rank: i + 1 }));
  const meanSimilarity = records.length
    ? records.reduce((s, r) => s + r.relevance, 0) / records.length
    : null;
  const categoryCoverage = new Set(selected.flatMap((r) => [...r.v.keys()]));
  const baselineSet = new Set(baseline),
    overlap = records.filter((r) => baselineSet.has(r.id)).length;
  return {
    schemaVersion: 1,
    methodVersion: 1,
    config,
    source: pool.source,
    inputHash: await datasetFingerprint([library, pool, config, feedback]),
    counts,
    vocabulary: {
      size: weights.size,
      truncated: Math.max(0, df.size - weights.size),
      fittedSongs: fitted.length,
    },
    records,
    baseline,
    comparison: {
      overlap,
      meanSimilarity,
      coveredFeatures: categoryCoverage.size,
      relevanceOnlyMean: baseline.length
        ? baseline.reduce((s, id) => s + ready.find((r) => r.id === id).relevance, 0) /
          baseline.length
        : null,
    },
    reason: !fitted.length
      ? '比較基準に取得済みのカテゴリがありません'
      : !ready.length
        ? '比較できる未登録候補がありません'
        : '',
    operations,
    warnings: [
      '候補の公開状態は入力者の申告で、ニコニコへの再確認はしていません。',
      '数値はメタデータの類似度です。好きになる確率・音の近さ・曲の品質ではありません。',
      '未登録を嫌いのラベルにせず、未評価は未評価のまま扱います。',
    ],
  };
}
export function recommendationCsv(result) {
  return (
    '\uFEFF' +
    [
      [
        '順位',
        '動画ID',
        '曲名',
        '類似度',
        '多様性調整後の選択値',
        '類似度のみの順位',
        '共通点',
        '記録',
        '入手元',
      ],
      ...result.records.map((r) => [
        r.rank,
        r.id,
        r.title,
        r.relevance,
        r.selectionScore,
        r.baselineRank,
        r.reasons.map((x) => RECOMMENDATION_FIELDS[x.field] + ':' + x.value).join(' / '),
        r.feedback,
        result.source,
      ]),
    ]
      .map((r) => r.map(csvCell).join(','))
      .join('\r\n') +
    '\r\n'
  );
}
