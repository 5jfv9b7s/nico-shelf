import { discoveryIds, validateDiscoveryData, discoveryCsv } from '../discovery/contracts.js';
export function explorationIds(kind, data, mode, index = 0, limit = 20) {
  const selected = discoveryIds(kind, data, mode, index, limit);
  if (selected !== null) return selected;
  if (kind === 'ca') {
    if (!['row', 'column', 'cell'].includes(mode)) throw Error('行・列・セルを選択してください');
    const row = mode === 'cell' ? Math.floor(index / data.columnItems.length) : index,
      column = mode === 'cell' ? index % data.columnItems.length : index;
    if ((mode !== 'column' && !data.rowItems[row]) || (mode !== 'row' && !data.columnItems[column]))
      throw Error('カテゴリの番号が範囲外です');
    return data.memberships
      .filter(
        (r) =>
          (mode === 'column' || r.rows.includes(row)) &&
          (mode === 'row' || r.columns.includes(column)),
      )
      .map((r) => r.id);
  }
  if (kind === 'network') {
    if (!['node', 'edge'].includes(mode)) throw Error('ノード・辺を選択してください');
    const item = (mode === 'edge' ? data.edges : data.nodes)[index];
    if (!item) throw Error('ノード・辺の番号が範囲外です');
    return item.ids;
  }
  if (['neighbors', 'outliers'].includes(kind)) {
    if (!['rank', 'flagged'].includes(mode) || (kind !== 'outliers' && mode === 'flagged'))
      throw Error('順位の抽出方法を確認してください');
    return data.records
      .filter((r) => mode !== 'flagged' || r.flagged)
      .slice(0, limit)
      .map((r) => r.id);
  }
  throw Error('探索の成果物を選択してください');
}
import { CATEGORY_FIELDS } from './config.js';
export function validateExplorationData(kind, d) {
  validateDiscoveryData(kind, d);
  if (!['ca', 'network', 'neighbors', 'outliers'].includes(kind)) return;
  const ids = new Set(d.ids),
    fail = () => {
      throw Error('探索成果物の値・動画ID・参照を確認してください');
    };
  const list = (a, max = 3000) =>
    Array.isArray(a) &&
    a.length <= max &&
    new Set(a).size === a.length &&
    a.every((id) => ids.has(id));
  const number = (n) => typeof n === 'number' && Number.isFinite(n);
  const integer = (n, hi = 10000000) => Number.isSafeInteger(n) && n >= 0 && n <= hi;
  const text = (v) => typeof v === 'string' && v.length <= 2000;
  if (!list(d.ids) || !text(d.summary) || (d.dropped !== undefined && !integer(d.dropped, 3000)))
    fail();
  if (kind === 'ca') {
    if (!d.omitted || Object.values(d.omitted).some((v) => !integer(v))) fail();
    if (
      !Array.isArray(d.rowItems) ||
      !Array.isArray(d.columnItems) ||
      d.rowItems.length < 2 ||
      d.rowItems.length > 30 ||
      d.columnItems.length < 2 ||
      d.columnItems.length > 30 ||
      !d.model ||
      !Array.isArray(d.memberships) ||
      !list(d.memberships.map((r) => r.id)) ||
      d.memberships.length !== d.ids.length
    )
      fail();
    if (
      [...d.rowItems, ...d.columnItems].some(
        (v) => !text(v.label) || !text(v.key) || !integer(v.count, 3000),
      )
    )
      fail();
    const m = d.model;
    if (
      !number(m.inertia) ||
      m.inertia < 0 ||
      !number(m.total) ||
      m.total <= 0 ||
      !Array.isArray(m.explained) ||
      m.explained.length !== m.dimensions ||
      m.explained.some((v) => !number(v) || v < 0 || v > 1.00000001)
    )
      fail();
    for (const [mass, contribution, length] of [
      [m.rowMass, m.rowContributions, d.rowItems.length],
      [m.columnMass, m.columnContributions, d.columnItems.length],
    ])
      if (
        !Array.isArray(mass) ||
        mass.length !== length ||
        mass.some((v) => !number(v) || v <= 0 || v > 1) ||
        !Array.isArray(contribution) ||
        contribution.length !== length ||
        contribution.some(
          (r) =>
            !Array.isArray(r) || r.length !== m.dimensions || r.some((v) => !number(v) || v < 0),
        )
      )
        fail();
    if (
      d.memberships.some(
        (r) =>
          !Array.isArray(r.rows) ||
          !Array.isArray(r.columns) ||
          !r.rows.length ||
          !r.columns.length ||
          r.rows.some((i) => !Number.isInteger(i) || i < 0 || i >= d.rowItems.length) ||
          r.columns.some((i) => !Number.isInteger(i) || i < 0 || i >= d.columnItems.length),
      )
    )
      fail();
    for (const [values, n] of [
      [d.model.rowCoordinates, d.rowItems.length],
      [d.model.columnCoordinates, d.columnItems.length],
    ])
      if (
        !Array.isArray(values) ||
        values.length !== n ||
        values.some(
          (r) => !Array.isArray(r) || r.length !== d.model.dimensions || r.some((v) => !number(v)),
        )
      )
        fail();
    if (
      !Number.isInteger(d.model.dimensions) ||
      d.model.dimensions < 0 ||
      d.model.dimensions > 29 ||
      !Array.isArray(d.counts) ||
      !Array.isArray(d.model.table) ||
      d.counts.length !== d.rowItems.length ||
      d.model.table.length !== d.rowItems.length
    )
      fail();
    if (
      [...d.counts, ...d.model.table].some(
        (r) =>
          !Array.isArray(r) ||
          r.length !== d.columnItems.length ||
          r.some((v) => !number(v) || v < 0),
      )
    )
      fail();
  }
  if (kind === 'network') {
    if (
      !Array.isArray(d.nodes) ||
      d.nodes.length > 40 ||
      !Array.isArray(d.edges) ||
      d.edges.length > 40 ||
      !['count', 'jaccard', 'cosine', 'lift'].includes(d.metric) ||
      !integer(d.denominator, 3000) ||
      d.denominator !== d.ids.length ||
      !integer(d.omittedNodes) ||
      !integer(d.omittedEdges)
    )
      fail();
    if (
      d.nodes.some(
        (n) => !text(n.label) || !Object.hasOwn(CATEGORY_FIELDS, n.field) || !list(n.ids),
      )
    )
      fail();
    if (
      d.edges.some(
        (e) =>
          !Number.isInteger(e.source) ||
          !Number.isInteger(e.target) ||
          e.source < 0 ||
          e.target <= e.source ||
          e.target >= d.nodes.length ||
          !list(e.ids) ||
          e.count !== e.ids.length ||
          ['count', 'jaccard', 'cosine', 'lift'].some((k) => !number(e[k])) ||
          e.ids.some(
            (id) => !d.nodes[e.source].ids.includes(id) || !d.nodes[e.target].ids.includes(id),
          ),
      )
    )
      fail();
  }
  if (['neighbors', 'outliers'].includes(kind)) {
    if (
      !Array.isArray(d.records) ||
      !list(d.records.map((r) => r.id)) ||
      d.records.length > (kind === 'neighbors' ? 100 : 3000)
    )
      fail();
    if (
      kind === 'neighbors' &&
      (!integer(d.comparable, 3000) ||
        !integer(d.notComparable, 3000) ||
        !Object.hasOwn(CATEGORY_FIELDS, d.categoryField) ||
        !['jaccard', 'cosine'].includes(d.metric) ||
        !number(d.numericWeight) ||
        d.numericWeight < 0 ||
        d.numericWeight > 1 ||
        !Array.isArray(d.scaling) ||
        d.scaling.length > 13 ||
        d.scaling.some(
          (v) =>
            !text(v.key) ||
            !integer(v.count, 3000) ||
            (v.mean !== null && !number(v.mean)) ||
            (v.scale !== null && (!number(v.scale) || v.scale <= 0)),
        ))
    )
      fail();
    if (
      kind === 'neighbors' &&
      (!ids.has(d.queryId) ||
        d.records.some(
          (r) =>
            r.id === d.queryId ||
            !number(r.distance) ||
            r.distance < 0 ||
            r.distance > 1 ||
            !Array.isArray(r.sharedCategories) ||
            !Array.isArray(r.differences) ||
            r.sharedCategories.some((v) => !text(v)) ||
            !integer(r.commonNumeric, 13) ||
            !number(r.numericWeightUsed) ||
            r.numericWeightUsed < 0 ||
            r.numericWeightUsed > 1 ||
            (r.numericDistance !== null && (!number(r.numericDistance) || r.numericDistance < 0)) ||
            (r.categoricalDistance !== null &&
              (!number(r.categoricalDistance) ||
                r.categoricalDistance < 0 ||
                r.categoricalDistance > 1)) ||
            r.differences.some((v) => !text(v.key) || !number(v.delta) || v.delta < 0),
        ))
    )
      fail();
    if (
      kind === 'outliers' &&
      (d.records.length !== d.ids.length ||
        !number(d.threshold) ||
        d.threshold <= 0 ||
        d.threshold > 1 ||
        !d.model ||
        !integer(d.model.trees, 200) ||
        !integer(d.model.sampleSize, 256) ||
        !integer(d.model.seed, 4294967295) ||
        d.records.some(
          (r) =>
            !number(r.score) ||
            r.score < 0 ||
            r.score > 1 ||
            !number(r.averagePath) ||
            typeof r.flagged !== 'boolean',
        ))
    )
      fail();
  }
}
export function explorationCsvRecords(kind, d) {
  const records = discoveryCsv(kind, d);
  if (records !== null) return records;
  if (kind === 'network' && d.edges)
    return d.edges.map((e) => ({
      source: d.nodes[e.source].label,
      sourceField: d.nodes[e.source].field,
      target: d.nodes[e.target].label,
      targetField: d.nodes[e.target].field,
      count: e.count,
      jaccard: e.jaccard,
      cosine: e.cosine,
      lift: e.lift,
      ids: e.ids,
    }));
  if (kind === 'ca' && d.model) {
    const coordinates = [];
    for (const [mode, items, values, masses, contributions] of [
      ['row', d.rowItems, d.model.rowCoordinates, d.model.rowMass, d.model.rowContributions],
      [
        'column',
        d.columnItems,
        d.model.columnCoordinates,
        d.model.columnMass,
        d.model.columnContributions,
      ],
    ])
      for (let i = 0; i < items.length; i++)
        coordinates.push({
          type: mode,
          label: items[i].label,
          mass: masses[i],
          coordinates: values[i],
          contributions: contributions[i],
        });
    for (let i = 0; i < d.rowItems.length; i++)
      for (let j = 0; j < d.columnItems.length; j++)
        coordinates.push({
          type: 'cell',
          row: d.rowItems[i].label,
          column: d.columnItems[j].label,
          weight: d.model.table[i][j],
          count: d.counts[i][j],
        });
    return coordinates;
  }
  return null;
}
