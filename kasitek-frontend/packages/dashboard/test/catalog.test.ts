import assert from "node:assert/strict";
import test from "node:test";
import { getPlan, plansFor } from "../src/shared/simulation/catalog";

test("growth plans match current pricing and limits in integer cents", () => {
  const plans = plansFor("growth");
  assert.deepEqual(plans.map((plan) => plan.id), ["starter", "growth", "scale"]);
  assert.deepEqual(plans.map((plan) => plan.name), ["Starter", "Growth", "Scale"]);
  assert.deepEqual(plans.map((plan) => plan.description), [
    "For a small team getting started.",
    "For a team running marketing and support together.",
    "For larger teams and client portfolios.",
  ]);
  assert.deepEqual(plans.map((plan) => plan.monthly), [0, 49900, 129900]);
  assert.deepEqual(plans.map((plan) => plan.annual), [0, 499000, 1299000]);
  assert.deepEqual(plans.map((plan) => plan.seats), [2, 5, 15]);
  assert.deepEqual(plans.map((plan) => plan.contacts), [1000, 10000, 50000]);

  for (const plan of plans) {
    assert.equal(plan.product, "growth");
    assert.equal(Number.isSafeInteger(plan.monthly), true);
    assert.equal(Number.isSafeInteger(plan.annual), true);
    assert.equal(plan.clients, null);
    assert.equal(plan.features.some((feature) => /workspace/i.test(feature)), false);
  }
});

test("agency plans stay isolated from growth and define client and seat limits", () => {
  const growth = plansFor("growth");
  const agency = plansFor("agency");
  assert.equal(agency.length > 1, true);
  assert.equal(getPlan("agency", "studio")?.name, "Studio");
  assert.equal(growth.some((plan) => agency.includes(plan)), false);

  for (const plan of agency) {
    assert.equal(plan.product, "agency");
    assert.equal(Number.isSafeInteger(plan.monthly), true);
    assert.equal(Number.isSafeInteger(plan.annual), true);
    assert.equal(plan.seats > 0, true);
    assert.equal(typeof plan.clients, "number");
    assert.equal((plan.clients ?? 0) > 0, true);
    assert.equal(plan.contacts, null);
    assert.equal(getPlan("growth", plan.id), undefined);
  }
  for (const plan of growth) {
    assert.equal(getPlan("agency", plan.id), undefined);
  }
});

test("getPlan returns undefined for unknown products and invalid IDs", () => {
  assert.equal(getPlan("growth", "missing"), undefined);
  assert.equal(getPlan("agency", "missing"), undefined);
  assert.equal(getPlan("growth", "studio"), undefined);
  assert.equal(getPlan("agency", "growth"), undefined);
  assert.equal(getPlan("growth", ""), undefined);
  assert.equal(getPlan("growth", "STARTER"), undefined);
  assert.deepEqual(plansFor("unknown" as "growth"), []);
});

test("catalog fixtures cannot be mutated through lookups", () => {
  const plan = getPlan("growth", "growth")!;
  assert.throws(() => {
    (plan as { monthly: number }).monthly = 1;
  });
  assert.equal(getPlan("growth", "growth")?.monthly, 49900);
  assert.deepEqual(plansFor("growth").map((entry) => entry.id), ["starter", "growth", "scale"]);
});
