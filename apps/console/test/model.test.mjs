import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEMO_STATE_VERSION,
  DEMO_STORAGE_KEY,
  MAX_ORG_NAME_LENGTH,
  addInvitation,
  countProductsForPerson,
  createInitialDemoState,
  normalizeOrgName,
  parseDemoState,
  renameOrganisation,
  reviveDemoState,
  serializeDemoState,
  setProductAccess,
  toggleMemberAccess,
  validateInvitation,
} from '../src/lib/model.ts'

test('initial demo state matches the approved sample matrix', () => {
  const state = createInitialDemoState()
  assert.equal(state.version, DEMO_STATE_VERSION)
  assert.equal(state.org, 'KasiTek Labs')
  assert.equal(state.people.length, 6)
  assert.deepEqual(state.access, {
    nexus: ['enoch', 'lerato', 'tendai', 'amara'],
    spectra: ['enoch', 'lerato', 'tendai'],
    ripple: ['enoch', 'lerato', 'tendai', 'amara', 'sam', 'nia'],
    vessel: ['enoch', 'lerato'],
  })
  assert.equal(state.invitations.length, 0)
  assert.equal(state.events.length, 3)
  assert.equal(countProductsForPerson(state, 'enoch'), 4)
  assert.equal(countProductsForPerson(state, 'sam'), 1)
  assert.equal(DEMO_STORAGE_KEY, 'kasitek.console.demo.v1')
})

test('member matrix toggles access, keeps the owner, and records activity', () => {
  const initial = createInitialDemoState()
  assert.equal(toggleMemberAccess(initial, 'nexus', 'enoch', false), initial)
  assert.equal(toggleMemberAccess(initial, 'nexus', 'enoch', true), initial)
  assert.equal(toggleMemberAccess(initial, 'nexus', 'missing', true), initial)

  const added = toggleMemberAccess(initial, 'spectra', 'sam', true)
  assert.ok(added.access.spectra.includes('sam'))
  assert.match(added.events[0].text, /Sam Patel gained access to Spectra/)
  assert.equal(added.events.length, initial.events.length + 1)

  const removed = toggleMemberAccess(added, 'spectra', 'sam', false)
  assert.ok(!removed.access.spectra.includes('sam'))
  assert.match(removed.events[0].text, /Sam Patel lost access to Spectra/)
})

test('access modal saves a clean owner-inclusive list and ignores unknown ids', () => {
  const initial = createInitialDemoState()
  const saved = setProductAccess(initial, 'vessel', ['sam', 'unknown', 'tendai'])
  assert.deepEqual(saved.access.vessel, ['enoch', 'tendai', 'sam'])
  assert.match(saved.events[0].text, /Updated Vessel access/)
  assert.deepEqual(initial.access.vessel, ['enoch', 'lerato'])
})

test('invitation validation rejects empty, malformed, existing, and duplicate emails', () => {
  const initial = createInitialDemoState()
  assert.deepEqual(validateInvitation(initial, '  '), { ok: false, error: 'Enter an email address' })
  assert.deepEqual(validateInvitation(initial, 'not-an-email'), {
    ok: false,
    error: 'Enter a valid email address',
  })
  assert.deepEqual(validateInvitation(initial, 'ENOCH@kasitek.co.za '), {
    ok: false,
    error: 'Already a member',
  })

  const invited = addInvitation(initial, ' New.Member@Example.com ', 'Admin', '2026-12-19T10:00:00.000Z')
  assert.equal(initial.invitations.length, 0)
  assert.deepEqual(invited.invitations, [
    {
      id: 'inv-1',
      email: 'new.member@example.com',
      role: 'Admin',
      createdAt: '2026-12-19T10:00:00.000Z',
    },
  ])
  assert.match(invited.events[0].text, /Created a member invitation/)
  assert.deepEqual(validateInvitation(invited, 'new.member@example.com'), {
    ok: false,
    error: 'Already invited',
  })
  assert.equal(addInvitation(invited, 'new.member@example.com', 'Member'), invited)
})

test('organisation rename validates and records the change', () => {
  const initial = createInitialDemoState()
  assert.equal(normalizeOrgName('   ').ok, false)
  assert.equal(normalizeOrgName('x'.repeat(MAX_ORG_NAME_LENGTH + 1)).ok, false)
  assert.deepEqual(normalizeOrgName('  KasiTek Studio  '), { ok: true, value: 'KasiTek Studio' })
  assert.equal(renameOrganisation(initial, 'KasiTek Labs'), initial)
  assert.equal(renameOrganisation(initial, ''), initial)
  const renamed = renameOrganisation(initial, '  KasiTek Studio  ')
  assert.equal(renamed.org, 'KasiTek Studio')
  assert.match(renamed.events[0].text, /Updated organisation name/)
})

test('demo state persists locally and revives without trusting malformed storage', () => {
  const initial = createInitialDemoState()
  let state = renameOrganisation(initial, 'Demo Org')
  state = addInvitation(state, 'new@example.com', 'Member', '2026-12-19T10:00:00.000Z')
  state = toggleMemberAccess(state, 'nexus', 'sam', true)
  const restored = parseDemoState(serializeDemoState(state))
  assert.deepEqual(restored, state)

  assert.deepEqual(parseDemoState(null), initial)
  assert.deepEqual(parseDemoState('{broken'), initial)
  assert.deepEqual(parseDemoState('null'), initial)
  assert.deepEqual(parseDemoState('[]'), initial)
  assert.deepEqual(reviveDemoState({ version: 99 }), initial)
})

test('reviveDemoState adds the owner, drops unknown access and invalid invitations', () => {
  const revived = reviveDemoState({
    version: 1,
    org: 'x'.repeat(MAX_ORG_NAME_LENGTH + 10),
    access: {
      nexus: ['unknown', 'sam'],
      spectra: 'not-an-array',
      ripple: [42, null, 'lerato'],
      vessel: [],
    },
    invitations: [
      { id: 'a', email: 'ok@example.com', role: 'Admin', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'b', email: 'owner@example.com', role: 'Owner' },
      { id: 'c', email: 'bad-email', role: 'Member' },
      { id: 'a', email: 'dup@example.com', role: 'Member' },
    ],
    events: [
      { id: 'e1', text: 'Valid event', time: 'Now', icon: 'Plug' },
      { id: 'e2', text: 'Bogus icon', icon: 'Nope' },
      { bad: true },
    ],
  })
  assert.equal(revived.org, 'KasiTek Labs')
  assert.deepEqual(revived.access.nexus, ['enoch', 'sam'])
  assert.deepEqual(revived.access.spectra, ['enoch', 'lerato', 'tendai'])
  assert.deepEqual(revived.access.ripple, ['enoch', 'lerato'])
  assert.deepEqual(revived.access.vessel, ['enoch'])
  assert.equal(revived.invitations.length, 1)
  assert.equal(revived.invitations[0].email, 'ok@example.com')
  assert.equal(revived.events.length, 2)
  assert.equal(revived.events[1].icon, 'History')
  assert.equal(revived.people.length, 6)
})
