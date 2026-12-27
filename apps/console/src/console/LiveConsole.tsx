import * as React from 'react'
import { Skeleton } from '@kasitek-labs/ui/skeleton'
import type { ConsoleConfig } from '../lib/config'
import {
  createLiveBillingClient,
  type BillingHubActions,
  type BillingHubState,
} from '../lib/billing-data'
import { ConsoleApp, type ConsoleActions } from './ConsoleApp'
import type { DemoState } from '../lib/model'

export function LiveConsole({
  config,
  apiUrl,
  userName,
  userEmail,
}: {
  config: ConsoleConfig
  apiUrl: string
  userName: string
  userEmail: string
}) {
  const client = React.useMemo(() => createLiveBillingClient(apiUrl), [apiUrl])
  const [billing, setBilling] = React.useState<BillingHubState | null>(null)
  const [error, setError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    const next = await client.loadHub()
    setBilling(next)
  }, [client])

  React.useEffect(() => {
    let active = true
    const params = new URLSearchParams(window.location.search)
    const reference = params.get('reference') || params.get('trxref')
    const payment = params.get('payment')
    const verify =
      payment === 'complete' && reference
        ? client
            .verifyCheckout(reference)
            .catch((cause) => {
              if (active) setError(cause instanceof Error ? cause.message : 'Verification failed')
            })
            .finally(() => {
              params.delete('payment')
              params.delete('reference')
              params.delete('trxref')
              const qs = params.toString()
              window.history.replaceState(
                {},
                '',
                `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`,
              )
            })
        : Promise.resolve()

    void verify
      .then(() => client.loadHub())
      .then((next) => {
        if (active) setBilling(next)
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Could not load billing')
      })

    return () => {
      active = false
    }
  }, [client])

  const consoleState = React.useMemo<DemoState>(
    () => ({
      version: 1,
      org: billing?.orgName ?? 'Organisation',
      people: [
        {
          id: 'owner',
          name: userName,
          email: userEmail,
          color: '#ffd1ae',
          role: 'Owner',
        },
      ],
      invitations: [],
      access: { nexus: ['owner'], spectra: ['owner'], ripple: ['owner'], vessel: ['owner'] },
      events: [],
    }),
    [billing?.orgName, userName, userEmail],
  )

  const noopActions = React.useMemo<ConsoleActions>(
    () => ({
      setProductAccess: () => {},
      toggleMemberAccess: () => {},
      inviteMember: () => {},
      renameOrganisation: () => {},
      resetDemo: () => {},
    }),
    [],
  )

  const billingActions = React.useMemo<BillingHubActions>(
    () => ({
      checkoutPlan: async (planKey) => {
        const result = await client.checkoutPlan(planKey)
        window.location.assign(result.authorizationUrl)
      },
      scheduleDowngrade: async (subscriptionId, planKey) => {
        await client.scheduleDowngrade(subscriptionId, planKey)
        await refresh()
      },
      cancelScheduledDowngrade: async (subscriptionId) => {
        await client.cancelScheduledDowngrade(subscriptionId)
        await refresh()
      },
      cancelSubscription: async (subscriptionId) => {
        await client.cancelSubscription(subscriptionId)
        await refresh()
      },
      reactivateSubscription: async (subscriptionId) => {
        await client.reactivateSubscription(subscriptionId)
        await refresh()
      },
      checkoutCreditPack: async (packKey) => {
        const result = await client.checkoutCreditPack(packKey)
        window.location.assign(result.authorizationUrl)
      },
      upsertSpendCap: async (input) => {
        await client.upsertSpendCap(input)
        await refresh()
      },
      deleteSpendCap: async (capId) => {
        await client.deleteSpendCap(capId)
        await refresh()
      },
    }),
    [client, refresh],
  )

  if (!billing && !error) {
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

  if (!billing && error) {
    return (
      <div className="gate">
        <div className="gate-card">
          <h1>Console unavailable</h1>
          <p className="gate-error" role="alert">{error}</p>
        </div>
      </div>
    )
  }

  return (
    <ConsoleApp
      config={config}
      state={consoleState}
      actions={noopActions}
      billing={billing ?? undefined}
      billingActions={billingActions}
    />
  )
}
