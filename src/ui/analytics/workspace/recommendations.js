import { esc } from '../../../lib.js';
import { studioToolbar } from './home.js';
import { RECOMMENDATION_FIELDS } from '../../../app/analytics/discovery/recommendation-state.js';
import { table } from '../components/html.js';
const button = (action, label, disabled = false) =>
  '<button type="button" class="btn ' +
  (action === 'run' ? 'primary' : 'subtle') +
  '" data-rec-action="' +
  action +
  '"' +
  (disabled ? ' disabled' : '') +
  '>' +
  label +
  '</button>';
const num = (x) => (Number.isFinite(x) ? Number(x.toPrecision(4)).toLocaleString('ja-JP') : '—');
const song = (r) =>
  '<a href="https://www.nicovideo.jp/watch/' +
  esc(r.id) +
  '" target="_blank" rel="noopener noreferrer">' +
  esc(r.title || r.id) +
  ' ↗</a>';
const statuses = { like: '好き', dismiss: '興味なし', later: '後で聴く' };
const feedback = (r, s) =>
  '<label class="control-label">この曲への記録<select data-rec-feedback="' +
  esc(r.id) +
  '"' +
  (s.busy ? ' disabled' : '') +
  '>' +
  [['', '未評価'], ...Object.entries(statuses)]
    .map(
      ([v, label]) =>
        '<option value="' +
        v +
        '"' +
        ((s.feedback.find((f) => f.id === r.id)?.value || '') === v ? ' selected' : '') +
        '>' +
        label +
        '</option>',
    )
    .join('') +
  '</select></label>';
const disclosure = (s, key, label, body) =>
  '<details class="analysis-help recommendation-details" data-rec-section="' +
  key +
  '"' +
  (s.sections?.[key] ? ' open' : '') +
  '><summary>' +
  label +
  '</summary>' +
  body +
  '</details>';
const options = (values, current) =>
  values
    .map(
      ([v, label]) =>
        '<option value="' +
        esc(v) +
        '"' +
        (v === current ? ' selected' : '') +
        '>' +
        esc(label) +
        '</option>',
    )
    .join('');
function resultTable(r, s) {
  const page = Math.max(
      0,
      Math.min(s.resultPage || 0, Math.max(0, Math.ceil(r.records.length / 10) - 1)),
    ),
    start = page * 10;
  return (
    '<div data-rec-results>' +
    table(
      ['順位 / 類似度のみ', '候補曲', 'メタデータ類似度', '共通する特徴（最大3）', '記録'],
      r.records
        .slice(start, start + 10)
        .map((x) => [
          x.rank + ' / ' + x.baselineRank,
          song(x),
          num(x.relevance),
          x.reasons.map((t) => esc(RECOMMENDATION_FIELDS[t.field] + ': ' + t.value)).join('<br>') +
            (x.unknownItems ? '<br>基準にない特徴 ' + x.unknownItems + '項目' : ''),
          feedback(x, s),
        ]),
      '候補の比較結果',
    ) +
    '<nav class="recommendation-actions" aria-label="比較結果のページ">' +
    button('resultPrevious', '前の10件', s.busy || page === 0) +
    '<span>' +
    (r.records.length ? start + 1 : 0) +
    '〜' +
    Math.min(start + 10, r.records.length) +
    ' / ' +
    r.records.length +
    '曲</span>' +
    button('resultNext', '次の10件', s.busy || start + 10 >= r.records.length) +
    '</nav></div>'
  );
}
export function recommendationWorkspace(state, hero) {
  const s = state.analyticsStudio.recommendation;
  if (!s) return '<section class="panel" role="status">候補画面を読み込んでいます…</section>';
  const c = s.config,
    r = s.result,
    lists = state.library?.playlists || [],
    known = new Set(lists.map((p) => String(p.id)));
  const choices = [
    ['', 'ライブラリ全体'],
    ...lists.map((p) => [String(p.id), p.name + '（' + p.id + '）']),
  ];
  if (c.playlistId && !known.has(c.playlistId))
    choices.push([c.playlistId, '現在の一覧にないID：' + c.playlistId]);
  let h =
    hero(
      'CANDIDATE DISCOVERY',
      '未登録の候補を比べる',
      '自分で用意した候補を、登録曲のメタデータと比べる。',
    ) +
    studioToolbar(state) +
    '<div class="recommendation-workspace">';
  h +=
    '<section class="panel"><h2>1. 候補を用意する</h2><p>手元のJSON・CSVを読み込みます。外部サイトへの自動検索・取得やライブラリへの登録は行いません。公開状態は入力者の申告です。</p><label class="control-label">候補JSON・CSVを選択（2000件・4MBまで）<input type="file" accept=".json,.csv,application/json,text/csv" data-rec-import' +
    (s.busy ? ' disabled' : '') +
    '></label>';
  h += disclosure(
    s,
    'format',
    '候補ファイルの形式と入力例を確認する',
    '<p>JSONは format: nico-shelf-candidates、schemaVersion: 1、source（入手元）、records（候補の配列）。各行は id、title、status（public/private/deleted/unknown）、voices、tags、producers（文字列の配列）、uploader。CSVは同じ列名で、配列を | で区切ります。statusがpublicの候補だけを使います。利用条件を確認して入手したメタデータを使ってください。</p>' +
      button('sample', 'JSON入力例を保存'),
  );
  h += disclosure(
    s,
    'input',
    'JSON・CSVを貼り付けて読み込む',
    '<label class="control-label">入手元（CSV・JSON配列用）<input data-rec-source value="' +
      esc(s.draftSource || '利用者が確認した候補') +
      '" maxlength="200"></label><label class="control-label">候補データ<textarea data-rec-text rows="6" placeholder="入力例のJSONを編集して貼り付け">' +
      esc(s.draftText || '') +
      '</textarea></label>' +
      button('import', '貼り付けた候補を読み込む', s.busy),
  );
  h +=
    '<p>現在の候補：<strong>' +
    (s.pool?.records.length || 0) +
    '件</strong> / 入手元：' +
    esc(s.pool?.source || '未読込') +
    '</p></section>';
  h +=
    '<section class="panel"><h2>2. 比較する曲と並べ方を選ぶ</h2><div class="recommendation-grid"><label class="control-label">比較基準の登録曲（最大3000曲）<select data-rec-config="playlistId"' +
    (s.busy ? ' disabled' : '') +
    '>' +
    options(choices, c.playlistId) +
    '</select></label><label class="control-label">多様性の調整（0〜0.8、0は類似度順）<input type="number" min="0" max="0.8" step="0.05" data-rec-config="diversity" value="' +
    (Number.isFinite(c.diversity) ? c.diversity : '') +
    '"' +
    (s.busy ? ' disabled' : '') +
    '></label><label class="control-label">表示件数（1〜100）<input type="number" min="1" max="100" data-rec-config="limit" value="' +
    (Number.isFinite(c.limit) ? c.limit : '') +
    '"' +
    (s.busy ? ' disabled' : '') +
    '></label></div><fieldset><legend>比較に使う特徴</legend><div class="recommendation-fields">' +
    Object.entries(RECOMMENDATION_FIELDS)
      .map(
        ([k, label]) =>
          '<label><input type="checkbox" data-rec-config="fields" value="' +
          k +
          '"' +
          (c.fields.includes(k) ? ' checked' : '') +
          (s.busy ? ' disabled' : '') +
          '>' +
          label +
          '</label>',
      )
      .join('') +
    '</div></fieldset><label class="recommendation-check"><input type="checkbox" data-rec-config="useLikes"' +
    (c.useLikes ? ' checked' : '') +
    (s.busy ? ' disabled' : '') +
    '>「好き」と記録した候補も比較基準に加える</label>' +
    (c.useLikes
      ? '<p>好きの候補自身も結果に残るため、その曲の類似度は本人の記録の影響を含みます。</p>'
      : '');
  h += disclosure(
    s,
    'method',
    '比較の基準・多様性・記録の使い方を確認する',
    '<p>比較基準は上のリスト選択です。他画面の分析対象・数値の前処理とは独立しています。リストはIDで処理し、名前から好みや時期を推測しません。</p><p>選択した登録曲のカテゴリから語彙・重みを作り、候補にも同じ変換を使います。多様性を上げると、先に選んだ候補と似すぎる曲の選択値を下げます。選択値は順位ごとに条件が変わります。「興味なし」だけを候補から除き、未登録・未評価を嫌いとみなしません。</p>',
  );
  h +=
    '<div class="recommendation-actions">' +
    button('run', 'この条件で候補を比較する', s.busy || !s.pool) +
    (s.busy ? button('cancel', '処理を中止する') : '') +
    '</div><p role="status" aria-live="polite">' +
    (s.busy ? '処理中です。最大60秒で中止します。' : esc(s.notice)) +
    '</p>' +
    (s.error ? '<p class="analysis-warning" role="alert">' + esc(s.error) + '</p>' : '') +
    '</section>';
  if (r) {
    h +=
      '<section class="panel"><h2>3. 候補と推薦理由を確認する</h2>' +
      (s.stale
        ? '<p class="analysis-warning" data-rec-stale>前の条件・記録・ライブラリでの結果です。もう一度比較してください。</p>'
        : '') +
      '<p>比較基準 ' +
      r.counts.references +
      '曲 / 比較できる候補 ' +
      r.counts.eligible +
      '曲 / 表示 ' +
      r.records.length +
      '曲</p><p>類似度はメタデータの共通点を0〜1で表した値です。好きになる確率・音の近さ・曲の品質ではありません。</p><div class="recommendation-summary"><p>調整後の平均類似度<strong>' +
      num(r.comparison.meanSimilarity) +
      '</strong></p><p>類似度順だけの場合<strong>' +
      num(r.comparison.relevanceOnlyMean) +
      '</strong></p></div>';
    h += disclosure(
      s,
      'audit',
      '除外内訳・計算条件・比較指標を確認する',
      '<p>特徴なしの基準 ' +
        r.counts.referenceNoFeatures +
        ' / 好きの追加 ' +
        r.counts.likedReferences +
        ' / 重複行 ' +
        r.counts.duplicate +
        ' / 既登録 ' +
        r.counts.registered +
        ' / 状態・重複競合の除外 ' +
        r.counts.unavailable +
        ' / 興味なし ' +
        r.counts.dismissed +
        ' / 特徴なし ' +
        r.counts.noFeatures +
        ' / 共通特徴なし ' +
        r.counts.noOverlap +
        '</p><p>語彙 ' +
        r.vocabulary.size +
        '項目（上限外 ' +
        r.vocabulary.truncated +
        '）。曲名・音源・再生数は使いません。基準にない特徴は除外するため、共通点が少なくても高い類似度になる場合があります。</p><p>両方の上位に共通 ' +
        r.comparison.overlap +
        '曲 / 調整後の特徴カバレッジ ' +
        r.comparison.coveredFeatures +
        '項目。カバレッジは使用語彙の項目数で、推薦の正確さではありません。選択値を順位間で同じ尺度として比較しないでください。</p>' +
        r.warnings.map((w) => '<p class="small-note">' + esc(w) + '</p>').join('') +
        '<p class="small-note">入力識別子：' +
        esc(r.inputHash) +
        '</p>',
    );
    h +=
      (r.reason ? '<p>' + esc(r.reason) + '</p>' : '') +
      resultTable(r, s) +
      button('csv', '比較結果の全件CSVを保存', s.busy || s.stale) +
      '<p class="small-note">CSVはページに表示していない曲も含め、この結果の条件・記録時点を使います。</p></section>';
  }
  h +=
    '<section class="panel"><h2>候補・記録を保存する</h2><p>初期はメモリのみです。保存を選ぶと、候補の曲名・メタデータ・好みの記録・条件がこの端末に残ります。暗号化保管は保証しません。変更後は再び保存してください。</p><p>' +
    (s.stored ? 'このアカウントの端末保存あり' : 'このアカウントの端末保存なし') +
    (s.dirty ? ' / 現在の変更は未保存' : '') +
    '</p><div class="recommendation-actions">' +
    button('save', '現在の内容を端末に保存', s.busy || !s.pool) +
    button('forget', 'このアカウントの端末保存を削除', s.busy) +
    button('export', '候補・記録JSONを保存', s.busy || !s.pool) +
    button('clear', 'メモリ内の候補・記録を消す', s.busy) +
    '</div>';
  h += disclosure(
    s,
    'storage',
    '保存・削除・JSONの扱いを確認する',
    '<p>保存はアカウントごとに分離し、サーバーには送りません。自動保存はしません。分析の「保存・履歴」とは別領域です。端末保存の削除と、現在のメモリを消す操作は別です。</p><p>JSONには曲名と記録が含まれます。共有前に確認してください。別アカウントへ読み込む場合は、その操作を行ったアカウントのデータとして扱います。</p>',
  );
  h += '</section>';
  if (s.pool) {
    const unique = [...new Map(s.pool.records.map((x) => [x.id, x])).values()],
      page = Math.max(0, Math.min(s.page, Math.max(0, Math.ceil(unique.length / 20) - 1)));
    h +=
      '<section class="panel recommendation-records">' +
      disclosure(
        s,
        'records',
        '候補全体の記録を確認・変更する（' + unique.length + '曲）',
        '<div data-rec-list><p>結果に出ない曲の記録も確認・解除できます。聴いたことは自動記録しません。</p>' +
          table(
            ['候補曲', '入力された状態', '記録'],
            unique
              .slice(page * 20, (page + 1) * 20)
              .map((x) => [song(x), esc(x.status), feedback(x, s)]),
            '候補全体の記録一覧',
          ) +
          '<nav class="recommendation-actions" aria-label="候補全体の記録ページ">' +
          button('previous', '前の20件', s.busy || page === 0) +
          '<span>' +
          (page + 1) +
          ' / ' +
          Math.max(1, Math.ceil(unique.length / 20)) +
          '</span>' +
          button('next', '次の20件', s.busy || (page + 1) * 20 >= unique.length) +
          '</nav></div>',
      ) +
      '</section>';
  }
  return h + '</div>';
}
