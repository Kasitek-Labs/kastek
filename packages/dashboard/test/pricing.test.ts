import assert from "node:assert/strict";
import test from "node:test";
import { getPlan, plansFor } from "../src/shared/simulation/catalog";
import {
  annualSavingMinor,
  equivalentMonthlyMinor,
  formatZar,
  hasBillingCadence,
  planPriceMinor,
  signupHref,
} from "../src/shared/simulation/pricing";

test("public pricing formats whole rand and exact annual equivalents", () => {
  const growth = getPlan("growth", "growth")!;
  const scale = getPlan("growth", "scale")!;

  assert.equal(formatZar(0), "R0");
  assert.equal(formatZar(49900), "R499");
  assert.equal(formatZar(equivalentMonthlyMinor(growth)), "R415.83");
  assert.equal(formatZar(planPriceMinor(growth, "annual")), "R4,990");
  assert.equal(formatZar(annualSavingMinor(growth)), "R998");
  assert.equal(formatZar(129900), "R1,299");
  assert.equal(formatZar(equivalentMonthlyMinor(scale)), "R1,082.50");
  assert.equal(formatZar(annualSavingMinor(scale)), "R2,598");
});

test("Agency has its own catalog and annual figures", () => {
  const plans = plansFor("agency");
  assert.deepEqual(plans.map((plan) => plan.name), ["Studio", "Partner"]);
  assert.equal(plans.every((plan) => plan.product === "agency"), true);
  const studio = getPlan("agency", "studio")!;
  assert.equal(formatZar(studio.monthly), "R299");
  assert.equal(formatZar(equivalentMonthlyMinor(studio)), "R249.17");
  assert.equal(formatZar(studio.annual), "R2,990");
  assert.equal(formatZar(annualSavingMinor(studio)), "R598");
});

test("signup links preserve the selected offer and omit cadence for free plans", () => {
  const starter = getPlan("growth", "starter")!;
  const growth = getPlan("growth", "growth")!;
  const partner = getPlan("agency", "partner")!;

  assert.equal(hasBillingCadence(starter), false);
  assert.equal(signupHref("growth", starter, "annual"), "/growth/signup?plan=starter");
  assert.equal(
    signupHref("growth", growth, "monthly"),
    "/growth/signup?plan=growth&cadence=monthly",
  );
  assert.equal(
    signupHref("growth", growth, "annual"),
    "/growth/signup?plan=growth&cadence=annual",
  );
  assert.equal(
    signupHref("agency", partner, "annual"),
    "/agency/signup?plan=partner&cadence=annual",
  );
});
