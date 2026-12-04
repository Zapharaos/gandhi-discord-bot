// Post-build: emit per-route copies of index.html whose <head> carries their
// own link-preview metadata (Open Graph / Twitter). Discord, WhatsApp, X… read
// the raw HTML and never run the SPA, so the meta tags SeoService sets at
// runtime are invisible to them. nginx serves these files for their routes;
// browsers boot the exact same SPA from them.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SITE = 'https://gandhibot.freits.fr';
const DIST = join(import.meta.dirname, '..', 'dist', 'gandhi-web-ui', 'browser');

const pages = [
  {
    file: 'wrapped.html',
    path: '/wrapped',
    title: 'Gandhi Wrapped — Your year in voice',
    description: 'Hours in voice, longest streak, busiest day and your rank: discover your year on Discord with Gandhi Wrapped.',
    image: '/og-wrapped.png',
    imageAlt: 'Gandhi Wrapped — Your year in voice',
    // Login-gated page: worth a preview, not a search result.
    robots: 'noindex, follow',
  },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Replaces the content of one existing tag, failing loudly if index.html drifted. */
function set(html, pattern, replacement, label) {
  if (!pattern.test(html)) throw new Error(`og-pages: ${label} not found in index.html`);
  return html.replace(pattern, replacement);
}

const index = readFileSync(join(DIST, 'index.html'), 'utf8');

for (const p of pages) {
  const url = SITE + p.path;
  const image = SITE + p.image;
  let html = index;
  html = set(html, /<title>[^<]*<\/title>/, `<title>${esc(p.title)}</title>`, 'title');
  html = set(html, /(<meta name="description" content=")[^"]*/, `$1${esc(p.description)}`, 'description');
  html = set(html, /(<meta name="robots" content=")[^"]*/, `$1${p.robots}`, 'robots');
  html = set(html, /(<link rel="canonical" href=")[^"]*/, `$1${url}`, 'canonical');
  html = set(html, /(<meta property="og:title" content=")[^"]*/, `$1${esc(p.title)}`, 'og:title');
  html = set(html, /(<meta property="og:description" content=")[^"]*/, `$1${esc(p.description)}`, 'og:description');
  html = set(html, /(<meta property="og:url" content=")[^"]*/, `$1${url}`, 'og:url');
  html = set(html, /(<meta property="og:image" content=")[^"]*/, `$1${image}`, 'og:image');
  html = set(html, /(<meta property="og:image:alt" content=")[^"]*/, `$1${esc(p.imageAlt)}`, 'og:image:alt');
  html = set(html, /(<meta name="twitter:title" content=")[^"]*/, `$1${esc(p.title)}`, 'twitter:title');
  html = set(html, /(<meta name="twitter:description" content=")[^"]*/, `$1${esc(p.description)}`, 'twitter:description');
  html = set(html, /(<meta name="twitter:image" content=")[^"]*/, `$1${image}`, 'twitter:image');
  writeFileSync(join(DIST, p.file), html);
  console.log(`og-pages: wrote ${p.file} for ${p.path}`);
}
