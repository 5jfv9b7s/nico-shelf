import { compareId, charge } from '../exploration/categories.js';
import { standardize } from '../numeric.js';
/** Deterministic ID order; eps includes its boundary and minPts includes self. No n² cache. */
export function densityClusters(values, eps, minPts, budget) {
  const n = values.length,
    d = values[0]?.length;
  if (
    n < 2 ||
    n > 3000 ||
    !d ||
    d > 13 ||
    values.some((r) => r.length !== d || r.some((v) => !Number.isFinite(v))) ||
    !Number.isInteger(minPts) ||
    minPts < 2 ||
    minPts > Math.min(n, 50) ||
    !(eps > 0 && eps <= 100)
  )
    throw Error('DBSCANの曲数・半径・最低曲数を確認してください');
  const labels = Array(n).fill(-2),
    visited = Array(n).fill(false),
    counts = Array(n).fill(0),
    kDistances = Array(n).fill(0),
    core = Array(n).fill(false);
  function region(i) {
    const ids = [],
      distances = [];
    charge(budget, n * (d + 1));
    for (let j = 0; j < n; j++) {
      let s = 0;
      for (let k = 0; k < d; k++) s += (values[i][k] - values[j][k]) ** 2;
      if (!Number.isFinite(s)) throw Error('距離が有限値の範囲を超えています');
      if (s <= eps ** 2) ids.push(j);
      distances.push(s);
    }
    distances.sort((a, b) => a - b);
    counts[i] = ids.length;
    kDistances[i] = Math.sqrt(distances[minPts - 1]);
    core[i] = ids.length >= minPts;
    return ids;
  }
  let groups = 0;
  for (let i = 0; i < n; i++) {
    if (visited[i]) continue;
    visited[i] = true;
    const neighbors = region(i);
    if (!core[i]) {
      labels[i] = -1;
      continue;
    }
    labels[i] = groups;
    const queue = [...neighbors],
      queued = new Set(queue);
    for (let q = 0; q < queue.length; q++) {
      const j = queue[q];
      if (!visited[j]) {
        visited[j] = true;
        const near = region(j);
        if (core[j])
          for (const k of near)
            if (!queued.has(k)) {
              queued.add(k);
              queue.push(k);
            }
      }
      if (labels[j] < 0) labels[j] = groups;
    }
    groups++;
  }
  return { labels, counts, kDistances, core, groups };
}
export function dbscanAnalysis(data, p, budget) {
  const order = data.ids.map((_, i) => i).sort((a, b) => compareId(data.ids[a], data.ids[b])),
    raw = order.map((i) => data.values[i]);
  const scaling =
    p.scale === 'standard'
      ? standardize(raw)
      : { values: raw, kept: data.keys.map((_, i) => i), means: [], scales: [] };
  if (!scaling.kept.length) throw Error('標準化に使える変動する数値項目がありません');
  const m = densityClusters(scaling.values, p.eps, p.minPts, budget);
  const records = order.map((i, j) => ({
    id: data.ids[i],
    group: m.labels[j],
    role: m.labels[j] < 0 ? 'noise' : m.core[j] ? 'core' : 'border',
    neighbors: m.counts[j],
    kDistance: m.kDistances[j],
    x: scaling.values[j][0],
    y: scaling.values[j][1] ?? 0,
  }));
  return {
    ids: records.map((r) => r.id),
    records,
    keys: scaling.kept.map((i) => data.keys[i]),
    scaling: { means: scaling.means, scales: scaling.scales, kept: scaling.kept },
    eps: p.eps,
    minPts: p.minPts,
    scale: p.scale,
    groupCount: m.groups,
    noise: records.filter((r) => r.group < 0).length,
    summary:
      '半径以下の近傍に自分を含め最低曲数がある点をcoreとして拡張。ID順に固定し、複数群へ接するborderは先に到達した群へ所属します。ノイズは品質の低さや異常の確定を表しません',
  };
}
