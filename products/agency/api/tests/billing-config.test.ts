import test from "node:test";
import assert from "node:assert/strict";
import { readConfig } from "../src/config.js";

test("agency billing configuration is complete or absent", () => {
  assert.throws(
    () =>
      readConfig({
        TENANT_DATABASE_URL: "postgres://fixture",
        BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      }),
    /must be set together/,
  );
  assert.throws(
    () =>
      readConfig({
        TENANT_DATABASE_URL: "postgres://fixture",
        AGENCY_BILLING_ENFORCEMENT: "true",
      }),
    /requires complete billing service configuration/,
  );
  const config = readConfig({
    TENANT_DATABASE_URL: "postgres://fixture",
    AGENCY_BILLING_ENFORCEMENT: "true",
    BILLING_SERVICE_URL: "http://127.0.0.1:4510",
    BILLING_SERVICE_SECRET: "s".repeat(64),
    BILLING_SNAPSHOT_SECRET: "t".repeat(64),
  });
  assert.equal(config.billing_enforcement, true);
});
