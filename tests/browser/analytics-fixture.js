import { createHistoryStore } from '../../src/app/analytics/history/store.js';
import { createInitialState } from '../../src/app/state.js';
import { createViewRenderer } from '../../src/ui/views.js';
import { createLazyAnalysisController } from '../../src/app/analysis-loader.js';

const state = createInitialState();
state.user = {
  id: 'synthetic-browser-user',
  email: 'fixture@example.invalid',
  user_metadata: { name: '画面確認用' },
};
state.view = new URLSearchParams(location.search).has('cold') ? 'dashboard' : 'analysis';
state.library = {
  playlists: [
    { id: 'later', name: '任意のリスト10' },
    { id: 'earlier', name: '任意のリスト2' },
    { id: 'same', name: '任意のリスト10' },
  ],
  videos: Array.from({ length: 120 }, (_, i) => ({
    id: 'sm' + (i + 1),
    title: i === 0 ? '<script>不正なタイトル</script>' : '画面確認用の曲 ' + (i + 1),
    views: 500 + ((i * 7919) % 19000),
    comments: 2 + ((i * 13) % 127) + (i < 60 ? 200 : 0),
    mylists: 3 + ((i * 37) % 293),
    duration: 90 + ((i * 29) % 271),
    published_at: 2010 + (i % 16) + '-01-02T03:00:00Z',
    voices: [i % 2 ? '初音ミク' : '音街ウナ'],
    tags: [i % 2 ? '特徴A' : '特徴B', '画面確認'],
  })),
  entries: Array.from({ length: 120 }, (_, i) => ({
    playlist_id: i < 60 ? 'later' : 'earlier',
    video_id: 'sm' + (i + 1),
    position: i + 1,
    present: true,
  })),
  meta: [],
};
Object.assign(state.analysis, {
  method: 'forest',
  treePlaylist: 'later',
  treeCategories: ['tag'],
  forestImportance: false,
});
const root = document.querySelector('#app');
const trace = [];
const view = createViewRenderer({ state, renderDialog: () => '', onAnalysisReady: render });
function render() {
  controller.synchronize();
  trace.push({
    event: 'render',
    method: state.analysis.method,
    busy: state.analysis.busy,
    result: !!state.analysis.result,
    error: state.analysis.error,
  });
  root.innerHTML = view.shell();
}
root.addEventListener(
  'click',
  (event) => {
    const button = event.target.closest('button');
    trace.push({ event: 'click', id: button?.id, method: button?.dataset.analysisMethod });
  },
  true,
);
root.addEventListener(
  'change',
  (event) => {
    trace.push({ event: 'change', field: event.target.dataset.analysisField });
  },
  true,
);
const historyStoreOptions = {};
const workerStarts = [];
const controller = createLazyAnalysisController({
  root,
  state,
  render,
  historyStoreOptions,
  createWorker: () => {
    workerStarts.push(Date.now());
    return new Worker(new URL('../../src/app/analytics/worker.js', import.meta.url), {
      type: 'module',
    });
  },
});
root.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-view]');
  if (button) {
    state.view = button.dataset.view;
    render();
  }
});
window.nicoBrowserCheck = {
  state,
  render,
  controller,
  trace,
  historyStoreOptions,
  createHistoryStore,
  workerStarts,
};
render();
