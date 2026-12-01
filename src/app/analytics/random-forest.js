import { randomGenerator } from './numeric.js';
import { fitDecisionTree, predictDecisionTree } from './decision-tree.js';

export const FOREST_WORK_LIMIT = 60000000;
export const FOREST_SEED = 2701;

function charge(budget) {
  if (++budget.scans > budget.limit)
    throw new Error(
      'ランダムフォレストの計算量上限です。木の数・深さ・説明変数を減らすか、重要度の計算を外してください',
    );
}
export function forestSettings(options) {
  const trees = Number(options.forestTrees),
    depth = Number(options.forestDepth),
    leaf = Number(options.forestMinLeaf);
  if (!Number.isInteger(trees) || trees < 10 || trees > 100)
    throw new Error('木の数は10〜100の整数にしてください');
  if (!Number.isInteger(depth) || depth < 1 || depth > 8)
    throw new Error('最大深さは1〜8の整数にしてください');
  if (!Number.isInteger(leaf) || leaf < 1 || leaf > 1000)
    throw new Error('最小葉件数は1〜1000の整数にしてください');
  if (!['sqrt', 'all'].includes(options.forestFeatures))
    throw new Error('分岐候補の項目数を選択してください');
  if (typeof options.forestImportance !== 'boolean')
    throw new Error('重要度の計算を選択してください');
  return { trees, depth, leaf, featureMode: options.forestFeatures };
}

/** Seeded bootstrap + node-wise random columns; mean leaf proportions, no calibration. */
export function fitRandomForest(
  values,
  labels,
  config,
  budget = { scans: 0, limit: FOREST_WORK_LIMIT },
) {
  if (
    !Number.isInteger(config.trees) ||
    config.trees < 1 ||
    config.trees > 100 ||
    !Number.isInteger(config.depth) ||
    config.depth < 1 ||
    config.depth > 8 ||
    !Number.isInteger(config.leaf) ||
    config.leaf < 1 ||
    config.leaf > 1000 ||
    !['sqrt', 'all'].includes(config.featureMode)
  )
    throw new Error('ランダムフォレストの学習設定が不正です');
  const n = labels.length,
    width = values[0]?.length || 0;
  if (
    !n ||
    values.length !== n ||
    labels.some((y) => ![0, 1].includes(y)) ||
    values.some((v) => v.length !== width || v.some((x) => !Number.isFinite(x)))
  )
    throw new Error('ランダムフォレストの学習データが不正です');
  const random = randomGenerator(config.seed ?? FOREST_SEED),
    trees = [];
  const maxFeatures =
    config.featureMode === 'all' ? width : Math.max(1, Math.floor(Math.sqrt(width)));
  for (let t = 0; t < config.trees; t++) {
    const indices = Array.from({ length: n }, () => {
      charge(budget);
      return Math.floor(random() * n);
    });
    let tree;
    try {
      tree = fitDecisionTree(
        indices.map((i) => values[i]),
        indices.map((i) => labels[i]),
        {
          depth: config.depth,
          leaf: config.leaf,
          criterion: 'gini',
          alpha: 0,
          maxFeatures,
          random,
        },
        budget,
      );
    } catch (error) {
      if (budget.scans > budget.limit) charge(budget);
      throw error;
    }
    trees.push(tree);
  }
  return {
    trees,
    width,
    maxFeatures: Math.min(width, maxFeatures),
    seed: config.seed ?? FOREST_SEED,
  };
}
export function predictRandomForest(
  model,
  vector,
  budget = { scans: 0, limit: FOREST_WORK_LIMIT },
) {
  let sum = 0,
    square = 0,
    votes = 0;
  for (const tree of model.trees) {
    charge(budget);
    let node = tree;
    while (node.left) {
      charge(budget);
      node = vector[node.feature] <= node.threshold ? node.left : node.right;
    }
    const p = predictDecisionTree(node, vector).score;
    sum += p;
    square += p * p;
    votes += p > 0.5 ? 1 : 0;
  }
  const score = sum / model.trees.length;
  return {
    score,
    predicted: score > 0.5 ? 1 : 0,
    spread: Math.sqrt(Math.max(0, square / model.trees.length - score * score)),
    votes,
  };
}
export function forestTreeStats(tree) {
  if (!tree.left) return { nodes: 1, leaves: 1, depth: tree.depth };
  const l = forestTreeStats(tree.left),
    r = forestTreeStats(tree.right);
  return {
    nodes: 1 + l.nodes + r.nodes,
    leaves: l.leaves + r.leaves,
    depth: Math.max(l.depth, r.depth),
  };
}
