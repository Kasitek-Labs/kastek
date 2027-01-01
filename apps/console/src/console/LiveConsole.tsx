import * as React from 'react'
import { LogOut } from 'lucide-react'
import { Skeleton } from '@kasitek-labs/ui/skeleton'
import { isSafeHttpUrl, type ConsoleConfig } from '../lib/config'
import {
  ConsoleApiError,
  createConsoleApiClient,
  exchangeConsoleSession,
  revokeConsoleSession,
  type BillingHubActions,
  type BillingHubState,
  type OrganizationLoadResult,
  type OrganizationMembership,
  type ConsoleApiClient,
} from '../lib/billing-data'
import {
  clearStoredCoreSession,
  clearStoredOrgId,
  readStoredCoreSession,
  readStoredOrgId,
  writeStoredCoreSession,
  writeStoredOrgId,
} from '../lib/session'
import { ConsoleApp, type ConsoleActions, type ConsoleBanner } from './ConsoleApp'
import { FirstOrganisationOnboarding } from './Onboarding'
import { resolveOrganizationId } from '../lib/org-selection'
import type { DemoPerson, DemoState, Role } from '../lib/model'

const PERSON_COLORS = ['#ffd1ae', '#bfaeff', '#85e0c4', '#efaaba', '#aecfff', '#f0dc91']

function displayRole(role: OrganizationMembership['role']): Role {
  if (role === 'OWNER') return 'Owner'
  if (role === 'ADMIN') return 'Admin'
  return 'Member'
}

function toPerson(
  member: { userId: string; name: string | null; email: string | null; role: OrganizationMembership['role'] },
  index: number,
): DemoPerson {
  const name = member.name?.trim() || member.email || 'Member'
  return {
    id: member.userId,
    name,
    email: member.email ?? '',
    role: displayRole(member.role),
    color: PERSON_COLORS[index % PERSON_COLORS.length]!,
  }
}

function errorText(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

function isSessionExpired(cause: unknown): boolean {
  return cause instanceof ConsoleApiError && cause.status === 401
}

function queryOrgId(): string | null {
  if (typeof window === 'undefined') return null
  const value = new URLSearchParams(window.location.search).get('org')?.trim()
  return value || null
}

function queryReturnDestination(): string | null {
  if (typeof window === 'undefined') return null
  const raw = new URLSearchParams(window.location.search).get('return')?.trim()
  if (!raw || !isSafeHttpUrl(raw)) return null
  return new URL(raw).toString()
}

function selectOrgId(
  result: { orgs: OrganizationMembership[]; activeOrgId: string | null },
  subject: string,
  preferredId?: string | null,
): string | null {
  return resolveOrganizationId(result, {
    requestedOrgId: queryOrgId(),
    preferredOrgId: preferredId ?? null,
    storedOrgId: subject ? readStoredOrgId(subject) : null,
  })
}

export function LiveConsole({
  config,
  apiUrl,
  userName,
  userEmail,
  idToken,
  subject,
  onSignOut,
  onSessionExpired,
}: {
  config: ConsoleConfig
  apiUrl: string
  userName: string
  userEmail: string
  idToken: string
  subject: string
  onSignOut: () => Promise<void>
  onSessionExpired: () => Promise<void>
}) {
  const [sessionToken, setSessionToken] = React.useState<string | null>(null)
  const [sessionError, setSessionError] = React.useState<string | null>(null)
  const [sessionAttempt, setSessionAttempt] = React.useState(0)
  const [orgs, setOrgs] = React.useState<OrganizationMembership[]>([])
  const [activeOrgId, setActiveOrgId] = React.useState<string | null>(null)
  const [orgData, setOrgData] = React.useState<OrganizationLoadResult | null>(null)
  const [billing, setBilling] = React.useState<BillingHubState | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [verifyError, setVerifyError] = React.useState<string | null>(null)
  const [verifyAttempt, setVerifyAttempt] = React.useState(0)
  const [refreshTick, setRefreshTick] = React.useState(0)
  const [loading, setLoading] = React.useState(true)
  const [creatingOrg, setCreatingOrg] = React.useState(false)
  const [onboardingError, setOnboardingError] = React.useState<string | null>(null)
  const [pendingCreatedOrgId, setPendingCreatedOrgId] = React.useState<string | null>(null)
  const returnTo = React.useMemo(() => queryReturnDestination(), [])
  const requestSequence = React.useRef(0)
  const verifiedReference = React.useRef<string | null>(null)
  const loadedOrgRef = React.useRef<string | null>(null)

  const client = React.useMemo<ConsoleApiClient | null>(
    () => (sessionToken ? createConsoleApiClient(apiUrl, sessionToken) : null),
    [apiUrl, sessionToken],
  )

  const failSession = React.useCallback(
    (cause: unknown, fallback: string): boolean => {
      if (isSessionExpired(cause)) {
        clearStoredCoreSession()
        clearStoredOrgId()
        void onSessionExpired()
        return true
      }
      return false
    },
    [onSessionExpired],
  )

  // Exchange the verified Ory ID token for a Core session once; reuse an
  // unexpired session token for the same Ory subject across reloads.
  React.useEffect(() => {
    let active = true
    setSessionError(null)
    async function establish() {
      const stored = subject ? readStoredCoreSession(subject) : null
      if (stored) {
        if (active) setSessionToken(stored.token)
        return
      }
      if (!idToken) {
        if (active) setSessionError('Sign-in did not provide an identity token')
        return
      }
      try {
        const exchanged = await exchangeConsoleSession(apiUrl, idToken)
        if (subject) {
          writeStoredCoreSession({
            token: exchanged.token,
            expiresAt: exchanged.expiresAt,
            subject,
          })
        }
        if (active) setSessionToken(exchanged.token)
      } catch (cause) {
        if (active) setSessionError(errorText(cause, 'Could not connect to Console'))
      }
    }
    void establish()
    return () => {
      active = false
    }
  }, [apiUrl, idToken, subject, sessionAttempt])

  // Load the caller's real Core memberships. The selected organization is a
  // preference only; every Core request re-verifies membership server-side.
  React.useEffect(() => {
    if (!client) return
    let active = true
    setLoadError(null)
    if (loadedOrgRef.current === null) setLoading(true)
    void client
      .listOrganizations()
      .then((result) => {
        if (!active) return
        setOrgs(result.orgs)
        const selected = selectOrgId(result, subject)
        setActiveOrgId(selected)
        if (selected && subject) writeStoredOrgId(subject, selected)
        if (!selected) {
          setBilling(null)
          setOrgData(null)
          setLoading(false)
        }
      })
      .catch((cause) => {
        if (!active) return
        if (failSession(cause, 'Organisations unavailable')) return
        setLoadError(errorText(cause, 'Organisations unavailable'))
        setLoading(false)
      })
    return () => {
      active = false
    }
  }, [client, subject, failSession, refreshTick])

  // Organization switch clears the previous organization immediately and
  // ignores stale in-flight responses.
  React.useEffect(() => {
    if (!client || !activeOrgId) return
    let cancelled = false
    const sequence = ++requestSequence.current
    const membership = orgs.find((org) => org.id === activeOrgId)
    const canManage = membership?.role === 'OWNER' || membership?.role === 'ADMIN'
    const partnerContext = membership?.kind === 'agency_partner'
    const switchingOrganization = loadedOrgRef.current !== activeOrgId
    if (switchingOrganization) {
      setBilling(null)
      setOrgData(null)
      setLoading(true)
    }
    setLoadError(null)
    void Promise.all([
      partnerContext
        ? Promise.resolve({
            orgName: membership?.name ?? 'Vessel partner',
            members: [],
            invitations: [],
            errors: {},
          })
        : client.loadOrganization(activeOrgId, canManage),
      client.loadBillingHub(activeOrgId, membership?.name ?? 'Organisation'),
    ])
      .then(([organization, hub]) => {
        if (cancelled || sequence !== requestSequence.current) return
        loadedOrgRef.current = activeOrgId
        setOrgData(organization)
        setBilling({ ...hub, orgName: organization.orgName || membership?.name || 'Organisation' })
        setLoading(false)
      })
      .catch((cause) => {
        if (cancelled || sequence !== requestSequence.current) return
        if (failSession(cause, 'Console unavailable')) return
        setLoadError(errorText(cause, 'Console unavailable'))
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [client, activeOrgId, orgs, refreshTick, failSession])

  // Verify Paystack return references once per organization and reference.
  React.useEffect(() => {
    if (!client || !activeOrgId) return
    const params = new URLSearchParams(window.location.search)
    const reference = params.get('reference') || params.get('trxref')
    const payment = params.get('payment')
    if (payment !== 'complete' || !reference) return
    const key = `${activeOrgId}:${reference}`
    if (verifiedReference.current === key) return
    verifiedReference.current = key
    let active = true
    setVerifyError(null)
    void client
      .verifyCheckout(activeOrgId, reference)
      .then((result) => {
        if (!active) return
        params.delete('payment')
        params.delete('reference')
        params.delete('trxref')
        let returnHash = ''
        try {
          returnHash = window.sessionStorage.getItem('kasitek.console.return') ?? ''
          window.sessionStorage.removeItem('kasitek.console.return')
        } catch {
          returnHash = ''
        }
        const qs = params.toString()
        const targetHash = returnHash || window.location.hash
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}${qs ? `?${qs}` : ''}${targetHash}`,
        )
        if (targetHash) window.dispatchEvent(new HashChangeEvent('hashchange'))
        if (result.status !== 'completed') {
          setVerifyError(
            result.status === 'pending'
              ? 'Payment is still pending confirmation'
              : 'Payment verification did not complete',
          )
        }
        setRefreshTick((value) => value + 1)
      })
      .catch((cause) => {
        if (!active) return
        if (failSession(cause, 'Verification failed')) return
        setVerifyError(errorText(cause, 'Verification failed'))
      })
    return () => {
      active = false
    }
  }, [client, activeOrgId, verifyAttempt, failSession])

  const refresh = React.useCallback(() => {
    setVerifyError(null)
    setRefreshTick((value) => value + 1)
  }, [])

  const reloadOrganization = React.useCallback(async () => {
    if (!client || !activeOrgId) return
    const membership = orgs.find((org) => org.id === activeOrgId)
    if (membership?.kind === 'agency_partner') return
    const canManage = membership?.role === 'OWNER' || membership?.role === 'ADMIN'
    const next = await client.loadOrganization(activeOrgId, canManage)
    setOrgData(next)
    setBilling((current) =>
      current ? { ...current, orgName: next.orgName || current.orgName } : current,
    )
  }, [client, activeOrgId, orgs])

  const handleSignOut = React.useCallback(async () => {
    const token = sessionToken
    clearStoredCoreSession()
    clearStoredOrgId()
    if (token) await revokeConsoleSession(apiUrl, token)
    await onSignOut()
  }, [apiUrl, sessionToken, onSignOut])

  const chooseVerifiedOrganisation = React.useCallback(
    (orgId: string) => {
      if (subject) writeStoredOrgId(subject, orgId)
      const params = new URLSearchParams(window.location.search)
      params.set('org', orgId)
      window.history.replaceState(
        {},
        '',
        `${window.location.pathname}?${params.toString()}${window.location.hash}`,
      )
      setLoadError(null)
      setActiveOrgId(orgId)
    },
    [subject],
  )

  async function applyCreatedOrganisationList(createdId: string): Promise<void> {
    if (!client) throw new Error('Session is not ready')
    const result = await client.listOrganizations()
    if (!result.orgs.some((org) => org.id === createdId)) {
      throw new Error('Organisation created but could not be loaded')
    }
    setOrgs(result.orgs)
    const selected = selectOrgId(result, subject, createdId)
    if (!selected) throw new Error('Organisation created but could not be loaded')
    if (subject) writeStoredOrgId(subject, selected)
    setActiveOrgId(selected)
    setPendingCreatedOrgId(null)
    setOnboardingError(null)
  }

  async function createFirstOrganisation(name: string): Promise<void> {
    if (!client || creatingOrg) return
    setCreatingOrg(true)
    setOnboardingError(null)
    let createdId: string
    try {
      const created = await client.createOrganization(name)
      createdId = created.id
    } catch (cause) {
      if (failSession(cause, 'Could not create organisation')) {
        setCreatingOrg(false)
        return
      }
      if (cause instanceof ConsoleApiError && cause.retryable) {
        try {
          const recovered = await client.listOrganizations()
          const match = recovered.orgs.find(
            (org) => org.name.trim().toLowerCase() === name.trim().toLowerCase(),
          )
          if (match) {
            setOrgs(recovered.orgs)
            if (subject) writeStoredOrgId(subject, match.id)
            setActiveOrgId(match.id)
            setOnboardingError(null)
            setCreatingOrg(false)
            return
          }
        } catch {
          // Fall through to the original create error.
        }
      }
      setOnboardingError(errorText(cause, 'Could not create organisation'))
      setCreatingOrg(false)
      return
    }
    setPendingCreatedOrgId(createdId)
    try {
      await applyCreatedOrganisationList(createdId)
      loadedOrgRef.current = null
      setLoading(true)
    } catch (cause) {
      if (failSession(cause, 'Organisation created but could not load Console')) {
        setCreatingOrg(false)
        return
      }
      setOnboardingError(errorText(cause, 'Organisation created but could not load Console'))
    } finally {
      setCreatingOrg(false)
    }
  }

  async function recoverCreatedOrganisation(): Promise<void> {
    if (!client || !pendingCreatedOrgId || creatingOrg) return
    setCreatingOrg(true)
    setOnboardingError(null)
    try {
      await applyCreatedOrganisationList(pendingCreatedOrgId)
      loadedOrgRef.current = null
      setLoading(true)
    } catch (cause) {
      if (!failSession(cause, 'Organisation created but could not load Console')) {
        setOnboardingError(
          errorText(cause, 'Organisation created but could not load Console'),
        )
      }
    } finally {
      setCreatingOrg(false)
    }
  }

  const startCheckout = React.useCallback(
    async (
      run: (orgId: string, returnUrl: string) => Promise<{ authorizationUrl: string }>,
      returnHash: string,
    ) => {
      if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
      const params = new URLSearchParams({
        org: activeOrgId,
        payment: 'complete',
      })
      if (returnTo) params.set('return', returnTo)
      const returnUrl = `${window.location.origin}/?${params.toString()}`
      const result = await run(activeOrgId, returnUrl)
      try {
        window.sessionStorage.setItem('kasitek.console.return', returnHash)
      } catch {
        // Return hash persistence is optional.
      }
      window.location.assign(result.authorizationUrl)
    },
    [client, activeOrgId, returnTo],
  )

  const actions = React.useMemo<ConsoleActions>(
    () => ({
      setProductAccess: () => {},
      toggleMemberAccess: () => {},
      inviteMember: async (email: string, role: Exclude<Role, 'Owner'>) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        try {
          await client.inviteMember(
            activeOrgId,
            email,
            role === 'Admin' ? 'ADMIN' : 'MEMBER',
          )
        } catch (cause) {
          if (failSession(cause, 'Invitation failed')) return
          throw cause
        }
        await reloadOrganization()
      },
      renameOrganisation: async (name: string) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        try {
          await client.renameOrganization(activeOrgId, name)
        } catch (cause) {
          if (failSession(cause, 'Could not rename organisation')) return
          throw cause
        }
        setOrgs((current) =>
          current.map((org) => (org.id === activeOrgId ? { ...org, name } : org)),
        )
        setOrgData((current) =>
          current ? { ...current, orgName: name } : current,
        )
        setBilling((current) => (current ? { ...current, orgName: name } : current))
      },
      resetDemo: () => {},
      updateMemberRole: async (userId, role) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        try {
          await client.updateMemberRole(
            activeOrgId,
            userId,
            role === 'Owner' ? 'OWNER' : role === 'Admin' ? 'ADMIN' : 'MEMBER',
          )
        } catch (cause) {
          if (failSession(cause, 'Role update failed')) return
          throw cause
        }
        await reloadOrganization()
      },
      removeMember: async (userId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        try {
          await client.removeMember(activeOrgId, userId)
        } catch (cause) {
          if (failSession(cause, 'Member removal failed')) return
          throw cause
        }
        await reloadOrganization()
      },
      revokeInvitation: async (invitationId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        try {
          await client.revokeInvitation(activeOrgId, invitationId)
        } catch (cause) {
          if (failSession(cause, 'Invitation revocation failed')) return
          throw cause
        }
        await reloadOrganization()
      },
      switchOrg: (orgId: string) => {
        if (orgId === activeOrgId) return
        if (subject) writeStoredOrgId(subject, orgId)
        const params = new URLSearchParams(window.location.search)
        params.set('org', orgId)
        window.history.replaceState(
          {},
          '',
          `${window.location.pathname}?${params.toString()}${window.location.hash}`,
        )
        setActiveOrgId(orgId)
      },
      signOut: handleSignOut,
    }),
    [
      client,
      activeOrgId,
      reloadOrganization,
      failSession,
      subject,
      handleSignOut,
    ],
  )

  const billingActions = React.useMemo<BillingHubActions>(
    () => ({
      checkoutPlan: async (planKey) => {
        await startCheckout(
          (orgId, returnUrl) => {
            if (!client) throw new Error('Session is not ready')
            return client.checkoutPlan(orgId, planKey, returnUrl)
          },
          '#subscriptions',
        )
      },
      scheduleDowngrade: async (subscriptionId, planKey) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.scheduleDowngrade(activeOrgId, subscriptionId, planKey)
        refresh()
      },
      cancelScheduledDowngrade: async (subscriptionId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.cancelScheduledDowngrade(activeOrgId, subscriptionId)
        refresh()
      },
      cancelSubscription: async (subscriptionId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.cancelSubscription(activeOrgId, subscriptionId)
        refresh()
      },
      reactivateSubscription: async (subscriptionId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.reactivateSubscription(activeOrgId, subscriptionId)
        refresh()
      },
      checkoutCreditPack: async (packKey) => {
        await startCheckout(
          (orgId, returnUrl) => {
            if (!client) throw new Error('Session is not ready')
            return client.checkoutCreditPack(orgId, packKey, returnUrl)
          },
          '#usage',
        )
      },
      upsertSpendCap: async (input) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.upsertSpendCap(activeOrgId, input)
        refresh()
      },
      deleteSpendCap: async (capId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        await client.deleteSpendCap(activeOrgId, capId)
        refresh()
      },
      managePaymentMethod: async (subscriptionId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        return client.managePaymentMethod(activeOrgId, subscriptionId)
      },
      loadInvoice: async (invoiceId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        return client.loadInvoice(activeOrgId, invoiceId)
      },
      downloadInvoicePdf: async (invoiceId, invoiceNumber) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        return client.downloadInvoicePdf(activeOrgId, invoiceId, invoiceNumber)
      },
      resendInvoice: async (invoiceId) => {
        if (!client || !activeOrgId) throw new Error('Organisation is not loaded')
        return client.resendInvoice(activeOrgId, invoiceId)
      },
    }),
    [client, activeOrgId, startCheckout, refresh],
  )

  const consoleState = React.useMemo<DemoState>(() => {
    const people = (orgData?.members ?? []).map((member, index) => toPerson(member, index))
    const invitations = (orgData?.invitations ?? []).map((invitation) => ({
      id: invitation.id,
      email: invitation.email,
      role: invitation.role === 'ADMIN' ? ('Admin' as const) : ('Member' as const),
      createdAt: invitation.createdAt ?? invitation.expiresAt,
    }))
    return {
      version: 1,
      org: orgData?.orgName || billing?.orgName || 'Organisation',
      people,
      invitations,
      access: { nexus: [], spectra: [], ripple: [], vessel: [] },
      events: [],
    }
  }, [orgData, userName, userEmail, billing?.orgName])

  const membership = orgs.find((org) => org.id === activeOrgId)
  const viewerRole = membership?.role
  const viewer = React.useMemo<DemoPerson>(
    () => ({
      id: 'viewer',
      name: userName || userEmail || 'Signed in',
      email: userEmail,
      role: viewerRole ? displayRole(viewerRole) : 'Member',
      color: '#ffd1ae',
    }),
    [userName, userEmail, viewerRole],
  )

  const banner = React.useMemo<ConsoleBanner | null>(() => {
    const errors = orgData?.errors ?? {}
    const messages = [errors.org, errors.members, errors.invitations].filter(
      (value): value is string => Boolean(value),
    )
    if (verifyError) {
      return {
        message: verifyError,
        retry: () => {
          verifiedReference.current = null
          setVerifyAttempt((value) => value + 1)
        },
      }
    }
    if (messages.length > 0) {
      return { message: messages[0]!, retry: refresh }
    }
    if (loadError) return { message: loadError, retry: refresh }
    return null
  }, [orgData?.errors, verifyError, loadError, refresh])

  if (!sessionToken) {
    if (sessionError) {
      return (
        <div className="gate">
          <div className="gate-card">
            <h1>Console unavailable</h1>
            <p className="gate-error" role="alert">
              {sessionError}
            </p>
            <div className="gate-actions">
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  setSessionToken(null)
                  setSessionAttempt((value) => value + 1)
                }}
              >
                Retry
              </button>
              <button type="button" className="btn" onClick={() => void handleSignOut()}>
                <LogOut aria-hidden="true" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )
    }
    return (
      <div className="gate">
        <div className="gate-card">
          <h1>Loading Console</h1>
          <Skeleton className="gate-skeleton" />
          <Skeleton className="gate-skeleton short" />
        </div>
      </div>
    )
  }

  if (loadError && !billing) {
    return (
      <div className="gate">
        <div className="gate-card">
          <h1>Console unavailable</h1>
          <p className="gate-error" role="alert">
            {loadError}
          </p>
          <div className="gate-actions">
            <button type="button" className="btn primary" onClick={refresh}>
              Retry
            </button>
            <button type="button" className="btn" onClick={() => void handleSignOut()}>
              <LogOut aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (!loading && !loadError && !billing && !activeOrgId && orgs.length === 0) {
    return (
      <FirstOrganisationOnboarding
        userEmail={userEmail}
        creating={creatingOrg}
        error={onboardingError}
        recoveryPending={pendingCreatedOrgId !== null}
        onCreate={createFirstOrganisation}
        onRetryLoad={recoverCreatedOrganisation}
        onSignOut={handleSignOut}
      />
    )
  }

  if (!loading && !loadError && !activeOrgId && orgs.length > 0) {
    return (
      <div className="gate">
        <div className="gate-card" data-testid="unverified-organization">
          <h1>Choose an organisation</h1>
          <p role="alert">This link refers to an organisation your account cannot access.</p>
          <div className="gate-actions">
            {orgs.map((org) => (
              <button
                key={org.id}
                type="button"
                className="btn"
                onClick={() => chooseVerifiedOrganisation(org.id)}
              >
                {org.name}
              </button>
            ))}
          </div>
          <div className="gate-actions">
            <button type="button" className="btn" onClick={() => void handleSignOut()}>
              <LogOut aria-hidden="true" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (loading || !billing || !orgData) {
    return (
      <div className="gate">
        <div className="gate-card">
          <h1>Loading Console</h1>
          <Skeleton className="gate-skeleton" />
          <Skeleton className="gate-skeleton short" />
        </div>
      </div>
    )
  }

  return (
    <ConsoleApp
      config={config}
      state={consoleState}
      actions={actions}
      billing={billing}
      billingActions={billingActions}
      live
      canManage={viewerRole === 'OWNER' || viewerRole === 'ADMIN'}
      isOwner={viewerRole === 'OWNER'}
      viewer={viewer}
      orgs={orgs}
      activeOrgId={activeOrgId}
      banner={banner}
      onRetry={refresh}
      returnTo={returnTo}
      payerContext={membership?.kind === 'agency_partner'}
    />
  )
}
