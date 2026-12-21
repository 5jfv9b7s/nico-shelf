// Rasterize a fixed web layout with the adopted logo; never fetch external resources.
// This is a maintenance command, not a dependency of a normal production build.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
const { chromium } = await import(process.env.NICO_PLAYWRIGHT_MODULE || 'playwright');
const output = resolve(process.env.NICO_SOCIAL_OUTPUT || 'public/og/nico-shelf-v1.png');
const html = (await readFile('assets/brand/social-card.html', 'utf8')).replace(
  '__NICO_LOGO__',
  'data:image/png;base64,' + (await readFile('public/icons/nico-shelf-512.png')).toString('base64'),
);
const browser = await chromium.launch({
  headless: true,
  channel: process.env.NICO_BROWSER_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1200, height: 630 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  await page.route('**/*', (r) => r.abort());
  await page.setContent(html);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode()));
  });
  if (!(await page.evaluate(() => document.fonts.check('44px "Noto Sans CJK JP"'))))
    throw Error('Noto Sans CJK JP is required');
  await mkdir(dirname(output), { recursive: true });
  await page.screenshot({ path: output, type: 'png' });
  await writeFile(
    output + '.json',
    JSON.stringify({
      width: 1200,
      height: 630,
      browser: browser.version(),
      source: 'assets/brand/social-card.html',
    }) + '\n',
  );
  console.log('Sharing card rendered: ' + output);
} finally {
  await browser.close();
}
