import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/app/state.js';
import { createViewRenderer } from '../src/ui/views.js';
import { buildLibraryRows } from '../src/app/library.js';
import { createAnalysisController } from '../src/app/analysis-controller.js';
import { runAnalysis } from '../src/app/analytics/engine.js';

function fixture() {
  const state = createInitialState();
  state.user = { id: 'test', email: 'fixture@example.invalid' };
  state.library = {
    playlists: [
      { id: 'z', name: '任意のリスト10' },
      { id: 'a', name: '任意のリスト2' },
      { id: 'm', name: '名前に番号なし' },
    ],
    videos: Array.from({ length: 40 }, (_, i) => ({
      id: 'sm' + (i + 1),
      title: 'テスト曲' + i,
      views: i * 100,
      comments: i % 7,
      mylists: i % 11,
      voices: ['初音ミク'],
    })),
    entries: Array.from({ length: 40 }, (_, i) => ({
      playlist_id: i < 20 ? 'z' : 'a',
      video_id: 'sm' + (i + 1),
      present: true,
      position: i + 1,
    })),
    meta: [],
  };
  return state;
}
await preloadAnalysisView();

test('dashboard comparison columns follow playlist display order, never numeric suffixes', () => {
  const state = fixture();
  state.view = 'dashboard';
  const html = createViewRenderer({ state, renderDialog: () => '' }).content();
  const matrix = html.slice(html.indexOf('class="voice-matrix"'));
  assert.ok(matrix.indexOf('任意のリスト10') < matrix.indexOf('任意のリスト2'));
  assert.ok(matrix.indexOf('任意のリスト2') < matrix.indexOf('名前に番号なし'));
  state.library.playlists[0].name = '改名';
  const renamed = createViewRenderer({ state, renderDialog: () => '' }).content();
  assert.ok(renamed.includes('<th>改名<small>'));
});
test('forest explanation has static list styling while prediction groups expose pressed state', () => {
  const state = fixture();
  state.view = 'analysis';
  Object.assign(state.analysis, {
    method: 'forest',
    treePlaylist: 'z',
    treeCategories: [],
    forestImportance: false,
  });
  state.analysis.result = runAnalysis(buildLibraryRows(state.library), state.analysis);
  state.analysis.selection = { type: 'group', index: 1 };
  const html = createViewRenderer({ state, renderDialog: () => '' }).content();
  const steps = html.match(/<ol class="analysis-forest-steps">([\s\S]*?)<\/ol>/)?.[1];
  assert.ok(steps);
  assert.doesNotMatch(steps, /analysis-group|button|tabindex/);
  assert.match(html, /aria-pressed="true" data-analysis-group="1"/);
  assert.match(html, /class="analysis-help analysis-rule-wide"><summary>機械学習/);
});

test('bin editing preserves the visible disclosure even before a queued toggle event', () => {
  const state = fixture(),
    listeners = {};
  state.view = 'analysis';
  Object.assign(state.analysis, { method: 'rules', ruleMode: 'apriori', ruleBinsOpen: false });
  createAnalysisController({
    state,
    root: {
      addEventListener: (type, listener) => {
        listeners[type] = listener;
      },
      querySelector: (selector) => (selector === '#analysis-rule-bins' ? { open: true } : null),
    },
    render: () => {},
  });
  listeners.change({
    target: {
      dataset: { analysisField: 'ruleViewBins' },
      type: 'text',
      value: '5000,15000',
    },
  });
  assert.equal(state.analysis.ruleViewBins, '5000,15000');
  assert.equal(state.analysis.ruleBinsOpen, true);
});
