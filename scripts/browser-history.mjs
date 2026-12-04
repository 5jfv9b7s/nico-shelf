import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
export async function checkHistory({ page, name, output, report, layout }) {
  const idle = () =>
    page.waitForFunction(
      () =>
        !window.nicoBrowserCheck.state.analyticsStudio.history.busy &&
        !window.nicoBrowserCheck.state.analyticsStudio.history.loading,
    );
  const click = async (action) => {
    await page
      .locator('[data-history-action="' + action + '"]')
      .first()
      .click();
    await idle();
  };
  const open = async () => {
    await page.locator('[data-studio-action="history"]').first().click();
    await page.locator('.history-workspace').waitFor();
    await idle();
  };
  const run = async () => {
    await page.locator('#analysis-run').click();
    await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy);
    await idle();
    assert.ok(
      await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope),
      'analysis failed',
    );
  };
  const switchUser = async (owner, empty = false) => {
    await page.evaluate(
      ({ owner, empty }) => {
        const c = window.nicoBrowserCheck;
        if (!window.historyALibrary) window.historyALibrary = c.state.library;
        c.state.user = { id: owner };
        c.state.library = empty
          ? { videos: [], entries: [], playlists: [], meta: [] }
          : window.historyALibrary;
        c.controller.synchronize();
        c.render();
      },
      { owner, empty },
    );
    await page.locator('[data-studio-action="enable"]').click();
    await open();
  };
  await page.locator('[data-studio-action="analysis"]').first().click();
  await run();
  await open();
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.prefs.enabled),
    false,
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    0,
  );
  await click('enable');
  await click('save-conditions');
  await click('save-current');
  const saved = await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history);
  assert.equal(saved.items.length, 1);
  assert.equal(saved.usage.snapshots, 1);
  assert.equal(saved.definitions.length, 1);
  await click('view');
  assert.match(
    await page.locator('.history-result').innerText(),
    /再計算も、最新ライブラリとの結合もしていません/,
  );
  const original = await page.evaluate(
    () => window.nicoBrowserCheck.state.analyticsStudio.history.selected.package,
  );
  assert.ok(original.snapshot);
  assert.ok(!JSON.stringify(original).includes('ownerId'));
  await layout('history:saved-result');
  if (['desktop', 'mobile'].includes(name))
    await page.screenshot({ path: resolve(output, name + '-history.png'), fullPage: true });
  await page.reload();
  await page.waitForSelector('[data-studio-action="enable"]');
  await page.locator('[data-studio-action="enable"]').click();
  await open();
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    1,
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.prefs.enabled),
    true,
  );
  await click('view');
  assert.equal(
    await page.evaluate(
      () =>
        window.nicoBrowserCheck.state.analyticsStudio.history.selected.package.envelope.datasetHash,
    ),
    original.envelope.datasetHash,
  );
  await page.evaluate(() => {
    const c = window.nicoBrowserCheck;
    c.state.library = {
      ...c.state.library,
      videos: c.state.library.videos.map((v, i) => (i === 0 ? { ...v, views: 987654 } : v)),
    };
    c.controller.synchronize();
    c.render();
  });
  await click('rerun');
  await page.waitForSelector('#analysis-run');
  await page.waitForFunction(() => !window.nicoBrowserCheck.state.analysis.busy);
  await idle();
  const replay = await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope);
  assert.equal(replay.datasetHash, original.envelope.datasetHash);
  assert.notEqual(replay.runId, original.envelope.runId);
  const result = (e) => e.artifacts.find((a) => a.type === 'legacy-result').data;
  // JSON omits legacy optional fields whose value is undefined; compare every persisted value.
  assert.deepEqual(JSON.parse(JSON.stringify(result(replay))), result(original.envelope));
  assert.match(await page.locator('.analysis-page').innerText(), /保存した入力データ/);
  await open();
  await page.locator('[data-history-pref="autosave"]').check();
  await idle();
  await click('latest');
  await page.locator('[data-studio-action="analysis"]').first().click();
  await run();
  const fresh = await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.envelope);
  assert.notEqual(fresh.datasetHash, original.envelope.datasetHash);
  assert.equal(fresh.counts.used, original.envelope.counts.used + 1);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    2,
  );
  await run();
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    3,
  );
  assert.equal(
    await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.history.usage.snapshots,
    ),
    2,
  );
  await open();
  const downloadPromise = page.waitForEvent('download');
  await page.locator('[data-history-action="export"]').click();
  const download = await downloadPromise;
  const path = resolve(output, name + '-history-package.json');
  await download.saveAs(path);
  const pkg = JSON.parse(await readFile(path, 'utf8'));
  assert.ok(pkg.snapshot);
  assert.ok(!JSON.stringify(pkg).includes('ownerId'));
  await switchUser('history-other-user', true);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    0,
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.selected),
    null,
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.prefs.enabled),
    false,
  );
  await click('enable');
  const forged = {
    ...pkg,
    ownerId: 'synthetic-browser-user',
    snapshot: { ...pkg.snapshot, ownerId: 'synthetic-browser-user' },
  };
  await page.locator('[data-history-import]').setInputFiles({
    name: 'analysis.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(forged)),
  });
  await idle();
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    0,
  );
  assert.ok(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.imported),
  );
  await click('import-save');
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    1,
  );
  const noData = { ...pkg };
  delete noData.snapshot;
  await page.locator('[data-history-import]').setInputFiles({
    name: 'result-only.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(noData)),
  });
  await idle();
  assert.equal(await page.locator('[data-history-action="rerun"]').isDisabled(), true);
  await page.evaluate(() => {
    window.nicoBrowserCheck.historyStoreOptions.limits = { bytes: 1, runs: 50, definitions: 50 };
  });
  await click('refresh');
  await click('import-save');
  assert.match(await page.locator('.history-workspace [role="alert"]').first().innerText(), /上限/);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    1,
  );
  await page.evaluate(() => {
    delete window.nicoBrowserCheck.historyStoreOptions.limits;
  });
  await click('refresh');
  await page.locator('[data-history-import]').setInputFiles({
    name: 'bad.json',
    mimeType: 'application/json',
    buffer: Buffer.from('{not-json'),
  });
  await idle();
  assert.match(await page.locator('.history-workspace [role="alert"]').first().innerText(), /JSON/);
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.imported),
    null,
  );
  page.once('dialog', (d) => d.accept());
  await click('clear');
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    0,
  );
  await switchUser('synthetic-browser-user');
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    3,
  );
  await click('delete');
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.items.length),
    2,
  );
  assert.equal(
    await page.evaluate(
      () => window.nicoBrowserCheck.state.analyticsStudio.history.usage.snapshots,
    ),
    2,
  );
  assert.equal(await page.locator('[data-history-action="definition-delete"]').isDisabled(), true);
  page.once('dialog', (d) => d.accept());
  await click('clear');
  assert.deepEqual(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.usage),
    { runs: 0, definitions: 0, snapshots: 0, bytes: 0 },
  );
  assert.equal(
    await page.evaluate(() => window.nicoBrowserCheck.state.analyticsStudio.history.prefs.enabled),
    false,
  );
  await layout('history:settings');
  report.checks.push({
    viewport: name,
    check:
      'Native IndexedDB opt-in, reload restore, same-data/new-data separation, autosave, deduplication, owner-bound import, result-only, quota fallback, deletion and account isolation',
    passed: true,
  });
  await page
    .locator('[data-history-action="close-result"]')
    .count()
    .then(async (n) => {
      if (n) await click('close-result');
    });
  // Return to an analysis screen for the existing fallback/account-switch checks.
  await page.locator('[data-studio-action="analysis"]').first().click();
}
export async function checkHistoryTransactions(page, report) {
  const r = await page.evaluate(async () => {
    const { createHistoryStore } = window.nicoBrowserCheck;
    const pref = { enabled: true, autosave: false, includeData: true, retentionDays: 30 };
    const a = createHistoryStore('transaction-owner-a', {
        limits: { runs: 2, definitions: 50, bytes: 1000 },
      }),
      b = createHistoryStore('transaction-owner-b');
    const def = {
      hash: 'h',
      name: 'condition',
      config: {},
      bytes: 5,
      pinned: true,
      createdAt: Date.now(),
    };
    const prepared = (id, createdAt = Date.now()) => ({
      definition: def,
      envelope: { value: 1 },
      snapshot: { hash: 'shared', capturedAt: id },
      appVersion: '0.30.0',
      exportedAt: new Date().toISOString(),
      run: {
        id,
        executionId: id,
        origin: 'local',
        name: id,
        createdAt,
        definitionHash: 'h',
        snapshotHash: 'shared',
        snapshotBytes: 20,
        resultBytes: 10,
        counts: { used: 1 },
      },
    });
    const assert = (v, m) => {
      if (!v) throw Error(m);
    };
    let disabled = false;
    try {
      await a.save(prepared('one'));
    } catch (e) {
      disabled = e.code === 'SAVE_DISABLED';
    }
    assert(disabled, 'default save must be disabled');
    await a.preferences(pref);
    await b.preferences(pref);
    await a.save(prepared('one'));
    await a.save(prepared('two'));
    await b.save(prepared('foreign'));
    assert((await a.list()).usage.snapshots === 1, 'shared snapshot should deduplicate');
    assert((await a.read('two')).snapshot.capturedAt === 'one', 'snapshot should remain immutable');
    let quota = false;
    try {
      await a.save(prepared('three'));
    } catch (e) {
      quota = e.code === 'QUOTA';
    }
    assert(quota, 'run quota should reject atomically');
    assert((await a.list()).items.length === 2, 'quota must preserve prior data');
    let referenced = false;
    try {
      await a.removeDefinition('h');
    } catch (e) {
      referenced = e.code === 'IN_USE';
    }
    assert(referenced, 'referenced definitions must be protected');
    await a.remove('one');
    assert((await a.list()).usage.snapshots === 1, 'shared data must survive one deletion');
    await a.clear();
    assert((await b.list()).items.length === 1, 'account clear must preserve another account');
    await a.preferences(pref);
    const nativeAdd = IDBObjectStore.prototype.add;
    let closedDuringWrite = false;
    IDBObjectStore.prototype.add = function (value, ...args) {
      const request = Reflect.apply(nativeAdd, this, [value, ...args]);
      if (this.name === 'runs' && value.id === 'late') {
        closedDuringWrite = true;
        a.close();
      }
      return request;
    };
    let aborted = false;
    try {
      await a.save(prepared('late'));
    } catch {
      aborted = true;
    } finally {
      IDBObjectStore.prototype.add = nativeAdd;
    }
    assert(closedDuringWrite && aborted, 'closed session must abort an active write');
    const again = createHistoryStore('transaction-owner-a');
    assert((await again.list()).items.length === 0, 'late write must not appear');
    await again.preferences(pref);
    await again.save({ definition: def }, { pinned: true });
    await again.save(prepared('expired', Date.now() - 10 * 86400000));
    await again.preferences({ ...pref, retentionDays: 7 });
    assert((await again.list()).items.length === 0, 'retention should remove expired result');
    assert((await again.list()).definitions.length === 1, 'pinned conditions should remain');
    await again.clear();
    await b.clear();
    again.close();
    b.close();
    return true;
  });
  assert.equal(r, true);
  report.checks.push({
    viewport: 'desktop',
    check:
      'Real IndexedDB atomic quotas, immutable shared snapshots, reference GC, retention, close/abort and cross-account deletion',
    passed: true,
  });
}
