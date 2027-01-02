import test from "node:test";
import assert from "node:assert/strict";
import { loadSpectraConfig } from "../src/config.js";

const base = {
  NODE_ENV: "test",
  SPECTRA_STORE: "memory",
  SPECTRA_SECRET_KEY: "a".repeat(64),
  SPECTRA_ORY_ISSUER: "https://auth.example.test",
  SPECTRA_ORY_CLIENT_ID: "spectra",
  SPECTRA_ORY_CLIENT_SECRET: "client-secret-value",
  SPECTRA_ORY_REDIRECT_URI: "https://spectra.example.test/api/auth/callback",
  SPECTRA_SESSION_SECRET: "test-session-secret-with-at-least-32-chars",
};

test("partial Spectra billing configuration fails startup", () => {
  assert.throws(
    () => loadSpectraConfig({ ...base, BILLING_SERVICE_URL: "http://127.0.0.1:4510" }),
    /must be set together/,
  );
});

test("production Spectra requires billing or explicit unbilled opt-in", () => {
  const production = {
    ...base,
    NODE_ENV: "production",
    SPECTRA_STORE: "postgres",
    SPECTRA_DATABASE_URL: "postgres://fixture",
    SPECTRA_FRONTEND_URL: "https://spectra.example.test",
  };
  assert.throws(() => loadSpectraConfig(production), /requires billing service configuration/);
  const config = loadSpectraConfig({ ...production, SPECTRA_ALLOW_UNBILLED: "true" });
  assert.equal(config.nodeEnv, "production");
});

const managedGraderEnv = {
  SPECTRA_MANAGED_GRADER_API_URL: "https://provider.example.test/v1",
  SPECTRA_MANAGED_GRADER_API_KEY: "fixture-key",
  SPECTRA_MANAGED_GRADER_MODEL: "judge-model",
  SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION: "2000000",
  SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION: "4000000",
};

test("managed grader configuration requires its core fields together", () => {
  assert.throws(
    () => loadSpectraConfig({ ...base, SPECTRA_MANAGED_GRADER_API_URL: "https://provider.example.test/v1" }),
    /must be set together/,
  );
  assert.throws(
    () => loadSpectraConfig({ ...base, ...managedGraderEnv, SPECTRA_MANAGED_GRADER_MODEL: "   " }),
    /must be set together/,
  );
});

test("managed grader endpoint requires HTTPS except loopback outside production", () => {
  assert.throws(
    () => loadSpectraConfig({ ...base, ...managedGraderEnv, SPECTRA_MANAGED_GRADER_API_URL: "http://provider.example.test/v1" }),
    /requires HTTPS/,
  );
  const loopback = loadSpectraConfig({
    ...base,
    ...managedGraderEnv,
    SPECTRA_MANAGED_GRADER_API_URL: "http://127.0.0.1:4511/v1",
  });
  assert.equal(loopback.managedGrader?.apiUrl, "http://127.0.0.1:4511/v1");
  assert.equal(loopback.managedGrader?.maxInputTokens, 16_384);
  assert.equal(loopback.managedGrader?.inputTokenOverhead, 256);
  assert.equal(loopback.managedGrader?.maxOutputTokens, 512);
  assert.equal(loopback.managedGrader?.maxPromptChars, 12_000);
  const withOverhead = loadSpectraConfig({
    ...base,
    ...managedGraderEnv,
    SPECTRA_MANAGED_GRADER_API_URL: "http://127.0.0.1:4511/v1",
    SPECTRA_MANAGED_GRADER_INPUT_TOKEN_OVERHEAD: "128",
  });
  assert.equal(withOverhead.managedGrader?.inputTokenOverhead, 128);
  assert.throws(
    () => loadSpectraConfig({
      ...base,
      ...managedGraderEnv,
      SPECTRA_MANAGED_GRADER_API_URL: "http://127.0.0.1:4511/v1",
      SPECTRA_MANAGED_GRADER_INPUT_TOKEN_OVERHEAD: "0",
    }),
  );

  const production = {
    ...base,
    NODE_ENV: "production",
    SPECTRA_STORE: "postgres",
    SPECTRA_DATABASE_URL: "postgres://fixture",
    SPECTRA_FRONTEND_URL: "https://spectra.example.test",
    BILLING_SERVICE_URL: "https://billing.example.test",
    BILLING_SERVICE_SECRET: "billing-secret-value-that-is-long-enough",
    BILLING_SNAPSHOT_SECRET: "snapshot-secret-value-that-is-long-enough",
  };
  assert.throws(
    () => loadSpectraConfig({
      ...production,
      ...managedGraderEnv,
      SPECTRA_MANAGED_GRADER_API_URL: "http://127.0.0.1:4511/v1",
    }),
    /requires HTTPS/,
  );
  const productionConfig = loadSpectraConfig({ ...production, ...managedGraderEnv });
  assert.equal(productionConfig.managedGrader?.model, "judge-model");
});

test("production managed grader requires Billing service configuration", () => {
  const production = {
    ...base,
    NODE_ENV: "production",
    SPECTRA_STORE: "postgres",
    SPECTRA_DATABASE_URL: "postgres://fixture",
    SPECTRA_FRONTEND_URL: "https://spectra.example.test",
  };
  assert.throws(
    () => loadSpectraConfig({ ...production, SPECTRA_ALLOW_UNBILLED: "true", ...managedGraderEnv }),
    /requires Billing service configuration; refusing unmetered managed grading/,
  );
});
