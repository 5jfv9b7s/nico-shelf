export const SITE_TITLE = 'NICO SHELF — あなたの音楽の棚';
export const SITE_DESCRIPTION =
  'ニコニコのマイリストを検索・整理・分析する、自分だけの音楽ライブラリ。';
export const DEFAULT_SITE_URL = 'https://nico-shelf.shiokara-lab.workers.dev/';
export const SOCIAL_IMAGE_PATH = '/og/nico-shelf-v2.png';
export const SHARE_PAGE_PATH = '/share';
const start = '<!-- social-preview:start -->';
const end = '<!-- social-preview:end -->';
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function siteUrl(value = DEFAULT_SITE_URL) {
  const text = value.trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    throw Error('VITE_SITE_URL must be a public HTTPS origin');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    text.includes('\\')
  )
    throw Error(
      'VITE_SITE_URL must be an HTTPS origin without credentials, path, query, or fragment',
    );
  return url.origin + '/';
}
export function socialMetadata(value, pagePath = '/') {
  if (!['/', SHARE_PAGE_PATH].includes(pagePath)) throw Error('Unsupported public sharing page');
  const origin = siteUrl(value),
    url = new URL(pagePath, origin).href,
    image = new URL(SOCIAL_IMAGE_PATH, origin).href;
  const meta = (attribute, name, content) =>
    `<meta ${attribute}="${name}" content="${escape(content)}" />`;
  return [
    start,
    `<link rel="canonical" href="${escape(url)}" />`,
    ...Object.entries({
      'og:type': 'website',
      'og:site_name': 'NICO SHELF',
      'og:locale': 'ja_JP',
      'og:title': SITE_TITLE,
      'og:description': SITE_DESCRIPTION,
      'og:url': url,
      'og:image': image,
      'og:image:secure_url': image,
      'og:image:type': 'image/png',
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': 'NICO SHELF。ミント色の本棚と音符のアイコン、あなたの音楽の棚。',
    }).map(([name, content]) => meta('property', name, content)),
    ...Object.entries({
      'twitter:card': 'summary_large_image',
      'twitter:site': '@5jfv9b7s_1155',
      'twitter:title': SITE_TITLE,
      'twitter:description': SITE_DESCRIPTION,
      'twitter:image': image,
      'twitter:image:alt': 'NICO SHELF — あなたの音楽の棚。検索・整理・分析。',
    }).map(([name, content]) => meta('name', name, content)),
    end,
  ].join('\n');
}
export function renderSocialMetadata(html, value, pagePath = '/') {
  if (
    html.split(start).length !== 2 ||
    html.split(end).length !== 2 ||
    html.indexOf(start) > html.indexOf(end)
  )
    throw Error('Expected one social-preview marker block');
  return (
    html.slice(0, html.indexOf(start)) +
    socialMetadata(value, pagePath) +
    html.slice(html.indexOf(end) + end.length)
  );
}

export function validateSocialImage(image) {
  if (
    image.length < 64 ||
    image.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' ||
    image.readUInt32BE(16) !== 1200 ||
    image.readUInt32BE(20) !== 630 ||
    image.length >= 1000000
  )
    throw Error('Expected a 1200x630 PNG sharing image smaller than 1MB');
}
