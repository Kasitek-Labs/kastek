import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import { createHash, createSign, createVerify, generateKeyPairSync } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const appRoot = fileURLToPath(new URL('..', import.meta.url))
const viteBin = fileURLToPath(new URL('../node_modules/vite/bin/vite.js', import.meta.url))
const screenshotDir = process.env.CONSOLE_E2E_SCREENSHOTS
if (screenshotDir) mkdirSync(screenshotDir, { recursive: true })

const stateKey = 'kasitek.console.demo.v1'
const servers = []
let browser

async function freePort() {
  return await new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      const port = typeof address === 'object' && address ? address.port : 0
      server.close(() => resolve(port))
    })
  })
}

function startVite(label, args, env = {}) {
  const logs = []
  const child = spawn(process.execPath, [viteBin, ...args], {
    cwd: appRoot,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => logs.push(chunk))
  child.stderr.on('data', (chunk) => logs.push(chunk))
  const stop = async () => {
    if (child.exitCode !== null) return
    child.kill('SIGTERM')
    await Promise.race([
      new Promise((resolve) => child.once('exit', resolve)),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ])
    if (child.exitCode === null) child.kill('SIGKILL')
  }
  const server = { label, child, logs, stop }
  servers.push(server)
  return server
}

async function waitForServer(server, url) {
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    if (server.child.exitCode !== null) {
      throw new Error(`${server.label} exited early:\n${server.logs.join('')}`)
    }
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Server is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  throw new Error(`${server.label} did not start:\n${server.logs.join('')}`)
}

async function shot(page, name) {
  if (!screenshotDir) return
  await page.screenshot({ path: join(screenshotDir, `${name}.png`), fullPage: true })
}

function collectErrors(page) {
  const errors = []
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('console', (message) => {
    if (message.type() === 'error' && !/Failed to load resource|net::ERR_|Metadata operation failed|Error fetching/.test(message.text())) {
      errors.push(message.text())
    }
  })
  return errors
}

async function readDemoState(page) {
  return await page.evaluate((key) => {
    const raw = window.localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  }, stateKey)
}

async function verifyDemo(baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = collectErrors(page)

  await page.goto(baseUrl, { waitUntil: 'load' })
  await page.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor()
  await shot(page, 'demo-desktop')

  assert.equal(await page.getByTestId('demo-badge').isVisible(), true)
  assert.match(await page.getByTestId('demo-badge').innerText(), /Local demo/)
  assert.equal(await page.locator('[data-testid="product-cards"] section').count(), 4)

  const cards = {
    nexus: { url: 'https://nexus.demo.example/console', members: '4 members' },
    spectra: { url: 'https://spectra.kasitek.co.za', members: '3 members' },
    ripple: { url: 'https://ripple.kasitek.co.za', members: '6 members' },
    vessel: { url: 'https://vessel.kasitek.co.za', members: '2 members' },
  }
  for (const [id, expected] of Object.entries(cards)) {
    const section = page.locator(`section[data-product="${id}"]`)
    const link = section.locator('a')
    assert.equal(await link.getAttribute('href'), expected.url)
    assert.equal(await link.getAttribute('target'), '_blank')
    assert.match(await link.getAttribute('rel'), /noopener/)
    assert.match(await link.getAttribute('rel'), /noreferrer/)
    assert.match(await section.innerText(), new RegExp(expected.members.replace(' ', '\\s+')))
  }

  // Product switcher carries the same configured domains and stays out of product dashboards.
  await page.getByRole('button', { name: 'Switch product' }).click()
  const switcher = page.locator('#popup[aria-label="Switch product"]')
  await switcher.waitFor()
  for (const [id, expected] of Object.entries(cards)) {
    const link = switcher.locator(`a:has(.mark) >> nth=${Object.keys(cards).indexOf(id)}`)
    assert.equal(await link.getAttribute('href'), expected.url)
    assert.equal(await link.getAttribute('target'), '_blank')
  }
  assert.match(await switcher.innerText(), /Console[\s\S]*Current/)
  await shot(page, 'demo-product-switcher')
  await page.keyboard.press('Escape')
  await switcher.waitFor({ state: 'detached' })

  // Manage access modal updates the card, activity, and local persistence.
  await page.locator('section[data-product="nexus"]').getByRole('button', { name: 'Manage access' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  assert.match(await dialog.innerText(), /Nexus access/)
  const ownerCheckbox = dialog.getByRole('checkbox', { name: 'Enoch Chirima · Nexus' })
  assert.equal(await ownerCheckbox.isDisabled(), true)
  assert.equal(await ownerCheckbox.isChecked(), true)
  const samCheckbox = dialog.getByRole('checkbox', { name: 'Sam Patel · Nexus' })
  assert.equal(await samCheckbox.isChecked(), false)
  await samCheckbox.check()
  await shot(page, 'demo-access-dialog')
  await dialog.getByRole('button', { name: 'Save changes' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.locator('section[data-product="nexus"]').getByText('5 members').waitFor()
  assert.match(await page.locator('.recent').innerText(), /Updated Nexus access/)
  let state = await readDemoState(page)
  assert.ok(state.access.nexus.includes('sam'))

  await page.reload({ waitUntil: 'load' })
  await page.locator('section[data-product="nexus"]').getByText('5 members').waitFor()
  assert.match(await page.locator('.recent').innerText(), /Updated Nexus access/)

  // Member matrix toggles access and records activity.
  await page.getByRole('tab', { name: /By member/ }).click()
  const matrix = page.locator('.matrix table')
  await matrix.waitFor()
  const ownerMatrix = page.getByRole('checkbox', { name: 'Enoch Chirima · Nexus' })
  assert.equal(await ownerMatrix.isDisabled(), true)
  const tendaiVessel = page.getByRole('checkbox', { name: 'Tendai Moyo · Vessel' })
  assert.equal(await tendaiVessel.isChecked(), false)
  await tendaiVessel.check()
  await shot(page, 'demo-members-matrix')
  state = await readDemoState(page)
  assert.ok(state.access.vessel.includes('tendai'))
  assert.match(await page.locator('.recent').innerText(), /Tendai Moyo gained access to Vessel/)

  await page.getByRole('tab', { name: /By product/ }).click()
  const search = page.getByRole('searchbox', { name: 'Search products' })
  await search.fill('spec')
  assert.equal(await page.locator('section[data-product]').count(), 1)
  assert.equal(await page.locator('section[data-product="spectra"]').count(), 1)
  await search.fill('zzz')
  await page.getByText('No matching products').waitFor()
  await search.fill('')
  await page.getByRole('tab', { name: /By member/ }).click()
  const memberSearch = page.getByRole('searchbox', { name: 'Search members' })
  await memberSearch.fill('Lerato')
  assert.equal(await page.locator('.matrix tbody tr').count(), 1)
  await memberSearch.fill('')
  await page.getByRole('tab', { name: /By product/ }).click()

  // Invite modal validates input and creates a pending member in local state.
  await page.getByRole('button', { name: /Invite member/ }).click()
  const invite = page.getByRole('dialog')
  await invite.waitFor()
  assert.match(await invite.innerText(), /No email is sent/)
  await invite.getByRole('button', { name: 'Create invitation' }).click()
  await invite.getByRole('alert').getByText('Enter an email address').waitFor()
  const email = invite.getByLabel('Email address')
  await email.fill('not-an-email')
  await invite.getByRole('button', { name: 'Create invitation' }).click()
  await invite.getByRole('alert').getByText('Enter a valid email address').waitFor()
  await email.fill('enoch@kasitek.co.za')
  await invite.getByRole('button', { name: 'Create invitation' }).click()
  await invite.getByRole('alert').getByText('Already a member').waitFor()
  await email.fill('new.member@example.com')
  await invite.getByLabel('Organisation role').selectOption('Admin')
  await shot(page, 'demo-invite-dialog')
  await invite.getByRole('button', { name: 'Create invitation' }).click()
  await invite.waitFor({ state: 'detached' })
  await page.getByRole('heading', { level: 1, name: 'Members' }).waitFor()
  assert.match(await page.locator('.panel').innerText(), /new\.member@example\.com[\s\S]*Admin[\s\S]*Pending/)
  state = await readDemoState(page)
  assert.deepEqual(state.invitations.map((item) => item.email), ['new.member@example.com'])

  // Organisation name persists and reset requires confirmation.
  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.locator('#orgName').fill('Demo Studio')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await page.getByTestId('toast').getByText('Organisation updated').waitFor()
  assert.match(await page.locator('#org').innerText(), /Demo Studio/)
  await page.reload({ waitUntil: 'load' })
  assert.match(await page.locator('#org').innerText(), /Demo Studio/)

  await page.getByRole('button', { name: 'General', exact: true }).click()
  await page.getByRole('button', { name: 'Reset demo data' }).click()
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor()
  assert.match(await confirm.innerText(), /Reset demo data\?/)
  await shot(page, 'demo-reset-dialog')
  await confirm.getByRole('button', { name: 'Cancel' }).click()
  await confirm.waitFor({ state: 'detached' })
  assert.match(await page.locator('#org').innerText(), /Demo Studio/)
  await page.getByRole('button', { name: 'Reset demo data' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Reset', exact: true }).click()
  await page.getByRole('alertdialog').waitFor({ state: 'detached' })
  assert.match(await page.locator('#org').innerText(), /KasiTek Labs/)
  state = await readDemoState(page)
  assert.equal(state.org, 'KasiTek Labs')
  assert.equal(state.invitations.length, 0)
  assert.ok(!state.access.nexus.includes('sam'))
  assert.ok(!state.access.vessel.includes('tendai'))

  // Every management page is reachable and renders demo-appropriate content.
  const pages = [
    ['Members', /Lerato Mokoena[\s\S]*Tendai Moyo/],
    ['Connected servers', /Local server[\s\S]*Production/],
    ['API keys', /Ripple integration/],
    ['Subscriptions', /One subscription for every KasiTek product[\s\S]*Most popular[\s\S]*Need custom limits/],
    ['Usage', /Shared AI wallet[\s\S]*Spend caps/],
    ['Invoices', /KT-0241/],
    ['Sessions', /Chrome on Linux/],
    ['Audit log', /Lerato connected a Nexus server/],
  ]
  for (const [name, pattern] of pages) {
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name, exact: true }).click()
    await page.getByRole('heading', { level: 1, name }).waitFor()
    assert.match(await page.locator('#page').innerText(), pattern, name)
  }

  // Organisation popup and search modal navigate to pages.
  await page.locator('#org').click()
  const orgPopup = page.locator('#popup[aria-label="Organisation"]')
  await orgPopup.waitFor()
  assert.match(await orgPopup.innerText(), /Manage organisation[\s\S]*My account/)
  await orgPopup.getByRole('menuitem', { name: 'Manage organisation' }).click()
  await page.getByRole('heading', { level: 1, name: 'General' }).waitFor()
  await page.getByRole('button', { name: 'Search console' }).click()
  const searchDialog = page.getByRole('dialog')
  await searchDialog.getByRole('searchbox', { name: 'Find page' }).fill('Invoices')
  await searchDialog.getByRole('button', { name: 'Invoices' }).click()
  await page.getByRole('heading', { level: 1, name: 'Invoices' }).waitFor()
  await page.getByRole('button', { name: 'Search console' }).click()
  const emptySearch = page.getByRole('dialog')
  await emptySearch.getByRole('searchbox', { name: 'Find page' }).fill('nowhere')
  await emptySearch.getByText('No pages found').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Enoch Chirima/ }).click()
  await page.getByRole('heading', { level: 1, name: 'My account' }).waitFor()

  assert.deepEqual(errors, [])
  await context.close()

  // Mobile layout and navigation.
  const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const mobile = await mobileContext.newPage()
  const mobileErrors = collectErrors(mobile)
  await mobile.goto(baseUrl, { waitUntil: 'load' })
  await mobile.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor()
  await shot(mobile, 'demo-mobile')
  assert.equal(await mobile.getByRole('button', { name: 'Menu' }).isVisible(), true)
  assert.match(await mobile.getByTestId('demo-badge').innerText(), /Demo/)
  const cardBoxes = await mobile.locator('section[data-product]').evaluateAll((nodes) =>
    nodes.map((node) => {
      const box = node.getBoundingClientRect()
      return { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width) }
    }),
  )
  assert.equal(new Set(cardBoxes.map((box) => box.x)).size, 1)
  assert.ok(cardBoxes[1].y > cardBoxes[0].y + 200)
  const overflow = await mobile.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.ok(overflow <= 1, `mobile horizontal overflow: ${overflow}`)

  const aside = mobile.locator('#side')
  assert.equal(await aside.evaluate((node) => node.classList.contains('open')), false)
  await mobile.getByRole('button', { name: 'Menu' }).click()
  assert.equal(await aside.evaluate((node) => node.classList.contains('open')), true)
  await shot(mobile, 'demo-mobile-menu')
  await aside.getByRole('button', { name: 'General', exact: true }).click()
  await mobile.getByRole('heading', { level: 1, name: 'General' }).waitFor()
  assert.equal(await aside.evaluate((node) => node.classList.contains('open')), false)

  await mobile.getByRole('button', { name: 'Menu' }).click()
  await aside.getByRole('button', { name: 'Products & access', exact: true }).click()
  await mobile.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor()
  await mobile.locator('section[data-product="nexus"]').getByRole('button', { name: 'Manage access' }).click()
  const mobileDialog = mobile.getByRole('dialog')
  await mobileDialog.waitFor()
  const dialogBox = await mobileDialog.boundingBox()
  assert.ok(dialogBox)
  assert.ok(dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 390, 'mobile dialog fits width')
  assert.ok(dialogBox.y >= 0 && dialogBox.y + dialogBox.height <= 844, 'mobile dialog fits height')
  await shot(mobile, 'demo-mobile-dialog')
  await mobileDialog.getByRole('button', { name: 'Close' }).click()
  await mobileDialog.waitFor({ state: 'detached' })
  assert.deepEqual(mobileErrors, [])
  await mobileContext.close()
}

async function verifyProductionPreview(baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = collectErrors(page)
  await page.goto(baseUrl, { waitUntil: 'load' })
  await page.getByTestId('gate-config-unavailable').waitFor()
  await shot(page, 'production-config-unavailable')
  const text = await page.locator('body').innerText()
  assert.match(text, /Sign-in unavailable/)
  assert.match(text, /VITE_OIDC_AUTHORITY/)
  assert.match(text, /VITE_OIDC_CLIENT_ID/)
  assert.match(text, /No customer data is loaded/)
  assert.doesNotMatch(text, /Products & access|Enoch Chirima|Lerato Mokoena|Local demo/)
  assert.equal(await page.getByTestId('demo-badge').count(), 0)
  const stored = await page.evaluate((key) => window.localStorage.getItem(key), stateKey)
  assert.equal(stored, null)
  assert.deepEqual(errors, [])
  await context.close()
}

async function verifyConfiguredOidc(baseUrl) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = collectErrors(page)
  await page.goto(baseUrl, { waitUntil: 'load' })
  await page.getByTestId('gate-sign-in').waitFor()
  await shot(page, 'production-sign-in')
  assert.match(await page.locator('body').innerText(), /KasiTek Console[\s\S]*Sign in/)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByTestId('gate-error').waitFor({ timeout: 10000 })
  assert.match(await page.getByTestId('gate-error').innerText(), /Sign-in failed/)
  assert.ok((await page.getByRole('alert').last().innerText()).trim().length > 0)
  assert.equal(await page.getByTestId('gate-api-unavailable').count(), 0)
  assert.equal(await page.evaluate((key) => window.localStorage.getItem(key), stateKey), null)
  assert.deepEqual(errors, [])

  const callbackPage = await context.newPage()
  const callbackErrors = collectErrors(callbackPage)
  await callbackPage.goto(`${baseUrl.replace(/\/$/, '')}/callback?code=fake-code&state=fake-state`, {
    waitUntil: 'load',
  })
  await callbackPage.getByTestId('gate-error').waitFor({ timeout: 10000 })
  assert.match(await callbackPage.getByTestId('gate-error').innerText(), /Sign-in failed/)
  assert.equal(await callbackPage.getByTestId('gate-api-unavailable').count(), 0)
  assert.equal(await callbackPage.evaluate((key) => window.localStorage.getItem(key), stateKey), null)
  assert.deepEqual(callbackErrors, [])
  await context.close()
}

function base64url(value) {
  return Buffer.from(value).toString('base64url')
}

async function startLiveFixture() {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const publicJwk = { ...publicKey.export({ format: 'jwk' }), kid: 'live-test-key', alg: 'RS256', use: 'sig' }
  const users = {
    owner: {
      id: 'u_owner',
      name: 'Owner A',
      email: 'owner-a@kasitek.test',
      subject: 'sub-owner',
      memberships: [
        { orgId: 'org-a', role: 'OWNER' },
        { orgId: 'org-b', role: 'ADMIN' },
      ],
    },
    member: {
      id: 'u_member',
      name: 'Member A',
      email: 'member-a@kasitek.test',
      subject: 'sub-member',
      memberships: [{ orgId: 'org-a', role: 'MEMBER' }],
    },
    newcomer: {
      id: 'u_newcomer',
      name: 'New Customer',
      email: 'new-customer@kasitek.test',
      subject: 'sub-newcomer',
      memberships: [],
    },
    partner: {
      id: 'u_partner',
      name: 'Vessel Partner',
      email: 'partner@kasitek.test',
      subject: 'sub-partner',
      memberships: [{ orgId: 'agency_partner:prt_1', role: 'OWNER' }],
    },
  }
  const orgs = {
    'org-a': {
      id: 'org-a',
      name: 'Sandbox Org A',
      slug: 'sandbox-org-a',
      ownerId: 'u_owner',
      members: [
        { id: 'm1', orgId: 'org-a', userId: 'u_owner', name: 'Owner A', email: 'owner-a@kasitek.test', role: 'OWNER' },
        { id: 'm2', orgId: 'org-a', userId: 'u_admin', name: 'Billing Admin', email: 'billing-admin@kasitek.test', role: 'ADMIN' },
        { id: 'm3', orgId: 'org-a', userId: 'u_member', name: 'Member A', email: 'member-a@kasitek.test', role: 'MEMBER' },
      ],
      invitations: [],
      planKey: 'kasitek-pro',
      planName: 'Pro',
      subscriptionId: 'sub_a',
      provider: 'paystack',
      cancelAtPeriodEnd: false,
      scheduledPlanKey: null,
      scheduledPlanName: null,
      invoices: [
        {
          id: 'inv_a',
          invoiceNumber: 'KS-2027-000001',
          status: 'paid',
          currency: 'ZAR',
          subtotalMinor: '129900',
          taxMinor: '0',
          totalMinor: '129900',
          taxRateBps: 0,
          taxInclusive: false,
          periodStart: '2026-12-01T00:00:00.000Z',
          periodEnd: '2027-01-01T00:00:00.000Z',
          issuedAt: '2026-12-01T00:00:00.000Z',
          paidAt: '2026-12-01T00:00:00.000Z',
          paymentReference: 'ref_initial',
          provider: 'paystack',
          lines: [
            {
              id: 'line_1',
              description: 'Pro — one billing period',
              quantity: 1,
              unitAmountMinor: '129900',
              amountMinor: '129900',
              product: 'kasitek',
              planKey: 'kasitek-pro',
            },
          ],
          issuer: {
            name: 'KasiTek',
            email: 'billing@kasitek.test',
            taxId: 'VAT-123',
            address: '1 Sandbox Way',
            addressLines: ['1 Sandbox Way'],
            website: 'https://kasitek.test',
          },
          payer: {
            name: 'Sandbox Org A',
            email: 'owner-a@kasitek.test',
            taxId: null,
            address: '2 Billing Street',
            billingAccountId: 'acct_a',
            payerOrganizationId: 'org-a',
          },
          creditNotes: [
            {
              id: 'cn_a_1',
              creditNoteNumber: 'CN-2027-000001',
              invoiceId: 'inv_a',
              kind: 'refund',
              status: 'issued',
              currency: 'ZAR',
              subtotalMinor: '49900',
              taxMinor: '0',
              totalMinor: '49900',
              reason: 'Refund processed',
              provider: 'paystack',
              providerReference: 'rf_fixture_1',
              issuedAt: '2026-12-15T00:00:00.000Z',
            },
          ],
        },
      ],
      wallet: {
        balance: '28400000',
        available: '26900000',
        reserved: '500000',
        frozen: '1000000',
        expiringAvailable: '16900000',
        purchasedAvailable: '10000000',
      },
      meters: [
        { key: 'social_publishes', product: 'growth', name: 'social_publishes', used: 2, limit: 50 },
        { key: 'web_search', product: 'agents', name: 'web_search', used: 3, limit: 250 },
      ],
      spendCaps: [],
      activations: [
        { product: 'growth', name: 'Ripple', status: 'active', tenants: [{ tenantId: 'org-a', role: 'owner', status: 'active' }] },
        { product: 'agents', name: 'Nexus', status: 'active', tenants: [{ tenantId: 'ws-a', role: 'owner', status: 'active' }] },
        { product: 'agency', name: 'Vessel', status: 'included_unclaimed', tenants: [] },
        { product: 'spectra', name: 'Spectra', status: 'included_unclaimed', tenants: [] },
      ],
    },
    'org-b': {
      id: 'org-b',
      name: 'Sandbox Org B',
      slug: 'sandbox-org-b',
      ownerId: 'u_owner_b',
      members: [
        { id: 'm4', orgId: 'org-b', userId: 'u_owner', name: 'Owner A', email: 'owner-a@kasitek.test', role: 'ADMIN' },
        { id: 'm5', orgId: 'org-b', userId: 'u_owner_b', name: 'Owner B', email: 'owner-b@kasitek.test', role: 'OWNER' },
      ],
      invitations: [],
      planKey: 'kasitek-free',
      planName: 'Free',
      subscriptionId: 'sub_b',
      provider: null,
      cancelAtPeriodEnd: false,
      scheduledPlanKey: null,
      scheduledPlanName: null,
      invoices: [],
      wallet: {
        balance: '1000000',
        available: '1000000',
        reserved: '0',
        frozen: '0',
        expiringAvailable: '1000000',
        purchasedAvailable: '0',
      },
      meters: [],
      spendCaps: [],
      activations: [
        { product: 'growth', name: 'Ripple', status: 'included_unclaimed', tenants: [] },
        { product: 'agents', name: 'Nexus', status: 'included_unclaimed', tenants: [] },
        { product: 'agency', name: 'Vessel', status: 'included_unclaimed', tenants: [] },
        { product: 'spectra', name: 'Spectra', status: 'included_unclaimed', tenants: [] },
      ],
    },
    'agency_partner:prt_1': {
      id: 'agency_partner:prt_1',
      kind: 'agency_partner',
      name: 'Sandbox Vessel Partner',
      slug: 'sandbox-vessel-partner',
      ownerId: 'u_partner',
      members: [],
      invitations: [],
      planKey: 'kasitek-free',
      planName: 'Free',
      subscriptionId: 'sub_partner',
      provider: null,
      cancelAtPeriodEnd: false,
      scheduledPlanKey: null,
      scheduledPlanName: null,
      invoices: [],
      wallet: {
        balance: '1000000',
        available: '1000000',
        reserved: '0',
        frozen: '0',
        expiringAvailable: '1000000',
        purchasedAvailable: '0',
      },
      meters: [
        { key: 'agency_agent_commands', product: 'agency', name: 'agency_agent_commands', used: 0, limit: 100 },
      ],
      spendCaps: [],
      activations: [
        { product: 'growth', name: 'Ripple', status: 'included_unclaimed', tenants: [] },
        { product: 'agents', name: 'Nexus', status: 'included_unclaimed', tenants: [] },
        { product: 'agency', name: 'Vessel', status: 'active', tenants: [{ tenantId: 'agency_partner:prt_1', role: 'payer', status: 'active' }] },
        { product: 'spectra', name: 'Spectra', status: 'included_unclaimed', tenants: [] },
      ],
    },
  }
  const plans = [
    {
      key: 'kasitek-free',
      name: 'Free',
      description: 'Explore KasiTek.',
      currency: 'ZAR',
      amountMinor: 0,
      taxRateBps: 0,
      taxInclusive: false,
      grossAmountMinor: 0,
      creditsPerPeriod: null,
      checkoutReady: true,
      entitlements: [
        { key: 'platform.limit.seats', product: 'platform', name: 'Organisation seats', kind: 'limit', value: 1, unit: 'seats', displayGroup: 'platform', displayOrder: 1 },
        { key: 'agents.feature.manage', product: 'agents', name: 'Agent management', kind: 'feature', value: true, unit: null, displayGroup: 'agents', displayOrder: 2 },
        { key: 'platform.feature.credit_topups', product: 'platform', name: 'Credit top-up packs', kind: 'feature', value: false, unit: null, displayGroup: 'platform', displayOrder: 3 },
      ],
    },
    {
      key: 'kasitek-pro',
      name: 'Pro',
      description: 'Full cross-product power.',
      currency: 'ZAR',
      amountMinor: 129900,
      taxRateBps: 0,
      taxInclusive: false,
      grossAmountMinor: 129900,
      creditsPerPeriod: '25000000',
      checkoutReady: true,
      entitlements: [
        { key: 'platform.limit.seats', product: 'platform', name: 'Organisation seats', kind: 'limit', value: 10, unit: 'seats', displayGroup: 'platform', displayOrder: 1 },
        { key: 'agents.feature.manage', product: 'agents', name: 'Agent management', kind: 'feature', value: true, unit: null, displayGroup: 'agents', displayOrder: 2 },
        { key: 'agency.feature.white_label', product: 'agency', name: 'White-label portals', kind: 'feature', value: true, unit: null, displayGroup: 'agency', displayOrder: 3 },
        { key: 'platform.feature.credit_topups', product: 'platform', name: 'Credit top-up packs', kind: 'feature', value: true, unit: null, displayGroup: 'platform', displayOrder: 4 },
      ],
    },
    {
      key: 'kasitek-scale',
      name: 'Scale',
      description: 'High-volume automation.',
      currency: 'ZAR',
      amountMinor: 399900,
      taxRateBps: 0,
      taxInclusive: false,
      grossAmountMinor: 399900,
      creditsPerPeriod: '75000000',
      checkoutReady: true,
      entitlements: [
        { key: 'platform.limit.seats', product: 'platform', name: 'Organisation seats', kind: 'limit', value: 25, unit: 'seats', displayGroup: 'platform', displayOrder: 1 },
        { key: 'agents.feature.manage', product: 'agents', name: 'Agent management', kind: 'feature', value: true, unit: null, displayGroup: 'agents', displayOrder: 2 },
        { key: 'agency.feature.white_label', product: 'agency', name: 'White-label portals', kind: 'feature', value: true, unit: null, displayGroup: 'agency', displayOrder: 3 },
        { key: 'agency.feature.bulk_templates', product: 'agency', name: 'Bulk workspace templates', kind: 'feature', value: true, unit: null, displayGroup: 'agency', displayOrder: 4 },
        { key: 'platform.feature.credit_topups', product: 'platform', name: 'Credit top-up packs', kind: 'feature', value: true, unit: null, displayGroup: 'platform', displayOrder: 5 },
      ],
    },
  ]
  const creditPacks = [
    {
      key: 'kasitek-credits-10usd',
      name: '$10 AI credits',
      description: 'Top-up',
      currency: 'ZAR',
      amountMinor: 24900,
      taxRateBps: 0,
      taxInclusive: false,
      grossAmountMinor: 24900,
      creditsMicroUsd: 10000000,
      active: true,
    },
  ]
  const state = {
    currentUser: 'owner',
    sessions: new Map(),
    codes: new Map(),
    checkouts: new Map(),
    resends: 0,
    requests: [],
    orgs,
    failNextOrgCreate: false,
  }
  let base = ''
  const signIdToken = (claims) => {
    const header = base64url(JSON.stringify({ alg: 'RS256', kid: 'live-test-key', typ: 'JWT' }))
    const payload = base64url(JSON.stringify(claims))
    const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(privateKey)
    return `${header}.${payload}.${signature.toString('base64url')}`
  }
  const verifyIdToken = (token) => {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const verified = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(publicKey, Buffer.from(parts[2], 'base64url'))
    if (!verified) return null
    const claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'))
    if (claims.iss !== base || claims.aud !== 'kasitek-console-public' || claims.email_verified !== true) return null
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= Date.now()) return null
    return claims
  }
  const userForSubject = (subject) => Object.values(users).find((user) => user.subject === subject)
  const tokenUser = (request) => {
    const header = request.headers.authorization ?? ''
    const match = /^Bearer\s+(.+)$/i.exec(header)
    if (!match) return null
    const session = state.sessions.get(match[1])
    if (!session || session.expiresAt <= Date.now()) return null
    return users[session.userKey]
  }
  const roleIn = (user, orgId) => user?.memberships.find((item) => item.orgId === orgId)?.role ?? null
  const canManageOrg = (user, orgId) => ['OWNER', 'ADMIN'].includes(roleIn(user, orgId) ?? '')

  const server = createHttpServer(async (request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const origin = request.headers.origin
    if (origin && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
      response.setHeader('access-control-allow-origin', origin)
      response.setHeader('access-control-allow-credentials', 'true')
      response.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
      response.setHeader('access-control-allow-headers', 'authorization,content-type,x-kasitek-org-id')
      response.setHeader('vary', 'origin')
    }
    if (request.method === 'OPTIONS') {
      response.writeHead(204)
      response.end()
      return
    }
    const chunks = []
    for await (const chunk of request) chunks.push(Buffer.from(chunk))
    const raw = Buffer.concat(chunks).toString('utf8')
    const contentType = String(request.headers['content-type'] ?? '')
    const body = raw && contentType.includes('application/json') ? JSON.parse(raw) : {}
    const send = (status, value) => {
      response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      response.end(JSON.stringify(value))
    }
    const sendText = (status, value, type = 'text/plain') => {
      response.writeHead(status, { 'content-type': type })
      response.end(value)
    }
    state.requests.push({ method: request.method, path: url.pathname, body })
    if (url.pathname === '/.well-known/openid-configuration') {
      return send(200, {
        issuer: base,
        authorization_endpoint: `${base}/oauth2/auth`,
        token_endpoint: `${base}/oauth2/token`,
        jwks_uri: `${base}/jwks`,
        end_session_endpoint: `${base}/oauth2/logout`,
      })
    }
    if (url.pathname === '/jwks') return send(200, { keys: [publicJwk] })
    if (url.pathname === '/oauth2/auth') {
      const redirectUri = url.searchParams.get('redirect_uri')
      const stateValue = url.searchParams.get('state')
      const nonce = url.searchParams.get('nonce')
      const code = `code_${stateValue}`
      state.codes.set(code, { nonce, userKey: state.currentUser })
      const target = new URL(redirectUri)
      target.searchParams.set('code', code)
      target.searchParams.set('state', stateValue)
      response.writeHead(302, { location: target.toString() })
      response.end()
      return
    }
    if (url.pathname === '/oauth2/token') {
      const form = new URLSearchParams(raw)
      const code = form.get('code') ?? ''
      const entry = state.codes.get(code)
      if (!entry) return send(400, { error: 'invalid_grant' })
      const user = users[entry.userKey]
      const now = Math.floor(Date.now() / 1000)
      const idToken = signIdToken({
        iss: base,
        aud: 'kasitek-console-public',
        sub: user.subject,
        email: user.email,
        email_verified: true,
        name: user.name,
        nonce: entry.nonce,
        auth_time: now,
        iat: now,
        exp: now + 3600,
        sid: `sid_${user.subject}`,
      })
      return send(200, {
        access_token: `access_${code}`,
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'openid profile email',
        id_token: idToken,
      })
    }
    if (url.pathname === '/oauth2/logout') {
      const target = url.searchParams.get('post_logout_redirect_uri') ?? base
      response.writeHead(302, { location: target })
      response.end()
      return
    }
    if (url.pathname === '/pay/pack_ref') {
      const checkout = state.checkouts.get('pack_ref')
      const target = new URL(checkout.returnUrl)
      target.searchParams.set('reference', 'pack_ref')
      target.searchParams.set('trxref', 'pack_ref')
      response.writeHead(302, { location: target.toString() })
      response.end()
      return
    }
    if (url.pathname.startsWith('/pay/')) {
      const reference = decodeURIComponent(url.pathname.slice('/pay/'.length))
      const checkout = state.checkouts.get(reference)
      if (!checkout) return send(404, { error: 'Checkout not found' })
      const target = new URL(checkout.returnUrl)
      target.searchParams.set('reference', reference)
      target.searchParams.set('trxref', reference)
      response.writeHead(302, { location: target.toString() })
      response.end()
      return
    }
    if (url.pathname === '/api/auth/console/session' && request.method === 'POST') {
      const claims = typeof body.idToken === 'string' ? verifyIdToken(body.idToken) : null
      if (!claims) return send(401, { error: 'Unauthorized' })
      const user = userForSubject(claims.sub)
      if (!user) return send(401, { error: 'Unauthorized' })
      const token = `core_${user.subject}_${state.sessions.size + 1}`
      const expiresAt = new Date(Date.now() + 3600_000).toISOString()
      state.sessions.set(token, { userKey: state.currentUser, expiresAt: Date.now() + 3600_000 })
      // Map the session to the actual subject, not the mutable fixture user pointer.
      state.sessions.set(token, {
        userKey: Object.keys(users).find((key) => users[key].subject === claims.sub),
        expiresAt: Date.now() + 3600_000,
      })
      return send(200, {
        token,
        expiresAt,
        user: { id: user.id, name: user.name, email: user.email },
      })
    }
    if (url.pathname === '/api/auth/console/logout' && request.method === 'POST') {
      const header = request.headers.authorization ?? ''
      const match = /^Bearer\s+(.+)$/i.exec(header)
      if (match) state.sessions.delete(match[1])
      return send(200, { ok: true })
    }
    if (url.pathname === '/api/auth/me') {
      const user = tokenUser(request)
      if (!user) return send(401, { error: 'Unauthorized' })
      return send(200, { user: { id: user.id, name: user.name, email: user.email } })
    }
    if (url.pathname === '/api/orgs' && request.method === 'GET') {
      const user = tokenUser(request)
      if (!user) return send(401, { error: 'Unauthorized' })
      const memberships = user.memberships
        .map((membership) => {
          const org = state.orgs[membership.orgId]
          if (!org) return null
          return {
            ...org,
            kind: org.kind === 'agency_partner' ? 'agency_partner' : 'core',
            role: membership.role,
            members: undefined,
            invitations: undefined,
          }
        })
        .filter(Boolean)
      return send(200, { orgs: memberships, activeOrgId: memberships[0]?.id ?? null })
    }
    if (url.pathname === '/api/orgs' && request.method === 'POST') {
      const user = tokenUser(request)
      if (!user) return send(401, { error: 'Unauthorized' })
      if (state.failNextOrgCreate) {
        state.failNextOrgCreate = false
        return send(503, { error: 'Billing service is unavailable' })
      }
      const name = String(body.name ?? '').trim()
      if (!name) return send(400, { error: 'Organisation name is required' })
      const id = `org_new_${Object.keys(state.orgs).length + 1}`
      const org = {
        id,
        name,
        slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || id,
        ownerId: user.id,
        members: [
          {
            id: `m_${id}_1`,
            orgId: id,
            userId: user.id,
            name: user.name,
            email: user.email,
            role: 'OWNER',
          },
        ],
        invitations: [],
        planKey: 'kasitek-free',
        planName: 'Free',
        subscriptionId: `sub_${id}`,
        provider: null,
        cancelAtPeriodEnd: false,
        scheduledPlanKey: null,
        scheduledPlanName: null,
        invoices: [],
        wallet: {
          balance: '0',
          available: '0',
          reserved: '0',
          frozen: '0',
          expiringAvailable: '0',
          purchasedAvailable: '0',
        },
        meters: [],
        spendCaps: [],
        activations: [
          { product: 'growth', name: 'Ripple', status: 'included_unclaimed', tenants: [] },
          { product: 'agents', name: 'Nexus', status: 'included_unclaimed', tenants: [] },
          { product: 'agency', name: 'Vessel', status: 'included_unclaimed', tenants: [] },
          { product: 'spectra', name: 'Spectra', status: 'included_unclaimed', tenants: [] },
        ],
      }
      state.orgs[id] = org
      user.memberships.push({ orgId: id, role: 'OWNER' })
      return send(201, { org: { ...org, members: undefined, invitations: undefined } })
    }
    const orgMatch = /^\/api\/orgs\/([^/]+)(?:\/(members|invitations)(?:\/([^/]+))?)?$/.exec(url.pathname)
    if (orgMatch) {
      const user = tokenUser(request)
      if (!user) return send(401, { error: 'Unauthorized' })
      const orgId = decodeURIComponent(orgMatch[1])
      const section = orgMatch[2]
      const itemId = orgMatch[3]
      const org = state.orgs[orgId]
      const role = roleIn(user, orgId)
      if (!org || !role) return send(403, { error: 'Not a member of this organisation' })
      if (!section) {
        if (request.method === 'GET') return send(200, { org })
        if (request.method === 'PATCH') {
          if (!canManageOrg(user, orgId)) return send(403, { error: 'Admin or Owner role required' })
          org.name = String(body.name ?? org.name)
          return send(200, { org })
        }
      }
      if (section === 'members') {
        if (request.method === 'GET') return send(200, { members: org.members })
        if (!canManageOrg(user, orgId)) return send(403, { error: 'Admin or Owner role required' })
        if (request.method === 'PATCH' && itemId) {
          const member = org.members.find((item) => item.userId === decodeURIComponent(itemId))
          if (!member) return send(404, { error: 'Member not found' })
          member.role = body.role
          return send(200, { message: 'Role updated' })
        }
        if (request.method === 'DELETE' && itemId) {
          org.members = org.members.filter((item) => item.userId !== decodeURIComponent(itemId))
          return send(200, { message: 'Member removed' })
        }
      }
      if (section === 'invitations') {
        if (!canManageOrg(user, orgId)) return send(403, { error: 'Admin or Owner role required' })
        if (request.method === 'GET') return send(200, { invitations: org.invitations })
        if (request.method === 'POST') {
          const invitation = {
            id: `inv_${org.invitations.length + 1}`,
            email: String(body.email ?? ''),
            role: body.role === 'ADMIN' ? 'ADMIN' : 'MEMBER',
            expiresAt: new Date(Date.now() + 7 * 86_400_000).toISOString(),
            createdAt: new Date().toISOString(),
            invitedByName: user.name,
          }
          org.invitations.push(invitation)
          return send(201, { invitation })
        }
        if (request.method === 'DELETE' && itemId) {
          org.invitations = org.invitations.filter((item) => item.id !== decodeURIComponent(itemId))
          return send(200, { message: 'Invitation revoked' })
        }
      }
    }
    if (url.pathname.startsWith('/api/billing/')) {
      const user = tokenUser(request)
      if (!user) return send(401, { error: 'Unauthorized' })
      const orgId = String(request.headers['x-kasitek-org-id'] ?? '')
      const role = roleIn(user, orgId)
      if (!orgId || !role) return send(403, { error: 'Organization access denied' })
      const org = state.orgs[orgId]
      const admin = canManageOrg(user, orgId)
      if (url.pathname === '/api/billing/console-summary' && request.method === 'GET') {
        const invoiceSummaries = org.invoices.map((invoice) => ({
          ...invoice,
          amountMinor: invoice.totalMinor,
          productName: 'KasiTek',
          planName: org.planName,
        }))
        return send(200, {
          orgId,
          effectiveFeatures: {
            'platform.feature.credit_topups':
              org.effectiveFeatures?.['platform.feature.credit_topups'] ??
              (org.planKey !== 'kasitek-free'),
          },
          products: [
            {
              key: 'kasitek',
              subscriptionId: org.subscriptionId,
              planKey: org.planKey,
              planName: org.planName,
              subscriptionStatus: 'active',
              provider: org.provider,
              currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000).toISOString(),
              cancelAtPeriodEnd: org.cancelAtPeriodEnd,
              scheduledPlanKey: org.scheduledPlanKey,
              scheduledPlanName: org.scheduledPlanName,
            },
          ],
          invoices: invoiceSummaries,
          meters: org.meters,
          meterErrors: [],
        })
      }
      if (url.pathname === '/api/billing/plans' && request.method === 'GET') return send(200, { plans })
      if (url.pathname === '/api/billing/credits' && request.method === 'GET') {
        return send(200, {
          credits: {
            balance: org.wallet.balance,
            available: org.wallet.available,
            reserved: org.wallet.reserved,
            frozen: org.wallet.frozen,
            expiringAvailable: org.wallet.expiringAvailable,
            purchasedAvailable: org.wallet.purchasedAvailable,
          },
          account: {
            balance: Number(org.wallet.balance),
            availableBalance: Number(org.wallet.available),
            reservedBalance: Number(org.wallet.reserved),
            frozenBalance: Number(org.wallet.frozen),
            grants: [],
          },
        })
      }
      if (url.pathname === '/api/billing/credit-packs' && request.method === 'GET') {
        return send(200, { packs: creditPacks })
      }
      if (url.pathname === '/api/billing/activations' && request.method === 'GET') {
        return send(200, { activations: org.activations })
      }
      if (url.pathname === '/api/billing/spend-caps') {
        if (request.method === 'GET') return send(200, { caps: org.spendCaps })
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        if (request.method === 'PUT') {
          const cap = {
            id: `cap_${org.spendCaps.length + 1}`,
            product: body.targetProduct,
            workspaceId: body.workspaceId ?? null,
            monthlyLimitMicroUsd: String(body.monthlyLimitMicroUsd),
            active: true,
          }
          org.spendCaps.push(cap)
          return send(200, cap)
        }
      }
      if (url.pathname.startsWith('/api/billing/spend-caps/') && request.method === 'DELETE') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        const capId = decodeURIComponent(url.pathname.split('/').at(-1))
        org.spendCaps = org.spendCaps.filter((cap) => cap.id !== capId)
        return send(200, { deleted: true })
      }
      if (url.pathname === '/api/billing/checkout' && request.method === 'POST') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        if (typeof body.returnUrl !== 'string' || !body.returnUrl.startsWith('http://127.0.0.1:'))
          return send(400, { error: 'Return URL is invalid' })
        const reference = `ref_${state.checkouts.size + 1}`
        state.checkouts.set(reference, {
          orgId,
          planKey: body.planKey,
          returnUrl: body.returnUrl,
        })
        return send(200, {
          reference,
          authorizationUrl: `${base}/pay/${reference}`,
          planKey: body.planKey,
          reused: false,
        })
      }
      if (url.pathname === '/api/billing/checkout/credit-pack' && request.method === 'POST') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        state.checkouts.set('pack_ref', { orgId, packKey: body.packKey, returnUrl: body.returnUrl })
        return send(200, {
          reference: 'pack_ref',
          authorizationUrl: `${base}/pay/pack_ref`,
          packKey: body.packKey,
          reused: false,
        })
      }
      const verifyMatch = /^\/api\/billing\/checkout\/([^/]+)\/verify$/.exec(url.pathname)
      if (verifyMatch && request.method === 'POST') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        const reference = decodeURIComponent(verifyMatch[1])
        const checkout = state.checkouts.get(reference)
        if (!checkout || checkout.orgId !== orgId) return send(404, { error: 'Checkout not found' })
        if (checkout.planKey) {
          const plan = plans.find((item) => item.key === checkout.planKey)
          if (plan) {
            org.planKey = plan.key
            org.planName = plan.name
            org.provider = 'paystack'
            org.scheduledPlanKey = null
            org.scheduledPlanName = null
            const invoiceId = `inv_${org.invoices.length + 1}`
            if (!org.invoices.some((invoice) => invoice.id === invoiceId)) {
              org.invoices.unshift({
                ...state.orgs['org-a'].invoices[0],
                id: invoiceId,
                invoiceNumber: `KS-2027-${String(org.invoices.length + 2).padStart(6, '0')}`,
                subtotalMinor: String(plan.amountMinor),
                totalMinor: String(plan.amountMinor),
                paymentReference: reference,
                payer: { ...state.orgs['org-a'].invoices[0].payer, name: org.name },
                lines: [
                  {
                    id: `${invoiceId}-line`,
                    description: `${plan.name} — one billing period`,
                    quantity: 1,
                    unitAmountMinor: String(plan.amountMinor),
                    amountMinor: String(plan.amountMinor),
                    product: 'kasitek',
                    planKey: plan.key,
                  },
                ],
              })
            }
          }
        }
        return send(200, { reference, status: 'completed', activated: true })
      }
      const manageMatch = /^\/api\/billing\/subscriptions\/([^/]+)\/manage-link$/.exec(url.pathname)
      if (manageMatch && request.method === 'POST') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        return send(200, {
          link: 'https://paystack.com/manage/subscriptions/SUB_fixture?subscription_token=test',
          subscriptionId: decodeURIComponent(manageMatch[1]),
          provider: 'paystack',
        })
      }
      const actionMatch = /^\/api\/billing\/subscriptions\/([^/]+)\/(cancel|reactivate|schedule-downgrade|cancel-downgrade)$/.exec(url.pathname)
      if (actionMatch && request.method === 'POST') {
        if (!admin) return send(403, { error: 'Admin or Owner role required' })
        const action = actionMatch[2]
        if (action === 'cancel') {
          org.cancelAtPeriodEnd = true
          return send(200, { updated: true, cancelAtPeriodEnd: true })
        }
        if (action === 'reactivate') {
          org.cancelAtPeriodEnd = false
          return send(200, { updated: true, cancelAtPeriodEnd: false })
        }
        if (action === 'schedule-downgrade') {
          const target = plans.find((plan) => plan.key === body.planKey)
          org.scheduledPlanKey = target?.key ?? null
          org.scheduledPlanName = target?.name ?? null
          return send(200, { scheduled: true, planKey: body.planKey, planName: target?.name ?? '', effectiveAt: null, amountDueMinor: String(target?.amountMinor ?? 0), currency: 'ZAR', requiresPayment: false })
        }
        if (action === 'cancel-downgrade') {
          org.scheduledPlanKey = null
          org.scheduledPlanName = null
          return send(200, { canceled: true })
        }
      }
      const invoiceMatch = /^\/api\/billing\/invoices\/([^/]+)(?:\/(pdf|resend))?$/.exec(url.pathname)
      if (invoiceMatch) {
        const invoiceId = decodeURIComponent(invoiceMatch[1])
        const action = invoiceMatch[2] ?? null
        const invoice = org.invoices.find((item) => item.id === invoiceId)
        if (!invoice) return send(404, { error: 'Invoice not found' })
        if (action === null && request.method === 'GET') return send(200, { invoice })
        if (action === 'pdf' && request.method === 'GET') {
          const pdf = Buffer.from(`%PDF-1.4 live fixture ${invoice.invoiceNumber}`)
          response.writeHead(200, {
            'content-type': 'application/pdf',
            'content-disposition': `attachment; filename="${invoice.invoiceNumber}.pdf"`,
            'cache-control': 'no-store',
          })
          response.end(pdf)
          return
        }
        if (action === 'resend' && request.method === 'POST') {
          if (!admin) return send(403, { error: 'Admin or Owner role required' })
          if (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey)
            return send(400, { error: 'Resend idempotency key is required' })
          state.resends += 1
          return send(200, { queued: true, notificationId: `ntf_${invoiceId}`, replayed: false })
        }
      }
      return send(404, { error: 'not found' })
    }
    return send(404, { error: 'not found' })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Live fixture failed to listen')
  base = `http://127.0.0.1:${address.port}`
  return {
    base,
    state,
    setUser(key) {
      state.currentUser = key
    },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  }
}

async function verifyLiveJourney(consolePort) {
  const fixture = await startLiveFixture()
  const live = startVite(
    'live',
    ['--host', '127.0.0.1', '--port', String(consolePort), '--strictPort'],
    {
      VITE_OIDC_AUTHORITY: fixture.base,
      VITE_OIDC_CLIENT_ID: 'kasitek-console-public',
      VITE_OIDC_REDIRECT_URI: `http://127.0.0.1:${consolePort}/callback`,
      VITE_OIDC_POST_LOGOUT_REDIRECT_URI: `http://127.0.0.1:${consolePort}`,
      VITE_CONSOLE_API_URL: fixture.base,
    },
  )
  const consoleUrl = `http://127.0.0.1:${consolePort}/`
  await waitForServer(live, consoleUrl)
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
  await context.route('https://paystack.com/**', (route) =>
    route.fulfill({ status: 200, contentType: 'text/html', body: '<h1>Hosted Paystack fixture</h1>' }),
  )
  const page = await context.newPage()
  const errors = collectErrors(page)
  try {
    await page.goto(consoleUrl, { waitUntil: 'load' })
    await page.getByTestId('gate-sign-in').waitFor()
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
    assert.match(await page.locator('#org').innerText(), /Sandbox Org A/)
    assert.match(await page.locator('section[data-product="nexus"]').innerText(), /Active/)
    assert.match(await page.locator('section[data-product="ripple"]').innerText(), /Active/)
    assert.match(await page.locator('section[data-product="vessel"]').innerText(), /Included/)
    assert.equal(await page.locator('section[data-product="nexus"] a').first().getAttribute('href'), 'https://nexus.kasitek.co.za')
    assert.equal(await page.locator('section[data-product="nexus"] a').last().getAttribute('href'), 'https://nexus.kasitek.co.za')

    // Members and invitation flow use real Core organization APIs.
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Members', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Members' }).waitFor()
    assert.match(await page.locator('#page').innerText(), /Owner A[\s\S]*Billing Admin[\s\S]*Member A/)
    await page.getByRole('button', { name: /Invite member/ }).click()
    const inviteDialog = page.getByRole('dialog')
    await inviteDialog.getByLabel('Email address').fill('new-person@kasitek.test')
    await inviteDialog.getByLabel('Organisation role').selectOption('Admin')
    await inviteDialog.getByRole('button', { name: 'Create invitation' }).click()
    await inviteDialog.waitFor({ state: 'detached' })
    assert.match(await page.locator('#page').innerText(), /new-person@kasitek\.test[\s\S]*Pending/)

    // Subscriptions: checkout returns through hosted page, verifies, and refreshes plan.
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Subscriptions', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()
    await page.locator('.billing-current').waitFor()
    assert.match(await page.locator('.billing-current').innerText(), /Pro/)
    await page.locator('article[data-plan="kasitek-scale"] button.plan-cta').click()
    await page.waitForURL((url) => url.origin === new URL(consoleUrl).origin && url.searchParams.get('payment') === 'complete' && Boolean(url.searchParams.get('reference')), { timeout: 15000 })
    await page.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()
    await page.waitForFunction(() => document.querySelector('.billing-current')?.textContent?.includes('Scale'), null, { timeout: 15000 })
    assert.match(await page.locator('.billing-current').innerText(), /Scale/)

    // Downgrade scheduling and undo.
    await page.locator('article[data-plan="kasitek-pro"] button.plan-cta').click()
    await page.getByText(/Scheduled to move to Pro/).waitFor()
    await page.getByRole('button', { name: 'Cancel downgrade' }).click()
    await page.waitForFunction(() => !document.querySelector('.billing-current')?.textContent?.includes('Scheduled to move'), null, { timeout: 10000 })

    // Cancel and reactivate renewal.
    await page.getByRole('button', { name: 'Cancel plan' }).click()
    await page.getByText('Cancels at period end').waitFor()
    await page.getByRole('button', { name: 'Reactivate' }).click()
    await page.waitForFunction(() => !document.querySelector('.billing-current')?.textContent?.includes('Cancels at period end'), null, { timeout: 10000 })

    // Hosted Paystack payment-method management opens the provider page.
    const popupPromise = context.waitForEvent('page')
    await page.getByRole('button', { name: 'Manage payment method' }).click()
    const popup = await popupPromise
    await popup.waitForLoadState('domcontentloaded')
    assert.match(popup.url(), /^https:\/\/paystack\.com\/manage\/subscriptions\//)
    await popup.close()

    // Usage: wallet split, meters by product and spend-cap write.
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Usage', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()
    assert.equal(await page.getByRole('button', { name: /Buy credits/ }).count(), 1)
    assert.match(
      await page.getByTestId('wallet-equation').innerText(),
      /\$28\.40 balance[\s\S]*\$0\.50 reserved[\s\S]*\$1\.00 frozen[\s\S]*\$26\.90 available/,
    )
    assert.match(await page.locator('#page').innerText(), /Balance[\s\S]*Reserved \(in flight\)[\s\S]*Frozen \(disputed\)[\s\S]*Available/)
    assert.match(await page.locator('#page').innerText(), /Ripple[\s\S]*Published content[\s\S]*Nexus[\s\S]*Managed web searches/i)
    await page.locator('.cap-form input[type="number"]').fill('25')
    await page.getByRole('button', { name: 'Save cap' }).click()
    await page.getByText('Spend cap saved').waitFor()
    await page.locator('.cap-list').getByText(/Vessel[\s\S]*All workspaces/).waitFor({ timeout: 10000 })
    assert.match(await page.locator('.cap-list').innerText(), /Vessel[\s\S]*All workspaces/)

    // Invoices: real detail, PDF download and authorized resend.
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Invoices', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Invoices' }).waitFor()
    assert.match(await page.locator('#page').innerText(), /KS-2027-000001/)
    await page.getByRole('button', { name: 'KS-2027-000001' }).click()
    const invoiceDialog = page.getByRole('dialog', { name: 'KS-2027-000001' })
    await invoiceDialog.waitFor()
    await invoiceDialog.getByText('ref_initial').waitFor()
    assert.match(await invoiceDialog.innerText(), /KasiTek[\s\S]*Sandbox Org A[\s\S]*Pro — one billing period[\s\S]*R\s*1\s*299/)
    const creditNotes = invoiceDialog.getByTestId('invoice-credit-notes')
    await creditNotes.waitFor()
    assert.match(
      await creditNotes.innerText(),
      /CN-2027-000001[\s\S]*refund · issued[\s\S]*Refund processed[\s\S]*paystack · rf_fixture_1[\s\S]*R\s*499/,
    )
    const downloadPromise = page.waitForEvent('download')
    await invoiceDialog.getByRole('button', { name: 'Download PDF' }).click()
    const download = await downloadPromise
    assert.equal(download.suggestedFilename(), 'KS-2027-000001.pdf')
    await invoiceDialog.getByRole('button', { name: 'Resend invoice' }).click()
    await page.getByText('Invoice email queued').waitFor()
    assert.equal(fixture.state.resends, 1)
    await invoiceDialog.getByRole('button', { name: 'Close invoice' }).click()
    await invoiceDialog.waitFor({ state: 'detached' })

    // Switch organizations: no stale subscription or invoice data.
    await page.locator('#org').click()
    const orgPopup = page.locator('#popup[aria-label="Organisation"]')
    await orgPopup.waitFor()
    assert.match(await orgPopup.innerText(), /Sandbox Org A[\s\S]*Sandbox Org B/)
    await orgPopup.getByRole('menuitem', { name: /Sandbox Org B/ }).click()
    await page.waitForFunction(() => document.querySelector('#org')?.textContent?.includes('Sandbox Org B'), null, { timeout: 15000 })
    await page.getByRole('heading', { level: 1, name: 'Invoices' }).waitFor()
    await page.getByText('No invoices yet.').waitFor()
    assert.doesNotMatch(await page.locator('#page').innerText(), /KS-2027-000001/)
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Subscriptions', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('.billing-current')?.textContent?.includes('Free'), null, { timeout: 15000 })
    assert.match(page.url(), /[?&]org=org-b(?:[&#]|$)/)

    // Free respects the catalog credit-top-up capability and offers an upgrade path.
    await page.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Usage', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()
    assert.equal(await page.getByRole('button', { name: /Buy credits/ }).count(), 0)
    await page.getByRole('button', { name: 'Upgrade plan', exact: true }).click()
    await page.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()

    // Unverified product deep links never fall back to a stored organization.
    const returnDestination = 'https://nexus.kasitek.co.za/usage?workspace=ws-a'
    await page.goto(
      `${consoleUrl}?org=agency_partner%3Aprt_1&return=${encodeURIComponent(returnDestination)}`,
      { waitUntil: 'load' },
    )
    const unverifiedOrg = page.getByTestId('unverified-organization')
    await unverifiedOrg.waitFor({ timeout: 15000 })
    assert.match(await unverifiedOrg.innerText(), /organisation your account cannot access/)
    assert.equal(await page.getByRole('heading', { level: 1, name: 'Products & access' }).count(), 0)
    await unverifiedOrg.getByRole('button', { name: 'Sandbox Org A' }).click()
    await page.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
    assert.match(await page.locator('#org').innerText(), /Sandbox Org A/)
    assert.match(page.url(), /[?&]org=org-a(?:[&#]|$)/)
    assert.equal(
      await page.getByRole('link', { name: 'Return to product' }).getAttribute('href'),
      returnDestination,
    )

    // Product deep links preserve the selected organization and return destination.
    await page.goto(
      `${consoleUrl}?org=org-b&return=${encodeURIComponent(returnDestination)}`,
      { waitUntil: 'load' },
    )
    await page.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
    assert.match(await page.locator('#org').innerText(), /Sandbox Org B/)
    assert.equal(
      await page.getByRole('link', { name: 'Return to product' }).getAttribute('href'),
      returnDestination,
    )

    // Vessel partner manages its own payer context through the same Console flow.
    fixture.setUser('partner')
    const partnerContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
    const partnerPage = await partnerContext.newPage()
    const partnerErrors = collectErrors(partnerPage)
    try {
      const vesselReturn = 'https://vessel.kasitek.co.za/agency/overview'
      await partnerPage.goto(consoleUrl, { waitUntil: 'load' })
      await partnerPage.getByTestId('gate-sign-in').waitFor()
      await partnerPage.getByRole('button', { name: 'Sign in' }).click()
      await partnerPage.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
      await partnerPage.goto(
        `${consoleUrl}?org=agency_partner%3Aprt_1&return=${encodeURIComponent(vesselReturn)}`,
        { waitUntil: 'load' },
      )
      await partnerPage.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
      assert.match(await partnerPage.locator('#org').innerText(), /Sandbox Vessel Partner/)
      assert.match(await partnerPage.locator('section[data-product="vessel"]').innerText(), /Active/)
      assert.equal(await partnerPage.getByRole('link', { name: 'Return to product' }).getAttribute('href'), vesselReturn)
      // Partner context hides Core organisation administration pages.
      assert.equal(await partnerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'General', exact: true }).count(), 0)
      assert.equal(await partnerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Members', exact: true }).count(), 0)
      assert.equal(await partnerPage.getByRole('button', { name: /Invite member/ }).count(), 0)
      await partnerPage.locator('#org').click()
      const partnerPopup = partnerPage.locator('#popup[aria-label="Organisation"]')
      await partnerPopup.waitFor()
      assert.match(await partnerPopup.innerText(), /Sandbox Vessel Partner[\s\S]*Vessel partner/)
      assert.equal(await partnerPopup.getByRole('menuitem', { name: /Manage organisation/ }).count(), 0)
      await partnerPage.keyboard.press('Escape')

      // Upgrade the partner subscription through checkout return verification.
      await partnerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Subscriptions', exact: true }).click()
      await partnerPage.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()
      await partnerPage.locator('article[data-plan="kasitek-pro"] button.plan-cta').click()
      await partnerPage.waitForURL(
        (url) => url.origin === new URL(consoleUrl).origin && url.searchParams.get('payment') === 'complete' && Boolean(url.searchParams.get('reference')),
        { timeout: 15000 },
      )
      await partnerPage.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()
      await partnerPage.waitForFunction(() => document.querySelector('.billing-current')?.textContent?.includes('Pro'), null, { timeout: 15000 })
      await partnerPage.getByRole('button', { name: 'Cancel plan' }).click()
      await partnerPage.getByText('Cancels at period end').waitFor()
      await partnerPage.getByRole('button', { name: 'Reactivate' }).click()
      await partnerPage.waitForFunction(() => !document.querySelector('.billing-current')?.textContent?.includes('Cancels at period end'), null, { timeout: 10000 })

      // Spend cap write and pack checkout stay inside the partner context.
      await partnerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Usage', exact: true }).click()
      await partnerPage.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()
      await partnerPage.locator('.cap-form input[type="number"]').fill('25')
      await partnerPage.getByRole('button', { name: 'Save cap' }).click()
      await partnerPage.getByText('Spend cap saved').waitFor()
      await partnerPage.locator('.cap-list').getByText(/Vessel[\s\S]*All workspaces/).waitFor({ timeout: 10000 })
      assert.match(await partnerPage.locator('.cap-list').innerText(), /Vessel[\s\S]*All workspaces/)
      await partnerPage.getByRole('button', { name: 'Buy credits' }).click()
      const packDialog = partnerPage.getByRole('dialog', { name: 'Buy AI credits' })
      await packDialog.waitFor()
      await packDialog.getByRole('button', { name: 'Buy' }).click()
      await partnerPage.waitForURL(
        (url) => url.origin === new URL(consoleUrl).origin && url.searchParams.get('reference') === 'pack_ref',
        { timeout: 15000 },
      )
      await partnerPage.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()

      // Invoices expose linked credit notes, PDF download and authorized resend.
      await partnerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Invoices', exact: true }).click()
      await partnerPage.getByRole('heading', { level: 1, name: 'Invoices' }).waitFor()
      await partnerPage.getByRole('button', { name: 'KS-2027-000002' }).click()
      const partnerInvoice = partnerPage.getByRole('dialog', { name: 'KS-2027-000002' })
      await partnerInvoice.waitFor()
      assert.equal(
        await partnerInvoice.getByTestId('invoice-credit-notes').count() > 0,
        true,
      )
      const partnerDownload = partnerPage.waitForEvent('download')
      await partnerInvoice.getByRole('button', { name: 'Download PDF' }).click()
      const partnerFile = await partnerDownload
      assert.equal(partnerFile.suggestedFilename(), 'KS-2027-000002.pdf')
      const resendsBefore = fixture.state.resends
      await partnerInvoice.getByRole('button', { name: 'Resend invoice' }).click()
      await partnerPage.getByText('Invoice email queued').waitFor()
      assert.equal(fixture.state.resends, resendsBefore + 1)
      await partnerInvoice.getByRole('button', { name: 'Close invoice' }).click()
      await partnerInvoice.waitFor({ state: 'detached' })
      assert.deepEqual(partnerErrors, [])
    } finally {
      await partnerContext.close()
    }

    // Ordinary member sees read-only billing and can still read/download invoices.
    await context.close()
    fixture.setUser('member')
    const memberContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })
    const memberPage = await memberContext.newPage()
    const memberErrors = collectErrors(memberPage)
    try {
      await memberPage.goto(consoleUrl, { waitUntil: 'load' })
      await memberPage.getByTestId('gate-sign-in').waitFor()
      await memberPage.getByRole('button', { name: 'Sign in' }).click()
      await memberPage.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
      assert.equal(await memberPage.getByRole('button', { name: /Invite member/ }).count(), 0)
      await memberPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Subscriptions', exact: true }).click()
      await memberPage.getByRole('heading', { level: 1, name: 'Subscriptions' }).waitFor()
      assert.equal(await memberPage.getByRole('button', { name: 'Cancel plan' }).count(), 0)
      assert.equal(await memberPage.getByRole('button', { name: 'Manage payment method' }).count(), 0)
      assert.equal(await memberPage.locator('article[data-plan="kasitek-scale"] button.plan-cta').isDisabled(), true)
      await memberPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Usage', exact: true }).click()
      await memberPage.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()
      assert.equal(await memberPage.getByRole('button', { name: /Buy credits/ }).count(), 0)
      assert.equal(await memberPage.locator('.cap-form').count(), 0)
      await memberPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Invoices', exact: true }).click()
      await memberPage.getByRole('heading', { level: 1, name: 'Invoices' }).waitFor()
      await memberPage.getByRole('button', { name: 'KS-2027-000001' }).click()
      const memberInvoice = memberPage.getByRole('dialog', { name: 'KS-2027-000001' })
      await memberInvoice.getByText('ref_initial').waitFor()
      assert.equal(await memberInvoice.getByRole('button', { name: 'Resend invoice' }).count(), 0)
      assert.equal(await memberInvoice.getByRole('button', { name: 'Download PDF' }).count(), 1)
      await memberInvoice.getByRole('button', { name: 'Close invoice' }).click()
      // Sign out revokes the Core session and ends the OIDC session.
      await memberPage.getByRole('button', { name: /Member A/ }).click()
      await memberPage.getByRole('heading', { level: 1, name: 'My account' }).waitFor()
      await memberPage.getByRole('button', { name: 'Sign out' }).click()
      await memberPage.getByTestId('gate-sign-in').waitFor({ timeout: 15000 })
      assert.deepEqual(memberErrors, [])
    } finally {
      await memberContext.close()
    }

    // A newly signed-up user with no organizations creates the first one.
    fixture.setUser('newcomer')
    const newcomerContext = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    const newcomerPage = await newcomerContext.newPage()
    const newcomerErrors = collectErrors(newcomerPage)
    try {
      await newcomerPage.goto(consoleUrl, { waitUntil: 'load' })
      await newcomerPage.getByTestId('gate-sign-in').waitFor()
      await newcomerPage.getByRole('button', { name: 'Sign in' }).click()
      await newcomerPage.getByTestId('onboarding-first-organisation').waitFor({ timeout: 15000 })
      await newcomerPage.getByRole('heading', { level: 1, name: 'Create your organisation' }).waitFor()
      assert.equal(await newcomerPage.getByText('Loading Console').count(), 0)
      await newcomerPage.getByRole('button', { name: 'Create organisation' }).click()
      await newcomerPage.getByText('Enter an organisation name').waitFor()
      const orgInput = newcomerPage.getByLabel('Organisation name')
      await orgInput.fill('Customer One')
      fixture.state.failNextOrgCreate = true
      await newcomerPage.getByRole('button', { name: 'Create organisation' }).click()
      await newcomerPage.getByText('Billing service is unavailable').waitFor()
      assert.equal(await orgInput.inputValue(), 'Customer One')
      await newcomerPage.getByRole('button', { name: 'Try again' }).click()
      await newcomerPage.getByRole('heading', { level: 1, name: 'Products & access' }).waitFor({ timeout: 15000 })
      assert.match(await newcomerPage.locator('#org').innerText(), /Customer One/)
      await newcomerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Members', exact: true }).click()
      await newcomerPage.getByRole('heading', { level: 1, name: 'Members' }).waitFor()
      assert.match(await newcomerPage.locator('#page').innerText(), /New Customer[\s\S]*Owner/)
      await newcomerPage.getByRole('navigation', { name: 'Console' }).getByRole('button', { name: 'Usage', exact: true }).click()
      await newcomerPage.getByRole('heading', { level: 1, name: 'Usage' }).waitFor()
      assert.match(await newcomerPage.getByTestId('wallet-equation').innerText(), /\$0\.00 balance[\s\S]*\$0\.00 available/)
      assert.deepEqual(newcomerErrors, [])
    } finally {
      await newcomerContext.close()
    }
    assert.deepEqual(errors, [])
  } finally {
    await context.close().catch(() => {})
    await live.stop()
    await fixture.close()
  }
}

async function main() {
  const build = spawnSync(process.execPath, [viteBin, 'build'], {
    cwd: appRoot,
    env: process.env,
    stdio: 'inherit',
  })
  assert.equal(build.status, 0, 'production build failed')

  const demoPort = await freePort()
  const previewPort = await freePort()
  const oidcPort = await freePort()
  const livePort = await freePort()

  const demo = startVite(
    'demo',
    ['--mode', 'demo', '--host', '127.0.0.1', '--port', String(demoPort), '--strictPort'],
    { VITE_CONSOLE_NEXUS_URL: 'https://nexus.demo.example/console/' },
  )
  const preview = startVite('preview', [
    'preview',
    '--host',
    '127.0.0.1',
    '--port',
    String(previewPort),
    '--strictPort',
  ])
  const oidc = startVite(
    'oidc',
    ['--host', '127.0.0.1', '--port', String(oidcPort), '--strictPort'],
    {
      VITE_OIDC_AUTHORITY: 'http://127.0.0.1:59999',
      VITE_OIDC_CLIENT_ID: 'console-public-test',
    },
  )

  const demoUrl = `http://127.0.0.1:${demoPort}/`
  const previewUrl = `http://127.0.0.1:${previewPort}/`
  const oidcUrl = `http://127.0.0.1:${oidcPort}/`
  await Promise.all([
    waitForServer(demo, demoUrl),
    waitForServer(preview, previewUrl),
    waitForServer(oidc, oidcUrl),
  ])

  browser = await chromium.launch()
  await verifyDemo(demoUrl)
  console.log('PASS demo desktop, mobile, persistence, dialogs and navigation')
  await verifyProductionPreview(previewUrl)
  console.log('PASS production build fails closed without a fake-data fallback')
  await verifyConfiguredOidc(oidcUrl)
  console.log('PASS configured OIDC gate and callback fail closed')
  await verifyLiveJourney(livePort)
  console.log('PASS authenticated live Console subscription, invoice, organization switch and member journey')
}

try {
  await main()
} finally {
  await browser?.close().catch(() => {})
  await Promise.all(servers.map((server) => server.stop()))
}
