import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createInitialState } from '../src/app/state.js';
import { createLazyAnalysisController } from '../src/app/analysis-loader.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { studioDefaults } from '../src/app/analytics/core/workspace-state.js';
import { renderLazyAnalysis } from '../src/ui/analytics/workspace/lazy-view.js';
import { createRecommendationController } from '../src/app/analytics/discovery/recommendation-controller.js';
import {
  recommendationBundle,
  recommendationCsv,
} from '../src/app/analytics/discovery/recommendations.js';
const tick = () => new Promise((resolve) => setImmediate(resolve));
function deferred() {
  let resolve, reject;
  const promise = new Promise((a, b) => {
    resolve = a;
    reject = b;
  });
  return { promise, resolve, reject };
}
function setup({ load } = {}) {
  const state = createInitialState();
  state.user = { id: 'A' };
  const calls = {
    loads: 0,
    creates: 0,
    renders: 0,
    syncs: 0,
    cancels: 0,
    execution: null,
    library: null,
  };
  const module = {
    createAnalysisController({ state }) {
      calls.creates++;
      calls.library = state.library;
      return {
        synchronize() {
          calls.syncs++;
        },
        cancel() {
          calls.cancels++;
        },
        execute(...args) {
          calls.execution = args;
          return 'started';
        },
      };
    },
  };
  const controller = createLazyAnalysisController({
    root: {},
    state,
    render() {
      calls.renders++;
    },
    load: () => {
      calls.loads++;
      return load ? load() : Promise.resolve(module);
    },
  });
  return { state, calls, controller, module };
}
test('v0.35 defaults and old public imports retain identical calculation settings', () => {
  const frozen = JSON.parse(
    readFileSync(new URL('./fixtures/workspace-defaults-v035.json', import.meta.url)),
  );
  assert.deepEqual(analysisDefaults(), frozen.analysis);
  const current = studioDefaults();
  for (const key of Object.keys(frozen.studio)) {
    if (key === 'recommendation') {
      for (const field of Object.keys(frozen.studio.recommendation))
        assert.deepEqual(current.recommendation[field], frozen.studio.recommendation[field]);
    } else assert.deepEqual(current[key], frozen.studio[key]);
  }
  const a = analysisDefaults(),
    b = analysisDefaults();
  a.features.push('likes');
  assert.deepEqual(b.features, ['views', 'comments', 'mylists']);
});
test('dashboard and signed-out views do not import or initialize analysis handlers', async () => {
  const f = setup();
  for (let i = 0; i < 3; i++) f.controller.synchronize();
  await tick();
  assert.equal(f.calls.loads, 0);
  assert.equal(f.state.analysisControllerLoadState, 'idle');
  f.state.user = null;
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  assert.equal(f.calls.loads, 0);
});
test('one pending import gates controls until handlers are ready and delegates synchronously', async () => {
  const gate = deferred(),
    f = setup({ load: () => gate.promise });
  f.state.view = 'analysis';
  f.state.analysis.method = 'forest';
  f.controller.synchronize();
  f.controller.synchronize();
  await tick();
  assert.equal(f.calls.loads, 1);
  assert.equal(f.calls.creates, 0);
  assert.equal(f.state.analysisControllerLoadState, 'loading');
  const html = renderLazyAnalysis({ state: f.state }, () => {});
  assert.match(html, /role="status"/);
  assert.ok(!html.includes('data-analysis-method'));
  gate.resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 1);
  assert.equal(f.calls.renders, 1);
  assert.equal(f.state.analysis.method, 'forest');
  assert.equal(f.state.analysisControllerLoadState, 'ready');
  f.controller.synchronize();
  assert.equal(f.calls.creates, 1);
  assert.equal(f.controller.execute('preview'), 'started');
  assert.deepEqual(f.calls.execution, ['preview']);
  f.controller.cancel();
  assert.equal(f.calls.cancels, 1);
});
test('an old owner import cannot initialize handlers after account replacement', async () => {
  const gates = [deferred(), deferred()];
  let i = 0;
  const f = setup({ load: () => gates[i++].promise });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  f.state.analysis.result = { private: 'A' };
  f.state.user = { id: 'B' };
  f.controller.synchronize();
  await tick();
  assert.equal(f.state.analysis.result, null);
  gates[0].resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 0);
  gates[1].resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 1);
  assert.equal(f.state.analysisControllerLoadState, 'ready');
});
test('A to B to A switching still rejects the original A generation', async () => {
  const gates = [deferred(), deferred(), deferred()];
  let i = 0;
  const f = setup({ load: () => gates[i++].promise });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  for (const id of ['B', 'A']) {
    f.state.user = { id };
    f.controller.synchronize();
    await tick();
  }
  gates[0].resolve(f.module);
  gates[1].resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 0);
  gates[2].resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 1);
});
test('a replaced library is captured at handler initialization, never from import start', async () => {
  const gate = deferred(),
    f = setup({ load: () => gate.promise });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  const library = { playlists: [], videos: [{ id: 'sm9' }], entries: [], meta: [] };
  f.state.library = library;
  f.state.analysis.result = { stale: true };
  f.controller.synchronize();
  assert.equal(f.state.analysis.result, null);
  gate.resolve(f.module);
  await tick();
  assert.equal(f.calls.library, library);
});
test('failed imports provide an accessible error and do not repeatedly retry on render', async () => {
  const f = setup({ load: () => Promise.reject(Error('offline')) });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  assert.equal(f.state.analysisControllerLoadState, 'failed');
  assert.match(
    renderLazyAnalysis({ state: f.state }, () => {}),
    /role="alert"/,
  );
  f.controller.synchronize();
  await tick();
  assert.equal(f.calls.loads, 1);
  assert.equal(f.calls.creates, 0);
});
test('cancelling an in-flight import prevents late initialization', async () => {
  const gate = deferred(),
    f = setup({ load: () => gate.promise });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  f.controller.cancel();
  gate.resolve(f.module);
  await tick();
  assert.equal(f.calls.creates, 0);
  assert.equal(f.state.analysisControllerLoadState, 'idle');
});
test('leaving analysis during loading does not force navigation or render another view', async () => {
  const gate = deferred(),
    f = setup({ load: () => gate.promise });
  f.state.view = 'analysis';
  f.controller.synchronize();
  await tick();
  f.state.view = 'dashboard';
  gate.resolve(f.module);
  await tick();
  assert.equal(f.state.view, 'dashboard');
  assert.equal(f.calls.renders, 0);
  assert.equal(f.calls.creates, 1);
});
test('recommendation disclosures and draft survive redraw, detached toggle cannot cross owners, explicit clear removes draft', async () => {
  const state = createInitialState();
  state.user = { id: 'A' };
  state.analyticsStudio.page = 'recommendation';
  const s = state.analyticsStudio.recommendation;
  const section = { dataset: { recSection: 'records' }, open: true };
  const root = {
    querySelectorAll: () => [section],
    querySelector: (q) =>
      q === '[data-rec-text]'
        ? { value: '<script>private draft</script>' }
        : q === '[data-rec-source]'
          ? { value: 'draft source' }
          : null,
    contains: (el) => el === section,
  };
  const c = createRecommendationController({
    root,
    state,
    render() {},
    getLibrary: () => [],
    storeOptions: { indexedDB: null },
  });
  c.change({ dataset: { recConfig: 'diversity' }, value: '0.8' });
  assert.equal(s.sections.records, true);
  assert.equal(s.draftText, '<script>private draft</script>');
  c.toggle({ dataset: { recSection: 'records' }, open: false });
  assert.equal(s.sections.records, true);
  s.pool = { format: 'nico-shelf-candidates', schemaVersion: 1, source: 'test', records: [] };
  assert.ok(!JSON.stringify(recommendationBundle(s)).includes('private draft'));
  await c.handle({ dataset: { recAction: 'clear' } });
  assert.equal(s.draftText, '');
  assert.equal(s.pool, null);
  assert.deepEqual(s.sections, {});
  c.close();
});
test('result pagination changes only the view and CSV retains all results', async () => {
  const state = createInitialState();
  state.user = { id: 'A' };
  state.analyticsStudio.page = 'recommendation';
  const s = state.analyticsStudio.recommendation;
  s.result = {
    source: 'test',
    records: Array.from({ length: 20 }, (_, i) => ({
      id: 'sm' + (i + 1),
      title: 'song' + i,
      rank: i + 1,
      relevance: 0.5,
      selectionScore: 0.2,
      baselineRank: i + 1,
      reasons: [],
      feedback: '',
    })),
  };
  const before = JSON.stringify(s.result),
    c = createRecommendationController({
      root: { querySelector: () => null },
      state,
      render() {},
      getLibrary: () => [],
      storeOptions: { indexedDB: null },
    });
  await c.handle({ dataset: { recAction: 'resultNext' } });
  assert.equal(s.resultPage, 1);
  await c.handle({ dataset: { recAction: 'resultNext' } });
  assert.equal(s.resultPage, 1);
  assert.equal(JSON.stringify(s.result), before);
  assert.equal(recommendationCsv(s.result).trim().split('\r\n').length, 21);
  await c.handle({ dataset: { recAction: 'resultPrevious' } });
  assert.equal(s.resultPage, 0);
  c.close();
});
