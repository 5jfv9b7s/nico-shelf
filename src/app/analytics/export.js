import { csvCell } from '../csv-export.js';
import { forestCsvRows } from './forest-export.js';
import { metricLabel, ANALYSIS_METHODS } from './data.js';

export function analysisCsv(result) {
  const label = (key) =>
    metricLabel(key, result.options.logCounts, result.options.datasetPreprocess);
  const lines = [
    ['分析', ANALYSIS_METHODS[result.method]],
    ['対象曲数', result.n],
    [
      'マイリストID',
      result.options.playlists?.length
        ? result.options.playlists.join(' / ')
        : result.options.playlist || 'すべて',
    ],
    ['歌唱者', result.options.voice || 'すべて'],
    [
      '欠損除外',
      result.method === 'rules'
        ? '曲は残す・欠損属性には項目を作らない'
        : (result.missing ?? 'ペアごと'),
    ],
    [
      '件数の対数変換',
      ['tree', 'forest'].includes(result.method) && !result.options.datasetPreprocess
        ? 'なし（元の数値）'
        : result.method === 'rules'
          ? 'なし（元の数値を区間化）'
          : result.options.logCounts
            ? 'ln(1+x)'
            : 'なし',
    ],
  ];
  if (result.method === 'correlation') {
    lines.push(
      ['相関方式', result.ranked ? 'Spearman' : 'Pearson'],
      ['項目1', '項目2', '相関係数', '有効曲数'],
    );
    result.keys.forEach((key, i) =>
      result.keys.forEach((other, j) => {
        if (j >= i)
          lines.push([label(key), label(other), result.cells[i][j].r, result.cells[i][j].n]);
      }),
    );
  } else if (result.method === 'regression' || result.method === 'multiple') {
    lines.push(
      ['目的変数', label(result.target)],
      ['R²（使用曲への当てはまり）', result.r2],
      ['調整済みR²', result.adjustedR2],
      ['RMSE（分析尺度）', result.rmse],
      ['残差自由度', result.df],
      ['95%区間のt臨界値', result.critical95],
      ['項目', '係数', '標準誤差', '95%区間 下限', '95%区間 上限', '標準化係数', 'VIF'],
    );
    result.coefficients.forEach((c, i) =>
      lines.push([
        i ? label(result.keys[i - 1]) : '切片',
        c.value,
        c.se,
        c.ciLow,
        c.ciHigh,
        c.beta,
        c.vif,
      ]),
    );
    lines.push([], ['動画ID', 'タイトル', '実測（分析尺度）', '当てはめ値（分析尺度）', '残差']);
    result.points.forEach((p) => lines.push([p.id, p.title, p.y, p.fitted, p.residual]));
  } else if (result.method === 'pca') {
    lines.push(['主成分', '固有値', '寄与率']);
    result.explained.forEach((v, i) => lines.push(['PC' + (i + 1), result.eigenvalues[i], v]));
    lines.push([], ['項目', 'PC1重み', 'PC2重み', 'PC1負荷量', 'PC2負荷量']);
    result.keys.forEach((key, j) =>
      lines.push([
        label(key),
        result.vectors[0][j],
        result.vectors[1][j],
        ...result.loadings[j].slice(0, 2),
      ]),
    );
    lines.push([], ['動画ID', 'タイトル', 'PC1得点', 'PC2得点']);
    result.points.forEach((p) => lines.push([p.id, p.title, p.x, p.y]));
  } else if (result.method === 'factor') {
    const names = Array.from({ length: result.count }, (_, i) => 'F' + (i + 1));
    lines.push(
      ['抽出法', '最尤法（Gaussian common-factor model）'],
      ['標準化', '母標準偏差（ddof=0）・全項目がそろう曲だけ使用'],
      ['因子数', result.count],
      [
        '回転',
        result.options.factorRotation === 'varimax' ? 'Varimax（直交・Kaiser正規化なし）' : 'なし',
      ],
      ['最大反復', result.options.factorIterations],
      ['最尤法の収束', result.converged ? 'はい' : 'いいえ'],
      ['反復回数', result.iterations],
      ['回転の収束', result.rotationConverged ? 'はい' : 'いいえ'],
      ['回転の反復回数', result.rotationIterations],
      ['モデルの自由度', result.df],
      ['相関の再現誤差（対角以外のRMSR）', result.rmsr],
      ['相関行列の条件数', result.condition],
      ['値が一定・ほぼ一定で除外した項目', result.dropped.map(label).join(' / ')],
      ...result.warnings.map((w) => ['注意', w]),
      [],
      [
        '項目',
        ...names,
        '共通性（負荷量二乗和）',
        '独自分散（Ψ）',
        '変換後の平均',
        '変換後の母標準偏差',
      ],
      ...result.keys.map((key, j) => [
        label(key),
        ...result.loadings[j],
        result.communalities[j],
        result.noise[j],
        result.means[j],
        result.scales[j],
      ]),
      [],
      ['因子', '負荷量二乗和', '二乗和／項目数'],
      ...result.sums.map((v, i) => [names[i], v, result.shares[i]]),
      [],
      ['元の相関行列の固有値（共通因子の説明量ではない）', '値'],
      ...result.eigenvalues.map((v, i) => [i + 1, v]),
      [],
      ['項目1', '項目2', '観測相関', 'モデルの再現共分散', '残差（観測−モデル）'],
      ...result.keys.flatMap((key, i) =>
        result.keys
          .slice(i)
          .map((other, j) => [
            label(key),
            label(other),
            result.correlation[i][i + j],
            result.reproduced[i][i + j],
            result.residuals[i][i + j],
          ]),
      ),
      [],
      ['項目', ...names.map((name) => name + ' 得点の係数（標準化後）')],
      ...result.keys.map((key, j) => [label(key), ...result.scoreWeights[j]]),
      [],
      ['動画ID', 'タイトル', ...names.map((name) => name + ' 推定因子得点')],
      ...result.points.map((p) => [p.id, p.title, ...p.scores]),
      [],
      ['反復', '1曲あたり対数尤度'],
      ...result.logLikelihood.map((v, i) => [i + 1, v]),
      [
        '注意',
        '係数は因果効果ではない。因子得点はモデルによる推定で音の類似度や曲の評価ではない。p値・信頼区間は未算出',
      ],
    );
  } else if (result.method === 'tree') {
    lines.push(
      ['分類対象', result.target.label],
      ['分類対象の種類', result.target.kind],
      ['分類対象マイリストID', result.target.playlistId],
      ['対象', result.positive],
      ['対象外', result.negative],
      ['分岐基準', result.options.treeCriterion],
      ['最大深さ', result.options.treeDepth],
      ['最小葉件数', result.options.treeMinLeaf],
      ['枝刈りα', result.options.treeAlpha],
      ['評価', '各曲を学習から外して1回ずつ予測する層化交差検証'],
      ['分割数', result.folds],
      ['補完と分類項目の選択', '各分割の学習用データだけで決定'],
      ['数値の欠損', '学習用の中央値で補完'],
      [
        '分類項目の上限',
        result.options.datasetPreprocess
          ? JSON.stringify(result.options.datasetPreprocess)
          : '学習用で3回以上観測した頻度上位40個',
      ],
      ['対象を直接定義するため除外した項目', result.blocked.join(' / ')],
      ['全曲の木で欠損のみ・一定値のため除外した項目', result.dropped.join(' / ')],
      ...result.warnings.map((w) => ['注意', w]),
      ['指標', '交差検証', '学習用の多数派による基準'],
      ...['accuracy', 'balancedAccuracy', 'precision', 'recall', 'specificity', 'f1'].map((key) => [
        key,
        result.metrics[key],
        result.baseline[key],
      ]),
      [],
      ['混同行列', '予測：対象', '予測：対象外'],
      ['実際：対象', result.metrics.tp, result.metrics.fn],
      ['実際：対象外', result.metrics.fp, result.metrics.tn],
      [],
      ['分割', '学習曲数', '評価曲数', '説明項目数', '正解率', '対象の再現率'],
      ...result.foldResults.map((f) => [
        f.fold,
        f.trainN,
        f.testN,
        f.features,
        f.metrics.accuracy,
        f.metrics.recall,
      ]),
      [],
      [
        '動画ID',
        'タイトル',
        '実際の分類（1=対象）',
        '交差検証の予測',
        '評価用の分割',
        '交差検証の葉内対象割合',
        '多数派による予測',
      ],
      ...result.predictions.map((p) => [
        p.id,
        p.title,
        p.actual,
        p.predicted,
        p.fold,
        p.score,
        p.baseline,
      ]),
      [],
      ['全曲で作った説明用の木（上の評価とは別）'],
      [
        'ノードID',
        '深さ',
        '曲数',
        '対象',
        '対象外',
        '予測',
        '葉内対象割合',
        '分岐項目',
        '境界（以下が左）',
        '左ノード',
        '右ノード',
        '動画ID（JSON）',
      ],
      ...result.nodes.map((node) => [
        node.id,
        node.depth,
        node.n,
        node.positive,
        node.negative,
        node.prediction,
        node.score,
        node.label || '葉',
        node.threshold ?? '',
        node.left?.id ?? '',
        node.right?.id ?? '',
        JSON.stringify(node.ids),
      ]),
      [],
      ['全曲の木の説明項目', '種類', '単位', '補完の中央値'],
      ...result.features.map((f) => [f.label, f.type, f.unit || '', f.median ?? '']),
    );
  } else if (result.method === 'logistic') {
    lines.push(
      ['分類対象', result.target.label],
      ['分類対象の種類', result.target.kind],
      ['分類対象マイリストID', result.target.playlistId],
      ['対象', result.positive],
      ['対象外', result.negative],
      ['L2正則化λ', result.options.logisticLambda],
      ['目的関数', '平均LogLoss + λ/2 × 係数の二乗和（切片を除く）'],
      ['分類閾値（以上を対象）', result.options.logisticCutoff],
      ['最大反復回数', result.options.logisticIterations],
      ['評価', '各曲を学習から外して1回ずつ予測する層化交差検証'],
      ['分割数', result.folds],
      [
        '前処理',
        result.options.datasetPreprocess
          ? '各分割の学習用だけで前処理を決定：' + JSON.stringify(result.options.datasetPreprocess)
          : '中央値補完・分類項目選択・標準化は各分割の学習用だけで決定。分類項目は3回以上観測した頻度上位40個',
      ],
      ['対象を直接定義するため除外した項目', result.blocked.join(' / ')],
      ['全曲のモデルで欠損のみ・一定値のため除外した項目', result.dropped.join(' / ')],
      ...result.warnings.map((w) => ['注意', w]),
      ['指標', '交差検証', '学習用の多数派／対象割合による基準'],
      ...['accuracy', 'balancedAccuracy', 'precision', 'recall', 'specificity', 'f1'].map((key) => [
        key,
        result.metrics[key],
        result.baseline[key],
      ]),
      ...['auc', 'logLoss', 'brier'].map((key) => [
        key,
        result.probability[key],
        result.baselineProbability[key],
      ]),
      [],
      ['混同行列', '予測：対象', '予測：対象外'],
      ['実際：対象', result.metrics.tp, result.metrics.fn],
      ['実際：対象外', result.metrics.fp, result.metrics.tn],
      [],
      ['分割', '学習曲数', '評価曲数', '項目数', '反復', '収束', '正解率', 'LogLoss', 'ROC-AUC'],
      ...result.foldResults.map((f) => [
        f.fold,
        f.trainN,
        f.testN,
        f.features,
        f.iterations,
        f.converged ? 'はい' : 'いいえ',
        f.metrics.accuracy,
        f.probability.logLoss,
        f.probability.auc,
      ]),
      [],
      [
        '動画ID',
        'タイトル',
        '実際（1=対象）',
        '交差検証の予測',
        '分割',
        '交差検証の対象確率',
        '多数派の予測',
        '学習用の対象割合',
      ],
      ...result.predictions.map((p) => [
        p.id,
        p.title,
        p.actual,
        p.predicted,
        p.fold,
        p.score,
        p.baseline,
        p.baselineScore,
      ]),
      [],
      [
        '予測確率帯の下端（含む）',
        '上端（1以外は含まない）',
        '曲数',
        '平均予測確率',
        '実際の対象割合',
      ],
      ...result.probability.bins.map((b) => [b.low, b.high, b.n, b.mean, b.actual]),
      [],
      ['全曲で別途作った説明用モデル（上の評価とは別）'],
      ['切片（標準化後）', result.intercept],
      ['収束', result.converged ? 'はい' : 'いいえ'],
      ['反復', result.iterations],
      ['勾配の最大絶対値', result.gradientNorm],
      [
        '項目',
        '種類',
        '単位',
        '標準化係数',
        'オッズ比の比較単位',
        '比較用係数',
        'オッズ比',
        '変換後の平均',
        '変換後の母標準偏差',
        '変換前の補完中央値',
      ],
      ...result.coefficients.map((c) => [
        c.label,
        c.type,
        c.unit || '',
        c.coefficient,
        c.type === 'category' ? '未観測→観測' : '分析尺度で+1標準偏差',
        c.comparison,
        c.oddsRatio,
        c.mean,
        c.scale,
        c.median ?? '',
      ]),
      [
        '注意',
        '正則化した関連を示す係数。因果効果・確率の倍率・重要度順位ではない。p値・信頼区間は未算出',
      ],
    );
  } else if (result.method === 'forest') {
    lines.push(...forestCsvRows(result));
  } else if (result.method === 'svm') {
    lines.push(
      ['分類対象', result.target.label],
      ['分類対象の種類', result.target.kind],
      ['分類対象マイリストID', result.target.playlistId],
      ['対象', result.positive],
      ['対象外', result.negative],
      ['カーネル', result.model.kernel],
      ['C', result.model.C],
      ['gamma（RBFのみ）', result.model.kernel === 'rbf' ? result.model.gamma : '未使用'],
      ['最大学習更新', result.options.svmIterations],
      ['評価', '各曲を学習から外して1回ずつ予測する層化交差検証'],
      ['分割数', result.folds],
      ['前処理', '補完中央値・分類項目選択・標準化は各分割の学習用だけで決定'],
      ['判定', '判定値0以上は対象、0未満は対象外。確率ではない'],
      ['対象から直接分かるため除外', result.blocked.join(' / ')],
      ['全曲のモデルで欠損のみ・一定値のため除外', result.dropped.join(' / ')],
      ...result.warnings.map((w) => ['注意', w]),
      ['指標', '交差検証', '学習用の多数派による基準'],
      ...['accuracy', 'balancedAccuracy', 'precision', 'recall', 'specificity', 'f1'].map((key) => [
        key,
        result.metrics[key],
        result.baseline[key],
      ]),
      [],
      ['混同行列', '予測：対象', '予測：対象外'],
      ['実際：対象', result.metrics.tp, result.metrics.fn],
      ['実際：対象外', result.metrics.fp, result.metrics.tn],
      [],
      [
        '分割',
        '学習曲',
        '評価曲',
        '項目数',
        'サポートベクトル',
        '更新',
        '収束',
        'KKT残差',
        'gamma',
      ],
      ...result.foldResults.map((f) => [
        f.fold,
        f.trainN,
        f.testN,
        f.features,
        f.support,
        f.updates,
        f.converged ? 'はい' : 'いいえ',
        f.kktGap,
        f.gamma,
      ]),
      [],
      [
        '動画ID',
        'タイトル',
        '実際（1=対象）',
        '交差検証の予測',
        '分割',
        '判定値（確率ではない）',
        '多数派の予測',
      ],
      ...result.predictions.map((p) => [
        p.id,
        p.title,
        p.actual,
        p.predicted,
        p.fold,
        p.score,
        p.baseline,
      ]),
      [],
      ['全曲で別途学習した説明用モデル（上の評価とは別）'],
      ['収束', result.model.converged ? 'はい' : 'いいえ'],
      ['更新', result.model.updates],
      ['切片', result.model.intercept],
      ['KKT残差', result.model.kktGap],
      ['主問題目的関数', result.model.primal],
      ['双対問題目的関数', result.model.dual],
      ['主双対ギャップ', result.model.dualityGap],
      ['等式制約の残差', result.model.equalityResidual],
      [],
      [
        '説明用サポートベクトルID',
        'タイトル',
        '実際（1=対象）',
        'α',
        '判定値',
        '符号付きマージン',
        ...result.features.map((f) => f.label + ' 標準化座標'),
      ],
      ...result.support.map((s) => [
        s.id,
        s.title,
        s.actual,
        s.alpha,
        s.score,
        s.margin,
        ...s.values,
      ]),
      [],
      [
        '項目',
        '種類',
        '標準化係数（線形のみ）',
        '比較用係数（線形のみ）',
        '変換後の平均',
        '変換後の母標準偏差',
        '変換前の補完中央値',
      ],
      ...result.features.map((f, i) => [
        f.label,
        f.type,
        result.coefficients[i]?.coefficient ?? '',
        result.coefficients[i]?.comparison ?? '',
        f.mean,
        f.scale,
        f.median ?? '',
      ]),
      [
        '注意',
        '判定値は確率ではない。全曲のサポートベクトルと交差検証の予測は別。係数は因果効果・重要度順位ではない',
      ],
    );
  } else if (result.method === 'rules') {
    lines.push(
      ['方式', result.mode === 'apriori' ? 'Apriori' : '簡易分析'],
      ['分類根拠のある曲数', result.classified],
      ['省略項目数', result.omittedItems],
      ['使用属性', result.dataset.fields.join(' / ')],
      ['最大項目集合サイズ（左右の合計）', result.maximum],
      ['探索完了サイズ', result.completeSize],
      ['探索状態', result.partial ? '上限到達・部分結果' : '完了'],
      ...result.warnings.map((w) => ['注意', w]),
      ['最低共起曲数', result.minCount],
      ['最低支持度', result.options.support],
      ['最低確信度', result.options.confidence],
      ['最低リフト', result.minLift],
      ['リフトの比較', result.mode === 'apriori' ? '以上' : '超'],
      ['結論部に含む属性', result.options.ruleConsequentField || '指定なし'],
      ['結論部に含む項目キー', result.options.ruleConsequentItem || '指定なし'],
      ['再生数の区切り', result.dataset.bins.views.join(',')],
      ['投稿年の区切り', result.dataset.bins.published.join(',')],
      ['動画時間の区切り（秒）', result.dataset.bins.duration.join(',')],
      ['該当ルール数（生成済みの範囲）', result.totalRules],
      ['表示上限', result.limit],
      ['表示ルール数', result.rules.length],
      [
        'ルールの並べ順',
        result.sort === 'lift'
          ? 'リフトが高い順'
          : result.sort === 'confidence'
            ? '確信度が高い順'
            : '共起曲数が多い順',
      ],
      [
        '条件A',
        '結論B',
        '共起曲数',
        '支持度',
        '確信度',
        'リフト',
        '条件Aの曲数',
        '結論Bの曲数',
        '条件Aの項目（JSON）',
        '結論Bの項目（JSON）',
        '該当動画ID（JSON）',
      ],
    );
    result.rules.forEach((r) =>
      lines.push([
        r.from,
        r.to,
        r.count,
        r.support,
        r.confidence,
        r.lift,
        r.fromCount,
        r.toCount,
        JSON.stringify(r.fromItems),
        JSON.stringify(r.toItems),
        JSON.stringify(r.ids),
      ]),
    );
  } else if (result.method === 'clusters' && result.clusterMethod === 'gmm') {
    const k = result.groups.length,
      names = result.groups.map((g) => '群' + (g.group + 1));
    lines.push(
      ['方法', 'EM（混合ガウスモデル）'],
      ['共分散', result.options.gmmCovariance],
      ['グループ数', k],
      ['標準化', '標本平均0・標本標準偏差1。全項目がそろう曲だけ使用'],
      ['分散の正則化', result.options.gmmRegularization],
      ['初期化回数', result.options.gmmStarts],
      ['初期シード', 517],
      ['採用した初期化', result.selectedStart],
      ['最大反復', result.options.gmmIterations],
      ['反復', result.iterations],
      ['収束', result.converged ? 'はい' : 'いいえ'],
      ['対数尤度', result.logLikelihood],
      ['1曲あたり対数尤度', result.average],
      ['パラメータ数', result.parameters],
      ['BIC', result.bic],
      ['AIC', result.aic],
      ['k比較', result.options.gmmCompare ? '1〜' + result.comparisonMaximum : '表示中のkのみ'],
      [
        'k比較の計算状態',
        result.comparisonComplete
          ? '範囲の計算完了（各行のエラー・収束も確認）'
          : '計算量上限・部分結果',
      ],
      ...result.warnings.map((w) => ['注意', w]),
      [],
      [
        '群',
        '最大所属確率による割当曲数',
        '混合の重み',
        '有効曲数（責務の合計）',
        ...result.keys.map(label),
      ],
      ...result.groups.map((g) => [
        g.group + 1,
        g.count,
        g.weight,
        g.effective,
        ...g.profile.map((p) => p.z),
      ]),
      [],
      ['群', '成分内の最小分散方向（共分散の最小固有値）'],
      ...result.minimumVariances.map((v, g) => [g + 1, v]),
      [],
      ['群', '項目1', '項目2', '標準化尺度の共分散（正則化込み）'],
      ...result.groups.flatMap((g) =>
        result.keys.flatMap((key, i) =>
          result.keys
            .slice(i)
            .map((other, j) => [
              g.group + 1,
              label(key),
              label(other),
              result.options.gmmCovariance === 'diag'
                ? j === 0
                  ? result.covariances[g.group][i]
                  : 0
                : result.covariances[g.group][i][i + j],
            ]),
        ),
      ),
      [],
      ['項目', '変換後の平均', '変換後の標本標準偏差'],
      ...result.keys.map((key, j) => [label(key), result.means[j], result.scales[j]]),
      [],
      [
        '動画ID',
        'タイトル',
        '最大の群',
        ...names.map((name) => name + ' 所属確率（モデル内の責務）'),
        '最大所属確率',
        '2番目に大きい所属確率との差',
        '正規化エントロピー',
        '標準化尺度の対数密度',
        '表示用PC1',
        '表示用PC2',
      ],
      ...result.points.map((p) => [
        p.id,
        p.title,
        p.group + 1,
        ...p.probabilities,
        p.maximum,
        p.margin,
        p.entropy,
        p.logDensity,
        p.x,
        p.y,
      ]),
      [],
      ['k', 'BIC', 'AIC', '対数尤度', 'パラメータ数', '収束', '初期化失敗回数', 'エラー'],
      ...result.comparison.map((c) => [
        c.k,
        c.bic ?? '',
        c.aic ?? '',
        c.logLikelihood ?? '',
        c.parameters ?? '',
        c.error ? '計算失敗' : c.converged ? 'はい' : 'いいえ',
        c.failedStarts ?? '',
        c.error ?? '',
      ]),
      [],
      ['初期化', '1曲あたり対数尤度', '反復', '収束', 'エラー'],
      ...result.attempts.map((a) => [
        a.start,
        a.average ?? '',
        a.iterations ?? '',
        a.error ? '計算失敗' : a.converged ? 'はい' : 'いいえ',
        a.error ?? '',
      ]),
      [],
      ['採用モデルの更新回数（0=初期値）', '1曲あたり対数尤度'],
      ...result.history.map((v, i) => [i, v]),
      [
        '注意',
        '所属確率は選んだ数値と推定モデル内の責務。実際のジャンルや分類が正しい確率ではない。BIC/AICは同じ曲・項目・変換・共分散設定で比較する',
      ],
    );
  } else {
    lines.push(
      ['方法', result.clusterMethod],
      ['完全データ曲数', result.complete],
      ['標本外', result.sampled],
      ['動画ID', 'タイトル', 'グループ', '表示用PC1', '表示用PC2'],
    );
    result.points.forEach((p) => lines.push([p.id, p.title, p.group + 1, p.x, p.y]));
    lines.push([], ['グループ', '曲数', '項目', '標準化平均']);
    result.groups.forEach((g) =>
      g.profile.forEach((p) => lines.push([g.group + 1, g.count, label(p.key), p.z])),
    );
    lines.push(
      [],
      ['k比較の対象曲数', result.n],
      ['シルエットの評価曲数', result.silhouetteN],
      ['k', '群内平方和', 'シルエット係数', '最小群', '最大群', '収束'],
    );
    result.comparison.forEach((row) =>
      lines.push([
        row.k,
        row.inertia,
        row.silhouette,
        row.minSize,
        row.maxSize,
        row.converged === null ? '対象外' : row.converged ? 'はい' : 'いいえ',
      ]),
    );
  }
  // Trusted numeric outputs stay numeric; untrusted text keeps formula protection.
  return (
    '\uFEFF' +
    lines
      .map((line) =>
        line
          .map((v) => (typeof v === 'number' && Number.isFinite(v) ? String(v) : csvCell(v)))
          .join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}

function ruleDataset(result) {
  if (result.method !== 'rules' || !result.dataset)
    throw new Error('先に相関ルールを分析してください');
  return result.dataset;
}

function sourceLabels(dataset) {
  const labels = dataset.items.map((item) => item.label);
  // ARFF requires distinct attribute names, even for adversarial playlist names.
  return new Set(labels).size === labels.length
    ? labels
    : labels.map((label, i) => 'item' + (i + 1) + ' ' + label);
}

/** Observed presence only. A CSV 0 means no observed item, including missing metadata. */
export function ruleSourceCsv(result) {
  const dataset = ruleDataset(result);
  const lines = [['動画ID', 'タイトル', ...sourceLabels(dataset)]];
  for (const transaction of dataset.transactions) {
    const present = new Set(transaction.items);
    lines.push([
      transaction.id,
      transaction.title,
      ...dataset.items.map((_, i) => (present.has(i) ? 1 : 0)),
    ]);
  }
  return (
    '\uFEFF' +
    lines
      .map((line) =>
        line.map((value) => (typeof value === 'number' ? String(value) : csvCell(value))).join(','),
      )
      .join('\r\n') +
    '\r\n'
  );
}

const arffQuote = (value) =>
  "'" +
  String(value)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t') +
  "'";
/** Single-valued nominal attributes prevent absent items from becoming Weka rules. */
export function ruleSourceArff(result) {
  const dataset = ruleDataset(result);
  if (!dataset.items.length)
    throw new Error('出力できる頻出項目がありません。最低支持度や共起曲数を下げてください');
  const lines = [
    '% NICO SHELF association source; UTF-8; one row per eligible unique video.',
    '% present = observed presence; ? = absent OR metadata missing (never a negative item).',
    '% Same top-80 frequent items and all transactions as the browser analysis.',
    '% Weka Apriori: treatZeroAsMissing=false (present is nominal index 0).',
    '% For comparison use positive items only, matching support/confidence/minCount and max size.',
    '% n=' +
      dataset.transactions.length +
      '; minCount=' +
      dataset.minCount +
      '; omittedItems=' +
      dataset.omittedItems,
    '% bands=' + JSON.stringify(dataset.bins),
    '@relation nico_shelf_rules',
    '',
    ...sourceLabels(dataset).map((label) => '@attribute ' + arffQuote(label) + ' {present}'),
    '',
    '@data',
  ];
  for (const transaction of dataset.transactions) {
    const present = new Set(transaction.items);
    lines.push(dataset.items.map((_, i) => (present.has(i) ? 'present' : '?')).join(','));
  }
  return lines.join('\n') + '\n';
}
