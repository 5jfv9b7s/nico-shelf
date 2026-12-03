import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/app/state.js';
import { createAnalysisController } from '../src/app/analysis-controller.js';
import { createViewRenderer } from '../src/ui/views.js';
import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
import { studioRows } from './fixtures/studio-source.mjs';
await preloadAnalysisView();
function setup(failing = false) {
  const state = createInitialState();
  state.user = { id: 'owner' };
  state.view = 'analysis';
  state.library = {
    videos: studioRows().slice(0, 120),
    playlists: [
      { id: 'a', name: '<任意A>' },
      { id: 'b', name: '<任意B>' },
    ],
    entries: studioRows()
      .slice(0, 120)
      .map((v, i) => ({ video_id: v.id, playlist_id: i < 60 ? 'a' : 'b', present: true })),
    meta: [],
  };
  const events = {},
    workers = [];
  const c = createAnalysisController({
    state,
    root: { addEventListener: (k, f) => (events[k] = f) },
    render: () => {},
    createWorker: () => {
      if (failing) throw Error('private');
      const w = {
        postMessage(m) {
          this.request = m;
        },
        terminate() {
          this.stopped = true;
        },
      };
      workers.push(w);
      return w;
    },
  });
  const click = (dataset = {}, id = '') =>
    events.click({ target: { closest: () => ({ dataset, id }) } });
  const change = (dataset, value, type = 'text', checked = false) =>
    events.change({ target: { dataset, value, type, checked } });
  const reply = async () => {
    const w = workers.at(-1);
    await handleAnalysisMessage(w.request, (data) => w.onmessage({ data }));
  };
  return {
    state,
    events,
    workers,
    c,
    click,
    change,
    reply,
    view: createViewRenderer({ state, renderDialog: () => '' }),
  };
}
test('dataset screen edits real scope/features/preprocessing, escapes names, and previews in a Worker', async () => {
  const f = setup();
  f.click({ studioAction: 'enable' });
  f.click({ studioAction: 'dataset' });
  let html = f.view.content();
  assert.match(html, /データセットを編集/);
  assert.match(html, /data-dataset-field="scope.tag"/);
  assert.ok(!html.includes('<任意A>'));
  assert.match(html, /value="ageDays"/);
  f.change({ datasetField: 'scope.viewsMin' }, '500');
  f.click({}, 'dataset-preview');
  assert.equal(f.workers.at(-1).request.type, 'preview');
  assert.equal(f.workers.at(-1).request.payload.datasetDefinition.scope.viewsMin, '500');
  await f.reply();
  assert.equal(f.state.analysis.busy, false);
  assert.ok(f.state.analyticsStudio.preview.records.length > 0);
  html = f.view.content();
  assert.match(html, /入力ID・除外理由/);
  assert.match(html, /data-dataset-export="arff"/);
  f.change({ analysisField: 'features' }, 'ageDays', 'checkbox', true);
  assert.ok(f.state.analysis.features.includes('ageDays'));
  assert.equal(f.state.analyticsStudio.preview, null);
  f.click({ studioAction: 'analysis' });
  f.c.execute();
  await f.reply();
  assert.ok(f.state.analyticsStudio.envelope.artifacts.some((a) => a.type === 'dataset-audit'));
  f.click({ studioAction: 'dataset' });
  assert.match(f.view.content(), /直前の実行で使ったID/);
  f.click({ studioAction: 'disable' });
  assert.equal(f.state.analyticsStudio.dataset, null);
  assert.ok(!f.state.analysis.features.includes('ageDays'));
});
test('pending preview, configuration changes and account/library transitions discard stale data', async () => {
  const f = setup();
  f.click({ studioAction: 'enable' });
  f.click({ studioAction: 'dataset' });
  f.c.execute('preview');
  const w = f.workers.at(-1);
  f.change({ datasetField: 'scope.tag' }, 'changed');
  assert.ok(w.stopped);
  await handleAnalysisMessage(w.request, (data) => w.onmessage({ data }));
  assert.equal(f.state.analyticsStudio.preview, null);
  f.c.execute('preview');
  await f.reply();
  assert.ok(f.state.analyticsStudio.preview);
  f.state.library = { ...f.state.library };
  f.c.synchronize();
  assert.equal(f.state.analyticsStudio.preview, null);
  f.c.execute('preview');
  f.state.user = { id: 'other' };
  f.c.synchronize();
  await f.reply();
  assert.equal(f.state.analyticsStudio.preview, null);
  assert.equal(f.state.analyticsStudio.dataset, null);
  assert.equal(f.state.analyticsStudio.enabled, false);
});
test('incompatible method scales reset explicitly in the editor; worker startup failures show a recoverable preview error', () => {
  const f = setup();
  f.click({ studioAction: 'enable' });
  f.click({ studioAction: 'dataset' });
  f.change({ datasetField: 'preprocessing.scale' }, 'minmax');
  f.change({ datasetMethod: 'true' }, 'pca');
  assert.equal(f.state.analyticsStudio.dataset.preprocessing.scale, 'method');
  const failed = setup(true);
  failed.click({ studioAction: 'enable' });
  failed.click({ studioAction: 'dataset' });
  failed.c.execute('preview');
  assert.equal(failed.state.analysis.busy, false);
  assert.match(failed.state.analyticsStudio.previewError, /開始できません/);
  assert.match(failed.view.content(), /role="alert"/);
});
