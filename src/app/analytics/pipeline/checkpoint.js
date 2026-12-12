import { validateExplorationData } from '../exploration/contracts.js';
import { validateJson, validateConfiguration } from '../history/contracts.js';
import { captureSnapshot, validateSnapshot } from '../history/snapshot.js';
import { datasetFingerprint, prepareDataset } from '../core/fingerprint.js';
import {
  validatePipelineDefinition,
  PIPELINE_VERSION,
  PIPELINE_APP_VERSION,
  PIPELINE_KINDS,
} from './config.js';
import { ALL_METRICS } from '../datasets/derived.js';
export const unitBudget = (kind) =>
  ({
    mca: 60000000,
    dbscan: 150000000,
    profile: 10000000,
    rediscover: 10000000,
    timeline: 10000000,
    supporters: 10000000,
    ca: 10000000,
    network: 10000000,
    neighbors: 10000000,
    outliers: 30000000,
    extract: 1000000,
    source: 1000000,
    pca: 10000000,
    kmeans: 30000000,
    em: 75000000,
    regression: 10000000,
    rules: 10000000,
    evaluate: 300000000,
    select: 1000000,
  })[kind];
export const canonical = (value) => JSON.parse(validateJson(value, 32 * 1024 * 1024, true).json);
export async function pipelineIdentity(config) {
  return datasetFingerprint([
    {
      algorithmVersion: PIPELINE_VERSION,
      options: config.options,
      definition: config.definition,
      pipeline: config.pipeline,
    },
  ]);
}
export async function artifactFingerprint(a) {
  return datasetFingerprint([
    {
      nodeId: a.nodeId,
      kind: a.kind,
      status: a.status,
      parentFingerprint: a.parentFingerprint,
      definitionHash: a.definitionHash,
      sourceHash: a.sourceHash,
      data: a.data,
    },
  ]);
}
export async function createCheckpoint(rows, configuration, runId) {
  const pipeline = validatePipelineDefinition(configuration.pipeline),
    config = validateConfiguration({ ...configuration, pipeline });
  const keys = new Set(config.options.features);
  for (const n of pipeline.nodes)
    if (n.kind === 'regression') {
      for (const k of [n.params.x, n.params.y]) {
        if (!Object.hasOwn(ALL_METRICS, k)) throw Error('回帰で使用する項目が不正です');
        keys.add(k);
      }
    }
  for (const n of pipeline.nodes) {
    if (n.kind === 'timeline' && n.params.timeSource === 'published') keys.add('published');
    if (n.kind === 'supporters')
      for (const k of ['views', 'published', n.params.reaction]) keys.add(k);
  }
  const snapshot = await captureSnapshot(
    prepareDataset(rows).rows,
    {
      ...config.options,
      method: 'correlation',
      features: [...keys],
      snapshotClassificationTargets: pipeline.nodes.some((n) => n.kind === 'evaluate'),
      snapshotRegistrationTimes:
        config.options.pipelineTime === true ||
        pipeline.nodes.some((n) => ['rediscover', 'timeline'].includes(n.kind)) ||
        pipeline.nodes.some(
          (n) => n.kind === 'evaluate' && configuration.comparison?.evaluation === 'time',
        ),
    },
    config.definition,
  );
  if (snapshot.rows.length > 3000) throw Error('パイプラインの入力上限は3000曲です');
  return {
    format: 'nico-shelf-pipeline-checkpoint',
    schemaVersion: 1,
    appVersion: PIPELINE_APP_VERSION,
    algorithmVersion: PIPELINE_VERSION,
    runId,
    configuration: config,
    definitionHash: await pipelineIdentity(config),
    snapshot,
    completed: [],
    createdAt: new Date().toISOString(),
  };
}
export async function validateCheckpoint(value, expectedConfig = null) {
  validateJson(value);
  if (
    !value ||
    value.format !== 'nico-shelf-pipeline-checkpoint' ||
    value.schemaVersion !== 1 ||
    value.appVersion !== PIPELINE_APP_VERSION ||
    value.algorithmVersion !== PIPELINE_VERSION ||
    typeof value.createdAt !== 'string' ||
    value.createdAt.length > 100 ||
    !Number.isFinite(Date.parse(value.createdAt)) ||
    typeof value.runId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(value.runId) ||
    !Array.isArray(value.completed) ||
    value.completed.length > 12
  )
    throw Error('この版で再開できるチェックポイントではありません');
  const configuration = validateConfiguration(value.configuration),
    definitionHash = await pipelineIdentity(configuration);
  if (
    definitionHash !== value.definitionHash ||
    (expectedConfig &&
      definitionHash !== (await pipelineIdentity(validateConfiguration(expectedConfig))))
  )
    throw Error('定義・設定が変わったため再開できません。下流を新しく計算してください');
  const snapshot = await validateSnapshot(value.snapshot);
  if (snapshot.rows.length > 3000) throw Error('入力上限は3000曲です');
  const byId = new Map(configuration.pipeline.nodes.map((n) => [n.id, n])),
    seen = new Map(),
    universe = new Set(snapshot.ids);
  for (const a of value.completed) {
    const node = byId.get(a.nodeId),
      parent = seen.get(node?.parent);
    if (
      !node ||
      seen.has(a.nodeId) ||
      a.kind !== node.kind ||
      a.type !== PIPELINE_KINDS[node.kind].type ||
      !['succeeded', 'partial', 'failed', 'blocked'].includes(a.status) ||
      a.definitionHash !== definitionHash ||
      a.sourceHash !== snapshot.hash ||
      a.parentFingerprint !== (parent?.fingerprint || null) ||
      (node.parent && !parent) ||
      !Number.isFinite(a.work) ||
      a.work < 0 ||
      a.work > unitBudget(node.kind) ||
      !Number.isFinite(a.elapsedMs) ||
      a.elapsedMs < 0
    )
      throw Error('チェックポイントのステップ参照が不正です');
    if (a.fingerprint !== (await artifactFingerprint(a)))
      throw Error('ステップ成果物の内容が変わっています');
    const ids = a.data?.ids;
    if (
      !Array.isArray(ids) ||
      new Set(ids).size !== ids.length ||
      ids.some((id) => !universe.has(id)) ||
      (parent && ids.some((id) => !parent.data.ids.includes(id)))
    )
      throw Error('成果物の動画IDに重複・対象外・欠損参照があります');
    if (
      a.data.values &&
      (!Array.isArray(a.data.values) ||
        a.data.values.length !== ids.length ||
        !Array.isArray(a.data.keys) ||
        a.data.keys.length > 13 ||
        a.data.values.some(
          (row) =>
            !Array.isArray(row) ||
            row.length !== a.data.keys.length ||
            row.some((v) => !Number.isFinite(v)),
        ))
    )
      throw Error('数値成果物の行とIDが一致しません');
    if (['succeeded', 'partial'].includes(a.status)) validateExplorationData(a.kind, a.data);
    seen.set(a.nodeId, a);
  }
  return {
    format: value.format,
    schemaVersion: 1,
    appVersion: PIPELINE_APP_VERSION,
    algorithmVersion: PIPELINE_VERSION,
    runId: value.runId,
    configuration,
    definitionHash,
    snapshot,
    completed: value.completed,
    createdAt: value.createdAt,
  };
}
