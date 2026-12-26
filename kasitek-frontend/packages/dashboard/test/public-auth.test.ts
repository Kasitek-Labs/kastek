import assert from "node:assert/strict";
import test from "node:test";

import {
  productLoginPath,
  productPathWithReturnTo,
  productReturnTo,
} from "../src/shared/auth/return-to";
import { safeReturnTo } from "../src/shared/simulation/auth";

test("public auth return paths stay product-scoped and skip open redirects", () => {
  assert.equal(
    safeReturnTo("/growth/content?view=calendar", "growth", "/growth/campaigns"),
    "/growth/content?view=calendar",
  );
  assert.equal(
    productReturnTo("/growth/content?view=calendar", "growth"),
    "/growth/content?view=calendar",
  );
  assert.equal(
    productReturnTo("/agency/clients/harbor/overview", "agency"),
    "/agency/clients/harbor/overview",
  );
  assert.equal(productReturnTo("/growth/onboarding", "growth"), "/growth/onboarding");
  assert.equal(
    productReturnTo("/growth/invite/invite_e2e_nomsa", "growth"),
    "/growth/invite/invite_e2e_nomsa",
  );

  for (const unsafe of [
    "/agency/clients/harbor/overview",
    "https://evil.example/agency/overview",
    "//evil.example/agency/overview",
    "/\\evil.example",
    "javascript:alert(1)",
  ]) {
    assert.equal(productReturnTo(unsafe, "growth"), null);
  }

  for (const loop of [
    "/growth/login",
    "/growth/login?returnTo=/agency/overview",
    "/growth/signup?plan=growth",
    "/growth/register",
    "/growth/verify?email=a%40b.test",
    "/growth/forgot-password",
    "/growth/reset-password?token=tok",
    "/growth/auth-error?code=LOGIN_FAILED",
  ]) {
    assert.equal(productReturnTo(loop, "growth"), null);
  }
  assert.equal(productReturnTo("/agency/login?audience=partner", "agency"), null);
  assert.equal(productReturnTo("/agency/signup", "agency"), null);
});

test("login and verification links preserve only safe product return paths", () => {
  assert.equal(productLoginPath("growth", null), "/growth/login");
  assert.equal(productLoginPath("growth", "/agency/overview"), "/growth/login");
  assert.equal(
    productLoginPath("growth", "/growth/content", { verify: "1", email: "a@b.test" }),
    "/growth/login?verify=1&email=a%40b.test&returnTo=%2Fgrowth%2Fcontent",
  );
  assert.equal(
    productLoginPath("agency", "/agency/clients/harbor", { reset: "1" }),
    "/agency/login?reset=1&returnTo=%2Fagency%2Fclients%2Fharbor",
  );

  assert.equal(
    productPathWithReturnTo(
      "/agency/login?audience=partner",
      "agency",
      "/agency/clients/harbor",
    ),
    "/agency/login?audience=partner&returnTo=%2Fagency%2Fclients%2Fharbor",
  );
  assert.equal(
    productPathWithReturnTo("/agency/signup", "agency", "//evil.example"),
    "/agency/signup",
  );
  assert.equal(
    productPathWithReturnTo(
      "/growth/verify?email=a%40b.test",
      "growth",
      "/growth/onboarding",
    ),
    "/growth/verify?email=a%40b.test&returnTo=%2Fgrowth%2Fonboarding",
  );
  assert.equal(
    productPathWithReturnTo(
      "/growth/reset-password?token=tok%2F1",
      "growth",
      "/growth/checkout?plan=growth",
    ),
    "/growth/reset-password?token=tok%2F1&returnTo=%2Fgrowth%2Fcheckout%3Fplan%3Dgrowth",
  );
});
