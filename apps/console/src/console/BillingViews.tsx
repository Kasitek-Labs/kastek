import * as React from 'react'
import { ArrowRight, Check, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { cn } from '@kasitek-labs/ui/utils'
import {
  PRODUCT_LABELS,
  computeCumulativeEntitlementDiffs,
  formatTaxSuffix,
  formatUsdMicros,
  formatZarMinor,
  type BillingHubActions,
  type BillingHubState,
  type BillingInvoice,
  type UnifiedPlan,
} from '../lib/billing-data'

function formatDate(value: string | null): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return parsed.toLocaleDateString('en-ZA', { dateStyle: 'medium' })
}

export function SubscriptionsView({
  billing,
  actions,
  notify,
}: {
  billing: BillingHubState
  actions: BillingHubActions
  notify: (message: string) => void
}) {
  const [busy, setBusy] = React.useState<string | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const diffs = React.useMemo(
    () => computeCumulativeEntitlementDiffs(billing.plans),
    [billing.plans],
  )
  const sortedPlans = React.useMemo(
    () => [...billing.plans].sort((a, b) => a.amountMinor - b.amountMinor),
    [billing.plans],
  )
  const currentPlan =
    sortedPlans.find((plan) => plan.key === billing.subscription?.planKey) ??
    sortedPlans[0] ??
    null
  const subscription = billing.subscription
  const isPaid = Boolean(currentPlan && currentPlan.amountMinor > 0)
  const scheduledPlan = subscription?.scheduledPlanKey
    ? (sortedPlans.find((plan) => plan.key === subscription.scheduledPlanKey) ?? null)
    : null
  const scheduledPaymentRequired = Boolean(scheduledPlan && scheduledPlan.amountMinor > 0)
  const scheduledDue = Boolean(
    subscription?.currentPeriodEnd &&
      new Date(subscription.currentPeriodEnd).getTime() <= Date.now(),
  )

  async function run(key: string, fn: () => Promise<void>, successMessage: string) {
    setBusy(key)
    setError(null)
    try {
      await fn()
      notify(successMessage)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Action failed')
    } finally {
      setBusy(null)
    }
  }

  function handleSelectPlan(plan: UnifiedPlan) {
    if (!currentPlan || plan.key === currentPlan.key) return
    const isDowngrade = plan.amountMinor < currentPlan.amountMinor && Boolean(subscription?.id)
    if (isDowngrade && subscription) {
      const amount = formatZarMinor(plan.grossAmountMinor, plan.currency)
      const effective = formatDate(subscription.currentPeriodEnd)
      void run(
        plan.key,
        () => actions.scheduleDowngrade(subscription.id, plan.key),
        plan.amountMinor > 0
          ? `Scheduled ${plan.name} for ${effective} · ${amount} due`
          : `Scheduled move to ${plan.name} at period end`,
      )
      return
    }
    void run(
      plan.key,
      () => actions.checkoutPlan(plan.key),
      `Switched to ${plan.name}`,
    )
  }

  return (
    <div className="billing-stack">
      <div className="billing-intro">
        <p className="muted">
          One subscription for every KasiTek product — Ripple, Nexus, Vessel, and Spectra with a shared AI wallet.
        </p>
      </div>

      {error ? (
        <div className="billing-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="panel pad billing-current">
        <div className="billing-current-row">
          <div>
            <small>Current plan</small>
            <div className="row" style={{ marginTop: 6, flexWrap: 'wrap' }}>
              <h2 style={{ fontSize: 22 }}>{subscription?.planName ?? currentPlan?.name ?? 'Free'}</h2>
              <span className="status">
                {subscription?.cancelAtPeriodEnd
                  ? 'Cancels at period end'
                  : (subscription?.status ?? 'active').replaceAll('_', ' ')}
              </span>
            </div>
            <p className="muted" style={{ marginTop: 6 }}>
              {subscription?.scheduledPlanName
                ? scheduledPaymentRequired && scheduledPlan
                  ? scheduledDue
                    ? `Payment of ${formatZarMinor(scheduledPlan.grossAmountMinor, scheduledPlan.currency)} required to activate ${scheduledPlan.name}.`
                    : `Scheduled to move to ${subscription.scheduledPlanName} on ${formatDate(subscription.currentPeriodEnd)} · ${formatZarMinor(scheduledPlan.grossAmountMinor, scheduledPlan.currency)} due at checkout.`
                  : `Scheduled to move to ${subscription.scheduledPlanName} on ${formatDate(subscription.currentPeriodEnd)}.`
                : subscription?.cancelAtPeriodEnd
                  ? `Paid features stay active until ${formatDate(subscription.currentPeriodEnd)}.`
                  : subscription?.currentPeriodEnd
                    ? `Monthly billing · renews ${formatDate(subscription.currentPeriodEnd)}.`
                    : 'Monthly billing · upgrade anytime.'}
            </p>
          </div>
          <div className="billing-current-actions">
            {subscription?.scheduledPlanKey && scheduledPaymentRequired && scheduledDue && scheduledPlan ? (
              <button
                type="button"
                className="btn primary"
                disabled={busy !== null}
                onClick={() =>
                  void run(
                    'complete-downgrade',
                    () => actions.checkoutPlan(scheduledPlan.key),
                    `Opening checkout for ${scheduledPlan.name}`,
                  )
                }
              >
                Complete payment
              </button>
            ) : null}
            {subscription?.scheduledPlanKey ? (
              <button
                type="button"
                className="btn"
                disabled={busy !== null}
                onClick={() =>
                  void run(
                    'cancel-downgrade',
                    () => actions.cancelScheduledDowngrade(subscription.id),
                    'Scheduled downgrade canceled',
                  )
                }
              >
                Cancel downgrade
              </button>
            ) : null}
            {isPaid && subscription ? (
              subscription.cancelAtPeriodEnd ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      'reactivate',
                      () => actions.reactivateSubscription(subscription.id),
                      'Subscription reactivated',
                    )
                  }
                >
                  Reactivate
                </button>
              ) : (
                <button
                  type="button"
                  className="btn danger"
                  disabled={busy !== null}
                  onClick={() =>
                    void run(
                      'cancel',
                      () => actions.cancelSubscription(subscription.id),
                      'Subscription will cancel at period end',
                    )
                  }
                >
                  Cancel plan
                </button>
              )
            ) : null}
          </div>
        </div>
      </section>

      <div className="plan-grid" data-testid="unified-plan-grid">
        {sortedPlans.map((plan) => {
          const isCurrent = plan.key === (subscription?.planKey ?? currentPlan?.key)
          const isScheduled = plan.key === subscription?.scheduledPlanKey
          const isDowngrade = Boolean(currentPlan && plan.amountMinor < currentPlan.amountMinor)
          const diff = diffs.get(plan.key)
          const taxSuffix = formatTaxSuffix(plan.taxRateBps, plan.taxInclusive)

          return (
            <article
              key={plan.key}
              className={cn('panel plan-card', plan.recommended && 'plan-card-featured')}
              data-plan={plan.key}
            >
              <div className="plan-card-head">
                <h2>{plan.name}</h2>
                {plan.recommended ? <span className="plan-badge">Most popular</span> : null}
              </div>
              {plan.description ? <small className="plan-desc">{plan.description}</small> : null}

              <div className="plan-price">
                <b>{formatZarMinor(plan.grossAmountMinor, plan.currency)}</b>
                <small>/ month{taxSuffix}</small>
              </div>

              <p className="plan-credits">
                <Sparkles aria-hidden="true" />
                {plan.promoCreditOnceMicroUsd
                  ? `${formatUsdMicros(plan.promoCreditOnceMicroUsd)} starter AI credit once`
                  : `${formatUsdMicros(plan.creditsPerPeriodMicroUsd)} / mo shared AI wallet`}
              </p>

              <button
                type="button"
                className={cn('btn plan-cta', plan.recommended && !isCurrent && 'primary')}
                disabled={isCurrent || isScheduled || !plan.checkoutReady || busy !== null}
                onClick={() => handleSelectPlan(plan)}
              >
                {busy === plan.key
                  ? 'Updating…'
                  : isCurrent
                    ? 'Current plan'
                    : isScheduled
                      ? 'Scheduled'
                      : isDowngrade
                        ? 'Schedule downgrade'
                        : 'Upgrade'}
              </button>

              <div className="plan-features">
                {diff?.inheritedFrom ? (
                  <p className="plan-inherited">Everything in {diff.inheritedFrom}, plus:</p>
                ) : null}
                {diff?.groups.map((group) => (
                  <div key={group.product} className="plan-group">
                    <span className="plan-group-label">{group.label}</span>
                    <ul>
                      {group.items.map((item) => (
                        <li key={item.key}>
                          <Check aria-hidden="true" />
                          <span>
                            {item.label}
                            {item.valueText !== 'Included' ? (
                              <b> · {item.valueText}</b>
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </article>
          )
        })}
      </div>

      <section className="panel pad enterprise-strip">
        <div>
          <h2>Need custom limits, dedicated hosting, or invoicing?</h2>
          <small>We configure dedicated infrastructure, SLA commitments, and custom volume tiers.</small>
        </div>
        <a className="btn" href="mailto:sales@kasitek.co.za?subject=KasiTek%20Enterprise">
          Talk to us
          <ArrowRight aria-hidden="true" />
        </a>
      </section>
    </div>
  )
}

export function UsageWalletView({
  billing,
  actions,
  notify,
}: {
  billing: BillingHubState
  actions: BillingHubActions
  notify: (message: string) => void
}) {
  const [packsOpen, setPacksOpen] = React.useState(false)
  const [busyPack, setBusyPack] = React.useState<string | null>(null)
  const [capProduct, setCapProduct] = React.useState('agency')
  const [capWorkspace, setCapWorkspace] = React.useState('')
  const [capUsd, setCapUsd] = React.useState('')
  const [capBusy, setCapBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  const groupedMeters = React.useMemo(() => {
    const groups = new Map<string, typeof billing.meters>()
    for (const meter of billing.meters) {
      const list = groups.get(meter.product) ?? []
      list.push(meter)
      groups.set(meter.product, list)
    }
    return [...groups.entries()]
  }, [billing.meters])

  async function buyPack(packKey: string) {
    setBusyPack(packKey)
    setError(null)
    try {
      await actions.checkoutCreditPack(packKey)
      setPacksOpen(false)
      notify('AI credits added to wallet')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Top-up failed')
    } finally {
      setBusyPack(null)
    }
  }

  async function saveCap(event: React.FormEvent) {
    event.preventDefault()
    const amount = Number(capUsd)
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a positive monthly USD limit.')
      return
    }
    setCapBusy(true)
    setError(null)
    try {
      await actions.upsertSpendCap({
        targetProduct: capProduct,
        workspaceId: capWorkspace.trim() || null,
        monthlyLimitMicroUsd: String(Math.round(amount * 1_000_000)),
      })
      setCapWorkspace('')
      setCapUsd('')
      notify('Spend cap saved')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save spend cap')
    } finally {
      setCapBusy(false)
    }
  }

  async function removeCap(capId: string) {
    setCapBusy(true)
    setError(null)
    try {
      await actions.deleteSpendCap(capId)
      notify('Spend cap removed')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not remove spend cap')
    } finally {
      setCapBusy(false)
    }
  }

  return (
    <div className="billing-stack">
      {error ? (
        <div className="billing-error" role="alert">
          {error}
        </div>
      ) : null}

      <section className="panel pad">
        <div className="billing-current-row">
          <div>
            <small>Shared AI wallet</small>
            <h2 style={{ fontSize: 28, marginTop: 4 }}>
              {formatUsdMicros(billing.wallet.availableMicroUsd)}
            </h2>
            <small style={{ marginTop: 4 }}>
              Fungible across Ripple, Nexus, Vessel, and Spectra. Plan and promo credits drain before purchased top-ups.
            </small>
          </div>
          <button
            type="button"
            className="btn primary"
            onClick={() => setPacksOpen(true)}
          >
            <Plus aria-hidden="true" />
            Buy credits
          </button>
        </div>

        <div className="wallet-stats">
          <div className="wallet-stat">
            <small>Plan &amp; promo (expiring)</small>
            <b>{formatUsdMicros(billing.wallet.expiringMicroUsd)}</b>
          </div>
          <div className="wallet-stat">
            <small>Purchased (never expires)</small>
            <b>{formatUsdMicros(billing.wallet.purchasedMicroUsd)}</b>
          </div>
          <div className="wallet-stat">
            <small>Reserved (in flight)</small>
            <b>{formatUsdMicros(billing.wallet.reservedMicroUsd)}</b>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="pad" style={{ borderBottom: '1px solid var(--border)' }}>
          <h2>Usage meters</h2>
          <small>Current period usage across your KasiTek products.</small>
        </div>
        {groupedMeters.length ? (
          groupedMeters.map(([product, meters]) => (
            <div key={product} className="meter-section">
              <div className="meter-group-title">{PRODUCT_LABELS[product] ?? product}</div>
              {meters.map((meter) => {
                const ratio =
                  meter.limit && meter.limit > 0
                    ? Math.min(100, Math.round((meter.used / meter.limit) * 100))
                    : 0
                return (
                  <div key={meter.key} className="entry meter-entry">
                    <span>
                      <b>{meter.name}</b>
                      <small>
                        {meter.used.toLocaleString()}
                        {meter.limit != null ? ` / ${meter.limit.toLocaleString()}` : ''}
                      </small>
                    </span>
                    <i aria-hidden="true" />
                    {meter.limit != null ? (
                      <div className="meter-bar" aria-label={`${meter.name} usage ${ratio}%`}>
                        <div style={{ width: `${ratio}%` }} />
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          ))
        ) : (
          <div className="pad muted">No usage recorded yet.</div>
        )}
      </section>

      <section className="panel pad">
        <h2>Spend caps</h2>
        <small>Cap monthly AI wallet spend for a specific product or Vessel client workspace.</small>

        <form className="cap-form" onSubmit={(event) => void saveCap(event)}>
          <label>
            <small>Product</small>
            <select value={capProduct} onChange={(event) => setCapProduct(event.target.value)}>
              <option value="agency">Vessel</option>
              <option value="agents">Nexus</option>
              <option value="growth">Ripple</option>
              <option value="spectra">Spectra</option>
            </select>
          </label>
          <label>
            <small>Workspace ID (optional)</small>
            <input
              type="text"
              placeholder="All workspaces"
              value={capWorkspace}
              onChange={(event) => setCapWorkspace(event.target.value)}
            />
          </label>
          <label>
            <small>Monthly cap (USD)</small>
            <input
              type="number"
              min="0.01"
              step="0.01"
              placeholder="25.00"
              value={capUsd}
              onChange={(event) => setCapUsd(event.target.value)}
            />
          </label>
          <button type="submit" className="btn" disabled={capBusy}>
            {capBusy ? 'Saving…' : 'Save cap'}
          </button>
        </form>

        <div className="cap-list">
          {billing.spendCaps.length ? (
            billing.spendCaps.map((cap) => (
              <div key={cap.id} className="entry" style={{ paddingInline: 0 }}>
                <span>
                  <b>
                    {PRODUCT_LABELS[cap.product] ?? cap.product}
                    {cap.workspaceId ? ` · ${cap.workspaceId}` : ' · All workspaces'}
                  </b>
                  <small>
                    {formatUsdMicros(cap.monthlyLimitMicroUsd)} / month
                    {cap.currentSpentMicroUsd
                      ? ` · ${formatUsdMicros(cap.currentSpentMicroUsd)} used`
                      : ''}
                  </small>
                </span>
                <i aria-hidden="true" />
                <button
                  type="button"
                  className="square"
                  aria-label={`Remove spend cap ${cap.id}`}
                  disabled={capBusy}
                  onClick={() => void removeCap(cap.id)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            ))
          ) : (
            <p className="muted" style={{ marginTop: 12 }}>No spend caps configured.</p>
          )}
        </div>
      </section>

      {packsOpen ? (
        <div className="console-overlay" onClick={() => setPacksOpen(false)}>
          <div
            className="console-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Buy AI credits"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>Buy AI credits</h2>
              <i aria-hidden="true" />
              <button
                type="button"
                className="square"
                aria-label="Close"
                onClick={() => setPacksOpen(false)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <p>Top-up credits never expire and work across all KasiTek products.</p>
            <div className="pack-list">
              {billing.creditPacks.filter((pack) => pack.active).map((pack) => {
                const taxSuffix = formatTaxSuffix(pack.taxRateBps, pack.taxInclusive)
                return (
                  <div key={pack.key} className="pack-row">
                    <div>
                      <b>{pack.name}</b>
                      <small>
                        {formatZarMinor(pack.grossAmountMinor, pack.currency)}
                        {taxSuffix}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="btn primary"
                      disabled={busyPack !== null}
                      onClick={() => void buyPack(pack.key)}
                    >
                      {busyPack === pack.key ? 'Opening…' : 'Buy'}
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}

export function InvoicesView({ billing }: { billing: BillingHubState }) {
  const [selected, setSelected] = React.useState<BillingInvoice | null>(null)

  return (
    <div className="billing-stack">
      <section className="panel">
        {billing.invoices.length ? (
          <div className="matrix">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Date</th>
                  <th>Description</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th style={{ textAlign: 'right' }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {billing.invoices.map((invoice) => (
                  <tr
                    key={invoice.id}
                    className="invoice-row"
                    onClick={() => setSelected(invoice)}
                  >
                    <td>
                      <button
                        type="button"
                        className="invoice-link"
                        onClick={(event) => {
                          event.stopPropagation()
                          setSelected(invoice)
                        }}
                      >
                        {invoice.invoiceNumber}
                      </button>
                    </td>
                    <td>{formatDate(invoice.issuedAt)}</td>
                    <td>{invoice.description}</td>
                    <td style={{ textAlign: 'right' }}>
                      {formatZarMinor(invoice.totalMinor, invoice.currency)}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="status">{invoice.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="pad muted">No invoices yet.</div>
        )}
      </section>

      {selected ? (
        <div className="console-overlay" onClick={() => setSelected(null)}>
          <div
            className="console-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={selected.invoiceNumber}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="row" style={{ marginBottom: 12 }}>
              <h2 style={{ margin: 0 }}>{selected.invoiceNumber}</h2>
              <i aria-hidden="true" />
              <button
                type="button"
                className="square"
                aria-label="Close invoice"
                onClick={() => setSelected(null)}
              >
                <X aria-hidden="true" />
              </button>
            </div>
            <div className="invoice-meta">
              <div className="row">
                <small>Issued</small>
                <i aria-hidden="true" />
                <span>{formatDate(selected.issuedAt)}</span>
              </div>
              <div className="row">
                <small>Status</small>
                <i aria-hidden="true" />
                <span className="status">{selected.status}</span>
              </div>
              <div className="row">
                <small>Subtotal</small>
                <i aria-hidden="true" />
                <span>{formatZarMinor(selected.subtotalMinor, selected.currency)}</span>
              </div>
              {selected.taxRateBps > 0 ? (
                <div className="row">
                  <small>VAT ({(selected.taxRateBps / 100).toFixed(0)}%)</small>
                  <i aria-hidden="true" />
                  <span>{formatZarMinor(selected.taxMinor, selected.currency)}</span>
                </div>
              ) : null}
              <div className="row" style={{ borderTop: '1px solid var(--border)', paddingTop: 10 }}>
                <b>Total</b>
                <i aria-hidden="true" />
                <b>{formatZarMinor(selected.totalMinor, selected.currency)}</b>
              </div>
            </div>
            <div className="invoice-lines">
              {selected.lines.map((line) => (
                <div key={line.id} className="row" style={{ paddingBlock: 8 }}>
                  <span>
                    {line.description}
                    <small>Qty {line.quantity}</small>
                  </span>
                  <i aria-hidden="true" />
                  <span>{formatZarMinor(line.amountMinor, selected.currency)}</span>
                </div>
              ))}
            </div>
            <div className="cancel-row">
              <button type="button" className="btn" onClick={() => setSelected(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
