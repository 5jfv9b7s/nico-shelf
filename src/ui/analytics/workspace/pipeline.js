import { NEW_METHODS, ADVANCED_METHODS } from '../../../app/analytics/discovery/config.js';
import { discoveryOutput, advancedParameters, advancedModes } from './discovery.js';
import { CATEGORY_FIELDS, EXPLORATION_METHODS } from '../../../app/analytics/exploration/config.js';
import { explorationOutput, explorationSelection } from './exploration.js';
import { esc } from '../../../lib.js';
import {
  PIPELINE_KINDS,
  nodeParameters,
  validatePipelineDefinition,
} from '../../../app/analytics/pipeline/config.js';
import { ALL_METRICS } from '../../../app/analytics/datasets/derived.js';
import { COMPARISON_MODELS } from '../../../app/analytics/comparison/config.js';
import { studioToolbar } from './home.js';
import { historyCurrentControls } from './history.js';
import { sectionStart } from '../components/disclosure.js';
import { table } from '../components/html.js';
const statusLabel = (s) =>
  ({
    idle: '未実行',
    running: '実行中',
    paused: '一時停止',
    succeeded: '完了',
    partial: '部分結果',
    failed: '失敗',
    blocked: '上流待ち',
    stale: '条件が変更されています',
    loading: '読み込み中',
  })[s] || s;
const action = (id, label, extra = '', disabled = false) =>
  '<button type="button" class="btn ' +
  (id === 'run' ? 'primary' : 'subtle') +
  '" data-pipeline-action="' +
  id +
  '" ' +
  extra +
  (disabled ? ' disabled' : '') +
  '>' +
  label +
  '</button>';
const option = (values, current) =>
  values
    .map(
      ([id, label]) =>
        '<option value="' +
        esc(id) +
        '"' +
        (String(id) === String(current) ? ' selected' : '') +
        '>' +
        esc(label) +
        '</option>',
    )
    .join('');
function field(node, key, label, choices = null) {
  const value = node.params[key];
  const attrs = 'data-pipeline-node="' + esc(node.id) + '" data-pipeline-param="' + key + '"';
  return (
    '<label class="control-label">' +
    esc(label) +
    (choices
      ? '<select ' + attrs + '>' + option(choices, value) + '</select>'
      : '<input ' +
        attrs +
        ' type="' +
        (typeof value === 'string' ? (key === 'referenceDate' ? 'date' : 'text') : 'number') +
        '" value="' +
        esc(typeof value === 'string' ? value : Number.isFinite(value) ? value : '') +
        '" step="' +
        (['support', 'confidence', 'numericWeight', 'minScore', 'threshold', 'eps'].includes(key)
          ? '0.01'
          : '1') +
        '">') +
    '</label>'
  );
}
function graph(definition, completed) {
  const nodes = definition.nodes,
    positions = new Map(),
    levels = [];
  for (const n of nodes) {
    const depth = n.parent ? (positions.get(n.parent)?.depth || 0) + 1 : 0;
    positions.set(n.id, { depth });
    (levels[depth] ||= []).push(n);
  }
  let y = 25;
  const width = 720;
  for (const group of levels) {
    if (!group) continue;
    group.forEach((n, i) => {
      const columns = Math.min(3, group.length);
      positions.set(n.id, {
        ...positions.get(n.id),
        x: ((i % 3) * width) / columns + width / (2 * columns),
        y: y + Math.floor(i / 3) * 90,
      });
    });
    y += Math.ceil(group.length / 3) * 90 + 25;
  }
  const edges = nodes
    .filter((n) => n.parent && positions.has(n.parent))
    .map((n) => {
      const a = positions.get(n.parent),
        b = positions.get(n.id);
      return (
        '<path d="M' +
        a.x +
        ' ' +
        (a.y + 52) +
        ' C' +
        a.x +
        ' ' +
        (a.y + 78) +
        ' ' +
        b.x +
        ' ' +
        (b.y - 25) +
        ' ' +
        b.x +
        ' ' +
        b.y +
        '" marker-end="url(#pipeline-arrow)"/>'
      );
    })
    .join('');
  const boxes = nodes
    .map((n) => {
      const pos = positions.get(n.id),
        a = completed.find((a) => a.nodeId === n.id);
      return (
        '<a href="#pipeline-inspector" data-pipeline-action="select" data-node="' +
        esc(n.id) +
        '"><rect x="' +
        (pos.x - 106) +
        '" y="' +
        pos.y +
        '" width="212" height="52" rx="8"/><text x="' +
        pos.x +
        '" y="' +
        (pos.y + 21) +
        '">' +
        esc(PIPELINE_KINDS[n.kind].label) +
        '</text><text x="' +
        pos.x +
        '" y="' +
        (pos.y + 41) +
        '">' +
        esc(n.id) +
        ' / ' +
        esc(a ? statusLabel(a.status) : '未計算') +
        '</text></a>'
      );
    })
    .join('');
  return (
    '<div class="pipeline-graph-wrap" tabindex="0" role="region" aria-label="接続図。左右キーで横スクロールできます"><svg class="pipeline-graph" viewBox="0 0 720 ' +
    (y + 15) +
    '" role="img" aria-label="入力から下流への接続図。下のステップ選択ボタンでも設定を開けます"><defs><marker id="pipeline-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 Z"/></marker></defs><g class="pipeline-edges">' +
    edges +
    '</g><g class="pipeline-boxes">' +
    boxes +
    '</g></svg></div>'
  );
}
function params(node, definition, state) {
  let html = advancedParameters(node, state, field);
  const p = definition.nodes.find((n) => n.id === node.parent);
  const categories = Object.entries(CATEGORY_FIELDS);
  if (['ca', 'network'].includes(node.kind))
    html +=
      field(node, 'rowField', '行・第1属性', categories) +
      field(node, 'columnField', '列・第2属性', categories) +
      field(node, 'minCount', '最低出現・共起曲数（1〜3000）') +
      field(
        node,
        'maxItems',
        node.kind === 'ca' ? '各属性の上限カテゴリ数（2〜30）' : 'ノード数の上限（2〜40）',
      );
  if (node.kind === 'network')
    html +=
      field(node, 'metric', '辺の表示・並べ替え指標', [
        ['jaccard', 'Jaccard'],
        ['cosine', 'cosine'],
        ['lift', 'lift'],
        ['count', '共起曲数'],
      ]) + field(node, 'minScore', '選んだ指標の下限');
  if (node.kind === 'neighbors')
    html +=
      '<label class="control-label">基準動画ID（空欄はID順の先頭曲）<input type="text" data-pipeline-node="' +
      esc(node.id) +
      '" data-pipeline-param="queryId" value="' +
      esc(node.params.queryId) +
      '" placeholder="sm12345678"></label>' +
      field(node, 'k', '表示する近傍曲数（1〜100）') +
      field(node, 'categoryField', '比較するカテゴリ', categories) +
      field(node, 'metric', 'カテゴリ距離', [
        ['jaccard', 'Jaccard'],
        ['cosine', 'cosine'],
      ]) +
      field(node, 'numericWeight', '数値の重み（0はカテゴリのみ、1は数値のみ）');
  if (node.kind === 'outliers')
    html +=
      field(node, 'trees', '木の数（16〜200）') +
      field(node, 'sampleSize', '1本の標本数（8〜256、曲数以下へ調整）') +
      field(node, 'threshold', '外れ度のしきい値（0超〜1）');
  if (node.kind === 'extract') {
    const modes =
      advancedModes(p?.kind) ||
      (p?.kind === 'ca'
        ? [
            ['row', '行カテゴリ'],
            ['column', '列カテゴリ'],
            ['cell', 'クロス表のセル'],
          ]
        : p?.kind === 'network'
          ? [
              ['node', 'ノード'],
              ['edge', '辺'],
            ]
          : [
              ['rank', '上位から曲数で選ぶ'],
              ...(p?.kind === 'outliers' ? [['flagged', 'しきい値以上から選ぶ']] : []),
            ]);
    html +=
      field(node, 'mode', '抽出する条件', modes) +
      field(node, 'index', 'カテゴリ・辺・セルの番号（0始まり、セルは行順）') +
      field(node, 'limit', '順位・しきい値で抽出する曲数（1〜500）');
  }
  if (node.kind === 'pca') html += field(node, 'components', '主成分数（1〜8）');
  if (['kmeans', 'em'].includes(node.kind))
    html +=
      field(node, 'k', 'グループ数（2〜8）') +
      field(node, 'scale', 'このステップでの尺度', [
        ['standard', '各軸を標準化'],
        ['none', '入力の尺度を保持'],
      ]);
  if (node.kind === 'em')
    html +=
      field(node, 'iterations', '最大反復回数') + field(node, 'starts', '初期化の回数（1〜3）');
  if (node.kind === 'regression')
    for (const [k, l] of [
      ['x', '説明変数'],
      ['y', '目的変数'],
    ])
      html += field(
        node,
        k,
        l,
        Object.entries(ALL_METRICS).map(([id, v]) => [id, v.label]),
      );
  if (node.kind === 'rules')
    html +=
      field(node, 'support', '最低支持度（0〜1）') +
      field(node, 'confidence', '最低確信度（0〜1）') +
      field(node, 'minCount', '最低共起曲数');
  if (node.kind === 'evaluate')
    html +=
      field(
        node,
        'model',
        '評価するモデル',
        Object.entries(COMPARISON_MODELS).map(([id, m]) => [id, m.label]),
      ) +
      field(node, 'folds', '共通の分割数', [
        [3, '3分割'],
        [5, '5分割'],
        [10, '10分割'],
      ]) +
      field(node, 'pcaComponents', '学習側PCAの成分数（0は使わない）');
  if (node.kind === 'select') {
    if (['em', 'kmeans'].includes(p?.kind))
      html +=
        field(node, 'strategy', '抽出方法', [
          ['group', 'グループで選ぶ'],
          ['rank', '距離・低密度の外れ度順'],
        ]) + field(node, 'group', 'グループ番号（0始まり）');
    if (p?.kind === 'rules') html += field(node, 'ruleIndex', 'ルール番号（0始まり）');
    if (p?.kind === 'regression')
      html += field(node, 'metric', '残差の値', [
        ['absolute', '残差の絶対値'],
        ['signed', '符号付きの残差'],
      ]);
    if (p?.kind === 'evaluate')
      html += field(node, 'model', '抽出するOOF評価モデル', [
        ['first', '選んだ主モデル'],
        ...Object.entries(COMPARISON_MODELS).map(([id, m]) => [id, m.label]),
      ]);
    html +=
      field(node, 'order', '順位方向', [
        ['high', '値が高い順'],
        ['low', '値が低い順'],
      ]) + field(node, 'limit', '順位で抽出する最大曲数（1〜500）');
  }
  return html;
}
function output(state) {
  const p = state.analyticsStudio.pipeline,
    cp = p.checkpoint,
    a = cp?.completed.find((a) => a.nodeId === p.selected);
  if (!a) return '';
  const titles = new Map(cp.snapshot.rows.filter((r) => r?.id).map((r) => [r.id, r.title || r.id]));
  const data = a.data;
  let html =
    '<section class="panel pipeline-output"><h2>成果物：' +
    esc(PIPELINE_KINDS[a.kind].label) +
    '</h2><p>' +
    esc(statusLabel(a.status)) +
    ' / ' +
    data.ids.length +
    '曲</p><p>' +
    esc(data.summary || '') +
    '</p>';
  if (p.stale)
    html +=
      '<p class="analysis-warning">条件変更前の成果物です。新しい下流の計算には使いません。</p>';
  if (a.status === 'partial')
    html +=
      '<p class="analysis-warning">未収束または一部未完了です。最適な結果・確定した分類として扱いません。</p>';
  html +=
    '<p>入力・定義・上流成果物・アルゴリズム版をこの実行に固定しています。</p><div class="analysis-actions">' +
    action('csv', 'このステップのCSVを保存') +
    action('checkpoint', '完了済みチェックポイントを書き出す') +
    '</div>';
  if (NEW_METHODS.some((m) => m.id === a.kind))
    html += discoveryOutput(a, titles, p.stale || p.busy);
  else if (EXPLORATION_METHODS.some((m) => m.id === a.kind))
    html += explorationOutput(a, titles, p.stale || p.busy);
  else {
    html += sectionStart(
      state,
      'pipeline.rows.' + a.nodeId,
      '曲ごとの値を見る（先頭20曲・全件CSVあり）',
    );
    if (data.values)
      html += table(
        ['動画', ...data.keys],
        data.ids
          .slice(0, 20)
          .map((id, i) => [
            esc(titles.get(id) || id),
            ...data.values[i].map((v) => esc(Number(v.toPrecision(6)))),
          ]),
        '数値成果物の先頭20曲。表は横にスクロールできます',
      );
    else if (data.records?.length) {
      const keys = Object.keys(data.records[0])
        .filter((k) => k !== 'id')
        .slice(0, 6);
      html += table(
        ['動画', ...keys],
        data.records
          .slice(0, 20)
          .map((row) => [
            esc(titles.get(row.id) || row.id),
            ...keys.map((k) =>
              esc(
                typeof row[k] === 'object'
                  ? JSON.stringify(row[k])
                  : typeof row[k] === 'number' && Number.isFinite(row[k])
                    ? Number(row[k].toPrecision(6))
                    : row[k],
              ),
            ),
          ]),
        '成果物の先頭20曲',
      );
    } else
      html +=
        '<p>' +
        data.ids
          .slice(0, 20)
          .map(
            (id) =>
              '<a href="https://www.nicovideo.jp/watch/' +
              esc(id) +
              '" target="_blank" rel="noopener noreferrer">' +
              esc(titles.get(id) || id) +
              '</a>',
          )
          .join(' / ') +
        '</p>';
    html += '</details>';
  }
  if (a.kind === 'rules')
    html +=
      '<p>抽出したルール ' +
      data.result.rules.length +
      '件。全ルールと該当曲IDは下の詳細またはチェックポイントJSONで確認できます。</p>';
  if (a.kind === 'evaluate')
    html +=
      '<p>学習側PCAを含む前処理と各foldのIDを記録しています。主モデルと同じ分割の参照モデルを比較しています。</p>';
  html +=
    sectionStart(state, 'pipeline.artifact.' + a.nodeId, '変換器・設定・値を詳しく確認する') +
    '<pre class="history-json">' +
    esc(JSON.stringify(a, null, 2).slice(0, 30000)) +
    '</pre><p>画面表示は先頭3万文字まで。全体はチェックポイントに含まれます。</p></details></section>';
  return html + explorationSelection(p, titles);
}
function emComparisons(definition, completed) {
  const groups = new Map();
  for (const node of definition.nodes.filter((n) => n.kind === 'em')) {
    const key = node.parent + ':' + node.params.scale;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  }
  let html = '';
  for (const nodes of groups.values())
    if (nodes.length > 1) {
      const artifacts = nodes.map((n) => completed.find((a) => a.nodeId === n.id));
      const done = artifacts.filter((a) => a?.data.model);
      const sameIds = done.every(
        (a) =>
          JSON.stringify(a.data.ids) === JSON.stringify(done[0]?.data.ids) &&
          a.parentFingerprint === done[0]?.parentFingerprint,
      );
      html +=
        '<section class="panel"><h2>同じ入力のEM候補</h2><p>入力 ' +
        esc(nodes[0].parent) +
        ' / 尺度 ' +
        esc(nodes[0].params.scale) +
        '。k候補を独立したステップとして再開できます。未計算・未収束の候補を含む最適値とは主張しません。</p>';
      if (!sameIds)
        html +=
          '<p class="analysis-warning">観測IDが一致しないためBIC/AICを直接比較できません。</p>';
      html +=
        table(
          ['ステップ', 'k', '状態', '曲数', 'BIC', 'AIC', '対数尤度'],
          nodes.map((n, i) => {
            const a = artifacts[i],
              m = sameIds ? a?.data.model : null;
            return [
              esc(n.id),
              esc(n.params.k),
              esc(a ? statusLabel(a.status) : '未計算'),
              esc(a?.data.ids.length ?? '—'),
              ...['bic', 'aic', 'logLikelihood'].map((k) =>
                Number.isFinite(m?.[k]) ? esc(Number(m[k].toPrecision(7))) : '—',
              ),
            ];
          }),
          '同じ親・尺度・観測IDのEM候補だけの比較',
        ) + '</section>';
    }
  return html;
}
export function pipelineWorkspace(state, hero) {
  const p = state.analyticsStudio.pipeline,
    raw = p.definition,
    completed = p.checkpoint?.completed || [];
  let definition = raw,
    error = '';
  try {
    definition = validatePipelineDefinition(raw);
  } catch (e) {
    error = e.message;
  }
  let html =
    hero('ANALYTICS STUDIO', '分析パイプライン', '結果を動画IDで結び付けて、次の分析へ渡す。') +
    studioToolbar(state) +
    '<div class="pipeline-workspace">';
  html +=
    '<section class="panel"><h2>組み合わせから始める</h2><p>任意のコードは実行しません。各ステップはこのブラウザで計算します。保存は選択制です。</p><div class="analysis-actions">' +
    [
      ...[...EXPLORATION_METHODS, ...ADVANCED_METHODS].map((m) => [m.id, m.label]),
      ['pca', '主成分 → k-means'],
      ['em', 'EM → 相関ルール'],
      ['em-compare', '同じ入力のEMをk=2・3・4で比較'],
      ['regression', '回帰 → 残差の曲を探す'],
      ['validation', '学習側PCA → 分類の検証'],
    ]
      .map(([id, label]) => action('template', label, 'data-template="' + id + '"', p.busy))
      .join('') +
    '</div><p>入力：' +
    (p.inputOverride ? '実行済みの入力を固定' : '現在のライブラリ') +
    ' / 追加フィルタ：' +
    esc(state.analyticsStudio.dataset?.name || 'なし') +
    '</p><div class="analysis-actions">' +
    action('latest', '次は最新ライブラリを使う', '', p.busy) +
    '<button class="btn subtle" data-studio-action="dataset">対象・変数・前処理を編集</button>' +
    action('definition', 'パイプライン定義JSONを書き出す', '', p.busy) +
    '</div>' +
    sectionStart(state, 'pipeline.features', '共通の数値項目を変更する') +
    '<fieldset class="analysis-features"' +
    (p.busy ? ' disabled' : '') +
    '>' +
    Object.entries(ALL_METRICS)
      .filter(([id]) => state.analyticsStudio.dataset || !['ageDays', 'viewsPerDay'].includes(id))
      .map(
        ([id, m]) =>
          '<label class="check-field"><input type="checkbox" data-analysis-field="features" value="' +
          id +
          '"' +
          (state.analysis.features.includes(id) ? ' checked' : '') +
          '>' +
          esc(m.label) +
          '</label>',
      )
      .join('') +
    '</fieldset><p>派生列を使う場合はデータセット編集で固定基準日を設定してください。</p></details></section>';
  html +=
    '<section class="panel"><h2>接続と実行</h2><p>状態：<strong data-pipeline-state>' +
    esc(statusLabel(p.state)) +
    '</strong> / 完了したステップ ' +
    completed.length +
    ' / ' +
    definition.nodes.length +
    (p.currentNode ? ' / 計算中 ' + esc(p.currentNode) : '') +
    '</p>' +
    (p.error || error
      ? '<p class="analysis-warning" role="alert">' + esc(p.error || error) + '</p>'
      : '') +
    (p.notice ? '<p role="status" aria-live="polite">' + esc(p.notice) + '</p>' : '');
  html +=
    '<div class="pipeline-controls"><label class="control-label">分析モード<select data-pipeline-global="mode"' +
    (p.busy ? ' disabled' : '') +
    '>' +
    option(
      [
        ['exploration', '探索：全曲の特徴を調べる'],
        ['validation', '検証：学習側ごとに前処理を学習'],
      ],
      raw.mode,
    ) +
    '</select></label><label class="control-label">固定シード<input type="number" data-pipeline-global="seed" min="0" max="4294967295" value="' +
    esc(raw.seed) +
    '"' +
    (p.busy ? ' disabled' : '') +
    '></label></div><p>分類の検証は入力へ直接接続し、PCAはそのステップ内で学習側ごとに計算します。全曲PCA・クラスタ・残差・抽出した曲を教師あり検証の説明変数へ流用しません。</p><div class="analysis-actions">' +
    action(
      'run',
      p.checkpoint
        ? p.checkpoint.completed.length === definition.nodes.length
          ? '保存した成果物を開く'
          : '完了済みから再開'
        : '最後まで実行',
      '',
      p.busy || !!error || p.stale || !!p.envelope,
    ) +
    action('step', '1ステップだけ実行', '', p.busy || !!error || p.stale || !!p.envelope) +
    action('new', '新しく実行（全ステップ）', '', p.busy || !!error) +
    (p.busy ? action('pause', '一時停止（完了済みを保持）') : '') +
    action('checkpoint', 'チェックポイントJSON', '', !p.checkpoint || p.busy) +
    '</div><p>一時停止では実行途中を破棄し、完了した単位だけから再開します。1ステップ60秒・最大12ステップ。時間は機種で変わります。計算枠と試行回数にも上限があり、無限に自動再試行しません。</p>';
  html += !error ? graph(definition, completed) : '';
  html += '</section>';
  const selected = raw.nodes.some((n) => n.id === p.selected) ? p.selected : raw.nodes[0]?.id;
  html +=
    '<section class="panel"><h2>ステップを選んで編集</h2><p>番号順に流れを確認し、設定や成果物を見たいステップを選んでください。</p><ol class="pipeline-step-picker" aria-label="編集するステップ">' +
    raw.nodes
      .map((n, i) => {
        const done = completed.find((a) => a.nodeId === n.id);
        return (
          '<li>' +
          action(
            'select',
            '<span>' +
              (i + 1) +
              '. ' +
              esc(PIPELINE_KINDS[n.kind].label) +
              '</span><small>' +
              esc(n.id) +
              ' / ' +
              esc(done ? statusLabel(done.status) : '未計算') +
              '</small>',
            'data-node="' +
              esc(n.id) +
              '" aria-pressed="' +
              (n.id === selected) +
              '" aria-controls="pipeline-inspector"',
          ) +
          '</li>'
        );
      })
      .join('') +
    '</ol><div id="pipeline-inspector"><ol class="pipeline-node-list">';
  for (const n of raw.nodes.filter((n) => n.id === selected)) {
    const a = completed.find((a) => a.nodeId === n.id),
      parents = raw.nodes.filter(
        (parent) =>
          parent.id !== n.id &&
          PIPELINE_KINDS[n.kind].accept.includes(PIPELINE_KINDS[parent.kind].type),
      );
    html +=
      '<li id="pipeline-node-' +
      esc(n.id) +
      '"><h3 id="pipeline-inspector-heading" tabindex="-1">' +
      esc(PIPELINE_KINDS[n.kind].label) +
      ' <small>' +
      esc(n.id) +
      '</small></h3><p>' +
      esc(a ? statusLabel(a.status) : '未計算') +
      (a ? ' / ' + a.data.ids.length + '曲' : '') +
      '</p><fieldset class="pipeline-controls"' +
      (p.busy ? ' disabled' : '') +
      '>';
    if (n.parent)
      html +=
        '<label class="control-label">入力のステップ<select data-pipeline-node="' +
        esc(n.id) +
        '" data-pipeline-param="parent">' +
        option(
          parents.map((x) => [x.id, x.id + '：' + PIPELINE_KINDS[x.kind].label]),
          n.parent,
        ) +
        '</select></label>';
    html +=
      params(n, raw, state) +
      '</fieldset><div class="analysis-actions">' +
      (!a
        ? '<p>このステップは未計算です。実行後、ここで成果物を確認できます。</p>'
        : '<p>成果物は設定の下に表示しています。</p>') +
      (n.kind === 'source'
        ? ''
        : action('delete', 'このステップと下流を削除', 'data-node="' + esc(n.id) + '"', p.busy)) +
      '</div>' +
      sectionStart(state, 'pipeline.add.' + n.id, 'このステップから次に追加する') +
      '<div class="analysis-actions">' +
      Object.entries(PIPELINE_KINDS)
        .filter(
          ([kind, m]) =>
            kind !== 'source' &&
            m.accept.includes(PIPELINE_KINDS[n.kind].type) &&
            (kind !== 'evaluate' || n.kind === 'source') &&
            (raw.mode !== 'validation' || ['evaluate', 'select'].includes(kind)),
        )
        .map(([kind, m]) =>
          action(
            'add',
            esc(m.label),
            'data-kind="' + kind + '" data-parent="' + esc(n.id) + '"',
            p.busy || raw.nodes.length >= 12,
          ),
        )
        .join('') +
      '</div></details></li>';
  }
  html += '</ol></div></section>' + emComparisons(definition, completed) + output(state);
  html +=
    '<section class="panel"><h2>完了済みチェックポイントから再開</h2><p>チェックポイントは同じアプリ版・アルゴリズム版・入力・定義・成果物ハッシュを検査します。定義だけのJSONは現在のライブラリで新しく計算するための設定として読み込みます。元ファイルの所有者IDを保存先として使いません。読込だけでは端末へ保存しません。</p><label class="btn subtle pipeline-file">チェックポイント・定義JSONを選ぶ<input type="file" accept=".json,application/json" data-pipeline-import' +
    (p.busy ? ' disabled' : '') +
    '></label></section>';
  if (p.envelope) html += historyCurrentControls(state);
  return html + '</div>';
}
