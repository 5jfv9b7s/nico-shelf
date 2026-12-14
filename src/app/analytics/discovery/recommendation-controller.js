import {
  recommendationDefaults,
  recommendationBundle,
  validateRecommendationConfig,
  validateRecommendationBundle,
  validateFeedback,
  recommendationCsv,
  CANDIDATE_BYTES,
} from './recommendations.js';
import { createRecommendationStore } from './recommendation-store.js';
export function createRecommendationController({
  root,
  state,
  render: renderParent,
  getLibrary,
  createWorker = () =>
    new Worker(new URL('./recommendation-worker.js', import.meta.url), { type: 'module' }),
  storeOptions = {},
}) {
  const owner = state.user?.id,
    s = () => state.analyticsStudio.recommendation;
  let generation = 0,
    worker = null,
    timer = null,
    opened = false,
    closed = false,
    attempts = 0,
    revision = 0;
  const current = () => !closed && state.user?.id === owner;
  const store = createRecommendationStore(owner, { ...storeOptions, stillOwner: current });
  function captureUi() {
    if (!current() || state.analyticsStudio.page !== 'recommendation') return;
    s().sections ||= {};
    for (const el of root.querySelectorAll?.('[data-rec-section]') || [])
      s().sections[el.dataset.recSection] = el.open;
    const text = root.querySelector('[data-rec-text]'),
      source = root.querySelector('[data-rec-source]');
    if (text) s().draftText = text.value;
    if (source) s().draftSource = source.value;
  }
  function render(capture = true) {
    if (capture) captureUi();
    renderParent();
  }
  function toggle(el) {
    if (current() && root.contains?.(el) !== false) {
      s().sections ||= {};
      s().sections[el.dataset.recSection] = el.open;
    }
  }
  function cancel() {
    captureUi();
    generation++;
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    if (current()) s().busy = false;
  }
  function invalidate() {
    cancel();
    if (current()) s().stale = !!s().result;
  }
  function changed() {
    revision++;
    invalidate();
    s().dirty = true;
    s().error = '';
  }
  const download = (content, name, type) => {
    const url = URL.createObjectURL(new Blob([content], { type })),
      a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  };
  async function open() {
    if (opened) return;
    opened = true;
    const rev = revision;
    try {
      const p = await store.load();
      if (!current() || rev !== revision) return;
      if (p) {
        Object.assign(s(), {
          pool: p.pool,
          config: p.config,
          feedback: p.feedback,
          stored: true,
          dirty: false,
          notice: 'このアカウントで保存した候補・記録を端末から読み込みました。',
        });
        render();
      }
    } catch (e) {
      if (current() && rev === revision) {
        s().notice = e.message;
        render();
      }
    }
  }
  function launch(type, payload) {
    cancel();
    if (++attempts > 60) {
      s().error =
        'このセッションの実行回数上限です。条件と候補数を確認し、必要なら再読み込みしてください';
      return render();
    }
    const token = generation,
      library = state.library,
      jobId = crypto.randomUUID();
    const valid = () => current() && token === generation && library === state.library;
    s().busy = true;
    s().error = '';
    try {
      worker = createWorker();
      worker.onmessage = ({ data }) => {
        if (
          !valid() ||
          data?.schemaVersion !== 1 ||
          data.generation !== token ||
          data.jobId !== jobId
        )
          return;
        if (data.type === 'error') {
          cancel();
          s().error = data.payload?.message || '候補を処理できませんでした';
          return render();
        }
        if (data.type !== 'result') return;
        const p = data.payload;
        try {
          if (type === 'import') {
            const b = validateRecommendationBundle({
              format: 'nico-shelf-recommendations',
              schemaVersion: 1,
              pool: p.pool,
              feedback: p.feedback,
              config: p.config,
            });
            cancel();
            revision++;
            Object.assign(s(), b, {
              result: null,
              stale: false,
              page: 0,
              resultPage: 0,
              dirty: true,
              notice: '候補を読み込みました。ライブラリへの登録は行っていません。',
            });
          } else {
            if (
              p?.schemaVersion !== 1 ||
              p.methodVersion !== 1 ||
              !Array.isArray(p.records) ||
              p.records.length > 100 ||
              !/^sha256:[a-f0-9]{64}$/.test(p.inputHash || '')
            )
              throw Error('結果の形式を確認できませんでした');
            cancel();
            s().result = p;
            s().stale = false;
            s().page = 0;
            s().resultPage = 0;
          }
          render();
        } catch (e) {
          cancel();
          s().error = e.message;
          render();
        }
      };
      worker.onerror = () => {
        if (valid()) {
          cancel();
          s().error = '候補の処理を開始できませんでした';
          render();
        }
      };
      worker.postMessage({ schemaVersion: 1, generation: token, jobId, type, payload });
      timer = setTimeout(() => {
        if (valid()) {
          cancel();
          s().error = '60秒で処理を中止しました。候補・表示件数を減らしてください';
          render();
        }
      }, 60000);
    } catch (e) {
      cancel();
      s().error = e.message || '候補を処理できませんでした';
    }
    render();
  }
  async function importFile(file) {
    const rev = revision,
      epoch = generation;
    if (file.size > CANDIDATE_BYTES) {
      s().error = '候補ファイルは4MB以内にしてください';
      render();
      return;
    }
    try {
      const text = await file.text();
      if (current() && rev === revision && epoch === generation)
        launch('import', { text, source: '利用者が選択したファイル' });
    } catch {
      if (current()) {
        s().error = 'ファイルを読み込めませんでした';
        render();
      }
    }
  }
  async function handle(button) {
    const action = button.dataset.recAction;
    if (action === 'cancel') {
      cancel();
      s().notice = '処理を中止しました';
      return render();
    }
    if (action === 'run') {
      try {
        const config = validateRecommendationConfig(s().config);
        if (!s().pool) throw Error('先に候補ファイルを読み込んでください');
        launch('rank', { library: getLibrary(), pool: s().pool, config, feedback: s().feedback });
      } catch (e) {
        s().error = e.message;
        render();
      }
      return;
    }
    if (action === 'import')
      return launch('import', {
        text: root.querySelector('[data-rec-text]').value,
        source: root.querySelector('[data-rec-source]').value,
      });
    if (action === 'sample')
      return download(
        JSON.stringify(
          {
            format: 'nico-shelf-candidates',
            schemaVersion: 1,
            source: '利用者が確認した候補（例）',
            records: [
              {
                id: 'sm9',
                title: '入力例：実際に確認した候補へ置き換えてください',
                status: 'unknown',
                voices: ['初音ミク'],
                tags: ['ボカロック'],
                producers: [],
                uploader: null,
              },
            ],
          },
          null,
          2,
        ),
        'nico-shelf-candidates-example.json',
        'application/json',
      );
    if (action === 'export') {
      try {
        download(
          JSON.stringify(recommendationBundle(s()), null, 2),
          'nico-shelf-candidates-feedback.json',
          'application/json',
        );
      } catch (e) {
        s().error = e.message;
        render();
      }
      return;
    }
    if (action === 'csv' && s().result && !s().stale)
      return download(
        recommendationCsv(s().result),
        'nico-shelf-recommendations.csv',
        'text/csv;charset=utf-8',
      );
    if (action === 'resultPrevious' || action === 'resultNext') {
      s().resultPage = Math.max(
        0,
        Math.min(
          Math.max(0, Math.ceil((s().result?.records.length || 0) / 10) - 1),
          (s().resultPage || 0) + (action === 'resultNext' ? 1 : -1),
        ),
      );
      render();
      root.querySelector('[data-rec-results]')?.scrollIntoView({ block: 'start' });
      return;
    }
    if (action === 'previous' || action === 'next') {
      s().page = Math.max(
        0,
        Math.min(
          Math.ceil((s().pool?.records.length || 0) / 20) - 1,
          s().page + (action === 'next' ? 1 : -1),
        ),
      );
      render();
      root.querySelector('[data-rec-list]')?.scrollIntoView({ block: 'start' });
      return;
    }
    if (['save', 'forget'].includes(action)) {
      const rev = revision;
      s().busy = true;
      render();
      try {
        if (action === 'save') await store.save(recommendationBundle(s()));
        else await store.remove();
        if (!current()) return;
        s().stored = action === 'save';
        s().dirty = rev !== revision;
        s().notice =
          action === 'save'
            ? '現在の候補・記録・条件をこの端末に保存しました。以後の変更は「現在の内容を端末に保存」で更新します。'
            : 'このアカウントの候補・記録の端末保存を削除しました。現在の表示はメモリだけです。';
      } catch (e) {
        if (current()) s().error = e.message;
      } finally {
        if (current()) {
          s().busy = false;
          render();
        }
      }
      return;
    }
    if (action === 'clear') {
      changed();
      const stored = s().stored;
      Object.assign(s(), recommendationDefaults(), {
        stored,
        dirty: true,
        notice: 'メモリ内の候補・記録を消しました。保存済みデータは「端末保存を削除」で消せます。',
      });
      render(false);
    }
  }
  function change(input) {
    if (input.dataset.recFeedback) {
      if (
        (s().feedback.find((r) => r.id === input.dataset.recFeedback)?.value || '') === input.value
      )
        return;
      try {
        const id = input.dataset.recFeedback,
          feedback = s().feedback.filter((r) => r.id !== id);
        if (input.value)
          feedback.push({ id, value: input.value, updatedAt: new Date().toISOString() });
        s().feedback = validateFeedback(feedback);
        changed();
        render();
        root.querySelector('[data-rec-feedback="' + id + '"]')?.focus({ preventScroll: true });
      } catch (e) {
        s().error = e.message;
        render();
      }
      return;
    }
    const k = input.dataset.recConfig;
    if (!k) return;
    if (k === 'fields') {
      if (s().config.fields.includes(input.value) === input.checked) return;
      const fields = new Set(s().config.fields);
      input.checked ? fields.add(input.value) : fields.delete(input.value);
      s().config.fields = [...fields];
    } else if (k === 'useLikes') {
      if (s().config[k] === input.checked) return;
      s().config[k] = input.checked;
    } else if (['diversity', 'limit'].includes(k)) {
      const next = input.value.trim() === '' ? NaN : Number(input.value);
      if (Object.is(s().config[k], next)) return;
      s().config[k] = next;
    } else if (k === 'playlistId') {
      if (s().config[k] === input.value) return;
      s().config[k] = input.value;
    } else return;
    changed();
    render();
    root
      .querySelector(
        '[data-rec-config="' + k + '"]' + (k === 'fields' ? '[value="' + input.value + '"]' : ''),
      )
      ?.focus({ preventScroll: true });
  }
  return {
    open,
    handle,
    change,
    captureUi,
    toggle,
    importFile,
    cancel,
    invalidate,
    close() {
      cancel();
      closed = true;
      store.close();
    },
  };
}
