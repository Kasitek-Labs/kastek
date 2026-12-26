import { getPlan } from "./catalog";
import { permissions, resolveMembership, type Session, type Workspace } from "./identity";

export const fixtureTime = Date.parse("2026-12-07T10:45:00+02:00");

export function simulationClock(start = fixtureTime) {
  let now = start;
  return {
    now: () => now,
    advance(milliseconds: number) {
      if (!Number.isSafeInteger(milliseconds) || milliseconds < 0 ||
          !Number.isFinite(new Date(now + milliseconds).getTime())) {
        throw new RangeError("Invalid simulation interval");
      }
      now += milliseconds;
    },
    reset() { now = start; },
  };
}

// Dates are derived from a fixed anchor so a clock jump cannot drift the renewal day.
export function subscriptionFor(session: Session, workspace: Workspace, now: number) {
  const grant = resolveMembership(session, workspace);
  if (!grant) return;
  const planId = workspace.product === "agency" ? "studio"
    : workspace.id === "labs" ? "growth" : "starter";
  const plan = getPlan(workspace.product, planId);
  if (!plan) throw new Error("Missing simulation plan " + planId);
  const renewal = new Date(fixtureTime);
  const dates: number[] = [];
  if (plan.monthly) {
    const today = new Date(now);
    renewal.setUTCFullYear(today.getUTCFullYear(), today.getUTCMonth(), 7);
    if (renewal.getTime() <= now) renewal.setUTCMonth(renewal.getUTCMonth() + 1);
    const invoice = new Date(renewal);
    for (let i = 0; i < 3; i++) {
      invoice.setUTCMonth(invoice.getUTCMonth() - 1);
      dates.push(invoice.getTime());
    }
  }
  return {
    payerId: workspace.id,
    plan,
    cadence: plan.monthly ? "monthly" : null,
    renewsAt: plan.monthly ? renewal.getTime() : null,
    permissions: permissions(grant),
    invoices: permissions(grant).manageBilling ? dates.map(date => ({
      date, amountMinor: plan.monthly,
    })) : [],
  };
}
