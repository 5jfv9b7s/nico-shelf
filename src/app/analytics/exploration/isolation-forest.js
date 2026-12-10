import { randomGenerator } from '../numeric.js';
import { charge, compareId } from './categories.js';
export function expectedPath(n) {
  if (n <= 1) return 0;
  let harmonic = 0;
  for (let i = 1; i < n; i++) harmonic += 1 / i;
  return 2 * harmonic - (2 * (n - 1)) / n;
}
export function isolationForest(values, { trees = 64, sampleSize = 128, seed = 517 } = {}, budget) {
  if (
    values.length < 3 ||
    values.length > 3000 ||
    !values[0]?.length ||
    values.some((r) => r.length !== values[0].length || r.some((v) => !Number.isFinite(v)))
  )
    throw Error('Isolation Forestには有限な数値を持つ3〜3000曲が必要です');
  if (
    !Number.isInteger(trees) ||
    trees < 16 ||
    trees > 200 ||
    !Number.isInteger(sampleSize) ||
    sampleSize < 8 ||
    sampleSize > 256
  )
    throw Error('木の数・標本数の上限を確認してください');
  const psi = Math.min(sampleSize, values.length),
    height = Math.ceil(Math.log2(psi)),
    random = randomGenerator(seed),
    paths = values.map(() => 0);
  function tree(indices, depth) {
    if (depth >= height || indices.length <= 1) return { size: indices.length };
    charge(budget, indices.length * values[0].length);
    const ranges = values[0]
      .map((_, j) => {
        let lo = Infinity,
          hi = -Infinity;
        for (const i of indices) {
          lo = Math.min(lo, values[i][j]);
          hi = Math.max(hi, values[i][j]);
        }
        return { j, lo, hi };
      })
      .filter((r) => r.hi > r.lo);
    if (!ranges.length) return { size: indices.length };
    const { j, lo, hi } = ranges[Math.floor(random() * ranges.length)];
    // A uniform variate in (0,1] prevents a zero-width left partition.
    const split = lo + (hi - lo) * (1 - random()),
      left = [],
      right = [];
    for (const i of indices) (values[i][j] < split ? left : right).push(i);
    if (!left.length || !right.length) return { size: indices.length };
    return { j, split, left: tree(left, depth + 1), right: tree(right, depth + 1) };
  }
  function path(v, node, depth = 0) {
    charge(budget, 1);
    return node.size !== undefined
      ? depth + expectedPath(node.size)
      : path(v, v[node.j] < node.split ? node.left : node.right, depth + 1);
  }
  for (let t = 0; t < trees; t++) {
    const sample = values.map((_, i) => i);
    for (let i = 0; i < psi; i++) {
      const j = i + Math.floor(random() * (sample.length - i));
      [sample[i], sample[j]] = [sample[j], sample[i]];
    }
    const root = tree(sample.slice(0, psi), 0);
    for (let i = 0; i < values.length; i++) paths[i] += path(values[i], root);
  }
  const averagePaths = paths.map((v) => v / trees),
    scores = averagePaths.map((v) => 2 ** (-v / expectedPath(psi)));
  return {
    scores,
    averagePaths,
    sampleSize: psi,
    trees,
    height,
    seed,
    normalization: expectedPath(psi),
  };
}
export function outlierAnalysis(data, p, seed, budget) {
  const order = data.ids.map((_, i) => i).sort((a, b) => compareId(data.ids[a], data.ids[b])),
    values = order.map((i) => data.values[i]);
  if (!values.length || !values[0].some((_, j) => values.some((r) => r[j] !== values[0][j])))
    throw Error('値に変化がある数値項目が必要です');
  const model = isolationForest(values, { ...p, seed }, budget);
  const records = order
    .map((i, j) => ({
      id: data.ids[i],
      score: model.scores[j],
      averagePath: model.averagePaths[j],
      flagged: model.scores[j] >= p.threshold,
    }))
    .sort((a, b) => b.score - a.score || compareId(a.id, b.id));
  return {
    ids: order.map((i) => data.ids[i]),
    keys: data.keys,
    records,
    threshold: p.threshold,
    model: {
      sampleSize: model.sampleSize,
      trees: model.trees,
      height: model.height,
      seed,
      normalization: model.normalization,
    },
    summary:
      '短い経路で孤立する曲ほど外れ度が高いIsolation Forest。数値の完全ケースのみ使用し、しきい値以上を候補とします。珍しさは品質・好み・異常の確定を意味しません',
  };
}
