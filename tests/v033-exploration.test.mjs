import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  correspondenceTable,
  correspondenceAnalysis,
} from '../src/app/analytics/exploration/correspondence.js';
import { cooccurrenceNetwork } from '../src/app/analytics/exploration/network.js';
import { nearestNeighbors, setDistance } from '../src/app/analytics/exploration/neighbors.js';
import {
  isolationForest,
  expectedPath,
} from '../src/app/analytics/exploration/isolation-forest.js';
import {
  explorationIds,
  validateExplorationData,
  explorationCsvRecords,
} from '../src/app/analytics/exploration/contracts.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import {
  pipelineDefinition,
  nodeParameters,
  validatePipelineDefinition,
} from '../src/app/analytics/pipeline/config.js';
import { runPipelineUnit } from '../src/app/analytics/pipeline/run.js';
import {
  validateCheckpoint,
  artifactFingerprint,
} from '../src/app/analytics/pipeline/checkpoint.js';
import { createAnalysisPackage, parseHistoryFile } from '../src/app/analytics/history/contracts.js';
import { pipelineWorkspace } from '../src/ui/analytics/workspace/pipeline.js';
import { explorationHome } from '../src/ui/analytics/workspace/exploration.js';
import { studioDefaults } from '../src/app/analytics/core/workspace-state.js';
import { studioRows } from './fixtures/studio-source.mjs';
const reference = JSON.parse(
  readFileSync(new URL('./fixtures/exploration-reference.json', import.meta.url)),
);
const close = (a, b, tol = 1e-9) => {
  if (Array.isArray(a)) {
    assert.equal(a.length, b.length);
    a.forEach((v, i) => close(v, b[i], tol));
  } else assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);
};
const opts = () => ({ ...analysisDefaults(), logCounts: false, features: ['views', 'comments'] });
const param = (kind, extra = {}) => ({ ...nodeParameters(kind), ...extra });
const budget = () => ({ work: 0, limit: 30000000 });
const rows = [
  {
    id: 'sm1',
    tags: ['A', 'B', 'B'],
    views: 0,
    comments: 0,
    memberships: [
      { id: 'a', name: '同名' },
      { id: 'b', name: '同名' },
    ],
  },
  { id: 'sm2', tags: ['A', 'C'], views: 1, comments: 0, memberships: [{ id: 'a', name: '同名' }] },
  { id: 'sm3', tags: ['A', 'B'], views: 2, comments: 0, memberships: [{ id: 'b', name: '同名' }] },
  { id: 'sm4', tags: [], views: null, comments: 0, memberships: [] },
];
async function finish(nodes, source = studioRows(), checkpoint = null) {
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
  let value;
  do {
    value = await runPipelineUnit(
      { rows: source, configuration, checkpoint },
      { runId: 'exploration-test', ownerGeneration: 0 },
    );
    checkpoint = value.checkpoint;
  } while (!value.envelope);
  return value;
}
for (const [i, r] of reference.ca.entries())
  test(
    'CA independent NumPy reference ' +
      i +
      ' matches inertia, masses and signed principal coordinates',
    () => {
      const m = correspondenceTable(r.table);
      for (const k of [
        'eigenvalues',
        'inertia',
        'rowCoordinates',
        'columnCoordinates',
        'rowMass',
        'columnMass',
      ])
        close(m[k], r[k]);
      for (let d = 0; d < m.dimensions; d++) {
        close(
          m.rowContributions.reduce((s, r) => s + r[d], 0),
          1,
        );
        close(
          m.columnContributions.reduce((s, r) => s + r[d], 0),
          1,
        );
      }
    },
  );
test('CA removes zero margins, rejects invalid/empty/single-margin tables, and reports independent tables without spurious axes', () => {
  const m = correspondenceTable([
    [1, 0, 2],
    [0, 0, 0],
    [2, 0, 1],
  ]);
  assert.deepEqual(m.rowIndices, [0, 2]);
  assert.deepEqual(m.columnIndices, [0, 2]);
  assert.equal(
    correspondenceTable([
      [2, 4],
      [4, 8],
    ]).dimensions,
    0,
  );
  for (const bad of [
    [],
    [
      [1, -1],
      [2, 3],
    ],
    [
      [NaN, 1],
      [2, 3],
    ],
    [[1, 2]],
    [[1], [2]],
    [
      [0, 0],
      [0, 0],
    ],
    [[1, 2], [1]],
  ])
    assert.throws(() => correspondenceTable(bad));
});
test('multi-label CA contributes one unit per usable video and preserves cell memberships with explicit dropped counts', () => {
  const p = param('ca', { rowField: 'tag', columnField: 'playlist', minCount: 1 });
  const d = correspondenceAnalysis(rows, p, budget());
  close(d.model.total, 3);
  assert.equal(d.dropped, 1);
  assert.equal(d.columnItems.length, 2);
  assert.deepEqual(
    explorationIds('ca', d, 'cell', 0),
    d.memberships.filter((r) => r.rows.includes(0) && r.columns.includes(0)).map((r) => r.id),
  );
  validateExplorationData('ca', d);
  assert.ok(explorationCsvRecords('ca', d).some((r) => r.type === 'cell'));
  const renamed = rows.map((r) => ({
    ...r,
    memberships: r.memberships.map((p) => ({ ...p, name: '別名' })),
  }));
  assert.deepEqual(correspondenceAnalysis(renamed, p, budget()).model, d.model);
});
test('network hand counts use ID-level sets, all-video denominator and undirected Jaccard/cosine/lift', () => {
  const d = cooccurrenceNetwork(
    rows,
    param('network', {
      rowField: 'tag',
      columnField: 'tag',
      minCount: 1,
      minScore: 0,
      metric: 'count',
    }),
    budget(),
  );
  const edge = d.edges.find(
    (e) =>
      [d.nodes[e.source].value, d.nodes[e.target].value].includes('A') &&
      [d.nodes[e.source].value, d.nodes[e.target].value].includes('B'),
  );
  assert.equal(edge.count, 2);
  close(edge.jaccard, 2 / 3);
  close(edge.cosine, 2 / Math.sqrt(6));
  close(edge.lift, 4 / 3);
  assert.deepEqual(edge.ids, ['sm1', 'sm3']);
  assert.equal(d.denominator, 4);
  validateExplorationData('network', d);
  assert.deepEqual(explorationIds('network', d, 'edge', d.edges.indexOf(edge)), edge.ids);
});
test('network enforces node/edge cutoffs, records omissions, and can return an empty graph', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({
    id: 'sm' + i,
    tags: Array.from({ length: 50 }, (_, j) => 't' + j),
  }));
  const d = cooccurrenceNetwork(
    many,
    param('network', {
      rowField: 'tag',
      columnField: 'tag',
      maxItems: 20,
      minCount: 1,
      minScore: 0,
    }),
    budget(),
  );
  assert.equal(d.nodes.length, 20);
  assert.equal(d.edges.length, 40);
  assert.equal(d.omittedNodes, 30);
  assert.equal(d.omittedEdges, 150);
  assert.equal(
    cooccurrenceNetwork(rows, param('network', { minCount: 100 }), budget()).nodes.length,
    0,
  );
});
test('kNN set distances and mixed hand calculation distinguish missing, empty and common values', () => {
  close(setDistance(['a', 'b'], ['b', 'c']), 2 / 3);
  close(setDistance(['a', 'b'], ['b', 'c'], 'cosine'), 0.5);
  assert.equal(setDistance([], []), null);
  assert.equal(setDistance(null, ['a']), null);
  assert.equal(setDistance([], ['a']), 1);
  const d = nearestNeighbors(
    rows,
    param('neighbors', { queryId: 'sm1', categoryField: 'tag', numericWeight: 0.5 }),
    opts(),
    budget(),
  );
  const r = d.records.find((r) => r.id === 'sm2');
  close(r.numericDistance, 1);
  close(r.categoricalDistance, 2 / 3);
  close(r.distance, (0.5 + 2 / 3) / 2);
  assert.equal(r.commonNumeric, 1);
  assert.ok(!d.records.some((r) => r.id === 'sm1'));
  validateExplorationData('neighbors', d);
});
test('kNN excludes incomparable data, reports common evidence and actual weights, and breaks ties by ID independently of input order', () => {
  const data = [...rows, { id: 'sm5', views: null, comments: null, tags: null }];
  const a = nearestNeighbors(
      data,
      param('neighbors', { queryId: 'sm1', categoryField: 'tag' }),
      opts(),
      budget(),
    ),
    b = nearestNeighbors(
      [...data].reverse(),
      param('neighbors', { queryId: 'sm1', categoryField: 'tag' }),
      opts(),
      budget(),
    );
  assert.deepEqual(a, b);
  assert.equal(a.notComparable, 1);
  assert.equal(a.records.find((r) => r.id === 'sm4').numericWeightUsed, 0);
  assert.throws(
    () => nearestNeighbors(rows, param('neighbors', { queryId: 'sm999' }), opts(), budget()),
    /基準/,
  );
  const numeric = nearestNeighbors(
    data,
    param('neighbors', { queryId: 'sm1', categoryField: 'tag', numericWeight: 1 }),
    opts(),
    budget(),
  );
  assert.ok(!numeric.records.some((r) => r.id === 'sm4'));
});
test('Isolation Forest matches independent scalar Python scores and paths; constant and duplicate leaves use exact harmonic correction', () => {
  const r = reference.isolation,
    m = isolationForest(r.values, r, budget());
  close(m.averagePaths, r.averagePaths, 1e-12);
  close(m.scores, r.scores, 1e-12);
  close(expectedPath(2), 1);
  close(expectedPath(3), 5 / 3);
  close(
    isolationForest([[1], [1], [1]], { trees: 16, sampleSize: 8 }, budget()).scores,
    [0.5, 0.5, 0.5],
  );
  assert.ok(Math.min(...m.scores.slice(-2)) > Math.max(...m.scores.slice(0, 24)));
  assert.deepEqual(isolationForest(r.values, r, budget()), m);
});
test('exploration parameters reject unknown attributes, unsafe IDs, invalid thresholds and count limits', () => {
  for (const [kind, extra] of [
    ['ca', { columnField: 'voice' }],
    ['network', { metric: 'script' }],
    ['neighbors', { queryId: 'javascript:alert(1)' }],
    ['outliers', { trees: 10000 }],
    ['outliers', { threshold: 0 }],
  ]) {
    const d = {
      ...pipelineDefinition(),
      nodes: [
        ...pipelineDefinition().nodes,
        { id: 'test', kind, parent: 'source', params: param(kind, extra) },
      ],
    };
    assert.throws(() => validatePipelineDefinition(d));
  }
});
test('new exploration steps, drill-down extraction and downstream PCA round-trip through checkpoints and account-bound history', async () => {
  const nodes = [
    ['ca', 'ca'],
    ['net', 'network'],
    ['near', 'neighbors'],
    ['rare', 'outliers'],
    ['subset', 'extract', 'near', { mode: 'rank', limit: 20 }],
    ['pc', 'pca', 'subset'],
  ];
  const result = await finish(nodes);
  assert.equal(result.envelope.status, 'succeeded');
  assert.equal(result.checkpoint.completed.find((a) => a.nodeId === 'subset').data.ids.length, 20);
  const cp = await validateCheckpoint(JSON.parse(JSON.stringify(result.checkpoint)));
  const resumed = await finish(nodes, studioRows(), cp);
  assert.deepEqual(resumed.checkpoint.completed, result.checkpoint.completed);
  const packageValue = await createAnalysisPackage(result.envelope, result.envelope.configuration);
  const parsed = await parseHistoryFile(JSON.stringify(packageValue));
  assert.equal(parsed.package.envelope.methodId, 'pipeline.dag');
  const fresh = await finish(nodes, result.checkpoint.snapshot.rows);
  assert.deepEqual(
    fresh.checkpoint.completed.map((a) => a.fingerprint),
    result.checkpoint.completed.map((a) => a.fingerprint),
  );
});
test('malformed exploration artifacts are rejected even with recomputed hashes', async () => {
  const result = await finish([['n', 'network']]);
  const bad = structuredClone(result.checkpoint),
    a = bad.completed[1];
  a.data.edges[0].target = 999;
  a.fingerprint = await artifactFingerprint(a);
  await assert.rejects(() => validateCheckpoint(bad), /探索/);
});
test('exploration has hard work limits and cannot feed global exploratory results to classifier validation', () => {
  assert.throws(
    () =>
      cooccurrenceNetwork(
        rows,
        param('network', { rowField: 'tag', columnField: 'tag', minCount: 1 }),
        { work: 0, limit: 0 },
      ),
    /計算量/,
  );
  assert.throws(
    () => isolationForest(reference.isolation.values, reference.isolation, { work: 0, limit: 1 }),
    /計算量/,
  );
  const d = {
    ...pipelineDefinition(),
    nodes: [
      ...pipelineDefinition().nodes,
      { id: 'n', kind: 'neighbors', parent: 'source', params: param('neighbors') },
      { id: 's', kind: 'extract', parent: 'n', params: param('extract') },
      { id: 'e', kind: 'evaluate', parent: 's', params: param('evaluate') },
    ],
  };
  assert.throws(() => validatePipelineDefinition(d), /流用|直接/);
});
test('exploration UI exposes charts, keyboard table drill-down, limits and escaped user content', async () => {
  const malicious = rows.map((r) => ({
    ...r,
    title: '<img src=x onerror=evil>',
    tags: [...(r.tags || []), '<img src=x onerror=evil>'],
  }));
  const result = await finish(
    [['n', 'network', 'source', { rowField: 'tag', columnField: 'tag', minCount: 1, minScore: 0 }]],
    malicious,
  );
  const state = {
    analysis: analysisDefaults(),
    analyticsStudio: { ...studioDefaults(), enabled: true, page: 'pipeline' },
  };
  state.analyticsStudio.pipeline = {
    ...state.analyticsStudio.pipeline,
    definition: result.checkpoint.configuration.pipeline,
    checkpoint: result.checkpoint,
    selected: 'n',
    state: 'succeeded',
    inspection: { nodeId: 'n', mode: 'node', index: 0, ids: ['sm1'] },
  };
  const html = pipelineWorkspace(state, () => ''),
    home = explorationHome(state, () => '');
  assert.match(html, /role="img"/);
  assert.match(html, /data-explore-mode="edge"/);
  assert.match(html, /横にスクロール/);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(html.includes('&lt;img src=x onerror=evil&gt;'));
  assert.ok(html.includes('exploration-selection'));
  for (const kind of ['ca', 'network', 'neighbors', 'outliers'])
    assert.ok(home.includes('data-template="' + kind + '"'));
});
test('new imported chart fields reject missing arrays and HTML-valued counts before rendering', async () => {
  for (const kind of ['ca', 'network', 'neighbors', 'outliers']) {
    const result = await finish([['n', kind]]);
    for (const mutate of [
      (d) => {
        d.dropped = '<img src=x>';
      },
      (d) => {
        if (kind === 'ca') delete d.model.rowContributions;
        else if (kind === 'network') d.denominator = '<svg onload=x>';
        else if (kind === 'neighbors') delete d.scaling;
        else d.model.trees = '<script>';
      },
    ]) {
      const bad = structuredClone(result.checkpoint),
        a = bad.completed[1];
      mutate(a.data);
      a.fingerprint = await artifactFingerprint(a);
      await assert.rejects(() => validateCheckpoint(bad), /探索/);
    }
  }
});
test('pipeline rejects 10,000-row exploration instead of silently sampling beyond its 3,000-row limit', async () => {
  const source = Array.from({ length: 10000 }, (_, i) => ({
    ...rows[i % rows.length],
    id: 'sm' + (i + 1),
  }));
  await assert.rejects(() => finish([['n', 'neighbors']], source), /3000/);
});
test('focused pipeline fields do not reenter DOM rendering on a repeated native change event', async () => {
  const { createPipelineController } = await import('../src/app/analytics/pipeline/controller.js');
  const state = {
    user: { id: 'a' },
    library: {},
    analysis: analysisDefaults(),
    analyticsStudio: studioDefaults(),
  };
  state.analyticsStudio.pipeline.definition.nodes.push({
    id: 'n',
    kind: 'neighbors',
    parent: 'source',
    params: param('neighbors'),
  });
  let renders = 0,
    controller;
  const input = { dataset: { pipelineNode: 'n', pipelineParam: 'queryId' }, value: 'sm2' };
  controller = createPipelineController({
    state,
    render() {
      renders++;
      controller.change(input);
    },
    createWorker() {
      throw Error('not used');
    },
    getInput() {
      return {};
    },
    onCompleted() {},
  });
  controller.change(input);
  assert.equal(renders, 1);
  assert.equal(state.analyticsStudio.pipeline.definition.nodes[1].params.queryId, 'sm2');
  controller.change(input);
  assert.equal(renders, 1);
  input.dataset = { pipelineNode: 'n', pipelineParam: 'numericWeight' };
  input.value = '0.75';
  controller.change(input);
  assert.equal(renders, 2);
});
