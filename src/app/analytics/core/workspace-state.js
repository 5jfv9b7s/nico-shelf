import { recommendationDefaults } from '../discovery/recommendation-state.js';
import { historyDefaults } from '../history/state.js';
import { comparisonDefaults } from '../comparison/state.js';
import { pipelineDefaults } from '../pipeline/state.js';
export const studioDefaults = () => ({
  enabled: false,
  page: 'home',
  envelope: null,
  job: null,
  dataset: null,
  preview: null,
  previewPage: 0,
  previewError: '',
  history: historyDefaults(),
  replaySource: null,
  comparison: comparisonDefaults(),
  pipeline: pipelineDefaults(),
  recommendation: recommendationDefaults(),
});
