import { studioRows } from '../tests/fixtures/studio-source.mjs';
import { correspondenceAnalysis } from '../src/app/analytics/exploration/correspondence.js';
import { cooccurrenceNetwork } from '../src/app/analytics/exploration/network.js';
import { nearestNeighbors } from '../src/app/analytics/exploration/neighbors.js';
import { outlierAnalysis } from '../src/app/analytics/exploration/isolation-forest.js';
import { nodeParameters } from '../src/app/analytics/pipeline/config.js';
import { analysisDefaults, eligibleRows, completeData } from '../src/app/analytics/data.js';
const base = studioRows().slice(0, 120),
  results = [];
for (const n of [1200, 3000]) {
  const rows = Array.from({ length: n }, (_, i) => ({ ...base[i % 120], id: 'sm' + (i + 1) })),
    options = analysisDefaults();
  for (const kind of ['ca', 'network', 'neighbors', 'outliers']) {
    const budget = { work: 0, limit: 30000000 },
      p = nodeParameters(kind),
      t = performance.now();
    let d;
    if (kind === 'ca') d = correspondenceAnalysis(rows, p, budget);
    if (kind === 'network') d = cooccurrenceNetwork(rows, p, budget);
    if (kind === 'neighbors') d = nearestNeighbors(rows, p, options, budget);
    if (kind === 'outliers') {
      const data = completeData(
        eligibleRows(rows, options).rows,
        options.features,
        options.logCounts,
      );
      d = outlierAnalysis(
        { ids: data.videos.map((v) => v.id), values: data.values, keys: options.features },
        p,
        517,
        budget,
      );
    }
    results.push({
      kind,
      n,
      used: d.ids.length,
      elapsedMs: performance.now() - t,
      work: budget.work,
    });
  }
}
console.log(
  JSON.stringify(
    {
      node: process.version,
      scope:
        'single pure-calculation run on synthetic data; excludes snapshot hashing/render; not a device timing guarantee',
      results,
    },
    null,
    2,
  ),
);
