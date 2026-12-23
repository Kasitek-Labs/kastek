import test from "node:test";
import assert from "node:assert/strict";
import { runWorkerOnce } from "../src/worker.js";
import { resolveSpectraOtlpSecret } from "../src/otlp.js";
import type { SpectraConfig } from "../src/config.js";
import { as, createTestApp, session } from "./helpers.js";

function attr(key: string, value: unknown): Record<string, unknown> {
  if (typeof value === "string") return { key, value: { stringValue: value } };
  if (typeof value === "number") return { key, value: Number.isInteger(value) ? { intValue: String(value) } : { doubleValue: value } };
  if (typeof value === "boolean") return { key, value: { boolValue: value } };
  return { key, value: { stringValue: JSON.stringify(value) } };
}

test("OTLP scope tokens are trial-scoped and ingested spans attach to the trial ATIF v2 trajectory", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { workspaceId } = await session(app, "otlp-owner@example.com");
  const headers = as("otlp-owner@example.com");
  const base = `/api/workspaces/${workspaceId}`;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id;
  const targetId = targets.find((target) => target.config.variant === "good").id;
  const submitted = await app.inject({
    method: "POST",
    url: `${base}/runs`,
    headers,
    payload: { suiteId, targetId, idempotencyKey: "otlp-run" },
  });
  assert.equal(submitted.statusCode, 201, submitted.body);
  const runId = submitted.json().run.id;
  while (await runWorkerOnce({ store, policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 }, evidenceStore })) {
    // drain fixture run
  }
  const detailBefore = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
  const trial = detailBefore.trials[0];
  const tokenResponse = await app.inject({
    method: "POST",
    url: `${base}/runs/${runId}/trials/${trial.id}/otlp-token`,
    headers,
    payload: {},
  });
  assert.equal(tokenResponse.statusCode, 200, tokenResponse.body);
  const issued = tokenResponse.json();
  assert.match(issued.token, /^evals_otlp_v1\./);
  assert.equal(issued.endpoint, "/api/otlp/v1/traces");
  assert.match(issued.traceparent, /^00-[a-f0-9]{32}-[a-f0-9]{16}-01$/);

  // A viewer cannot mint runner-only OTLP tokens.
  const invite = await app.inject({ method: "POST", url: `${base}/invitations`, headers, payload: { email: "otlp-viewer@example.com", role: "viewer" } });
  const accepted = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("otlp-viewer@example.com"), payload: { token: invite.json().token } });
  assert.equal(accepted.statusCode, 200);
  const viewerToken = await app.inject({
    method: "POST",
    url: `${base}/runs/${runId}/trials/${trial.id}/otlp-token`,
    headers: as("otlp-viewer@example.com"),
    payload: {},
  });
  assert.equal(viewerToken.statusCode, 403);

  const nowMs = Date.now();
  const traceId = "a".repeat(32);
  const span = (input: { spanId: string; parentSpanId?: string; name: string; attributes: Array<Record<string, unknown>> }) => ({
    traceId,
    spanId: input.spanId,
    ...(input.parentSpanId ? { parentSpanId: input.parentSpanId } : {}),
    name: input.name,
    kind: 1,
    startTimeUnixNano: String((nowMs - 500) * 1_000_000),
    endTimeUnixNano: String((nowMs - 100) * 1_000_000),
    attributes: input.attributes,
    status: { code: 1 },
  });
  const payload = {
    resourceSpans: [{
      resource: { attributes: [attr("service.name", "agno-agentos")] },
      scopeSpans: [{
        scope: { name: "opentelemetry.instrumentation.openai", version: "0.40.0" },
        spans: [
          span({
            spanId: "s_root",
            name: "Agent.run",
            attributes: [
              attr("openinference.span.kind", "AGENT"),
              attr("gen_ai.agent.name", "agno-support"),
              attr("input.value", trial.input),
              attr("output.value", trial.actual),
            ],
          }),
          span({
            spanId: "s_model",
            parentSpanId: "s_root",
            name: "ChatOpenAI",
            attributes: [
              attr("openinference.span.kind", "LLM"),
              attr("gen_ai.operation.name", "chat"),
              attr("gen_ai.request.model", "gpt-4o-mini"),
              attr("gen_ai.response.model", "gpt-4o-mini-2024"),
              attr("gen_ai.provider.name", "openai"),
              attr("gen_ai.response.id", "resp_1"),
              attr("gen_ai.usage.input_tokens", 100),
              attr("gen_ai.usage.output_tokens", 20),
              attr("gen_ai.output.messages", "Hello! How can I help?"),
            ],
          }),
        ],
      }],
    }],
  };
  const missingToken = await app.inject({ method: "POST", url: "/api/otlp/v1/traces", payload });
  assert.equal(missingToken.statusCode, 401);
  const wrongSignature = await app.inject({
    method: "POST",
    url: "/api/otlp/v1/traces",
    headers: { authorization: `Bearer ${issued.token.slice(0, -2)}xx` },
    payload,
  });
  assert.equal(wrongSignature.statusCode, 401);

  const ingested = await app.inject({
    method: "POST",
    url: "/api/otlp/v1/traces",
    headers: { authorization: issued.authorizationHeader, "content-type": "application/json" },
    payload,
  });
  assert.equal(ingested.statusCode, 200, ingested.body);
  assert.equal(ingested.json().accepted, true);
  assert.ok(ingested.json().acceptedSpans >= 2);
  assert.deepEqual(ingested.json().traceIds, [traceId]);

  const detailAfter = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
  const merged = detailAfter.trials.find((entry: any) => entry.id === trial.id);
  assert.ok(merged.otlpEvidence, "OTLP evidence exposed on trial");
  assert.equal(merged.otlpEvidence.schemaVersion, "ATIF-v2.0");
  assert.equal(merged.canonical.trial.execution.atifV2.schemaVersion, "ATIF-v2.0");
  assert.equal(merged.canonical.trial.execution.atifV2.source, "converted");
  assert.ok(merged.canonical.trial.execution.atifV2.coverage.model_calls !== "unavailable");

  const trajectoryView = await app.inject({ method: "GET", url: `${base}/runs/${runId}/trials/${trial.id}/trajectory`, headers });
  assert.equal(trajectoryView.statusCode, 200, trajectoryView.body);
  assert.equal(trajectoryView.json().sourceFormat, "ATIF-v2.0");
  assert.equal(trajectoryView.json().sourceKind, "converted");
  assert.equal(trajectoryView.json().atifV2.source, "converted");
  assert.ok(trajectoryView.json().trajectory.steps.length >= 2, "OTLP trajectory spans projected into the trajectory view");
  const atifDocument = await app.inject({ method: "GET", url: `${base}/runs/${runId}/trials/${trial.id}/trajectory?format=atif-v2`, headers });
  assert.equal(atifDocument.statusCode, 200, atifDocument.body);
  assert.equal(atifDocument.headers["x-atif-schema-version"], "ATIF-v2.0");
  assert.match(String(atifDocument.body), /ATIF-v2\.0/);

  // Replaying the exact same batch is idempotent and does not double-attach spans.
  const replay = await app.inject({
    method: "POST",
    url: "/api/otlp/v1/traces",
    headers: { authorization: issued.authorizationHeader, "content-type": "application/json" },
    payload,
  });
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal(replay.json().accepted, false);
  assert.equal(replay.json().duplicateBatch, true);
  void evidenceStore;
});

test("resolveSpectraOtlpSecret fails closed in production and falls back only in non-production", () => {
  const prev = process.env.SPECTRA_OTLP_SECRET;
  delete process.env.SPECTRA_OTLP_SECRET;
  try {
    assert.throws(
      () => resolveSpectraOtlpSecret({ nodeEnv: "production", sessionSecret: null } as SpectraConfig, null),
      /SPECTRA_OTLP_SECRET.*required in production/,
    );
    assert.equal(
      resolveSpectraOtlpSecret({ nodeEnv: "development", sessionSecret: null } as SpectraConfig, null),
      "spectra-local-otlp-secret",
    );
  } finally {
    if (prev === undefined) delete process.env.SPECTRA_OTLP_SECRET;
    else process.env.SPECTRA_OTLP_SECRET = prev;
  }
});
