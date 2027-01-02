import test from "node:test";
import assert from "node:assert/strict";
import { billingServiceConfig } from "../src/services/billing-service.js";

const complete = {
  BILLING_SERVICE_URL: "http://127.0.0.1:4510",
  BILLING_SERVICE_SECRET: "s".repeat(64),
  BILLING_SNAPSHOT_SECRET: "t".repeat(64),
};

test("billing configuration is absent only when no billing variable is set", () => {
  assert.equal(billingServiceConfig({}), null);
  assert.throws(
    () => billingServiceConfig({ BILLING_SERVICE_URL: "http://127.0.0.1:4510" }),
    /must be set together/,
  );
  assert.throws(
    () =>
      billingServiceConfig({
        BILLING_SERVICE_URL: "http://127.0.0.1:4510",
        BILLING_SERVICE_SECRET: "short",
        BILLING_SNAPSHOT_SECRET: "t".repeat(64),
      }),
    /at least 32 bytes/,
  );
  const config = billingServiceConfig(complete);
  assert.equal(config?.url, "http://127.0.0.1:4510");
});
