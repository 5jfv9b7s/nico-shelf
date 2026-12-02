import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { studioRows } from '../tests/fixtures/studio-source.mjs';
const baseline = process.argv[2];
if (
  !baseline ||
  JSON.parse(await readFile(resolve(baseline, 'package.json'), 'utf8')).version !== '0.27.1'
)
  throw Error('Pass verified v0.27.1 source');
const old = await import(pathToFileURL(resolve(baseline, 'src/app/analytics/engine.js')).href);
const current = await import('../src/app/analytics/engine.js');
const data = studioRows().slice(0, 120),
  results = [];
for (const method of ['correlation', 'forest'])
  for (const n of method === 'forest' ? [1200, 3000] : [1200, 3000, 10000]) {
    const rows = Array.from({ length: n }, (_, i) => ({ ...data[i % 120], id: 'sm' + (i + 1) }));
    const options = {
      method,
      features: ['views', 'comments', 'mylists'],
      treePlaylist: 'a',
      treeCategories: [],
      treeFolds: 3,
      forestImportance: false,
    };
    const measurements = { old: [], current: [] };
    for (let repeat = 0; repeat < 3; repeat++)
      for (const [label, engine] of repeat % 2
        ? [
            ['current', current],
            ['old', old],
          ]
        : [
            ['old', old],
            ['current', current],
          ]) {
        const t = performance.now();
        const r = engine.runAnalysis(rows, options);
        measurements[label].push(performance.now() - t);
        if (!r.n) throw Error('No benchmark result');
      }
    results.push({
      method,
      n,
      medianMs: Object.fromEntries(
        Object.entries(measurements).map(([key, v]) => [key, [...v].sort((a, b) => a - b)[1]]),
      ),
      measurements,
    });
  }
const report = {
  node: process.version,
  scope:
    'same host/source fixture, 3 alternating repeats; pure calculation only, not device or load-time guarantees',
  results,
};
await writeFile(
  new URL('../docs/BENCHMARK_v0.28.0.json', import.meta.url),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(JSON.stringify(report));
