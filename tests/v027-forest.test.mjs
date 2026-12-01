import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fitRandomForest, predictRandomForest } from '../src/app/analytics/random-forest.js';
import { predictDecisionTree } from '../src/app/analytics/decision-tree.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { analysisCsv } from '../src/app/analytics/export.js';
import {
  targetRecords,
  fitTreeFeatures,
  transformTreeFeatures,
} from '../src/app/analytics/classification-data.js';
import { stratifiedFolds } from '../src/app/analytics/classification-evaluation.js';

const near = (a, b, tol = 1e-10) => assert.ok(Math.abs(a - b) < tol, a + ' != ' + b);
const source = () =>
  Array.from({ length: 100 }, (_, i) => ({
    id: 'sm' + (i + 1),
    title: i ? '曲' + i : '=悪意,\n"タイトル"',
    views: 100 + i * 100,
    comments: (i * 17) % 29,
    mylists: (i * 7) % 41,
    duration: 100 + i,
    tags: i % 3 ? ['タグ'] : [],
    memberships: [{ id: i < 50 ? 'target' : 'other', name: '同じ名前' }],
  }));
const options = (extra = {}) => ({
  ...analysisDefaults(),
  method: 'forest',
  treePlaylist: 'target',
  treeCategories: [],
  features: ['views', 'comments'],
  ...extra,
});
const config = (extra = {}) => ({
  trees: 10,
  depth: 4,
  leaf: 2,
  featureMode: 'sqrt',
  seed: 2701,
  ...extra,
});

test('bootstrap CART predictions and mean/spread match four independent scikit-learn references', () => {
  const data = JSON.parse(
    readFileSync(new URL('./fixtures/forest-reference.json', import.meta.url)),
  );
  for (const r of data.cases) {
    const model = fitRandomForest(r.values, r.labels, config({ ...r, featureMode: 'all' }));
    r.test.forEach((v, j) => {
      const p = predictRandomForest(model, v);
      near(p.score, r.scores[j]);
      near(p.spread, r.spread[j], 1e-7);
      model.trees.forEach((tree, i) =>
        near(predictDecisionTree(tree, v).score, r.treeScores[i][j]),
      );
    });
    assert.ok(
      r.indices.some((s) => new Set(s).size < s.length),
      'with-replacement bootstrap',
    );
  }
});
test('node-wise feature sampling is seeded, diverse, and falls back when sampled columns cannot split', () => {
  const values = Array.from({ length: 80 }, (_, i) => [i, i, i, i]);
  const labels = values.map((v) => (v[0] >= 40 ? 1 : 0));
  const a = fitRandomForest(values, labels, config()),
    b = fitRandomForest(values, labels, config());
  assert.deepEqual(a, b);
  assert.equal(a.maxFeatures, 2);
  assert.ok(new Set(a.trees.map((t) => t.feature)).size > 1);
  assert.notDeepEqual(a, fitRandomForest(values, labels, config({ seed: 2702 })));
  const constants = values.map((v) => [v[0], 0, 0, 0]);
  const c = fitRandomForest(constants, labels, config());
  assert.ok(c.trees.every((t) => t.feature === 0));
  assert.equal(predictRandomForest(c, [79, 0, 0, 0]).predicted, 1);
});
test('scores average leaf proportions, with exact ties negative and constant data finite', () => {
  const model = { trees: [{ score: 0.9 }, { score: 0.4 }, { score: 0.4 }] };
  near(predictRandomForest(model, []).score, 1.7 / 3);
  assert.equal(predictRandomForest(model, []).predicted, 1);
  assert.equal(predictRandomForest({ trees: [{ score: 0.5 }] }, []).predicted, 0);
  const constant = fitRandomForest([[], [], [], []], [0, 0, 1, 1], config());
  assert.ok(Number.isFinite(predictRandomForest(constant, []).score));
});
test('each held-out video is predicted once, names are never targets, and row reversal is reproducible', () => {
  const a = runAnalysis(source(), options()),
    b = runAnalysis(source().reverse(), options());
  assert.deepEqual(a.predictions, b.predictions);
  assert.deepEqual(a.importance, b.importance);
  assert.equal(a.positive, 50);
  assert.equal(new Set(a.predictions.map((p) => p.id)).size, 100);
  assert.ok(a.metrics.balancedAccuracy > 0.85);
  assert.ok(a.importance.find((p) => p.key === 'views').mean > 0.2);
  assert.ok(a.predictions.every((p) => p.score >= 0 && p.score <= 1 && p.spread >= 0));
  assert.equal(a.groups[0].ids.length + a.groups[1].ids.length, 100);
});
test('fold-only imputation/vocabulary and exact forest seeds prevent held-out preprocessing leakage', () => {
  const rows = source(),
    o = options({ features: ['comments'], treeCategories: ['tag'], forestImportance: false });
  const records = targetRecords(rows, o).records.sort((a, b) => a.row.id.localeCompare(b.row.id));
  const { folds } = stratifiedFolds(records, 5);
  for (const r of folds[0]) {
    r.row.comments = 1000000;
    r.row.tags = ['held-only'];
  }
  const training = folds.slice(1).flat(),
    fitted = fitTreeFeatures(training, o);
  assert.ok(!fitted.features.some((f) => f.label.includes('held-only')));
  const model = fitRandomForest(
    transformTreeFeatures(training, fitted).values,
    training.map((r) => r.target),
    config({ trees: 30, depth: 5, leaf: 3, seed: 2702 }),
  );
  const held = transformTreeFeatures(folds[0], fitted).values,
    result = runAnalysis(rows, o);
  held.forEach((v, i) =>
    near(
      result.predictions.find((p) => p.id === folds[0][i].row.id).score,
      predictRandomForest(model, v).score,
    ),
  );
});
test('scope, availability, target leakage, constant features and minority limits stay explicit', () => {
  const rows = source();
  rows[0].status = 'deleted';
  rows.push({ ...rows[1] });
  const r = runAnalysis(
    rows,
    options({
      treeTarget: 'views',
      treeThreshold: 5000,
      features: ['views', 'commentRate', 'comments'],
    }),
  );
  assert.equal(r.n, 99);
  assert.equal(r.scope.excluded.duplicate, 1);
  assert.deepEqual(r.blocked, ['views', 'commentRate']);
  const c = runAnalysis(
    source().map((r) => ({ ...r, comments: 5 })),
    options({ features: ['comments'] }),
  );
  assert.equal(c.features.length, 0);
  assert.ok(c.warnings.some((w) => w.includes('分岐のない木')));
  assert.throws(() => runAnalysis(source(), options({ playlists: ['target'] })), /それぞれ2曲/);
  const fewer = source().map((r, i) => ({ ...r, userMeta: { favorite: i < 2 } }));
  assert.equal(runAnalysis(fewer, options({ treeTarget: 'favorite' })).folds, 2);
});
test('permutation evaluation uses at most 100 held-out videos per class per fold and can be disabled', () => {
  const rows = Array.from({ length: 1100 }, (_, i) => ({
    ...source()[i % 100],
    id: 'sm' + (i + 1),
  }));
  const a = runAnalysis(rows, options({ treeFolds: 3, forestImportance: true }));
  assert.ok(a.permutation.every((p) => p.n <= 200 && p.drops.length === 3));
  const b = runAnalysis(source(), options({ forestImportance: false }));
  assert.deepEqual(b.importance, []);
  assert.deepEqual(b.permutation, []);
});
test('invalid settings, data, row caps and work budgets fail clearly', () => {
  for (const extra of [
    { forestTrees: 0 },
    { forestDepth: 9 },
    { forestMinLeaf: 0 },
    { forestFeatures: 'bad' },
    { forestImportance: 'yes' },
  ])
    assert.throws(() => runAnalysis(source(), options(extra)));
  assert.throws(() => fitRandomForest([[0], [NaN]], [0, 1], config()), /データ/);
  assert.throws(
    () => fitRandomForest([[0], [1]], [0, 1], config(), { scans: 0, limit: 1 }),
    /計算量上限/,
  );
  assert.throws(() => runAnalysis(source().slice(0, 9), options()), /10〜3000/);
  assert.throws(
    () =>
      runAnalysis(
        Array.from({ length: 3001 }, (_, i) => ({ ...source()[i % 100], id: 'sm' + (i + 1) })),
        options(),
      ),
    /10〜3000/,
  );
});
test('forest CSV exports held-out scores, permutation repeats, seeds and full tree structure safely', () => {
  const csv = analysisCsv(runAnalysis(source(), options()));
  for (const text of [
    'アンサンブル学習',
    '校正なし',
    'Permutation importance',
    '低下量3',
    '説明用モデル',
    '子ノード',
    'sm100',
  ])
    assert.ok(csv.includes(text), text);
  assert.match(csv, /'=悪意/);
  assert.doesNotMatch(csv, /\bNaN\b|\bInfinity\b|\bundefined\b/);
  assert.match(csv, /なし（元の数値）/);
});
