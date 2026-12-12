import { ADVANCED_METHODS } from '../../../app/analytics/discovery/config.js';
import { esc } from '../../../lib.js';
import { EXPLORATION_METHODS, CATEGORY_FIELDS } from '../../../app/analytics/exploration/config.js';
import { studioToolbar } from './home.js';
import { table } from '../components/html.js';
const number = (n) =>
  Number.isFinite(n)
    ? Number(n.toPrecision(5)).toLocaleString('ja-JP', { maximumFractionDigits: 6 })
    : '—';
const percent = (n) => (Number.isFinite(n) ? (100 * n).toFixed(1) + '%' : '—');
const song = (id, titles) =>
  '<a href="https://www.nicovideo.jp/watch/' +
  esc(id) +
  '" target="_blank" rel="noopener noreferrer">' +
  esc(titles.get(id) || id) +
  '</a>';
const button = (mode, index, label, disabled = false, action = 'drilldown') =>
  '<button type="button" class="btn subtle explore-pick" data-pipeline-action="' +
  action +
  '" data-explore-mode="' +
  mode +
  '" data-explore-index="' +
  index +
  '"' +
  (disabled ? ' disabled' : '') +
  '>' +
  esc(label) +
  '</button>';
export function explorationHome(state, hero) {
  return (
    hero('EXPLORATION', '探索・発見', 'カテゴリのつながりや、似た特徴・珍しい特徴から曲を探す。') +
    studioToolbar(state) +
    '<section class="panel exploration-home"><p>各手法はパイプラインの2ステップ（入力 → 分析）で始められます。対象はデータセット編集、数値項目は実行画面で変更できます。計算はこのブラウザ内です。</p><div class="studio-goals">' +
    [...EXPLORATION_METHODS, ...ADVANCED_METHODS]
      .map(
        (m) =>
          '<button type="button" class="studio-goal" data-pipeline-action="template" data-template="' +
          m.id +
          '"><small>' +
          esc(m.label) +
          '</small><strong>' +
          esc(m.goal) +
          '</strong><span>' +
          esc(m.description) +
          '</span><span>条件を設定する →</span></button>',
      )
      .join('') +
    '</div><p>音源は解析しません。近さや珍しさは、選んだメタデータと対象ライブラリ内での値です。曲の品質・好み・因果関係を示すものではありません。</p></section>'
  );
}
function correspondenceChart(d) {
  const m = d.model;
  if (!m.dimensions)
    return '<p role="status">慣性がほぼ0のため、カテゴリの関係を表す軸はありません。クロス表を確認してください。</p>';
  const points = [
    ...m.rowCoordinates.map((v, i) => ({ v, key: 'R' + (i + 1), row: true })),
    ...m.columnCoordinates.map((v, i) => ({ v, key: 'C' + (i + 1), row: false })),
  ];
  const mx = Math.max(0.01, ...points.map((p) => Math.abs(p.v[0]))),
    my = Math.max(0.01, ...points.map((p) => Math.abs(p.v[1] || 0)));
  const scale = Math.min(235 / mx, 145 / my);
  return (
    '<div class="explore-figure" tabindex="0" role="region" aria-label="分析図。横にスクロールできます"><svg class="explore-chart" viewBox="0 0 600 390" role="img" aria-label="対応分析。第1軸の寄与率' +
    percent(m.explained[0]) +
    '、' +
    (m.dimensions > 1 ? '第2軸' + percent(m.explained[1]) : '第2軸なし') +
    '。丸は行、四角は列。座標と曲の選択は下の表から操作できます"><line x1="45" y1="185" x2="550" y2="185"/><line x1="300" y1="30" x2="300" y2="340"/>' +
    points
      .map((p) => {
        const x = 300 + scale * p.v[0],
          y = 185 - scale * (p.v[1] || 0);
        return (
          (p.row
            ? '<circle cx="' + x + '" cy="' + y + '" r="5" class="explore-row"/>'
            : '<rect x="' +
              (x - 5) +
              '" y="' +
              (y - 5) +
              '" width="10" height="10" class="explore-column"/>') +
          '<text x="' +
          (x + 8) +
          '" y="' +
          (y - 7) +
          '">' +
          p.key +
          '</text>'
        );
      })
      .join('') +
    '<text x="45" y="375">第1軸 ' +
    percent(m.explained[0]) +
    ' / 第2軸 ' +
    (m.dimensions > 1 ? percent(m.explained[1]) : 'なし') +
    '</text></svg></div><p>丸＝行（R）、四角＝列（C）。重なった点は座標表で確認できます。先頭2軸への投影で、両側の主座標を同じ単位の尺度で描いています。行点と列点の距離を近さとして読みません。</p>'
  );
}
function networkChart(d) {
  if (!d.nodes.length)
    return '<p>条件を満たすノードがありません。最低曲数や対象を確認してください。</p>';
  const pos = d.nodes.map((_, i) => ({
    x: 300 + 235 * Math.cos((2 * Math.PI * i) / d.nodes.length - Math.PI / 2),
    y: 275 + 225 * Math.sin((2 * Math.PI * i) / d.nodes.length - Math.PI / 2),
  }));
  return (
    '<div class="explore-figure" tabindex="0" role="region" aria-label="分析図。横にスクロールできます"><svg class="explore-chart" viewBox="0 0 600 560" role="img" aria-label="共起ネットワーク。' +
    d.nodes.length +
    'ノード、' +
    d.edges.length +
    '本の無向辺。配置は円形で距離に意味はありません。曲の選択は下の表から操作できます">' +
    d.edges
      .map(
        (e) =>
          '<line x1="' +
          pos[e.source].x +
          '" y1="' +
          pos[e.source].y +
          '" x2="' +
          pos[e.target].x +
          '" y2="' +
          pos[e.target].y +
          '" class="explore-edge"/>',
      )
      .join('') +
    pos
      .map(
        (p, i) =>
          '<circle cx="' +
          p.x +
          '" cy="' +
          p.y +
          '" r="9" class="explore-row"/><text x="' +
          (p.x - 8) +
          '" y="' +
          (p.y - 14) +
          '">N' +
          (i + 1) +
          '</text>',
      )
      .join('') +
    '</svg></div><p>番号は下のノード表に対応します。円形配置の距離や線の交差に意味はありません。辺は無向で、色だけに意味を持たせていません。</p>'
  );
}
function outlierChart(d) {
  const bins = Array.from({ length: 20 }, () => 0);
  for (const r of d.records) bins[Math.min(19, Math.floor(r.score * 20))]++;
  const max = Math.max(1, ...bins);
  return (
    '<div class="explore-figure" tabindex="0" role="region" aria-label="分析図。横にスクロールできます"><svg class="explore-chart" viewBox="0 0 600 240" role="img" aria-label="全' +
    d.records.length +
    '曲の外れ度分布。0から1の20区間。しきい値' +
    d.threshold +
    '以上は' +
    d.records.filter((r) => r.flagged).length +
    '曲">' +
    bins
      .map(
        (n, i) =>
          '<rect x="' +
          (40 + i * 26) +
          '" y="' +
          (200 - (n / max) * 170) +
          '" width="22" height="' +
          (n / max) * 170 +
          '" class="explore-row"/>',
      )
      .join('') +
    '<line x1="' +
    (40 + d.threshold * 520) +
    '" x2="' +
    (40 + d.threshold * 520) +
    '" y1="15" y2="205" class="explore-threshold"/><text x="40" y="228">0</text><text x="275" y="228">外れ度</text><text x="550" y="228">1</text></svg></div>'
  );
}
export function explorationOutput(a, titles, disabled = false) {
  const d = a.data;
  if (['failed', 'blocked'].includes(a.status))
    return '<p>この探索は未完了です。設定と対象を確認してください。</p>';
  let html =
    '<div class="exploration-output"><p>有効 ' +
    d.ids.length +
    '曲' +
    (d.dropped ? ' / 欠損・対象カテゴリなし ' + d.dropped + '曲' : '') +
    '</p>';
  if (a.kind === 'ca') {
    const m = d.model;
    html +=
      '<p>総慣性 ' +
      number(m.inertia) +
      ' / 有効な軸 ' +
      m.dimensions +
      ' / 切り捨てた頻出カテゴリ 行' +
      d.omitted.rows +
      '・列' +
      d.omitted.columns +
      ' / 最低曲数未満 行' +
      d.omitted.rareRows +
      '・列' +
      d.omitted.rareColumns +
      '</p>' +
      correspondenceChart(d);
    for (const [mode, items, coordinates, masses, contributions, letter] of [
      ['row', d.rowItems, m.rowCoordinates, m.rowMass, m.rowContributions, 'R'],
      ['column', d.columnItems, m.columnCoordinates, m.columnMass, m.columnContributions, 'C'],
    ])
      html += table(
        ['番号・カテゴリ', '質量', '第1座標', '第2座標', '第1軸への寄与', '曲を選ぶ'],
        items.map((v, i) => [
          esc(letter + (i + 1) + ' ' + v.label),
          percent(masses[i]),
          number(coordinates[i][0]),
          number(coordinates[i][1]),
          percent(contributions[i][0]),
          button(mode, i, '該当曲', disabled),
        ]),
        mode === 'row' ? '行カテゴリの座標' : '列カテゴリの座標',
      );
    html +=
      '<p>クロス表は「重み / 共起曲数」。セルを押すと両方のカテゴリを持つ曲を開きます。</p>' +
      table(
        ['行 / 列', ...d.columnItems.map((v, i) => 'C' + (i + 1) + ' ' + v.label)],
        d.rowItems.map((v, i) => [
          esc('R' + (i + 1) + ' ' + v.label),
          ...d.columnItems.map((_, j) =>
            button(
              'cell',
              i * d.columnItems.length + j,
              number(m.table[i][j]) + ' / ' + d.counts[i][j],
              disabled || !d.counts[i][j],
            ),
          ),
        ]),
        '1曲の重みを分配したクロス表',
      );
  }
  if (a.kind === 'network') {
    html +=
      '<p>分母 ' +
      d.denominator +
      '曲 / 指標 ' +
      esc(d.metric) +
      ' / 非表示のカテゴリ ' +
      d.omittedNodes +
      ' / 表示上限を超えた辺 ' +
      d.omittedEdges +
      '</p>' +
      networkChart(d);
    html += table(
      ['番号・特徴', '曲数', '曲を選ぶ'],
      d.nodes.map((v, i) => [
        esc('N' + (i + 1) + ' ' + CATEGORY_FIELDS[v.field] + '：' + v.label),
        v.ids.length,
        button('node', i, '該当曲', disabled),
      ]),
      'ノード一覧',
    );
    html += table(
      ['共起する特徴', '共起曲数', 'Jaccard', 'cosine', 'lift', '曲を選ぶ'],
      d.edges.map((v, i) => [
        esc('N' + (v.source + 1) + ' × N' + (v.target + 1)),
        v.count,
        number(v.jaccard),
        number(v.cosine),
        number(v.lift),
        button('edge', i, '共起曲', disabled),
      ]),
      '辺の指標。最大40本',
    );
    if (!d.edges.length)
      html +=
        '<p role="status">しきい値を満たす辺はありません。最低曲数・指標の下限を調整してください。</p>';
  }
  if (a.kind === 'neighbors') {
    html +=
      '<p>基準曲：' +
      song(d.queryId, titles) +
      ' / 比較可能 ' +
      d.comparable +
      '曲 / 比較不能 ' +
      d.notComparable +
      '曲</p><p>混合距離は0に近いほど近くなります。数値距離は標準化後のRMSを d/(1+d) で0〜1へ圧縮。カテゴリは ' +
      esc(d.metric) +
      '。数値の指定重み ' +
      percent(d.numericWeight) +
      '。情報が欠けると実効重みが変わるため、比較項目数も確認してください。</p>' +
      button('rank', 0, '近傍曲をまとめて選ぶ', disabled);
    html += table(
      [
        '曲',
        '混合距離',
        '数値距離',
        'カテゴリ距離',
        '有効数値数 / 実効重み',
        '共通カテゴリ・近い数値',
      ],
      d.records.map((r) => [
        song(r.id, titles),
        number(r.distance),
        number(r.numericDistance),
        number(r.categoricalDistance),
        r.commonNumeric + ' / ' + percent(r.numericWeightUsed),
        esc(
          (r.sharedCategories.join('・') || '共通カテゴリなし') +
            ' / ' +
            [...r.differences]
              .sort((a, b) => a.delta - b.delta)
              .slice(0, 3)
              .map((v) => v.key + ':差' + number(v.delta) + '標準偏差')
              .join('、'),
        ),
      ]),
      '近傍曲と比較の根拠',
    );
    html += table(
      ['数値項目', '観測曲数', '平均（選択した変換後）', '標準偏差'],
      d.scaling.map((s) => [esc(s.key), s.count, number(s.mean), number(s.scale)]),
      '全対象で計算した数値尺度。欠損補完なし',
    );
  }
  if (a.kind === 'outliers') {
    html +=
      '<p>木 ' +
      d.model.trees +
      '本 / 1本の標本 ' +
      d.model.sampleSize +
      '曲 / しきい値 ' +
      d.threshold +
      ' / 候補 ' +
      d.records.filter((r) => r.flagged).length +
      '曲</p>' +
      outlierChart(d) +
      button('flagged', 0, 'しきい値以上の曲を選ぶ', disabled) +
      button('rank', 0, '順位から曲を選ぶ', disabled);
    html += table(
      ['順位・曲', '外れ度', '平均経路長', '判定'],
      d.records
        .slice(0, 100)
        .map((r, i) => [
          i + 1 + ' ' + song(r.id, titles),
          number(r.score),
          number(r.averagePath),
          r.flagged ? 'しきい値以上' : 'しきい値未満',
        ]),
      '外れ度の上位100曲。全件はCSV・チェックポイントに含みます',
    );
  }
  return html + '</div>';
}
export function explorationSelection(p, titles) {
  const s = p.inspection;
  if (!s || s.nodeId !== p.selected) return '';
  return (
    '<section class="panel exploration-selection"><h2>選択した曲群：' +
    s.ids.length +
    '曲</h2><p>固定した実行時点の入力です。先頭100曲を表示します。</p><div class="analysis-selected-videos">' +
    s.ids
      .slice(0, 100)
      .map((id) => song(id, titles))
      .join('') +
    '</div><p>' +
    button(s.mode, s.index, 'この条件の曲を次の分析へ渡す', p.stale || p.busy, 'extract') +
    '</p><p>抽出ステップを追加します。新しい実行後、下流へ分析を追加できます。順位抽出の件数はステップの設定で変更できます。</p></section>'
  );
}
