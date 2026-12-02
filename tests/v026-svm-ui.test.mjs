import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { createInitialState } from '../src/app/state.js';
import { createViewRenderer } from '../src/ui/views.js';
import { createAnalysisController } from '../src/app/analysis-controller.js';
import { buildLibraryRows } from '../src/app/library.js';
import { runAnalysis } from '../src/app/analytics/engine.js';

function fixture() {
  const state = createInitialState();
  state.user = { id: 'a' };
  state.view = 'analysis';
  state.library = {
    playlists: [
      { id: 'target', name: '<同名>' },
      { id: 'other', name: '<同名>' },
    ],
    videos: Array.from({ length: 60 }, (_, i) => ({
      id: 'sm' + (i + 1),
      title: i ? '曲' + i : '<script>evil()</script>',
      views: 1000 + i * 100,
      comments: i < 30 ? 10 : 100,
      mylists: i + 1,
      tags: i % 3 ? ['<tag>'] : [],
    })),
    entries: Array.from({ length: 60 }, (_, i) => ({
      playlist_id: i < 30 ? 'target' : 'other',
      video_id: 'sm' + (i + 1),
      present: true,
      position: i + 1,
    })),
    meta: [],
  };
  Object.assign(state.analysis, { method: 'svm', treePlaylist: 'target', treeCategories: ['tag'] });
  return state;
}
function harness(state) {
  const listeners = {},
    workers = [];
  const controller = createAnalysisController({
    state,
    root: { addEventListener: (type, fn) => (listeners[type] = fn) },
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
    change: (field, value, type = 'select-one') =>
      listeners.change({
        target: { dataset: { analysisField: field }, value, type },
      }),
    click: (dataset) => listeners.click({ target: { closest: () => ({ dataset }) } }),
  };
}
await preloadAnalysisView();

test('SVM controls and evaluated results escape data and distinguish same-name target IDs', () => {
  const state = fixture(),
    view = createViewRenderer({ state, renderDialog: () => '' });
  state.analysis.treePlaylist = '';
  assert.match(view.content(), /マイリストを選択してください/);
  state.analysis.treePlaylist = 'target';
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  state.analysis.selection = {
    type: 'group',
    index: state.analysis.result.predictions[0].predicted ? 0 : 1,
  };
  let html = view.content();
  for (const text of [
    'ID: target',
    'ID: other',
    'data-analysis-field="svmC"',
    'data-analysis-field="svmKernel"',
    'data-analysis-field="svmIterations"',
    'サポートベクトル',
    '境界に近い曲',
    '混同行列',
    '判定値',
    '確率ではありません',
    'data-analysis-group=',
    'id="analysis-selection"',
    'id="analysis-export"',
    '&lt;script&gt;',
  ])
    assert.ok(html.includes(text), text);
  assert.doesNotMatch(html, /<script>|<同名>|<tag>|\bNaN\b|\bInfinity\b/);
  assert.equal((html.match(/data-analysis-method=/g) || []).length, 11);
  state.analysis.svmKernel = 'rbf';
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  html = view.content();
  assert.match(html, /data-analysis-field="svmGamma"/);
  assert.doesNotMatch(html, /<h2>線形モデルの係数/);
});
test('changing SVM settings cancels stale work and group selections cannot reuse a new account/library', () => {
  const state = fixture(),
    h = harness(state);
  h.controller.execute();
  const first = h.workers[0];
  h.change('svmC', '10', 'number');
  assert.equal(first.stopped, true);
  assert.equal(state.analysis.svmC, 10);
  first.onmessage({ data: { id: first.data.id, result: { private: true } } });
  assert.equal(state.analysis.result, null);
  h.change('svmKernel', 'rbf');
  h.change('svmGamma', '0.1');
  h.change('svmIterations', '10000');
  assert.equal(state.analysis.svmIterations, 10000);
  h.controller.execute();
  const active = h.workers.at(-1);
  active.onmessage({
    data: { id: active.data.id, result: runAnalysis(active.data.rows, active.data.options) },
  });
  h.click({ analysisGroup: '2' });
  assert.deepEqual(state.analysis.selection, { type: 'group', index: 2 });
  state.library = { ...state.library };
  h.controller.synchronize();
  assert.equal(state.analysis.result, null);
  state.user = { id: 'b' };
  h.controller.synchronize();
  assert.equal(state.analysis.svmC, 1);
  assert.equal(state.analysis.treePlaylist, '');
});
test('actual analytics Worker computes SVM scores and returns actionable classification errors', async () => {
  const state = fixture(),
    worker = new Worker(new URL('./fixtures/analytics-worker-runner.mjs', import.meta.url));
  try {
    let pending = once(worker, 'message', { signal: AbortSignal.timeout(8000) });
    worker.postMessage({ id: 26, rows: buildLibraryRows(state.library), options: state.analysis });
    const [data] = await pending;
    assert.equal(data.error, undefined);
    assert.equal(data.result.method, 'svm');
    assert.equal(data.result.predictions.length, 60);
    pending = once(worker, 'message', { signal: AbortSignal.timeout(8000) });
    worker.postMessage({
      id: 27,
      rows: buildLibraryRows(state.library),
      options: { ...state.analysis, treePlaylist: '' },
    });
    assert.match((await pending)[0].error, /マイリストを選択/);
  } finally {
    await worker.terminate();
  }
});
