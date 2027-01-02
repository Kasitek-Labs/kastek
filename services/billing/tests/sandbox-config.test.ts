import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";

const base = {
  BILLING_DATABASE_URL: "postgresql:///unused?host=/var/run/postgresql&port=5433",
  BILLING_INTERNAL_SECRET: "s".repeat(64),
  BILLING_SNAPSHOT_SECRET: "t".repeat(64),
  BILLING_RETURN_ORIGINS: "http://localhost:3000",
};

test("sandbox rejects live mode, live keys and non-test secret keys", () => {
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "sandbox",
        PAYSTACK_MODE: "live",
        PAYSTACK_LIVE_SECRET_KEY: "sk_live_fixture",
      }),
    /PAYSTACK_MODE=live is not allowed in sandbox/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "sandbox",
        PAYSTACK_MODE: "test",
        PAYSTACK_TEST_SECRET_KEY: "sk_live_fixture",
        PAYSTACK_LIVE_SECRET_KEY: "sk_live_other",
      }),
    /PAYSTACK_LIVE_SECRET_KEY must not be set in sandbox/,
  );
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "sandbox",
        PAYSTACK_MODE: "test",
        PAYSTACK_TEST_SECRET_KEY: "sk_live_fixture",
      }),
    /Sandbox requires a Paystack test secret key/,
  );
});

test("test mode rejects a live secret key even outside sandbox", () => {
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "development",
        PAYSTACK_MODE: "test",
        PAYSTACK_TEST_SECRET_KEY: "sk_live_fixture",
      }),
    /must not contain a live key/,
  );
});

test("sandbox accepts a test key and marks the config as sandbox", () => {
  const config = loadConfig({
    ...base,
    BILLING_ENVIRONMENT: "sandbox",
    PAYSTACK_MODE: "test",
    PAYSTACK_TEST_SECRET_KEY: "sk_test_fixture",
  });
  assert.equal(config.sandbox, true);
  assert.equal(config.environment, "sandbox");
  assert.equal(config.paystack?.mode, "test");
});

test("BILLING_SANDBOX=true applies the same guard in development", () => {
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "development",
        BILLING_SANDBOX: "true",
        PAYSTACK_MODE: "test",
        PAYSTACK_TEST_SECRET_KEY: "sk_live_fixture",
      }),
    /Sandbox requires a Paystack test secret key/,
  );
});

test("sandbox mail delivery stays on the local capture endpoint", () => {
  assert.throws(
    () =>
      loadConfig({
        ...base,
        BILLING_ENVIRONMENT: "sandbox",
        AUTH_RESEND_KEY: "local-key",
        RESEND_API_URL: "https://api.resend.com/emails",
      }),
    /Sandbox mail delivery must use the local mail capture endpoint/,
  );
  const config = loadConfig({
    ...base,
    BILLING_ENVIRONMENT: "sandbox",
    AUTH_RESEND_KEY: "local-key",
    RESEND_API_URL: "http://127.0.0.1:4500/emails",
    RESEND_FROM_EMAIL: "KasiTek Sandbox <sandbox@kasitek.test>",
  });
  assert.equal(config.mail?.endpoint, "http://127.0.0.1:4500/emails");
  assert.equal(config.mail?.leaseSeconds, 60);
  assert.equal(config.issuer.name, "KasiTek");
});

test("notification delivery lease configuration is bounded", () => {
  const env = {
    ...base,
    AUTH_RESEND_KEY: "local-key",
    RESEND_API_URL: "http://127.0.0.1:4500/emails",
  };
  assert.equal(
    loadConfig({ ...env, BILLING_NOTIFICATION_LEASE_SECONDS: "120" }).mail?.leaseSeconds,
    120,
  );
  assert.throws(
    () => loadConfig({ ...env, BILLING_NOTIFICATION_LEASE_SECONDS: "9" }),
    /BILLING_NOTIFICATION_LEASE_SECONDS is out of range/,
  );
  assert.throws(
    () => loadConfig({ ...env, BILLING_NOTIFICATION_LEASE_SECONDS: "3601" }),
    /BILLING_NOTIFICATION_LEASE_SECONDS is out of range/,
  );
});
