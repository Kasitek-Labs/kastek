import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ActivityNoticeBanner,
  ActivityTrace,
  HistoricalActivityTrace,
} from "../src/nexus-ui/features/ActivityTrace.tsx";
import {
  applyRunEvent,
  applyRunStatus,
  createRunActivity,
  groupActivitySteps,
  normalizeRunEvent,
  type ActivityStep,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "../src/nexus-ui/runActivity.ts";

function scope(runId = "run-1"): RunScope {
  return {
    installation: "inst-1",
    workspace: "ws-1",
    viewer: "viewer-1",
    runId,
  };
}

let eventCounter = 0;
function event(type: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  eventCounter += 1;
  return { id: `cmp-${eventCounter}`, type, data, ...extra };
}

function build(
  events: readonly unknown[],
  options: { runId?: string; mode?: RunActivityMode } = {},
): RunActivity {
  let activity = createRunActivity(scope(options.runId ?? "run-1"), options.mode ?? "live");
  for (const input of events) {
    const normalized = normalizeRunEvent(input, "live");
    if (!normalized) continue;
    activity = applyRunEvent(activity, normalized, { frameId: normalized.id });
  }
  return activity;
}

const noop = () => undefined;

test("renders a compact expandable activity block with requested vs confirmed-start rows", () => {
  const now = Date.now();
  const activity = build([
    event("run.started", { timestampMs: now - 1200 }),
    event("tool.requested", { callId: "a", toolName: "lookup_alpha", arguments: { secret: "PRIVATE" } }),
    event("tool.requested", { callId: "b", toolName: "lookup_beta", arguments: { secret: "PRIVATE" } }),
    event("tool.started", { callId: "a", toolName: "lookup_alpha", attempt: 1, timestampMs: now - 400 }),
  ]);
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now - 1200,
    }),
  );
  assert.match(html, /class="run-activity /);
  assert.match(html, /data-run-id="run-1"/);
  assert.match(html, /aria-label="Run activity"/);
  assert.match(html, /aria-expanded="true"/);
  assert.match(html, /aria-controls="run-activity-steps-run-1"/);
  assert.match(html, /Lookup alpha/);
  assert.match(html, /Lookup beta/);
  assert.match(html, /class="run-activity-step-state">running</);
  assert.match(html, /class="run-activity-step-state">requested</);
  assert.match(html, /class="run-activity-elapsed">/);
  assert.match(html, /aria-live="polite"/);
  assert.equal(html.includes("PRIVATE"), false);
});

test("renders retry history in one row and keeps attempt outcomes explicit", () => {
  const now = Date.now();
  const activity = build([
    event("run.started", { timestampMs: now - 1800 }),
    event("tool.requested", { callId: "c1", toolName: "fetch" }),
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 1, timestampMs: now - 900 }),
    event("tool.retried", { callId: "c1", toolName: "fetch", attempt: 1, delayMs: 200, reason: "temporary" }),
    event("tool.started", { callId: "c1", toolName: "fetch", attempt: 2, timestampMs: now - 500 }),
    event("tool.completed", { callId: "c1", toolName: "fetch", isError: false }, { created_at: new Date(now - 200).toISOString() }),
  ]);
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.equal((html.match(/class="run-activity-step state-done"/g) ?? []).length, 1);
  assert.match(html, /Fetch/);
  assert.match(html, /2 attempts/);
  assert.match(html, /failed → done/);
  assert.match(html, /aria-label="2 attempts: failed → done"/);
});

test("keeps completed runs clean and collapsed even when tool calls failed or retried", () => {
  const now = Date.now();
  const activity = build([
    event("run.started", { timestampMs: now - 2000 }),
    event("reasoning.delta", { delta: "Planning steps quietly." }),
    event("tool.requested", { callId: "d1", toolName: "delete" }),
    event("tool.denied", { callId: "d1", toolName: "delete", reason: "Policy denied" }),
    event("tool.requested", { callId: "t1", toolName: "slow" }),
    event("tool.started", { callId: "t1", toolName: "slow", attempt: 1, timestampMs: now - 1000 }),
    event("tool.timed_out", { callId: "t1", toolName: "slow", message: "Timed out after 5000ms" }),
    event("tool.completed", { callId: "f1", toolName: "mcp_linear__ListIssues", isError: true, message: "Write failed" }),
    event("tool.completed", { callId: "f2", toolName: "mcp_linear__ListIssues", isError: true, message: "Write failed" }),
    event("tool.completed", { callId: "f3", toolName: "mcp_linear__ListIssues", isError: true, message: "Write failed" }),
    event("run.completed", {}, { created_at: new Date(now - 100).toISOString() }),
  ]);
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.match(html, /Completed · 5 steps/);
  assert.equal(html.includes("Completed with errors"), false);
  assert.equal(html.includes("Thought:"), false);
  assert.match(html, /aria-expanded="false"/);
  assert.equal(html.includes("state-denied"), false);
  assert.equal(html.includes("state-failed"), false);
  assert.equal(html.includes("Linear · List issues"), false);

  const failedRun = build([
    event("run.started", { timestampMs: now - 1000 }),
    event("tool.requested", { callId: "d1", toolName: "delete" }),
    event("tool.denied", { callId: "d1", toolName: "delete", reason: "Policy denied" }),
    event("run.failed", { message: "Failed" }),
  ]);
  const failedHtml = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity: failedRun,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.match(failedHtml, /Run failed/);
  assert.match(failedHtml, /aria-expanded="true"/);
  assert.match(failedHtml, /Delete/);
  assert.match(failedHtml, /Policy denied/);
  assert.match(failedHtml, /state-denied/);
});

test("streams muted thinking without a title and folds repeated tool calls when expanded", () => {
  const now = Date.now();
  const live = build([
    event("run.started", { timestampMs: now - 1200 }),
    event("reasoning.delta", { delta: "Checking open issues " }),
    event("reasoning.delta", { delta: "in Linear." }),
  ]);
  const liveHtml = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: live, canDecide: true, onDecide: noop }),
  );
  assert.match(liveHtml, /Thinking/);
  assert.match(liveHtml, /Checking open issues in Linear\./);
  assert.equal(liveHtml.includes("Thought:"), false);
  assert.equal(liveHtml.includes("state-pending"), false);

  const completed = build([
    event("run.started", { timestampMs: now - 1200 }),
    event("reasoning.delta", { delta: "Checking open issues in Linear." }),
    event("tool.completed", { callId: "l1", toolName: "mcp_linear__ListIssues", isError: true }, { created_at: new Date(now - 300).toISOString() }),
    event("tool.completed", { callId: "l2", toolName: "mcp_linear__ListIssues", isError: true }, { created_at: new Date(now - 200).toISOString() }),
    event("tool.completed", { callId: "l3", toolName: "mcp_linear__ListIssues", isError: true }, { created_at: new Date(now - 100).toISOString() }),
    event("run.completed", {}, { created_at: new Date(now).toISOString() }),
  ]);
  const groups = groupActivitySteps(completed.steps, now);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]!.count, 3);
  assert.equal(groups[0]!.step.label, "Linear · List issues");
  assert.equal(groups[0]!.rawToolName, "mcp_linear__ListIssues");
});

test("collapses clean successes by default and hides short text-only runs", () => {
  const now = Date.now();
  const clean = build([
    event("run.started", { timestampMs: now - 1500 }),
    event("tool.requested", { callId: "c1", toolName: "lookup" }),
    event("tool.started", { callId: "c1", toolName: "lookup", attempt: 1, timestampMs: now - 1200 }),
    event("tool.completed", { callId: "c1", toolName: "lookup", isError: false }, { created_at: new Date(now - 900).toISOString() }),
    event("run.completed", {}, { created_at: new Date(now - 800).toISOString() }),
  ]);
  const collapsed = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: clean, canDecide: true, onDecide: noop }),
  );
  assert.match(collapsed, /Completed · 1 step/);
  assert.match(collapsed, /aria-expanded="false"/);
  assert.equal(collapsed.includes("run-activity-body"), false);
  assert.equal(collapsed.includes("Lookup"), false);

  const fast = createRunActivity(scope());
  const hidden = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity: fast,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now,
    }),
  );
  assert.equal(hidden, "");

  const slowNoSteps = createRunActivity(scope());
  const compact = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity: slowNoSteps,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now - 1000,
    }),
  );
  assert.match(compact, /Queued/);
  assert.match(compact, /aria-expanded="false"/);
  assert.equal(compact.includes("run-activity-body"), false);

  const finishedText = applyRunStatus(createRunActivity(scope()), "completed");
  const hiddenFinished = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: finishedText, canDecide: true, onDecide: noop }),
  );
  assert.equal(hiddenFinished, "");

  const failedText = applyRunStatus(createRunActivity(scope()), "failed");
  const failedHtml = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: failedText, canDecide: true, onDecide: noop }),
  );
  assert.match(failedHtml, /Run failed/);
});

test("marks Draft runs and simulated tool steps explicitly", () => {
  const now = Date.now();
  const activity = build(
    [
      event("run.started", { timestampMs: now - 800 }),
      event("tool.requested", { callId: "w1", toolName: "save_report" }),
      event("tool.started", { callId: "w1", toolName: "save_report", attempt: 1, timestampMs: now - 500 }),
    ],
    { mode: "draft" },
  );
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, { activity, canDecide: true, onDecide: noop }),
  );
  assert.match(html, /class="run-activity-sim">Simulated</);
  assert.match(html, /class="run-activity-sim">simulated</);
  assert.match(html, /Save report/);
});

test("offers approval actions only to eligible viewers and keeps other cards actionable", () => {
  const now = Date.now();
  const expiresAt = new Date(now + 60_000).toISOString();
  const eligible = build([
    event("tool.requested", { callId: "s1", toolName: "save_report" }),
    event("approval.requested", {
      requestId: "req-1",
      callId: "s1",
      toolName: "save_report",
      canDecide: true,
      summary: "Writes a report",
      expiresAt,
    }),
    event("run.waiting", {
      pendingApprovals: [
        {
          requestId: "req-1",
          callId: "s1",
          toolName: "save_report",
          canDecide: true,
          summary: "Writes a report",
          expiresAt,
        },
      ],
    }),
  ]);
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: eligible, canDecide: true, onDecide: noop }),
  );
  assert.match(html, /Waiting for approval/);
  assert.match(html, /save_report/);
  assert.match(html, /Writes a report/);
  assert.match(html, />Approve once<\/button>/);
  assert.match(html, />Deny<\/button>/);
  assert.match(html, /Expires in /);

  const ineligible = build([
    event("tool.requested", { callId: "s1", toolName: "save_report" }),
    event("approval.requested", {
      requestId: "req-1",
      callId: "s1",
      toolName: "save_report",
      canDecide: false,
      cannotDecideReason: "not_run_owner",
      summary: "Writes a report",
    }),
    event("run.waiting", {
      pendingApprovals: [
        {
          requestId: "req-1",
          callId: "s1",
          toolName: "save_report",
          canDecide: false,
          cannotDecideReason: "not_run_owner",
          summary: "Writes a report",
        },
      ],
    }),
  ]);
  const ineligibleHtml = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: ineligible, canDecide: true, onDecide: noop }),
  );
  assert.match(ineligibleHtml, /Only the run owner can decide this request\./);
  assert.equal(ineligibleHtml.includes("Approve once"), false);
  assert.equal(ineligibleHtml.includes(">Deny</button>"), false);

  const expiredAt = new Date(now - 1000).toISOString();
  const expiredActivity = build([
    event("tool.requested", { callId: "s1", toolName: "save_report" }),
    event("approval.requested", {
      requestId: "req-1",
      callId: "s1",
      toolName: "save_report",
      canDecide: true,
      expiresAt: expiredAt,
    }),
    event("run.waiting", {
      pendingApprovals: [
        { requestId: "req-1", callId: "s1", toolName: "save_report", canDecide: true, expiresAt: expiredAt },
      ],
    }),
  ]);
  const expiredHtml = renderToStaticMarkup(
    createElement(ActivityTrace, { activity: expiredActivity, canDecide: true, onDecide: noop }),
  );
  assert.match(expiredHtml, />Expired</);
  assert.match(expiredHtml, /This request is no longer pending\./);
  assert.equal(expiredHtml.includes("Approve once"), false);

  const twoApprovals = build([
    event("approval.requested", { requestId: "req-1", callId: "a", toolName: "first", canDecide: true }),
    event("approval.requested", { requestId: "req-2", callId: "b", toolName: "second", canDecide: true }),
    event("run.waiting", {
      pendingApprovals: [
        { requestId: "req-1", callId: "a", toolName: "first", canDecide: true },
        { requestId: "req-2", callId: "b", toolName: "second", canDecide: true },
      ],
    }),
  ]);
  const busyHtml = renderToStaticMarkup(
    createElement(ActivityTrace, {
      activity: twoApprovals,
      canDecide: true,
      onDecide: noop,
      decidingRequestIds: ["req-1"],
    }),
  );
  assert.match(busyHtml, /Sending…/);
  assert.equal((busyHtml.match(/>Approve once<\/button>/g) ?? []).length, 1);
  assert.equal((busyHtml.match(/>Deny<\/button>/g) ?? []).length, 2);
  assert.match(busyHtml, /disabled=""[^>]*>Sending…<\/button>/);
  assert.equal((busyHtml.match(/disabled=""[^>]*>Deny<\/button>/g) ?? []).length, 1);
});

test("bounds long lists while offering earlier steps and keeping pinned failures on failed runs", () => {
  const steps: ActivityStep[] = Array.from({ length: 12 }, (_, index) => ({
    id: `step-${index}`,
    kind: "tool",
    label: index === 1 ? "Delete" : `Tool ${index}`,
    state: index === 1 ? "denied" : "done",
    attempt: 1,
    attempts: [],
    started: true,
    simulated: false,
    events: [],
  }));
  const activity: RunActivity = {
    ...createRunActivity(scope()),
    phase: "failed",
    terminal: true,
    hasErrors: true,
    steps,
    updatedAt: 20,
  };
  const html = renderToStaticMarkup(
    createElement(ActivityTrace, { activity, canDecide: true, onDecide: noop }),
  );
  assert.match(html, /Show 3 earlier steps/);
  assert.match(html, /Delete/);
  assert.match(html, /Tool 11/);
  assert.equal(html.includes("Tool 3"), false);
});

test("historical summaries collapse, lazy-load only after expansion, and show unavailable states", () => {
  const html = renderToStaticMarkup(
    createElement(HistoricalActivityTrace, {
      runId: "hist-1",
      mode: "live",
      summary: { stepCount: 4, durationMs: 8400, status: "completed", hasErrors: false },
      scope: { installation: "inst-1" },
    }),
  );
  assert.match(html, /data-run-id="hist-1"/);
  assert.match(html, /Completed · 4 steps/);
  assert.match(html, /8\.4s/);
  assert.match(html, /aria-expanded="false"/);
  assert.equal(html.includes("run-activity-body"), false);
  assert.equal(html.includes("Loading run details"), false);

  const hidden = renderToStaticMarkup(
    createElement(HistoricalActivityTrace, {
      runId: "hist-empty",
      mode: "live",
      summary: { stepCount: 0, durationMs: 200, status: "completed", hasErrors: false },
    }),
  );
  assert.equal(hidden, "");

  const errors = renderToStaticMarkup(
    createElement(HistoricalActivityTrace, {
      runId: "hist-err",
      mode: "live",
      summary: { stepCount: 2, durationMs: 1200, status: "completed", hasErrors: true },
    }),
  );
  assert.match(errors, /Completed · 2 steps/);
  assert.equal(errors.includes("Completed with errors"), false);

  const failed = renderToStaticMarkup(
    createElement(HistoricalActivityTrace, {
      runId: "hist-fail",
      mode: "draft",
      summary: { stepCount: 1, durationMs: 600, status: "failed", hasErrors: true },
    }),
  );
  assert.match(failed, /Run failed/);
  assert.match(failed, /Simulated/);

  // Retained messages without summary evidence still expose an honest, lazy block.
  const noSummary = renderToStaticMarkup(
    createElement(HistoricalActivityTrace, { runId: "hist-nosummary", mode: "live" }),
  );
  assert.match(noSummary, />Activity</);
  assert.match(noSummary, /aria-expanded="false"/);
  assert.equal(noSummary.includes("Completed ·"), false);
});

test("notice banners announce transport state without implying a failed run", () => {
  const html = renderToStaticMarkup(
    createElement(ActivityNoticeBanner, {
      notice: {
        kind: "stream_closed",
        message: "Live updates stopped. The run may still be active.",
        tone: "warning",
      },
      onRetry: noop,
    }),
  );
  assert.match(html, /role="status"/);
  assert.match(html, /Live updates stopped\. The run may still be active\./);
  assert.match(html, />Reconnect<\/button>/);
  assert.equal(html.includes("Run failed"), false);

  const danger = renderToStaticMarkup(
    createElement(ActivityNoticeBanner, {
      notice: { kind: "approval_forbidden", message: "No access", tone: "danger" },
    }),
  );
  assert.match(danger, /role="alert"/);
});
