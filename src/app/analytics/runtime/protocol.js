import { prepareDatasetPreview } from '../datasets/preview.js';
import { prepareDataset } from '../core/fingerprint.js';
import { normalizeLegacyOptions } from '../compat/v027.js';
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
    if (data.schemaVersion !== 1 || !['start', 'preview'].includes(data.type))
      throw new AnalysisError('INVALID_JOB', '対応していない実行メッセージです');
    requireRecord(data.payload, 'ジョブ内容');
    const input = data.payload.datasetDefinition
      ? {
          methodId: data.payload.options.method,
          params: data.payload.options,
          datasetDefinition: data.payload.datasetDefinition,
        }
      : data.payload.options;
    if (data.type === 'preview') {
      const rows = prepareDataset(data.payload.rows).rows;
      if (rows.length > 10000)
        throw new AnalysisError('INVALID_DATASET', '分析対象は1万行以内にしてください');
      const { preview } = await prepareDatasetPreview(
        rows,
        normalizeLegacyOptions(data.payload.options),
        data.payload.datasetDefinition,
      );
      reply('preview-result', preview);
      return;
    }
    const result = await runStudioAnalysis(data.payload.rows, input, {
      runId: data.jobId,
      ownerGeneration: data.ownerGeneration,
      reportProgress: (progress) => reply('progress', progress),
    });
    reply('result', result);
  } catch (error) {
    reply('error', publicAnalysisError(error));
  }
}
