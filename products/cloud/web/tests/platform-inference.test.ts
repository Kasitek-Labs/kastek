import test from "node:test";
import assert from "node:assert/strict";
import type { CloudInferenceStatus } from "@kasitek-labs/contracts";
import { CloudApiError } from "../src/app/api.ts";
import { platformInferenceActionLabel, platformInferenceError } from "../src/app/platformInference.tsx";
import { inferenceFailureLabel } from "../src/nexus-ui/platformInference.tsx";

function baseStatus(overrides: Partial<CloudInferenceStatus> = {}): CloudInferenceStatus {
  return {
    available: true,
    configured: true,
    enabled: true,
    label: "KasiTek Auto (Free)",
    model: { id: "openrouter/free", label: "KasiTek Auto (Free)", free: true, paidFallback: false },
    endpoint: "http://127.0.0.1:4160/v1/inference",
    entitlement: { plan: "free", entitled: true },
    allowance: {
      day: "2026-12-20",
      windowStart: "2026-12-20T10:00:00.000Z",
      windowEnd: "2026-12-20T10:01:00.000Z",
      requests: { used: 0, limit: 50, remaining: 50 },
      tokens: { used: 0, limit: 100000, remaining: 100000 },
      requestsPerMinute: { used: 0, limit: 10 },
      concurrency: { active: 0, limit: 2 },
    },
    policy: {
      enabled: true,
      overrides: { dailyRequestLimit: null, dailyTokenLimit: null, requestsPerMinute: null, maxConcurrent: null },
      effective: { dailyRequestLimit: 50, dailyTokenLimit: 100000, requestsPerMinute: 10, maxConcurrent: 2 },
    },
    grants: [],
    lastRequest: null,
    error: null,
    ...overrides,
  };
}

test("platform inference status labels describe configuration and availability errors", () => {
  assert.equal(platformInferenceActionLabel(null), "Unavailable");
  assert.equal(platformInferenceActionLabel(baseStatus()), "Available");
  assert.equal(
    platformInferenceActionLabel(
      baseStatus({
        available: false,
        configured: false,
        error: { code: "INFERENCE_NOT_CONFIGURED", message: "missing key" },
      }),
    ),
    "Not configured",
  );
  assert.equal(
    platformInferenceActionLabel(
      baseStatus({
        available: false,
        error: { code: "INFERENCE_NOT_ENTITLED", message: "disabled" },
      }),
    ),
    "Unavailable",
  );
});

test("platform inference errors include codes and retry timing without leaking secrets", () => {
  const quota = new CloudApiError(
    429,
    "DAILY_REQUEST_QUOTA_EXCEEDED",
    "Daily request allowance reached for this workspace",
    { limit: 50 },
    12,
  );
  const text = platformInferenceError(quota);
  assert.match(text, /DAILY_REQUEST_QUOTA_EXCEEDED/);
  assert.match(text, /Retry in 12s/);
  const generic = Object.assign(new Error("Connection refused"), { code: "MANAGED_INFERENCE_NOT_CONFIGURED" });
  assert.match(platformInferenceError(generic), /MANAGED_INFERENCE_NOT_CONFIGURED/);
});

test("platform inference failure labels cover quota, config, grant and cancellation errors", () => {
  assert.equal(inferenceFailureLabel("DAILY_REQUEST_QUOTA_EXCEEDED"), "Daily request allowance reached");
  assert.equal(inferenceFailureLabel("DAILY_TOKEN_QUOTA_EXCEEDED"), "Daily token allowance reached");
  assert.equal(inferenceFailureLabel("RATE_LIMITED"), "Request rate limit reached");
  assert.equal(inferenceFailureLabel("CONCURRENCY_LIMIT"), "Concurrent request limit reached");
  assert.equal(inferenceFailureLabel("INFERENCE_NOT_CONFIGURED"), "Platform inference is not configured");
  assert.equal(inferenceFailureLabel("GRANT_REVOKED"), "Workspace grant revoked");
  assert.equal(inferenceFailureLabel("UPSTREAM_RATE_LIMITED"), "Free model upstream is rate limited");
  assert.equal(inferenceFailureLabel("CLIENT_CANCELLED"), "Request was cancelled");
  assert.equal(inferenceFailureLabel("SOMETHING_NEW"), "Request failed (SOMETHING_NEW)");
});
