import test from "node:test";
import assert from "node:assert/strict";
import { loadCloudConfig } from "../src/config.js";

const base = {
  NODE_ENV: "test",
  CLOUD_STORE: "memory",
  CLOUD_SECRET_KEY: "a".repeat(64),
  CLOUD_ORY_ISSUER: "https://auth.example.test",
  CLOUD_ORY_CLIENT_ID: "cloud-client",
  CLOUD_ORY_CLIENT_SECRET: "cloud-client-secret",
  CLOUD_ORY_REDIRECT_URI: "http://localhost:4160/api/auth/callback",
  CLOUD_SESSION_SECRET: "test-session-secret-with-at-least-32-chars",
};

test("partial billing configuration fails startup", () => {
  assert.throws(
    () =>
      loadCloudConfig({
        ...base,
        CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
      }),
    /must be set together/,
  );
});

test("partial Core organization identity configuration fails startup", () => {
  assert.throws(
    () => loadCloudConfig({ ...base, CLOUD_CORE_API_URL: "http://127.0.0.1:4000" }),
    /CLOUD_CORE_API_URL and CLOUD_CORE_SERVICE_TOKEN must be set together/,
  );
  assert.throws(
    () => loadCloudConfig({ ...base, CLOUD_CORE_SERVICE_TOKEN: "core-token" }),
    /CLOUD_CORE_API_URL and CLOUD_CORE_SERVICE_TOKEN must be set together/,
  );
  const config = loadCloudConfig({
    ...base,
    CLOUD_CORE_API_URL: "http://127.0.0.1:4000/",
    CLOUD_CORE_SERVICE_TOKEN: "core-token",
  });
  assert.deepEqual(config.core, {
    apiUrl: "http://127.0.0.1:4000",
    serviceToken: "core-token",
  });
});

test("partial search configuration fails startup", () => {
  assert.throws(
    () => loadCloudConfig({ ...base, CLOUD_SEARCH_PROVIDER: "tavily" }),
    /must be set together/,
  );
  assert.throws(
    () => loadCloudConfig({ ...base, CLOUD_SEARCH_API_KEY: "tvly-fixture" }),
    /must be set together/,
  );
});

test("managed search and paid inference require billing", () => {
  assert.throws(
    () =>
      loadCloudConfig({
        ...base,
        CLOUD_SEARCH_PROVIDER: "tavily",
        CLOUD_SEARCH_API_KEY: "tvly-fixture",
      }),
    /Managed web search requires billing/,
  );
  assert.throws(
    () =>
      loadCloudConfig({
        ...base,
        CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: "sk-or-paid-fixture",
      }),
    /requires billing service configuration/,
  );
  assert.throws(
    () =>
      loadCloudConfig({
        ...base,
        CLOUD_INFERENCE_FREE_CREDIT_MODELS: JSON.stringify(["model-a"]),
      }),
    /requires billing service configuration/,
  );
});

test("unbilled inference requires an explicit opt-in", () => {
  assert.throws(
    () =>
      loadCloudConfig({
        ...base,
        CLOUD_OPENROUTER_API_KEY: "sk-or-free-fixture",
      }),
    /CLOUD_INFERENCE_ALLOW_UNBILLED=true/,
  );
  const config = loadCloudConfig({
    ...base,
    CLOUD_OPENROUTER_API_KEY: "sk-or-free-fixture",
    CLOUD_INFERENCE_ALLOW_UNBILLED: "true",
  });
  assert.equal(config.billing.configured, false);
  assert.equal(config.inference.openRouterApiKey, "sk-or-free-fixture");
});

test("complete billing configuration permits managed providers", () => {
  const config = loadCloudConfig({
    ...base,
    CLOUD_BILLING_SERVICE_URL: "http://127.0.0.1:4510",
    CLOUD_BILLING_SERVICE_SECRET: "b".repeat(64),
    CLOUD_BILLING_SNAPSHOT_SECRET: "c".repeat(64),
    CLOUD_OPENROUTER_API_KEY: "sk-or-free-fixture",
    CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY: "sk-or-paid-fixture",
    CLOUD_INFERENCE_PAID_MODELS: JSON.stringify(["paid-model"]),
    CLOUD_SEARCH_PROVIDER: "tavily",
    CLOUD_SEARCH_API_KEY: "tvly-fixture",
  });
  assert.equal(config.billing.configured, true);
  assert.equal(config.search.enabled, true);
  assert.equal(config.inference.paidModels.length, 1);
});
