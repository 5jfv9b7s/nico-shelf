import { parseHistoryFile, validateConfiguration } from '../history/contracts.js';
import { captureSnapshot } from '../history/snapshot.js';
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
import { runComparison } from '../comparison/run.js';
import { runPipelineUnit } from '../pipeline/run.js';
import { validateCheckpoint } from '../pipeline/checkpoint.js';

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
    if (
      data.schemaVersion !== 1 ||
      ![
        'start',
        'preview',
        'validate-package',
        'compare',
        'pipeline-unit',
        'pipeline-import',
      ].includes(data.type)
    )
      throw new AnalysisError('INVALID_JOB', '対応していない実行メッセージです');
    requireRecord(data.payload, 'ジョブ内容');
    if (data.type === 'pipeline-unit' || data.type === 'pipeline-import') {
      try {
        if (data.type === 'pipeline-import') {
          const text = data.payload.text;
          if (typeof text !== 'string' || new TextEncoder().encode(text).length > 32 * 1024 * 1024)
            throw Error('チェックポイントJSONは32MB以内です');
          let parsed;
          try {
            parsed = JSON.parse(text);
          } catch {
            throw Error('JSONを読み取れませんでした');
          }
          if (
            parsed?.schemaVersion === 1 &&
            parsed.options &&
            parsed.pipeline &&
            Object.hasOwn(parsed, 'definition')
          )
            reply('pipeline-definition', validateConfiguration(parsed));
          else reply('pipeline-checkpoint', await validateCheckpoint(parsed));
        } else
          reply(
            'pipeline-unit-result',
            await runPipelineUnit(data.payload, {
              runId: data.jobId,
              ownerGeneration: data.ownerGeneration,
            }),
          );
      } catch (error) {
        if (error?.constructor === Error) throw new AnalysisError('PIPELINE_INPUT', error.message);
        throw error;
      }
      return;
    }
    if (data.type === 'compare') {
      try {
        reply(
          'result',
          await runComparison(data.payload.rows, data.payload, {
            runId: data.jobId,
            ownerGeneration: data.ownerGeneration,
            datasetHash: data.payload.expectedSnapshotHash,
            reportProgress: (p) => reply('progress', p),
          }),
        );
      } catch (error) {
        if (error?.constructor === Error)
          throw new AnalysisError('COMPARISON_INPUT', error.message);
        throw error;
      }
      return;
    }
    if (data.type === 'validate-package') {
      reply('package-result', await parseHistoryFile(data.payload.text));
      return;
    }
    const input = data.payload.datasetDefinition
      ? {
          methodId: data.payload.options.method,
          params: data.payload.options,
          datasetDefinition: data.payload.datasetDefinition,
        }
      : data.payload.options;
    if (data.type === 'preview') {
      let rows = prepareDataset(data.payload.rows).rows;
      const snapshot = data.payload.captureSnapshot
        ? await captureSnapshot(
            rows,
            normalizeLegacyOptions(data.payload.options),
            data.payload.datasetDefinition,
          )
        : null;
      if (snapshot) rows = snapshot.rows;
      if (rows.length > 10000)
        throw new AnalysisError('INVALID_DATASET', '分析対象は1万行以内にしてください');
      const { preview } = await prepareDatasetPreview(
        rows,
        normalizeLegacyOptions(data.payload.options),
        data.payload.datasetDefinition,
      );
      reply('preview-result', snapshot ? { ...preview, hash: snapshot.hash } : preview);
      return;
    }
    const result = await runStudioAnalysis(data.payload.rows, input, {
      runId: data.jobId,
      ownerGeneration: data.ownerGeneration,
      captureSnapshot: data.payload.captureSnapshot === true,
      datasetHash: data.payload.expectedSnapshotHash,
      reportProgress: (progress) => reply('progress', progress),
    });
    reply('result', result);
  } catch (error) {
    reply('error', publicAnalysisError(error));
  }
}
