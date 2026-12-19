import { getPlan, plansFor, type Plan } from "./catalog";
import { planPriceMinor, type Cadence } from "./pricing";
import type {
  Invoice,
  PendingChange,
  Quote,
  QuoteKind,
  QuoteLine,
  SimState,
  Subscription,
  UsageSummary,
} from "./types";
import type { Workspace } from "./identity";

const DAY = 86_400_000;
const CATALOG_VERSION = "plans-v1";
export const QUOTE_TTL_MS = 15 * 60_000;

export function currentTime(state: SimState): number {
  return Date.parse("2026-12-07T10:45:00+02:00") + state.clockOffsetMs;
}

export function addMonths(timestamp: number, months: number): number {
  const date = new Date(timestamp);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0),
  ).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.getTime();
}

export function periodEndFor(start: number, cadence: Cadence): number {
  return cadence === "annual" ? addMonths(start, 12) : addMonths(start, 1);
}

export function roundMinor(value: number): number {
  return Math.round(value);
}

// Remaining fraction of the active period, clamped to [0, 1].
export function remainingFraction(now: number, start: number, end: number): number {
  if (end <= start) return 0;
  return Math.max(0, Math.min(1, (end - now) / (end - start)));
}

export function prorationMinor(priceMinor: number, now: number, start: number, end: number): number {
  return roundMinor(priceMinor * remainingFraction(now, start, end));
}

export function usageFor(state: SimState, workspaceId: string): UsageSummary {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  const subscription = state.subscriptions.find((item) => item.workspaceId === workspaceId);
  const plan = workspace && subscription ? getPlan(workspace.product, subscription.planId) : undefined;
  const seats = state.memberships.filter(
    (membership) => membership.workspaceId === workspaceId && membership.role !== "reviewer",
  ).length;
  const activeClients = state.clients.filter((client) => client.workspaceId === workspaceId).length;
  return {
    seats: { value: seats, limit: plan?.seats ?? null, unit: "members" },
    contacts: {
      value: workspace?.contactsCount ?? 0,
      limit: plan?.contacts ?? null,
      unit: "contacts",
    },
    clients: {
      value: activeClients,
      limit: plan?.clients ?? null,
      unit: "clients",
    },
    sends: {
      value: workspace?.sendsCount ?? 0,
      limit: plan?.sends ?? null,
      unit: "messages",
    },
  };
}

export function activePlanFor(
  state: SimState,
  workspace: Workspace,
): { subscription: Subscription | undefined; plan: Plan | undefined } {
  const subscription = state.subscriptions.find((item) => item.workspaceId === workspace.id);
  const plan = subscription ? getPlan(workspace.product, subscription.planId) : undefined;
  return { subscription, plan };
}

export type QuoteDraft = {
  kind: QuoteKind;
  immediate: boolean;
  dueNowMinor: number;
  creditMinor: number;
  chargeMinor: number;
  nextChargeMinor: number;
  nextChargeAt: number | null;
  effectiveAt: number;
  lines: QuoteLine[];
  prorationNote?: string;
};

export function computeQuoteDraft({
  fromPlan,
  toPlan,
  fromCadence,
  toCadence,
  subscription,
  now,
}: {
  fromPlan: Plan;
  toPlan: Plan;
  fromCadence: Cadence | null;
  toCadence: Cadence | null;
  subscription: Pick<Subscription, "cycleStart" | "cycleEnd" | "status">;
  now: number;
}): QuoteDraft {
  const fromCadenceEff: Cadence = fromCadence ?? "monthly";
  const toCadenceEff: Cadence = toCadence ?? "monthly";
  const currentTermPrice =
    fromPlan.monthly > 0 && subscription.status !== "trialing"
      ? planPriceMinor(fromPlan, fromCadenceEff)
      : 0;
  const targetTermPrice = toPlan.monthly > 0 ? planPriceMinor(toPlan, toCadenceEff) : 0;
  const fraction = remainingFraction(now, subscription.cycleStart, subscription.cycleEnd);

  if (
    fromPlan.id === toPlan.id &&
    (fromCadence === toCadence || (fromPlan.monthly === 0 && toPlan.monthly === 0))
  ) {
    throw new Error("The selected plan is already active.");
  }

  // Moving to the free tier or from annual to a shorter term schedules at period end.
  const targetFree = toPlan.monthly === 0 && toPlan.annual === 0;
  const cadenceDowngrade = fromCadenceEff === "annual" && toCadenceEff === "monthly";
  const lowerTier = toPlan.monthly < fromPlan.monthly;
  if (currentTermPrice > 0 && (targetFree || cadenceDowngrade || lowerTier)) {
    return {
      kind: targetFree || lowerTier ? "downgrade" : "cadence_change",
      immediate: false,
      dueNowMinor: 0,
      creditMinor: 0,
      chargeMinor: 0,
      nextChargeMinor: targetFree ? 0 : targetTermPrice,
      nextChargeAt: targetFree ? null : subscription.cycleEnd,
      effectiveAt: subscription.cycleEnd,
      lines: [
        {
          label: `Switch to ${toPlan.name}${targetFree ? "" : ` · ${toCadenceEff}`}`,
          amountMinor: 0,
        },
        { label: `Starts at the end of the current period`, amountMinor: 0 },
      ],
      prorationNote: "Scheduled for the end of the current billing period.",
    };
  }

  // Free to paid starts a full new term immediately after confirmation.
  if (currentTermPrice === 0) {
    const end = periodEndFor(now, toCadenceEff);
    return {
      kind: "new",
      immediate: true,
      dueNowMinor: targetTermPrice,
      creditMinor: 0,
      chargeMinor: targetTermPrice,
      nextChargeMinor: targetTermPrice,
      nextChargeAt: end,
      effectiveAt: now,
      lines: [{ label: `${toPlan.name} · ${toCadenceEff}`, amountMinor: targetTermPrice }],
      prorationNote: "Full first charge today; next charge at the end of the new term.",
    };
  }

  // Monthly to annual starts a new annual term immediately with unused monthly credit.
  if (fromCadenceEff === "monthly" && toCadenceEff === "annual") {
    const credit = prorationMinor(currentTermPrice, now, subscription.cycleStart, subscription.cycleEnd);
    const charge = targetTermPrice;
    const due = Math.max(0, charge - credit);
    const end = periodEndFor(now, "annual");
    return {
      kind: "cadence_change",
      immediate: true,
      dueNowMinor: due,
      creditMinor: credit,
      chargeMinor: charge,
      nextChargeMinor: charge,
      nextChargeAt: end,
      effectiveAt: now,
      lines: [
        { label: `${toPlan.name} · annual`, amountMinor: charge },
        { label: `Unused time on ${fromPlan.name}`, amountMinor: -credit },
      ],
      prorationNote: "Annual term starts today; unused monthly time becomes credit.",
    };
  }

  // Higher tier or same-tier annual renewal keeps the cycle anchor and prorates the remainder.
  const credit = prorationMinor(currentTermPrice, now, subscription.cycleStart, subscription.cycleEnd);
  const charge = prorationMinor(targetTermPrice, now, subscription.cycleStart, subscription.cycleEnd);
  const due = Math.max(0, charge - credit);
  const kind: QuoteKind = fromPlan.monthly === toPlan.monthly ? "cadence_change" : "upgrade";
  return {
    kind,
    immediate: true,
    dueNowMinor: due,
    creditMinor: credit,
    chargeMinor: charge,
    nextChargeMinor: targetTermPrice,
    nextChargeAt: subscription.cycleEnd,
    effectiveAt: now,
    lines: [
      { label: `Remaining time on ${toPlan.name}`, amountMinor: charge },
      { label: `Unused time on ${fromPlan.name}`, amountMinor: -credit },
    ],
    prorationNote: "Immediate change retains the current billing cycle anchor.",
  };
}

export function createQuote(
  state: SimState,
  workspace: Workspace,
  actorUserId: string,
  targetPlanId: string,
  targetCadence: Cadence | null,
  now: number,
): Quote | null {
  const subscription = state.subscriptions.find((item) => item.workspaceId === workspace.id);
  if (!subscription) return null;
  const fromPlan = getPlan(workspace.product, subscription.planId);
  if (!fromPlan) return null;
  const toPlan = getPlan(workspace.product, targetPlanId);
  if (!toPlan) return null;
  const toCadence = toPlan.monthly > 0 ? (targetCadence ?? "monthly") : null;
  if (
    fromPlan.id === toPlan.id &&
    (subscription.cadence === toCadence || (fromPlan.monthly === 0 && toPlan.monthly === 0))
  ) {
    return null;
  }
  const draft = computeQuoteDraft({
    fromPlan,
    toPlan,
    fromCadence: subscription.cadence,
    toCadence,
    subscription,
    now,
  });
  return {
    id: `quote_${Math.random().toString(36).slice(2, 10)}`,
    workspaceId: workspace.id,
    product: workspace.product,
    actorUserId,
    subscriptionVersion: subscription.version,
    catalogVersion: CATALOG_VERSION,
    fromPlanId: fromPlan.id,
    fromCadence: subscription.cadence,
    toPlanId: toPlan.id,
    toCadence,
    ...draft,
    createdAt: now,
    expiresAt: now + QUOTE_TTL_MS,
    status: "open",
    paymentMethodId: subscription.paymentMethodId,
    billingProfile: subscription.billingProfile,
  };
}

export function createCancelQuote(
  state: SimState,
  workspace: Workspace,
  actorUserId: string,
  now: number,
): Quote | null {
  const subscription = state.subscriptions.find((item) => item.workspaceId === workspace.id);
  if (!subscription) return null;
  const plan = getPlan(workspace.product, subscription.planId);
  if (!plan || plan.monthly === 0) return null;
  return {
    id: `quote_cancel_${Math.random().toString(36).slice(2, 10)}`,
    workspaceId: workspace.id,
    product: workspace.product,
    actorUserId,
    subscriptionVersion: subscription.version,
    catalogVersion: CATALOG_VERSION,
    fromPlanId: plan.id,
    fromCadence: subscription.cadence,
    toPlanId: plan.id,
    toCadence: subscription.cadence,
    kind: "cancel",
    immediate: false,
    dueNowMinor: 0,
    creditMinor: 0,
    chargeMinor: 0,
    nextChargeMinor: 0,
    nextChargeAt: null,
    effectiveAt: subscription.cycleEnd,
    lines: [{ label: "Cancel renewal at period end", amountMinor: 0 }],
    createdAt: now,
    expiresAt: now + QUOTE_TTL_MS,
    status: "open",
    paymentMethodId: subscription.paymentMethodId,
    billingProfile: subscription.billingProfile,
    prorationNote: "Paid access remains available through the end of the current period.",
  };
}

export type CapacityIssue = {
  resource: "seats" | "contacts" | "clients" | "sends";
  current: number;
  limit: number;
  label: string;
};

export function capacityIssuesForTarget(
  state: SimState,
  workspaceId: string,
  targetPlanId: string,
): CapacityIssue[] {
  const workspace = state.workspaces.find((item) => item.id === workspaceId);
  if (!workspace) return [];
  const plan = getPlan(workspace.product, targetPlanId);
  if (!plan) return [];
  const usage = usageFor(state, workspaceId);
  const issues: CapacityIssue[] = [];
  if (usage.seats.value > plan.seats) {
    issues.push({
      resource: "seats",
      current: usage.seats.value,
      limit: plan.seats,
      label: "Team members",
    });
  }
  if (plan.contacts !== null && usage.contacts.value > plan.contacts) {
    issues.push({
      resource: "contacts",
      current: usage.contacts.value,
      limit: plan.contacts,
      label: "Contacts",
    });
  }
  if (plan.clients !== null && usage.clients.value > plan.clients) {
    issues.push({
      resource: "clients",
      current: usage.clients.value,
      limit: plan.clients,
      label: "Clients",
    });
  }
  return issues;
}

export function nextChargeAt(subscription: Subscription, now: number): number {
  return now;
}

export function invoiceNumber(state: SimState, now: number): string {
  const year = new Date(now).getUTCFullYear();
  let maxSequence = 0;
  for (const invoice of state.invoices) {
    const match = invoice.number.match(/(\d+)$/);
    if (!match) continue;
    const sequence = Number(match[1]);
    if (Number.isFinite(sequence) && sequence > maxSequence) maxSequence = sequence;
  }
  const next = maxSequence > 0 ? maxSequence + 1 : state.invoices.length + 1;
  return `INV-${year}-${String(next).padStart(4, "0")}`;
}

export function makeInvoice({
  state,
  workspaceId,
  product,
  now,
  lines,
  description,
  kind,
  paymentMethodLabel,
  periodStart,
  periodEnd,
}: {
  state: SimState;
  workspaceId: string;
  product: "growth" | "agency";
  now: number;
  lines: QuoteLine[];
  description: string;
  kind: Invoice["kind"];
  paymentMethodLabel: string;
  periodStart: number | null;
  periodEnd: number | null;
}): Invoice {
  const totalMinor = lines.reduce((sum, line) => sum + line.amountMinor, 0);
  const id = `inv_${Math.random().toString(36).slice(2, 10)}`;
  return {
    id,
    number: invoiceNumber(state, now),
    workspaceId,
    product,
    issuedAt: now,
    paidAt: now,
    status: "paid",
    currency: "ZAR",
    lines,
    totalMinor,
    paymentMethodLabel,
    description,
    periodStart,
    periodEnd,
    kind,
  };
}

export function applyPendingChangeAt(
  subscription: Subscription,
  now: number,
): { subscription: Subscription; applied: boolean; blocked?: string } {
  const pending = subscription.pendingChange;
  if (!pending || pending.effectiveAt > now) {
    return { subscription, applied: false };
  }
  if (pending.kind === "cancel") {
    return {
      applied: true,
      subscription: {
        ...subscription,
        planId: "starter",
        cadence: null,
        status: "canceled",
        cycleStart: pending.effectiveAt,
        cycleEnd: pending.effectiveAt,
        pendingChange: null,
        canceledAt: pending.effectiveAt,
        version: subscription.version + 1,
      },
    };
  }
  const plan = getPlan(subscription.product, pending.planId ?? "");
  if (!plan) {
    return { subscription: { ...subscription, pendingChange: null }, applied: true };
  }
  const cadence = plan.monthly > 0 ? (pending.cadence ?? "monthly") : null;
  return {
    applied: true,
    subscription: {
      ...subscription,
      planId: plan.id,
      cadence,
      status: "active",
      cycleStart: pending.effectiveAt,
      cycleEnd: cadence ? periodEndFor(pending.effectiveAt, cadence) : pending.effectiveAt,
      pendingChange: null,
      version: subscription.version + 1,
    },
  };
}

export function planForSubscription(state: SimState, subscription: Subscription): Plan | undefined {
  return getPlan(subscription.product, subscription.planId);
}

export function planOrder(product: "growth" | "agency"): readonly Plan[] {
  return plansFor(product);
}

export const BILLING_DAY_MS = DAY;
