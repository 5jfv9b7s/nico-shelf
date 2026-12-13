import { validateRecommendationBundle } from './recommendations.js';
export const RECOMMENDATION_DATABASE = 'nico-shelf-recommendations-v1';
export function createRecommendationStore(
  ownerId,
  { indexedDB = globalThis.indexedDB, stillOwner = () => true } = {},
) {
  let closed = false,
    connection = null,
    pending = null;
  const active = new Set();
  function assert() {
    if (closed || !stillOwner()) throw Error('アカウントが変わったため端末保存を中止しました');
  }
  function open() {
    assert();
    if (pending) return pending;
    pending = new Promise((resolve, reject) => {
      if (!indexedDB)
        return reject(Error('端末保存を利用できません。メモリ内の候補とJSON出力は利用できます'));
      const r = indexedDB.open(RECOMMENDATION_DATABASE, 1);
      let abandoned = false;
      r.onupgradeneeded = () => r.result.createObjectStore('owners');
      r.onerror = () => reject(Error('端末保存を開けませんでした'));
      r.onblocked = () => {
        abandoned = true;
        reject(Error('他のタブを閉じてから端末保存を開いてください'));
      };
      r.onsuccess = () => {
        if (closed || !stillOwner() || abandoned) {
          r.result.close();
          reject(Error('端末保存を中止しました'));
          return;
        }
        connection = r.result;
        connection.onversionchange = () => {
          closed = true;
          connection.close();
        };
        resolve(connection);
      };
    });
    return pending;
  }
  async function request(mode, operation) {
    const db = await open();
    assert();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('owners', mode);
      active.add(tx);
      let result;
      try {
        const r = operation(tx.objectStore('owners'));
        r.onsuccess = () => {
          result = r.result;
        };
      } catch (e) {
        tx.abort();
        reject(e);
      }
      tx.oncomplete = () => {
        active.delete(tx);
        try {
          assert();
          resolve(result);
        } catch (e) {
          reject(e);
        }
      };
      tx.onerror = tx.onabort = () => {
        active.delete(tx);
        reject(Error('端末保存が完了しませんでした。現在の候補はメモリに残っています'));
      };
    });
  }
  return {
    async load() {
      const p = await request('readonly', (s) => s.get(ownerId));
      return p ? validateRecommendationBundle(p) : null;
    },
    async save(value) {
      const p = validateRecommendationBundle(value);
      await request('readwrite', (s) => s.put(p, ownerId));
    },
    async remove() {
      await request('readwrite', (s) => s.delete(ownerId));
    },
    close() {
      closed = true;
      for (const t of active)
        try {
          t.abort();
        } catch {}
      active.clear();
      connection?.close();
    },
  };
}
