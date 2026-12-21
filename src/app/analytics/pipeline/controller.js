import { NEW_METHODS } from '../discovery/config.js';
import { explorationIds, explorationCsvRecords } from '../exploration/contracts.js';
import {
  pipelineDefinition,
  pipelineDefaults,
  nodeParameters,
  validatePipelineDefinition,
  PIPELINE_KINDS,
  PIPELINE_LIMITS,
} from './config.js';
import { validateEnvelope } from '../core/contracts.js';
import { csvCell } from '../../csv-export.js';
export function createPipelineController({
  state,
  root,
  render,
  createWorker,
  getInput,
  onCompleted,
}) {
  let worker = null,
    timer = null,
    scheduled = null,
    generation = 0,
    sessionOwner = null,
    reserved = 0,
    attempts = 0;
  const p = () => state.analyticsStudio.pipeline;
  function stop() {
    state.analysis.busy = false;
    generation++;
    clearTimeout(timer);
    clearTimeout(scheduled);
    timer = scheduled = null;
    worker?.terminate();
    worker = null;
    if (p()) {
      p().busy = false;
      p().currentNode = null;
      if (p().state === 'running') p().state = p().checkpoint ? 'paused' : 'idle';
    }
  }
  function invalidate() {
    stop();
    if (p()) {
      if (p().checkpoint) {
        p().stale = true;
        p().state = 'stale';
        p().notice =
          '入力・定義またはライブラリが変わりました。保存した古い成果物は再開に使わず、新しく実行してください';
      }
      p().envelope = null;
    }
  }
  function run({ step = false, fresh = false } = {}) {
    stop();
    const owner = state.user?.id;
    if (!owner) return;
    if (owner !== sessionOwner) {
      sessionOwner = owner;
      reserved = attempts = 0;
    }
    let input;
    try {
      input = getInput();
      validatePipelineDefinition(input.configuration.pipeline);
    } catch (e) {
      p().error = e.message;
      return render();
    }
    if (fresh) {
      p().checkpoint = null;
      p().envelope = null;
      p().stale = false;
    }
    if (p().stale) {
      p().error = '条件が変わっています。「新しく実行」で全ステップを計算してください';
      return render();
    }
    const token = generation,
      library = state.library,
      current = () => token === generation && state.user?.id === owner && state.library === library;
    p().error = '';
    p().busy = true;
    p().state = 'running';
    p().envelope = null;
    p().notice = '';
    state.analysis.busy = true;
    state.analyticsStudio.envelope = null;
    const next = () => {
      if (!current()) return;
      const cp = p().checkpoint,
        definition = validatePipelineDefinition(input.configuration.pipeline),
        done = new Set(cp?.completed.map((a) => a.nodeId) || []),
        node = definition.nodes.find((n) => !done.has(n.id));
      const reservation = node
        ? {
            mca: 60000000,
            dbscan: 150000000,
            profile: 10000000,
            rediscover: 10000000,
            timeline: 10000000,
            supporters: 10000000,
            ca: 10000000,
            network: 10000000,
            neighbors: 10000000,
            outliers: 30000000,
            extract: 1000000,
            source: 1000000,
            pca: 10000000,
            kmeans: 30000000,
            em: 75000000,
            regression: 10000000,
            rules: 10000000,
            evaluate: 300000000,
            select: 1000000,
          }[node.kind]
        : 0;
      if (attempts >= PIPELINE_LIMITS.attempts || reserved + reservation > PIPELINE_LIMITS.work) {
        stop();
        state.analysis.busy = false;
        p().state = cp ? 'paused' : 'failed';
        p().error =
          'このタブの計算枠の上限です。完了済みチェックポイントを書き出せます。再読み込みした新しいセッションで再開してください';
        return render();
      }
      attempts++;
      reserved += reservation;
      const jobId = 'pipe-' + crypto.randomUUID();
      p().currentNode = node?.id || null;
      try {
        worker = createWorker();
        timer = setTimeout(() => {
          if (!current()) return;
          stop();
          state.analysis.busy = false;
          p().state = p().checkpoint ? 'paused' : 'failed';
          p().error =
            'ステップの時間上限（60秒）です。実行途中の成果物は採用せず、完了済みだけを残しました';
          render();
        }, PIPELINE_LIMITS.unitMs);
        worker.onmessage = ({ data }) => {
          if (
            !current() ||
            data?.schemaVersion !== 1 ||
            data.jobId !== jobId ||
            data.ownerGeneration !== token
          )
            return;
          if (data.type === 'error') {
            stop();
            state.analysis.busy = false;
            p().state = p().checkpoint ? 'paused' : 'failed';
            p().error = data.payload?.message || 'ステップを完了できませんでした';
            return render();
          }
          if (data.type !== 'pipeline-unit-result') return;
          const value = data.payload;
          if (!value?.checkpoint || value.checkpoint.format !== 'nico-shelf-pipeline-checkpoint') {
            stop();
            state.analysis.busy = false;
            p().error = 'チェックポイントの応答を確認できませんでした';
            return render();
          }
          clearTimeout(timer);
          worker.terminate();
          worker = null;
          p().checkpoint = value.checkpoint;
          p().selected = node?.id || p().selected;
          if (value.envelope) {
            try {
              const envelope = validateEnvelope(value.envelope);
              if (
                envelope.runId !== jobId ||
                envelope.ownerGeneration !== token ||
                envelope.methodId !== 'pipeline.dag'
              )
                throw Error('実行識別情報が違います');
              p().envelope = envelope;
              state.analyticsStudio.envelope = envelope;
              p().state = envelope.status;
              p().busy = false;
              p().currentNode = null;
              state.analysis.busy = false;
              generation++;
              onCompleted(envelope);
              return render();
            } catch {
              stop();
              state.analysis.busy = false;
              p().error = 'パイプライン結果を確認できませんでした';
              return render();
            }
          }
          if (step) {
            p().busy = false;
            p().state = 'paused';
            p().currentNode = null;
            state.analysis.busy = false;
            generation++;
            render();
            return;
          }
          render();
          scheduled = setTimeout(next, 0);
        };
        worker.onerror = () => {
          if (current()) {
            stop();
            state.analysis.busy = false;
            p().error = 'パイプライン用の処理を開始できませんでした';
            p().state = p().checkpoint ? 'paused' : 'failed';
            render();
          }
        };
        worker.postMessage({
          schemaVersion: 1,
          type: 'pipeline-unit',
          jobId,
          ownerGeneration: token,
          payload: { ...input, checkpoint: cp || undefined },
        });
      } catch {
        stop();
        state.analysis.busy = false;
        p().error = 'この環境でパイプラインを開始できませんでした';
        render();
      }
    };
    next();
    render();
  }
  function download(value, name, type = 'application/json;charset=utf-8') {
    const text = typeof value === 'string' ? value : JSON.stringify(value);
    if (new TextEncoder().encode(text).length > 32 * 1024 * 1024) {
      p().error = '書き出し上限は32MBです';
      return render();
    }
    const url = URL.createObjectURL(new Blob([text], { type })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function template(name) {
    const definition = pipelineDefinition();
    const add = (kind, parent = 'source', params = {}) => {
      const id = 'step-' + definition.nodes.length;
      definition.nodes.push({ id, kind, parent, params: { ...nodeParameters(kind), ...params } });
      return id;
    };
    if (['ca', 'network', 'neighbors', 'outliers', ...NEW_METHODS.map((m) => m.id)].includes(name))
      add(name);
    if (name === 'pca') add('kmeans', add('pca'));
    if (name === 'em') add('rules', add('em'));
    if (name === 'em-compare') {
      const parent = add('pca');
      for (const k of [2, 3, 4]) add('em', parent, { k });
    }
    if (name === 'regression')
      add('select', add('regression'), { strategy: 'rank', metric: 'signed' });
    if (name === 'validation') {
      definition.mode = 'validation';
      add('select', add('evaluate', 'source', { pcaComponents: 2 }), { strategy: 'rank' });
    }
    return definition;
  }
  function handle(button) {
    const action = button.dataset.pipelineAction;
    if (action === 'drilldown' || action === 'extract') {
      const a = p().checkpoint?.completed.find((a) => a.nodeId === p().selected);
      if (!a || p().stale || p().busy || a.status === 'failed') return;
      const mode = button.dataset.exploreMode,
        index = Number(button.dataset.exploreIndex || 0);
      try {
        const ids = explorationIds(a.kind, a.data, mode, index, 3000);
        if (action === 'drilldown') p().inspection = { nodeId: a.nodeId, mode, index, ids };
        else {
          if (p().definition.nodes.length >= 12) throw Error('ステップ数は最大12です');
          const parent = a.nodeId;
          invalidate();
          p().definition.nodes.push({
            id: 'step-' + crypto.randomUUID().slice(0, 8),
            kind: 'extract',
            parent,
            params: { mode, index, limit: 20 },
          });
          p().inspection = null;
        }
      } catch (e) {
        p().error = e.message;
      }
      return render();
    }
    if (action === 'pause') {
      stop();
      state.analysis.busy = false;
      p().notice = '完了したステップだけを残しました。実行途中のステップは再開時に計算し直します';
      return render();
    }
    if (action === 'checkpoint' && p().checkpoint)
      return download(p().checkpoint, 'nico-shelf-pipeline-checkpoint.json');
    if (action === 'definition')
      return download(
        { schemaVersion: 1, ...getInput().configuration },
        'nico-shelf-pipeline-definition.json',
      );
    if (action === 'csv') {
      const a = p().checkpoint?.completed.find((a) => a.nodeId === p().selected);
      if (!a) return;
      const titles = new Map(
        p()
          .checkpoint.snapshot.rows.filter((r) => r?.id)
          .map((r) => [r.id, r.title || r.id]),
      );
      const data = a.data,
        records =
          explorationCsvRecords(a.kind, data) ||
          data.records ||
          data.ids.map((id, i) => ({
            id,
            ...Object.fromEntries((data.keys || []).map((k, j) => [k, data.values?.[i]?.[j]])),
          })),
        columns = [...new Set(records.flatMap((r) => Object.keys(r)))];
      const csv = [
        ['ステップ', a.nodeId],
        ['入力ハッシュ', a.sourceHash],
        ['定義ハッシュ', a.definitionHash],
        ['説明', data.summary],
        ['title', ...columns],
        ...records.map((r) => [
          titles.get(r.id) || r.id,
          ...columns.map((k) => (typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k])),
        ]),
      ]
        .map((row) => row.map(csvCell).join(','))
        .join('\r\n');
      return download('\uFEFF' + csv, 'nico-shelf-pipeline-step.csv', 'text/csv;charset=utf-8');
    }
    if (action === 'select') {
      if (!p().definition.nodes.some((n) => n.id === button.dataset.node)) return;
      p().selected = button.dataset.node;
      p().inspection = null;
      render();
      root.querySelector?.('#pipeline-inspector-heading')?.focus?.({ preventScroll: true });
      return;
    }
    invalidate();
    state.analyticsStudio.envelope = null;
    if (action === 'template') {
      p().definition = template(button.dataset.template);
      p().selected = p().definition.nodes[1]?.id || 'source';
      p().checkpoint = null;
      p().envelope = null;
      p().stale = false;
      p().state = 'idle';
      p().error = '';
      p().inspection = null;
      state.analyticsStudio.page = 'pipeline';
      state.analyticsStudio.enabled = true;
      p().inputOverride = null;
    }
    if (action === 'latest') {
      p().checkpoint = null;
      p().inputOverride = null;
      p().stale = false;
      p().state = 'idle';
      p().notice = '次の新しい実行は現在のライブラリを使用します';
    }
    if (action === 'add') {
      const parent = button.dataset.parent,
        kind = button.dataset.kind;
      if (p().definition.nodes.length >= 12) {
        p().error = 'ステップ数は最大12です';
        return render();
      }
      if (!Object.hasOwn(PIPELINE_KINDS, kind) || kind === 'source') return;
      const id = 'step-' + crypto.randomUUID().slice(0, 8);
      const params = nodeParameters(kind);
      if (kind === 'extract')
        params.mode =
          {
            ca: 'row',
            network: 'edge',
            neighbors: 'rank',
            outliers: 'rank',
            mca: 'category',
            dbscan: 'group',
            profile: 'category',
            rediscover: 'rank',
            timeline: 'window',
            supporters: 'rank',
          }[p().definition.nodes.find((n) => n.id === parent)?.kind] || 'rank';
      p().definition.nodes.push({ id, kind, parent, params });
      p().selected = id;
    }
    if (action === 'delete') {
      const ids = new Set([button.dataset.node]);
      let previous = -1;
      while (ids.size !== previous) {
        previous = ids.size;
        for (const n of p().definition.nodes) if (ids.has(n.parent)) ids.add(n.id);
      }
      p().definition.nodes = p().definition.nodes.filter(
        (n) => n.id === 'source' || !ids.has(n.id),
      );
      p().selected = 'source';
    }
    render();
  }
  function change(input) {
    // Replacing the focused input may fire its native change event again.
    // Ignore identical values before invalidating or rendering to avoid DOM reentry.
    if (input.dataset.pipelineGlobal) {
      const key = input.dataset.pipelineGlobal;
      const value = key === 'seed' ? Number(input.value) : input.value;
      if (Object.is(p().definition[key], value)) return;
    }
    if (input.dataset.pipelineNode) {
      const node = p().definition.nodes.find((n) => n.id === input.dataset.pipelineNode);
      if (!node) return;
      const key = input.dataset.pipelineParam;
      const value =
        key !== 'parent' && typeof nodeParameters(node.kind)[key] === 'number'
          ? input.value.trim() === ''
            ? NaN
            : Number(input.value)
          : input.value;
      if (Object.is(key === 'parent' ? node.parent : node.params[key], value)) return;
    }
    invalidate();
    p().error = '';
    state.analyticsStudio.envelope = null;
    if (input.dataset.pipelineGlobal) {
      const key = input.dataset.pipelineGlobal;
      if (['mode', 'seed'].includes(key))
        p().definition[key] = key === 'seed' ? Number(input.value) : input.value;
    }
    if (input.dataset.pipelineNode) {
      const n = p().definition.nodes.find((n) => n.id === input.dataset.pipelineNode);
      if (!n) return;
      const key = input.dataset.pipelineParam;
      if (key === 'parent') n.parent = input.value;
      else if (Object.hasOwn(nodeParameters(n.kind), key))
        n.params[key] =
          typeof nodeParameters(n.kind)[key] === 'number'
            ? input.value.trim() === ''
              ? NaN
              : Number(input.value)
            : input.value;
    }
    render();
  }
  async function importFile(file) {
    stop();
    if (!file || file.size > 32 * 1024 * 1024) {
      p().error = 'チェックポイントJSONは32MB以内です';
      return render();
    }
    const token = generation,
      owner = state.user?.id,
      library = state.library,
      current = () => token === generation && owner === state.user?.id && library === state.library;
    p().checkpoint = null;
    p().inputOverride = null;
    p().envelope = null;
    p().stale = false;
    state.analyticsStudio.envelope = null;
    p().busy = true;
    p().error = '';
    p().state = 'loading';
    render();
    try {
      const text = await file.text();
      if (!current()) return;
      const jobId = 'pipe-import-' + crypto.randomUUID();
      worker = createWorker();
      worker.onmessage = ({ data }) => {
        if (
          !current() ||
          data?.schemaVersion !== 1 ||
          data.jobId !== jobId ||
          data.ownerGeneration !== token
        )
          return;
        if (data.type === 'error') {
          stop();
          p().state = 'idle';
          p().error = data.payload?.message || 'JSONを確認できませんでした';
          return render();
        }
        if (data.type === 'pipeline-definition') {
          const cfg = data.payload;
          worker.terminate();
          worker = null;
          generation++;
          Object.assign(state.analysis, cfg.options);
          state.analyticsStudio.dataset = structuredClone(cfg.definition);
          p().definition = structuredClone(cfg.pipeline);
          p().selected = p().definition.nodes[1]?.id || 'source';
          p().state = 'idle';
          p().busy = false;
          p().checkpoint = null;
          p().inputOverride = null;
          p().notice =
            '定義を読み込みました。再開用の入力・成果物は含まれないため、次は現在のライブラリで新しく計算します';
          return render();
        }
        if (data.type !== 'pipeline-checkpoint') return;
        const cp = data.payload;
        worker.terminate();
        worker = null;
        generation++;
        Object.assign(state.analysis, cp.configuration.options);
        state.analyticsStudio.dataset = structuredClone(cp.configuration.definition);
        p().definition = structuredClone(cp.configuration.pipeline);
        p().selected = cp.completed.at(-1)?.nodeId || 'source';
        p().checkpoint = cp;
        p().inputOverride = cp.snapshot;
        p().state = 'paused';
        p().busy = false;
        p().stale = false;
        p().envelope = null;
        p().notice =
          '現在のアカウントで未保存のチェックポイントとして読み込みました。入力・定義・版・成果物ハッシュを検査済みです';
        state.analyticsStudio.envelope = null;
        render();
      };
      worker.onerror = () => {
        if (current()) {
          stop();
          p().error = 'JSONの検証を開始できませんでした';
          render();
        }
      };
      worker.postMessage({
        schemaVersion: 1,
        type: 'pipeline-import',
        jobId,
        ownerGeneration: token,
        payload: { text },
      });
    } catch (e) {
      if (current()) {
        stop();
        p().error = e.message || 'ファイルを読み込めませんでした';
        render();
      }
    }
  }
  function handoff(envelope) {
    const snapshot = envelope?.artifacts.find((a) => a.type === 'dataset-snapshot')?.data;
    if (!snapshot) {
      p().error = '実行した入力がある新しい分析から引き継いでください';
      return render();
    }
    const method = envelope.legacyMethodId;
    Object.assign(state.analysis, envelope.configuration.options);
    state.analyticsStudio.dataset = structuredClone(envelope.configuration.definition);
    p().definition = template(
      method === 'clusters'
        ? 'em'
        : ['regression', 'multiple'].includes(method)
          ? 'regression'
          : ['tree', 'forest', 'logistic', 'svm', 'comparison'].includes(method)
            ? 'validation'
            : 'pca',
    );
    p().checkpoint = null;
    p().envelope = null;
    p().inputOverride = snapshot;
    p().state = 'idle';
    p().stale = false;
    p().notice =
      '実行済みの入力を固定しました。既存グラフから変換器を推測せず、パイプラインとして再計算します';
    state.analyticsStudio.page = 'pipeline';
    state.analyticsStudio.enabled = true;
    render();
  }
  return { run, stop, invalidate, handle, change, importFile, handoff };
}
