export interface UnifiedEntitlement {
  key: string
  product: string
  name: string
  kind: 'feature' | 'limit' | 'meter'
  value: unknown
  unit: string | null
  displayGroup: string | null
  displayOrder: number
  implementationStatus?: string | null
  available?: boolean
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
  provider?: string | null
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  scheduledPlanKey?: string | null
  scheduledPlanName?: string | null
}

export interface WalletSummary {
  balanceMicroUsd: number
  availableMicroUsd: number
  expiringMicroUsd: number
  purchasedMicroUsd: number
  reservedMicroUsd: number
  frozenMicroUsd: number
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

export interface BillingInvoicePayer {
  name: string
  email: string | null
  taxId: string | null
  address: string | null
  billingAccountId?: string
  payerOrganizationId?: string | null
}

export interface BillingInvoiceIssuer {
  name: string
  email: string | null
  taxId: string | null
  address: string | null
  addressLines?: string[]
  website?: string | null
}

export interface BillingCreditNote {
  id: string
  creditNoteNumber: string
  invoiceId: string
  kind: 'refund' | 'dispute'
  status: string
  currency: string
  subtotalMinor: number
  taxMinor: number
  totalMinor: number
  reason: string
  provider: string | null
  providerReference: string | null
  issuedAt: string
}

export interface BillingInvoiceDetail extends BillingInvoice {
  periodStart: string | null
  periodEnd: string | null
  provider: string | null
  paymentReference: string | null
  issuer?: BillingInvoiceIssuer
  payer?: BillingInvoicePayer
  billingAddress?: Record<string, unknown>
  taxIdentifiers?: { issuer: string | null; customer: string | null }
  creditNotes: BillingCreditNote[]
}

export interface ProductActivation {
  product: string
  name?: string
  description?: string | null
  status: 'active' | 'included_unclaimed'
  tenants?: Array<{ tenantId: string; role: string; status: string }>
}

export interface OrganizationMembership {
  id: string
  name: string
  slug: string
  role: 'OWNER' | 'ADMIN' | 'MEMBER'
  kind?: 'core' | 'agency_partner'
}

export interface OrganizationMember {
  id: string
  userId: string
  name: string | null
  email: string | null
  role: 'OWNER' | 'ADMIN' | 'MEMBER'
  joinedAt?: string
}

export interface OrganizationInvitation {
  id: string
  email: string
  role: 'ADMIN' | 'MEMBER'
  expiresAt: string
  createdAt?: string
  invitedByName?: string | null
}

export type BillingSection =
  | 'summary'
  | 'plans'
  | 'credits'
  | 'creditPacks'
  | 'spendCaps'
  | 'activations'
  | 'usage'
  | 'invoices'

export type BillingErrors = Partial<Record<BillingSection, string>>

export interface BillingHubState {
  orgId?: string
  orgName: string
  plans: UnifiedPlan[]
  effectiveFeatures: Record<string, boolean>
  creditPacks: CreditPack[]
  subscription: SubscriptionSummary | null
  wallet: WalletSummary
  meters: UsageMeter[]
  spendCaps: SpendCap[]
  invoices: BillingInvoice[]
  activations: ProductActivation[]
  errors?: BillingErrors
}

export function currentPlanHasCreditTopups(
  billing: Pick<BillingHubState, 'effectiveFeatures'>,
): boolean {
  return billing.effectiveFeatures?.['platform.feature.credit_topups'] === true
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
  managePaymentMethod?: (subscriptionId: string) => Promise<{ link: string }>
  loadInvoice?: (invoiceId: string) => Promise<BillingInvoiceDetail>
  downloadInvoicePdf?: (invoiceId: string, invoiceNumber: string) => Promise<void>
  resendInvoice?: (invoiceId: string) => Promise<{ queued: boolean; replayed: boolean }>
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
      if (
        item.available === false ||
        (item.implementationStatus != null && item.implementationStatus !== 'implemented')
      ) {
        continue
      }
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
      if (
        item.available === false ||
        (item.implementationStatus != null && item.implementationStatus !== 'implemented')
      ) {
        continue
      }
      previousMap.set(item.key, item)
    }
    previousName = plan.name
  }

  return result
}


export class ConsoleApiError extends Error {
  status: number
  retryable: boolean

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ConsoleApiError'
    this.status = status
    this.retryable = status === 0 || status === 429 || status >= 500
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(payload: unknown, status: number): string {
  if (isRecord(payload)) {
    if (typeof payload.error === 'string' && payload.error.trim()) return payload.error
    if (typeof payload.message === 'string' && payload.message.trim()) return payload.message
  }
  if (status === 401) return 'Session expired'
  if (status === 403) return 'Not authorized'
  if (status === 404) return 'Not found'
  if (status >= 500) return 'Service unavailable'
  return `Request failed (${status})`
}

async function request(
  base: string,
  path: string,
  token: string,
  orgId: string | null,
  init: RequestInit = {},
): Promise<Response> {
  let response: Response
  try {
    response = await fetch(`${base}${path}`, {
      ...init,
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        ...(orgId ? { 'x-kasitek-org-id': orgId } : {}),
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
    })
  } catch {
    throw new ConsoleApiError('Service unavailable', 0)
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new ConsoleApiError(errorMessage(payload, response.status), response.status)
  }
  return response
}

async function apiJson<T>(
  base: string,
  path: string,
  token: string,
  orgId: string | null,
  init: RequestInit = {},
): Promise<T> {
  const response = await request(base, path, token, orgId, init)
  const payload = await response.json().catch(() => null)
  if (payload === null) throw new ConsoleApiError('Invalid service response', 503)
  return payload as T
}

async function apiBlob(
  base: string,
  path: string,
  token: string,
  orgId: string | null,
): Promise<{ blob: Blob; filename: string | null }> {
  const response = await request(base, path, token, orgId)
  const disposition = response.headers.get('content-disposition') ?? ''
  const match = /filename="([^"]+)"/i.exec(disposition)
  return { blob: await response.blob(), filename: match?.[1] ?? null }
}

function numberValue(value: unknown): number {
  const parsed = Number(value ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

function mapPlan(plan: Record<string, unknown>): UnifiedPlan {
  return {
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
          kind: item.kind === 'limit' || item.kind === 'meter' ? 'limit' : 'feature',
          value: item.value,
          unit: typeof item.unit === 'string' ? item.unit : null,
          displayGroup: typeof item.displayGroup === 'string' ? item.displayGroup : null,
          displayOrder: Number(item.displayOrder ?? 0),
          implementationStatus:
            typeof item.implementationStatus === 'string' ? item.implementationStatus : null,
          available:
            typeof item.available === 'boolean'
              ? item.available
              : typeof item.implementationStatus === 'string'
                ? item.implementationStatus === 'implemented'
                : true,
        }))
      : [],
  }
}

function mapInvoiceSummary(inv: Record<string, unknown>, index: number): BillingInvoice {
  const total = numberValue(inv.amountMinor ?? inv.totalMinor)
  const tax = numberValue(inv.taxMinor)
  const subtotal = inv.subtotalMinor != null ? numberValue(inv.subtotalMinor) : total - tax
  const description =
    typeof inv.description === 'string' && inv.description
      ? inv.description
      : `${String(inv.productName ?? 'KasiTek')} · ${String(inv.planName ?? '')}`.trim()
  return {
    id: String(inv.id ?? inv.invoiceNumber ?? index),
    invoiceNumber: String(inv.invoiceNumber ?? ''),
    description,
    status: String(inv.status ?? 'paid'),
    currency: String(inv.currency ?? 'ZAR'),
    subtotalMinor: subtotal,
    taxMinor: tax,
    totalMinor: total,
    taxRateBps: Number(inv.taxRateBps ?? 0),
    taxInclusive: inv.taxInclusive === true,
    issuedAt: String(inv.issuedAt ?? ''),
    paidAt: typeof inv.paidAt === 'string' ? inv.paidAt : null,
    lines: [
      {
        id: `${String(inv.invoiceNumber ?? index)}-1`,
        description,
        quantity: 1,
        unitAmountMinor: subtotal,
        amountMinor: subtotal,
      },
    ],
  }
}

export function mapInvoiceDetail(inv: Record<string, unknown>): BillingInvoiceDetail {
  const total = numberValue(inv.totalMinor)
  const tax = numberValue(inv.taxMinor)
  const subtotal = numberValue(inv.subtotalMinor)
  const lines = Array.isArray(inv.lines)
    ? (inv.lines as Array<Record<string, unknown>>).map((line, index) => ({
        id: String(line.id ?? index),
        description: String(line.description ?? ''),
        quantity: numberValue(line.quantity),
        unitAmountMinor: numberValue(line.unitAmountMinor),
        amountMinor: numberValue(line.amountMinor),
      }))
    : []
  return {
    id: String(inv.id ?? ''),
    invoiceNumber: String(inv.invoiceNumber ?? ''),
    description: lines[0]?.description ?? String(inv.invoiceNumber ?? 'Invoice'),
    status: String(inv.status ?? 'paid'),
    currency: String(inv.currency ?? 'ZAR'),
    subtotalMinor: subtotal,
    taxMinor: tax,
    totalMinor: total,
    taxRateBps: Number(inv.taxRateBps ?? 0),
    taxInclusive: inv.taxInclusive === true,
    issuedAt: String(inv.issuedAt ?? ''),
    paidAt: typeof inv.paidAt === 'string' ? inv.paidAt : null,
    lines,
    periodStart: typeof inv.periodStart === 'string' ? inv.periodStart : null,
    periodEnd: typeof inv.periodEnd === 'string' ? inv.periodEnd : null,
    provider: typeof inv.provider === 'string' ? inv.provider : null,
    paymentReference:
      typeof inv.paymentReference === 'string' ? inv.paymentReference : null,
    issuer: isRecord(inv.issuer)
      ? {
          name: String(inv.issuer.name ?? ''),
          email: typeof inv.issuer.email === 'string' ? inv.issuer.email : null,
          taxId: typeof inv.issuer.taxId === 'string' ? inv.issuer.taxId : null,
          address: typeof inv.issuer.address === 'string' ? inv.issuer.address : null,
          addressLines: Array.isArray(inv.issuer.addressLines)
            ? inv.issuer.addressLines.map(String)
            : undefined,
          website: typeof inv.issuer.website === 'string' ? inv.issuer.website : null,
        }
      : undefined,
    payer: isRecord(inv.payer)
      ? {
          name: String(inv.payer.name ?? ''),
          email: typeof inv.payer.email === 'string' ? inv.payer.email : null,
          taxId: typeof inv.payer.taxId === 'string' ? inv.payer.taxId : null,
          address: typeof inv.payer.address === 'string' ? inv.payer.address : null,
          billingAccountId:
            typeof inv.payer.billingAccountId === 'string'
              ? inv.payer.billingAccountId
              : undefined,
          payerOrganizationId:
            typeof inv.payer.payerOrganizationId === 'string'
              ? inv.payer.payerOrganizationId
              : null,
        }
      : undefined,
    billingAddress: isRecord(inv.billingAddress) ? inv.billingAddress : undefined,
    taxIdentifiers: isRecord(inv.taxIdentifiers)
      ? {
          issuer:
            typeof inv.taxIdentifiers.issuer === 'string'
              ? inv.taxIdentifiers.issuer
              : null,
          customer:
            typeof inv.taxIdentifiers.customer === 'string'
              ? inv.taxIdentifiers.customer
              : null,
        }
      : undefined,
    creditNotes: Array.isArray(inv.creditNotes)
      ? (inv.creditNotes as Array<Record<string, unknown>>).map((note) => ({
          id: String(note.id ?? ''),
          creditNoteNumber: String(note.creditNoteNumber ?? ''),
          invoiceId: String(note.invoiceId ?? inv.id ?? ''),
          kind: note.kind === 'dispute' ? 'dispute' : 'refund',
          status: String(note.status ?? 'issued'),
          currency: String(note.currency ?? inv.currency ?? 'ZAR'),
          subtotalMinor: numberValue(note.subtotalMinor),
          taxMinor: numberValue(note.taxMinor),
          totalMinor: numberValue(note.totalMinor),
          reason: String(note.reason ?? ''),
          provider: typeof note.provider === 'string' ? note.provider : null,
          providerReference:
            typeof note.providerReference === 'string' ? note.providerReference : null,
          issuedAt: String(note.issuedAt ?? ''),
        }))
      : [],
  }
}

export async function exchangeConsoleSession(
  apiUrl: string,
  idToken: string,
): Promise<{ token: string; expiresAt: string; user: { id: string; name: string | null; email: string | null } }> {
  const base = apiUrl.replace(/\/+$/, '')
  let response: Response
  try {
    response = await fetch(`${base}/api/auth/console/session`, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ idToken }),
    })
  } catch {
    throw new ConsoleApiError('Console service unavailable', 0)
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    throw new ConsoleApiError(errorMessage(payload, response.status), response.status)
  }
  if (
    !isRecord(payload) ||
    typeof payload.token !== 'string' ||
    !payload.token ||
    typeof payload.expiresAt !== 'string'
  )
    throw new ConsoleApiError('Invalid Console session response', 503)
  const user = isRecord(payload.user) ? payload.user : {}
  return {
    token: payload.token,
    expiresAt: payload.expiresAt,
    user: {
      id: String(user.id ?? ''),
      name: typeof user.name === 'string' ? user.name : null,
      email: typeof user.email === 'string' ? user.email : null,
    },
  }
}

export async function revokeConsoleSession(apiUrl: string, token: string): Promise<void> {
  const base = apiUrl.replace(/\/+$/, '')
  try {
    await fetch(`${base}/api/auth/console/logout`, {
      method: 'POST',
      credentials: 'omit',
      cache: 'no-store',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    })
  } catch {
    // Local sign-out still completes when the Core session is already gone.
  }
}

export async function fetchConsoleMe(
  apiUrl: string,
  token: string,
): Promise<{ user: { id: string; name: string | null; email: string | null } }> {
  const base = apiUrl.replace(/\/+$/, '')
  const response = await request(base, '/api/auth/me', token, null)
  const payload = await response.json().catch(() => null)
  if (!isRecord(payload) || !isRecord(payload.user))
    throw new ConsoleApiError('Invalid session response', 503)
  return {
    user: {
      id: String(payload.user.id ?? ''),
      name: typeof payload.user.name === 'string' ? payload.user.name : null,
      email: typeof payload.user.email === 'string' ? payload.user.email : null,
    },
  }
}

export interface OrganizationLoadResult {
  orgName: string
  members: OrganizationMember[]
  invitations: OrganizationInvitation[]
  errors: { org?: string; members?: string; invitations?: string }
}

export const MAX_ORGANISATION_NAME_BYTES = 80

export function validateOrganisationName(
  value: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = value.trim()
  if (!trimmed) return { ok: false, error: 'Enter an organisation name' }
  if (new TextEncoder().encode(trimmed).length > MAX_ORGANISATION_NAME_BYTES) {
    return { ok: false, error: 'Organisation name is too long' }
  }
  if (!/[\p{L}\p{N}]/u.test(trimmed)) {
    return { ok: false, error: 'Enter a valid organisation name' }
  }
  return { ok: true, value: trimmed }
}

export function createConsoleApiClient(apiUrl: string, token: string) {
  const base = apiUrl.replace(/\/+$/, '')

  return {
    async listOrganizations(): Promise<{
      orgs: OrganizationMembership[]
      activeOrgId: string | null
    }> {
      const payload = await apiJson<{
        orgs?: Array<Record<string, unknown>>
        activeOrgId?: string | null
      }>(base, '/api/orgs', token, null)
      const orgs: OrganizationMembership[] = (payload.orgs ?? []).map((org) => {
        const role: OrganizationMembership['role'] =
          org.role === 'OWNER' || org.role === 'ADMIN' || org.role === 'MEMBER'
            ? org.role
            : 'MEMBER'
        return {
          id: String(org.id ?? ''),
          name: String(org.name ?? 'Organisation'),
          slug: String(org.slug ?? ''),
          role,
          kind: org.kind === 'agency_partner' ? 'agency_partner' : 'core',
        }
      })
      return { orgs, activeOrgId: payload.activeOrgId ?? null }
    },

    async createOrganization(name: string): Promise<{
      id: string
      name: string
      slug: string
    }> {
      const payload = await apiJson<{ org?: Record<string, unknown> }>(
        base,
        '/api/orgs',
        token,
        null,
        { method: 'POST', body: JSON.stringify({ name }) },
      )
      const org = payload.org ?? {}
      const id = String(org.id ?? '')
      if (!id) throw new ConsoleApiError('Invalid organisation response', 503)
      return {
        id,
        name: String(org.name ?? name),
        slug: String(org.slug ?? ''),
      }
    },

    async loadOrganization(orgId: string, includeInvitations: boolean): Promise<OrganizationLoadResult> {
      const errors: OrganizationLoadResult['errors'] = {}
      const [orgResult, membersResult, invitationsResult] = await Promise.allSettled([
        apiJson<{ org?: Record<string, unknown> }>(
          base,
          `/api/orgs/${encodeURIComponent(orgId)}`,
          token,
          orgId,
        ),
        apiJson<{ members?: Array<Record<string, unknown>> }>(
          base,
          `/api/orgs/${encodeURIComponent(orgId)}/members`,
          token,
          orgId,
        ),
        includeInvitations
          ? apiJson<{ invitations?: Array<Record<string, unknown>> }>(
              base,
              `/api/orgs/${encodeURIComponent(orgId)}/invitations`,
              token,
              orgId,
            )
          : Promise.resolve({ invitations: [] }),
      ])
      for (const result of [orgResult, membersResult, invitationsResult]) {
        if (result.status === 'rejected') {
          const reason = result.reason
          if (reason instanceof ConsoleApiError && reason.status === 401) throw reason
        }
      }
      let orgName = ''
      if (orgResult.status === 'fulfilled') {
        const org = orgResult.value.org ?? {}
        orgName = String(org.name ?? '')
      } else {
        errors.org = orgResult.reason instanceof Error ? orgResult.reason.message : 'Organisation unavailable'
      }
      const members: OrganizationMember[] =
        membersResult.status === 'fulfilled'
          ? (membersResult.value.members ?? []).map((member) => {
              const role: OrganizationMember['role'] =
                member.role === 'OWNER' || member.role === 'ADMIN' || member.role === 'MEMBER'
                  ? member.role
                  : 'MEMBER'
              return {
                id: String(member.id ?? ''),
                userId: String(member.userId ?? ''),
                name: typeof member.name === 'string' ? member.name : null,
                email: typeof member.email === 'string' ? member.email : null,
                role,
                joinedAt: typeof member.joinedAt === 'string' ? member.joinedAt : undefined,
              }
            })
          : []
      if (membersResult.status === 'rejected')
        errors.members = membersResult.reason instanceof Error ? membersResult.reason.message : 'Members unavailable'
      const invitations: OrganizationInvitation[] =
        invitationsResult.status === 'fulfilled'
          ? (invitationsResult.value.invitations ?? []).map((inv) => {
              const role: OrganizationInvitation['role'] =
                inv.role === 'ADMIN' ? 'ADMIN' : 'MEMBER'
              return {
                id: String(inv.id ?? ''),
                email: String(inv.email ?? ''),
                role,
                expiresAt: String(inv.expiresAt ?? ''),
                createdAt: typeof inv.createdAt === 'string' ? inv.createdAt : undefined,
                invitedByName:
                  typeof inv.invitedByName === 'string' ? inv.invitedByName : null,
              }
            })
          : []
      if (invitationsResult.status === 'rejected')
        errors.invitations =
          invitationsResult.reason instanceof Error ? invitationsResult.reason.message : 'Invitations unavailable'
      return { orgName, members, invitations, errors }
    },

    async loadBillingHub(orgId: string, fallbackOrgName: string): Promise<BillingHubState> {
      const errors: BillingErrors = {}
      const results = await Promise.allSettled([
        apiJson<Record<string, unknown>>(base, '/api/billing/console-summary', token, orgId),
        apiJson<{ plans?: Array<Record<string, unknown>> }>(base, '/api/billing/plans', token, orgId),
        apiJson<Record<string, unknown>>(base, '/api/billing/credits', token, orgId),
        apiJson<{ packs?: Array<Record<string, unknown>> }>(base, '/api/billing/credit-packs', token, orgId),
        apiJson<{ caps?: SpendCap[] }>(base, '/api/billing/spend-caps', token, orgId),
        apiJson<{ activations?: ProductActivation[] }>(base, '/api/billing/activations', token, orgId),
      ])
      for (const result of results) {
        if (result.status === 'rejected') {
          const reason = result.reason
          if (reason instanceof ConsoleApiError && reason.status === 401) throw reason
        }
      }
      const messageOf = (reason: unknown, fallback: string) =>
        reason instanceof Error && reason.message ? reason.message : fallback
      const [summaryResult, plansResult, creditsResult, packsResult, capsResult, activationsResult] = results

      const summary =
        summaryResult.status === 'fulfilled' ? summaryResult.value : {}
      if (summaryResult.status === 'rejected') {
        const message = messageOf(summaryResult.reason, 'Billing summary unavailable')
        errors.summary = message
        errors.invoices = message
        errors.usage = message
      }

      let plans: UnifiedPlan[] = []
      if (plansResult.status === 'fulfilled') {
        plans = (plansResult.value.plans ?? []).map(mapPlan)
      } else {
        errors.plans = messageOf(plansResult.reason, 'Plans unavailable')
      }

      let wallet: WalletSummary = {
        balanceMicroUsd: 0,
        availableMicroUsd: 0,
        expiringMicroUsd: 0,
        purchasedMicroUsd: 0,
        reservedMicroUsd: 0,
        frozenMicroUsd: 0,
      }
      if (creditsResult.status === 'fulfilled') {
        const payload = creditsResult.value
        const summaryCredits = isRecord(payload.credits) ? payload.credits : null
        const account = isRecord(payload.account) ? payload.account : {}
        const grants = Array.isArray(account.grants)
          ? (account.grants as Array<Record<string, unknown>>)
          : []
        const purchasedFromGrants = grants
          .filter((grant) => String(grant.source ?? '').toUpperCase() === 'PURCHASE')
          .reduce((sum, grant) => sum + numberValue(grant.remainingAmount ?? grant.remaining), 0)
        const available = summaryCredits
          ? numberValue(summaryCredits.available ?? summaryCredits.totalAvailable)
          : numberValue(account.availableBalance)
        const reserved = summaryCredits
          ? numberValue(summaryCredits.reserved)
          : numberValue(account.reservedBalance)
        const frozen = summaryCredits
          ? numberValue(summaryCredits.frozen)
          : numberValue(account.frozenBalance)
        const balance = summaryCredits
          ? numberValue(summaryCredits.balance)
          : numberValue(account.balance)
        const purchased = summaryCredits
          ? numberValue(summaryCredits.purchasedAvailable)
          : purchasedFromGrants
        const expiring = summaryCredits
          ? numberValue(summaryCredits.expiringAvailable)
          : Math.max(0, available - purchased)
        wallet = {
          balanceMicroUsd: balance,
          availableMicroUsd: available,
          expiringMicroUsd: expiring,
          purchasedMicroUsd: purchased,
          reservedMicroUsd: reserved,
          frozenMicroUsd: frozen,
        }
      } else {
        errors.credits = messageOf(creditsResult.reason, 'Wallet unavailable')
      }

      let creditPacks: CreditPack[] = []
      if (packsResult.status === 'fulfilled') {
        creditPacks = (packsResult.value.packs ?? []).map((pack) => ({
          key: String(pack.key ?? ''),
          name: String(pack.name ?? ''),
          description: typeof pack.description === 'string' ? pack.description : null,
          currency: String(pack.currency ?? 'ZAR'),
          amountMinor: numberValue(pack.amountMinor),
          taxRateBps: numberValue(pack.taxRateBps),
          taxInclusive: pack.taxInclusive === true,
          grossAmountMinor: numberValue(pack.grossAmountMinor ?? pack.amountMinor),
          creditsMicroUsd: numberValue(pack.creditsMicroUsd),
          active: pack.active !== false,
        }))
      } else {
        errors.creditPacks = messageOf(packsResult.reason, 'Credit packs unavailable')
      }

      let spendCaps: SpendCap[] = []
      if (capsResult.status === 'fulfilled') {
        spendCaps = capsResult.value.caps ?? []
      } else {
        errors.spendCaps = messageOf(capsResult.reason, 'Spend caps unavailable')
      }

      let activations: ProductActivation[] = []
      if (activationsResult.status === 'fulfilled') {
        activations = activationsResult.value.activations ?? []
      } else {
        errors.activations = messageOf(activationsResult.reason, 'Product activations unavailable')
      }

      const effectiveFeatures: Record<string, boolean> = {}
      if (isRecord(summary.effectiveFeatures)) {
        for (const [key, value] of Object.entries(summary.effectiveFeatures)) {
          if (typeof value === 'boolean') effectiveFeatures[key] = value
        }
      }

      const rawProducts = Array.isArray(summary.products)
        ? (summary.products as Array<Record<string, unknown>>)
        : []
      const primary =
        rawProducts.find((item) => item.key === 'kasitek') ??
        rawProducts.find((item) => item.subscriptionId) ??
        null
      const subscription: SubscriptionSummary | null =
        primary && primary.subscriptionId
          ? {
              id: String(primary.subscriptionId),
              product: String(primary.key ?? 'kasitek'),
              planKey: String(primary.planKey ?? 'kasitek-free'),
              planName: String(primary.planName ?? 'Free'),
              status: String(primary.subscriptionStatus ?? 'active'),
              provider:
                typeof primary.provider === 'string' ? primary.provider : null,
              currentPeriodEnd:
                typeof primary.currentPeriodEnd === 'string' ? primary.currentPeriodEnd : null,
              cancelAtPeriodEnd: primary.cancelAtPeriodEnd === true,
              scheduledPlanKey:
                typeof primary.scheduledPlanKey === 'string' ? primary.scheduledPlanKey : null,
              scheduledPlanName:
                typeof primary.scheduledPlanName === 'string' ? primary.scheduledPlanName : null,
            }
          : null

      const rawInvoices = Array.isArray(summary.invoices)
        ? (summary.invoices as Array<Record<string, unknown>>)
        : []
      const invoices = rawInvoices.map(mapInvoiceSummary)

      let meters: UsageMeter[] = []
      if (summaryResult.status === 'fulfilled') {
        const rawMeters = Array.isArray(summary.meters)
          ? (summary.meters as Array<Record<string, unknown>>)
          : []
        meters = rawMeters.map((meter) => {
          const key = String(meter.key ?? '')
          const product = String(meter.product ?? 'growth')
          return {
            key,
            product,
            name: typeof meter.name === 'string' && meter.name !== key ? meter.name : formatMeterName(key),
            used: numberValue(meter.used),
            limit: meter.limit == null ? null : numberValue(meter.limit),
          }
        })
        const meterErrors = Array.isArray(summary.meterErrors)
          ? (summary.meterErrors as Array<Record<string, unknown>>)
          : []
        if (meterErrors.length > 0) {
          errors.usage = 'Some product usage is unavailable'
        }
      }

      return {
        orgId: typeof summary.orgId === 'string' ? summary.orgId : orgId,
        orgName: fallbackOrgName,
        plans,
        effectiveFeatures,
        creditPacks,
        subscription,
        wallet,
        meters,
        spendCaps,
        invoices,
        activations,
        errors,
      }
    },

    async checkoutPlan(orgId: string, planKey: string, returnUrl: string): Promise<{ authorizationUrl: string }> {
      return apiJson(base, '/api/billing/checkout', token, orgId, {
        method: 'POST',
        body: JSON.stringify({ planKey, idempotencyKey: crypto.randomUUID(), returnUrl }),
      })
    },

    async checkoutCreditPack(orgId: string, packKey: string, returnUrl: string): Promise<{ authorizationUrl: string }> {
      return apiJson(base, '/api/billing/checkout/credit-pack', token, orgId, {
        method: 'POST',
        body: JSON.stringify({ packKey, idempotencyKey: crypto.randomUUID(), returnUrl }),
      })
    },

    async verifyCheckout(orgId: string, reference: string): Promise<{ status: string; activated: boolean }> {
      return apiJson(base, `/api/billing/checkout/${encodeURIComponent(reference)}/verify`, token, orgId, {
        method: 'POST',
        body: JSON.stringify({}),
      })
    },

    async scheduleDowngrade(orgId: string, subscriptionId: string, planKey: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/schedule-downgrade`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({ planKey }) },
      )
    },

    async cancelScheduledDowngrade(orgId: string, subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel-downgrade`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },

    async cancelSubscription(orgId: string, subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },

    async reactivateSubscription(orgId: string, subscriptionId: string) {
      return apiJson(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/reactivate`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({}) },
      )
    },

    async managePaymentMethod(orgId: string, subscriptionId: string): Promise<{ link: string }> {
      const payload = await apiJson<{ link?: unknown }>(
        base,
        `/api/billing/subscriptions/${encodeURIComponent(subscriptionId)}/manage-link`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({}) },
      )
      if (typeof payload.link !== 'string' || !payload.link)
        throw new ConsoleApiError('Payment provider did not return a management link', 503)
      return { link: payload.link }
    },

    async upsertSpendCap(
      orgId: string,
      input: {
        targetProduct: string
        workspaceId: string | null
        monthlyLimitMicroUsd: string
      },
    ) {
      return apiJson<SpendCap>(base, '/api/billing/spend-caps', token, orgId, {
        method: 'PUT',
        body: JSON.stringify({ ...input, active: true }),
      })
    },

    async deleteSpendCap(orgId: string, capId: string) {
      return apiJson<{ deleted: boolean }>(
        base,
        `/api/billing/spend-caps/${encodeURIComponent(capId)}`,
        token,
        orgId,
        { method: 'DELETE' },
      )
    },

    async loadInvoice(orgId: string, invoiceId: string): Promise<BillingInvoiceDetail> {
      const payload = await apiJson<{ invoice?: Record<string, unknown> }>(
        base,
        `/api/billing/invoices/${encodeURIComponent(invoiceId)}`,
        token,
        orgId,
      )
      if (!payload.invoice) throw new ConsoleApiError('Invoice not found', 404)
      return mapInvoiceDetail(payload.invoice)
    },

    async downloadInvoicePdf(
      orgId: string,
      invoiceId: string,
      invoiceNumber: string,
    ): Promise<void> {
      const { blob, filename } = await apiBlob(
        base,
        `/api/billing/invoices/${encodeURIComponent(invoiceId)}/pdf`,
        token,
        orgId,
      )
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = filename ?? `${invoiceNumber || invoiceId}.pdf`
      document.body.append(anchor)
      anchor.click()
      anchor.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    },

    async resendInvoice(
      orgId: string,
      invoiceId: string,
    ): Promise<{ queued: boolean; replayed: boolean }> {
      return apiJson<{ queued: boolean; replayed: boolean }>(
        base,
        `/api/billing/invoices/${encodeURIComponent(invoiceId)}/resend`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }) },
      )
    },

    async renameOrganization(orgId: string, name: string) {
      return apiJson<{ org?: Record<string, unknown> }>(
        base,
        `/api/orgs/${encodeURIComponent(orgId)}`,
        token,
        orgId,
        { method: 'PATCH', body: JSON.stringify({ name }) },
      )
    },

    async inviteMember(orgId: string, email: string, role: 'ADMIN' | 'MEMBER') {
      return apiJson<{ invitation?: Record<string, unknown> }>(
        base,
        `/api/orgs/${encodeURIComponent(orgId)}/invitations`,
        token,
        orgId,
        { method: 'POST', body: JSON.stringify({ email, role }) },
      )
    },

    async revokeInvitation(orgId: string, invitationId: string) {
      return apiJson<{ message?: string }>(
        base,
        `/api/orgs/${encodeURIComponent(orgId)}/invitations/${encodeURIComponent(invitationId)}`,
        token,
        orgId,
        { method: 'DELETE' },
      )
    },

    async updateMemberRole(orgId: string, userId: string, role: 'OWNER' | 'ADMIN' | 'MEMBER') {
      return apiJson<{ message?: string }>(
        base,
        `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
        token,
        orgId,
        { method: 'PATCH', body: JSON.stringify({ role }) },
      )
    },

    async removeMember(orgId: string, userId: string) {
      return apiJson<{ message?: string }>(
        base,
        `/api/orgs/${encodeURIComponent(orgId)}/members/${encodeURIComponent(userId)}`,
        token,
        orgId,
        { method: 'DELETE' },
      )
    },
  }
}

export type ConsoleApiClient = ReturnType<typeof createConsoleApiClient>

const METER_LABELS: Record<string, string> = {
  growth_ai_cost: 'AI usage',
  growth_agent_tokens: 'AI tokens',
  agent_deployments: 'Agent deployments',
  campaign_recipients: 'Campaign recipients',
  social_publishes: 'Published content',
  public_api_requests: 'Public API requests',
  agent_ai_cost: 'Nexus AI usage',
  agent_web_search_cost: 'Managed web search',
  web_search: 'Managed web searches',
  agency_agent_commands: 'Vessel agent commands',
  spectra_ai_cost: 'Spectra AI usage',
  spectra_runs_daily: 'Spectra runs today',
}

function formatMeterName(key: string): string {
  if (METER_LABELS[key]) return METER_LABELS[key]!
  return key
    .split(/[_.]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}
