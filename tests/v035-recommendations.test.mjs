import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  rankCandidates,
  parseCandidates,
  validateCandidatePool,
  validateFeedback,
  validateRecommendationBundle,
  validateRecommendationConfig,
  recommendationBundle,
  recommendationCsv,
  CANDIDATE_BYTES,
} from '../src/app/analytics/discovery/recommendations.js';
import {
  recommendationConfig,
  recommendationDefaults,
} from '../src/app/analytics/discovery/recommendation-state.js';
import { createRecommendationController } from '../src/app/analytics/discovery/recommendation-controller.js';
import { createRecommendationStore } from '../src/app/analytics/discovery/recommendation-store.js';
const config = (extra = {}) => ({ ...recommendationConfig(), fields: ['tag'], ...extra });
const row = (id, tags, extra = {}) => ({ id, title: id, status: 'public', tags, ...extra });
const library = [row('sm1', ['a']), row('sm2', ['a', 'b']), row('sm3', ['b'])];
const pool = (records, source = 'test input') => ({
  format: 'nico-shelf-candidates',
  schemaVersion: 1,
  source,
  records,
});
const candidates = pool([
  row('sm11', ['a', 'b']),
  row('sm12', ['a']),
  row('sm13', ['b']),
  row('sm14', ['c']),
  row('sm15', null),
]);
const feedback = (id, value) => ({ id, value, updatedAt: '2026-12-13T00:00:00.000Z' });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-10, `${a} != ${b}`);

test('TF-IDF centroid cosine and MMR match independent NumPy reference', async () => {
  const f = JSON.parse(
    readFileSync(new URL('./fixtures/recommendation-reference.json', import.meta.url)),
  );
  for (const example of f.cases) {
    const r = await rankCandidates(f.library, pool(f.candidates), config(example.config));
    assert.deepEqual(
      r.records.map((x) => x.id),
      example.records.map((x) => x.id),
    );
    r.records.forEach((x, i) => {
      near(x.relevance, example.records[i].relevance);
      near(x.selectionScore, example.records[i].selectionScore);
    });
  }
});
test('manual symmetric cosine and deterministic equal-score ID order', async () => {
  const r = await rankCandidates(library, candidates, config({ diversity: 0 }));
  near(r.records[0].relevance, 1);
  near(r.records[1].relevance, 1 / Math.sqrt(2));
  assert.deepEqual(
    r.records.map((x) => x.id),
    ['sm11', 'sm12', 'sm13'],
  );
  assert.equal(r.counts.noOverlap, 1);
  assert.equal(r.counts.noFeatures, 1);
});
test('candidate-only categories never change fitted vocabulary or profile', async () => {
  const a = await rankCandidates(library, candidates, config());
  const b = await rankCandidates(
    library,
    pool([...candidates.records, row('sm999', ['candidate-only'])]),
    config(),
  );
  assert.deepEqual(a.vocabulary, b.vocabulary);
  assert.deepEqual(a.records, b.records);
});
test('all registered IDs are excluded even outside selected list or unavailable', async () => {
  const input = [
    ...library,
    row('sm11', ['a'], { status: 'private' }),
    row('sm12', ['a'], { memberships: [{ id: 'other', present: true }] }),
  ];
  const r = await rankCandidates(input, candidates, config({ playlistId: 'missing' }));
  assert.equal(r.counts.registered, 2);
  assert.equal(r.records.length, 0);
  assert.match(r.reason, /比較基準/);
});
test('duplicate candidate IDs are excluded conservatively including conflicting status', async () => {
  const r = await rankCandidates(
    library,
    pool([
      row('sm11', ['a']),
      row('sm11', ['b'], { status: 'private' }),
      row('sm12', ['a'], { status: 'deleted' }),
      row('sm13', ['a'], { status: 'unknown' }),
      row('sm14', ['a'], { status: 'private' }),
      row('sm15', ['a']),
    ]),
    config(),
  );
  assert.deepEqual(
    r.records.map((x) => x.id),
    ['sm15'],
  );
  assert.equal(r.counts.duplicate, 1);
  assert.equal(r.counts.unavailable, 4);
});
test('explicit dismiss removes only that candidate and missing feedback remains unlabeled', async () => {
  const r = await rankCandidates(library, candidates, config(), [
    feedback('sm11', 'dismiss'),
    feedback('sm12', 'later'),
  ]);
  assert.deepEqual(r.records.map((x) => x.id).sort(), ['sm12', 'sm13']);
  assert.equal(r.counts.dismissed, 1);
  assert.equal(r.records.find((x) => x.id === 'sm12').feedback, 'later');
  assert.equal(r.records.find((x) => x.id === 'sm13').feedback, '');
});
test('liked candidates augment the reference only when explicitly enabled', async () => {
  const p = pool([row('sm11', ['c']), row('sm12', ['c'])]),
    f = [feedback('sm11', 'like')];
  const a = await rankCandidates(library, p, config(), f),
    b = await rankCandidates(library, p, config({ useLikes: true }), f);
  assert.equal(a.records.length, 0);
  assert.equal(a.counts.likedReferences, 0);
  assert.equal(b.counts.likedReferences, 1);
  assert.equal(b.records.length, 2);
});
test('playlist identity survives renamed/same-name lists and selects only present memberships', async () => {
  const l = [
    row('sm1', ['a'], { memberships: [{ id: 'X', name: 'recent', present: true }] }),
    row('sm2', ['b'], { memberships: [{ id: 'Y', name: 'recent', present: true }] }),
    row('sm3', ['b'], { memberships: [{ id: 'X', present: false }] }),
  ];
  const a = await rankCandidates(l, candidates, config({ playlistId: 'X' }));
  const b = await rankCandidates(
    l.map((r) => ({ ...r, memberships: r.memberships.map((m) => ({ ...m, name: 'renamed' })) })),
    candidates,
    config({ playlistId: 'X' }),
  );
  assert.deepEqual(a.records, b.records);
  assert.equal(a.counts.references, 1);
  assert.equal(a.records[0].id, 'sm11');
  near(a.records.find((x) => x.id === 'sm12').relevance, 1);
});
test('candidate and library order changes preserve rankings', async () => {
  const a = await rankCandidates(library, candidates, config()),
    b = await rankCandidates(
      [...library].reverse(),
      pool([...candidates.records].reverse()),
      config(),
    );
  assert.deepEqual(a.records, b.records);
});
test('empty, missing and no-overlap metadata have explicit empty-result reason', async () => {
  for (const l of [[], [row('sm1', null)], [row('sm1', [])]]) {
    const r = await rankCandidates(l, candidates, config());
    assert.equal(r.records.length, 0);
    assert.match(r.reason, /カテゴリ/);
    assert.equal(r.comparison.meanSimilarity, null);
  }
});
test('multivalue and canonical voice extraction uses the shared extractor for both sides', async () => {
  const r = await rankCandidates(
    [row('sm1', [], { voices: ['初音ミク'] })],
    pool([row('sm11', [], { voices: ['初音ミク'] }), row('sm12', [], { voices: ['音街ウナ'] })]),
    config({ fields: ['voice'] }),
  );
  assert.deepEqual(
    r.records.map((x) => x.id),
    ['sm11'],
  );
  near(r.records[0].relevance, 1);
  assert.equal(r.records[0].reasons[0].value, '初音ミク');
});
test('candidate JSON/CSV round trip, escaped fields and provenance', () => {
  const csv =
    'id,title,status,voices,tags,producers\r\nsm11,"quoted, title",public,初音ミク,a|b,P\r\n';
  const p = parseCandidates(csv, 'my file');
  assert.equal(p.pool.source, 'my file');
  assert.equal(p.pool.records[0].title, 'quoted, title');
  assert.deepEqual(p.pool.records[0].tags, ['a', 'b']);
  const b = recommendationBundle({ ...recommendationDefaults(), ...p });
  assert.deepEqual(parseCandidates(JSON.stringify(b), 'ignored'), b);
  assert.deepEqual(parseCandidates(JSON.stringify(p.pool)).pool, p.pool);
});
test('candidate imports reject unsupported schema, invalid status/ID, oversized inputs and arbitrary keys', () => {
  for (const value of [
    {},
    pool([row('https://evil', ['x'])]),
    pool([row('sm11', ['x'], { status: 'active' })]),
    pool([row('sm11', Array(101).fill('x'))]),
    pool([row('sm11', ['x'.repeat(201)])]),
    pool([row('sm11', ['㍿'.repeat(100)])]),
    pool(Array(2001).fill(row('sm11', ['x']))),
    { ...candidates, schemaVersion: 2 },
  ])
    assert.throws(() => validateCandidatePool(value));
  assert.throws(() => parseCandidates('x'.repeat(CANDIDATE_BYTES + 1), 'x'));
  assert.throws(() => parseCandidates('{bad', 'x'));
  assert.throws(() =>
    parseCandidates(
      '{"__proto__":{},"format":"nico-shelf-candidates","schemaVersion":1,"source":"x","records":[]}',
    ),
  );
  assert.throws(
    () =>
      validateCandidatePool({
        get records() {
          throw Error('must not run');
        },
      }),
    /計算処理/,
  );
});
test('config and feedback contracts reject invalid bounds, duplicates and calendar dates', () => {
  for (const c of [
    { fields: [] },
    { fields: ['tag', 'tag'] },
    { fields: ['url'] },
    { diversity: NaN },
    { diversity: -1 },
    { diversity: 0.81 },
    { limit: 0 },
    { limit: 101 },
    { useLikes: 1 },
  ])
    assert.throws(() => validateRecommendationConfig(config(c)));
  for (const f of [
    [feedback('sm1', 'listen')],
    [feedback('sm1', 'like'), feedback('sm1', 'like')],
    [{ ...feedback('sm1', 'like'), updatedAt: '2026-02-30T00:00:00.000Z' }],
  ])
    assert.throws(() => validateFeedback(f));
  const b = recommendationBundle({ ...recommendationDefaults(), pool: candidates });
  assert.throws(() =>
    validateRecommendationBundle({ ...b, feedback: [feedback('sm999', 'like')] }),
  );
  assert.equal(
    Object.hasOwn(validateRecommendationBundle({ ...b, ownerId: 'other' }), 'ownerId'),
    false,
  );
});
test('CSV formula injection and HTML data remain inert text', async () => {
  const r = await rankCandidates(
    library,
    pool([row('sm11', ['a'], { title: '=HYPERLINK("https://evil")' })], '@source'),
    config(),
  );
  const csv = recommendationCsv(r);
  assert.ok(csv.includes('"\'=HYPERLINK'));
  assert.ok(csv.includes('"\'@source"'));
  assert.equal(r.records[0].title, '=HYPERLINK("https://evil")');
});
test('result fingerprint is reproducible and changes with explicit feedback', async () => {
  const a = await rankCandidates(library, candidates, config()),
    b = await rankCandidates(library, candidates, config()),
    c = await rankCandidates(library, candidates, config(), [feedback('sm12', 'later')]);
  assert.equal(a.inputHash, b.inputHash);
  assert.notEqual(a.inputHash, c.inputHash);
});
test('bounded candidate/feature/reference limits fail before unbounded ranking', async () => {
  await assert.rejects(rankCandidates(Array(10001).fill(library[0]), candidates, config()), /1万/);
  await assert.rejects(
    rankCandidates(
      Array.from({ length: 3001 }, (_, i) => row('sm' + (i + 1), ['a'])),
      candidates,
      config(),
    ),
    /3000/,
  );
  await assert.rejects(
    rankCandidates(
      Array.from({ length: 2100 }, (_, i) =>
        row(
          'sm' + (i + 1),
          Array.from({ length: 100 }, (_, j) => 'tag' + j),
        ),
      ),
      candidates,
      config(),
    ),
    /カテゴリが多すぎ/,
  );
  await assert.rejects(
    rankCandidates(
      Array.from({ length: 400 }, (_, i) =>
        row(
          'sm' + (i + 1),
          Array.from({ length: 100 }, (_, j) => 'tag' + i + '-' + j),
        ),
      ),
      candidates,
      config(),
    ),
    /カテゴリ種類が多すぎ/,
  );
});
function controllerFixture() {
  const state = {
      user: { id: 'A' },
      library: {},
      analyticsStudio: {
        recommendation: { ...recommendationDefaults(), pool: candidates, config: config() },
      },
    },
    workers = [];
  const controller = createRecommendationController({
    root: { querySelector: () => null },
    state,
    render() {},
    getLibrary: () => library,
    createWorker: () => {
      const w = {
        terminate() {
          this.terminated = true;
        },
        postMessage(m) {
          this.message = m;
        },
      };
      workers.push(w);
      return w;
    },
    storeOptions: { indexedDB: null },
  });
  return { state, workers, controller };
}
test('worker cancellation and stale owner/library responses cannot update results', async () => {
  const { state, workers, controller } = controllerFixture();
  await controller.handle({ dataset: { recAction: 'run' } });
  const w = workers[0];
  controller.cancel();
  w.onmessage({ data: { ...w.message, type: 'result', payload: {} } });
  assert.equal(state.analyticsStudio.recommendation.result, null);
  await controller.handle({ dataset: { recAction: 'run' } });
  const q = workers[1];
  state.user = { id: 'B' };
  q.onmessage({ data: { ...q.message, type: 'error', payload: { message: 'old' } } });
  assert.equal(state.analyticsStudio.recommendation.error, '');
  controller.close();
});
test('storage unavailable retains the pool and allows explicit memory operation', async () => {
  const { state, controller } = controllerFixture();
  await controller.open();
  assert.match(state.analyticsStudio.recommendation.notice, /端末保存/);
  await controller.handle({ dataset: { recAction: 'save' } });
  assert.ok(state.analyticsStudio.recommendation.pool);
  assert.equal(state.analyticsStudio.recommendation.stored, false);
  controller.close();
});
test('closed or changed-owner storage connection is rejected', async () => {
  const s = createRecommendationStore('A', { indexedDB: null });
  s.close();
  await assert.rejects(s.load(), /アカウント/);
  const b = createRecommendationStore('A', { stillOwner: () => false, indexedDB: null });
  await assert.rejects(
    b.save(recommendationBundle({ ...recommendationDefaults(), pool: candidates })),
    /アカウント/,
  );
});

test('native change reentrancy does not render again for unchanged values', () => {
  const f = controllerFixture();
  for (const input of [
    { dataset: { recConfig: 'diversity' }, value: '0.35' },
    { dataset: { recConfig: 'playlistId' }, value: '' },
    { dataset: { recConfig: 'fields' }, value: 'tag', checked: true },
    { dataset: { recConfig: 'useLikes' }, checked: false },
    { dataset: { recFeedback: 'sm11' }, value: '' },
  ])
    f.controller.change(input);
  assert.equal(f.state.analyticsStudio.recommendation.dirty, false);
  const changed = { dataset: { recConfig: 'diversity' }, value: '0.8' };
  f.controller.change(changed);
  f.state.analyticsStudio.recommendation.dirty = false;
  f.controller.change(changed);
  assert.equal(f.state.analyticsStudio.recommendation.dirty, false);
  f.controller.close();
});
