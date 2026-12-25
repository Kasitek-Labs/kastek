import * as React from 'react'
import type { ConsoleConfig, ProductId } from '../lib/config'
import {
  productIdToCatalogKey,
  type BillingHubActions,
  type BillingHubState,
} from '../lib/billing-data'
import {
  applyDemoCreditPackPurchase,
  applyDemoPlanChange,
  createInitialDemoBillingState,
} from './billing-demo'
import {
  addInvitation,
  createInitialDemoState,
  DEMO_STORAGE_KEY,
  parseDemoState,
  renameOrganisation,
  serializeDemoState,
  setProductAccess,
  toggleMemberAccess,
  type DemoState,
  type Role,
} from '../lib/model'
import { ConsoleApp, type ConsoleActions } from '../console/ConsoleApp'

function readStoredState(): DemoState {
  try {
    return parseDemoState(window.localStorage.getItem(DEMO_STORAGE_KEY))
  } catch {
    return createInitialDemoState()
  }
}

export function DemoApp({ config }: { config: ConsoleConfig }) {
  const [state, setState] = React.useState<DemoState>(() => readStoredState())
  const [billing, setBilling] = React.useState<BillingHubState>(() =>
    createInitialDemoBillingState(),
  )

  React.useEffect(() => {
    try {
      window.localStorage.setItem(DEMO_STORAGE_KEY, serializeDemoState(state))
    } catch {
      // Storage can be unavailable in private or restricted browser contexts.
    }
  }, [state])

  const actions = React.useMemo<ConsoleActions>(
    () => ({
      setProductAccess: (productId: ProductId, personIds: string[]) => {
        setState((current) => setProductAccess(current, productId, personIds))
      },
      toggleMemberAccess: (productId: ProductId, personId: string, enabled: boolean) => {
        setState((current) => toggleMemberAccess(current, productId, personId, enabled))
      },
      inviteMember: (email: string, role: Exclude<Role, 'Owner'>) => {
        setState((current) => addInvitation(current, email, role))
      },
      renameOrganisation: (name: string) => {
        setState((current) => renameOrganisation(current, name))
      },
      resetDemo: () => {
        try {
          window.localStorage.removeItem(DEMO_STORAGE_KEY)
        } catch {
          // Ignore storage access failures; state still resets in memory.
        }
        setState(createInitialDemoState())
        setBilling(createInitialDemoBillingState())
      },
    }),
    [],
  )

  const billingActions = React.useMemo<BillingHubActions>(
    () => ({
      checkoutPlan: async (planKey) => {
        setBilling((current) => applyDemoPlanChange(current, planKey))
      },
      scheduleDowngrade: async (_subscriptionId, planKey) => {
        setBilling((current) => applyDemoPlanChange(current, planKey))
      },
      cancelScheduledDowngrade: async () => {
        setBilling((current) =>
          current.subscription
            ? {
                ...current,
                subscription: {
                  ...current.subscription,
                  scheduledPlanKey: null,
                  scheduledPlanName: null,
                },
              }
            : current,
        )
      },
      cancelSubscription: async () => {
        setBilling((current) =>
          current.subscription
            ? {
                ...current,
                subscription: { ...current.subscription, cancelAtPeriodEnd: true },
              }
            : current,
        )
      },
      reactivateSubscription: async () => {
        setBilling((current) =>
          current.subscription
            ? {
                ...current,
                subscription: { ...current.subscription, cancelAtPeriodEnd: false },
              }
            : current,
        )
      },
      checkoutCreditPack: async (packKey) => {
        setBilling((current) => applyDemoCreditPackPurchase(current, packKey))
      },
      upsertSpendCap: async (input) => {
        setBilling((current) => ({
          ...current,
          spendCaps: [
            ...current.spendCaps.filter(
              (cap) =>
                !(
                  cap.product === input.targetProduct &&
                  cap.workspaceId === input.workspaceId
                ),
            ),
            {
              id: `cap_${Date.now()}`,
              product: input.targetProduct,
              workspaceId: input.workspaceId,
              monthlyLimitMicroUsd: input.monthlyLimitMicroUsd,
              active: true,
              currentSpentMicroUsd: '0',
            },
          ],
        }))
      },
      deleteSpendCap: async (capId) => {
        setBilling((current) => ({
          ...current,
          spendCaps: current.spendCaps.filter((cap) => cap.id !== capId),
        }))
      },
      activateProduct: (productId) => {
        const key = productIdToCatalogKey(productId)
        setBilling((current) => ({
          ...current,
          activations: current.activations.map((item) =>
            item.product === key ? { ...item, status: 'active' } : item,
          ),
        }))
      },
    }),
    [],
  )

  return (
    <ConsoleApp
      config={config}
      state={state}
      actions={actions}
      billing={{ ...billing, orgName: state.org }}
      billingActions={billingActions}
    />
  )
}
