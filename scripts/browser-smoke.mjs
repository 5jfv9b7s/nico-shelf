import { checkRecommendations } from './browser-recommendations.mjs';
import { checkDiscovery } from './browser-discovery.mjs';
import { checkExploration } from './browser-exploration.mjs';
import { checkPipeline } from './browser-pipeline.mjs';
import { checkComparison } from './browser-comparison.mjs';
import { checkHistory, checkHistoryTransactions } from './browser-history.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { build, preview } from 'vite';
import { resolve } from 'node:path';

const { chromium } = await import(process.env.NICO_PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.NICO_BROWSER_OUTPUT || '_browser-checks');
await mkdir(output, { recursive: true });
const temporary = await mkdtemp(resolve(tmpdir(), 'nico-browser-'));
const buildDirectory = resolve(temporary, 'dist');
let server;
const base = 'http://127.0.0.1:4173';
let browser;
const report = {
  kind: 'synthetic data; no authentication or production services',
  checks: [],
  issues: [],
};
try {
  await build({
    configFile: false,
    logLevel: 'error',
    build: {
      outDir: buildDirectory,
      emptyOutDir: true,
      rollupOptions: { input: resolve('tests/browser/analytics.html') },
    },
  });
  server = await preview({
    configFile: false,
    logLevel: 'error',
    build: { outDir: buildDirectory },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  });
  assert.equal((await fetch(base + '/tests/browser/analytics.html')).status, 200);
  browser = await chromium.launch({
    headless: true,
    channel: process.env.NICO_BROWSER_CHANNEL || undefined,
    executablePath: process.env.NICO_BROWSER_EXECUTABLE || undefined,
  });
  report.browserVersion = browser.version();
  for (const [name, width, height] of [
    ['desktop', 1440, 1000],
    ['tablet', 768, 1024],
    ['mobile', 390, 844],
    ['small-mobile', 320, 740],
  ]) {
    const context = await browser.newContext({
      viewport: { width, height },
      acceptDownloads: true,
      reducedMotion: 'reduce',
    });
    // Never contact real authentication, analytics, or data services.
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    let releaseController,
      controllerRequested = false;
    const controllerGate = new Promise((resolve) => {
      releaseController = resolve;
    });
    await page.route('**/analysis-controller-*.js', async (route) => {
      controllerRequested = true;
      await controllerGate;
      await route.continue();
    });
    await page.goto(base + '/tests/browser/analytics.html?cold=1');
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analysisControllerLoadState),
      'idle',
    );
    assert.equal(controllerRequested, false);
    await layout('lazy:dashboard');
    if (!(await page.locator('[data-view="analysis"]:visible').count()))
      await page.locator('[data-view="scatter"]:visible').first().click();
    await page.locator('[data-view="analysis"]:visible').first().click();
    await page.waitForFunction(
      () => window.nicoBrowserCheck.state.analysisControllerLoadState === 'loading',
    );
    assert.equal(await page.locator('[data-analysis-method]').count(), 0);
    releaseController();
    await page.waitForSelector('[data-analysis-method="forest"]');
    assert.equal(controllerRequested, true);
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analysisControllerLoadState),
      'ready',
    );
    report.checks.push({
      viewport: name,
      check:
        'Cold dashboard avoids analysis controller; pending module gates controls until handlers exist',
      passed: true,
    });
    await page.unroute('**/analysis-controller-*.js');
    await page.goto(base + '/tests/browser/analytics.html');
    await page.waitForSelector('[data-analysis-method="forest"]');
    async function layout(label) {
      const data = await page.evaluate(() => {
        const root = document.documentElement,
          width = innerWidth;
        const bad = [
          ...document.querySelectorAll(
            '.analysis-controls select, .analysis-controls .control-label > input, .analysis-help > summary, #analysis-run, .dataset-grid select, .dataset-grid input:not([type="checkbox"]), .dataset-workspace button, .history-workspace button, .history-preferences select, .comparison-workspace button, .comparison-grid input, .comparison-grid select, .pipeline-workspace button, .pipeline-controls input, .pipeline-controls select, .exploration-home button, .studio-goal, .studio-method-list .btn, .studio-toolbar .btn, .recommendation-workspace button, .recommendation-grid input, .recommendation-grid select, .recommendation-workspace summary, .recommendation-workspace input[type="file"]',
          ),
        ]
          .filter(
            (node) =>
              node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden',
          )
          .map((node) => {
            const box = node.getBoundingClientRect();
            return {
              tag: node.tagName,
              field: node.dataset.analysisField || node.id || 'summary',
              left: box.left,
              right: box.right,
              height: box.height,
              localTable: !!node.closest(
                '.exploration-output .analysis-table-scroll, .recommendation-workspace .analysis-table-scroll',
              ),
            };
          })
          .filter((b) => (!b.localTable && (b.left < -1 || b.right > width + 1)) || b.height < 43);
        return { width, scrollWidth: root.scrollWidth, bad };
      });
      report.checks.push({ viewport: name, check: label, ...data });
      if (data.scrollWidth > width + 1)
        report.issues.push(name + ' ' + label + ': page overflows: ' + JSON.stringify(data));
      if (data.bad.length)
        report.issues.push(
          name + ' ' + label + ': clipped or small controls: ' + JSON.stringify(data.bad),
        );
    }
    const methods = await page
      .locator('[data-analysis-method]')
      .evaluateAll((buttons) => buttons.map((b) => b.dataset.analysisMethod));
    assert.equal(methods.length, 11);
    for (const method of methods) {
      await page.locator('[data-analysis-method="' + method + '"]').click();
      await layout('controls:' + method);
    }
    await page.locator('[data-analysis-method="rules"]').click();
    await page.locator('[data-analysis-field="ruleMode"]').selectOption('apriori');
    const disclosure = page.locator('#analysis-rule-bins > summary');
    await disclosure.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#analysis-rule-bins').getAttribute('open'), '');
    await layout('rules:bins-open');
    await page.locator('[data-analysis-field="ruleViewBins"]').fill('5000,15000');
    await page.keyboard.press('Tab');
    assert.equal(
      await page.locator('[data-analysis-field="ruleViewBins"]').inputValue(),
      '5000,15000',
    );
    const bins = await page.evaluate(() => ({
      text: document.querySelector('.analysis-bin-preview')?.innerText,
      raw: document.querySelector('.analysis-bin-preview')?.textContent,
      value: window.nicoBrowserCheck.state.analysis.ruleViewBins,
      open: document.querySelector('#analysis-rule-bins')?.open,
      savedOpen: window.nicoBrowserCheck.state.analysis.ruleBinsOpen,
      trace: window.nicoBrowserCheck.trace.slice(-30),
    }));
    assert.ok(bins.text?.includes('5,000'), JSON.stringify(bins));
    await disclosure.focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#analysis-rule-bins').getAttribute('open'), null);
    report.checks.push({
      viewport: name,
      check: 'rule disclosure supports keyboard and editable bins',
      passed: true,
    });
    if (['desktop', 'mobile'].includes(name))
      await page.screenshot({ path: resolve(output, name + '-rules.png'), fullPage: true });

    for (const method of ['forest', 'tree', 'svm', 'logistic', 'pca', 'factor', 'clusters']) {
      await page.locator('[data-analysis-method="' + method + '"]').click();
      if (method === 'clusters')
        await page.locator('[data-analysis-field="clusterMethod"]').selectOption('gmm');
      await page.locator('#analysis-run').click();
      await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy, null, {
        timeout: 30000,
      });
      const error = await page.evaluate(() => window.nicoBrowserCheck.state.analysis.error);
      assert.equal(error, '', name + ':' + method + ':' + error);
      const snapshot = await page.evaluate(() => ({
        n: window.nicoBrowserCheck.state.analysis.result?.n,
        trace: window.nicoBrowserCheck.trace,
      }));
      assert.equal(snapshot.n, 120, name + ':' + method + ':' + JSON.stringify(snapshot));
      await layout('results:' + method);
      assert.equal(await page.locator('.analysis-warning[role="alert"]').count(), 0);
      if (method === 'forest') {
        assert.equal(await page.locator('.analysis-forest-steps .analysis-group').count(), 0);
        assert.equal(
          await page
            .locator('.analysis-forest-steps')
            .evaluate((node) => getComputedStyle(node).listStyleType),
          'none',
        );
        assert.equal(
          await page
            .locator('.analysis-forest-steps li')
            .first()
            .evaluate((node) => getComputedStyle(node).cursor),
          'auto',
        );
        if (['desktop', 'mobile'].includes(name))
          await page.screenshot({ path: resolve(output, name + '-forest.png'), fullPage: true });
        const downloadPromise = page.waitForEvent('download');
        await page.locator('#analysis-export').click();
        const download = await downloadPromise;
        await download.saveAs(resolve(output, name + '-forest.csv'));
        const csv = await readFile(resolve(output, name + '-forest.csv'), 'utf8');
        assert.ok(csv.includes('Permutation importance') && csv.includes('sm120'));
        const group = page.locator('[data-analysis-group="0"]');
        await group.click();
        await page.locator('#analysis-selection').waitFor({ state: 'visible' });
        assert.equal(
          await page.locator('[data-analysis-group="0"]').getAttribute('aria-pressed'),
          'true',
        );
        await page.locator('[data-analysis-field="forestDepth"]').fill('');
        await page.keyboard.press('Tab');
        await page.locator('#analysis-run').click();
        await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy);
        assert.match(await page.locator('[role="alert"]').innerText(), /最大深さ/);
        await page.locator('[data-analysis-field="forestDepth"]').fill('5');
        await page.keyboard.press('Tab');
      }
      if (method === 'tree') {
        assert.ok((await page.locator('.decision-node').count()) > 0);
        const toggle = page.locator('[data-analysis-tree-toggle]').first();
        if (await toggle.count()) {
          await toggle.click();
          report.checks.push({ viewport: name, check: 'tree branch toggle works', passed: true });
        }
        if (['desktop', 'mobile'].includes(name))
          await page.screenshot({ path: resolve(output, name + '-tree.png'), fullPage: true });
      }
    }
    await page.evaluate(() => {
      window.nicoBrowserCheck.state.view = 'dashboard';
      window.nicoBrowserCheck.render();
    });
    const heads = await page.locator('.voice-matrix thead th').allTextContents();
    assert.ok(heads[1].startsWith('任意のリスト10') && heads[2].startsWith('任意のリスト2'));
    await page.evaluate(() => {
      window.nicoBrowserCheck.state.view = 'analysis';
      window.nicoBrowserCheck.render();
    });
    await page.locator('[data-studio-action="enable"]').click();
    await page.locator('.studio-home').waitFor();
    assert.match(await page.locator('.studio-summary').innerText(), /120/);
    await layout('studio:home');
    if (['desktop', 'mobile'].includes(name))
      await page.screenshot({ path: resolve(output, name + '-studio-home.png'), fullPage: true });
    await page.locator('[data-studio-preset="forest"]').click();
    await page.locator('#analysis-run').click();
    await page.waitForFunction(
      () => window.nicoBrowserCheck.state.analyticsStudio.envelope?.status === 'succeeded',
    );
    const studio = await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.envelope,
    );
    assert.equal(studio.methodId, 'classification.forest');
    assert.equal(studio.counts.used, 120);
    assert.match(studio.datasetHash, /^sha256:[a-f0-9]{64}$/);
    await layout('studio:results');
    if (['desktop', 'mobile'].includes(name))
      await page.screenshot({
        path: resolve(output, name + '-studio-results.png'),
        fullPage: true,
      });
    await page.evaluate(() => {
      document.querySelector('#analysis-run').click();
      document.querySelector('#analysis-cancel').click();
    });
    assert.equal(await page.evaluate(() => window.nicoBrowserCheck.state.analysis.busy), false);
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.job.state),
      'cancelled',
    );
    await page.locator('[data-studio-action="dataset"]').click();
    await page.locator('.dataset-workspace').waitFor();
    await page.locator('[data-dataset-field="scope.viewsMin"]').fill('1000');
    await page.keyboard.press('Tab');
    await page.locator('[data-dataset-field="preprocessing.scale"]').selectOption('standard');
    await page.locator('#dataset-preview').click();
    await page.waitForFunction(() => !!window.nicoBrowserCheck.state.analyticsStudio.preview);
    const preview = await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.preview,
    );
    assert.ok(preview.counts.scoped > 0 && preview.counts.scoped < 120);
    assert.ok(preview.columns.every((c) => c.invalid === 0));
    await layout('dataset:preview');
    const tableViewport = page.locator('.dataset-table-wrap').first();
    assert.equal(await tableViewport.getAttribute('tabindex'), '0');
    if (await tableViewport.evaluate((el) => el.scrollWidth > el.clientWidth + 1)) {
      await tableViewport.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForFunction(
        () => document.querySelector('.dataset-table-wrap').scrollLeft > 0,
      );
      await tableViewport.evaluate((el) => (el.scrollLeft = 0));
    }
    report.checks.push({
      viewport: name,
      check: 'Dataset tables explain overflow and support keyboard horizontal scrolling',
      passed: true,
    });
    if (['desktop', 'mobile'].includes(name))
      await page.screenshot({
        path: resolve(output, name + '-dataset-preview.png'),
        fullPage: true,
      });
    const firstId = await page
      .locator('.dataset-table')
      .last()
      .locator('tbody th')
      .first()
      .innerText();
    await page.locator('[data-dataset-page="1"]').click();
    assert.notEqual(
      await page.locator('.dataset-table').last().locator('tbody th').first().innerText(),
      firstId,
    );
    for (const [kind, extension] of [
      ['arff', 'arff'],
      ['map', 'json'],
      ['definition', 'json'],
      ['json', 'json'],
      ['csv', 'csv'],
    ]) {
      const downloadPromise = page.waitForEvent('download');
      await page.locator('[data-dataset-export="' + kind + '"]').click();
      const download = await downloadPromise;
      const path = resolve(output, name + '-dataset-' + kind + '.' + extension);
      await download.saveAs(path);
      const content = await readFile(path, 'utf8');
      if (kind === 'arff') {
        assert.ok(content.includes('@ATTRIBUTE n001 NUMERIC'));
        assert.ok(content.includes('@ATTRIBUTE class_target {0,1}'));
        const data = content.split('@DATA\n')[1].trim().split('\n');
        assert.equal(data.length, preview.counts.scoped);
        assert.ok(
          data.every((line) => line.split(',').every((v) => v === '?' || Number(v) >= 0)),
          'classification ARFF must export raw nonnegative numeric features',
        );
      }
      if (kind === 'map')
        assert.ok(
          JSON.parse(content).attributes.every(
            (a) => a.category !== 'playlist' && a.key !== 'membershipCount',
          ),
        );
      if (kind === 'definition') assert.equal(JSON.parse(content).records, undefined);
      if (kind === 'json') assert.equal(JSON.parse(content).trainingParametersIncluded, false);
    }
    await page.locator('[data-dataset-field="scope.viewsMin"]').fill('-1');
    await page.keyboard.press('Tab');
    await page.locator('#dataset-preview').click();
    await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy);
    assert.match(await page.locator('[role="alert"]').innerText(), /最低/);
    await page.locator('[data-dataset-field="scope.viewsMin"]').fill('1000');
    await page.keyboard.press('Tab');
    await page.locator('#dataset-preview').click();
    await page.waitForFunction(() => !!window.nicoBrowserCheck.state.analyticsStudio.preview);
    const hash = await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.preview.hash,
    );
    await page.locator('[data-studio-action="analysis"]').click();
    await page.locator('#analysis-run').click();
    await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy);
    const executed = await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.envelope,
    );
    assert.ok(executed, 'dataset analysis returned no envelope');
    assert.equal(executed.datasetHash, hash);
    assert.equal(executed.counts.used, preview.counts.scoped);
    assert.equal(executed.effectiveParams.datasetPreprocess.scale, 'standard');
    await layout('dataset:analysis');
    await page.locator('[data-studio-action="dataset"]').first().click();
    assert.match(await page.locator('.dataset-workspace').innerText(), /直前の実行で使ったID/);
    const auditPromise = page.waitForEvent('download');
    await page.locator('[data-dataset-export="audit"]').click();
    await (await auditPromise).saveAs(resolve(output, name + '-dataset-audit.csv'));
    await page.evaluate(() => {
      document.querySelector('#dataset-preview').click();
      document.querySelector('#analysis-cancel').click();
    });
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.preview),
      null,
    );
    report.checks.push({
      viewport: name,
      check:
        'Dataset filters, training-only preprocessing, preview/real input hash, pagination, five exports, input error, audit and cancellation',
      passed: true,
    });
    await checkHistory({ page, name, output, report, layout });
    if (name === 'desktop') await checkHistoryTransactions(page, report);
    await checkComparison({ page, name, output, report, layout });
    await checkPipeline({ page, name, output, report, layout });
    await checkExploration({ page, name, output, report, layout });
    await checkDiscovery({ page, name, output, report, layout });
    await checkRecommendations({ page, name, output, report, layout });
    await page.locator('[data-studio-action="disable"]').click();
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.enabled),
      false,
    );
    await page.locator('[data-studio-action="enable"]').click();
    await page.evaluate(() => {
      const check = window.nicoBrowserCheck;
      check.state.user = { id: 'another-test-user' };
      check.controller.synchronize();
      check.render();
    });
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope),
      null,
    );
    assert.equal(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.enabled),
      false,
    );
    report.checks.push({
      viewport: name,
      check: 'Studio versioned result, cancel, fallback and account isolation',
      passed: true,
    });
    assert.deepEqual(errors, [], name + ' browser runtime errors');
    report.checks.push({
      viewport: name,
      check: 'CSV, selection, invalid number, dashboard ordering and runtime errors',
      passed: true,
    });
    await context.close();
  }
  assert.deepEqual(report.issues, [], 'Layout checks failed');
  report.passed = true;
} catch (error) {
  report.passed = false;
  for (const context of browser?.contexts() || [])
    for (const page of context.pages())
      await page
        .screenshot({ path: resolve(output, 'failed.png'), fullPage: true })
        .catch(() => {});
  report.issues.push(error.stack || String(error));
  throw error;
} finally {
  await writeFile(resolve(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  if (server) await new Promise((done) => server.httpServer.close(done));
  await rm(temporary, { recursive: true, force: true });
  console.log('NICO_BROWSER_CHECK=' + JSON.stringify(report));
}
