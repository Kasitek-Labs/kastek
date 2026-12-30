import test from "node:test";
import assert from "node:assert/strict";
import { encryptSecret } from "../src/crypto.js";
import { SpectraEvalStoreView } from "../src/environment-store.js";
import type { ProfileInstallationRecord } from "../src/profile-installation-core.js";
import { as, createTestApp, session, TEST_FRONTEND_URL, TEST_SECRET_KEY } from "./helpers.js";

const CONNECTION_TOKEN = "nexus-secret-token-chat-9876543210";
const AGNO_SECRET = "agno-api-key-secret-value-555555";
const HTTP_SECRET = "http-target-bearer-secret-444444";
const SECRET_KEY_BUF = Buffer.from(TEST_SECRET_KEY, "hex");

function parseSseFrames(body: string): Array<{ event: string; data: Record<string, unknown> }> {
  const frames: Array<{ event: string; data: Record<string, unknown> }> = [];
  for (const rawFrame of body.replace(/\r\n/g, "\n").split("\n\n")) {
    if (!rawFrame.trim()) continue;
    let event = "";
    const dataLines: string[] = [];
    for (const line of rawFrame.split("\n")) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    }
    if (dataLines.length === 0) continue;
    frames.push({ event, data: JSON.parse(dataLines.join("\n")) as Record<string, unknown> });
  }
  return frames;
}

function makeSseResponse(
  chunks: Array<{ event: string; data: Record<string, unknown> }>,
  opts: { hold?: Promise<void>; afterFirstChunk?: () => void } = {},
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i]!;
        controller.enqueue(encoder.encode(`event: ${chunk.event}\ndata: ${JSON.stringify(chunk.data)}\n\n`));
        if (i === 0 && opts.afterFirstChunk) opts.afterFirstChunk();
        if (i === chunks.length - 2 && opts.hold) {
          await opts.hold;
        }
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8" },
  });
}

async function seedAgentConnection(
  store: any,
  workspaceId: string,
  id: string,
  baseUrl: string,
  token = CONNECTION_TOKEN,
  agents: Array<Record<string, unknown>> = [],
) {
  const now = new Date().toISOString();
  await store.putWorkflow(workspaceId, "agent_connections", id, {
    id,
    workspaceId,
    label: "Nexus Prod",
    baseUrl,
    authType: "apiKey",
    encryptedApiKey: encryptSecret(token, SECRET_KEY_BUF),
    agents,
    createdBy: "owner",
    createdAt: now,
    updatedAt: now,
  });
}

async function seedInstallation(
  store: any,
  workspaceId: string,
  input: { id: string; profileId: string; connectionId: string; baseUrl: string; agentId: string },
) {
  const now = new Date().toISOString();
  const view = new SpectraEvalStoreView(store, workspaceId);
  const record: ProfileInstallationRecord = {
    schemaVersion: "1.0",
    id: input.id,
    workspaceId,
    profileId: input.profileId,
    profileRevision: 2,
    contentHash: "hash-installed",
    connectionId: input.connectionId,
    destinationId: "dest-1",
    tenantId: "tenant-1",
    baseUrl: input.baseUrl,
    destinationLabel: "Nexus Prod",
    agentId: input.agentId,
    deployedAgentName: "Installed Nexus Support",
    versionId: "ver-2",
    version: 2,
    deploymentId: "dep-2",
    status: "installed",
    bindings: [],
    skippedToolConfigIds: [],
    selectedToolIds: [],
    permissions: [],
    capabilities: { upgrade: true, rebind: true, manageOnServer: true },
    references: {
      profileId: input.profileId,
      profileRevision: 2,
      connectionId: input.connectionId,
      destinationId: "dest-1",
      tenantId: "tenant-1",
      agentId: input.agentId,
      agentName: "Installed Nexus Support",
      baseUrl: input.baseUrl,
      versionId: "ver-2",
      version: 2,
      deploymentId: "dep-2",
    },
    createdAt: now,
    updatedAt: now,
  };
  await view.saveProfileInstallation(record);
}

test("GET /capabilities advertises interactiveChat and GET /chat/subjects classifies all subject types", async () => {
  const { app, store } = await createTestApp({
    SPECTRA_ALLOW_HTTP_TARGETS: "true",
    SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
  });
  try {
    const { workspaceId } = await session(app, "subjects@example.com");
    const headers = as("subjects@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    const caps = await app.inject({ method: "GET", url: "/api/capabilities" });
    assert.equal(caps.statusCode, 200);
    assert.equal(caps.json().features.interactiveChat, true);

    await seedAgentConnection(store, workspaceId, "conn-nexus", "https://nexus.example.test", CONNECTION_TOKEN, [
      {
        id: "agent-connected",
        name: "Connected Support",
        model: "gpt-4o-mini",
        latestVersion: 2,
        latestVersionId: "ver-c2",
        deploymentId: "dep-c2",
      },
    ]);

    // Nexus target
    const nexusTarget = await store.createTarget({
      workspaceId,
      name: "Nexus Eval Target",
      kind: "nexus",
      config: {
        connectionId: "conn-nexus",
        agentId: "agent-nexus",
        versionId: "ver-1",
        deploymentId: "dep-1",
        model: "gpt-4.1-mini",
      },
    });
    // HTTP JSON target
    const httpTarget = await store.createTarget({
      workspaceId,
      name: "Webhook Echo",
      kind: "http-json",
      config: { url: "https://agent.example.test/chat", method: "POST" },
    });
    // Fixture target
    const fixtureTarget = await store.createTarget({
      workspaceId,
      name: "Fixture Double",
      kind: "fixture",
      config: { variant: "good" },
    });
    // CLI target
    const cliTarget = await store.createTarget({
      workspaceId,
      name: "Codex Local",
      kind: "codex",
      config: { command: "codex" },
    });

    const now = new Date().toISOString();
    // Installed Nexus profile
    await store.putWorkflow(workspaceId, "profiles", "prof-installed", {
      id: "prof-installed",
      workspaceId,
      name: "Support Installed",
      runtimeKind: "nexus",
      lifecycle: "active",
      currentRevision: 2,
      draft: { name: "Support Installed", runtimeKind: "nexus" },
      createdAt: now,
      updatedAt: now,
    });
    await seedInstallation(store, workspaceId, {
      id: "inst-1",
      profileId: "prof-installed",
      connectionId: "conn-nexus",
      baseUrl: "https://nexus.example.test",
      agentId: "agent-installed",
    });

    // Uninstalled Nexus profile
    await store.putWorkflow(workspaceId, "profiles", "prof-uninstalled", {
      id: "prof-uninstalled",
      workspaceId,
      name: "Draft Nexus Profile",
      runtimeKind: "nexus",
      lifecycle: "active",
      currentRevision: 0,
      draft: { name: "Draft Nexus Profile", runtimeKind: "nexus" },
      createdAt: now,
      updatedAt: now,
    });

    // Agno environment + linked Agno profile
    await store.putWorkflow(workspaceId, "environments", "env-agno", {
      id: "env-agno",
      workspaceId,
      name: "Agno AgentOS Staging",
      status: "published",
      revision: 1,
      baseUrl: "https://agno.example.test",
      definition: {
        schemaVersion: "1.0",
        id: "env-agno",
        name: "Agno AgentOS Staging",
        lifecycle: "connected",
        adapter: { id: "agno", capabilities: ["tool-calls"] },
        baseUrl: "https://agno.example.test",
      },
      createdAt: now,
      updatedAt: now,
    });
    await store.putWorkflow(workspaceId, "profiles", "prof-agno", {
      id: "prof-agno",
      workspaceId,
      name: "Agno Calc",
      runtimeKind: "agno",
      lifecycle: "active",
      currentRevision: 1,
      draft: {
        name: "Agno Calc",
        runtimeKind: "agno",
        instructions: "Compute accurately.",
        model: { provider: "openai", model: "gpt-4o-mini" },
        metadata: { environmentId: "env-agno" },
      },
      createdAt: now,
      updatedAt: now,
    });

    const res = await app.inject({ method: "GET", url: `${base}/chat/subjects`, headers });
    assert.equal(res.statusCode, 200, res.body);
    const subjects = res.json().subjects as Array<Record<string, any>>;

    const byKey = new Map(subjects.map((s) => [s.key as string, s]));

    const sInst = byKey.get("installation:inst-1");
    assert.ok(sInst, "installed nexus profile present");
    assert.equal(sInst.supported, true);
    assert.equal(sInst.runtimeKind, "nexus");
    assert.deepEqual(sInst.capabilities, {
      streaming: true,
      approvals: true,
      cancel: true,
      trace: true,
      multiTurn: true,
    });

    const sConnected = byKey.get("agent_server:conn-nexus:agent-connected");
    assert.ok(sConnected, "connected agent-server agent present");
    assert.equal(sConnected.supported, true);
    assert.equal(sConnected.runtimeKind, "nexus");
    assert.equal(sConnected.label, "Connected Support");
    assert.equal(sConnected.ref.kind, "agent_server_agent");
    assert.equal(sConnected.ref.connectionId, "conn-nexus");
    assert.equal(sConnected.ref.agentId, "agent-connected");

    const sNexusTarget = byKey.get(`target:${nexusTarget.id}`);
    assert.ok(sNexusTarget);
    assert.equal(sNexusTarget.supported, true);
    assert.equal(sNexusTarget.runtimeKind, "nexus");

    const sHttpTarget = byKey.get(`target:${httpTarget.id}`);
    assert.ok(sHttpTarget);
    assert.equal(sHttpTarget.supported, true);
    assert.equal(sHttpTarget.runtimeKind, "http-json");
    assert.equal(sHttpTarget.capabilities.streaming, false);
    assert.equal(sHttpTarget.capabilities.approvals, false);

    const sAgno = byKey.get("profile:prof-agno");
    assert.ok(sAgno, "agno profile present");
    assert.equal(sAgno.supported, true);
    assert.equal(sAgno.runtimeKind, "agno");
    assert.equal(sAgno.capabilities.streaming, false);
    assert.equal(sAgno.capabilities.approvals, false);

    const sFixture = byKey.get(`target:${fixtureTarget.id}`);
    assert.ok(sFixture);
    assert.equal(sFixture.supported, false);
    assert.equal(sFixture.unavailableCode, "FIXTURE_TARGET_NON_INTERACTIVE");
    assert.ok(String(sFixture.unavailableReason).length > 10);

    const sCli = byKey.get(`target:${cliTarget.id}`);
    assert.ok(sCli);
    assert.equal(sCli.supported, false);
    assert.equal(sCli.unavailableCode, "CLI_TARGET_NON_INTERACTIVE");

    const sUninstalled = byKey.get("profile:prof-uninstalled");
    assert.ok(sUninstalled);
    assert.equal(sUninstalled.supported, false);
    assert.equal(sUninstalled.unavailableCode, "PROFILE_NOT_INSTALLED");
  } finally {
    await app.close();
  }
});

test("Nexus adapter e2e: SSE stream, CORS headers, approvals, trace redaction, stop/cancel, and secret isolation", async () => {
  const upstreamCalls: Array<{ method: string; url: string; body?: any }> = [];
  let releaseStream!: () => void;
  const streamHold = new Promise<void>((resolve) => {
    releaseStream = resolve;
  });
  let firstChunkSent!: () => void;
  const readyForDecision = new Promise<void>((resolve) => {
    firstChunkSent = resolve;
  });
  let cancelCalled = false;
  let turnNumber = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    const bodyText = typeof init?.body === "string" ? init.body : undefined;
    const bodyJson = bodyText ? JSON.parse(bodyText) : undefined;
    upstreamCalls.push({ method, url, ...(bodyJson !== undefined ? { body: bodyJson } : {}) });

    if (method === "POST" && url === "https://nexus.example.test/v1/sessions") {
      turnNumber = 1;
      return new Response(JSON.stringify({ sessionId: "nx-sess-1", runId: "nx-run-1", status: "running" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/runs/nx-run-1/events/stream?view=activity") {
      return makeSseResponse(
        [
          { event: "message.delta", data: { delta: "Checking " } },
          {
            event: "tool.requested",
            data: { callId: "call-1", toolName: "deploy_service", arguments: { service: "api", apiKey: CONNECTION_TOKEN } },
          },
          {
            event: "approval.requested",
            data: { requestId: "req-approve-1", toolName: "deploy_service", summary: "Approve deploy?" },
          },
          { event: "context.retrieval", data: { knowledgeCount: 2, memoryCount: 0 } },
          { event: "model.started", data: { callId: "model-1", requestedModel: "gpt-4.1-mini" } },
          { event: "model.completed", data: { callId: "model-1", latencyMs: 12 } },
          {
            event: "tool.completed",
            data: {
              callId: "call-1",
              toolName: "deploy_service",
              durationMs: 42,
              result: { ok: true, tokenEcho: CONNECTION_TOKEN },
            },
          },
          { event: "message.delta", data: { delta: "done!" } },
          {
            event: "run.completed",
            data: { metrics: { latencyMs: 120, inputTokens: 15, outputTokens: 5, costUsd: 0.002 } },
          },
        ],
        {
          hold: streamHold,
          afterFirstChunk: () => {
            setTimeout(() => firstChunkSent(), 10);
          },
        },
      );
    }
    if (method === "POST" && url === "https://nexus.example.test/v1/approvals/req-approve-1/decision") {
      setTimeout(() => releaseStream(), 15);
      return new Response(JSON.stringify({ ok: true, decision: bodyJson.decision }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (method === "POST" && url === "https://nexus.example.test/v1/sessions/nx-sess-1/messages") {
      turnNumber = 2;
      return new Response(JSON.stringify({ sessionId: "nx-sess-1", runId: "nx-run-2", status: "running" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/runs/nx-run-2/events/stream?view=activity") {
      // Hold open until aborted by /stop.
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`event: message.delta\ndata: {"delta":"Working..."}\n\n`));
          init?.signal?.addEventListener("abort", () => {
            try {
              controller.close();
            } catch {
              // already closed
            }
          });
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }
    if (method === "POST" && url === "https://nexus.example.test/v1/sessions/nx-sess-1/cancel") {
      cancelCalled = true;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url} (turn ${turnNumber})`);
  };

  const { app, store } = await createTestApp(
    {},
    {
      fetchImpl: mockFetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    },
  );
  try {
    const { workspaceId } = await session(app, "nexus-chat@example.com");
    const headers = as("nexus-chat@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    await seedAgentConnection(store, workspaceId, "conn-nexus", "https://nexus.example.test");
    const target = await store.createTarget({
      workspaceId,
      name: "Nexus Live",
      kind: "nexus",
      config: {
        connectionId: "conn-nexus",
        agentId: "agent-1",
        versionId: "ver-1",
        deploymentId: "dep-1",
      },
    });

    const created = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers,
      payload: { subject: { kind: "target", targetId: target.id } },
    });
    assert.equal(created.statusCode, 201, created.body);
    const chatSessionId = created.json().session.id as string;

    // Trigger approval decision once the SSE stream emits its approval request.
    const messagePromise = app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/messages`,
      headers: {
        ...headers,
        origin: TEST_FRONTEND_URL,
        accept: "text/event-stream",
      },
      payload: { content: "Deploy api" },
    });

    await readyForDecision;
    await new Promise((r) => setTimeout(r, 25));

    const decideRes = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/approvals/req-approve-1`,
      headers,
      payload: { decision: "approve", reason: "Looks good" },
    });
    assert.equal(decideRes.statusCode, 200, decideRes.body);
    assert.deepEqual(decideRes.json(), { ok: true, decision: "approved" });

    const sseRes = await messagePromise;
    assert.equal(sseRes.statusCode, 200);
    assert.equal(sseRes.headers["access-control-allow-origin"], TEST_FRONTEND_URL);
    assert.equal(sseRes.headers["access-control-allow-credentials"], "true");
    assert.match(String(sseRes.headers["content-type"]), /text\/event-stream/);
    assert.equal(sseRes.body.includes(CONNECTION_TOKEN), false, "SSE never leaks connection token");

    const frames = parseSseFrames(sseRes.body);
    assert.equal(frames[0]?.event, "session.ready");
    assert.ok(frames.some((f) => f.event === "text.delta" && f.data.delta === "Checking "));
    assert.ok(frames.some((f) => f.event === "text.delta" && f.data.delta === "done!"));

    const stepFrames = frames.filter((f) => f.event === "activity.step");
    assert.ok(stepFrames.length >= 2);
    const stepNames = stepFrames.map((f) => String((f.data.step as Record<string, unknown>).name ?? ""));
    assert.ok(stepNames.some((name) => name === "Retrieved 2 passages"));
    assert.ok(stepNames.some((name) => name === "Writing response · gpt-4.1-mini"));
    for (const sf of stepFrames) {
      const step = sf.data.step as Record<string, unknown>;
      assert.equal("input" in step, false, "public activity.step must omit input");
      assert.equal("output" in step, false, "public activity.step must omit output");
      assert.equal("meta" in step, false, "public activity.step must omit meta");
    }

    assert.ok(frames.some((f) => f.event === "approval.requested" && (f.data.approval as any).requestId === "req-approve-1"));
    assert.ok(frames.some((f) => f.event === "approval.resolved" && f.data.requestId === "req-approve-1" && f.data.decision === "approved"));

    const completed = frames.find((f) => f.event === "turn.completed");
    assert.ok(completed, "turn.completed emitted");
    const completedTurn = completed.data.turn as Record<string, any>;
    assert.equal(completedTurn.content, "Checking done!");
    assert.equal(completedTurn.status, "done");
    assert.equal(completedTurn.approvals[0].status, "approved");

    const sessionStart = upstreamCalls.find((c) => c.method === "POST" && c.url === "https://nexus.example.test/v1/sessions");
    assert.equal(sessionStart?.body?.async, true, "chat start requests an async run so activity can stream");

    // Verify upstream approval call payload.
    const approvalCall = upstreamCalls.find((c) => c.url.endsWith("/v1/approvals/req-approve-1/decision"));
    assert.ok(approvalCall);
    assert.deepEqual(approvalCall.body, { decision: "approved", reason: "Looks good" });

    // Trace endpoint returns full tool input/output with secrets redacted.
    const traceRes = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions/${chatSessionId}/turns/${completedTurn.id}/trace`,
      headers,
    });
    assert.equal(traceRes.statusCode, 200, traceRes.body);
    const trace = traceRes.json().trace as Record<string, any>;
    assert.equal(trace.runtimeKind, "nexus");
    assert.equal(trace.upstreamSessionId, "nx-sess-1");
    assert.equal(trace.upstreamRunId, "nx-run-1");
    assert.equal(trace.inputTokens, 15);
    assert.equal(trace.outputTokens, 5);
    assert.equal(trace.totalTokens, 20);
    assert.equal(trace.costUsd, 0.002);
    assert.equal(trace.steps[0].input.service, "api");
    assert.equal(trace.steps[0].output.ok, true);
    assert.equal(JSON.stringify(trace).includes(CONNECTION_TOKEN), false, "trace never leaks secret token");

    // Persisted record must never contain connection token.
    const rawPersisted = await store.getWorkflow(workspaceId, "chat_sessions", chatSessionId);
    assert.ok(rawPersisted);
    assert.equal(JSON.stringify(rawPersisted).includes(CONNECTION_TOKEN), false, "persisted session never leaks token");

    // Turn 2: follow-up uses /v1/sessions/nx-sess-1/messages and /stop cancels it.
    const turn2Promise = app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/messages`,
      headers,
      payload: { content: "Keep watching logs" },
    });
    await new Promise((r) => setTimeout(r, 30));
    const stopRes = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/stop`,
      headers,
    });
    assert.equal(stopRes.statusCode, 200, stopRes.body);
    assert.deepEqual(stopRes.json(), { ok: true, stopped: true });
    assert.equal(cancelCalled, true, "stop called upstream cancel");

    const turn2Res = await turn2Promise;
    assert.equal(turn2Res.statusCode, 200);
    const turn2Frames = parseSseFrames(turn2Res.body);
    const turn2Done = turn2Frames.find((f) => f.event === "turn.completed");
    assert.ok(turn2Done);
    assert.equal((turn2Done.data.turn as any).status, "stopped");
  } finally {
    await app.close();
  }
});

test("Agno adapter preserves session_id across turns and maps tool calls into trace", async () => {
  const seenSessionIds: Array<string | null> = [];
  let runCount = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    assert.equal(url, "https://agno.example.test/agents/agno-calc/runs");
    const auth = new Headers(init?.headers).get("authorization");
    assert.equal(auth, `Bearer ${AGNO_SECRET}`);
    const form = init?.body as FormData;
    seenSessionIds.push(form.get("session_id") ? String(form.get("session_id")) : null);
    runCount += 1;
    return new Response(
      JSON.stringify({
        run_id: `agno-run-${runCount}`,
        agent_id: "agno-calc",
        session_id: "agno-sess-42",
        status: "COMPLETED",
        content: runCount === 1 ? "437" : `Remembered 437 (${AGNO_SECRET})`,
        metrics: { duration: 0.25, input_tokens: 10, output_tokens: 4, total_tokens: 14, cost: 0.001 },
        tools:
          runCount === 1
            ? [{ tool_call_id: "t-1", tool_name: "multiply", tool_args: { a: 19, b: 23 }, result: 437 }]
            : [],
        messages: [],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  const { app, store } = await createTestApp(
    {},
    {
      fetchImpl: mockFetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    },
  );
  try {
    const { workspaceId } = await session(app, "agno-chat@example.com");
    const headers = as("agno-chat@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    await app.inject({
      method: "PUT",
      url: `${base}/secrets`,
      headers,
      payload: { name: "agno-key", value: AGNO_SECRET },
    });

    const now = new Date().toISOString();
    await store.putWorkflow(workspaceId, "environments", "env-agno", {
      id: "env-agno",
      workspaceId,
      name: "Agno OS",
      status: "published",
      revision: 1,
      baseUrl: "https://agno.example.test",
      secretRef: "agno-key",
      definition: {
        schemaVersion: "1.0",
        id: "env-agno",
        name: "Agno OS",
        lifecycle: "connected",
        adapter: { id: "agno" },
        baseUrl: "https://agno.example.test",
        secretRef: "agno-key",
      },
      createdAt: now,
      updatedAt: now,
    });
    await store.putWorkflow(workspaceId, "profiles", "prof-agno", {
      id: "prof-agno",
      workspaceId,
      name: "Agno Calc",
      runtimeKind: "agno",
      lifecycle: "active",
      currentRevision: 1,
      draft: {
        name: "Agno Calc",
        runtimeKind: "agno",
        instructions: "Multiply numbers.",
        model: { provider: "openai", model: "gpt-4o-mini" },
        metadata: { environmentId: "env-agno" },
      },
      createdAt: now,
      updatedAt: now,
    });

    const created = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers,
      payload: { subject: { kind: "profile", profileId: "prof-agno" } },
    });
    assert.equal(created.statusCode, 201, created.body);
    const chatSessionId = created.json().session.id as string;

    const turn1 = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/messages?stream=false`,
      headers,
      payload: { content: "19 * 23" },
    });
    assert.equal(turn1.statusCode, 200, turn1.body);
    assert.equal(turn1.json().turn.content, "437");
    const turn1Id = turn1.json().turn.id as string;

    const trace1 = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions/${chatSessionId}/turns/${turn1Id}/trace`,
      headers,
    });
    assert.equal(trace1.statusCode, 200, trace1.body);
    assert.equal(trace1.json().trace.runtimeKind, "agno");
    assert.equal(trace1.json().trace.upstreamSessionId, "agno-sess-42");
    assert.equal(trace1.json().trace.latencyMs, 250);
    assert.equal(trace1.json().trace.totalTokens, 14);
    assert.equal(trace1.json().trace.steps[0].name, "multiply");
    assert.deepEqual(trace1.json().trace.steps[0].input, { a: 19, b: 23 });
    assert.equal(trace1.json().trace.steps[0].output, 437);

    const turn2 = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${chatSessionId}/messages?stream=false`,
      headers,
      payload: { content: "What was that result?" },
    });
    assert.equal(turn2.statusCode, 200, turn2.body);
    assert.equal(turn2.json().turn.content.includes(AGNO_SECRET), false, "Agno secret redacted");
    assert.deepEqual(seenSessionIds, [null, "agno-sess-42"]);
  } finally {
    await app.close();
  }
});

test("http-json adapter supports JSON and SSE modes and blocks private URLs when allowPrivateTargets=false", async () => {
  let fetchCalls = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    fetchCalls += 1;
    const auth = new Headers(init?.headers).get("authorization");
    assert.equal(auth, `Bearer ${HTTP_SECRET}`);
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    assert.equal(url, "https://public.example.test/reply");
    return new Response(JSON.stringify({ reply: `Echo ok (${HTTP_SECRET})` }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };

  const { app, store } = await createTestApp(
    { SPECTRA_ALLOW_PRIVATE_TARGETS: "false", SPECTRA_ALLOW_HTTP_TARGETS: "false" },
    {
      fetchImpl: mockFetch,
      lookupImpl: async (hostname: string) =>
        hostname === "private.example.test"
          ? [{ address: "10.0.0.5", family: 4 }]
          : [{ address: "93.184.216.34", family: 4 }],
    },
  );
  try {
    const { workspaceId } = await session(app, "http-chat@example.com");
    const headers = as("http-chat@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    await app.inject({
      method: "PUT",
      url: `${base}/secrets`,
      headers,
      payload: { name: "http-secret", value: HTTP_SECRET },
    });

    const publicTarget = await store.createTarget({
      workspaceId,
      name: "Public HTTP",
      kind: "http-json",
      config: { url: "https://public.example.test/reply", method: "POST", secretRef: "http-secret" },
    });
    const privateTarget = await store.createTarget({
      workspaceId,
      name: "Private HTTP",
      kind: "http-json",
      config: { url: "https://private.example.test/reply", method: "POST" },
    });

    const s1 = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers,
      payload: { subject: { kind: "target", targetId: publicTarget.id } },
    });
    assert.equal(s1.statusCode, 201, s1.body);
    const sid1 = s1.json().session.id as string;

    // Non-streaming mode
    const jsonTurn = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${sid1}/messages?stream=false`,
      headers,
      payload: { content: "hello" },
    });
    assert.equal(jsonTurn.statusCode, 200, jsonTurn.body);
    assert.equal(jsonTurn.json().turn.content, "Echo ok ([REDACTED])");
    assert.equal(jsonTurn.body.includes(HTTP_SECRET), false);

    // SSE mode
    const sseTurn = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${sid1}/messages`,
      headers: { ...headers, accept: "text/event-stream" },
      payload: { content: "second" },
    });
    assert.equal(sseTurn.statusCode, 200);
    const frames = parseSseFrames(sseTurn.body);
    assert.equal(frames[0]?.event, "session.ready");
    assert.ok(frames.some((f) => f.event === "activity.step"));
    assert.ok(frames.some((f) => f.event === "text.delta"));
    assert.ok(frames.some((f) => f.event === "turn.completed"));
    assert.equal(fetchCalls, 2);

    // Private target blocked in both modes without outbound fetch.
    const sPriv = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers,
      payload: { subject: { kind: "target", targetId: privateTarget.id } },
    });
    assert.equal(sPriv.statusCode, 201);
    const sidPriv = sPriv.json().session.id as string;

    const blockedJson = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${sidPriv}/messages?stream=false`,
      headers,
      payload: { content: "ssrf" },
    });
    assert.equal(blockedJson.statusCode, 400, blockedJson.body);
    assert.equal(blockedJson.json().error.code, "DESTINATION_BLOCKED");

    const blockedSse = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${sidPriv}/messages`,
      headers,
      payload: { content: "ssrf-sse" },
    });
    const blockedFrames = parseSseFrames(blockedSse.body);
    assert.ok(blockedFrames.some((f) => f.event === "turn.error" && f.data.code === "DESTINATION_BLOCKED"));
    assert.equal(fetchCalls, 2, "private URL must never call fetchImpl");
  } finally {
    await app.close();
  }
});

test("fail-closed 422 on non-interactive subjects, viewer 403, workspace isolation, and delete", async () => {
  const { app, store } = await createTestApp();
  try {
    const owner = await session(app, "owner@example.com");
    const viewer = await session(app, "viewer@example.com");
    const outsider = await session(app, "outsider@example.com");
    const ownerHeaders = as("owner@example.com");
    const viewerHeaders = as("viewer@example.com");
    const outsiderHeaders = as("outsider@example.com");
    const base = `/api/workspaces/${owner.workspaceId}`;

    // Invite viewer into owner's workspace.
    const inv = await app.inject({
      method: "POST",
      url: `${base}/invitations`,
      headers: ownerHeaders,
      payload: { email: "viewer@example.com", role: "viewer" },
    });
    assert.equal(inv.statusCode, 201);
    const accepted = await app.inject({
      method: "POST",
      url: "/api/invitations/accept",
      headers: viewerHeaders,
      payload: { token: inv.json().token },
    });
    assert.equal(accepted.statusCode, 200);

    const fixtureTarget = await store.createTarget({
      workspaceId: owner.workspaceId,
      name: "Fixture",
      kind: "fixture",
      config: { variant: "good" },
    });
    const httpTarget = await store.createTarget({
      workspaceId: owner.workspaceId,
      name: "HTTP Target",
      kind: "http-json",
      config: { url: "https://public.example.test/chat" },
    });
    const now = new Date().toISOString();
    await store.putWorkflow(owner.workspaceId, "profiles", "prof-uninstalled", {
      id: "prof-uninstalled",
      workspaceId: owner.workspaceId,
      name: "Uninstalled",
      runtimeKind: "nexus",
      lifecycle: "active",
      currentRevision: 0,
      draft: { name: "Uninstalled", runtimeKind: "nexus" },
      createdAt: now,
      updatedAt: now,
    });

    // 422 on fixture target
    const rFixture = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers: ownerHeaders,
      payload: { subject: { kind: "target", targetId: fixtureTarget.id } },
    });
    assert.equal(rFixture.statusCode, 422, rFixture.body);
    assert.equal(rFixture.json().error.code, "FIXTURE_TARGET_NON_INTERACTIVE");

    // 422 on uninstalled profile
    const rProfile = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers: ownerHeaders,
      payload: { subject: { kind: "profile", profileId: "prof-uninstalled" } },
    });
    assert.equal(rProfile.statusCode, 422, rProfile.body);
    assert.equal(rProfile.json().error.code, "PROFILE_NOT_INSTALLED");

    // Viewer can read subjects, rejected 403 on POST /chat/sessions
    const vSubjects = await app.inject({ method: "GET", url: `${base}/chat/subjects`, headers: viewerHeaders });
    assert.equal(vSubjects.statusCode, 200);
    const vCreate = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers: viewerHeaders,
      payload: { subject: { kind: "target", targetId: httpTarget.id } },
    });
    assert.equal(vCreate.statusCode, 403, vCreate.body);

    // Owner creates session; outsider cannot access it from another workspace or same workspace URL.
    const created = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers: ownerHeaders,
      payload: { subject: { kind: "target", targetId: httpTarget.id } },
    });
    assert.equal(created.statusCode, 201);
    const sid = created.json().session.id as string;

    const otherWsGet = await app.inject({
      method: "GET",
      url: `/api/workspaces/${outsider.workspaceId}/chat/sessions/${sid}`,
      headers: outsiderHeaders,
    });
    assert.equal(otherWsGet.statusCode, 404);

    const sameWsOutsider = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions/${sid}`,
      headers: outsiderHeaders,
    });
    assert.equal(sameWsOutsider.statusCode, 404);

    const list = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions?targetId=${httpTarget.id}`,
      headers: ownerHeaders,
    });
    assert.equal(list.statusCode, 200);
    assert.equal(list.json().sessions.length, 1);

    const del = await app.inject({
      method: "DELETE",
      url: `${base}/chat/sessions/${sid}`,
      headers: ownerHeaders,
    });
    assert.equal(del.statusCode, 200);
    assert.deepEqual(del.json(), { ok: true });

    const afterDel = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions/${sid}`,
      headers: ownerHeaders,
    });
    assert.equal(afterDel.statusCode, 404);
  } finally {
    await app.close();
  }
});

test("Nexus adapter falls back to bounded polling when upstream SSE stream returns 404", async () => {
  let pollCount = 0;
  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    if (method === "POST" && url === "https://nexus.example.test/v1/sessions") {
      return new Response(JSON.stringify({ sessionId: "nx-poll-1", runId: "nx-poll-run-1", status: "running" }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/runs/nx-poll-run-1/events/stream?view=activity") {
      return new Response("not found", { status: 404 });
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/sessions/nx-poll-1") {
      pollCount += 1;
      return new Response(
        JSON.stringify({
          status: pollCount >= 2 ? "completed" : "running",
          messages: [{ role: "assistant", content: pollCount >= 2 ? "Polled answer" : "Polled " }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/sessions/nx-poll-1/activity") {
      return new Response(
        JSON.stringify({
          activity: [
            {
              id: "act-1",
              kind: "tool",
              name: "search_docs",
              status: pollCount >= 2 ? "completed" : "running",
              input: { q: "refunds" },
              output: { hits: 2 },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (method === "GET" && url === "https://nexus.example.test/v1/approvals?sessionId=nx-poll-1&status=pending") {
      return new Response(JSON.stringify({ approvals: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };

  const { app, store } = await createTestApp(
    {},
    {
      fetchImpl: mockFetch,
      lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    },
  );
  try {
    const { workspaceId } = await session(app, "poll@example.com");
    const headers = as("poll@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    await seedAgentConnection(store, workspaceId, "conn-poll", "https://nexus.example.test");
    const target = await store.createTarget({
      workspaceId,
      name: "Nexus Poll",
      kind: "nexus",
      config: {
        connectionId: "conn-poll",
        agentId: "agent-poll",
        versionId: "ver-1",
        deploymentId: "dep-1",
      },
    });

    const created = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions`,
      headers,
      payload: { subject: { kind: "target", targetId: target.id } },
    });
    assert.equal(created.statusCode, 201);
    const sid = created.json().session.id as string;

    const turnRes = await app.inject({
      method: "POST",
      url: `${base}/chat/sessions/${sid}/messages`,
      headers,
      payload: { content: "Find refunds policy" },
    });
    assert.equal(turnRes.statusCode, 200);
    const frames = parseSseFrames(turnRes.body);
    const done = frames.find((f) => f.event === "turn.completed");
    assert.ok(done);
    assert.equal((done.data.turn as any).content, "Polled answer");
    assert.equal((done.data.turn as any).status, "done");
    const stepFrames = frames.filter((f) => f.event === "activity.step");
    assert.ok(stepFrames.length >= 1);
    assert.equal("input" in (stepFrames[0]!.data.step as Record<string, unknown>), false);

    const traceRes = await app.inject({
      method: "GET",
      url: `${base}/chat/sessions/${sid}/turns/${(done.data.turn as any).id}/trace`,
      headers,
    });
    assert.equal(traceRes.statusCode, 200);
    assert.deepEqual(traceRes.json().trace.steps[0].input, { q: "refunds" });
    assert.deepEqual(traceRes.json().trace.steps[0].output, { hits: 2 });
  } finally {
    await app.close();
  }
});
