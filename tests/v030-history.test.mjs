import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studioRows } from './fixtures/studio-source.mjs';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { runStudioAnalysis } from '../src/app/analytics/runtime/run.js';
import { unwrapStudioResult } from '../src/app/analytics/compat/v027.js';
import { analysisCsv } from '../src/app/analytics/export.js';
import { captureSnapshot, validateSnapshot } from '../src/app/analytics/history/snapshot.js';
import {
  createAnalysisPackage,
  validateAnalysisPackage,
  parseHistoryFile,
  configurationRecord,
  validateJson,
} from '../src/app/analytics/history/contracts.js';
import { historyUsage, createHistoryStore } from '../src/app/analytics/history/store.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { datasetDefaults } from '../src/app/analytics/datasets/definition.js';
import { historyWorkspace } from '../src/ui/analytics/workspace/history.js';
import { historyDefaults } from '../src/app/analytics/history/state.js';
const cases = JSON.parse(
  readFileSync(new URL('./fixtures/v0271-analysis-baseline.json', import.meta.url), 'utf8'),
).cases;
const context = () => ({ runId: 'new-history-run', ownerGeneration: 1, captureSnapshot: true });
test('all 16 frozen modes retain exact results/CSV through projected snapshots, package validation and same-data replay', async () => {
  for (const c of cases) {
    const rows = studioRows(),
      envelope = await runStudioAnalysis(rows, c.options, context());
    assert.deepEqual(unwrapStudioResult(envelope), runAnalysis(rows, c.options), c.name);
    const p = await createAnalysisPackage(envelope, { options: c.options, definition: null });
    const parsed = (await parseHistoryFile(JSON.stringify(p))).package;
    const replay = await runStudioAnalysis(parsed.snapshot.rows, parsed.configuration.options, {
      ...context(),
      runId: 'replay-run',
      datasetHash: parsed.snapshot.hash,
    });
    assert.equal(replay.datasetHash, envelope.datasetHash);
    assert.notEqual(replay.runId, envelope.runId);
    assert.deepEqual(unwrapStudioResult(replay), unwrapStudioResult(envelope), c.name);
    assert.equal(analysisCsv(unwrapStudioResult(replay)), c.csv, c.name);
  }
});
test('snapshots omit private notes/full descriptions but keep observed credits, selected ratings and scopes', async () => {
  const rows = studioRows();
  rows[0].description = 'music: 作曲者A\nNEVER_STORE_DESCRIPTION';
  rows[0].userMeta.memo = 'NEVER_STORE_MEMO';
  const o = { ...analysisDefaults(), method: 'rules', ruleExtras: true };
  const s = await captureSnapshot(rows, o);
  const json = JSON.stringify(s);
  assert.ok(!json.includes('NEVER_STORE_DESCRIPTION'));
  assert.ok(!json.includes('NEVER_STORE_MEMO'));
  assert.deepEqual(runAnalysis(s.rows, o), runAnalysis(rows, o));
  const rating = { ...analysisDefaults(), method: 'regression', x: 'views', y: 'rating' };
  const r = await captureSnapshot(rows, rating);
  assert.equal(r.rows[0].userMeta.rating, rows[0].userMeta.rating);
});
test('snapshot content deduplicates across capture times while changed values produce new identity', async () => {
  const rows = studioRows(),
    o = analysisDefaults();
  const a = await captureSnapshot(rows, o),
    b = await captureSnapshot(rows, o);
  assert.equal(a.hash, b.hash);
  rows[0].views = 999;
  assert.notEqual((await captureSnapshot(rows, o)).hash, a.hash);
  const bad = structuredClone(a);
  bad.rows[0].views = 888;
  await assert.rejects(() => validateSnapshot(bad), /ハッシュ/);
});
test('result-only packages remain readable without claiming replayability; malformed/oversized/old packages fail', async () => {
  const o = analysisDefaults(),
    e = await runStudioAnalysis(studioRows(), o, context());
  const p = await createAnalysisPackage(
    e,
    { options: o, definition: null },
    { includeData: false },
  );
  assert.equal((await validateAnalysisPackage(p)).snapshot, undefined);
  await assert.rejects(() => parseHistoryFile('{broken'), /JSON/);
  await assert.rejects(() => parseHistoryFile(JSON.stringify({ ...p, schemaVersion: 99 })), /対応/);
  assert.throws(() => validateJson(JSON.parse('{"__proto__":{"polluted":true}}')), /キー/);
  assert.throws(() => validateJson({ x: 'a'.repeat(100) }, 20), /32MB/);
  await assert.rejects(
    () =>
      parseHistoryFile(
        JSON.stringify({ schemaVersion: 1, records: [], definition: {}, options: o }),
      ),
    /旧プレビュー/,
  );
});
test('condition hashes are stable and metadata/account storage limits count shared data once', async () => {
  const a = await configurationRecord({ options: analysisDefaults(), definition: null }),
    b = await configurationRecord({ options: analysisDefaults(), definition: null });
  assert.equal(a.hash, b.hash);
  const usage = historyUsage(
    [
      { resultBytes: 10, snapshotHash: 'h', snapshotBytes: 20 },
      { resultBytes: 12, snapshotHash: 'h', snapshotBytes: 20 },
    ],
    [{ bytes: 5 }],
  );
  assert.equal(usage.bytes, 47);
  assert.equal(usage.snapshots, 1);
});
test('unavailable IndexedDB and a closed owner session fail without changing analysis capability', async () => {
  const s = createHistoryStore('a', { indexedDB: null });
  await assert.rejects(() => s.list(), /端末保存/);
  s.close();
  await assert.rejects(() => s.list(), /アカウント/);
  assert.ok(runAnalysis(studioRows(), analysisDefaults()).cells.length > 0);
});

test('malformed snapshot scalar types cannot reach the replay renderer', async () => {
  const snapshot = await captureSnapshot(studioRows(), analysisDefaults());
  snapshot.rows[0].title = { toString: 'not a function' };
  await assert.rejects(() => validateSnapshot(snapshot), /文字列/);
});

test('builder filters, dates and derived columns survive the frozen input package without source text', async () => {
  const rows = studioRows().map((r, i) => ({
    ...r,
    producers: ['作者A'],
    uploader: '投稿者',
    memberships: r.memberships?.map((m) => ({ ...m, added_at: '2026-11-01T00:00:00Z' })),
  }));
  const definition = datasetDefaults();
  definition.referenceDate = '2026-12-01';
  Object.assign(definition.scope, {
    publishedFrom: '2010-01-01',
    publishedTo: '2026-12-01',
    addedFrom: '2026-11-01',
    addedTo: '2026-11-01',
    producer: '作者A',
    uploader: '投稿者',
    ratingMin: '1',
    viewsMin: '0',
  });
  const options = { ...analysisDefaults(), features: ['ageDays', 'viewsPerDay', 'rating'] };
  const input = { methodId: options.method, params: options, datasetDefinition: definition };
  const original = await runStudioAnalysis(rows, input, {
    runId: 'original-builder',
    ownerGeneration: 1,
  });
  const saved = await runStudioAnalysis(rows, input, context());
  const p = (
    await parseHistoryFile(JSON.stringify(await createAnalysisPackage(saved, saved.configuration)))
  ).package;
  const replay = await runStudioAnalysis(
    p.snapshot.rows,
    {
      methodId: options.method,
      params: p.configuration.options,
      datasetDefinition: p.configuration.definition,
    },
    { ...context(), runId: 'replay-builder', datasetHash: p.snapshot.hash },
  );
  assert.deepEqual(unwrapStudioResult(original), unwrapStudioResult(replay));
  assert.deepEqual(unwrapStudioResult(saved), unwrapStudioResult(replay));
  assert.equal(analysisCsv(unwrapStudioResult(original)), analysisCsv(unwrapStudioResult(replay)));
});

test('imported result summaries escape text, bound tables and tolerate incomplete optional display values', async () => {
  const options = analysisDefaults();
  const envelope = await runStudioAnalysis(studioRows(), options, context());
  const p = await createAnalysisPackage(
    envelope,
    { options, definition: null },
    { includeData: false },
  );
  const r = p.envelope.artifacts.find((a) => a.type === 'legacy-result').data;
  r.keys = [
    { toString: 'not a function', label: '<script>alert(1)</script>' },
    ...Array(30).fill('field'),
  ];
  r.cells = Array.from({ length: 100 }, () => [null, ...Array(30).fill({ r: 0.5, n: 10 })]);
  const valid = await validateAnalysisPackage(p);
  const state = {
    analyticsStudio: {
      enabled: true,
      history: { ...historyDefaults(), imported: { kind: 'analysis', package: valid } },
    },
  };
  const html = historyWorkspace(state, () => '');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok((html.match(/<tr>/g) || []).length < 100);
});
