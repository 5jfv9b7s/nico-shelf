export const preferenceDefaults = () => ({
  enabled: false,
  autosave: false,
  includeData: true,
  retentionDays: 30,
});
export const historyDefaults = () => ({
  loading: false,
  busy: false,
  available: true,
  prefs: preferenceDefaults(),
  items: [],
  definitions: [],
  usage: { bytes: 0, runs: 0, snapshots: 0, definitions: 0 },
  error: '',
  notice: '',
  selected: null,
  imported: null,
  savedExecution: null,
});
