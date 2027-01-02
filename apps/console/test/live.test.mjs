import test from 'node:test'
import assert from 'node:assert/strict'
import {
  computeCumulativeEntitlementDiffs,
  createConsoleApiClient,
  currentPlanHasCreditTopups,
  exchangeConsoleSession,
  revokeConsoleSession,
  validateOrganisationName,
} from '../src/lib/billing-data.ts'
import { resolveOrganizationId } from '../src/lib/org-selection.ts'

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('deep-linked organizations require a verified membership and never fall back', () => {
  const result = {
    orgs: [{ id: 'org-a' }, { id: 'org-b' }],
    activeOrgId: 'org-a',
  }
  assert.equal(
    resolveOrganizationId(result, {
      requestedOrgId: 'local-workspace-id',
      storedOrgId: 'org-b',
    }),
    null,
  )
  assert.equal(
    resolveOrganizationId(result, {
      requestedOrgId: 'agency_partner:prt_1',
      storedOrgId: 'org-b',
    }),
    null,
  )
  assert.equal(
    resolveOrganizationId(result, {
      requestedOrgId: 'org-b',
      storedOrgId: 'org-a',
    }),
    'org-b',
  )
  assert.equal(
    resolveOrganizationId(result, {
      requestedOrgId: null,
      storedOrgId: 'org-b',
    }),
    'org-b',
  )
  assert.equal(
    resolveOrganizationId(result, {
      requestedOrgId: 'org-not-verified',
      preferredOrgId: 'org-a',
      storedOrgId: 'org-b',
    }),
    'org-a',
  )
})

test('credit top-ups follow the effective current entitlement snapshot and fail closed', () => {
  // Free with a scoped MANUAL true override is effective in the server snapshot.
  assert.equal(
    currentPlanHasCreditTopups({
      effectiveFeatures: { 'platform.feature.credit_topups': true },
    }),
    true,
  )
  // Paid with a MANUAL false override stays hidden even if the catalog plan says true.
  assert.equal(
    currentPlanHasCreditTopups({
      effectiveFeatures: { 'platform.feature.credit_topups': false },
    }),
    false,
  )
  // Read-only / expired access is already denied by the server snapshot.
  assert.equal(currentPlanHasCreditTopups({ effectiveFeatures: {} }), false)
  // Only strict boolean true allows purchase.
  for (const value of [1, 'true', null, undefined, {}]) {
    assert.equal(
      currentPlanHasCreditTopups({
        effectiveFeatures: { 'platform.feature.credit_topups': value },
      }),
      false,
    )
  }
  // A pinned older plan is honored from the snapshot, never a plans list lookup.
  assert.equal(
    currentPlanHasCreditTopups({
      effectiveFeatures: { 'platform.feature.credit_topups': true },
      plans: [{ key: 'kasitek-pro', entitlements: [
        { key: 'platform.feature.credit_topups', kind: 'feature', value: false, available: true },
      ] }],
      subscription: { planKey: 'kasitek-pro' },
    }),
    true,
  )
})

test('plan comparison omits catalog capabilities marked unavailable', () => {
  const diffs = computeCumulativeEntitlementDiffs([
    {
      key: 'kasitek-pro',
      name: 'Pro',
      description: null,
      currency: 'ZAR',
      amountMinor: 129900,
      taxRateBps: 0,
      taxInclusive: false,
      grossAmountMinor: 129900,
      creditsPerPeriodMicroUsd: 25000000,
      checkoutReady: true,
      entitlements: [
        {
          key: 'agency.feature.bulk_templates',
          product: 'agency',
          name: 'Bulk workspace templates',
          kind: 'feature',
          value: true,
          unit: null,
          displayGroup: 'agency',
          displayOrder: 1,
          implementationStatus: 'display_only',
          available: false,
        },
        {
          key: 'agents.feature.manage',
          product: 'agents',
          name: 'Agent management',
          kind: 'feature',
          value: true,
          unit: null,
          displayGroup: 'agents',
          displayOrder: 2,
          implementationStatus: 'implemented',
          available: true,
        },
      ],
    },
  ])
  const keys =
    diffs
      .get('kasitek-pro')
      ?.groups.flatMap((group) => group.items.map((item) => item.key)) ?? []
  assert.deepEqual(keys, ['agents.feature.manage'])
})

test('live client sends Bearer and verified organization headers without cookies', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const path = new URL(String(url)).pathname
    if (path === '/api/billing/console-summary') {
      return jsonResponse({
        orgId: 'org-a',
        effectiveFeatures: { 'platform.feature.credit_topups': true },
        products: [
          {
            key: 'kasitek',
            subscriptionId: 'sub_a',
            planKey: 'kasitek-pro',
            planName: 'Pro',
            subscriptionStatus: 'active',
            provider: 'paystack',
            currentPeriodEnd: '2027-02-01T00:00:00.000Z',
            cancelAtPeriodEnd: false,
          },
        ],
        invoices: [
          {
            id: 'inv_a',
            invoiceNumber: 'KS-2027-000001',
            productName: 'KasiTek',
            planName: 'Pro',
            status: 'paid',
            currency: 'ZAR',
            amountMinor: 129900,
            taxMinor: 0,
            taxRateBps: 0,
            taxInclusive: false,
            issuedAt: '2027-01-01T00:00:00.000Z',
            paidAt: '2027-01-01T00:00:00.000Z',
          },
        ],
        meters: [
          { key: 'social_publishes', product: 'growth', used: 2, limit: 50 },
          { key: 'web_search', product: 'agents', used: 3, limit: 250 },
        ],
        meterErrors: [],
      })
    }
    if (path === '/api/billing/plans') {
      return jsonResponse({
        plans: [
          {
            key: 'kasitek-pro',
            name: 'Pro',
            currency: 'ZAR',
            amountMinor: 129900,
            grossAmountMinor: 129900,
            taxRateBps: 0,
            taxInclusive: false,
            creditsPerPeriod: '25000000',
            checkoutReady: true,
            entitlements: [],
          },
        ],
      })
    }
    if (path === '/api/billing/credits') {
      return jsonResponse({
        credits: {
          balance: '28400000',
          available: '27900000',
          reserved: '500000',
          frozen: '0',
          expiringAvailable: '17900000',
          purchasedAvailable: '10000000',
        },
        account: {
          balance: 28400000,
          availableBalance: 27900000,
          reservedBalance: 500000,
          frozenBalance: 0,
          grants: [],
        },
      })
    }
    if (path === '/api/billing/credit-packs') return jsonResponse({ packs: [] })
    if (path === '/api/billing/spend-caps') {
      return jsonResponse({ error: 'Spend caps unavailable' }, 503)
    }
    if (path === '/api/billing/activations') {
      return jsonResponse({
        activations: [
          { product: 'growth', status: 'active', tenants: [] },
          { product: 'agents', status: 'included_unclaimed', tenants: [] },
        ],
      })
    }
    return jsonResponse({ error: 'not found' }, 404)
  }
  try {
    const client = createConsoleApiClient('http://core.test', 'session-token')
    const hub = await client.loadBillingHub('org-a', 'Org A')
    assert.equal(hub.orgId, 'org-a')
    assert.equal(currentPlanHasCreditTopups(hub), true)
    assert.equal(hub.effectiveFeatures['platform.feature.credit_topups'], true)
    assert.equal(hub.subscription?.provider, 'paystack')
    assert.equal(hub.invoices[0]?.id, 'inv_a')
    assert.equal(hub.wallet.balanceMicroUsd, 28_400_000)
    assert.equal(hub.wallet.availableMicroUsd, 27_900_000)
    assert.equal(hub.wallet.reservedMicroUsd, 500_000)
    assert.equal(hub.wallet.frozenMicroUsd, 0)
    assert.equal(hub.wallet.purchasedMicroUsd, 10_000_000)
    assert.equal(hub.wallet.expiringMicroUsd, 17_900_000)
    assert.equal(hub.meters.length, 2)
    assert.equal(hub.meters.find((meter) => meter.key === 'web_search')?.name, 'Managed web searches')
    assert.equal(hub.errors?.spendCaps, 'Spend caps unavailable')
    assert.equal(hub.plans.length, 1)
    assert.equal(calls.length, 6)
    for (const call of calls) {
      assert.equal(call.init.credentials, 'omit')
      assert.equal(call.init.headers.authorization, 'Bearer session-token')
      assert.equal(call.init.headers['x-kasitek-org-id'], 'org-a')
      assert.equal(call.init.headers.cookie, undefined)
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('live client covers checkout verification, manage link, invoice PDF and resend', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const path = new URL(String(url)).pathname
    if (path === '/api/billing/checkout' || path === '/api/billing/checkout/credit-pack') {
      return jsonResponse({ authorizationUrl: 'https://paystack.test/checkout', reference: 'ref_1' })
    }
    if (path === '/api/billing/checkout/ref_1/verify') {
      return jsonResponse({ reference: 'ref_1', status: 'completed', activated: true })
    }
    if (path === '/api/billing/subscriptions/sub_a/manage-link') {
      return jsonResponse({ link: 'https://paystack.com/manage/subscriptions/SUB_1', subscriptionId: 'sub_a', provider: 'paystack' })
    }
    if (path === '/api/billing/invoices/inv_a') {
      return jsonResponse({
        invoice: {
          id: 'inv_a',
          invoiceNumber: 'KS-2027-000001',
          status: 'paid',
          currency: 'ZAR',
          subtotalMinor: '129900',
          taxMinor: '0',
          totalMinor: '129900',
          taxRateBps: 0,
          taxInclusive: false,
          issuedAt: '2027-01-01T00:00:00.000Z',
          paidAt: '2027-01-01T00:00:00.000Z',
          periodStart: null,
          periodEnd: null,
          provider: 'paystack',
          paymentReference: 'ref_1',
          creditNotes: [
            {
              id: 'cn_1',
              creditNoteNumber: 'CN-2027-000001',
              invoiceId: 'inv_a',
              kind: 'refund',
              status: 'issued',
              currency: 'ZAR',
              subtotalMinor: '24950',
              taxMinor: '0',
              totalMinor: '24950',
              reason: 'Refund processed',
              provider: 'paystack',
              providerReference: 'rf_1',
              issuedAt: '2027-01-02T00:00:00.000Z',
            },
          ],
          lines: [
            {
              id: 'line_1',
              description: 'Pro — one billing period',
              quantity: 1,
              unitAmountMinor: '129900',
              amountMinor: '129900',
            },
          ],
        },
      })
    }
    if (path === '/api/billing/invoices/inv_a/pdf') {
      return new Response(new Uint8Array([37, 80, 68, 70]), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="KS-2027-000001.pdf"',
        },
      })
    }
    if (path === '/api/billing/invoices/inv_a/resend') {
      return jsonResponse({ queued: true, notificationId: 'ntf_1', replayed: false })
    }
    return jsonResponse({ error: 'not found' }, 404)
  }
  try {
    const client = createConsoleApiClient('http://core.test', 'token')
    const checkout = await client.checkoutPlan('org-a', 'kasitek-pro', 'http://127.0.0.1:5180/?payment=complete')
    assert.equal(checkout.authorizationUrl, 'https://paystack.test/checkout')
    const checkoutBody = JSON.parse(calls[0].init.body)
    assert.equal(checkoutBody.returnUrl, 'http://127.0.0.1:5180/?payment=complete')
    assert.ok(checkoutBody.idempotencyKey)
    assert.equal(calls[0].init.headers['x-kasitek-org-id'], 'org-a')

    const verified = await client.verifyCheckout('org-a', 'ref_1')
    assert.equal(verified.activated, true)
    assert.equal(calls[1].init.headers['x-kasitek-org-id'], 'org-a')

    const link = await client.managePaymentMethod('org-a', 'sub_a')
    assert.match(link.link, /^https:\/\/paystack\.com\/manage\/subscriptions\//)

    const detail = await client.loadInvoice('org-a', 'inv_a')
    assert.equal(detail.invoiceNumber, 'KS-2027-000001')
    assert.equal(detail.paymentReference, 'ref_1')
    assert.equal(detail.lines[0]?.amountMinor, 129900)
    assert.equal(detail.creditNotes.length, 1)
    assert.equal(detail.creditNotes[0]?.creditNoteNumber, 'CN-2027-000001')
    assert.equal(detail.creditNotes[0]?.kind, 'refund')
    assert.equal(detail.creditNotes[0]?.totalMinor, 24950)
    assert.equal(detail.creditNotes[0]?.providerReference, 'rf_1')

    const packCheckout = await client.checkoutCreditPack('org-a', 'kasitek-credits-10usd', 'http://127.0.0.1:5180/?payment=complete')
    assert.equal(packCheckout.authorizationUrl, 'https://paystack.test/checkout')
    const packBody = JSON.parse(calls.at(-1).init.body)
    assert.equal(packBody.packKey, 'kasitek-credits-10usd')
    assert.equal(packBody.returnUrl, 'http://127.0.0.1:5180/?payment=complete')
    assert.ok(packBody.idempotencyKey)
    assert.equal(calls.at(-1).init.headers['x-kasitek-org-id'], 'org-a')

    const resend = await client.resendInvoice('org-a', 'inv_a')
    assert.equal(resend.queued, true)
    const resendBody = JSON.parse(calls.at(-1).init.body)
    assert.ok(resendBody.idempotencyKey)

    const downloads = []
    const originalDocument = globalThis.document
    const originalWindow = globalThis.window
    const originalCreateObjectURL = URL.createObjectURL
    const originalRevokeObjectURL = URL.revokeObjectURL
    globalThis.document = {
      createElement: () => ({
        href: '',
        download: '',
        click() {
          downloads.push(this.download)
        },
        remove() {},
      }),
      body: { append() {} },
    }
    globalThis.window = { setTimeout: () => 0 }
    URL.createObjectURL = () => 'blob:fixture'
    URL.revokeObjectURL = () => {}
    try {
      await client.downloadInvoicePdf('org-a', 'inv_a', 'KS-2027-000001')
    } finally {
      globalThis.document = originalDocument
      globalThis.window = originalWindow
      URL.createObjectURL = originalCreateObjectURL
      URL.revokeObjectURL = originalRevokeObjectURL
    }
    assert.deepEqual(downloads, ['KS-2027-000001.pdf'])
    assert.equal(calls.at(-1).init.headers.authorization, 'Bearer token')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('organization loading keeps partial data when one section fails', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url) => {
    const path = new URL(String(url)).pathname
    if (path === '/api/orgs/org-a') {
      return jsonResponse({ org: { id: 'org-a', name: 'Org A' } })
    }
    if (path === '/api/orgs/org-a/members') {
      return jsonResponse({
        members: [
          { id: 'm1', userId: 'u1', name: 'Owner A', email: 'owner@kasitek.test', role: 'OWNER' },
          { id: 'm2', userId: 'u2', name: 'Member A', email: 'member@kasitek.test', role: 'MEMBER' },
        ],
      })
    }
    if (path === '/api/orgs/org-a/invitations') {
      return jsonResponse({ error: 'Admin or Owner role required' }, 403)
    }
    return jsonResponse({ error: 'not found' }, 404)
  }
  try {
    const client = createConsoleApiClient('http://core.test', 'token')
    const result = await client.loadOrganization('org-a', true)
    assert.equal(result.orgName, 'Org A')
    assert.equal(result.members.length, 2)
    assert.equal(result.members[0]?.role, 'OWNER')
    assert.deepEqual(result.invitations, [])
    assert.equal(result.errors.invitations, 'Admin or Owner role required')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('first organization onboarding validates names and maps frozen wallet balances', async () => {
  assert.deepEqual(validateOrganisationName('Acme'), { ok: true, value: 'Acme' })
  assert.equal(validateOrganisationName('').ok, false)
  assert.equal(validateOrganisationName('   ').ok, false)
  assert.equal(validateOrganisationName('!!!').ok, false)
  assert.equal(validateOrganisationName('a'.repeat(81)).ok, false)
  assert.equal(validateOrganisationName('a'.repeat(80)).ok, true)
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    const path = new URL(String(url)).pathname
    if (path === '/api/orgs' && init.method === 'POST') {
      return new Response(
        JSON.stringify({ org: { id: 'org_new', name: 'Acme', slug: 'acme' } }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      )
    }
    if (path === '/api/billing/credits') {
      return jsonResponse({
        credits: {
          balance: '28400000',
          available: '26900000',
          reserved: '500000',
          frozen: '1000000',
          expiringAvailable: '16900000',
          purchasedAvailable: '10000000',
        },
        account: {
          balance: 28400000,
          availableBalance: 26900000,
          reservedBalance: 500000,
          frozenBalance: 1000000,
          grants: [],
        },
      })
    }
    if (path === '/api/billing/console-summary') return jsonResponse({ orgId: 'org_new', products: [], invoices: [], meters: [] })
    if (path === '/api/billing/plans') return jsonResponse({ plans: [] })
    if (path === '/api/billing/credit-packs') return jsonResponse({ packs: [] })
    if (path === '/api/billing/spend-caps') return jsonResponse({ caps: [] })
    if (path === '/api/billing/activations') return jsonResponse({ activations: [] })
    return jsonResponse({ error: 'not found' }, 404)
  }
  try {
    const client = createConsoleApiClient('http://core.test', 'token')
    const created = await client.createOrganization('Acme')
    assert.equal(created.id, 'org_new')
    assert.equal(created.name, 'Acme')
    const createCall = calls[0]
    assert.equal(createCall.init.method, 'POST')
    assert.equal(createCall.init.headers.authorization, 'Bearer token')
    assert.equal(createCall.init.headers['x-kasitek-org-id'], undefined)
    assert.equal(createCall.init.credentials, 'omit')
    assert.deepEqual(JSON.parse(createCall.init.body), { name: 'Acme' })
    const hub = await client.loadBillingHub('org_new', 'Acme')
    assert.equal(hub.wallet.balanceMicroUsd, 28_400_000)
    assert.equal(hub.wallet.reservedMicroUsd, 500_000)
    assert.equal(hub.wallet.frozenMicroUsd, 1_000_000)
    assert.equal(hub.wallet.availableMicroUsd, 26_900_000)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('live client organization and membership mutations use authorized Core routes', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    return jsonResponse({ ok: true })
  }
  try {
    const client = createConsoleApiClient('http://core.test', 'token')
    await client.renameOrganization('org-a', 'Renamed')
    await client.inviteMember('org-a', 'new@kasitek.test', 'ADMIN')
    await client.updateMemberRole('org-a', 'u2', 'MEMBER')
    await client.removeMember('org-a', 'u2')
    await client.revokeInvitation('org-a', 'inv_1')
    assert.deepEqual(
      calls.map((call) => [call.init.method, new URL(call.url).pathname]),
      [
        ['PATCH', '/api/orgs/org-a'],
        ['POST', '/api/orgs/org-a/invitations'],
        ['PATCH', '/api/orgs/org-a/members/u2'],
        ['DELETE', '/api/orgs/org-a/members/u2'],
        ['DELETE', '/api/orgs/org-a/invitations/inv_1'],
      ],
    )
    assert.deepEqual(JSON.parse(calls[0].init.body), { name: 'Renamed' })
    assert.deepEqual(JSON.parse(calls[1].init.body), { email: 'new@kasitek.test', role: 'ADMIN' })
    assert.deepEqual(JSON.parse(calls[2].init.body), { role: 'MEMBER' })
    for (const call of calls) {
      assert.equal(call.init.headers.authorization, 'Bearer token')
      assert.equal(call.init.headers['x-kasitek-org-id'], 'org-a')
      assert.equal(call.init.credentials, 'omit')
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('console session exchange and logout use the bridge endpoints', async () => {
  const calls = []
  const originalFetch = globalThis.fetch
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), init })
    if (String(url).endsWith('/api/auth/console/session')) {
      return jsonResponse({
        token: 'core-session',
        expiresAt: '2027-01-08T00:00:00.000Z',
        user: { id: 'u1', name: 'Owner A', email: 'owner@kasitek.test' },
      })
    }
    if (String(url).endsWith('/api/auth/console/logout')) {
      return jsonResponse({ ok: true })
    }
    return jsonResponse({ error: 'not found' }, 404)
  }
  try {
    const exchanged = await exchangeConsoleSession('http://core.test', 'ory-id-token')
    assert.equal(exchanged.token, 'core-session')
    assert.equal(calls[0].init.credentials, 'omit')
    assert.deepEqual(JSON.parse(calls[0].init.body), { idToken: 'ory-id-token' })
    assert.equal(calls[0].init.headers.authorization, undefined)
    await revokeConsoleSession('http://core.test', 'core-session')
    assert.equal(calls[1].init.method, 'POST')
    assert.equal(calls[1].init.headers.authorization, 'Bearer core-session')
    assert.equal(calls[1].init.credentials, 'omit')
  } finally {
    globalThis.fetch = originalFetch
  }
})
