import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  socialMetadata,
  renderSocialMetadata,
  SHARE_PAGE_PATH,
  SOCIAL_IMAGE_PATH,
  validateSocialImage,
} from '../scripts/social-meta.mjs';
import { APP_ANALYTICS_VERSION } from '../src/app/analytics/history/contracts.js';
import { PIPELINE_APP_VERSION } from '../src/app/analytics/pipeline/config.js';

test('the static share page has its own canonical and og:url, separate from the app root', () => {
  const source = readFileSync(new URL('../public/share.html', import.meta.url), 'utf8');
  const share = renderSocialMetadata(source, 'https://shelf.example/', SHARE_PAGE_PATH);
  const root = socialMetadata('https://shelf.example/');
  assert.ok(share.includes('<link rel="canonical" href="https://shelf.example/share"'));
  assert.match(share, /property="og:url" content="https:\/\/shelf.example\/share"/);
  assert.ok(root.includes('property="og:url" content="https://shelf.example/"'));
  assert.ok(share.includes('https://shelf.example' + SOCIAL_IMAGE_PATH));
  assert.equal((share.match(/name="twitter:card"/g) || []).length, 1);
  for (const path of ['/private', '//elsewhere.example', '/share.html?token=private'])
    assert.throws(() => socialMetadata('https://shelf.example/', path));
});
test('the landing page works without scripts, redirect or embedding private data', () => {
  const source = readFileSync(new URL('../public/share.html', import.meta.url), 'utf8');
  assert.ok(
    !/<script|http-equiv="refresh"|access_token|refresh_token|owner_id|supabase/i.test(source),
  );
  assert.ok(source.includes('class="share-open" href="/"'));
  assert.ok(source.includes('href="/privacy.html"') && source.includes('href="/terms.html"'));
});
test('both image URLs remain valid, with identical approved artwork and an explicit public cache rule', () => {
  const old = readFileSync(new URL('../public/og/nico-shelf-v1.png', import.meta.url));
  const current = readFileSync(new URL('../public' + SOCIAL_IMAGE_PATH, import.meta.url));
  validateSocialImage(current);
  assert.deepEqual(current, old);
  const headers = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');
  assert.match(
    headers,
    /\/og\/\*\n\s+! Cache-Control\n\s+Cache-Control: public, max-age=604800, immutable/,
  );
  assert.match(headers, /script-src-attr 'none'/);
  assert.match(headers, /frame-ancestors 'none'/);
});
test('an OGP-only patch keeps v0.37.0 analysis package and pipeline replay compatibility', () => {
  assert.equal(APP_ANALYTICS_VERSION, '0.37.0');
  assert.equal(PIPELINE_APP_VERSION, '0.37.0');
});
