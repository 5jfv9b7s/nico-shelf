import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  fitGaussianMixture,
  gaussianExpectation,
  gaussianMaximization,
  mixtureParameterCount,
} from '../src/app/analytics/gaussian-mixture.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { analysisCsv } from '../src/app/analytics/export.js';
import { gaussianMixtureAnalysis } from '../src/app/analytics/gaussian-mixture-analysis.js';

const fixtures = JSON.parse(
  readFileSync(new URL('./fixtures/gmm-reference.json', import.meta.url)),
);
const near = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) < tol, `${a} != ${b}`);
function nestedNear(a, b, tol = 1e-7) {
  if (Array.isArray(a)) {
    assert.equal(a.length, b.length);
    a.forEach((v, i) => nestedNear(v, b[i], tol));
  } else near(a, b, tol);
}
function rows() {
  return fixtures.cases
    .find((c) => c.name === 'overlap-full')
    .values.map((v, i) => ({
      id: 'sm' + (i + 1),
      title: i ? '曲' + i : '=悪意,\n"タイトル"',
      views: 100 + v[0] * 10,
      comments: 50 + v[1] * 5,
      mylists: 10 + Math.abs(Math.sin(i)) * 0.1,
      memberships: [{ id: i % 2 ? 'a' : 'b', name: '同じ名前' }],
    }));
}
const options = (extra) => ({
  ...analysisDefaults(),
  method: 'clusters',
  clusterMethod: 'gmm',
  k: 2,
  features: ['views', 'comments'],
  logCounts: false,
  ...extra,
});

test('E/M updates, final parameters, responsibilities and information criteria match six scikit-learn reference cases', () => {
  for (const ref of fixtures.cases)
    for (const [key, maxIterations] of [
      ['oneStep', 1],
      ['final', 500],
    ]) {
      const m = fitGaussianMixture(ref.values, ref.k, {
        covariance: ref.covariance,
        regularization: ref.regularization,
        starts: 1,
        maxIterations,
        tolerance: 1e-10,
        initialModel: ref.initial,
      });
      const tolerance = key === 'oneStep' ? 1e-9 : 3e-5;
      for (const field of ['weights', 'means', 'covariances', 'responsibilities', 'scores'])
        nestedNear(m[field], ref[key][field], tolerance);
      for (const field of ['logLikelihood', 'bic', 'aic']) near(m[field], ref[key][field], 1e-6);
      if (key === 'final') assert.equal(m.converged, true);
      m.responsibilities.forEach((row) => {
        near(
          row.reduce((a, b) => a + b),
          1,
          1e-12,
        );
        assert.ok(row.every((v) => v >= 0 && v <= 1));
      });
    }
});

test('log-sum-exp prevents underflow and full covariance is symmetric, regularized and finite for identical coordinates', () => {
  const model = {
    weights: [0.5, 0.5],
    means: [
      [10000, 0],
      [-10000, 0],
    ],
    covariances: [
      [1, 1],
      [1, 1],
    ],
  };
  const e = gaussianExpectation(
    [
      [0, 0],
      [10000, 0],
    ],
    model,
  );
  near(e.responsibilities[0][0], 0.5);
  assert.equal(e.responsibilities[1][0], 1);
  assert.ok(e.scores.every(Number.isFinite));
  const values = [
      [1, 1],
      [1, 1],
      [2, 2],
      [2, 2],
    ],
    resp = [
      [1, 0],
      [1, 0],
      [0, 1],
      [0, 1],
    ];
  const m = gaussianMaximization(values, resp, 'full', 0.0001);
  near(m.covariances[0][0][0], 0.0001);
  near(m.covariances[0][0][1], 0);
  const evaluated = gaussianExpectation(values, m, 'full');
  assert.ok(evaluated.scores.every(Number.isFinite));
});

test('Gaussian mixture scope is ID-based, missing is excluded, input is immutable, and ordering is reproducible', () => {
  const source = rows();
  source[0].comments = null;
  source[1].status = 'deleted';
  source.push({ ...source[2] });
  const before = JSON.stringify(source),
    a = runAnalysis(source, options({ playlists: ['a', 'b'] })),
    b = runAnalysis([...source].reverse(), options({ playlists: ['b', 'a'] }));
  assert.equal(a.n, 128);
  assert.equal(a.missing, 1);
  assert.equal(a.scope.excluded.deleted, 1);
  assert.equal(a.scope.excluded.duplicate, 1);
  assert.equal(JSON.stringify(source), before);
  assert.deepEqual(a.points, b.points);
  assert.equal(
    a.groups.reduce((sum, g) => sum + g.count, 0),
    a.n,
  );
  near(
    a.groups.reduce((sum, g) => sum + g.effective, 0),
    a.n,
    1e-8,
  );
  assert.ok(a.points.every((p) => p.entropy >= -1e-12 && p.entropy <= 1 + 1e-12));
});

test('k=1 and multiple k comparisons use the same videos/features and correct diagonal/full parameter counts', () => {
  assert.equal(mixtureParameterCount(2, 3, 'diag'), 13);
  assert.equal(mixtureParameterCount(2, 3, 'full'), 19);
  const one = runAnalysis(rows(), options({ k: 1 }));
  assert.ok(one.points.every((p) => p.maximum === 1 && p.entropy === 0 && p.group === 0));
  const compared = runAnalysis(rows(), options({ gmmCompare: true, gmmStarts: 1 }));
  assert.deepEqual(
    compared.comparison.map((c) => c.k),
    [1, 2, 3, 4, 5, 6, 7, 8],
  );
  assert.equal(compared.comparisonComplete, true);
  const selected = compared.comparison.find((c) => c.k === 2);
  near(selected.bic, compared.bic);
  near(selected.logLikelihood, compared.logLikelihood);
  compared.comparison
    .filter((c) => !c.error)
    .forEach((c) => near(c.bic, c.parameters * Math.log(compared.n) - 2 * c.logLikelihood));
});

test('constant columns, nonconvergence, invalid options, collapsed components and work limits stay explicit', () => {
  const source = rows();
  source.forEach((v) => (v.mylists = 5));
  const r = runAnalysis(
    source,
    options({ features: ['views', 'comments', 'mylists'], gmmIterations: 1 }),
  );
  assert.deepEqual(r.dropped, ['mylists']);
  assert.ok(r.warnings.some((w) => w.includes('未収束')));
  assert.throws(() => runAnalysis(source.slice(0, 19), options()), /20〜10000/);
  assert.throws(() => runAnalysis(source, options({ k: 9 })), /1〜8/);
  assert.throws(() => runAnalysis(source, options({ gmmRegularization: 0 })), /正則化/);
  assert.throws(
    () =>
      fitGaussianMixture(
        [
          [1, 2],
          [1, 2],
        ],
        2,
      ),
    /異なる特徴/,
  );
  assert.throws(
    () =>
      fitGaussianMixture(
        [
          [1, 2],
          [2, 3],
        ],
        1,
        {},
        { work: 0, limit: 1 },
      ),
    /計算量上限/,
  );
  assert.throws(
    () =>
      gaussianMaximization(
        [
          [0, 0],
          [1, 1],
        ],
        [
          [1, 0],
          [1, 0],
        ],
      ),
    /重みがほぼ0/,
  );
});

test('CSV retains all model probabilities, covariance, settings, comparisons and protected titles', () => {
  const r = runAnalysis(rows(), options({ gmmCovariance: 'full', gmmCompare: true, gmmStarts: 1 })),
    csv = analysisCsv(r);
  for (const text of [
    'EM（混合ガウスモデル）',
    'BIC',
    'AIC',
    '標本標準偏差',
    '所属確率（モデル内の責務）',
    '共分散',
    'sm130',
    '初期化',
    '正規化エントロピー',
  ])
    assert.ok(csv.includes(text), text);
  assert.match(csv, /'=悪意/);
  assert.doesNotMatch(csv, /\bundefined\b|\bNaN\b|\bInfinity\b/);
});

test('budget exhaustion during optional k comparison keeps the selected model and marks partial results', () => {
  const source = rows(),
    o = options(),
    selected = gaussianMixtureAnalysis(source, o);
  const partial = gaussianMixtureAnalysis(
    source,
    { ...o, gmmCompare: true },
    { work: 0, limit: selected.work + 1 },
  );
  assert.equal(partial.comparisonComplete, false);
  assert.equal(partial.n, source.length);
  assert.deepEqual(partial.points, selected.points);
  near(partial.bic, selected.bic);
  assert.ok(partial.warnings.some((w) => w.includes('比較は計算量上限')));
  assert.equal(partial.comparison.find((c) => c.k === 2).bic, selected.bic);
});

test('full covariance detects a variance direction at the regularization floor even with large diagonal variances', () => {
  const source = rows().map((r, i) => ({ ...r, views: 100 + i, comments: 200 + 2 * i }));
  const r = runAnalysis(source, options({ gmmCovariance: 'full', gmmStarts: 1 }));
  assert.ok(r.minimumVariances.some((v) => v < 0.000101));
  assert.ok(r.warnings.some((w) => w.includes('分散が正則化')));
});
