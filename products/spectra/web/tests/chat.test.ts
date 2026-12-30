import assert from "node:assert/strict";
import { test } from "node:test";
import {
  chatActivityToExecutionSteps,
  chatTraceToExecutionSteps,
  createSpectraSseParser,
  directListChatSubjects,
  readSpectraChatStream,
  selectInitialChatSubject,
  type ChatActivityStep,
  type ChatStreamEvent,
  type ChatSubject,
  type ChatTurnTrace,
} from "../src/lib/chat.js";
import type { WorkflowProfile, WorkflowTarget } from "../src/lib/types.js";

function makeSubject(overrides: Partial<ChatSubject> & Pick<ChatSubject, "key" | "kind" | "label" | "runtimeKind" | "supported" | "ref">): ChatSubject {
  return {
    capabilities: {
      streaming: overrides.supported,
      approvals: false,
      cancel: overrides.supported,
      trace: overrides.supported,
      multiTurn: overrides.supported,
    },
    ...overrides,
  };
}

function makeChunkedResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "content-type": "text/event-stream" },
  });
}

test("createSpectraSseParser handles split chunks, CRLF boundaries, comments, and trailing frames", () => {
  const events: ChatStreamEvent[] = [];
  const parser = createSpectraSseParser((event) => events.push(event));

  parser.push(": keepalive comment\n\n");
  parser.push('event: session.ready\r');
  parser.push('\ndata: {"type":"session.ready","sessionId":"s1","turnId":"t1",');
  parser.push('"runtimeKind":"nexus","capabilities":{"streaming":true,"approvals":true,"cancel":true,"trace":true,"multiTurn":true}}\r\n\r\n');
  parser.push('event: text.delta\ndata: {"type":"text.delta","turnId":"t1","delta":"Hel"}\n\n');
  parser.push('event: text.delta\ndata: {"type":"text.delta",\ndata: "turnId":"t1","delta":"lo"}\n\n');
  parser.push('event: malformed\ndata: {not-json}\n\n');
  parser.push('event: unknown.event\ndata: {"foo":"bar"}\n\n');
  parser.push('event: turn.error\ndata: {"type":"turn.error","turnId":"t1","code":"BOOM","message":"Failed"}');
  parser.finish();

  assert.equal(events.length, 4);
  assert.deepEqual(events[0], {
    type: "session.ready",
    sessionId: "s1",
    turnId: "t1",
    runtimeKind: "nexus",
    capabilities: { streaming: true, approvals: true, cancel: true, trace: true, multiTurn: true },
  });
  assert.deepEqual(events[1], { type: "text.delta", turnId: "t1", delta: "Hel" });
  assert.deepEqual(events[2], { type: "text.delta", turnId: "t1", delta: "lo" });
  assert.deepEqual(events[3], { type: "turn.error", turnId: "t1", code: "BOOM", message: "Failed" });
});

test("readSpectraChatStream parses all interactive chat SSE event types across split chunks", async () => {
  const raw = [
    'event: session.ready\ndata: {"type":"session.ready","sessionId":"sess-1","turnId":"turn-1","runtimeKind":"nexus","capabilities":{"streaming":true,"approvals":true,"cancel":true,"trace":true,"multiTurn":true}}\n\n',
    'event: activity.step\ndata: {"type":"activity.step","turnId":"turn-1","step":{"id":"st-1","kind":"tool","name":"lookup","status":"running"}}\n\n',
    'event: approval.requested\ndata: {"type":"approval.requested","turnId":"turn-1","approval":{"requestId":"req-1","toolName":"delete_item","summary":"Delete draft","canDecide":true,"status":"pending"}}\n\n',
    'event: approval.resolved\ndata: {"type":"approval.resolved","turnId":"turn-1","requestId":"req-1","decision":"approved"}\n\n',
    'event: text.delta\ndata: {"type":"text.delta","turnId":"turn-1","delta":"Done."}\n\n',
    'event: turn.completed\ndata: {"type":"turn.completed","turnId":"turn-1","turn":{"id":"turn-1","role":"assistant","content":"Done.","status":"done","createdAt":"2026-12-29T12:00:00Z"}}\n\n',
  ].join("");

  const chunks: string[] = [];
  for (let i = 0; i < raw.length; i += 17) {
    chunks.push(raw.slice(i, i + 17));
  }

  const events: ChatStreamEvent[] = [];
  await readSpectraChatStream(makeChunkedResponse(chunks), (event) => events.push(event));

  assert.deepEqual(
    events.map((event) => event.type),
    ["session.ready", "activity.step", "approval.requested", "approval.resolved", "text.delta", "turn.completed"],
  );
  assert.equal(events[4]?.type === "text.delta" ? events[4].delta : null, "Done.");
});

test("readSpectraChatStream throws STREAM_UNAVAILABLE when body is null and respects aborted signal", async () => {
  const emptyResponse = new Response(null);
  await assert.rejects(() => readSpectraChatStream(emptyResponse, () => {}), /not available/i);

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => readSpectraChatStream(makeChunkedResponse(['event: text.delta\ndata: {"type":"text.delta","turnId":"t","delta":"x"}\n\n']), () => {}, controller.signal),
    (error: unknown) => Boolean(error && typeof error === "object" && (error as { name?: string }).name === "AbortError"),
  );
});

test("chatActivityToExecutionSteps strictly omits input, output, and details payloads", () => {
  const untrustedStep = {
    id: "step-1",
    parentId: "root-0",
    kind: "tool",
    name: "query_db",
    description: "Fetch customer record",
    status: "success",
    durationMs: 42,
    error: undefined,
    input: { sql: "SELECT * FROM secrets" },
    output: { apiKey: "sk-secret" },
    details: { raw: "sensitive" },
    meta: "internal-trace-meta",
  } as unknown as ChatActivityStep;

  const [mapped] = chatActivityToExecutionSteps([untrustedStep]);
  assert.ok(mapped);
  assert.deepEqual(mapped, {
    id: "step-1",
    parentId: "root-0",
    kind: "tool",
    name: "query_db",
    description: "Fetch customer record",
    status: "success",
    durationMs: 42,
  });
  assert.equal("input" in mapped, false);
  assert.equal("output" in mapped, false);
  assert.equal("details" in mapped, false);
  assert.equal("meta" in mapped, false);
});

test("chatTraceToExecutionSteps preserves parentId, status, durationMs, formatted payloads, error, and meta", () => {
  const trace: ChatTurnTrace = {
    runtimeKind: "nexus",
    latencyMs: 310,
    totalTokens: 120,
    costUsd: 0.0042,
    steps: [
      {
        id: "root",
        kind: "step",
        name: "Agent turn",
        status: "success",
        durationMs: 310,
        meta: "model gpt-5",
      },
      {
        id: "tool-1",
        parentId: "root",
        kind: "tool",
        name: "lookup_order",
        description: "Order lookup",
        status: "error",
        durationMs: 95,
        input: { orderId: "ORD-9" },
        output: "Order not found",
        error: "NOT_FOUND",
        meta: "attempt 1",
      },
    ],
  };

  const mapped = chatTraceToExecutionSteps(trace);
  assert.equal(mapped.length, 2);
  assert.deepEqual(mapped[0], {
    id: "root",
    kind: "step",
    name: "Agent turn",
    status: "success",
    durationMs: 310,
    meta: "model gpt-5",
  });
  assert.deepEqual(mapped[1], {
    id: "tool-1",
    parentId: "root",
    kind: "tool",
    name: "lookup_order",
    description: "Order lookup",
    status: "error",
    durationMs: 95,
    input: JSON.stringify({ orderId: "ORD-9" }, null, 2),
    output: "Order not found",
    error: "NOT_FOUND",
    meta: "attempt 1",
  });
});

test("selectInitialChatSubject matches installation, target, profile+revision, and falls back to first supported", () => {
  const unsupportedTarget = makeSubject({
    key: "target:fix-1",
    kind: "target",
    label: "Fixture",
    runtimeKind: "fixture",
    supported: false,
    ref: { kind: "target", targetId: "fix-1" },
    targetId: "fix-1",
  });
  const supportedTarget = makeSubject({
    key: "target:http-1",
    kind: "target",
    label: "Support HTTP",
    runtimeKind: "http-json",
    supported: true,
    ref: { kind: "target", targetId: "http-1" },
    targetId: "http-1",
  });
  const uninstalledProfile = makeSubject({
    key: "profile:support@r2",
    kind: "profile",
    label: "Support Profile r2",
    runtimeKind: "nexus",
    supported: false,
    ref: { kind: "profile", profileId: "support", revision: 2 },
    profileId: "support",
    profileRevision: 2,
  });
  const installedR1 = makeSubject({
    key: "inst:i-1",
    kind: "profile_installation",
    label: "Support Installed r1",
    runtimeKind: "nexus",
    supported: true,
    ref: { kind: "profile_installation", installationId: "i-1" },
    profileId: "support",
    profileRevision: 1,
    installationId: "i-1",
  });

  const connectedAgent = makeSubject({
    key: "agent_server:conn-1:agent-1",
    kind: "agent_server_agent",
    label: "Connected Support",
    runtimeKind: "nexus",
    supported: true,
    ref: { kind: "agent_server_agent", connectionId: "conn-1", agentId: "agent-1" },
    connectionId: "conn-1",
    agentId: "agent-1",
  });

  const subjects = [unsupportedTarget, uninstalledProfile, supportedTarget, installedR1, connectedAgent];

  assert.equal(selectInitialChatSubject(subjects, { connection: "conn-1", agent: "agent-1" })?.key, "agent_server:conn-1:agent-1");
  assert.equal(selectInitialChatSubject(subjects, { installation: "i-1" })?.key, "inst:i-1");
  assert.equal(selectInitialChatSubject(subjects, { target: "http-1" })?.key, "target:http-1");
  assert.equal(selectInitialChatSubject(subjects, { target: "fix-1" })?.key, "target:fix-1");
  assert.equal(selectInitialChatSubject(subjects, { profile: "support", revision: "2" })?.key, "profile:support@r2");
  assert.equal(selectInitialChatSubject(subjects, { profile: "support", revision: 1 })?.key, "inst:i-1");
  assert.equal(selectInitialChatSubject(subjects, { profile: "support" })?.key, "inst:i-1");
  assert.equal(selectInitialChatSubject(subjects, {})?.key, "target:http-1");
  assert.equal(selectInitialChatSubject([unsupportedTarget], {})?.key, "target:fix-1");
  assert.equal(selectInitialChatSubject([], {}), null);
});

test("directListChatSubjects marks Direct subjects honestly as DIRECT_CHAT_UNSUPPORTED", async () => {
  const profile: WorkflowProfile = {
    id: "support",
    name: "Support",
    description: "",
    lifecycle: "published",
    runtimeKind: "nexus",
    currentRevision: 3,
    latestChecksum: null,
    hasUnpublishedChanges: false,
    linkedSuiteIds: [],
    linkedSuites: [],
    draft: {},
    raw: {},
  };
  const target: WorkflowTarget = {
    id: "agent-1",
    name: "Local HTTP Agent",
    kind: "http-json",
    config: { baseUrl: "http://127.0.0.1:8080", model: "local-m" },
    raw: {},
  };

  const subjects = await directListChatSubjects(
    {
      capabilities: { profiles: true } as unknown as Parameters<typeof directListChatSubjects>[0]["capabilities"],
      listProfiles: async () => [profile],
      listTargets: async () => [target],
    },
    undefined,
    { checkChatCapability: async () => false },
  );

  assert.equal(subjects.length, 2);
  for (const subject of subjects) {
    assert.equal(subject.supported, false);
    assert.equal(subject.unavailableCode, "DIRECT_CHAT_UNSUPPORTED");
    assert.equal(subject.capabilities.streaming, false);
    assert.ok(subject.unavailableReason && subject.unavailableReason.length > 0);
  }
  assert.equal(subjects[0]?.profileId, "support");
  assert.equal(subjects[0]?.profileRevision, 3);
  assert.equal(subjects[1]?.targetId, "agent-1");
  assert.equal(subjects[1]?.model, "local-m");
});
