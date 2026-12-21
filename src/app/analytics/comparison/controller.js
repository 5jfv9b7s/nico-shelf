import { validateEnvelope } from '../core/contracts.js';
import { comparisonConfig, validateComparisonConfig, COMPARISON_MODELS } from './config.js';
import { rescoreComparison } from './metrics.js';
import { comparisonCsv } from './export.js';
export function createComparisonController({
  root,
  state,
  render,
  createWorker,
  getInput,
  onCompleted,
}) {
  let worker = null,
    generation = 0;
  const c = () => state.analyticsStudio.comparison;
  const thresholdInputs = new WeakMap();
  function clearThresholdError() {
    if (c().error) {
      c().error = '';
      render();
    }
  }
  function cancel() {
    generation++;
    worker?.terminate();
    worker = null;
    if (c()) {
      c().busy = false;
      c().progress = null;
    }
  }
  function reset() {
    cancel();
    state.analysis.busy = false;
    if (c()) {
      c().result = null;
      delete c().thresholdDrafts;
      c().error = '';
      c().page = 0;
    }
  }
  function execute(saved = null) {
    cancel();
    const token = generation,
      owner = state.user?.id,
      library = state.library,
      current = () => token === generation && owner === state.user?.id && library === state.library;
    c().busy = true;
    delete c().thresholdDrafts;
    c().error = '';
    c().result = null;
    c().page = 0;
    state.analysis.busy = true;
    const jobId = 'comparison-' + crypto.randomUUID();
    try {
      const input = saved || getInput();
      validateComparisonConfig(input.comparison);
      worker = createWorker();
      worker.onmessage = ({ data }) => {
        if (
          !current() ||
          data?.schemaVersion !== 1 ||
          data.jobId !== jobId ||
          data.ownerGeneration !== token
        )
          return;
        if (data.type === 'progress') {
          c().progress = data.payload;
          const node = root?.querySelector('[data-comparison-progress]');
          if (node)
            node.textContent =
              '計算中：' +
              (COMPARISON_MODELS[data.payload.model]?.label || '準備') +
              ' / 分割' +
              (data.payload.fold || '—');
          return;
        }
        if (data.type === 'error') {
          cancel();
          state.analysis.busy = false;
          c().error = data.payload?.message || '比較を完了できませんでした';
          return render();
        }
        if (data.type !== 'result') return;
        try {
          const e = validateEnvelope(data.payload);
          if (
            e.methodId !== 'comparison.classifiers' ||
            e.runId !== jobId ||
            e.ownerGeneration !== token
          )
            throw Error('実行結果が一致しません');
          const result = e.artifacts.find((a) => a.type === 'legacy-result').data;
          worker.terminate();
          worker = null;
          generation++;
          c().busy = false;
          c().progress = null;
          state.analysis.busy = false;
          c().result = result;
          state.analyticsStudio.envelope = e;
          onCompleted(e);
          render();
        } catch {
          cancel();
          state.analysis.busy = false;
          c().error = '比較結果を確認できませんでした。再実行してください';
          render();
        }
      };
      worker.onerror = () => {
        if (current()) {
          cancel();
          state.analysis.busy = false;
          c().error = '比較処理を開始できませんでした。再読み込みして試してください';
          render();
        }
      };
      worker.postMessage({
        schemaVersion: 1,
        jobId,
        ownerGeneration: token,
        type: 'compare',
        payload: { ...input, ...(saved?.hash ? { expectedSnapshotHash: saved.hash } : {}) },
      });
    } catch (e) {
      cancel();
      state.analysis.busy = false;
      c().error = e.message || '比較を開始できませんでした';
    }
    render();
  }
  function change(input) {
    const field = input.dataset.comparisonField;
    if (input.dataset.comparisonThreshold || input.dataset.comparisonTie) {
      const id = input.dataset.comparisonThreshold || input.dataset.comparisonTie;
      if (!c().result || !Object.hasOwn(COMPARISON_MODELS, id)) return;
      // Replacing a focused invalid input can emit its change event again before removal.
      if (thresholdInputs.get(input) === input.value) return;
      thresholdInputs.set(input, input.value);
      try {
        const config = structuredClone(c().result.options.comparison),
          t = config.thresholds[id];
        const drafts = (c().thresholdDrafts ||= {});
        if (input.dataset.comparisonTie) t.tie = input.value;
        else drafts[id] = input.value;
        for (const [model, raw] of Object.entries(drafts))
          config.thresholds[model].value = raw.trim() === '' ? NaN : Number(raw);
        validateComparisonConfig(config);
        const unchanged = Object.entries(config.thresholds).every(([model, value]) => {
          const previous = c().result.options.comparison.thresholds[model];
          return Object.is(value.value, previous.value) && value.tie === previous.tie;
        });
        if (unchanged) {
          delete c().thresholdDrafts;
          return clearThresholdError();
        }
        const original = state.analyticsStudio.envelope,
          result = rescoreComparison(c().result, config),
          runId = 'rescore-' + crypto.randomUUID();
        const envelope = {
          ...original,
          runId,
          sourceRunId: original.runId,
          configuration: { ...original.configuration, comparison: config },
          effectiveParams: result.options,
          timings: { elapsedMs: 0 },
          artifacts: original.artifacts.map((a) =>
            a.type === 'dataset-snapshot'
              ? a
              : { ...a, data: result, provenance: { ...a.provenance, runId } },
          ),
        };
        validateEnvelope(envelope);
        c().result = result;
        c().config = config;
        delete c().thresholdDrafts;
        c().error = '';
        state.analyticsStudio.envelope = envelope;
      } catch (e) {
        c().error = e.message;
      }
      return render();
    }
    if (field === 'filter') {
      if (c().filter === input.value) return;
      c().filter = input.value;
      c().page = 0;
      return render();
    }
    if (!['models', 'evaluation', 'folds', 'holdout', 'timePlaylist'].includes(field)) return;
    if (field === 'models') {
      if (
        !Object.hasOwn(COMPARISON_MODELS, input.value) ||
        c().config.models.includes(input.value) === input.checked
      )
        return;
    } else if (
      Object.is(
        c().config[field],
        ['folds', 'holdout'].includes(field) ? Number(input.value) : input.value,
      )
    )
      return;
    reset();
    state.analysis.result = null;
    state.analyticsStudio.envelope = null;
    if (field === 'models') {
      if (!Object.hasOwn(COMPARISON_MODELS, input.value)) return;
      const chosen = new Set(c().config.models);
      input.checked ? chosen.add(input.value) : chosen.delete(input.value);
      c().config.models = [...chosen];
    } else
      c().config[field] = ['folds', 'holdout'].includes(field) ? Number(input.value) : input.value;
    render();
  }
  function handle(button) {
    const action = button.dataset.comparisonAction;
    if (action === 'cancel') {
      cancel();
      state.analysis.busy = false;
      return render();
    }
    if (action === 'page') {
      c().page = Math.max(0, Number(button.dataset.page) || 0);
      return render();
    }
    if (action === 'reset') {
      reset();
      c().config = comparisonConfig();
      state.analyticsStudio.envelope = null;
      return render();
    }
    if (action === 'csv' && c().result) {
      const url = URL.createObjectURL(
        new Blob(['\uFEFF' + comparisonCsv(c().result)], { type: 'text/csv;charset=utf-8' }),
      );
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nico-shelf-model-comparison.csv';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  return { execute, cancel, reset, change, handle };
}
