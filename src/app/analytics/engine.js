import { normalizeLegacyOptions, legacyResult } from './compat/v027.js';
import { buildLegacyDataset } from './core/dataset.js';
import { registeredMethod } from './methods/registry.js';
/** Stable v0.27 API: algorithms, options, result shapes and CSV remain compatible. */
export function runAnalysis(rows, input) {
  const options = normalizeLegacyOptions(input),
    source = buildLegacyDataset(rows, options),
    method = registeredMethod(options.method);
  method.validate(source.rows, options);
  return legacyResult(method.run(source.rows, options), source, options);
}
