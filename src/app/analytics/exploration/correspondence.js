import { Matrix, SingularValueDecomposition } from 'ml-matrix';
import { categoryData, frequentCategories, charge } from './categories.js';
/** CA with both row/column principal coordinates. Zero margins are removed, not smoothed. */
export function correspondenceTable(input) {
  if (
    !Array.isArray(input) ||
    !input.length ||
    input.length > 30 ||
    !Array.isArray(input[0]) ||
    !input[0].length ||
    input[0].length > 30 ||
    input.some(
      (r) =>
        !Array.isArray(r) ||
        r.length !== input[0].length ||
        r.some((v) => !Number.isFinite(v) || v < 0),
    )
  )
    throw Error('対応分析のクロス表は30×30以内の非負有限値です');
  const rowIndices = input.map((r, i) => (r.some((v) => v > 0) ? i : -1)).filter((i) => i >= 0);
  const columnIndices = input[0]
    .map((_, j) => (input.some((r) => r[j] > 0) ? j : -1))
    .filter((i) => i >= 0);
  if (rowIndices.length < 2 || columnIndices.length < 2)
    throw Error('周辺和が正のカテゴリが両側に2個以上必要です');
  const table = rowIndices.map((i) => columnIndices.map((j) => input[i][j])),
    total = table.flat().reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total)) throw Error('クロス表の総量が有限値の範囲を超えています');
  const rowMass = table.map((r) => r.reduce((a, b) => a + b, 0) / total),
    columnMass = table[0].map((_, j) => table.reduce((s, r) => s + r[j], 0) / total);
  const residual = table.map((r, i) =>
    r.map(
      (v, j) => (v / total - rowMass[i] * columnMass[j]) / Math.sqrt(rowMass[i] * columnMass[j]),
    ),
  );
  const svd = new SingularValueDecomposition(new Matrix(residual), { autoTranspose: true }),
    rank = Math.min(rowMass.length - 1, columnMass.length - 1),
    eigenvalues = svd.diagonal.slice(0, rank).map((s) => s * s),
    inertia = eigenvalues.reduce((a, b) => a + b, 0);
  const dimensions =
    inertia < 1e-24 ? 0 : eigenvalues.filter((v) => v > Math.max(1e-24, inertia * 1e-12)).length;
  const rowCoordinates = rowMass.map((m, i) =>
    Array.from(
      { length: dimensions },
      (_, d) => svd.leftSingularVectors.get(i, d) * Math.sqrt(eigenvalues[d] / m),
    ),
  );
  const columnCoordinates = columnMass.map((m, j) =>
    Array.from(
      { length: dimensions },
      (_, d) => svd.rightSingularVectors.get(j, d) * Math.sqrt(eigenvalues[d] / m),
    ),
  );
  for (let d = 0; d < dimensions; d++) {
    const pivot = rowCoordinates.reduce(
        (best, r, i) => (Math.abs(r[d]) > Math.abs(rowCoordinates[best][d]) ? i : best),
        0,
      ),
      sign = rowCoordinates[pivot][d] < 0 ? -1 : 1;
    for (const r of [...rowCoordinates, ...columnCoordinates]) r[d] *= sign;
  }
  const contributions = (coordinates, masses) =>
    coordinates.map((r, i) => r.map((v, d) => (masses[i] * v * v) / eigenvalues[d]));
  return {
    table,
    total,
    rowIndices,
    columnIndices,
    rowMass,
    columnMass,
    eigenvalues,
    inertia,
    explained: dimensions ? eigenvalues.slice(0, dimensions).map((v) => v / inertia) : [],
    dimensions,
    rowCoordinates,
    columnCoordinates,
    rowContributions: contributions(rowCoordinates, rowMass),
    columnContributions: contributions(columnCoordinates, columnMass),
    scaling: 'both-principal',
  };
}
export function correspondenceAnalysis(rows, p, budget) {
  const a = categoryData(rows, p.rowField),
    b = categoryData(rows, p.columnField),
    fa = frequentCategories(a, p.minCount, p.maxItems),
    fb = frequentCategories(b, p.minCount, p.maxItems);
  const ai = new Map(fa.items.map((v, i) => [v.key, i])),
    bi = new Map(fb.items.map((v, i) => [v.key, i]));
  const table = fa.items.map(() => fb.items.map(() => 0)),
    counts = fa.items.map(() => fb.items.map(() => 0)),
    memberships = [];
  for (let i = 0; i < rows.length; i++) {
    const left = (a[i].values || []).filter((v) => ai.has(v)).map((v) => ai.get(v)),
      right = (b[i].values || []).filter((v) => bi.has(v)).map((v) => bi.get(v));
    if (!left.length || !right.length) continue;
    charge(budget, left.length * right.length);
    for (const x of left)
      for (const y of right) {
        table[x][y] += 1 / (left.length * right.length);
        counts[x][y]++;
      }
    memberships.push({ id: rows[i].id, rows: left, columns: right });
  }
  const model = correspondenceTable(table);
  charge(budget, 30 ** 3);
  const remap = (v, indices) => v.map((i) => indices.indexOf(i)).filter((i) => i >= 0);
  return {
    ids: memberships.map((r) => r.id),
    rowItems: model.rowIndices.map((i) => fa.items[i]),
    columnItems: model.columnIndices.map((j) => fb.items[j]),
    counts: model.rowIndices.map((i) => model.columnIndices.map((j) => counts[i][j])),
    memberships: memberships.map((r) => ({
      id: r.id,
      rows: remap(r.rows, model.rowIndices),
      columns: remap(r.columns, model.columnIndices),
    })),
    model,
    omitted: { rows: fa.omitted, columns: fb.omitted, rareRows: fa.rare, rareColumns: fb.rare },
    dropped: rows.length - memberships.length,
    summary:
      '1曲の重みを、残った行×列の組み合わせへ等分。欠損・対象カテゴリなしは除外。両側の主座標で表示し、行点と列点の距離を類似度と解釈しません',
  };
}
