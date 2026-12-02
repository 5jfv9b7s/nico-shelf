import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runAnalysis } from '../src/app/analytics/engine.js';
import { runStudioAnalysis } from '../src/app/analytics/runtime/run.js';
import { unwrapStudioResult } from '../src/app/analytics/compat/v027.js';
import { analysisCsv } from '../src/app/analytics/export.js';
import { studioRows } from './fixtures/studio-source.mjs';
const baseline = JSON.parse(
  readFileSync(new URL('./fixtures/v0271-analysis-baseline.json', import.meta.url), 'utf8'),
);
function close(actual, expected, path = '') {
  if (typeof expected === 'number') {
    assert.ok(
      typeof actual === 'number' &&
        Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)),
      path,
    );
    return;
  }
  if (expected === null || typeof expected !== 'object')
    return assert.equal(actual, expected, path);
  assert.deepEqual(Object.keys(actual), Object.keys(expected), path);
  for (const key of Object.keys(expected)) close(actual[key], expected[key], path + '.' + key);
}
for (const reference of baseline.cases)
  test('v0.27.1 baseline: ' + reference.name + ' result and CSV stay compatible', async () => {
    const result = runAnalysis(studioRows(), reference.options);
    close(JSON.parse(JSON.stringify(result)), reference.result);
    assert.equal(analysisCsv(result), reference.csv);
    const envelope = await runStudioAnalysis(studioRows(), reference.options, {
      runId: 'baseline-' + reference.options.method,
      ownerGeneration: 1,
    });
    const wrapped = unwrapStudioResult(envelope);
    close(JSON.parse(JSON.stringify(wrapped)), reference.result);
    assert.equal(analysisCsv(wrapped), reference.csv);
  });
