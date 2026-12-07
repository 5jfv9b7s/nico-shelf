import { principalComponents } from '../pca.js';
export function fitPcaTransform(values, components) {
  const pca = principalComponents(values);
  if (
    !Number.isInteger(components) ||
    components < 1 ||
    components > 8 ||
    components > pca.vectors.length
  )
    throw Error('主成分数が学習側の有効な項目数を超えています');
  const model = {
    schemaVersion: 1,
    components,
    means: pca.means,
    scales: pca.scales,
    kept: pca.kept,
    vectors: pca.vectors.slice(0, components),
    explained: pca.explained.slice(0, components),
    eigenvalues: pca.eigenvalues.slice(0, components),
  };
  return { model, values: pca.scores.map((row) => row.slice(0, components)) };
}
export function transformPcaValues(values, model) {
  return values.map((row) =>
    model.vectors.map((vector, axis) => {
      if (model.explained[axis] < 1e-12) return 0;
      const score = vector.reduce(
        (s, v, j) =>
          s + (v * (row[model.kept[j]] - model.means[model.kept[j]])) / model.scales[model.kept[j]],
        0,
      );
      if (!Number.isFinite(score)) throw Error('主成分変換の数値を確認してください');
      return score;
    }),
  );
}
