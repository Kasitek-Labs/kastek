import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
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
}

try {
  await main()
} finally {
  await browser?.close().catch(() => {})
  await Promise.all(servers.map((server) => server.stop()))
}
