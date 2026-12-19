#!/usr/bin/env node
/**
 * Verifies the public KasiTek documentation build before preview or deployment.
 *
 * Usage:
 *   node scripts/verify-docs.mjs            # build apps/docs, then verify
 *   node scripts/verify-docs.mjs --skip-build
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const docsRoot = join(repository, 'apps/docs');
const distRoot = join(docsRoot, 'dist');
const contentRoot = join(docsRoot, 'src/content/docs');
const helpMap = await import('../packages/docs-help/index.js');
const { legacyGrowthRedirects } = await import('../apps/docs/src/lib/redirects.mjs');

const args = new Set(process.argv.slice(2));
if (!args.has('--skip-build')) {
  execFileSync('pnpm', ['--filter', '@kasitek/docs', 'build'], {
    cwd: repository,
    stdio: 'inherit',
  });
}

const failures = [];
const notes = [];
function fail(message) {
  failures.push(message);
}
function check(condition, message) {
  if (!condition) fail(message);
}

function walk(directory, predicate = () => true) {
  const results = [];
  for (const entry of readdirSync(directory)) {
    const full = join(directory, entry);
    const info = statSync(full);
    if (info.isDirectory()) results.push(...walk(full, predicate));
    else if (predicate(full)) results.push(full);
  }
  return results;
}

function pageFileForPath(pathname) {
  const clean = pathname.replace(/[?#].*$/, '');
  const candidates = clean.endsWith('/')
    ? [join(distRoot, clean, 'index.html'), join(distRoot, clean.slice(0, -1) + '.html')]
    : [join(distRoot, clean), join(distRoot, clean, 'index.html'), join(distRoot, `${clean}.html`)];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
}

check(existsSync(distRoot), 'apps/docs/dist is missing; run the build first.');

// 1. Every Markdown source page has a built HTML page.
const contentFiles = walk(contentRoot, (file) => file.endsWith('.md'));
const expectedRoutes = [];
for (const file of contentFiles) {
  const rel = relative(contentRoot, file).replaceAll('\\', '/');
  const route = rel === 'index.md' ? '/' : `/${rel.replace(/\.md$/, '')}/`.replace(/\/index\/$/, '/');
  expectedRoutes.push(route);
  check(Boolean(pageFileForPath(route)), `Missing built page for ${rel} at ${route}`);
}
check(expectedRoutes.includes('/'), 'Hub page is missing.');
for (const product of ['nexus', 'spectra', 'ripple', 'vessel', 'platform']) {
  check(expectedRoutes.includes(`/${product}/`), `Product landing /${product}/ is missing.`);
}

// 2. Legacy redirects resolve to a real destination page.
for (const [from, to] of Object.entries(legacyGrowthRedirects)) {
  const file = pageFileForPath(from);
  if (!file) {
    fail(`Legacy redirect ${from} was not generated.`);
    continue;
  }
  const html = readFileSync(file, 'utf8');
  check(html.includes(`url=${to}`) || html.includes(`href="${to}"`), `Legacy redirect ${from} does not point to ${to}.`);
  check(Boolean(pageFileForPath(to)), `Legacy redirect ${from} points to missing page ${to}.`);
}
notes.push(`Legacy redirects checked: ${Object.keys(legacyGrowthRedirects).length}`);

// 3. OpenAPI downloads exist and are valid OpenAPI documents.
for (const route of ['/ripple/api/public-v1.openapi.json', '/api/public-v1.openapi.json']) {
  const file = pageFileForPath(route);
  if (!file) {
    fail(`Missing OpenAPI download at ${route}`);
    continue;
  }
  try {
    const document = JSON.parse(readFileSync(file, 'utf8'));
    check(typeof document.openapi === 'string', `${route} is not an OpenAPI document.`);
    check(document.paths && Object.keys(document.paths).length > 0, `${route} has no paths.`);
  } catch (error) {
    fail(`Invalid JSON at ${route}: ${error.message}`);
  }
}

// 4. Internal links and assets resolve in the static build.
const htmlFiles = walk(distRoot, (file) => file.endsWith('.html'));
const redirectFiles = new Set(
  Object.keys(legacyGrowthRedirects).map((from) => pageFileForPath(from)).filter(Boolean),
);
let checkedLinks = 0;
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  const attrs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
  for (const raw of attrs) {
    if (!raw || raw.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
    const decoded = raw.replaceAll('&amp;', '&');
    const base = 'https://docs.kasitek.co.za';
    let url;
    try {
      url = new URL(decoded, `${base}/${relative(distRoot, file).replaceAll('\\', '/')}`);
    } catch {
      fail(`Unparseable link ${decoded} in ${relative(distRoot, file)}`);
      continue;
    }
    if (url.origin !== base) continue;
    checkedLinks += 1;
    const target = url.pathname;
    if (target === '/') {
      check(existsSync(join(distRoot, 'index.html')), `Missing root index linked from ${relative(distRoot, file)}`);
      continue;
    }
    if (!pageFileForPath(target)) {
      // Ignore directory-style links to non-page static files that only exist with a trailing slash.
      fail(`Broken internal link ${raw} in ${relative(distRoot, file)}`);
    }
  }
}
notes.push(`Internal links/assets checked: ${checkedLinks}`);

// 5. Product metadata and visible labels are present on each product page.
const productNames = {
  nexus: 'Nexus',
  spectra: 'Spectra',
  ripple: 'Ripple',
  vessel: 'Vessel',
  platform: 'Platform',
};
for (const file of htmlFiles) {
  const rel = relative(distRoot, file).replaceAll('\\', '/');
  const top = rel.split('/')[0];
  if (!Object.hasOwn(productNames, top)) continue;
  if (redirectFiles.has(file)) continue;
  const html = readFileSync(file, 'utf8');
  check(html.includes(`dataset.product = "${top}"`), `${rel} does not set data-product="${top}".`);
  check(
    html.includes(`name="product" content="${productNames[top]}" data-pagefind-meta="product"`),
    `${rel} is missing the Pagefind product label.`,
  );
}

// 6. Pagefind search index includes old product names (Growth / Evals).
const fragments = walk(join(distRoot, 'pagefind'), (file) => file.endsWith('.pf_fragment'));
check(fragments.length > 0, 'Pagefind fragments are missing; search index was not built.');
let fragmentText = '';
for (const file of fragments) {
  try {
    fragmentText += gunzipSync(readFileSync(file)).toString('utf8');
  } catch {
    fragmentText += readFileSync(file).toString('utf8');
  }
}
check(/growth/i.test(fragmentText), 'Search index does not contain the old name "Growth".');
check(/evals/i.test(fragmentText), 'Search index does not contain the old name "Evals".');
check(fragments.length >= 30, `Search index has unexpectedly few fragments (${fragments.length}).`);

// 7. Public content contains no private content or development credentials.
const forbidden = [
  { pattern: /EVALS_OPERATOR_TOKEN/, label: 'Spectra operator token' },
  { pattern: /KASITEK_DEV_AUTH|x-kasitek-dev|x-kasitek-user|dev-auth/i, label: 'development auth header' },
  { pattern: /localStorage/, label: 'localStorage reference' },
  { pattern: /internal-docs\.kasitek\.co\.za/, label: 'internal docs hostname' },
  { pattern: /BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY/, label: 'private key' },
  { pattern: /\b(?:sk_live|sk_test|ghp_|github_pat_)[A-Za-z0-9_]+/, label: 'credential-like token' },
];
const sourceFiles = walk(contentRoot, (file) => file.endsWith('.md'));
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const { pattern, label } of forbidden) {
    if (pattern.test(text)) fail(`Forbidden public content (${label}) in ${relative(repository, file)}`);
  }
}
for (const file of htmlFiles) {
  if (redirectFiles.has(file)) continue;
  const html = readFileSync(file, 'utf8');
  for (const { pattern, label } of forbidden) {
    // Starlight's own theme bootstrap uses localStorage for the theme preference.
    if (label === 'localStorage reference') continue;
    if (pattern.test(html)) fail(`Forbidden public content (${label}) in ${relative(distRoot, file)}`);
  }
}
// Private paths must not be published.
for (const file of htmlFiles) {
  const rel = relative(distRoot, file).replaceAll('\\', '/');
  check(!/(^|\/)(internal|private|engineering)(\/|$)/i.test(rel), `Private-looking route was published: ${rel}`);
}

// 8. Help topic map resolves against the built site and is privacy-safe.
for (const [product, entry] of Object.entries(helpMap.HELP_MAP)) {
  check(entry.base.startsWith(`/${product}/`), `Help base for ${product} is not scoped to the product.`);
  check(Boolean(pageFileForPath(entry.base)), `Help base for ${product} does not exist in the build.`);
  for (const [topic, path] of Object.entries(entry.topics)) {
    check(path.startsWith(`/${product}/`), `Help topic ${product}/${topic} leaves the product section.`);
    check(Boolean(pageFileForPath(path)), `Help topic ${product}/${topic} points to missing page ${path}.`);
    check(!/[?#]/.test(path), `Help topic ${product}/${topic} must not carry query strings or fragments.`);
    const url = helpMap.docsHelpUrl(product, topic);
    check(url.startsWith(`${helpMap.DOCS_ORIGIN}/${product}/`), `Help URL for ${product}/${topic} is malformed.`);
  }
  check(helpMap.helpTopicPath(product, '__unknown_topic__') === entry.base, `Unknown topic for ${product} does not fall back to its index.`);
}
check(helpMap.helpTopicPath('nexus', 'quickstart') === '/nexus/quickstart/', 'Nexus quickstart help mapping changed.');
check(helpMap.docsHelpUrl('nexus', 'quickstart') === 'https://docs.kasitek.co.za/nexus/quickstart/', 'Docs help URL origin changed.');
check(
  helpMap.vesselClientHelpDestination({ branding: { widgetConfig: { supportUrl: 'https://agency.example/support' } } }) === 'https://agency.example/support',
  'Vessel tenant support URL is not honoured.',
);
check(
  helpMap.vesselClientHelpDestination({ branding: { widgetConfig: { supportEmail: 'help@agency.example' } } }) === 'mailto:help@agency.example',
  'Vessel tenant support email is not honoured.',
);
check(
  helpMap.vesselClientHelpDestination({ branding: { widgetConfig: { supportUrl: 'javascript:alert(1)' } } }) === 'https://docs.kasitek.co.za/vessel/client-help/',
  'Vessel client help accepted an unsafe support URL.',
);

// 9. Apps integrate the shared help map (no local docs URLs).
const appSources = [
  ['products/cloud/web/src/app/nav.tsx', 'nexus'],
  ['apps/evals/web/src/App.tsx', 'spectra'],
  ['products/growth/web/src/components/dashboard/layout-shell.tsx', 'ripple'],
  ['products/agency/web/src/components/agency-shell.tsx', 'vessel'],
];
for (const [file, product] of appSources) {
  const full = join(repository, file);
  if (!existsSync(full)) {
    fail(`Missing app help integration file ${file}`);
    continue;
  }
  const text = readFileSync(full, 'utf8');
  check(text.includes('@kasitek-labs/docs-help'), `${file} does not import the shared help map.`);
  check(text.includes(`'${product}'`) || text.includes(`"${product}"`), `${file} does not scope help to ${product}.`);
}

if (failures.length > 0) {
  console.error(`\nDocumentation verification failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Documentation verification passed: ${htmlFiles.length} HTML files, ${expectedRoutes.length} source routes.`);
for (const note of notes) console.log(`- ${note}`);
