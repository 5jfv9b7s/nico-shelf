import { eligibleRows, valueFor, COUNT_METRICS } from '../data.js';
import {
  observedVoices as canonicalVoices,
  observedGenres as genreLabels,
  observedMoods as moodLabels,
} from '../observations.js';
import { array } from '../../../lib.js';
import { scatterExclusionReason } from '../../scatter-availability.js';
import { blockedLegacyFeatures } from '../core/leakage.js';
import { targetRecords, classificationNumeric } from '../classification-data.js';
import { AnalysisError } from '../core/contracts.js';
import { validateDefinition } from './definition.js';
import { classifierMethod, quantile } from './processing.js';
import { addDerived, ALL_METRICS, analysisMetricValue, blockedDatasetFeatures } from './derived.js';

export const CATEGORY_COLUMNS = Object.freeze({
  voice: '歌唱者',
  genre: '推定ジャンル',
  mood: '推定雰囲気',
  tag: '保存済みタグ',
  producer: '記録済みの作曲者・作り手',
  uploader: '投稿者',
  playlist: '所属マイリストID',
});
export function producerValues(row) {
  if (row?.analyticsObserved?.schemaVersion === 1) return row.analyticsObserved.producer;
  return [
    ...new Set(
      [
        ...array(row.producers),
        ...array(row.composers),
        ...String(row.userMeta?.verified_composer || '').split(/[,、;；\n/&＋+]+/),
      ]
        .filter((x) => typeof x === 'string' && x.trim())
        .map((x) => x.trim()),
    ),
  ];
}
export function categoryValues(row, key) {
  if (row?.analyticsObserved?.schemaVersion === 1) return row.analyticsObserved.categories[key];
  if (key === 'voice') {
    const values = canonicalVoices(row);
    return values.length || row.voices != null || row.tags != null || row.userMeta?.verified_voice
      ? values
      : null;
  }
  if (key === 'genre')
    return row.tags == null && row.genre == null && row.vocadb_tags == null
      ? null
      : genreLabels(row);
  if (key === 'mood')
    return row.tags == null && row.kind == null && row.vocadb_tags == null ? null : moodLabels(row);
  if (key === 'producer')
    return row.producers == null && row.composers == null && !row.userMeta?.verified_composer
      ? null
      : producerValues(row);
  if (key === 'uploader') return row.uploader ? [String(row.uploader)] : null;
  if (key === 'playlist')
    return Array.isArray(row.memberships)
      ? [...new Set(row.memberships.filter((p) => p.present !== false).map((p) => String(p.id)))]
      : null;
  return row.tags == null ? null : array(row.tags).filter((x) => typeof x === 'string');
}
export function registeredTime(row, playlist = '') {
  const values = (row.memberships || [])
    .filter((p) => p.present !== false && (!playlist || String(p.id) === playlist))
    .map((p) => Date.parse(p.added_at))
    .filter(Number.isFinite);
  return values.length ? Math.min(...values) : null;
}
const inPeriod = (time, from, to) =>
  Number.isFinite(time) &&
  (!from || time >= Date.parse(from + 'T00:00:00Z')) &&
  (!to || time < Date.parse(to + 'T00:00:00Z') + 86400000);
const includes = (values, query) =>
  (values || []).some((x) =>
    String(x)
      .normalize('NFKC')
      .toLocaleLowerCase()
      .includes(query.normalize('NFKC').toLocaleLowerCase()),
  );
export function datasetBlockedFeatures(options) {
  return blockedDatasetFeatures(options.treeTarget);
}
export function methodKeys(options) {
  return [
    ...new Set(
      options.method === 'rules'
        ? []
        : options.method === 'regression'
          ? [options.x, options.y]
          : options.method === 'multiple'
            ? [...options.features, options.y]
            : options.features,
    ),
  ].filter(
    (k) => !classifierMethod(options.method) || !datasetBlockedFeatures(options).includes(k),
  );
}
export function buildDataset(rows, options, definition) {
  const def = validateDefinition(definition, options.method),
    p = def.preprocessing,
    s = def.scope;
  const original = eligibleRows(rows, options),
    eligible = new Set(original.rows),
    seen = new Set(),
    audit = [],
    scoped = [];
  let targetMissing = new Set();
  if (classifierMethod(options.method)) {
    const target = targetRecords(original.rows, options);
    const ids = new Set(target.records.map((r) => r.row.id));
    targetMissing = new Set(original.rows.filter((r) => !ids.has(r.id)).map((r) => r.id));
  }
  const effective = structuredClone(options);
  if (p.transform !== 'method') effective.logCounts = p.transform === 'log-counts';
  if (
    p.scale !== 'method' ||
    p.transform !== 'method' ||
    p.categoryMin !== 3 ||
    p.categoryLimit !== 40
  )
    effective.datasetPreprocess = { ...p };
  if (
    effective.datasetPreprocess &&
    p.transform === 'method' &&
    ['tree', 'forest'].includes(options.method)
  )
    effective.logCounts = false;
  const keys = methodKeys(effective),
    blocked = classifierMethod(options.method)
      ? options.features.filter((k) => datasetBlockedFeatures(options).includes(k))
      : [];
  if (
    classifierMethod(options.method) &&
    options.features.includes('viewsPerDay') &&
    options.treeTarget === 'views'
  )
    throw new AnalysisError(
      'TARGET_LEAKAGE',
      '「再生数 / 経過日数」は分類対象の再生数に依存します。説明変数から外してください',
    );
  const dateMode = s.addedFrom || s.addedTo;
  for (const raw of rows) {
    let reason = '';
    if (!raw?.id || seen.has(raw.id)) reason = 'duplicate';
    else {
      seen.add(raw.id);
      if (!eligible.has(raw)) {
        const scopedOut =
          (options.playlists?.length &&
            !raw.memberships?.some(
              (m) => m.present !== false && options.playlists.includes(String(m.id)),
            )) ||
          (options.playlist &&
            !options.playlists?.length &&
            !raw.memberships?.some(
              (m) => m.present !== false && String(m.id) === String(options.playlist),
            )) ||
          (options.voice && !canonicalVoices(raw).includes(options.voice));
        reason = scopedOut ? 'scope' : scatterExclusionReason(raw) || 'scope';
      }
    }
    const row = addDerived(raw || {}, def.referenceDate);
    if (!reason) {
      if (
        (s.publishedFrom || s.publishedTo) &&
        !inPeriod(Date.parse(row.published_at), s.publishedFrom, s.publishedTo)
      )
        reason = 'published-period';
      else if (dateMode && !inPeriod(registeredTime(row, s.addedPlaylist), s.addedFrom, s.addedTo))
        reason = 'added-period';
      else if (s.tag && !includes(array(row.tags), s.tag)) reason = 'tag';
      else if (s.producer && !includes(producerValues(row), s.producer)) reason = 'producer';
      else if (s.uploader && !includes([row.uploader || ''], s.uploader)) reason = 'uploader';
      else if (
        s.ratingMin !== '' &&
        (analysisMetricValue(row, 'rating') === null ||
          analysisMetricValue(row, 'rating') < Number(s.ratingMin))
      )
        reason = 'rating';
      else if (
        s.viewsMin !== '' &&
        (analysisMetricValue(row, 'views') === null ||
          analysisMetricValue(row, 'views') < Number(s.viewsMin))
      )
        reason = 'views';
      else if (targetMissing.has(row.id) && p.missing === 'complete') reason = 'target-missing';
      else if (
        p.missing === 'complete' &&
        keys.some(
          (k) =>
            (classifierMethod(options.method)
              ? classificationNumeric(row, k)
              : analysisMetricValue(row, k)) === null,
        )
      )
        reason = 'complete-case';
    }
    audit.push({
      id: raw?.id || '',
      title: raw?.title || raw?.id || '',
      reason: reason || 'included',
    });
    if (!reason) scoped.push(row);
  }
  if (options.method === 'rules' && p.binning !== 'manual') {
    effective.ruleMode = 'apriori';
    for (const [key, field, extract, integer] of [
      ['views', 'ruleViewBins', (r) => analysisMetricValue(r, 'views'), false],
      [
        'published',
        'ruleYearBins',
        (r) => {
          const x = Date.parse(r.published_at);
          return Number.isFinite(x) ? new Date(x).getUTCFullYear() : null;
        },
        true,
      ],
      [
        'duration',
        'ruleDurationBins',
        (r) => (r.duration == null ? null : Number(r.duration)),
        false,
      ],
    ]) {
      if (!effective.ruleFields.includes(key)) continue;
      const values = scoped
        .map(extract)
        .filter((v) => v !== null && Number.isFinite(v) && v >= 0)
        .sort((a, b) => a - b);
      if (!values.length || values[0] === values.at(-1))
        throw new AnalysisError(
          'CONSTANT_BIN',
          '区間化する「' + ALL_METRICS[key].label + '」に異なる値が2つ以上必要です',
        );
      const limits = [
        ...new Set(
          Array.from({ length: p.binCount - 1 }, (_, i) =>
            p.binning === 'width'
              ? values[0] + ((values.at(-1) - values[0]) * (i + 1)) / p.binCount
              : quantile(values, (i + 1) / p.binCount),
          )
            .map((v) => (integer ? Math.ceil(v) : v))
            .filter((v) => v > values[0] && v <= values.at(-1) && v > 0),
        ),
      ];
      if (!limits.length)
        throw new AnalysisError(
          'CONSTANT_BIN',
          '区間を分けられません。区間数や数値範囲を変更してください',
        );
      effective[field] = limits.join(',');
    }
    effective.ruleConsequentItem = '';
  }
  const excluded = {};
  for (const a of audit)
    if (a.reason !== 'included') excluded[a.reason] = (excluded[a.reason] || 0) + 1;
  return {
    definition: def,
    rows: scoped,
    options: effective,
    keys,
    blocked,
    audit,
    excluded,
    total: rows.length,
  };
}
export function methodUse(dataset, result = null) {
  const missingNumeric = new Set(
    dataset.rows
      .filter((row) =>
        dataset.keys.some((k) => {
          const v = valueFor(row, k, dataset.options.logCounts);
          return v === null || !Number.isFinite(v);
        }),
      )
      .map((r) => r.id),
  );
  let ids;
  if (result?.predictions) ids = new Set(result.predictions.map((p) => p.id));
  else if (result?.points) ids = new Set(result.points.map((p) => p.id));
  else if (classifierMethod(dataset.options.method))
    ids = new Set(targetRecords(dataset.rows, dataset.options).records.map((r) => r.row.id));
  else if (dataset.options.method === 'correlation')
    ids = new Set(
      dataset.rows
        .filter((row) =>
          dataset.keys.some((k) => valueFor(row, k, dataset.options.logCounts) !== null),
        )
        .map((r) => r.id),
    );
  else if (dataset.options.method === 'rules') ids = new Set(dataset.rows.map((r) => r.id));
  else
    ids = new Set(
      dataset.rows
        .filter((row) =>
          dataset.keys.every((key) => valueFor(row, key, dataset.options.logCounts) !== null),
        )
        .map((r) => r.id),
    );
  return dataset.audit.map((a) => ({
    ...a,
    use:
      a.reason !== 'included'
        ? a.reason
        : ids.has(a.id)
          ? dataset.options.method === 'correlation'
            ? 'pairwise'
            : 'used'
          : dataset.options.method === 'correlation'
            ? 'no-observed'
            : classifierMethod(dataset.options.method)
              ? 'target-missing'
              : missingNumeric.has(a.id)
                ? 'missing-numeric'
                : result?.sampled
                  ? 'sampled-out'
                  : 'missing-numeric',
  }));
}
