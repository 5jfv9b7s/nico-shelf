import { validateExplorationData } from '../exploration/contracts.js';
import { validatePipelineDefinition, PIPELINE_KINDS } from './config.js';
export function validatePipelineResult(result) {
  const definition = validatePipelineDefinition(result.options?.pipeline);
  if (
    result.schemaVersion !== 1 ||
    !Array.isArray(result.steps) ||
    result.steps.length !== definition.nodes.length ||
    new Set(result.steps.map((a) => a.nodeId)).size !== definition.nodes.length ||
    result.steps.some(
      (a) =>
        !definition.nodes.some((n) => n.id === a.nodeId && n.kind === a.kind) ||
        a.type !== PIPELINE_KINDS[a.kind]?.type ||
        !['succeeded', 'partial', 'failed', 'blocked'].includes(a.status) ||
        !a.data ||
        !Array.isArray(a.data.ids) ||
        new Set(a.data.ids).size !== a.data.ids.length ||
        a.data.ids.length > 3000 ||
        !/^sha256:[a-f0-9]{64}$/.test(a.fingerprint || ''),
    )
  )
    throw Error('パイプライン結果のステップを確認できません');
  const source = result.steps.find((a) => a.kind === 'source');
  if (
    !source ||
    source.status !== 'succeeded' ||
    result.n !== source.data.ids.length ||
    result.scope.available !== result.n ||
    result.partial !== result.steps.some((a) => a.status !== 'succeeded')
  )
    throw Error('パイプライン結果の件数・状態が不正です');
  const ids = new Set(source.data.ids);
  if (result.steps.some((a) => a.data.ids.some((id) => !ids.has(id))))
    throw Error('成果物の動画IDが入力範囲外です');
  for (const a of result.steps)
    if (['succeeded', 'partial'].includes(a.status)) validateExplorationData(a.kind, a.data);
  return result;
}
