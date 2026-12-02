import { preloadAnalysisView } from '../src/ui/analytics/workspace/lazy-view.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialState } from '../src/app/state.js';
import { createViewRenderer } from '../src/ui/views.js';
import { registerEventHandlers } from '../src/app/events.js';
import {
  createNavigationScrollHandler,
  scrollPageToTop,
  createBackToTopController,
} from '../src/app/scroll.js';

function createFixture() {
  const state = createInitialState();
  state.user = { id: 'test-user', user_metadata: {} };
  state.view = 'library';
  state.library.videos = Array.from({ length: 80 }, (_, index) => ({
    id: `sm${index + 1}`,
    title: `テスト曲 ${index + 1}`,
    views: index + 1,
    voices: ['初音ミク'],
    tags: [],
  }));
  const events = new Map();
  const root = {
    addEventListener: (type, callback) => {
      events.set(type, [...(events.get(type) || []), callback]);
    },
  };
  const scrolls = [];
  const afterNavigation = createNavigationScrollHandler(() => scrolls.push('top'));
  const renderer = createViewRenderer({ state, renderDialog: () => '' });
  let html;
  const render = () => {
    html = renderer.content();
    afterNavigation(state);
  };
  registerEventHandlers({
    root,
    state,
    client: {},
    nicoBridge: {},
    render,
    rerenderContent: render,
    showDialog() {},
    closeDialog() {},
    refreshMembership() {},
    actions: {},
  });
  render();

  return {
    state,
    scrolls,
    render,
    html: () => html,
    dispatch(type, values) {
      const target = { id: '', dataset: {}, matches: () => false, ...values };
      target.closest = () => target;
      for (const callback of events.get(type) || []) callback({ target });
    },
  };
}

await preloadAnalysisView();

test('ページ送り・番号指定・メニュー切替の通常操作で描画後に上へ戻る', () => {
  const ui = createFixture();
  assert.equal(ui.scrolls.length, 0);
  ui.dispatch('click', { dataset: { page: '2' } });
  assert.equal(ui.state.page, 2);
  assert.match(ui.html(), /<option value="2" selected>2<\/option>/);
  assert.equal(ui.scrolls.length, 1);
  ui.dispatch('change', { id: 'page-jump', value: '3' });
  assert.equal(ui.state.page, 3);
  assert.equal(ui.scrolls.length, 2);
  ui.dispatch('click', { dataset: { page: '2' } });
  assert.equal(ui.state.page, 2);
  assert.equal(ui.scrolls.length, 3);
  ui.dispatch('click', { dataset: { view: 'trends' } });
  assert.equal(ui.state.view, 'trends');
  assert.equal(ui.state.page, 1);
  assert.equal(ui.scrolls.length, 4);
});

test('ダイアログ・集計項目の変更など同じページの再描画では位置を保つ', () => {
  const ui = createFixture();
  ui.state.dialog = { kind: 'sync' };
  ui.render();
  ui.state.dialog = null;
  ui.render();
  ui.state.trends.selected = { group: 'year:2012', category: '初音ミク' };
  ui.render();
  assert.equal(ui.scrolls.length, 0);
  ui.dispatch('change', { id: 'page-jump', value: '0' });
  assert.equal(ui.state.page, 1);
  assert.equal(ui.scrolls.length, 0);
});

test('描画時に範囲外ページが補正された場合も現在のページで位置を判定する', () => {
  const ui = createFixture();
  ui.dispatch('click', { dataset: { page: '999' } });
  assert.equal(ui.state.page, 3);
  assert.equal(ui.scrolls.length, 1);
  ui.render();
  assert.equal(ui.scrolls.length, 1);
  ui.state.library.videos = ui.state.library.videos.slice(0, 10);
  ui.render();
  assert.equal(ui.state.page, 1);
  assert.equal(ui.scrolls.length, 2);
});

test('上へ戻るボタンは通常は滑らかに移動し、モーション削減設定を尊重する', () => {
  const previousScroll = Object.getOwnPropertyDescriptor(globalThis, 'scrollTo');
  const previousMatch = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  const calls = [];
  try {
    globalThis.scrollTo = (options) => calls.push(options);
    globalThis.matchMedia = () => ({ matches: false });
    const ui = createFixture();
    ui.dispatch('click', { id: 'back-to-top' });
    assert.deepEqual(calls.at(-1), { top: 0, left: 0, behavior: 'smooth' });
    globalThis.matchMedia = () => ({ matches: true });
    ui.dispatch('click', { id: 'back-to-top' });
    assert.deepEqual(calls.at(-1), { top: 0, left: 0, behavior: 'instant' });
    scrollPageToTop();
    assert.deepEqual(calls.at(-1), { top: 0, left: 0, behavior: 'instant' });
  } finally {
    if (previousScroll) Object.defineProperty(globalThis, 'scrollTo', previousScroll);
    else delete globalThis.scrollTo;
    if (previousMatch) Object.defineProperty(globalThis, 'matchMedia', previousMatch);
    else delete globalThis.matchMedia;
  }
});

test('上へ戻る操作は初期状態で隠し、ダイアログ表示中は生成しない', () => {
  const state = createInitialState();
  state.user = { id: 'test-user', user_metadata: {} };
  const view = createViewRenderer({ state, renderDialog: () => '<div role="dialog"></div>' });
  assert.match(view.shell(), /id="back-to-top" aria-label="ページ上部へ戻る" hidden/);
  state.dialog = { kind: 'sync' };
  assert.doesNotMatch(view.shell(), /id="back-to-top"/);
});

test('長いタイトルと大きな件数を表示し、動画・お気に入り・関連曲の操作先を保持する', () => {
  const state = createInitialState();
  state.view = 'library';
  state.cardMode = 'grid';
  state.library.videos = [
    {
      id: 'sm123',
      title: '<img onerror="alert(1)">' + '長い曲名'.repeat(30),
      views: 1234567890,
      likes: 123456789,
      tags: [],
    },
  ];
  const html = createViewRenderer({ state, renderDialog: () => '' }).content();
  assert.match(html, /class="video-title-text"/);
  assert.match(html, /class="external-arrow" aria-hidden="true"/);
  assert.match(html, /1,234,567,890/);
  assert.match(html, /123,456,789/);
  for (const action of ['favorite', 'related', 'detail']) {
    assert.match(html, new RegExp(`data-${action}="sm123"`));
  }
  assert.doesNotMatch(html, /<img onerror=/);
  assert.match(html, /&lt;img onerror=&quot;alert\(1\)&quot;&gt;/);
});

function backToTopFixture() {
  const properties = new Map();
  const button = {
    hidden: true,
    style: { setProperty: (name, value) => properties.set(name, value) },
  };
  let currentButton = button;
  const geometry = { footer: { top: 1000, height: 100 }, navigation: { top: 0, height: 0 } };
  const listeners = new Map();
  const frames = new Map();
  let nextFrame = 0;
  let resizeCallback;
  const viewport = {
    scrollY: 0,
    innerHeight: 800,
    addEventListener: (type, callback) => listeners.set(type, callback),
    removeEventListener: (type) => listeners.delete(type),
    requestAnimationFrame: (callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
    cancelAnimationFrame: (id) => frames.delete(id),
    ResizeObserver: class {
      constructor(callback) {
        resizeCallback = callback;
      }
      observe() {}
      disconnect() {}
    },
  };
  const root = {
    querySelector: (selector) =>
      selector === '#back-to-top'
        ? currentButton
        : {
            getBoundingClientRect: () => geometry[selector === '.footer' ? 'footer' : 'navigation'],
          },
  };
  const controller = createBackToTopController({ root, viewport });
  controller.refresh();
  return {
    button,
    properties,
    geometry,
    viewport,
    listeners,
    frames,
    controller,
    flush() {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((fn) => fn());
    },
    resizeFooter: () => resizeCallback(),
    replaceButton: (value) => {
      currentButton = value;
    },
  };
}

test('上へボタンは上端・浅いスクロールでは隠し、移動・再描画・最上部への復帰で更新する', () => {
  const ui = backToTopFixture();
  assert.equal(ui.button.hidden, true);
  ui.viewport.scrollY = 240;
  ui.listeners.get('scroll')();
  ui.flush();
  assert.equal(ui.button.hidden, true);
  ui.viewport.scrollY = 400;
  ui.listeners.get('scroll')();
  ui.listeners.get('scroll')();
  assert.equal(ui.frames.size, 1);
  ui.flush();
  assert.equal(ui.button.hidden, false);
  assert.equal(ui.properties.get('--back-to-top-offset'), '20px');
  const replacement = { hidden: true, style: ui.button.style };
  ui.replaceButton(replacement);
  ui.controller.refresh();
  assert.equal(replacement.hidden, false);
  ui.viewport.scrollY = 0;
  ui.controller.refresh();
  assert.equal(replacement.hidden, true);
  ui.replaceButton(null);
  assert.doesNotThrow(() => ui.controller.refresh());
  ui.controller.destroy();
  assert.equal(ui.listeners.size, 0);
});

test('上へボタンはPCの折り返したフッターとスマホの下部ナビの上に収まる', () => {
  const ui = backToTopFixture();
  ui.viewport.scrollY = 1000;
  ui.geometry.footer = { top: 710, height: 90 };
  ui.controller.refresh();
  assert.equal(ui.button.hidden, false);
  assert.equal(ui.properties.get('--back-to-top-offset'), '102px');
  // Button bottom is 12px above the footer, independent of its wrapped height.
  assert.equal(ui.viewport.innerHeight - 102, ui.geometry.footer.top - 12);
  ui.geometry.footer = { top: 1000, height: 180 };
  ui.geometry.navigation = { top: 720, height: 80 };
  ui.listeners.get('resize')();
  ui.flush();
  assert.equal(ui.properties.get('--back-to-top-offset'), '92px');
  ui.geometry.footer = { top: 620, height: 180 };
  ui.resizeFooter();
  ui.flush();
  assert.equal(ui.properties.get('--back-to-top-offset'), '192px');
  assert.equal(ui.viewport.innerHeight - 192, ui.geometry.footer.top - 12);
  ui.geometry.footer = { top: 40, height: 760 };
  ui.resizeFooter();
  ui.flush();
  assert.equal(ui.button.hidden, true);
  ui.controller.destroy();
});

test('trend selection and reordering are ID based and invalidate stale selected songs', () => {
  const ui = createFixture();
  ui.state.view = 'trends';
  ui.state.library.playlists = [
    { id: 'b', name: '同じ名前' },
    { id: 'a', name: '同じ名前' },
    { id: 'c', name: '曲1' },
  ];
  ui.state.trends.selected = { group: 'playlist:b', category: '初音ミク' };
  ui.dispatch('change', { dataset: { trendPlaylist: 'b' }, checked: false });
  assert.deepEqual(ui.state.trends.playlistIds, ['a', 'c']);
  assert.equal(ui.state.trends.selected, null);
  ui.dispatch('click', { dataset: { trendMove: 'c', trendDirection: 'up' } });
  assert.deepEqual(ui.state.trends.playlistOrder, ['b', 'c', 'a']);
  assert.match(ui.html(), /ID: c/);
  ui.dispatch('click', { id: 'trend-playlists-none' });
  assert.deepEqual(ui.state.trends.playlistIds, []);
  ui.dispatch('change', { dataset: { trendPlaylist: 'b' }, checked: true });
  assert.deepEqual(ui.state.trends.playlistIds, ['b']);
  ui.dispatch('click', { id: 'trend-playlists-all' });
  assert.equal(ui.state.trends.playlistIds, null);
});
