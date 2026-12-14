import { build } from 'vite';
import { gzipSync } from 'node:zlib';
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
const args = process.argv.slice(2),
  check = args.includes('--check'),
  outputAt = args.indexOf('--output');
const outputPath = outputAt >= 0 ? args[outputAt + 1] : null;
if (
  args.some(
    (a, i) => !['--check', '--output'].includes(a) && !(outputAt >= 0 && i === outputAt + 1),
  ) ||
  (outputAt >= 0 && !outputPath)
)
  throw Error('Usage: inspect-bundle.mjs [--check] [--output path]');
const result = await build({ logLevel: 'error', build: { write: false } });
const output = Array.isArray(result) ? result.flatMap((x) => x.output) : result.output;
const chunks = new Map(output.filter((x) => x.type === 'chunk').map((x) => [x.fileName, x]));
const entries = [...chunks.values()].filter((x) => x.isEntry);
if (entries.length !== 1) throw Error('Expected one application entry');
const initial = new Set();
function walk(name) {
  if (initial.has(name)) return;
  initial.add(name);
  for (const dep of chunks.get(name)?.imports || []) if (chunks.has(dep)) walk(dep);
}
walk(entries[0].fileName);
const files = [...initial].map((n) => ({
  file: n,
  bytes: Buffer.byteLength(chunks.get(n).code),
  gzip: gzipSync(chunks.get(n).code).byteLength,
}));
const modules = [...initial]
  .flatMap((n) =>
    Object.entries(chunks.get(n).modules).map(([id, data]) => ({
      id: id.replace(process.cwd() + '/', ''),
      bytes: data.renderedLength,
    })),
  )
  .sort((a, b) => b.bytes - a.bytes);
const deferred = [
  'src/app/analysis-controller.js',
  'src/ui/analysis.js',
  'src/app/analytics/export.js',
  'src/app/analytics/pipeline/controller.js',
  'src/app/analytics/comparison/controller.js',
  'src/app/analytics/core/contracts.js',
];
const forbiddenInitial = modules.filter((x) => deferred.includes(x.id)).map((x) => x.id);
const report = {
  schemaVersion: 1,
  node: process.version,
  initial: files,
  bytes: files.reduce((n, f) => n + f.bytes, 0),
  gzip: files.reduce((n, f) => n + f.gzip, 0),
  limitGzip: 128000,
  forbiddenInitial,
  largestModules: modules.slice(0, 25),
};
if (outputPath) {
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(report, null, 2) + '\n');
}
console.log('NICO_BUNDLE=' + JSON.stringify(report));
if (check && (report.gzip > report.limitGzip || forbiddenInitial.length))
  throw Error('Initial JavaScript budget or deferred-module boundary failed');
