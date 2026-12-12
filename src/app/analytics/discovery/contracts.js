import { NEW_METHODS } from './config.js';
import { CATEGORY_FIELDS } from '../exploration/config.js';
export function discoveryIds(kind, d, mode, index, limit) {
  if (kind === 'dbscan') {
    if (!['group', 'noise'].includes(mode)) throw Error('密集群またはノイズを選択してください');
    if (mode === 'group' && index >= d.groupCount) throw Error('密集群の番号が範囲外です');
    return d.records.filter((r) => r.group === (mode === 'noise' ? -1 : index)).map((r) => r.id);
  }
  if (kind === 'mca') {
    if (mode !== 'category' || !d.items[index]) throw Error('MCAカテゴリの番号を確認してください');
    return d.assignments.filter((r) => r.columns.includes(index)).map((r) => r.id);
  }
  if (kind === 'profile') {
    if (mode !== 'category' || !d.items[index])
      throw Error('プロファイルのカテゴリを選択してください');
    return d.items[index].ids;
  }
  if (kind === 'timeline') {
    if (
      !d.counts ||
      ['input', 'unknown', 'future'].some((k) => !integer(d.counts[k], 3000)) ||
      !text(d.referenceDate)
    )
      fail();
    if (mode !== 'window' || !d.windows[index]) throw Error('期間の番号を確認してください');
    return d.windows[index].ids;
  }
  if (['rediscover', 'supporters'].includes(kind)) {
    if (mode !== 'rank') throw Error('候補の順位を選択してください');
    return d.records.slice(0, limit).map((r) => r.id);
  }
  return null;
}
export function validateDiscoveryData(kind, d) {
  if (!NEW_METHODS.some((m) => m.id === kind)) return;
  const fail = () => {
      throw Error('発見・追加探索の成果物を確認できません');
    },
    number = (v) => typeof v === 'number' && Number.isFinite(v),
    integer = (v, max = 10000000) => Number.isSafeInteger(v) && v >= 0 && v <= max,
    text = (v) => typeof v === 'string' && v.length <= 2000,
    nullable = (v) => v === null || number(v),
    prob = (v) => number(v) && v >= 0 && v <= 1.00000001;
  if (
    !d ||
    !Array.isArray(d.ids) ||
    d.ids.length > 3000 ||
    new Set(d.ids).size !== d.ids.length ||
    !text(d.summary)
  )
    fail();
  const ids = new Set(d.ids),
    list = (v) =>
      Array.isArray(v) &&
      v.length <= 3000 &&
      new Set(v).size === v.length &&
      v.every((id) => ids.has(id));
  if (d.dropped !== undefined && !integer(d.dropped, 3000)) fail();
  const records = () => {
    if (!Array.isArray(d.records) || !list(d.records.map((r) => r.id))) fail();
  };
  if (kind === 'dbscan') {
    records();
    if (
      d.records.length !== d.ids.length ||
      !integer(d.groupCount, 1500) ||
      !integer(d.noise, 3000) ||
      !number(d.eps) ||
      d.eps <= 0 ||
      d.eps > 100 ||
      !integer(d.minPts, 50) ||
      d.minPts < 2 ||
      !Array.isArray(d.keys) ||
      d.keys.some((v) => !text(v))
    )
      fail();
    if (
      d.records.some(
        (r) =>
          !Number.isInteger(r.group) ||
          r.group < -1 ||
          r.group >= d.groupCount ||
          !['core', 'border', 'noise'].includes(r.role) ||
          !integer(r.neighbors, 3000) ||
          !number(r.kDistance) ||
          r.kDistance < 0 ||
          !number(r.x) ||
          !number(r.y) ||
          (r.group === -1) !== (r.role === 'noise'),
      )
    )
      fail();
    if (d.noise !== d.records.filter((r) => r.group < 0).length) fail();
  }
  if (kind === 'mca') {
    if (
      !Array.isArray(d.items) ||
      d.items.length > 60 ||
      d.items.some(
        (v) => !text(v.label) || !text(v.key) || !Object.hasOwn(CATEGORY_FIELDS, v.field),
      ) ||
      !Array.isArray(d.assignments) ||
      !list(d.assignments.map((r) => r.id)) ||
      d.assignments.length !== d.ids.length ||
      !d.model ||
      !integer(d.omitted)
    )
      fail();
    const m = d.model;
    if (
      !Number.isInteger(m.dimensions) ||
      m.dimensions < 1 ||
      m.dimensions > 8 ||
      !number(m.inertia) ||
      m.inertia <= 0 ||
      !Array.isArray(d.keys) ||
      d.keys.length !== m.dimensions ||
      !Array.isArray(d.values) ||
      d.values.length !== d.ids.length ||
      d.values.some(
        (r) => !Array.isArray(r) || r.length !== m.dimensions || r.some((v) => !number(v)),
      )
    )
      fail();
    for (const [v, n] of [
      [m.columnCoordinates, d.items.length],
      [m.contributions, d.items.length],
    ])
      if (
        !Array.isArray(v) ||
        v.length !== n ||
        v.some((r) => !Array.isArray(r) || r.length !== m.dimensions || r.some((x) => !number(x)))
      )
        fail();
    if (
      !Array.isArray(m.masses) ||
      m.masses.length !== d.items.length ||
      m.masses.some((v) => !prob(v) || v <= 0) ||
      !Array.isArray(m.explained) ||
      m.explained.length !== m.dimensions ||
      m.explained.some((v) => !number(v) || v < 0 || v > 1.00000001) ||
      d.assignments.some(
        (r) =>
          !Array.isArray(r.columns) ||
          !r.columns.length ||
          new Set(r.columns).size !== r.columns.length ||
          r.columns.some((v) => !integer(v, 59) || v >= d.items.length),
      )
    )
      fail();
  }
  if (kind === 'profile') {
    for (const s of [d.cohort, d.baseline])
      if (
        !s ||
        !integer(s.n, 3000) ||
        !integer(s.labeled, 3000) ||
        !integer(s.unknown, 3000) ||
        !integer(s.empty, 3000) ||
        s.labeled + s.unknown + s.empty !== s.n ||
        !(s.entropy === null || (number(s.entropy) && s.entropy >= 0 && s.entropy <= 32))
      )
        fail();
    if (
      d.cohort.n !== d.ids.length ||
      !(d.distance === null || prob(d.distance)) ||
      !integer(d.omitted) ||
      !Object.hasOwn(CATEGORY_FIELDS, d.field) ||
      !Array.isArray(d.items) ||
      d.items.length > 50 ||
      d.items.some(
        (v) =>
          !text(v.label) ||
          !list(v.ids) ||
          !integer(v.count, 3000) ||
          v.count !== v.ids.length ||
          !prob(v.share) ||
          !prob(v.mass) ||
          !prob(v.baselineShare) ||
          !integer(v.baselineCount, 3000) ||
          !nullable(v.lift),
      ) ||
      !Array.isArray(d.numeric) ||
      d.numeric.length > 13 ||
      d.numeric.some(
        (v) =>
          !text(v.key) ||
          !integer(v.n, 3000) ||
          !integer(v.missing, 3000) ||
          [v.min, v.max, v.median, v.mean].some((x) => !nullable(x)),
      )
    )
      fail();
  }
  if (kind === 'rediscover') {
    if (
      !d.counts ||
      [
        'input',
        'unknown',
        'future',
        'recent',
        'recentClassified',
        'recentUnknown',
        'recentEmpty',
        'older',
        'unclassified',
        'matches',
      ].some((k) => !integer(d.counts[k], 3000))
    )
      fail();
    if (
      d.counts.recentClassified + d.counts.recentUnknown + d.counts.recentEmpty !==
      d.counts.recent
    )
      fail();
    records();
    if (
      d.records.length > 100 ||
      !d.counts ||
      Object.values(d.counts).some((v) => !integer(v, 3000)) ||
      !text(d.reason) ||
      !Object.hasOwn(CATEGORY_FIELDS, d.field) ||
      !text(d.referenceDate) ||
      !integer(d.recentDays, 3650) ||
      !integer(d.oldDays, 10000) ||
      !Array.isArray(d.profile) ||
      d.profile.length > 50 ||
      d.profile.some((v) => !text(v.key) || !prob(v.mass) || !integer(v.count, 3000))
    )
      fail();
    if (
      d.records.some(
        (r) =>
          !number(r.score) ||
          r.score < 0 ||
          r.score > 1 ||
          !text(r.registeredAt) ||
          !Number.isFinite(Date.parse(r.registeredAt)) ||
          !integer(r.ageDays, 100000) ||
          !Array.isArray(r.sharedCategories) ||
          r.sharedCategories.length > 500 ||
          r.sharedCategories.some((v) => !text(v)),
      )
    )
      fail();
  }
  if (kind === 'timeline') {
    if (
      !d.counts ||
      ['input', 'unknown', 'future'].some((k) => !integer(d.counts[k], 3000)) ||
      !text(d.referenceDate)
    )
      fail();
    if (
      !d.counts ||
      Object.values(d.counts).some((v) => !integer(v, 3000)) ||
      !Array.isArray(d.windows) ||
      d.windows.length > 120 ||
      !['registered', 'published'].includes(d.timeSource) ||
      !integer(d.binMonths, 12) ||
      !integer(d.minWindow, 100) ||
      !Object.hasOwn(CATEGORY_FIELDS, d.field)
    )
      fail();
    if (
      d.windows.some(
        (w) =>
          !text(w.label) ||
          !list(w.ids) ||
          !integer(w.n, 3000) ||
          w.n !== w.ids.length ||
          !integer(w.labeled, 3000) ||
          !integer(w.unknown, 3000) ||
          !integer(w.empty, 3000) ||
          w.labeled + w.unknown + w.empty !== w.n ||
          !(w.entropy === null || (number(w.entropy) && w.entropy >= 0 && w.entropy <= 32)) ||
          !(w.distance === null || prob(w.distance)) ||
          !text(w.reason),
      )
    )
      fail();
    const all = d.windows.flatMap((w) => w.ids);
    if (all.length !== d.ids.length || new Set(all).size !== all.length) fail();
  }
  if (kind === 'supporters') {
    if (
      !d.excluded ||
      ['metadata', 'views', 'age'].some((k) => !integer(d.excluded[k], 3000)) ||
      !text(d.referenceDate)
    )
      fail();
    records();
    if (
      d.records.length > 100 ||
      !d.excluded ||
      Object.values(d.excluded).some((v) => !integer(v, 3000)) ||
      !['mylists', 'comments', 'likes'].includes(d.reaction) ||
      !d.model ||
      d.model.n !== d.ids.length ||
      !text(d.model.warning) ||
      [d.model.r2, d.model.adjustedR2, d.model.rmse, d.model.condition].some((v) => !number(v)) ||
      !Array.isArray(d.model.coefficients) ||
      d.model.coefficients.length !== 3 ||
      d.model.coefficients.some((v) => !number(v.value))
    )
      fail();
    if (
      d.records.some(
        (r) =>
          [r.views, r.reaction, r.actualLog, r.fittedLog, r.residual].some((v) => !number(v)) ||
          r.residual <= 0 ||
          !integer(r.ageDays, 100000),
      )
    )
      fail();
  }
}
export function discoveryCsv(kind, d) {
  if (kind === 'profile')
    return d.items.map((v) => ({
      category: v.label,
      count: v.count,
      share: v.share,
      mass: v.mass,
      baselineCount: v.baselineCount,
      baselineShare: v.baselineShare,
      lift: v.lift,
      ids: v.ids,
    }));
  if (kind === 'timeline')
    return d.windows.map((v) => ({
      period: v.label,
      count: v.n,
      knownCategory: v.labeled,
      unknownCategory: v.unknown,
      emptyCategory: v.empty,
      entropy: v.entropy,
      jsDistance: v.distance,
      reason: v.reason,
      ids: v.ids,
    }));
  if (kind === 'mca')
    return [
      ...d.ids.map((id, i) => ({ type: 'song', id, coordinates: d.values[i] })),
      ...d.items.map((v, i) => ({
        type: 'category',
        field: v.field,
        label: v.label,
        mass: d.model.masses[i],
        coordinates: d.model.columnCoordinates[i],
        contributions: d.model.contributions[i],
      })),
    ];
  return null;
}
