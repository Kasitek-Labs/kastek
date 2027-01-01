import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { as, createTestApp, session, TEST_SECRET_KEY } from "./helpers.js";
import { localCredentialKey, pairPrivateRunner, runPrivateRunnerOnce } from "../src/private-runner.js";
import { resolveAgentConnectionCredential, runWorkerOnce } from "../src/worker.js";
import { decryptSecret } from "../src/crypto.js";

const NEXUS_SESSION_ID = "11111111-1111-4111-8111-111111111111";
const NEXUS_RUN_ID = "22222222-2222-4222-8222-222222222222";
const NEXUS_AGENT_ID = "33333333-3333-4333-8333-333333333333";
const NEXUS_VERSION_ID = "44444444-4444-4444-8444-444444444444";
const NEXUS_DEPLOYMENT_ID = "55555555-5555-4555-8555-555555555555";
const CONNECTION_TOKEN = "nexus-secret-token-value-123456";

const TRAJECTORY_NDJSON = [
  {
    type: "meta",
    meta: {
      schema_version: "ATIF-v2.0",
      document_type: "trajectories",
      create_time: "2026-12-21T18:00:00.000Z",
    },
  },
  {
    type: "session",
    session_id: NEXUS_SESSION_ID,
    session: {
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:01.000Z",
      final_metrics: {
        total_steps: 2,
        total_llm_calls: 1,
        total_input_tokens: 30,
        total_output_tokens: 10,
        total_cost_usd: 0.005,
        cost_source: "reported",
        total_duration_ms: 1000,
      },
    },
  },
  {
    type: "trajectory",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    trajectory: {
      status: "completed",
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:01.000Z",
      step_count: 2,
      first_step_id: 1,
      agent: { name: "Nexus Test Agent", version: "3" },
      final_metrics: {
        total_steps: 2,
        total_llm_calls: 1,
        total_input_tokens: 30,
        total_output_tokens: 10,
        total_cost_usd: 0.005,
        cost_source: "reported",
        total_duration_ms: 1000,
      },
    },
  },
  {
    type: "step",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    step: {
      step_id: 1,
      event_ids: ["ev-1"],
      source: "user",
      start_time: "2026-12-21T18:00:00.000Z",
      end_time: "2026-12-21T18:00:00.000Z",
      content: [{ type: "text", text: "say hello" }],
    },
  },
  {
    type: "step",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    step: {
      step_id: 2,
      event_ids: ["ev-2", "ev-3", "ev-4"],
      source: "agent",
      start_time: "2026-12-21T18:00:00.200Z",
      end_time: "2026-12-21T18:00:00.800Z",
      model: { name: "served-model", provider: "openai" },
      content: [
        { type: "text", text: "done" },
        { type: "action", action_id: "call-1" },
      ],
      actions: [
        {
          action_id: "call-1",
          event_ids: ["ev-3", "ev-4"],
          type: "tool",
          name: "lookup_account",
          arguments: { account: "A-1" },
          output: [{ type: "data", data: { status: "active", note: CONNECTION_TOKEN } }],
          errored: false,
        },
      ],
      stop_reason: "tools",
      metrics: {
        input_tokens: 30,
        output_tokens: 10,
        cost_usd: 0.005,
        cost_source: "reported",
      },
    },
  },
]
  .map((record) => JSON.stringify(record))
  .join("\n") + "\n";

const EVENTS_NDJSON = [
  {
    type: "meta",
    meta: { schema_version: "ATIF-v2.0", document_type: "events", create_time: "2026-12-21T18:00:00.000Z" },
  },
  {
    type: "event",
    trajectory_id: NEXUS_RUN_ID,
    session_id: NEXUS_SESSION_ID,
    event: {
      event_id: "ev-1",
      timestamp: "2026-12-21T18:00:00.000Z",
      seq: 1,
      step: { source: "user", content: [{ type: "text", text: "say hello" }] },
    },
  },
]
  .map((record) => JSON.stringify(record))
  .join("\n") + "\n";

async function startMockNexus() {
  const requests: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    let body: Record<string, unknown> = {};
    try {
      body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      body = {};
    }
    const url = request.url ?? "/";
    requests.push({ method: request.method ?? "GET", url, body });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    if (url === "/health") return json(200, { status: "ok" });
    if (url === "/v1/auth/me") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, { tenantId: "tenant-1", principalId: "principal-1", role: "owner", serverVersion: "4.0.0" });
    }
    if (url === "/v1/agents" && request.method === "GET") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, {
        agents: [{ id: NEXUS_AGENT_ID, name: "Nexus Test Agent", latest_version: 3, latest_version_id: NEXUS_VERSION_ID, deployment_id: NEXUS_DEPLOYMENT_ID }],
      });
    }
    if (url === `/v1/agents/${NEXUS_AGENT_ID}` && request.method === "GET") {
      if (request.headers.authorization !== `Bearer ${CONNECTION_TOKEN}`) return json(401, { error: { message: "unauthorized" } });
      return json(200, {
        agent: { id: NEXUS_AGENT_ID, name: "Nexus Test Agent" },
        versions: [
          { id: NEXUS_VERSION_ID, version: 3, published: true, config: { model: { model: "served-model" } } },
          { id: "66666666-6666-4666-8666-666666666666", version: 2, published: true, config: {} },
        ],
        deployments: [
          { id: NEXUS_DEPLOYMENT_ID, name: "prod", version_id: NEXUS_VERSION_ID },
          { id: "77777777-7777-4777-8777-777777777777", name: "old", version_id: "66666666-6666-4666-8666-666666666666" },
        ],
      });
    }
    if (url === "/v1/sessions" && request.method === "POST") {
      return json(200, { sessionId: NEXUS_SESSION_ID, deploymentId: NEXUS_DEPLOYMENT_ID, activeAgentId: NEXUS_AGENT_ID });
    }
    if (url === `/v1/sessions/${NEXUS_SESSION_ID}/messages` && request.method === "POST") {
      return json(200, { runId: NEXUS_RUN_ID, status: "completed" });
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}` && request.method === "GET") {
      return json(200, {
        run: {
          id: NEXUS_RUN_ID,
          session_id: NEXUS_SESSION_ID,
          status: "completed",
          output: { output: "done" },
          input: { model: "served-model" },
        },
        events: [
          { type: "model.started", data: { turn: 1, attempt: 1 } },
          { type: "model.completed", data: { turn: 1 } },
          {
            type: "tool.requested",
            data: { callId: "call-1", toolName: "lookup_account", arguments: { account: "A-1" } },
          },
          {
            type: "tool.completed",
            data: { callId: "call-1", toolName: "lookup_account", result: { status: "active" }, isError: false },
          },
          {
            type: "turn.completed",
            data: { usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40, costUsd: 0.005, costSource: "reported" } },
          },
        ],
      });
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}/trajectory?format=atif-v2`) {
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.end(TRAJECTORY_NDJSON);
      return;
    }
    if (url === `/v1/runs/${NEXUS_RUN_ID}/trajectory?format=atif-v2-events`) {
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.end(EVENTS_NDJSON);
      return;
    }
    if (url === `/v1/sessions/${NEXUS_SESSION_ID}?limit=500`) {
      return json(200, {
        messages: [
          { role: "user", content: "say hello" },
          { role: "assistant", content: "done" },
        ],
      });
    }
    return json(404, { error: { message: `unexpected ${request.method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

test("hosted Nexus target binds an authorized connection and pinned revision, executes a real trial, and exposes ATIF v2 inspection", async () => {
  const mock = await startMockNexus();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "nexus-owner@example.com", "Nexus Owner");
    const headers = as("nexus-owner@example.com", "Nexus Owner");
    const base = `/api/workspaces/${workspaceId}`;

    // Connect an authorized Nexus agent server.
    const connectionResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/connections/agent-servers`,
      headers,
      payload: { baseUrl: mock.baseUrl, apiKey: CONNECTION_TOKEN, label: "Local Nexus" },
    });
    assert.equal(connectionResponse.statusCode, 201, connectionResponse.body);
    const connection = connectionResponse.json().connection;
    assert.equal(connection.hasApiKey, true);
    assert.equal(JSON.stringify(connection).includes(CONNECTION_TOKEN), false);

    // Discovery exposes agent detail with immutable published versions and deployments.
    const detailResponse = await ctx.app.inject({
      method: "GET",
      url: `${base}/connections/${connection.id}/agents/${NEXUS_AGENT_ID}`,
      headers,
    });
    assert.equal(detailResponse.statusCode, 200, detailResponse.body);
    assert.equal(detailResponse.json().versions[0].id, NEXUS_VERSION_ID);
    assert.equal(detailResponse.json().deployments[0].version_id, NEXUS_VERSION_ID);

    // Invalid revision and mismatched deployment fail closed with actionable errors.
    const missingVersion = await ctx.app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "Invalid revision",
        kind: "nexus",
        config: { connectionId: connection.id, agentId: NEXUS_AGENT_ID, versionId: "88888888-8888-4888-8888-888888888888", deploymentId: NEXUS_DEPLOYMENT_ID },
      },
    });
    assert.equal(missingVersion.statusCode, 400);
    assert.equal(missingVersion.json().error.code, "NEXUS_REVISION_NOT_FOUND");
    const mismatch = await ctx.app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "Mismatch",
        kind: "nexus",
        config: {
          connectionId: connection.id,
          agentId: NEXUS_AGENT_ID,
          versionId: NEXUS_VERSION_ID,
          deploymentId: "77777777-7777-4777-8777-777777777777",
        },
      },
    });
    assert.equal(mismatch.statusCode, 400);
    assert.equal(mismatch.json().error.code, "NEXUS_DEPLOYMENT_REVISION_MISMATCH");

    // Valid binding pins connection + published version + deployment.
    const targetResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "Nexus support agent",
        kind: "nexus",
        config: {
          connectionId: connection.id,
          agentId: NEXUS_AGENT_ID,
          versionId: NEXUS_VERSION_ID,
          deploymentId: NEXUS_DEPLOYMENT_ID,
          model: "requested-model",
          timeoutMs: 5000,
        },
      },
    });
    assert.equal(targetResponse.statusCode, 201, targetResponse.body);
    const target = targetResponse.json().target;
    assert.equal(target.kind, "nexus");
    assert.equal(target.config.versionId, NEXUS_VERSION_ID);
    assert.equal(target.config.deploymentId, NEXUS_DEPLOYMENT_ID);
    assert.equal(target.config.agentName, "Nexus Test Agent");
    assert.equal(target.config.agentVersion, 3);
    assert.equal(JSON.stringify(target).includes(CONNECTION_TOKEN), false);

    const suiteResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Nexus suite",
        cases: [
          {
            id: "case-1",
            title: "Hello case",
            input: "say hello",
            expected: "done",
            grader: { type: "equals", ignoreCase: true },
          },
        ],
      },
    });
    assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
    const suite = suiteResponse.json().suite;

    const runResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(runResponse.statusCode, 201, runResponse.body);
    const run = runResponse.json().run;
    assert.equal(run.targetSnapshot.kind, "nexus");
    assert.equal(run.targetSnapshot.config.versionId, NEXUS_VERSION_ID);
    assert.equal(JSON.stringify(run).includes(CONNECTION_TOKEN), false);

    const secretKey = Buffer.from(TEST_SECRET_KEY, "hex");
    const policy = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 };
    const billingCalls: unknown[] = [];
    const billing = {
      reserveCredits: async (...args: unknown[]) => { billingCalls.push(["reserveCredits", ...args]); throw new Error("Spectra must not reserve for Nexus"); },
      settleCreditReservation: async (...args: unknown[]) => { billingCalls.push(["settleCreditReservation", ...args]); throw new Error("Spectra must not settle for Nexus"); },
      releaseCreditReservation: async (...args: unknown[]) => { billingCalls.push(["releaseCreditReservation", ...args]); throw new Error("Spectra must not release for Nexus"); },
    };
    const workerOptions = {
      store: ctx.store,
      policy,
      evidenceStore: ctx.evidenceStore,
      workerId: "nexus-worker-1",
      billing: billing as never,
      markupBps: 1500,
      resolveConnection: (workspaceIdValue: string, connectionId: string) =>
        resolveAgentConnectionCredential(ctx.store, secretKey, workspaceIdValue, connectionId),
    };
    let executed = 0;
    while (await runWorkerOnce(workerOptions)) executed += 1;
    assert.equal(executed, 1);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.status, "passed");
    assert.equal(trial.actual, "done");
    assert.equal(trial.passed, true);
    assert.equal(trial.canonical.engineVersion, "0.2.0");
    assert.ok(trial.canonical.trialFingerprint);
    assert.equal(trial.canonical.trial.execution.externalExecution.sessionId, NEXUS_SESSION_ID);
    assert.deepEqual(trial.canonical.trial.execution.externalExecution.runIds, [NEXUS_RUN_ID]);
    assert.equal(trial.canonical.trial.execution.metrics.modelCalls, 1);
    assert.equal(trial.canonical.trial.execution.metrics.toolCalls, 1);
    // Cloud-managed or BYOK Nexus cost is analytics only; Spectra makes no wallet call.
    assert.equal(billingCalls.length, 0);
    assert.equal(detail.run.costUsd, 0.005);
    assert.equal(detail.run.billedMicroUsd, "0");
    assert.equal(detail.run.reservedBilledMicroUsd, "0");
    const targetBilling = trial.billing.find((entry: any) => entry.operationKind === "target");
    assert.equal(targetBilling.chargeOwner, "none");
    assert.equal(targetBilling.fundingSource, "external");
    assert.equal(targetBilling.credentialSource, "agent_server_connection");
    assert.equal(targetBilling.upstreamChargeReference, `nexus:run:${NEXUS_RUN_ID}`);
    assert.ok(trial.billing.some((entry: any) => entry.operationKind === "grader" && entry.chargeOwner === "none"));
    const atifEvidence = trial.canonical.trial.execution.atifV2;
    assert.equal(atifEvidence.source, "native");
    assert.equal(atifEvidence.runs[0].runId, NEXUS_RUN_ID);
    assert.equal(atifEvidence.runs[0].sessionId, NEXUS_SESSION_ID);
    assert.deepEqual(atifEvidence.runs[0].documents.map((document: any) => document.format).sort(), ["events", "trajectories"]);

    // Spectra trial ID and isolated temporary session are carried into Nexus execution.
    const sessionRequest = mock.requests.find((request) => request.method === "POST" && request.url === "/v1/sessions");
    assert.equal(sessionRequest?.body.deploymentId, NEXUS_DEPLOYMENT_ID);
    assert.equal(sessionRequest?.body.title, `spectra:trial:${run.id}:${trial.id}`);
    assert.equal(sessionRequest?.body.memoryTemporary, true);
    assert.equal(sessionRequest?.body.model, "requested-model");
    const messageRequest = mock.requests.find((request) => request.url === `/v1/sessions/${NEXUS_SESSION_ID}/messages`);
    assert.equal(messageRequest?.body.content, "say hello");
    assert.equal(messageRequest?.body.idempotencyKey, `spectra:trial:${run.id}:${trial.id}:turn:0`);

    // Sanitized trajectory inspection endpoint and raw ATIF v2 export.
    const trajectoryResponse = await ctx.app.inject({
      method: "GET",
      url: `${base}/runs/${run.id}/trials/${trial.id}/trajectory`,
      headers,
    });
    assert.equal(trajectoryResponse.statusCode, 200, trajectoryResponse.body);
    const trajectory = trajectoryResponse.json();
    assert.equal(trajectory.available, true);
    assert.equal(trajectory.sourceFormat, "ATIF-v2.0");
    assert.equal(trajectory.sourceKind, "native");
    assert.equal(trajectory.trajectory.steps.length, 2);
    assert.equal(trajectory.trajectory.steps[1].tool_calls[0].function_name, "lookup_account");
    assert.equal(
      trajectory.trajectory.steps[1].observation.results[0].content,
      '{"status":"active","note":"[REDACTED]"}',
    );
    assert.equal(JSON.stringify(trajectory).includes(CONNECTION_TOKEN), false);
    assert.equal(trajectory.verifications.length, 1);
    assert.equal(trajectory.verifications[0].status, "passed");
    assert.equal(trajectory.verificationSummary.passed, 1);
    assert.deepEqual(trajectory.totalWork, {
      modelCalls: 1,
      toolCalls: 1,
      inputTokens: 30,
      outputTokens: 10,
      costUsd: 0.005,
      costSource: "reported",
      durationMs: 1000,
    });
    assert.equal(trajectory.metrics.modelCalls, 1);
    assert.equal(trajectory.externalExecution.sessionId, NEXUS_SESSION_ID);
    assert.equal(trajectory.atifV2.source, "native");
    assert.equal(trajectory.atifV2.producer, "nexus-agent-server");
    assert.deepEqual(trajectory.atifV2.documents.map((document: any) => document.format).sort(), ["events", "trajectories"]);

    const exportResponse = await ctx.app.inject({
      method: "GET",
      url: `${base}/runs/${run.id}/trials/${trial.id}/trajectory?format=atif-v2`,
      headers,
    });
    assert.equal(exportResponse.statusCode, 200);
    assert.equal(exportResponse.headers["content-type"], "application/x-ndjson; charset=utf-8");
    assert.equal(exportResponse.headers["x-atif-schema-version"], "ATIF-v2.0");
    assert.equal(exportResponse.body, TRAJECTORY_NDJSON.split(CONNECTION_TOKEN).join("[REDACTED]"));
    assert.equal(exportResponse.body.includes(CONNECTION_TOKEN), false);

    // Cross-workspace denial cannot read another tenant's trajectory.
    const other = await session(ctx.app, "nexus-other@example.com", "Other");
    const otherBase = `/api/workspaces/${other.workspaceId}`;
    const cross = await ctx.app.inject({
      method: "GET",
      url: `${otherBase}/runs/${run.id}/trials/${trial.id}/trajectory`,
      headers: as("nexus-other@example.com", "Other"),
    });
    assert.equal(cross.statusCode, 404);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("Nexus dispatch fails closed when the authorized connection is revoked or missing", async () => {
  const mock = await startMockNexus();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "nexus-fail@example.com", "Nexus Fail");
    const headers = as("nexus-fail@example.com", "Nexus Fail");
    const base = `/api/workspaces/${workspaceId}`;
    const connection = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/connections/agent-servers`,
        headers,
        payload: { baseUrl: mock.baseUrl, apiKey: CONNECTION_TOKEN },
      })
    ).json().connection;
    const target = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/targets`,
        headers,
        payload: {
          name: "Nexus fail",
          kind: "nexus",
          config: {
            connectionId: connection.id,
            agentId: NEXUS_AGENT_ID,
            versionId: NEXUS_VERSION_ID,
            deploymentId: NEXUS_DEPLOYMENT_ID,
          },
        },
      })
    ).json().target;
    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: { name: "Suite", cases: [{ id: "case-1", title: "Case", input: "hi", expected: "done" }] },
      })
    ).json().suite;
    // Revoke the connection before dispatch.
    await ctx.app.inject({ method: "DELETE", url: `${base}/connections/${connection.id}`, headers });
    const response = await ctx.app.inject({
      method: "POST", url: `${base}/runs`, headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(response.statusCode, 409, response.body);
    assert.equal(response.json().error.code, "READINESS_BLOCKED");
    assert.equal(response.json().error.readiness.status, "blocked");

  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});


test("private runner executes Nexus target with local credential and uploads native ATIF v2 evidence", async () => {
  const mock = await startMockNexus();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "nexus-private@example.com", "Nexus Private");
    const headers = as("nexus-private@example.com", "Nexus Private");
    const base = `/api/workspaces/${workspaceId}`;
    const connection = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/connections/agent-servers`,
        headers,
        payload: { baseUrl: mock.baseUrl, apiKey: CONNECTION_TOKEN, label: "Private Nexus" },
      })
    ).json().connection;
    const target = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/targets`,
        headers,
        payload: {
          name: "Private Nexus agent",
          kind: "nexus",
          config: {
            connectionId: connection.id,
            agentId: NEXUS_AGENT_ID,
            versionId: NEXUS_VERSION_ID,
            deploymentId: NEXUS_DEPLOYMENT_ID,
          },
        },
      })
    ).json().target;
    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Private Nexus suite",
          cases: [{ id: "case-1", title: "Hello", input: "say hello", expected: "done", grader: { type: "equals", ignoreCase: true } }],
        },
      })
    ).json().suite;
    const runnerResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/runners`,
      headers,
      payload: { id: "nexus-private-runner", name: "Nexus private runner" },
    });
    assert.equal(runnerResponse.statusCode, 201, runnerResponse.body);
    const runner = runnerResponse.json();
    const origin = "https://spectra-nexus-private.test";
    const appFetch = (async (input: any, init: any = {}) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : String(input.url);
      if (!url.startsWith(origin)) return fetch(input, init);
      const parsed = new URL(url);
      const requestHeaders: Record<string, string> = { "content-type": "application/json" };
      for (const [key, value] of Object.entries(init.headers ?? {})) requestHeaders[key.toLowerCase()] = String(value);
      const response = await ctx.app.inject({
        method: (init.method ?? "GET") as any,
        url: `${parsed.pathname}${parsed.search}`,
        headers: requestHeaders,
        ...(init.body !== undefined && init.method !== "GET" ? { payload: String(init.body) } : {}),
      });
      return new Response(response.body, {
        status: response.statusCode,
        headers: { "content-type": "application/json" },
      });
    }) as any;
    const dataDir = await mkdtemp(join(tmpdir(), "spectra-nexus-runner-"));
    await pairPrivateRunner({
      serverUrl: origin,
      dataDir,
      pairingToken: runner.pairingToken,
      fetchImpl: appFetch,
      name: "Nexus private runner",
    });
    const runResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id, runnerId: "nexus-private-runner" },
    });
    assert.equal(runResponse.statusCode, 201, runResponse.body);
    const run = runResponse.json().run;
    assert.equal(run.executionMode, "private");

    let processed = 0;
    for (let index = 0; index < 4; index += 1) {
      const result = await runPrivateRunnerOnce({
        serverUrl: origin,
        dataDir,
        fetchImpl: appFetch,
        policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 },
        lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
        env: { [localCredentialKey(`nexus_${connection.id}`)]: CONNECTION_TOKEN },
      });
      if (result.processed) {
        processed += 1;
        break;
      }
      if (result.pending) break;
    }
    assert.equal(processed, 1);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify(detail));
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.status, "passed");
    assert.equal(trial.workerId, "runner:nexus-private-runner");
    assert.equal(trial.canonical.trial.execution.externalExecution.sessionId, NEXUS_SESSION_ID);
    assert.equal(trial.canonical.trial.execution.atifV2.source, "native");
    assert.deepEqual(
      trial.canonical.trial.execution.atifV2.runs[0].documents.map((document: any) => document.format).sort(),
      ["events", "trajectories"],
    );
    assert.ok(Array.isArray(trial.canonical.trial.verifications));
    assert.equal(trial.canonical.trial.verifications[0].status, "passed");
    assert.equal(JSON.stringify(detail).includes(CONNECTION_TOKEN), false);

    const trajectory = (await ctx.app.inject({
      method: "GET",
      url: `${base}/runs/${run.id}/trials/${trial.id}/trajectory`,
      headers,
    })).json();
    assert.equal(trajectory.available, true);
    assert.equal(trajectory.sourceKind, "native");
    assert.equal(trajectory.trajectory.steps.length, 2);
    assert.equal(trajectory.trajectory.steps[1].tool_calls[0].function_name, "lookup_account");
    const exportResponse = await ctx.app.inject({
      method: "GET",
      url: `${base}/runs/${run.id}/trials/${trial.id}/trajectory?format=atif-v2`,
      headers,
    });
    assert.equal(exportResponse.statusCode, 200);
    assert.equal(exportResponse.body, TRAJECTORY_NDJSON.split(CONNECTION_TOKEN).join("[REDACTED]"));
    assert.equal(exportResponse.body.includes(CONNECTION_TOKEN), false);
    const sessionRequest = mock.requests.find((request) => request.method === "POST" && request.url === "/v1/sessions");
    assert.equal(sessionRequest?.body.title, `spectra:trial:${run.id}:${trial.id}`);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});
