import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
export async function checkRecommendations({ page, name, output, report, layout }) {
  await page.reload();
  await page.waitForSelector('[data-analysis-method="forest"]');
  await page.locator('[data-studio-action="enable"]').click();
  await page.locator('[data-studio-action="recommendation"]').first().click();
  await page.locator('[data-rec-import]').waitFor();
  const state = () =>
    page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.recommendation);
  const idle = () =>
    page.waitForFunction(() => !window.nicoBrowserCheck.state.analyticsStudio.recommendation.busy);
  const pool = {
    format: 'nico-shelf-candidates',
    schemaVersion: 1,
    source: '合成候補 / 外部取得なし',
    records: [
      {
        id: 'sm9001',
        title: '<img src=x onerror=alert(1)>',
        status: 'public',
        voices: ['初音ミク'],
        tags: ['特徴A', '画面確認'],
      },
      {
        id: 'sm9002',
        title: '=CSV式の検査',
        status: 'public',
        voices: ['音街ウナ'],
        tags: ['特徴B', '画面確認'],
      },
      { id: 'sm9003', title: 'タグのみ', status: 'public', tags: ['特徴A'] },
      { id: 'sm1', title: '既登録', status: 'public', tags: ['画面確認'] },
      { id: 'sm9004', title: '非公開', status: 'private', tags: ['画面確認'] },
      { id: 'sm9005', title: '不明', status: 'unknown', tags: ['画面確認'] },
      { id: 'sm9006', title: '未取得', status: 'public' },
      ...Array.from({ length: 20 }, (_, i) => ({
        id: 'sm' + (9100 + i),
        title: '候補' + i,
        status: 'public',
        tags: ['画面確認', i % 2 ? '特徴A' : '特徴B'],
      })),
    ],
  };
  const p = resolve(output, name + '-candidate-input.json');
  await writeFile(p, JSON.stringify(pool));
  await layout('recommendation:empty');
  await page.locator('[data-rec-import]').setInputFiles(p);
  await page.waitForFunction(
    () => window.nicoBrowserCheck.state.analyticsStudio.recommendation.pool?.records.length === 27,
  );
  await idle();
  assert.equal((await state()).stored, false);
  await page.locator('[data-rec-action="run"]').click();
  await idle();
  let s = await state();
  assert.equal(s.error, '', s.error);
  assert.ok(s.result.records.length);
  assert.ok(s.result.records.every((r) => !['sm1', 'sm9004', 'sm9005', 'sm9006'].includes(r.id)));
  assert.equal(await page.locator('.recommendation-workspace img').count(), 0);
  assert.equal(await page.locator('[data-rec-results] tbody tr').count(), 10);
  await page.locator('[data-rec-action="resultNext"]').click();
  assert.equal((await state()).resultPage, 1);
  assert.equal(await page.locator('[data-rec-results] tbody tr').count(), 10);
  await layout('recommendation:second-page');
  await page.locator('[data-rec-action="resultPrevious"]').click();
  await layout('recommendation:results');
  await page.screenshot({ path: resolve(output, name + '-recommendation.png'), fullPage: true });
  const download = page.waitForEvent('download');
  await page.locator('[data-rec-action="csv"]').click();
  const csv = resolve(output, name + '-recommendation.csv');
  await (await download).saveAs(csv);
  assert.match(await readFile(csv, 'utf8'), /共通点/);
  await page.locator('[data-rec-feedback="sm9001"]').first().selectOption('dismiss');
  await page.waitForSelector('[data-rec-stale]');
  assert.equal(await page.locator('[data-rec-action="csv"]').isDisabled(), true);
  await page.locator('[data-rec-action="run"]').click();
  await idle();
  assert.ok(!(await state()).result.records.some((r) => r.id === 'sm9001'));
  await page.locator('[data-rec-feedback="sm9002"]').first().selectOption('like');
  await page.locator('[data-rec-config="useLikes"]').check();
  await page.locator('[data-rec-action="run"]').click();
  await idle();
  assert.equal((await state()).result.counts.likedReferences, 1);
  await page.locator('[data-rec-config="diversity"]').fill('0.8');
  await page.locator('[data-rec-config="diversity"]').dispatchEvent('change');
  await page.locator('[data-rec-action="run"]').click();
  await idle();
  assert.equal((await state()).result.config.diversity, 0.8);
  assert.equal(await page.locator('[data-rec-section="records"]').getAttribute('open'), null);
  await page.locator('[data-rec-section="records"] > summary').click();
  await page.locator('[data-rec-action="next"]').click();
  assert.match(await page.locator('[data-rec-list]').innerText(), /2 \/ 2/);
  await page.locator('[data-rec-action="previous"]').click();
  assert.equal(await page.locator('[data-rec-section="records"]').getAttribute('open'), '');
  await page.locator('[data-rec-action="save"]').click();
  await idle();
  assert.equal((await state()).stored, true);
  await page.reload();
  await page.waitForSelector('[data-analysis-method="forest"]');
  await page.locator('[data-studio-action="enable"]').click();
  await page.locator('[data-studio-action="recommendation"]').first().click();
  await page.waitForFunction(
    () => window.nicoBrowserCheck.state.analyticsStudio.recommendation.stored,
  );
  s = await state();
  assert.equal(s.pool.records.length, 27);
  assert.equal(s.feedback.length, 2);
  assert.equal(s.config.diversity, 0.8);
  const exporting = page.waitForEvent('download');
  await page.locator('[data-rec-action="export"]').click();
  const bundle = resolve(output, name + '-candidate-feedback.json');
  await (await exporting).saveAs(bundle);
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.user = { id: 'synthetic-other-user' };
    x.controller.synchronize();
    x.render();
  });
  await page.locator('[data-studio-action="enable"]').click();
  await page.locator('[data-studio-action="recommendation"]').first().click();
  await page.locator('[data-rec-import]').waitFor();
  assert.equal((await state()).pool, null);
  assert.equal((await state()).feedback.length, 0);
  await page.locator('[data-rec-import]').setInputFiles(bundle);
  await page.waitForFunction(
    () => window.nicoBrowserCheck.state.analyticsStudio.recommendation.pool?.records.length === 27,
  );
  await idle();
  assert.equal((await state()).stored, false);
  assert.equal((await state()).feedback.length, 2);
  await page.locator('[data-rec-action="save"]').click();
  await idle();
  await page.locator('[data-rec-action="forget"]').click();
  await idle();
  assert.equal((await state()).stored, false);
  assert.equal((await state()).pool.records.length, 27);
  // Owner A remains; removing B does not remove A's saved record.
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.user = { id: 'synthetic-browser-user' };
    x.controller.synchronize();
    x.render();
  });
  await page.locator('[data-studio-action="enable"]').click();
  await page.locator('[data-studio-action="recommendation"]').first().click();
  await page.waitForFunction(
    () => window.nicoBrowserCheck.state.analyticsStudio.recommendation.stored,
  );
  await page.locator('[data-rec-action="forget"]').click();
  await idle();
  await page.locator('[data-rec-action="run"]').click();
  await idle();
  await page.evaluate(() => {
    const x = window.nicoBrowserCheck;
    x.state.library = { ...x.state.library };
    x.controller.synchronize();
    x.render();
  });
  assert.equal((await state()).stale, true);
  await page.locator('[data-rec-config="limit"]').fill('0');
  await page.locator('[data-rec-config="limit"]').dispatchEvent('change');
  await page.locator('[data-rec-action="run"]').click();
  assert.match(await page.locator('[role="alert"]').innerText(), /条件/);
  await page.locator('[data-rec-config="limit"]').fill('20');
  await page.locator('[data-rec-config="limit"]').dispatchEvent('change');
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        const observer = new MutationObserver(() => {
          const cancel = document.querySelector('[data-rec-action="cancel"]');
          if (cancel) {
            observer.disconnect();
            cancel.click();
            resolve();
          }
        });
        observer.observe(document.querySelector('#app'), { childList: true, subtree: true });
        document.querySelector('[data-rec-action="run"]').click();
      }),
  );
  await idle();
  await layout('recommendation:record-and-storage');
  const inputDetails = page.locator('[data-rec-section="input"]');
  await inputDetails.locator('summary').focus();
  await page.keyboard.press('Enter');
  await page.locator('[data-rec-text]').fill('draft text retained after configuration redraw');
  await page.locator('[data-rec-config="limit"]').fill('19');
  await page.locator('[data-rec-config="limit"]').dispatchEvent('change');
  assert.equal(await inputDetails.getAttribute('open'), '');
  assert.equal(
    await page.locator('[data-rec-text]').inputValue(),
    'draft text retained after configuration redraw',
  );
  await page.locator('[data-rec-section="records"] > summary').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-rec-section="records"]').getAttribute('open'), '');
  await layout('recommendation:expanded');
  await page.locator('[data-rec-action="clear"]').click();
  assert.equal((await state()).draftText, '');
  assert.equal((await state()).pool, null);
  report.checks.push({
    viewport: name,
    check:
      'Unregistered candidate imports, explanations/MMR, explicit feedback, JSON/CSV, IndexedDB reload/deletion and two-owner isolation, stale input, invalid condition, cancellation, 10-row result pagination, preserved draft/disclosures and keyboard operation',
    passed: true,
  });
}
