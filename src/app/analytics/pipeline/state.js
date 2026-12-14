export const pipelineDefinition = () => ({
  schemaVersion: 1,
  mode: 'exploration',
  seed: 517,
  nodes: [{ id: 'source', kind: 'source', parent: null, params: {} }],
});
export const pipelineDefaults = () => ({
  definition: pipelineDefinition(),
  checkpoint: null,
  envelope: null,
  state: 'idle',
  busy: false,
  error: '',
  notice: '',
  currentNode: null,
  selected: 'source',
  inputOverride: null,
  stale: false,
});
