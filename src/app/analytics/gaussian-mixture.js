import { kmeans } from './kmeans.js';

const LOG_2PI = Math.log(2 * Math.PI);
export const GMM_WORK_LIMIT = 150000000;
function fail(message, code = 'GMM_NUMERICAL') {
  const error = new Error(message);
  error.code = code;
  return error;
}
function charge(budget, amount) {
  budget.work += amount;
  if (budget.work > budget.limit)
    throw fail(
      'EMの計算量上限に達しました。曲数・グループ数・項目数・初期化回数を減らすか、対角共分散を選んでください',
      'GMM_WORK_LIMIT',
    );
}
function cholesky(matrix) {
  const p = matrix.length,
    L = Array.from({ length: p }, () => Array(p).fill(0));
  for (let i = 0; i < p; i++)
    for (let j = 0; j <= i; j++) {
      let value = matrix[i][j];
      for (let t = 0; t < j; t++) value -= L[i][t] * L[j][t];
      if (i === j) {
        if (!(value > 0) || !Number.isFinite(value))
          throw fail(
            '共分散が不安定です。正則化を大きくするか、対角共分散や少ないグループ数を選んでください',
          );
        L[i][j] = Math.sqrt(value);
      } else L[i][j] = value / L[j][j];
    }
  return L;
}
function prepare(model, covariance, p) {
  const { weights, means, covariances } = model,
    k = weights?.length;
  if (
    !k ||
    means?.length !== k ||
    covariances?.length !== k ||
    weights.some((v) => !Number.isFinite(v) || v <= 0) ||
    Math.abs(weights.reduce((a, b) => a + b, 0) - 1) > 1e-6 ||
    means.some((row) => row.length !== p || row.some((v) => !Number.isFinite(v)))
  )
    throw fail('混合モデルのパラメータが不正です');
  return weights.map((weight, g) => {
    const cov = covariances[g];
    if (covariance === 'diag') {
      if (cov.length !== p || cov.some((v) => !Number.isFinite(v) || v <= 0))
        throw fail('混合モデルの分散が不正です');
      return {
        constant:
          Math.log(weight) - 0.5 * (p * LOG_2PI + cov.reduce((sum, v) => sum + Math.log(v), 0)),
        variances: cov,
      };
    }
    if (
      cov.length !== p ||
      cov.some((row) => row.length !== p || row.some((v) => !Number.isFinite(v))) ||
      cov.some((row, i) =>
        row.some((v, j) => Math.abs(v - cov[j][i]) > 1e-8 * Math.max(1, Math.abs(v))),
      )
    )
      throw fail('混合モデルの共分散が不正です');
    const L = cholesky(cov);
    return {
      constant:
        Math.log(weight) - 0.5 * p * LOG_2PI - L.reduce((sum, row, j) => sum + Math.log(row[j]), 0),
      L,
    };
  });
}
/** Stable log-sum-exp; responsibilities describe this fitted model, not class certainty. */
export function gaussianExpectation(
  values,
  model,
  covariance = 'diag',
  budget = { work: 0, limit: GMM_WORK_LIMIT },
) {
  const p = values[0].length,
    k = model.weights.length,
    params = prepare(model, covariance, p);
  charge(budget, values.length * k * p * (covariance === 'full' ? p + 2 : 3));
  const scores = [],
    responsibilities = [];
  for (const row of values) {
    const logs = params.map((param, g) => {
      let distance = 0;
      if (covariance === 'diag')
        for (let j = 0; j < p; j++)
          distance += (row[j] - model.means[g][j]) ** 2 / param.variances[j];
      else {
        const solved = Array(p);
        for (let j = 0; j < p; j++) {
          let value = row[j] - model.means[g][j];
          for (let t = 0; t < j; t++) value -= param.L[j][t] * solved[t];
          solved[j] = value / param.L[j][j];
          distance += solved[j] ** 2;
        }
      }
      return param.constant - 0.5 * distance;
    });
    const max = Math.max(...logs);
    if (!Number.isFinite(max))
      throw fail(
        'EMの密度計算が数値範囲を超えました。対数変換・正則化・対象範囲を見直してください',
      );
    const exp = logs.map((v) => Math.exp(v - max)),
      sum = exp.reduce((a, b) => a + b, 0);
    responsibilities.push(exp.map((v) => v / sum));
    scores.push(max + Math.log(sum));
  }
  const logLikelihood = scores.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(logLikelihood)) throw fail('EMの対数尤度が数値範囲を超えました');
  return { responsibilities, scores, logLikelihood, average: logLikelihood / values.length };
}
/** Weighted population covariance, with a positive diagonal regularizer. */
export function gaussianMaximization(
  values,
  responsibilities,
  covariance = 'diag',
  regularization = 1e-4,
  budget = { work: 0, limit: GMM_WORK_LIMIT },
) {
  const n = values.length,
    p = values[0].length,
    k = responsibilities[0].length;
  charge(budget, n * k * p * (covariance === 'full' ? p + 2 : 3));
  const counts = Array(k).fill(0),
    means = Array.from({ length: k }, () => Array(p).fill(0));
  for (let i = 0; i < n; i++)
    for (let g = 0; g < k; g++) {
      const weight = responsibilities[i][g];
      counts[g] += weight;
      for (let j = 0; j < p; j++) means[g][j] += weight * values[i][j];
    }
  if (counts.some((v) => v < 1e-6 || !Number.isFinite(v)))
    throw fail(
      '有効な重みがほぼ0の成分ができました。グループ数を減らすか、初期化回数を増やしてください',
      'GMM_COLLAPSED',
    );
  means.forEach((row, g) => row.forEach((v, j) => (row[j] = v / counts[g])));
  const covariances = means.map((center, g) => {
    if (covariance === 'diag') {
      const variances = Array(p).fill(0);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < p; j++)
          variances[j] += responsibilities[i][g] * (values[i][j] - center[j]) ** 2;
      return variances.map((v) => v / counts[g] + regularization);
    }
    const cov = Array.from({ length: p }, () => Array(p).fill(0));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < p; j++)
        for (let t = 0; t <= j; t++)
          cov[j][t] +=
            responsibilities[i][g] * (values[i][j] - center[j]) * (values[i][t] - center[t]);
    for (let j = 0; j < p; j++)
      for (let t = 0; t <= j; t++) {
        const v = cov[j][t] / counts[g] + (j === t ? regularization : 0);
        cov[j][t] = v;
        cov[t][j] = v;
      }
    return cov;
  });
  return { weights: counts.map((v) => v / n), means, covariances };
}
export function mixtureParameterCount(k, p, covariance) {
  return k - 1 + k * p + k * (covariance === 'full' ? (p * (p + 1)) / 2 : p);
}
function canonical(model, evaluation) {
  const order = model.weights
    .map((_, i) => i)
    .sort((a, b) => {
      for (let j = 0; j < model.means[a].length; j++) {
        const d = model.means[a][j] - model.means[b][j];
        if (d) return d;
      }
      return a - b;
    });
  const probabilities = evaluation.responsibilities.map((row) => order.map((g) => row[g]));
  const labels = probabilities.map((row) =>
    row.reduce((best, value, g) => (value > row[best] ? g : best), 0),
  );
  return {
    ...model,
    weights: order.map((g) => model.weights[g]),
    means: order.map((g) => model.means[g]),
    covariances: order.map((g) => model.covariances[g]),
    ...evaluation,
    responsibilities: probabilities,
    labels,
  };
}
export function fitGaussianMixture(
  values,
  k,
  {
    covariance = 'diag',
    regularization = 1e-4,
    maxIterations = 200,
    starts = 3,
    seed = 517,
    tolerance = 1e-5,
    initialModel,
  } = {},
  budget = { work: 0, limit: GMM_WORK_LIMIT },
) {
  const n = values.length,
    p = values[0]?.length;
  if (
    n < 2 ||
    n > 10000 ||
    !p ||
    p > 11 ||
    values.some((row) => row.length !== p || row.some((v) => !Number.isFinite(v)))
  )
    throw fail('EMの学習データが不正です');
  if (!Number.isInteger(k) || k < 1 || k > 8 || k > n)
    throw fail('EMのグループ数は1〜8にしてください');
  if (
    !['diag', 'full'].includes(covariance) ||
    !Number.isFinite(regularization) ||
    regularization < 1e-6 ||
    regularization > 1
  )
    throw fail('共分散の種類と正則化（0.000001〜1）を確認してください');
  if (
    !Number.isInteger(maxIterations) ||
    maxIterations < 1 ||
    maxIterations > 500 ||
    !Number.isInteger(starts) ||
    starts < 1 ||
    starts > 5 ||
    !Number.isFinite(tolerance) ||
    tolerance <= 0
  )
    throw fail('EMの反復・初期化設定が不正です');
  if (new Set(values.map((row) => JSON.stringify(row))).size < k)
    throw fail('異なる特徴を持つ曲の数よりグループ数が多いため、グループ数を減らしてください');
  if (initialModel && (starts !== 1 || initialModel.weights.length !== k))
    throw fail('固定初期値は1回の初期化で指定してください');
  let best = null;
  const attempts = [];
  for (let run = 0; run < starts; run++) {
    try {
      let model = initialModel;
      if (!model) {
        const initialized = kmeans(values, k, {
          starts: 1,
          maxIterations: 30,
          seed: seed + 101 * run,
          onWork: (work) => charge(budget, work),
        });
        model = gaussianMaximization(
          values,
          initialized.labels.map((label) =>
            Array.from({ length: k }, (_, g) => (g === label ? 1 : 0)),
          ),
          covariance,
          regularization,
          budget,
        );
      }
      let evaluation = gaussianExpectation(values, model, covariance, budget),
        converged = false,
        iterations = 0;
      const history = [evaluation.average];
      for (let i = 0; i < maxIterations; i++) {
        const next = gaussianMaximization(
          values,
          evaluation.responsibilities,
          covariance,
          regularization,
          budget,
        );
        const assessed = gaussianExpectation(values, next, covariance, budget);
        const change = assessed.average - evaluation.average;
        model = next;
        evaluation = assessed;
        iterations = i + 1;
        history.push(evaluation.average);
        if (Math.abs(change) < tolerance) {
          converged = true;
          break;
        }
      }
      const result = {
        ...canonical(model, evaluation),
        converged,
        iterations,
        history,
        selectedStart: run + 1,
      };
      attempts.push({ start: run + 1, converged, iterations, average: evaluation.average });
      if (!best || result.logLikelihood > best.logLikelihood) best = result;
    } catch (error) {
      if (error.code === 'GMM_WORK_LIMIT') throw error;
      if (!['GMM_COLLAPSED', 'GMM_NUMERICAL'].includes(error.code)) throw error;
      attempts.push({ start: run + 1, error: error.message });
    }
  }
  if (!best)
    throw fail(
      'どの初期値でもEMを安定して計算できませんでした。正則化を大きくするか、グループ数・項目を減らしてください',
    );
  const parameters = mixtureParameterCount(k, p, covariance);
  return {
    ...best,
    attempts,
    parameters,
    bic: parameters * Math.log(n) - 2 * best.logLikelihood,
    aic: 2 * parameters - 2 * best.logLikelihood,
  };
}
