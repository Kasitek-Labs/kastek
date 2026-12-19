import { UserManager, WebStorageStateStore } from 'oidc-client-ts'
import type { OidcConfig } from '../lib/config'

/**
 * Public browser client. Authorization code with PKCE (S256) is enabled by
 * oidc-client-ts; no client secret is read or sent.
 */
export function createUserManager(config: OidcConfig): UserManager {
  return new UserManager({
    authority: config.authority,
    client_id: config.clientId,
    redirect_uri: config.redirectUri,
    post_logout_redirect_uri: config.postLogoutRedirectUri,
    response_type: 'code',
    scope: config.scope,
    disablePKCE: false,
    automaticSilentRenew: false,
    monitorSession: false,
    loadUserInfo: false,
    userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
  })
}

export function isCallbackPath(pathname: string): boolean {
  return pathname.replace(/\/+$/, '') === '/callback'
}

export function safeAuthError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
        ? error
        : 'Sign-in failed'
  const line = raw.split('\n')[0]?.replace(/\s+/g, ' ').trim() ?? ''
  return line ? line.slice(0, 220) : 'Sign-in failed'
}
