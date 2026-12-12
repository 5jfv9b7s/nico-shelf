import { fitOLS } from '../regression.js';
import { valueFor } from '../data.js';
import { charge, compareId } from '../exploration/categories.js';
import { referenceEnd, DAY, observedTime } from './profiles.js';
export function supporterAnalysis(rows, p, budget) {
  const end = referenceEnd(p.referenceDate),
    excluded = { metadata: 0, views: 0, age: 0 },
    used = [];
  for (const r of rows) {
    const views = valueFor(r, 'views', false),
      reaction = valueFor(r, p.reaction, false),
      published = observedTime(r.published_at);
    if (views === null || reaction === null || views < 0 || reaction < 0 || published === null) {
      excluded.metadata++;
      continue;
    }
    const ageDays = Math.floor((end - published) / DAY);
    if (views < p.minViews) {
      excluded.views++;
      continue;
    }
    if (ageDays < p.minAgeDays) {
      excluded.age++;
      continue;
    }
    used.push({ id: r.id, views, reaction, ageDays });
  }
  used.sort((a, b) => compareId(a.id, b.id));
  if (used.length < 8) throw Error('最低再生数・投稿経過・メタデータを満たす曲が8曲以上必要です');
  charge(budget, used.length * 100);
  const model = fitOLS(
    used.map((r) => [Math.log1p(r.views), Math.log1p(r.ageDays)]),
    used.map((r) => Math.log1p(r.reaction)),
  );
  const records = used
    .map((r, i) => ({
      ...r,
      actualLog: model.actual[i],
      fittedLog: model.fitted[i],
      residual: model.residuals[i],
    }))
    .filter((r) => r.residual > 0)
    .sort((a, b) => b.residual - a.residual || compareId(a.id, b.id))
    .slice(0, p.limit);
  return {
    ids: used.map((r) => r.id),
    records,
    reaction: p.reaction,
    referenceDate: p.referenceDate,
    excluded,
    model: {
      n: model.n,
      coefficients: model.coefficients,
      r2: model.r2,
      adjustedR2: model.adjustedR2,
      rmse: model.rmse,
      condition: model.condition,
      warning: model.warning,
    },
    summary:
      'ln(1+反応数)をln(1+再生数)・ln(1+投稿経過日数)へ当てはめた正の探索残差順。同じ入力への当てはまりで、OOF・予測精度・因果効果ではありません。少ない再生数、取得時期、いいね導入時期、欠損の影響があります',
  };
}
