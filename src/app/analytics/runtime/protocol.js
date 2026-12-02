import {
  AnalysisError,
  requireRunIdentity,
  requireRecord,
  publicAnalysisError,
} from '../core/contracts.js';
import { runStudioAnalysis } from './run.js';
import { runAnalysis } from '../engine.js';

export async function handleAnalysisMessage(data, post) {
  // v0.27 callers retain the exact response shape.
  if (data?.type === undefined) {
    try {
      post({ id: data.id, result: runAnalysis(data.rows, data.options) });
    } catch (error) {
      post({
        id: data?.id,
        error: error instanceof Error ? error.message : '分析を完了できませんでした',
      });
    }
    return;
  }
  const reply = (type, payload) =>
    post({
      schemaVersion: 1,
      jobId: data.jobId,
      ownerGeneration: data.ownerGeneration,
      type,
      payload,
    });
  try {
    requireRecord(data, 'ジョブ');
    requireRunIdentity(data.jobId, data.ownerGeneration);
    if (data.schemaVersion !== 1 || data.type !== 'start')
      throw new AnalysisError('INVALID_JOB', '対応していない実行メッセージです');
    requireRecord(data.payload, 'ジョブ内容');
    const result = await runStudioAnalysis(data.payload.rows, data.payload.options, {
      runId: data.jobId,
      ownerGeneration: data.ownerGeneration,
      reportProgress: (progress) => reply('progress', progress),
    });
    reply('result', result);
  } catch (error) {
    reply('error', publicAnalysisError(error));
  }
}
