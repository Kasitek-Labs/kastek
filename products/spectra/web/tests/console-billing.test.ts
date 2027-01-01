import assert from "node:assert/strict";
import test from "node:test";
import { consoleBillingUrl } from "../src/lib/console-billing.ts";

test("Spectra billing links send only the verified Core billing organization", () => {
  assert.equal(
    consoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za/",
      organizationId: "org-core-a",
      returnUrl: "https://spectra.kasitek.co.za/settings?tab=workspace",
    }),
    "https://console.kasitek.co.za/?org=org-core-a&return=https%3A%2F%2Fspectra.kasitek.co.za%2Fsettings%3Ftab%3Dworkspace#subscriptions",
  );
  assert.equal(
    consoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za",
      organizationId: null,
      returnUrl: "https://spectra.kasitek.co.za/overview",
    }),
    "https://console.kasitek.co.za/?return=https%3A%2F%2Fspectra.kasitek.co.za%2Foverview#subscriptions",
  );
});

test("Spectra billing links omit unsafe return destinations", () => {
  assert.equal(
    consoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za",
      organizationId: "org-core-a",
      returnUrl: "javascript:alert(1)",
    }),
    "https://console.kasitek.co.za/?org=org-core-a#subscriptions",
  );
  assert.equal(
    consoleBillingUrl({
      baseUrl: "https://console.kasitek.co.za",
      organizationId: "org-core-a",
      returnUrl: "https://user:secret@spectra.kasitek.co.za/overview",
    }),
    "https://console.kasitek.co.za/?org=org-core-a#subscriptions",
  );
});
