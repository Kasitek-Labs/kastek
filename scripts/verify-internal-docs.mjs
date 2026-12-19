#!/usr/bin/env node
/**
 * Verifies the private KasiTek internal documentation build before preview or deployment.
 *
 * Usage:
 *   node scripts/verify-internal-docs.mjs            # build @kasitek/internal-docs, then verify
 *   node scripts/verify-internal-docs.mjs --skip-build
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const siteRoot = join(repository, 'products/growth/docs/internal-site');
const contentRoot = join(repository, 'products/growth/docs/internal');
const distRoot = join(siteRoot, 'dist');
const origin = 'https://internal-docs.kasitek.co.za';

const args = new Set(process.argv.slice(2));
if (!args.has('--skip-build')) {
  execFileSync('pnpm', ['--filter', '@kasitek/internal-docs', 'build'], {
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
  if (clean === '/' || clean === '') return join(distRoot, 'index.html');
  if (clean.endsWith('/')) return join(distRoot, clean, 'index.html');
  const direct = join(distRoot, clean);
  if (existsSync(direct) && statSync(direct).isFile()) return direct;
  return join(distRoot, clean, 'index.html');
}

function routeIdFor(relativeFile, text) {
  const frontmatter = text.match(/^---\n([\s\S]*?)\n---/);
  const slug = frontmatter?.[1].match(/^slug:\s*(.+)$/m)?.[1]?.trim().replace(/^['"]|['"]$/g, '');
  if (slug) return slug.replace(/^\/+|\/+$/g, '') || 'index';
  return relativeFile.replace(/\.md$/, '').replace(/(^|\/)README$/, '$1index');
}

check(existsSync(distRoot), 'products/growth/docs/internal-site/dist is missing; run the build first.');

// 1. Every Markdown source page maps to a built route, preserving legacy slugs.
const contentFiles = walk(contentRoot, (file) => file.endsWith('.md'));
const expectedRoutes = [];
for (const file of contentFiles) {
  const rel = relative(contentRoot, file).replaceAll('\\', '/');
  const routeId = routeIdFor(rel, readFileSync(file, 'utf8'));
  const route = routeId === 'index' ? '/' : `/${routeId}/`;
  expectedRoutes.push(route);
  const built = pageFileForPath(route);
  check(existsSync(built), `Missing built page for ${rel} at ${route}`);
}
for (const route of ['/', '/architecture/', '/contracts/', '/development/', '/access-control/']) {
  check(expectedRoutes.includes(route), `Expected route ${route} is missing from the content mapping.`);
}
notes.push(`Source routes checked: ${expectedRoutes.length}`);

// 2. Every built page renders one H1 and the KasiTek Labs header logo.
const htmlFiles = walk(distRoot, (file) => file.endsWith('.html'));
const pageFiles = htmlFiles.filter((file) => relative(distRoot, file) !== '404.html');
check(pageFiles.length >= expectedRoutes.length, `Expected at least ${expectedRoutes.length} pages, found ${pageFiles.length}.`);
for (const file of pageFiles) {
  const rel = relative(distRoot, file).replaceAll('\\', '/');
  const html = readFileSync(file, 'utf8');
  const h1Count = (html.match(/<h1\b/g) ?? []).length;
  check(h1Count === 1, `${rel} has ${h1Count} H1 headings; expected exactly one.`);
  check(html.includes('/logo.png'), `${rel} is missing the KasiTek Labs header logo.`);
  check((html.match(/class="brand-logo"/g) ?? []).length === 1, `${rel} must render exactly one KasiTek Labs logo.`);
  check(html.includes('KasiTek'), `${rel} is missing the KasiTek Labs wordmark.`);
}
check(existsSync(join(distRoot, 'logo.png')), 'Built site is missing /logo.png.');
check(existsSync(join(distRoot, 'favicon.svg')), 'Built site is missing /favicon.svg.');
notes.push(`HTML pages checked: ${pageFiles.length}`);

// 3. Internal links, assets and fragments resolve in the static build.
let checkedLinks = 0;
let checkedFragments = 0;
for (const file of htmlFiles) {
  const html = readFileSync(file, 'utf8');
  const attrs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
  for (const raw of attrs) {
    if (!raw || /^(?:https?:|mailto:|tel:|data:|javascript:)/i.test(raw)) continue;
    if (raw.startsWith('#')) {
      checkedFragments += 1;
      const fragment = decodeURIComponent(raw.slice(1));
      if (fragment) {
        check(
          html.includes(`id="${fragment}"`) || html.includes(`name="${fragment}"`),
          `Broken same-page fragment ${raw} in ${relative(distRoot, file)}`,
        );
      }
      continue;
    }
    const decoded = raw.replaceAll('&amp;', '&');
    const base = `${origin}/${relative(distRoot, file).replaceAll('\\', '/')}`;
    let url;
    try {
      url = new URL(decoded, base);
    } catch {
      fail(`Unparseable link ${decoded} in ${relative(distRoot, file)}`);
      continue;
    }
    if (url.origin !== origin) continue;
    checkedLinks += 1;
    const target = pageFileForPath(url.pathname);
    if (!existsSync(target) || !statSync(target).isFile()) {
      fail(`Broken internal link ${raw} in ${relative(distRoot, file)}`);
      continue;
    }
    if (url.hash && target.endsWith('.html')) {
      checkedFragments += 1;
      const fragment = decodeURIComponent(url.hash.slice(1));
      const targetHtml = readFileSync(target, 'utf8');
      check(
        targetHtml.includes(`id="${fragment}"`) || targetHtml.includes(`name="${fragment}"`),
        `Broken fragment ${raw} in ${relative(distRoot, file)}`,
      );
    }
    if (url.pathname.endsWith('.md')) {
      fail(`Unrewritten Markdown link ${raw} in ${relative(distRoot, file)}`);
    }
  }
}
notes.push(`Internal links/assets checked: ${checkedLinks}`);
notes.push(`Link fragments checked: ${checkedFragments}`);

// 4. Pagefind search index was built and contains representative private content.
const fragments = walk(join(distRoot, 'pagefind'), (file) => file.endsWith('.pf_fragment'));
check(fragments.length >= 30, `Pagefind index has unexpectedly few fragments (${fragments.length}).`);
let fragmentText = '';
for (const file of fragments) {
  try {
    fragmentText += gunzipSync(readFileSync(file)).toString('utf8');
  } catch {
    fragmentText += readFileSync(file).toString('utf8');
  }
}
for (const needle of [
  'Workspace access and billing',
  'target architecture for the complete Kasitek platform',
  'Central billing service',
  'Connection Failure Runbook',
]) {
  check(fragmentText.toLowerCase().includes(needle.toLowerCase()), `Search index is missing "${needle}".`);
}
notes.push(`Pagefind fragments checked: ${fragments.length}`);

// 5. Sitemap covers the private origin and key routes.
const sitemap = join(distRoot, 'sitemap-0.xml');
check(existsSync(join(distRoot, 'sitemap-index.xml')), 'sitemap-index.xml is missing.');
check(existsSync(sitemap), 'sitemap-0.xml is missing.');
if (existsSync(sitemap)) {
  const xml = readFileSync(sitemap, 'utf8');
  check(xml.includes(`${origin}/`), 'Sitemap is missing the internal docs origin.');
  check(xml.includes(`${origin}/architecture/`), 'Sitemap is missing /architecture/.');
  check(xml.includes(`${origin}/runbooks/admin-operations/`), 'Sitemap is missing a runbook route.');
}

if (failures.length > 0) {
  console.error(`\nInternal documentation verification failed (${failures.length}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Internal documentation verification passed: ${pageFiles.length} pages, ${expectedRoutes.length} source routes.`);
for (const note of notes) console.log(`- ${note}`);
