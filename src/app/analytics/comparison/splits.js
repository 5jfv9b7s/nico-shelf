import { registeredTime } from '../datasets/builder.js';
function hash(text) {
  let n = 2166136261;
  for (let i = 0; i < text.length; i++) n = Math.imul(n ^ text.charCodeAt(i), 16777619);
  return n >>> 0;
}
const byHash = (a, b) =>
  hash('nico-tree-1:' + a.row.id) - hash('nico-tree-1:' + b.row.id) ||
  a.row.id.localeCompare(b.row.id);
export function comparisonPlan(records, config) {
  const seen = new Set();
  for (const r of records) {
    if (!r.row?.id || seen.has(r.row.id) || ![0, 1].includes(r.target))
      throw Error('分割対象の動画IDや分類が不正です');
    seen.add(r.row.id);
  }
  const classes = [0, 1].map((y) => records.filter((r) => r.target === y).sort(byHash));
  if (classes.some((c) => c.length < 2)) throw Error('対象・対象外がそれぞれ2曲以上必要です');
  let splits = [],
    excluded = [],
    reduced = false;
  if (config.evaluation === 'cv') {
    if (config.folds === 10 && classes.some((c) => c.length < 10))
      throw Error('10分割には対象・対象外がそれぞれ10曲以上必要です');
    const k = Math.min(config.folds, ...classes.map((c) => c.length));
    reduced = k !== config.folds;
    const folds = Array.from({ length: k }, () => []);
    for (const group of classes) group.forEach((r, i) => folds[i % k].push(r.row.id));
    splits = folds.map((testIds, i) => ({
      fold: i + 1,
      trainIds: folds.filter((_, j) => i !== j).flat(),
      testIds,
    }));
  } else if (config.evaluation === 'holdout') {
    const testIds = [],
      trainIds = [];
    for (const group of classes) {
      const n = Math.min(group.length - 1, Math.max(1, Math.round(group.length * config.holdout)));
      testIds.push(...group.slice(0, n).map((r) => r.row.id));
      trainIds.push(...group.slice(n).map((r) => r.row.id));
    }
    splits = [{ fold: 1, trainIds, testIds }];
  } else {
    const ordered = records
      .map((r) => ({ id: r.row.id, time: registeredTime(r.row, config.timePlaylist) }))
      .filter((r) => Number.isFinite(r.time))
      .sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
    excluded = records.filter((r) => !ordered.some((x) => x.id === r.row.id)).map((r) => r.row.id);
    if (ordered.length < 10) throw Error('登録日時が分かる曲が10曲以上必要です');
    const boundary =
      ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * (1 - config.holdout)))].time;
    const trainIds = ordered.filter((r) => r.time < boundary).map((r) => r.id),
      testIds = ordered.filter((r) => r.time >= boundary).map((r) => r.id);
    if (!trainIds.length || !testIds.length)
      throw Error(
        '同じ登録日時を分けずに学習・評価へ分割できません。評価割合や対象を見直してください',
      );
    if (new Set(records.filter((r) => trainIds.includes(r.row.id)).map((r) => r.target)).size < 2)
      throw Error('古い学習側に対象・対象外の両方が必要です');
    splits = [{ fold: 1, trainIds, testIds, cutoff: new Date(boundary).toISOString() }];
  }
  const testIds = splits.flatMap((s) => s.testIds);
  if (
    new Set(testIds).size !== testIds.length ||
    splits.some((s) => s.trainIds.some((id) => s.testIds.includes(id)))
  )
    throw Error('学習・評価IDが交差しています');
  return {
    schemaVersion: 1,
    mode: config.evaluation,
    requestedFolds: config.folds,
    reduced,
    splits,
    evaluationIds: [...testIds].sort(),
    populationIds: [...seen].sort(),
    excludedMissingTime: excluded.sort(),
    timePlaylist: config.timePlaylist,
  };
}
