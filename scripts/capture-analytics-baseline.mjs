// Only the unmodified v0.27.1 source can regenerate these golden results.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { studioRows, studioCases } from '../tests/fixtures/studio-source.mjs';
const source = process.argv[2];
if (!source) throw new Error('Pass the verified v0.27.1 source directory');
if (JSON.parse(await readFile(resolve(source, 'package.json'), 'utf8')).version !== '0.27.1')
  throw new Error('Baseline must come from v0.27.1');
const moduleAt = (path) => import(pathToFileURL(resolve(source, path)).href);
const { runAnalysis } = await moduleAt('src/app/analytics/engine.js');
const { analysisDefaults } = await moduleAt('src/app/analytics/data.js');
const { analysisCsv } = await moduleAt('src/app/analytics/export.js');
const cases = studioCases.map(([name, extra]) => {
  const options = {
    ...analysisDefaults(),
    method: name,
    treePlaylist: 'a',
    treeCategories: ['tag'],
    forestImportance: false,
    ...extra,
  };
  const result = runAnalysis(studioRows(), options);
  return { name, options, result, csv: analysisCsv(result) };
});
await writeFile(
  new URL('../tests/fixtures/v0271-analysis-baseline.json', import.meta.url),
  JSON.stringify({
    source: 'v0.27.1; eaf1f11f1418f673d8c4e51bb16b0b45b533a9bc; Node ' + process.version,
    cases,
  }) + '\n',
);
console.log('Captured', cases.length, 'legacy cases');
