import { completeData, validateFeatures } from './data.js';
import { principalComponents } from './pca.js';
import { squaredDistance } from './numeric.js';
import { kmeans } from './kmeans.js';
export { kmeans } from './kmeans.js';
import { gaussianMixtureAnalysis } from './gaussian-mixture-analysis.js';
import { fixedHash, compareClusterCounts } from './cluster-validation.js';

/** Exact Euclidean average linkage (UPGMA); UI explicitly limits this to 300 videos. */
export function hierarchical(values, k) {
  const n = values.length,
    capacity = 2 * n - 1;
  const distances = new Float64Array(capacity * capacity);
  const get = (a, b) => distances[a * capacity + b];
  const set = (a, b, v) => {
    distances[a * capacity + b] = v;
    distances[b * capacity + a] = v;
  };
  const nodes = values.map((_, i) => ({ id: i, size: 1, height: 0, members: [i] }));
  const active = new Set(values.map((_, i) => i));
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++) set(a, b, Math.sqrt(squaredDistance(values[a], values[b])));
  let cut = n === k ? [...active] : null;
  const linkage = [];
  while (active.size > 1) {
    const ids = [...active];
    let a = ids[0],
      b = ids[1],
      best = get(a, b);
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const d = get(ids[i], ids[j]);
        if (d < best) {
          best = d;
          a = ids[i];
          b = ids[j];
        }
      }
    const left = nodes[a],
      right = nodes[b],
      next = nodes.length;
    const node = {
      id: next,
      left: a,
      right: b,
      size: left.size + right.size,
      height: best,
      members: [...left.members, ...right.members],
    };
    for (const other of active)
      if (other !== a && other !== b)
        set(next, other, (get(a, other) * left.size + get(b, other) * right.size) / node.size);
    nodes.push(node);
    linkage.push([a, b, best, node.size]);
    active.delete(a);
    active.delete(b);
    active.add(next);
    if (active.size === k) cut = [...active];
  }
  const labels = Array(n);
  cut.forEach((id, label) => nodes[id].members.forEach((i) => (labels[i] = label)));
  const compressedTree = (id) =>
    cut.includes(id)
      ? { group: cut.indexOf(id), size: nodes[id].size, height: 0 }
      : {
          height: nodes[id].height,
          left: compressedTree(nodes[id].left),
          right: compressedTree(nodes[id].right),
        };
  return { labels, linkage, tree: compressedTree(nodes.length - 1) };
}

export function clusterAnalysis(rows, options) {
  if (options.clusterMethod === 'gmm') return gaussianMixtureAnalysis(rows, options);
  const keys = validateFeatures(options.features, 2);
  const k = Number(options.k);
  if (!Number.isInteger(k) || k < 2 || k > 8) throw new Error('グループ数は2〜8にしてください');
  const data = completeData(rows, keys, options.logCounts, options.datasetPreprocess);
  const method = options.clusterMethod === 'hierarchical' ? 'hierarchical' : 'kmeans';
  const used = data.videos.map((video, i) => ({ video, i }));
  const indices =
    method === 'hierarchical' && used.length > 300
      ? used
          .sort(
            (a, b) =>
              fixedHash(a.video.id) - fixedHash(b.video.id) || a.video.id.localeCompare(b.video.id),
          )
          .slice(0, 300)
          .map((v) => v.i)
      : used.map((v) => v.i);
  if (indices.length < Math.max(3, k))
    throw new Error('有効な曲数以上のグループには分けられません');
  const pca = principalComponents(indices.map((i) => data.values[i]));
  const result = method === 'hierarchical' ? hierarchical(pca.values, k) : kmeans(pca.values, k);
  const validation = compareClusterCounts(
    pca.values,
    indices.map((i) => data.videos[i]),
    k,
    result,
    method === 'hierarchical' ? hierarchical : kmeans,
  );
  const groups = Array.from({ length: k }, (_, group) => {
    const members = result.labels
      .map((label, i) => (label === group ? i : -1))
      .filter((i) => i >= 0);
    return {
      group,
      count: members.length,
      ids: members.map((i) => data.videos[indices[i]].id),
      profile: pca.kept.map((j, c) => ({
        key: keys[j],
        z: members.reduce((sum, i) => sum + pca.values[i][c], 0) / members.length,
      })),
    };
  });
  return {
    method: 'clusters',
    clusterMethod: method,
    n: indices.length,
    complete: data.n,
    missing: data.missing,
    sampled: data.n - indices.length,
    keys: pca.kept.map((j) => keys[j]),
    dropped: pca.dropped.map((j) => keys[j]),
    groups,
    ...validation,
    explained: pca.explained,
    inertia: result.inertia,
    iterations: result.iterations,
    converged: result.converged,
    tree: result.tree,
    linkage: result.linkage,
    points: indices.map((index, i) => ({
      ...data.videos[index],
      x: pca.scores[i][0],
      y: pca.scores[i][1],
      group: result.labels[i],
    })),
  };
}
