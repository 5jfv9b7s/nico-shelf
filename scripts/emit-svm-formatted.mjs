import { readFileSync, existsSync } from 'node:fs';
const paths = JSON.parse(process.env.NICO_SVM_FORMAT_PATHS || '[]');
for (const path of paths) {
  if (!existsSync(path)) continue;
  console.log('SVM_FORMATTED ' + JSON.stringify({ path, content: readFileSync(path, 'utf8') }));
}
