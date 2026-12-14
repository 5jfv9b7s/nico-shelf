import { analysisDefaults } from './analytics/core/defaults.js';
import { studioDefaults } from './analytics/core/workspace-state.js';
/** Keep analysis controls unavailable until their event handlers exist. */
export function createLazyAnalysisController({
  root,
  state,
  render,
  load = () => import('./analysis-controller.js'),
  ...options
}) {
  let controller = null,
    pending = null,
    epoch = 0,
    owner = state.user?.id,
    library = state.library;
  state.analysisControllerLoadState = 'idle';
  function synchronize() {
    if (controller) {
      controller.synchronize();
      return;
    }
    if (owner !== state.user?.id) {
      epoch++;
      owner = state.user?.id;
      library = state.library;
      pending = null;
      state.analysis = analysisDefaults();
      state.analyticsStudio = studioDefaults();
      state.analysisControllerLoadState = 'idle';
    } else if (library !== state.library) {
      library = state.library;
      state.analysis.result = null;
      state.analysis.error = '';
      state.analysis.selection = null;
      state.analyticsStudio.envelope = null;
    }
    if (
      !state.user ||
      state.view !== 'analysis' ||
      pending ||
      state.analysisControllerLoadState === 'failed'
    )
      return;
    const token = epoch,
      requestedOwner = owner;
    state.analysisControllerLoadState = 'loading';
    pending = Promise.resolve()
      .then(load)
      .then((module) => {
        if (token !== epoch || requestedOwner !== state.user?.id) return;
        controller = module.createAnalysisController({ root, state, render, ...options });
        controller.synchronize();
        state.analysisControllerLoadState = 'ready';
        if (state.view === 'analysis') render();
      })
      .catch(() => {
        if (token !== epoch || requestedOwner !== state.user?.id) return;
        state.analysisControllerLoadState = 'failed';
        if (state.view === 'analysis') render();
      })
      .finally(() => {
        if (token === epoch) pending = null;
      });
  }
  return {
    synchronize,
    cancel() {
      epoch++;
      pending = null;
      controller?.cancel();
      if (!controller) state.analysisControllerLoadState = 'idle';
    },
    execute(...args) {
      return controller?.execute(...args);
    },
  };
}
