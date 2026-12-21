import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
export async function checkPipeline({ page, name, output, report, layout }) {
  const state = () => page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.pipeline);
  const idle = () =>
    page.waitForFunction(() => !window.nicoBrowserCheck.state.analyticsStudio.pipeline.busy);
  const run = async (action) => {
    await page
      .locator('[data-pipeline-action="' + action + '"]')
      .first()
      .click();
    await idle();
    const p = await state();
    assert.equal(p.error, '', p.error);
    return p;
  };
  await page.locator('[data-studio-action="pipeline"]').first().click();
  await page.locator('[data-pipeline-action="template"][data-template="pca"]').click();
  assert.equal(await page.locator('.pipeline-node-list > li').count(), 1);
  const graphNodes = await page.locator('.pipeline-boxes a').count();
  assert.equal(graphNodes, 3);
  await page.locator('.pipeline-step-picker [data-node="source"]').click();
  assert.match(await page.locator('#pipeline-inspector').innerText(), /未計算/);
  await page.locator('.pipeline-boxes a[data-node="step-1"]').click();
  assert.equal((await state()).selected, 'step-1');
  await page.locator('[data-workspace-section="pipeline.features"] > summary').click();
  await page.locator('[data-analysis-field="features"][value="duration"]').check();
  assert.equal(
    await page.locator('[data-workspace-section="pipeline.features"]').evaluate((el) => el.open),
    true,
  );
  await page.locator('[data-analysis-field="features"][value="duration"]').uncheck();
  await page.locator('[data-workspace-section="pipeline.features"] > summary').click();
  await layout('pipeline:controls');
  const first = await run('step');
  assert.equal(first.state, 'paused');
  assert.equal(first.checkpoint.completed.length, 1);
  const cpPromise = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="checkpoint"]').first().click();
  const cpPath = resolve(output, name + '-checkpoint.json');
  await (await cpPromise).saveAs(cpPath);
  const saved = JSON.parse(await readFile(cpPath, 'utf8'));
  assert.equal(saved.completed.length, 1);
  assert.ok(!JSON.stringify(saved).includes('ownerId'));
  const second = await run('step');
  assert.equal(second.checkpoint.completed.length, 2);
  assert.deepEqual(second.checkpoint.completed[0], first.checkpoint.completed[0]);
  await page.locator('[data-pipeline-import]').setInputFiles(cpPath);
  await idle();
  assert.equal((await state()).checkpoint.completed.length, 1);
  const complete = await run('run');
  assert.equal(complete.state, 'succeeded');
  assert.equal(complete.checkpoint.completed.length, 3);
  assert.deepEqual(complete.checkpoint.completed[0], first.checkpoint.completed[0]);
  assert.equal(await page.locator('.pipeline-graph[role="img"]').count(), 1);
  await layout('pipeline:results');
  if (['desktop', 'mobile'].includes(name))
    await page.screenshot({ path: resolve(output, name + '-pipeline.png'), fullPage: true });
  const rows = page.locator('[data-workspace-section="pipeline.rows.step-2"]');
  assert.equal(await rows.evaluate((el) => el.open), false);
  await rows.locator('summary').click();
  await layout('pipeline:records');
  await rows.locator('summary').click();
  const csvPromise = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="csv"]').click();
  const csvPath = resolve(output, name + '-pipeline.csv');
  await (await csvPromise).saveAs(csvPath);
  assert.match(await readFile(csvPath, 'utf8'), /sha256:/);
  await page.locator('[data-pipeline-global="seed"]').fill('518');
  await page.locator('[data-pipeline-global="seed"]').press('Tab');
  assert.equal((await state()).stale, true);
  assert.equal(await page.locator('[data-pipeline-action="run"]').isDisabled(), true);
  const fresh = await run('new');
  assert.equal(fresh.state, 'succeeded');
  assert.notEqual(fresh.checkpoint.definitionHash, complete.checkpoint.definitionHash);
  const countBefore = await page.evaluate(
    () => window.nicoBrowserCheck.state.analyticsStudio.history.items.length,
  );
  await page.locator('[data-studio-action="history"]').first().click();
  await page.waitForFunction(
    () =>
      !window.nicoBrowserCheck.state.analyticsStudio.history.loading &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="save-current"]').click();
  await page.waitForFunction(
    (n) =>
      window.nicoBrowserCheck.state.analyticsStudio.history.items.length === n + 1 &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
    countBefore,
  );
  await page.locator('[data-history-action="view"]').first().click();
  await page.waitForFunction(
    () =>
      !!window.nicoBrowserCheck.state.analyticsStudio.history.selected &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  assert.match(await page.locator('.history-result').innerText(), /分析パイプライン/);
  await page.locator('[data-history-action="rerun"]').click();
  await page.waitForFunction(
    () =>
      !window.nicoBrowserCheck.state.analyticsStudio.pipeline.busy &&
      !!window.nicoBrowserCheck.state.analyticsStudio.pipeline.envelope,
  );
  const replay = await state();
  assert.equal(replay.state, 'succeeded');
  assert.deepEqual(
    replay.checkpoint.completed.map((a) => a.fingerprint),
    fresh.checkpoint.completed.map((a) => a.fingerprint),
  );
  const defPromise = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="definition"]').click();
  const defPath = resolve(output, name + '-pipeline-definition.json');
  await (await defPromise).saveAs(defPath);
  await page.locator('[data-pipeline-import]').setInputFiles(defPath);
  await idle();
  assert.equal((await state()).checkpoint, null);
  assert.match((await state()).notice, /定義/);
  await page.locator('[data-studio-action="history"]').first().click();
  await page.waitForFunction(
    () =>
      !window.nicoBrowserCheck.state.analyticsStudio.history.loading &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="save-conditions"]').click();
  await page.waitForFunction(
    () =>
      window.nicoBrowserCheck.state.analyticsStudio.history.definitions.some(
        (d) => d.config.pipeline,
      ) && !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="definition-use"]').first().click();
  await page.waitForSelector('.pipeline-workspace');
  await page.locator('[data-pipeline-action="template"][data-template="validation"]').click();
  const evaluated = await run('new');
  assert.ok(['succeeded', 'partial'].includes(evaluated.state));
  const evalStep = evaluated.checkpoint.completed.find((a) => a.kind === 'evaluate');
  assert.notEqual(evalStep.status, 'failed');
  assert.ok(evalStep.data.result.models[0].foldResults.every((f) => f.preprocessing.pca));
  await layout('pipeline:validation');
  await page.locator('[data-pipeline-action="handoff"]').click();
  assert.equal((await state()).checkpoint, null);
  assert.ok((await state()).inputOverride);
  assert.match((await state()).notice, /固定/);
  await page.evaluate(() => {
    document.querySelector('[data-pipeline-action="run"]').click();
    document.querySelector('[data-pipeline-action="pause"]').click();
  });
  assert.equal((await state()).busy, false);
  assert.equal((await state()).checkpoint, null);
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    document.querySelector('[data-pipeline-action="run"]').click();
    x.state.library = { ...x.state.library };
    x.controller.synchronize();
    x.render();
  });
  assert.equal((await state()).busy, false);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope),
    null,
  );
  report.checks.push({
    viewport: name,
    check:
      'Typed pipeline diagram, single-step inspector/graph selection and optional record table, completed-unit step/pause/resume, checkpoint and definition imports, stale guard, CSV, history/frozen-input replay, fold-local PCA, handoff, cancellation and library replacement',
    passed: true,
  });
}
