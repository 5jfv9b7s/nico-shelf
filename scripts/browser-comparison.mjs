import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
export async function checkComparison({ page, name, output, report, layout }) {
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.analyticsStudio.dataset = null;
    Object.assign(x.state.analysis, {
      features: ['views', 'comments', 'mylists'],
      treePlaylist: 'later',
      logCounts: true,
      treeCategories: ['tag'],
      forestTrees: 10,
      forestImportance: false,
    });
    x.render();
  });
  await page.locator('[data-studio-action="comparison"]').first().click();
  await layout('comparison:controls');
  const run = async () => {
    await page.locator('[data-comparison-action="run"]').click();
    await page.waitForFunction(
      () => !window.nicoBrowserCheck.state.analyticsStudio.comparison.busy,
    );
    const err = await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.comparison.error,
    );
    assert.equal(err, '');
    return page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.comparison.result);
  };
  const result = await run();
  assert.equal(result.models.length, 5);
  assert.equal(result.n, 120);
  assert.ok(
    result.models.every((m) => m.predictions.length === result.n && m.status === 'succeeded'),
  );
  assert.equal(await page.locator('.comparison-charts svg[role="img"]').count(), 2);
  await layout('comparison:results');
  if (['desktop', 'mobile'].includes(name))
    await page.screenshot({ path: resolve(output, name + '-comparison.png'), fullPage: true });
  const before = await page.evaluate(() => ({
    runId: window.nicoBrowserCheck.state.analyticsStudio.envelope.runId,
    workers: window.nicoBrowserCheck.workerStarts.length,
  }));
  assert.equal(
    await page.locator('[data-workspace-section="comparison.metrics"]').evaluate((el) => el.open),
    false,
  );
  const curves = page.locator('[data-workspace-section="comparison.curves"]');
  await curves.locator('summary').click();
  await layout('comparison:curves');
  await curves.locator('summary').click();
  await page.locator('.comparison-result summary').filter({ hasText: '判定の閾値' }).click();
  await page.locator('[data-comparison-threshold="logistic"]').fill('1');
  await page.locator('[data-comparison-threshold="logistic"]').press('Tab');
  await page.waitForFunction(
    () =>
      window.nicoBrowserCheck.state.analyticsStudio.comparison.result.thresholdAdjusted === true,
  );
  const rescored = await page.evaluate(() => ({
    result: window.nicoBrowserCheck.state.analyticsStudio.comparison.result,
    runId: window.nicoBrowserCheck.state.analyticsStudio.envelope.runId,
    workers: window.nicoBrowserCheck.workerStarts.length,
  }));
  assert.equal(rescored.workers, before.workers);
  assert.notEqual(rescored.runId, before.runId);
  assert.deepEqual(
    rescored.result.models[0].predictions.map((p) => p.score),
    result.models[0].predictions.map((p) => p.score),
  );
  assert.equal(
    await page
      .locator('[data-workspace-section="comparison.thresholds"]')
      .evaluate((el) => el.open),
    true,
  );
  await page.locator('[data-comparison-threshold="logistic"]').fill('');
  await page.locator('[data-comparison-threshold="logistic"]').press('Tab');
  assert.ok(await page.locator('.comparison-workspace [role="alert"]').count());
  const invalidRun = await page.evaluate(
    () => window.nicoBrowserCheck.state.analyticsStudio.envelope.runId,
  );
  await page.locator('[data-comparison-threshold="logistic"]').fill('1');
  await page.locator('[data-comparison-threshold="logistic"]').press('Tab');
  assert.equal(await page.locator('.comparison-workspace [role="alert"]').count(), 0);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope.runId),
    invalidRun,
  );
  await page.locator('[data-workspace-section="comparison.predictions"] > summary').click();
  await page.locator('[data-comparison-field="filter"]').selectOption('disagree');
  assert.equal(
    await page
      .locator('[data-workspace-section="comparison.predictions"]')
      .evaluate((el) => el.open),
    true,
  );
  await page.locator('[data-comparison-field="filter"]').selectOption('common-error');
  await layout('comparison:predictions');
  const csvPromise = page.waitForEvent('download');
  await page.locator('[data-comparison-action="csv"]').click();
  const csvPath = resolve(output, name + '-comparison.csv');
  await (await csvPromise).saveAs(csvPath);
  assert.match(await readFile(csvPath, 'utf8'), /roc_auc/);
  const pkgPromise = page.waitForEvent('download');
  await page.locator('[data-history-action="export-current"]').click();
  const jsonPath = resolve(output, name + '-comparison.json');
  await (await pkgPromise).saveAs(jsonPath);
  const pkg = JSON.parse(await readFile(jsonPath, 'utf8'));
  assert.equal(pkg.envelope.methodId, 'comparison.classifiers');
  assert.ok(pkg.snapshot);
  assert.ok(!JSON.stringify(pkg).includes('ownerId'));
  // Reuse the same optional account-scoped history store, including frozen-input replay.
  await page.locator('[data-studio-action="history"]').first().click();
  await page.waitForFunction(
    () =>
      !window.nicoBrowserCheck.state.analyticsStudio.history.loading &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="enable"]').click();
  await page.waitForFunction(
    () =>
      window.nicoBrowserCheck.state.analyticsStudio.history.prefs.enabled &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="save-current"]').click();
  await page.waitForFunction(
    () =>
      window.nicoBrowserCheck.state.analyticsStudio.history.items.length === 1 &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  await page.locator('[data-history-action="view"]').click();
  await page.waitForFunction(
    () =>
      !!window.nicoBrowserCheck.state.analyticsStudio.history.selected &&
      !window.nicoBrowserCheck.state.analyticsStudio.history.busy,
  );
  assert.match(await page.locator('.history-result').innerText(), /モデル比較/);
  await page.locator('[data-history-action="rerun"]').click();
  await page.waitForFunction(
    () =>
      !window.nicoBrowserCheck.state.analyticsStudio.comparison.busy &&
      !!window.nicoBrowserCheck.state.analyticsStudio.comparison.result,
  );
  const replay = await page.evaluate(
    () => window.nicoBrowserCheck.state.analyticsStudio.comparison.result,
  );
  assert.equal(replay.plan.evaluationIds.length, result.n);
  assert.deepEqual(replay.models[0].predictions, rescored.result.models[0].predictions);
  await page.locator('[data-comparison-field="evaluation"]').selectOption('holdout');
  const held = await run();
  assert.ok(held.n < result.n && held.n > 0);
  // Unknown times fail clearly; no current metadata is guessed to be a registration date.
  await page.locator('[data-comparison-field="evaluation"]').selectOption('time');
  await page.locator('[data-comparison-action="run"]').click();
  await page.waitForFunction(() => !window.nicoBrowserCheck.state.analyticsStudio.comparison.busy);
  assert.match(await page.locator('.comparison-settings [role="alert"]').innerText(), /登録日時/);
  await page.locator('[data-comparison-field="evaluation"]').selectOption('cv');
  await page.evaluate(() => {
    document.querySelector('[data-comparison-action="run"]').click();
    document.querySelector('[data-comparison-action="cancel"]').click();
  });
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.comparison.result),
    null,
  );
  await layout('comparison:cancelled');
  // A library replacement cancels an in-flight comparison and discards its result.
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    document.querySelector('[data-comparison-action="run"]').click();
    x.state.library = { ...x.state.library };
    x.controller.synchronize();
    x.render();
  });
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.comparison.result),
    null,
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope),
    null,
  );
  report.checks.push({
    viewport: name,
    check:
      'Shared five-model evaluation, accessible ROC/PR, threshold-only rescoring without worker, recoverable invalid threshold input, prediction filters, CSV/JSON, account-bound history/replay, holdout, missing time, cancellation and library replacement',
    passed: true,
  });
}
