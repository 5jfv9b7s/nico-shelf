import { esc } from '../../../lib.js';
import { methodMetadata } from '../../../app/analytics/methods/catalog.js';
import { studioToolbar } from './home.js';
const action = (id, label, extra = '', disabled = false) =>
  '<button type="button" class="btn subtle" data-history-action="' +
  id +
  '" ' +
  extra +
  (disabled ? ' disabled' : '') +
  '>' +
  label +
  '</button>';
const format = (v) =>
  v === null || v === undefined
    ? '—'
    : typeof v === 'number'
      ? Number.isFinite(v)
        ? esc(Number(v.toPrecision(7)))
        : '—'
      : esc(typeof v === 'object' ? JSON.stringify(v).slice(0, 600) : String(v));
const megabytes = (n) => ((Number(n) || 0) / 1048576).toFixed(2) + ' MB';
const date = (n) =>
  Number.isFinite(new Date(n).getTime()) ? esc(new Date(n).toLocaleString('ja-JP')) : '不明';
function resultTable(headers, rows, caption) {
  return (
    '<p class="history-scrollhint">表は横にスクロールできます。</p><div class="dataset-table-wrap" tabindex="0" role="region" aria-label="保存した値の表。左右キーで横スクロールできます"><table class="dataset-table"><caption>' +
    esc(caption) +
    '</caption><thead><tr>' +
    headers.map((x) => '<th>' + format(x) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map((row) => '<tr>' + row.map((v) => '<td>' + format(v) + '</td>').join('') + '</tr>')
      .join('') +
    '</tbody></table></div>'
  );
}
function savedResult(p, run) {
  const e = p.envelope,
    r = e.artifacts.find((a) => a.type === 'legacy-result').data,
    snapshot = p.snapshot;
  let body =
    '<section class="panel history-result"><h2>保存した結果：' +
    esc(methodMetadata(e.methodId)?.label || e.methodId) +
    '</h2><p>この表示は保存した値です。再計算も、最新ライブラリとの結合もしていません。</p><p>保存日時 ' +
    date(run?.createdAt || p.exportedAt) +
    ' / アプリ ' +
    esc(p.appVersion) +
    ' / ' +
    e.counts.used +
    '曲 / ' +
    (snapshot ? '入力データあり' : '入力データなし（同じデータでの再実行は不可）') +
    '</p><div class="analysis-actions">' +
    action('rerun', '保存した入力で新しく再実行', '', !snapshot || p.appVersion !== '0.32.0') +
    action('latest', '最新データで条件を再利用') +
    action('export', 'このパッケージを書き出す') +
    action('close-result', '結果表示を閉じる') +
    '</div>';
  if (p.appVersion !== '0.32.0')
    body +=
      '<p>アプリの版が異なるため、同じ数値の再現は保証できません。同じ入力での再実行は無効です。</p>';
  const metrics = Object.entries(e.metrics).slice(0, 50);
  if (metrics.length) body += resultTable(['指標', '保存した値'], metrics, '共通指標（未定義は—）');
  const scalar = Object.entries(r)
    .filter(
      ([k, v]) =>
        !['method', 'warning'].includes(k) &&
        (typeof v === 'number' || typeof v === 'boolean' || v === null),
    )
    .slice(0, 50);
  if (scalar.length) body += resultTable(['項目', '保存した値'], scalar, '手法の要約');
  if (Array.isArray(r.cells) && Array.isArray(r.keys))
    body += resultTable(
      ['項目', ...r.keys.slice(0, 7)],
      r.cells
        .slice(0, 50)
        .map((row, i) => [
          r.keys[i],
          ...(Array.isArray(row) ? row : [])
            .slice(0, 7)
            .map(
              (c) =>
                `${Number.isFinite(c?.r) ? c.r : '—'} (n=${Number.isSafeInteger(c?.n) && c.n >= 0 ? c.n : '—'})`,
            ),
        ]),
      '相関とペアごとの曲数（最大50行・8列）',
    );
  const labels = {
    models: '比較したモデルと評価',
    steps: 'パイプラインのステップ',
    coefficients: '係数',
    loadings: '負荷量',
    explained: '寄与率',
    eigenvalues: '固有値',
    groups: 'グループ',
    rules: '相関ルール',
    importance: '重要度',
    foldResults: '分割ごとの評価',
    predictions: '評価時の予測',
    points: '点・得点・残差',
    features: '説明項目',
  };
  for (const [key, label] of Object.entries(labels)) {
    const values = r[key];
    if (!Array.isArray(values) || !values.length) continue;
    const first = values[0],
      keys = first && typeof first === 'object' ? Object.keys(first).slice(0, 8) : ['value'];
    const rows = values
      .slice(0, 50)
      .map((v) =>
        keys.map((k) => (k === 'value' && (v === null || typeof v !== 'object') ? v : v?.[k])),
      );
    body +=
      '<details class="analysis-help"><summary>' +
      label +
      '（' +
      values.length +
      '行）</summary>' +
      resultTable(keys, rows, label) +
      '<p>最大50行・8列を表示しています。全データはパッケージJSONに含まれます。</p></details>';
  }
  const json = JSON.stringify(r, null, 2);
  body +=
    '<details class="analysis-help"><summary>詳細な保存値をJSONで確認する</summary><pre class="history-json">' +
    esc(json.slice(0, 100000)) +
    '</pre>' +
    (json.length > 100000
      ? '<p>表示は先頭10万文字までです。全体はパッケージを書き出してください。</p>'
      : '') +
    '</details>';
  if (snapshot)
    body +=
      '<details class="analysis-help"><summary>保存した入力データの動画IDを確認する（' +
      snapshot.ids.length +
      '曲）</summary><p>' +
      snapshot.ids.slice(0, 100).map(esc).join(' / ') +
      '</p><p>表示は100曲まで。全IDと入力値はパッケージに含まれます。ユーザーメモや説明文の全文は保存していません。</p></details>';
  return body + '</section>';
}
export function historyCurrentControls(state) {
  const e = state.analyticsStudio?.envelope;
  if (!e) return '';
  const h = state.analyticsStudio.history;
  return (
    '<section class="panel history-current"><h2>今回の分析を残す</h2><p>保存は選択制です。結果と必要な入力を端末に保存すると、同じ入力で再実行できます。</p><div class="analysis-actions">' +
    action(
      'save-current',
      h?.savedExecution === e.runId ? '端末に保存済み' : 'この結果を端末へ保存',
      '',
      h?.busy || h?.savedExecution === e.runId,
    ) +
    action('export-current', '分析パッケージJSONを書き出す', '', h?.busy) +
    '<button class="btn subtle" data-studio-action="history">保存設定・履歴を開く</button><button class="btn subtle" data-pipeline-action="handoff">この入力で次の分析を組む</button></div>' +
    (h?.error ? '<p role="alert">' + esc(h.error) + '</p>' : '') +
    '</section>'
  );
}
export function historyWorkspace(state, hero) {
  const h = state.analyticsStudio.history,
    p = h.prefs,
    busy = h.busy || h.loading,
    disabled = busy || !h.available;
  let body =
    '<section class="panel history-settings"><h2>この端末の保存設定</h2><p>タイトル・評価・選択した属性・分析結果がこの端末に残ります。表示はアカウント別に分けますが、端末内データの暗号化を保証する機能ではありません。保存を有効にした場合だけ書き込みます。</p><p class="history-mode">' +
    (p.enabled ? '端末保存：有効' : '端末保存：オフ（現在のタブのメモリのみ）') +
    '</p><div class="analysis-actions">' +
    (p.enabled
      ? action('disable', '保存を停止する（履歴は保持）', '', busy)
      : action('enable', 'この端末で保存を有効にする', '', disabled)) +
    action('refresh', '接続・履歴を再確認', '', busy) +
    '</div><div class="history-preferences"><label class="check-field"><input type="checkbox" data-history-pref="autosave"' +
    (p.autosave ? ' checked' : '') +
    (disabled || !p.enabled ? ' disabled' : '') +
    '>分析が終わったら自動保存する</label><label class="check-field"><input type="checkbox" data-history-pref="includeData"' +
    (p.includeData ? ' checked' : '') +
    (disabled ? ' disabled' : '') +
    '>結果保存・パッケージに入力データも含める</label><label class="control-label">実行結果の保持期間<select data-history-pref="retentionDays"' +
    (disabled ? ' disabled' : '') +
    '>' +
    [7, 30, 90, 365]
      .map(
        (n) =>
          '<option value="' +
          n +
          '"' +
          (p.retentionDays === n ? ' selected' : '') +
          '>' +
          n +
          '日</option>',
      )
      .join('') +
    '</select></label></div><p>保存済み実行 ' +
    h.usage.runs +
    '件 / 入力データ ' +
    h.usage.snapshots +
    '個 / 条件 ' +
    h.usage.definitions +
    '個 / 論理サイズ ' +
    megabytes(h.usage.bytes) +
    '（上限50 MB・実行50件）</p><p>同じ入力は内容ハッシュで共用します。入力を含めない保存は結果の閲覧用です。保持期間を過ぎた実行と、参照されなくなった入力は履歴の読み込み・保存時に削除します。保存条件は個別に削除するまで残します。</p>' +
    action('clear', 'このアカウントの端末履歴を全削除する', '', busy) +
    '</section>';
  body += historyCurrentControls(state);
  body +=
    '<section class="panel"><h2>保存した条件</h2><div class="analysis-actions">' +
    action('save-conditions', '現在の分析条件を保存', '', busy || !p.enabled) +
    '</div><ul class="history-list">' +
    h.definitions
      .map(
        (d) =>
          '<li><strong>' +
          esc(d.name) +
          '</strong><span>参照する結果 ' +
          d.runCount +
          '件</span><div class="analysis-actions">' +
          action(
            'definition-use',
            '最新データでこの条件を使う',
            'data-history-id="' + esc(d.hash) + '"',
            busy,
          ) +
          action('definition-export', '条件JSON', 'data-history-id="' + esc(d.hash) + '"', busy) +
          action(
            'definition-delete',
            '条件を削除',
            'data-history-id="' + esc(d.hash) + '"',
            busy || d.runCount > 0,
          ) +
          '</div></li>',
      )
      .join('') +
    '</ul>' +
    (h.definitions.length ? '' : '<p>保存した条件はありません。</p>') +
    '</section>';
  body +=
    '<section class="panel"><h2>分析履歴</h2><ul class="history-list">' +
    h.items
      .map(
        (r) =>
          '<li><strong>' +
          esc(r.name) +
          '</strong><span>' +
          esc(methodMetadata(r.methodId)?.label || r.methodId) +
          ' / ' +
          date(r.createdAt) +
          ' / ' +
          r.counts.used +
          '曲 / ' +
          (r.snapshotHash ? '入力あり' : '結果のみ') +
          ' / ' +
          (r.status === 'partial' ? '部分結果' : '完了') +
          '</span><div class="analysis-actions">' +
          action('view', '保存した結果を見る', 'data-history-id="' + esc(r.id) + '"', busy) +
          action('delete', 'この結果を削除', 'data-history-id="' + esc(r.id) + '"', busy) +
          '</div></li>',
      )
      .join('') +
    '</ul>' +
    (h.items.length
      ? ''
      : '<p>保存した分析結果はありません。新しい分析を実行して、結果の下の「この結果を端末へ保存」を選んでください。</p>') +
    '</section>';
  body +=
    '<section class="panel"><h2>JSONから読み込む</h2><p>分析パッケージまたは定義JSON（32 MB以内）を選びます。読み込みだけでは端末へ保存しません。読み込んだ内容は現在のアカウントの操作として扱い、元ファイルの所有者IDは信用しません。</p><label class="btn subtle history-file-label">JSONファイルを選択<input type="file" accept=".json,application/json" data-history-import' +
    (busy ? ' disabled' : '') +
    '></label></section>';
  if (h.imported) {
    body +=
      '<section class="panel"><h2>読み込んだ内容（未保存）</h2><div class="analysis-actions">' +
      action('import-save', '現在のアカウントの履歴に保存', '', busy || !p.enabled) +
      action('import-discard', '読み込み内容を破棄', '', busy) +
      '</div>' +
      (h.imported.kind === 'definition'
        ? '<p>条件：' +
          esc(h.imported.configuration.definition?.name || '分析条件') +
          '</p>' +
          action('latest', '最新データでこの条件を使う', '', busy)
        : '') +
      '</section>';
    if (h.imported.package) body += savedResult(h.imported.package);
  }
  if (h.selected) body += savedResult(h.selected.package, h.selected.run);
  return (
    hero(
      'ANALYTICS STUDIO',
      '保存・履歴',
      '保存した結果、同じ入力での再実行、最新データでの条件再利用。',
    ) +
    studioToolbar(state) +
    '<div class="history-workspace"><p><button class="btn subtle" data-studio-action="analysis">現在の分析へ戻る</button></p>' +
    (h.loading ? '<p role="status">端末の履歴を確認しています…</p>' : '') +
    (h.error ? '<div class="analysis-warning" role="alert">' + esc(h.error) + '</div>' : '') +
    (h.notice ? '<p role="status" aria-live="polite">' + esc(h.notice) + '</p>' : '') +
    body +
    '</div>'
  );
}
