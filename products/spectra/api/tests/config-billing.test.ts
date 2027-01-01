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
