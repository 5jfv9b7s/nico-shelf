import { analysisDefaults } from '../data.js';
import { normalizeLegacyOptions } from '../compat/v027.js';
import { METHOD_CATALOG, methodMetadata } from './catalog.js';
import { correlationMatrix } from '../correlation.js';
import { regressionAnalysis } from '../regression.js';
import { pcaAnalysis } from '../pca.js';
import { mineRules } from '../rules.js';
import { clusterAnalysis } from '../clusters.js';
import { decisionTreeAnalysis } from '../decision-tree.js';
import { logisticAnalysis } from '../logistic-regression.js';
import { factorAnalysis } from '../factor-analysis.js';
import { forestAnalysis } from '../forest-analysis.js';
import { svmAnalysis } from '../svm-analysis.js';
import { AnalysisError } from '../core/contracts.js';
const implementations = Object.freeze({
  correlation: correlationMatrix,
  regression: (r, o) => regressionAnalysis(r, o, false),
  multiple: (r, o) => regressionAnalysis(r, o, true),
  pca: pcaAnalysis,
  factor: factorAnalysis,
  rules: mineRules,
  clusters: clusterAnalysis,
  tree: decisionTreeAnalysis,
  logistic: logisticAnalysis,
  svm: svmAnalysis,
  forest: forestAnalysis,
});
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export const METHOD_REGISTRY = Object.freeze(
  METHOD_CATALOG.map((metadata) =>
    Object.freeze({
      ...metadata,
      defaults: freeze({ ...normalizeLegacyOptions({}), method: metadata.legacyId }),
      parameterSchema: Object.freeze({
        type: 'object',
        compatibility: 'v027-method-validation',
        properties: Object.freeze(
          Object.fromEntries(
            Object.entries(analysisDefaults())
              .filter(
                ([key]) =>
                  ![
                    'result',
                    'busy',
                    'error',
                    'selection',
                    'ruleBinsOpen',
                    'treeExpansion',
                  ].includes(key),
              )
              .map(([key, value]) => [
                key,
                Object.freeze({ type: Array.isArray(value) ? 'array' : typeof value }),
              ]),
          ),
        ),
      }),
      validate(input) {
        if (!Array.isArray(input))
          throw new AnalysisError('INVALID_DATASET', '分析する曲の一覧が正しくありません');
      },
      run: implementations[metadata.legacyId],
    }),
  ),
);
export function registeredMethod(id) {
  const metadata = methodMetadata(id),
    method = metadata && METHOD_REGISTRY.find((m) => m.id === metadata.id);
  if (!method) throw new AnalysisError('UNKNOWN_METHOD', '分析方法を選択してください');
  return method;
}
