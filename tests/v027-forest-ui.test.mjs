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
  Object.assign(state.analysis, {
    method: 'forest',
    treePlaylist: 'target',
    treeCategories: ['tag'],
  });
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

test('forest UI explains aggregation, exposes controls, escapes source data and selects evaluated groups', () => {
  const state = fixture(),
    view = createViewRenderer({ state, renderDialog: () => '' });
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  state.analysis.selection = {
    type: 'group',
    index: state.analysis.result.predictions[0].predicted ? 0 : 1,
  };
  const html = view.content();
  for (const text of [
    'ID: target',
    'ID: other',
    'data-analysis-field="forestTrees"',
    'data-analysis-field="forestDepth"',
    'data-analysis-field="forestMinLeaf"',
    'data-analysis-field="forestFeatures"',
    'data-analysis-field="forestImportance"',
    '複数の木',
    '校正済み',
    '混同行列',
    '重要度',
    'バランス正解率の低下',
    '木ごとの標準偏差',
    'data-analysis-group=',
    'id="analysis-selection"',
    '&lt;script&gt;',
    '機械学習の進め方',
  ])
    assert.ok(html.includes(text), text);
  assert.equal((html.match(/data-analysis-method=/g) || []).length, 11);
  assert.doesNotMatch(
    html,
    /<script>|<同名>|<tag>|data-analysis-field="logCounts"|\bNaN\b|\bInfinity\b/,
  );
  state.analysis.forestImportance = false;
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  assert.match(view.content(), /選ぶと計算します/);
});
test('forest setting changes cancel stale workers and account/library changes clear result and settings', () => {
  const state = fixture(),
    h = harness(state);
  h.controller.execute();
  const first = h.workers[0];
  h.change('forestTrees', '60');
  assert.equal(first.stopped, true);
  assert.equal(state.analysis.forestTrees, 60);
  first.onmessage({ data: { id: first.data.id, result: { private: true } } });
  assert.equal(state.analysis.result, null);
  h.change('forestDepth', '4', 'number');
  h.change('forestMinLeaf', '2', 'number');
  h.change('forestFeatures', 'all');
  assert.equal(state.analysis.forestDepth, 4);
  assert.equal(state.analysis.forestMinLeaf, 2);
  assert.equal(state.analysis.forestFeatures, 'all');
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
  assert.equal(state.analysis.forestTrees, 30);
  assert.equal(state.analysis.treePlaylist, '');
});
test('actual analytics Worker computes forest predictions and returns target errors', async () => {
  const state = fixture(),
    worker = new Worker(new URL('./fixtures/analytics-worker-runner.mjs', import.meta.url));
  try {
    let pending = once(worker, 'message', { signal: AbortSignal.timeout(10000) });
    worker.postMessage({ id: 27, rows: buildLibraryRows(state.library), options: state.analysis });
    const [data] = await pending;
    assert.equal(data.error, undefined);
    assert.equal(data.result.method, 'forest');
    assert.equal(data.result.predictions.length, 60);
    pending = once(worker, 'message', { signal: AbortSignal.timeout(10000) });
    worker.postMessage({
      id: 28,
      rows: buildLibraryRows(state.library),
      options: { ...state.analysis, treePlaylist: '' },
    });
    assert.match((await pending)[0].error, /マイリストを選択/);
  } finally {
    await worker.terminate();
  }
});
