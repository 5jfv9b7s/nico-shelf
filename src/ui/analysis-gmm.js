import { esc } from '../lib.js';
import { metricLabel } from '../app/analytics/data.js';
import { number, percent, pointChart, GROUP_COLORS } from './analysis-charts.js';

export function gmmControls(a, select) {
  return (
    select(
      'gmmCovariance',
      '共分散の扱い',
      [
        ['diag', '対角：項目ごとの分散'],
        ['full', '全共分散：項目間の相関も使用'],
      ],
      a.gmmCovariance,
    ) +
    select(
      'gmmRegularization',
      '分散の正則化',
      [
        [0.000001, '0.000001（弱い）'],
        [0.0001, '0.0001（標準）'],
        [0.01, '0.01（強い）'],
      ],
      a.gmmRegularization,
    ) +
    select(
      'gmmIterations',
      'EMの最大反復回数',
      [
        [100, '100回'],
        [200, '200回'],
        [400, '400回'],
      ],
      a.gmmIterations,
    ) +
    select(
      'gmmStarts',
      '初期化を試す回数',
      [
        [1, '1回'],
        [3, '3回'],
        [5, '5回'],
      ],
      a.gmmStarts,
    ) +
    '<label class="analysis-check analysis-rule-wide"><input type="checkbox" data-analysis-field="gmmCompare"' +
    (a.gmmCompare ? ' checked' : '') +
    '> k=1〜8のBIC・AICも比較する（計算量が増えます）</label>' +
    '<p class="analysis-description analysis-rule-wide">EMで混合ガウスモデルを推定します。対角共分散は各成分内で項目間の相関を使わず、全共分散は相関も扱います。全共分散・多いグループ数・小さい正則化では、計算量や少数の曲への当てはめが増えます。</p>'
  );
}
function probabilities(point) {
  const labels = point.probabilities.map((p, g) => '群' + (g + 1) + ' ' + percent(p)).join('、');
  return (
    '<div class="gmm-probability-bar" role="img" aria-label="' +
    esc(labels) +
    '">' +
    point.probabilities
      .map((p, g) => '<i style="width:' + p * 100 + '%;background:' + GROUP_COLORS[g] + '"></i>')
      .join('') +
    '</div><small class="gmm-probability-label">' +
    esc(labels) +
    '</small>'
  );
}
export function gmmResult(r, { panel, table }, selection) {
  const k = r.groups.length,
    label = (key) => metricLabel(key, r.options.logCounts, r.options.datasetPreprocess);
  const summary = panel(
    'EMで推定した混合ガウスモデル',
    '<div class="analysis-classification-metrics">' +
      [
        ['グループ数', String(k)],
        ['最大所属確率が0.6未満', r.points.filter((p) => p.maximum < 0.6).length + '曲'],
        ['BIC（同条件では小さい方を比較）', number(r.bic)],
        ['対数尤度／曲', number(r.average)],
      ]
        .map(
          ([name, value]) => '<div><span>' + name + '</span><strong>' + value + '</strong></div>',
        )
        .join('') +
      '</div><p class="analysis-description">所属確率は、選んだ数値と推定モデル内での責務です。実際のジャンルに属する確率や、分類が正しい確率ではありません。最大の群へ1つ割り当てた結果を色と曲数に使います。</p>',
  );
  const cards = r.groups
    .map(
      (g) =>
        '<button type="button" class="analysis-group ' +
        (selection?.type === 'group' && selection.index === g.group ? 'is-active' : '') +
        '" data-analysis-group="' +
        g.group +
        '"><span class="analysis-group-dot" style="background:' +
        GROUP_COLORS[g.group] +
        '"></span><strong>群' +
        (g.group + 1) +
        ' <span>' +
        g.count +
        '曲</span></strong><small>混合の重み ' +
        percent(g.weight) +
        ' ／ 有効曲数 ' +
        number(g.effective, 1) +
        '</small></button>',
    )
    .join('');
  const groups = panel(
    'グループと曲の分布',
    '<div class="analysis-group-grid">' +
      cards +
      '</div><p class="analysis-description">曲数は最大所属確率による割当。有効曲数は各曲の所属確率の合計で、小数になります。成分の重みと曲数の割合は一致するとは限りません。群番号に順序や音楽上の意味はありません。</p>' +
      pointChart(r.points, {
        xLabel: '表示用PC1（' + percent(r.explained[0]) + '）',
        yLabel: '表示用PC2（' + percent(r.explained[1]) + '）',
        selectedGroup: selection?.type === 'group' ? selection.index : null,
        summary:
          r.n +
          '曲、' +
          k +
          '成分の混合ガウスモデル。各点は最大所属確率の群で色分けします。音の類似度ではありません。',
      }) +
      '<p class="analysis-description">推定には選んだ全数値項目を使い、図だけを2主成分に圧縮しています。グループを選ぶと該当曲を表示します。近い点が同じ音に聴こえるという意味ではありません。</p>',
  );
  const ambiguous = panel(
    '所属確率が拮抗する曲',
    k === 1
      ? '<p class="analysis-description">k=1では全曲の所属確率が1になります。1群としての分布を推定した結果です。</p>'
      : '<p class="analysis-description">最大所属確率が小さい順の上位20曲です。同値は動画ID順。値が大きくても、未知の曲への正確さや音楽上の分類の確実さを保証しません。全曲の全群への所属確率はCSVに保存できます。</p>' +
          table(
            ['曲名', '最大の群', '最大所属確率', '各群への所属確率'],
            [...r.points]
              .sort((a, b) => a.maximum - b.maximum || String(a.id).localeCompare(String(b.id)))
              .slice(0, 20)
              .map((p) => [
                '<button class="analysis-link" data-detail="' +
                  esc(p.id) +
                  '">' +
                  esc(p.title) +
                  '</button>',
                '群' + (p.group + 1),
                percent(p.maximum),
                probabilities(p),
              ]),
            '所属確率が拮抗する曲',
          ),
  );
  const profile = panel(
    '各成分の平均と分散',
    table(
      ['成分', '混合の重み', '有効曲数', ...r.keys.map(label)],
      r.groups.map((g) => [
        '群' + (g.group + 1),
        percent(g.weight),
        number(g.effective),
        ...g.profile.map((p) => number(p.z)),
      ]),
      '推定した成分の標準化平均',
    ) +
      '<p class="analysis-description">値は対数変換設定を適用した後の標準化尺度です。0は対象全体の平均、正は平均より大きい側、負は小さい側です。割当済み曲の単純平均ではなく、各曲の所属確率で重み付けした平均です。</p>' +
      table(
        ['成分', ...r.keys.map(label)],
        r.covariances.map((cov, g) => [
          '群' + (g + 1),
          ...r.keys.map((_, j) => number(r.options.gmmCovariance === 'diag' ? cov[j] : cov[j][j])),
        ]),
        '各成分の分散（標準化尺度・正則化込み）',
      ) +
      '<p class="analysis-description">全共分散の対角以外の値はCSVへ保存します。対角共分散の独立性は成分内での仮定であり、ライブラリ全体の無相関を意味しません。</p>',
  );
  const comparison = panel(
    'グループ数をBIC・AICで比較',
    '<p class="analysis-description">同じ曲・項目・変換・共分散設定で、小さい値を参考に比較します。正則化した推定値の尤度に通常のBIC/AIC式を適用した参考値です。使用曲での尤度とパラメータ数から計算し、未知の曲への予測精度ではありません。最小でも音楽上の正しい分類数とは限りません。</p>' +
      table(
        ['k', 'BIC', 'AIC', '対数尤度', 'パラメータ数', '状態'],
        r.comparison.map((row) =>
          row.error
            ? [String(row.k), '—', '—', '—', '—', esc(row.error)]
            : [
                '<button type="button" class="btn subtle" data-analysis-k="' +
                  row.k +
                  '"' +
                  (row.k === Number(r.options.k) ? ' disabled' : '') +
                  '>k=' +
                  row.k +
                  (row.k === Number(r.options.k) ? '（表示中）' : 'で分析') +
                  '</button>',
                number(row.bic),
                number(row.aic),
                number(row.logLikelihood),
                String(row.parameters),
                (row.converged ? '収束' : '未収束') +
                  (row.failedStarts ? ' ／ 初期化失敗 ' + row.failedStarts + '回' : ''),
              ],
        ),
        '同じ対象・数値によるBICとAIC',
      ) +
      '<p class="analysis-description">' +
      (r.options.gmmCompare
        ? (r.comparisonComplete
            ? '比較範囲の計算は完了しました。'
            : '計算量上限で比較を中断した部分結果です。') +
          ' 比較範囲はk=1〜' +
          r.comparisonMaximum +
          'です。エラー・未収束のモデルも確認してください。'
        : '現在のkだけを表示しています。条件の「k=1〜8のBIC・AICも比較する」をオンにして再分析すると比較できます。') +
      ' 条件を変えた結果のBIC/AICを、そのまま同じ基準で比較しないでください。</p>',
  );
  const details = panel(
    '学習状態と計算条件',
    table(
      ['項目', '値'],
      [
        ['共分散', r.options.gmmCovariance === 'full' ? '全共分散' : '対角共分散'],
        ['分散の正則化', number(r.options.gmmRegularization, 6)],
        ['採用した初期化', r.selectedStart + '回目／' + r.options.gmmStarts + '回'],
        ['EMの反復回数', String(r.iterations)],
        ['状態', r.converged ? '収束' : '未収束'],
        ['欠損除外', r.missing + '曲'],
        ['AIC', number(r.aic)],
      ],
      'EMの計算条件',
    ) +
      table(
        ['初期化', '対数尤度／曲', '反復', '状態'],
        r.attempts.map((a) => [
          String(a.start),
          number(a.average),
          a.iterations === undefined ? '—' : String(a.iterations),
          a.error ? esc(a.error) : a.converged ? '収束' : '未収束',
        ]),
        '初期値ごとの状態',
      ) +
      '<details class="analysis-help"><summary>EMの読み方と限界</summary><p>各曲の所属確率を計算するEステップと、重み・平均・共分散を更新するMステップを繰り返します。固定シードのk-means++で初期化し、完了した初期値のうち最終対数尤度が最大の結果を採用します。局所解にとどまる場合があり、収束は最適な分類の保証ではありません。</p><p>数値の全項目がそろう曲を使い、欠損は0で埋めません。値が一定の項目は除外し、残った項目を標本平均0・標本標準偏差1に標準化します。正則化は共分散の対角に加える値です。正則化付き更新は、非正則化の尤度の単調増加を保証しません。</p><p>音源や聴取履歴は使わず、選んだライブラリ内の数値上のまとまりを示します。曲のジャンルや好みの因果関係は断定しません。小標本・少ない有効曲数・未収束・極小分散にも注意してください。</p></details>',
  );
  return (
    r.warnings.map((w) => '<p class="analysis-warning" role="status">' + esc(w) + '</p>').join('') +
    summary +
    groups +
    ambiguous +
    profile +
    comparison +
    details
  );
}
