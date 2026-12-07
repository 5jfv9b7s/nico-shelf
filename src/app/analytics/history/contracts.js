import { AnalysisError, validateEnvelope } from '../core/contracts.js';
import { normalizeLegacyOptions } from '../compat/v027.js';
import { analysisDefaults } from '../data.js';
import { methodMetadata } from '../methods/catalog.js';
import { ALL_METRICS } from '../datasets/derived.js';
import { validateDefinition } from '../datasets/definition.js';
import { validateSnapshot } from './snapshot.js';
import { datasetFingerprint } from '../core/fingerprint.js';
import { validateComparisonConfig } from '../comparison/config.js';
import { validatePipelineDefinition } from '../pipeline/config.js';
export const HISTORY_VERSION = 1,
  APP_ANALYTICS_VERSION = '0.32.0',
  PACKAGE_LIMIT = 32 * 1024 * 1024;
export { preferenceDefaults, historyDefaults } from './state.js';
export function storageError(code, message) {
  return new AnalysisError(
    code,
    message,
    '不要な履歴を削除するか、JSONを書き出して保存してください',
  );
}
export function validateJson(value, maxBytes = PACKAGE_LIMIT, allowUndefined = false) {
  let nodes = 0;
  const active = new Set();
  function walk(v, depth) {
    if (++nodes > 2000000 || depth > 72)
      throw storageError('TOO_LARGE', 'データの項目数や入れ子が上限を超えています');
    if (
      v === null ||
      ['string', 'boolean'].includes(typeof v) ||
      (allowUndefined && v === undefined)
    )
      return;
    if (typeof v === 'number' && Number.isFinite(v)) return;
    if (
      typeof v !== 'object' ||
      (!Array.isArray(v) && ![Object.prototype, null].includes(Object.getPrototypeOf(v)))
    )
      throw storageError('INVALID_PACKAGE', 'JSONで表せない値があります');
    if (active.has(v)) throw storageError('INVALID_PACKAGE', '循環参照は保存できません');
    active.add(v);
    for (const [key, d] of Object.entries(Object.getOwnPropertyDescriptors(v))) {
      if (['__proto__', 'prototype', 'constructor'].includes(key) || d.get || d.set)
        throw storageError('INVALID_PACKAGE', '実行可能な値や対応しないキーがあります');
      if (Array.isArray(v) && key === 'length') continue;
      walk(d.value, depth + 1);
    }
    active.delete(v);
  }
  walk(value, 0);
  const json = JSON.stringify(value),
    bytes = new TextEncoder().encode(json).length;
  if (bytes > maxBytes) throw storageError('TOO_LARGE', '分析パッケージは32MB以内にしてください');
  return { json, bytes };
}
export function validatePreferences(p) {
  if (
    !p ||
    typeof p.enabled !== 'boolean' ||
    typeof p.autosave !== 'boolean' ||
    typeof p.includeData !== 'boolean' ||
    ![7, 30, 90, 365].includes(p.retentionDays)
  )
    throw storageError('INVALID_PREFERENCES', '保存設定を確認してください');
  return {
    enabled: p.enabled,
    autosave: p.enabled && p.autosave,
    includeData: p.includeData,
    retentionDays: p.retentionDays,
  };
}
export function validateConfiguration(input) {
  validateJson(input, 128 * 1024);
  const options = normalizeLegacyOptions(input.options || {}),
    m = methodMetadata(options.method),
    defaults = analysisDefaults();
  if (!m) throw storageError('UNKNOWN_METHOD', '対応していない分析方法です');
  for (const [k, v] of Object.entries(options)) {
    if (Array.isArray(defaults[k])) {
      if (
        !Array.isArray(v) ||
        v.length > 100 ||
        v.some((x) => typeof x !== 'string' || x.length > 1000)
      )
        throw storageError('INVALID_CONFIG', '選択項目の形式が正しくありません');
    } else if (typeof defaults[k] === 'number' && !Number.isFinite(v))
      throw storageError('INVALID_CONFIG', '数値の条件を確認してください');
    else if (typeof defaults[k] === 'boolean' && typeof v !== 'boolean')
      throw storageError('INVALID_CONFIG', 'チェック条件を確認してください');
    else if (
      typeof defaults[k] === 'string' &&
      k !== 'svmGamma' &&
      (typeof v !== 'string' || v.length > 1000)
    )
      throw storageError('INVALID_CONFIG', '文字の条件を確認してください');
  }
  if (
    options.svmGamma !== 'auto' &&
    !(
      (typeof options.svmGamma === 'number' || typeof options.svmGamma === 'string') &&
      String(options.svmGamma).trim() &&
      Number.isFinite(Number(options.svmGamma)) &&
      Number(options.svmGamma) > 0
    )
  )
    throw storageError('INVALID_CONFIG', 'SVMのgammaを確認してください');
  if (
    !options.features.every((k) => Object.hasOwn(ALL_METRICS, k)) ||
    !['x', 'y'].every((k) => Object.hasOwn(ALL_METRICS, options[k])) ||
    !options.treeCategories.every((k) => ['voice', 'genre', 'mood', 'tag'].includes(k)) ||
    !options.ruleFields.every((k) =>
      [
        'voice',
        'genre',
        'mood',
        'creator',
        'tag',
        'views',
        'published',
        'duration',
        'playlist',
      ].includes(k),
    )
  )
    throw storageError('INVALID_CONFIG', '対応しない変数があります');
  return {
    schemaVersion: 1,
    options,
    definition: input.definition ? validateDefinition(input.definition, options.method) : null,
    ...(input.comparison ? { comparison: validateComparisonConfig(input.comparison) } : {}),
    ...(input.pipeline ? { pipeline: validatePipelineDefinition(input.pipeline) } : {}),
  };
}
export async function configurationRecord(input) {
  const config = validateConfiguration(input);
  return { config, hash: await datasetFingerprint([config]), bytes: validateJson(config).bytes };
}
export async function createAnalysisPackage(envelope, config, { includeData = true } = {}) {
  validateEnvelope(envelope);
  const snapshot = envelope.artifacts.find((a) => a.type === 'dataset-snapshot')?.data;
  const copy = {
    ...envelope,
    artifacts: envelope.artifacts.filter((a) => a.type !== 'dataset-snapshot'),
  };
  const p = {
    format: 'nico-shelf-analysis',
    schemaVersion: 1,
    appVersion: APP_ANALYTICS_VERSION,
    exportedAt: new Date().toISOString(),
    kind: 'analysis',
    configuration: validateConfiguration(config),
    envelope: copy,
    ...(includeData && snapshot ? { snapshot } : {}),
  };
  const canonical = JSON.parse(validateJson(p, PACKAGE_LIMIT, true).json);
  return validateAnalysisPackage(canonical);
}
export async function validateAnalysisPackage(value) {
  validateJson(value);
  if (
    !value ||
    value.format !== 'nico-shelf-analysis' ||
    value.schemaVersion !== 1 ||
    value.kind !== 'analysis' ||
    typeof value.appVersion !== 'string' ||
    !/^\d+\.\d+\.\d+$/.test(value.appVersion)
  )
    throw storageError('INVALID_PACKAGE', '対応する分析パッケージJSONを指定してください');
  const configuration = validateConfiguration(value.configuration),
    envelope = validateEnvelope(value.envelope);
  if (
    envelope.methodId === 'pipeline.dag'
      ? !configuration.pipeline ||
        JSON.stringify(configuration.pipeline) !== JSON.stringify(envelope.effectiveParams.pipeline)
      : envelope.methodId === 'comparison.classifiers'
        ? !configuration.comparison ||
          JSON.stringify(configuration.comparison) !==
            JSON.stringify(envelope.effectiveParams.comparison)
        : configuration.options.method !== envelope.legacyMethodId ||
          configuration.comparison ||
          configuration.pipeline
  )
    throw storageError('INVALID_PACKAGE', '条件と結果の分析方法が一致しません');
  if (envelope.artifacts.some((a) => a.type === 'dataset-snapshot'))
    throw storageError('INVALID_PACKAGE', '入力データは結果と分けて指定してください');
  let snapshot;
  if (value.snapshot) {
    snapshot = await validateSnapshot(value.snapshot);
    if (snapshot.hash !== envelope.datasetHash || snapshot.rows.length !== envelope.counts.input)
      throw storageError('SNAPSHOT_CHANGED', '結果と入力データが一致しません');
  }
  return {
    format: 'nico-shelf-analysis',
    schemaVersion: 1,
    kind: 'analysis',
    appVersion: value.appVersion,
    exportedAt: typeof value.exportedAt === 'string' ? value.exportedAt : new Date().toISOString(),
    configuration,
    envelope,
    ...(snapshot ? { snapshot } : {}),
  };
}
export async function parseHistoryFile(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > PACKAGE_LIMIT)
    throw storageError('TOO_LARGE', 'JSONファイルは32MB以内にしてください');
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw storageError('INVALID_PACKAGE', 'JSONを読み取れませんでした');
  }
  if (value?.format === 'nico-shelf-analysis')
    return { kind: 'analysis', package: await validateAnalysisPackage(value) };
  if (
    value?.schemaVersion === 1 &&
    Object.hasOwn(value, 'definition') &&
    value.options &&
    !Object.hasOwn(value, 'records')
  )
    return { kind: 'definition', configuration: validateConfiguration(value) };
  throw storageError(
    'INVALID_PACKAGE',
    '分析パッケージまたは定義JSONを指定してください。旧プレビューJSONやCSVは実行履歴として読み込めません',
  );
}
