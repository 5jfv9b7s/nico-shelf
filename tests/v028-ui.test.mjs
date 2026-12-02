import test from 'node:test';
import assert from 'node:assert/strict';
import { METHOD_VIEWS } from '../src/ui/analysis.js';
import { METHOD_CATALOG } from '../src/app/analytics/methods/catalog.js';
import { createInitialState } from '../src/app/state.js';
import { createViewRenderer } from '../src/ui/views.js';
import { createAnalysisController } from '../src/app/analysis-controller.js';
import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
import { studioRows } from './fixtures/studio-source.mjs';
await preloadAnalysisView();
function fixture() {
  const state = createInitialState();
  state.user = { id: 'owner', email: 'fixture@example.invalid' };
  state.view = 'analysis';
  state.library = {
    videos: studioRows().slice(0, 120),
    entries: [],
    playlists: [
      { id: 'a', name: '<同名>' },
      { id: 'b', name: '<同名>' },
    ],
    meta: [],
  };
  state.library.entries = state.library.videos.map((v, i) => ({
    playlist_id: i < 60 ? 'a' : 'b',
    video_id: v.id,
    present: true,
  }));
  state.analysis.treePlaylist = 'a';
  return state;
}
test('optional home shows actual counts and fixed presets, retaining old controls when disabled', () => {
  assert.deepEqual(Object.keys(METHOD_VIEWS).sort(), METHOD_CATALOG.map((m) => m.legacyId).sort());
  const state = fixture(),
    view = createViewRenderer({ state, renderDialog: () => '' });
  let html = view.content();
  assert.match(html, /data-studio-action="enable"/);
  assert.equal((html.match(/data-analysis-method=/g) || []).length, 11);
  state.analyticsStudio.enabled = true;
  html = view.content();
  assert.match(html, /ANALYTICS STUDIO/);
  assert.match(html, />120<small>曲/);
  assert.match(html, /data-studio-preset="tree"/);
  assert.doesNotMatch(html, /<同名>|データセット.*3件|分析履歴.*12件|<script>/);
  assert.equal((html.match(/data-analysis-method=/g) || []).length, 0);
  state.analyticsStudio.page = 'analysis';
  assert.equal((view.content().match(/data-analysis-method=/g) || []).length, 11);
});
test('Studio presets execute versioned jobs, and old callbacks cannot cross owner/library/cancellation boundaries', async () => {
  const state = fixture(),
    listeners = {},
    workers = [];
  const controller = createAnalysisController({
    state,
    root: { addEventListener: (event, fn) => (listeners[event] = fn) },
    render: () => {},
    createWorker: () => {
      const w = {
        postMessage(data) {
          this.request = data;
        },
        terminate() {
          this.stopped = true;
        },
      };
      workers.push(w);
      return w;
    },
  });
  const click = (dataset, id = '') =>
    listeners.click({ target: { closest: () => ({ dataset, id }) } });
  click({ studioAction: 'enable' });
  assert.equal(state.analyticsStudio.enabled, true);
  click({ studioPreset: 'tree' });
  assert.equal(state.analyticsStudio.page, 'analysis');
  assert.equal(state.analysis.method, 'tree');
  controller.execute();
  const first = workers[0];
  assert.equal(first.request.type, 'start');
  await handleAnalysisMessage(first.request, (data) => first.onmessage({ data }));
  assert.equal(state.analysis.result.method, 'tree');
  assert.equal(state.analyticsStudio.envelope.methodId, 'classification.tree');
  controller.execute();
  const cancelled = workers.at(-1);
  controller.cancel();
  await handleAnalysisMessage(cancelled.request, (data) => cancelled.onmessage({ data }));
  assert.equal(state.analysis.result, null);
  assert.equal(cancelled.stopped, true);
  controller.execute();
  const old = workers.at(-1);
  state.user = { id: 'other' };
  controller.synchronize();
  await handleAnalysisMessage(old.request, (data) => old.onmessage({ data }));
  assert.equal(state.analysis.result, null);
  assert.equal(state.analyticsStudio.envelope, null);
  assert.equal(state.analyticsStudio.enabled, false);
  assert.equal(state.analysis.treePlaylist, '');
});
test('lazy view reports loading once and resolves to the existing template', async () => {
  const { renderLazyAnalysis, preloadAnalysisView } = await import(
    new URL('../src/ui/analytics/workspace/lazy-view.js?isolated-test', import.meta.url)
  );
  const state = fixture();
  let ready = 0;
  const args = { state, rows: [], hero: () => '' };
  assert.match(
    renderLazyAnalysis(args, () => ready++),
    /読み込んでいます/,
  );
  await preloadAnalysisView();
  assert.equal(ready, 1);
  assert.match(
    renderLazyAnalysis(args, () => ready++),
    /id="analysis-run"/,
  );
  assert.equal(ready, 1);
});
