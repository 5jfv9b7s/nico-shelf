export function resultHeader(r) {
  const exclusions = r.scope.excluded;
  return (
    '<section class="panel analysis-summary"><div><strong>分析対象 ' +
    r.n +
    '曲</strong><p>範囲内・公開状態に問題なし ' +
    r.scope.available +
    '曲 / 欠損除外 ' +
    (r.method === 'rules' ? '曲は残し、欠損属性は使わない' : (r.missing ?? 'ペアごと')) +
    ' / 削除・非公開・取得失敗の除外 ' +
    (exclusions.deleted + exclusions.private + exclusions.unconfirmed) +
    '曲 / 重複登録は1曲に集約</p></div><button class="btn subtle" id="analysis-export">結果をCSV保存</button>' +
    (r.method === 'rules' && r.dataset
      ? '<button class="btn subtle" id="analysis-source-csv">分析元CSV</button><button class="btn subtle" id="analysis-source-arff"' +
        (!r.items ? ' disabled' : '') +
        '>Weka用ARFF</button>'
      : '') +
    '</section>'
  );
}
