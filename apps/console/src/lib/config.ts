export type ProductId = 'nexus' | 'spectra' | 'ripple' | 'vessel'

export type ConsoleMode = 'demo' | 'production'

export interface ProductDefinition {
  id: ProductId
  name: string
  tagline: string
  color: string
  url: string
}

export interface OidcConfig {
  authority: string
  clientId: string
  redirectUri: string
  postLogoutRedirectUri: string
  scope: string
}

export interface ConsoleConfig {
  mode: ConsoleMode
  products: ProductDefinition[]
  oidc: OidcConfig | null
  missingOidc: string[]
  apiUrl: string | null
}

export const PRODUCT_DEFAULTS: ReadonlyArray<Omit<ProductDefinition, 'url'> & { defaultUrl: string; envKey: string }> = [
  {
    id: 'nexus',
    name: 'Nexus',
    tagline: 'Agents & deployments',
    color: '#AE68FA',
    defaultUrl: 'https://nexus.kasitek.co.za',
    envKey: 'VITE_CONSOLE_NEXUS_URL',
  },
  {
    id: 'spectra',
    name: 'Spectra',
    tagline: 'Evaluations & testing',
    color: '#E9FA37',
    defaultUrl: 'https://spectra.kasitek.co.za',
    envKey: 'VITE_CONSOLE_SPECTRA_URL',
  },
  {
    id: 'ripple',
    name: 'Ripple',
    tagline: 'Marketing & campaigns',
    color: '#FF492A',
    defaultUrl: 'https://ripple.kasitek.co.za',
    envKey: 'VITE_CONSOLE_RIPPLE_URL',
  },
  {
    id: 'vessel',
    name: 'Vessel',
    tagline: 'Client workspaces',
    color: '#BCE8C9',
    defaultUrl: 'https://vessel.kasitek.co.za',
    envKey: 'VITE_CONSOLE_VESSEL_URL',
  },
]

export const DEFAULT_OIDC_SCOPE = 'openid profile email'

type EnvRecord = Record<string, string | undefined>

function readString(env: EnvRecord, key: string): string {
  const value = env[key]
  return typeof value === 'string' ? value.trim() : ''
}

export function isSafeHttpUrl(value: string): boolean {
  if (!value || value.includes('\\')) return false
  try {
    const parsed = new URL(value)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0 &&
      parsed.username === '' &&
      parsed.password === ''
    )
  } catch {
    return false
  }
}

export function normalizeBaseUrl(value: string): string {
  const parsed = new URL(value.trim())
  const path = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${path}`
}

export function resolveProductUrl(configured: string | undefined, fallback: string): string {
  const value = (configured ?? '').trim()
  if (!value || !isSafeHttpUrl(value)) return fallback
  return normalizeBaseUrl(value)
}

export function resolveProducts(env: EnvRecord): ProductDefinition[] {
  return PRODUCT_DEFAULTS.map((product) => ({
    id: product.id,
    name: product.name,
    tagline: product.tagline,
    color: product.color,
    url: resolveProductUrl(env[product.envKey], product.defaultUrl),
  }))
}

export function resolveOidcConfig(
  env: EnvRecord,
  origin: string,
): { config: OidcConfig | null; missing: string[] } {
  const missing: string[] = []
  const rawAuthority = readString(env, 'VITE_OIDC_AUTHORITY')
  const authority = rawAuthority && isSafeHttpUrl(rawAuthority) ? normalizeBaseUrl(rawAuthority) : ''
  if (!authority) missing.push('VITE_OIDC_AUTHORITY')

  const clientId = readString(env, 'VITE_OIDC_CLIENT_ID')
  if (!clientId) missing.push('VITE_OIDC_CLIENT_ID')

  const baseOrigin = isSafeHttpUrl(origin) ? normalizeBaseUrl(origin) : ''
  const rawRedirect = readString(env, 'VITE_OIDC_REDIRECT_URI')
  let redirectUri = baseOrigin ? `${baseOrigin}/callback` : ''
  if (rawRedirect) {
    if (isSafeHttpUrl(rawRedirect)) redirectUri = rawRedirect
    else missing.push('VITE_OIDC_REDIRECT_URI')
  }
  if (!redirectUri) missing.push('VITE_OIDC_REDIRECT_URI')

  const rawPostLogout = readString(env, 'VITE_OIDC_POST_LOGOUT_REDIRECT_URI')
  let postLogoutRedirectUri = baseOrigin
  if (rawPostLogout) {
    if (isSafeHttpUrl(rawPostLogout)) postLogoutRedirectUri = rawPostLogout
    else missing.push('VITE_OIDC_POST_LOGOUT_REDIRECT_URI')
  }
  if (!postLogoutRedirectUri) missing.push('VITE_OIDC_POST_LOGOUT_REDIRECT_URI')

  const scope = readString(env, 'VITE_OIDC_SCOPE') || DEFAULT_OIDC_SCOPE

  if (missing.length > 0) return { config: null, missing }
  return {
    config: { authority, clientId, redirectUri, postLogoutRedirectUri, scope },
    missing: [],
  }
}

export function resolveApiUrl(env: EnvRecord): string | null {
  const raw = readString(env, 'VITE_CONSOLE_API_URL')
  if (!raw || !isSafeHttpUrl(raw)) return null
  return normalizeBaseUrl(raw)
}

export function resolveConsoleConfig(env: EnvRecord, mode: string, origin: string): ConsoleConfig {
  const isDemo = mode === 'demo'
  const products = resolveProducts(env)
  if (isDemo) {
    return { mode: 'demo', products, oidc: null, missingOidc: [], apiUrl: null }
  }
  const { config, missing } = resolveOidcConfig(env, origin)
  return { mode: 'production', products, oidc: config, missingOidc: missing, apiUrl: resolveApiUrl(env) }
}
