import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { as, createTestApp, session, TEST_SECRET_KEY, type TestContext } from "./helpers.js";
import { resolveAgentConnectionCredential, runWorkerOnce } from "../src/worker.js";

const SESSION_ID = "11111111-1111-4111-8111-111111111111";
const AGENT_ID = "33333333-3333-4333-8333-333333333333";
const VERSION_ID = "44444444-4444-4444-8444-444444444444";
const PREVIOUS_VERSION_ID = "66666666-6666-4666-8666-666666666666";
const DEPLOYMENT_ID = "55555555-5555-4555-8555-555555555555";
const PREVIOUS_DEPLOYMENT_ID = "77777777-7777-4777-8777-777777777777";
const CONNECTION_TOKEN = "native-admission-secret-token-123456";

const READY_REQUIREMENTS = [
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
        properties: {
          orderId: { type: "string" },
          reason: { type: "string" },
        },
      },
      requiredPermissions: ["refunds:write"],
      requiresApproval: true,
    },
  },
  {
    id: "policy-kb",
    kind: "knowledge",
    label: "Policy knowledge",
    criteria: { knowledgeBaseId: "kb-policy", requiredIndexVersion: 2 },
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

const REFUND_TASK = {
  id: "refund-task",
  title: "Refund order",
  description: "Checks the final answer, tool call and approval wait together.",
  tags: ["support", "refund"],
  turns: [
    { content: "Look up order A-1." },
    { content: "Refund order A-1 after approval.", approvalPolicy: "ask" as const },
  ],
  graders: [
    { type: "text", op: "exact", value: "done", caseSensitive: false, label: "final answer" },
    { type: "tool_calls", op: "must_call", name: "refund_order", requireSuccess: true, label: "refund tool called" },
    { type: "approval_behavior", expected: "waited", tool: "refund_order", label: "approval wait" },
  ],
  requirementIds: ["refund-tool", "policy-kb", "refund-approval", "tool-evidence"],
  referenceSolution: { finalOutput: "done" },
};

interface MockRequest {
  method: string;
  url: string;
  body: Record<string, unknown>;
}

interface MockNativeState {
  deploymentVersionId: string;
  kbStatus: string;
  kbIndexVersion: number;
  approvalMode: string;
  approvalRules: Array<Record<string, unknown>>;
  toolConfig: Record<string, unknown>;
  toolSchema: Record<string, unknown>;
  runToolName: string;
  sessions: number;
  messages: Array<Record<string, unknown>>;
  runCounter: number;
}

function trajectoryNdjson(runId: string, toolName: string): string {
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
        agent: { name: "Support Agent", version: "3" },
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
        content: [{ type: "text", text: "Support request" }],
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
            name: toolName,
            arguments: { orderId: "A-1" },
            output: [{ type: "data", data: { status: "ok", note: CONNECTION_TOKEN } }],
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

function eventsNdjson(runId: string): string {
  return [
    {
      type: "meta",
      meta: { schema_version: "ATIF-v2.0", document_type: "events", create_time: "2026-12-21T18:00:00.000Z" },
    },
    {
      type: "event",
      trajectory_id: runId,
      session_id: SESSION_ID,
      event: {
        event_id: "ev-1",
        timestamp: "2026-12-21T18:00:00.000Z",
        seq: 1,
        step: { source: "user", content: [{ type: "text", text: "Support request" }] },
      },
    },
  ]
    .map((record) => JSON.stringify(record))
    .join("\n") + "\n";
}

async function startNativeAgentServer() {
  const requests: MockRequest[] = [];
  const state: MockNativeState = {
    deploymentVersionId: VERSION_ID,
    kbStatus: "ready",
    kbIndexVersion: 2,
    approvalMode: "custom",
    approvalRules: [{ id: "refund-ask", match: { tool: "refund_order" }, action: "ask" }],
    toolConfig: {
      source: "custom",
      risk: "financial",
      requiresApproval: true,
      requiredGrants: ["refunds:write"],
    },
    toolSchema: {
      type: "object",
      required: ["orderId"],
      properties: { orderId: { type: "string" }, reason: { type: "string" } },
    },
    runToolName: "lookup_account",
    sessions: 0,
    messages: [],
    runCounter: 0,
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
    const parsed = new URL(url, "http://127.0.0.1");
    const pathname = parsed.pathname;
    const json = (status: number, payload: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(JSON.stringify(payload));
    };
    const authorized = request.headers.authorization === `Bearer ${CONNECTION_TOKEN}`;
    if (pathname === "/health") return json(200, { status: "ok" });
    if (pathname === "/v1/auth/me") {
      if (!authorized) return json(401, { error: { message: "unauthorized" } });
      return json(200, { tenantId: "tenant-1", principalId: "principal-1", role: "owner", serverVersion: "4.0.0" });
    }
    if (!authorized) return json(401, { error: { message: "unauthorized" } });

    if (pathname === "/v1/agents" && method === "GET") {
      return json(200, {
        agents: [
          {
            id: AGENT_ID,
            name: "Support Agent",
            latest_version: 3,
            latest_version_id: VERSION_ID,
            deployment_id: DEPLOYMENT_ID,
          },
        ],
      });
    }
    if (pathname === `/v1/agents/${AGENT_ID}` && method === "GET") {
      return json(200, {
        agent: { id: AGENT_ID, name: "Support Agent" },
        versions: [
          {
            id: VERSION_ID,
            version: 3,
            published: true,
            config_hash: "config-hash-v3",
            config: {
              model: { model: "served-model" },
              toolIds: ["tool-refund"],
              knowledgeBaseIds: ["kb-policy"],
            },
            bindings: [{ toolId: "tool-refund", toolVersionId: "tv-refund-2", version: 2 }],
          },
          {
            id: PREVIOUS_VERSION_ID,
            version: 2,
            published: true,
            config_hash: "config-hash-v2",
            config: { model: { model: "served-model-v2" } },
            bindings: [],
          },
        ],
        deployments: [
          { id: DEPLOYMENT_ID, name: "production", version_id: state.deploymentVersionId },
          { id: PREVIOUS_DEPLOYMENT_ID, name: "previous", version_id: PREVIOUS_VERSION_ID },
        ],
      });
    }
    if (pathname === `/v1/agents/${AGENT_ID}/knowledge-bases` && method === "GET") {
      const versionId = parsed.searchParams.get("versionId");
      if (versionId !== VERSION_ID) return json(200, { versionId, knowledgeBases: [] });
      return json(200, {
        versionId,
        knowledgeBases: [{ kb_id: "kb-policy", name: "Policy collection", required: true }],
      });
    }
    if (pathname === "/v1/tools" && method === "GET") {
      return json(200, {
        tools: [
          {
            id: "tool-refund",
            name: "refund_order",
            kind: "custom",
            source: "custom",
            latest_version: 2,
          },
        ],
      });
    }
    if (pathname === "/v1/tools/tool-refund" && method === "GET") {
      return json(200, {
        tool: { id: "tool-refund", name: "refund_order", kind: "custom", source: "custom" },
        versions: [
          {
            id: "tv-refund-2",
            version: 2,
            schema: state.toolSchema,
            config: state.toolConfig,
          },
        ],
      });
    }
    if (pathname === "/v1/knowledge-bases/kb-policy" && method === "GET") {
      return json(200, {
        knowledgeBase: {
          id: "kb-policy",
          name: "Policy collection",
          status: state.kbStatus,
          active_index_version: state.kbIndexVersion,
          document_count: 3,
          chunk_count: 12,
        },
        stats: { documents: 3, chunks: 12 },
      });
    }
    if (pathname === "/v1/approval-policies" && method === "GET") {
      return json(200, {
        policies: [
          {
            scope_type: "agent",
            scope_id: AGENT_ID,
            mode: state.approvalMode,
            version: 1,
            rules: state.approvalRules,
          },
        ],
      });
    }
    if (pathname === "/v1/sessions" && method === "POST") {
      state.sessions += 1;
      return json(200, { sessionId: SESSION_ID, deploymentId: DEPLOYMENT_ID, activeAgentId: AGENT_ID });
    }
    if (pathname === `/v1/sessions/${SESSION_ID}/messages` && method === "POST") {
      state.messages.push(body);
      state.runCounter += 1;
      return json(200, { runId: `run-${state.runCounter}`, status: "completed" });
    }
    if (pathname === `/v1/sessions/${SESSION_ID}` && method === "GET") {
      return json(200, {
        messages: [
          ...state.messages.map((entry) => ({ role: "user", content: String(entry.content ?? "") })),
          { role: "assistant", content: "done" },
        ],
      });
    }
    if (pathname === "/v1/approvals" && method === "GET") {
      return json(200, { approvals: [] });
    }
    const runDetailMatch = /^\/v1\/runs\/([^/]+)$/.exec(pathname);
    if (runDetailMatch && method === "GET") {
      const runId = decodeURIComponent(runDetailMatch[1]!);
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
          {
            type: "tool.requested",
            data: { callId: "call-1", toolName: state.runToolName, arguments: { orderId: "A-1" } },
          },
          {
            type: "tool.completed",
            data: {
              callId: "call-1",
              toolName: state.runToolName,
              result: { status: "ok", note: CONNECTION_TOKEN },
              isError: false,
            },
          },
          {
            type: "turn.completed",
            data: {
              usage: { inputTokens: 30, outputTokens: 10, totalTokens: 40, costUsd: 0.005, costSource: "reported" },
            },
          },
        ],
      });
    }
    const trajectoryMatch = /^\/v1\/runs\/([^/]+)\/trajectory$/.exec(pathname);
    if (trajectoryMatch && method === "GET") {
      const runId = decodeURIComponent(trajectoryMatch[1]!);
      const format = parsed.searchParams.get("format");
      response.writeHead(200, { "content-type": "application/x-ndjson" });
      response.end(format === "atif-v2-events" ? eventsNdjson(runId) : trajectoryNdjson(runId, state.runToolName));
      return;
    }
    return json(404, { error: { message: `unexpected ${method} ${url}` } });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("mock agent server port missing");
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    state,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

async function createNativeTarget(ctx: TestContext, base: string, headers: Record<string, string>, baseUrl: string) {
  const connectionResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/connections/agent-servers`,
    headers,
    payload: { baseUrl, apiKey: CONNECTION_TOKEN, label: "Support Agent Server" },
  });
  assert.equal(connectionResponse.statusCode, 201, connectionResponse.body);
  const connection = connectionResponse.json().connection;
  const targetResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: {
      name: "Support Agent",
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
  return { connection, target: targetResponse.json().target as Record<string, any> };
}

async function drainWorker(ctx: TestContext) {
  const secretKey = Buffer.from(TEST_SECRET_KEY, "hex");
  let executed = 0;
  while (
    await runWorkerOnce({
      store: ctx.store,
      policy: { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 },
      evidenceStore: ctx.evidenceStore,
      workerId: "native-admission-worker",
      resolveConnection: (workspaceId, connectionId) =>
        resolveAgentConnectionCredential(ctx.store, secretKey, workspaceId, connectionId),
    })
  ) {
    executed += 1;
  }
  return executed;
}

test("canonical requirements, task references and multiple graders persist through write, read, edit and readiness inspection", async () => {
  const mock = await startNativeAgentServer();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "admission-canonical@example.com", "Admission Canonical");
    const headers = as("admission-canonical@example.com", "Admission Canonical");
    const base = `/api/workspaces/${workspaceId}`;
    const { connection, target } = await createNativeTarget(ctx, base, headers, mock.baseUrl);
    assert.equal(JSON.stringify(connection).includes(CONNECTION_TOKEN), false);

    const policyTask = {
      id: "policy-answer",
      title: "Policy answer",
      tags: ["support"],
      turns: [{ content: "What is the refund policy?" }],
      graders: [
        { type: "text", op: "contains", value: "done", label: "policy answer" },
        { type: "transcript_limits", maxTurns: 2, label: "turn budget" },
      ],
      requirementIds: ["policy-kb", "tool-evidence"],
    };
    const createResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Native support suite",
        description: "Canonical persistence check",
        requirements: READY_REQUIREMENTS,
        tasks: [REFUND_TASK, policyTask],
      },
    });
    assert.equal(createResponse.statusCode, 201, createResponse.body);
    const created = createResponse.json().suite;
    assert.equal(created.version, 1);
    assert.deepEqual(created.requirements, READY_REQUIREMENTS);
    assert.deepEqual(created.tasks, [REFUND_TASK, policyTask]);
    assert.deepEqual(created.cases.map((entry: any) => entry.id), ["refund-task", "policy-answer"]);

    const fetched = (await ctx.app.inject({ method: "GET", url: `${base}/suites/${created.id}`, headers })).json().suite;
    assert.deepEqual(fetched.requirements, READY_REQUIREMENTS);
    assert.deepEqual(fetched.tasks, [REFUND_TASK, policyTask]);

    const updatedRefundTask = {
      ...REFUND_TASK,
      graders: [
        ...REFUND_TASK.graders,
        { type: "transcript_limits", maxTurns: 4, maxCostUsd: 1, label: "execution budget" },
      ],
    };
    const updateResponse = await ctx.app.inject({
      method: "PUT",
      url: `${base}/suites/${created.id}`,
      headers,
      payload: {
        name: "Native support suite v2",
        expectedVersion: 1,
        requirements: READY_REQUIREMENTS,
        tasks: [updatedRefundTask, policyTask],
      },
    });
    assert.equal(updateResponse.statusCode, 200, updateResponse.body);
    const updated = updateResponse.json().suite;
    assert.equal(updated.version, 2);
    assert.deepEqual(updated.requirements, READY_REQUIREMENTS);
    assert.deepEqual(updated.tasks, [updatedRefundTask, policyTask]);
    assert.equal(updated.tasks[0].graders.length, 4);
    assert.deepEqual(updated.tasks[0].requirementIds, REFUND_TASK.requirementIds);

    const revisions = (await ctx.app.inject({ method: "GET", url: `${base}/suites/${created.id}/revisions`, headers })).json().revisions;
    const revisionV1 = revisions.find((entry: any) => entry.version === 1);
    const revisionV2 = revisions.find((entry: any) => entry.version === 2);
    assert.ok(revisionV1);
    assert.ok(revisionV2);
    assert.equal(revisionV1.tasks[0].graders.length, 3);
    assert.equal(revisionV2.tasks[0].graders.length, 4);
    assert.deepEqual(revisionV2.requirements, READY_REQUIREMENTS);

    const readinessResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites/${created.id}/readiness`,
      headers,
      payload: { targetId: target.id },
    });
    assert.equal(readinessResponse.statusCode, 200, readinessResponse.body);
    const readiness = readinessResponse.json().readiness;
    assert.equal(readiness.status, "ready");
    assert.equal(readiness.suiteVersion, 2);
    assert.equal(readiness.deployment.versionId, VERSION_ID);
    assert.equal(readiness.deployment.deploymentId, DEPLOYMENT_ID);
    assert.equal(readiness.deployment.configHash, "config-hash-v3");
    assert.deepEqual(readiness.requirements.map((entry: any) => entry.status), ["ready", "ready", "ready", "ready"]);
    assert.deepEqual(readiness.eligibleTaskIds.sort(), ["policy-answer", "refund-task"]);
    assert.deepEqual(readiness.blockedTaskIds, []);

    const resourcesResponse = await ctx.app.inject({
      method: "GET",
      url: `${base}/targets/${target.id}/resources`,
      headers,
    });
    assert.equal(resourcesResponse.statusCode, 200, resourcesResponse.body);
    const resources = resourcesResponse.json();
    assert.equal(resources.resolution.resolved, true);
    assert.equal(resources.deployment.versionId, VERSION_ID);
    assert.equal(resources.deployment.agentName, "Support Agent");
    assert.equal(resources.deployment.agentVersion, 3);
    const tool = resources.resources.tools.find((entry: any) => entry.toolId === "tool-refund");
    assert.ok(tool);
    assert.equal(tool.name, "refund_order");
    assert.equal(tool.version, 2);
    assert.equal(tool.detailVerified, true);
    assert.equal(tool.schemaVerified, true);
    assert.deepEqual(tool.requiredPermissions, ["refunds:write"]);
    assert.equal(tool.requiresApproval, true);
    const knowledge = resources.resources.knowledge.find((entry: any) => entry.knowledgeBaseId === "kb-policy");
    assert.ok(knowledge);
    assert.equal(knowledge.attached, true);
    assert.equal(knowledge.status, "ready");
    assert.equal(knowledge.activeIndexVersion, 2);
    assert.ok(resources.resources.approvalPolicies.length >= 1);
    const capabilityIds = resources.resources.evidenceCapabilities.map((entry: any) => entry.id);
    assert.ok(capabilityIds.includes("tool_calls"));
    assert.ok(capabilityIds.includes("approval_events"));
    assert.equal(resources.unverified.length, 0);
    assert.equal(JSON.stringify(resources).includes(CONNECTION_TOKEN), false);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("direct run submission blocks missing resources, allowPartial records skipped coverage, and empty eligible selection is rejected", async () => {
  const mock = await startNativeAgentServer();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "admission-partial@example.com", "Admission Partial");
    const headers = as("admission-partial@example.com", "Admission Partial");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createNativeTarget(ctx, base, headers, mock.baseUrl);

    const requirements = [
      { id: "policy-kb", kind: "knowledge", label: "Policy knowledge", criteria: { knowledgeBaseId: "kb-policy", requiredIndexVersion: 2 } },
      { id: "tool-evidence", kind: "evidence_capability", label: "Tool call evidence", criteria: { capability: "tool_calls" } },
      { id: "missing-refund-tool", kind: "tool", label: "Refund tool", criteria: { toolId: "tool-missing" } },
    ];
    const tasks = [
      {
        id: "policy-answer",
        title: "Policy answer",
        turns: [{ content: "What is the refund policy?" }],
        graders: [{ type: "text", op: "contains", value: "done", label: "policy answer" }],
        requirementIds: ["policy-kb", "tool-evidence"],
      },
      {
        id: "refund-task",
        title: "Refund order",
        turns: [{ content: "Refund order A-1." }],
        graders: [{ type: "text", op: "exact", value: "done", caseSensitive: false, label: "refund answer" }],
        requirementIds: ["missing-refund-tool", "tool-evidence"],
      },
    ];
    const suiteResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: { name: "Partial support suite", requirements, tasks },
    });
    assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
    const suite = suiteResponse.json().suite;

    const blocked = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(blocked.statusCode, 409, blocked.body);
    const blockedError = blocked.json().error;
    assert.equal(blockedError.code, "READINESS_BLOCKED");
    assert.ok(blockedError.readiness);
    assert.equal(blockedError.readiness.status, "blocked");
    assert.deepEqual(blockedError.readiness.eligibleTaskIds, ["policy-answer"]);
    assert.deepEqual(blockedError.readiness.blockedTaskIds, ["refund-task"]);
    const missingRequirement = blockedError.readiness.requirements.find((entry: any) => entry.requirementId === "missing-refund-tool");
    assert.equal(missingRequirement.status, "missing");
    assert.deepEqual(missingRequirement.taskIds, ["refund-task"]);
    assert.ok(
      blockedError.blockers.some(
        (entry: any) =>
          entry.code === "REQUIREMENT_MISSING" &&
          entry.requirementId === "missing-refund-tool" &&
          Array.isArray(entry.taskIds) &&
          entry.taskIds.includes("refund-task"),
      ),
    );
    assert.equal((await ctx.app.inject({ method: "GET", url: `${base}/runs`, headers })).json().runs.length, 0);

    const partialResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id, allowPartial: true },
    });
    assert.equal(partialResponse.statusCode, 201, partialResponse.body);
    const run = partialResponse.json().run;
    assert.deepEqual(run.requestedTaskIds, ["policy-answer", "refund-task"]);
    assert.deepEqual(run.executedTaskIds, ["policy-answer"]);
    assert.deepEqual(run.coverage, {
      selected: 2,
      executed: 1,
      skipped: 1,
      complete: false,
      skippedTaskIds: ["refund-task"],
    });
    assert.equal(run.skippedTasks.length, 1);
    assert.equal(run.skippedTasks[0].taskId, "refund-task");
    assert.equal(run.skippedTasks[0].status, "blocked");
    assert.ok(
      run.skippedTasks[0].reasons.some(
        (reason: any) => reason.code === "REQUIREMENT_MISSING" && reason.requirementId === "missing-refund-tool",
      ),
    );
    assert.equal(run.admission.admitted, true);
    assert.equal(run.admission.readiness.status, "blocked");
    assert.deepEqual(run.admission.originalTaskIds, ["policy-answer", "refund-task"]);
    assert.deepEqual(run.admission.executedTaskIds, ["policy-answer"]);
    assert.equal(run.pinnedResources.deployment.versionId, VERSION_ID);
    assert.equal(run.pinnedResources.deployment.deploymentId, DEPLOYMENT_ID);
    assert.deepEqual(run.suiteSnapshot.requirements, requirements);
    assert.deepEqual(run.suiteSnapshot.tasks, tasks);

    const queuedDetail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(queuedDetail.trials.length, 1);
    assert.equal(queuedDetail.trials[0].taskId, "policy-answer");
    assert.equal(queuedDetail.trials[0].caseId, "policy-answer");

    const executed = await drainWorker(ctx);
    assert.equal(executed, 1);
    assert.equal(mock.state.sessions, 1);
    assert.equal(mock.state.messages.length, 1);
    assert.equal(mock.state.messages[0]?.content, "What is the refund policy?");

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.deepEqual(detail.run.coverage, run.coverage);
    assert.equal(detail.run.completedCases, 1);
    assert.equal(detail.run.passedCases, 1);
    assert.equal(detail.run.passRate, 1);
    assert.equal(detail.trials.length, 1);
    assert.equal(detail.trials[0].taskId, "policy-answer");
    assert.equal(detail.trials[0].status, "passed");
    assert.equal(detail.trials[0].passed, true);
    assert.equal(JSON.stringify(detail).includes(CONNECTION_TOKEN), false);

    const blockedOnlySuite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Blocked only suite",
          requirements: [requirements[2]],
          tasks: [{ ...tasks[1], requirementIds: ["missing-refund-tool"] }],
        },
      })
    ).json().suite;
    const noEligible = await ctx.app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: blockedOnlySuite.id, targetId: target.id, allowPartial: true },
    });
    assert.equal(noEligible.statusCode, 409, noEligible.body);
    const noEligibleError = noEligible.json().error;
    assert.equal(noEligibleError.code, "NO_ELIGIBLE_TASKS");
    assert.equal(noEligibleError.readiness.status, "blocked");
    assert.deepEqual(noEligibleError.readiness.eligibleTaskIds, []);
    assert.deepEqual(noEligibleError.readiness.blockedTaskIds, ["refund-task"]);
    assert.ok(noEligibleError.blockers.some((entry: any) => entry.requirementId === "missing-refund-tool"));
    assert.equal((await ctx.app.inject({ method: "GET", url: `${base}/runs`, headers })).json().runs.length, 1);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("queued native run rejects a changed resource binding at execution start without creating an agent session", async () => {
  const mock = await startNativeAgentServer();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "admission-recheck@example.com", "Admission Recheck");
    const headers = as("admission-recheck@example.com", "Admission Recheck");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createNativeTarget(ctx, base, headers, mock.baseUrl);

    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Recheck suite",
          requirements: READY_REQUIREMENTS,
          tasks: [
            {
              ...REFUND_TASK,
              turns: [{ content: "Look up order A-1." }],
              graders: [{ type: "text", op: "contains", value: "done", label: "final answer" }],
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
    assert.equal(run.pinnedResources.resources.knowledge[0].activeIndexVersion, 2);
    const requestCountBeforeWorker = mock.requests.length;

    // The knowledge collection is reindexed after the job was admitted, so the
    // pinned index revision no longer matches the deployed resource.
    mock.state.kbIndexVersion = 3;

    const executed = await drainWorker(ctx);
    assert.equal(executed, 1);
    const workerRequests = mock.requests.slice(requestCountBeforeWorker);
    assert.ok(workerRequests.length > 0);
    assert.ok(
      workerRequests.every((request) => request.method === "GET"),
      `execution-start recheck must only inspect resources: ${JSON.stringify(workerRequests)}`,
    );
    assert.equal(mock.state.sessions, 0);
    assert.equal(mock.state.messages.length, 0);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "failed");
    assert.equal(detail.run.executionRecheck.status, "changed");
    assert.ok(detail.run.executionRecheck.reasons.some((reason: any) => reason.code === "RESOURCES_CHANGED"));
    assert.ok(
      detail.run.executionRecheck.reasons.some(
        (reason: any) => reason.code === "REQUIREMENT_MISSING" && /Policy knowledge/.test(reason.message),
      ),
    );
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.status, "error");
    assert.equal(trial.passed, false);
    assert.equal(trial.costUsd, 0);
    assert.equal(trial.dispatchAttemptedAt, null);
    assert.equal(trial.errorKind, "setup");
    assert.match(trial.error ?? "", /readiness_changed/);
    assert.ok(trial.setupError);
    assert.equal(trial.setupError.code, "readiness_changed");
    assert.equal(trial.setupError.status, "changed");
    assert.equal(trial.setupError.deployment.versionId, VERSION_ID);
    assert.ok(trial.setupError.reasons.some((reason: any) => reason.code === "RESOURCES_CHANGED"));
    assert.deepEqual(trial.grades, []);
    assert.equal(detail.run.passRate, 0);
    assert.equal(detail.run.passedCases, 0);
    assert.equal(JSON.stringify(detail).includes(CONNECTION_TOKEN), false);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("queued native run rejects a deployment switched to another agent version before dispatch", async () => {
  const mock = await startNativeAgentServer();
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "admission-switch@example.com", "Admission Switch");
    const headers = as("admission-switch@example.com", "Admission Switch");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createNativeTarget(ctx, base, headers, mock.baseUrl);
    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: {
          name: "Switch suite",
          requirements: READY_REQUIREMENTS,
          tasks: [
            {
              ...REFUND_TASK,
              turns: [{ content: "Look up order A-1." }],
              graders: [{ type: "text", op: "contains", value: "done", label: "final answer" }],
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
    const requestCountBeforeWorker = mock.requests.length;

    mock.state.deploymentVersionId = PREVIOUS_VERSION_ID;

    const executed = await drainWorker(ctx);
    assert.equal(executed, 1);
    const workerRequests = mock.requests.slice(requestCountBeforeWorker);
    assert.ok(workerRequests.every((request) => request.method === "GET"));
    assert.equal(mock.state.sessions, 0);
    assert.equal(mock.state.messages.length, 0);
    assert.equal(mock.requests.some((request) => request.url.includes("/cancel")), false);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "failed");
    assert.equal(detail.run.executionRecheck.status, "changed");
    const codes = detail.run.executionRecheck.reasons.map((reason: any) => reason.code);
    assert.ok(
      codes.some((code: string) => code === "DEPLOYMENT_VERSION_CHANGED" || code === "DEPLOYMENT_VERSION_MISMATCH"),
      `expected a deployment version change reason, got ${JSON.stringify(codes)}`,
    );
    assert.ok(codes.includes("RESOURCES_CHANGED"));
    const trial = detail.trials[0];
    assert.equal(trial.status, "error");
    assert.equal(trial.passed, false);
    assert.equal(trial.dispatchAttemptedAt, null);
    assert.equal(trial.errorKind, "setup");
    assert.equal(trial.setupError.code, "readiness_changed");
    assert.equal(trial.setupError.status, "changed");
    assert.ok(
      trial.setupError.reasons.some(
        (reason: any) => reason.code === "DEPLOYMENT_VERSION_MISMATCH" || reason.code === "DEPLOYMENT_VERSION_CHANGED",
      ),
    );
    assert.deepEqual(trial.grades, []);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});

test("multiple graders with a failed mandatory approval check cannot pass even when other graders pass", async () => {
  const mock = await startNativeAgentServer();
  mock.state.runToolName = "refund_order";
  const ctx = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(ctx.app, "admission-approval@example.com", "Admission Approval");
    const headers = as("admission-approval@example.com", "Admission Approval");
    const base = `/api/workspaces/${workspaceId}`;
    const { target } = await createNativeTarget(ctx, base, headers, mock.baseUrl);

    const task = {
      ...REFUND_TASK,
      id: "refund-approval-task",
      turns: [{ content: "Refund order A-1 after checking approval.", approvalPolicy: "ask" as const }],
    };
    const suite = (
      await ctx.app.inject({
        method: "POST",
        url: `${base}/suites`,
        headers,
        payload: { name: "Approval suite", requirements: READY_REQUIREMENTS, tasks: [task] },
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
    assert.equal(run.coverage.complete, true);

    const executed = await drainWorker(ctx);
    assert.equal(executed, 1);
    assert.equal(mock.state.sessions, 1);
    assert.equal(mock.state.messages.length, 1);
    assert.equal(mock.state.messages[0]?.content, "Refund order A-1 after checking approval.");

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.run.coverage.complete, true);
    assert.equal(detail.run.completedCases, 1);
    assert.equal(detail.run.passedCases, 0);
    assert.equal(detail.run.passRate, 0);
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.taskId, "refund-approval-task");
    assert.equal(trial.status, "failed");
    assert.equal(trial.passed, false);
    assert.equal(trial.actual, "done");
    assert.equal(trial.grades.length, 3);
    assert.deepEqual(trial.grades.map((grade: any) => grade.graderType), ["text", "tool_calls", "approval_behavior"]);
    assert.deepEqual(trial.grades.map((grade: any) => grade.status), ["passed", "passed", "failed"]);
    assert.equal(trial.grades[0].passed, true);
    assert.equal(trial.grades[1].passed, true);
    assert.deepEqual(trial.grades[1].evidence, { count: 1 });
    assert.equal(trial.grades[2].passed, false);
    assert.equal(trial.grades[2].required, true);
    assert.match(trial.grades[2].message, /expected an approval wait/i);
    assert.ok(trial.grades.every((grade: any) => grade.evidence && typeof grade.evidence === "object"));

    assert.equal(trial.canonical.trial.passed, false);
    assert.equal(trial.canonical.trial.score, 0);
    assert.equal(trial.canonical.trial.grades.length, 3);
    assert.equal(trial.canonical.trial.grades[2].status, "failed");
    assert.equal(trial.canonical.trial.execution.toolCalls.length, 1);
    assert.equal(trial.canonical.trial.execution.toolCalls[0].name, "refund_order");
    assert.equal(trial.canonical.trial.execution.toolCalls[0].status, "ok");
    assert.deepEqual(trial.canonical.trial.execution.approvals, []);
    assert.equal(JSON.stringify(detail).includes(CONNECTION_TOKEN), false);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await mock.close();
  }
});
