export interface UnifiedEntitlement {
  key: string
  product: string
  name: string
  kind: 'feature' | 'limit' | 'meter'
  value: unknown
  unit: string | null
  displayGroup: string | null
  displayOrder: number
}

export interface UnifiedPlan {
  key: string
  name: string
  description: string | null
  currency: string
  amountMinor: number
  taxRateBps: number
  taxInclusive: boolean
  grossAmountMinor: number
  creditsPerPeriodMicroUsd: number
  promoCreditOnceMicroUsd?: number
  checkoutReady: boolean
  recommended?: boolean
  entitlements: UnifiedEntitlement[]
}

export interface CreditPack {
  key: string
  name: string
  description: string | null
  currency: string
  amountMinor: number
  taxRateBps: number
  taxInclusive: boolean
  grossAmountMinor: number
  creditsMicroUsd: number
  active: boolean
}

export interface SubscriptionSummary {
  id: string
  product: string
  planKey: string
  planName: string
  status: string
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  scheduledPlanKey?: string | null
  scheduledPlanName?: string | null
}

export interface WalletSummary {
  availableMicroUsd: number
  expiringMicroUsd: number
  purchasedMicroUsd: number
  reservedMicroUsd: number
}

export interface UsageMeter {
  key: string
  product: string
  name: string
  used: number
  limit: number | null
}

export interface SpendCap {
  id: string
  product: string
  workspaceId: string | null
  monthlyLimitMicroUsd: string
  active: boolean
  currentSpentMicroUsd?: string
}

export interface BillingInvoiceLine {
  id: string
  description: string
  quantity: number
  unitAmountMinor: number
  amountMinor: number
}

export interface BillingInvoice {
  id: string
  invoiceNumber: string
  description: string
  status: string
  currency: string
  subtotalMinor: number
  taxMinor: number
  totalMinor: number
  taxRateBps: number
  taxInclusive: boolean
  issuedAt: string
  paidAt: string | null
  lines: BillingInvoiceLine[]
}

export interface ProductActivation {
  product: string
  status: 'active' | 'included_unclaimed'
}

export interface BillingHubState {
  orgName: string
  plans: UnifiedPlan[]
  creditPacks: CreditPack[]
  subscription: SubscriptionSummary | null
  wallet: WalletSummary
  meters: UsageMeter[]
  spendCaps: SpendCap[]
  invoices: BillingInvoice[]
  activations: ProductActivation[]
}

export interface BillingHubActions {
  checkoutPlan: (planKey: string) => Promise<void>
  scheduleDowngrade: (subscriptionId: string, planKey: string) => Promise<void>
  cancelScheduledDowngrade: (subscriptionId: string) => Promise<void>
  cancelSubscription: (subscriptionId: string) => Promise<void>
  reactivateSubscription: (subscriptionId: string) => Promise<void>
  checkoutCreditPack: (packKey: string) => Promise<void>
  upsertSpendCap: (input: {
    targetProduct: string
    workspaceId: string | null
    monthlyLimitMicroUsd: string
  }) => Promise<void>
  deleteSpendCap: (capId: string) => Promise<void>
  activateProduct?: (productId: string) => void
}

export const PRODUCT_ORDER = ['platform', 'growth', 'agents', 'agency', 'spectra'] as const

export const PRODUCT_LABELS: Record<string, string> = {
  platform: 'Platform',
  growth: 'Ripple',
  agents: 'Nexus',
  agency: 'Vessel',
  spectra: 'Spectra',
}

export function productIdToCatalogKey(productId: string): string {
  switch (productId) {
    case 'ripple':
      return 'growth'
    case 'nexus':
      return 'agents'
    case 'vessel':
      return 'agency'
    case 'spectra':
      return 'spectra'
    default:
      return productId
  }
}

export function formatZarMinor(amountMinor: number | string | null | undefined, currency = 'ZAR'): string {
  if (amountMinor == null) return 'Custom'
  const numeric = Number(amountMinor)
  if (!Number.isFinite(numeric)) return '—'
  if (numeric === 0 && currency === 'ZAR') return 'R0'
  return new Intl.NumberFormat('en-ZA', {
    style: 'currency',
    currency,
    minimumFractionDigits: numeric % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(numeric / 100)
}

export function formatUsdMicros(microUsd: number | string | null | undefined): string {
  if (microUsd == null) return '$0.00'
  const numeric = Number(microUsd)
  if (!Number.isFinite(numeric)) return '$0.00'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric / 1_000_000)
}

export function formatTaxSuffix(taxRateBps: number, taxInclusive: boolean): string {
  if (!Number.isFinite(taxRateBps) || taxRateBps <= 0) return ''
  return taxInclusive ? ' incl. VAT' : ' + VAT'
}

export interface EntitlementDiffItem {
  key: string
  label: string
  valueText: string
}

export interface EntitlementDiffGroup {
  product: string
  label: string
  items: EntitlementDiffItem[]
}

export interface PlanEntitlementDiff {
  planKey: string
  inheritedFrom: string | null
  groups: EntitlementDiffGroup[]
}

function numericValue(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return null
}

function formatEntitlementValue(item: UnifiedEntitlement): string {
  if (item.kind === 'feature') return 'Included'
  const num = numericValue(item.value)
  if (num !== null) {
    const formatted = num.toLocaleString('en-US')
    return item.unit ? `${formatted} ${item.unit}` : formatted
  }
  return String(item.value ?? 'Included')
}

export function computeCumulativeEntitlementDiffs(
  plans: UnifiedPlan[],
): Map<string, PlanEntitlementDiff> {
  const sorted = [...plans].sort((a, b) => a.amountMinor - b.amountMinor)
  const result = new Map<string, PlanEntitlementDiff>()
  const previousMap = new Map<string, UnifiedEntitlement>()
  let previousName: string | null = null

  for (const plan of sorted) {
    const grouped = new Map<string, EntitlementDiffItem[]>()
    for (const item of plan.entitlements) {
      const prev = previousMap.get(item.key)
      let changed = false
      if (item.kind === 'feature') {
        const included = item.value === true
        const wasIncluded = prev?.value === true
        changed = included && !wasIncluded
      } else {
        const nextNum = numericValue(item.value)
        const prevNum = numericValue(prev?.value)
        if (nextNum !== null && nextNum > 0) {
          changed = prevNum === null || nextNum > prevNum
        } else if (nextNum === null && item.value != null && item.value !== prev?.value) {
          changed = true
        }
      }
      if (changed) {
        const bucket = item.product || 'platform'
        const list = grouped.get(bucket) ?? []
        list.push({
          key: item.key,
          label: item.name,
          valueText: formatEntitlementValue(item),
        })
        grouped.set(bucket, list)
      }
    }

    const groups: EntitlementDiffGroup[] = [...grouped.entries()]
      .sort(([a], [b]) => {
        const ia = PRODUCT_ORDER.indexOf(a as (typeof PRODUCT_ORDER)[number])
        const ib = PRODUCT_ORDER.indexOf(b as (typeof PRODUCT_ORDER)[number])
        return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b)
      })
      .map(([product, items]) => ({
        product,
        label: PRODUCT_LABELS[product] ?? product,
        items,
      }))

    result.set(plan.key, {
      planKey: plan.key,
      inheritedFrom: previousName,
      groups,
    })

    for (const item of plan.entitlements) {
      previousMap.set(item.key, item)
    }
    previousName = plan.name
  }

  return result
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...init.headers,
    },
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const message =
      typeof payload?.error === 'string'
        ? payload.error
        : typeof payload?.message === 'string'
          ? payload.message
          : `Request failed (${response.status})`
    throw new Error(message)
  }
  return payload as T
}

export function createLiveBillingClient(apiUrl: string) {
  const base = apiUrl.replace(/\/+$/, '')

  async function loadHub(): Promise<BillingHubState> {
    const [summary, plansPayload, creditsPayload, packsPayload, capsPayload, activationsPayload] =
      await Promise.all([
        apiJson<Record<string, unknown>>(base, '/api/billing/summary'),
        apiJson<{ plans?: Array<Record<string, unknown>> }>(base, '/api/billing/plans'),
        apiJson<Record<string, unknown>>(base, '/api/billing/credits'),
        apiJson<{ packs?: Array<Record<string, unknown>> }>(base, '/api/billing/credit-packs').catch(
          () => ({ packs: [] }),
        ),
        apiJson<{ caps?: SpendCap[] }>(base, '/api/billing/spend-caps').catch(() => ({ caps: [] })),
        apiJson<{ activations?: ProductActivation[] }>(base, '/api/billing/activations').catch(() => ({
          activations: [],
        })),
      ])

    const rawProducts = Array.isArray(summary.products)
      ? (summary.products as Array<Record<string, unknown>>)
      : []
    const primary =
      rawProducts.find((item) => item.key === 'kasitek') ??
      rawProducts.find((item) => item.subscriptionId) ??
      null

    const subscription: SubscriptionSummary | null = primary && primary.subscriptionId
      ? {
          id: String(primary.subscriptionId),
          product: String(primary.key ?? 'kasitek'),
          planKey: String(primary.planKey ?? 'kasitek-free'),
          planName: String(primary.planName ?? 'Free'),
          status: String(primary.subscriptionStatus ?? 'active'),
          currentPeriodEnd:
            typeof primary.currentPeriodEnd === 'string' ? primary.currentPeriodEnd : null,
          cancelAtPeriodEnd: primary.cancelAtPeriodEnd === true,
          scheduledPlanKey:
            typeof primary.scheduledPlanKey === 'string' ? primary.scheduledPlanKey : null,
          scheduledPlanName:
            typeof primary.scheduledPlanName === 'string' ? primary.scheduledPlanName : null,
        }
      : null

    const account = (creditsPayload.account ?? {}) as Record<string, unknown>
    const grants = Array.isArray(account.grants)
      ? (account.grants as Array<Record<string, unknown>>)
      : []
    const purchasedMicroUsd = grants
      .filter((grant) => String(grant.source ?? '').toUpperCase() === 'PURCHASE')
      .reduce((sum, grant) => sum + Number(grant.remainingAmount ?? 0), 0)
    const availableMicroUsd = Number(account.availableBalance ?? 0)
    const reservedMicroUsd = Number(account.reservedBalance ?? 0)

    const plans: UnifiedPlan[] = (plansPayload.plans ?? []).map((plan) => ({
      key: String(plan.key ?? ''),
      name: String(plan.name ?? ''),
      description: typeof plan.description === 'string' ? plan.description : null,
      currency: String(plan.currency ?? 'ZAR'),
      amountMinor: Number(plan.amountMinor ?? 0),
      taxRateBps: Number(plan.taxRateBps ?? 0),
      taxInclusive: plan.taxInclusive === true,
      grossAmountMinor: Number(plan.grossAmountMinor ?? plan.amountMinor ?? 0),
      creditsPerPeriodMicroUsd: Number(plan.creditsPerPeriod ?? 0),
      promoCreditOnceMicroUsd: String(plan.key) === 'kasitek-free' ? 1_000_000 : undefined,
      checkoutReady: plan.checkoutReady === true,
      recommended: String(plan.key) === 'kasitek-pro',
      entitlements: Array.isArray(plan.entitlements)
        ? (plan.entitlements as Array<Record<string, unknown>>).map((item) => ({
            key: String(item.key ?? ''),
            product: String(item.product ?? 'platform'),
            name: String(item.name ?? item.key ?? ''),
            kind: item.kind === 'limit' ? 'limit' : 'feature',
            value: item.value,
            unit: typeof item.unit === 'string' ? item.unit : null,
            displayGroup: typeof item.displayGroup === 'string' ? item.displayGroup : null,
            displayOrder: Number(item.displayOrder ?? 0),
          }))
        : [],
    }))

    const creditPacks: CreditPack[] = (packsPayload.packs ?? []).map((pack) => ({
      key: String(pack.key ?? ''),
      name: String(pack.name ?? ''),
      description: typeof pack.description === 'string' ? pack.description : null,
      currency: String(pack.currency ?? 'ZAR'),
      amountMinor: Number(pack.amountMinor ?? 0),
      taxRateBps: Number(pack.taxRateBps ?? 0),
      taxInclusive: pack.taxInclusive === true,
      grossAmountMinor: Number(pack.grossAmountMinor ?? pack.amountMinor ?? 0),
      creditsMicroUsd: Number(pack.creditsMicroUsd ?? 0),
      active: pack.active !== false,
    }))

    const rawInvoices = Array.isArray(summary.invoices)
      ? (summary.invoices as Array<Record<string, unknown>>)
      : []
    const invoices: BillingInvoice[] = rawInvoices.map((inv, idx) => ({
      id: String(inv.id ?? inv.invoiceNumber ?? idx),
      invoiceNumber: String(inv.invoiceNumber ?? ''),
      description: `${String(inv.productName ?? 'KasiTek')} · ${String(inv.planName ?? '')}`,
      status: String(inv.status ?? 'paid'),
      currency: String(inv.currency ?? 'ZAR'),
      subtotalMinor: Number(inv.amountMinor ?? 0) - Number(inv.taxMinor ?? 0),
      taxMinor: Number(inv.taxMinor ?? 0),
      totalMinor: Number(inv.amountMinor ?? 0),
      taxRateBps: Number(inv.taxRateBps ?? 0),
      taxInclusive: inv.taxInclusive === true,
      issuedAt: String(inv.issuedAt ?? ''),
      paidAt: typeof inv.paidAt === 'string' ? inv.paidAt : null,
      lines: [
        {
          id: `${String(inv.invoiceNumber ?? idx)}-1`,
          description: `${String(inv.productName ?? 'KasiTek')} — ${String(inv.planName ?? 'Subscription')}`,
          quantity: 1,
          unitAmountMinor: Number(inv.amountMinor ?? 0) - Number(inv.taxMinor ?? 0),
          amountMinor: Number(inv.amountMinor ?? 0) - Number(inv.taxMinor ?? 0),
        },
      ],
    }))

    const rawMeters = Array.isArray(summary.meters)
      ? (summary.meters as Array<Record<string, unknown>>)
      : []
    const meters: UsageMeter[] = rawMeters.map((meter) => ({
      key: String(meter.key ?? ''),
      product: String(meter.key ?? '').startsWith('agency_')
        ? 'agency'
        : String(meter.key ?? '').startsWith('spectra_')
          ? 'spectra'
          : String(meter.key ?? '').startsWith('agent_')
            ? 'agents'
            : 'growth',
      name: String(meter.name ?? meter.key ?? ''),
      used: Number(meter.used ?? 0),
      limit: meter.limit == null ? null : Number(meter.limit),
    }))

    return {
      orgName: String(summary.orgId ?? 'Organisation'),
      plans,
      creditPacks,
      subscription,
      wallet: {
        availableMicroUsd,
        expiringMicroUsd: Math.max(0, availableMicroUsd - purchasedMicroUsd),
        purchasedMicroUsd,
        reservedMicroUsd,
      },
      meters,
      spendCaps: capsPayload.caps ?? [],
      invoices,
      activations: activationsPayload.activations ?? [],
    }
  }

  return {
    loadHub,
    async checkoutPlan(planKey: string): Promise<{ authorizationUrl: string }> {
      return apiJson(base, '/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({ planKey, idempotencyKey: crypto.randomUUID() }),
      })
    },
    async checkoutCreditPack(packKey: string): Promise<{ authorizationUrl: string }> {
      return apiJson(base, '/api/billing/checkout/credit-pack', {
        method: 'POST',
        body: JSON.stringify({ packKey, idempotencyKey: crypto.randomUUID() }),
      })
    },
    async verifyCheckout(reference: string): Promise<{ status: string }> {
      return apiJson(base, `/api/billing/checkout/${encodeURIComponent(reference)}/verify`, {
        method: 'POST',
        body: JSON.stringify({}),
      })
    },
    async scheduleDowngrade(subscriptionId: string, planKey: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/schedule-downgrade`,
        {
          method: 'POST',
          body: JSON.stringify({ planKey }),
        },
      )
    },
    async cancelScheduledDowngrade(subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel-downgrade`,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },
    async cancelSubscription(subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },
    async reactivateSubscription(subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/reactivate`,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },
    async upsertSpendCap(input: {
      targetProduct: string
      workspaceId: string | null
      monthlyLimitMicroUsd: string
    }) {
      return apiJson<SpendCap>(base, '/api/billing/spend-caps', {
        method: 'PUT',
        body: JSON.stringify({ ...input, active: true }),
      })
    },
    async deleteSpendCap(capId: string) {
      return apiJson<{ deleted: boolean }>(
        base,
        `/api/billing/spend-caps/${encodeURIComponent(capId)}`,
        { method: 'DELETE' },
      )
    },
  }
}
