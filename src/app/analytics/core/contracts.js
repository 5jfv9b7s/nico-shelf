import { methodMetadata } from '../methods/catalog.js';
import { validateComparisonResult } from '../comparison/contracts.js';
import { validatePipelineResult } from '../pipeline/contracts.js';
export const ANALYTICS_SCHEMA_VERSION = 1;
export const completionStatus = (result) =>
  result.partial === true || result.comparisonComplete === false ? 'partial' : 'succeeded';
export class AnalysisError extends Error {
  constructor(code, message, recovery = '対象範囲や設定を確認して再実行してください') {
    super(message);
    this.name = 'AnalysisError';
    this.code = code;
    this.recovery = recovery;
  }
}
export const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function requireRecord(value, name) {
  if (!isRecord(value)) throw new AnalysisError('INVALID_INPUT', name + 'の形式が正しくありません');
  return value;
}
export function requireRunIdentity(runId, generation) {
  if (
    typeof runId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(runId) ||
    !Number.isSafeInteger(generation) ||
    generation < 0
  )
    throw new AnalysisError('INVALID_JOB', '実行IDまたは世代番号が正しくありません');
}
export function publicAnalysisError(error) {
  return error instanceof AnalysisError
    ? { code: error.code, message: error.message, recovery: error.recovery }
    : {
        code: 'ANALYSIS_FAILED',
        message: '分析を完了できませんでした',
        recovery: '曲数や説明変数を減らして再実行してください',
      };
}
export function validateEnvelope(value) {
  requireRecord(value, '分析結果');
  if (
    value.schemaVersion !== 1 ||
    !['succeeded', 'partial'].includes(value.status) ||
    typeof value.methodId !== 'string' ||
    value.methodVersion !== 1 ||
    !Array.isArray(value.artifacts) ||
    !isRecord(value.counts) ||
    !isRecord(value.effectiveParams)
  )
    throw new AnalysisError('INVALID_RESULT', '分析結果の形式や版が対応していません');
  requireRunIdentity(value.runId, value.ownerGeneration);
  const method = methodMetadata(value.methodId);
  if (
    !method ||
    method.id !== value.methodId ||
    method.legacyId !== value.legacyMethodId ||
    value.effectiveParams.method !== value.legacyMethodId ||
    !/^sha256:[a-f0-9]{64}$/.test(value.datasetHash || '')
  )
    throw new AnalysisError('INVALID_RESULT', '分析方法や対象データの識別情報が正しくありません');
  if (
    ['input', 'eligible', 'used'].some(
      (k) => !Number.isSafeInteger(value.counts[k]) || value.counts[k] < 0,
    ) ||
    value.counts.used > value.counts.eligible ||
    value.counts.eligible > value.counts.input ||
    !Array.isArray(value.warnings) ||
    value.warnings.some((w) => typeof w !== 'string') ||
    !isRecord(value.metrics) ||
    Object.values(value.metrics).some((v) => v !== null && !Number.isFinite(v)) ||
    !isRecord(value.timings) ||
    !Number.isFinite(value.timings.elapsedMs) ||
    value.timings.elapsedMs < 0
  )
    throw new AnalysisError('INVALID_RESULT', '分析結果の件数・指標・時間が正しくありません');
  if (
    value.artifacts.some(
      (a) =>
        !isRecord(a) || a.schemaVersion !== 1 || typeof a.type !== 'string' || !isRecord(a.data),
    )
  )
    throw new AnalysisError('INVALID_ARTIFACT', '分析成果物の形式が正しくありません');
  const result = value.artifacts.find((a) => a.type === 'legacy-result')?.data;
  if (
    !result ||
    value.status !== completionStatus(result) ||
    result.method !== value.legacyMethodId ||
    result.n !== value.counts.used ||
    result.scope?.total !== value.counts.input ||
    result.scope?.available !== value.counts.eligible ||
    JSON.stringify(result.options) !== JSON.stringify(value.effectiveParams)
  )
    throw new AnalysisError('INVALID_ARTIFACT', '互換結果と実行条件が一致しません');
  if (value.methodId === 'comparison.classifiers') validateComparisonResult(result);
  if (value.methodId === 'pipeline.dag') validatePipelineResult(result);
  return value;
}
