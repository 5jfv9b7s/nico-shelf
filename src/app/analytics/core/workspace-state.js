import { historyDefaults } from '../history/state.js';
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
});
