import { writeFile } from 'node:fs/promises';
import { prepareDatasetPreview } from '../src/app/analytics/datasets/preview.js';
import { datasetDefaults } from '../src/app/analytics/datasets/definition.js';
import { analysisDefaults } from '../src/app/analytics/data.js';
import { studioRows } from '../tests/fixtures/studio-source.mjs';
const source = studioRows().slice(0, 120),
  results = [];
for (const n of [1200, 3000, 10000]) {
  const rows = Array.from({ length: n }, (_, i) => ({ ...source[i % 120], id: 'sm' + (i + 1000) }));
  const started = performance.now();
  const { preview } = await prepareDatasetPreview(
    rows,
    { ...analysisDefaults(), features: ['views', 'comments', 'mylists', 'ageDays', 'viewsPerDay'] },
    { ...datasetDefaults(), referenceDate: '2026-12-01' },
  );
  results.push({
    n,
    elapsedMs: performance.now() - started,
    previewJsonBytes: Buffer.byteLength(JSON.stringify(preview)),
    records: preview.records.length,
  });
}
const result = {
  node: process.version,
  scope:
    'One synthetic pass per size on one host; preview, derived columns and SHA-256 only; not a device guarantee or model calculation benchmark',
  results,
};
await writeFile('docs/BENCHMARK_v0.29.0.json', JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result));
