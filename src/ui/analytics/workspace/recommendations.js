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
        (s.feedback.find((f) => f.id === r.id)?.value === v ? ' selected' : '') +
        '>' +
        label +
        '</option>',
    )
    .join('') +
  '</select></label>';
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
    '<section class="panel"><h2>1. 候補を用意する</h2><p>手元のJSON・CSVから読み込みます。外部サイトへの自動検索・取得や、ライブラリへの登録は行いません。公開状態は入力者の申告で、実際の状態を再確認したものではありません。</p><details class="analysis-help"><summary>候補ファイルの形式と入力例を確認する</summary><p>JSONは format: nico-shelf-candidates、schemaVersion: 1、source（入手元）、records（候補の配列）。各行は id、title、status（public/private/deleted/unknown）、voices、tags、producers（文字列の配列）、uploader。CSVは同じ列名で、配列を | で区切ります。statusがpublicの候補だけを使います。最大2000件・4MBです。利用条件を確認して入手したメタデータを使ってください。</p>' +
    button('sample', 'JSON入力例を保存') +
    '</details><label class="control-label">候補JSON・CSVを選択<input type="file" accept=".json,.csv,application/json,text/csv" data-rec-import' +
    (s.busy ? ' disabled' : '') +
    '></label><details class="analysis-help"><summary>JSON・CSVを貼り付けて読み込む</summary><label class="control-label">入手元（CSV・JSON配列用）<input data-rec-source value="利用者が確認した候補" maxlength="200"></label><label class="control-label">候補データ<textarea data-rec-text rows="6" placeholder="入力例のJSONを編集して貼り付け"></textarea></label>' +
    button('import', '貼り付けた候補を読み込む', s.busy) +
    '</details>';
  h +=
    '<p>現在の候補：<strong>' +
    (s.pool?.records.length || 0) +
    '件</strong> / 入手元：' +
    esc(s.pool?.source || '未読込') +
    '</p></section>';
  h +=
    '<section class="panel"><h2>2. 比較する曲と並べ方を選ぶ</h2><p>この画面の比較基準は下のリスト選択です。他画面の分析対象・数値の前処理とは独立しています。選択リストはIDで処理し、名前から好みや時期を推測しません。</p><div class="recommendation-grid"><label class="control-label">比較基準の登録曲（最大3000曲）<select data-rec-config="playlistId"' +
    (s.busy ? ' disabled' : '') +
    '>' +
    choices
      .map(
        ([id, label]) =>
          '<option value="' +
          esc(id) +
          '"' +
          (id === c.playlistId ? ' selected' : '') +
          '>' +
          esc(label) +
          '</option>',
      )
      .join('') +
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
    '>候補のうち「好き」と明示した曲も比較基準に加える</label><p>「興味なし」は候補から除きます。未評価を嫌いとみなしません。選択した登録曲のカテゴリから語彙・重みを作り、候補にも同じ変換を使います。「好き」を加えた候補自身も結果に残るため、この場合の類似度は本人の記録の影響を含みます。</p><div class="recommendation-actions">' +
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
      '曲（特徴なし ' +
      r.counts.referenceNoFeatures +
      ' / 明示した好きの追加 ' +
      r.counts.likedReferences +
      '） / 比較できる候補 ' +
      r.counts.eligible +
      '曲 / 表示 ' +
      r.records.length +
      '曲</p><p>重複行 ' +
      r.counts.duplicate +
      ' / 既登録 ' +
      r.counts.registered +
      ' / 状態・重複競合による除外 ' +
      r.counts.unavailable +
      ' / 興味なし ' +
      r.counts.dismissed +
      ' / 特徴なし ' +
      r.counts.noFeatures +
      ' / 共通する取得済み特徴なし ' +
      r.counts.noOverlap +
      '</p><p>語彙 ' +
      r.vocabulary.size +
      '項目（上限外 ' +
      r.vocabulary.truncated +
      '）。曲名・音源・再生数は類似度に使いません。基準にない特徴は計算から除外するため、共通特徴が少なくても高い値になる場合があります。</p>';
    h +=
      '<div class="recommendation-summary"><p>調整後の平均類似度 <strong>' +
      num(r.comparison.meanSimilarity) +
      '</strong></p><p>類似度順だけの場合 <strong>' +
      num(r.comparison.relevanceOnlyMean) +
      '</strong></p><p>両方の上位に共通する候補 <strong>' +
      r.comparison.overlap +
      '曲</strong></p><p>調整後の特徴カバレッジ <strong>' +
      r.comparison.coveredFeatures +
      '項目</strong></p></div><p>類似度は0〜1。多様性は、先に選んだ候補と似すぎる候補の選択値を下げます。順位ごとに選び直すため、選択値は全体で同一の尺度として比較しないでください。カバレッジは使用語彙の項目数で、推薦の正確さを表しません。</p>' +
      r.warnings.map((w) => '<p class="small-note">' + esc(w) + '</p>').join('') +
      (r.reason ? '<p>' + esc(r.reason) + '</p>' : '');
    h += table(
      ['順位 / 類似度のみ', '候補曲', 'メタデータ類似度', '共通する特徴（最大3）', '記録'],
      r.records.map((x) => [
        x.rank + ' / ' + x.baselineRank,
        song(x),
        num(x.relevance),
        x.reasons.map((t) => esc(RECOMMENDATION_FIELDS[t.field] + ': ' + t.value)).join('<br>') +
          (x.unknownItems ? '<br>基準にない特徴 ' + x.unknownItems + '項目' : ''),
        feedback(x, s),
      ]),
      '候補の比較結果',
    );
    h +=
      button('csv', '結果CSVを保存', s.busy || s.stale) +
      '<p class="small-note">CSVはこの結果の条件・記録時点を使います。入力識別子：' +
      esc(r.inputHash) +
      '</p></section>';
  }
  if (s.pool) {
    const unique = [...new Map(s.pool.records.map((x) => [x.id, x])).values()],
      page = Math.max(0, Math.min(s.page, Math.max(0, Math.ceil(unique.length / 20) - 1)));
    h +=
      '<section class="panel" data-rec-list><h2>候補の記録一覧</h2><p>推薦結果から外れた曲も、ここで記録を確認・解除できます。聴いたことは自動記録しません。</p>' +
      table(
        ['候補曲', '入力された状態', '記録'],
        unique
          .slice(page * 20, (page + 1) * 20)
          .map((x) => [song(x), esc(x.status), feedback(x, s)]),
        '候補全体の記録一覧',
      ) +
      '<div class="recommendation-actions">' +
      button('previous', '前の20件', s.busy || page === 0) +
      '<span>' +
      (page + 1) +
      ' / ' +
      Math.max(1, Math.ceil(unique.length / 20)) +
      '</span>' +
      button('next', '次の20件', s.busy || (page + 1) * 20 >= unique.length) +
      '</div></section>';
  }
  h +=
    '<section class="panel"><h2>候補・記録を保存する</h2><p>初期状態はメモリのみです。保存を選ぶと、候補の曲名・メタデータ・好みの記録・条件がこの端末に残ります。同じ端末の保管自体を暗号化する保証はありません。アカウントごとに分離し、サーバーには送りません。自動保存はせず、変更後は再び保存してください。分析の「保存・履歴」とは別の領域です。</p><p>' +
    (s.stored ? 'このアカウントの端末保存あり' : 'このアカウントの端末保存なし') +
    (s.dirty ? ' / 現在の変更は未保存' : '') +
    '</p><div class="recommendation-actions">' +
    button('save', '現在の内容を端末に保存', s.busy || !s.pool) +
    button('forget', 'このアカウントの端末保存を削除', s.busy) +
    button('export', '候補・記録JSONを保存', s.busy || !s.pool) +
    button('clear', 'メモリ内の候補・記録を消す', s.busy) +
    '</div><p>JSONには曲名と記録が含まれます。共有前に確認してください。JSONを別のアカウントへ読み込む場合は、その操作を行ったアカウントのデータとして扱います。</p></section></div>';
  return h;
}
