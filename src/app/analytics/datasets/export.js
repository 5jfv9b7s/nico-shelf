import { classifierMethod } from './processing.js';
import { csvCell } from '../../csv-export.js';
export function datasetDefinitionJson(preview) {
  return JSON.stringify(
    { schemaVersion: 1, definition: preview.definition, options: preview.options },
    null,
    2,
  );
}
export function datasetSnapshotJson(preview) {
  const { classification, ...snapshot } = preview;
  return JSON.stringify(
    { ...snapshot, kind: 'nico-shelf-dataset-preview', trainingParametersIncluded: false },
    null,
    2,
  );
}
function columns(preview) {
  const numeric = preview.columns.map((c, i) => ({
    id: 'n' + String(i + 1).padStart(3, '0'),
    label: c.label,
    key: c.id,
    unit: c.unit,
    source: c.source,
    type: 'numeric',
  }));
  const cats = preview.categories
    .flatMap((c) =>
      c.frequencies.map((f) => ({
        category: c.id,
        value: f.value,
        label: c.label + '：' + f.value,
      })),
    )
    .sort((a, b) =>
      JSON.stringify([a.category, a.value]) < JSON.stringify([b.category, b.value]) ? -1 : 1,
    )
    .slice(0, 80)
    .map((c, i) => ({ ...c, id: 'c' + String(i + 1).padStart(3, '0'), type: 'binary' }));
  return [...numeric, ...cats];
}
const cell = (r, c) =>
  c.type === 'numeric'
    ? r.values[c.key]
    : r.categories[c.category] === null
      ? null
      : r.categories[c.category].includes(c.value)
        ? 1
        : 0;
export function datasetColumnMap(preview) {
  return JSON.stringify(
    {
      schemaVersion: 1,
      hash: preview.hash,
      attributes: columns(preview),
      rowIds: preview.records.map((r) => r.id),
      preprocessing: preview.definition.preprocessing,
      classificationTarget: classifierMethod(preview.options.method)
        ? {
            attribute: 'class_target',
            positive: 1,
            negative: 0,
            kind: preview.options.treeTarget,
            playlistId: preview.options.treePlaylist,
            threshold: preview.options.treeThreshold,
          }
        : null,
      referenceDate: preview.definition.referenceDate,
      categoryPolicy:
        'Observed top 40 per field, first 80 combined attributes; UTF-8 labels; null remains missing. This export vocabulary is exploratory, not a training vocabulary.',
    },
    null,
    2,
  );
}
export function datasetCsv(preview) {
  const cols = columns(preview);
  return (
    '\uFEFF' +
    [
      [
        'video_id',
        'title',
        ...cols.map((c) => c.id),
        ...(classifierMethod(preview.options.method) ? ['class_target'] : []),
      ],
      ...preview.records.map((r) => [
        r.id,
        r.title,
        ...cols.map((c) => cell(r, c) ?? ''),
        ...(classifierMethod(preview.options.method) ? [r.target ?? ''] : []),
      ]),
    ]
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n')
  );
}
export function datasetArff(preview) {
  const cols = columns(preview),
    classification = classifierMethod(preview.options.method);
  return [
    '% NICO SHELF exploratory export; UTF-8 attribute map includes row IDs',
    '% IDs/titles are excluded from model features; missing=?; target last',
    '@RELATION nico_shelf_dataset',
    ...cols.map((c) => '@ATTRIBUTE ' + c.id + ' ' + (c.type === 'numeric' ? 'NUMERIC' : '{0,1}')),
    ...(classification ? ['@ATTRIBUTE class_target {0,1}'] : []),
    '@DATA',
    ...preview.records.map((r) =>
      [...cols.map((c) => cell(r, c) ?? '?'), ...(classification ? [r.target ?? '?'] : [])].join(
        ',',
      ),
    ),
  ].join('\n');
}
