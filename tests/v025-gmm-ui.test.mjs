import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createInitialState } from '../src/app/state.js';
import { createViewRenderer } from '../src/ui/views.js';
import { createAnalysisController } from '../src/app/analysis-controller.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { buildLibraryRows } from '../src/app/library.js';
function fixture() {
  const ref = JSON.parse(
    readFileSync(new URL('./fixtures/gmm-reference.json', import.meta.url)),
  ).cases.find((c) => c.name === 'overlap-full');
  const state = createInitialState();
  state.user = { id: 'a' };
  state.view = 'analysis';
  state.library = {
    videos: ref.values.map((v, i) => ({
      id: 'sm' + (i + 1),
      title: i ? '曲' + i : '<script>曲</script>',
      views: 100 + v[0] * 10,
      comments: 50 + v[1] * 5,
      mylists: 10 + Math.abs(Math.sin(i)),
    })),
    playlists: [
      { id: 'a', name: '<同名>' },
      { id: 'b', name: '<同名>' },
    ],
    entries: [],
    meta: [],
  };
  Object.assign(state.analysis, {
    method: 'clusters',
    clusterMethod: 'gmm',
    k: 2,
    features: ['views', 'comments'],
    gmmStarts: 1,
  });
  return state;
}
function harness(state) {
  const listeners = {},
    workers = [];
  const controller = createAnalysisController({
    state,
    root: { addEventListener: (name, fn) => (listeners[name] = fn) },
    render: () => {},
    createWorker: () => {
      const w = {
        postMessage(data) {
          this.data = data;
        },
        terminate() {
          this.stopped = true;
        },
      };
      workers.push(w);
      return w;
    },
  });
  return {
    controller,
    workers,
    change: (field, value, type = 'select-one', checked = false) =>
      listeners.change({ target: { dataset: { analysisField: field }, type, value, checked } }),
    click: (dataset) => listeners.click({ target: { closest: () => ({ dataset }) } }),
  };
}
await preloadAnalysisView();

test('EM controls and result expose probabilities, charts, model selection and exact group song IDs safely', () => {
  const state = fixture(),
    view = createViewRenderer({ state, renderDialog: () => '' });
  assert.deepEqual(createInitialState().analysis.features, ['views', 'comments', 'mylists']);
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  state.analysis.selection = { type: 'group', index: 0 };
  const html = view.content();
  for (const text of [
    'EM（混合ガウスモデル）',
    'data-analysis-field="gmmCovariance"',
    'data-analysis-field="gmmRegularization"',
    'data-analysis-field="gmmStarts"',
    'data-analysis-field="gmmCompare"',
    'data-analysis-field="gmmIterations"',
    '所属確率が拮抗',
    'gmm-probability-bar',
    'BIC',
    'AIC',
    '有効曲数',
    'data-analysis-group=',
    'id="analysis-selection"',
    'id="analysis-export"',
    'role="group"',
    'aria-label=',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<同名>|<script>|\bNaN\b|\bInfinity\b/);
  assert.equal((html.match(/data-analysis-method=/g) || []).length, 11);
  state.analysis.k = 1;
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  assert.match(view.content(), /k=1では全曲の所属確率が1/);
});

test('EM options invalidate stale workers, k=1 selection is accepted, and account/library changes discard results', () => {
  const state = fixture(),
    h = harness(state);
  h.controller.execute();
  const old = h.workers[0];
  h.change('gmmCovariance', 'full');
  assert.equal(old.stopped, true);
  old.onmessage({ data: { id: old.data.id, result: { private: true } } });
  assert.equal(state.analysis.result, null);
  h.change('gmmRegularization', '0.01');
  h.change('gmmIterations', '100');
  h.change('gmmStarts', '3');
  h.change('gmmCompare', '', 'checkbox', true);
  assert.equal(state.analysis.gmmRegularization, 0.01);
  assert.equal(state.analysis.gmmIterations, 100);
  assert.equal(state.analysis.gmmStarts, 3);
  assert.equal(state.analysis.gmmCompare, true);
  h.change('gmmCompare', '', 'checkbox', false);
  h.click({ analysisK: '1' });
  assert.equal(state.analysis.k, 1);
  const active = h.workers.at(-1);
  active.onmessage({
    data: { id: active.data.id, result: runAnalysis(active.data.rows, active.data.options) },
  });
  h.click({ analysisGroup: '0' });
  assert.deepEqual(state.analysis.selection, { type: 'group', index: 0 });
  h.change('clusterMethod', 'kmeans');
  assert.equal(state.analysis.k, 2);
  state.library = { ...state.library };
  h.controller.synchronize();
  assert.equal(state.analysis.result, null);
  state.user = { id: 'b' };
  h.controller.synchronize();
  assert.equal(state.analysis.gmmCompare, false);
  assert.equal(state.analysis.gmmCovariance, 'diag');
});

test('EM executes through the actual analytics Worker and returns input errors without result data', async () => {
  const state = fixture(),
    worker = new Worker(new URL('./fixtures/analytics-worker-runner.mjs', import.meta.url));
  try {
    let pending = once(worker, 'message', { signal: AbortSignal.timeout(8000) });
    worker.postMessage({ id: 25, rows: buildLibraryRows(state.library), options: state.analysis });
    const [data] = await pending;
    assert.equal(data.error, undefined);
    assert.equal(data.result.clusterMethod, 'gmm');
    assert.equal(data.result.points.length, 130);
    pending = once(worker, 'message', { signal: AbortSignal.timeout(8000) });
    worker.postMessage({
      id: 26,
      rows: buildLibraryRows(state.library).slice(0, 19),
      options: state.analysis,
    });
    const [failure] = await pending;
    assert.match(failure.error, /20〜10000/);
    assert.equal(failure.result, undefined);
  } finally {
    await worker.terminate();
  }
});
