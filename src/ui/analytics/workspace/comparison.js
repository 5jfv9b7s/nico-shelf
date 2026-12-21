import { esc } from '../../../lib.js';
import { canonicalVoices } from '../../../discovery.js';
import { ALL_METRICS, blockedDatasetFeatures } from '../../../app/analytics/datasets/derived.js';
import { COMPARISON_MODELS, comparisonDefaults } from '../../../app/analytics/comparison/config.js';
import { studioToolbar } from './home.js';
import { historyCurrentControls } from './history.js';
import { sectionStart } from '../components/disclosure.js';
import { table } from '../components/html.js';
const num = (v, d = 3) => (Number.isFinite(v) ? esc(v.toFixed(d)) : '—');
const pct = (v) => (Number.isFinite(v) ? esc((100 * v).toFixed(1)) + '%' : '—');
const scoreLabel = (kind) =>
  ({
    'estimated-probability': '推定確率',
    margin: '判定値',
    'uncalibrated-leaf-share': '未校正の割合',
    'training-prevalence': '学習側の対象割合',
  })[kind] || kind;
const status = (m) =>
  m.status === 'failed' ? '未完了' : m.status === 'partial' ? '未収束あり' : '完了';
const choices = (items, value) =>
  items
    .map(
      ([id, label]) =>
        '<option value="' +
        esc(id) +
        '"' +
        (String(id) === String(value) ? ' selected' : '') +
        '>' +
        esc(label) +
        '</option>',
    )
    .join('');
const select = (label, attribute, items, value) =>
  '<label class="control-label">' +
  esc(label) +
  '<select ' +
  attribute +
  '>' +
  choices(items, value) +
  '</select></label>';
const input = (label, key, value, min, max, step = 1) =>
  '<label class="control-label">' +
  esc(label) +
  '<input type="number" data-analysis-field="' +
  key +
  '" value="' +
  esc(value) +
  '" min="' +
  min +
  '" max="' +
  max +
  '" step="' +
  step +
  '"></label>';
const colors = ['#75dfd0', '#e9b3e7', '#efc67a', '#99bcff', '#f2a9aa', '#aab6c9'];
const metricRows = (models) =>
  models.map((m) => [
    esc(m.label),
    esc(status(m)),
    esc(m.metrics?.n ?? '—'),
    pct(m.metrics?.accuracy),
    pct(m.metrics?.balancedAccuracy),
    pct(m.metrics?.precision),
    pct(m.metrics?.recall),
    pct(m.metrics?.specificity),
    num(m.metrics?.f1),
    num(m.metrics?.auc),
    num(m.metrics?.averagePrecision),
    num(m.probability?.logLoss),
    num(m.probability?.brier),
    Number.isFinite(m.elapsedMs) ? num(m.elapsedMs / 1000, 2) + '秒' : '—',
  ]);
function curve(models, key, title) {
  const available = models.filter(
    (m) =>
      m.status !== 'failed' &&
      (key === 'roc' ? m.ranking?.auc !== null : m.ranking?.averagePrecision !== null),
  );
  if (!available.length)
    return '<p>' + esc(title) + 'は評価側のクラス件数が足りないため描画できません。</p>';
  const paths = available
    .map((m) => {
      const points = m.ranking[key].filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
      const sampled = points.filter(
        (_, i) =>
          i === 0 ||
          i === points.length - 1 ||
          i % Math.max(1, Math.ceil(points.length / 300)) === 0,
      );
      const d = sampled
        .map(
          (p, i) =>
            (i ? 'L' : 'M') + (48 + 408 * p.x).toFixed(2) + ' ' + (240 - 208 * p.y).toFixed(2),
        )
        .join(' ');
      const index = models.indexOf(m);
      return (
        '<path d="' +
        d +
        '" fill="none" stroke="' +
        colors[index % colors.length] +
        '" stroke-width="2.5"' +
        (m.id === 'baseline' ? ' stroke-dasharray="7 4"' : '') +
        '><title>' +
        esc(m.label) +
        '</title></path>'
      );
    })
    .join('');
  return (
    '<figure class="comparison-chart"><figcaption>' +
    esc(title) +
    '</figcaption><svg viewBox="0 0 490 286" role="img" aria-label="' +
    esc(title + '。同じ評価曲で得た各モデルの曲線。値は隣の比較表にあります。') +
    '"><path d="M48 32 V240 H456" fill="none" stroke="#8da4c0"/><text x="32" y="244">0</text><text x="450" y="260">1</text><text x="28" y="38">1</text><text x="180" y="279">' +
    (key === 'roc' ? '偽陽性率（FP / 対象外）' : '再現率（Recall）') +
    '</text><text x="52" y="20">' +
    (key === 'roc' ? '真陽性率（Recall）' : '適合率（Precision）') +
    '</text>' +
    paths +
    '</svg><ul class="comparison-legend">' +
    models
      .map(
        (m, i) =>
          '<li><span style="--curve-color:' +
          colors[i % colors.length] +
          '"></span>' +
          esc(m.label) +
          (m.status === 'failed' ? '（未完了）' : '') +
          '</li>',
      )
      .join('') +
    '</ul><p>同点スコアをまとめて計算。描画は最大約300点、指標と出力は全評価点を使用します。同じ曲線は重なって表示されます。</p></figure>'
  );
}
function calibrationFigure(bins) {
  return (
    '<figure class="comparison-chart"><figcaption>推定確率と実際の割合</figcaption><svg viewBox="0 0 490 286" role="img" aria-label="ロジスティック回帰の校正図。横軸は平均推定確率、縦軸は実際の対象割合。値と曲数は表にあります"><path d="M48 32 V240 H456 M48 240 L456 32" fill="none" stroke="#91a7bd" stroke-dasharray="5 4"/>' +
    bins
      .map(
        (b) =>
          '<circle cx="' +
          (48 + 408 * b.mean).toFixed(2) +
          '" cy="' +
          (240 - 208 * b.actual).toFixed(2) +
          '" r="5" fill="#75dfd0"><title>' +
          esc(b.n + '曲、平均 ' + b.mean + '、実際 ' + b.actual) +
          '</title></circle>',
      )
      .join('') +
    '<text x="48" y="20">実際の対象割合</text><text x="190" y="279">平均推定確率</text></svg></figure>'
  );
}
function resultView(state) {
  const c = state.analyticsStudio.comparison,
    r = c.result;
  if (!r) return '';
  const successful = r.models.filter((m) => m.status !== 'failed'),
    all = [...r.models, r.baseline];
  let body =
    '<section class="panel comparison-result"><h2>同じ曲・同じ分割での評価</h2><p>' +
    esc(r.target.label) +
    ' / 共通対象 ' +
    r.scope.available +
    '曲 / 評価 ' +
    r.n +
    '曲 / ' +
    r.plan.splits.length +
    '分割 / ' +
    esc(
      { cv: '層化交差検証', holdout: '層化ホールドアウト', time: '登録日時の分割' }[r.plan.mode],
    ) +
    '</p><p>多数派の基準は各学習側から計算しています。正解率だけで優劣を決めず、クラスの偏り・未収束・分割ごとの違いも確認してください。</p>';
  body += r.warnings.map((w) => '<p class="analysis-warning">' + esc(w) + '</p>').join('');
  if (r.thresholdAdjusted)
    body +=
      '<p class="analysis-warning">閾値を変更し、保存した評価スコアを再集計しました。再学習はしていません。この評価曲で選んだ閾値の最終精度は未検証です。</p>';
  body +=
    '<p>まずバランス正解率・F1・ROC-AUCを確認できます。未完了や未定義の値は「—」です。</p>' +
    table(
      ['モデル', '状態 / 評価n', 'バランス正解率', 'F1', 'ROC-AUC'],
      all.map((m) => [
        esc(m.label),
        esc(status(m)) + ' / ' + esc(m.metrics?.n ?? '—'),
        pct(m.metrics?.balancedAccuracy),
        num(m.metrics?.f1),
        num(m.metrics?.auc),
      ]),
      'モデル評価の要点',
    ) +
    sectionStart(state, 'comparison.metrics', 'すべての評価指標を見る（適合率・再現率・APなど）') +
    '<p class="comparison-scrollhint">表は横にスクロールできます。</p>' +
    table(
      [
        'モデル',
        '状態',
        '評価n',
        '正解率',
        'バランス正解率',
        '適合率',
        '再現率',
        '特異度',
        'F1',
        'ROC-AUC',
        'Average Precision',
        'LogLoss',
        'Brier',
        '計算時間',
      ],
      metricRows(all),
      'モデル比較。未定義・適用外は—',
    );
  body +=
    '<p>Average PrecisionはPR曲線の台形面積ではありません。LogLoss・Brier・校正表は推定確率を出すロジスティック回帰だけに表示します。SVMは判定値、決定木とRFは未校正の葉内割合です。生スコアの大きさをモデル間で比較しません。</p></details>';
  body += r.models
    .filter((m) => m.status !== 'succeeded')
    .map(
      (m) =>
        '<p class="analysis-warning">' +
        esc(m.label) +
        '：' +
        esc(m.error || m.warnings.join(' / ')) +
        '</p>',
    )
    .join('');
  body +=
    sectionStart(state, 'comparison.curves', 'ROC・PR曲線でモデルを比較する') +
    '<div class="comparison-charts">' +
    curve(all, 'roc', 'ROC曲線') +
    curve(all, 'pr', 'Precision–Recall曲線') +
    '</div></details>';
  body +=
    sectionStart(state, 'comparison.folds', '分割ごとの平均とばらつき') +
    '<p>平均 ± 標本標準偏差です。分割は独立標本ではないため、信頼区間や有意差を示しません。ホールドアウト・日時分割の標準偏差は—です。</p>' +
    table(
      ['モデル', 'バランス正解率', 'F1', 'ROC-AUC', '有効分割数'],
      all.map((m) => {
        const f = m.summary || {};
        return [
          esc(m.label),
          num(f.balancedAccuracy?.mean) + ' ± ' + num(f.balancedAccuracy?.std),
          num(f.f1?.mean) + ' ± ' + num(f.f1?.std),
          num(f.auc?.mean) + ' ± ' + num(f.auc?.std),
          esc(f.auc?.validFolds ?? '—'),
        ];
      }),
      '分割ごとの評価の要約',
    ) +
    '</details>';
  body +=
    sectionStart(state, 'comparison.thresholds', '判定の閾値を変更する（再学習せず探索）') +
    (c.error ? '<p class="analysis-warning" role="alert">' + esc(c.error) + '</p>' : '') +
    '<p>境界と同じ値を対象に含むかも保存します。各モデルの単位は異なります。</p><div class="comparison-grid">' +
    successful
      .map(
        (m) =>
          '<fieldset><legend>' +
          esc(m.label) +
          '：' +
          esc(scoreLabel(m.scoreKind)) +
          '</legend><label class="control-label">閾値<input type="number" data-comparison-threshold="' +
          m.id +
          '" value="' +
          esc(c.thresholdDrafts?.[m.id] ?? m.threshold.value) +
          '" min="' +
          (m.scoreKind === 'margin' ? -1000000 : 0) +
          '" max="' +
          (m.scoreKind === 'margin' ? 1000000 : 1) +
          '" step="0.05"></label>' +
          select(
            '閾値と同じ値',
            'data-comparison-tie="' + m.id + '"',
            [
              ['positive', '対象に含む（≥）'],
              ['negative', '対象に含まない（>）'],
            ],
            m.threshold.tie,
          ) +
          '</fieldset>',
      )
      .join('') +
    '</div></details>';
  body +=
    sectionStart(state, 'comparison.confusion', '判定件数を確認する（混同行列）') +
    '' +
    table(
      [
        'モデル',
        '対象を対象と判定（TP）',
        '対象外を対象と判定（FP）',
        '対象を対象外と判定（FN）',
        '対象外を対象外と判定（TN）',
      ],
      all.map((m) => [
        esc(m.label),
        ...['tp', 'fp', 'fn', 'tn'].map((k) => esc(m.metrics?.[k] ?? '—')),
      ]),
      '同じ評価曲の判定件数',
    ) +
    '</details>';
  const logistic = successful.find((m) => m.id === 'logistic');
  if (logistic)
    body +=
      sectionStart(state, 'comparison.calibration', 'ロジスティック回帰の校正図・表') +
      '<p>同じ評価曲を確率区間に分けた確認表で、確率の校正学習は行っていません。</p>' +
      calibrationFigure(logistic.probability.bins) +
      table(
        ['推定確率の区間', '件数', '平均推定確率', '実際の対象割合'],
        logistic.probability.bins.map((b) => [
          esc(b.low + '〜' + b.high),
          esc(b.n),
          pct(b.mean),
          pct(b.actual),
        ]),
        '推定確率と実際の割合',
      ) +
      '</details>';
  body +=
    sectionStart(state, 'comparison.provenance', '学習設定・前処理・分割IDを確認する') +
    '<p>補完中央値・カテゴリの語彙・変換/尺度は学習側だけで基準を決めています。全曲モデルは作っていません。</p><pre class="history-json">' +
    esc(
      JSON.stringify(
        { plan: r.plan, models: r.models.map((m) => ({ id: m.id, foldResults: m.foldResults })) },
        null,
        2,
      ).slice(0, 30000),
    ) +
    '</pre><p>表示は先頭3万文字まで。全体は分析パッケージJSONに含まれます。</p></details>';
  const maps = successful.map((m) => new Map(m.predictions.map((p) => [p.id, p])));
  let predictions = successful[0]?.predictions || [];
  if (c.filter === 'disagree')
    predictions = predictions.filter(
      (p) => new Set(maps.map((map) => map.get(p.id).predicted)).size > 1,
    );
  if (c.filter === 'common-error')
    predictions = predictions.filter(
      (p) => maps.length >= 2 && maps.every((map) => map.get(p.id).predicted !== p.actual),
    );
  const pages = Math.max(1, Math.ceil(predictions.length / 20)),
    page = Math.min(c.page, pages - 1);
  body +=
    sectionStart(
      state,
      'comparison.predictions',
      '曲ごとの一致・不一致を見る（該当 ' + predictions.length + '曲）',
    ) +
    select(
      '表示する評価曲',
      'data-comparison-field="filter"',
      [
        ['all', 'すべて'],
        ['disagree', 'モデル間で予測が分かれた曲'],
        ['common-error', '全モデルが誤分類した曲'],
      ],
      c.filter,
    ) +
    '<p>完了した評価 ' +
    successful.length +
    'モデル / 該当 ' +
    predictions.length +
    '曲。未完了モデルは一致の判定に含めません。</p>';
  if (successful.length < 2)
    body += '<p>モデル間の一致・不一致には、評価を完了したモデルが2種類以上必要です。</p>';
  body += table(
    [
      '動画',
      '実際の対象',
      ...successful.map((m) => m.label + '：判定 / ' + scoreLabel(m.scoreKind)),
    ],
    predictions.slice(page * 20, page * 20 + 20).map((p) => [
      '<a href="https://www.nicovideo.jp/watch/' +
        esc(p.id) +
        '" target="_blank" rel="noopener noreferrer">' +
        esc(p.title) +
        '</a>',
      esc(p.actual),
      ...maps.map((map) => {
        const v = map.get(p.id);
        return esc(v.predicted) + ' / ' + num(v.score);
      }),
    ]),
    '共通評価曲の判定と、種類の異なるスコア',
  );
  body +=
    '<div class="analysis-actions"><button class="btn subtle" data-comparison-action="page" data-page="' +
    (page - 1) +
    '"' +
    (!page ? ' disabled' : '') +
    '>前の20曲</button><span>' +
    (page + 1) +
    ' / ' +
    pages +
    '</span><button class="btn subtle" data-comparison-action="page" data-page="' +
    (page + 1) +
    '"' +
    (page >= pages - 1 ? ' disabled' : '') +
    '>次の20曲</button><button class="btn subtle" data-comparison-action="csv">比較・分割・予測をCSV保存</button></div></details></section>';
  return body + historyCurrentControls(state);
}
export function comparisonWorkspace(state, rows, hero) {
  const c = state.analyticsStudio.comparison || comparisonDefaults(),
    a = state.analysis,
    config = c.config,
    blocked = blockedDatasetFeatures(a.treeTarget);
  const lists = (state.library.playlists || []).map((p) => [String(p.id), p.name]);
  let fields =
    '<fieldset class="analysis-playlists"><legend>分析対象のマイリスト（複数選択可）</legend><label class="check-field"><input type="checkbox" data-analysis-field="playlists" value=""' +
    (!a.playlists.length ? ' checked' : '') +
    '>ライブラリ全体</label>' +
    lists
      .map(
        ([id, name]) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="playlists" value="' +
          esc(id) +
          '"' +
          (a.playlists.includes(id) ? ' checked' : '') +
          '>' +
          esc(name) +
          '</label>',
      )
      .join('') +
    '</fieldset>';
  fields +=
    '<div class="comparison-grid">' +
    select(
      '歌唱者',
      'data-analysis-field="voice"',
      [['', 'すべて'], ...[...new Set(rows.flatMap(canonicalVoices))].sort().map((v) => [v, v])],
      a.voice,
    ) +
    select(
      '分類する条件',
      'data-analysis-field="treeTarget"',
      [
        ['playlist', '指定マイリストへの所属'],
        ['favorite', 'アプリ内のお気に入り'],
        ['views', '再生数の境界'],
      ],
      a.treeTarget,
    ) +
    (a.treeTarget === 'playlist'
      ? select(
          '対象とするマイリストID',
          'data-analysis-field="treePlaylist"',
          [['', '選択してください'], ...lists],
          a.treePlaylist,
        )
      : a.treeTarget === 'views'
        ? input('対象とする再生数（以上）', 'treeThreshold', a.treeThreshold, 0, 1e12)
        : '') +
    '</div>';
  fields +=
    '<fieldset class="analysis-features"><legend>説明に使う数値項目</legend>' +
    Object.entries(ALL_METRICS)
      .filter(([k]) => state.analyticsStudio.dataset || !['ageDays', 'viewsPerDay'].includes(k))
      .map(
        ([k, m]) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="features" value="' +
          k +
          '"' +
          (a.features.includes(k) ? ' checked' : '') +
          (blocked.includes(k) ? ' disabled' : '') +
          '>' +
          esc(m.label) +
          (blocked.includes(k) ? '（分類条件から分かるため除外）' : '') +
          '</label>',
      )
      .join('') +
    '</fieldset><fieldset class="analysis-features"><legend>カテゴリ項目</legend>' +
    [
      ['voice', '歌唱者'],
      ['genre', '推定ジャンル'],
      ['mood', '推定雰囲気'],
      ['tag', '保存済みタグ'],
    ]
      .map(
        ([k, l]) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="treeCategories" value="' +
          k +
          '"' +
          (a.treeCategories.includes(k) ? ' checked' : '') +
          '>' +
          l +
          '</label>',
      )
      .join('') +
    '</fieldset>';
  fields +=
    '<fieldset class="analysis-features"><legend>比較するモデル（2〜5種類）</legend>' +
    Object.entries(COMPARISON_MODELS)
      .map(
        ([k, m]) =>
          '<label class="check-field"><input type="checkbox" data-comparison-field="models" value="' +
          k +
          '"' +
          (config.models.includes(k) ? ' checked' : '') +
          '>' +
          m.label +
          '</label>',
      )
      .join('') +
    '</fieldset>';
  fields +=
    '<div class="comparison-grid">' +
    select(
      '学習・評価の分け方',
      'data-comparison-field="evaluation"',
      [
        ['cv', '層化交差検証'],
        ['holdout', '層化ホールドアウト'],
        ['time', '登録日時の古い曲 → 新しい曲'],
      ],
      config.evaluation,
    ) +
    (config.evaluation === 'cv'
      ? select(
          '共通の分割数',
          'data-comparison-field="folds"',
          [
            [3, '3分割'],
            [5, '5分割'],
            [10, '10分割（両クラス各10曲以上）'],
          ],
          config.folds,
        )
      : select(
          '評価側の割合（目安）',
          'data-comparison-field="holdout"',
          [
            [0.2, '20%'],
            [0.3, '30%'],
          ],
          config.holdout,
        )) +
    (config.evaluation === 'time'
      ? select(
          '登録日時を使う所属先',
          'data-comparison-field="timePlaylist"',
          [['', '現在所属するリストの最古の既知日時'], ...lists],
          config.timePlaylist,
        )
      : '') +
    '</div>';
  fields +=
    sectionStart(state, 'comparison.parameters', 'モデルごとの設定を変更する') +
    '<p>同じ対象・説明変数を使用します。標準の処理では、木/RFは元の数値、ロジスティック/SVMは件数の対数と学習側の標準化を使用します。データセットに明示した変換は先に適用します。重要度や全曲モデルは今回の比較では計算しません。</p><label class="check-field"><input type="checkbox" data-analysis-field="logCounts"' +
    (a.logCounts ? ' checked' : '') +
    '>ロジスティック/SVMの件数を ln(1+件数) にする（手法標準の変換時）</label><div class="comparison-grid">' +
    input('ロジスティック：正則化', 'logisticLambda', a.logisticLambda, 0.0001, 100, 0.001) +
    input('ロジスティック：最大反復', 'logisticIterations', a.logisticIterations, 1, 1000) +
    input('決定木：深さ', 'treeDepth', a.treeDepth, 1, 8) +
    input('決定木：最小葉件数', 'treeMinLeaf', a.treeMinLeaf, 1, 1000) +
    input('決定木：枝刈り', 'treeAlpha', a.treeAlpha, 0, 1, 0.001) +
    select(
      '決定木：分岐基準',
      'data-analysis-field="treeCriterion"',
      [
        ['gini', 'Gini'],
        ['entropy', 'エントロピー'],
      ],
      a.treeCriterion,
    ) +
    input('SVM：C', 'svmC', a.svmC, 0.001, 1000, 0.01) +
    '<label class="control-label">RBF gamma（auto または正の数値）<input data-analysis-field="svmGamma" value="' +
    esc(a.svmGamma) +
    '"></label>' +
    input('SVM：最大更新回数', 'svmIterations', a.svmIterations, 1, 100000) +
    input('RF：木の数', 'forestTrees', a.forestTrees, 10, 100) +
    input('RF：深さ', 'forestDepth', a.forestDepth, 1, 8) +
    input('RF：最小葉件数', 'forestMinLeaf', a.forestMinLeaf, 1, 1000) +
    select(
      'RF：分岐候補',
      'data-analysis-field="forestFeatures"',
      [
        ['sqrt', '項目数の平方根'],
        ['all', '全項目（バギング）'],
      ],
      a.forestFeatures,
    ) +
    '</div></details>';
  return (
    hero(
      'ANALYTICS STUDIO',
      'モデル比較',
      '同じ曲・ラベル・学習／評価の分割で、分類手法を比較する。',
    ) +
    studioToolbar(state) +
    '<div class="comparison-workspace"><section class="panel comparison-settings"><h2>比較の条件</h2><p>マイリスト名の意味は推測せず、IDで分類します。対象をモデルごとに間引かず、補完・変換の基準を学習側だけで決めます。SVMを含む場合は最大2000曲、それ以外は3000曲です。</p><p>追加フィルタ：' +
    esc(state.analyticsStudio.dataset?.name || 'なし') +
    '。期間・作者等はデータセット編集で設定できます。尺度設定は「手法標準」を使用してください。</p><fieldset' +
    (c.busy ? ' disabled' : '') +
    ' class="comparison-form">' +
    fields +
    '</fieldset>' +
    (c.error && !c.result
      ? '<p class="analysis-warning" role="alert">' + esc(c.error) + '</p>'
      : '') +
    (state.analyticsStudio.replaySource
      ? '<p>保存した入力データを使って再実行しています。</p>'
      : '') +
    '<div class="analysis-actions"><button class="btn primary" data-comparison-action="run"' +
    (c.busy || config.models.length < 2 || (a.treeTarget === 'playlist' && !a.treePlaylist)
      ? ' disabled'
      : '') +
    '>同じ分割で比較する</button>' +
    (c.busy
      ? '<button class="btn subtle" data-comparison-action="cancel">比較を中止</button>'
      : '') +
    '<button class="btn subtle" data-studio-action="dataset">対象・前処理を編集</button><button class="btn subtle" data-comparison-action="reset"' +
    (c.busy ? ' disabled' : '') +
    '>比較設定を初期値へ</button></div>' +
    (c.busy
      ? '<p role="status" aria-live="polite" data-comparison-progress>計算を準備しています…</p>'
      : '') +
    '</section>' +
    resultView(state) +
    '</div>'
  );
}
