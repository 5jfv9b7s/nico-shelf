import { csvCell } from '../../csv-export.js';
export function comparisonCsv(result) {
  const rows = [
    ['NICO SHELF model comparison', 'schema 1'],
    ['対象', result.target.label],
    ['評価方法', result.plan.mode],
    ['閾値の再集計', result.thresholdAdjusted ? '探索用の再集計' : '実行時の設定'],
    ['注意', '同じ評価曲で設定や閾値を選んだ値は最終予測精度ではありません'],
    [],
    [
      'model',
      'status',
      'score_kind',
      'cutoff',
      'tie',
      'n',
      'accuracy',
      'balanced_accuracy',
      'precision',
      'recall',
      'specificity',
      'f1',
      'roc_auc',
      'average_precision',
      'log_loss',
      'brier',
      'elapsed_ms',
    ],
  ];
  for (const m of [...result.models, result.baseline])
    rows.push([
      m.id,
      m.status,
      m.scoreKind,
      m.threshold?.value,
      m.threshold?.tie,
      m.metrics?.n,
      m.metrics?.accuracy,
      m.metrics?.balancedAccuracy,
      m.metrics?.precision,
      m.metrics?.recall,
      m.metrics?.specificity,
      m.metrics?.f1,
      m.metrics?.auc,
      m.metrics?.averagePrecision,
      m.probability?.logLoss,
      m.probability?.brier,
      m.elapsedMs,
    ]);
  rows.push(
    [],
    [
      'model',
      'fold',
      'train_n',
      'test_n',
      'accuracy',
      'balanced_accuracy',
      'f1',
      'roc_auc',
      'average_precision',
    ],
  );
  for (const m of [...result.models, result.baseline])
    for (const f of m.foldResults)
      rows.push([
        m.id,
        f.fold,
        f.trainN,
        f.testN,
        f.metrics.accuracy,
        f.metrics.balancedAccuracy,
        f.metrics.f1,
        f.metrics.auc,
        f.metrics.averagePrecision,
      ]);
  rows.push(
    [],
    [
      'model',
      'video_id',
      'title',
      'fold',
      'actual',
      'score',
      'score_kind',
      'predicted',
      'cutoff',
      'tie',
    ],
  );
  for (const m of [...result.models, result.baseline])
    for (const p of m.predictions)
      rows.push([
        m.id,
        p.id,
        p.title,
        p.fold,
        p.actual,
        p.score,
        m.scoreKind,
        p.predicted,
        m.threshold.value,
        m.threshold.tie,
      ]);
  rows.push([], ['split', 'role', 'video_id']);
  for (const s of result.plan.splits)
    for (const role of ['train', 'test'])
      for (const id of s[role + 'Ids']) rows.push([s.fold, role, id]);
  return rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
}
