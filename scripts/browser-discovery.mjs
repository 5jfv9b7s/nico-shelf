import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
export async function checkDiscovery({ page, name, output, report, layout }) {
  // New session for the additional methods: retain the production session budget.
  await page.reload();
  await page.waitForSelector('[data-analysis-method="forest"]');
  await page.locator('[data-studio-action="enable"]').click();
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.library = {
      ...x.state.library,
      entries: x.state.library.entries.map((e, i) => ({
        ...e,
        added_at: i >= 80 ? '2026-11-01T03:00:00Z' : '2015-01-01T03:00:00Z',
      })),
    };
    x.controller.synchronize();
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
    await page
      .locator(
        '[data-studio-action="' +
          (['mca', 'dbscan'].includes(kind) ? 'exploration' : 'discovery') +
          '"]',
      )
      .first()
      .click();
    await page.locator('[data-template="' + kind + '"]').click();
    await page.waitForSelector('.pipeline-workspace');
    if (['rediscover', 'timeline', 'supporters'].includes(kind)) {
      await page.locator('[data-pipeline-param="referenceDate"]').fill('2026-12-12');
      await page.locator('[data-pipeline-param="referenceDate"]').dispatchEvent('change');
    }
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
  await page.locator('[data-studio-action="discovery"]').first().click();
  await layout('discovery:home');
  await page.screenshot({ path: resolve(output, name + '-discovery-home.png'), fullPage: true });
  await template('mca');
  let p = await run();
  assert.ok(p.checkpoint.completed[1].data.values.length);
  await page.locator('[data-explore-mode="category"]').first().click();
  assert.ok((await state()).inspection.ids.length);
  await layout('discovery:mca');
  await page.screenshot({ path: resolve(output, name + '-discovery-mca.png'), fullPage: true });
  const csvDownload = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="csv"]').click();
  const csvPath = resolve(output, name + '-mca.csv');
  await (await csvDownload).saveAs(csvPath);
  assert.match(await readFile(csvPath, 'utf8'), /coordinates/);
  await template('dbscan');
  p = await run();
  assert.ok(
    p.checkpoint.completed[1].data.records.every((r) =>
      ['core', 'border', 'noise'].includes(r.role),
    ),
  );
  await page.locator('[data-explore-mode="noise"]').first().click();
  await layout('discovery:dbscan');
  await page.screenshot({ path: resolve(output, name + '-discovery-dbscan.png'), fullPage: true });
  await template('profile');
  await page.locator('[data-pipeline-param="playlistId"]').selectOption('earlier');
  p = await run();
  assert.equal(p.checkpoint.completed[1].data.ids.length, 60);
  assert.equal(p.checkpoint.completed[1].data.baseline.n, 120);
  await page.locator('[data-explore-mode="category"]').first().click();
  await layout('discovery:profile');
  await page.screenshot({ path: resolve(output, name + '-discovery-profile.png'), fullPage: true });
  await template('rediscover');
  p = await run();
  const r = p.checkpoint.completed[1].data;
  assert.equal(r.counts.unknown, 0);
  assert.equal(r.counts.recent, 40);
  assert.equal(r.counts.older, 80);
  assert.ok(r.records.length);
  assert.ok(r.records.every((v) => v.registeredAt.startsWith('2015')));
  await page.locator('[data-explore-mode="rank"]').first().click();
  await layout('discovery:rediscover');
  await page.screenshot({
    path: resolve(output, name + '-discovery-rediscover.png'),
    fullPage: true,
  });
  await template('timeline');
  await page.locator('[data-pipeline-param="minWindow"]').fill('1');
  await page.locator('[data-pipeline-param="minWindow"]').dispatchEvent('change');
  p = await run();
  assert.ok(p.checkpoint.completed[1].data.windows.some((w) => !w.n));
  await page.locator('[data-explore-mode="window"]:not([disabled])').first().click();
  await layout('discovery:timeline');
  await page.screenshot({
    path: resolve(output, name + '-discovery-timeline.png'),
    fullPage: true,
  });
  await template('supporters');
  p = await run();
  assert.ok(p.checkpoint.completed[1].data.records.every((r) => r.residual > 0));
  await page.locator('[data-explore-mode="rank"]').first().click();
  await layout('discovery:supporters');
  await page.screenshot({
    path: resolve(output, name + '-discovery-supporters.png'),
    fullPage: true,
  });
  const downloading = page.waitForEvent('download');
  await page.locator('[data-pipeline-action="checkpoint"]').first().click();
  const path = resolve(output, name + '-discovery-checkpoint.json');
  await (await downloading).saveAs(path);
  const fingerprints = p.checkpoint.completed.map((a) => a.fingerprint);
  await page.locator('[data-pipeline-import]').setInputFiles(path);
  await idle();
  await page.locator('[data-pipeline-action="run"]').click();
  await idle();
  assert.deepEqual(
    (await state()).checkpoint.completed.map((a) => a.fingerprint),
    fingerprints,
  );
  // Unknown registered times must remain unknown even if display names suggest recency.
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.library = {
      ...x.state.library,
      entries: x.state.library.entries.map(({ added_at, ...e }) => e),
    };
    x.controller.synchronize();
    x.render();
  });
  await template('rediscover');
  p = await run();
  assert.equal(p.checkpoint.completed[1].data.counts.unknown, 120);
  assert.equal(p.checkpoint.completed[1].data.records.length, 0);
  assert.match(p.checkpoint.completed[1].data.reason, /日時/);
  await layout('discovery:unknown-times');
  report.checks.push({
    viewport: name,
    check:
      'MCA, DBSCAN roles and k-distance, ID-based profile, dated rediscovery, empty calendar windows, exploratory support residuals, CSV/checkpoint replay and unknown registration-time handling',
    passed: true,
  });
}
