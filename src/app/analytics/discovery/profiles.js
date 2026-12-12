import { categoryData, compareId, charge } from '../exploration/categories.js';

import { valueFor } from '../data.js';
export const DAY = 86400000;
export function observedTime(value) {
  if (
    typeof value !== 'string' ||
    !/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  )
    return null;
  const time = Date.parse(value),
    day = value.slice(0, 10);
  return Number.isFinite(time) &&
    new Date(Date.parse(day + 'T00:00:00Z')).toISOString().slice(0, 10) === day
    ? time
    : null;
}
export function confirmedRegistration(row, playlist = '') {
  const times = (row.memberships || [])
    .filter((p) => p.present !== false && (!playlist || String(p.id) === playlist))
    .map((p) => observedTime(p.added_at))
    .filter((v) => v !== null);
  return times.length ? Math.min(...times) : null;
}
export const referenceEnd = (date) => Date.parse(date + 'T00:00:00+09:00') + DAY;
export function categoryDistribution(data) {
  const map = new Map();
  let labeled = 0,
    unknown = 0,
    empty = 0;
  for (const r of data) {
    if (r.values === null) {
      unknown++;
      continue;
    }
    if (!r.values.length) {
      empty++;
      continue;
    }
    labeled++;
    for (const key of r.values) {
      if (!map.has(key)) map.set(key, { key, count: 0, weight: 0 });
      const v = map.get(key);
      v.count++;
      v.weight += 1 / r.values.length;
    }
  }
  const items = [...map.values()].map((v) => ({
    ...v,
    share: data.length ? v.count / data.length : 0,
    mass: labeled ? v.weight / labeled : 0,
  }));
  const entropy = labeled
    ? Math.max(0, -items.reduce((s, v) => s + (v.mass > 0 ? v.mass * Math.log2(v.mass) : 0), 0))
    : null;
  return { n: data.length, labeled, unknown, empty, items, entropy };
}
export function jsDistance(a, b) {
  const sum = (x) => x.reduce((s, v) => s + v, 0);
  if (
    !a.length ||
    a.length !== b.length ||
    [...a, ...b].some((v) => !Number.isFinite(v) || v < 0) ||
    !(sum(a) > 0 && sum(b) > 0)
  )
    return null;
  const sa = sum(a),
    sb = sum(b);
  let divergence = 0;
  for (let i = 0; i < a.length; i++) {
    const p = a[i] / sa,
      q = b[i] / sb,
      m = (p + q) / 2;
    if (p) divergence += (p * Math.log2(p / m)) / 2;
    if (q) divergence += (q * Math.log2(q / m)) / 2;
  }
  return Math.sqrt(Math.max(0, Math.min(1, divergence)));
}
export function distributionDistance(a, b) {
  const keys = [...new Set([...a.items, ...b.items].map((v) => v.key))].sort(compareId),
    aa = new Map(a.items.map((v) => [v.key, v.mass])),
    bb = new Map(b.items.map((v) => [v.key, v.mass]));
  return jsDistance(
    keys.map((k) => aa.get(k) || 0),
    keys.map((k) => bb.get(k) || 0),
  );
}
const inList = (r, id) =>
  !id || (r.memberships || []).some((p) => p.present !== false && String(p.id) === id);
export function profileAnalysis(rows, p, options, budget) {
  const scoped = rows.filter((r) => inList(r, p.playlistId));
  if (!scoped.length) throw Error('選択したマイリストの曲が分析対象にありません');
  const all = categoryData(rows, p.field),
    selected = categoryData(scoped, p.field);
  charge(
    budget,
    [...all, ...selected].reduce((s, r) => s + (r.values?.length || 0) + 1, 0) +
      rows.length * options.features.length,
  );
  const baseline = categoryDistribution(all),
    cohort = categoryDistribution(selected),
    baseMap = new Map(baseline.items.map((v) => [v.key, v]));
  charge(budget, cohort.items.length * Math.ceil(Math.log2(cohort.items.length + 1)));
  const top = cohort.items
      .sort((a, b) => b.count - a.count || compareId(a.key, b.key))
      .slice(0, p.maxItems),
    idsByKey = new Map(top.map((v) => [v.key, []]));
  for (const r of selected)
    for (const v of r.values || []) if (idsByKey.has(v)) idsByKey.get(v).push(r.id);
  const items = top
    .map((v) => ({
      ...v,
      label: selected[0]?.labels.get(v.key)
        ? selected[0].labels.get(v.key) + '（' + v.key + '）'
        : v.key,
      baselineCount: baseMap.get(v.key)?.count || 0,
      baselineShare: baseMap.get(v.key)?.share || 0,
      lift: baseMap.get(v.key)?.share ? v.share / baseMap.get(v.key).share : null,
      ids: idsByKey.get(v.key),
    }))
    .sort((a, b) => b.count - a.count || compareId(a.key, b.key));
  const numeric = options.features.map((key) => {
    const v = scoped
      .map((r) => valueFor(r, key, false))
      .filter((x) => x !== null && Number.isFinite(x))
      .sort((a, b) => a - b);
    return {
      key,
      n: v.length,
      missing: scoped.length - v.length,
      min: v[0] ?? null,
      max: v.at(-1) ?? null,
      median: v.length
        ? (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2
        : null,
      mean: v.length ? v.reduce((s, x) => s + x, 0) / v.length : null,
    };
  });

  return {
    ids: scoped.map((r) => r.id),
    field: p.field,
    playlistId: p.playlistId,
    cohort: {
      n: cohort.n,
      labeled: cohort.labeled,
      unknown: cohort.unknown,
      empty: cohort.empty,
      entropy: cohort.entropy,
    },
    baseline: {
      n: baseline.n,
      labeled: baseline.labeled,
      unknown: baseline.unknown,
      empty: baseline.empty,
      entropy: baseline.entropy,
    },
    distance: distributionDistance(cohort, baseline),
    items,
    omitted: Math.max(0, cohort.items.length - items.length),
    numeric,
    summary:
      '比較基準は現在の分析対象全体。出現率は曲数を分母とし、多値では合計100%を超えます。多様性とJS距離は1曲の重みをラベルへ等分した構成比で計算します。好みの強さや聴取履歴を推定しません',
  };
}
export function rediscoverAnalysis(rows, p, budget) {
  const end = referenceEnd(p.referenceDate),
    recentStart = end - p.recentDays * DAY,
    oldEnd = end - p.oldDays * DAY;
  const timed = rows.map((r) => ({ row: r, time: confirmedRegistration(r, p.playlistId) })),
    unknown = timed.filter((r) => r.time === null).length,
    future = timed.filter((r) => r.time !== null && r.time >= end).length;
  const recent = timed.filter((r) => r.time !== null && r.time >= recentStart && r.time < end),
    older = timed.filter((r) => r.time !== null && r.time < oldEnd),
    profile = categoryDistribution(
      categoryData(
        recent.map((r) => r.row),
        p.field,
      ),
    );
  const weights = new Map(profile.items.map((v) => [v.key, v.mass])),
    norm = Math.sqrt(profile.items.reduce((s, v) => s + v.mass ** 2, 0)),
    categories = categoryData(
      older.map((r) => r.row),
      p.field,
    ),
    records = [];
  let unclassified = 0;
  for (let i = 0; i < older.length; i++) {
    const v = categories[i].values;
    if (!v?.length) {
      unclassified++;
      continue;
    }
    if (!norm) continue;
    charge(budget, v.length + 1);
    const shared = v.filter((k) => weights.has(k)),
      score = shared.reduce((s, k) => s + weights.get(k), 0) / (Math.sqrt(v.length) * norm);
    if (score > 0)
      records.push({
        id: older[i].row.id,
        score: Math.min(1, score),
        registeredAt: new Date(older[i].time).toISOString(),
        ageDays: Math.floor((end - older[i].time) / DAY),
        sharedCategories: shared.sort((a, b) => weights.get(b) - weights.get(a) || compareId(a, b)),
      });
  }
  records.sort(
    (a, b) =>
      b.score - a.score || compareId(a.registeredAt, b.registeredAt) || compareId(a.id, b.id),
  );
  const ranked = records.slice(0, p.limit);
  return {
    ids: ranked.map((r) => r.id),
    records: ranked,
    field: p.field,
    referenceDate: p.referenceDate,
    recentDays: p.recentDays,
    oldDays: p.oldDays,
    counts: {
      input: rows.length,
      unknown,
      future,
      recent: recent.length,
      recentClassified: profile.labeled,
      recentUnknown: profile.unknown,
      recentEmpty: profile.empty,
      older: older.length,
      unclassified,
      matches: records.length,
    },
    profile: profile.items.sort((a, b) => b.mass - a.mass || compareId(a.key, b.key)).slice(0, 50),
    reason: !recent.length
      ? '最近の期間に実登録日時を確認できる曲がありません'
      : !norm
        ? '最近の期間に比較可能なカテゴリ情報がありません'
        : !older.length
          ? '過去候補の期間に実登録日時を確認できる曲がありません'
          : !ranked.length
            ? '最近の構成と共通カテゴリを持つ過去候補がありません'
            : '',
    summary:
      '最近の実登録期間の構成と、過去の登録曲のカテゴリをcosineで比較します。登録日は最初に確認できる所属日時（リスト指定時はそのリスト）です。聴いた時期や好きになる確率ではありません。未取得日時を名前・順番から補いません',
  };
}
export function timelineAnalysis(rows, p, budget) {
  const end = referenceEnd(p.referenceDate),
    timed = rows.map((row) => ({
      row,
      time:
        p.timeSource === 'registered'
          ? confirmedRegistration(row, p.playlistId)
          : observedTime(row.published_at),
    }));
  const counts = {
    input: rows.length,
    unknown: timed.filter((r) => r.time === null).length,
    future: timed.filter((r) => r.time !== null && r.time >= end).length,
  };
  const valid = timed.filter((r) => r.time !== null && r.time < end),
    bin = (t) =>
      Math.floor(
        (new Date(t + 9 * 3600000).getUTCFullYear() * 12 +
          new Date(t + 9 * 3600000).getUTCMonth()) /
          p.binMonths,
      );
  const indices = valid.map((r) => bin(r.time)),
    windows = [];
  if (indices.length) {
    const first = Math.min(...indices),
      last = Math.max(...indices);
    if (last - first + 1 > 120)
      throw Error('期間が120区間を超えます。期間幅を広げるか対象を絞ってください');
    let previous = null;
    for (let k = first; k <= last; k++) {
      const selected = valid.filter((r) => bin(r.time) === k),
        data = categoryData(
          selected.map((r) => r.row),
          p.field,
        ),
        distribution = categoryDistribution(data),
        month = k * p.binMonths,
        year = Math.floor(month / 12),
        m = month % 12;
      const label = year + '年' + String(m + 1).padStart(2, '0') + '月〜',
        distance =
          previous && previous.labeled >= p.minWindow && distribution.labeled >= p.minWindow
            ? distributionDistance(previous, distribution)
            : null;
      windows.push({
        label,
        ids: selected.map((r) => r.row.id),
        n: distribution.n,
        labeled: distribution.labeled,
        unknown: distribution.unknown,
        empty: distribution.empty,
        entropy: distribution.entropy,
        distance,
        reason: distance === null ? (previous ? '曲数不足またはカテゴリなし' : '最初の期間') : '',
      });
      previous = distribution;
      charge(budget, selected.length + 1);
    }
  }
  return {
    ids: valid.map((r) => r.row.id),
    windows,
    counts,
    field: p.field,
    timeSource: p.timeSource,
    referenceDate: p.referenceDate,
    binMonths: p.binMonths,
    minWindow: p.minWindow,
    summary:
      'JSTの暦で区間化し、空の期間も表示。Shannon entropyと隣接期間のJS距離（底2・0〜1）を記録します。構成の違いであり変化点の検定ではありません。登録日不明を投稿日へ自動置換せず、投稿日時へ切り替えた場合は聴取時期と区別してください',
  };
}
