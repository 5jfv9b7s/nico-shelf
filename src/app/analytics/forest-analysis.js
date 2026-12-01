import { targetRecords, fitTreeFeatures, transformTreeFeatures } from './classification-data.js';
import { binaryMetrics, stratifiedFolds, probabilityMetrics } from './classification-evaluation.js';
import { randomGenerator } from './numeric.js';
import {
  fitRandomForest,
  predictRandomForest,
  forestSettings,
  forestTreeStats,
  FOREST_SEED,
  FOREST_WORK_LIMIT,
} from './random-forest.js';

function permutationImportance(test, values, trained, fold, budget) {
  // Fixed, class-balanced cap; labels select a subset, never training features or parameters.
  const sample = [0, 1].flatMap((y) =>
    test
      .map((r, i) => (r.target === y ? i : -1))
      .filter((i) => i >= 0)
      .sort((a, b) => String(test[a].row.id).localeCompare(String(test[b].row.id)))
      .slice(0, 100),
  );
  const held = sample.map((i) => values[i]),
    actual = sample.map((i) => test[i].target);
  const score = (vectors) =>
    binaryMetrics(
      actual,
      vectors.map((v) => predictRandomForest(trained.model, v, budget).predicted),
    ).balancedAccuracy;
  const baseline = score(held),
    random = randomGenerator(FOREST_SEED + 1000 + fold);
  return trained.fitted.features.map((f, column) => {
    const drops = [];
    for (let repeat = 0; repeat < 3; repeat++) {
      const order = held.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      const shuffled = held.map((v, i) => v.map((x, j) => (j === column ? held[order[i]][j] : x)));
      drops.push(baseline - score(shuffled));
    }
    return {
      key: f.key,
      label: f.label,
      fold: fold + 1,
      n: sample.length,
      baseline,
      drops,
      mean: drops.reduce((a, b) => a + b, 0) / 3,
    };
  });
}

export function forestAnalysis(rows, options) {
  const config = forestSettings(options),
    target = targetRecords(rows, options),
    records = target.records;
  if (records.length < 10 || records.length > 3000)
    throw new Error('ランダムフォレストは分類対象が分かる10〜3000曲で分析してください');
  records.sort((a, b) => String(a.row.id).localeCompare(String(b.row.id)));
  const { folds, k, reduced } = stratifiedFolds(records, options.treeFolds);
  const budget = { scans: 0, limit: FOREST_WORK_LIMIT },
    predictions = [],
    foldResults = [],
    permutation = [];
  function train(training, seed) {
    const fitted = fitTreeFeatures(training, options),
      data = transformTreeFeatures(training, fitted);
    const model = fitRandomForest(
      data.values,
      training.map((r) => r.target),
      { ...config, seed },
      budget,
    );
    return { fitted, model, imputed: data.imputed };
  }
  for (let fold = 0; fold < k; fold++) {
    const test = folds[fold],
      training = folds.filter((_, i) => i !== fold).flat();
    const trained = train(training, FOREST_SEED + fold + 1),
      data = transformTreeFeatures(test, trained.fitted);
    const baseline = training.filter((r) => r.target).length > training.length / 2 ? 1 : 0;
    const output = test.map((r, i) => ({
      id: r.row.id,
      title: r.row.title || r.row.id,
      actual: r.target,
      ...predictRandomForest(trained.model, data.values[i], budget),
      baseline,
      fold: fold + 1,
    }));
    predictions.push(...output);
    foldResults.push({
      fold: fold + 1,
      seed: trained.model.seed,
      trainN: training.length,
      testN: test.length,
      features: trained.fitted.features.length,
      maxFeatures: trained.model.maxFeatures,
      imputed: data.imputed,
      metrics: binaryMetrics(
        output.map((p) => p.actual),
        output.map((p) => p.predicted),
      ),
    });
    if (options.forestImportance)
      permutation.push(...permutationImportance(test, data.values, trained, fold, budget));
  }
  predictions.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const full = train(records, FOREST_SEED),
    actual = predictions.map((p) => p.actual),
    positive = actual.filter(Boolean).length;
  const keys = [...new Set(permutation.map((p) => p.key))];
  const importance = keys
    .map((key) => {
      const parts = permutation.filter((p) => p.key === key),
        n = parts.reduce((a, p) => a + p.n, 0);
      return {
        key,
        label: parts[0].label,
        n,
        folds: parts.length,
        mean: parts.reduce((a, p) => a + p.mean * p.n, 0) / n,
      };
    })
    .sort((a, b) => b.mean - a.mean || a.key.localeCompare(b.key));
  const warnings = [];
  if (reduced) warnings.push('少数側の件数に合わせ、交差検証を' + k + '分割に減らしました。');
  if (records.length < 100)
    warnings.push('対象が100曲未満で、評価値は分割に左右されやすい目安です。');
  if (Math.min(positive, records.length - positive) / records.length < 0.1)
    warnings.push(
      '対象・対象外の件数に偏りがあります。多数派の基準・バランス正解率・再現率も確認してください。',
    );
  if (!full.fitted.features.length)
    warnings.push('有効な説明項目がなく、分岐のない木の平均になりました。');
  const near = [...predictions]
    .sort((a, b) => Math.abs(a.score - 0.5) - Math.abs(b.score - 0.5) || a.id.localeCompare(b.id))
    .slice(0, 20);
  return {
    method: 'forest',
    n: records.length,
    missing: target.missingTarget,
    target: { ...target, records: undefined },
    positive,
    negative: records.length - positive,
    folds: k,
    foldResults,
    predictions,
    near,
    metrics: binaryMetrics(
      actual,
      predictions.map((p) => p.predicted),
    ),
    baseline: binaryMetrics(
      actual,
      predictions.map((p) => p.baseline),
    ),
    probability: probabilityMetrics(
      actual,
      predictions.map((p) => p.score),
    ),
    importance,
    permutation,
    model: {
      trees: full.model.trees,
      seed: full.model.seed,
      maxFeatures: full.model.maxFeatures,
      summaries: full.model.trees.map((tree, i) => ({ tree: i + 1, ...forestTreeStats(tree) })),
    },
    features: full.fitted.features,
    blocked: full.fitted.blocked,
    dropped: full.fitted.dropped,
    imputed: full.imputed,
    warnings,
    work: budget.scans,
    groups: [
      { label: '予測：対象', ids: predictions.filter((p) => p.predicted).map((p) => p.id) },
      { label: '予測：対象外', ids: predictions.filter((p) => !p.predicted).map((p) => p.id) },
      {
        label: '誤分類',
        ids: predictions.filter((p) => p.actual !== p.predicted).map((p) => p.id),
      },
      { label: '境界に近い20曲', ids: near.map((p) => p.id) },
    ],
  };
}
