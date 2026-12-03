import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { datasetDefaults, validateDefinition } from '../src/app/analytics/datasets/definition.js';
import {
  buildDataset,
  methodUse,
  registeredTime,
  categoryValues,
} from '../src/app/analytics/datasets/builder.js';
import { addDerived } from '../src/app/analytics/datasets/derived.js';
import { fitColumn, transformColumn } from '../src/app/analytics/datasets/processing.js';
import { prepareDatasetPreview } from '../src/app/analytics/datasets/preview.js';
import {
  datasetCsv,
  datasetArff,
  datasetColumnMap,
  datasetDefinitionJson,
  datasetSnapshotJson,
} from '../src/app/analytics/datasets/export.js';
import { runStudioAnalysis } from '../src/app/analytics/runtime/run.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { unwrapStudioResult } from '../src/app/analytics/compat/v027.js';
import { analysisCsv } from '../src/app/analytics/export.js';
import {
  fitTreeFeatures,
  transformTreeFeatures,
} from '../src/app/analytics/classification-data.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
import { bindAnalysisJob } from '../src/app/analytics/runtime/worker-client.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { studioRows } from './fixtures/studio-source.mjs';
const definition = () => ({ ...datasetDefaults(), referenceDate: '2026-12-01' });
const options = (extra = {}) => ({ ...analysisDefaults(), ...extra });
const input = (params, d = definition()) => ({
  methodId: params.method,
  params,
  datasetDefinition: d,
});
const context = () => ({ runId: 'dataset-test', ownerGeneration: 7 });
const cases = JSON.parse(
  readFileSync(new URL('./fixtures/v0271-analysis-baseline.json', import.meta.url), 'utf8'),
).cases;
test('default dataset definition preserves all 16 frozen numerical results and CSVs, with actual result IDs audited', async () => {
  for (const c of cases) {
    const envelope = await runStudioAnalysis(studioRows(), input(c.options), context());
    assert.deepEqual(unwrapStudioResult(envelope), runAnalysis(studioRows(), c.options), c.name);
    assert.equal(analysisCsv(unwrapStudioResult(envelope)), c.csv, c.name);
    const audit = envelope.artifacts.find((a) => a.type === 'dataset-audit').data;
    assert.equal(audit.audit.length, studioRows().length);
    assert.ok(audit.audit.some((a) => a.use === 'duplicate'));
  }
});
test('scope filters are ID based; deletion/private/failure and duplicates keep distinct reasons, blank status stays usable', () => {
  const rows = studioRows();
  rows.push({ ...rows[0], id: 'sm9000', status: 'fetch_failed' });
  const o = options({ playlists: ['a'] });
  const d = definition();
  const a = buildDataset(rows, o, d);
  const renamed = rows.map((r) => ({
    ...r,
    memberships: r.memberships?.map((p) => ({ ...p, name: 'changed name' })),
  }));
  assert.deepEqual(
    a.rows.map((r) => r.id),
    buildDataset(renamed, o, d).rows.map((r) => r.id),
  );
  assert.ok(a.rows.length > 0);
  assert.equal(a.audit.filter((x) => x.reason === 'duplicate').length, 1);
  assert.equal(a.audit.find((x) => x.id === 'sm9000').reason, 'unconfirmed');
  assert.ok(a.audit.some((x) => x.reason === 'deleted'));
  assert.ok(a.audit.some((x) => x.reason === 'private'));
});
test('UTC inclusive dates, known registration times and separate producer/uploader filters never infer a missing date', () => {
  const rows = [
    {
      id: 'sm1',
      published_at: '2026-12-01T23:59:59Z',
      producers: ['作者A'],
      uploader: '別の投稿者',
      tags: ['TAG'],
      userMeta: { rating: 4 },
      views: 0,
      memberships: [
        { id: 'a', added_at: '2026-11-01T00:00:00Z' },
        { id: 'b', added_at: '2026-12-01T23:00:00Z' },
      ],
    },
    {
      id: 'sm2',
      published_at: '2026-12-02T00:00:00Z',
      uploader: '作者A',
      memberships: [{ id: 'b', position: 1 }],
    },
  ];
  assert.equal(registeredTime(rows[0]), Date.parse('2026-11-01T00:00:00Z'));
  assert.equal(registeredTime(rows[1]), null);
  const d = definition();
  Object.assign(d.scope, {
    publishedFrom: '2026-12-01',
    publishedTo: '2026-12-01',
    addedFrom: '2026-12-01',
    addedTo: '2026-12-01',
    addedPlaylist: 'b',
    tag: 'tag',
    producer: '作者A',
    uploader: '別の',
    ratingMin: '4',
    viewsMin: '0',
  });
  assert.deepEqual(
    buildDataset(rows, options(), d).rows.map((r) => r.id),
    ['sm1'],
  );
  assert.equal(categoryValues(rows[1], 'producer'), null);
});
test('fixed-date derivations handle the same UTC day, future/missing posts, zero counts and do not mutate input', () => {
  const row = { id: 'sm1', views: 100, published_at: '2026-12-01T12:00:00Z' };
  assert.deepEqual(addDerived(row, '2026-12-01').analyticsDerived, {
    ageDays: 0,
    viewsPerDay: 100,
  });
  assert.equal(addDerived(row, '2026-12-03').analyticsDerived.viewsPerDay, 50);
  assert.equal(addDerived(row, '2026-11-30').analyticsDerived.ageDays, null);
  assert.equal(addDerived({ views: 0 }, '2026-12-01').analyticsDerived.viewsPerDay, null);
  assert.equal(row.analyticsDerived, undefined);
});
test('scaling has hand-calculated reference values and transforms held-out rows using only fitted training statistics', () => {
  for (const scale of ['standard', 'robust']) {
    const f = fitColumn([1, 3, 5], { scale });
    assert.equal(f.offset, 3);
    assert.equal(f.divisor, 2);
    assert.equal(transformColumn(5, f), 1);
    assert.equal(transformColumn(1001, f), 499);
  }
  const f = fitColumn([1, 3, 5], { scale: 'minmax' });
  assert.equal(transformColumn(3, f), 0.5);
  assert.equal(transformColumn(null, f), null);
  assert.equal(transformColumn(2, fitColumn([2, 2], { scale: 'standard' })), 0);
});
test('classification imputation, custom log/scaling and vocabulary remain training-only, with target-derived features blocked', () => {
  const training = [1, 3, 5, 7].map((views, i) => ({
    target: i % 2,
    row: { id: 'sm' + i, views, tags: i < 3 ? ['train'] : ['rare'] },
  }));
  const o = options({
    method: 'tree',
    treeTarget: 'favorite',
    features: ['views'],
    treeCategories: ['tag'],
    datasetPreprocess: { scale: 'standard', transform: 'raw', categoryMin: 2, categoryLimit: 1 },
  });
  const fitted = fitTreeFeatures(training, o);
  assert.equal(fitted.features[0].median, 4);
  assert.equal(fitted.features[0].preprocessing.offset, 4);
  const evalRows = [
    { target: 0, row: { views: null, tags: ['eval-only'] } },
    { target: 1, row: { views: 1000, tags: ['eval-only'] } },
  ];
  const before = structuredClone(fitted);
  const transformed = transformTreeFeatures(evalRows, fitted);
  assert.equal(transformed.values[0][0], 0);
  assert.equal(transformed.values[0][1], 0);
  assert.equal(transformed.imputed, 1);
  assert.deepEqual(fitted, before);
  assert.throws(
    () =>
      buildDataset(
        studioRows(),
        options({
          method: 'tree',
          treePlaylist: 'a',
          treeTarget: 'views',
          features: ['viewsPerDay'],
        }),
        definition(),
      ),
    /依存/,
  );
  const blocked = fitTreeFeatures(training, {
    ...o,
    treeTarget: 'views',
    features: ['viewsPerDay'],
    treeCategories: ['tag'],
  });
  assert.ok(blocked.blocked.includes('viewsPerDay'));
});
test('method missingness, explicit complete cases, zero and invalid negatives are different', async () => {
  const rows = studioRows();
  const o = options({ method: 'correlation' });
  const original = await prepareDatasetPreview(rows, o, definition());
  const d = definition();
  d.preprocessing.missing = 'complete';
  const complete = await prepareDatasetPreview(rows, o, d);
  assert.ok(complete.preview.records.length < original.preview.records.length);
  assert.ok(complete.preview.audit.some((r) => r.use === 'complete-case'));
  assert.ok(original.preview.columns.find((c) => c.id === 'comments').missing > 0);
  assert.ok(original.preview.records.some((r) => r.raw.mylists === 0));
  const noViews = { ...rows[0], id: 'sm999', views: -1 };
  const x = await prepareDatasetPreview([noViews], o, definition());
  assert.equal(x.preview.records[0].raw.views, null);
});
test('derived columns participate in real analysis, and actual hierarchical sampled IDs are auditable', async () => {
  const o = options({ method: 'correlation', features: ['views', 'ageDays', 'viewsPerDay'] });
  const e = await runStudioAnalysis(studioRows(), input(o), context());
  assert.equal(unwrapStudioResult(e).keys.length, 3);
  const rows = Array.from({ length: 325 }, (_, i) => ({
    ...studioRows()[i % 120],
    id: 'sm' + (i + 1000),
  }));
  const h = await runStudioAnalysis(
    rows,
    input(options({ method: 'clusters', clusterMethod: 'hierarchical', k: 2 })),
    context(),
  );
  const a = h.artifacts.find((a) => a.type === 'dataset-audit').data.audit;
  assert.equal(a.filter((r) => r.use === 'used').length, unwrapStudioResult(h).n);
  assert.equal(a.filter((r) => r.use === 'sampled-out').length, unwrapStudioResult(h).sampled);
  assert.equal(a.filter((r) => r.use === 'missing-numeric').length, unwrapStudioResult(h).missing);
});
test('automatic rule bins disclose effective boundaries, merge ties, and keep exact boundaries in the upper interval', async () => {
  const rows = [0, 10, 10, 20, 30, 40].map((views, i) => ({
    id: 'sm' + i,
    views,
    tags: ['test'],
    published_at: '2020-01-01',
    duration: 100,
  }));
  const o = options({
    method: 'rules',
    ruleMode: 'apriori',
    ruleFields: ['views', 'tag'],
    ruleMinCount: 1,
  });
  const d = definition();
  d.preprocessing.binning = 'width';
  d.preprocessing.binCount = 4;
  const built = buildDataset(rows, o, d);
  assert.equal(built.options.ruleViewBins, '10,20,30');
  const e = await runStudioAnalysis(rows, input(o, d), context());
  assert.ok(
    unwrapStudioResult(e).dataset.items.some((item) => item.label.includes('10以上20再生未満')),
  );
  d.preprocessing.binning = 'quantile';
  assert.ok(buildDataset(rows, o, d).options.ruleViewBins.split(',').length <= 3);
});
test('CSV/ARFF use ASCII attributes, preserve missing values, escape formulas/titles, and export definitions separately from data', async () => {
  const rows = studioRows();
  rows[0].title = "=SUM(1,2)\n'題名";
  rows[0].tags = ["悪意'\n@ATTRIBUTE x STRING"];
  const { preview } = await prepareDatasetPreview(rows, options(), definition());
  const csv = datasetCsv(preview),
    arff = datasetArff(preview),
    map = JSON.parse(datasetColumnMap(preview));
  assert.ok(csv.includes("'=SUM"));
  assert.ok(!arff.includes('\n@ATTRIBUTE x STRING'));
  assert.match(arff, /@ATTRIBUTE n001 NUMERIC/);
  assert.ok(arff.includes('?'));
  assert.ok(map.attributes.every((a) => /^[nc]\d{3}$/.test(a.id)));
  assert.equal(JSON.parse(datasetDefinitionJson(preview)).records, undefined);
  const snapshot = JSON.parse(datasetSnapshotJson(preview));
  assert.equal(snapshot.trainingParametersIncluded, false);
  assert.equal(snapshot.classification, undefined);
  assert.ok(!JSON.stringify(snapshot.records).includes('verified_composer'));
  const d = definition();
  d.preprocessing.scale = 'standard';
  const scaled = (await prepareDatasetPreview(rows, options(), d)).preview;
  const numericCsv = datasetCsv(scaled);
  assert.match(numericCsv, /,-[0-9]/);
  assert.ok(!numericCsv.includes('"\'-'));
});
test('snapshot hashes include targets and conservative source changes, while exports omit unselected private notes', async () => {
  const rows = studioRows(),
    o = options({ method: 'tree', treeTarget: 'favorite' });
  const a = (await prepareDatasetPreview(rows, o, definition())).preview;
  rows[0].userMeta = { favorite: false, memo: 'NEVER_EXPORT_PRIVATE_NOTE' };
  const b = (await prepareDatasetPreview(rows, o, definition())).preview;
  assert.notEqual(a.hash, b.hash);
  assert.equal(b.records.find((r) => r.id === rows[0].id).target, 0);
  assert.ok(datasetCsv(b).includes('class_target'));
  assert.ok(datasetArff(b).includes('@ATTRIBUTE class_target {0,1}'));
  assert.ok(!datasetSnapshotJson(b).includes('NEVER_EXPORT_PRIVATE_NOTE'));
});
test('classification exports omit target memberships and use raw features so external cross-validation does not reuse preview fit', async () => {
  const o = options({
    method: 'tree',
    treeTarget: 'playlist',
    treePlaylist: 'a',
    features: ['views', 'comments', 'membershipCount'],
    treeCategories: ['tag'],
  });
  const d = definition();
  d.preprocessing.scale = 'standard';
  const { preview } = await prepareDatasetPreview(studioRows(), o, d);
  const map = JSON.parse(datasetColumnMap(preview));
  assert.ok(map.attributes.every((c) => c.category !== 'playlist' && c.key !== 'membershipCount'));
  assert.ok(map.attributes.filter((c) => c.category).every((c) => c.category === 'tag'));
  assert.match(map.numericPolicy, /raw/);
  const first = preview.records.find((r) => r.id === 'sm1');
  assert.equal(first.raw.views, 500);
  assert.notEqual(first.values.views, 500);
  const csv = datasetCsv(preview);
  assert.ok(csv.split('\r\n')[1].includes(',500,'));
  assert.match(datasetArff(preview), /% RAW numeric features/);
});
test('invalid dates, unsupported scales, malformed definitions and unsafe payloads fail without substituting defaults', () => {
  for (const change of [
    (d) => (d.schemaVersion = 99),
    (d) => (d.scope.publishedFrom = '2026-02-30'),
    (d) => {
      d.scope.publishedFrom = '2026-12-02';
      d.scope.publishedTo = '2026-12-01';
    },
    (d) => (d.preprocessing.categoryLimit = 41),
    (d) => (d.scope.viewsMin = 'NaN'),
  ]) {
    const d = definition();
    change(d);
    assert.throws(() => validateDefinition(d, 'correlation'));
  }
  const d = definition();
  d.preprocessing.scale = 'minmax';
  assert.throws(() => validateDefinition(d, 'pca'), /手法標準/);
});
test('versioned preview protocol is cancellable and cannot cross job IDs or generations', async () => {
  const messages = [];
  const request = {
    schemaVersion: 1,
    type: 'preview',
    jobId: 'preview-test',
    ownerGeneration: 7,
    payload: { rows: studioRows(), options: options(), datasetDefinition: definition() },
  };
  await handleAnalysisMessage(request, (m) => messages.push(m));
  assert.equal(messages.at(-1).type, 'preview-result');
  const w = {
      postMessage() {},
      terminate() {
        this.terminated = true;
      },
    },
    seen = [];
  const client = bindAnalysisJob(w, {
    id: 7,
    jobId: 'preview-test',
    studio: true,
    purpose: 'preview',
    rows: [],
    options: options(),
    datasetDefinition: definition(),
    onResult: (r) => seen.push(r),
    onError: (e) => seen.push(e),
  });
  w.onmessage({ data: { ...messages.at(-1), ownerGeneration: 6 } });
  assert.equal(seen.length, 0);
  client.cancel();
  w.onmessage({ data: messages.at(-1) });
  assert.equal(seen.length, 0);
  assert.ok(w.terminated);
});
