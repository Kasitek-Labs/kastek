import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeCumulativeEntitlementDiffs,
  formatTaxSuffix,
  formatUsdMicros,
  formatZarMinor,
} from '../src/lib/billing-data.ts'
import { resolveApiUrl, resolveConsoleConfig } from '../src/lib/config.ts'
import {
  applyDemoCreditPackPurchase,
  applyDemoPlanChange,
  createInitialDemoBillingState,
} from '../src/demo/billing-demo.ts'

test('formats ZAR, USD micro-units, and hides VAT when taxRateBps is 0', () => {
  assert.equal(formatZarMinor(0, 'ZAR'), 'R0')
  assert.match(formatZarMinor(49900, 'ZAR'), /^R\s?499$/)
  assert.match(formatZarMinor(24950, 'ZAR'), /R\s?249[.,]50/)
  assert.equal(formatUsdMicros(10_000_000), '$10.00')
  assert.equal(formatUsdMicros(28_400_000), '$28.40')
  assert.equal(formatTaxSuffix(0, false), '')
  assert.equal(formatTaxSuffix(0, true), '')
  assert.equal(formatTaxSuffix(1500, true), ' incl. VAT')
  assert.equal(formatTaxSuffix(1500, false), ' + VAT')
})

test('resolveApiUrl validates safe HTTP URLs and keeps demo mode isolated', () => {
  assert.equal(resolveApiUrl({}), null)
  assert.equal(resolveApiUrl({ VITE_CONSOLE_API_URL: 'javascript:alert(1)' }), null)
  assert.equal(
    resolveApiUrl({ VITE_CONSOLE_API_URL: 'https://api.example.test///' }),
    'https://api.example.test',
  )
  const demo = resolveConsoleConfig({ VITE_CONSOLE_API_URL: 'https://api.example.test' }, 'demo', 'http://127.0.0.1:5180')
  assert.equal(demo.apiUrl, null)
})

test('computeCumulativeEntitlementDiffs shows only increments above prior tier', () => {
  const state = createInitialDemoBillingState()
  const diffs = computeCumulativeEntitlementDiffs(state.plans)
  const freeDiff = diffs.get('kasitek-free')
  const starterDiff = diffs.get('kasitek-starter')
  const proDiff = diffs.get('kasitek-pro')
  assert.equal(freeDiff?.inheritedFrom, null)
  assert.equal(starterDiff?.inheritedFrom, 'Free')
  assert.equal(proDiff?.inheritedFrom, 'Starter')
  const proKeys = proDiff?.groups.flatMap((group) => group.items.map((item) => item.key)) ?? []
  assert.ok(proKeys.includes('agency.feature.white_label'))
  assert.ok(proKeys.includes('platform.limit.seats'))
  assert.ok(!proKeys.includes('platform.feature.byok'))
  const allDemoKeys = state.plans.flatMap((plan) => plan.entitlements.map((item) => item.key))
  for (const unavailable of [
    'agents.feature.handoff',
    'agents.feature.assignment',
    'agents.feature.analytics',
    'limit.crawl_pages',
    'agency.feature.bulk_templates',
    'limit.agency_agent_commands',
  ])
    assert.ok(!allDemoKeys.includes(unavailable), unavailable)
})

test('demo billing actions schedule downgrades, upgrade immediately, and top up packs', () => {
  const initial = createInitialDemoBillingState()
  const downgraded = applyDemoPlanChange(initial, 'kasitek-starter')
  assert.equal(downgraded.subscription?.planKey, 'kasitek-pro')
  assert.equal(downgraded.subscription?.scheduledPlanKey, 'kasitek-starter')

  const upgraded = applyDemoPlanChange(initial, 'kasitek-scale')
  assert.equal(upgraded.subscription?.planKey, 'kasitek-scale')
  assert.equal(upgraded.subscription?.scheduledPlanKey, null)
  assert.equal(upgraded.wallet.availableMicroUsd, initial.wallet.availableMicroUsd + 75_000_000)

  const toppedUp = applyDemoCreditPackPurchase(initial, 'kasitek-credits-10usd')
  assert.equal(toppedUp.wallet.purchasedMicroUsd, initial.wallet.purchasedMicroUsd + 10_000_000)
  assert.equal(toppedUp.invoices.length, initial.invoices.length + 1)
  assert.equal(toppedUp.invoices[0]?.taxRateBps, 0)
})
