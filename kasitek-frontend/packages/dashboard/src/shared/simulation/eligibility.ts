import { getPlan, plansFor, type Plan } from "./catalog";
import { permissions, type Membership } from "./identity";
import { usageFor } from "./billing";
import type { Cadence } from "./pricing";
import type {
  Eligibility,
  EligibilityCapability,
  SimState,
  Subscription,
  UsageSummary,
} from "./types";
import type { Workspace } from "./identity";

export type EligibilityRequest = {
  accountId: string;
  workspaceId: string;
  capability: EligibilityCapability;
  /** Additional amount requested; defaults to 1. */
  amount?: number;
};

function nextPlanFor(
  product: "growth" | "agency",
  resource: "seats" | "contacts" | "clients" | "sends",
  required: number,
  currentPlanId: string,
): Plan | undefined {
  return plansFor(product)
    .filter((plan) => plan.id !== currentPlanId)
    .filter((plan) => {
      const limit =
        resource === "seats"
          ? plan.seats
          : resource === "contacts"
            ? plan.contacts
            : resource === "clients"
              ? plan.clients
              : plan.sends;
      return limit !== null && limit >= required;
    })
    .sort((a, b) => a.monthly - b.monthly)[0];
}

function nextCadenceFor(plan: Plan, current: Cadence | null): Cadence | undefined {
  if (plan.monthly === 0 && plan.annual === 0) return undefined;
  return current ?? "monthly";
}

export function subscriptionForWorkspace(
  state: SimState,
  workspaceId: string,
): Subscription | undefined {
  return state.subscriptions.find((subscription) => subscription.workspaceId === workspaceId);
}

export function membershipFor(
  state: SimState,
  accountId: string,
  workspaceId: string,
): Membership | undefined {
  return state.memberships.find(
    (membership) => membership.userId === accountId && membership.workspaceId === workspaceId,
  );
}

export function evaluateEligibility(
  state: SimState,
  request: EligibilityRequest,
  now: number,
): Eligibility {
  const workspace = state.workspaces.find((item) => item.id === request.workspaceId);
  if (!workspace) {
    return { status: "denied", reason: "permission", nextAction: "none" };
  }
  const membership = membershipFor(state, request.accountId, workspace.id);
  if (!membership) {
    return { status: "denied", reason: "permission", nextAction: "none" };
  }
  const rights = permissions(membership);
  const subscription = subscriptionForWorkspace(state, workspace.id);
  const plan = subscription ? getPlan(workspace.product, subscription.planId) : undefined;
  const usage = usageFor(state, workspace.id);
  const amount = request.amount ?? 1;
  const canPay = rights.manageBilling;
  const nextAction: "upgrade" | "request_upgrade" | "manage" = canPay
    ? "upgrade"
    : rights.requestUpgrade
      ? "request_upgrade"
      : "manage";

  // Team permissions and personal conversion are checked before plan limits.
  if (request.capability === "invite_member") {
    if (workspace.kind === "personal" && membership.role === "owner") {
      return { status: "conversion_required", nextAction: "convert" };
    }
    if (!rights.manageTeam) {
      return { status: "denied", reason: "permission", nextAction: "none" };
    }
  }
  if (request.capability === "add_client") {
    if (workspace.product !== "agency" || !rights.manageSettings) {
      return { status: "denied", reason: "permission", nextAction: "none" };
    }
  }
  if (membership.role === "reviewer" && request.capability !== "campaign_send") {
    return { status: "denied", reason: "permission", nextAction: "none" };
  }

  if (subscription?.status === "past_due") {
    return { status: "payment_attention", nextAction: "update_payment" };
  }

  if (!plan || !subscription) {
    return { status: "unavailable", nextAction: "manage" };
  }

  if (request.capability === "gated_report" || request.capability === "automation") {
    const feature = plan.features.some((item) =>
      request.capability === "gated_report"
        ? /reporting|analytics/i.test(item)
        : /agent|automation/i.test(item),
    );
    if (!feature) {
      const next = plansFor(workspace.product).find(
        (candidate) =>
          candidate.id !== plan.id &&
          candidate.features.some((item) =>
            request.capability === "gated_report"
              ? /reporting|analytics/i.test(item)
              : /agent|automation/i.test(item),
          ),
      );
      return {
        status: "unavailable",
        nextPlanId: next?.id,
        nextCadence: next ? nextCadenceFor(next, subscription.cadence) : undefined,
        nextAction: next ? nextAction : "manage",
      };
    }
    return { status: "allowed" };
  }

  const limitFor = (
    resource: "seats" | "contacts" | "clients" | "sends",
  ): { current: number; limit: number } | null => {
    const entry = usage[resource];
    if (entry.limit === null) return null;
    return { current: entry.value, limit: entry.limit };
  };

  const checks: Array<{
    capability: EligibilityCapability;
    resource: "seats" | "contacts" | "clients" | "sends";
  }> = [
    { capability: "invite_member", resource: "seats" },
    { capability: "add_contact", resource: "contacts" },
    { capability: "campaign_send", resource: "sends" },
    { capability: "add_client", resource: "clients" },
  ];
  const match = checks.find((check) => check.capability === request.capability);
  if (match) {
    const limit = limitFor(match.resource);
    if (limit && limit.current + amount > limit.limit) {
      const required = limit.current + amount;
      const next = nextPlanFor(workspace.product, match.resource, required, plan.id);
      return {
        status: "limit_reached",
        resource: match.resource,
        current: limit.current,
        limit: limit.limit,
        required,
        nextPlanId: next?.id,
        nextCadence: next ? nextCadenceFor(next, subscription.cadence) : undefined,
        nextAction: next ? nextAction : "manage",
      };
    }
  }

  return { status: "allowed" };
}

export function usageDisplay(
  workspace: Workspace,
  usage: UsageSummary,
  plan: Plan | undefined,
): Array<{ key: string; label: string; value: string; detail?: string; percent: number | null }> {
  const row = (
    key: string,
    label: string,
    entry: UsageSummary[keyof UsageSummary],
    unavailable = false,
  ) => {
    const limit = entry.limit;
    if (unavailable || limit === null) {
      return {
        key,
        label,
        value: `${entry.value.toLocaleString("en-US")} / Unavailable`,
        percent: null,
      };
    }
    return {
      key,
      label,
      value: `${entry.value.toLocaleString("en-US")} / ${limit.toLocaleString("en-US")}`,
      percent: limit > 0 ? Math.min(100, (entry.value / limit) * 100) : 0,
    };
  };
  const rows = [
    { key: "sends", label: "Messages sent", entry: usage.sends },
    { key: "seats", label: "Team members", entry: usage.seats },
  ];
  if (workspace.product === "growth") {
    rows.push({ key: "contacts", label: "Contacts", entry: usage.contacts });
  } else {
    rows.push({ key: "clients", label: "Clients", entry: usage.clients });
  }
  return rows.map((rowItem) =>
    row(rowItem.key, rowItem.label, rowItem.entry, workspace.product === "agency" && rowItem.key === "sends"),
  );
}
