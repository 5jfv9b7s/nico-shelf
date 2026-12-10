import { categoryData, frequentCategories, charge, compareId } from './categories.js';
export function cooccurrenceNetwork(rows, p, budget) {
  const fields = [...new Set([p.rowField, p.columnField])],
    candidates = [],
    byField = new Map();
  for (const field of fields) {
    const data = categoryData(rows, field),
      frequent = frequentCategories(data, p.minCount, p.maxItems);
    byField.set(field, data);
    for (const item of frequent.items)
      candidates.push({ ...item, field, key: JSON.stringify([field, item.key]), value: item.key });
  }
  candidates.sort((a, b) => b.count - a.count || compareId(a.key, b.key));
  const nodes = candidates.slice(0, p.maxItems).map((n) => ({ ...n, ids: [] })),
    index = new Map(nodes.map((n, i) => [n.key, i])),
    pairs = new Map();
  for (let i = 0; i < rows.length; i++) {
    const present = [];
    for (const field of fields)
      for (const v of byField.get(field)[i].values || []) {
        const j = index.get(JSON.stringify([field, v]));
        if (j !== undefined) {
          present.push(j);
          nodes[j].ids.push(rows[i].id);
        }
      }
    charge(budget, present.length ** 2);
    present.sort((a, b) => a - b);
    for (let a = 0; a < present.length; a++)
      for (let b = a + 1; b < present.length; b++) {
        const key = present[a] + ':' + present[b];
        if (!pairs.has(key)) pairs.set(key, { source: present[a], target: present[b], ids: [] });
        pairs.get(key).ids.push(rows[i].id);
      }
  }
  const all = [...pairs.values()]
    .filter((e) => e.ids.length >= p.minCount)
    .map((e) => {
      const count = e.ids.length,
        na = nodes[e.source].ids.length,
        nb = nodes[e.target].ids.length;
      return {
        ...e,
        count,
        jaccard: count / (na + nb - count),
        cosine: count / Math.sqrt(na * nb),
        lift: (count * rows.length) / (na * nb),
      };
    })
    .filter((e) => e[p.metric] >= p.minScore)
    .sort(
      (a, b) =>
        b[p.metric] - a[p.metric] ||
        b.count - a.count ||
        a.source - b.source ||
        a.target - b.target,
    );
  const seenCategories = new Set();
  for (const [field, data] of byField)
    for (const r of data)
      for (const v of r.values || []) seenCategories.add(JSON.stringify([field, v]));
  return {
    ids: rows.map((r) => r.id),
    nodes,
    edges: all.slice(0, 40),
    omittedEdges: Math.max(0, all.length - 40),
    omittedNodes: Math.max(0, seenCategories.size - nodes.length),
    metric: p.metric,
    denominator: rows.length,
    summary:
      '動画IDごとの無向共起。分母はカテゴリなしも含む対象全曲。上位ノードと最大40辺を表示します。矢印や因果関係は表しません',
  };
}
