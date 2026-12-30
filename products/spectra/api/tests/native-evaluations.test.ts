import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { as, createTestApp, session, TEST_SECRET_KEY } from "./helpers.js";
import { resolveAgentConnectionCredential, runWorkerOnce } from "../src/worker.js";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "33333333-3333-4333-8333-333333333333";
const VERSION_ID = "44444444-4444-4444-8444-444444444444";
const DEPLOYMENT_ID = "55555555-5555-4555-8555-555555555555";
const CONNECTION_TOKEN = "native-evaluation-secret-token-123456";

const REQUIREMENTS = [
  {
    id: "refund-tool",
    kind: "tool",
    label: "Refund tool",
    criteria: {
      toolId: "tool-refund",
      toolVersion: 2,
      inputSchema: {
        type: "object",
        required: ["orderId"],
        properties: { orderId: { type: "string" } },
      },
      requiredPermissions: ["refunds:write"],
      requiresApproval: true,
    },
  },
  {
    id: "policy-kb",
    kind: "knowledge",
    label: "Policy knowledge",
    criteria: { knowledgeBaseId: "kb-policy", requiredIndexVersion: 2, requiredContentRevision: "rev-2" },
  },
  {
    id: "refund-approval",
    kind: "approval_policy",
    label: "Refund approval",
    criteria: { toolName: "refund_order", action: "ask" },
  },
  {
    id: "tool-evidence",
    kind: "evidence_capability",
    label: "Tool call evidence",
    criteria: { capability: "tool_calls" },
  },
];

function trajectoryFor(runId: string): string {
  return [
    {
      type: "meta",
      meta: { schema_version: "ATIF-v2.0", document_type: "trajectories", create_time: "2026-12-21T18:00:00.000Z" },
    },
    {
      type: "session",
      session_id: SESSION_ID,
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
      trajectory_id: runId,
      session_id: SESSION_ID,
      trajectory: {
        status: "completed",
        start_time: "2026-12-21T18:00:00.000Z",
        end_time: "2026-12-21T18:00:01.000Z",
        step_count: 2,
        first_step_id: 1,
        agent: { name: "Native Test Agent", version: "3" },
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
      trajectory_id: runId,
      session_id: SESSION_ID,
      step: {
        step_id: 1,
        event_ids: ["ev-1"],
        source: "user",
        start_time: "2026-12-21T18:00:00.000Z",
        end_time: "2026-12-21T18:00:00.000Z",
        content: [{ type: "text", text: "hello" }],
      },
    },
    {
      type: "step",
      trajectory_id: runId,
      session_id: SESSION_ID,
      step: {
        step_id: 2,
        event_ids: ["ev-2", "ev-3", "ev-4"],
        source: "agent",
        start_time: "2026-12-21T18:00:00.200Z",
        end_time: "2026-12-21T18:00:00.800Z",
        model: { name: "served-model", provider: "openai" },
        content: [{ type: "text", text: "done" }],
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
        metrics: { input_tokens: 30, output_tokens: 10, cost_usd: 0.005, cost_source: "reported" },
      },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join("\n") + "\n";
}

async function startNativeMock() {
  const requests: Array<{ method: string; url: string; body: Record<string, unknown> }> = [];
  const state = {
    messages: [] as Array<Record<string, unknown>>,
    runCounter: 0,
    sessions: 0,
    configHash: "config-hash-v3",
    includeTool: true,
    knowledgeStatus: "ready",
  };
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
    const method = request.method ?? "GET";
    requests.push({ method, url, body });
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    const authorized = request.headers.authorization === `Bearer ${CONNECTION_TOKEN}`;
    if (url === "/health") return json(200, { status: "ok" });
    if (url === "/v1/auth/me") {
      if (!authorized) return json(401, { error: { message: "unauthorized" } });
      return json(200, { tenantId: "tenant-1", principalId: "principal-1", role: "owner", serverVersion: "4.0.0" });
    }
    if (!authorized) return json(401, { error: { message: "unauthorized" } });
    if (url === "/v1/agents" && method === "GET") {
      return json(200, {
        agents: [{ id: AGENT_ID, name: "Native Test Agent", latest_version: 3, latest_version_id: VERSION_ID, deployment_id: DEPLOYMENT_ID }],
      });
    }
    if (url === `/v1/agents/${AGENT_ID}` && method === "GET") {
      return json(200, {
        agent: { id: AGENT_ID, name: "Native Test Agent" },
        versions: [
          {
            id: VERSION_ID,
            version: 3,
            published: true,
            config_hash: state.configHash,
            config: {
              model: { model: "served-model" },
              toolIds: state.includeTool ? ["tool-refund"] : [],
              knowledgeBaseIds: ["kb-policy"],
            },
            bindings: state.includeTool ? [{ toolId: "tool-refund", toolVersionId: "tv-refund-2", version: 2 }] : [],
          },
          { id: "66666666-6666-4666-8666-666666666666", version: 2, published: true, config: {} },
        ],
        deployments: [
          { id: DEPLOYMENT_ID, name: "prod", version_id: VERSION_ID },
          { id: "77777777-7777-4777-8777-777777777777", name: "old", version_id: "66666666-6666-4666-8666-666666666666" },
        ],
      });
    }
    if (url === `/v1/agents/${AGENT_ID}/knowledge-bases?versionId=${VERSION_ID}` && method === "GET") {
      return json(200, {
        versionId: VERSION_ID,
        knowledgeBases: [{ kb_id: "kb-policy", name: "Policy collection", required: true }],
      });
    }
    if (url === "/v1/tools" && method === "GET") {
      return json(200, { tools: state.includeTool ? [{ id: "tool-refund", name: "refund_order", kind: "custom", source: "custom" }] : [] });
    }
    if (url === "/v1/tools/tool-refund" && method === "GET") {
      if (!state.includeTool) return json(404, { error: { message: "tool not found" } });
      return json(200, {
        tool: { id: "tool-refund", name: "refund_order", kind: "custom", source: "custom" },
        versions: [
          {
            id: "tv-refund-2",
            version: 2,
            schema: {
              type: "object",
              required: ["orderId"],
              properties: { orderId: { type: "string" } },
            },
            config: { risk: "financial", requiresApproval: true, requiredGrants: ["refunds:write"] },
          },
        ],
      });
    }
    if (url === "/v1/knowledge-bases/kb-policy" && method === "GET") {
      return json(200, {
        knowledgeBase: {
          id: "kb-policy",
          name: "Policy collection",
          status: state.knowledgeStatus,
          active_index_version: 2,
          content_revision: "rev-2",
          document_count: 3,
          chunk_count: 12,
        },
        stats: { documents: 3, chunks: 12 },
      });
    }
    if (url === "/v1/approval-policies" && method === "GET") {
      return json(200, {
        policies: [
          {
            scope_type: "agent",
            scope_id: AGENT_ID,
            mode: "custom",
            version: 1,
            rules: [{ id: "refund-ask", match: { tool: "refund_order" }, action: "ask" }],
          },
        ],
      });
    }
    if (url === "/v1/sessions" && method === "POST") {
      state.sessions += 1;
      return json(200, { sessionId: SESSION_ID, deploymentId: DEPLOYMENT_ID, activeAgentId: AGENT_ID });
    }
    if (url === `/v1/sessions/${SESSION_ID}/messages` && method === "POST") {
      state.messages.push(body);
      state.runCounter += 1;
      return json(200, { runId: `run-${state.runCounter}`, status: "completed" });
    }
    if (url === `/v1/sessions/${SESSION_ID}?limit=500` && method === "GET") {
      return json(200, {
        messages: [
          ...state.messages.map((entry) => ({ role: "user", content: String(entry.content ?? "") })),
          { role: "assistant", content: "done" },
        ],
      });
    }
    const runMatch = /^\/v1\/runs\/([^/]+)(\/trajectory\?format=atif-v2)?$/.exec(url);
    if (runMatch) {
      const runId = decodeURIComponent(runMatch[1]!);
      if (runMatch[2]) {
        response.writeHead(200, { "content-type": "application/x-ndjson" });
        response.end(trajectoryFor(runId));
        return;
      }
      if (method === "GET") {
        return json(200, {
          run: {
            id: runId,
            session_id: SESSION_ID,
            status: "completed",
            output: { output: "done" },
            input: { model: "served-model" },
          },
          events: [
            { type: "model.started", data: { turn: 1, attempt: 1 } },
            { type: "model.completed", data: { turn: 1 } },
            { type: "tool.requested", data: { callId: "call-1", toolName: "lookup_account", arguments: { account: "A-1" } } },
            { type: "tool.completed", data: { callId: "call-1", toolName: "lookup_account", result: { status: "active" }, isError: false } },
            { type: "turn.completed", data: { usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40, costUsd: 0.005, costSource: "reported" } } },
          ],
        });
      }
    }
    return json(404, { error: { message: `unexpected ${method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function createConnectionAndTarget(ctx: Awaited<ReturnType<typeof createTestApp>>, base: string, headers: Record<string, string>, baseUrl: string) {
  const connectionResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/connections/agent-servers`,
    headers,
    payload: { baseUrl, apiKey: CONNECTION_TOKEN, label: "Native mock" },
  });
  assert.equal(connectionResponse.statusCode, 201, connectionResponse.body);
  const connection = connectionResponse.json().connection;
  const targetResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: {
      name: "Native support agent",
      kind: "nexus",
      config: {
        connectionId: connection.id,
        agentId: AGENT_ID,
        versionId: VERSION_ID,
        deploymentId: DEPLOYMENT_ID,
        model: "requested-model",
        timeoutMs: 5000,
      },
    },
  });
  assert.equal(targetResponse.statusCode, 201, targetResponse.body);
  return { connection, target: targetResponse.json().target };
}

test("suite canonical requirements/tasks round-trip and legacy cases convert without losing grader options", async () => {
  const ctx = await createTestApp();
  try {
    const { workspaceId } = await session(ctx.app, "native-contract@example.com", "Native Contract");
    const headers = as("native-contract@example.com", "Native Contract");
    const base = `/api/workspaces/${workspaceId}`;

    const legacyResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Legacy suite",
        cases: [
          { id: "case-a", title: "Exact", input: "hello", expected: "Done", grader: { type: "equals", ignoreCase: false } },
          { id: "case-b", title: "Contains", input: "refund", expected: "refunded", grader: { type: "contains", value: "refund", ignoreCase: false } },
          { id: "case-c", title: "Regex", input: "ok", expected: "^ok$", grader: { type: "regex", value: "^ok$", ignoreCase: true } },
        ],
      },
    });
    assert.equal(legacyResponse.statusCode, 201, legacyResponse.body);
    const legacy = legacyResponse.json().suite;
    assert.deepEqual(legacy.requirements, []);
    assert.equal(legacy.tasks.length, 3);
    assert.deepEqual(legacy.tasks[0].graders[0], {
      label: "case-a:equals",
      type: "text",
      op: "exact",
      value: "Done",
      caseSensitive: true,
    });
    assert.deepEqual(legacy.tasks[1].graders[0], {
      label: "case-b:contains",
      type: "text",
      op: "contains",
      value: "refund",
      caseSensitive: true,
    });
    assert.deepEqual(legacy.tasks[2].graders[0], {
      label: "case-c:regex",
      type: "text",
      op: "regex",
      value: "^ok$",
      flags: "i",
    });
    assert.deepEqual(legacy.cases[0].grader, { type: "equals", ignoreCase: false });

    const tasks = [
      {
        id: "refund-task",
        title: "Refund order",
        turns: [{ content: "Look up order A-1." }, { content: "Refund it if eligible." }],
        graders: [
          { type: "text", op: "exact", value: "done", caseSensitive: false, label: "final answer" },
          { type: "tool_calls", op: "must_call", name: "lookup_account", label: "looked up account" },
        ],
        requirementIds: ["refund-tool", "policy-kb", "refund-approval", "tool-evidence"],
        referenceSolution: { finalOutput: "done" },
      },
      {
        id: "lookup-task",
        title: "Lookup only",
        turns: [{ content: "Look up order A-1." }],
        graders: [{ type: "text", op: "contains", value: "done", label: "contains done" }],
        requirementIds: ["tool-evidence"],
      },
    ];
    const updatedResponse = await ctx.app.inject({
      method: "PUT",
      url: `${base}/suites/${legacy.id}`,
      headers,
      payload: { requirements: REQUIREMENTS, tasks },
    });
    assert.equal(updatedResponse.statusCode, 200, updatedResponse.body);
    const updated = updatedResponse.json().suite;
    assert.equal(updated.version, 2);
    assert.deepEqual(updated.requirements, REQUIREMENTS);
    assert.deepEqual(updated.tasks, tasks);
    assert.equal(updated.cases.length, 2);
    assert.deepEqual(updated.cases[0].grader, { type: "equals", ignoreCase: true });

    const fetched = (await ctx.app.inject({ method: "GET", url: `${base}/suites/${legacy.id}`, headers })).json().suite;
    assert.deepEqual(fetched.requirements, REQUIREMENTS);
    assert.deepEqual(fetched.tasks, tasks);

    const revisions = (await ctx.app.inject({ method: "GET", url: `${base}/suites/${legacy.id}/revisions`, headers })).json().revisions;
    assert.ok(revisions.some((revision: any) => revision.version === 2 && revision.requirements.length === 4 && revision.tasks.length === 2));
    const legacyRevision = revisions.find((revision: any) => revision.version === 1);
    assert.ok(legacyRevision);
    const reverted = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/${legacy.id}/revert`,
      headers,
      payload: { revisionId: legacyRevision.id },
    });
    assert.equal(reverted.statusCode, 200, reverted.body);
    assert.equal(reverted.json().suite.version, 3);
    assert.deepEqual(reverted.json().suite.requirements, []);
    assert.equal(reverted.json().suite.tasks.length, 3);
    assert.deepEqual(reverted.json().suite.cases[1].grader, { type: "contains", value: "refund", ignoreCase: false });

    const duplicate = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: { name: "Bad", requirements: [REQUIREMENTS[0], REQUIREMENTS[0]], tasks: [] },
    });
    assert.equal(duplicate.statusCode, 400);
    assert.ok(duplicate.json().error.issues.some((issue: any) => /duplicate requirement id/i.test(issue.message)));

    const unknownRef = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Bad ref",
        requirements: [REQUIREMENTS[0]],
        tasks: [{ ...tasks[1], requirementIds: ["missing-requirement"] }],
      },
    });
    assert.equal(unknownRef.statusCode, 400);
    assert.ok(unknownRef.json().error.issues.some((issue: any) => /missing-requirement/.test(issue.message)));

    const contradictory = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Contradictory",
        requirements: [
          REQUIREMENTS[2],
          { id: "refund-allow", kind: "approval_policy", label: "Allow refund", criteria: { toolName: "refund_order", action: "allow" } },
        ],
        tasks: [{ ...tasks[1], requirementIds: ["refund-approval", "refund-allow"] }],
      },
    });
    assert.equal(contradictory.statusCode, 400);
    assert.ok(contradictory.json().error.issues.some((issue: any) => /contradictory approval/i.test(issue.message)));

    const preview = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/preview`,
      headers,
      payload: { name: "Preview", requirements: REQUIREMENTS, tasks },
    });
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().ok, true);
    assert.equal(preview.json().trialIds.length, 2);
    assert.match(preview.json().suiteHash, /^[a-f0-9]{64}$/);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
  }
});

test("native readiness reports ready, missing and unverified requirements and exposes inspected resources", async () => {
  const mock = await startNativeMock();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "native-ready@example.com", "Native Ready");
    const headers = as("native-ready@example.com", "Native Ready");
    const base = `/api/workspaces/${workspaceId}`;
    const { connection, target } = await createConnectionAndTarget(ctx, base, headers, mock.baseUrl);

    const resourcesResponse = await ctx.app.inject({ method: "GET", url: `${base}/targets/${target.id}/resources`, headers });
    assert.equal(resourcesResponse.statusCode, 200, resourcesResponse.body);
    const resources = resourcesResponse.json();
    assert.equal(resources.resolution.resolved, true);
    assert.equal(resources.deployment.versionId, VERSION_ID);
    assert.equal(resources.resources.tools[0].toolId, "tool-refund");
    assert.equal(resources.resources.knowledge[0].knowledgeBaseId, "kb-policy");
    assert.equal(resources.resources.approvalPolicies.length, 1);
    assert.ok(resources.resources.evidenceCapabilities.some((entry: any) => entry.id === "tool_calls"));
    assert.equal(JSON.stringify(resources).includes(CONNECTION_TOKEN), false);

    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Ready suite",
          requirements: REQUIREMENTS,
          tasks: [
            {
              id: "refund-task",
              title: "Refund",
              turns: [{ content: "Refund order A-1" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: REQUIREMENTS.map((requirement) => requirement.id),
            },
            {
              id: "lookup-task",
              title: "Lookup",
              turns: [{ content: "Look up A-1" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["tool-evidence"],
            },
          ],
        },
      })
    ).json().suite;

    const readyResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/${suite.id}/readiness`,
      headers,
      payload: { targetId: target.id },
    });
    assert.equal(readyResponse.statusCode, 200, readyResponse.body);
    const ready = readyResponse.json().readiness;
    assert.equal(ready.status, "ready");
    assert.equal(ready.deployment.versionId, VERSION_ID);
    assert.equal(ready.deployment.agentName, "Native Test Agent");
    assert.deepEqual(ready.requirements.map((entry: any) => entry.status), ["ready", "ready", "ready", "ready"]);
    assert.deepEqual(ready.eligibleTaskIds.sort(), ["lookup-task", "refund-task"]);
    assert.deepEqual(ready.blockedTaskIds, []);

    const missingSuite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Missing tool",
          requirements: [
            { id: "missing-tool", kind: "tool", label: "Missing refund tool", criteria: { toolId: "tool-missing" } },
          ],
          tasks: [
            {
              id: "blocked-refund",
              title: "Blocked refund",
              turns: [{ content: "Refund" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["missing-tool"],
            },
          ],
        },
      })
    ).json().suite;
    const draftResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/readiness`,
      headers,
      payload: { targetId: target.id, suite: { name: "Draft", requirements: missingSuite.requirements, tasks: missingSuite.tasks } },
    });
    assert.equal(draftResponse.statusCode, 200, draftResponse.body);
    const draftReadiness = draftResponse.json().readiness;
    assert.equal(draftReadiness.status, "blocked");
    assert.equal(draftReadiness.requirements[0].status, "missing");
    assert.deepEqual(draftReadiness.blockedTaskIds, ["blocked-refund"]);
    assert.ok(draftReadiness.blockers.some((blocker: any) => blocker.requirementId === "missing-tool"));

    const missingSaved = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/${missingSuite.id}/readiness`,
      headers,
      payload: { targetId: target.id },
    });
    assert.equal(missingSaved.statusCode, 200, missingSaved.body);
    assert.equal(missingSaved.json().readiness.requirements[0].status, "missing");

    // Revoking the connection makes readiness unverified rather than silently ready.
    await ctx.app.inject({ method: "DELETE", url: `${base}/connections/${connection.id}`, headers });
    const unverifiedResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/${suite.id}/readiness`,
      headers,
      payload: { targetId: target.id },
    });
    assert.equal(unverifiedResponse.statusCode, 200, unverifiedResponse.body);
    const unverified = unverifiedResponse.json().readiness;
    assert.equal(unverified.status, "blocked");
    assert.ok(unverified.requirements.every((entry: any) => entry.status === "unverified"));
    assert.ok(unverified.blockers.some((blocker: any) => blocker.code === "CONNECTION_UNAVAILABLE"));
    assert.ok(unverified.unverified.length > 0);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("native worker executes canonical multi-turn tasks with multiple evidence-backed graders", async () => {
  const mock = await startNativeMock();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "native-run@example.com", "Native Run");
    const headers = as("native-run@example.com", "Native Run");
    const base = `/api/workspaces/${workspaceId}`;
    const { connection, target } = await createConnectionAndTarget(ctx, base, headers, mock.baseUrl);

    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Native execution suite",
          requirements: REQUIREMENTS,
          tasks: [
            {
              id: "refund-task",
              title: "Refund order",
              turns: [{ content: "Look up order A-1." }, { content: "Refund order A-1." }],
              graders: [
                { type: "text", op: "exact", value: "done", caseSensitive: false, label: "final answer" },
                { type: "tool_calls", op: "must_call", name: "lookup_account", label: "lookup evidence" },
              ],
              requirementIds: REQUIREMENTS.map((requirement) => requirement.id),
            },
          ],
        },
      })
    ).json().suite;

    const submitted = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    assert.equal(run.admission.admitted, true);
    assert.equal(run.admission.readiness.status, "ready");
    assert.equal(run.pinnedResources.deployment.versionId, VERSION_ID);
    assert.deepEqual(run.executedTaskIds, ["refund-task"]);
    assert.equal(run.coverage.complete, true);

    const secretKey = Buffer.from(TEST_SECRET_KEY, "hex");
    const workerOptions = {
      store: ctx.store,
      policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 },
      evidenceStore: ctx.evidenceStore,
      workerId: "native-worker",
      resolveConnection: (workspaceIdValue: string, connectionId: string) =>
        resolveAgentConnectionCredential(ctx.store, secretKey, workspaceIdValue, connectionId),
    };
    let executed = 0;
    while (await runWorkerOnce(workerOptions)) executed += 1;
    assert.equal(executed, 1);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.run.executionRecheck.status, "ready");
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.taskId, "refund-task");
    assert.equal(trial.status, "passed");
    assert.equal(trial.passed, true);
    assert.equal(trial.grades.length, 2);
    assert.deepEqual(trial.grades.map((grade: any) => grade.graderType), ["text", "tool_calls"]);
    assert.ok(trial.grades.every((grade: any) => grade.status === "passed" && grade.passed === true));
    assert.ok(trial.grades.every((grade: any) => grade.evidence && typeof grade.evidence === "object"));
    assert.equal(trial.canonical.engineVersion, "0.2.0");
    assert.equal(trial.canonical.trial.grades.length, 2);
    assert.equal(trial.canonical.trial.execution.externalExecution.sessionId, SESSION_ID);
    assert.equal(trial.canonical.trial.execution.atifV2.source, "native");
    assert.equal(JSON.stringify(detail).includes(CONNECTION_TOKEN), false);

    assert.equal(mock.state.sessions, 1, "both turns share one isolated trial session");
    assert.equal(mock.state.messages.length, 2);
    assert.equal(mock.state.messages[0]?.content, "Look up order A-1.");
    assert.equal(mock.state.messages[1]?.content, "Refund order A-1.");
    assert.equal(mock.state.messages[0]?.idempotencyKey, `spectra:trial:${run.id}:${trial.id}:turn:0`);
    assert.equal(mock.state.messages[1]?.idempotencyKey, `spectra:trial:${run.id}:${trial.id}:turn:1`);
    const sessionRequest = mock.requests.find((request) => request.method === "POST" && request.url === "/v1/sessions");
    assert.equal(sessionRequest?.body.title, `spectra:trial:${run.id}:${trial.id}`);
    assert.equal(sessionRequest?.body.deploymentId, DEPLOYMENT_ID);
    assert.equal(sessionRequest?.body.memoryTemporary, true);
    assert.ok(connection);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});


test("native submission enforces readiness, supports explicit partial execution, and rejects empty eligible selections", async () => {
  const mock = await startNativeMock();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "native-partial@example.com", "Native Partial");
    const headers = as("native-partial@example.com", "Native Partial");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createConnectionAndTarget(ctx, base, headers, mock.baseUrl);

    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Partial readiness suite",
          requirements: [
            { id: "missing-tool", kind: "tool", label: "Missing tool", criteria: { toolId: "tool-missing" } },
            REQUIREMENTS[3],
          ],
          tasks: [
            {
              id: "blocked-task",
              title: "Blocked task",
              turns: [{ content: "Use the missing tool" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["missing-tool"],
            },
            {
              id: "ready-task",
              title: "Ready task",
              turns: [{ content: "Say done" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["tool-evidence"],
            },
          ],
        },
      })
    ).json().suite;

    const rejected = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(rejected.statusCode, 409, rejected.body);
    assert.equal(rejected.json().error.code, "READINESS_BLOCKED");
    assert.equal(rejected.json().error.readiness.status, "blocked");
    assert.ok(rejected.json().error.blockers.some((blocker: any) => blocker.requirementId === "missing-tool"));
    assert.equal((await ctx.store.listRuns(workspaceId, 50)).length, 0);

    const partial = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id, allowPartial: true },
    });
    assert.equal(partial.statusCode, 201, partial.body);
    const run = partial.json().run;
    assert.deepEqual(run.requestedTaskIds, ["blocked-task", "ready-task"]);
    assert.deepEqual(run.executedTaskIds, ["ready-task"]);
    assert.equal(run.skippedTasks.length, 1);
    assert.equal(run.skippedTasks[0].taskId, "blocked-task");
    assert.equal(run.skippedTasks[0].status, "blocked");
    assert.ok(run.skippedTasks[0].reasons.some((reason: any) => reason.requirementId === "missing-tool"));
    assert.deepEqual(run.coverage, {
      selected: 2,
      executed: 1,
      skipped: 1,
      complete: false,
      skippedTaskIds: ["blocked-task"],
    });
    assert.equal(run.admission.admitted, true);
    assert.equal(run.admission.readiness.status, "blocked");

    const secretKey = Buffer.from(TEST_SECRET_KEY, "hex");
    const workerOptions = {
      store: ctx.store,
      policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 },
      evidenceStore: ctx.evidenceStore,
      workerId: "native-partial-worker",
      resolveConnection: (workspaceIdValue: string, connectionId: string) =>
        resolveAgentConnectionCredential(ctx.store, secretKey, workspaceIdValue, connectionId),
    };
    while (await runWorkerOnce(workerOptions)) {
      // drain
    }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.run.passRate, 1, "skipped tasks are excluded from the executed-task score");
    assert.equal(detail.run.coverage.complete, false);
    assert.equal(detail.trials.length, 1);
    assert.equal(detail.trials[0].taskId, "ready-task");
    assert.equal(detail.trials[0].status, "passed");

    const allBlockedSuite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "All blocked suite",
          requirements: [{ id: "missing-tool", kind: "tool", label: "Missing tool", criteria: { toolId: "tool-missing" } }],
          tasks: [
            {
              id: "only-blocked",
              title: "Only blocked",
              turns: [{ content: "blocked" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["missing-tool"],
            },
          ],
        },
      })
    ).json().suite;
    const noEligible = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: allBlockedSuite.id, targetId: target.id, allowPartial: true },
    });
    assert.equal(noEligible.statusCode, 409, noEligible.body);
    assert.equal(noEligible.json().error.code, "NO_ELIGIBLE_TASKS");
    assert.equal(noEligible.json().error.readiness.status, "blocked");
    assert.equal((await ctx.store.listRuns(workspaceId, 50)).length, 1);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("native worker rechecks queued readiness and rejects a changed deployment binding before invoking the agent", async () => {
  const mock = await startNativeMock();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "native-recheck@example.com", "Native Recheck");
    const headers = as("native-recheck@example.com", "Native Recheck");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createConnectionAndTarget(ctx, base, headers, mock.baseUrl);
    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Recheck suite",
          requirements: [REQUIREMENTS[0]],
          tasks: [
            {
              id: "refund-task",
              title: "Refund order",
              turns: [{ content: "Refund order A-1" }],
              graders: [{ type: "text", op: "contains", value: "done" }],
              requirementIds: ["refund-tool"],
            },
          ],
        },
      })
    ).json().suite;
    const submitted = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    assert.equal(run.admission.readiness.status, "ready");

    // Deployment configuration changes while the run is queued.
    mock.state.configHash = "config-hash-v4";
    mock.state.includeTool = false;
    const secretKey = Buffer.from(TEST_SECRET_KEY, "hex");
    let executed = 0;
    while (
      await runWorkerOnce({
        store: ctx.store,
        policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 },
        evidenceStore: ctx.evidenceStore,
        workerId: "native-recheck-worker",
        resolveConnection: (workspaceIdValue, connectionId) =>
          resolveAgentConnectionCredential(ctx.store, secretKey, workspaceIdValue, connectionId),
      })
    ) {
      executed += 1;
    }
    assert.equal(executed, 1);
    assert.equal(mock.state.sessions, 0, "agent session must not be created after readiness changed");
    assert.equal(mock.requests.some((request) => request.method === "POST" && request.url === "/v1/sessions"), false);
    assert.equal(mock.requests.some((request) => request.method === "POST" && request.url.includes("/messages")), false);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "failed");
    assert.equal(detail.run.executionRecheck.status, "changed");
    assert.ok(detail.run.executionRecheck.reasons.length > 0);
    assert.equal(detail.run.executionRecheck.deployment.configHash, "config-hash-v4");
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.status, "error");
    assert.equal(trial.errorKind, "setup");
    assert.equal(trial.setupError.code, "readiness_changed");
    assert.match(trial.error, /readiness_changed/);
    assert.ok(trial.grades.length === 0);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});
