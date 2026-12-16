import type { AgencyClient } from "../../products/agency/data/clients";
import type { ProductId, User } from "../data/types";
import type { Membership, Workspace } from "./identity";
import type { Cadence } from "./pricing";

export type Account = User & {
  emailVerified: boolean;
  passwordHash: string | null;
  createdAt: number;
  lastActiveAt: number | null;
  image?: string | null;
  isFixture?: boolean;
};

export type AgencyClientRecord = AgencyClient & {
  workspaceId: string;
  product: "agency";
  createdAt: number;
  timezone?: string;
  approvalWorkflow?: boolean;
};

export type InvitationStatus = "pending" | "accepted" | "revoked" | "expired";

export type Invitation = {
  id: string;
  product: ProductId;
  workspaceId: string;
  email: string;
  role: "admin" | "member" | "billing" | "reviewer";
  clientId?: string;
  invitedByUserId: string;
  invitedByName: string;
  createdAt: number;
  expiresAt: number;
  status: InvitationStatus;
  acceptedByUserId?: string;
  acceptedAt?: number;
  resentAt?: number;
};

export type PendingChange = {
  kind: "downgrade" | "cancel";
  planId?: string;
  cadence?: Cadence | null;
  effectiveAt: number;
  scheduledAt: number;
  blockedReason?: string;
};

export type BillingProfile = {
  name: string;
  email: string;
  line1: string;
  city: string;
  postalCode: string;
  country: string;
};

export type PaymentMethod = {
  id: string;
  workspaceId: string;
  brand: "Demo";
  label: string;
  last4: string;
  expiry: string;
  kind: "visa" | "declined" | "expiring";
};

export type SubscriptionStatus = "active" | "trialing" | "past_due" | "canceled";

export type Subscription = {
  id: string;
  workspaceId: string;
  product: ProductId;
  planId: string;
  cadence: Cadence | null;
  status: SubscriptionStatus;
  cycleStart: number;
  cycleEnd: number;
  pendingChange: PendingChange | null;
  paymentMethodId: string | null;
  billingProfile: BillingProfile | null;
  trialEndsAt: number | null;
  canceledAt?: number | null;
  version: number;
  createdAt: number;
};

export type InvoiceLine = { label: string; amountMinor: number };

export type Invoice = {
  id: string;
  number: string;
  workspaceId: string;
  product: ProductId;
  issuedAt: number;
  paidAt: number | null;
  status: "paid" | "failed" | "scheduled";
  currency: "ZAR";
  lines: InvoiceLine[];
  totalMinor: number;
  paymentMethodLabel: string;
  description: string;
  periodStart: number | null;
  periodEnd: number | null;
  kind: "subscription" | "change";
};

export type QuoteLine = { label: string; amountMinor: number };

export type QuoteKind = "new" | "upgrade" | "cadence_change" | "downgrade" | "cancel";

export type Quote = {
  id: string;
  workspaceId: string;
  product: ProductId;
  actorUserId: string;
  subscriptionVersion: number;
  catalogVersion: string;
  fromPlanId: string;
  fromCadence: Cadence | null;
  toPlanId: string;
  toCadence: Cadence | null;
  kind: QuoteKind;
  immediate: boolean;
  dueNowMinor: number;
  creditMinor: number;
  chargeMinor: number;
  nextChargeMinor: number;
  nextChargeAt: number | null;
  effectiveAt: number;
  lines: QuoteLine[];
  createdAt: number;
  expiresAt: number;
  status: "open" | "used" | "expired";
  paymentMethodId: string | null;
  billingProfile: BillingProfile | null;
  prorationNote?: string;
};

export type Operation = {
  id: string;
  workspaceId: string;
  actorUserId: string;
  type: "change_plan" | "cancel_renewal" | "resume_renewal" | "update_payment";
  status: "processing" | "succeeded" | "declined" | "canceled" | "unknown" | "scheduled";
  quoteId?: string;
  amountMinor?: number;
  createdAt: number;
  completedAt?: number;
  failureReason?: string;
  invoiceId?: string;
  retryable?: boolean;
  note?: string;
};

export type OwnershipTransfer = {
  id: string;
  workspaceId: string;
  fromUserId: string;
  toUserId: string;
  createdAt: number;
  expiresAt: number;
  status: "pending" | "accepted" | "canceled" | "expired";
};

export type UpgradeRequest = {
  id: string;
  workspaceId: string;
  requestedByUserId: string;
  requestedByName: string;
  targetPlanId: string;
  targetCadence: Cadence;
  reason: string;
  status: "open" | "approved" | "declined";
  createdAt: number;
  resolvedByUserId?: string;
  resolvedAt?: number;
  note?: string;
};

export type AuthChallenge = {
  id: string;
  token: string;
  userId: string;
  email: string;
  purpose: "verify" | "reset";
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  lastSentAt: number;
};

export type PendingSignup = {
  userId: string;
  product: ProductId;
  name: string;
  email: string;
  planId?: string;
  cadence?: Cadence;
  inviteId?: string;
  returnTo?: string;
  createdAt: number;
  orgIntent?: "personal" | "organization";
};

export type Injections = {
  declineNextPayment: boolean;
  delayedNextOperation: boolean;
  failNextAction: boolean;
  expireSessionOnNextLoad: boolean;
};

export type EligibilityCapability =
  | "invite_member"
  | "add_contact"
  | "connect_channel"
  | "campaign_send"
  | "gated_report"
  | "automation"
  | "add_client";

export type Eligibility =
  | { status: "allowed" }
  | { status: "denied"; reason: "permission"; nextAction: "none" }
  | { status: "conversion_required"; nextAction: "convert" }
  | {
      status: "limit_reached";
      resource: "seats" | "contacts" | "clients" | "sends";
      current: number;
      limit: number;
      required: number;
      nextPlanId?: string;
      nextCadence?: Cadence;
      nextAction: "upgrade" | "request_upgrade" | "manage";
    }
  | {
      status: "unavailable";
      nextPlanId?: string;
      nextCadence?: Cadence;
      nextAction: "upgrade" | "request_upgrade" | "manage";
    }
  | { status: "payment_attention"; nextAction: "update_payment" };

export type SimState = {
  version: 2;
  fixtureVersion: string;
  accounts: Account[];
  workspaces: Workspace[];
  memberships: Membership[];
  invitations: Invitation[];
  clients: AgencyClientRecord[];
  subscriptions: Subscription[];
  paymentMethods: PaymentMethod[];
  invoices: Invoice[];
  quotes: Quote[];
  operations: Operation[];
  upgradeRequests: UpgradeRequest[];
  ownershipTransfers: OwnershipTransfer[];
  challenges: AuthChallenge[];
  pendingSignup: PendingSignup | null;
  clockOffsetMs: number;
  injections: Injections;
  scenario: string;
};

export type UsageSummary = {
  seats: { value: number; limit: number | null; unit: string };
  contacts: { value: number; limit: number | null; unit: string };
  clients: { value: number; limit: number | null; unit: string };
  sends: { value: number; limit: number | null; unit: string };
};
