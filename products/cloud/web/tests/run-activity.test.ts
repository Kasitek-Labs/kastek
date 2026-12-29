import assert from "node:assert/strict";
import test from "node:test";
import {
  activityFromSummary,
  activityHeadline,
  activityStepCount,
  applyActivitySummary,
  applyPendingApprovals,
  applyReplay,
  applyRunEvent,
  applyRunStatus,
  approvalNotice,
  createRunActivity,
  decisionFailureKind,
  elapsedSince,
  evaluateActivityDisclosure,
  formatDuration,
  isActivityTerminal,
  mergeSummary,
  normalizeRunEvent,
  reconcileSnapshotApprovals,
  safeApprovals,
  simulatedLabel,
  startBoundary,
  stepAttemptHistory,
  stepDuration,
  stepStateLabel,
  streamNotice,
  visibleActivitySteps,
  type ActivityStep,
  type NormalizedRunEvent,
  type RunActivity,
  type RunScope,
} from "../src/nexus-ui/runActivity.ts";

function scope(runId = "run-1"): RunScope {
  return {
    installation: "inst-1",
    workspace: "ws-1",
    project: "proj-1",
    environment: "env-1",
    viewer: "viewer-1",
    runId,
  };
}

let eventCounter = 0;
function event(type: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  eventCounter += 1;
  return {
    id: `e${eventCounter}`,
    type,
    data,
    ...extra,
  };
}

function reduceLive(
  events: readonly unknown[],
  options: { runId?: string; mode?: "live" | "draft" } = {},
): RunActivity {
  let activity = createRunActivity(scope(options.runId ?? "run-1"), options.mode ?? "live");
  for (const input of events) {
    const normalized = normalizeRunEvent(input, "live");
    if (!normalized) continue;
    activity = applyRunEvent(activity, normalized, { frameId: normalized.id });
  }
  return activity;
}

function applyLive(activity: RunActivity, input: unknown): RunActivity {
  const normalized = normalizeRunEvent(input, "live");
  assert.ok(normalized, "event should normalize");
  return applyRunEvent(activity, normalized, { frameId: normalized.id });
}

test("normalizeRunEvent accepts SSE rows, nested envelopes and history rows with safe fields only", () => {
  const sseRow = normalizeRunEvent(
    {
      id: "42",
      type: "text.delta",
      data: {
        type: "text.delta",
        runId: "run-1",
        messageId: "m1",
        turn: 2,
        delta: "Hello",
        arguments: { secret: "PRIVATE_ARGUMENT" },
        reasoning: "PRIVATE_REASONING",
      },
      created_at: "2026-01-01T00:00:00.000Z",
    },
    "live",
  );
  assert.ok(sseRow);
  assert.equal(sseRow.id, "42");
  assert.equal(sseRow.type, "text.delta");
  assert.equal(sseRow.runId, "run-1");
  assert.equal(sseRow.data.delta, "Hello");
  assert.equal(sseRow.data.arguments, undefined);
  assert.equal(sseRow.data.reasoning, undefined);
  assert.equal(sseRow.timestampMs, Date.parse("2026-01-01T00:00:00.000Z"));

  const nestedEnvelope = normalizeRunEvent(
    {
      data: {
        id: "7",
        type: "tool.started",
        data: {
          callId: "c1",
          toolName: "lookup",
          attempt: 2,
          timestampMs: 1_700_000_000_000,
          arguments: { secret: true },
        },
      },
    },
    "replay",
  );
  assert.ok(nestedEnvelope);
  assert.equal(nestedEnvelope.id, "7");
  assert.equal(nestedEnvelope.type, "tool.started");
  assert.equal(nestedEnvelope.data.callId, "c1");
  assert.equal(nestedEnvelope.data.attempt, 2);
  assert.equal(nestedEnvelope.timestampMs, 1_700_000_000_000);
  assert.equal(nestedEnvelope.data.arguments, undefined);

  // Legacy approval.requested nests the request; only review-safe fields pass.
  const approval = normalizeRunEvent(
    {
      id: "9",
      type: "approval.requested",
      data: {
        turn: 1,
        request: {
          requestId: "req-1",
          callId: "c1",
          toolName: "save_report",
          reason: "Writes a report",
          expiresAtMs: Date.parse("2026-01-01T01:00:00.000Z"),
          canDecide: true,
          arguments: { secret: "PRIVATE_ARGUMENT" },
          target: { secret: "PRIVATE_TARGET" },
        },
      },
    },
    "live",
  );
  assert.ok(approval);
  assert.equal(approval.data.requestId, "req-1");
  assert.equal(approval.data.callId, "c1");
  assert.equal(approval.data.toolName, "save_report");
  assert.equal(approval.data.summary, "Writes a report");
  assert.equal(approval.data.expiresAt, "2026-01-01T01:00:00.000Z");
  assert.equal(approval.data.canDecide, true);
  assert.equal(approval.data.request, undefined);
  assert.equal(approval.data.arguments, undefined);

  const completedMessage = normalizeRunEvent(
    {
      id: "9b",
      type: "message.completed",
      data: {
        content: "Checking issues.",
        turn: 1,
        messageId: "m1",
        hasToolCalls: true,
        toolCallIds: ["c1", "c2"],
        toolCalls: [{ callId: "c1", arguments: { secret: "PRIVATE_ARGUMENT" } }],
        reasoning: "PRIVATE_REASONING",
      },
    },
    "replay",
  );
  assert.ok(completedMessage);
  assert.deepEqual(completedMessage.data, {
    content: "Checking issues.",
    turn: 1,
    messageId: "m1",
    hasToolCalls: true,
    toolCallIds: ["c1", "c2"],
  });

  const waiting = normalizeRunEvent(
    {
      id: "10",
      type: "run.waiting",
      data: {
        pendingApprovals: [
          {
            requestId: "req-2",
            callId: "c2",
            toolName: "delete",
            canDecide: false,
            summary: "Delete record",
            expiresAt: "2026-01-01T02:00:00.000Z",
            arguments: { secret: "PRIVATE_ARGUMENT" },
          },
        ],
      },
    },
    "live",
  );
  assert.ok(waiting);
  const pending = waiting.data.pendingApprovals as Array<Record<string, unknown>>;
  assert.equal(pending[0]?.requestId, "req-2");
  assert.equal(pending[0]?.arguments, undefined);

  const pendingArray = normalizeRunEvent(
    { id: "11", type: "pendingApprovals", data: [{ requestId: "req-3", toolName: "tool", canDecide: true }] },
    "live",
  );
  assert.ok(pendingArray);
  assert.deepEqual(pendingArray.data.pendingApprovals, [
    { requestId: "req-3", toolName: "tool", canDecide: true },
  ]);

  assert.equal(normalizeRunEvent({ id: "x" }, "live"), undefined);
});

test("parallel tool calls stay independent and requested never claims a confirmed start", () => {
  const t0 = 1_700_000_000_000;
  const activity = reduceLive([
    event("run.started", { timestampMs: t0 }),
    event("tool.requested", { callId: "call-a", toolName: "lookup_alpha" }, { created_at: new Date(t0 + 10).toISOString() }),
    event("tool.requested", { callId: "call-b", toolName: "lookup_beta" }, { created_at: new Date(t0 + 20).toISOString() }),
    event(
      "tool.started",
      { callId: "call-a", toolName: "lookup_alpha", attempt: 1, timestampMs: t0 + 100 },
      { created_at: new Date(t0 + 100).toISOString() },
    ),
  ]);

  assert.equal(activity.phase, "working");
  assert.equal(activity.steps.length, 2);
  const alpha = activity.steps.find((step) => step.callId === "call-a")!;
  const beta = activity.steps.find((step) => step.callId === "call-b")!;
  assert.equal(alpha.state, "running");
  assert.equal(alpha.started, true);
  assert.equal(alpha.label, "Lookup alpha");
  assert.equal(alpha.startedAt, t0 + 100);
  assert.equal(alpha.attempt, 1);
  assert.equal(beta.state, "pending");
  assert.equal(beta.started, false);
  assert.equal(beta.label, "Lookup beta");
  assert.equal(beta.startedAt, undefined);
  assert.equal(stepStateLabel(beta), "requested");
  // No confirmed start means no fabricated duration.
  assert.equal(stepDuration(beta, t0 + 500), undefined);
  assert.equal(stepDuration(alpha, t0 + 400), 300);
  assert.equal(activityHeadline(activity).title, "Lookup alpha");
  assert.equal(activity.hasErrors, false);
});

test("parallel execution updates one row while the sibling stays active", () => {
  const t0 = 1_700_000_000_000;
  const base = reduceLive([
    event("run.started", { timestampMs: t0 }),
    event("tool.requested", { callId: "a", toolName: "lookup" }, { created_at: new Date(t0).toISOString() }),
    event("tool.requested", { callId: "b", toolName: "lookup" }, { created_at: new Date(t0).toISOString() }),
    event("tool.started", { callId: "a", toolName: "lookup", attempt: 1, timestampMs: t0 + 50 }),
    event("tool.started", { callId: "b", toolName: "lookup", attempt: 1, timestampMs: t0 + 60 }),
  ]);
  assert.equal(activityHeadline(base).title, "Working on 2 tasks");
  assert.equal(stepDuration(base.steps[0]!, t0 + 250), 200);
  assert.equal(stepDuration(base.steps[1]!, t0 + 250), 190);

  const afterFirst = applyLive(
    base,
    event(
      "tool.completed",
      { callId: "a", toolName: "lookup", isError: false, latencyMs: 120 },
      { created_at: new Date(t0 + 200).toISOString() },
    ),
  );
  const first = afterFirst.steps.find((step) => step.callId === "a")!;
  const second = afterFirst.steps.find((step) => step.callId === "b")!;
  assert.equal(first.state, "done");
  assert.equal(first.label, "Lookup");
  assert.equal(first.endedAt, t0 + 200);
  assert.equal(second.state, "running");
  assert.equal(second.endedAt, undefined);
  assert.equal(afterFirst.steps.length, 2);
  assert.equal(afterFirst.hasErrors, false);
});

test("replay and live reduction converge and deduplicate overlapping event IDs", () => {
  const events = [
    event("run.started", { timestampMs: 1000 }, { created_at: "2026-01-01T00:00:01.000Z" }),
    event("text.delta", { delta: "Hello " }, { created_at: "2026-01-01T00:00:01.100Z" }),
    event("tool.requested", { callId: "c1", toolName: "search" }),
    event("tool.started", { callId: "c1", toolName: "search", attempt: 1, timestampMs: 1200 }),
    event("text.delta", { delta: "world" }),
    event("tool.completed", { callId: "c1", toolName: "search", isError: false }, { created_at: "2026-01-01T00:00:02.000Z" }),
    event("run.completed", { finishReason: "stop" }, { created_at: "2026-01-01T00:00:03.000Z" }),
  ];
  const live = reduceLive(events);
  const replay = applyReplay(createRunActivity(scope()), events);
  assert.deepEqual(replay.steps, live.steps);
  assert.deepEqual(replay.approvals, live.approvals);
  assert.equal(replay.phase, live.phase);
  assert.equal(replay.terminal, true);
  assert.equal(replay.cursor, live.cursor);
  assert.equal(replay.hasErrors, false);

  // Re-applying the same events, including a live frame after replay, does not
  // add steps or duplicate the text event record.
  const deduped = applyReplay(live, events);
  assert.equal(deduped.steps.length, live.steps.length);
  assert.deepEqual(deduped.textEventIds, live.textEventIds);
  assert.equal(deduped.textEventIds.length, 2);
  const mixed = replay;
  const liveAgain = applyLive(mixed, events[5]);
  assert.equal(liveAgain, mixed);
});

test("out-of-order and late frames never regress steps or terminal states", () => {
  const t0 = 1_700_000_000_000;
  let activity = reduceLive([
    event("run.started", { timestampMs: t0 }),
    event("tool.started", { callId: "c1", toolName: "lookup", attempt: 1, timestampMs: t0 + 100 }),
    event("tool.completed", { callId: "c1", toolName: "lookup", isError: false }, { created_at: new Date(t0 + 500).toISOString() }),
  ]);
  const completedStep = activity.steps[0]!;
  assert.equal(completedStep.state, "done");

  // Late start with an older timestamp must not regress the completed row.
  activity = applyLive(
    activity,
    event("tool.started", { callId: "c1", toolName: "lookup", attempt: 1, timestampMs: t0 + 250 }),
  );
  assert.equal(activity.steps[0]!.state, "done");
  assert.equal(activity.steps[0]!.label, "Lookup");

  activity = applyLive(activity, event("run.completed", { finishReason: "stop" }, { created_at: new Date(t0 + 900).toISOString() }));
  assert.equal(activity.phase, "completed");
  assert.equal(activity.terminal, true);
  const finishedAt = activity.finishedAt;

  // Late text, tool, failure and contradictory terminal frames are ignored.
  const afterText = applyLive(activity, event("text.delta", { delta: "late" }));
  assert.equal(afterText.phase, "completed");
  assert.equal(afterText.terminal, true);
  assert.equal(afterText.textEventIds.includes(afterText.seenEventIds.at(-1)!), false);
  assert.equal(afterText.steps.length, 1);
  assert.equal(afterText.steps[0]!.state, "done");
  const afterCancel = applyLive(afterText, event("run.cancelled", {}));
  assert.equal(afterCancel.phase, "completed");
  assert.equal(afterCancel.finishedAt, finishedAt);
  const afterUnknown = applyLive(afterCancel, event("future.policy.detail", { note: "ignored" }));
  assert.equal(afterUnknown.phase, "completed");
  assert.equal(afterUnknown.steps.length, 1);
  assert.equal(isActivityTerminal(afterUnknown), true);
});

test("retries stay one row with attempt history and a recovered retry is not an error", () => {
  const t0 = 1_700_000_000_000;
  let activity = reduceLive([
    event("run.started", { timestampMs: t0 }),
    event("tool.requested", { callId: "c1", toolName: "fetch", turn: 1 }, { created_at: new Date(t0).toISOString() }),
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 1, timestampMs: t0 + 100 }),
    event("tool.retried", { callId: "c1", toolName: "fetch", attempt: 1, delayMs: 200, reason: "temporary" }, { created_at: new Date(t0 + 200).toISOString() }),
  ]);
  assert.equal(activity.steps.length, 1);
  const retryStep = activity.steps[0]!;
  assert.equal(retryStep.state, "pending");
  assert.equal(retryStep.label, "Fetch");
  assert.equal(stepStateLabel(retryStep), "requested");
  assert.equal(activity.hasErrors, false);
  assert.equal(stepAttemptHistory(retryStep).length, 1);
  assert.equal(stepAttemptHistory(retryStep)[0]!.outcome, "failed");
  assert.equal(stepAttemptHistory(retryStep)[0]!.error, "temporary");

  activity = applyLive(
    activity,
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 2, timestampMs: t0 + 400 }),
  );
  assert.equal(activity.steps.length, 1);
  const running = activity.steps[0]!;
  assert.equal(running.state, "running");
  assert.equal(running.label, "Fetch");
  assert.equal(running.attempt, 2);
  assert.equal(running.label.toLowerCase().includes("fetch"), true);
  assert.equal(activityHeadline(activity).title, "Fetch");

  activity = applyLive(
    activity,
    event(
      "tool.completed",
      { callId: "c1", toolName: "fetch", isError: false, latencyMs: 120 },
      { created_at: new Date(t0 + 520).toISOString() },
    ),
  );
  assert.equal(activity.steps.length, 1);
  const done = activity.steps[0]!;
  assert.equal(done.state, "done");
  assert.equal(done.label, "Fetch");
  assert.equal(done.attempt, 2);
  const history = stepAttemptHistory(done);
  assert.deepEqual(history.map((attempt) => attempt.attempt), [1, 2]);
  assert.deepEqual(history.map((attempt) => attempt.outcome), ["failed", "done"]);
  assert.equal(done.startedAt, t0 + 400);
  assert.equal(done.endedAt, t0 + 520);
  assert.equal(stepDuration(done, t0 + 5000), 120);
  assert.equal(activity.hasErrors, false);

  // Replaying from scratch yields the same single logical row.
  const replay = applyReplay(createRunActivity(scope()), [
    event("run.started", { timestampMs: t0 }),
    event("tool.requested", { callId: "c1", toolName: "fetch" }),
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 1, timestampMs: t0 + 100 }),
    event("tool.retried", { callId: "c1", toolName: "fetch", attempt: 1, delayMs: 200, reason: "temporary" }),
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 2, timestampMs: t0 + 400 }),
    event("tool.completed", { callId: "c1", toolName: "fetch", isError: false }),
  ]);
  assert.equal(replay.steps.length, 1);
  assert.equal(replay.steps[0]!.attempts.length, 2);
});

test("denials, timeouts and failed completions stay specific and visible", () => {
  const activity = reduceLive([
    event("tool.requested", { callId: "deny-1", toolName: "delete" }),
    event("tool.denied", { callId: "deny-1", toolName: "delete", reason: "Policy denied" }),
    event("tool.completed", { callId: "deny-1", toolName: "delete", isError: false }),
    event("tool.requested", { callId: "slow-1", toolName: "lookup" }),
    event("tool.started", { callId: "slow-1", toolName: "lookup", attempt: 1, timestampMs: 1000 }),
    event("tool.timed_out", { callId: "slow-1", toolName: "lookup", message: "Timed out after 5000ms" }),
    event("tool.completed", { callId: "slow-1", toolName: "lookup", isError: true }),
    event("tool.completed", { callId: "fail-1", toolName: "write", isError: true, message: "Tool failed" }),
  ]);
  assert.equal(activity.steps.length, 3);
  const denied = activity.steps.find((step) => step.callId === "deny-1")!;
  const timedOut = activity.steps.find((step) => step.callId === "slow-1")!;
  const failed = activity.steps.find((step) => step.callId === "fail-1")!;
  assert.equal(denied.state, "denied");
  assert.equal(denied.error, "Policy denied");
  assert.equal(denied.started, false);
  assert.equal(stepStateLabel(denied), "denied");
  assert.equal(timedOut.state, "timed_out");
  assert.equal(timedOut.error, "Timed out after 5000ms");
  assert.equal(stepStateLabel(timedOut), "timed out");
  assert.equal(failed.state, "failed");
  assert.equal(failed.error, "Tool failed");
  assert.equal(failed.started, false);
  assert.equal(stepStateLabel(failed), "failed");
  assert.equal(activity.hasErrors, true);
  // No confirmed start for failed legacy-only completion means no duration.
  assert.equal(stepDuration(failed, 10_000), undefined);
});

test("multiple pending approvals pair with tool calls and resolve only from server events", () => {
  const expiresAt = new Date(1_700_001_000_000).toISOString();
  let activity = reduceLive([
    event("run.started", { timestampMs: 1_700_000_000_000 }),
    event("tool.requested", { callId: "save-1", toolName: "save_report" }),
    event("approval.requested", {
      requestId: "req-save",
      callId: "save-1",
      toolName: "save_report",
      canDecide: true,
      summary: "Writes a report",
      expiresAt,
    }),
    event("approval.requested", {
      requestId: "req-delete",
      callId: "delete-1",
      toolName: "delete_row",
      canDecide: false,
      cannotDecideReason: "not_run_owner",
      summary: "Deletes a row",
    }),
    event("run.waiting", {
      pendingApprovals: [
        {
          requestId: "req-save",
          callId: "save-1",
          toolName: "save_report",
          canDecide: true,
          summary: "Writes a report",
          expiresAt,
        },
        {
          requestId: "req-delete",
          callId: "delete-1",
          toolName: "delete_row",
          canDecide: false,
          cannotDecideReason: "not_run_owner",
          summary: "Deletes a row",
        },
      ],
    }),
  ]);

  assert.equal(activity.phase, "waiting");
  assert.equal(activity.approvals.length, 2);
  assert.equal(activityHeadline(activity).title, "Waiting for 2 approvals");
  assert.equal(activity.approvals[0]!.canDecide, true);
  assert.equal(activity.approvals[1]!.canDecide, false);
  assert.equal(activity.approvals[1]!.cannotDecideReason, "not_run_owner");
  const saveStep = activity.steps.find((step) => step.callId === "save-1")!;
  assert.equal(saveStep.state, "waiting");
  assert.equal(saveStep.started, false);
  assert.equal(saveStep.label, "Save report");

  // Approval alone does not confirm execution.
  activity = applyLive(activity, event("approval.decided", { requestId: "req-save", approved: true, scope: "once" }));
  assert.equal(activity.approvals.length, 1);
  assert.equal(activity.approvals[0]!.requestId, "req-delete");
  const approvedStep = activity.steps.find((step) => step.callId === "save-1")!;
  assert.equal(approvedStep.state, "pending");
  assert.equal(approvedStep.approved, true);
  assert.equal(approvedStep.started, false);
  assert.equal(stepStateLabel(approvedStep), "approved");
  assert.equal(activity.phase, "waiting");
  assert.equal(activityHeadline(activity).title, "Waiting for approval");

  activity = applyLive(
    activity,
    event("tool.started", { callId: "save-1", toolName: "save_report", attempt: 1, timestampMs: 1_700_000_500_000 }),
  );
  const runningStep = activity.steps.find((step) => step.callId === "save-1")!;
  assert.equal(runningStep.state, "running");
  assert.equal(runningStep.label, "Save report");
  assert.equal(runningStep.approved, undefined);

  // Denying the other request leaves its row denied and clears the waiting phase.
  activity = applyLive(
    activity,
    event("approval.decided", { requestId: "req-delete", approved: false, reason: "No access" }),
  );
  assert.equal(activity.approvals.length, 0);
  assert.equal(activity.phase, "working");
  const deniedStep = activity.steps.find((step) => step.callId === "delete-1")!;
  assert.equal(deniedStep.state, "denied");
  assert.equal(deniedStep.error, "No access");
  assert.equal(activity.hasErrors, true);
});

test("approval expiry removes the pending card and keeps an explicit expired outcome", () => {
  const activity = reduceLive([
    event("tool.requested", { callId: "c1", toolName: "export" }),
    event("approval.requested", { requestId: "req-1", callId: "c1", toolName: "export", canDecide: true }),
    event("run.waiting", {
      pendingApprovals: [{ requestId: "req-1", callId: "c1", toolName: "export", canDecide: true }],
    }),
    event("approval.expired", { requestId: "req-1" }, { created_at: "2026-01-01T00:00:05.000Z" }),
  ]);
  assert.equal(activity.approvals.length, 0);
  const step = activity.steps.find((candidate) => candidate.callId === "c1")!;
  assert.equal(step.state, "expired");
  assert.equal(step.error, "Approval expired");
  assert.equal(step.started, false);
  assert.equal(step.label, "Export");
  assert.equal(stepStateLabel(step), "expired");
  assert.equal(activity.hasErrors, true);
});

test("approval waiting lists merge safe fields instead of inventing eligibility", () => {
  const approvals = safeApprovals([
    { requestId: "r1", callId: "c1", toolName: "write", canDecide: true, summary: "Writes", expiresAt: "2026-01-01T00:00:00.000Z" },
    { requestId: "r2", toolName: "delete", summary: "Deletes" },
    { requestId: "r1", opId: "duplicate" },
  ]);
  assert.equal(approvals.length, 2);
  assert.equal(approvals[0]!.canDecide, true);
  assert.equal(approvals[1]!.canDecide, false);

  // Count/name-only legacy projection never fabricates an extra row.
  const summaryOnlyWaiting = reduceLive([
    event("tool.requested", { callId: "c1", toolName: "write" }),
    event("approval.requested", { requestId: "r1", callId: "c1", toolName: "write" }),
    event("run.waiting", { approvalCount: 1, toolNames: ["write"] }),
  ]);
  assert.equal(summaryOnlyWaiting.steps.length, 1);
  assert.equal(summaryOnlyWaiting.steps[0]!.id, "tool:c1");
  assert.equal(summaryOnlyWaiting.approvals.length, 1);
  assert.equal(summaryOnlyWaiting.approvals[0]!.canDecide, false);

  let activity = createRunActivity(scope());
  activity = applyRunEvent(
    activity,
    normalizeRunEvent(
      {
        id: "w1",
        type: "run.waiting",
        data: {
          pendingApprovals: [
            { requestId: "r1", callId: "c1", toolName: "write", canDecide: false },
          ],
        },
      },
      "replay",
    )!,
  );
  assert.equal(activity.approvals[0]!.canDecide, false);
  assert.equal(activity.steps.length, 1);
  // Authoritative snapshot updates the same request's eligibility.
  activity = applyPendingApprovals(activity, [
    { requestId: "r1", callId: "c1", toolName: "write", canDecide: true, summary: "Writes" },
    { requestId: "r2", callId: "c2", toolName: "delete", canDecide: false },
  ]);
  assert.equal(activity.approvals.length, 2);
  assert.equal(activity.approvals[0]!.canDecide, true);
  assert.equal(activity.approvals[0]!.summary, "Writes");
  assert.equal(activity.steps.filter((step) => step.state === "waiting").length, 2);
});

test("run status snapshots reconcile terminal states, summaries and counts", () => {
  let activity = createRunActivity(scope());
  activity = applyRunStatus(activity, "waiting");
  assert.equal(activity.phase, "waiting");
  activity = applyRunStatus(activity, "running");
  assert.equal(activity.phase, "working");
  activity = applyRunStatus(activity, "retrying");
  assert.equal(activity.phase, "working");
  assert.deepEqual(activity.retrying, { attempt: 1 });
  activity = applyRunStatus(activity, "completed");
  assert.equal(activity.phase, "completed");
  assert.equal(activity.terminal, true);
  assert.equal(activity.retrying, undefined);

  const summary = { stepCount: 4, durationMs: 8400, status: "completed", hasErrors: false };
  const summaryActivity = activityFromSummary("history-run", "live", summary, { installation: "inst-1" });
  assert.equal(summaryActivity.phase, "completed");
  assert.equal(summaryActivity.terminal, true);
  assert.equal(summaryActivity.scope.runId, "history-run");
  assert.equal(activityStepCount(summaryActivity), 4);
  assert.equal(activityHeadline(summaryActivity).title, "Completed · 4 steps");
  assert.equal(elapsedSince(summaryActivity, 0), 8400);
  assert.equal(formatDuration(elapsedSince(summaryActivity, 0)), "8.4s");

  const withErrors = applyActivitySummary(summaryActivity, {
    stepCount: 4,
    durationMs: 8400,
    status: "completed",
    hasErrors: true,
  });
  assert.equal(activityHeadline(withErrors).title, "Completed · 4 steps");
  assert.equal(activityHeadline(withErrors).tone, "success");

  const merged = mergeSummary(createRunActivity(scope()), {
    stepCount: 2,
    durationMs: 600,
    status: "failed",
    hasErrors: true,
  });
  assert.equal(merged.phase, "failed");
  assert.equal(merged.terminal, true);
  assert.equal(merged.hasErrors, true);

  // Detail steps take precedence over the summary count once loaded.
  let detailed = createRunActivity(scope());
  detailed = applyLive(detailed, event("tool.completed", { callId: "c1", toolName: "search", isError: false }));
  detailed = applyRunStatus(detailed, "completed");
  detailed = applyActivitySummary(detailed, summary);
  assert.equal(detailed.steps.length, 1);
  assert.equal(activityStepCount(detailed), 1);
});

test("headline and timing selectors cover working, waiting, paused, retry and terminal states", () => {
  const t0 = 1_700_000_000_000;
  let activity = createRunActivity(scope());
  assert.equal(activityHeadline(activity).title, "Queued");

  activity = applyLive(activity, event("run.started", { timestampMs: t0 }));
  assert.equal(activityHeadline(activity).title, "Working");
  assert.equal(elapsedSince(activity, t0 + 1500), 1500);
  assert.equal(formatDuration(1500), "1.5s");
  assert.equal(formatDuration(300), "300ms");
  assert.equal(formatDuration(6100), "6.1s");
  assert.equal(formatDuration(65_000), "1m 5s");
  assert.equal(formatDuration(undefined), "");

  activity = applyLive(activity, event("run.retried", { attempt: 2, delayMs: 500 }, { created_at: new Date(t0 + 2000).toISOString() }));
  assert.equal(activity.retrying?.attempt, 2);
  assert.equal(activityHeadline(activity).title, "Retrying");

  activity = applyLive(activity, event("run.paused", { reason: "manual" }));
  assert.equal(activityHeadline(activity).title, "Paused");

  activity = applyLive(
    activity,
    event("run.waiting", { pendingApprovals: [{ requestId: "r1", toolName: "write", canDecide: true }] }),
  );
  assert.equal(activityHeadline(activity).title, "Waiting for approval");

  activity = applyLive(activity, event("run.completed", { finishReason: "stop" }, { created_at: new Date(t0 + 5000).toISOString() }));
  assert.equal(activityHeadline(activity).title, "Completed · 1 step");
  assert.equal(elapsedSince(activity, t0 + 999_999), 5000);

  let failed = applyRunStatus(createRunActivity(scope()), "failed");
  assert.equal(activityHeadline(failed).title, "Run failed");
  let cancelled = applyRunStatus(createRunActivity(scope()), "cancelled");
  assert.equal(activityHeadline(cancelled).title, "Stopped");
  let handedOff = createRunActivity(scope());
  handedOff = applyLive(handedOff, event("run.handoff", { reason: "transfer" }));
  assert.equal(activityHeadline(handedOff).title, "Handed off");
  failed = applyRunStatus(failed, "completed");
  assert.equal(failed.phase, "completed");
});

test("summary-only and fast text-only runs are hidden or deferred appropriately", () => {
  const now = 10_000;
  const fresh = createRunActivity(scope());
  const hiddenFast = evaluateActivityDisclosure(fresh, { now, startedAtMs: now - 100 });
  assert.equal(hiddenFast.kind, "hidden");

  const deferred = evaluateActivityDisclosure(fresh, { now, startedAtMs: now - 500 });
  assert.equal(deferred.kind, "compact");
  assert.equal(deferred.defaultExpanded, false);

  const activeWithSteps = reduceLive([
    event("run.started", { timestampMs: now - 500 }),
    event("tool.requested", { callId: "c1", toolName: "lookup" }),
  ]);
  const active = evaluateActivityDisclosure(activeWithSteps, { now });
  assert.equal(active.kind, "full");
  assert.equal(active.defaultExpanded, true);

  const cleanFinished = reduceLive([
    event("run.started", { timestampMs: now - 1000 }),
    event("tool.requested", { callId: "c1", toolName: "lookup" }),
    event("tool.completed", { callId: "c1", toolName: "lookup", isError: false }, { created_at: new Date(now - 200).toISOString() }),
    event("run.completed", {}, { created_at: new Date(now).toISOString() }),
  ]);
  const collapsed = evaluateActivityDisclosure(cleanFinished, { now });
  assert.equal(collapsed.kind, "full");
  assert.equal(collapsed.defaultExpanded, false);

  const failedStep = reduceLive([
    event("tool.requested", { callId: "c1", toolName: "lookup" }),
    event("tool.denied", { callId: "c1", toolName: "lookup", reason: "No" }),
    event("run.failed", { message: "Nope" }),
  ]);
  const expanded = evaluateActivityDisclosure(failedStep, { now });
  assert.equal(expanded.kind, "full");
  assert.equal(expanded.defaultExpanded, true);
  assert.deepEqual(expanded.pinnedStepIds, [failedStep.steps[0]!.id]);

  const cleanTextOnly = applyRunStatus(createRunActivity(scope()), "completed");
  assert.equal(evaluateActivityDisclosure(cleanTextOnly, { now }).kind, "hidden");

  const failedTextOnly = applyRunStatus(createRunActivity(scope()), "failed");
  assert.equal(evaluateActivityDisclosure(failedTextOnly, { now }).kind, "compact");

  const historySummary = activityFromSummary("hist", "live", {
    stepCount: 3,
    durationMs: 1200,
    status: "completed",
    hasErrors: false,
  });
  const historyDisclosure = evaluateActivityDisclosure(historySummary, { now });
  assert.equal(historyDisclosure.kind, "full");
  assert.equal(historyDisclosure.defaultExpanded, false);

  const hiddenSummary = activityFromSummary("hist-empty", "live", {
    stepCount: 0,
    durationMs: 220,
    status: "completed",
    hasErrors: false,
  });
  assert.equal(evaluateActivityDisclosure(hiddenSummary, { now }).kind, "hidden");
});

test("long activity lists are bounded while completed runs stay collapsed without pinned failures", () => {
  const steps: ActivityStep[] = Array.from({ length: 12 }, (_, index) => ({
    id: `s${index}`,
    kind: "tool",
    label: index === 1 ? "Delete" : `Tool ${index}`,
    state: index === 1 ? "denied" : "done",
    attempt: 1,
    attempts: [],
    started: true,
    firstSeenAt: index,
    simulated: false,
    events: [],
  }));
  const completedActivity: RunActivity = {
    ...createRunActivity(scope()),
    phase: "completed",
    terminal: true,
    hasErrors: true,
    steps,
    updatedAt: 20,
  };
  const completedBounded = visibleActivitySteps(completedActivity, { bound: 4 });
  assert.deepEqual(
    completedBounded.steps.map((step) => step.id),
    ["s8", "s9", "s10", "s11"],
  );
  assert.equal(completedBounded.hiddenCount, 8);
  const completedDisclosure = evaluateActivityDisclosure(completedActivity, { now: 50 });
  assert.deepEqual(completedDisclosure.pinnedStepIds, []);
  assert.equal(completedDisclosure.defaultExpanded, false);

  const failedActivity: RunActivity = {
    ...completedActivity,
    phase: "failed",
  };
  const bounded = visibleActivitySteps(failedActivity, { bound: 4 });
  assert.deepEqual(
    bounded.steps.map((step) => step.id),
    ["s1", "s8", "s9", "s10", "s11"],
  );
  assert.equal(bounded.hiddenCount, 7);
  assert.equal(bounded.hiddenIds.includes("s1"), false);
  const all = visibleActivitySteps(failedActivity, { bound: 4, showEarlier: true });
  assert.equal(all.steps.length, 12);
  assert.equal(all.hiddenCount, 0);

  const disclosure = evaluateActivityDisclosure(failedActivity, { now: 50 });
  assert.deepEqual(disclosure.pinnedStepIds, ["s1"]);
  assert.equal(disclosure.defaultExpanded, true);
});

test("reasoning.delta is ignored and MCP/internal tool labels stay clean", () => {
  const now = 10_000;
  let activity = reduceLive([
    event("run.started", { timestampMs: now }),
    event("reasoning.delta", { delta: "PRIVATE_REASONING" }),
  ]);
  assert.equal(activity.reasoningText, undefined);
  assert.deepEqual(activity.reasoningEventIds, []);
  assert.equal(activityHeadline(activity).title, "Working");
  assert.equal(evaluateActivityDisclosure(activity, { now }).kind, "hidden");
  assert.equal(JSON.stringify(activity).includes("PRIVATE_REASONING"), false);

  activity = applyLive(
    activity,
    event("tool.started", { callId: "s1", toolName: "search_tools", attempt: 1, timestampMs: now + 50 }),
  );
  assert.equal(activity.steps.find((step) => step.callId === "s1")!.label, "Finding tools");
  activity = applyLive(
    activity,
    event("tool.completed", { callId: "s1", toolName: "search_tools", isError: false }, { created_at: new Date(now + 100).toISOString() }),
  );
  assert.equal(activity.steps.find((step) => step.callId === "s1")!.label, "Loaded tools");

  activity = applyLive(
    activity,
    event("tool.completed", { callId: "l1", toolName: "mcp_linear__ListIssues", isError: false }, { created_at: new Date(now + 200).toISOString() }),
  );
  assert.equal(activity.steps.find((step) => step.callId === "l1")!.label, "Linear · List issues");
});

test("notice and classification helpers never treat transport loss as a run outcome", () => {
  assert.equal(streamNotice("open", true), null);
  assert.equal(streamNotice("disconnected", false), null);
  const reconnecting = streamNotice("reconnecting", true);
  assert.equal(reconnecting?.kind, "stream_interrupted");
  assert.match(reconnecting?.message ?? "", /continues on the server/i);
  const disconnected = streamNotice("disconnected", true);
  assert.equal(disconnected?.kind, "stream_closed");
  assert.match(disconnected?.message ?? "", /may still be active/i);

  assert.equal(approvalNotice("expired").kind, "approval_expired");
  assert.equal(approvalNotice("stale").kind, "approval_stale");
  assert.equal(approvalNotice("forbidden").tone, "danger");
  assert.equal(approvalNotice("error").tone, "danger");

  assert.equal(decisionFailureKind(409), "stale");
  assert.equal(decisionFailureKind(404), "stale");
  assert.equal(decisionFailureKind(403), "forbidden");
  assert.equal(decisionFailureKind(401), "forbidden");
  assert.equal(decisionFailureKind(410), "expired");
  assert.equal(decisionFailureKind(500), "error");
  assert.equal(decisionFailureKind(0), "error");

  assert.equal(startBoundary("tool.requested"), "requested");
  assert.equal(startBoundary("tool.started"), "started");
  assert.equal(startBoundary("tool.completed"), "outcome");
  assert.equal(startBoundary("tool.denied"), "outcome");
  assert.equal(startBoundary("text.delta"), undefined);

  const draft = createRunActivity(scope(), "draft");
  assert.equal(simulatedLabel(draft), true);
  assert.equal(simulatedLabel(createRunActivity(scope(), "live")), false);

  const modelActivity = reduceLive([
    event("model.started", { callId: "m1", requestedModel: "m" }, { created_at: "2026-01-01T00:00:01.000Z" }),
    event("model.failed", { callId: "m1", errorCode: "RATE" }, { created_at: "2026-01-01T00:00:02.000Z" }),
  ]);
  assert.equal(modelActivity.steps[0]!.state, "failed");
  assert.equal(modelActivity.steps[0]!.label, "Writing response");
  assert.equal(modelActivity.hasErrors, true);
});

test("context retrieval and maintenance events produce safe concise rows", () => {
  const activity = reduceLive([
    event("context.retrieval", { knowledgeCount: 4, memoryCount: 2 }),
    event("context.retrieval", { knowledgeCount: 0 }),
    event("context.retrieval_failed", { reason: "Index unavailable", required: true }),
    event("context.maintained", { prunedToolOutputs: 4 }),
    event("context.compacted", { droppedTurns: 2 }),
    event("context.usage", { usageRatio: 0.5 }),
    event("session.spawned", { sessionId: "child-1", agentId: "child-agent", depth: 1 }),
  ]);
  assert.equal(activity.steps.length, 3);
  assert.equal(activity.steps[0]!.label, "Retrieved 4 passages · Read 2 memory items");
  assert.equal(activity.steps[0]!.state, "done");
  assert.equal(activity.steps[0]!.started, false);
  assert.equal(activity.steps[1]!.label, "Reading documents");
  const failed = activity.steps[2]!;
  assert.equal(failed.state, "failed");
  assert.equal(failed.error, "Index unavailable");
  assert.equal(activity.hasErrors, true);
  // Maintenance/context signals stay out of Chat rows.
  assert.equal(activity.steps.some((step) => step.label.includes("compact")), false);
  assert.equal(activity.steps.some((step) => step.label.includes("spawn")), false);
});

test("normalized events reject unsafe fields from legacy stream payloads", () => {
  const normalized: NormalizedRunEvent | undefined = normalizeRunEvent(
    {
      id: "55",
      type: "tool.requested",
      data: {
        callId: "c1",
        toolName: "lookup",
        arguments: { query: "PRIVATE_QUERY" },
        result: "PRIVATE_RESULT",
        reasoning: "PRIVATE_REASONING",
        prompt: "PRIVATE_PROMPT",
      },
    },
    "live",
  );
  assert.ok(normalized);
  assert.equal(normalized.data.callId, "c1");
  assert.equal(normalized.data.toolName, "lookup");
  const serialized = JSON.stringify(normalized);
  assert.equal(serialized.includes("PRIVATE_"), false);
});

test("plain text-only runs stay uncluttered while model failures stay visible", () => {
  let active = reduceLive([
    event("model.started", { callId: "m1", requestedModel: "m" }, { created_at: "2026-01-01T00:00:01.000Z" }),
    event("text.delta", { delta: "Hi" }, { created_at: "2026-01-01T00:00:01.100Z" }),
  ]);
  assert.equal(activityStepCount(active), 0);
  assert.equal(activityHeadline(active).title, "Writing response");
  assert.equal(
    evaluateActivityDisclosure(active, { now: Date.parse("2026-01-01T00:00:01.200Z") }).kind,
    "hidden",
  );
  assert.equal(visibleActivitySteps(active).steps.length, 0);

  const completed = reduceLive([
    event("model.started", { callId: "m1", requestedModel: "m" }, { created_at: "2026-01-01T00:00:01.000Z" }),
    event("text.delta", { delta: "Hi" }, { created_at: "2026-01-01T00:00:01.100Z" }),
    event("model.completed", { callId: "m1", requestedModel: "m" }, { created_at: "2026-01-01T00:00:01.200Z" }),
    event("run.completed", { finishReason: "stop" }, { created_at: "2026-01-01T00:00:01.300Z" }),
  ]);
  assert.equal(activityStepCount(completed), 0);
  assert.equal(
    evaluateActivityDisclosure(completed, { now: Date.parse("2026-01-01T00:00:05.000Z") }).kind,
    "hidden",
  );

  const failedModel = reduceLive([
    event("model.started", { callId: "m1", requestedModel: "m" }, { created_at: "2026-01-01T00:00:01.000Z" }),
    event("model.failed", { callId: "m1", errorCode: "RATE" }, { created_at: "2026-01-01T00:00:02.000Z" }),
  ]);
  assert.equal(activityStepCount(failedModel), 1);
  assert.equal(visibleActivitySteps(failedModel).steps.length, 1);
  assert.equal(
    evaluateActivityDisclosure(failedModel, { now: Date.parse("2026-01-01T00:00:03.000Z") }).kind,
    "full",
  );
});

test("run.delegated creates a counted child step that freezes on parent completion", () => {
  const running = reduceLive([
    event("run.delegated", { childRunId: "child-1", childAgentId: "researcher" }, { created_at: "2026-01-01T00:00:01.000Z" }),
  ]);
  assert.equal(activityStepCount(running), 1);
  assert.equal(running.steps[0]!.kind, "child");
  assert.equal(running.steps[0]!.label, "Delegated to researcher");
  assert.equal(running.steps[0]!.state, "progress");

  const done = applyLive(running, event("run.completed", { finishReason: "stop" }, { created_at: "2026-01-01T00:00:04.000Z" }));
  assert.equal(done.steps[0]!.state, "done");
  assert.equal(done.steps[0]!.endedAt, Date.parse("2026-01-01T00:00:04.000Z"));
});

test("reconcileSnapshotApprovals enriches canDecide when live cursor is ahead without losing steps", () => {
  const live = reduceLive([
    event("tool.requested", { callId: "c1", toolName: "save_report" }, { id: "10" }),
    event("approval.requested", { requestId: "req-1", callId: "c1", toolName: "save_report" }, { id: "11" }),
    event("tool.started", { callId: "c2", toolName: "lookup" }, { id: "12" }),
  ]);
  assert.equal(live.approvals[0]!.canDecide, false);
  const merged = reconcileSnapshotApprovals(live, [
    {
      requestId: "req-1",
      callId: "c1",
      toolName: "save_report",
      canDecide: true,
      summary: "Creates report",
      expiresAt: "2026-01-01T01:00:00.000Z",
    },
    {
      requestId: "req-already-decided",
      callId: "c0",
      toolName: "old_tool",
      canDecide: true,
    },
  ]);
  assert.equal(merged.approvals.length, 1);
  assert.equal(merged.approvals[0]!.canDecide, true);
  assert.equal(merged.approvals[0]!.summary, "Creates report");
  assert.equal(merged.cursor, "12");
  assert.equal(merged.steps.length, 2);
});
