import { esc } from '../../../lib.js';
import { METHOD_CATALOG } from '../../../app/analytics/methods/catalog.js';
import { eligibleRows } from '../../../app/analytics/data.js';

const goals = [
  ['correlation', '数値どうしの関係を知る', '再生数・コメント数などの関連を相関行列で確かめる。'],
  ['rules', '共通する特徴を探す', '歌唱者・タグ・所属リストに、一緒に現れる特徴を探す。'],
  ['tree', '選んだ条件を分類する', '任意のリストへの所属などを、分岐図で読み解く。'],
  ['pca', '特徴を少数の軸にまとめる', '数値項目をまとめ、曲の分布を地図で確かめる。'],
  ['clusters', '似た特徴の曲をまとめる', 'k-means・階層型・EMからグループ化の方法を選ぶ。'],
  ['multiple', '複数の数値から関連を調べる', '重回帰で、他の項目も含めた関連と残差を見る。'],
];
export function studioToolbar(state) {
  return (
    '<div class="studio-toolbar">' +
    (state.analyticsStudio?.enabled
      ? '<button type="button" class="btn subtle" data-studio-action="home">分析ホーム</button><button type="button" class="btn subtle" data-studio-action="dataset">データセット編集</button><button type="button" class="btn subtle" data-studio-action="comparison">モデル比較</button><button type="button" class="btn subtle" data-studio-action="pipeline">パイプライン</button><button type="button" class="btn subtle" data-studio-action="exploration">探索・発見</button><button type="button" class="btn subtle" data-studio-action="discovery">音楽発見</button><button type="button" class="btn subtle" data-studio-action="recommendation">未登録候補</button><button type="button" class="btn subtle" data-studio-action="history">保存・履歴</button><button type="button" class="btn subtle" data-studio-action="disable">従来の表示に戻す</button>'
      : '<button type="button" class="btn subtle" data-studio-action="enable">目的から選ぶ（新しい分析ホーム）</button>') +
    '</div>'
  );
}
export function studioHome(state, rows, hero) {
  const scope = eligibleRows(rows, state.analysis),
    excluded = scope.total - scope.rows.length;
  return (
    hero(
      'ANALYTICS STUDIO',
      '何を知りたいですか？',
      '今あるライブラリから、分析の目的を選んで始める。',
    ) +
    '<section class="panel studio-home"><p><button type="button" class="btn primary" data-studio-action="dataset">対象・変数・前処理を編集する</button> <button type="button" class="btn subtle" data-studio-action="history">保存・履歴を開く</button></p><div class="studio-summary"><div><span>' +
    (state.analyticsStudio.dataset ? '基本条件の対象（追加絞り込み前）' : '現在の対象') +
    '</span><strong>' +
    scope.rows.length +
    '<small>曲</small></strong></div><div><span>重複・範囲外・利用不可の除外</span><strong>' +
    excluded +
    '<small>件</small></strong></div><div><span>従来の分析モード</span><strong>' +
    METHOD_CATALOG.length +
    '</strong></div></div>' +
    '<p class="analysis-description">対象は現在のマイリスト・歌唱者の設定です。重複登録は1曲として集計し、分析画面で対象を変更できます。</p>' +
    '<div class="studio-goals">' +
    goals
      .map(
        ([id, title, description]) =>
          '<button type="button" class="studio-goal" data-studio-preset="' +
          id +
          '"><strong>' +
          title +
          '</strong><span>' +
          description +
          '</span><small>設定を開く →</small></button>',
      )
      .join('') +
    '</div>' +
    '<p><button type="button" class="btn primary" data-studio-action="exploration">探索・発見：対応分析・MCA・DBSCAN・共起・近傍・外れ値</button></p>' +
    '<p><button type="button" class="btn primary" data-studio-action="discovery">音楽発見：傾向・再発見・変遷・支持の候補</button></p>' +
    '<p><button type="button" class="btn primary" data-studio-action="recommendation">未登録候補：理由・多様性・好みの記録</button></p>' +
    '<h2>分析手法から選ぶ</h2><div class="studio-method-list">' +
    METHOD_CATALOG.map(
      (m) =>
        '<button type="button" class="btn subtle" data-studio-preset="' +
        esc(m.legacyId) +
        '">' +
        esc(m.label) +
        '</button>',
    ).join('') +
    '</div>' +
    '<p class="analysis-description">計算はこのブラウザ内で行います。データセットで入力や除外理由を確認し、モデル比較では同じ曲・ラベル・分割で分類手法を比べられます。端末保存・履歴は選択制です。</p>' +
    '<button type="button" class="btn subtle" data-studio-action="disable">従来の表示に戻す</button></section>'
  );
}
