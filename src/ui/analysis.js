import { esc } from '../lib.js';
import { canonicalVoices } from '../discovery.js';
import { ruleControls } from './analysis-rules.js';
import { treeControls, treeFeatureBlocked, treeResult } from './analysis-tree.js';
import { logisticControls, logisticResult } from './analysis-logistic.js';
import { factorControls, factorResult } from './analysis-factor.js';
import { gmmControls, gmmResult } from './analysis-gmm.js';
import { forestControls, forestResult } from './analysis-forest.js';
import { svmControls, svmResult } from './analysis-svm.js';
import { ANALYSIS_METHODS, METRICS, metricLabel } from '../app/analytics/data.js';
import { number, percent, pointChart, dendrogram, GROUP_COLORS } from './analysis-charts.js';

const option = (value, label, current) =>
  '<option value="' +
  esc(value) +
  '"' +
  (String(current) === String(value) ? ' selected' : '') +
  '>' +
  esc(label) +
  '</option>';
function select(field, label, choices, current) {
  return (
    '<label class="control-label">' +
    esc(label) +
    '<select data-analysis-field="' +
    field +
    '">' +
    choices.map(([value, name]) => option(value, name, current)).join('') +
    '</select></label>'
  );
}
function table(headers, rows, caption) {
  return (
    '<div class="analysis-table-scroll" tabindex="0" aria-label="' +
    esc(caption + '。横にスクロールできます') +
    '"><table class="analysis-table"><caption>' +
    esc(caption) +
    '</caption><thead><tr>' +
    headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (row) =>
          '<tr>' +
          row
            .map((cell, i) => (i ? '<td>' + cell + '</td>' : '<th scope="row">' + cell + '</th>'))
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table></div>'
  );
}
const panel = (title, body, id = '') =>
  '<section class="panel analysis-panel"' +
  (id ? ' id="' + esc(id) + '"' : '') +
  '><h2>' +
  esc(title) +
  '</h2>' +
  body +
  '</section>';
const metricChoices = Object.entries(METRICS).map(([key, metric]) => [key, metric.label]);
const INTRO = {
  correlation:
    '複数の項目が一緒に増減する傾向を比較します。順位相関は大小の順番、Pearson相関は値の直線的な関係を見ます。',
  regression:
    '1つの説明変数から目的変数への直線を当てはめます。点が線から離れる曲にも注目できます。',
  multiple:
    '複数の説明変数を同時に使い、目的変数との関連を調べます。目的変数は説明変数から自動で除きます。',
  pca: '数値項目を標準化して少数の軸にまとめます。近い点は選択した数値上の特徴が近い曲です。',
  factor:
    '複数の数値項目に共通する変動を、共通因子と各項目の独自分散に分けます。負荷量から因子の意味を考えます。',
  rules: '1曲を1つの組として、歌唱者・ジャンル・雰囲気などが一緒に現れるルールを探します。',
  tree: '自分で選んだ分類対象を、どの特徴で分けられるか調べます。分岐図と、学習に使っていない曲での評価を表示します。',
  logistic:
    '選んだ分類条件に当てはまる確率を、複数の特徴から推定します。正則化した係数と、学習に使っていない曲での評価を表示します。',
  forest:
    'ランダムフォレストで複数の決定木の予測をまとめます。学習に使っていない曲での評価と、各項目を入れ替えた影響を調べます。',
  svm: '分類対象を分ける境界を学習します。判定値・サポートベクトルと、学習に使っていない曲での評価を確認できます。',
  clusters:
    '選択した数値項目を標準化し、特徴の近い曲をグループ化します。グループ番号に優劣はありません。',
};

function controls(state, rows) {
  const a = state.analysis;
  const voices = [...new Set(rows.flatMap(canonicalVoices))].sort((x, y) =>
    x.localeCompare(y, 'ja'),
  );
  const chosen = a.playlists || [];
  let fields =
    '<fieldset class="analysis-playlists"><legend>対象マイリスト（複数選択可）</legend>' +
    '<label class="check-field"><input type="checkbox" data-analysis-field="playlists" value=""' +
    (!chosen.length ? ' checked' : '') +
    '> ライブラリ全体</label>' +
    state.library.playlists
      .map(
        (p) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="playlists" value="' +
          esc(p.id) +
          '"' +
          (chosen.includes(String(p.id)) ? ' checked' : '') +
          '> ' +
          esc(p.name) +
          '</label>',
      )
      .join('') +
    '<small>選択したリストをまとめて分析します。重複する動画は1曲として集計。未選択ならライブラリ全体が対象です。</small></fieldset>' +
    select('voice', '歌唱キャラクター', [['', 'すべて'], ...voices.map((v) => [v, v])], a.voice);
  if (a.method === 'regression' || a.method === 'multiple') {
    fields += select('y', '目的変数（調べたい値）', metricChoices, a.y);
    if (a.method === 'regression') fields += select('x', '説明変数', metricChoices, a.x);
  }
  if (a.method === 'correlation')
    fields += select(
      'correlation',
      '相関の種類',
      [
        ['spearman', '順位相関（Spearman）'],
        ['pearson', 'Pearson相関'],
      ],
      a.correlation,
    );
  if (a.method === 'clusters')
    fields +=
      select(
        'clusterMethod',
        'グループ化の方法',
        [
          ['kmeans', 'k-means'],
          ['hierarchical', '階層型（平均連結法）'],
          ['gmm', 'EM（混合ガウスモデル）'],
        ],
        a.clusterMethod,
      ) +
      select(
        'k',
        'グループ数',
        Array.from({ length: a.clusterMethod === 'gmm' ? 8 : 7 }, (_, i) => {
          const k = i + (a.clusterMethod === 'gmm' ? 1 : 2);
          return [k, String(k)];
        }),
        a.k,
      );
  if (a.method === 'clusters' && a.clusterMethod === 'gmm') fields += gmmControls(a, select);
  if (a.method === 'rules') fields += ruleControls(state, rows, select);
  if (a.method === 'tree') fields += treeControls(state, rows, select);
  if (a.method === 'logistic') fields += logisticControls(state, rows, select);
  if (a.method === 'factor') fields += factorControls(a, select);
  if (a.method === 'svm') fields += svmControls(state, rows, select);
  if (a.method === 'forest') fields += forestControls(state, rows, select);
  const classifier = ['tree', 'logistic', 'svm', 'forest'].includes(a.method);
  const featureControls = [
    'correlation',
    'multiple',
    'pca',
    'factor',
    'clusters',
    'tree',
    'logistic',
    'svm',
    'forest',
  ].includes(a.method)
    ? '<fieldset class="analysis-features"><legend>' +
      (a.method === 'multiple'
        ? '説明変数（目的変数は自動除外）'
        : classifier
          ? '説明変数（数値・分類対象から直接分かる項目は除外）'
          : '分析する数値項目') +
      '</legend>' +
      metricChoices
        .map(
          ([key, label]) =>
            '<label><input type="checkbox" data-analysis-field="features" value="' +
            key +
            '"' +
            (a.features.includes(key) && !(classifier && treeFeatureBlocked(key, a.treeTarget))
              ? ' checked'
              : '') +
            (classifier && treeFeatureBlocked(key, a.treeTarget) ? ' disabled' : '') +
            '/><span>' +
            esc(label) +
            '</span></label>',
        )
        .join('') +
      '</fieldset>'
    : '';
  const toggle = ['tree', 'forest'].includes(a.method)
    ? ''
    : a.method === 'rules'
      ? a.ruleMode === 'apriori'
        ? ''
        : '<label class="analysis-check"><input type="checkbox" data-analysis-field="ruleExtras"' +
          (a.ruleExtras ? ' checked' : '') +
          '/>作者・投稿者と保存済みタグも含める</label>'
      : '<label class="analysis-check"><input type="checkbox" data-analysis-field="logCounts"' +
        (a.logCounts ? ' checked' : '') +
        '/>再生・コメント・マイリスト・いいね数を ln(1+件数) に変換する</label>';
  return panel(
    '分析条件',
    '<p class="analysis-description">' +
      INTRO[a.method] +
      '</p><div class="analysis-controls">' +
      fields +
      '</div>' +
      featureControls +
      (featureControls
        ? '<p class="analysis-description">似た情報を持つ指標を重ねると、分析結果がその特徴に寄る場合があります。項目を変えて比較してください。</p>'
        : '') +
      toggle +
      '<div class="analysis-actions"><button type="button" class="btn primary" id="analysis-run"' +
      (a.busy ? ' disabled' : '') +
      '>' +
      (a.busy ? '分析中…' : 'この条件で分析する') +
      '</button>' +
      (a.busy
        ? '<button type="button" class="btn subtle" id="analysis-cancel">中止する</button>'
        : '') +
      '<span class="analysis-status" role="status" aria-live="polite">' +
      (a.busy
        ? '計算しています。中止や画面の切り替えもできます。'
        : '計算はこのブラウザ内で行います。') +
      '</span></div>',
  );
}

function correlationResult(r) {
  const label = (key) => METRICS[key].label;
  const rows = r.keys.map((key, i) => [
    esc(label(key)),
    ...r.cells[i].map((cell) => {
      const bg =
        cell.r === null
          ? 'transparent'
          : 'rgba(' +
            (cell.r >= 0 ? '49,165,157,' : '175,106,149,') +
            (0.1 + Math.abs(cell.r) * 0.4) +
            ')';
      return (
        '<div class="analysis-correlation-cell" style="background:' +
        bg +
        '">' +
        number(cell.r) +
        '<small>n=' +
        cell.n +
        '</small></div>'
      );
    }),
  ]);
  return panel(
    (r.ranked ? '順位相関' : 'Pearson相関') + 'の行列',
    '<p class="analysis-description">+1に近いほど同じ方向、−1に近いほど逆方向に動きます。各セルはその2項目がそろった曲のみ使用。3曲未満・値が一定の場合は「—」です。</p>' +
      table(['項目', ...r.keys.map(label)], rows, '相関係数と有効曲数'),
  );
}
function regressionResult(r) {
  const label = (key) => metricLabel(key, r.options.logCounts);
  const multiple = r.method === 'multiple';
  const info =
    '<div class="analysis-stat-row"><span>R² <b>' +
    number(r.r2) +
    '</b></span><span>調整済みR² <b>' +
    number(r.adjustedR2) +
    '</b></span><span>RMSE <b>' +
    number(r.rmse) +
    '</b></span><span>残差自由度 <b>' +
    r.df +
    '</b></span></div>' +
    '<p class="analysis-description">R²・RMSEは分析に使った曲への当てはまりです。未見の曲への予測精度ではありません。対数変換した場合は、係数・当てはめ値・残差も変換後の尺度です。</p>';
  const coefficients = table(
    ['項目', '係数', '標準誤差', '95%区間 下限', '95%区間 上限', '標準化係数', 'VIF'],
    r.coefficients.map((c, i) => [
      esc(i ? label(r.keys[i - 1]) : '切片'),
      number(c.value),
      number(c.se),
      number(c.ciLow),
      number(c.ciHigh),
      number(c.beta),
      number(c.vif),
    ]),
    '回帰係数',
  );
  const residualRows = [...r.points]
    .sort((a, b) => Math.abs(b.residual) - Math.abs(a.residual))
    .slice(0, 20)
    .map((p) => [
      '<button class="analysis-link" data-detail="' + esc(p.id) + '">' + esc(p.title) + '</button>',
      number(p.y),
      number(p.fitted),
      number(p.residual),
    ]);
  return (
    panel(
      'モデルの当てはまり',
      info +
        (r.warning ? '<p class="analysis-warning">' + esc(r.warning) + '</p>' : '') +
        pointChart(r.points, {
          xLabel: multiple ? '当てはめ値（' + label(r.target) + '）' : label(r.keys[0]),
          yLabel: label(r.target),
          line: multiple ? [0, 1] : r.coefficients.map((c) => c.value),
          summary:
            r.n +
            '曲への当てはめ。目的変数は' +
            label(r.target) +
            '。R²は' +
            number(r.r2) +
            '、RMSEは' +
            number(r.rmse) +
            '。未見の曲への予測精度ではありません。',
        }) +
        '<p class="analysis-description">' +
        (multiple ? '線は実測と当てはめ値が一致する位置です。' : '線は当てはめた回帰直線です。') +
        ' 点を選ぶと曲の詳細を開きます。</p>',
    ) +
    panel(
      '係数の読み取り',
      coefficients +
        '<p class="analysis-description">係数は他の説明変数を一定としたときの関連です。標準化係数は尺度をそろえた値で、因果的な重要度ではありません。95%区間は係数±t臨界値×標準誤差（残差自由度' +
        r.df +
        '）で、通常のOLSの仮定に基づきます。個々の曲の予測区間ではありません。0を含むかだけで重要性を決めないでください。VIFが大きい項目は重複した情報を持つ可能性があります。</p>',
    ) +
    panel(
      '残差の確認',
      pointChart(
        r.points.map((p) => ({ ...p, x: p.fitted, y: p.residual })),
        {
          xLabel: '当てはめ値（分析尺度）',
          yLabel: '残差（実測−当てはめ値）',
          line: [0, 0],
        },
      ) +
        table(
          ['曲名（差が大きい上位20曲）', '実測', '当てはめ値', '残差'],
          residualRows,
          '残差が大きい曲',
        ),
    )
  );
}
function pcaResult(r) {
  let cumulative = 0;
  const contribution = r.explained.map((value, i) => {
    cumulative += value;
    return [
      'PC' + (i + 1),
      number(r.eigenvalues[i]),
      percent(value),
      percent(cumulative),
      '<span class="analysis-bar"><i style="width:' + value * 100 + '%"></i></span>',
    ];
  });
  const loadings = r.keys.map((key, j) => [
    esc(metricLabel(key, r.options.logCounts)),
    number(r.vectors[0][j]),
    number(r.vectors[1][j]),
    number(r.loadings[j][0]),
    number(r.loadings[j][1]),
  ]);
  return (
    panel(
      '主成分の地図',
      pointChart(r.points, {
        xLabel: 'PC1（寄与率 ' + percent(r.explained[0]) + '）',
        yLabel: 'PC2（寄与率 ' + percent(r.explained[1]) + '）',
        summary:
          r.n +
          '曲。第1主成分の寄与率は' +
          percent(r.explained[0]) +
          '、第2主成分は' +
          percent(r.explained[1]) +
          '、2軸の累積寄与率は' +
          percent(r.explained[0] + r.explained[1]) +
          '。音の類似度ではありません。',
      }) +
        '<p class="analysis-description">選択した項目のうち最初の2軸だけを表示しています。音の類似度ではありません。点を選ぶと曲の詳細を開きます。</p>',
    ) +
    panel(
      'どの程度まとめられたか',
      table(['主成分', '固有値', '寄与率', '累積寄与率', '割合'], contribution, '主成分の寄与率'),
    ) +
    panel(
      '各軸の特徴',
      table(
        ['項目', 'PC1重み', 'PC2重み', 'PC1負荷量', 'PC2負荷量'],
        loadings,
        '主成分の重みと負荷量',
      ) +
        '<p class="analysis-description">重みは軸を作る係数、負荷量は元の標準化項目と主成分の相関です。符号は軸の向きで、良し悪しを示しません。軸の意味はこれらの値を見て解釈します。</p>',
    )
  );
}
function rulesResult(r) {
  const lines = r.rules.map((rule, i) => [
    '<button class="analysis-link" data-analysis-rule="' +
      i +
      '">' +
      esc(rule.from) +
      ' → ' +
      esc(rule.to) +
      '</button>',
    '<strong class="analysis-rule-count">' + rule.count + '曲</strong>',
    percent(rule.support),
    percent(rule.confidence),
    number(rule.lift),
  ]);
  return panel(
    '一緒に現れる特徴',
    '<p class="analysis-description">全対象 ' +
      r.n +
      '曲のうち分類根拠あり ' +
      r.classified +
      '曲。' +
      '共起が最低' +
      r.minCount +
      '曲あるルールを、' +
      (r.sort === 'lift'
        ? 'リフトが高い順'
        : r.sort === 'confidence'
          ? '確信度が高い順'
          : '共起曲数が多い順') +
      'に上位' +
      r.limit +
      '件表示します。生成済み範囲での該当' +
      r.totalRules +
      '件。</p>' +
      '<p class="analysis-description">' +
      (r.mode === 'apriori'
        ? 'Apriori：左右合計' + r.maximum + '項目まで。リフト ' + number(r.minLift) + '以上。'
        : '簡易分析：1項目 → 1項目。リフトが1より大きいルール。') +
      ' 対象項目 ' +
      r.items +
      '個。' +
      r.itemsetsBySize.map((level) => level.size + '項目集合 ' + level.count + '件').join(' / ') +
      '</p>' +
      r.warnings
        .map((warning) => '<p class="analysis-warning" role="status">' + esc(warning) + '</p>')
        .join('') +
      (r.omittedItems
        ? '<p class="analysis-warning">計算対象は頻度上位80項目です。条件を満たした残り' +
          r.omittedItems +
          '項目は省略しています。</p>'
        : '') +
      (lines.length
        ? table(
            ['ルール（選ぶと曲を表示）', '共起曲数', '支持度', '確信度', 'リフト'],
            lines,
            '相関ルール',
          )
        : '<p class="empty-sm">条件を満たすルールがありません。対象範囲や最低支持度・確信度・共起曲数を変更してください。</p>') +
      '<details class="analysis-help"><summary>支持度・確信度・リフトの読み方</summary><p>A・Bが複数項目なら、各側の全項目を満たす曲を数えます。支持度はAとBを両方持つ曲の割合。確信度はAを持つ曲でBも持つ割合。リフトは確信度をB全体の割合で割った値です。1より大きいほど、Bの多さだけでは説明しにくい共起です。分類不明の曲も全曲の分母に含めます。所属マイリストと他の分類は、選曲した人の傾向も反映します。</p><p>対象はこのライブラリ内です。因果関係やニコニコ全体の傾向ではありません。同じ分類根拠に由来するタグは強いルールになる場合があります。</p><p>分析元CSVは観測された項目を1、それ以外を0で保存します。Weka用ARFFは present と ? を使い、不在や欠損を規則の項目にしません。Wekaでは treatZeroAsMissing=false を使います。最低共起曲数や最大項目数などもそろえて比較してください。</p></details>',
  );
}
function clusterComparison(r) {
  return panel(
    'グループ数kの比較',
    '<p class="analysis-description">各kで同じ' +
      r.n +
      '曲と同じ項目を使用しています。群内平方和は群内のばらつきです。シルエット係数は−1〜1で、大きいほど分離が明確な目安です。</p>' +
      '<p class="analysis-description">' +
      (r.silhouetteN < r.n
        ? 'シルエット係数は、動画IDから固定抽出した同じ' +
          r.silhouetteN +
          '曲を評価した標本上の目安です。距離の相手は対象全' +
          r.n +
          '曲です。'
        : 'シルエット係数は対象全' + r.n + '曲で評価しています。') +
      '</p>' +
      table(
        ['グループ数', '群内平方和', 'シルエット係数', '最小群', '最大群', '状態'],
        r.comparison.map((row) => [
          '<button class="btn subtle" data-analysis-k="' +
            row.k +
            '"' +
            (row.k === Number(r.options.k) ? ' disabled' : '') +
            '>k=' +
            row.k +
            (row.k === Number(r.options.k) ? '（表示中）' : 'で分析') +
            '</button>',
          number(row.inertia),
          number(row.silhouette),
          row.minSize + '曲',
          row.maxSize + '曲',
          row.converged === false ? '反復上限' : row.converged === true ? '収束' : '計算済み',
        ]),
        '同じ対象・項目でのk比較',
      ) +
      '<details class="analysis-help"><summary>kの選び方</summary><p>kを増やすと群内平方和は小さくなる傾向があります。改善が緩やかになる位置や、シルエット係数、極端に小さい群がないかを合わせて見てください。指標だけで最適なkを断定せず、曲一覧と群の特徴も確認します。係数は1曲だけの群では0、全曲が別々の群など定義できない場合は「—」です。</p></details>',
  );
}
function clusterResult(r, selection) {
  const cards = r.groups
    .map((g) => {
      const profile = [...g.profile]
        .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
        .slice(0, 2)
        .map((p) => METRICS[p.key].label + (p.z >= 0 ? ' ↑' : ' ↓'))
        .join(' / ');
      return (
        '<button class="analysis-group ' +
        (selection?.type === 'group' && selection.index === g.group ? 'is-active' : '') +
        '" data-analysis-group="' +
        g.group +
        '"><span class="analysis-group-dot" style="background:' +
        GROUP_COLORS[g.group] +
        '"></span><strong>グループ' +
        (g.group + 1) +
        ' <span>' +
        g.count +
        '曲</span></strong><small>' +
        esc(profile) +
        '</small></button>'
      );
    })
    .join('');
  return (
    clusterComparison(r) +
    panel(
      '数値の特徴によるグループ',
      '<div class="analysis-group-grid">' +
        cards +
        '</div>' +
        '<p class="analysis-description">↑↓は分析対象全体の平均に対する傾向です。グループの名前は自動で断定しません。グループを選ぶと曲一覧を表示します。</p>' +
        (r.clusterMethod === 'kmeans'
          ? '<p class="analysis-description">k-means++初期化を5回実行し、群内平方和が最小の結果を採用。群内平方和 ' +
            number(r.inertia) +
            '、反復 ' +
            r.iterations +
            '回。</p>'
          : '') +
        (r.converged === false
          ? '<p class="analysis-warning">反復上限に達しました。グループ数を変えて比較してください。</p>'
          : '') +
        pointChart(r.points, {
          xLabel: '表示用PC1（' + percent(r.explained[0]) + '）',
          yLabel: '表示用PC2（' + percent(r.explained[1]) + '）',
          selectedGroup: selection?.type === 'group' ? selection.index : null,
          summary:
            r.n +
            '曲を' +
            r.groups.length +
            '群に分類。' +
            r.groups.map((g) => '群' + (g.group + 1) + 'は' + g.count + '曲').join('、') +
            '。表示用の第1主成分の寄与率は' +
            percent(r.explained[0]) +
            '、第2主成分は' +
            percent(r.explained[1]) +
            '。',
        }) +
        '<p class="analysis-description">計算には選択した全項目を使用。地図だけを2主成分へ圧縮しています。重なった点も異なるグループに属する場合があります。</p>',
    ) +
    (r.tree
      ? panel(
          '階層的なまとまり',
          dendrogram(r.tree) +
            '<p class="analysis-description">距離は標準化後のユークリッド距離、統合は平均連結法です。選択したグループ内の枝は省略し、群間の統合だけを表示しています。</p>',
        )
      : '') +
    panel(
      'グループごとの特徴',
      table(
        ['グループ', '曲数', ...r.keys.map((key) => METRICS[key].label)],
        r.groups.map((g) => [
          '群' + (g.group + 1),
          String(g.count),
          ...g.profile.map((p) => number(p.z)),
        ]),
        '標準化した項目のグループ平均',
      ) +
        '<p class="analysis-description">0が分析対象全体の平均、+1が標準偏差1つ分高い値です。</p>',
    )
  );
}

function selectedVideos(r, selection, rows) {
  if (!selection) return '';
  const selected =
    selection.type === 'group'
      ? r.groups?.[selection.index]
      : selection.type === 'node'
        ? r.nodes?.find((node) => node.id === selection.index)
        : r.rules?.[selection.index];
  if (!selected) return '';
  const ids = new Set(selected.ids);
  const matches = rows.filter((row) => ids.has(row.id));
  return panel(
    '選択した項目の曲（' + matches.length + '曲）',
    (r.method === 'tree'
      ? '<p><button type="button" class="btn subtle" data-analysis-tree-back>分岐図に戻る ↑</button></p>'
      : '') +
      '<div class="analysis-selected-videos">' +
      matches
        .slice(0, 100)
        .map(
          (v) =>
            '<button class="analysis-video" data-detail="' +
            esc(v.id) +
            '">' +
            esc(v.title || v.id) +
            '<small>' +
            esc(v.id) +
            '</small></button>',
        )
        .join('') +
      '</div>' +
      (matches.length > 100
        ? '<p class="analysis-description">先頭100曲を表示しています。全該当曲の動画IDは結果CSVで確認できます。</p>'
        : ''),
    'analysis-selection',
  );
}

export function renderAnalysis({ state, rows, hero }) {
  const a = state.analysis;
  let result = '';
  if (a.result) {
    const r = a.result;
    const exclusions = r.scope.excluded;
    result =
      '<section class="panel analysis-summary"><div><strong>分析対象 ' +
      r.n +
      '曲</strong><p>範囲内・公開状態に問題なし ' +
      r.scope.available +
      '曲 / 欠損除外 ' +
      (r.method === 'rules' ? '曲は残し、欠損属性は使わない' : (r.missing ?? 'ペアごと')) +
      ' / 削除・非公開・取得失敗の除外 ' +
      (exclusions.deleted + exclusions.private + exclusions.unconfirmed) +
      '曲 / 重複登録は1曲に集約</p></div><button class="btn subtle" id="analysis-export">結果をCSV保存</button>' +
      (r.method === 'rules' && r.dataset
        ? '<button class="btn subtle" id="analysis-source-csv">分析元CSV</button><button class="btn subtle" id="analysis-source-arff"' +
          (!r.items ? ' disabled' : '') +
          '>Weka用ARFF</button>'
        : '') +
      '</section>';
    if (r.sampled)
      result +=
        '<p class="analysis-warning">階層型の計算上限は300曲です。有効' +
        r.complete +
        '曲から動画IDに基づく再現可能な標本' +
        r.n +
        '曲を使用し、残り' +
        r.sampled +
        '曲は今回の分析に含めていません。全曲を使う場合はk-meansを選択してください。</p>';
    if (!['tree', 'logistic', 'svm', 'forest'].includes(r.method) && r.dropped?.length)
      result +=
        '<p class="analysis-warning">値が一定のため除外した項目：' +
        esc(r.dropped.map((key) => METRICS[key].label).join('・')) +
        '</p>';
    if (r.method === 'correlation') result += correlationResult(r);
    if (r.method === 'regression' || r.method === 'multiple') result += regressionResult(r);
    if (r.method === 'pca') result += pcaResult(r);
    if (r.method === 'factor') result += factorResult(r, { panel, table });
    if (r.method === 'rules') result += rulesResult(r);
    if (r.method === 'clusters')
      result +=
        r.clusterMethod === 'gmm'
          ? gmmResult(r, { panel, table }, a.selection)
          : clusterResult(r, a.selection);
    if (r.method === 'tree')
      result += treeResult(r, { panel, table }, a.treeExpansion, a.selection);
    if (r.method === 'logistic') result += logisticResult(r, { panel, table }, a.selection);
    if (r.method === 'forest') result += forestResult(r, { panel, table }, a.selection);
    if (r.method === 'svm') result += svmResult(r, { panel, table }, a.selection);
    result += selectedVideos(r, a.selection, rows);
  }
  return (
    hero('STATISTICS', '統計分析', '曲の特徴や関係を、自分のライブラリから確かめる。') +
    '<div class="analysis-page"><nav class="analysis-methods" aria-label="分析手法">' +
    Object.entries(ANALYSIS_METHODS)
      .map(
        ([key, label]) =>
          '<button class="btn ' +
          (a.method === key ? 'primary' : 'subtle') +
          '" data-analysis-method="' +
          key +
          '" aria-pressed="' +
          (a.method === key) +
          '">' +
          label +
          '</button>',
      )
      .join('') +
    '</nav>' +
    controls(state, rows) +
    '<p class="analysis-footnote">曲の再生履歴・音声は使いません。タグからの分類には未分類・推定が含まれます。結果は選んだライブラリ内の関連を示し、因果関係を証明するものではありません。</p>' +
    (a.error ? '<div class="analysis-warning" role="alert">' + esc(a.error) + '</div>' : '') +
    result +
    (!a.result && !a.busy && !a.error
      ? '<div class="panel empty-sm">対象と項目を選び「この条件で分析する」を押してください。</div>'
      : '') +
    '<p><button class="btn subtle" data-view="scatter">自由に軸を選ぶ散布図へ</button></p></div>'
  );
}
