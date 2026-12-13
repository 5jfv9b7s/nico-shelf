import { rankCandidates } from '../src/app/analytics/discovery/recommendations.js';
import { recommendationConfig } from '../src/app/analytics/discovery/recommendation-state.js';
const cases = [];
for (const n of [1200, 3000]) {
  const library = Array.from({ length: n }, (_, i) => ({
    id: 'sm' + (i + 1),
    status: 'public',
    tags: ['tag' + (i % 30), 'tag' + ((i + 3) % 30)],
    voices: ['初音ミク'],
  }));
  const pool = {
    format: 'nico-shelf-candidates',
    schemaVersion: 1,
    source: 'synthetic benchmark',
    records: Array.from({ length: 2000 }, (_, i) => ({
      id: 'sm' + (100000 + i),
      status: 'public',
      tags: ['tag' + (i % 30), 'tag' + ((i + 5) % 30)],
      voices: ['初音ミク'],
    })),
  };
  const start = performance.now(),
    r = await rankCandidates(library, pool, { ...recommendationConfig(), limit: 100 });
  cases.push({
    references: n,
    candidates: 2000,
    limit: 100,
    elapsedMs: performance.now() - start,
    operations: r.operations,
  });
}
console.log(
  JSON.stringify({
    node: process.version,
    kind: 'single synthetic end-to-end ranking, including validation and hashing; not UI or worst case',
    cases,
  }),
);
