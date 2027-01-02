import test from "node:test";
import assert from "node:assert/strict";
import {
  safeConsoleReturnUrl,
  vesselPartnerConsoleBillingUrl,
} from "../src/shared/console-billing";

test("Vessel partner billing link preserves the verified partner context and safe return", () => {
  assert.equal(
    vesselPartnerConsoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za/",
      partnerId: "prt_123",
      returnUrl: "https://vessel.kasitek.co.za/agency/overview?tab=clients#billing",
    }),
    "https://console.kasitek.co.za/?org=agency_partner%3Aprt_123&return=https%3A%2F%2Fvessel.kasitek.co.za%2Fagency%2Foverview%3Ftab%3Dclients%23billing#subscriptions",
  );
  assert.equal(
    vesselPartnerConsoleBillingUrl({
      baseUrl: "javascript:alert(1)",
      partnerId: "bad id/with space",
      returnUrl: "javascript:alert(1)",
    }),
    "https://console.kasitek.co.za/#subscriptions",
  );
  assert.equal(
    vesselPartnerConsoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za/base",
      partnerId: "prt_123",
      returnUrl: "https://user:pass@vessel.example/x",
    }),
    "https://console.kasitek.co.za/base/?org=agency_partner%3Aprt_123#subscriptions",
  );
});

test("return destinations reject unsafe URL schemes and credentials", () => {
  assert.equal(safeConsoleReturnUrl("https://vessel.kasitek.co.za/path"), "https://vessel.kasitek.co.za/path");
  assert.equal(safeConsoleReturnUrl("javascript:alert(1)"), null);
  assert.equal(safeConsoleReturnUrl("https://user:secret@vessel.kasitek.co.za/"), null);
  assert.equal(safeConsoleReturnUrl("//vessel.kasitek.co.za/"), null);
  assert.equal(safeConsoleReturnUrl("https://vessel.kasitek.co.za\\evil"), null);
});
