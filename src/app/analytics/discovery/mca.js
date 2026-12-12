import { Matrix, SingularValueDecomposition } from 'ml-matrix';
import { categoryData, frequentCategories, compareId, charge } from '../exploration/categories.js';
/** CA on a block-balanced indicator table; single-label blocks reduce to uncorrected MCA. */
export function indicatorCA(input, components = 2) {
  const n = input.length,
    q = input[0]?.length;
  if (
    n < 3 ||
    n > 3000 ||
    q < 2 ||
    q > 60 ||
    input.some(
      (r) =>
        r.length !== q ||
        r.some((v) => !Number.isFinite(v) || v < 0) ||
        Math.abs(r.reduce((s, v) => s + v, 0) - 1) > 1e-8,
    )
  )
    throw Error('MCAの指標表は各行の和が1の3〜3000行・2〜60列です');
  const masses = input[0].map((_, j) => input.reduce((s, r) => s + r[j], 0) / n);
  if (masses.some((v) => !(v > 0))) throw Error('周辺和0のカテゴリを除いてください');
  const residual = input.map((r) => r.map((v, j) => (v - masses[j]) / Math.sqrt(n * masses[j])));
  const svd = new SingularValueDecomposition(new Matrix(residual), { autoTranspose: true }),
    eigenvalues = svd.diagonal.slice(0, Math.min(n - 1, q - 1)).map((v) => v * v),
    inertia = eigenvalues.reduce((s, v) => s + v, 0);
  const dimensions = Math.min(
    components,
    eigenvalues.filter((v) => v > Math.max(1e-24, inertia * 1e-12)).length,
  );
  if (inertia < 1e-24 || !dimensions) throw Error('カテゴリ構成に変化がなく、MCAの軸を作れません');
  const values = input.map((_, i) =>
    Array.from(
      { length: dimensions },
      (_, d) => svd.leftSingularVectors.get(i, d) * Math.sqrt(n * eigenvalues[d]),
    ),
  );
  const columnCoordinates = masses.map((m, j) =>
    Array.from(
      { length: dimensions },
      (_, d) => svd.rightSingularVectors.get(j, d) * Math.sqrt(eigenvalues[d] / m),
    ),
  );
  for (let d = 0; d < dimensions; d++) {
    const pivot = columnCoordinates.reduce(
        (best, r, j) => (Math.abs(r[d]) > Math.abs(columnCoordinates[best][d]) ? j : best),
        0,
      ),
      sign = columnCoordinates[pivot][d] < 0 ? -1 : 1;
    for (const r of [...values, ...columnCoordinates]) r[d] *= sign;
  }
  return {
    values,
    masses,
    columnCoordinates,
    eigenvalues,
    inertia,
    dimensions,
    explained: eigenvalues.slice(0, dimensions).map((v) => v / inertia),
    contributions: columnCoordinates.map((r, j) =>
      r.map((v, d) => (masses[j] * v * v) / eigenvalues[d]),
    ),
  };
}
export function mcaAnalysis(rows, p, budget) {
  const fields = [p.rowField, p.columnField, p.thirdField].filter(Boolean),
    sorted = [...rows].sort((a, b) => compareId(a.id, b.id));
  const sources = fields.map((f) => categoryData(sorted, f)),
    frequent = sources.map((s) => frequentCategories(s, p.minCount, p.maxItems)),
    columns = [];
  for (let f = 0; f < fields.length; f++)
    for (const item of frequent[f].items)
      columns.push({ ...item, field: fields[f], fieldIndex: f });
  const index = new Map(columns.map((c, j) => [JSON.stringify([c.field, c.key]), j])),
    assignments = [],
    table = [];
  for (let i = 0; i < sorted.length; i++) {
    const groups = fields.map((f, k) =>
      (sources[k][i].values || [])
        .map((v) => index.get(JSON.stringify([f, v])))
        .filter((j) => j !== undefined),
    );
    if (groups.some((g) => !g.length)) continue;
    const vector = columns.map(() => 0);
    for (const g of groups) for (const j of g) vector[j] = 1 / (fields.length * g.length);
    table.push(vector);
    assignments.push({ id: sorted[i].id, columns: groups.flat() });
  }
  const kept = columns.map((_, j) => (table.some((r) => r[j] > 0) ? j : -1)).filter((j) => j >= 0),
    usable = table.map((r) => kept.map((j) => r[j]));
  charge(budget, Math.max(1, usable.length) * Math.max(1, kept.length ** 2));
  const model = indicatorCA(usable, p.components),
    items = kept.map((j) => columns[j]);
  return {
    ids: assignments.map((r) => r.id),
    keys: Array.from({ length: model.dimensions }, (_, i) => 'MCA' + (i + 1)),
    values: model.values,
    items,
    assignments: assignments.map((r) => ({
      id: r.id,
      columns: r.columns.map((j) => kept.indexOf(j)).filter((j) => j >= 0),
    })),
    fields,
    model: { ...model, values: undefined },
    dropped: rows.length - assignments.length,
    omitted: frequent.reduce((s, f) => s + f.omitted + f.rare, 0) + columns.length - kept.length,
    summary:
      '各属性に同じ重みを与え、多値ラベル間で等分した指標表の対応分析。単一選択では未補正MCAと同じ定義です。多値の場合は通常MCAと異なる重み付けで、音響の地図ではありません',
  };
}
