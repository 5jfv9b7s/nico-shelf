import { esc } from '../lib.js';
import { ALL_METRICS as METRICS } from '../app/analytics/data.js';
import { number, percent } from './analysis-charts.js';
import {
  classificationTargetControls,
  classificationCategoryControls,
  classificationEvaluationPanel,
  classificationNumberInput,
  classificationSection,
} from './analysis-classification.js';

export function forestControls(state, rows, select) {
  const a = state.analysis;
  const controls =
    select(
      'forestTrees',
      'まとめる木の数',
      [
        [30, '30本（軽め）'],
        [60, '60本'],
        [100, '100本'],
      ],
      a.forestTrees,
    ) +
    classificationNumberInput(
      'forestDepth',
      '1本あたりの最大深さ',
      a.forestDepth,
      'min="1" max="8" step="1"',
    ) +
    classificationNumberInput(
      'forestMinLeaf',
      '最小葉件数（復元抽出後）',
      a.forestMinLeaf,
      'min="1" max="1000" step="1"',
    ) +
    select(
      'forestFeatures',
      '各分岐で試す説明変数',
      [
        ['sqrt', '項目数の平方根（標準）'],
        ['all', '全項目（バギング比較）'],
      ],
      a.forestFeatures,
    ) +
    select(
      'treeFolds',
      '学習用・評価用の分割',
      [
        [3, '層化3分割交差検証'],
        [5, '層化5分割交差検証'],
      ],
      a.treeFolds,
    ) +
    '<label class="analysis-check"><input type="checkbox" data-analysis-field="forestImportance"' +
    (a.forestImportance ? ' checked' : '') +
    '>評価曲で項目の重要度も調べる（計算時間が増えます）</label>' +
    '<p class="analysis-description analysis-rule-wide">学習曲を重複ありで抽出して木を作り、葉に含まれる対象の割合を平均します。平均が0.5を超えたら対象です。Gini基準・固定シードで再現します。10〜3000曲・計算量上限があります。</p>';
  return (
    classificationTargetControls(state, rows, select) +
    classificationSection('ランダムフォレストの設定', controls) +
    classificationCategoryControls(a) +
    '<details class="analysis-help analysis-rule-wide"><summary>機械学習の進め方を確認する</summary><p>① 分類したい条件と、調べる曲の範囲を選びます。② 学習用の曲でモデルを作り、学習から外した評価用の曲に当てます。交差検証では役割を交代し、各曲を1回評価します。③ 多数派の基準・混同行列と比較します。</p><p>木を増やしても必ず改善するとは限りません。同じ評価結果を見て設定を何度も調整すると、その評価用データにも合わせてしまいます。最終確認には、設定決定に使っていない別のデータが必要です。</p></details>'
  );
}

export function forestResult(r, { panel, table }, selection) {
  const warnings = r.warnings
    .map((w) => '<p class="analysis-warning" role="status">' + esc(w) + '</p>')
    .join('');
  const overview = panel(
    '複数の木で判定をまとめる',
    '<ol class="analysis-forest-steps"><li><strong>1. 学習曲を抽出</strong><small>元と同じ曲数を重複ありで抽出</small></li><li><strong>2. ' +
      r.model.trees.length +
      '本の木を学習</strong><small>各分岐の候補も変えて木を作る</small></li><li><strong>3. 各木の割合を平均</strong><small>平均スコアが0.5を超えると対象</small></li></ol>' +
      '<p class="analysis-description">スコアは各木の葉の対象割合の平均です。単純な多数決とは異なり、校正済みの確率や「好きになる確率」ではありません。同点は対象外です。</p>',
  );
  const groups = panel(
    '交差検証の判定から曲を確認',
    '<div class="analysis-group-grid">' +
      r.groups
        .map(
          (g, i) =>
            '<button type="button" class="analysis-group' +
            (selection?.type === 'group' && selection.index === i ? ' is-active' : '') +
            '" aria-pressed="' +
            (selection?.type === 'group' && selection.index === i ? 'true' : 'false') +
            '" data-analysis-group="' +
            i +
            '"><strong>' +
            esc(g.label) +
            ' <span>' +
            g.ids.length +
            '曲</span></strong><small>選ぶと曲一覧を表示</small></button>',
        )
        .join('') +
      '</div>',
  );
  const importance = panel(
    '項目を入れ替えたときの評価の低下',
    (r.options.forestImportance
      ? table(
          ['項目', 'バランス正解率の低下（pt）', '評価曲数', '有効分割'],
          r.importance.map((p) => [
            esc(p.label),
            number(p.mean * 100),
            String(p.n),
            String(p.folds),
          ]),
          '交差検証のPermutation importance',
        )
      : '<p class="empty-sm">設定の「評価曲で項目の重要度も調べる」を選ぶと計算します。</p>') +
      '<p class="analysis-description">学習に使っていない曲の1項目をランダムに入れ替え、バランス正解率が何ポイント下がるかを3回測ります。各分割は対象・対象外それぞれID順の先頭100曲まで。表は評価曲数で重み付けした平均で、各曲は最大1分割に含まれます。欠損のみ・一定の項目はその分割では除外します。</p><p class="analysis-description">正の値ほどこのモデルが予測に使っている目安です。負の値もそのまま表示します。精度の低いモデルの重要度は解釈しにくく、似た項目どうしでは値が分散・低下します。因果効果や音楽的な価値ではありません。</p>',
  );
  const near = panel(
    '判定が境界に近い曲（交差検証）',
    table(
      ['曲名', '実際', '予測', '平均スコア', '木ごとの標準偏差'],
      r.near.map((p) => [
        '<button class="analysis-link" data-detail="' +
          esc(p.id) +
          '">' +
          esc(p.title) +
          '</button>',
        p.actual ? '対象' : '対象外',
        p.predicted ? '対象' : '対象外',
        number(p.score, 4),
        number(p.spread, 4),
      ]),
      '0.5に近い上位20曲',
    ) +
      '<p class="analysis-description">木ごとの標準偏差は各木のスコアのばらつきです。信頼区間や予測誤差ではありません。</p>',
  );
  const details = panel(
    '木の構成とデータ処理',
    table(
      ['分割', '学習曲', '評価曲', '項目数', '分岐候補数', 'バランス正解率'],
      r.foldResults.map((f) => [
        String(f.fold),
        String(f.trainN),
        String(f.testN),
        String(f.features),
        String(f.maxFeatures),
        percent(f.metrics.balancedAccuracy),
      ]),
      '交差検証の各モデル',
    ) +
      '<p class="analysis-description">全' +
      r.n +
      '曲で別途学習した説明用モデルはシード' +
      r.model.seed +
      '、各分岐の候補' +
      r.model.maxFeatures +
      '項目。数値の欠損補完は' +
      r.imputed +
      'セルです。木の先頭15本を表示し、全構造はCSVに保存します。</p>' +
      table(
        ['木', '深さ', '葉の数', 'ノード数'],
        r.model.summaries
          .slice(0, 15)
          .map((s) => [String(s.tree), String(s.depth), String(s.leaves), String(s.nodes)]),
        '全曲の説明用モデルの構成',
      ) +
      (r.blocked.length
        ? '<p class="analysis-description">分類対象から直接分かるため除外：' +
          esc(r.blocked.map((k) => METRICS[k].label).join('、')) +
          '</p>'
        : '') +
      (r.dropped.length
        ? '<p class="analysis-description">全曲のモデルで欠損のみ・一定値のため除外：' +
          esc(r.dropped.join('、')) +
          '</p>'
        : '') +
      '<p class="analysis-description">' +
      (r.options.datasetPreprocess ? '数値はデータセット指定の前処理、' : '数値は元の尺度、') +
      '欠損は学習側の中央値です。カテゴリの選択も学習側だけで決めます。各木は学習側と同じ件数を復元抽出し、最小葉件数には重複を含みます。候補だけで分割できない場合は別の項目も試します。クラス重み・OOB評価・確率の校正は使用しません。</p>',
  );
  return (
    warnings +
    overview +
    classificationEvaluationPanel(r, { panel, table }) +
    groups +
    importance +
    near +
    details
  );
}
