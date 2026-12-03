import { esc } from '../lib.js';
import { ALL_METRICS as METRICS } from '../app/analytics/data.js';
import { number } from './analysis-charts.js';
import {
  classificationTargetControls,
  classificationCategoryControls,
  classificationEvaluationPanel,
  classificationNumberInput,
  classificationSection,
} from './analysis-classification.js';

export function svmControls(state, rows, select) {
  const a = state.analysis;
  let parameters = select(
    'svmKernel',
    'カーネル',
    [
      ['linear', '線形（直線・平面で分ける）'],
      ['rbf', 'RBF（曲がった境界）'],
    ],
    a.svmKernel,
  );
  parameters += classificationNumberInput(
    'svmC',
    'C（誤分類へのペナルティ）',
    a.svmC,
    'min="0.001" max="1000" step="any"',
  );
  if (a.svmKernel === 'rbf')
    parameters += select(
      'svmGamma',
      'RBFのgamma',
      [
        ['auto', '1／学習用の項目数'],
        ['0.1', '0.1'],
        ['1', '1'],
        ['10', '10'],
      ],
      a.svmGamma,
    );
  parameters += select(
    'svmIterations',
    '学習の最大更新回数',
    [
      [10000, '10,000回'],
      [30000, '30,000回'],
      [60000, '60,000回'],
    ],
    a.svmIterations,
  );
  parameters += select(
    'treeFolds',
    '学習用・評価用の分割',
    [
      [3, '層化3分割交差検証'],
      [5, '層化5分割交差検証'],
    ],
    a.treeFolds,
  );
  parameters +=
    '<p class="analysis-description analysis-rule-wide">Cを大きくすると学習曲の分類誤りを強く抑えます。RBFのgammaを大きくすると局所的な境界になりやすくなります。学習側だけで数値・分類項目を標準化します。SVMは10〜2000曲が対象で、計算量上限もあります。</p>';
  return (
    classificationTargetControls(state, rows, select) +
    classificationSection('SVMの学習と評価', parameters) +
    classificationCategoryControls(a)
  );
}
export function svmResult(r, { panel, table }, selection) {
  const model = r.model;
  const warnings = r.warnings
    .map((w) => '<p class="analysis-warning" role="status">' + esc(w) + '</p>')
    .join('');
  const groups = panel(
    '交差検証の判定から曲を確認',
    '<div class="analysis-group-grid">' +
      r.groups
        .map(
          (g, i) =>
            '<button type="button" class="analysis-group' +
            (selection?.type === 'group' && selection.index === i ? ' is-active' : '') +
            '" data-analysis-group="' +
            i +
            '"><strong>' +
            esc(g.label) +
            ' <span>' +
            g.ids.length +
            '曲</span></strong><small>選ぶと曲一覧を表示</small></button>',
        )
        .join('') +
      '</div><p class="analysis-description">判定値が0以上なら対象、0未満なら対象外です。これは確率ではありません。評価用に学習から外した曲への判定です。</p>',
  );
  const nearby = panel(
    '境界に近い曲（交差検証）',
    table(
      ['曲名', '実際', '予測', '判定値'],
      r.near.map((p) => [
        '<button class="analysis-link" data-detail="' +
          esc(p.id) +
          '">' +
          esc(p.title) +
          '</button>',
        p.actual ? '対象' : '対象外',
        p.predicted ? '対象' : '対象外',
        number(p.score, 6),
      ]),
      '判定値の絶対値が小さい上位20曲',
    ) +
      '<p class="analysis-description">絶対値が小さい曲は、その曲を評価したモデルの境界に近い候補です。各分割で項目や標準化が変わるため、値の大きさは共通の距離や分類の確実さを意味しません。</p>',
  );
  const support = panel(
    '境界を支えるサポートベクトル',
    '<p class="analysis-description">全' +
      r.n +
      '曲で別途学習した説明用モデルの' +
      r.support.length +
      '曲です。上の交差検証でのサポートベクトルとは区別します。ID順の先頭30曲を表示し、全曲はCSVに保存します。</p>' +
      table(
        ['曲名', '実際', 'α', '判定値', '符号付きマージン'],
        r.support
          .slice(0, 30)
          .map((p) => [
            '<button class="analysis-link" data-detail="' +
              esc(p.id) +
              '">' +
              esc(p.title) +
              '</button>',
            p.actual ? '対象' : '対象外',
            number(p.alpha, 6),
            number(p.score, 6),
            number(p.margin, 6),
          ]),
        '説明用モデルのサポートベクトル',
      ) +
      '<p class="analysis-description">符号付きマージンは実際の分類の符号×判定値です。1より小さい曲はマージン内、0より小さい曲は説明用モデルでの誤分類です。αは曲の重要度や好みの強さではありません。</p>',
  );
  let coefficients = '';
  if (model.kernel === 'linear') {
    const ordered = [...r.coefficients].sort(
      (a, b) => Math.abs(b.coefficient) - Math.abs(a.coefficient),
    );
    const maximum = Math.max(1e-9, ...ordered.map((c) => Math.abs(c.coefficient)));
    const bars = ordered
      .slice(0, 15)
      .map(
        (c) =>
          '<div class="logistic-coefficient-row"><span>' +
          esc(c.label) +
          '</span><div class="logistic-coefficient-track" aria-hidden="true"><i class="' +
          (c.coefficient >= 0 ? 'positive' : 'negative') +
          '" style="width:' +
          (Math.abs(c.coefficient) / maximum) * 50 +
          '%"></i></div><strong>' +
          number(c.coefficient) +
          '</strong></div>',
      )
      .join('');
    coefficients = panel(
      '線形モデルの係数',
      (ordered.length
        ? '<figure class="logistic-coefficients"><figcaption>標準化係数。左は負、右は正。絶対値の上位15項目。</figcaption>' +
          bars +
          '</figure>' +
          table(
            ['項目', '標準化係数', '比較単位', '比較用係数'],
            ordered.map((c) => [
              esc(c.label),
              number(c.coefficient, 6),
              c.type === 'category' ? '未観測→観測' : '分析尺度で+1標準偏差',
              number(c.comparison, 6),
            ]),
            '全曲で学習した線形SVMの係数',
          )
        : '<p class="empty-sm">有効な説明項目がなく、切片だけのモデルです。</p>') +
        '<p class="analysis-description">他の項目をモデル上で固定した関連を表します。正は対象側、負は対象外側ですが、因果効果・確率の倍率・重要度順位ではありません。似た項目を重ねると係数や符号が変わり得ます。</p>',
    );
  }
  const details = panel(
    '学習状態とデータ処理',
    table(
      ['項目', '設定・結果'],
      [
        ['カーネル', model.kernel === 'linear' ? '線形' : 'RBF'],
        ['C', number(model.C)],
        ['gamma', model.kernel === 'rbf' ? number(model.gamma, 6) : '線形では使用しません'],
        ['説明用モデル', model.converged ? '収束' : '未収束'],
        ['更新回数', String(model.updates)],
        ['切片', number(model.intercept, 6)],
        ['数値の欠損補完', r.imputed + 'セル'],
      ],
      '説明用SVMの学習状態',
    ) +
      table(
        ['分割', '学習曲', '評価曲', '項目数', 'サポートベクトル', '更新', '状態'],
        r.foldResults.map((f) => [
          String(f.fold),
          String(f.trainN),
          String(f.testN),
          String(f.features),
          String(f.support),
          String(f.updates),
          f.converged ? '収束' : '未収束',
        ]),
        '交差検証の各モデル',
      ) +
      (r.blocked.length
        ? '<p class="analysis-description">分類対象から直接分かるため除外：' +
          esc(r.blocked.map((key) => METRICS[key].label).join('、')) +
          '</p>'
        : '') +
      (r.dropped.length
        ? '<p class="analysis-description">説明用モデルで欠損のみ・一定値のため除外：' +
          esc(r.dropped.join('、')) +
          '</p>'
        : '') +
      '<details class="analysis-help"><summary>収束と判定値の読み方</summary><p>線形・RBFの二値C-SVCです。欠損補完・カテゴリ選択・標準化を各分割の学習用だけで決めます。学習曲の損失にはヒンジ損失を使い、切片は正則化しません。クラス重みや確率の校正は使用しません。</p>' +
      table(
        ['収束の参考値', '値'],
        [
          ['KKTの残差', number(model.kktGap, 8)],
          ['主問題の目的関数', number(model.primal, 6)],
          ['双対問題の目的関数', number(model.dual, 6)],
          ['主双対ギャップ', number(model.dualityGap, 8)],
        ],
        '説明用モデルの数値診断',
      ) +
      '<p>未収束なら係数・サポートベクトル・評価は途中の値です。Cやgammaを評価結果に合わせて調整し続けると、性能を楽観的に見積もる場合があります。現在のライブラリ内の探索的評価で、未知の曲への性能や「好きになる確率」ではありません。</p></details>',
  );
  return (
    warnings +
    classificationEvaluationPanel(r, { panel, table }) +
    groups +
    nearby +
    support +
    coefficients +
    details
  );
}
