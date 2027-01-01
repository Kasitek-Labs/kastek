import * as React from 'react'
import { LogIn, LogOut } from 'lucide-react'
import { Avatar, AvatarFallback } from '@kasitek-labs/ui/avatar'
import { Skeleton } from '@kasitek-labs/ui/skeleton'
import kasitekLogo from './marks/kasitek.png'
import { createUserManager, isCallbackPath, safeAuthError } from './auth/oidc'
import { LiveConsole } from './console/LiveConsole'
import type { ConsoleConfig, OidcConfig } from './lib/config'

interface GateBrandProps {
  children: React.ReactNode
}

function GateBrand({ children }: GateBrandProps) {
  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-brand">
          <span className="logo">
            <img src={kasitekLogo} alt="" />
          </span>
          <b>KasiTek Console</b>
        </div>
        {children}
      </div>
    </div>
  )
}

function ConfigUnavailable({ missing }: { missing: string[] }) {
  return (
    <GateBrand>
      <div data-testid="gate-config-unavailable">
        <h1>Sign-in unavailable</h1>
        <p>OIDC configuration is missing.</p>
        <ul className="gate-list">
          {missing.map((name) => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
        <p>No customer data is loaded.</p>
      </div>
    </GateBrand>
  )
}

type AuthStatus = 'loading' | 'signed-out' | 'signed-in' | 'error'

interface AuthState {
  status: AuthStatus
  name: string
  email: string
  idToken: string
  subject: string
  error: string | null
  callback: boolean
}

function userIdentity(user: { profile: Record<string, unknown> }): { name: string; email: string } {
  const profile = user.profile ?? {}
  const rawName = typeof profile.name === 'string' ? profile.name.trim() : ''
  const rawEmail = typeof profile.email === 'string' ? profile.email.trim() : ''
  const email = rawEmail.slice(0, 160)
  const name = (rawName || email || 'Signed in').slice(0, 80)
  return { name, email }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function readingIdentity(user: {
  profile: Record<string, unknown>
  id_token?: string
}): {
  status: 'signed-in'
  name: string
  email: string
  idToken: string
  subject: string
  error: null
  callback: false
} {
  const identity = userIdentity(user)
  const subject = typeof user.profile?.sub === 'string' ? user.profile.sub : ''
  return {
    status: 'signed-in',
    ...identity,
    idToken: typeof user.id_token === 'string' ? user.id_token : '',
    subject,
    error: null,
    callback: false,
  }
}

async function initialAuthState(manager: ReturnType<typeof createUserManager>): Promise<AuthState> {
  if (isCallbackPath(window.location.pathname)) {
    try {
      const user = await manager.signinRedirectCallback()
      window.history.replaceState({}, '', '/')
      return readingIdentity(user)
    } catch (error) {
      return {
        status: 'error',
        name: '',
        email: '',
        idToken: '',
        subject: '',
        error: safeAuthError(error),
        callback: false,
      }
    }
  }

  try {
    const user = await manager.getUser()
    if (user && !user.expired) return readingIdentity(user)
    if (user) await manager.removeUser()
    return {
      status: 'signed-out',
      name: '',
      email: '',
      idToken: '',
      subject: '',
      error: null,
      callback: false,
    }
  } catch (error) {
    return {
      status: 'error',
      name: '',
      email: '',
      idToken: '',
      subject: '',
      error: safeAuthError(error),
      callback: false,
    }
  }
}

function AuthGate({ config, oidc }: { config: ConsoleConfig; oidc: OidcConfig }) {
  const manager = React.useMemo(() => createUserManager(oidc), [oidc])
  const initRef = React.useRef<Promise<AuthState> | null>(null)
  const [state, setState] = React.useState<AuthState>(() => ({
    status: 'loading',
    name: '',
    email: '',
    idToken: '',
    subject: '',
    error: null,
    callback: isCallbackPath(window.location.pathname),
  }))

  React.useEffect(() => {
    if (!initRef.current) initRef.current = initialAuthState(manager)
    let cancelled = false
    void initRef.current.then((next) => {
      if (!cancelled) setState(next)
    })
    return () => {
      cancelled = true
    }
  }, [manager])

  const signIn = React.useCallback(async () => {
    setState((current) => ({ ...current, error: null, status: 'loading', callback: false }))
    try {
      await manager.signinRedirect()
    } catch (error) {
      setState({
        status: 'error',
        name: '',
        email: '',
        idToken: '',
        subject: '',
        error: safeAuthError(error),
        callback: false,
      })
    }
  }, [manager])

  const signOut = React.useCallback(async () => {
    setState((current) => ({ ...current, error: null }))
    try {
      await manager.signoutRedirect()
    } catch (error) {
      try {
        await manager.removeUser()
      } catch {
        // The local session may already be gone.
      }
      setState({
        status: 'signed-out',
        name: '',
        email: '',
        idToken: '',
        subject: '',
        error: safeAuthError(error),
        callback: false,
      })
    }
  }, [manager])

  const expireSession = React.useCallback(async () => {
    try {
      await manager.removeUser()
    } catch {
      // The local OIDC session may already be gone.
    }
    setState({
      status: 'signed-out',
      name: '',
      email: '',
      idToken: '',
      subject: '',
      error: 'Session expired',
      callback: false,
    })
  }, [manager])

  const backToStart = React.useCallback(() => {
    window.history.replaceState({}, '', '/')
    setState({
      status: 'signed-out',
      name: '',
      email: '',
      idToken: '',
      subject: '',
      error: null,
      callback: false,
    })
  }, [])

  if (state.status === 'loading') {
    return (
      <GateBrand>
        <div data-testid="gate-loading" aria-busy="true">
          <h1>{state.callback ? 'Completing sign-in' : 'Checking session'}</h1>
          <Skeleton className="gate-skeleton" />
          <Skeleton className="gate-skeleton short" />
          <Skeleton className="gate-skeleton tall" />
        </div>
      </GateBrand>
    )
  }

  if (state.status === 'error') {
    return (
      <GateBrand>
        <div data-testid="gate-error">
          <h1>Sign-in failed</h1>
          <p className="gate-error" role="alert">
            {state.error ?? 'Sign-in failed'}
          </p>
          <div className="gate-actions">
            <button type="button" className="btn primary" onClick={() => void signIn()}>
              <LogIn aria-hidden="true" />
              Try again
            </button>
            <button type="button" className="btn" onClick={backToStart}>
              Back
            </button>
          </div>
        </div>
      </GateBrand>
    )
  }

  if (state.status === 'signed-in') {
    if (config.apiUrl) {
      return (
        <LiveConsole
          config={config}
          apiUrl={config.apiUrl}
          userName={state.name}
          userEmail={state.email}
          idToken={state.idToken}
          subject={state.subject}
          onSignOut={signOut}
          onSessionExpired={expireSession}
        />
      )
    }
    return (
      <GateBrand>
        <div data-testid="gate-api-unavailable">
          <h1>Console data unavailable</h1>
          <p>No customer console API is available.</p>
          <div className="gate-account">
            <Avatar className="avatar" style={{ background: '#ffd1ae' }}>
              <AvatarFallback>{initials(state.name)}</AvatarFallback>
            </Avatar>
            <span>
              <b>{state.name}</b>
              {state.email ? <small>{state.email}</small> : null}
            </span>
          </div>
          {state.error ? (
            <p className="gate-error" role="alert">
              {state.error}
            </p>
          ) : null}
          <div className="gate-actions">
            <button type="button" className="btn" onClick={() => void signOut()}>
              <LogOut aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </GateBrand>
    )
  }

  return (
    <GateBrand>
      <div data-testid="gate-sign-in">
        <h1>KasiTek Console</h1>
        <p>Customer access console</p>
        {state.error ? (
          <p className="gate-error" role="alert">
            {state.error}
          </p>
        ) : null}
        <div className="gate-actions">
          <button type="button" className="btn primary" onClick={() => void signIn()}>
            <LogIn aria-hidden="true" />
            Sign in
          </button>
        </div>
      </div>
    </GateBrand>
  )
}

export function App({ config }: { config: ConsoleConfig }) {
  if (!config.oidc) {
    return <ConfigUnavailable missing={config.missingOidc} />
  }
  return <AuthGate config={config} oidc={config.oidc} />
}
