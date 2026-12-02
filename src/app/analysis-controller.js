import { bindAnalysisJob } from './analytics/runtime/worker-client.js';
import { studioDefaults } from './analytics/core/workspace-state.js';
import { buildLibraryRows } from './library.js';
import { analysisDefaults, ANALYSIS_METHODS, METRICS } from './analytics/data.js';
import { analysisCsv, ruleSourceCsv, ruleSourceArff } from './analytics/export.js';
import { RULE_FIELDS } from './analytics/rule-data.js';
import { TREE_CATEGORIES } from './analytics/classification-data.js';
import { decisionNodeOpen } from '../ui/decision-tree-diagram.js';

export function createAnalysisController({
  root,
  state,
  render,
  createWorker = () =>
    new Worker(new URL('./analytics/worker.js', import.meta.url), {
      type: 'module',
    }),
}) {
  let job = null;
  let worker = null,
    generation = 0,
    owner = state.user?.id,
    library = state.library;
  function cancel() {
    generation++;
    if (job) job.cancel();
    else worker?.terminate();
    job = null;
    worker = null;
    state.analysis.busy = false;
    if (state.analyticsStudio?.job?.state === 'running')
      state.analyticsStudio.job.state = 'cancelled';
  }
  function clear() {
    // A native details toggle can still be queued when an input change renders.
    // Snapshot the visible state before removing that DOM, for this owner/library only.
    const bins = root.querySelector?.('#analysis-rule-bins');
    if (bins && owner === state.user?.id && library === state.library)
      state.analysis.ruleBinsOpen = bins.open;
    cancel();
    state.analysis.result = null;
    state.analysis.error = '';
    state.analysis.selection = null;
    state.analysis.treeExpansion = {};
    if (state.analyticsStudio) state.analyticsStudio.envelope = null;
  }
  function synchronize() {
    if (owner !== state.user?.id) {
      clear();
      state.analysis = analysisDefaults();
      state.analyticsStudio = studioDefaults();
      owner = state.user?.id;
      library = state.library;
    } else if (library !== state.library) {
      clear();
      library = state.library;
    }
  }
  function centerTreeNode(id) {
    const viewport = root.querySelector?.('.analysis-tree-scroll');
    const card = root.querySelector?.('#decision-node-' + id);
    if (!viewport || !card) return;
    const cardBox = card.getBoundingClientRect(),
      viewportBox = viewport.getBoundingClientRect();
    viewport.scrollLeft +=
      cardBox.left - viewportBox.left + cardBox.width / 2 - viewport.clientWidth / 2;
  }
  function revealTreePanel(id) {
    const panel = root.querySelector?.('#' + id);
    panel?.scrollIntoView({ block: 'start', behavior: 'auto' });
    const heading = panel?.querySelector('h2');
    if (heading) {
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
    }
  }
  function renderTree(focusNode = null, showSongs = false, focusSelector = '') {
    const viewport = root.querySelector?.('.analysis-tree-scroll');
    const saved = viewport ? { left: viewport.scrollLeft, top: viewport.scrollTop } : null;
    render();
    const updated = root.querySelector?.('.analysis-tree-scroll');
    if (updated && saved) {
      updated.scrollLeft = saved.left;
      updated.scrollTop = saved.top;
    }
    if (focusNode !== null) {
      centerTreeNode(focusNode);
      if (updated && focusNode === state.analysis.result?.tree?.id) updated.scrollTop = 0;
    }
    if (focusSelector) root.querySelector?.(focusSelector)?.focus({ preventScroll: true });
    if (showSongs) revealTreePanel('analysis-selection');
  }
  function execute() {
    synchronize();
    if (!state.user) return;
    clear();
    state.analysis.busy = true;
    const id = generation,
      userId = state.user.id;
    const { result, error, selection, busy, ruleBinsOpen, treeExpansion, ...options } =
      state.analysis;
    try {
      worker = createWorker();
      const studio = state.analyticsStudio?.enabled === true;
      const jobId = 'run-' + crypto.randomUUID();
      if (state.analyticsStudio)
        state.analyticsStudio.job = { id: jobId, state: 'running', phase: 'preparing' };
      const current = () =>
        id === generation && state.user?.id === userId && state.library === library;
      job = bindAnalysisJob(worker, {
        id,
        jobId,
        studio,
        rows: buildLibraryRows(state.library),
        options,
        onProgress(progress) {
          if (!current() || !state.analyticsStudio) return;
          state.analyticsStudio.job.phase = progress?.phase === 'running' ? 'running' : 'preparing';
        },
        onResult(result, envelope) {
          if (!current()) return;
          state.analysis.busy = false;
          state.analysis.result = result || null;
          state.analysis.error = '';
          if (state.analyticsStudio) {
            state.analyticsStudio.envelope = envelope;
            state.analyticsStudio.job.state = envelope?.status || 'succeeded';
          }
          worker?.terminate();
          worker = null;
          job = null;
          if (state.view === 'analysis') {
            render();
            if (result?.method === 'tree') centerTreeNode(result.tree.id);
          }
        },
        onError(message) {
          if (!current()) return;
          cancel();
          state.analysis.error = message;
          if (state.analyticsStudio?.job) state.analyticsStudio.job.state = 'failed';
          if (state.view === 'analysis') render();
        },
      });
    } catch {
      cancel();
      state.analysis.error =
        'この環境では分析用の処理を開始できません。ブラウザを更新して試してください。';
    }
    render();
  }
  root.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button || !state.user) return;
    if (button.dataset.studioAction || button.dataset.studioPreset) {
      synchronize();
      const action = button.dataset.studioAction,
        preset = button.dataset.studioPreset;
      if (preset && !Object.hasOwn(ANALYSIS_METHODS, preset)) return;
      if (!preset && !['enable', 'disable', 'home'].includes(action)) return;
      clear();
      state.analyticsStudio ||= studioDefaults();
      state.analyticsStudio.enabled = action !== 'disable';
      state.analyticsStudio.page = preset ? 'analysis' : 'home';
      if (preset) state.analysis.method = preset;
      render();
      const heading = root.querySelector?.('h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus?.({ preventScroll: true });
      }
      return;
    }
    if (button.id === 'analysis-run') return execute();
    if (button.id === 'analysis-cancel') {
      cancel();
      return render();
    }
    if (button.dataset.analysisTreeBack !== undefined) {
      revealTreePanel('analysis-tree-diagram');
      return;
    }
    if (
      button.dataset.analysisTreeToggle !== undefined ||
      button.dataset.analysisTreeExpand !== undefined
    ) {
      synchronize();
      const result = state.analysis.result;
      if (result?.method !== 'tree') return render();
      if (button.dataset.analysisTreeExpand === 'all') {
        state.analysis.treeExpansion = Object.fromEntries(
          result.nodes.filter((node) => node.left).map((node) => [node.id, true]),
        );
        return renderTree(result.tree.id, false, '[data-analysis-tree-expand="all"]');
      }
      if (button.dataset.analysisTreeExpand === 'reset') {
        state.analysis.treeExpansion = {};
        return renderTree(result.tree.id, false, '[data-analysis-tree-expand="reset"]');
      }
      const node = result.nodes.find(
        (item) => item.id === Number(button.dataset.analysisTreeToggle),
      );
      if (!node?.left) return;
      state.analysis.treeExpansion[node.id] = !decisionNodeOpen(node, state.analysis.treeExpansion);
      return renderTree(node.id, false, '[data-analysis-tree-toggle="' + node.id + '"]');
    }
    if (['analysis-export', 'analysis-source-csv', 'analysis-source-arff'].includes(button.id)) {
      synchronize();
      const result = state.analysis.result;
      if (!result) return render();
      try {
        const arff = button.id === 'analysis-source-arff';
        const source = button.id !== 'analysis-export';
        const content = arff
          ? ruleSourceArff(result)
          : source
            ? ruleSourceCsv(result)
            : analysisCsv(result);
        const url = URL.createObjectURL(
          new Blob([content], {
            type: arff ? 'text/plain;charset=utf-8' : 'text/csv;charset=utf-8',
          }),
        );
        const a = document.createElement('a');
        a.href = url;
        a.download =
          'nico-shelf-' + result.method + (source ? '-source' : '') + (arff ? '.arff' : '.csv');
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (error) {
        state.analysis.error = error.message || 'ファイルを出力できませんでした';
        render();
      }
      return;
    }
    if (
      button.dataset.analysisMethod &&
      Object.hasOwn(ANALYSIS_METHODS, button.dataset.analysisMethod)
    ) {
      clear();
      state.analysis.method = button.dataset.analysisMethod;
      return render();
    }
    if (button.dataset.analysisNode !== undefined) {
      synchronize();
      if (
        !state.analysis.result?.nodes?.some(
          (node) => node.id === Number(button.dataset.analysisNode),
        )
      )
        return render();
      state.analysis.selection = { type: 'node', index: Number(button.dataset.analysisNode) };
      return renderTree(null, true);
    }
    if (button.dataset.analysisGroup !== undefined || button.dataset.analysisRule !== undefined) {
      synchronize();
      if (!state.analysis.result) return render();
      state.analysis.selection =
        button.dataset.analysisGroup !== undefined
          ? { type: 'group', index: Number(button.dataset.analysisGroup) }
          : { type: 'rule', index: Number(button.dataset.analysisRule) };
      render();
      if (
        ['logistic', 'svm', 'forest'].includes(state.analysis.result?.method) ||
        state.analysis.result?.clusterMethod === 'gmm'
      )
        revealTreePanel('analysis-selection');
      return;
    }
    if (button.dataset.analysisK) {
      const k = Number(button.dataset.analysisK);
      if (Number.isInteger(k) && k >= (state.analysis.clusterMethod === 'gmm' ? 1 : 2) && k <= 8) {
        state.analysis.k = k;
        return execute();
      }
    }
  });
  root.addEventListener(
    'toggle',
    (event) => {
      if (state.user && event.target.id === 'analysis-rule-bins') {
        state.analysis.ruleBinsOpen = event.target.open;
      }
      if (state.user && event.target.dataset?.analysisTreeBranch !== undefined) {
        state.analysis.treeExpansion[event.target.dataset.analysisTreeBranch] = event.target.open;
      }
    },
    true,
  );
  root.addEventListener('change', (event) => {
    const input = event.target;
    if (!input.dataset.analysisField || !state.user) return;
    const field = input.dataset.analysisField;
    const allowed = [
      'playlist',
      'playlists',
      'voice',
      'x',
      'y',
      'logCounts',
      'correlation',
      'clusterMethod',
      'k',
      'support',
      'confidence',
      'ruleExtras',
      'ruleSort',
      'features',
      'ruleMode',
      'ruleFields',
      'ruleMaxSize',
      'ruleMinCount',
      'ruleMinLift',
      'ruleLimit',
      'ruleConsequentField',
      'ruleConsequentItem',
      'ruleViewBins',
      'ruleYearBins',
      'ruleDurationBins',
      'treeTarget',
      'treePlaylist',
      'treeThreshold',
      'treeCategories',
      'treeDepth',
      'treeMinLeaf',
      'treeAlpha',
      'treeCriterion',
      'treeFolds',
      'logisticLambda',
      'logisticCutoff',
      'logisticIterations',
      'forestTrees',
      'forestDepth',
      'forestMinLeaf',
      'forestFeatures',
      'forestImportance',
      'svmKernel',
      'svmC',
      'svmGamma',
      'svmIterations',
      'factorCount',
      'factorRotation',
      'factorIterations',
      'gmmCovariance',
      'gmmRegularization',
      'gmmIterations',
      'gmmStarts',
      'gmmCompare',
    ];
    if (!allowed.includes(field)) return;
    synchronize();
    clear();
    if (field === 'playlists') {
      const chosen = new Set(state.analysis.playlists);
      const valid = state.library.playlists.some((p) => String(p.id) === input.value);
      if (!input.value) chosen.clear();
      else if (valid) input.checked ? chosen.add(input.value) : chosen.delete(input.value);
      state.analysis.playlists = [...chosen];
      state.analysis.playlist = '';
    } else if (field === 'features' || field === 'ruleFields' || field === 'treeCategories') {
      const chosen = new Set(state.analysis[field]);
      const catalog =
        field === 'features' ? METRICS : field === 'treeCategories' ? TREE_CATEGORIES : RULE_FIELDS;
      if (Object.hasOwn(catalog, input.value))
        input.checked ? chosen.add(input.value) : chosen.delete(input.value);
      state.analysis[field] = [...chosen];
    } else
      state.analysis[field] =
        input.type === 'checkbox'
          ? input.checked
          : [
                'k',
                'support',
                'confidence',
                'ruleMaxSize',
                'ruleMinCount',
                'ruleMinLift',
                'ruleLimit',
                'treeThreshold',
                'treeDepth',
                'treeMinLeaf',
                'treeAlpha',
                'treeFolds',
                'logisticLambda',
                'logisticCutoff',
                'logisticIterations',
                'forestTrees',
                'forestDepth',
                'forestMinLeaf',
                'svmC',
                'svmIterations',
                'factorCount',
                'factorIterations',
                'gmmRegularization',
                'gmmIterations',
                'gmmStarts',
              ].includes(field)
            ? input.value.trim() === ''
              ? NaN
              : Number(input.value) *
                (['support', 'confidence'].includes(field) &&
                input.dataset.analysisPercent === 'true'
                  ? 0.01
                  : 1)
            : input.value;
    if (field === 'clusterMethod' && state.analysis.clusterMethod !== 'gmm' && state.analysis.k < 2)
      state.analysis.k = 2;
    if (
      field === 'ruleFields' &&
      !state.analysis.ruleFields.includes(state.analysis.ruleConsequentField)
    )
      state.analysis.ruleConsequentField = '';
    if (
      [
        'ruleFields',
        'ruleMode',
        'ruleConsequentField',
        'ruleViewBins',
        'ruleYearBins',
        'ruleDurationBins',
        'playlists',
        'playlist',
        'voice',
        'support',
        'ruleMinCount',
      ].includes(field)
    )
      state.analysis.ruleConsequentItem = '';
    render();
  });
  return { synchronize, execute, cancel };
}
