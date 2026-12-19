import assert from "node:assert/strict";
import test from "node:test";
import { LAB_SCENARIOS, scenarioState } from "../src/shared/simulation/scenarios";
import { createInitialSimState } from "../src/shared/simulation/fixtures";
import { resolveDueEvents } from "../src/shared/simulation/actions";

const NOW = Date.parse("2026-12-07T10:45:00+02:00");

test("every Lab scenario produces a deterministic fixture state", () => {
  const seen = new Set<string>();
  for (const scenario of LAB_SCENARIOS) {
    assert.equal(seen.has(scenario.id), false);
    seen.add(scenario.id);
    const result = scenarioState(scenario.id, NOW);
    assert.equal(result.state.scenario, scenario.id);
    assert.equal(result.state.version, 2);
    assert.ok(result.state.accounts.length >= 7);
    if (["visitor", "unverified-creator", "failed-verification"].includes(scenario.id)) {
      assert.equal(result.accountId, null);
      if (scenario.id === "visitor") assert.equal(result.navigateTo, "/");
      else assert.match(result.navigateTo ?? "", /\/growth\/verify/);
    } else {
      assert.ok(result.accountId);
      assert.ok(result.state.accounts.some((account) => account.id === result.accountId));
    }
  }
});

test("scenario presets provide the documented identity, workspace and subscription states", () => {
  const blank = scenarioState("blank-account", NOW);
  assert.equal(
    blank.state.workspaces.some(
      (workspace) =>
        blank.state.memberships.some(
          (membership) => membership.userId === blank.accountId && membership.workspaceId === workspace.id,
        ) && workspace.kind === "personal",
    ),
    false,
  );

  const full = scenarioState("growth-full-seats", NOW);
  assert.equal(
    full.state.memberships.filter(
      (membership) => membership.workspaceId === "labs" && membership.role !== "reviewer",
    ).length,
    5,
  );

  const annual = scenarioState("annual-renewal", NOW);
  const annualSub = annual.state.subscriptions.find((item) => item.workspaceId === "labs")!;
  assert.equal(annualSub.cadence, "annual");
  assert.equal(annualSub.planId, "growth");

  const pending = scenarioState("pending-downgrade", NOW);
  assert.equal(
    pending.state.subscriptions.find((item) => item.workspaceId === "labs")?.pendingChange?.kind,
    "downgrade",
  );

  const missed = scenarioState("missed-payment", NOW);
  assert.equal(
    missed.state.subscriptions.find((item) => item.workspaceId === "labs")?.status,
    "past_due",
  );

  const capacity = scenarioState("agency-client-capacity", NOW);
  assert.equal(
    capacity.state.clients.filter((client) => client.workspaceId === "agency-studio").length,
    10,
  );

  const trial = scenarioState("trial-ending", NOW);
  const agencySub = trial.state.subscriptions.find((item) => item.workspaceId === "agency-studio")!;
  assert.equal(agencySub.status, "trialing");
  assert.equal(agencySub.trialEndsAt, NOW + 86_400_000);
  assert.equal(agencySub.cycleEnd, agencySub.trialEndsAt);
  const afterTrial = resolveDueEvents(
    { ...trial.state, clockOffsetMs: 2 * 86_400_000 },
    NOW + 2 * 86_400_000,
  );
  assert.equal(
    afterTrial.subscriptions.find((item) => item.workspaceId === "agency-studio")?.status,
    "active",
  );
  assert.equal(afterTrial.invoices.length, trial.state.invoices.length + 1);
});

test("scenario fixtures do not mutate module-level seed state", () => {
  const before = createInitialSimState(NOW);
  scenarioState("agency-client-capacity", NOW);
  scenarioState("pending-downgrade", NOW);
  const after = createInitialSimState(NOW);
  assert.equal(after.clients.length, before.clients.length);
  assert.equal(after.memberships.length, before.memberships.length);
});
