import { esc } from '../../../lib.js';
import { panel } from './html.js';

export function selectedVideos(r, selection, rows) {
  if (!selection) return '';
  const selected =
    selection.type === 'group'
      ? r.groups?.[selection.index]
      : selection.type === 'node'
        ? r.nodes?.find((node) => node.id === selection.index)
        : r.rules?.[selection.index];
  if (!selected) return '';
  const ids = new Set(selected.ids);
  const matches = rows.filter((row) => ids.has(row.id));
  return panel(
    '選択した項目の曲（' + matches.length + '曲）',
    (r.method === 'tree'
      ? '<p><button type="button" class="btn subtle" data-analysis-tree-back>分岐図に戻る ↑</button></p>'
      : '') +
      '<div class="analysis-selected-videos">' +
      matches
        .slice(0, 100)
        .map(
          (v) =>
            '<button class="analysis-video" data-detail="' +
            esc(v.id) +
            '">' +
            esc(v.title || v.id) +
            '<small>' +
            esc(v.id) +
            '</small></button>',
        )
        .join('') +
      '</div>' +
      (matches.length > 100
        ? '<p class="analysis-description">先頭100曲を表示しています。全該当曲の動画IDは結果CSVで確認できます。</p>'
        : ''),
    'analysis-selection',
  );
}
