import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { METHOD_CATALOG } from '../src/app/analytics/methods/catalog.js';
import { METHOD_REGISTRY, registeredMethod } from '../src/app/analytics/methods/registry.js';
import { FEATURE_REGISTRY } from '../src/app/analytics/core/feature-registry.js';
import { blockedLegacyFeatures } from '../src/app/analytics/core/leakage.js';
import { datasetFingerprint } from '../src/app/analytics/core/fingerprint.js';
import { validateEnvelope, publicAnalysisError } from '../src/app/analytics/core/contracts.js';
import { runStudioAnalysis } from '../src/app/analytics/runtime/run.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
import { bindAnalysisJob } from '../src/app/analytics/runtime/worker-client.js';
import { unwrapStudioResult } from '../src/app/analytics/compat/v027.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { studioRows } from './fixtures/studio-source.mjs';

const options = () => ({
  ...analysisDefaults(),
  method: 'tree',
  treePlaylist: 'a',
  treeCategories: ['tag'],
});
const context = () => ({ runId: 'test-run', ownerGeneration: 3 });
test('fixed metadata and implementation registries share all 11 stable identities and immutable defaults', () => {
  assert.equal(METHOD_CATALOG.length, 11);
  assert.equal(METHOD_REGISTRY.length, 11);
  for (const m of METHOD_CATALOG) {
    const impl = registeredMethod(m.id);
    assert.equal(impl.legacyId, m.legacyId);
    assert.equal(impl.defaults.method, m.legacyId);
    assert.equal(impl.parameterSchema.properties.features.type, 'array');
    assert.ok(impl.run);
    assert.throws(() => impl.defaults.features.push('title'), TypeError);
  }
  assert.throws(() => registeredMethod('https://evil.invalid/code.js'), /分析方法/);
});
test('feature units, 0/missing, rates and transitive target dependencies retain the old rules', () => {
  assert.equal(FEATURE_REGISTRY.duration.extract({ duration: 120 }), 2);
  assert.equal(FEATURE_REGISTRY.views.extract({ views: 0 }), 0);
  assert.equal(FEATURE_REGISTRY.views.extract({}), null);
  assert.equal(FEATURE_REGISTRY.commentRate.extract({ comments: 4, views: 100 }), 40);
  assert.equal(FEATURE_REGISTRY.commentRate.extract({ comments: 4, views: 0 }), null);
  assert.deepEqual(blockedLegacyFeatures('views'), [
    'views',
    'mylistRate',
    'commentRate',
    'likeRate',
  ]);
  assert.deepEqual(blockedLegacyFeatures('playlist'), ['membershipCount']);
  assert.deepEqual(blockedLegacyFeatures('favorite'), []);
});
test('content fingerprints ignore object-key order, retain row/value order and reject executable/non-JSON or oversized input', async () => {
  assert.equal(
    await datasetFingerprint([{ id: 'sm1', views: 0 }]),
    await datasetFingerprint([{ views: 0, id: 'sm1' }]),
  );
  assert.notEqual(
    await datasetFingerprint([{ id: 'sm1', views: 0 }]),
    await datasetFingerprint([{ id: 'sm1', views: null }]),
  );
  const rows = studioRows();
  assert.notEqual(await datasetFingerprint(rows), await datasetFingerprint([...rows].reverse()));
  const cycle = {};
  cycle.self = cycle;
  for (const bad of [
    [cycle],
    [new Date()],
    [{ views: NaN }],
    [
      {
        get value() {
          throw Error('secret');
        },
      },
    ],
  ])
    await assert.rejects(() => datasetFingerprint(bad));
  await assert.rejects(() => datasetFingerprint([{ title: 'a'.repeat(200) }], 100), /25MB/);
});
test('versioned envelopes wrap legacy results exactly without treating timings as numerical analysis', async () => {
  const events = [],
    rows = studioRows(),
    o = options();
  const result = await runStudioAnalysis(rows, o, {
    ...context(),
    reportProgress: (p) => events.push(p),
  });
  assert.deepEqual(unwrapStudioResult(result), runAnalysis(rows, o));
  assert.equal(result.methodId, 'classification.tree');
  const partial = structuredClone(result);
  partial.artifacts[0].data.partial = true;
  partial.status = 'partial';
  assert.equal(validateEnvelope(partial).status, 'partial');
  assert.throws(() => validateEnvelope({ ...partial, status: 'succeeded' }));
  const named = await runStudioAnalysis(
    rows,
    { methodId: 'classification.tree', params: o },
    context(),
  );
  assert.deepEqual(unwrapStudioResult(named), runAnalysis(rows, o));
  assert.equal(result.counts.used, 120);
  const mutable = studioRows(),
    params = options(),
    original = mutable[0].title;
  const copied = await runStudioAnalysis(mutable, params, {
    ...context(),
    reportProgress: () => {
      mutable[0].title = 'changed';
      params.features.length = 0;
    },
  });
  assert.equal(unwrapStudioResult(copied).predictions.find((p) => p.id === 'sm1').title, original);

  assert.match(result.datasetHash, /^sha256:[a-f0-9]{64}$/);
  assert.ok(result.timings.elapsedMs >= 0);
  assert.deepEqual(
    events.map((x) => x.phase),
    ['preparing', 'running', 'finished'],
  );
  assert.ok(events.every((x) => x.totalUnits === 1));
  assert.throws(() => validateEnvelope({ ...result, methodId: 'evil' }));
  assert.throws(() => validateEnvelope({ ...result, counts: { ...result.counts, used: 100000 } }));
  await assert.rejects(() => runStudioAnalysis(rows, o, { ...context(), seed: 123 }), /固定/);
  await assert.rejects(
    () => runStudioAnalysis(rows, o, { ...context(), datasetHash: 'sha256:bad' }),
    /一致/,
  );
});
test('worker protocol supports legacy callers and versioned progress/results; unexpected errors never echo private content', async () => {
  let messages = [];
  await handleAnalysisMessage({ id: 7, rows: studioRows(), options: options() }, (m) =>
    messages.push(m),
  );
  assert.equal(messages.length, 1);
  assert.equal(messages[0].id, 7);
  assert.equal(messages[0].result.method, 'tree');
  messages = [];
  await handleAnalysisMessage(
    {
      schemaVersion: 1,
      type: 'start',
      jobId: 'job1',
      ownerGeneration: 2,
      payload: { rows: studioRows(), options: options() },
    },
    (m) => messages.push(m),
  );
  assert.deepEqual(
    messages.map((m) => m.type),
    ['progress', 'progress', 'progress', 'result'],
  );
  assert.ok(messages.every((m) => m.ownerGeneration === 2 && m.jobId === 'job1'));
  assert.ok(
    !JSON.stringify(publicAnalysisError(new TypeError('private title / token'))).includes(
      'private',
    ),
  );
  messages = [];
  await handleAnalysisMessage(
    { schemaVersion: 99, type: 'start', jobId: 'job1', ownerGeneration: 2, payload: {} },
    (m) => messages.push(m),
  );
  assert.equal(messages[0].type, 'error');
  assert.equal(messages[0].payload.code, 'INVALID_JOB');
});
test('worker client ignores mismatched generation, forged run identities and replies after cancellation', async () => {
  const envelope = await runStudioAnalysis(studioRows(), options(), context());
  const w = {
      postMessage(m) {
        this.request = m;
      },
      terminate() {
        this.stopped = true;
      },
    },
    seen = [];
  const client = bindAnalysisJob(w, {
    id: 3,
    jobId: 'test-run',
    studio: true,
    rows: [],
    options: options(),
    onResult: (r) => seen.push(r),
    onError: (e) => seen.push(e),
  });
  const reply = {
    schemaVersion: 1,
    jobId: 'test-run',
    ownerGeneration: 3,
    type: 'result',
    payload: envelope,
  };
  w.onmessage({ data: { ...reply, ownerGeneration: 2 } });
  w.onmessage({ data: { ...reply, jobId: 'wrong' } });
  w.onmessage({ data: { id: 3, result: { private: true } } });
  assert.equal(seen.length, 0);
  client.cancel();
  w.onmessage({ data: reply });
  assert.equal(seen.length, 0);
  assert.equal(client.state, 'cancelled');
  assert.equal(w.stopped, true);
  const w2 = { postMessage() {}, terminate() {} };
  bindAnalysisJob(w2, {
    id: 3,
    jobId: 'test-run',
    studio: true,
    rows: [],
    options: options(),
    onResult: (r) => seen.push(r),
    onError: (e) => seen.push(e),
  });
  w2.onmessage({ data: { ...reply, payload: { ...envelope, runId: 'forged' } } });
  assert.match(seen[0], /形式/);
});
test('actual browser-compatible Worker sends a versioned envelope and accepts a legacy request afterward', async () => {
  const worker = new Worker(new URL('./fixtures/analytics-worker-runner.mjs', import.meta.url));
  try {
    const result = new Promise((resolve, reject) => {
      worker.on('message', (m) => {
        if (m.type === 'result') resolve(m);
        if (m.type === 'error') reject(Error(m.payload.message));
      });
      worker.once('error', reject);
    });
    worker.postMessage({
      schemaVersion: 1,
      type: 'start',
      jobId: 'worker1',
      ownerGeneration: 4,
      payload: { rows: studioRows(), options: options() },
    });
    const m = await result;
    assert.equal(m.payload.status, 'succeeded');
    assert.equal(m.payload.counts.used, 120);
    const old = once(worker, 'message', { signal: AbortSignal.timeout(5000) });
    worker.postMessage({ id: 8, rows: studioRows(), options: options() });
    assert.equal((await old)[0].result.method, 'tree');
  } finally {
    await worker.terminate();
  }
});
