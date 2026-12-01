export const SVM_WORK_LIMIT = 300000000;
function charge(budget, amount) {
  budget.work += amount;
  if (budget.work > budget.limit)
    throw new Error('SVMの計算量上限に達しました。曲数・項目数・分割数を減らしてください');
}
export function svmKernel(a, b, kernel, gamma) {
  let value = 0;
  if (kernel === 'linear') {
    for (let j = 0; j < a.length; j++) value += a[j] * b[j];
  } else {
    for (let j = 0; j < a.length; j++) value += (a[j] - b[j]) ** 2;
    value = Math.exp(-gamma * value);
  }
  if (!Number.isFinite(value)) throw new Error('SVMのカーネル計算が数値範囲を超えました');
  return value;
}
/** C-SVC with unpenalized intercept. Pairwise dual ascent preserves sum(beta)=0.
 * beta_i = y_i * alpha_i; gradient_i = y_i - (K beta)_i.
 */
export function fitSvm(
  values,
  labels,
  { C = 1, kernel = 'linear', gamma = 'auto', maxIterations = 30000, tolerance = 0.001 } = {},
  budget = { work: 0, limit: SVM_WORK_LIMIT },
) {
  const n = values.length,
    p = values[0]?.length || 0;
  if (
    n < 2 ||
    n > 2000 ||
    p > 51 ||
    labels.length !== n ||
    values.some((row) => row.length !== p || row.some((v) => !Number.isFinite(v))) ||
    labels.some((y) => ![0, 1].includes(y)) ||
    !labels.includes(0) ||
    !labels.includes(1)
  )
    throw new Error('SVMには対象・対象外の両方を含む2〜2000曲の有効なデータが必要です');
  if (!Number.isFinite(C) || C < 0.001 || C > 1000)
    throw new Error('Cは0.001〜1000の数値にしてください');
  if (!['linear', 'rbf'].includes(kernel)) throw new Error('SVMのカーネルを選択してください');
  const effectiveGamma = gamma === 'auto' ? 1 / Math.max(1, p) : Number(gamma);
  if (!Number.isFinite(effectiveGamma) || effectiveGamma <= 0 || effectiveGamma > 1000)
    throw new Error('gammaは0より大きく1000以下にしてください');
  if (
    !Number.isInteger(maxIterations) ||
    maxIterations < 1 ||
    maxIterations > 100000 ||
    !Number.isFinite(tolerance) ||
    tolerance <= 0 ||
    tolerance > 1
  )
    throw new Error('SVMの更新回数・収束設定が不正です');
  charge(budget, ((n * (n + 1)) / 2) * Math.max(p, 1));
  const gram = new Float64Array(n * n),
    beta = new Float64Array(n);
  const y = labels.map((label) => (label ? 1 : -1)),
    gradient = Float64Array.from(y);
  const lower = y.map((label) => (label > 0 ? 0 : -C));
  const upper = y.map((label) => (label > 0 ? C : 0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      const value = svmKernel(values[i], values[j], kernel, effectiveGamma);
      gram[i * n + j] = value;
      gram[j * n + i] = value;
    }
  const epsilon = Math.min(1e-10, C * 1e-8);
  function bounds() {
    let maximum = -Infinity,
      minimum = Infinity,
      up = -1;
    for (let i = 0; i < n; i++) {
      if (beta[i] < upper[i] - epsilon && gradient[i] > maximum) {
        maximum = gradient[i];
        up = i;
      }
      if (beta[i] > lower[i] + epsilon) minimum = Math.min(minimum, gradient[i]);
    }
    return { maximum, minimum, up, gap: Math.max(0, maximum - minimum) };
  }
  let iterations = 0,
    stalled = false;
  for (; iterations < maxIterations;) {
    charge(budget, 4 * n);
    const { up: i, gap } = bounds();
    if (gap <= tolerance) break;
    let selected = -1,
      step = 0,
      bestGain = 0;
    for (let j = 0; j < n; j++) {
      if (j === i || beta[j] <= lower[j] + epsilon) continue;
      const difference = gradient[i] - gradient[j];
      if (difference <= 0) continue;
      const limit = Math.min(upper[i] - beta[i], beta[j] - lower[j]);
      const curvature = Math.max(0, gram[i * n + i] + gram[j * n + j] - 2 * gram[i * n + j]);
      const delta = curvature > 1e-12 ? Math.min(limit, difference / curvature) : limit;
      const gain = difference * delta - 0.5 * curvature * delta * delta;
      if (gain > bestGain) {
        selected = j;
        step = delta;
        bestGain = gain;
      }
    }
    if (selected < 0 || !(step > 0)) {
      stalled = true;
      break;
    }
    beta[i] += step;
    beta[selected] -= step;
    charge(budget, 3 * n);
    for (let t = 0; t < n; t++) gradient[t] -= step * (gram[t * n + i] - gram[t * n + selected]);
    iterations++;
  }
  const active = Array.from(beta)
    .map((value, i) => (value !== 0 ? i : -1))
    .filter((i) => i >= 0);
  // Refresh the gradient before reporting convergence and primal/dual diagnostics.
  charge(budget, n * Math.max(1, active.length));
  for (let i = 0; i < n; i++)
    gradient[i] = y[i] - active.reduce((sum, j) => sum + beta[j] * gram[i * n + j], 0);
  const final = bounds();
  const free = active.filter((i) => beta[i] > lower[i] + epsilon && beta[i] < upper[i] - epsilon);
  const intercept = free.length
    ? free.reduce((sum, i) => sum + gradient[i], 0) / free.length
    : (final.maximum + final.minimum) / 2;
  let normSquared = 0,
    alphaSum = 0,
    hinge = 0;
  for (let i = 0; i < n; i++) {
    normSquared += beta[i] * (y[i] - gradient[i]);
    alphaSum += Math.abs(beta[i]);
    hinge += Math.max(0, 1 - y[i] * (y[i] - gradient[i] + intercept));
  }
  normSquared = Math.max(0, normSquared);
  const dual = alphaSum - normSquared / 2,
    primal = normSquared / 2 + C * hinge;
  const weights =
    kernel === 'linear'
      ? Array.from({ length: p }, (_, j) =>
          active.reduce((sum, i) => sum + beta[i] * values[i][j], 0),
        )
      : null;
  if (![intercept, primal, dual, final.gap].every(Number.isFinite))
    throw new Error('SVMの解が数値範囲を超えました。項目やCを見直してください');
  return {
    kernel,
    C,
    gamma: effectiveGamma,
    intercept,
    weights,
    iterations,
    converged: !stalled && final.gap <= tolerance,
    kktGap: final.gap,
    primal,
    dual,
    dualityGap: Math.max(0, primal - dual),
    equalityResidual: Array.from(beta).reduce((sum, v) => sum + v, 0),
    support: active.map((i) => ({
      index: i,
      values: [...values[i]],
      beta: beta[i],
      alpha: Math.abs(beta[i]),
      label: labels[i],
    })),
  };
}
export function svmDecision(model, vector, budget = { work: 0, limit: SVM_WORK_LIMIT }) {
  charge(budget, Math.max(1, vector.length) * (model.weights ? 1 : model.support.length));
  const score =
    model.intercept +
    (model.weights
      ? model.weights.reduce((sum, w, j) => sum + w * vector[j], 0)
      : model.support.reduce(
          (sum, s) => sum + s.beta * svmKernel(s.values, vector, model.kernel, model.gamma),
          0,
        ));
  if (!Number.isFinite(score)) throw new Error('SVMの判定値が数値範囲を超えました');
  return score;
}
