export function forestCsvRows(r) {
  const rows = [
    ['分類対象', r.target.label],
    ['分類対象の種類', r.target.kind],
    ['分類対象マイリストID', r.target.playlistId],
    ['対象', r.positive],
    ['対象外', r.negative],
    ['木の数', r.options.forestTrees],
    ['最大深さ', r.options.forestDepth],
    ['最小葉件数（復元抽出後）', r.options.forestMinLeaf],
    ['分岐候補', r.options.forestFeatures],
    ['分岐基準', 'Gini'],
    ['枝刈りα', 0],
    ['説明用モデルのシード', r.model.seed],
    ['分割数', r.folds],
    [
      '前処理',
      r.options.datasetPreprocess
        ? '数値は指定前処理。' +
          JSON.stringify(r.options.datasetPreprocess) +
          '。補完・カテゴリ・尺度は各foldの学習側だけで決定'
        : '数値は元の尺度。補完中央値・分類項目の選択は各分割の学習側だけで決定',
    ],
    ['判定', '各木の葉の対象割合の平均が0.5超なら対象。同点は対象外。校正済み確率ではない'],
    ['除外した直接の説明項目', r.blocked.join(' / ')],
    ['全曲で欠損のみ・一定値のため除外', r.dropped.join(' / ')],
    ...r.warnings.map((w) => ['注意', w]),
    ['指標', '交差検証', '学習用の多数派による基準'],
    ...['accuracy', 'balancedAccuracy', 'precision', 'recall', 'specificity', 'f1'].map((k) => [
      k,
      r.metrics[k],
      r.baseline[k],
    ]),
    ['ROC-AUC', r.probability.auc],
    ['LogLoss', r.probability.logLoss],
    ['Brier', r.probability.brier],
    [],
    ['混同行列', '予測：対象', '予測：対象外'],
    ['実際：対象', r.metrics.tp, r.metrics.fn],
    ['実際：対象外', r.metrics.fp, r.metrics.tn],
    [],
    ['分割', '学習曲', '評価曲', '項目数', '分岐候補数', 'シード', 'バランス正解率'],
    ...r.foldResults.map((f) => [
      f.fold,
      f.trainN,
      f.testN,
      f.features,
      f.maxFeatures,
      f.seed,
      f.metrics.balancedAccuracy,
    ]),
    [],
    [
      '動画ID',
      'タイトル',
      '実際（1=対象）',
      '交差検証の予測',
      '分割',
      '平均スコア（校正なし）',
      '木ごとのスコア標準偏差',
      '対象に投票した木',
      '多数派の予測',
    ],
    ...r.predictions.map((p) => [
      p.id,
      p.title,
      p.actual,
      p.predicted,
      p.fold,
      p.score,
      p.spread,
      p.votes,
      p.baseline,
    ]),
    [],
    ['Permutation importance', r.options.forestImportance ? '計算あり' : '未計算'],
    [
      '注意',
      '評価曲の各項目を3回シャッフル。各分割で対象・対象外それぞれID順100曲まで。低下量はバランス正解率の差（0〜1尺度）、負も保存。因果効果ではない',
    ],
    ['項目', '平均低下量', '評価曲数', '有効分割'],
    ...r.importance.map((p) => [p.label, p.mean, p.n, p.folds]),
    [],
    ['項目', '分割', '評価曲数', '入替前のバランス正解率', '低下量1', '低下量2', '低下量3'],
    ...r.permutation.map((p) => [p.label, p.fold, p.n, p.baseline, ...p.drops]),
    [],
    ['全曲の説明用モデル（交差検証の評価とは別）'],
    ['項目番号（0開始）', '項目キー', 'ラベル', '種類', '補完中央値'],
    ...r.features.map((f, i) => [i, f.key, f.label, f.type, f.median ?? '']),
    [],
    [
      '木',
      'ノード',
      '深さ',
      '復元抽出後の件数',
      '対象',
      '対象外',
      '葉の対象割合',
      '項目番号',
      '閾値',
      '以下の子ノード',
      '超える子ノード',
    ],
  ];
  const collect = (node, tree) => {
    rows.push([
      tree,
      node.id,
      node.depth,
      node.n,
      node.positive,
      node.negative,
      node.score,
      node.feature ?? '',
      node.threshold ?? '',
      node.left?.id ?? '',
      node.right?.id ?? '',
    ]);
    if (node.left) {
      collect(node.left, tree);
      collect(node.right, tree);
    }
  };
  r.model.trees.forEach((tree, i) => collect(tree, i + 1));
  return rows;
}
