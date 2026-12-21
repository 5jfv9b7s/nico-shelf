// Check the built raw HTTP response, without executing application JavaScript or signing in.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { preview } from 'vite';
import { siteUrl, DEFAULT_SITE_URL, SOCIAL_IMAGE_PATH, SITE_TITLE } from './social-meta.mjs';
const expected = siteUrl(process.env.VITE_SITE_URL || DEFAULT_SITE_URL);
const server = await preview({
  logLevel: 'error',
  preview: { host: '127.0.0.1', port: 4174, strictPort: true },
});
const checks = [];
try {
  for (const agent of ['Discordbot/2.0', 'Twitterbot/1.0']) {
    for (const route of ['/', '/?code=synthetic-private-code&state=synthetic-state']) {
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
      assert.equal(tag('property', 'og:url'), expected);
      assert.equal(tag('property', 'og:image'), new URL(SOCIAL_IMAGE_PATH, expected).href);
      assert.equal(tag('name', 'twitter:card'), 'summary_large_image');
      assert.equal(tag('name', 'twitter:image'), new URL(SOCIAL_IMAGE_PATH, expected).href);
      assert.match(html, /<link rel="canonical" href="https:\/\//);
      assert.ok(!html.includes('synthetic-private-code') && !html.includes('synthetic-state'));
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
  const robots = await readFile('dist/robots.txt', 'utf8');
  assert.match(robots, /Allow: \//);
  assert.ok(!/Disallow: \/(?:og)?\s*$/m.test(robots));
  const report = {
    checks,
    liveDiscordAndX: 'NOT_TESTED; requires deployment and platform cache refresh',
  };
  await mkdir('_release', { recursive: true });
  await writeFile('_release/social-preview.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally {
  await server.httpServer.close();
}
