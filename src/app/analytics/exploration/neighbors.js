import { valueFor } from '../data.js';
import { categoryData, compareId, charge } from './categories.js';
/** Null means unavailable, including two empty sets: absence is not evidence of similarity. */
export function setDistance(a, b, metric = 'jaccard') {
  if (a == null || b == null || (!a.length && !b.length)) return null;
  const aa = new Set(a),
    bb = new Set(b),
    intersection = [...aa].filter((v) => bb.has(v));
  if (!aa.size || !bb.size) return 1;
  return metric === 'cosine'
    ? 1 - intersection.length / Math.sqrt(aa.size * bb.size)
    : 1 - intersection.length / (aa.size + bb.size - intersection.length);
}
export function nearestNeighbors(rows, p, options, budget) {
  const sorted = [...rows].sort((a, b) => compareId(a.id, b.id)),
    queryId = p.queryId || sorted[0]?.id,
    qi = sorted.findIndex((r) => r.id === queryId);
  if (qi < 0) throw Error('基準動画IDは現在の分析対象から選んでください');
  const keys = options.features,
    values = sorted.map((r) => keys.map((k) => valueFor(r, k, options.logCounts)));
  const scaling = keys.map((key, j) => {
    const observed = values.map((r) => r[j]).filter((v) => v !== null && Number.isFinite(v)),
      mean = observed.reduce((a, b) => a + b, 0) / observed.length,
      scale = Math.sqrt(observed.reduce((s, v) => s + (v - mean) ** 2, 0) / (observed.length - 1));
    return {
      key,
      count: observed.length,
      mean: Number.isFinite(mean) ? mean : null,
      scale: Number.isFinite(scale) && scale > 1e-12 ? scale : null,
    };
  });
  const categories = categoryData(sorted, p.categoryField),
    query = values[qi],
    records = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i === qi) continue;
    charge(budget, keys.length + (categories[i].values?.length || 0));
    const common = scaling
      .map((s, j) =>
        s.scale &&
        query[j] !== null &&
        values[i][j] !== null &&
        Number.isFinite(query[j]) &&
        Number.isFinite(values[i][j])
          ? j
          : -1,
      )
      .filter((j) => j >= 0);
    const differences = common.map((j) => ({
      key: keys[j],
      delta: Math.abs(query[j] - values[i][j]) / scaling[j].scale,
    }));
    const numericDistance = common.length
        ? Math.sqrt(differences.reduce((s, v) => s + v.delta ** 2, 0) / common.length)
        : null,
      categoricalDistance = setDistance(categories[qi].values, categories[i].values, p.metric);
    const nw = numericDistance === null ? 0 : p.numericWeight,
      cw = categoricalDistance === null ? 0 : 1 - p.numericWeight;
    if (!(nw + cw > 0)) continue;
    const distance =
      (nw * (numericDistance / (1 + numericDistance) || 0) + cw * (categoricalDistance || 0)) /
      (nw + cw);
    const shared = (categories[qi].values || []).filter((v) => categories[i].values?.includes(v));
    records.push({
      id: sorted[i].id,
      distance,
      numericDistance,
      categoricalDistance,
      commonNumeric: common.length,
      numericWeightUsed: nw / (nw + cw),
      sharedCategories: shared,
      differences,
    });
  }
  records.sort((a, b) => a.distance - b.distance || compareId(a.id, b.id));
  return {
    ids: sorted.map((r) => r.id),
    records: records.slice(0, p.k),
    comparable: records.length,
    notComparable: rows.length - 1 - records.length,
    queryId,
    scaling,
    categoryField: p.categoryField,
    metric: p.metric,
    numericWeight: p.numericWeight,
    summary:
      '全対象の観測値で各数値を標準化し、共通する有効項目の距離とカテゴリ距離を混合。使えない側の重みは除いて再正規化します。音の近さ・好みの確率ではありません',
  };
}
