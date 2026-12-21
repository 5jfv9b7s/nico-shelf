import { createWorkspaceDisclosures } from './analytics/core/disclosures.js';
import { createPipelineController } from './analytics/pipeline/controller.js';
import { normalizeLegacyOptions } from './analytics/compat/v027.js';
import { createComparisonController } from './analytics/comparison/controller.js';
import { comparisonDefaults } from './analytics/comparison/config.js';
import { datasetDefaults } from './analytics/datasets/definition.js';
import { fixedScaling } from './analytics/datasets/processing.js';
import {
  datasetCsv,
  datasetArff,
  datasetColumnMap,
  datasetDefinitionJson,
  datasetSnapshotJson,
} from './analytics/datasets/export.js';
import { ALL_METRICS } from './analytics/datasets/derived.js';
import { csvCell } from './csv-export.js';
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
  render: renderView,
  historyStoreOptions = {},
  createWorker = () =>
    new Worker(new URL('./analytics/worker.js', import.meta.url), {
      type: 'module',
    }),
}) {
  const disclosures = createWorkspaceDisclosures({ root, state });
  const render = () => {
    disclosures.capture();
    renderView();
  };
  let recommendationController = null;
  function withRecommendations(fn) {
    if (recommendationController) return fn(recommendationController);
    const requestedOwner = state.user?.id,
      requestedEpoch = historyEpoch;
    if (!requestedOwner) return;
    void import('./analytics/discovery/recommendation-controller.js')
      .then(({ createRecommendationController }) => {
        if (requestedOwner !== state.user?.id || requestedEpoch !== historyEpoch) return;
        recommendationController ||= createRecommendationController({
          root,
          state,
          render,
          getLibrary: () => buildLibraryRows(state.library),
          storeOptions: historyStoreOptions,
        });
        return fn(recommendationController);
      })
      .catch(() => {
        if (requestedOwner === state.user?.id && requestedEpoch === historyEpoch) {
          state.analyticsStudio.recommendation.error = '候補機能を読み込めませんでした';
          render();
        }
      });
  }
  let historyController = null,
    historyPending = null,
    historyEpoch = 0;
  const getConfiguration = () => {
    const studio = state.analyticsStudio;
    const mode = ['pipeline', 'comparison'].includes(studio?.page)
      ? studio.page
      : studio?.page === 'history' && ['pipeline', 'comparison'].includes(studio?.lastWorkspace)
        ? studio.lastWorkspace
        : studio?.envelope?.legacyMethodId;
    return {
      options: normalizeLegacyOptions({
        ...state.analysis,
        ...(mode === 'pipeline'
          ? { method: 'correlation' }
          : mode === 'comparison'
            ? { method: 'logistic' }
            : {}),
      }),
      definition: studio?.dataset ?? null,
      ...(mode === 'comparison' ? { comparison: studio.comparison.config } : {}),
      ...(mode === 'pipeline' ? { pipeline: studio.pipeline.definition } : {}),
    };
  };
  function withHistory(fn) {
    const requestedOwner = state.user?.id,
      requestedEpoch = historyEpoch;
    if (!requestedOwner) return Promise.resolve();
    const pending = (historyPending ||= import('./analytics/history/controller.js'));
    return pending
      .then(({ createHistoryController }) => {
        if (state.user?.id !== requestedOwner || requestedEpoch !== historyEpoch) return;
        if (!historyController)
          historyController = createHistoryController({
            state,
            render,
            isCurrent: () => state.user?.id === requestedOwner && requestedEpoch === historyEpoch,
            storeOptions: historyStoreOptions,
            cancelAnalysis: cancel,
            getConfiguration,
            getEnvelope: () => state.analyticsStudio?.envelope,
            reuseLatest(config) {
              clear();
              Object.assign(state.analysis, config.options);
              state.analyticsStudio.dataset = structuredClone(config.definition);
              state.analyticsStudio.enabled = true;
              state.analyticsStudio.page = config.definition ? 'dataset' : 'analysis';
              if (config.pipeline) {
                state.analyticsStudio.pipeline.definition = structuredClone(config.pipeline);
                state.analyticsStudio.pipeline.inputOverride = null;
                state.analyticsStudio.page = 'pipeline';
              }
              if (config.comparison) {
                state.analyticsStudio.comparison.config = structuredClone(config.comparison);
                state.analyticsStudio.page = 'comparison';
              }
              state.analyticsStudio.replaySource = null;
              render();
            },
            runSaved(p) {
              clear();
              Object.assign(state.analysis, p.configuration.options);
              state.analyticsStudio.dataset = structuredClone(p.configuration.definition);
              state.analyticsStudio.enabled = true;
              state.analyticsStudio.page = 'analysis';
              if (p.configuration.pipeline) {
                state.analyticsStudio.pipeline.definition = structuredClone(
                  p.configuration.pipeline,
                );
                state.analyticsStudio.pipeline.inputOverride = p.snapshot;
                state.analyticsStudio.pipeline.checkpoint = null;
                state.analyticsStudio.pipeline.stale = false;
                state.analyticsStudio.page = 'pipeline';
                launchPipeline({ fresh: true });
                return;
              }
              if (p.configuration.comparison) {
                state.analyticsStudio.comparison.config = structuredClone(
                  p.configuration.comparison,
                );
                state.analyticsStudio.page = 'comparison';
                executeComparison({
                  rows: p.snapshot.rows,
                  options: p.configuration.options,
                  definition: p.configuration.definition,
                  comparison: p.configuration.comparison,
                  hash: p.snapshot.hash,
                });
                return;
              }
              execute('analysis', {
                rows: p.snapshot.rows,
                options: p.configuration.options,
                definition: p.configuration.definition,
                hash: p.snapshot.hash,
              });
            },
          });
        return fn(historyController);
      })
      .catch(() => {
        if (state.user?.id === requestedOwner && requestedEpoch === historyEpoch) {
          state.analyticsStudio.history.loading = false;
          state.analyticsStudio.history.busy = false;
          state.analyticsStudio.history.error =
            '保存機能を読み込めませんでした。分析は引き続き利用できます。';
          if (state.view === 'analysis') render();
        }
      });
  }
  let job = null;
  let worker = null,
    generation = 0,
    owner = state.user?.id,
    library = state.library;
  const comparisonController = createComparisonController({
    root,
    state,
    render,
    createWorker,
    getInput: () => ({
      rows: buildLibraryRows(state.library),
      options: normalizeLegacyOptions({ ...state.analysis, method: 'logistic' }),
      definition: state.analyticsStudio.dataset,
      comparison: state.analyticsStudio.comparison.config,
    }),
    onCompleted: (e) => void withHistory((h) => h.completed(e)),
  });
  const pipelineController = createPipelineController({
    state,
    root,
    render,
    createWorker,
    getInput: () => ({
      rows: state.analyticsStudio.pipeline.inputOverride?.rows || buildLibraryRows(state.library),
      configuration: {
        options: normalizeLegacyOptions({ ...state.analysis, method: 'correlation' }),
        definition: state.analyticsStudio.dataset,
        pipeline: state.analyticsStudio.pipeline.definition,
      },
    }),
    onCompleted: (e) => void withHistory((h) => h.completed(e)),
  });
  function launchPipeline(settings) {
    synchronize();
    if (!state.user) return;
    cancel();
    historyController?.cancelTransient();
    state.analysis.result = null;
    state.analyticsStudio.envelope = null;
    state.analyticsStudio.page = 'pipeline';
    pipelineController.run(settings);
  }
  function executeComparison(saved = null) {
    synchronize();
    if (!state.user) return;
    clear();
    historyController?.cancelTransient();
    state.analyticsStudio.comparison ||= comparisonDefaults();
    state.analyticsStudio.page = 'comparison';
    state.analyticsStudio.replaySource = saved ? { hash: saved.hash } : null;
    comparisonController.execute(saved);
  }
  function cancel() {
    recommendationController?.cancel();
    pipelineController.stop();
    comparisonController.cancel();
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
    disclosures.capture();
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
    if (state.analyticsStudio) {
      comparisonController.reset();
      pipelineController.invalidate();
      recommendationController?.invalidate();
      state.analyticsStudio.envelope = null;
      state.analyticsStudio.preview = null;
      state.analyticsStudio.previewError = '';
      state.analyticsStudio.previewPage = 0;
    }
  }
  function synchronize() {
    if (owner !== state.user?.id) {
      recommendationController?.close();
      recommendationController = null;
      historyEpoch++;
      historyController?.close();
      historyController = null;
      historyPending = null;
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
  function execute(purpose = 'analysis', saved = null) {
    synchronize();
    if (!state.user) return;
    clear();
    historyController?.cancelTransient();
    state.analyticsStudio.replaySource = saved ? { hash: saved.hash } : null;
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
        rows: saved ? saved.rows : buildLibraryRows(state.library),
        options: saved ? saved.options : options,
        datasetDefinition: saved ? saved.definition : studio ? state.analyticsStudio.dataset : null,
        captureSnapshot: studio,
        expectedSnapshotHash: saved?.hash,
        purpose,
        onProgress(progress) {
          if (!current() || !state.analyticsStudio) return;
          state.analyticsStudio.job.phase = progress?.phase === 'running' ? 'running' : 'preparing';
        },
        onResult(result, envelope) {
          if (!current()) return;
          state.analysis.busy = false;
          if (purpose === 'preview') state.analyticsStudio.preview = result;
          else state.analysis.result = result || null;
          state.analysis.error = '';
          if (state.analyticsStudio) {
            state.analyticsStudio.envelope = envelope;
            state.analyticsStudio.job.state = envelope?.status || 'succeeded';
          }
          if (envelope) void withHistory((h) => h.completed(envelope));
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
          if (purpose === 'preview') state.analyticsStudio.previewError = message;
          else state.analysis.error = message;
          if (state.analyticsStudio?.job) state.analyticsStudio.job.state = 'failed';
          if (state.view === 'analysis') render();
        },
      });
    } catch {
      cancel();
      const message =
        'この環境では分析用の処理を開始できません。ブラウザを更新して試してください。';
      if (purpose === 'preview') state.analyticsStudio.previewError = message;
      else state.analysis.error = message;
    }
    render();
  }
  root.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-pipeline-action="select"]');
    if (
      link?.tagName?.toLowerCase() === 'a' &&
      link.dataset.pipelineAction === 'select' &&
      state.user
    ) {
      event.preventDefault();
      synchronize();
      pipelineController.handle(link);
      root.querySelector('#pipeline-inspector-heading')?.focus();
      root.querySelector('#pipeline-inspector')?.scrollIntoView({ block: 'start' });
      return;
    }
    const button = event.target.closest('button');
    if (!button || !state.user) return;
    if (button.dataset.recAction || button.dataset.studioAction === 'recommendation') {
      synchronize();
      if (button.dataset.studioAction === 'recommendation') {
        cancel();
        state.analyticsStudio.enabled = true;
        state.analyticsStudio.page = 'recommendation';
        render();
        withRecommendations((c) => c.open());
      } else {
        if (button.dataset.recAction === 'run' || button.dataset.recAction === 'import') cancel();
        withRecommendations((c) => c.handle(button));
      }
      return;
    }
    if (button.dataset.pipelineAction) {
      synchronize();
      const action = button.dataset.pipelineAction;
      if (action === 'run' || action === 'step' || action === 'new')
        return launchPipeline({ step: action === 'step', fresh: action === 'new' });
      if (action === 'handoff') {
        const envelope = state.analyticsStudio.envelope;
        cancel();
        return pipelineController.handoff(envelope);
      }
      return pipelineController.handle(button);
    }
    if (button.dataset.comparisonAction) {
      synchronize();
      if (button.dataset.comparisonAction === 'run') return executeComparison();
      return comparisonController.handle(button);
    }
    if (button.dataset.historyAction) {
      synchronize();
      void withHistory((h) => h.handle(button));
      return;
    }
    if (button.dataset.studioAction || button.dataset.studioPreset) {
      synchronize();
      const action = button.dataset.studioAction,
        preset = button.dataset.studioPreset;
      if (preset && !Object.hasOwn(ANALYSIS_METHODS, preset)) return;
      if (
        !preset &&
        ![
          'enable',
          'disable',
          'home',
          'dataset',
          'analysis',
          'history',
          'comparison',
          'pipeline',
          'exploration',
          'discovery',
        ].includes(action)
      )
        return;
      if (
        [
          'dataset',
          'home',
          'analysis',
          'history',
          'comparison',
          'pipeline',
          'exploration',
          'discovery',
        ].includes(action)
      )
        cancel();
      else clear();
      state.analyticsStudio ||= studioDefaults();
      state.analyticsStudio.enabled = action !== 'disable';
      if (action === 'history') state.analyticsStudio.lastWorkspace = state.analyticsStudio.page;
      state.analyticsStudio.page =
        action === 'discovery'
          ? 'discovery'
          : action === 'exploration'
            ? 'exploration'
            : preset || action === 'analysis'
              ? 'analysis'
              : action === 'dataset'
                ? 'dataset'
                : action === 'history'
                  ? 'history'
                  : action === 'comparison'
                    ? 'comparison'
                    : action === 'pipeline'
                      ? 'pipeline'
                      : 'home';
      if (action === 'dataset') state.analyticsStudio.dataset ||= datasetDefaults();
      if (action === 'disable') {
        state.analyticsStudio.dataset = null;
        state.analysis.features = state.analysis.features.filter((k) => Object.hasOwn(METRICS, k));
        if (!Object.hasOwn(METRICS, state.analysis.x)) state.analysis.x = 'views';
        if (!Object.hasOwn(METRICS, state.analysis.y)) state.analysis.y = 'mylists';
      }
      if (preset) {
        state.analysis.method = preset;
        if (state.analyticsStudio.dataset && fixedScaling(preset))
          state.analyticsStudio.dataset.preprocessing.scale = 'method';
        if (state.analyticsStudio.dataset && preset === 'rules') {
          state.analyticsStudio.dataset.preprocessing.missing = 'method';
          state.analyticsStudio.dataset.preprocessing.transform = 'method';
        }
      }
      if (action === 'history') state.analyticsStudio.history.loading = true;
      render();
      if (action === 'history') void withHistory((h) => h.open());
      const heading = root.querySelector?.('h1');
      if (heading) {
        heading.tabIndex = -1;
        heading.focus?.({ preventScroll: true });
      }
      return;
    }
    if (button.id === 'dataset-preview') return execute('preview');
    if (button.id === 'dataset-reset') {
      clear();
      state.analyticsStudio.dataset = datasetDefaults();
      return render();
    }
    if (button.dataset.datasetPage !== undefined) {
      const page = Number(button.dataset.datasetPage),
        count =
          state.analyticsStudio.preview?.audit.length ||
          state.analyticsStudio.envelope?.artifacts.find((a) => a.type === 'dataset-audit')?.data
            .audit.length ||
          0;
      if (Number.isInteger(page) && page >= 0 && page < Math.ceil(count / 20))
        state.analyticsStudio.previewPage = page;
      return render();
    }
    if (button.dataset.datasetExport) {
      synchronize();
      const audit = state.analyticsStudio?.envelope?.artifacts.find(
        (a) => a.type === 'dataset-audit',
      )?.data;
      if (button.dataset.datasetExport === 'audit' && audit) {
        const content = [
          ['video_id', 'title', 'use', 'reason'],
          ...audit.audit.map((a) => [a.id, a.title, a.use, a.reason]),
        ]
          .map((r) => r.map(csvCell).join(','))
          .join('\r\n');
        const url = URL.createObjectURL(
          new Blob(['\uFEFF' + content], { type: 'text/csv;charset=utf-8' }),
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = 'nico-shelf-analysis-input-audit.csv';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      const p = state.analyticsStudio?.preview;
      if (!p) return render();
      const exporters = {
        csv: datasetCsv,
        arff: datasetArff,
        map: datasetColumnMap,
        definition: datasetDefinitionJson,
        json: datasetSnapshotJson,
      };
      const key = button.dataset.datasetExport;
      if (!Object.hasOwn(exporters, key)) return;
      const content = exporters[key](p),
        extension = key === 'csv' || key === 'arff' ? key : 'json';
      const url = URL.createObjectURL(
        new Blob([content], {
          type:
            key === 'csv'
              ? 'text/csv;charset=utf-8'
              : extension === 'json'
                ? 'application/json;charset=utf-8'
                : 'text/plain;charset=utf-8',
        }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nico-shelf-dataset-' + key + '.' + extension;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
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
        let content = arff
          ? ruleSourceArff(result)
          : source
            ? ruleSourceCsv(result)
            : analysisCsv(result);
        const dataset = state.analyticsStudio?.envelope?.artifacts.find(
          (a) => a.type === 'dataset-audit',
        )?.data;
        if (dataset && !source)
          content =
            [
              ['データセット', dataset.definition.name],
              ['データハッシュ', dataset.hash],
              ['追加前処理', JSON.stringify(dataset.definition.preprocessing)],
              ['基準日UTC', dataset.definition.referenceDate],
            ]
              .map((r) => r.map(csvCell).join(','))
              .join('\r\n') +
            '\r\n' +
            content;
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
      if (state.analyticsStudio?.dataset && fixedScaling(state.analysis.method))
        state.analyticsStudio.dataset.preprocessing.scale = 'method';
      if (state.analyticsStudio?.dataset && state.analysis.method === 'rules') {
        state.analyticsStudio.dataset.preprocessing.missing = 'method';
        state.analyticsStudio.dataset.preprocessing.transform = 'method';
      }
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
      if (event.target.dataset?.workspaceSection) disclosures.toggle(event.target);
      if (state.user && event.target.dataset?.recSection)
        withRecommendations((c) => c.toggle(event.target));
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
    if (!state.user) return;
    if (
      input.dataset.recImport !== undefined ||
      input.dataset.recConfig ||
      input.dataset.recFeedback
    ) {
      synchronize();
      if (input.dataset.recImport !== undefined) {
        const file = input.files?.[0];
        if (file) {
          cancel();
          withRecommendations((c) => c.importFile(file));
        }
        input.value = '';
      } else withRecommendations((c) => c.change(input));
      return;
    }
    if (input.dataset.pipelineImport !== undefined) {
      const file = input.files?.[0];
      if (file) void pipelineController.importFile(file);
      input.value = '';
      return;
    }
    if (input.dataset.pipelineGlobal || input.dataset.pipelineNode)
      return pipelineController.change(input);
    if (
      input.dataset.comparisonField ||
      input.dataset.comparisonThreshold ||
      input.dataset.comparisonTie
    ) {
      synchronize();
      return comparisonController.change(input);
    }
    if (input.dataset.historyImport !== undefined) {
      const file = input.files?.[0];
      if (file) void withHistory((h) => h.importFile(file));
      input.value = '';
      return;
    }
    if (input.dataset.historyPref) {
      const field = input.dataset.historyPref;
      if (['autosave', 'includeData', 'retentionDays'].includes(field))
        void withHistory((h) =>
          h.change(field, input.type === 'checkbox' ? input.checked : Number(input.value)),
        );
      return;
    }
    if (input.dataset.datasetField || input.dataset.datasetMethod) {
      synchronize();
      clear();
      const studio = state.analyticsStudio;
      if (!studio?.enabled || !studio.dataset) return;
      if (input.dataset.datasetMethod) {
        if (!Object.hasOwn(ANALYSIS_METHODS, input.value)) return;
        state.analysis.method = input.value;
        if (fixedScaling(input.value)) studio.dataset.preprocessing.scale = 'method';
        if (input.value === 'rules') {
          studio.dataset.preprocessing.missing = 'method';
          studio.dataset.preprocessing.transform = 'method';
        }
      } else {
        const parts = input.dataset.datasetField.split('.');
        const target = parts.length === 2 ? studio.dataset[parts[0]] : studio.dataset;
        const key = parts.at(-1);
        if (!target || !Object.hasOwn(target, key)) return;
        target[key] = ['categoryMin', 'categoryLimit', 'binCount'].includes(key)
          ? Number(input.value)
          : input.value;
      }
      render();
      return;
    }
    if (!input.dataset.analysisField) return;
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
        field === 'features'
          ? state.analyticsStudio?.dataset
            ? ALL_METRICS
            : METRICS
          : field === 'treeCategories'
            ? TREE_CATEGORIES
            : RULE_FIELDS;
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
