import { agencyClients } from "../../products/agency/data/clients";
import { profiles, workspaces, memberships, DEMO_PASSWORD } from "./identity";
import { fingerprintPassword } from "./auth";
import { fixtureTime } from "./subscription";
import type {
  Account,
  AgencyClientRecord,
  BillingProfile,
  Invoice,
  PaymentMethod,
  SimState,
  Subscription,
  Invitation,
} from "./types";

export const SIM_FIXTURE_VERSION = "sim-v2";
const DAY = 86_400_000;
const YEAR = 365 * DAY;

function fixtureAccount(key: keyof typeof profiles): Account {
  const user = profiles[key];
  return {
    ...user,
    emailVerified: true,
    passwordHash: fingerprintPassword(DEMO_PASSWORD),
    createdAt: fixtureTime - 180 * DAY,
    lastActiveAt: fixtureTime - 60_000,
    isFixture: true,
  };
}

export const DEMO_BILLING_PROFILE: BillingProfile = {
  name: "Fieldwork Coffee",
  email: "billing@labsorg.co.za",
  line1: "14 Roastery Lane",
  city: "Johannesburg",
  postalCode: "2196",
  country: "South Africa",
};

const labPaymentMethod: PaymentMethod = {
  id: "pm_demo_4242",
  workspaceId: "labs",
  brand: "Demo",
  label: "Demo Visa ending 4242",
  last4: "4242",
  expiry: "12/2028",
  kind: "visa",
};

const agencyPaymentMethod: PaymentMethod = {
  id: "pm_agency_4242",
  workspaceId: "agency-studio",
  brand: "Demo",
  label: "Demo Visa ending 4242",
  last4: "4242",
  expiry: "12/2028",
  kind: "visa",
};

export const DECLINING_PAYMENT_METHOD: Omit<PaymentMethod, "id" | "workspaceId"> = {
  brand: "Demo",
  label: "Demo Visa ending 0002",
  last4: "0002",
  expiry: "12/2028",
  kind: "declined",
};

function seedSubscription(
  workspaceId: string,
  product: "growth" | "agency",
  planId: string,
  cadence: "monthly" | "annual" | null,
  overrides: Partial<Subscription> = {},
): Subscription {
  const periodStart = fixtureTime - 15 * DAY;
  const periodEnd = fixtureTime + 15 * DAY;
  return {
    id: `sub_${workspaceId}`,
    workspaceId,
    product,
    planId,
    cadence,
    status: "active",
    cycleStart: periodStart,
    cycleEnd: periodEnd,
    pendingChange: null,
    paymentMethodId: null,
    billingProfile: null,
    trialEndsAt: null,
    version: 1,
    createdAt: fixtureTime - 180 * DAY,
    ...overrides,
  };
}

function seedInvoice(
  id: string,
  number: string,
  workspaceId: string,
  product: "growth" | "agency",
  issuedAt: number,
  amountMinor: number,
  description: string,
  paymentMethodLabel = "Demo Visa ending 4242",
): Invoice {
  return {
    id,
    number,
    workspaceId,
    product,
    issuedAt,
    paidAt: issuedAt,
    status: "paid",
    currency: "ZAR",
    lines: [{ label: description, amountMinor }],
    totalMinor: amountMinor,
    paymentMethodLabel,
    description,
    periodStart: issuedAt,
    periodEnd: issuedAt + 30 * DAY,
    kind: "subscription",
  };
}

export function createInitialSimState(now = fixtureTime): SimState {
  const accounts = [
    fixtureAccount("owner"),
    fixtureAccount("creator"),
    fixtureAccount("member"),
    fixtureAccount("admin"),
    fixtureAccount("billing"),
    fixtureAccount("reviewer"),
    fixtureAccount("invited"),
  ];

  const clients: AgencyClientRecord[] = agencyClients.map((client) => ({
    ...client,
    workspaceId: "agency-studio",
    product: "agency",
    createdAt: now - 120 * DAY,
  }));

  const invitations: Invitation[] = [
    {
      id: "invite_e2e_nomsa",
      product: "growth",
      workspaceId: "e2e",
      email: profiles.invited.email,
      role: "member",
      invitedByUserId: profiles.owner.id,
      invitedByName: profiles.owner.name,
      createdAt: now - DAY,
      expiresAt: now + 7 * DAY,
      status: "pending",
    },
    {
      id: "invite_labs_expired",
      product: "growth",
      workspaceId: "labs",
      email: "expired@example.com",
      role: "member",
      invitedByUserId: profiles.owner.id,
      invitedByName: profiles.owner.name,
      createdAt: now - 10 * DAY,
      expiresAt: now - DAY,
      status: "pending",
    },
    {
      id: "invite_labs_revoked",
      product: "growth",
      workspaceId: "labs",
      email: "revoked@example.com",
      role: "member",
      invitedByUserId: profiles.owner.id,
      invitedByName: profiles.owner.name,
      createdAt: now - 4 * DAY,
      expiresAt: now + 4 * DAY,
      status: "revoked",
    },
    {
      id: "invite_labs_accepted",
      product: "growth",
      workspaceId: "labs",
      email: profiles.member.email,
      role: "member",
      invitedByUserId: profiles.owner.id,
      invitedByName: profiles.owner.name,
      createdAt: now - 6 * DAY,
      expiresAt: now + 2 * DAY,
      status: "accepted",
      acceptedByUserId: profiles.member.id,
      acceptedAt: now - 5 * DAY,
    },
    {
      id: "invite_agency_riley",
      product: "agency",
      workspaceId: "agency-studio",
      email: "riley@example.com",
      role: "member",
      invitedByUserId: profiles.owner.id,
      invitedByName: profiles.owner.name,
      createdAt: now - DAY,
      expiresAt: now + 7 * DAY,
      status: "pending",
    },
  ];

  const subscriptions: Subscription[] = [
    seedSubscription("labs", "growth", "growth", "monthly", {
      paymentMethodId: labPaymentMethod.id,
      billingProfile: DEMO_BILLING_PROFILE,
    }),
    seedSubscription("e2e", "growth", "starter", null),
    seedSubscription("personal-ari", "growth", "starter", null),
    seedSubscription("agency-studio", "agency", "studio", "monthly", {
      paymentMethodId: agencyPaymentMethod.id,
      billingProfile: {
        ...DEMO_BILLING_PROFILE,
        name: "KasiTek Agency",
        email: "billing@kasitek.agency",
      },
    }),
  ];

  const invoices: Invoice[] = [
    seedInvoice("inv_labs_2026_11", "INV-2026-0112", "labs", "growth", now - 30 * DAY, 49900, "Growth monthly"),
    seedInvoice("inv_labs_2026_10", "INV-2026-0104", "labs", "growth", now - 60 * DAY, 49900, "Growth monthly"),
    seedInvoice("inv_labs_2026_09", "INV-2026-0091", "labs", "growth", now - 90 * DAY, 49900, "Growth monthly"),
    seedInvoice("inv_agency_2026_11", "INV-2026-0113", "agency-studio", "agency", now - 30 * DAY, 29900, "Studio monthly"),
  ];

  return {
    version: 2,
    fixtureVersion: SIM_FIXTURE_VERSION,
    accounts,
    workspaces: workspaces.map((workspace) => ({
      ...workspace,
      contactsCount: workspace.contactsCount ?? 0,
      sendsCount: workspace.id === "labs" ? 1231 : 0,
      createdAt: workspace.createdAt ?? now - 180 * DAY,
    })),
    memberships: memberships.map((membership) => ({
      ...membership,
      id: membership.id ?? `mem_${membership.userId}_${membership.workspaceId}${membership.clientId ? `_${membership.clientId}` : ""}`,
      joinedAt: membership.joinedAt ?? now - 120 * DAY,
    })),
    invitations,
    clients,
    subscriptions,
    paymentMethods: [labPaymentMethod, agencyPaymentMethod],
    invoices,
    quotes: [],
    operations: [],
    upgradeRequests: [],
    ownershipTransfers: [],
    challenges: [],
    pendingSignup: null,
    clockOffsetMs: 0,
    injections: {
      declineNextPayment: false,
      delayedNextOperation: false,
      failNextAction: false,
      expireSessionOnNextLoad: false,
    },
    scenario: "baseline",
  };
}

export const DEMO_YEAR_MS = YEAR;
