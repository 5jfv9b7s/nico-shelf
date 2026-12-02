import { readFile, writeFile } from 'node:fs/promises';
import prettier from 'prettier';

const files = [
  'src/ui/analysis-forest.js',
  'src/app/analysis-controller.js',
  'src/ui/views.js',
  'src/style.css',
  'src/app/state.js',
  'package.json',
  'package-lock.json',
  'tests/v0271-ui.test.mjs',
  'tests/browser/analytics.html',
  'tests/browser/analytics-fixture.js',
  'scripts/browser-smoke.mjs',
  'scripts/emit-ui-formatted.mjs',
  '.github/workflows/ui-review.yml',
];
for (const path of files) {
  const before = await readFile(path, 'utf8');
  const settings = await prettier.resolveConfig(path);
  const after = await prettier.format(before, { ...settings, filepath: path });
  if (after !== before) {
    await writeFile(path, after);
    console.log('NICO_FORMATTED_FILE=' + JSON.stringify({ path, content: after }));
  }
}
