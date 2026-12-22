import { readFile, writeFile } from 'node:fs/promises';
import { build, loadEnv } from 'vite';
import {
  renderSocialMetadata,
  siteUrl,
  SOCIAL_IMAGE_PATH,
  SHARE_PAGE_PATH,
  validateSocialImage,
} from './social-meta.mjs';
import { publicSettings, renderPublicPage } from './public-pages.mjs';

const environment = loadEnv('production', process.cwd(), 'VITE_');
const settings = publicSettings({ ...loadEnv('production', process.cwd(), ''), ...process.env });
const configuredUrl = process.env.VITE_SUPABASE_URL || environment.VITE_SUPABASE_URL;
const publicSite = siteUrl(process.env.VITE_SITE_URL || environment.VITE_SITE_URL);
validateSocialImage(await readFile(new URL('../public' + SOCIAL_IMAGE_PATH, import.meta.url)));
await build();
for (const pagePath of ['/', SHARE_PAGE_PATH]) {
  const path = new URL(
    '../dist' + (pagePath === '/' ? '/index.html' : '/share.html'),
    import.meta.url,
  );
  await writeFile(path, renderSocialMetadata(await readFile(path, 'utf8'), publicSite, pagePath));
}

// Match the project's actual Auth/Data API host, including custom Supabase domains.
if (configuredUrl) {
  const url = new URL(configuredUrl);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('VITE_SUPABASE_URL must be an HTTP(S) project URL');
  }
  const websocket = new URL(url.origin);
  websocket.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  const path = new URL('../dist/_headers', import.meta.url);
  const headers = await readFile(path, 'utf8');
  await writeFile(
    path,
    headers.replace(
      'https://*.supabase.co wss://*.supabase.co',
      `${url.origin} ${websocket.origin}`,
    ),
  );
}

for (const page of ['privacy', 'terms', 'help']) {
  const path = new URL(`../dist/${page}.html`, import.meta.url);
  await writeFile(path, renderPublicPage(await readFile(path, 'utf8'), settings));
}
