import { pipelineWorkspace } from '../src/ui/analytics/workspace/pipeline.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { studioRows } from './fixtures/studio-source.mjs';
import { analysisDefaults } from '../src/app/analytics/data.js';
import {
  pipelineDefinition,
  nodeParameters,
  validatePipelineDefinition,
  pipelineDefaults,
} from '../src/app/analytics/pipeline/config.js';
import { runPipelineUnit, joinPipelineRows } from '../src/app/analytics/pipeline/run.js';
import {
  validateCheckpoint,
  artifactFingerprint,
} from '../src/app/analytics/pipeline/checkpoint.js';
import {
  fitPcaTransform,
  transformPcaValues,
} from '../src/app/analytics/pipeline/pca-transform.js';
import { principalComponents } from '../src/app/analytics/pca.js';
import { runComparison } from '../src/app/analytics/comparison/run.js';
import { comparisonConfig } from '../src/app/analytics/comparison/config.js';
import { createAnalysisPackage, parseHistoryFile } from '../src/app/analytics/history/contracts.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
import { createPipelineController } from '../src/app/analytics/pipeline/controller.js';
const options = () => ({ ...analysisDefaults(), treePlaylist: 'a' });
const make = (list, mode = 'exploration') => ({
  ...pipelineDefinition(),
  mode,
  nodes: [
    ...pipelineDefinition().nodes,
    ...list.map(([id, kind, parent, params = {}]) => ({
      id,
      kind,
      parent,
      params: { ...nodeParameters(kind), ...params },
    })),
  ],
});
const config = (pipeline) => ({ options: options(), definition: null, pipeline });
async function finish(configuration, rows = studioRows(), checkpoint = null) {
  let result;
  do {
    result = await runPipelineUnit(
      { configuration, rows, checkpoint },
      { runId: 'pipeline-test', ownerGeneration: 2 },
    );
    checkpoint = result.checkpoint;
  } while (!result.envelope);
  return result;
}
test('typed branches are topologically ordered; cycles, unknown code and global-result classification leakage are rejected', () => {
  const d = make([
    ['clusters', 'kmeans', 'pc'],
    ['pc', 'pca', 'source'],
    ['reg', 'regression', 'source'],
  ]);
  assert.deepEqual(
    validatePipelineDefinition(d).nodes.map((n) => n.id),
    ['source', 'pc', 'reg', 'clusters'],
  );
  assert.throws(
    () =>
      validatePipelineDefinition(
        make([
          ['pc', 'pca', 'clusters'],
          ['clusters', 'kmeans', 'pc'],
        ]),
      ),
    /接続|循環/,
  );
  assert.throws(
    () =>
      validatePipelineDefinition(
        make([
          ['pc', 'pca', 'source'],
          ['eval', 'evaluate', 'pc'],
        ]),
      ),
    /接続|PCA/,
  );
  assert.throws(() => validatePipelineDefinition(make([['evil', 'javascript', 'source']])), /種類/);
  assert.throws(
    () => validatePipelineDefinition(make([['pc', 'pca', 'source', { code: 'eval(1)' }]])),
    /対応/,
  );
  assert.throws(
    () => validatePipelineDefinition(make([['pc', 'pca', 'source']], 'validation')),
    /検証モード/,
  );
});
test('PCA transformer uses fitted training means/scales/vectors and reproduces principal-component scores', () => {
  const values = Array.from({ length: 12 }, (_, i) => [i, i * i, (i % 3) * 2]);
  const p = principalComponents(values),
    fit = fitPcaTransform(values, 2);
  assert.deepEqual(
    fit.values,
    p.scores.map((r) => r.slice(0, 2)),
  );
  const transformed = transformPcaValues(values, fit.model);
  for (let i = 0; i < values.length; i++)
    for (let j = 0; j < 2; j++) assert.ok(Math.abs(transformed[i][j] - fit.values[i][j]) < 1e-10);
  const before = structuredClone(fit.model);
  transformPcaValues([[100000, -100000, 90000]], fit.model);
  assert.deepEqual(fit.model, before);
});
test('branched PCA/EM/rules and residual selection keep IDs, values and provenance joined without mutating source tags', async () => {
  const rows = studioRows(),
    before = structuredClone(rows);
  const d = make([
    ['pc', 'pca', 'source'],
    ['em', 'em', 'pc'],
    ['rules', 'rules', 'em'],
    ['subset', 'select', 'em'],
    ['reg', 'regression', 'source'],
    ['rank', 'select', 'reg', { strategy: 'rank' }],
  ]);
  const { checkpoint, envelope } = await finish(config(d), rows);
  assert.equal(envelope.status, 'succeeded');
  assert.deepEqual(rows, before);
  const byId = new Map(checkpoint.completed.map((a) => [a.nodeId, a]));
  assert.equal(byId.get('source').data.ids.length, 120);
  assert.equal(byId.get('pc').data.values.length, byId.get('pc').data.ids.length);
  assert.ok(
    byId
      .get('em')
      .data.records.every(
        (r) => byId.get('pc').data.ids.includes(r.id) && r.responsibilities.length === 4,
      ),
  );
  assert.ok(
    byId
      .get('subset')
      .data.ids.every((id) =>
        byId.get('em').data.records.some((r) => r.id === id && r.group === 0),
      ),
  );
  assert.equal(byId.get('rank').data.ids.length, 20);
  assert.equal(byId.get('rank').parentFingerprint, byId.get('reg').fingerprint);
  assert.ok(JSON.stringify(byId.get('rules').data).includes('PIPELINE_CLUSTER_'));
});
test('serialized completed-unit checkpoints resume to the same deterministic artifacts and do not redo completed work', async () => {
  const cfg = config(
    make([
      ['pc', 'pca', 'source'],
      ['km', 'kmeans', 'pc'],
    ]),
  );
  const first = await runPipelineUnit(
    { rows: studioRows(), configuration: cfg },
    { runId: 'first-unit', ownerGeneration: 0 },
  );
  assert.equal(first.checkpoint.completed.length, 1);
  const saved = JSON.parse(JSON.stringify(first.checkpoint));
  const resumed = await finish(cfg, studioRows(), saved),
    fresh = await finish(cfg);
  assert.deepEqual(
    resumed.checkpoint.completed.map((a) => a.fingerprint),
    fresh.checkpoint.completed.map((a) => a.fingerprint),
  );
  assert.deepEqual(resumed.checkpoint.completed[0], saved.completed[0]);
});
test('checkpoint import rejects changed input, configuration, algorithm/app version, artifact content and out-of-range IDs', async () => {
  const cfg = config(make([['pc', 'pca', 'source']])),
    { checkpoint } = await finish(cfg);
  const changed = structuredClone(checkpoint);
  changed.snapshot.rows[0].views = 999;
  await assert.rejects(() => validateCheckpoint(changed), /ハッシュ/);
  await assert.rejects(
    () => validateCheckpoint(checkpoint, { ...cfg, pipeline: { ...cfg.pipeline, seed: 999 } }),
    /定義/,
  );
  for (const key of ['appVersion', 'algorithmVersion'])
    await assert.rejects(
      () => validateCheckpoint({ ...checkpoint, [key]: 'unsupported' }),
      /チェックポイント/,
    );
  const value = structuredClone(checkpoint);
  value.completed[1].data.values[0][0] += 1;
  await assert.rejects(() => validateCheckpoint(value), /成果物/);
  const foreign = structuredClone(checkpoint);
  foreign.completed[1].data.ids[0] = 'sm999999';
  foreign.completed[1].fingerprint = await artifactFingerprint(foreign.completed[1]);
  await assert.rejects(() => validateCheckpoint(foreign), /ID/);
});
test('ID joins reject duplicates/missing/outside IDs and preserve the requested row order', () => {
  const rows = [
    { id: 'sm1', x: 10 },
    { id: 'sm2', x: 20 },
  ];
  assert.deepEqual(
    joinPipelineRows(rows, ['sm2', 'sm1']).map((r) => r.x),
    [20, 10],
  );
  assert.throws(() => joinPipelineRows(rows, ['sm1', 'sm1']), /ID/);
  assert.throws(() => joinPipelineRows(rows, ['sm3']), /ID/);
  assert.throws(() => joinPipelineRows([...rows, rows[0]], ['sm1']), /ID/);
});
test('failed branches block only descendants and preserve successful independent outputs as partial results', async () => {
  const d = make([
    ['bad', 'regression', 'source', { x: 'views', y: 'views' }],
    ['blocked', 'select', 'bad'],
    ['pc', 'pca', 'source'],
    ['km', 'kmeans', 'pc'],
  ]);
  const { checkpoint, envelope } = await finish(config(d));
  assert.equal(envelope.status, 'partial');
  const map = new Map(checkpoint.completed.map((a) => [a.nodeId, a]));
  assert.equal(map.get('bad').status, 'failed');
  assert.equal(map.get('blocked').status, 'blocked');
  assert.equal(map.get('km').status, 'succeeded');
  assert.equal(map.get('blocked').data.ids.length, 0);
});
test('classification pipeline PCA is fold-local even when held-out numeric values change drastically', async () => {
  const comp = { ...comparisonConfig(), models: ['logistic', 'tree'], pcaComponents: 2 };
  const run = (rows) =>
    runComparison(
      rows,
      { options: options(), comparison: comp },
      { runId: 'fold-pca', ownerGeneration: 0 },
    );
  const original = (await run(studioRows())).artifacts.find((a) => a.type === 'legacy-result').data;
  const held = original.plan.splits[0].testIds[0],
    changed = studioRows().map((r) => (r.id === held ? { ...r, comments: 1e9 } : r));
  const next = (await run(changed)).artifacts.find((a) => a.type === 'legacy-result').data;
  assert.deepEqual(
    next.models[0].foldResults[0].preprocessing.pca,
    original.models[0].foldResults[0].preprocessing.pca,
  );
  const d = make(
    [
      ['eval', 'evaluate', 'source', { pcaComponents: 2 }],
      ['rank', 'select', 'eval', { strategy: 'rank' }],
    ],
    'validation',
  );
  const r = await finish(config(d));
  assert.equal(r.envelope.status, 'succeeded');
  assert.equal(r.checkpoint.completed.at(-1).data.ids.length, 20);
});
test('pipeline history packages retain definitions/results and can reproduce frozen input without notes, full descriptions or owner IDs', async () => {
  const cfg = config(
      make([
        ['pc', 'pca', 'source'],
        ['km', 'kmeans', 'pc'],
      ]),
    ),
    rows = studioRows();
  rows[0].description = 'NEVER_STORE_DESCRIPTION';
  rows[0].userMeta.memo = 'NEVER_STORE_MEMO';
  rows[0].owner_id = 'NEVER_STORE_OWNER';
  const { envelope } = await finish(cfg, rows),
    p = await createAnalysisPackage(envelope, envelope.configuration),
    parsed = (await parseHistoryFile(JSON.stringify(p))).package;
  assert.ok(!/NEVER_STORE/.test(JSON.stringify(parsed)));
  assert.equal(parsed.envelope.methodId, 'pipeline.dag');
  const replay = await finish(parsed.configuration, parsed.snapshot.rows);
  assert.deepEqual(
    replay.envelope.artifacts[1].data.steps.map((a) => a.fingerprint),
    envelope.artifacts[1].data.steps.map((a) => a.fingerprint),
  );
  const only = await createAnalysisPackage(envelope, envelope.configuration, {
    includeData: false,
  });
  assert.equal((await parseHistoryFile(JSON.stringify(only))).package.snapshot, undefined);
});
test('Worker validates checkpoint and definition files without executing imported code and keeps job identity', async () => {
  const cfg = config(make([['pc', 'pca', 'source']])),
    first = await runPipelineUnit(
      { rows: studioRows(), configuration: cfg },
      { runId: 'checkpoint', ownerGeneration: 0 },
    );
  for (const value of [first.checkpoint, { schemaVersion: 1, ...cfg }]) {
    const messages = [];
    await handleAnalysisMessage(
      {
        schemaVersion: 1,
        type: 'pipeline-import',
        jobId: 'import-pipe',
        ownerGeneration: 4,
        payload: { text: JSON.stringify(value) },
      },
      (m) => messages.push(m),
    );
    assert.ok(['pipeline-checkpoint', 'pipeline-definition'].includes(messages.at(-1).type));
    assert.ok(messages.every((m) => m.jobId === 'import-pipe' && m.ownerGeneration === 4));
  }
  const bad = [];
  await handleAnalysisMessage(
    {
      schemaVersion: 1,
      type: 'pipeline-import',
      jobId: 'import-pipe',
      ownerGeneration: 4,
      payload: { text: '{broken' },
    },
    (m) => bad.push(m),
  );
  assert.equal(bad.at(-1).type, 'error');
});
test('session attempt budgets include interrupted units, and account changes discard late unit responses', () => {
  const state = {
    user: { id: 'a' },
    library: {},
    analysis: analysisDefaults(),
    analyticsStudio: { pipeline: pipelineDefaults() },
  };
  const cfg = config(pipelineDefinition());
  let latest;
  const controller = createPipelineController({
    state,
    render() {},
    createWorker: () =>
      (latest = {
        postMessage(data) {
          this.sent = data;
        },
        terminate() {},
      }),
    getInput: () => ({ rows: studioRows(), configuration: cfg }),
    onCompleted() {},
  });
  controller.run();
  const message = {
    schemaVersion: 1,
    jobId: latest.sent.jobId,
    ownerGeneration: latest.sent.ownerGeneration,
    type: 'pipeline-unit-result',
    payload: { checkpoint: { format: 'nico-shelf-pipeline-checkpoint', completed: [] } },
  };
  state.user = { id: 'b' };
  latest.onmessage({ data: message });
  assert.equal(state.analyticsStudio.pipeline.checkpoint, null);
  controller.stop();
  for (let i = 0; i < 60; i++) {
    controller.run();
    controller.stop();
  }
  controller.run();
  assert.match(state.analyticsStudio.pipeline.error, /計算枠/);
});

test('EM candidate checkpoints resume unfinished k values while preserving the same observation IDs and completed models', async () => {
  const d = make([
      ['pc', 'pca', 'source'],
      ['em2', 'em', 'pc', { k: 2 }],
      ['em3', 'em', 'pc', { k: 3 }],
    ]),
    cfg = config(d);
  let checkpoint = null;
  for (let i = 0; i < 3; i++) {
    const unit = await runPipelineUnit(
      { rows: studioRows(), configuration: cfg, checkpoint },
      { runId: 'em-candidates', ownerGeneration: 1 },
    );
    checkpoint = unit.checkpoint;
  }
  const before = structuredClone(checkpoint.completed.find((a) => a.nodeId === 'em2'));
  const html = pipelineWorkspace(
    {
      analysis: options(),
      analyticsStudio: {
        enabled: true,
        dataset: null,
        pipeline: {
          ...pipelineDefaults(),
          definition: d,
          checkpoint,
          state: 'paused',
          selected: 'em2',
        },
      },
    },
    () => '',
  );
  assert.ok(html.includes('BIC'));
  assert.ok(html.includes('未計算'));

  const final = await finish(cfg, studioRows(), JSON.parse(JSON.stringify(checkpoint)));
  assert.deepEqual(
    final.checkpoint.completed.find((a) => a.nodeId === 'em2'),
    before,
  );
  const candidates = final.checkpoint.completed.filter((a) => a.kind === 'em');
  assert.deepEqual(candidates[0].data.ids, candidates[1].data.ids);
  assert.equal(candidates[0].parentFingerprint, candidates[1].parentFingerprint);
  assert.ok(candidates.every((a) => Number.isFinite(a.data.model.bic)));
});
