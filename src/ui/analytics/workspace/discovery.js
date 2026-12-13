import { ALL_METRICS } from '../../../app/analytics/datasets/derived.js';
import { esc } from '../../../lib.js';
import { CATEGORY_FIELDS } from '../../../app/analytics/exploration/config.js';
import { DISCOVERY_METHODS } from '../../../app/analytics/discovery/config.js';
import { studioToolbar } from './home.js';
import { table } from '../components/html.js';
const num = (v) =>
  Number.isFinite(v)
    ? Number(v.toPrecision(5)).toLocaleString('ja-JP', { maximumFractionDigits: 6 })
    : '—';
const pct = (v) => (Number.isFinite(v) ? (100 * v).toFixed(1) + '%' : '—');
const song = (id, titles) =>
  '<a href="https://www.nicovideo.jp/watch/' +
  esc(id) +
  '" target="_blank" rel="noopener noreferrer">' +
  esc(titles.get(id) || id) +
  '</a>';
const pick = (mode, index, label, disabled) =>
  '<button type="button" class="btn subtle explore-pick" data-pipeline-action="drilldown" data-explore-mode="' +
  mode +
  '" data-explore-index="' +
  index +
  '"' +
  (disabled ? ' disabled' : '') +
  '>' +
  esc(label) +
  '</button>';
const figure = (svg) =>
  '<div class="explore-figure" tabindex="0" role="region" aria-label="分析図。横にスクロールできます">' +
  svg +
  '</div>';
export function discoveryHome(state, hero) {
  return (
    hero('MUSIC DISCOVERY', '音楽発見', '登録した曲の傾向を見直し、以前の曲を探し直す。') +
    studioToolbar(state) +
    '<section class="panel exploration-home"><p>対象は現在の分析対象です。リスト名や番号から期間や好みを決めません。日時が不明な曲は件数を表示し、聴いた履歴と登録日時を区別します。</p><div class="studio-goals">' +
    DISCOVERY_METHODS.map(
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
    ).join('') +
    '</div><p><button type="button" class="btn primary" data-studio-action="recommendation">未登録の候補を持ち込んで比較する →</button></p><p>計算はブラウザ内で行います。実行時点のメタデータを使った探索で、好きになる確率や曲の品質を判定するものではありません。</p></section>'
  );
}
export function advancedModes(kind) {
  return (
    {
      mca: [['category', 'カテゴリに該当する曲']],
      dbscan: [
        ['group', '密集群'],
        ['noise', 'ノイズ'],
      ],
      profile: [['category', 'カテゴリに該当する曲']],
      rediscover: [['rank', '候補の上位から']],
      timeline: [['window', '期間に登録・投稿された曲']],
      supporters: [['rank', '正の残差の上位から']],
    }[kind] || null
  );
}
export function advancedParameters(node, state, field) {
  const kind = node.kind,
    categories = Object.entries(CATEGORY_FIELDS),
    lists = new Map();
  for (const p of state?.library?.playlists || []) lists.set(String(p.id), p.name || p.id);
  for (const r of state?.analyticsStudio?.pipeline?.inputOverride?.rows || [])
    for (const p of r.memberships || [])
      if (p.present !== false && !lists.has(String(p.id))) lists.set(String(p.id), p.name || p.id);
  const choices = [
    ['', '対象全体／すべての所属'],
    ...Array.from(lists, ([id, label]) => [id, label + '（' + id + '）']),
  ];
  if (node.params.playlistId && !lists.has(node.params.playlistId))
    choices.push([node.params.playlistId, node.params.playlistId + '（現在の一覧にないID）']);
  let h = '';
  if (kind === 'mca')
    h +=
      field(node, 'rowField', '第1属性', categories) +
      field(node, 'columnField', '第2属性', categories) +
      field(node, 'thirdField', '第3属性（任意）', [['', '使わない'], ...categories]) +
      field(node, 'minCount', '最低出現曲数（1〜3000）') +
      field(node, 'maxItems', '各属性の上限カテゴリ数（2〜20）') +
      field(node, 'components', '保持する軸の上限（1〜8）');
  if (kind === 'dbscan')
    h +=
      field(node, 'eps', '近傍の半径 eps（0超〜100）') +
      field(node, 'minPts', '最低曲数 minPts（自分を含む2〜50）') +
      field(node, 'scale', '距離の尺度', [
        ['standard', '各項目を標準化'],
        ['none', '入力の尺度を保持'],
      ]);
  if (['profile', 'rediscover', 'timeline'].includes(kind))
    h +=
      field(node, 'field', '集計するカテゴリ', categories) +
      field(
        node,
        'playlistId',
        kind === 'profile' ? '比較するリスト' : '登録日時を使うリスト',
        choices,
      );
  if (node.params.referenceDate !== undefined)
    h += field(node, 'referenceDate', '基準日（JST・この日まで）');
  if (kind === 'profile') h += field(node, 'maxItems', '表示するカテゴリ数（5〜50）');
  if (kind === 'rediscover')
    h +=
      field(node, 'recentDays', '最近の構成を作る日数（1〜3650）') +
      field(node, 'oldDays', '過去候補にする経過日数（最近の期間以上）') +
      field(node, 'limit', '候補の上限（1〜100）');
  if (kind === 'timeline')
    h +=
      field(node, 'timeSource', '区間化する日時', [
        ['registered', '確認できた登録日時'],
        ['published', '動画の投稿日時'],
      ]) +
      field(node, 'binMonths', '期間幅', [
        [1, '1か月'],
        [3, '3か月'],
        [6, '6か月'],
        [12, '1年'],
      ]) +
      field(node, 'minWindow', '構成差に必要な各期間のカテゴリ判定曲数（1〜100）');
  if (kind === 'supporters')
    h +=
      field(node, 'reaction', '反応の指標', [
        ['mylists', 'ニコニコのマイリスト数'],
        ['comments', 'コメント数'],
        ['likes', 'いいね数'],
      ]) +
      field(node, 'minViews', '最低再生数（1以上）') +
      field(node, 'minAgeDays', '投稿からの最低経過日数（1以上）') +
      field(node, 'limit', '正の残差の候補上限（1〜100）');
  return h;
}
function pointChart(points, label) {
  const sample = points.slice(0, 400),
    mx = Math.max(0.01, ...sample.map((p) => Math.abs(p.x))),
    my = Math.max(0.01, ...sample.map((p) => Math.abs(p.y))),
    scale = Math.min(245 / mx, 145 / my);
  return figure(
    '<svg class="explore-chart" viewBox="0 0 600 370" role="img" aria-label="' +
      esc(label) +
      '。最大400点の先頭IDを表示。数値と曲の選択は表でも確認できます"><line x1="40" x2="560" y1="180" y2="180"/><line x1="300" x2="300" y1="25" y2="335"/>' +
      sample
        .map((p) => {
          const x = 300 + scale * p.x,
            y = 180 - scale * p.y;
          return p.role === 'noise'
            ? '<path class="discovery-noise" d="M' + (x - 4) + ' ' + (y - 4) + 'l8 8m-8 0l8 -8"/>'
            : p.role === 'border'
              ? '<rect x="' +
                (x - 3) +
                '" y="' +
                (y - 3) +
                '" width="6" height="6" class="explore-column"/>'
              : '<circle cx="' + x + '" cy="' + y + '" r="3" class="explore-row"/>';
        })
        .join('') +
      '<text x="40" y="358">' +
      esc(label) +
      '</text></svg>',
  );
}
function kDistanceChart(d) {
  const values = d.records.map((r) => r.kDistance).sort((a, b) => a - b),
    max = Math.max(0.001, d.eps, ...values);
  return figure(
    '<svg class="explore-chart" viewBox="0 0 600 250" role="img" aria-label="全曲のk-distanceを小さい順に表示。自分を含むminPts番目の距離。破線は設定したeps"><polyline class="discovery-line" points="' +
      values
        .map(
          (v, i) => 40 + (520 * i) / Math.max(1, values.length - 1) + ',' + (205 - (170 * v) / max),
        )
        .join(' ') +
      '"/><line class="explore-threshold" x1="40" x2="560" y1="' +
      (205 - (170 * d.eps) / max) +
      '" y2="' +
      (205 - (170 * d.eps) / max) +
      '"/><text x="40" y="238">k-distance（小さい順） / eps ' +
      num(d.eps) +
      '</text></svg>',
  );
}
function timelineChart(windows) {
  if (!windows.length) return '';
  const max = Math.max(1, ...windows.map((w) => w.n)),
    width = 520 / windows.length;
  let path = '',
    drawing = false;
  for (let i = 0; i < windows.length; i++) {
    const v = windows[i].distance;
    if (v === null) {
      drawing = false;
      continue;
    }
    path += (drawing ? ' L' : ' M') + (40 + (i + 0.5) * width) + ' ' + (205 - 170 * v);
    drawing = true;
  }
  return figure(
    '<svg class="explore-chart" viewBox="0 0 600 270" role="img" aria-label="期間ごとの曲数。折れ線は隣接期間のJS距離0〜1で、不明・曲数不足は線を切っています">' +
      windows
        .map(
          (w, i) =>
            '<rect class="explore-row" x="' +
            (40 + i * width) +
            '" y="' +
            (205 - (w.n / max) * 170) +
            '" width="' +
            Math.max(1, width - 2) +
            '" height="' +
            (w.n / max) * 170 +
            '"/>',
        )
        .join('') +
      '<path class="discovery-line" d="' +
      path +
      '"/><text x="40" y="240">棒：曲数（最大' +
      max +
      '） / 線：JS距離（0〜1）</text><text x="40" y="260">期間・件数・値は下の表で確認できます</text></svg>',
  );
}
export function discoveryOutput(a, titles, disabled) {
  const d = a.data;
  if (['failed', 'blocked'].includes(a.status))
    return '<p>この手法は未完了です。対象・設定と上の説明を確認してください。</p>';
  let h =
    '<div class="exploration-output discovery-output"><p>この成果物の有効ID ' +
    d.ids.length +
    '曲' +
    (d.dropped ? ' / 欠損・カテゴリなしの除外 ' + d.dropped + '曲' : '') +
    '</p>';
  if (a.kind === 'dbscan') {
    h +=
      '<p>密集群 ' +
      d.groupCount +
      ' / ノイズ ' +
      d.noise +
      '曲 / eps ' +
      num(d.eps) +
      ' / minPts ' +
      d.minPts +
      '</p>' +
      pointChart(d.records, '距離計算後の先頭2項目への投影') +
      '<p>丸＝core、四角＝border、×＝noise。色は群番号を表しません。全距離空間を2項目へ投影した図なので、重なって見えても同じ群とは限りません。</p>' +
      kDistanceChart(d) +
      '<p>k-distanceは自分を含めてminPts番目の距離です。折れ曲がりは半径を検討する目安で、自動的な最適値ではありません。</p>' +
      pick('noise', 0, 'ノイズの曲を見る', disabled);
    const groups = Array.from({ length: d.groupCount }, (_, i) => ({
      i,
      n: d.records.filter((r) => r.group === i).length,
    }));
    h += table(
      ['群番号', '曲数', '該当曲'],
      groups.slice(0, 50).map((g) => [g.i, g.n, pick('group', g.i, '曲を見る', disabled)]),
      '先頭50群。全群の割当はCSVに含みます',
    );
    h += table(
      ['曲', '群 / 点の種類', '近傍曲数', 'k-distance'],
      d.records
        .slice(0, 100)
        .map((r) => [
          song(r.id, titles),
          r.group + ' / ' + esc(r.role),
          r.neighbors,
          num(r.kDistance),
        ]),
      '先頭100曲の割当',
    );
  }
  if (a.kind === 'mca') {
    h +=
      '<p>総慣性 ' +
      num(d.model.inertia) +
      ' / 保持 ' +
      d.model.dimensions +
      '軸 / 除外したカテゴリ ' +
      d.omitted +
      '</p>' +
      pointChart(
        d.ids.map((id, i) => ({ id, x: d.values[i][0], y: d.values[i][1] || 0 })),
        'MCAの先頭2軸への投影',
      ) +
      '<p>全対象で作った探索用の軸です。先頭400曲を表示。寄与率 ' +
      d.model.explained.map(pct).join(' / ') +
      '。補正していない慣性で、通常の単一選択MCAとの違いは重み付けの説明を確認してください。</p>';
    h += table(
      ['カテゴリ', '質量', '第1座標', '第2座標', '第1軸への寄与', '該当曲'],
      d.items.map((v, i) => [
        esc(CATEGORY_FIELDS[v.field] + '：' + v.label),
        pct(d.model.masses[i]),
        num(d.model.columnCoordinates[i][0]),
        num(d.model.columnCoordinates[i][1]),
        pct(d.model.contributions[i][0]),
        pick('category', i, '曲を見る', disabled),
      ]),
      'MCAカテゴリの主座標',
    );
    h += table(
      ['曲', ...d.keys],
      d.ids.slice(0, 20).map((id, i) => [song(id, titles), ...d.values[i].map(num)]),
      '先頭20曲の主座標。全件はCSV',
    );
  }
  if (a.kind === 'profile') {
    h +=
      '<p>選択 ' +
      d.cohort.n +
      '曲 / カテゴリあり ' +
      d.cohort.labeled +
      ' / 未取得 ' +
      d.cohort.unknown +
      ' / カテゴリなし ' +
      d.cohort.empty +
      '</p><p>基準：現在の対象全体 ' +
      d.baseline.n +
      '曲 / 多様性 H（bit） 選択 ' +
      num(d.cohort.entropy) +
      '・基準 ' +
      num(d.baseline.entropy) +
      ' / JS距離 ' +
      num(d.distance) +
      ' / 上限外 ' +
      d.omitted +
      'カテゴリ</p>';
    const max = 520;
    h += figure(
      '<svg class="explore-chart" viewBox="0 0 600 ' +
        (d.items.slice(0, 12).length * 42 + 35) +
        '" role="img" aria-label="先頭12カテゴリの出現率。上段は選択、下段は基準。対応する名前と数値は下の表にあります">' +
        d.items
          .slice(0, 12)
          .map(
            (v, i) =>
              '<text x="10" y="' +
              (30 + 42 * i) +
              '">' +
              (i + 1) +
              '</text><rect class="explore-row" x="40" y="' +
              (10 + i * 42) +
              '" width="' +
              max * v.share +
              '" height="12"/><rect class="explore-column" x="40" y="' +
              (25 + i * 42) +
              '" width="' +
              max * v.baselineShare +
              '" height="12"/>',
          )
          .join('') +
        '</svg>',
    );
    h +=
      '<p>出現率は曲数が分母で、複数カテゴリの合計は100%を超えます。構成質量は1曲の重みを分配し、多様性・JS距離に使用しています。</p>' +
      table(
        ['カテゴリ', '曲数 / 出現率', '基準の出現率', '構成質量', '比率 lift', '該当曲'],
        d.items.map((v, i) => [
          esc(i + 1 + ' ' + v.label),
          v.count + ' / ' + pct(v.share),
          pct(v.baselineShare),
          pct(v.mass),
          num(v.lift),
          pick('category', i, '曲を見る', disabled),
        ]),
        '選択した対象と基準の比較',
      );
    h += table(
      ['数値項目（元の単位）', '有効 / 欠損', '最小', '中央値', '平均', '最大'],
      d.numeric.map((v) => [
        esc(ALL_METRICS[v.key]?.label || v.key),
        v.n + ' / ' + v.missing,
        num(v.min),
        num(v.median),
        num(v.mean),
        num(v.max),
      ]),
      '変換前のメタデータ要約',
    );
  }
  if (a.kind === 'rediscover') {
    h +=
      '<p>基準日 ' +
      esc(d.referenceDate) +
      '（JST） / 最近 ' +
      d.recentDays +
      '日 / 過去 ' +
      d.oldDays +
      '日より前</p><p>入力 ' +
      d.counts.input +
      ' / 登録日不明 ' +
      d.counts.unknown +
      ' / 基準日より後 ' +
      d.counts.future +
      ' / 最近 ' +
      d.counts.recent +
      '（カテゴリ判定 ' +
      d.counts.recentClassified +
      '・未取得 ' +
      d.counts.recentUnknown +
      '・なし ' +
      d.counts.recentEmpty +
      '） / 過去 ' +
      d.counts.older +
      ' / 比較カテゴリなし ' +
      d.counts.unclassified +
      ' / 共通点あり ' +
      d.counts.matches +
      '</p>' +
      (d.reason ? '<p role="status">' + esc(d.reason) + '</p>' : '') +
      pick('rank', 0, '候補曲を選ぶ', disabled);
    h += table(
      ['候補曲', '構成とのcosine', '確認できた登録日時（JST）', '経過日数', '共通カテゴリ'],
      d.records.map((r) => [
        song(r.id, titles),
        num(r.score),
        esc(new Date(r.registeredAt).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })),
        r.ageDays,
        esc(r.sharedCategories.join('・')),
      ]),
      '以前の登録曲の候補。聴いた時期の推定ではありません',
    );
  }
  if (a.kind === 'timeline') {
    h +=
      '<p>日時：' +
      (d.timeSource === 'registered' ? '確認できた登録日時' : '動画の投稿日時') +
      ' / ' +
      d.binMonths +
      'か月単位 / 基準日 ' +
      esc(d.referenceDate) +
      '（JST）</p><p>入力 ' +
      d.counts.input +
      ' / 日時不明 ' +
      d.counts.unknown +
      ' / 基準日より後 ' +
      d.counts.future +
      '</p>';
    if (!d.windows.length)
      h +=
        '<p role="status">選択した日時を確認できる曲がありません。日時の種類や取得状況を確認してください。</p>';
    h +=
      timelineChart(d.windows) +
      table(
        [
          '期間',
          '曲数 / カテゴリあり',
          'カテゴリ未取得 / なし',
          '多様性 H（bit）',
          '前期間とのJS距離',
          '比較条件',
          '該当曲',
        ],
        d.windows.map((w, i) => [
          esc(w.label),
          w.n + ' / ' + w.labeled,
          w.unknown + ' / ' + w.empty,
          num(w.entropy),
          num(w.distance),
          esc(w.reason),
          pick('window', i, '曲を見る', disabled || !w.n),
        ]),
        'JSTの暦による期間比較。空期間と未定義の指標は0で埋めません',
      );
  }
  if (a.kind === 'supporters') {
    h +=
      '<p>指標 ' +
      esc(ALL_METRICS[d.reaction]?.label || d.reaction) +
      ' / 当てはめ ' +
      d.model.n +
      '曲 / 表示候補 ' +
      d.records.length +
      '曲 / R² ' +
      num(d.model.r2) +
      ' / RMSE（対数単位） ' +
      num(d.model.rmse) +
      '</p><p>除外：必要メタデータなし ' +
      d.excluded.metadata +
      ' / 再生数条件 ' +
      d.excluded.views +
      ' / 投稿経過条件 ' +
      d.excluded.age +
      '</p>' +
      (d.model.warning ? '<p class="analysis-warning">' + esc(d.model.warning) + '</p>' : '') +
      '<p>ln(1+反応数) = 切片 + 係数×ln(1+再生数) + 係数×ln(1+投稿経過日数)。当てはめに使った曲への正の残差であり、予測精度・因果効果・人気の確定ではありません。</p>' +
      pick('rank', 0, '正の残差の候補を選ぶ', disabled);
    h += table(
      ['係数', '値'],
      d.model.coefficients.map((v, i) => [
        esc(['切片', 'ln(1+再生数)', 'ln(1+投稿経過日数)'][i]),
        num(v.value),
      ]),
      '探索用の回帰係数',
    );
    h += table(
      ['候補曲', '再生数', '反応数', '投稿経過日数', '正の残差（対数単位）'],
      d.records.map((r) => [
        song(r.id, titles),
        num(r.views),
        num(r.reaction),
        r.ageDays,
        num(r.residual),
      ]),
      '同じ対象への当てはまりを使った候補',
    );
  }
  return h + '</div>';
}
