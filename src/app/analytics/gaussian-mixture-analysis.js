import { Matrix, EigenvalueDecomposition } from 'ml-matrix';
import { completeData, validateFeatures } from './data.js';
import { principalComponents } from './pca.js';
import { fitGaussianMixture, GMM_WORK_LIMIT } from './gaussian-mixture.js';

export function gaussianMixtureAnalysis(
  rows,
  options,
  budget = { work: 0, limit: GMM_WORK_LIMIT },
) {
  const keys = validateFeatures(options.features, 2),
    k = Number(options.k);
  const data = completeData(rows, keys, options.logCounts, options.datasetPreprocess);
  if (data.n < 20 || data.n > 10000)
    throw new Error('EMは全項目がそろう20〜10000曲で分析してください');
  const order = data.videos
    .map((video, i) => ({ video, i }))
    .sort((a, b) => String(a.video.id).localeCompare(String(b.video.id)))
    .map((v) => v.i);
  const videos = order.map((i) => data.videos[i]),
    pca = principalComponents(order.map((i) => data.values[i]));
  const settings = {
    covariance: options.gmmCovariance,
    regularization: Number(options.gmmRegularization),
    maxIterations: Number(options.gmmIterations),
    starts: Number(options.gmmStarts),
  };
  const model = fitGaussianMixture(pca.values, k, settings, budget);
  const comparison = [],
    warnings = [];
  let comparisonComplete = true;
  const maximum = Math.min(8, new Set(pca.values.map((v) => JSON.stringify(v))).size);
  const candidates = options.gmmCompare ? Array.from({ length: maximum }, (_, i) => i + 1) : [k];
  for (const count of candidates) {
    try {
      const result = count === k ? model : fitGaussianMixture(pca.values, count, settings, budget);
      comparison.push({
        k: count,
        bic: result.bic,
        aic: result.aic,
        logLikelihood: result.logLikelihood,
        parameters: result.parameters,
        converged: result.converged,
        iterations: result.iterations,
        failedStarts: result.attempts.filter((a) => a.error).length,
      });
    } catch (error) {
      if (error.code === 'GMM_WORK_LIMIT') {
        comparisonComplete = false;
        warnings.push(
          'k比較は計算量上限で中断しました。表示中のk=' +
            k +
            'のモデルと、完了した比較結果を残しています。未計算のkを含めた最適値ではありません。',
        );
        break;
      }
      comparison.push({ k: count, error: error.message });
    }
  }
  if (!comparison.some((row) => row.k === k))
    comparison.push({
      k,
      bic: model.bic,
      aic: model.aic,
      logLikelihood: model.logLikelihood,
      parameters: model.parameters,
      converged: model.converged,
      iterations: model.iterations,
      failedStarts: model.attempts.filter((a) => a.error).length,
    });
  comparison.sort((a, b) => a.k - b.k);
  const effective = Array.from({ length: k }, (_, g) =>
    model.responsibilities.reduce((sum, row) => sum + row[g], 0),
  );
  const groups = Array.from({ length: k }, (_, group) => ({
    group,
    count: model.labels.filter((label) => label === group).length,
    weight: model.weights[group],
    effective: effective[group],
    ids: videos.filter((_, i) => model.labels[i] === group).map((v) => v.id),
    profile: pca.kept.map((j, c) => ({ key: keys[j], z: model.means[group][c] })),
  }));
  const points = videos.map((video, i) => {
    const probabilities = model.responsibilities[i],
      maximum = Math.max(...probabilities),
      ranked = [...probabilities].sort((a, b) => b - a);
    const entropy =
      k > 1
        ? -probabilities.reduce((sum, v) => sum + (v > 0 ? v * Math.log(v) : 0), 0) / Math.log(k)
        : 0;
    return {
      ...video,
      x: pca.scores[i][0],
      y: pca.scores[i][1],
      group: model.labels[i],
      probabilities,
      maximum,
      margin: maximum - (ranked[1] ?? 0),
      entropy,
      logDensity: model.scores[i],
    };
  });
  if (!model.converged)
    warnings.push(
      '選択したEMモデルが未収束です。所属確率やBIC/AICは途中のパラメータによる参考値です。反復回数・正則化・グループ数を見直してください。',
    );
  const failed = model.attempts.filter((a) => a.error).length;
  if (failed)
    warnings.push(
      '初期化' +
        settings.starts +
        '回のうち' +
        failed +
        '回は数値上の問題で失敗し、完了した初期値の中から採用しました。',
    );
  if (model.history.some((value, i) => i && value < model.history[i - 1] - 1e-5))
    warnings.push(
      '正則化付きの反復で対数尤度が低下した箇所があります。初期値・正則化を変えた場合も確認してください。',
    );
  if (data.n < 100 || effective.some((v) => v < Math.max(5, pca.kept.length + 1)))
    warnings.push(
      '曲数または成分の有効曲数が少なく、推定が不安定になり得ます。グループ数を減らした結果も確認してください。',
    );
  if (groups.some((g) => !g.count))
    warnings.push(
      '最大所属確率で割り当てた曲が0件の成分があります。混合の重みと有効曲数も確認してください。',
    );
  const minimumVariances = model.covariances.map((cov) =>
    settings.covariance === 'diag'
      ? Math.min(...cov)
      : Math.min(
          ...new EigenvalueDecomposition(new Matrix(cov), { assumeSymmetric: true })
            .realEigenvalues,
        ),
  );
  const boundary = minimumVariances.some((v) => v <= settings.regularization * 1.01);
  if (boundary)
    warnings.push(
      '分散が正則化の値に近い成分があります。少数の曲への当てはめや分布の縮退に注意し、グループ数・正則化を変えて比較してください。',
    );
  return {
    method: 'clusters',
    clusterMethod: 'gmm',
    n: data.n,
    complete: data.n,
    missing: data.missing,
    sampled: 0,
    keys: pca.kept.map((j) => keys[j]),
    dropped: pca.dropped.map((j) => keys[j]),
    means: pca.kept.map((j) => pca.means[j]),
    scales: pca.kept.map((j) => pca.scales[j]),
    explained: pca.explained,
    groups,
    points,
    weights: model.weights,
    centers: model.means,
    covariances: model.covariances,
    minimumVariances,
    logLikelihood: model.logLikelihood,
    average: model.average,
    bic: model.bic,
    aic: model.aic,
    parameters: model.parameters,
    converged: model.converged,
    iterations: model.iterations,
    history: model.history,
    attempts: model.attempts,
    selectedStart: model.selectedStart,
    comparison,
    comparisonComplete,
    comparisonMaximum: maximum,
    work: budget.work,
    warnings,
  };
}
