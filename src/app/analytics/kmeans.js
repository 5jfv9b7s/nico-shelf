import { squaredDistance, randomGenerator } from './numeric.js';

function nearest(row, centers) {
  let best = 0;
  for (let j = 1; j < centers.length; j++)
    if (squaredDistance(row, centers[j]) < squaredDistance(row, centers[best])) best = j;
  return best;
}
export function kmeans(
  values,
  k,
  { starts = 5, maxIterations = 100, seed = 517, onWork = () => {} } = {},
) {
  if (new Set(values.map((v) => JSON.stringify(v))).size < k)
    throw new Error('異なる特徴を持つ曲の数よりグループ数が多いため、グループ数を減らしてください');
  let best;
  for (let run = 0; run < starts; run++) {
    const random = randomGenerator(seed + run * 101);
    let centers = [values[Math.floor(random() * values.length)].slice()];
    while (centers.length < k) {
      onWork(values.length * (2 * centers.length + 1) * values[0].length);
      const distances = values.map((row) => squaredDistance(row, centers[nearest(row, centers)]));
      let weight = random() * distances.reduce((a, b) => a + b, 0),
        chosen = distances.length - 1;
      for (let i = 0; i < distances.length; i++) {
        weight -= distances[i];
        if (weight < 0) {
          chosen = i;
          break;
        }
      }
      centers.push(values[chosen].slice());
    }
    let labels = [],
      iterations = 0,
      converged = false;
    for (; iterations < maxIterations; iterations++) {
      onWork(values.length * (2 * k + 1) * values[0].length);
      const previous = labels;
      labels = values.map((row) => nearest(row, centers));
      const sums = Array.from({ length: k }, () => Array(values[0].length).fill(0));
      const counts = Array(k).fill(0);
      values.forEach((row, i) => {
        counts[labels[i]]++;
        row.forEach((v, j) => (sums[labels[i]][j] += v));
      });
      for (let cluster = 0; cluster < k; cluster++) {
        if (counts[cluster]) continue;
        let farthest = -1,
          distance = -1;
        values.forEach((row, i) => {
          const d = squaredDistance(row, centers[labels[i]]);
          if (counts[labels[i]] > 1 && d > distance) {
            farthest = i;
            distance = d;
          }
        });
        if (farthest < 0)
          throw new Error('空のグループを解消できません。グループ数を減らしてください');
        const old = labels[farthest];
        counts[old]--;
        counts[cluster]++;
        values[farthest].forEach((v, j) => {
          sums[old][j] -= v;
          sums[cluster][j] += v;
        });
        labels[farthest] = cluster;
      }
      const next = sums.map((row, i) => row.map((v) => v / counts[i]));
      const shift = centers.reduce((sum, row, i) => sum + squaredDistance(row, next[i]), 0);
      centers = next;
      if (shift < 1e-12 || (previous.length && previous.every((label, i) => label === labels[i]))) {
        converged = true;
        iterations++;
        break;
      }
    }
    const inertia = values.reduce(
      (sum, row, i) => sum + squaredDistance(row, centers[labels[i]]),
      0,
    );
    if (!best || inertia < best.inertia) best = { labels, centers, inertia, iterations, converged };
  }
  return best;
}
