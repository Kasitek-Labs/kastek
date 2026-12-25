import * as React from 'react'
import {
  Activity,
  ArrowUpRight,
  Box,
  Braces,
  Check,
  ChevronRight,
  ChevronsUpDown,
  CircleCheck,
  Clock,
  EllipsisVertical,
  FileText,
  Globe,
  History,
  Layers,
  Lock,
  Menu,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Terminal,
  User,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@kasitek-labs/ui/utils'
import type { ConsoleConfig, ProductId } from '../lib/config'
import {
  productIdToCatalogKey,
  type BillingHubActions,
  type BillingHubState,
} from '../lib/billing-data'
import {
  countProductsForPerson,
  MAX_ORG_NAME_LENGTH,
  normalizeOrgName,
  type DemoState,
  type EventIcon,
  type Role,
} from '../lib/model'
import { LogoMark, NineDots, PersonAvatar, ProductMark, Waves } from './Brand'
import { InvoicesView, SubscriptionsView, UsageWalletView } from './BillingViews'
import {
  InviteDialog,
  ManageAccessDialog,
  ResetDemoDialog,
  SearchDialog,
} from './dialogs'

type Page =
  | 'General'
  | 'Members'
  | 'Products & access'
  | 'Connected servers'
  | 'API keys'
  | 'Subscriptions'
  | 'Usage'
  | 'Invoices'
  | 'Sessions'
  | 'Audit log'
  | 'My account'

interface NavItem {
  label: Page
  icon: LucideIcon
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Organisation',
    items: [
      { label: 'General', icon: Settings },
      { label: 'Members', icon: User },
      { label: 'Products & access', icon: Layers },
    ],
  },
  {
    label: 'Infrastructure',
    items: [
      { label: 'Connected servers', icon: Globe },
      { label: 'API keys', icon: Braces },
    ],
  },
  {
    label: 'Billing',
    items: [
      { label: 'Subscriptions', icon: Box },
      { label: 'Usage', icon: Activity },
      { label: 'Invoices', icon: FileText },
    ],
  },
  {
    label: 'Security',
    items: [
      { label: 'Sessions', icon: Clock },
      { label: 'Audit log', icon: ShieldCheck },
    ],
  },
]

const SEARCH_PAGES: NavItem[] = NAV_GROUPS.flatMap((group) => group.items)

const EVENT_ICONS: Record<EventIcon, LucideIcon> = {
  History,
  Plug,
  User,
  CircleCheck,
}

export interface ConsoleActions {
  setProductAccess: (productId: ProductId, personIds: string[]) => void
  toggleMemberAccess: (productId: ProductId, personId: string, enabled: boolean) => void
  inviteMember: (email: string, role: Exclude<Role, 'Owner'>) => void
  renameOrganisation: (name: string) => void
  resetDemo: () => void
}

interface ConsoleAppProps {
  config: ConsoleConfig
  state: DemoState
  actions: ConsoleActions
  billing?: BillingHubState
  billingActions?: BillingHubActions
}

type PopupType = 'products' | 'org' | null

type DialogState =
  | { kind: 'manage'; productId: ProductId }
  | { kind: 'invite' }
  | { kind: 'search' }
  | { kind: 'reset' }
  | null

interface ToastItem {
  id: number
  message: string
}

interface EntryRowProps {
  name: React.ReactNode
  description?: React.ReactNode
  end?: React.ReactNode
  lead?: React.ReactNode
}

function EntryRow({ name, description, end, lead }: EntryRowProps) {
  return (
    <div className="entry">
      {lead}
      <span>
        <b>{name}</b>
        {description ? <small>{description}</small> : null}
      </span>
      <i aria-hidden="true" />
      {end}
    </div>
  )
}

function groupForPage(page: Page): string {
  const group = NAV_GROUPS.find((item) => item.items.some((entry) => entry.label === page))
  return group?.label ?? 'Personal'
}

interface GeneralPageProps {
  org: string
  onSave: (name: string) => void
  onResetRequest: () => void
}

function GeneralPage({ org, onSave, onResetRequest }: GeneralPageProps) {
  const [name, setName] = React.useState(org)
  const [attempted, setAttempted] = React.useState(false)

  React.useEffect(() => {
    setName(org)
    setAttempted(false)
  }, [org])

  const validation = normalizeOrgName(name)
  const visibleError = attempted && !validation.ok ? validation.error : null

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setAttempted(true)
    if (!validation.ok) return
    onSave(validation.value)
  }

  return (
    <>
      <form className="panel pad" onSubmit={handleSubmit} noValidate>
        <label>
          Organisation name
          <br />
          <input
            id="orgName"
            maxLength={MAX_ORG_NAME_LENGTH}
            value={name}
            required
            aria-invalid={visibleError ? true : undefined}
            aria-describedby={visibleError ? 'orgName-error' : undefined}
            style={{ margin: '12px 0', width: '100%' }}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {visibleError ? (
          <div id="orgName-error" className="field-error" role="alert">
            {visibleError}
          </div>
        ) : null}
        <button type="submit" className="btn">
          Save changes
        </button>
      </form>
      <div className="panel pad demo-reset">
        <div className="row">
          <h2>Local demo</h2>
          <i aria-hidden="true" />
          <span className="demo-badge">Sample data</span>
        </div>
        <p>Edits stay in this browser.</p>
        <button type="button" className="btn danger" onClick={onResetRequest}>
          Reset demo data
        </button>
      </div>
    </>
  )
}

function pageFromHash(hash: string): Page | null {
  const normalized = hash.replace(/^#/, '').trim().toLowerCase()
  if (normalized === 'subscriptions') return 'Subscriptions'
  if (normalized === 'usage') return 'Usage'
  if (normalized === 'invoices') return 'Invoices'
  return null
}

function hashForPage(page: Page): string | null {
  if (page === 'Subscriptions') return '#subscriptions'
  if (page === 'Usage') return '#usage'
  if (page === 'Invoices') return '#invoices'
  return null
}

export function ConsoleApp({ config, state, actions, billing, billingActions }: ConsoleAppProps) {
  const [page, setPage] = React.useState<Page>(
    () => pageFromHash(typeof window === 'undefined' ? '' : window.location.hash) ?? 'Products & access',
  )
  const [tab, setTab] = React.useState<0 | 1>(0)
  const [query, setQuery] = React.useState('')
  const [popup, setPopup] = React.useState<PopupType>(null)
  const [menuOpen, setMenuOpen] = React.useState(false)
  const [dialog, setDialog] = React.useState<DialogState>(null)
  const [toasts, setToasts] = React.useState<ToastItem[]>([])
  const toastSequence = React.useRef(0)

  const owner = state.people.find((person) => person.role === 'Owner') ?? state.people[0]

  const notify = React.useCallback((message: string) => {
    toastSequence.current += 1
    const id = toastSequence.current
    setToasts((current) => [...current, { id, message }])
    window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id))
    }, 2800)
  }, [])

  const navigate = React.useCallback((next: Page) => {
    setPage(next)
    setTab(0)
    setQuery('')
    setPopup(null)
    setMenuOpen(false)
    if (typeof window !== 'undefined') {
      const nextHash = hashForPage(next)
      const target = `${window.location.pathname}${window.location.search}${nextHash ?? ''}`
      window.history.replaceState({}, '', target)
    }
  }, [])

  React.useEffect(() => {
    function onHashChange() {
      const target = pageFromHash(window.location.hash)
      if (target) setPage(target)
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  React.useEffect(() => {
    if (!popup) return
    function handleClick(event: MouseEvent) {
      const target = event.target
      if (target instanceof Element && target.closest('#popup,#dots,#org')) return
      setPopup(null)
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setPopup(null)
    }
    document.addEventListener('click', handleClick)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('click', handleClick)
      document.removeEventListener('keydown', handleKey)
    }
  }, [popup])

  function togglePopup(type: Exclude<PopupType, null>) {
    setPopup((current) => (current === type ? null : type))
  }

  function openDialog(next: DialogState) {
    setPopup(null)
    setDialog(next)
  }

  const normalizedQuery = query.trim().toLowerCase()
  const matchingProducts = config.products.filter((product) =>
    `${product.name} ${product.id} ${product.tagline}`.toLowerCase().includes(normalizedQuery),
  )
  const matchingMembers = state.people.filter((person) =>
    person.name.toLowerCase().includes(normalizedQuery),
  )

  let body: React.ReactNode = null

  if (page === 'Products & access') {
    body = (
      <>
        <div className="toolbar">
          <div className="tabs" role="tablist" aria-label="Access view">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 0}
              className={cn(tab === 0 && 'sel')}
              onClick={() => setTab(0)}
            >
              By product
              <span className="count">{config.products.length}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 1}
              className={cn(tab === 1 && 'sel')}
              onClick={() => setTab(1)}
            >
              By member
              <span className="count">{state.people.length}</span>
            </button>
          </div>
          <label className="field">
            <Search aria-hidden="true" />
            <input
              id="query"
              type="search"
              aria-label={tab === 0 ? 'Search products' : 'Search members'}
              placeholder={tab === 0 ? 'Search products…' : 'Search members…'}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        {tab === 0 ? (
          matchingProducts.length > 0 ? (
            <div className="cards" data-testid="product-cards">
              {matchingProducts.map((product) => {
                const productIndex = config.products.findIndex((item) => item.id === product.id)
                const members = state.people.filter((person) =>
                  state.access[product.id].includes(person.id),
                )
                const activation = billing?.activations.find(
                  (item) => item.product === productIdToCatalogKey(product.id),
                )
                return (
                  <section
                    key={product.id}
                    className="product"
                    data-product={product.id}
                    style={{ '--c': product.color } as React.CSSProperties}
                  >
                    <Waves productIndex={productIndex} />
                    <a
                      href={product.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Open ${product.name} at ${product.url}`}
                      onClick={() => {
                        if (activation?.status === 'included_unclaimed') {
                          billingActions?.activateProduct?.(product.id)
                        }
                      }}
                    >
                      <div className="product-head-row">
                        <ProductMark productId={product.id} />
                        {activation ? (
                          <span
                            className={cn(
                              'activation-pill',
                              activation.status === 'active' && 'is-active',
                            )}
                          >
                            {activation.status === 'active' ? 'Active' : 'Included — Set up'}
                          </span>
                        ) : null}
                      </div>
                      <h2>
                        {product.name}
                        <ArrowUpRight aria-hidden="true" />
                      </h2>
                      <small>{product.tagline}</small>
                    </a>
                    <footer>
                      <span className="stack">
                        {members.slice(0, 3).map((person) => (
                          <PersonAvatar key={person.id} person={person} />
                        ))}
                      </span>
                      <small>
                        {members.length} {members.length === 1 ? 'member' : 'members'}
                      </small>
                      <i aria-hidden="true" />
                      <button
                        type="button"
                        className="btn"
                        onClick={() => openDialog({ kind: 'manage', productId: product.id })}
                      >
                        Manage access
                      </button>
                    </footer>
                  </section>
                )
              })}
            </div>
          ) : (
            <p className="hint">No matching products</p>
          )
        ) : (
          <div className="panel">
            {matchingMembers.length > 0 ? (
              <div className="matrix">
                <table>
                  <thead>
                    <tr>
                      <th>Member</th>
                      {config.products.map((product) => (
                        <th key={product.id}>{product.name}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {matchingMembers.map((person) => (
                      <tr key={person.id}>
                        <td>
                          <div className="row">
                            <PersonAvatar person={person} />
                            <span>
                              {person.name}
                              <small>{person.role}</small>
                            </span>
                          </div>
                        </td>
                        {config.products.map((product) => {
                          const checked =
                            person.role === 'Owner' ||
                            state.access[product.id].includes(person.id)
                          return (
                            <td key={product.id}>
                              <input
                                type="checkbox"
                                aria-label={`${person.name} · ${product.name}`}
                                checked={checked}
                                disabled={person.role === 'Owner'}
                                onChange={(event) => {
                                  actions.toggleMemberAccess(
                                    product.id,
                                    person.id,
                                    event.target.checked,
                                  )
                                  notify('Access updated')
                                }}
                              />
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="pad">No matching members</div>
            )}
          </div>
        )}
        <section className="recent">
          <div className="row">
            <h2>Recent activity</h2>
            <i aria-hidden="true" />
            <button type="button" onClick={() => navigate('Audit log')}>
              View all
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          {state.events.slice(0, 3).map((event) => {
            const EventIcon = EVENT_ICONS[event.icon]
            return (
              <EntryRow
                key={event.id}
                name={event.text}
                end={<small>{event.time}</small>}
                lead={<EventIcon aria-hidden="true" />}
              />
            )
          })}
        </section>
      </>
    )
  } else if (page === 'General') {
    body = (
      <GeneralPage
        org={state.org}
        onSave={(name) => {
          actions.renameOrganisation(name)
          notify('Organisation updated')
        }}
        onResetRequest={() => openDialog({ kind: 'reset' })}
      />
    )
  } else if (page === 'Subscriptions' && billing && billingActions) {
    body = <SubscriptionsView billing={billing} actions={billingActions} notify={notify} />
  } else if (page === 'Usage' && billing && billingActions) {
    body = <UsageWalletView billing={billing} actions={billingActions} notify={notify} />
  } else if (page === 'Invoices' && billing) {
    body = <InvoicesView billing={billing} />
  } else {
    let entries: React.ReactNode = null
    if (page === 'Members') {
      entries = (
        <>
          {state.people.map((person) => (
            <EntryRow
              key={person.id}
              name={person.name}
              description={person.role}
              end={`${countProductsForPerson(state, person.id)} products`}
              lead={<PersonAvatar person={person} />}
            />
          ))}
          {state.invitations.map((invitation) => (
            <EntryRow
              key={invitation.id}
              name={invitation.email}
              description={invitation.role}
              end="Pending"
            />
          ))}
        </>
      )
    } else if (page === 'My account') {
      entries = (
        <>
          <EntryRow
            name={owner.name}
            description={state.org}
            end="Owner"
            lead={<PersonAvatar person={owner} />}
          />
          <EntryRow
            name="Active sessions"
            description="Manage signed-in devices"
            end={
              <button type="button" className="btn" onClick={() => navigate('Sessions')}>
                View
              </button>
            }
          />
        </>
      )
    } else if (page === 'Connected servers') {
      entries = (
        <>
          <EntryRow
            name="Local server"
            description="Nexus · localhost"
            end={<span className="status">Connected</span>}
            lead={<Terminal aria-hidden="true" />}
          />
          <EntryRow
            name="Production"
            description="Nexus · Johannesburg"
            end={<span className="status">Connected</span>}
            lead={<Globe aria-hidden="true" />}
          />
        </>
      )
    } else if (page === 'API keys') {
      entries = (
        <EntryRow
          name="Ripple integration"
          description="Nexus · •••• 7JF2"
          end="Read only"
          lead={<Lock aria-hidden="true" />}
        />
      )
    } else if (page === 'Sessions') {
      entries = (
        <EntryRow
          name="Chrome on Linux"
          description="Johannesburg"
          end="Current"
          lead={<Globe aria-hidden="true" />}
        />
      )
    } else if (page === 'Audit log') {
      entries = state.events.map((event) => {
        const EventIcon = EVENT_ICONS[event.icon]
        return (
          <EntryRow
            key={event.id}
            name={event.text}
            end={<small>{event.time}</small>}
            lead={<EventIcon aria-hidden="true" />}
          />
        )
      })
    }
    body = <div className="panel">{entries}</div>
  }

  return (
    <>
      <div className="shell">
        <aside id="side" className={cn(menuOpen && 'open')}>
          <header>
            <button
              type="button"
              className="square mobile"
              aria-label="Menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((current) => !current)}
            >
              <Menu aria-hidden="true" />
            </button>
            <button
              type="button"
              id="org"
              className="org"
              aria-haspopup="menu"
              aria-expanded={popup === 'org'}
              onClick={() => togglePopup('org')}
            >
              <LogoMark />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{state.org}</span>
              <i aria-hidden="true" />
              <ChevronsUpDown aria-hidden="true" />
            </button>
            <button
              type="button"
              id="dots"
              className="square"
              aria-label="Switch product"
              title="Switch product"
              aria-haspopup="menu"
              aria-expanded={popup === 'products'}
              onClick={() => togglePopup('products')}
            >
              <NineDots />
            </button>
          </header>
          <nav aria-label="Console">
            {NAV_GROUPS.map((group) => (
              <React.Fragment key={group.label}>
                <div className="group">{group.label}</div>
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = page === item.label
                  return (
                    <button
                      key={item.label}
                      type="button"
                      className={cn(active && 'active')}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => navigate(item.label)}
                    >
                      <Icon aria-hidden="true" />
                      {item.label}
                    </button>
                  )
                })}
              </React.Fragment>
            ))}
          </nav>
          <i aria-hidden="true" />
          <button type="button" className="profile" onClick={() => navigate('My account')}>
            <PersonAvatar person={owner} />
            <span>
              {owner.name}
              <small>{owner.role}</small>
            </span>
            <i aria-hidden="true" />
            <EllipsisVertical aria-hidden="true" />
          </button>
          {popup === 'products' ? (
            <div id="popup" className="popup" role="menu" aria-label="Switch product">
              <div className="caption">Switch product</div>
              {config.products.map((product) => (
                <a
                  key={product.id}
                  href={product.url}
                  title={product.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={() => setPopup(null)}
                >
                  <ProductMark productId={product.id} />
                  <span>
                    {product.name}
                    <small>{product.tagline}</small>
                  </span>
                  <i aria-hidden="true" />
                  <ArrowUpRight aria-hidden="true" />
                </a>
              ))}
              <div className="bottom">
                <button type="button" role="menuitem" onClick={() => setPopup(null)}>
                  <LogoMark />
                  Console
                  <i aria-hidden="true" />
                  <small>Current</small>
                  <Check aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : null}
          {popup === 'org' ? (
            <div id="popup" className="popup" role="menu" aria-label="Organisation">
              <div className="caption">Organisation</div>
              <button type="button" role="menuitem" onClick={() => setPopup(null)}>
                <LogoMark />
                <span>{state.org}</span>
                <i aria-hidden="true" />
                <Check aria-hidden="true" />
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPopup(null)
                  navigate('General')
                }}
              >
                <Settings aria-hidden="true" />
                Manage organisation
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setPopup(null)
                  navigate('My account')
                }}
              >
                <User aria-hidden="true" />
                My account
              </button>
            </div>
          ) : null}
        </aside>
        <main>
          <header>
            <b>Console</b>
            <ChevronRight aria-hidden="true" />
            <span className="muted">{groupForPage(page)}</span>
            <i aria-hidden="true" />
            {config.mode === 'demo' ? (
              <span className="demo-badge" data-testid="demo-badge">
                <span className="demo-full">Local demo</span>
                <span className="demo-short">Demo</span>
              </span>
            ) : null}
            <button
              type="button"
              className="square"
              aria-label="Search console"
              onClick={() => {
                setMenuOpen(false)
                openDialog({ kind: 'search' })
              }}
            >
              <Search aria-hidden="true" />
              <span className="hide">Search</span>
            </button>
          </header>
          <div id="page">
            <div className="row title">
              <h1>{page}</h1>
              <i aria-hidden="true" />
              {page === 'Products & access' || page === 'Members' ? (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => openDialog({ kind: 'invite' })}
                >
                  <Plus aria-hidden="true" />
                  Invite
                  <span className="hide invite-extra">member</span>
                </button>
              ) : null}
            </div>
            {body}
          </div>
        </main>
      </div>

      {dialog?.kind === 'manage' ? (
        <ManageAccessDialog
          key={dialog.productId}
          config={config}
          productId={dialog.productId}
          state={state}
          onClose={() => setDialog(null)}
          onSave={(personIds) => {
            actions.setProductAccess(dialog.productId, personIds)
            setDialog(null)
            notify('Access updated')
          }}
        />
      ) : null}
      {dialog?.kind === 'invite' ? (
        <InviteDialog
          org={state.org}
          state={state}
          onClose={() => setDialog(null)}
          onCreate={(email, role) => {
            actions.inviteMember(email, role)
            setDialog(null)
            navigate('Members')
            notify('Invitation created')
          }}
        />
      ) : null}
      {dialog?.kind === 'search' ? (
        <SearchDialog
          pages={SEARCH_PAGES}
          onClose={() => setDialog(null)}
          onSelect={(label) => {
            setDialog(null)
            navigate(label as Page)
          }}
        />
      ) : null}
      {dialog?.kind === 'reset' ? (
        <ResetDemoDialog
          onClose={() => setDialog(null)}
          onConfirm={() => {
            actions.resetDemo()
            setDialog(null)
            notify('Demo data reset')
          }}
        />
      ) : null}

      <div className="toast-region" role="status" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className="toast" data-testid="toast">
            {toast.message}
          </div>
        ))}
      </div>
    </>
  )
}
