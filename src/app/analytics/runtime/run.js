import { captureSnapshot } from '../history/snapshot.js';
import { prepareDatasetPreview } from '../datasets/preview.js';
import { methodUse } from '../datasets/builder.js';
import { legacyResult } from '../compat/v027.js';
import { runAnalysis } from '../engine.js';
import { normalizeLegacyOptions } from '../compat/v027.js';
import { registeredMethod } from '../methods/registry.js';
import {
  requireRecord,
  requireRunIdentity,
  AnalysisError,
  validateEnvelope,
  completionStatus,
} from '../core/contracts.js';
import { prepareDataset, fingerprintPrepared } from '../core/fingerprint.js';

export async function runStudioAnalysis(rows, input, context) {
  requireRecord(context, '実行設定');
  requireRunIdentity(context.runId, context.ownerGeneration);
  if (!Array.isArray(rows) || rows.length > 10000)
    throw new AnalysisError('INVALID_DATASET', '分析対象は1万行以内の一覧にしてください');
  if (context.seed !== undefined)
    throw new AnalysisError('UNSUPPORTED_SEED', '互換モードの乱数は既存方式に固定されています');
  if (['budget', 'checkpoint', 'cancellationToken'].some((key) => context[key] !== undefined))
    throw new AnalysisError(
      'UNSUPPORTED_CONTEXT',
      'この互換版の予算は手法ごとの固定値で、中止にはWorkerの終了を使います',
    );
  requireRecord(input, '分析条件');
  let options;
  if (input.methodId !== undefined) {
    const metadata = registeredMethod(input.methodId);
    requireRecord(input.params ?? {}, '手法パラメータ');
    options = normalizeLegacyOptions({ ...input.params, method: metadata.legacyId });
  } else options = normalizeLegacyOptions(input);
  const method = registeredMethod(options.method),
    started = performance.now();
  options = structuredClone(options);
  let prepared = prepareDataset(rows);
  const snapshot = context.captureSnapshot
    ? await captureSnapshot(prepared.rows, options, input.datasetDefinition ?? null)
    : null;
  if (snapshot) prepared = { ...prepared, rows: snapshot.rows };
  context.reportProgress?.({ phase: 'preparing', completedUnits: 0, totalUnits: 1 });
  const built = input.datasetDefinition
    ? await prepareDatasetPreview(prepared.rows, options, input.datasetDefinition)
    : null;
  const hash = snapshot
    ? snapshot.hash
    : built
      ? built.preview.hash
      : await fingerprintPrepared(prepared);
  if (context.datasetHash && context.datasetHash !== hash)
    throw new AnalysisError('DATASET_CHANGED', '指定されたデータと内容が一致しません');
  context.reportProgress?.({ phase: 'running', completedUnits: 0, totalUnits: 1 });
  let result;
  try {
    if (built) {
      const d = built.dataset;
      const source = {
        rows: d.rows,
        total: rows.length,
        excluded: { duplicate: 0, scope: 0, deleted: 0, private: 0, unconfirmed: 0, ...d.excluded },
      };
      result = legacyResult(method.run(d.rows, d.options), source, d.options);
    } else result = runAnalysis(prepared.rows, options);
  } catch (error) {
    if (error?.constructor === Error) throw new AnalysisError('METHOD_INPUT', error.message);
    throw error;
  }
  const metrics = { ...(result.metrics || {}) };
  for (const key of ['r2', 'adjustedR2', 'rmse'])
    if (result[key] !== undefined) metrics[key] = result[key];
  const warnings = [...(result.warnings || []), ...(result.warning ? [result.warning] : [])];
  const envelope = {
    schemaVersion: 1,
    methodId: method.id,
    methodVersion: method.version,
    legacyMethodId: method.legacyId,
    runId: context.runId,
    ownerGeneration: context.ownerGeneration,
    datasetHash: hash,
    status: completionStatus(result),
    effectiveParams: result.options,
    ...(snapshot
      ? {
          configuration: {
            schemaVersion: 1,
            options,
            definition: built?.dataset.definition ?? null,
          },
        }
      : {}),
    seedPolicy: 'v027-compat-fixed',
    counts: {
      input: rows.length,
      eligible: result.scope.available,
      used: result.n,
      missing: result.missing ?? null,
      excluded: result.scope.excluded,
    },
    warnings,
    metrics,
    metricReasons: Object.fromEntries(
      Object.entries(metrics)
        .filter(([, v]) => v === null)
        .map(([key]) => [key, '分母が0、または計算に必要な分類がそろっていません']),
    ),
    artifacts: [
      ...(snapshot ? [{ type: 'dataset-snapshot', schemaVersion: 1, data: snapshot }] : []),
      ...(built
        ? [
            {
              type: 'dataset-audit',
              schemaVersion: 1,
              data: {
                definition: built.dataset.definition,
                hash,
                keys: built.dataset.keys,
                blocked: built.dataset.blocked,
                audit: methodUse(built.dataset, result),
                notes: built.preview.notes,
              },
            },
          ]
        : []),
      { type: 'legacy-result', schemaVersion: 1, data: result },
      {
        type: method.outputTypes[0],
        schemaVersion: 1,
        data: result,
        provenance: {
          runId: context.runId,
          datasetHash: hash,
          methodId: method.id,
          methodVersion: 1,
        },
      },
      ...(Array.isArray(result.predictions)
        ? [
            {
              type: 'predictions',
              schemaVersion: 1,
              data: {
                rows: result.predictions,
                evaluation: 'out-of-fold',
                scoreKind:
                  method.legacyId === 'svm'
                    ? 'margin'
                    : method.legacyId === 'logistic'
                      ? 'estimated-probability'
                      : 'uncalibrated-leaf-share',
              },
              provenance: { runId: context.runId, datasetHash: hash, fitScope: 'fold-local' },
            },
          ]
        : []),
    ],
    timings: { elapsedMs: Math.max(0, performance.now() - started) },
  };
  validateEnvelope(envelope);
  context.reportProgress?.({ phase: 'finished', completedUnits: 1, totalUnits: 1 });
  return envelope;
}
