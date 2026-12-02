import { esc } from '../../../lib.js';

const option = (value, label, current) =>
  '<option value="' +
  esc(value) +
  '"' +
  (String(current) === String(value) ? ' selected' : '') +
  '>' +
  esc(label) +
  '</option>';
export function select(field, label, choices, current) {
  return (
    '<label class="control-label">' +
    esc(label) +
    '<select data-analysis-field="' +
    field +
    '">' +
    choices.map(([value, name]) => option(value, name, current)).join('') +
    '</select></label>'
  );
}
export function table(headers, rows, caption) {
  return (
    '<div class="analysis-table-scroll" tabindex="0" aria-label="' +
    esc(caption + '。横にスクロールできます') +
    '"><table class="analysis-table"><caption>' +
    esc(caption) +
    '</caption><thead><tr>' +
    headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    rows
      .map(
        (row) =>
          '<tr>' +
          row
            .map((cell, i) => (i ? '<td>' + cell + '</td>' : '<th scope="row">' + cell + '</th>'))
            .join('') +
          '</tr>',
      )
      .join('') +
    '</tbody></table></div>'
  );
}
export const panel = (title, body, id = '') =>
  '<section class="panel analysis-panel"' +
  (id ? ' id="' + esc(id) + '"' : '') +
  '><h2>' +
  esc(title) +
  '</h2>' +
  body +
  '</section>';
