import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createVercelRoutes } from './vercel-output.mjs';
const repository = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const options = { apiOrigin: 'https://backend.example', frontendOrigin: 'https://app.example', growthRoutes: [{ path: '/' }, { path: '/content' }, { path: '/posts/:id' }], preview: true };
const cloudOptions = { apiOrigin: 'https://cloud-api.example', frontendOrigin: 'https://nexus.kasitek.co.za' };
const spectraOptions = { apiOrigin: 'https://spectra-api.example', frontendOrigin: 'https://spectra.kasitek.co.za' };
const backendTransforms = [
  { type: 'request.headers', op: 'delete', target: { key: 'forwarded' } },
  { type: 'request.headers', op: 'delete', target: { key: 'x-kasitek-tenant-host' } },
];
function route(config, path, method = 'GET', host = 'app.example') {
  return config.routes.find(rule => rule.src && new RegExp(`^(?:${rule.src})$`).test(path) && (!rule.methods || rule.methods.includes(method)) && (!rule.has || rule.has.every(condition => condition.type === 'host' && new RegExp(`^(?:${condition.value})$`).test(host))) && !rule.continue);
}
test('browser APIs including organization switching and MCP bypass functions', () => {
  const config = createVercelRoutes('growth', options);
  for (const path of ['/api/social/media', '/api/social/media/upload', '/api/whatsapp/realtime', '/mcp', '/v1/operations', '/oauth/token']) assert.equal(route(config, path, 'POST').dest, 'https://backend.example$1');
  assert.equal(route(config, '/api/orgs/set-active', 'POST').dest, 'https://backend.example$1');
  assert.equal(route(config, '/content').dest, '/__spa-fallback.html');
  assert.equal(route(config, '/posts/abc').dest, '/__spa-fallback.html');
  for (const path of ['/unknown', '/assets/missing.js', '/__spa-fallback.html', '/source.js.map', '/.env', '/analytics/playground']) assert.equal(route(config, path).status, 404, path);
  assert.equal(route(config, '/content', 'POST').status, 405);
});
test('Agency strips client tenant headers and pins its configured public host', () => {
  const config = createVercelRoutes('agency', options);
  const rule = route(config, '/api/tenant/api/partner/auth/callback');
  assert.equal(rule.dest, 'https://backend.example/$1');
  assert.deepEqual(rule.transforms.filter(item => item.target.key === 'x-kasitek-tenant-host'), [
    { type: 'request.headers', op: 'delete', target: { key: 'x-kasitek-tenant-host' } },
    { type: 'request.headers', op: 'set', target: { key: 'x-kasitek-tenant-host' }, args: 'app.example' },
  ]);
  assert.equal(route(config, '/api/tenant/api/me', 'GET', 'unverified-tenant.example').status, 421);
  assert.equal(route(config, '/api/other').status, 404);
});
test('verified Agency wildcard retains each tenant host and denies lookalike or unrelated hosts', () => {
  const config = createVercelRoutes('agency', { ...options, frontendOrigin: 'https://portal.kasitek.co.za', agencyWildcardDomain: '*.portal.kasitek.co.za' });
  for (const host of ['alpha.portal.kasitek.co.za', 'beta-2.portal.kasitek.co.za']) {
    const rule = route(config, '/api/tenant/api/client/me', 'GET', host);
    assert.equal(rule.dest, 'https://backend.example/$1');
    const capturedHost = new RegExp(`^(?:${rule.has[0].value})$`).exec(host).groups.tenantHost;
    assert.equal(capturedHost, host);
    const headers = { 'x-kasitek-tenant-host': 'attacker.example' };
    for (const transform of rule.transforms) {
      if (transform.op === 'delete') delete headers[transform.target.key];
      if (transform.op === 'set') headers[transform.target.key] = transform.args.replace('$tenantHost', capturedHost);
    }
    assert.equal(headers['x-kasitek-tenant-host'], host);
    assert.equal(rule.transforms.some(item => item.target.key === 'x-forwarded-host'), false);
  }
  for (const host of ['evil.example', 'alpha.portal.kasitek.co.za.evil.example', 'alpha.other.kasitek.co.za', '-alpha.portal.kasitek.co.za', 'nested.alpha.portal.kasitek.co.za']) assert.equal(route(config, '/api/tenant/api/client/me', 'GET', host).status, 421, host);
  const canonical = route(config, '/api/tenant/api/partner/me', 'GET', 'portal.kasitek.co.za');
  assert.equal(canonical.transforms.find(item => item.target.key === 'x-kasitek-tenant-host' && item.op === 'set').args, 'portal.kasitek.co.za');
  assert.throws(() => createVercelRoutes('agency', { ...options, agencyWildcardDomain: '*.other.example' }));
});
test('Agency canonical Vessel host keeps legacy portal and wildcard routing with optional legacy redirect', () => {
  const canonical = { ...options, frontendOrigin: 'https://vessel.kasitek.co.za', agencyWildcardDomain: '*.portal.kasitek.co.za', agencyLegacyOrigins: ['https://portal.kasitek.co.za'] };
  const config = createVercelRoutes('agency', canonical);
  for (const host of ['vessel.kasitek.co.za', 'portal.kasitek.co.za']) {
    const rule = route(config, '/api/tenant/api/partner/auth/start', 'GET', host);
    assert.equal(rule.dest, 'https://backend.example/$1');
    assert.deepEqual(rule.transforms.filter(item => item.target.key === 'x-kasitek-tenant-host'), [
      { type: 'request.headers', op: 'delete', target: { key: 'x-kasitek-tenant-host' } },
      { type: 'request.headers', op: 'set', target: { key: 'x-kasitek-tenant-host' }, args: host },
    ]);
  }
  const tenant = route(config, '/api/tenant/api/client/me', 'GET', 'alpha.portal.kasitek.co.za');
  assert.equal(tenant.dest, 'https://backend.example/$1');
  assert.equal(tenant.transforms.find(item => item.target.key === 'x-kasitek-tenant-host' && item.op === 'set').args, '$tenantHost');
  for (const host of ['evil.example', 'alpha.vessel.kasitek.co.za', 'nested.alpha.portal.kasitek.co.za']) assert.equal(route(config, '/api/tenant/api/client/me', 'GET', host).status, 421, host);
  assert.equal(config.routes.some(rule => rule.status === 308), false);

  const redirected = createVercelRoutes('agency', { ...canonical, agencyLegacyRedirect: true });
  const legacyRedirect = redirected.routes.find(rule => rule.status === 308 && rule.has?.[0]?.type === 'host');
  assert.deepEqual(legacyRedirect, {
    src: '/([^.]*)',
    has: [{ type: 'host', value: 'portal\\.kasitek\\.co\\.za' }],
    methods: ['GET', 'HEAD'],
    status: 308,
    headers: { Location: 'https://vessel.kasitek.co.za/$1' },
  });
  assert.equal(route(redirected, '/api/tenant/api/partner/auth/callback', 'GET', 'portal.kasitek.co.za').dest, 'https://backend.example/$1');
  assert.equal(route(redirected, '/login', 'GET', 'alpha.portal.kasitek.co.za').dest, '/index.html');
  assert.throws(() => createVercelRoutes('agency', { ...options, agencyLegacyRedirect: true }), /AGENCY_LEGACY_FRONTEND_ORIGINS/);
  assert.throws(() => createVercelRoutes('agency', { ...canonical, agencyLegacyOrigins: ['https://portal.kasitek.co.za', 'https://portal.kasitek.co.za/'] }), /distinct hosts/);
  assert.throws(() => createVercelRoutes('agency', { ...canonical, agencyWildcardDomain: '*.other.example' }));
});
test('configuration rejects unsafe origins and keeps production HTML private', () => {
  for (const apiOrigin of ['', 'http://backend.example', 'https://user:secret@backend.example', 'https://backend.example/path']) assert.throws(() => createVercelRoutes('growth', { ...options, apiOrigin }));
  const config = createVercelRoutes('agents', { ...options, preview: false });
  assert.equal(config.routes[0].headers['cache-control'], 'no-store');
  assert.equal(config.routes[0].headers['x-robots-tag'], undefined);
  assert.equal(route(config, '/app/agents').dest, '/index.html');
  for (const [path, method] of [['/mcp', 'POST'], ['/oauth/token', 'POST'], ['/.well-known/oauth-authorization-server', 'GET'], ['/.well-known/oauth-protected-resource/mcp', 'GET']]) assert.equal(route(config, path, method).dest, 'https://backend.example$1', path);
});
test('Nexus rewrites API, health, discovery and public v1 paths without SPA fallback', () => {
  const config = createVercelRoutes('cloud', cloudOptions);
  for (const [path, method] of [
    ['/api', 'GET'],
    ['/api/auth/login', 'GET'],
    ['/api/auth/callback', 'GET'],
    ['/api/v1/workspaces', 'POST'],
    ['/api/v1/workspaces/ws/inference', 'GET'],
    ['/health', 'GET'],
    ['/.well-known/nexus/configuration', 'GET'],
    ['/.well-known/nexus/jwks.json', 'GET'],
    ['/v1/inference/models', 'GET'],
    ['/v1/inference/chat/completions', 'POST'],
    ['/v1/search', 'POST'],
  ]) {
    const rule = route(config, path, method);
    assert.equal(rule.dest, 'https://cloud-api.example$1', path);
    assert.equal(new RegExp(`^(?:${rule.src})$`).exec(path)[1], path);
    assert.deepEqual(rule.transforms, backendTransforms);
  }
  assert.equal(route(config, '/overview').dest, '/index.html');
  assert.equal(route(config, '/settings/connections/connect').dest, '/index.html');
  for (const path of ['/unknown.dot', '/assets/missing.js', '/source.js.map', '/.env']) assert.equal(route(config, path).status, 404, path);
  assert.equal(route(config, '/overview', 'POST').status, 405);
  assert.ok(config.routes.some(rule => rule.src === '/assets/.*' && rule.continue && rule.headers['cache-control'] === 'public, max-age=31536000, immutable'));
});

test('Spectra rewrites API, SSE, health and pairing discovery without SPA fallback', () => {
  const config = createVercelRoutes('spectra', spectraOptions);
  for (const [path, method] of [
    ['/api', 'GET'],
    ['/api/auth/login', 'GET'],
    ['/api/telemetry', 'GET'],
    ['/api/workspaces/ws/runners/r1/pairing-token', 'POST'],
    ['/api/workspaces/ws/runs/r1/events', 'GET'],
    ['/health', 'GET'],
    ['/.well-known/spectra-server-pairing', 'GET'],
    ['/.well-known/spectra-server-pairing/jwks', 'GET'],
  ]) {
    const rule = route(config, path, method);
    assert.equal(rule.dest, 'https://spectra-api.example$1', path);
    assert.equal(new RegExp(`^(?:${rule.src})$`).exec(path)[1], path);
    assert.deepEqual(rule.transforms, backendTransforms);
  }
  for (const path of ['/login', '/settings/connections', '/workspaces/ws/runs/r1']) assert.equal(route(config, path).dest, '/index.html', path);
  for (const path of ['/assets/missing.js', '/source.js.map', '/.env']) assert.equal(route(config, path).status, 404, path);
  assert.equal(route(config, '/login', 'POST').status, 405);
  assert.ok(config.routes.some(rule => rule.src === '/assets/.*' && rule.continue && rule.headers['cache-control'] === 'public, max-age=31536000, immutable'));
});

test('Console serves callback and nested SPA routes while rejecting API and absent assets', () => {
  const config = createVercelRoutes('console', {});
  for (const path of ['/', '/callback', '/subscriptions', '/members/invitations']) assert.equal(route(config, path).dest, '/index.html', path);
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    for (const path of ['/api', '/api/v1/session', '/api/auth/login']) assert.equal(route(config, path, method).status, 404, `${method} ${path}`);
  }
  for (const path of ['/assets/missing.js', '/source.js.map', '/.env', '/.well-known/openid-configuration']) assert.equal(route(config, path).status, 404, path);
  assert.equal(route(config, '/callback', 'POST').status, 405);
  assert.equal(config.routes.some(rule => typeof rule.dest === 'string' && /^https?:/.test(rule.dest)), false);
  assert.doesNotThrow(() => createVercelRoutes('console', { frontendOrigin: 'https://console.kasitek.co.za', apiOrigin: 'http://ignored.example' }));
});

test('Demo serves offline SPA routes with no backend or API rewrite', () => {
  const config = createVercelRoutes('demo', {});
  for (const path of ['/', '/growth', '/growth/pricing', '/agency', '/agency/clients/example']) assert.equal(route(config, path).dest, '/index.html', path);
  for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    for (const path of ['/api', '/api/v1/demo', '/api/health']) assert.equal(route(config, path, method).status, 404, `${method} ${path}`);
  }
  for (const path of ['/assets/missing.js', '/source.js.map', '/.env', '/.well-known/openid-configuration']) assert.equal(route(config, path).status, 404, path);
  assert.equal(route(config, '/growth/pricing', 'POST').status, 405);
  assert.equal(config.routes.some(rule => typeof rule.dest === 'string' && /^https?:/.test(rule.dest)), false);
  assert.equal(config.routes.some(rule => /lab/i.test(String(rule.dest ?? ''))), false);
});

test('new clients require named HTTPS backend origins and keep previews noindex', () => {
  assert.throws(() => createVercelRoutes('cloud', { frontendOrigin: 'https://nexus.example' }), /CLOUD_API_PROXY_TARGET is required/);
  assert.throws(() => createVercelRoutes('cloud', { apiOrigin: 'https://cloud-api.example' }), /FRONTEND_URL is required/);
  for (const apiOrigin of ['http://cloud-api.example', 'https://user:pass@cloud-api.example', 'https://cloud-api.example/path', 'https://cloud-api.example?x=1']) {
    assert.throws(() => createVercelRoutes('cloud', { ...cloudOptions, apiOrigin }), /CLOUD_API_PROXY_TARGET must be an HTTPS origin/);
  }
  assert.throws(() => createVercelRoutes('cloud', { ...cloudOptions, frontendOrigin: 'http://nexus.example' }), /FRONTEND_URL must be an HTTPS origin/);
  assert.throws(() => createVercelRoutes('spectra', { frontendOrigin: 'https://spectra.example' }), /SPECTRA_API_PROXY_TARGET is required/);
  assert.throws(() => createVercelRoutes('spectra', { apiOrigin: 'https://spectra-api.example' }), /FRONTEND_URL is required/);
  for (const apiOrigin of ['http://spectra-api.example', 'https://user:pass@spectra-api.example', 'https://spectra-api.example/path']) {
    assert.throws(() => createVercelRoutes('spectra', { ...spectraOptions, apiOrigin }), /SPECTRA_API_PROXY_TARGET must be an HTTPS origin/);
  }
  assert.throws(() => createVercelRoutes('console', { frontendOrigin: 'http://console.example' }), /FRONTEND_URL must be an HTTPS origin/);
  assert.throws(() => createVercelRoutes('demo', { frontendOrigin: 'https://demo.example/path' }), /FRONTEND_URL must be an HTTPS origin/);
  for (const [product, productOptions] of [['cloud', cloudOptions], ['spectra', spectraOptions], ['console', {}], ['demo', {}]]) {
    const preview = createVercelRoutes(product, { ...productOptions, preview: true });
    assert.deepEqual(preview.routes[0].headers, {
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    });
    const production = createVercelRoutes(product, { ...productOptions, preview: false });
    assert.deepEqual(production.routes[0].headers, {
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'cache-control': 'no-store',
    });
    const fallback = route(production, product === 'console' ? '/callback' : product === 'demo' ? '/growth/pricing' : '/overview');
    assert.equal(fallback.dest, '/index.html', product);
    assert.equal(fallback.headers['cache-control'], 'no-store', product);
  }
});

test('checked-in Vercel configs build the new clients from the frozen workspace without Git deployment', () => {
  const configs = {
    'products/cloud/web/vercel.json': {
      install: 'cd ../../.. && corepack pnpm install --frozen-lockfile',
      build: 'cd ../../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/cloud-web build && node scripts/hosting/vercel-output.mjs cloud',
    },
    'products/spectra/web/vercel.json': {
      install: 'cd ../../.. && corepack pnpm install --frozen-lockfile',
      build: 'cd ../../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/spectra-web build && node scripts/hosting/vercel-output.mjs spectra',
    },
    'apps/console/vercel.json': {
      install: 'cd ../.. && corepack pnpm install --frozen-lockfile',
      build: 'cd ../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/console build && node scripts/hosting/vercel-output.mjs console',
    },
    'apps/demo/vercel.json': {
      install: 'cd ../.. && corepack pnpm install --frozen-lockfile',
      build: 'cd ../.. && corepack pnpm build:shared && corepack pnpm --filter @kasitek/demo build && node scripts/hosting/vercel-output.mjs demo',
    },
  };
  for (const [path, expected] of Object.entries(configs)) {
    const config = JSON.parse(readFileSync(join(repository, path), 'utf8'));
    assert.equal(config.$schema, 'https://openapi.vercel.sh/vercel.json', path);
    assert.equal(config.framework, null, path);
    assert.equal(config.installCommand, expected.install, path);
    assert.equal(config.buildCommand, expected.build, path);
    assert.deepEqual(config.git, { deploymentEnabled: false }, path);
  }
  assert.doesNotMatch(configs['apps/demo/vercel.json'].build, /--mode(?:=|\s+)lab\b|\bdev:lab\b/);
  assert.doesNotMatch(configs['apps/demo/vercel.json'].build, /node_modules|lab/);
  assert.doesNotMatch(configs['apps/console/vercel.json'].build, /--mode(?:=|\s+)demo\b|\bdemo\b/);
});
