import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { densityClusters, dbscanAnalysis } from '../src/app/analytics/discovery/dbscan.js';
import { indicatorCA, mcaAnalysis } from '../src/app/analytics/discovery/mca.js';
import {
  categoryDistribution,
  jsDistance,
  profileAnalysis,
  rediscoverAnalysis,
  timelineAnalysis,
  confirmedRegistration,
  observedTime,
  referenceEnd,
  DAY,
} from '../src/app/analytics/discovery/profiles.js';
import { supporterAnalysis } from '../src/app/analytics/discovery/supporters.js';
import { NEW_METHODS } from '../src/app/analytics/discovery/config.js';
import { validateDiscoveryData, discoveryIds } from '../src/app/analytics/discovery/contracts.js';
import {
  pipelineDefinition,
  nodeParameters,
  validatePipelineDefinition,
  pipelineDefaults,
} from '../src/app/analytics/pipeline/config.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { runPipelineUnit } from '../src/app/analytics/pipeline/run.js';
import {
  validateCheckpoint,
  artifactFingerprint,
} from '../src/app/analytics/pipeline/checkpoint.js';
import { createAnalysisPackage, parseHistoryFile } from '../src/app/analytics/history/contracts.js';
import { discoveryOutput } from '../src/ui/analytics/workspace/discovery.js';
import { pipelineWorkspace } from '../src/ui/analytics/workspace/pipeline.js';
import { studioDefaults } from '../src/app/analytics/core/workspace-state.js';
import { studioRows } from './fixtures/studio-source.mjs';
const refs = JSON.parse(
  readFileSync(new URL('./fixtures/discovery-reference.json', import.meta.url)),
);
const near = (a, b, tol = 1e-9) => {
  if (Array.isArray(a)) {
    assert.equal(a.length, b.length);
    a.forEach((v, i) => near(v, b[i], tol));
  } else assert.ok(Math.abs(a - b) < tol, `${a} vs ${b}`);
};
const budget = () => ({ work: 0, limit: 150000000 });
const param = (kind, extra = {}) => ({ ...nodeParameters(kind), ...extra });
const fixed = '2026-12-12';
const options = () => ({ ...analysisDefaults(), logCounts: false });
const withTime = () =>
  studioRows().map((r, i) => ({
    ...r,
    memberships: (r.memberships || []).map((p) => ({
      ...p,
      added_at: i >= 80 ? '2026-11-01T03:00:00Z' : '2015-01-01T03:00:00Z',
    })),
  }));
async function finish(nodes, rows = withTime(), checkpoint = null) {
  const pipeline = {
      ...pipelineDefinition(),
      nodes: [
        ...pipelineDefinition().nodes,
        ...nodes.map(([id, kind, parent = 'source', extra = {}]) => ({
          id,
          kind,
          parent,
          params: param(kind, extra),
        })),
      ],
    },
    configuration = { options: analysisDefaults(), definition: null, pipeline };
  let r;
  do {
    r = await runPipelineUnit(
      { rows, configuration, checkpoint },
      { runId: 'discovery-test', ownerGeneration: 0 },
    );
    checkpoint = r.checkpoint;
  } while (!r.envelope);
  return r;
}
for (const [i, r] of refs.density.entries())
  test('DBSCAN sklearn reference ' + i + ' labels, core/border/noise and k-distance', () => {
    const m = densityClusters(r.values, r.eps, r.minPts, budget());
    assert.deepEqual(m.labels, r.labels);
    assert.deepEqual(m.core, r.core);
    assert.deepEqual(m.counts, r.counts);
    near(m.kDistances, r.kDistances);
  });
test('DBSCAN normalizes video ID order and refuses invalid dimensions/minPts; zero variability is explicit', () => {
  const a = { ids: ['sm2', 'sm1', 'sm3'], keys: ['x'], values: [[0.1], [0], [9]] },
    p = param('dbscan', { eps: 0.2, minPts: 2, scale: 'none' }),
    r = dbscanAnalysis(a, p, budget());
  const b = { ...a, ids: [...a.ids].reverse(), values: [...a.values].reverse() };
  assert.deepEqual(dbscanAnalysis(b, p, budget()), r);
  assert.equal(r.noise, 1);
  assert.throws(() => densityClusters([[1], [2]], 1, 3, budget()));
  assert.throws(
    () => dbscanAnalysis({ ...a, values: [[1], [1], [1]] }, { ...p, scale: 'standard' }, budget()),
    /変動/,
  );
});
for (const [i, r] of refs.mca.entries())
  test(
    'MCA independent NumPy reference ' + i + ' matches raw inertia, masses and Gram coordinates',
    () => {
      const m = indicatorCA(r.input, r.components),
        gram = (x) => x.map((a) => x.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
      near(m.eigenvalues, r.eigenvalues);
      near(m.inertia, r.inertia);
      near(m.masses, r.masses);
      near(gram(m.values), r.rowGram);
      near(gram(m.columnCoordinates), r.columnGram);
      for (let d = 0; d < m.dimensions; d++)
        near(
          m.contributions.reduce((s, r) => s + r[d], 0),
          1,
        );
    },
  );
test('MCA balances multi-label attribute blocks, records missing cases, and ignores playlist display names', () => {
  const rows = withTime()
      .slice(0, 20)
      .map((r, i) => ({ ...r, tags: i % 2 ? ['A', 'B', 'C'] : ['D'] })),
    p = param('mca', { rowField: 'tag', columnField: 'playlist', minCount: 1 });
  const a = mcaAnalysis(rows, p, budget()),
    b = mcaAnalysis(
      rows.map((r) => ({
        ...r,
        memberships: r.memberships.map((p) => ({ ...p, name: 'renamed' })),
      })),
      p,
      budget(),
    );
  near(
    a.model.masses.filter((_, i) => a.items[i].field === 'tag').reduce((s, x) => s + x, 0),
    0.5,
  );
  assert.deepEqual(a.values, b.values);
  assert.deepEqual(a.ids, b.ids);
  validateDiscoveryData('mca', a);
  assert.throws(
    () =>
      indicatorCA([
        [0.5, 0.5],
        [0.5, 0.5],
        [0.5, 0.5],
      ]),
    /変化/,
  );
});
test('profile multi-label prevalence and fractional mass use different denominators; entropy/JS match SciPy', () => {
  const d = categoryDistribution([
    { id: 'sm1', values: ['A', 'B'] },
    { id: 'sm2', values: ['B'] },
    { id: 'sm3', values: null },
    { id: 'sm4', values: [] },
  ]);
  assert.equal(d.n, 4);
  assert.equal(d.labeled, 2);
  assert.equal(d.unknown, 1);
  assert.equal(d.empty, 1);
  near(d.items.find((v) => v.key === 'B').share, 0.5);
  near(d.items.find((v) => v.key === 'B').mass, 0.75);
  near(jsDistance(refs.js.p, refs.js.q), refs.js.distance);
  near(jsDistance([1, 0], [0, 1]), 1);
  near(jsDistance([1, 0], [1, 0]), 0);
  assert.equal(jsDistance([0, 0], [1, 0]), null);
  near(categoryDistribution([{ values: ['a'] }, { values: ['b'] }]).entropy, refs.js.entropy);
});
test('profile uses stable list IDs with identical names, current scope baseline, raw numerical summaries and category drill-down', () => {
  const rows = withTime().slice(0, 120),
    p = param('profile', { playlistId: 'a' }),
    d = profileAnalysis(rows, p, options(), budget());
  assert.equal(d.ids.length, 60);
  assert.equal(d.baseline.n, 120);
  assert.equal(d.cohort.n, 60);
  assert.deepEqual(discoveryIds('profile', d, 'category', 0, 20), d.items[0].ids);
  validateDiscoveryData('profile', d);
  const renamed = rows.map((r) => ({
    ...r,
    memberships: r.memberships.map((p) => ({ ...p, name: 'anything' })),
  }));
  assert.deepEqual(profileAnalysis(renamed, p, options(), budget()), d);
  assert.throws(
    () => profileAnalysis(rows, { ...p, playlistId: 'not-present' }, options(), budget()),
    /ありません/,
  );
});
test('only timezone-qualified observed timestamps are accepted; list-specific earliest time excludes removed memberships', () => {
  assert.equal(observedTime('0'), null);
  assert.equal(observedTime('2026-02-30T01:00:00Z'), null);
  assert.equal(observedTime('2026-01-01'), null);
  const r = {
    memberships: [
      { id: 'a', added_at: '2020-01-01T00:00:00Z' },
      { id: 'b', added_at: '2015-01-01T00:00:00Z' },
      { id: 'c', present: false, added_at: '2008-01-01T00:00:00Z' },
    ],
  };
  assert.equal(confirmedRegistration(r), Date.parse('2015-01-01T00:00:00Z'));
  assert.equal(confirmedRegistration(r, 'a'), Date.parse('2020-01-01T00:00:00Z'));
  assert.equal(confirmedRegistration(r, 'x'), null);
});
test('rediscovery separates recent and old cohorts by observed dates, keeps unknowns separate, and ranks shared metadata only', () => {
  const rows = [
    ['sm1', 'A', '2026-11-01'],
    ['sm2', 'A', '2026-11-02'],
    ['sm3', 'A', '2015-01-01'],
    ['sm4', 'B', '2015-01-01'],
    ['sm5', 'A', null],
  ].map(([id, tag, date]) => ({
    id,
    tags: [tag],
    memberships: [
      { id: 'x', name: '最近のお気に入り', ...(date ? { added_at: date + 'T00:00:00Z' } : {}) },
    ],
  }));
  const d = rediscoverAnalysis(
    rows,
    param('rediscover', { field: 'tag', referenceDate: fixed }),
    budget(),
  );
  assert.deepEqual(d.ids, ['sm3']);
  assert.equal(d.counts.unknown, 1);
  assert.equal(d.counts.recent, 2);
  assert.equal(d.counts.older, 2);
  near(d.records[0].score, 1);
  validateDiscoveryData('rediscover', d);
  const unknown = rediscoverAnalysis(
    rows.map((r) => ({ ...r, memberships: [] })),
    param('rediscover', { field: 'tag', referenceDate: fixed }),
    budget(),
  );
  assert.equal(unknown.counts.unknown, 5);
  assert.equal(unknown.records.length, 0);
  assert.match(unknown.reason, /日時/);
});
test('timeline uses JST boundaries, preserves empty windows and returns null for unavailable comparisons', () => {
  const source = [
    ['sm1', '2023-12-31T14:59:59Z'],
    ['sm2', '2023-12-31T15:00:00Z'],
    ['sm3', '2026-01-01T00:00:00Z'],
    ['sm4', null],
    ['sm5', '2028-01-01T00:00:00Z'],
  ].map(([id, time]) => ({
    id,
    tags: ['A'],
    memberships: [{ id: 'x', ...(time ? { added_at: time } : {}) }],
  }));
  const p = param('timeline', { field: 'tag', referenceDate: fixed, minWindow: 1 }),
    d = timelineAnalysis(source, p, budget());
  assert.equal(d.windows.length, 4);
  assert.equal(d.windows[0].n, 1);
  assert.equal(d.windows[1].n, 1);
  assert.equal(d.windows[2].n, 0);
  assert.equal(d.windows[3].distance, null);
  assert.equal(d.windows[1].distance, 0);
  assert.equal(d.counts.unknown, 1);
  assert.equal(d.counts.future, 1);
  validateDiscoveryData('timeline', d);
  const published = timelineAnalysis(
    source.map((r) => ({ ...r, published_at: '2010-01-01T00:00:00Z', memberships: [] })),
    { ...p, timeSource: 'published' },
    budget(),
  );
  assert.equal(published.ids.length, 5);
  assert.equal(published.counts.unknown, 0);
});
test('supporter residuals match independent NumPy least squares and enforce metadata/minimum-view/age eligibility', () => {
  const r = refs.supporters,
    end = referenceEnd(fixed),
    rows = r.views.map((v, i) => ({
      id: 'sm' + (i + 1),
      views: v,
      mylists: r.reaction[i],
      published_at: new Date(end - r.ageDays[i] * DAY - 1000).toISOString(),
    }));
  const d = supporterAnalysis(rows, param('supporters', { referenceDate: fixed }), budget());
  near(
    d.model.coefficients.map((c) => c.value),
    r.coefficients,
    1e-8,
  );
  for (const point of d.records) {
    const i = Number(point.id.slice(2)) - 1;
    near(point.residual, r.residuals[i], 1e-8);
    assert.ok(point.residual > 0);
  }
  validateDiscoveryData('supporters', d);
  assert.throws(
    () =>
      supporterAnalysis(
        rows,
        { ...param('supporters'), referenceDate: fixed, minViews: 1000000 },
        budget(),
      ),
    /8曲/,
  );
});
test('all six methods preserve snapshots, ID joins, checkpoint replay and account-bound history; MCA can feed DBSCAN', async () => {
  const nodes = [
    ['m', 'mca'],
    ['d', 'dbscan', 'm', { minPts: 3 }],
    ['p', 'profile'],
    ['r', 'rediscover', 'source', { referenceDate: fixed }],
    ['t', 'timeline', 'source', { referenceDate: fixed, minWindow: 1 }],
    ['s', 'supporters', 'source', { referenceDate: fixed }],
  ];
  const result = await finish(nodes);
  assert.equal(
    result.envelope.status,
    'succeeded',
    JSON.stringify(result.checkpoint.completed.map((a) => [a.kind, a.error])),
  );
  assert.ok(result.checkpoint.snapshot.rows.some((r) => r.memberships?.some((p) => p.added_at)));
  const cp = await validateCheckpoint(JSON.parse(JSON.stringify(result.checkpoint))),
    replay = await finish(nodes, withTime(), cp);
  assert.deepEqual(replay.checkpoint.completed, result.checkpoint.completed);
  const pkg = await createAnalysisPackage(result.envelope, result.envelope.configuration);
  assert.equal(
    (await parseHistoryFile(JSON.stringify(pkg))).package.envelope.methodId,
    'pipeline.dag',
  );
  const fresh = await finish(nodes, result.checkpoint.snapshot.rows);
  assert.deepEqual(
    fresh.checkpoint.completed.map((a) => a.fingerprint),
    result.checkpoint.completed.map((a) => a.fingerprint),
  );
});
test('each new output selects IDs within its parent and rejects corrupted required fields even after rehash', async () => {
  for (const kind of NEW_METHODS.map((m) => m.id)) {
    const result = await finish([
      [
        'n',
        kind,
        'source',
        ...(['timeline', 'rediscover', 'supporters'].includes(kind)
          ? [{ referenceDate: fixed }]
          : []),
      ],
    ]);
    const bad = structuredClone(result.checkpoint),
      a = bad.completed[1];
    assert.equal(a.status, 'succeeded', a.error);
    if (kind === 'mca') a.data.model.masses = '<svg>';
    else if (kind === 'dbscan') a.data.records[0].group = 999;
    else if (kind === 'profile') a.data.cohort.n = '<svg>';
    else if (kind === 'rediscover') a.data.counts.unknown = '<svg>';
    else if (kind === 'timeline') a.data.windows[0].n = '<svg>';
    else a.data.model.n = '<svg>';
    a.fingerprint = await artifactFingerprint(a);
    await assert.rejects(() => validateCheckpoint(bad), /発見/);
    const missing = structuredClone(result.checkpoint),
      b = missing.completed[1];
    if (kind === 'mca') b.data.model.masses[0] = 2;
    else if (kind === 'dbscan') delete b.data.minPts;
    else if (kind === 'profile') delete b.data.cohort.empty;
    else if (kind === 'rediscover') delete b.data.counts.recentClassified;
    else if (kind === 'timeline') delete b.data.counts.unknown;
    else delete b.data.excluded.metadata;
    b.fingerprint = await artifactFingerprint(b);
    await assert.rejects(() => validateCheckpoint(missing), /発見/);
  }
});
test('new settings reject invalid dates, duplicated MCA fields and leakage; budget exhaustion is explicit', () => {
  for (const [kind, extra] of [
    ['mca', { columnField: 'voice' }],
    ['dbscan', { eps: 0 }],
    ['rediscover', { referenceDate: '2026-02-30' }],
    ['timeline', { binMonths: 0 }],
    ['supporters', { minViews: 0 }],
  ]) {
    const d = {
      ...pipelineDefinition(),
      nodes: [
        ...pipelineDefinition().nodes,
        { id: 'n', kind, parent: 'source', params: param(kind, extra) },
      ],
    };
    assert.throws(() => validatePipelineDefinition(d));
  }
  assert.throws(() => densityClusters([[0], [1], [2]], 1, 2, { work: 0, limit: 1 }), /計算量/);
  const d = {
    ...pipelineDefinition(),
    nodes: [
      ...pipelineDefinition().nodes,
      { id: 'm', kind: 'mca', parent: 'source', params: param('mca') },
      { id: 'x', kind: 'extract', parent: 'm', params: param('extract', { mode: 'category' }) },
      { id: 'e', kind: 'evaluate', parent: 'x', params: param('evaluate') },
    ],
  };
  assert.throws(() => validatePipelineDefinition(d), /流用|接続/);
});
test('new UI escapes categories and exposes date inputs, metadata limits, diagrams and drill-down buttons', async () => {
  const result = await finish(
    [['p', 'profile', 'source', { field: 'tag' }]],
    withTime().map((r) => ({ ...r, tags: ['<svg onload=evil>'] })),
  );
  const a = result.checkpoint.completed[1],
    html = discoveryOutput(a, new Map(), false);
  assert.ok(html.includes('&lt;svg'));
  assert.ok(!html.includes('<svg onload=evil>'));
  const state = {
    analysis: analysisDefaults(),
    analyticsStudio: {
      ...studioDefaults(),
      enabled: true,
      pipeline: {
        ...pipelineDefaults(),
        definition: {
          ...pipelineDefinition(),
          nodes: [
            ...pipelineDefinition().nodes,
            {
              id: 'r',
              kind: 'rediscover',
              parent: 'source',
              params: param('rediscover', { referenceDate: fixed }),
            },
          ],
        },
      },
    },
  };
  state.analyticsStudio.pipeline.selected = state.analyticsStudio.pipeline.definition.nodes[1].id;
  assert.match(
    pipelineWorkspace(state, () => ''),
    /type="date"/,
  );
  assert.match(html, /data-explore-mode="category"/);
});
test('timeline requires enough classified songs, not merely many rows with missing categories', () => {
  const source = Array.from({ length: 20 }, (_, i) => ({
    id: 'sm' + i,
    tags: i % 10 === 0 ? ['A'] : null,
    memberships: [{ id: 'x', added_at: i < 10 ? '2024-01-01T00:00:00Z' : '2025-01-01T00:00:00Z' }],
  }));
  const d = timelineAnalysis(
    source,
    param('timeline', { field: 'tag', referenceDate: fixed, minWindow: 5 }),
    budget(),
  );
  assert.equal(d.windows.length, 2);
  assert.equal(d.windows[1].n, 10);
  assert.equal(d.windows[1].labeled, 1);
  assert.equal(d.windows[1].distance, null);
});
test('profile computes full-catalog diversity while retaining only bounded display items and enforces its work budget', () => {
  const source = Array.from({ length: 200 }, (_, i) => ({
    id: 'sm' + i,
    tags: ['shared', 'unique' + i],
  }));
  const d = profileAnalysis(
    source,
    param('profile', { field: 'tag', maxItems: 5 }),
    options(),
    budget(),
  );
  assert.equal(d.items.length, 5);
  assert.equal(d.omitted, 196);
  near(d.items[0].mass, 0.5);
  assert.ok(d.cohort.entropy > 4);
  assert.throws(
    () =>
      profileAnalysis(source, param('profile', { field: 'tag' }), options(), { work: 0, limit: 1 }),
    /計算量/,
  );
});
