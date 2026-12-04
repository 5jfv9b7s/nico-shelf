import { validateEnvelope } from '../core/contracts.js';
import { unwrapStudioResult } from '../compat/v027.js';

/** One active worker per client. terminate remains the cancellation primitive. */
export function bindAnalysisJob(
  worker,
  {
    id,
    jobId,
    studio,
    rows,
    options,
    datasetDefinition,
    captureSnapshot = false,
    expectedSnapshotHash,
    purpose = 'analysis',
    onResult,
    onError,
    onProgress = () => {},
  },
) {
  let active = true,
    state = 'running';
  const finish = (next) => {
    active = false;
    state = next;
  };
  worker.onmessage = ({ data }) => {
    if (!active) return;
    if (!studio) {
      if (data?.id !== id) return;
      finish(data.error ? 'failed' : 'succeeded');
      data.error ? onError(data.error) : onResult(data.result, null);
      return;
    }
    if (data?.schemaVersion !== 1 || data.jobId !== jobId || data.ownerGeneration !== id) return;
    if (data.type === 'progress') {
      onProgress(data.payload);
      return;
    }
    if (data.type === 'error') {
      finish('failed');
      return onError(data.payload?.message || '分析を完了できませんでした');
    }
    if (purpose === 'preview' && data.type === 'preview-result') {
      const p = data.payload;
      if (
        !p ||
        p.schemaVersion !== 1 ||
        !Array.isArray(p.records) ||
        !Array.isArray(p.audit) ||
        !Array.isArray(p.columns) ||
        !/^sha256:[a-f0-9]{64}$/.test(p.hash || '')
      ) {
        finish('failed');
        return onError('プレビューの形式を確認できませんでした');
      }
      finish('succeeded');
      return onResult(p, null);
    }
    if (data.type !== 'result' || purpose === 'preview') return;
    try {
      const envelope = validateEnvelope(data.payload);
      if (
        envelope.runId !== jobId ||
        envelope.ownerGeneration !== id ||
        envelope.legacyMethodId !== options.method
      )
        throw new Error('実行結果の識別情報が一致しません');
      const result = unwrapStudioResult(envelope);
      finish(envelope.status);
      onResult(result, envelope);
    } catch {
      finish('failed');
      onError('分析結果の形式を確認できませんでした。再実行してください。');
    }
  };
  worker.onerror = () => {
    if (active) {
      finish('failed');
      onError('分析を開始できませんでした。再読み込みして試してください。');
    }
  };
  worker.postMessage(
    studio
      ? {
          schemaVersion: 1,
          jobId,
          ownerGeneration: id,
          type: purpose === 'preview' ? 'preview' : 'start',
          payload: {
            rows,
            options,
            ...(datasetDefinition ? { datasetDefinition } : {}),
            ...(captureSnapshot ? { captureSnapshot: true } : {}),
            ...(expectedSnapshotHash ? { expectedSnapshotHash } : {}),
          },
        }
      : { id, rows, options },
  );
  return {
    cancel() {
      if (active) finish('cancelled');
      worker.terminate();
    },
    get state() {
      return state;
    },
  };
}
