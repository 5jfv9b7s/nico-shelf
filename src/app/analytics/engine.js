import { eligibleRows, ANALYSIS_METHODS, analysisDefaults } from './data.js';
import { correlationMatrix } from './correlation.js';
import { regressionAnalysis } from './regression.js';
import { pcaAnalysis } from './pca.js';
import { mineRules } from './rules.js';
import { clusterAnalysis } from './clusters.js';
import { decisionTreeAnalysis } from './decision-tree.js';
import { logisticAnalysis } from './logistic-regression.js';
import { factorAnalysis } from './factor-analysis.js';
import { forestAnalysis } from './forest-analysis.js';
import { svmAnalysis } from './svm-analysis.js';

/** Pure dispatcher, also used by reference-data tests; no network or DB access. */
export function runAnalysis(rows, options) {
  const defaults = analysisDefaults();
  options = Object.fromEntries(
    Object.keys(defaults)
      .filter(
        (key) =>
          !['result', 'busy', 'error', 'selection', 'ruleBinsOpen', 'treeExpansion'].includes(key),
      )
      .map((key) => [key, options[key] ?? defaults[key]]),
  );
  if (!Object.hasOwn(ANALYSIS_METHODS, options.method))
    throw new Error('分析方法を選択してください');
  options.playlists = [...new Set(options.playlists.map(String))];
  const source = eligibleRows(rows, options);
  const functions = {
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
  };
  const result = functions[options.method](source.rows, options);
  return {
    ...result,
    scope: {
      total: source.total,
      available: source.rows.length,
      excluded: source.excluded,
    },
    options: {
      ...options,
      playlists: [...options.playlists],
      features: [...options.features],
      ruleFields: Array.isArray(options.ruleFields) ? [...options.ruleFields] : [],
      treeCategories: Array.isArray(options.treeCategories) ? [...options.treeCategories] : [],
    },
  };
}
