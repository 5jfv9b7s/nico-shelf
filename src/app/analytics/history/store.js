import { preferenceDefaults, validatePreferences, storageError } from './contracts.js';
export const HISTORY_DATABASE = 'nico-shelf-analytics-v1';
export const HISTORY_STORES = ['prefs', 'runs', 'results', 'snapshots', 'definitions'];
export const HISTORY_LIMITS = Object.freeze({ runs: 50, definitions: 50, bytes: 50 * 1024 * 1024 });
export function historyUsage(runs, definitions) {
  const data = new Map();
  for (const r of runs) if (r.snapshotHash) data.set(r.snapshotHash, r.snapshotBytes);
  return {
    runs: runs.length,
    definitions: definitions.length,
    snapshots: data.size,
    bytes:
      runs.reduce((s, r) => s + r.resultBytes, 0) +
      [...data.values()].reduce((a, b) => a + b, 0) +
      definitions.reduce((s, d) => s + d.bytes, 0),
  };
}
export function createHistoryStore(
  ownerId,
  {
    indexedDB = globalThis.indexedDB,
    stillOwner = () => true,
    now = () => Date.now(),
    limits = HISTORY_LIMITS,
  } = {},
) {
  let closed = false,
    dbPromise = null,
    connection = null;
  const active = new Set();
  const assert = () => {
    if (closed || !stillOwner())
      throw storageError('SESSION_CLOSED', 'アカウントが変わったため端末履歴の処理を中止しました');
  };
  function open() {
    assert();
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!indexedDB) {
        reject(
          storageError(
            'STORAGE_UNAVAILABLE',
            'この環境では端末保存を利用できません。分析とJSON書き出しは利用できます',
          ),
        );
        return;
      }
      let request,
        abandoned = false;
      try {
        request = indexedDB.open(HISTORY_DATABASE, 1);
      } catch {
        reject(
          storageError(
            'STORAGE_UNAVAILABLE',
            '端末保存が拒否されました。分析とJSON書き出しは利用できます',
          ),
        );
        return;
      }
      request.onupgradeneeded = () => {
        const db = request.result;
        for (const name of HISTORY_STORES)
          if (!db.objectStoreNames.contains(name)) {
            const s = db.createObjectStore(name, {
              keyPath:
                name === 'prefs'
                  ? 'ownerId'
                  : ['ownerId', name === 'runs' || name === 'results' ? 'id' : 'hash'],
            });
            if (name !== 'prefs') s.createIndex('ownerId', 'ownerId', { unique: false });
          }
      };
      request.onerror = () =>
        reject(
          storageError(
            'STORAGE_UNAVAILABLE',
            '端末保存を開けませんでした。ブラウザの設定を確認してください',
          ),
        );
      request.onblocked = () => {
        abandoned = true;
        reject(
          storageError(
            'STORAGE_BLOCKED',
            '別のタブが端末保存を使用中です。そのタブを閉じて再度開いてください',
          ),
        );
      };
      request.onsuccess = () => {
        if (closed || !stillOwner() || abandoned) {
          request.result.close();
          reject(storageError('SESSION_CLOSED', '端末保存の接続を中止しました'));
          return;
        }
        connection = request.result;
        connection.onversionchange = () => {
          closed = true;
          connection.close();
        };
        resolve(connection);
      };
    });
    return dbPromise;
  }
  async function transaction(stores, mode, fn) {
    const db = await open();
    assert();
    return new Promise((resolve, reject) => {
      let result, failure;
      const tx = db.transaction(stores, mode);
      active.add(tx);
      const fail = (e) => {
        failure = e;
        try {
          tx.abort();
        } catch {}
      };
      tx.oncomplete = () => {
        active.delete(tx);
        try {
          assert();
          resolve(result);
        } catch (e) {
          reject(e);
        }
      };
      tx.onabort = tx.onerror = () => {
        active.delete(tx);
        reject(
          failure ||
            storageError(
              tx.error?.name === 'QuotaExceededError' ? 'QUOTA' : 'STORAGE_FAILED',
              tx.error?.name === 'QuotaExceededError'
                ? '端末の空き容量が不足しています。分析結果はメモリに残っています'
                : '端末保存を完了できませんでした。分析結果はメモリに残っています',
            ),
        );
      };
      try {
        fn(tx, (v) => (result = v), fail);
      } catch (e) {
        fail(e);
      }
    });
  }
  function scan(tx, done, fail) {
    const requests = [
      tx.objectStore('prefs').get(ownerId),
      tx.objectStore('runs').index('ownerId').getAll(ownerId),
      tx.objectStore('definitions').index('ownerId').getAll(ownerId),
      tx.objectStore('snapshots').index('ownerId').getAllKeys(ownerId),
      tx.objectStore('results').index('ownerId').getAllKeys(ownerId),
    ];
    let n = 0;
    for (const req of requests)
      req.onsuccess = () => {
        if (++n === requests.length) {
          try {
            assert();
            const [pref, runs, definitions, snapshotKeys, resultKeys] = requests.map(
              (r) => r.result,
            );
            for (const r of runs)
              if (
                r.ownerId !== ownerId ||
                !Number.isSafeInteger(r.resultBytes) ||
                r.resultBytes < 0 ||
                !Number.isSafeInteger(r.snapshotBytes) ||
                r.snapshotBytes < 0 ||
                !r.counts ||
                !Number.isSafeInteger(r.counts.used) ||
                r.counts.used < 0 ||
                !Number.isFinite(r.createdAt)
              )
                throw storageError(
                  'CORRUPT_HISTORY',
                  '履歴の容量情報を確認できません。全削除またはJSONからの復元を検討してください',
                );
            if (
              definitions.some(
                (d) => d.ownerId !== ownerId || !Number.isSafeInteger(d.bytes) || d.bytes < 0,
              )
            )
              throw storageError('CORRUPT_HISTORY', '保存条件の容量情報を確認できません');
            done({
              prefs: pref ? validatePreferences(pref) : preferenceDefaults(),
              runs,
              definitions,
              snapshotKeys,
              resultKeys,
            });
          } catch (e) {
            fail(e);
          }
        }
      };
  }
  function gc(tx, s) {
    const snapshots = new Set(s.runs.map((r) => r.snapshotHash).filter(Boolean)),
      results = new Set(s.runs.map((r) => r.id)),
      defs = new Set(s.runs.map((r) => r.definitionHash));
    for (const key of s.snapshotKeys)
      if (!snapshots.has(key[1])) tx.objectStore('snapshots').delete(key);
    for (const key of s.resultKeys) if (!results.has(key[1])) tx.objectStore('results').delete(key);
    s.definitions = s.definitions.filter((d) => {
      if (d.pinned || defs.has(d.hash)) return true;
      tx.objectStore('definitions').delete([ownerId, d.hash]);
      return false;
    });
  }
  function prune(tx, s) {
    const cutoff = now() - s.prefs.retentionDays * 86400000;
    s.runs = s.runs.filter((r) => {
      if (r.createdAt >= cutoff) return true;
      tx.objectStore('runs').delete([ownerId, r.id]);
      return false;
    });
    gc(tx, s);
  }
  const mutate = (fn) =>
    transaction(HISTORY_STORES, 'readwrite', (tx, resolve, fail) =>
      scan(
        tx,
        (s) => {
          try {
            prune(tx, s);
            resolve(fn(tx, s));
          } catch (e) {
            fail(e);
          }
        },
        fail,
      ),
    );
  return {
    async list() {
      return mutate((tx, s) => ({
        prefs: s.prefs,
        items: s.runs.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)),
        definitions: s.definitions
          .filter((d) => d.pinned)
          .map((d) => ({
            ...d,
            runCount: s.runs.filter((r) => r.definitionHash === d.hash).length,
          })),
        usage: historyUsage(s.runs, s.definitions),
      }));
    },
    async preferences(p) {
      const prefs = validatePreferences(p);
      return mutate((tx, s) => {
        s.prefs = prefs;
        tx.objectStore('prefs').put({ ...prefs, ownerId });
        prune(tx, s);
        return prefs;
      });
    },
    async save(prepared, { pinned = false } = {}) {
      return mutate((tx, s) => {
        if (!s.prefs.enabled)
          throw storageError(
            'SAVE_DISABLED',
            '端末保存はオフです。保存・履歴画面で有効にしてください',
          );
        const p = prepared;
        if (
          p.run &&
          s.runs.some(
            (r) =>
              r.executionId === p.run.executionId &&
              p.run.origin === 'local' &&
              r.origin === 'local',
          )
        )
          return s.runs.find((r) => r.executionId === p.run.executionId && r.origin === 'local');
        const def = {
          ...p.definition,
          ownerId,
          pinned: pinned || s.definitions.some((d) => d.hash === p.definition.hash && d.pinned),
        };
        const defs = [...s.definitions.filter((d) => d.hash !== def.hash), def],
          run = p.run ? { ...p.run, ownerId } : null,
          runs = run ? [...s.runs, run] : s.runs;
        const usage = historyUsage(runs, defs);
        if (
          usage.runs > limits.runs ||
          defs.filter((d) => d.pinned).length > limits.definitions ||
          usage.bytes > limits.bytes
        )
          throw storageError('QUOTA', '端末履歴の上限に達しました。不要な履歴を削除してください');
        tx.objectStore('definitions').put(def);
        if (run) {
          tx.objectStore('runs').add(run);
          tx.objectStore('results').add({
            ownerId,
            id: run.id,
            envelope: p.envelope,
            appVersion: p.appVersion,
            exportedAt: p.exportedAt,
          });
          if (p.snapshot && !s.snapshotKeys.some((k) => k[1] === p.snapshot.hash))
            tx.objectStore('snapshots').add({ ...p.snapshot, ownerId });
        }
        return run || def;
      });
    },
    async read(id) {
      return transaction(HISTORY_STORES, 'readonly', (tx, resolve, fail) => {
        const req = tx.objectStore('runs').get([ownerId, id]);
        req.onsuccess = () => {
          const run = req.result;
          if (!run) {
            fail(storageError('NOT_FOUND', 'このアカウントの履歴が見つかりません'));
            return;
          }
          const ds = tx.objectStore('definitions').get([ownerId, run.definitionHash]),
            rs = tx.objectStore('results').get([ownerId, id]),
            ss = run.snapshotHash
              ? tx.objectStore('snapshots').get([ownerId, run.snapshotHash])
              : null,
            requests = [ds, rs, ...(ss ? [ss] : [])];
          let count = 0;
          for (const r of requests)
            r.onsuccess = () => {
              if (++count === requests.length) {
                if (!ds.result || !rs.result || (ss && !ss.result)) {
                  fail(storageError('MISSING_REFERENCE', '履歴が参照するデータが見つかりません'));
                  return;
                }
                resolve({
                  run,
                  configuration: ds.result.config,
                  envelope: rs.result.envelope,
                  appVersion: rs.result.appVersion,
                  exportedAt: rs.result.exportedAt,
                  ...(ss ? { snapshot: ss.result } : {}),
                });
              }
            };
        };
      });
    },
    async remove(id) {
      return mutate((tx, s) => {
        tx.objectStore('runs').delete([ownerId, id]);
        s.runs = s.runs.filter((r) => r.id !== id);
        gc(tx, s);
      });
    },
    async removeDefinition(hash) {
      return mutate((tx, s) => {
        if (s.runs.some((r) => r.definitionHash === hash))
          throw storageError(
            'IN_USE',
            'この条件は保存した結果から参照されています。先にその結果を削除してください',
          );
        tx.objectStore('definitions').delete([ownerId, hash]);
        s.definitions = s.definitions.filter((d) => d.hash !== hash);
      });
    },
    async clear() {
      return transaction(HISTORY_STORES, 'readwrite', (tx, resolve, fail) => {
        let count = 0;
        for (const name of HISTORY_STORES.filter((n) => n !== 'prefs')) {
          const request = tx.objectStore(name).index('ownerId').getAllKeys(ownerId);
          request.onsuccess = () => {
            try {
              assert();
              for (const key of request.result) tx.objectStore(name).delete(key);
              if (++count === 4) {
                tx.objectStore('prefs').put({ ...preferenceDefaults(), ownerId });
                resolve();
              }
            } catch (e) {
              fail(e);
            }
          };
        }
      });
    },
    close() {
      closed = true;
      for (const tx of active)
        try {
          tx.abort();
        } catch {}
      active.clear();
      connection?.close();
      connection = null;
    },
  };
}
