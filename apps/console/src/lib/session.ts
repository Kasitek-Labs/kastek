const SESSION_KEY = 'kasitek.console.core.v1'
const ORG_KEY = 'kasitek.console.org.v1'

export interface StoredCoreSession {
  token: string
  expiresAt: string
  subject: string
}

function storage(): Storage | null {
  try {
    return window.sessionStorage
  } catch {
    return null
  }
}

export function readStoredCoreSession(subject: string): StoredCoreSession | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(SESSION_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredCoreSession>
    if (
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.expiresAt !== 'string' ||
      parsed.subject !== subject
    )
      return null
    const expires = Date.parse(parsed.expiresAt)
    if (!Number.isFinite(expires) || expires <= Date.now() + 30_000) return null
    return { token: parsed.token, expiresAt: parsed.expiresAt, subject }
  } catch {
    return null
  }
}

export function writeStoredCoreSession(session: StoredCoreSession): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(SESSION_KEY, JSON.stringify(session))
  } catch {
    // Session storage can be unavailable in restricted contexts.
  }
}

export function clearStoredCoreSession(): void {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(SESSION_KEY)
  } catch {
    // Ignore storage access failures.
  }
}

export function readStoredOrgId(subject: string): string | null {
  const store = storage()
  if (!store) return null
  try {
    const raw = store.getItem(ORG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { subject?: unknown; orgId?: unknown }
    if (parsed.subject !== subject || typeof parsed.orgId !== 'string') return null
    return parsed.orgId || null
  } catch {
    return null
  }
}

export function writeStoredOrgId(subject: string, orgId: string): void {
  const store = storage()
  if (!store) return
  try {
    store.setItem(ORG_KEY, JSON.stringify({ subject, orgId }))
  } catch {
    // Ignore storage access failures.
  }
}

export function clearStoredOrgId(): void {
  const store = storage()
  if (!store) return
  try {
    store.removeItem(ORG_KEY)
  } catch {
    // Ignore storage access failures.
  }
}
