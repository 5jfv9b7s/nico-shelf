import { createHistoryStore } from './store.js';
import {
  createAnalysisPackage,
  validateAnalysisPackage,
  configurationRecord,
  validateJson,
  historyDefaults,
  APP_ANALYTICS_VERSION,
  PACKAGE_LIMIT,
} from './contracts.js';
import { methodMetadata } from '../methods/catalog.js';
export function createHistoryController({
  state,
  render,
  isCurrent,
  cancelAnalysis,
  runSaved,
  reuseLatest,
  getConfiguration,
  getEnvelope,
  confirm = (message) => globalThis.confirm(message),
  storeOptions = {},
  createImportWorker = () =>
    new Worker(new URL('../worker.js', import.meta.url), { type: 'module' }),
}) {
  const ownerId = state.user.id,
    h = () => state.analyticsStudio.history;
  let closed = false,
    store = null,
    validationWorker = null,
    pendingReject = null,
    validationGeneration = 0,
    taskTail = Promise.resolve();
  const current = () => !closed && isCurrent() && state.user?.id === ownerId;
  const assert = () => {
    if (!current()) throw Error('SESSION_CLOSED');
  };
  function redraw() {
    if (current() && state.view === 'analysis') render();
  }
  function storage() {
    assert();
    return (store ||= createHistoryStore(ownerId, { ...storeOptions, stillOwner: current }));
  }
  async function load() {
    assert();
    const data = await storage().list();
    assert();
    Object.assign(h(), data, { available: true });
  }
  function task(fn, quiet = false) {
    const work = taskTail.then(async () => {
      if (!current()) return;
      h().busy = true;
      h().error = '';
      if (!quiet) redraw();
      try {
        await fn();
        assert();
      } catch (e) {
        if (current()) {
          h().error =
            e?.message && e.message !== 'SESSION_CLOSED' ? e.message : '処理を中止しました';
          if (['STORAGE_UNAVAILABLE', 'STORAGE_BLOCKED'].includes(e.code)) h().available = false;
        }
      } finally {
        if (current()) {
          h().busy = false;
          h().loading = false;
          if (
            !quiet ||
            state.analyticsStudio.page === 'history' ||
            (h().prefs.enabled && h().error)
          )
            redraw();
        }
      }
    });
    taskTail = work.catch(() => {});
    return work;
  }
  function download(value, name) {
    assert();
    const text = typeof value === 'string' ? value : validateJson(value).json,
      url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function prepared(p, origin = 'local') {
    const valid = await validateAnalysisPackage(p),
      d = await configurationRecord(valid.configuration);
    assert();
    const id = 'saved-' + crypto.randomUUID();
    const snapshot = valid.snapshot,
      envelope = valid.envelope;
    return {
      definition: {
        ...d,
        name:
          d.config.definition?.name ||
          methodMetadata(
            d.config.pipeline
              ? 'pipeline'
              : d.config.comparison
                ? 'comparison'
                : d.config.options.method,
          ).label + 'の条件',
        createdAt: Date.now(),
        pinned: false,
      },
      envelope,
      snapshot,
      appVersion: valid.appVersion,
      exportedAt: valid.exportedAt,
      run: {
        id,
        executionId: envelope.runId,
        origin,
        name: d.config.definition?.name || methodMetadata(envelope.methodId).label,
        methodId: envelope.methodId,
        createdAt: Date.now(),
        definitionHash: d.hash,
        snapshotHash: snapshot?.hash || null,
        snapshotBytes: snapshot ? validateJson(snapshot).bytes : 0,
        resultBytes: validateJson({
          envelope,
          appVersion: valid.appVersion,
          exportedAt: valid.exportedAt,
        }).bytes,
        appVersion: valid.appVersion,
        status: envelope.status,
        counts: envelope.counts,
      },
    };
  }
  async function currentPackage(envelope = getEnvelope(), includeData = h().prefs.includeData) {
    if (!envelope) throw Error('新しい分析画面で結果を実行してから保存してください');
    return createAnalysisPackage(envelope, envelope.configuration || getConfiguration(), {
      includeData,
    });
  }
  async function savePackage(p, origin = 'local') {
    const data = await prepared(p, origin),
      saved = await storage().save(data);
    assert();
    h().savedExecution = origin === 'local' ? p.envelope.runId : h().savedExecution;
    h().notice = '端末に保存しました';
    await load();
    return saved;
  }
  async function read(id) {
    const bundle = await storage().read(id);
    assert();
    const p = await validateAnalysisPackage({
      format: 'nico-shelf-analysis',
      schemaVersion: 1,
      kind: 'analysis',
      appVersion: bundle.appVersion,
      exportedAt: bundle.exportedAt,
      configuration: bundle.configuration,
      envelope: bundle.envelope,
      ...(bundle.snapshot ? { snapshot: bundle.snapshot } : {}),
    });
    assert();
    return { ...bundle, package: p };
  }
  function cancelTransient() {
    validationGeneration++;
    validationWorker?.terminate();
    validationWorker = null;
    const reject = pendingReject;
    pendingReject = null;
    reject?.(Error('SESSION_CLOSED'));
  }
  async function validateFile(file) {
    if (!file || file.size > PACKAGE_LIMIT) throw Error('JSONファイルは32MB以内にしてください');
    const text = await file.text();
    assert();
    cancelTransient();
    const generation = validationGeneration,
      id = 'import-' + crypto.randomUUID();
    return new Promise((resolve, reject) => {
      pendingReject = reject;
      validationWorker = createImportWorker();
      const w = validationWorker;
      const finish = () => {
        w.terminate();
        if (validationWorker === w) validationWorker = null;
        pendingReject = null;
      };
      w.onmessage = ({ data }) => {
        if (
          !current() ||
          generation !== validationGeneration ||
          data?.jobId !== id ||
          data.ownerGeneration !== generation
        )
          return;
        if (data.type === 'package-result') {
          finish();
          resolve(data.payload);
        } else if (data.type === 'error') {
          finish();
          reject(Error(data.payload?.message || 'JSONを確認できませんでした'));
        }
      };
      w.onerror = () => {
        finish();
        reject(Error('JSONの確認処理を開始できませんでした'));
      };
      w.postMessage({
        schemaVersion: 1,
        type: 'validate-package',
        jobId: id,
        ownerGeneration: generation,
        payload: { text },
      });
    });
  }
  return {
    open() {
      h().loading = true;
      return task(() => load());
    },
    async completed(envelope) {
      if (!current()) return;
      await task(async () => {
        await load();
        if (h().prefs.enabled && h().prefs.autosave) {
          const p = await currentPackage(envelope);
          await savePackage(p);
        }
      }, true);
    },
    change(field, value) {
      return task(async () => {
        await load();
        const next = { ...h().prefs, [field]: value };
        await storage().preferences(next);
        await load();
        h().notice = '保存設定を更新しました';
      });
    },
    importFile(file) {
      return task(async () => {
        cancelAnalysis();
        h().imported = null;
        h().selected = null;
        const result = await validateFile(file);
        assert();
        h().imported = result;
        h().selected = null;
        h().notice = '読み込んだ内容はまだ端末へ保存していません';
      });
    },
    handle(button) {
      const action = button.dataset.historyAction,
        id = button.dataset.historyId,
        clickedEnvelope = ['save-current', 'export-current'].includes(action)
          ? getEnvelope()
          : null,
        clickedConfiguration = action === 'save-conditions' ? getConfiguration() : null;
      return task(async () => {
        if (action === 'refresh') {
          if (store) {
            store.close();
            store = null;
          }
          await load();
          return;
        }
        if (action === 'enable') {
          await load();
          await storage().preferences({ ...h().prefs, enabled: true });
          await load();
          h().notice = '端末保存を有効にしました。自動保存はチェックした場合だけ行います';
          return;
        }
        if (action === 'disable') {
          await load();
          await storage().preferences({ ...h().prefs, enabled: false, autosave: false });
          await load();
          h().notice = '保存を停止しました。既存の履歴は残っています';
          return;
        }
        if (action === 'save-current') {
          await load();
          if (!h().prefs.enabled) {
            state.analyticsStudio.page = 'history';
            h().notice = '説明を確認し、端末保存を有効にしてから保存してください';
            return;
          }
          await savePackage(await currentPackage(clickedEnvelope));
          return;
        }
        if (action === 'export-current') {
          download(await currentPackage(clickedEnvelope), 'nico-shelf-analysis.json');
          return;
        }
        if (action === 'save-conditions') {
          await load();
          const d = await configurationRecord(clickedConfiguration);
          await storage().save(
            {
              definition: {
                ...d,
                name:
                  d.config.definition?.name ||
                  methodMetadata(
                    d.config.pipeline
                      ? 'pipeline'
                      : d.config.comparison
                        ? 'comparison'
                        : d.config.options.method,
                  ).label + 'の条件',
                createdAt: Date.now(),
                pinned: true,
              },
            },
            { pinned: true },
          );
          await load();
          h().notice = '現在の条件を保存しました';
          return;
        }
        if (action === 'view') {
          h().selected = await read(id);
          h().imported = null;
          return;
        }
        if (action === 'close-result') {
          h().selected = null;
          h().imported = null;
          return;
        }
        if (action === 'delete') {
          await storage().remove(id);
          if (h().selected?.run.id === id) h().selected = null;
          await load();
          h().notice = '選んだ結果と、参照されなくなった入力を削除しました';
          return;
        }
        if (action === 'clear') {
          if (
            !confirm(
              'このアカウントの端末履歴・保存条件・入力データをすべて削除し、保存を停止しますか？',
            )
          )
            return;
          cancelTransient();
          await storage().clear();
          h().selected = null;
          h().imported = null;
          h().savedExecution = null;
          await load();
          h().notice = 'このアカウントの端末履歴を全削除し、保存を停止しました';
          return;
        }
        if (action === 'definition-delete') {
          await storage().removeDefinition(id);
          await load();
          return;
        }
        if (action === 'definition-use' || action === 'definition-export') {
          const d = h().definitions.find((d) => d.hash === id);
          if (!d) throw Error('保存条件が見つかりません');
          if (action === 'definition-use') reuseLatest(d.config);
          else download({ schemaVersion: 1, ...d.config }, 'nico-shelf-analysis-definition.json');
          return;
        }
        const p = h().imported?.package || h().selected?.package;
        if (action === 'import-discard') {
          h().imported = null;
          return;
        }
        if (action === 'import-save') {
          if (h().imported?.kind === 'definition') {
            const d = await configurationRecord(h().imported.configuration);
            await storage().save(
              {
                definition: {
                  ...d,
                  name: d.config.definition?.name || '読み込んだ条件',
                  createdAt: Date.now(),
                  pinned: true,
                },
              },
              { pinned: true },
            );
            await load();
            h().notice = '現在のアカウントの条件として保存しました';
            return;
          }
          if (!p) throw Error('読み込んだ分析がありません');
          await savePackage(p, 'import');
          h().imported = null;
          return;
        }
        if (action === 'latest') {
          const config = p?.configuration || h().imported?.configuration;
          if (!config) throw Error('条件がありません');
          reuseLatest(config);
          return;
        }
        if (action === 'export') {
          if (!p) throw Error('結果がありません');
          download(p, 'nico-shelf-analysis-package.json');
          return;
        }
        if (action === 'rerun') {
          if (!p?.snapshot)
            throw Error('入力データが含まれていないため同じデータでは再実行できません');
          if (p.appVersion !== APP_ANALYTICS_VERSION)
            throw Error(
              'アプリの版が異なるため同じ結果の再現を保証できません。最新データで条件を再利用してください',
            );
          cancelTransient();
          runSaved(p);
          return;
        }
      });
    },
    cancelTransient,
    close() {
      closed = true;
      cancelTransient();
      store?.close();
      store = null;
    },
  };
}
