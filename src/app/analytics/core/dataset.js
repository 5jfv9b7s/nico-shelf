import { eligibleRows, completeData } from '../data.js';
import { requireRecord, AnalysisError } from './contracts.js';
export const COMPATIBILITY_PROFILES = Object.freeze({
  pairwise: Object.freeze({ missing: 'pairwise', transform: 'optional-log-counts' }),
  'complete-case': Object.freeze({
    missing: 'complete-case',
    transform: 'method-specific',
    scaling: 'method-specific',
  }),
  classification: Object.freeze({
    missing: 'training-median',
    vocabulary: 'training-top-40-frequency-at-least-3',
    scaling: 'method-specific',
  }),
  'observed-items': Object.freeze({
    missing: 'no-item-for-missing',
    transform: 'raw-values-binned',
  }),
});
export function buildLegacyDataset(rows, options) {
  if (!Array.isArray(rows))
    throw new AnalysisError('INVALID_DATASET', '分析する曲の一覧が正しくありません');
  requireRecord(options, '分析条件');
  return eligibleRows(rows, options);
}
export const legacyCompleteData = completeData;
