import assert from "node:assert/strict";
import test from "node:test";
import {
  parseModelOptionKey,
  playgroundModelsToPickerProps,
  runActivityToExecutionProps,
} from "../src/nexus-ui/features/chatAdapters.ts";
import {
  PLAYGROUND_FIXTURE_CATALOGUE,
  PLAYGROUND_FIXTURE_CONNECTIONS,
  PLAYGROUND_FIXTURE_MODELS,
  buildPlaygroundModelGroups,
  modelOptionKey,
} from "../src/nexus-ui/features/playgroundModels.ts";
import {
  applyReplay,
  applyRunEvent,
  applyRunStatus,
  createRunActivity,
  normalizeRunEvent,
  type ActivityStep,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "../src/nexus-ui/runActivity.ts";

function scope(runId = "run-adapter-1"): RunScope {
  return {
    installation: "inst-1",
    workspace: "ws-1",
    viewer: "viewer-1",
    runId,
  };
}

let counter = 0;
function event(type: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  counter += 1;
  return { id: `evt-${counter}`, type, data, ...extra };
}

function build(
  events: readonly unknown[],
  options: { runId?: string; mode?: RunActivityMode } = {},
): RunActivity {
  let activity = createRunActivity(scope(options.runId ?? "run-adapter-1"), options.mode ?? "live");
  for (const input of events) {
    const normalized = normalizeRunEvent(input, "live");
    if (!normalized) continue;
    activity = applyRunEvent(activity, normalized, { frameId: normalized.id });
  }
  return activity;
}

test("runActivityToExecutionProps omits raw payloads and maps statuses, attempts, and fallback steps", () => {
  const now = 10_000;
  const activity = build([
    event("run.started", { timestampMs: now - 2000 }),
    event("tool.requested", {
      callId: "a",
      toolName: "lookup_alpha",
      arguments: { token: "SECRET_ARG" },
    }),
    event("tool.started", { callId: "a", toolName: "lookup_alpha", attempt: 1, timestampMs: now - 1000 }),
    event("tool.requested", {
      callId: "b",
      toolName: "lookup_beta",
      arguments: { token: "SECRET_ARG_2" },
    }),
    event("tool.requested", { callId: "c", toolName: "fetch" }),
    event("tool.started", { callId: "c", toolName: "fetch", attempt: 1, timestampMs: now - 900 }),
    event("tool.retried", { callId: "c", toolName: "fetch", attempt: 1, delayMs: 200 }),
    event("tool.started", { callId: "c", toolName: "fetch", attempt: 2, timestampMs: now - 500 }),
    event(
      "tool.completed",
      { callId: "c", toolName: "fetch", isError: false, result: "SECRET_OUTPUT" },
      { created_at: new Date(now - 200).toISOString() },
    ),
    event("tool.denied", { callId: "d", toolName: "delete", reason: "Policy denied" }),
    event("tool.timed_out", { callId: "e", toolName: "slow", message: "Timed out after 5s" }),
  ]);

  const mapped = runActivityToExecutionProps(activity, { now, startedAtMs: now - 2000 });
  assert.equal(mapped.elapsedMs, 2000);
  assert.equal(mapped.simulated, false);
  assert.equal(mapped.hiddenCount, 0);
  assert.equal(mapped.steps.length, 5);

  for (const step of mapped.steps) {
    assert.equal("input" in step, false);
    assert.equal("output" in step, false);
    assert.equal("details" in step, false);
  }
  const serialized = JSON.stringify(mapped);
  assert.equal(serialized.includes("SECRET_ARG"), false);
  assert.equal(serialized.includes("SECRET_OUTPUT"), false);

  assert.equal(mapped.steps[0]!.name, "Lookup alpha");
  assert.equal(mapped.steps[0]!.status, "running");
  assert.match(String(mapped.steps[0]!.description), /lookup_alpha · running/);
  assert.equal(mapped.steps[0]!.durationMs, 1000);

  assert.equal(mapped.steps[1]!.name, "Lookup beta");
  assert.equal(mapped.steps[1]!.status, "pending");
  assert.match(String(mapped.steps[1]!.description), /lookup_beta · requested/);
  assert.equal(mapped.steps[1]!.durationMs, undefined);

  assert.equal(mapped.steps[2]!.name, "Fetch");
  assert.equal(mapped.steps[2]!.status, "success");
  assert.match(String(mapped.steps[2]!.description), /2 attempts · failed → done/);

  assert.equal(mapped.steps[3]!.status, "denied");
  assert.equal(mapped.steps[3]!.error, "Policy denied");

  assert.equal(mapped.steps[4]!.status, "error");
  assert.match(String(mapped.steps[4]!.description), /timed out/);
  assert.equal(mapped.steps[4]!.error, "Timed out after 5s");

  const queued = runActivityToExecutionProps(createRunActivity(scope("q")), { now });
  assert.equal(queued.steps.length, 1);
  assert.equal(queued.steps[0]!.name, "Queued");
  assert.equal(queued.steps[0]!.status, "pending");

  const failed = runActivityToExecutionProps(applyRunStatus(createRunActivity(scope("f")), "failed"), { now });
  assert.equal(failed.steps[0]!.name, "Run failed");
  assert.equal(failed.steps[0]!.status, "error");
});

test("runActivityToExecutionProps bounds steps and maps Draft simulation and approvals", () => {
  const now = Date.now();
  const steps: ActivityStep[] = Array.from({ length: 12 }, (_, index) => ({
    id: `step-${index}`,
    kind: "tool",
    label: index === 1 ? "Denied delete" : `Called tool ${index}`,
    state: index === 1 ? "denied" : "done",
    attempt: 1,
    attempts: [],
    started: true,
    simulated: index === 0,
    events: [],
  }));
  const boundedActivity: RunActivity = {
    ...createRunActivity(scope("bounded"), "draft"),
    phase: "completed",
    terminal: true,
    hasErrors: true,
    steps,
    updatedAt: now,
  };
  const bounded = runActivityToExecutionProps(boundedActivity, { now, bound: 8, showEarlier: false });
  assert.equal(bounded.hiddenCount, 4);
  assert.equal(bounded.hiddenGroupCount, 4);
  assert.equal(bounded.simulated, true);
  assert.equal(bounded.steps.some((step) => step.name === "Denied delete"), false);
  assert.ok(bounded.steps.some((step) => step.name === "Called tool 11"));
  assert.equal(bounded.steps.some((step) => step.name === "Called tool 3"), false);
  assert.equal(bounded.groups.length, 8);

  const expanded = runActivityToExecutionProps(boundedActivity, { now, bound: 8, showEarlier: true });
  assert.equal(expanded.hiddenCount, 0);
  assert.equal(expanded.hiddenGroupCount, 0);
  assert.equal(expanded.steps.length, 12);
  assert.match(
    String(expanded.steps.find((step) => step.name === "Called tool 0")?.description),
    /simulated/,
  );

  const expiresFuture = new Date(now + 60_000).toISOString();
  const expiresPast = new Date(now - 5_000).toISOString();
  const approvalActivity = build([
    event("run.waiting", {
      pendingApprovals: [
        { requestId: "req-ok", callId: "a", toolName: "send_mail", canDecide: true, summary: "Sends email", expiresAt: expiresFuture },
        { requestId: "req-ro", callId: "b", toolName: "delete_db", canDecide: false, cannotDecideReason: "not_run_owner" },
        { requestId: "req-exp", callId: "c", toolName: "old_op", canDecide: true, expiresAt: expiresPast },
      ],
    }),
  ]);
  const decisions: Array<[string, boolean]> = [];
  const mapped = runActivityToExecutionProps(approvalActivity, {
    now,
    canDecide: true,
    decidingRequestIds: ["req-ok"],
    decideError: "Network glitch",
    onDecide: (id, approved) => decisions.push([id, approved]),
  });
  assert.equal(mapped.approvals.length, 3);

  const busy = mapped.approvals[0]!;
  assert.equal(busy.eligible, true);
  assert.equal(busy.busy, true);
  assert.equal(busy.error, "Network glitch");
  assert.equal(busy.props.status, "pending");
  assert.equal(busy.props.approveLabel, "Sending…");
  assert.equal(busy.props.denyLabel, "Deny");
  assert.match(String(busy.props.meta), /Expires in /);
  assert.equal(busy.props.onApprove, undefined);
  assert.equal(busy.props.onDeny, undefined);

  const ro = mapped.approvals[1]!;
  assert.equal(ro.eligible, false);
  assert.equal(ro.props.status, "pending");
  assert.equal(ro.props.readOnlyReason, "Only the run owner can decide this request.");
  assert.equal(ro.props.onApprove, undefined);

  const exp = mapped.approvals[2]!;
  assert.equal(exp.expired, true);
  assert.equal(exp.eligible, false);
  assert.equal(exp.props.status, "expired");
  assert.equal(exp.props.meta, "This request is no longer pending.");

  const idle = runActivityToExecutionProps(approvalActivity, {
    now,
    canDecide: true,
    onDecide: (id, approved) => decisions.push([id, approved]),
  });
  assert.equal(idle.approvals[0]!.props.approveLabel, "Approve once");
  idle.approvals[0]!.props.onApprove?.();
  idle.approvals[0]!.props.onDeny?.();
  assert.deepEqual(decisions, [
    ["req-ok", true],
    ["req-ok", false],
  ]);
});

test("groups alternate commentary and actions, keep repeated tools separate, and deduplicate replay", () => {
  const now = Date.now();
  const events = [
    event("run.started", { timestampMs: now - 1000 }),
    event("reasoning.delta", { delta: "PRIVATE_REASONING" }),
    event("text.delta", { messageId: "m1", turn: 1, delta: "Checking issues." }),
    event("message.completed", {
      messageId: "m1",
      turn: 1,
      content: "Checking issues.",
      hasToolCalls: true,
      toolCallIds: ["a1", "a2"],
    }),
    event("tool.requested", { callId: "a1", turn: 1, toolName: "lookup_alpha" }),
    event("tool.requested", { callId: "a2", turn: 1, toolName: "lookup_beta" }),
    event("tool.started", { callId: "a1", turn: 1, toolName: "lookup_alpha", attempt: 1 }),
    event("tool.retried", { callId: "a1", turn: 1, toolName: "lookup_alpha", attempt: 1 }),
    event("tool.started", { callId: "a1", turn: 1, toolName: "lookup_alpha", attempt: 2 }),
    event("tool.completed", { callId: "a1", turn: 1, toolName: "lookup_alpha", isError: false }),
    event("tool.completed", { callId: "a2", turn: 1, toolName: "lookup_beta", isError: false }),
    event("message.completed", {
      messageId: "m2",
      turn: 2,
      content: "Checking dates.",
      hasToolCalls: true,
      toolCallIds: ["b1"],
    }),
    event("tool.requested", { callId: "b1", turn: 2, toolName: "lookup_alpha" }),
    event("tool.completed", { callId: "b1", turn: 2, toolName: "lookup_alpha", isError: false }),
    event("message.completed", {
      messageId: "m3",
      turn: 3,
      content: "FINAL_ANSWER",
      hasToolCalls: false,
      toolCallIds: [],
    }),
  ];

  const activity = build(events);
  const mapped = runActivityToExecutionProps(activity, { now });
  assert.equal(mapped.groups.length, 2);
  assert.equal(mapped.groups[0]!.text, "Checking issues.");
  assert.deepEqual(
    mapped.groups[0]!.steps.map((step) => step.name),
    ["Lookup alpha", "Lookup beta"],
  );
  assert.match(String(mapped.groups[0]!.steps[0]!.description), /2 attempts/);
  assert.equal(mapped.groups[1]!.text, "Checking dates.");
  assert.deepEqual(
    mapped.groups[1]!.steps.map((step) => step.name),
    ["Lookup alpha"],
  );
  assert.equal(JSON.stringify(mapped).includes("FINAL_ANSWER"), false);
  assert.equal(JSON.stringify(mapped).includes("PRIVATE_REASONING"), false);
  // Stable first-occurrence order and ids survive updates.
  assert.deepEqual(mapped.groups.map((group) => group.id), ["message:m1", "message:m2"]);

  const replayed = applyReplay(activity, [...events, ...events]);
  assert.deepEqual(replayed.groups, activity.groups);
  assert.equal(replayed.steps.length, 3);
  const mappedReplay = runActivityToExecutionProps(replayed, { now });
  assert.deepEqual(mappedReplay.groups, mapped.groups);

  // Bounds fold complete groups rather than splitting a group's actions.
  const bounded = runActivityToExecutionProps(activity, { now, bound: 1, showEarlier: false });
  assert.equal(bounded.groups.length, 1);
  assert.equal(bounded.groups[0]!.id, "message:m2");
  assert.equal(bounded.hiddenGroupCount, 1);
  const expanded = runActivityToExecutionProps(activity, { now, bound: 1, showEarlier: true });
  assert.equal(expanded.groups.length, 2);
  assert.equal(expanded.hiddenGroupCount, 0);
});

test("legacy actions without message boundaries form action-only groups and action-first updates stay in place", () => {
  const now = Date.now();
  const activity = build([
    event("tool.requested", { callId: "c1", turn: 1, toolName: "lookup" }),
    event("message.completed", {
      messageId: "late-message",
      turn: 1,
      content: "Late commentary.",
      hasToolCalls: true,
      toolCallIds: ["c1"],
    }),
    event("tool.completed", { callId: "c1", turn: 1, toolName: "lookup", isError: false }),
  ]);
  assert.equal(activity.groups.length, 1);
  assert.equal(activity.groups[0]!.text, "Late commentary.");
  assert.deepEqual(activity.groups[0]!.stepIds, ["tool:c1"]);
  const mapped = runActivityToExecutionProps(activity, { now });
  assert.deepEqual(mapped.groups.map((group) => group.text), ["Late commentary."]);
  assert.deepEqual(mapped.groups[0]!.steps.map((step) => step.name), ["Lookup"]);

  const legacy = build([
    event("tool.requested", { callId: "x", toolName: "search" }),
    event("tool.completed", { callId: "x", toolName: "search", isError: false }),
  ]);
  const legacyMapped = runActivityToExecutionProps(legacy, { now });
  assert.equal(legacyMapped.groups.length, 1);
  assert.equal(legacyMapped.groups[0]!.text, undefined);
  assert.deepEqual(legacyMapped.groups[0]!.steps.map((step) => step.name), ["Search"]);
});

test("playgroundModelsToPickerProps and parseModelOptionKey map groups, metadata, loading, and errors", () => {
  const modelsByConnection = {
    ...PLAYGROUND_FIXTURE_MODELS,
    pc_fixture_openai: [
      {
        id: "gpt-4.1-mini",
        name: "GPT-4.1 mini",
        reasoningEfforts: ["low", "high"],
        contextLength: 128_000,
        tier: "free_credit" as const,
        pricing: { inputMicroUsdPerMillion: 23_000, outputMicroUsdPerMillion: 115_000 },
      },
      { id: "gpt-4.1", name: "Frontier Flagship", contextLength: 1_047_576, tier: "paid" as const, available: false },
    ],
  };
  const groups = buildPlaygroundModelGroups({
    connections: PLAYGROUND_FIXTURE_CONNECTIONS,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection,
    query: "",
  });
  const modelStates = {
    pc_fixture_nexus: {
      connectionId: "pc_fixture_nexus",
      models: modelsByConnection.pc_fixture_nexus,
      loading: false,
      loadingMore: true,
      error: null,
      unsupported: false,
      nextCursor: "cursor-2",
      loadMoreError: null,
      initialized: true,
    },
    pc_fixture_openai: {
      connectionId: "pc_fixture_openai",
      models: modelsByConnection.pc_fixture_openai,
      loading: false,
      loadingMore: false,
      error: null,
      unsupported: false,
      nextCursor: null,
      loadMoreError: null,
      initialized: true,
    },
  };

  const mapped = playgroundModelsToPickerProps({
    mode: "draft",
    groups,
    selectableConnections: PLAYGROUND_FIXTURE_CONNECTIONS,
    selection: null,
    fallbackBinding: { connectionId: "pc_fixture_openai", model: "gpt-4.1-mini" },
    modelStates,
    catalogueState: "ready",
    catalogueError: null,
    connectionsLoading: false,
    readOnly: false,
  });

  assert.equal(mapped.value, modelOptionKey("pc_fixture_openai", "gpt-4.1-mini"));
  assert.equal(mapped.triggerLabel, "gpt-4.1-mini");
  assert.equal(mapped.loading, false);
  assert.equal(mapped.loadingMore, true);
  assert.equal(mapped.hasMore, true);
  assert.equal(mapped.error, undefined);
  assert.equal(mapped.readOnly, false);
  assert.equal(mapped.loadedCount, 4);
  assert.equal(mapped.optionCount, 4);

  const llama = mapped.models.find((m) => m.name === "meta-llama/llama-3.3-70b-instruct:free")!;
  assert.equal(llama.id, "pc_fixture_nexus:meta-llama/llama-3.3-70b-instruct:free");
  assert.equal(llama.provider, "nexus");
  assert.equal(llama.providerName, "Nexus");
  assert.match(llama.account ?? "", /Default/);
  assert.match(llama.meta ?? "", /Free/);
  assert.match(llama.meta ?? "", /131k/);
  assert.match(llama.keywords ?? "", /nexus/i);
  assert.deepEqual(parseModelOptionKey(llama.id), {
    connectionId: "pc_fixture_nexus",
    model: "meta-llama/llama-3.3-70b-instruct:free",
  });
  assert.equal(parseModelOptionKey("no-separator"), null);
  assert.equal(parseModelOptionKey(":missing-conn"), null);
  assert.equal(parseModelOptionKey("missing-model:"), null);

  const mini = mapped.models.find((m) => m.name === "gpt-4.1-mini")!;
  assert.deepEqual(mini.efforts?.map((effort) => effort.id), ["auto", "low", "high"]);
  assert.equal(mini.defaultEffort, "auto");
  assert.equal(llama.efforts, undefined);
  assert.equal(mini.meta, "Starter credit · $0.023 / $0.115 per 1M · 128k");

  const flagship = mapped.models.find((m) => m.name === "gpt-4.1")!;
  assert.equal(flagship.unavailable, true);
  assert.equal(flagship.meta, "Frontier Flagship · Starter+ · 1M");

  const errored = playgroundModelsToPickerProps({
    mode: "live",
    groups: [],
    selectableConnections: [],
    selection: null,
    fallbackBinding: { connectionId: null, model: "" },
    modelStates: {},
    catalogueState: "error",
    catalogueError: "Gateway timeout",
    connectionsLoading: false,
    readOnly: true,
  });
  assert.equal(errored.error, "Couldn’t load providers: Gateway timeout");
  assert.equal(errored.readOnly, true);
  assert.equal(errored.readOnlyLabel, "Not recorded");
  assert.equal(errored.triggerLabel, "Select model");
});
