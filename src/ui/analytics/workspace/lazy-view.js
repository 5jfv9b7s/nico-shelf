let renderer = null,
  pending = null,
  failed = false;
const listeners = new Set();
export function preloadAnalysisView() {
  if (!pending)
    pending = import('../../analysis.js').then(
      (module) => {
        renderer = module.renderAnalysis;
        for (const callback of listeners) callback();
        listeners.clear();
        return renderer;
      },
      () => {
        failed = true;
        for (const callback of listeners) callback();
        listeners.clear();
        return null;
      },
    );
  return pending;
}
export function renderLazyAnalysis(input, onReady) {
  const status = input.state?.analysisControllerLoadState;
  if (status === 'failed')
    return '<section class="panel analysis-warning" role="alert">分析機能を読み込めませんでした。ページを再読み込みしてください。</section>';
  if (status && status !== 'ready')
    return '<section class="panel" role="status" aria-live="polite">分析機能を読み込んでいます…</section>';
  if (renderer) return renderer(input);
  if (failed)
    return '<section class="panel analysis-warning" role="alert">分析画面を読み込めませんでした。ページを再読み込みしてください。</section>';
  listeners.add(onReady);
  void preloadAnalysisView();
  return '<section class="panel" role="status" aria-live="polite">分析画面を読み込んでいます…</section>';
}
