import { categoryValues } from '../datasets/builder.js';
import { CATEGORY_FIELDS } from './config.js';
export const compareId = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export function categoryData(rows, field) {
  if (!Object.hasOwn(CATEGORY_FIELDS, field)) throw Error('カテゴリ属性が不正です');
  const names = new Map();
  if (field === 'playlist')
    for (const r of rows)
      for (const p of r.memberships || []) {
        if (p.present === false || p.id == null) continue;
        const id = String(p.id),
          label = String(p.name || id);
        if (!names.has(id) || compareId(label, names.get(id)) < 0) names.set(id, label);
      }
  return rows.map((r) => {
    const values = categoryValues(r, field);
    return {
      id: r.id,
      values:
        values == null
          ? null
          : [
              ...new Set(
                values
                  .filter((s) => typeof s === 'string' && s.trim())
                  .map((s) => (field === 'playlist' ? s : s.normalize('NFKC').trim())),
              ),
            ].sort(compareId),
      labels: names,
    };
  });
}
export function frequentCategories(data, minCount, limit) {
  const counts = new Map();
  for (const r of data) for (const v of r.values || []) counts.set(v, (counts.get(v) || 0) + 1);
  const eligible = [...counts]
    .filter(([, count]) => count >= minCount)
    .sort((a, b) => b[1] - a[1] || compareId(a[0], b[0]));
  return {
    items: eligible.slice(0, limit).map(([key, count]) => ({
      key,
      label: data[0]?.labels.get(key) ? data[0].labels.get(key) + '（' + key + '）' : key,
      count,
    })),
    omitted: eligible.length - Math.min(limit, eligible.length),
    rare: counts.size - eligible.length,
  };
}
export function charge(budget, n) {
  if (!budget) return;
  if (budget.work + n > budget.limit)
    throw Error('探索の計算量上限です。対象・項目・木の数を減らしてください');
  budget.work += n;
}
