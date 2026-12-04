import { canonicalVoices, genreLabels, moodLabels, composerNames } from '../../discovery.js';
const read = (row, key, fallback) =>
  row?.analyticsObserved?.schemaVersion === 1 ? row.analyticsObserved[key] : fallback(row);
export const observedVoices = (row) => read(row, 'voice', canonicalVoices);
export const observedGenres = (row) => read(row, 'genre', genreLabels);
export const observedMoods = (row) => read(row, 'mood', moodLabels);
export const observedCreators = (row) => read(row, 'creator', composerNames);
