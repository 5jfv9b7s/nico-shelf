import test from 'node:test';
import assert from 'node:assert/strict';
import { studioRows } from './fixtures/studio-source.mjs';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { targetRecords } from '../src/app/analytics/classification-data.js';
import { stratifiedFolds } from '../src/app/analytics/classification-evaluation.js';
import { comparisonConfig } from '../src/app/analytics/comparison/config.js';
import { comparisonPlan } from '../src/app/analytics/comparison/splits.js';
import { rankingMetrics, rescoreComparison } from '../src/app/analytics/comparison/metrics.js';
import { runComparison } from '../src/app/analytics/comparison/run.js';
import { createAnalysisPackage, parseHistoryFile } from '../src/app/analytics/history/contracts.js';
import { comparisonCsv } from '../src/app/analytics/comparison/export.js';
import { handleAnalysisMessage } from '../src/app/analytics/runtime/protocol.js';
const options = () => ({
  ...analysisDefaults(),
  treePlaylist: 'a',
  forestTrees: 10,
  forestImportance: false,
});
const context = () => ({ runId: 'comparison-check', ownerGeneration: 2 });
const result = (e) => e.artifacts.find((a) => a.type === 'legacy-result').data;
const execute = (rows = studioRows(), config = comparisonConfig(), o = options()) =>
  runComparison(rows, { options: o, comparison: config }, context());
test('ROC AUC and non-interpolated Average Precision match hand calculations with tied scores and absent classes', () => {
  const m = rankingMetrics([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8]);
  assert.equal(m.auc, 0.75);
  assert.ok(Math.abs(m.averagePrecision - 5 / 6) < 1e-14);
  const tie = rankingMetrics([0, 1, 0, 1], [0, 0, 0, 0]);
  assert.equal(tie.auc, 0.5);
  assert.equal(tie.averagePrecision, 0.5);
  assert.equal(rankingMetrics([0, 0], [1, 2]).auc, null);
  assert.equal(rankingMetrics([0, 0], [1, 2]).averagePrecision, null);
  assert.equal(rankingMetrics([1, 1], [1, 2]).averagePrecision, 1);
  assert.throws(() => rankingMetrics([0], [NaN]));
});
test('common CV preserves legacy 3/5 split IDs, supports valid 10-fold, and rejects duplicate IDs', () => {
  const records = targetRecords(studioRows().slice(0, 120), options()).records;
  for (const folds of [3, 5]) {
    const p = comparisonPlan(records, { ...comparisonConfig(), folds });
    assert.deepEqual(
      p.splits.map((s) => s.testIds),
      stratifiedFolds(records, folds).folds.map((f) => f.map((r) => r.row.id)),
    );
  }
  const p = comparisonPlan(records, { ...comparisonConfig(), folds: 10 });
  assert.equal(p.splits.length, 10);
  assert.equal(p.evaluationIds.length, 120);
  assert.deepEqual(comparisonPlan([...records].reverse(), { ...comparisonConfig(), folds: 10 }), p);
  assert.throws(
    () => comparisonPlan(records.slice(0, 65), { ...comparisonConfig(), folds: 10 }),
    /10分割/,
  );
  assert.throws(() => comparisonPlan([...records, records[0]], comparisonConfig()), /ID/);
});
test('holdout and registration-time plans never overlap train/test, never split tied times, and exclude unknown times', () => {
  const records = targetRecords(studioRows().slice(0, 120), options()).records.map((r, i) => ({
    ...r,
    row: {
      ...r.row,
      memberships: r.row.memberships.map((m) => ({
        ...m,
        added_at: new Date(Date.UTC(2026, 10, Math.floor(i / 2) + 1)).toISOString(),
      })),
    },
  }));
  records[0].row.memberships = [];
  const p = comparisonPlan(records, { ...comparisonConfig(), evaluation: 'time' });
  assert.deepEqual(p.excludedMissingTime, ['sm1']);
  const times = new Map(records.map((r) => [r.row.id, Date.parse(r.row.memberships[0]?.added_at)]));
  for (const s of p.splits) {
    assert.ok(
      Math.max(...s.trainIds.map((id) => times.get(id))) <
        Math.min(...s.testIds.map((id) => times.get(id))),
    );
    assert.ok(!s.trainIds.some((id) => s.testIds.includes(id)));
  }
  const h = comparisonPlan(records, { ...comparisonConfig(), evaluation: 'holdout' });
  assert.ok(h.evaluationIds.length > 0);
  assert.ok(h.splits[0].trainIds.every((id) => !h.evaluationIds.includes(id)));
  assert.throws(
    () =>
      comparisonPlan(
        records.map((r) => ({ ...r, row: { ...r.row, memberships: [] } })),
        { ...comparisonConfig(), evaluation: 'time' },
      ),
    /登録日時/,
  );
});
test('all five models use exactly the same held-out IDs, labels and legacy scores, with a training-only baseline', async () => {
  const e = await execute(),
    r = result(e);
  assert.equal(r.models.length, 5);
  assert.equal(e.status, 'succeeded');
  for (const m of r.models) {
    const method = m.id.startsWith('svm-') ? 'svm' : m.id;
    const legacy = runAnalysis(studioRows(), {
      ...options(),
      method,
      svmKernel: m.id === 'svm-rbf' ? 'rbf' : 'linear',
    });
    assert.deepEqual(
      m.predictions.map((p) => [p.id, p.fold, p.actual, p.score, p.predicted]),
      legacy.predictions.map((p) => [p.id, p.fold, p.actual, p.score, p.predicted]),
    );
    assert.deepEqual(
      m.predictions.map((p) => p.id),
      r.plan.evaluationIds,
    );
    assert.ok(m.metrics.auc >= 0 && m.metrics.auc <= 1);
    assert.equal(!!m.probability, m.id === 'logistic');
  }
  const labels = new Map(r.labels.map((p) => [p.id, p.actual]));
  for (const s of r.plan.splits) {
    const prevalence = s.trainIds.filter((id) => labels.get(id)).length / s.trainIds.length;
    assert.ok(
      r.baseline.predictions.filter((p) => p.fold === s.fold).every((p) => p.score === prevalence),
    );
  }
});
test('held-out extreme numeric/category values cannot alter that fold training preprocessing', async () => {
  const cfg = { ...comparisonConfig(), models: ['logistic', 'tree'] },
    original = result(await execute(studioRows(), cfg));
  const held = original.plan.splits[0].testIds[0],
    changed = studioRows().map((r) =>
      r.id === held ? { ...r, comments: 1e9, tags: ['EVALUATION_ONLY'] } : r,
    );
  const next = result(await execute(changed, cfg));
  for (let i = 0; i < 2; i++)
    assert.deepEqual(
      next.models[i].foldResults[0].preprocessing,
      original.models[i].foldResults[0].preprocessing,
    );
});
test('threshold rescoring keeps fitted scores and split IDs, records tie policy and does not mutate the saved result', async () => {
  const r = result(
    await execute(studioRows(), { ...comparisonConfig(), models: ['logistic', 'tree'] }),
  );
  const before = structuredClone(r),
    cfg = structuredClone(r.options.comparison);
  cfg.thresholds.logistic = { value: 1, tie: 'negative' };
  const next = rescoreComparison(r, cfg);
  assert.deepEqual(r, before);
  assert.ok(next.models[0].predictions.every((p) => p.predicted === 0));
  assert.deepEqual(
    next.models[0].predictions.map((p) => p.score),
    r.models[0].predictions.map((p) => p.score),
  );
  assert.deepEqual(next.plan, r.plan);
});
test('failed candidates expose no misleading subset metrics while completed models retain the full evaluation cohort', async () => {
  const r = result(
    await execute(
      studioRows(),
      { ...comparisonConfig(), models: ['logistic', 'tree'] },
      { ...options(), treeDepth: 0 },
    ),
  );
  assert.equal(r.partial, true);
  assert.equal(r.comparisonComplete, false);
  assert.equal(r.models[1].status, 'failed');
  assert.deepEqual(r.models[1].predictions, []);
  assert.equal(r.models[1].metrics, undefined);
  assert.equal(r.models[0].predictions.length, r.n);
});
test('comparison package round trips frozen input and definitions; result-only packages remain viewable; CSV neutralizes formula titles', async () => {
  const e = await execute(studioRows(), { ...comparisonConfig(), models: ['logistic', 'tree'] }),
    p = await createAnalysisPackage(e, e.configuration);
  const restored = (await parseHistoryFile(JSON.stringify(p))).package;
  const replay = await runComparison(
    restored.snapshot.rows,
    { ...restored.configuration },
    { ...context(), runId: 'replay-comparison', datasetHash: p.snapshot.hash },
  );
  for (let i = 0; i < 2; i++)
    assert.deepEqual(result(replay).models[i].predictions, result(e).models[i].predictions);
  assert.ok(!JSON.stringify(p).includes('ownerId'));
  assert.ok(comparisonCsv(result(e)).includes("'=式ではない"));
  const noData = await createAnalysisPackage(e, e.configuration, { includeData: false });
  assert.equal((await parseHistoryFile(JSON.stringify(noData))).package.snapshot, undefined);
  assert.equal(
    (await parseHistoryFile(JSON.stringify({ schemaVersion: 1, ...p.configuration }))).kind,
    'definition',
  );
  assert.equal(
    (
      await parseHistoryFile(
        JSON.stringify({ schemaVersion: 1, options: options(), definition: null }),
      )
    ).kind,
    'definition',
  );
});
test('Worker compare messages preserve job identity and reject an invalid common plan before fitting', async () => {
  const messages = [];
  await handleAnalysisMessage(
    {
      schemaVersion: 1,
      type: 'compare',
      jobId: 'worker-compare',
      ownerGeneration: 9,
      payload: {
        rows: studioRows(),
        options: options(),
        comparison: { ...comparisonConfig(), models: ['logistic', 'tree'] },
      },
    },
    (m) => messages.push(m),
  );
  assert.equal(messages.at(-1).type, 'result');
  assert.ok(messages.every((m) => m.jobId === 'worker-compare' && m.ownerGeneration === 9));
  const bad = [];
  await handleAnalysisMessage(
    {
      schemaVersion: 1,
      type: 'compare',
      jobId: 'worker-compare',
      ownerGeneration: 9,
      payload: {
        rows: studioRows(),
        options: options(),
        comparison: { ...comparisonConfig(), models: ['tree'] },
      },
    },
    (m) => bad.push(m),
  );
  assert.equal(bad.at(-1).type, 'error');
});

test('time evaluation packages preserve known registration timestamps and reproduce the same later cohort', async () => {
  const rows = studioRows().map((row, i) => ({
    ...row,
    memberships: row.memberships?.map((m) => ({
      ...m,
      added_at: new Date(Date.UTC(2026, 8, 1 + i)).toISOString(),
    })),
  }));
  const config = { ...comparisonConfig(), models: ['logistic', 'tree'], evaluation: 'time' };
  const e = await execute(rows, config),
    p = await createAnalysisPackage(e, e.configuration),
    r = result(e);
  assert.ok(p.snapshot.rows[0].memberships[0].added_at);
  assert.equal(r.plan.splits.length, 1);
  assert.ok(r.n < r.scope.available);
  const replay = await runComparison(p.snapshot.rows, p.configuration, {
    ...context(),
    runId: 'time-replay',
    datasetHash: p.snapshot.hash,
  });
  assert.deepEqual(result(replay).models[0].predictions, r.models[0].predictions);
  assert.deepEqual(result(replay).plan, r.plan);
});
