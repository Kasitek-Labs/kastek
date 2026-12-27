import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const roots = {
  growth: 'products/growth/web',
  agents: 'products/agents/web',
  agency: 'products/agency/web',
  cloud: 'products/cloud/web',
  spectra: 'products/spectra/web',
  console: 'apps/console',
  demo: 'apps/demo',
};
const backendEnv = {
  growth: 'CORE_API_BASE_URL',
  agents: 'AGENTS_API_PROXY_TARGET',
  agency: 'TENANT_BACKEND_URL',
  cloud: 'CLOUD_API_PROXY_TARGET',
  spectra: 'SPECTRA_API_PROXY_TARGET',
};
const apiSources = {
  growth: '(/api(?:/.*)?|/v1(?:/.*)?|/mcp|/oauth/(?:authorize|register|token|revoke))',
  agents: '(/api(?:/.*)?|/mcp|/oauth/(?:authorize|register|token|revoke)|/\\.well-known/oauth-(?:authorization-server|protected-resource)(?:/mcp)?)',
  agency: '/api/tenant(?:/(.*))?',
  cloud: '(/api(?:/.*)?|/health|/\\.well-known/nexus(?:/.*)?|/v1(?:/.*)?)',
  spectra: '(/api(?:/.*)?|/health|/\\.well-known/spectra-server-pairing(?:/.*)?)',
};
function origin(value, name) {
  if (!value) throw Error(`${name} is required`);
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw Error(`${name} must be an HTTPS origin`);
  return url;
}
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const header = (key, args) => ({ type: 'request.headers', op: args === undefined ? 'delete' : 'set', target: { key }, ...(args === undefined ? {} : { args }) });

export function createVercelRoutes(product, {
  apiOrigin,
  frontendOrigin,
  growthRoutes = [],
  preview = true,
  agencyWildcardDomain,
  agencyLegacyOrigins = [],
  agencyLegacyRedirect = false,
}) {
  if (!roots[product]) throw Error('Unknown frontend');
  const source = apiSources[product];
  const api = source ? origin(apiOrigin, backendEnv[product] ?? 'API origin') : null;
  const frontend = source
    ? origin(frontendOrigin, 'FRONTEND_URL')
    : frontendOrigin
      ? origin(frontendOrigin, 'FRONTEND_URL')
      : null;
  const legacy = product === 'agency'
    ? agencyLegacyOrigins.map(value => origin(value, 'AGENCY_LEGACY_FRONTEND_ORIGINS'))
    : [];
  if (product === 'agency') {
    const hosts = [frontend.hostname, ...legacy.map(item => item.hostname)];
    if (new Set(hosts).size !== hosts.length) throw Error('Agency frontend origins must use distinct hosts');
    if (agencyLegacyRedirect && !legacy.length) throw Error('Agency legacy redirect requires AGENCY_LEGACY_FRONTEND_ORIGINS');
  }
  const routes = [{ src: '/.*', headers: { 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin', 'cache-control': 'no-store', ...(preview ? { 'x-robots-tag': 'noindex, nofollow' } : {}) }, continue: true }];
  const transforms = [header('forwarded'), header('x-kasitek-tenant-host')];
  if (product === 'agency' && agencyWildcardDomain) {
    const allowedHosts = [frontend.hostname, ...legacy.map(item => item.hostname)];
    const wildcardHost = typeof agencyWildcardDomain === 'string' && agencyWildcardDomain.startsWith('*.')
      ? agencyWildcardDomain.slice(2)
      : null;
    if (!wildcardHost || !allowedHosts.includes(wildcardHost) || frontend.port || legacy.some(item => item.port))
      throw Error('AGENCY_VERIFIED_WILDCARD_DOMAIN must match a configured frontend host');
    const tenantHost = `[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.${escape(wildcardHost)}`;
    // Bind tenant routing to the matched public host, independent of upstream forwarding headers.
    routes.push({ src: source, dest: `${api.origin}/$1`, has: [{ type: 'host', value: `(?<tenantHost>${tenantHost})` }], transforms: [...transforms, header('x-forwarded-proto', 'https'), header('x-kasitek-tenant-host', '$tenantHost')] });
  }
  if (product === 'agency') {
    for (const host of [frontend.host, ...legacy.map(item => item.host)]) {
      routes.push({
        src: source,
        dest: `${api.origin}/$1`,
        has: [{ type: 'host', value: escape(host) }],
        transforms: [...transforms, header('x-kasitek-tenant-host', host), header('x-forwarded-proto', 'https')],
      });
    }
  } else if (source) {
    routes.push({ src: source, dest: `${api.origin}$1`, transforms });
  }
  if (product === 'agency') routes.push({ src: '/api/tenant(?:/.*)?', status: 421 });
  routes.push({ src: '/api(?:/.*)?', status: 404 });
  if (product === 'growth') {
    routes.push({ src: '/analytics/playground/*', status: 404 }, { src: '/__spa-fallback\\.html', status: 404 });
    const redirects = { about: '/about', 'data-deletion': '/data-deletion', demo: '/demo', 'get-quote': '/get-quote', 'meta-business-platform': '/meta-business-platform', pricing: '/pricing', pricing1: '/pricing', 'privacy-policy': '/privacy-policy', terms: '/terms', waitlist: '/waitlist', 'early-access': '/early-access', fliers: '', solutions: '' };
    for (const [from, to] of Object.entries(redirects)) routes.push({ src: `/${from}/*`, status: 308, headers: { Location: `https://kasitek.co.za${to}` } });
    routes.push({ src: '/solutions/.*', status: 308, headers: { Location: 'https://kasitek.co.za' } });
    routes.push({ src: '/sw\\.js', headers: { 'service-worker-allowed': '/' }, continue: true });
  }
  routes.push({ src: '/(?:.*\\.map|(?:.*/)?\\.[^/]+(?:/.*)?)', status: 404 });
  routes.push({ src: '/assets/.*', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true });
  routes.push({ src: '/.*', methods: ['POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], status: 405 });
  if (product === 'agency' && agencyLegacyRedirect) {
    for (const legacyOrigin of legacy) {
      routes.push({
        src: '/([^.]*)',
        has: [{ type: 'host', value: escape(legacyOrigin.host) }],
        methods: ['GET', 'HEAD'],
        status: 308,
        headers: { Location: `${frontend.origin}/$1` },
      });
    }
  }
  routes.push({ handle: 'filesystem' });
  routes.push({ src: '/assets/.*', status: 404 });
  if (product === 'growth') {
    for (const { path } of growthRoutes) {
      if (path === '/' || path === '/analytics/playground') continue;
      const pattern = path.split('/').map(part => part.startsWith(':') ? '[^/]+' : escape(part)).join('/');
      routes.push({ src: `${pattern}/*`, methods: ['GET', 'HEAD'], dest: '/__spa-fallback.html', headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });
    }
  } else routes.push({ src: '/[^.]*', methods: ['GET', 'HEAD'], dest: '/index.html', headers: { 'cache-control': 'no-store' } });
  routes.push({ src: '/.*', status: 404 });
  return { version: 3, routes };
}

async function assertBuildScript(product, root) {
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  const build = manifest.scripts?.build;
  if (typeof build !== 'string') throw Error(`Missing build script for ${product}`);
  if (product === 'demo' && (/\bdev:lab\b|--mode(?:=|\s+)lab\b/.test(build))) {
    throw Error('@kasitek/demo production build must not select Lab mode');
  }
  if (product === 'console' && /--mode(?:=|\s+)demo\b/.test(build)) {
    throw Error('@kasitek/console production build must not select demo mode');
  }
}

export async function packageVercelOutput(product, env = process.env) {
  if (!roots[product]) throw Error(`Choose one of: ${Object.keys(roots).join(', ')}`);
  const root = join(repository, roots[product]);
  await assertBuildScript(product, root);
  const output = join(root, '.vercel/output');
  const apiOrigin = backendEnv[product] ? env[backendEnv[product]] : undefined;
  const frontendOrigin = env.FRONTEND_URL;
  const contract = product === 'growth' ? JSON.parse(await readFile(join(root, 'scripts/route-contract.json'), 'utf8')) : { routes: [] };
  const agencyLegacyOrigins = (env.AGENCY_LEGACY_FRONTEND_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean);
  const config = createVercelRoutes(product, {
    apiOrigin,
    frontendOrigin,
    growthRoutes: contract.routes,
    preview: env.VERCEL_ENV !== 'production',
    agencyWildcardDomain: env.AGENCY_VERIFIED_WILDCARD_DOMAIN,
    agencyLegacyOrigins,
    agencyLegacyRedirect: env.AGENCY_LEGACY_REDIRECT_TO_CANONICAL === 'true',
  });
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  await cp(join(root, product === 'growth' ? 'build/client' : 'dist'), join(output, 'static'), {
    recursive: true,
    filter: source => !source.split('/').some(part => part.startsWith('.') || part.endsWith('.map')),
  });
  await writeFile(join(output, 'config.json'), JSON.stringify(config, null, 2) + '\n');
  return output;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log(await packageVercelOutput(process.argv[2]));
