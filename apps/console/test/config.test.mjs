import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_OIDC_SCOPE,
  PRODUCT_DEFAULTS,
  isSafeHttpUrl,
  normalizeBaseUrl,
  resolveConsoleConfig,
  resolveOidcConfig,
  resolveProductUrl,
  resolveProducts,
} from '../src/lib/config.ts'

test('products default to the four independent official domains', () => {
  const products = resolveProducts({})
  assert.deepEqual(
    products.map((product) => [product.id, product.url]),
    [
      ['nexus', 'https://nexus.kasitek.co.za'],
      ['spectra', 'https://spectra.kasitek.co.za'],
      ['ripple', 'https://ripple.kasitek.co.za'],
      ['vessel', 'https://vessel.kasitek.co.za'],
    ],
  )
  assert.equal(products.length, PRODUCT_DEFAULTS.length)
  for (const product of products) {
    assert.ok(isSafeHttpUrl(product.url))
  }
})

test('product domains are configurable with trailing slash normalization', () => {
  const products = resolveProducts({
    VITE_CONSOLE_NEXUS_URL: 'https://nexus.example.test/console/',
    VITE_CONSOLE_RIPPLE_URL: 'http://127.0.0.1:4310',
  })
  const byId = Object.fromEntries(products.map((product) => [product.id, product.url]))
  assert.equal(byId.nexus, 'https://nexus.example.test/console')
  assert.equal(byId.ripple, 'http://127.0.0.1:4310')
  assert.equal(byId.spectra, 'https://spectra.kasitek.co.za')
  assert.equal(byId.vessel, 'https://vessel.kasitek.co.za')
})

test('unsafe product URL overrides fall back to the safe default', () => {
  const unsafe = [
    'javascript:alert(1)',
    'data:text/html,hi',
    '//evil.example.test',
    'https://user:pass@evil.example.test',
    'https://evil.example.test\\@good.example.test',
    'not a url',
    '',
  ]
  for (const value of unsafe) {
    assert.equal(isSafeHttpUrl(value), false, value)
    assert.equal(
      resolveProductUrl(value, 'https://nexus.kasitek.co.za'),
      'https://nexus.kasitek.co.za',
    )
  }
  assert.equal(isSafeHttpUrl('ftp://example.test'), false)
  assert.equal(isSafeHttpUrl('https://example.test/path?x=1'), true)
  assert.equal(normalizeBaseUrl(' https://example.test/path/// '), 'https://example.test/path')
})

test('OIDC configuration fails closed when required public settings are missing', () => {
  const result = resolveOidcConfig({}, 'http://127.0.0.1:5180')
  assert.equal(result.config, null)
  assert.deepEqual(result.missing, ['VITE_OIDC_AUTHORITY', 'VITE_OIDC_CLIENT_ID'])
})

test('OIDC configuration rejects unsafe authority and redirect URLs', () => {
  const badAuthority = resolveOidcConfig(
    { VITE_OIDC_AUTHORITY: 'javascript:alert(1)', VITE_OIDC_CLIENT_ID: 'console' },
    'http://127.0.0.1:5180',
  )
  assert.equal(badAuthority.config, null)
  assert.ok(badAuthority.missing.includes('VITE_OIDC_AUTHORITY'))

  const badRedirect = resolveOidcConfig(
    {
      VITE_OIDC_AUTHORITY: 'http://localhost:4444',
      VITE_OIDC_CLIENT_ID: 'console',
      VITE_OIDC_REDIRECT_URI: 'https://user:pass@evil.test/callback',
      VITE_OIDC_POST_LOGOUT_REDIRECT_URI: 'javascript:alert(1)',
    },
    'http://127.0.0.1:5180',
  )
  assert.equal(badRedirect.config, null)
  assert.deepEqual(badRedirect.missing, [
    'VITE_OIDC_REDIRECT_URI',
    'VITE_OIDC_POST_LOGOUT_REDIRECT_URI',
  ])
})

test('OIDC configuration builds a public browser PKCE configuration', () => {
  const result = resolveOidcConfig(
    {
      VITE_OIDC_AUTHORITY: ' http://localhost:4444/ ',
      VITE_OIDC_CLIENT_ID: ' console-public ',
    },
    'http://127.0.0.1:5180/console/',
  )
  assert.deepEqual(result.missing, [])
  assert.deepEqual(result.config, {
    authority: 'http://localhost:4444',
    clientId: 'console-public',
    redirectUri: 'http://127.0.0.1:5180/console/callback',
    postLogoutRedirectUri: 'http://127.0.0.1:5180/console',
    scope: DEFAULT_OIDC_SCOPE,
  })
})

test('demo mode never enables OIDC and production mode never falls back to demo', () => {
  const demo = resolveConsoleConfig(
    { VITE_OIDC_AUTHORITY: 'http://localhost:4444', VITE_OIDC_CLIENT_ID: 'console' },
    'demo',
    'http://127.0.0.1:5180',
  )
  assert.equal(demo.mode, 'demo')
  assert.equal(demo.oidc, null)
  assert.deepEqual(demo.missingOidc, [])

  const production = resolveConsoleConfig({}, 'production', 'http://127.0.0.1:5180')
  assert.equal(production.mode, 'production')
  assert.equal(production.oidc, null)
  assert.ok(production.missingOidc.length > 0)

  const developmentWithoutConfig = resolveConsoleConfig({}, 'development', 'http://127.0.0.1:5180')
  assert.equal(developmentWithoutConfig.mode, 'production')
  assert.equal(developmentWithoutConfig.oidc, null)
})
