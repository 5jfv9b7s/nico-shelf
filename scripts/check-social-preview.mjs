// Check the built raw HTTP response, without executing application JavaScript or signing in.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import {
  siteUrl,
  DEFAULT_SITE_URL,
  SOCIAL_IMAGE_PATH,
  SHARE_PAGE_PATH,
  SITE_TITLE,
} from './social-meta.mjs';
const expected = siteUrl(process.env.VITE_SITE_URL || DEFAULT_SITE_URL);
const server = await preview({
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
const checks = [];
try {
  for (const agent of ['Discordbot/2.0', 'Twitterbot/1.0']) {
    for (const route of [
      '/',
      '/?code=synthetic-private-code&state=synthetic-state',
      SHARE_PAGE_PATH,
      SHARE_PAGE_PATH + '?code=synthetic-private-code&state=synthetic-state',
    ]) {
      const response = await fetch('http://127.0.0.1:4174' + route, {
        headers: { 'user-agent': agent },
        redirect: 'error',
      });
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      const html = await response.text();
      const tag = (attribute, key) => {
        const tags = [
          ...html.matchAll(
            new RegExp(`<meta\\s+${attribute}="${key}"\\s+content="([^"]*)"\\s*/?>`, 'g'),
          ),
        ];
        assert.equal(tags.length, 1, key);
        return tags[0][1];
      };
      assert.equal(tag('property', 'og:title'), SITE_TITLE);
      assert.equal(tag('property', 'og:type'), 'website');
      assert.equal(tag('property', 'og:site_name'), 'NICO SHELF');
      assert.equal(tag('property', 'og:locale'), 'ja_JP');
      assert.equal(tag('property', 'og:image:type'), 'image/png');
      assert.equal(tag('property', 'og:image:width'), '1200');
      assert.equal(tag('property', 'og:image:height'), '630');
      assert.ok(tag('property', 'og:description').length > 0);
      assert.ok(tag('property', 'og:image:alt').length > 0);
      assert.equal(tag('name', 'twitter:title'), SITE_TITLE);
      assert.ok(tag('name', 'twitter:description').length > 0);
      assert.ok(tag('name', 'twitter:image:alt').length > 0);
      const canonical = new URL(route.startsWith(SHARE_PAGE_PATH) ? SHARE_PAGE_PATH : '/', expected)
        .href;
      assert.equal(tag('property', 'og:url'), canonical);
      assert.ok(html.includes('<link rel="canonical" href="' + canonical + '"'));
      assert.equal(tag('property', 'og:image'), new URL(SOCIAL_IMAGE_PATH, expected).href);
      assert.equal(tag('name', 'twitter:card'), 'summary_large_image');
      assert.equal(tag('name', 'twitter:image'), new URL(SOCIAL_IMAGE_PATH, expected).href);
      assert.match(html, /<link rel="canonical" href="https:\/\//);
      assert.ok(!html.includes('synthetic-private-code') && !html.includes('synthetic-state'));
      if (route.startsWith(SHARE_PAGE_PATH)) {
        assert.ok(!/<script|http-equiv="refresh"/i.test(html));
        assert.ok(html.includes('class="share-open" href="/"'));
      }
    }
    const response = await fetch('http://127.0.0.1:4174' + SOCIAL_IMAGE_PATH, {
      headers: { 'user-agent': agent },
      redirect: 'error',
    });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /image\/png/);
    const image = Buffer.from(await response.arrayBuffer());
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(image.readUInt32BE(16), 1200);
    assert.equal(image.readUInt32BE(20), 630);
    assert.ok(image.length < 1000000);
    checks.push({
      agent,
      rawHtml: true,
      publicImage: true,
      width: 1200,
      height: 630,
      imageBytes: image.length,
    });
  }
  const original = await fetch('http://127.0.0.1:4174/og/nico-shelf-v1.png');
  assert.equal(original.status, 200);
  assert.deepEqual(
    Buffer.from(await original.arrayBuffer()),
    await readFile('dist' + SOCIAL_IMAGE_PATH),
  );
  const headers = await readFile('dist/_headers', 'utf8');
  assert.match(
    headers,
    /\/og\/\*\n\s+! Cache-Control\n\s+Cache-Control: public, max-age=604800, immutable/,
  );
  const browserChecks = [];
  if (process.argv.includes('--browser')) {
    const { chromium } = await import(process.env.NICO_PLAYWRIGHT_MODULE || 'playwright');
    const browser = await chromium.launch({
      headless: true,
      channel: process.env.NICO_BROWSER_CHANNEL || undefined,
    });
    try {
      for (const width of [1440, 390]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          javaScriptEnabled: false,
        });
        await context.route('**/*', (r) =>
          new URL(r.request().url()).origin === 'http://127.0.0.1:4174' ? r.continue() : r.abort(),
        );
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:4174' + SHARE_PAGE_PATH);
        assert.equal(await page.locator('h1').innerText(), 'あなたの音楽の棚');
        assert.equal(await page.locator('.share-card').evaluate((img) => img.naturalWidth), 1200);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await mkdir('_release', { recursive: true });
        await page.screenshot({ path: '_release/share-' + width + '.png', fullPage: true });
        await page.locator('.share-open').click();
        assert.equal(new URL(page.url()).pathname, '/');
        browserChecks.push({
          width,
          javascriptDisabled: true,
          imageLoaded: true,
          appLink: true,
          noPageOverflow: true,
        });
        await context.close();
      }
    } finally {
      await browser.close();
    }
  }
  const robots = await readFile('dist/robots.txt', 'utf8');
  assert.match(robots, /Allow: \//);
  assert.ok(!/Disallow: \/(?:og)?\s*$/m.test(robots));
  const report = {
    checks,
    browserChecks,
    sharingPage: SHARE_PAGE_PATH,
    cloudflareHeaderRules: 'SOURCE_CHECKED; production delivery pending',
    liveDiscordAndX: 'NOT_TESTED; requires deployment and platform cache refresh',
  };
  await mkdir('_release', { recursive: true });
  await writeFile('_release/social-preview.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally {
  await server.httpServer.close();
}
