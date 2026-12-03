import { canonicalVoices } from '../../../discovery.js';
import { esc } from '../../../lib.js';
import { ALL_METRICS } from '../../../app/analytics/datasets/derived.js';
import { classifierMethod, fixedScaling } from '../../../app/analytics/datasets/processing.js';
import { ANALYSIS_METHODS } from '../../../app/analytics/data.js';
import {
  classificationTargetControls,
  classificationCategoryControls,
} from '../../analysis-classification.js';
import { ruleControls } from '../../analysis-rules.js';
import { select } from '../components/html.js';
import { studioToolbar } from './home.js';
export const USE_LABELS = Object.freeze({
  used: '分析へ入力',
  pairwise: '相関のペアごとに利用',
  included: '対象',
  duplicate: '重複・IDなし',
  scope: 'リスト・歌唱者の範囲外',
  deleted: '削除',
  private: '非公開',
  unconfirmed: '取得失敗・未確認',
  'published-period': '投稿期間外・日時欠損',
  'added-period': '登録期間外・日時欠損',
  tag: 'タグ条件外',
  producer: '作り手条件外',
  uploader: '投稿者条件外',
  rating: '評価条件外・欠損',
  views: '最低再生数外・欠損',
  'no-observed': '相関に使える観測値なし',
  'target-missing': '分類対象が欠損',
  'complete-case': '指定した完全ケースから除外',
  'missing-numeric': '手法の数値欠損除外',
  'sampled-out': '階層型の標本外',
});
const settingLabel = (v) =>
  ({
    method: '手法標準',
    raw: '元の値',
    'log-counts': 'ln(1+件数)',
    standard: '標準化',
    minmax: 'min-max',
    robust: '中央値・IQR',
    complete: '完全ケース',
  })[v] || v;
const number = (v) =>
  v === null
    ? '欠損'
    : typeof v === 'number'
      ? Number(v.toPrecision(6)).toLocaleString('ja-JP')
      : esc(v);
function input(field, label, value, type = 'text', attrs = '') {
  return (
    '<label class="control-label">' +
    esc(label) +
    '<input data-dataset-field="' +
    field +
    '" type="' +
    type +
    '" value="' +
    esc(value) +
    '" ' +
    attrs +
    '></label>'
  );
}
function choice(field, label, value, entries, disabled = false) {
  return (
    '<label class="control-label">' +
    esc(label) +
    '<select data-dataset-field="' +
    field +
    '"' +
    (disabled ? ' disabled' : '') +
    '>' +
    entries
      .map(
        ([v, l]) =>
          '<option value="' +
          esc(v) +
          '"' +
          (v === value ? ' selected' : '') +
          '>' +
          esc(l) +
          '</option>',
      )
      .join('') +
    '</select></label>'
  );
}
const fieldset = (title, body) =>
  '<fieldset class="analysis-rule-section"><legend>' +
  title +
  '</legend><div class="dataset-grid">' +
  body +
  '</div></fieldset>';
export function datasetResultNote(state) {
  const d = state.analyticsStudio?.envelope?.artifacts.find(
    (a) => a.type === 'dataset-audit',
  )?.data;
  if (!d) return '';
  const p = d.definition.preprocessing;
  const counts = {};
  for (const a of d.audit) counts[a.use] = (counts[a.use] || 0) + 1;
  return (
    '<section class="panel dataset-result-note"><h2>この結果のデータセット</h2><p>' +
    esc(d.definition.name) +
    ' / 基準日 ' +
    esc(d.definition.referenceDate) +
    ' UTC</p><p>変換 ' +
    esc(settingLabel(p.transform)) +
    ' / 尺度 ' +
    esc(settingLabel(p.scale)) +
    ' / 欠損 ' +
    esc(settingLabel(p.missing)) +
    '。分類の中央値・語彙・尺度は各分割の学習側だけで決めます。</p><p>' +
    Object.entries(counts)
      .map(([k, n]) => esc(USE_LABELS[k] || k) + ' ' + n + '件')
      .join(' / ') +
    '</p><button class="btn subtle" data-studio-action="dataset">入力ID・除外理由を確認する</button></section>'
  );
}
export function datasetWorkspace(state, rows, hero) {
  const a = state.analysis,
    d = state.analyticsStudio.dataset,
    p = d.preprocessing,
    s = d.scope,
    pr = state.analyticsStudio.preview;
  const metricChoices = Object.entries(ALL_METRICS).map(([k, v]) => [k, v.label]);
  let basic =
    '<label class="control-label">分析方法<select data-dataset-method>' +
    Object.entries(ANALYSIS_METHODS)
      .map(
        ([k, l]) =>
          '<option value="' +
          k +
          '"' +
          (a.method === k ? ' selected' : '') +
          '>' +
          esc(l) +
          '</option>',
      )
      .join('') +
    '</select></label>' +
    input('name', 'データセット名', d.name) +
    input('referenceDate', '派生値の基準日（UTC）', d.referenceDate, 'date');
  basic +=
    '<fieldset class="analysis-playlists dataset-wide"><legend>対象マイリスト：選択したIDの和集合</legend>' +
    [['', 'ライブラリ全体'], ...state.library.playlists.map((p) => [String(p.id), p.name])]
      .map(
        ([id, name]) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="playlists" value="' +
          esc(id) +
          '"' +
          ((id ? a.playlists.includes(id) : !a.playlists.length) ? ' checked' : '') +
          '> ' +
          esc(name) +
          (id ? '（' + esc(id) + '）' : '') +
          '</label>',
      )
      .join('') +
    '</fieldset>';
  basic += select(
    'voice',
    '歌唱キャラクター',
    [['', 'すべて'], ...new Set(rows.flatMap(canonicalVoices))].map((v) =>
      Array.isArray(v) ? v : [v, v],
    ),
    a.voice,
  );
  const scopeFields =
    input('scope.publishedFrom', '投稿：開始日', s.publishedFrom, 'date') +
    input('scope.publishedTo', '投稿：終了日', s.publishedTo, 'date') +
    input('scope.addedFrom', '確認可能な登録日時：開始日', s.addedFrom, 'date') +
    input('scope.addedTo', '確認可能な登録日時：終了日', s.addedTo, 'date') +
    choice('scope.addedPlaylist', '登録日時を参照するリストID', s.addedPlaylist, [
      ['', '全所属から最初の確認可能な日時'],
      ...state.library.playlists.map((p) => [String(p.id), p.name + '（' + p.id + '）']),
    ]) +
    input('scope.tag', 'タグに含む文字', s.tag) +
    input('scope.producer', '記録済み作り手に含む文字（投稿者と別）', s.producer) +
    input('scope.uploader', '投稿者に含む文字', s.uploader) +
    input(
      'scope.ratingMin',
      '最低評価（0〜5）',
      s.ratingMin,
      'number',
      'min="0" max="5" step="0.5"',
    ) +
    input(
      'scope.viewsMin',
      '最低再生数（0〜1兆）',
      s.viewsMin,
      'number',
      'min="0" max="1000000000000"',
    );
  let variables =
    a.method === 'regression'
      ? select('x', '説明変数', metricChoices, a.x) + select('y', '目的変数', metricChoices, a.y)
      : a.method === 'rules'
        ? ''
        : a.method === 'multiple'
          ? select('y', '目的変数', metricChoices, a.y)
          : '';
  if (!['rules', 'regression'].includes(a.method))
    variables +=
      '<fieldset class="analysis-features dataset-wide"><legend>数値項目（元データの値は変更しません）</legend>' +
      metricChoices
        .map(
          ([key, label]) =>
            '<label><input type="checkbox" data-analysis-field="features" value="' +
            key +
            '"' +
            (a.features.includes(key) ? ' checked' : '') +
            '><span>' +
            esc(label) +
            '</span></label>',
        )
        .join('') +
      '</fieldset>';
  if (classifierMethod(a.method))
    variables +=
      classificationTargetControls(state, rows, select) + classificationCategoryControls(a);
  if (a.method === 'rules') variables += ruleControls(state, rows, select);
  const processing =
    choice(
      'preprocessing.missing',
      '欠損の扱い',
      p.missing,
      [
        ['method', '手法標準（下の説明を参照）'],
        ['complete', '必要な数値・分類対象がそろう曲だけ'],
      ],
      a.method === 'rules',
    ) +
    choice(
      'preprocessing.transform',
      '件数の変換',
      p.transform,
      [
        ['method', '手法の現在設定を使う'],
        ['raw', '変換しない'],
        ['log-counts', '件数を ln(1+件数) に変換'],
      ],
      a.method === 'rules',
    ) +
    choice(
      'preprocessing.scale',
      '数値の尺度',
      p.scale,
      [
        ['method', '手法標準'],
        ['standard', '標準化（標本標準偏差）'],
        ['minmax', 'min-max'],
        ['robust', '中央値・IQRによる尺度'],
      ],
      fixedScaling(a.method),
    ) +
    (classifierMethod(a.method)
      ? input(
          'preprocessing.categoryMin',
          '学習側カテゴリ最低出現数（1〜1000）',
          p.categoryMin,
          'number',
          'min="1" max="1000"',
        ) +
        input(
          'preprocessing.categoryLimit',
          '学習側カテゴリ上限（1〜40）',
          p.categoryLimit,
          'number',
          'min="1" max="40"',
        )
      : '') +
    (a.method === 'rules'
      ? choice('preprocessing.binning', '数値の区間化（Apriori）', p.binning, [
          ['manual', '手動：上の境界を使う'],
          ['width', '等幅'],
          ['quantile', '等頻度（同順位は統合）'],
        ]) +
        input(
          'preprocessing.binCount',
          '自動区間数（2〜10）',
          p.binCount,
          'number',
          'min="2" max="10"',
        )
      : '');
  let body =
    fieldset('1. 分析対象', basic) +
    fieldset('2. 詳細な絞り込み（期間はUTC・両端の日を含む）', scopeFields) +
    fieldset('3. 変数と分類対象', variables) +
    fieldset('4. 前処理', processing) +
    '<p>欠損の手法標準：相関はペア単位、分類は学習側中央値、その他の数値分析は完全ケースです。相関ルールは欠損属性に項目を作りません。</p>' +
    '<p>主成分・因子・クラスタ・ロジスティック・SVMの尺度処理は手法標準です。分類のプレビュー統計は探索用で、学習や評価へ流用しません。登録順から日時を推測しません。</p><div class="analysis-actions"><button class="btn primary" id="dataset-preview"' +
    (a.busy ? ' disabled' : '') +
    '>' +
    (a.busy ? 'プレビュー中…' : 'プレビューを更新') +
    '</button>' +
    (a.busy ? '<button class="btn subtle" id="analysis-cancel">中止する</button>' : '') +
    '<button class="btn subtle" data-studio-action="analysis">この設定で分析画面へ</button><button class="btn subtle" id="dataset-reset">追加条件をリセット</button></div><p role="status" aria-live="polite">' +
    (a.busy
      ? 'ブラウザ内で集計しています。'
      : '設定を変えたらプレビューを更新してください。データは端末へ自動保存しません。') +
    '</p>';
  if (state.analyticsStudio.previewError)
    body +=
      '<div class="analysis-warning" role="alert">' +
      esc(state.analyticsStudio.previewError) +
      '</div>';
  if (pr) {
    body +=
      '<section class="dataset-preview"><h2>プレビュー：' +
      pr.counts.scoped +
      '曲 / 元の入力 ' +
      pr.counts.input +
      '件</h2><p>手法の入力候補 ' +
      pr.counts.methodInput +
      '曲。相関はセルごと、分類は目的変数の有無、数値分析は必要列の欠損で実際の利用が変わります。階層型の標本外は実行結果で確定します。</p>';
    body +=
      '<p>' +
      Object.entries(pr.counts.excluded)
        .map(([k, n]) => esc(USE_LABELS[k] || k) + ' ' + n + '件')
        .join(' / ') +
      '</p>';
    if (pr.blocked.length)
      body +=
        '<p class="analysis-warning">分類対象に依存するため使用しない項目：' +
        esc(pr.blocked.join('、')) +
        '</p>';
    body +=
      '<p class="dataset-scrollhint">表は横にスクロールできます。表を選ぶと左右キーでも移動できます。</p><div class="dataset-table-wrap" tabindex="0" role="region" aria-label="データ表。横スクロールと左右キーで移動できます"><table class="dataset-table"><caption>選択列の品質と、前処理前後の範囲（分類は探索用）</caption><thead><tr><th>項目・単位</th><th>欠損率・件数</th><th>不正値</th><th>元の最小〜最大</th><th>前処理後の最小〜最大</th><th>定数列</th></tr></thead><tbody>' +
      pr.columns
        .map(
          (c) =>
            '<tr><th>' +
            esc(c.label) +
            '（' +
            esc(c.unit) +
            '）</th><td>' +
            c.missing +
            ' / ' +
            pr.records.length +
            (c.missingRate === null ? '' : '（' + (c.missingRate * 100).toFixed(1) + '%）') +
            '</td><td>' +
            c.invalid +
            '</td><td>' +
            number(c.min) +
            ' 〜 ' +
            number(c.max) +
            '</td><td>' +
            number(c.afterMin) +
            ' 〜 ' +
            number(c.afterMax) +
            '</td><td>' +
            (c.constant ? '一定' : c.min === null ? '全欠損' : '変動あり') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div>';
    body +=
      '<details class="analysis-help"><summary>カテゴリの欠損・分類なし・頻度を確認する</summary>' +
      pr.categories
        .map(
          (c) =>
            '<h3>' +
            esc(c.label) +
            '</h3><p>未取得 ' +
            c.missing +
            '曲 / 分類・値なし ' +
            c.empty +
            '曲 / ' +
            c.distinct +
            '種類。上位40件を表示。</p><p>' +
            c.frequencies.map((f) => esc(f.value) + ' ' + f.count + '曲').join(' / ') +
            '</p>',
        )
        .join('') +
      '</details>';
    if (pr.classification)
      body +=
        '<p>分類の探索プレビュー：対象 ' +
        pr.classification.positive +
        '曲 / 対象外 ' +
        pr.classification.negative +
        '曲 / 分類対象が欠損 ' +
        pr.classification.missingTarget +
        '曲。数値補完 ' +
        pr.classification.imputed +
        'セル。カテゴリ最低 ' +
        pr.classification.categoryMin +
        '曲・最大 ' +
        pr.classification.categoryLimit +
        '項目。実際の語彙と中央値は各分割の学習側で選び直します。</p>';
    const page = Math.min(
      state.analyticsStudio.previewPage || 0,
      Math.max(0, Math.ceil(pr.audit.length / 20) - 1),
    );
    const values = new Map(pr.records.map((r) => [r.id, r]));
    body +=
      '<p class="dataset-scrollhint">表は横にスクロールできます。表を選ぶと左右キーでも移動できます。</p><div class="dataset-table-wrap" tabindex="0" role="region" aria-label="データ表。横スクロールと左右キーで移動できます"><table class="dataset-table"><caption>入力ID・除外理由と値の例（20件ずつ）</caption><thead><tr><th>動画ID・タイトル</th><th>利用・除外理由</th><th>元の値 → 前処理後</th></tr></thead><tbody>' +
      pr.audit
        .slice(page * 20, page * 20 + 20)
        .map(
          (a) =>
            '<tr><th>' +
            esc(a.id) +
            '<small>' +
            esc(a.title) +
            '</small></th><td>' +
            esc(USE_LABELS[a.use] || a.use) +
            '</td><td>' +
            (values.get(a.id) && a.reason === 'included'
              ? pr.columns
                  .slice(0, 3)
                  .map(
                    (c) =>
                      esc(c.label) +
                      ': ' +
                      number(values.get(a.id).raw[c.id]) +
                      ' → ' +
                      number(values.get(a.id).values[c.id]),
                  )
                  .join('<br>')
              : '—') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div><div class="analysis-actions"><button class="btn subtle" data-dataset-page="' +
      (page - 1) +
      '"' +
      (page === 0 ? ' disabled' : '') +
      '>前の20件</button><span>' +
      (page + 1) +
      ' / ' +
      Math.max(1, Math.ceil(pr.audit.length / 20)) +
      '</span><button class="btn subtle" data-dataset-page="' +
      (page + 1) +
      '"' +
      ((page + 1) * 20 >= pr.audit.length ? ' disabled' : '') +
      '>次の20件</button></div>';
    body +=
      '<div class="analysis-actions">' +
      [
        ['csv', 'データCSV'],
        ['arff', 'Weka用ARFF'],
        ['map', 'UTF-8属性対応表'],
        ['definition', '定義JSON'],
        ['json', 'データJSON'],
      ]
        .map(
          ([id, label]) =>
            '<button class="btn subtle" data-dataset-export="' + id + '">' + label + '</button>',
        )
        .join('') +
      '</div><p>CSV/ARFFは数値列とカテゴリのmulti-hot（最大80列）です。ARFFでは動画ID・タイトルを説明変数から外し、行の動画IDは対応表へ出力します。分類対象は末尾のclass_targetです。分類用は選択した説明項目だけを元の数値で出力します。外部ツールの交差検証でも補完・標準化・カテゴリ選択を学習側で行ってください。出力のカテゴリ辞書は全体の探索用です。属性IDはASCII、名称は対応表へ出力します。欠損はCSVの空欄／ARFFの ?。定義とデータは別ファイルです。相関ルールの同一取引を再現する場合は、分析結果の「分析元CSV／Weka用ARFF」を使ってください。</p><p>' +
      pr.notes.map(esc).join('<br>') +
      '</p></section>';
  }
  const actual = state.analyticsStudio.envelope?.artifacts.find(
    (a) => a.type === 'dataset-audit',
  )?.data;
  if (actual) {
    const page = state.analyticsStudio.previewPage || 0;
    body +=
      '<section class="dataset-preview"><h2>直前の実行で使ったID・除外理由</h2><p>実行済み結果の記録です。相関はペアごとの利用、階層型は実際の標本外も区別します。設定を変更すると破棄します。</p><p class="dataset-scrollhint">表は横にスクロールできます。表を選ぶと左右キーでも移動できます。</p><div class="dataset-table-wrap" tabindex="0" role="region" aria-label="データ表。横スクロールと左右キーで移動できます"><table class="dataset-table"><thead><tr><th>動画ID・タイトル</th><th>実行での利用・除外</th></tr></thead><tbody>' +
      actual.audit
        .slice(page * 20, page * 20 + 20)
        .map(
          (a) =>
            '<tr><th>' +
            esc(a.id) +
            '<small>' +
            esc(a.title) +
            '</small></th><td>' +
            esc(USE_LABELS[a.use] || a.use) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table></div><div class="analysis-actions"><button class="btn subtle" data-dataset-page="' +
      (page - 1) +
      '"' +
      (!page ? ' disabled' : '') +
      '>前の20件</button><span>' +
      (page + 1) +
      ' / ' +
      Math.ceil(actual.audit.length / 20) +
      '</span><button class="btn subtle" data-dataset-page="' +
      (page + 1) +
      '"' +
      ((page + 1) * 20 >= actual.audit.length ? ' disabled' : '') +
      '>次の20件</button><button class="btn subtle" data-dataset-export="audit">実行入力・除外理由CSV</button></div></section>';
  }
  return (
    hero(
      'ANALYTICS STUDIO',
      'データセットを編集',
      '対象・変数・前処理を選び、分析に渡る曲を確かめる。',
    ) +
    studioToolbar(state) +
    '<section class="panel dataset-workspace">' +
    body +
    '</section>'
  );
}
