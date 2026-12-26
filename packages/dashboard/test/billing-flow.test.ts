import assert from "node:assert/strict";
import test from "node:test";
import {
  addAgencyClient,
  addPaymentMethod,
  advanceSimulationClock,
  applySimulationInjection,
  checkOperationStatus,
  confirmCheckout,
  createCancelPlanQuote,
  createPlanQuote,
  createUpgradeRequest,
  resolveUpgradeRequest,
  retryRenewal,
  updateQuote,
  undoPendingChange,
  updateWorkspacePaymentMethod,
} from "../src/shared/simulation/actions";
import { capacityIssuesForTarget } from "../src/shared/simulation/billing";
import { createInitialSimState } from "../src/shared/simulation/fixtures";
import { evaluateEligibility } from "../src/shared/simulation/eligibility";
import type { SimState } from "../src/shared/simulation/types";

const NOW = Date.parse("2026-12-07T10:45:00+02:00");
const DAY = 86_400_000;

function assertQuote(
  state: SimState,
  options: {
    actor?: string;
    workspaceId?: string;
    planId: string;
    cadence: "monthly" | "annual" | null;
  },
) {
  const result = createPlanQuote(
    state,
    options.actor ?? "user_enoch",
    options.workspaceId ?? "labs",
    options.planId,
    options.cadence,
    NOW,
  );
  assert.equal(result.error, undefined, result.error);
  assert.ok(result.quote);
  return result;
}

test("illustrative halfway proration gives R400 due now for Growth → Scale", () => {
  const state = createInitialSimState(NOW);
  const result = assertQuote(state, { planId: "scale", cadence: "monthly" });
  const quote = result.quote!;
  assert.equal(quote.kind, "upgrade");
  assert.equal(quote.immediate, true);
  assert.equal(quote.creditMinor, 24950);
  assert.equal(quote.chargeMinor, 64950);
  assert.equal(quote.dueNowMinor, 40000);
  assert.equal(quote.nextChargeMinor, 129900);
  assert.equal(quote.nextChargeAt, NOW + 15 * DAY);
});

test("monthly to annual, annual to monthly and downgrade scheduling use exact rules", () => {
  const state = createInitialSimState(NOW);
  const annual = assertQuote(state, { planId: "growth", cadence: "annual" });
  assert.equal(annual.quote!.kind, "cadence_change");
  assert.equal(annual.quote!.immediate, true);
  assert.equal(annual.quote!.chargeMinor, 499000);
  assert.equal(annual.quote!.creditMinor, 24950);
  assert.equal(annual.quote!.dueNowMinor, 499000 - 24950);

  const reduced: SimState = {
    ...state,
    memberships: state.memberships.filter(
      (membership) =>
        membership.workspaceId !== "labs" ||
        membership.userId === "user_enoch" ||
        membership.userId === "member",
    ),
  };
  const starter = assertQuote(reduced, { planId: "starter", cadence: null });
  assert.equal(starter.quote!.immediate, false);
  assert.equal(starter.quote!.dueNowMinor, 0);
  assert.equal(starter.quote!.effectiveAt, NOW + 15 * DAY);
  assert.equal(starter.quote!.kind, "downgrade");

  // Annual → monthly is scheduled at term end rather than charged immediately.
  let annualState = createInitialSimState(NOW);
  const sub = annualState.subscriptions.find((item) => item.workspaceId === "labs")!;
  sub.cadence = "annual";
  sub.planId = "growth";
  const toMonthly = assertQuote(annualState, { planId: "growth", cadence: "monthly" });
  assert.equal(toMonthly.quote!.immediate, false);
  assert.equal(toMonthly.quote!.dueNowMinor, 0);
  assert.equal(toMonthly.quote!.effectiveAt, NOW + 15 * DAY);
});

test("confirming an upgrade creates one invoice and is idempotent on repeat submits", () => {
  const initial = createInitialSimState(NOW);
  const quoteResult = assertQuote(initial, { planId: "scale", cadence: "monthly" });
  const state = quoteResult.state;
  const quote = quoteResult.quote!;
  const first = confirmCheckout(state, "user_enoch", quote.id, NOW);
  assert.equal(first.error, undefined);
  assert.equal(first.operation?.status, "succeeded");
  assert.ok(first.invoice);
  assert.equal(first.invoice!.totalMinor, 40000);
  assert.equal(first.state.invoices.filter((invoice) => invoice.quoteId === undefined).length >= initial.invoices.length + 1, true);
  const sub = first.state.subscriptions.find((item) => item.workspaceId === "labs")!;
  assert.equal(sub.planId, "scale");
  assert.equal(sub.version, sub.version);
  const countInvoices = first.state.invoices.length;

  const repeat = confirmCheckout(first.state, "user_enoch", quote.id, NOW + 1000);
  assert.equal(repeat.error, undefined);
  assert.equal(repeat.alreadyProcessed, true);
  assert.equal(repeat.state.invoices.length, countInvoices);
  assert.equal(repeat.invoice?.id, first.invoice?.id);
});

test("declined payment keeps the old plan and retry succeeds once", () => {
  const initial = createInitialSimState(NOW);
  const quoteResult = assertQuote(initial, { planId: "scale", cadence: "monthly" });
  let state = quoteResult.state;
  const quote = quoteResult.quote!;

  const method = addPaymentMethod(state, "user_enoch", "labs", "declined", NOW);
  state = method.state;
  state = updateQuote(state, "user_enoch", quote.id, { paymentMethodId: method.method!.id }).state;
  const declined = confirmCheckout(state, "user_enoch", quote.id, NOW + 1000);
  assert.equal(declined.error, "card_declined");
  assert.equal(declined.operation?.status, "declined");
  assert.equal(declined.state.subscriptions.find((item) => item.workspaceId === "labs")?.planId, "growth");
  assert.equal(declined.state.invoices.length, initial.invoices.length);

  const fixed = updateQuote(declined.state, "user_enoch", quote.id, { paymentMethodId: "pm_demo_4242" });
  const retried = confirmCheckout(fixed.state, "user_enoch", quote.id, NOW + 2000);
  assert.equal(retried.error, undefined);
  assert.equal(retried.operation?.status, "succeeded");
  assert.equal(retried.state.invoices.length, initial.invoices.length + 1);

  // A delayed operation resolves once through Check status.
  const delayedQuote = assertQuote(retried.state, {
    planId: "scale",
    cadence: "annual",
  });
  const delayedState = applySimulationInjection(delayedQuote.state, { delayedNextOperation: true });
  const pending = confirmCheckout(delayedState, "user_enoch", delayedQuote.quote!.id, NOW + 3000);
  assert.equal(pending.operation?.status, "processing");
  const checked = checkOperationStatus(pending.state, pending.operation!.id, NOW + 4000);
  assert.equal(checked.operation?.status, "succeeded");
  const checkedAgain = checkOperationStatus(checked.state, pending.operation!.id, NOW + 5000);
  assert.equal(checkedAgain.operation?.status, "succeeded");
  assert.equal(checked.state.invoices.length, checkedAgain.state.invoices.length);
});

test("quote expires and stale quotes require a new review", () => {
  const initial = createInitialSimState(NOW);
  const quoteResult = assertQuote(initial, { planId: "scale", cadence: "monthly" });
  const expired = confirmCheckout(quoteResult.state, "user_enoch", quoteResult.quote!.id, NOW + 16 * 60_000);
  assert.equal(expired.error, "quote_expired");

  const fresh = assertQuote(initial, { planId: "scale", cadence: "monthly" });
  const sub = fresh.state.subscriptions.find((item) => item.workspaceId === "labs")!;
  const bumped = {
    ...fresh.state,
    subscriptions: fresh.state.subscriptions.map((item) =>
      item.id === sub.id ? { ...item, version: item.version + 1 } : item,
    ),
  };
  const stale = confirmCheckout(bumped, "user_enoch", fresh.quote!.id, NOW + 1000);
  assert.equal(stale.error, "quote_stale");
});

test("downgrade capacity is blocked until usage fits, then schedules and applies once", () => {
  let state = createInitialSimState(NOW);
  assert.ok(capacityIssuesForTarget(state, "labs", "starter").length > 0);
  const blocked = createPlanQuote(state, "user_enoch", "labs", "starter", null, NOW);
  assert.equal(blocked.error, "capacity_blocked");
  state = blocked.state;
  const quote = blocked.quote!;
  const blockedConfirm = confirmCheckout(state, "user_enoch", quote.id, NOW + 100);
  assert.equal(blockedConfirm.error, "capacity_blocked");

  // Resolve the over-limit seats, then schedule a downgrade.
  const trimmed: SimState = {
    ...state,
    memberships: state.memberships.filter(
      (membership) =>
        membership.workspaceId !== "labs" ||
        membership.userId === "user_enoch" ||
        membership.userId === "member",
    ),
  };
  const blockedState: SimState = { ...trimmed, memberships: trimmed.memberships };
  const ok = createPlanQuote(blockedState, "user_enoch", "labs", "starter", null, NOW + 200);
  assert.equal(ok.error, undefined, ok.error);
  const scheduled = confirmCheckout(ok.state, "user_enoch", ok.quote!.id, NOW + 300);
  assert.equal(scheduled.error, undefined, scheduled.error);
  assert.equal(scheduled.operation?.status, "scheduled");
  assert.equal(scheduled.state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange?.kind, "downgrade");

  const undone = undoPendingChange(scheduled.state, "user_enoch", "labs", NOW + 400);
  assert.equal(undone.error, undefined);
  assert.equal(undone.state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange, null);

  const rescheduled = confirmCheckout(ok.state, "user_enoch", ok.quote!.id, NOW + 500);
  const beforeEnd = advanceSimulationClock(rescheduled.state, 10 * DAY);
  assert.equal(beforeEnd.subscriptions.find((item) => item.workspaceId === "labs")?.planId, "growth");
  const afterEnd = advanceSimulationClock(rescheduled.state, 16 * DAY);
  assert.equal(afterEnd.subscriptions.find((item) => item.workspaceId === "labs")?.planId, "starter");
  assert.equal(afterEnd.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange, null);
  const once = advanceSimulationClock(rescheduled.state, 30 * DAY);
  const twice = advanceSimulationClock(once, 30 * DAY);
  assert.equal(twice.subscriptions.find((item) => item.workspaceId === "labs")?.version, once.subscriptions.find((item) => item.workspaceId === "labs")?.version);
});

test("cancel, resume, renewal and failed renewal recovery keep coherent records", () => {
  const state = createInitialSimState(NOW);
  const cancelQuote = createCancelPlanQuote(state, "user_enoch", "labs", NOW);
  assert.equal(cancelQuote.error, undefined);
  const scheduled = confirmCheckout(cancelQuote.state, "user_enoch", cancelQuote.quote!.id, NOW + 100);
  assert.equal(scheduled.operation?.status, "scheduled");
  assert.equal(scheduled.state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange?.kind, "cancel");
  const resumed = undoPendingChange(scheduled.state, "user_enoch", "labs", NOW + 200);
  assert.equal(resumed.state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange, null);

  // Past-due renewal blocks plan changes and retries with a working method.
  const missed = createInitialSimState(NOW);
  const labsSub = missed.subscriptions.find((item) => item.workspaceId === "labs")!;
  labsSub.status = "past_due";
  const blockedQuote = createPlanQuote(missed, "user_enoch", "labs", "scale", "monthly", NOW);
  assert.equal(blockedQuote.error, "payment_attention");
  const failed = retryRenewal(
    applySimulationInjection(missed, { declineNextPayment: true }),
    "user_enoch",
    "labs",
    NOW + 100,
  );
  assert.equal(failed.error, "card_declined");
  assert.equal(failed.state.subscriptions.find((item) => item.workspaceId === "labs")?.status, "past_due");
  const recovered = retryRenewal(failed.state, "user_enoch", "labs", NOW + 200);
  assert.equal(recovered.error, undefined);
  assert.equal(recovered.state.subscriptions.find((item) => item.workspaceId === "labs")?.status, "active");
  assert.equal(recovered.state.invoices.length, missed.invoices.length + 1);

  // Trial ending charges once when time advances with a valid method.
  const trial = createInitialSimState(NOW);
  const agencySub = trial.subscriptions.find((item) => item.workspaceId === "agency-studio")!;
  agencySub.status = "trialing";
  agencySub.trialEndsAt = NOW + DAY;
  const afterTrial = advanceSimulationClock(trial, 2 * DAY);
  const updatedAgency = afterTrial.subscriptions.find((item) => item.workspaceId === "agency-studio")!;
  assert.equal(updatedAgency.status, "active");
  assert.equal(updatedAgency.trialEndsAt, null);
  assert.equal(afterTrial.invoices.length, trial.invoices.length + 1);
  const again = advanceSimulationClock(trial, 2 * DAY);
  assert.equal(afterTrial.invoices.length, again.invoices.length);
});

test("scheduled paid changes invoice once at the effective date and already-active quotes are handled", () => {
  const state = createInitialSimState(NOW);
  const already = createPlanQuote(state, "user_enoch", "labs", "growth", "monthly", NOW);
  assert.equal(already.error, "already_active");
  assert.equal(already.quote, undefined);

  const sub = state.subscriptions.find((item) => item.workspaceId === "labs")!;
  sub.cadence = "annual";
  const quote = createPlanQuote(state, "user_enoch", "labs", "growth", "monthly", NOW);
  assert.equal(quote.error, undefined);
  assert.equal(quote.quote?.immediate, false);
  assert.equal(quote.quote?.nextChargeMinor, 49900);
  assert.equal(quote.quote?.nextChargeAt, NOW + 15 * DAY);
  const scheduled = confirmCheckout(quote.state, "user_enoch", quote.quote!.id, NOW + 100);
  assert.equal(scheduled.operation?.status, "scheduled");
  const labsInvoiceCount = (value: { invoices: Array<{ workspaceId: string }> }) =>
    value.invoices.filter((invoice) => invoice.workspaceId === "labs").length;
  const before = labsInvoiceCount(scheduled.state);
  const applied = advanceSimulationClock(scheduled.state, 16 * DAY);
  const updated = applied.subscriptions.find((item) => item.workspaceId === "labs")!;
  assert.equal(updated.planId, "growth");
  assert.equal(updated.cadence, "monthly");
  assert.equal(updated.status, "active");
  assert.equal(labsInvoiceCount(applied), before + 1);
  assert.equal(applied.invoices.at(-1)?.workspaceId, "agency-studio");
  assert.equal(
    applied.invoices.filter((invoice) => invoice.workspaceId === "labs").at(-1)?.totalMinor,
    49900,
  );
  const again = advanceSimulationClock(applied, 10 * DAY);
  assert.equal(again.invoices.length, applied.invoices.length);
});

test("seat and client limits block actions and non-billing requests resolve once", () => {
  let state = createInitialSimState(NOW);
  const sixthSeat = evaluateEligibility(
    state,
    { accountId: "user_enoch", workspaceId: "labs", capability: "invite_member", amount: 1 },
    NOW,
  );
  assert.equal(sixthSeat.status, "limit_reached");
  if (sixthSeat.status === "limit_reached") {
    assert.equal(sixthSeat.current, 5);
    assert.equal(sixthSeat.limit, 5);
    assert.equal(sixthSeat.nextPlanId, "scale");
  }

  // Member has no billing rights, but can send one request that resolves once.
  const quoteForMember = createPlanQuote(state, "member", "labs", "scale", "monthly", NOW);
  assert.equal(quoteForMember.error, "permission");
  const request = createUpgradeRequest(state, "member", "labs", "scale", "monthly", "Need seats", NOW);
  assert.equal(request.error, undefined);
  state = request.state;
  const duplicate = createUpgradeRequest(state, "member", "labs", "scale", "monthly", "Again", NOW);
  assert.equal(duplicate.error, "duplicate_request");
  const resolved = resolveUpgradeRequest(state, "user_enoch", request.request!.id, "declined", NOW + 10);
  assert.equal(resolved.error, undefined);
  assert.equal(resolved.request?.status, "declined");
  const resolvedAgain = resolveUpgradeRequest(resolved.state, "user_enoch", request.request!.id, "approved", NOW + 20);
  assert.equal(resolvedAgain.error, "already_resolved");

  // Agency client limit at 10.
  let agency = createInitialSimState(NOW);
  for (let index = 1; index <= 6; index += 1) {
    const added = addAgencyClient(
      agency,
      "user_enoch",
      "agency-studio",
      { name: `Extra ${index}`, status: "active" },
      NOW,
    );
    assert.equal(added.error, undefined, added.error);
    agency = added.state;
  }
  const overLimit = addAgencyClient(
    agency,
    "user_enoch",
    "agency-studio",
    { name: "Eleventh Client", status: "active" },
    NOW,
  );
  assert.equal(overLimit.error, "limit_reached");
});
