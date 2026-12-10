import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
export async function checkExploration({ page, name, output, report, layout }) {
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    Object.assign(x.state.analysis, {
      playlist: '',
      playlists: [],
      voice: '',
      features: ['views', 'comments', 'mylists'],
      logCounts: true,
    });
    x.state.analyticsStudio.dataset = null;
    x.render();
  });
  const state = () => page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.pipeline);
  const idle = () =>
    page.waitForFunction(() => !window.nicoBrowserCheck.state.analyticsStudio.pipeline.busy);
  async function template(kind) {
    await page.locator('[data-studio-action="exploration"]').first().click();
    await page.locator('[data-template="' + kind + '"]').click();
    await page.waitForSelector('.pipeline-workspace');
    assert.equal((await state()).checkpoint, null);
    assert.equal((await state()).definition.nodes[1].kind, kind);
  }
  async function run() {
    await page.locator('[data-pipeline-action="new"]').click();
    await idle();
    const p = await state();
    assert.equal(p.error, '', p.error);
    assert.equal(
      p.state,
      'succeeded',
      JSON.stringify(p.checkpoint?.completed.map((a) => [a.kind, a.error])),
    );
    return p;
  }
  await page.locator('[data-studio-action="exploration"]').first().click();
  await layout('exploration:home');
  await page.screenshot({ path: resolve(output, name + '-exploration-home.png'), fullPage: true });
  await template('ca');
  await page.locator('[data-pipeline-param="columnField"]').selectOption('tag');
  await run();
  assert.ok(await page.locator('.exploration-output svg[role="img"]').count());
  await page.locator('[data-explore-mode="cell"]:not([disabled])').first().click();
  assert.ok((await state()).inspection.ids.length);
  assert.ok(!(await page.locator('.exploration-selection').innerHTML()).includes('<script>'));
  await layout('exploration:ca');
  await page.screenshot({ path: resolve(output, name + '-exploration-ca.png'), fullPage: true });
  const downloading = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="csv"]').click();
  const path = resolve(output, name + '-exploration-ca.csv');
  await (await downloading).saveAs(path);
  const csv = await readFile(path, 'utf8');
  assert.ok(csv.includes('coordinates'));
  assert.ok(csv.includes('weight'));
  assert.ok(csv.includes('count'));
  await template('network');
  let p = await run();
  assert.ok(p.checkpoint.completed[1].data.edges.length);
  await page.locator('[data-explore-mode="edge"]').first().click();
  const selected = (await state()).inspection.ids;
  await page.locator('[data-pipeline-action="extract"]').click();
  assert.equal((await state()).definition.nodes.at(-1).kind, 'extract');
  p = await run();
  assert.deepEqual(p.checkpoint.completed.at(-1).data.ids, selected);
  await page.locator('[data-pipeline-action="select"][data-node="step-1"]').click();
  await layout('exploration:network');
  await page.screenshot({
    path: resolve(output, name + '-exploration-network.png'),
    fullPage: true,
  });
  await template('neighbors');
  await page.locator('[data-pipeline-param="queryId"]').fill('sm2');
  await page.locator('[data-pipeline-param="queryId"]').dispatchEvent('change');
  p = await run();
  const near = p.checkpoint.completed[1].data;
  assert.equal(near.queryId, 'sm2');
  assert.ok(near.records.length);
  assert.ok(near.records.every((r) => r.id !== 'sm2'));
  await page.locator('[data-explore-mode="rank"]').first().click();
  assert.ok((await state()).inspection.ids.length);
  await layout('exploration:neighbors');
  await page.screenshot({
    path: resolve(output, name + '-exploration-neighbors.png'),
    fullPage: true,
  });
  await template('outliers');
  p = await run();
  assert.ok(p.checkpoint.completed[1].data.records.length);
  await page.locator('[data-pipeline-param="threshold"]').fill('0.55');
  await page.locator('[data-pipeline-param="threshold"]').dispatchEvent('change');
  assert.equal((await state()).stale, true);
  p = await run();
  assert.equal(p.checkpoint.completed[1].data.threshold, 0.55);
  await page.locator('[data-explore-mode="flagged"]').first().click();
  await layout('exploration:outliers');
  await page.screenshot({
    path: resolve(output, name + '-exploration-outliers.png'),
    fullPage: true,
  });
  const checkpoint = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="checkpoint"]').first().click();
  const cpPath = resolve(output, name + '-exploration-checkpoint.json');
  await (await checkpoint).saveAs(cpPath);
  const fingerprints = p.checkpoint.completed.map((a) => a.fingerprint);
  await page.locator('[data-pipeline-import]').setInputFiles(cpPath);
  await idle();
  await page.locator('[data-pipeline-action="run"]').click();
  await idle();
  assert.deepEqual(
    (await state()).checkpoint.completed.map((a) => a.fingerprint),
    fingerprints,
  );
  report.checks.push({
    viewport: name,
    check:
      'Four exploratory methods, CA chart/cell drill-down and CSV, network edge extraction, metadata neighbor query, outlier threshold/stale guard and checkpoint replay',
    passed: true,
  });
}
