export type Role = 'Owner' | 'Admin' | 'Member'

export type EventIcon = 'History' | 'Plug' | 'User' | 'CircleCheck'

export interface DemoPerson {
  id: string
  name: string
  email: string
  role: Role
  color: string
}

export interface DemoInvitation {
  id: string
  email: string
  role: Exclude<Role, 'Owner'>
  createdAt: string
}

export interface DemoEvent {
  id: string
  text: string
  time: string
  icon: EventIcon
}

export type AccessMap = Record<'nexus' | 'spectra' | 'ripple' | 'vessel', string[]>

export interface DemoState {
  version: 1
  org: string
  people: DemoPerson[]
  access: AccessMap
  invitations: DemoInvitation[]
  events: DemoEvent[]
}

export const DEMO_STATE_VERSION = 1 as const
export const DEMO_STORAGE_KEY = 'kasitek.console.demo.v1'
export const MAX_ORG_NAME_LENGTH = 18

const PEOPLE: DemoPerson[] = [
  { id: 'enoch', name: 'Enoch Chirima', email: 'enoch@kasitek.co.za', role: 'Owner', color: '#ffd1ae' },
  { id: 'lerato', name: 'Lerato Mokoena', email: 'lerato@kasitek.co.za', role: 'Admin', color: '#bfaeff' },
  { id: 'tendai', name: 'Tendai Moyo', email: 'tendai@kasitek.co.za', role: 'Member', color: '#85e0c4' },
  { id: 'amara', name: 'Amara Okafor', email: 'amara@kasitek.co.za', role: 'Member', color: '#efaaba' },
  { id: 'sam', name: 'Sam Patel', email: 'sam@kasitek.co.za', role: 'Member', color: '#aecfff' },
  { id: 'nia', name: 'Nia Cole', email: 'nia@kasitek.co.za', role: 'Member', color: '#f0dc91' },
]

const PRODUCT_IDS = ['nexus', 'spectra', 'ripple', 'vessel'] as const

function clonePeople(): DemoPerson[] {
  return PEOPLE.map((person) => ({ ...person }))
}

function initialEvents(): DemoEvent[] {
  return [
    { id: 'seed-1', text: 'Lerato connected a Nexus server', time: '12 min ago', icon: 'Plug' },
    { id: 'seed-2', text: 'Enoch granted Tendai access to Spectra', time: '2 hr ago', icon: 'User' },
    { id: 'seed-3', text: 'Ripple subscription renewed', time: 'Yesterday', icon: 'CircleCheck' },
  ]
}

export function createInitialDemoState(): DemoState {
  return {
    version: DEMO_STATE_VERSION,
    org: 'KasiTek Labs',
    people: clonePeople(),
    access: {
      nexus: ['enoch', 'lerato', 'tendai', 'amara'],
      spectra: ['enoch', 'lerato', 'tendai'],
      ripple: ['enoch', 'lerato', 'tendai', 'amara', 'sam', 'nia'],
      vessel: ['enoch', 'lerato'],
    },
    invitations: [],
    events: initialEvents(),
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function uniqueId(prefix: string, existing: string[]): string {
  let index = existing.length + 1
  while (existing.includes(`${prefix}-${index}`)) index += 1
  return `${prefix}-${index}`
}

function makeEvent(state: DemoState, text: string, icon: EventIcon = 'History'): DemoEvent {
  return {
    id: uniqueId('event', state.events.map((event) => event.id)),
    text,
    time: 'Just now',
    icon,
  }
}

export function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

export function normalizeOrgName(
  value: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = value.trim()
  if (!trimmed) return { ok: false, error: 'Enter an organisation name' }
  if (trimmed.length > MAX_ORG_NAME_LENGTH) {
    return { ok: false, error: `Use ${MAX_ORG_NAME_LENGTH} characters or fewer` }
  }
  return { ok: true, value: trimmed }
}

export function validateInvitation(
  state: DemoState,
  email: string,
): { ok: true; email: string } | { ok: false; error: string } {
  const normalized = email.trim().toLowerCase()
  if (!normalized) return { ok: false, error: 'Enter an email address' }
  if (!isValidEmail(normalized)) return { ok: false, error: 'Enter a valid email address' }
  if (state.people.some((person) => person.email.toLowerCase() === normalized)) {
    return { ok: false, error: 'Already a member' }
  }
  if (state.invitations.some((invitation) => invitation.email === normalized)) {
    return { ok: false, error: 'Already invited' }
  }
  return { ok: true, email: normalized }
}

export function addInvitation(
  state: DemoState,
  email: string,
  role: Exclude<Role, 'Owner'>,
  createdAt: string = new Date().toISOString(),
): DemoState {
  const validation = validateInvitation(state, email)
  if (!validation.ok) return state
  const invitation: DemoInvitation = {
    id: uniqueId(
      'inv',
      state.invitations.map((item) => item.id),
    ),
    email: validation.email,
    role,
    createdAt,
  }
  return {
    ...state,
    invitations: [...state.invitations, invitation],
    events: [makeEvent(state, 'Created a member invitation'), ...state.events],
  }
}

export function renameOrganisation(state: DemoState, name: string): DemoState {
  const result = normalizeOrgName(name)
  if (!result.ok || result.value === state.org) return state
  return {
    ...state,
    org: result.value,
    events: [makeEvent(state, 'Updated organisation name'), ...state.events],
  }
}

export function setProductAccess(
  state: DemoState,
  productId: keyof AccessMap,
  personIds: string[],
): DemoState {
  const selected = new Set(personIds)
  selected.add('enoch')
  const ordered = state.people
    .filter((person) => selected.has(person.id) || person.id === 'enoch')
    .map((person) => person.id)
  const productName = productId.charAt(0).toUpperCase() + productId.slice(1)
  return {
    ...state,
    access: { ...state.access, [productId]: ordered },
    events: [makeEvent(state, `Updated ${productName} access`), ...state.events],
  }
}

export function toggleMemberAccess(
  state: DemoState,
  productId: keyof AccessMap,
  personId: string,
  enabled: boolean,
): DemoState {
  const person = state.people.find((item) => item.id === personId)
  if (!person) return state
  if (person.role === 'Owner' && !enabled) return state
  const current = state.access[productId]
  const hasAccess = current.includes(personId)
  if (hasAccess === enabled) return state
  const next = enabled
    ? state.people.filter((item) => current.includes(item.id) || item.id === personId).map((item) => item.id)
    : current.filter((item) => item !== personId)
  const productName = productId.charAt(0).toUpperCase() + productId.slice(1)
  const text = `${person.name}${enabled ? ' gained' : ' lost'} access to ${productName}`
  return {
    ...state,
    access: { ...state.access, [productId]: next },
    events: [makeEvent(state, text), ...state.events],
  }
}

export function countProductsForPerson(state: DemoState, personId: string): number {
  return PRODUCT_IDS.filter((productId) => state.access[productId].includes(personId)).length
}

export function reviveDemoState(raw: unknown): DemoState {
  const initial = createInitialDemoState()
  if (!isRecord(raw) || raw.version !== DEMO_STATE_VERSION) return initial

  const orgResult = typeof raw.org === 'string' ? normalizeOrgName(raw.org) : null
  const org = orgResult && orgResult.ok ? orgResult.value : initial.org

  const access: AccessMap = {
    nexus: [...initial.access.nexus],
    spectra: [...initial.access.spectra],
    ripple: [...initial.access.ripple],
    vessel: [...initial.access.vessel],
  }
  if (isRecord(raw.access)) {
    for (const productId of PRODUCT_IDS) {
      const rawList = raw.access[productId]
      if (!Array.isArray(rawList)) continue
      const ids = new Set(rawList.filter((id): id is string => typeof id === 'string'))
      ids.add('enoch')
      access[productId] = initial.people.filter((person) => ids.has(person.id)).map((person) => person.id)
    }
  }

  const validRoles = new Set(['Admin', 'Member'])
  const invitations: DemoInvitation[] = []
  if (Array.isArray(raw.invitations)) {
    for (const item of raw.invitations) {
      if (!isRecord(item)) continue
      if (typeof item.id !== 'string' || typeof item.email !== 'string') continue
      if (typeof item.role !== 'string' || !validRoles.has(item.role)) continue
      const email = item.email.trim().toLowerCase()
      if (!isValidEmail(email)) continue
      if (invitations.some((existing) => existing.id === item.id || existing.email === email)) continue
      invitations.push({
        id: item.id,
        email,
        role: item.role as DemoInvitation['role'],
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : new Date(0).toISOString(),
      })
    }
  }

  const eventIcons = new Set<EventIcon>(['History', 'Plug', 'User', 'CircleCheck'])
  const events: DemoEvent[] = []
  if (Array.isArray(raw.events)) {
    for (const item of raw.events) {
      if (!isRecord(item)) continue
      if (typeof item.id !== 'string' || typeof item.text !== 'string') continue
      const icon: EventIcon =
        typeof item.icon === 'string' && eventIcons.has(item.icon as EventIcon)
          ? (item.icon as EventIcon)
          : 'History'
      events.push({
        id: item.id,
        text: item.text.slice(0, 200),
        time: typeof item.time === 'string' ? item.time.slice(0, 40) : 'Just now',
        icon,
      })
    }
  }

  return {
    version: DEMO_STATE_VERSION,
    org,
    people: initial.people,
    access,
    invitations,
    events: Array.isArray(raw.events) ? events.slice(0, 100) : initial.events,
  }
}

export function parseDemoState(serialized: string | null): DemoState {
  if (!serialized) return createInitialDemoState()
  try {
    return reviveDemoState(JSON.parse(serialized))
  } catch {
    return createInitialDemoState()
  }
}

export function serializeDemoState(state: DemoState): string {
  return JSON.stringify(state)
}
