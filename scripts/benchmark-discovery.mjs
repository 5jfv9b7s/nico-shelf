import { studioRows } from '../tests/fixtures/studio-source.mjs';
import { dbscanAnalysis } from '../src/app/analytics/discovery/dbscan.js';
import { mcaAnalysis } from '../src/app/analytics/discovery/mca.js';
import {
  profileAnalysis,
  rediscoverAnalysis,
  timelineAnalysis,
} from '../src/app/analytics/discovery/profiles.js';
import { supporterAnalysis } from '../src/app/analytics/discovery/supporters.js';
import { nodeParameters } from '../src/app/analytics/pipeline/config.js';
import { analysisDefaults, eligibleRows, completeData } from '../src/app/analytics/data.js';
const base = studioRows().slice(0, 120),
  results = [];
for (const n of [1200, 3000]) {
  const rows = Array.from({ length: n }, (_, i) => ({
      ...base[i % 120],
      id: 'sm' + (i + 1),
      memberships: base[i % 120].memberships.map((p) => ({
        ...p,
        added_at: i % 120 >= 80 ? '2026-11-01T03:00:00Z' : '2015-01-01T03:00:00Z',
      })),
    })),
    options = analysisDefaults();
  for (const kind of ['mca', 'dbscan', 'profile', 'rediscover', 'timeline', 'supporters']) {
    const budget = { work: 0, limit: 150000000 },
      params = { ...nodeParameters(kind) },
      start = performance.now();
    if (params.referenceDate !== undefined) params.referenceDate = '2026-12-12';
    let d;
    if (kind === 'mca') d = mcaAnalysis(rows, params, budget);
    if (kind === 'dbscan') {
      const m = completeData(eligibleRows(rows, options).rows, options.features, options.logCounts);
      d = dbscanAnalysis(
        { ids: m.videos.map((v) => v.id), values: m.values, keys: options.features },
        params,
        budget,
      );
    }
    if (kind === 'profile') d = profileAnalysis(rows, params, options, budget);
    if (kind === 'rediscover') d = rediscoverAnalysis(rows, params, budget);
    if (kind === 'timeline') d = timelineAnalysis(rows, params, budget);
    if (kind === 'supporters') d = supporterAnalysis(rows, params, budget);
    results.push({
      kind,
      n,
      used: d.ids.length,
      elapsedMs: performance.now() - start,
      work: budget.work,
    });
  }
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      scope:
        'single pure-calculation run, synthetic repeated metadata; excludes snapshots, hashing and rendering; not a device or worst-case guarantee',
      results,
    },
    null,
    2,
  ),
);
