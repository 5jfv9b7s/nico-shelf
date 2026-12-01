import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fitSvm, svmDecision } from '../src/app/analytics/svm.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { analysisCsv } from '../src/app/analytics/export.js';

import {
  targetRecords,
  fitTreeFeatures,
  transformTreeFeatures,
} from '../src/app/analytics/classification-data.js';
import { stratifiedFolds } from '../src/app/analytics/classification-evaluation.js';
import {
  fitLogisticScaling,
  scaleLogisticValues,
} from '../src/app/analytics/logistic-regression.js';

const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) < tol, a + ' != ' + b);
const source = () =>
  Array.from({ length: 60 }, (_, i) => ({
    id: 'sm' + (i + 1),
    title: i ? '曲' + i : '=悪意,\n"タイトル"',
    views: 1000 + i * 120,
    comments: 20 + ((i * 17) % 31),
    duration: 80 + i * 3,
    tags: i % 3 ? ['特徴A'] : ['特徴B'],
    memberships:
      i % 4 === 0 || i % 7 === 0
        ? [{ id: 'target', name: '同じ名前' }]
        : [{ id: 'other', name: '同じ名前' }],
  }));
const options = (extra) => ({
  ...analysisDefaults(),
  method: 'svm',
  treePlaylist: 'target',
  features: ['views', 'comments', 'duration'],
  treeCategories: ['tag'],
  ...extra,
});

test('linear C-SVC recovers an exact separating hyperplane and feasible primal/dual solution', () => {
  const m = fitSvm([[-2], [-1], [1], [2]], [0, 0, 1, 1], { tolerance: 1e-8 });
  assert.equal(m.converged, true);
  near(m.weights[0], 1);
  near(m.intercept, 0);
  near(m.primal, 0.5);
  near(m.dual, 0.5);
  near(m.equalityResidual, 0, 1e-12);
  near(svmDecision(m, [0.5]), 0.5);
  assert.equal(m.support.length, 2);
  assert.ok(m.support.every((s) => s.alpha >= 0 && s.alpha <= 1));
});
test('RBF solves XOR and handles identical vectors with conflicting classes without division by zero', () => {
  const m = fitSvm(
    [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ],
    [0, 1, 1, 0],
    { kernel: 'rbf', C: 10, gamma: 0.5, tolerance: 1e-8 },
  );
  assert.equal(m.converged, true);
  assert.deepEqual(
    [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ].map((v) => (svmDecision(m, v) >= 0 ? 1 : 0)),
    [0, 1, 1, 0],
  );
  const duplicate = fitSvm([[0], [0], [0], [0]], [0, 0, 0, 1]);
  assert.equal(duplicate.converged, true);
  assert.ok(svmDecision(duplicate, [0]) < 0);
  assert.ok(Number.isFinite(duplicate.primal));
  near(duplicate.equalityResidual, 0);
});
test('each held-out video is predicted once and target IDs are distinct from equal display names', () => {
  const rows = source(),
    a = runAnalysis(rows, options()),
    b = runAnalysis([...rows].reverse(), options());
  assert.deepEqual(a.predictions, b.predictions);
  assert.equal(a.n, 60);
  assert.equal(a.positive, rows.filter((v) => v.memberships[0].id === 'target').length);
  assert.equal(new Set(a.predictions.map((p) => p.id)).size, 60);
  assert.equal(
    a.groups.reduce((sum, g, i) => sum + (i < 2 ? g.ids.length : 0), 0),
    60,
  );
  assert.equal(a.probability, undefined);
  assert.ok(a.predictions.every((p) => Number.isFinite(p.score)));
});
test('missing, scope, availability, derived-target leakage and constant/intercept-only data stay explicit', () => {
  const rows = source();
  rows[0].status = 'deleted';
  rows.push({ ...rows[1] });
  const r = runAnalysis(
    rows,
    options({
      treeTarget: 'views',
      treeThreshold: 4500,
      features: ['views', 'commentRate', 'comments'],
    }),
  );
  assert.equal(r.n, 59);
  assert.deepEqual(r.blocked, ['views', 'commentRate']);
  assert.equal(r.scope.excluded.duplicate, 1);
  const constant = source().map((v) => ({ ...v, comments: 5, tags: [] }));
  const c = runAnalysis(constant, options({ features: ['comments'], treeCategories: [] }));
  assert.equal(c.coefficients.length, 0);
  assert.ok(c.warnings.some((w) => w.includes('切片だけ')));
  assert.throws(() => runAnalysis(source(), options({ playlists: ['target'] })), /それぞれ2曲/);
});
test('input errors, unfinished optimization and work limits never become silent successes', () => {
  assert.throws(() => fitSvm([[0], [1]], [0, 1], { C: 0 }), /Cは/);
  assert.throws(() => fitSvm([[0], [1]], [0, 1], { kernel: 'unknown' }), /カーネル/);
  assert.throws(() => fitSvm([[0], [1]], [0, 1], {}, { work: 0, limit: 1 }), /計算量上限/);
  assert.throws(() => runAnalysis(source().slice(0, 9), options()), /10〜2000/);
  const r = runAnalysis(source(), options({ svmIterations: 1 }));
  assert.ok(r.warnings.some((w) => w.includes('未収束')));
});
test('SVM CSV keeps fold decisions separate from the all-data support vectors and protects titles', () => {
  const csv = analysisCsv(runAnalysis(source(), options()));
  for (const text of [
    'SVM',
    '判定値（確率ではない）',
    '説明用サポートベクトル',
    '主双対ギャップ',
    '母標準偏差',
    'sm60',
  ])
    assert.ok(csv.includes(text), text);
  assert.match(csv, /'=悪意/);
  assert.doesNotMatch(csv, /\bundefined\b|\bNaN\b|\bInfinity\b/);
});

const path = new URL('./fixtures/svm-reference.json', import.meta.url);
test(
  'linear and RBF C-SVC scores/objectives match independent scikit-learn references',
  { skip: !existsSync(path) },
  () => {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    for (const r of data.cases) {
      const model = fitSvm(r.values, r.labels, {
        C: r.C,
        kernel: r.kernel,
        gamma: r.gamma,
        tolerance: 1e-7,
        maxIterations: 100000,
      });
      assert.equal(model.converged, true, r.name);
      r.test.forEach((v, i) => near(svmDecision(model, v), r.scores[i], 0.0002));
      near(model.dual, r.dual, 0.0002);
      if (r.weights) model.weights.forEach((w, j) => near(w, r.weights[j], 0.0002));
    }
  },
);

test('fold preprocessing fits medians, category vocabulary and scaling only on training videos', () => {
  const rows = source();
  const o = options();
  const records = targetRecords(rows, o).records;
  records.sort((a, b) => String(a.row.id).localeCompare(String(b.row.id)));
  const { folds } = stratifiedFolds(records, o.treeFolds);
  for (const r of folds[0]) {
    r.row.comments = 1000000;
    r.row.tags = ['held-only'];
  }
  const training = folds.slice(1).flat();
  const fitted = fitTreeFeatures(training, o);
  assert.ok(!fitted.features.some((f) => f.label.includes('held-only')));
  const raw = transformTreeFeatures(training, fitted);
  const scaling = fitLogisticScaling(raw.values, fitted.features, o.logCounts);
  const values = scaleLogisticValues(raw.values, fitted.features, scaling, o.logCounts);
  const model = fitSvm(
    values,
    training.map((r) => r.target),
  );
  const held = scaleLogisticValues(
    transformTreeFeatures(folds[0], fitted).values,
    fitted.features,
    scaling,
    o.logCounts,
  );
  const result = runAnalysis(rows, o);
  for (let i = 0; i < held.length; i++) {
    const actual = result.predictions.find((p) => p.id === folds[0][i].row.id);
    near(actual.score, svmDecision(model, held[i]), 1e-8);
  }
});
