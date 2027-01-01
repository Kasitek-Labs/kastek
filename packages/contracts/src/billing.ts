// Central billing contracts shared by Growth, Agents, Agency, Spectra, and the
// billing service. Money is always a decimal string in minor units so JavaScript
// consumers never lose integer precision through JSON.
export type BillingProduct =
  | "kasitek"
  | "platform"
  | "growth"
  | "agents"
  | "agency"
  | "spectra"
  | (string & {});
export type BillingSubscriptionStatus =
  | "trialing"
  | "active"
  | "past_due"
  | "grace"
  | "canceled"
  | "incomplete";
export type BillingAccessState =
  | "active"
  | "trialing"
  | "grace"
  | "read_only"
  | "none";
export type BillingPlanInterval = "monthly" | "annual";
export type BillingInvoiceStatus =
  | "draft"
  | "open"
  | "paid"
  | "void"
  | "refunded"
  | "partially_refunded";

export interface BillingPlanSummary {
  key: string;
  name: string;
  description: string | null;
  product: BillingProduct;
  version: number;
  versionId: string;
  status: "draft" | "scheduled" | "active" | "retired";
  interval: BillingPlanInterval;
  creditGrantInterval?: BillingPlanInterval;
  currency: string;
  amountMinor: string;
  taxInclusive: boolean;
  taxRateBps: number;
  grossAmountMinor: string;
  creditsPerPeriod: string | null;
  checkoutReady: boolean;
  providerPrices?: Array<{
    provider: string;
    currency: string;
    externalPriceId: string;
    active: boolean;
  }>;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  notes: string | null;
  entitlements: Array<{
    key: string;
    value: unknown;
    product?: BillingProduct;
    kind: "feature" | "limit" | "meter";
    scope?: "org" | "workspace";
    resetPolicy?: "none" | "daily" | "monthly";
    enforcement?: "hard_limit" | "soft_limit" | "feature_flag";
    name: string;
    description: string | null;
    unit: string | null;
    metadata: Record<string, unknown>;
    implementationStatus: "implemented" | "product_pending" | "display_only";
    visibleToCustomer: boolean;
    displayGroup: string | null;
    displayOrder: number;
  }>;
}

export interface BillingSubscriptionSummary {
  id: string;
  product: BillingProduct;
  planKey: string;
  planName: string;
  planVersion: number;
  status: BillingSubscriptionStatus;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  trialEndsAt: string | null;
  graceEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  provider: string | null;
  scheduledPlanVersionId?: string | null;
  scheduledPlanKey?: string | null;
  scheduledPlanName?: string | null;
}

export interface BillingCreditSummary {
  balance: string;
  reserved: string;
  available: string;
  currency: string;
  /** Remaining included/starter credits (non-purchase grants); consumed before purchased top-ups. */
  expiringAvailable: string;
  /** Remaining purchased top-up credits. */
  purchasedAvailable: string;
  /** Credits currently frozen by an open payment dispute. */
  frozen?: string;
  /** Same as `available`: balance minus active reservations and frozen credits. */
  totalAvailable: string;
}

export interface BillingCreditPackSummary {
  key: string;
  product: BillingProduct;
  name: string;
  description: string | null;
  currency: string;
  amountMinor: string;
  taxInclusive: boolean;
  taxRateBps: number;
  /** Customer-facing total charge in minor currency units (includes tax only when taxRateBps > 0). */
  grossAmountMinor: string;
  /** AI credit value added to the wallet on payment, in micro-USD. */
  creditsMicroUsd: string;
  expiresInDays: number | null;
  displayOrder: number;
  active: boolean;
}

export interface BillingCreditPackCheckoutInput {
  product: BillingProduct;
  tenantId: string;
  packKey: string;
  email?: string;
  idempotencyKey: string;
  returnUrl: string;
}

export interface BillingCreditPackCheckoutResult {
  reference: string;
  authorizationUrl: string;
  packKey: string;
  reused: boolean;
}

export interface BillingCreditReservationInput {
  tenantId: string;
  amountMicroUsd: string;
  workspaceId?: string | null;
  reference?: string | null;
  idempotencyKey: string;
  ttlSeconds?: number;
  expiresAt?: string;
  metadata?: Record<string, unknown>;
}

export interface BillingCreditReservationResult {
  reserved: boolean;
  replayed: boolean;
  reservationId: string | null;
  status: "reserved" | "settled" | "released" | "expired" | null;
  reservedMicroUsd: string;
  availableMicroUsd: string;
  requiredMicroUsd: string;
  rejectionReason?: "insufficient_balance" | "spend_cap_exceeded" | null;
}

export interface BillingCreditSettlementInput {
  tenantId: string;
  actualMicroUsd: string;
  workspaceId?: string | null;
  meterKey?: string;
  reference?: string | null;
  metadata?: Record<string, unknown>;
}

export interface BillingSpendCap {
  id: string;
  product: BillingProduct;
  workspaceId: string | null;
  monthlyLimitMicroUsd: string;
  active: boolean;
  currentSpentMicroUsd?: string;
}

export interface BillingProductActivation {
  product: BillingProduct;
  name: string;
  description: string | null;
  tenantMode: "single" | "multi";
  status: "active" | "included_unclaimed";
  tenants: Array<{
    tenantId: string;
    role: string;
    status: string;
  }>;
}

export interface BillingCreditSettlementResult {
  settled: boolean;
  replayed: boolean;
  reservationId: string;
  status: "settled";
  chargedMicroUsd: string;
  shortfallMicroUsd: string;
  balance: string;
  ledgerId: string | null;
}

export interface BillingCreditReleaseResult {
  released: boolean;
  replayed: boolean;
  reservationId: string;
  status: "released" | "expired" | "settled";
}

export interface BillingEntitlementSnapshot {
  version: 1;
  accountId: string;
  product: BillingProduct;
  tenantId: string;
  revision: string;
  access: BillingAccessState;
  plan: {
    key: string;
    name: string;
    version: number;
  } | null;
  subscription: BillingSubscriptionSummary | null;
  features: Record<string, boolean>;
  /**
   * Features whose resolved value is strictly boolean true and whose account
   * access is active, trialing or grace. Billing always populates this field;
   * missing values fail closed in consumers.
   */
  effectiveFeatures?: Record<string, boolean>;
  limits: Record<string, string | number | null>;
  meters: Record<string, { used: string; limit: string | null }>;
  credits: BillingCreditSummary;
  issuedAt: string;
  expiresAt: string;
}

export interface BillingAccountEnsureInput {
  product: BillingProduct;
  tenantId: string;
  name: string;
  billingEmail: string;
  /** Shared OIDC issuer and subject for the workspace owner. */
  ownerIssuer?: string | null;
  ownerSubject?: string | null;
  /**
   * Canonical verified paying organization resolved server-side by the product
   * from its organization membership or tenant mapping. Shared logins and
   * billing emails never link accounts on their own.
   */
  payerOrganizationId?: string | null;
  currency?: string;
  metadata?: Record<string, unknown>;
}

export interface BillingAccountEnsureResult {
  accountId: string;
  product: BillingProduct;
  tenantId: string;
  revision: string;
}

export interface BillingUsageEventInput {
  product: BillingProduct;
  tenantId: string;
  meterKey: string;
  quantity: string;
  occurredAt?: string;
  sourceType?: string | null;
  sourceId?: string | null;
  idempotencyKey: string;
  providerCostMinor?: string | null;
  currency?: string | null;
  metadata?: Record<string, unknown>;
}

export interface BillingUsageEventResult {
  accepted: boolean;
  duplicate: boolean;
  creditsCharged: string;
  balance: string;
  shortfall: string;
}

export interface BillingCheckoutInput {
  product: BillingProduct;
  tenantId: string;
  planKey: string;
  email: string;
  idempotencyKey: string;
  returnUrl: string;
}

export interface BillingCheckoutResult {
  reference: string;
  authorizationUrl: string;
  planKey: string;
  reused: boolean;
}

export interface BillingCheckoutVerification {
  reference: string;
  status: "completed" | "pending" | "failed";
  subscriptionId: string | null;
  invoiceId: string | null;
  kind?: "subscription" | "credit_pack";
  creditPackKey?: string | null;
  creditsGrantedMicroUsd?: string | null;
}

export interface BillingInvoiceLine {
  id: string;
  description: string;
  quantity: number;
  unitAmountMinor: string;
  amountMinor: string;
  product: BillingProduct | null;
  planKey: string | null;
}

export interface BillingInvoiceParty {
  name: string;
  email: string | null;
  taxId: string | null;
  address: string | null;
}

export interface BillingInvoiceIssuer extends BillingInvoiceParty {
  addressLines: string[];
  website: string | null;
}

export interface BillingInvoicePayer extends BillingInvoiceParty {
  billingAccountId: string;
  payerOrganizationId: string | null;
}

export interface BillingCreditNoteSummary {
  id: string;
  creditNoteNumber: string;
  invoiceId: string;
  kind: "refund" | "dispute";
  status: "issued";
  currency: string;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  reason: string;
  provider: string | null;
  providerReference: string | null;
  issuedAt: string;
}

export interface BillingInvoiceSummary {
  id: string;
  invoiceNumber: string;
  status: BillingInvoiceStatus;
  currency: string;
  subtotalMinor: string;
  taxMinor: string;
  totalMinor: string;
  taxRateBps: number;
  taxInclusive: boolean;
  periodStart: string | null;
  periodEnd: string | null;
  issuedAt: string;
  paidAt: string | null;
  lines: BillingInvoiceLine[];
  /** Immutable issuer snapshot captured when the invoice was issued. */
  issuer?: BillingInvoiceIssuer;
  /** Immutable payer snapshot captured when the invoice was issued. */
  payer?: BillingInvoicePayer;
  billingAddress?: Record<string, unknown>;
  taxIdentifiers?: { issuer: string | null; customer: string | null };
  provider?: string | null;
  paymentReference?: string | null;
  subscriptionId?: string | null;
  checkoutId?: string | null;
  /** Immutable credit notes linked to this invoice, oldest first. */
  creditNotes?: BillingCreditNoteSummary[];
}

export interface BillingInvoicePdf {
  filename: string;
  contentType: "application/pdf";
  base64: string;
}

export interface BillingInvoiceResendResult {
  queued: boolean;
  notificationId: string | null;
  replayed: boolean;
}

export interface BillingCountAdmissionInput {
  tenantId: string;
  meterKey: string;
  /** Whole units to reserve. Use "1" for a single metered operation. */
  quantity: string;
  workspaceId?: string | null;
  reference?: string | null;
  /** Stable operation id for this admission attempt. Replays return the same reservation. */
  idempotencyKey: string;
  /**
   * Stable business usage key recorded once when the reservation commits.
   * Defaults to idempotencyKey. Retries of a failed attempt may use a new
   * idempotencyKey while preserving the same usageIdempotencyKey.
   */
  usageIdempotencyKey?: string;
  metadata?: Record<string, unknown>;
}

export interface BillingCountAdmissionResult {
  admitted: boolean;
  replayed: boolean;
  reservationId: string | null;
  status: "pending" | "committed" | "released" | null;
  meterKey: string;
  quantity: string;
  /** null means unlimited; "0" denies every positive quantity. */
  limit: string | null;
  used: string;
  pending: string;
  remaining: string | null;
  periodStart: string;
  periodEnd: string | null;
  rejectionReason?: "limit_exceeded" | null;
}

export interface BillingCountCommitInput {
  tenantId: string;
  idempotencyKey: string;
  meterKey?: string;
  quantity?: string;
  workspaceId?: string | null;
  metadata?: Record<string, unknown>;
}

export interface BillingCountCommitResult {
  committed: boolean;
  replayed: boolean;
  reservationId: string;
  status: "committed";
  meterKey: string;
  quantity: string;
  usageEventId: string | null;
  usageIdempotencyKey: string;
  limit: string | null;
  used: string;
  pending: string;
  remaining: string | null;
  periodStart: string;
  periodEnd: string | null;
}

export interface BillingCountReleaseInput {
  tenantId: string;
  idempotencyKey: string;
  meterKey?: string;
  workspaceId?: string | null;
  reason?: string | null;
}

export interface BillingCountReleaseResult {
  released: boolean;
  replayed: boolean;
  reservationId: string;
  status: "released" | "committed";
}

export interface BillingSeatIdentity {
  /** Verified Ory issuer/subject resolved server-side by the product. */
  issuer?: string | null;
  subject?: string | null;
  /** Normalized email for pending invitations, staff records, or fallback. */
  email?: string | null;
}

export interface BillingSeatAdmissionInput {
  tenantId: string;
  /** Stable product membership/invitation reference. */
  membershipRef: string;
  identity: BillingSeatIdentity;
  status: "active" | "pending";
  role?: string | null;
  metadata?: Record<string, unknown>;
  /**
   * Monotonic desired-state revision from the product's durable outbox.
   * Billing ignores operations older than the stored revision for this
   * membership reference so delayed requests cannot override newer intent.
   */
  revision?: number | null;
}

export interface BillingSeatAdmissionResult {
  admitted: boolean;
  replayed: boolean;
  seatId: string | null;
  identityKey: string | null;
  membershipId: string | null;
  status: "active" | "pending" | "released" | null;
  limit: string | null;
  used: string;
  remaining: string | null;
  rejectionReason?: "limit_exceeded" | null;
  /** The request revision is older than Billing's stored desired state. */
  stale?: boolean;
}

export interface BillingSeatReleaseInput {
  tenantId: string;
  membershipRef: string;
  reason?: string | null;
  /** Monotonic product outbox revision; see BillingSeatAdmissionInput.revision. */
  revision?: number | null;
}

export interface BillingSeatReleaseResult {
  released: boolean;
  replayed: boolean;
  seatId: string | null;
  membershipId: string | null;
  membershipStatus: "active" | "pending" | "released";
  seatReleased: boolean;
  limit: string | null;
  used: string;
  remaining: string | null;
  /** The request revision is older than Billing's stored desired state. */
  stale?: boolean;
}

export interface BillingSeatMembershipSummary {
  membershipId: string;
  membershipRef: string;
  product: BillingProduct;
  tenantId: string;
  status: "active" | "pending";
  role: string | null;
  seatId: string;
  identityKey: string;
  identityKind: "ory" | "email";
  email: string | null;
}

export interface BillingSeatSummary {
  limit: string | null;
  used: string;
  remaining: string | null;
  memberships: BillingSeatMembershipSummary[];
}

// The payload is signed by the billing service. Products verify it with the
// shared snapshot secret before trusting a cached entitlement projection.
export interface SignedBillingSnapshot {
  payload: string;
  signature: string;
}
