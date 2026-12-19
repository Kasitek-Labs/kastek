import * as React from 'react'
import type { ConsoleConfig, ProductId } from '../lib/config'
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
      },
    }),
    [],
  )

  return <ConsoleApp config={config} state={state} actions={actions} />
}
