import assert from "node:assert/strict";
import test from "node:test";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SharedDesignProvider } from "@kasitek-labs/ui/design-provider";
import {
  ActivityNoticeBanner,
  ActivityTrace,
  HistoricalActivityTrace,
} from "../src/nexus-ui/features/ActivityTrace.tsx";
import { runActivityToExecutionProps } from "../src/nexus-ui/features/chatAdapters.ts";
import {
  applyRunEvent,
  applyRunStatus,
  createRunActivity,
  normalizeRunEvent,
  type ActivityStep,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "../src/nexus-ui/runActivity.ts";

function render(element: ReactElement): string {
  return renderToStaticMarkup(createElement(SharedDesignProvider, null, element));
}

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

test("renders public updates beside their own actions and keeps the answer separate", () => {
  const activity = build([
    event("reasoning.delta", { delta: "PRIVATE_REASONING" }),
    event("message.completed", { messageId: "m1", turn: 1, content: "Checking issues.", hasToolCalls: true, toolCallIds: ["a"] }),
    event("tool.requested", { callId: "a", turn: 1, toolName: "lookup_alpha" }),
    event("tool.completed", { callId: "a", turn: 1, toolName: "lookup_alpha", isError: false }),
    event("message.completed", { messageId: "m2", turn: 2, content: "Checking dates.", hasToolCalls: true, toolCallIds: ["b"] }),
    event("tool.requested", { callId: "b", turn: 2, toolName: "lookup_beta" }),
    event("message.completed", { messageId: "m3", turn: 3, content: "FINAL_ANSWER", hasToolCalls: false, toolCallIds: [] }),
  ]);
  const html = render(createElement(ActivityTrace, { activity, canDecide: false, onDecide: noop }));
  assert.ok(html.indexOf("Checking issues.") < html.indexOf("Lookup alpha"));
  assert.ok(html.indexOf("Lookup alpha") < html.indexOf("Checking dates."));
  assert.ok(html.indexOf("Checking dates.") < html.indexOf("Lookup beta"));
  assert.equal(html.includes("PRIVATE_REASONING"), false);
  assert.equal(html.includes("FINAL_ANSWER"), false);
});

test("renders a compact expandable activity block with requested vs confirmed-start rows", () => {
  const now = Date.now();
  const activity = build([
    event("run.started", { timestampMs: now - 1200 }),
    event("tool.requested", { callId: "a", toolName: "lookup_alpha", arguments: { secret: "PRIVATE" } }),
    event("tool.requested", { callId: "b", toolName: "lookup_beta", arguments: { secret: "PRIVATE" } }),
    event("tool.started", { callId: "a", toolName: "lookup_alpha", attempt: 1, timestampMs: now - 400 }),
  ]);
  const html = render(
    createElement(ActivityTrace, {
      activity,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now - 1200,
    }),
  );
  assert.match(html, /class="kt-exec-activity /);
  assert.match(html, /data-run-id="run-1"/);
  assert.match(html, /aria-label="Run activity"/);
  assert.match(html, /data-live="true"/);
  assert.match(html, /Lookup alpha/);
  assert.match(html, /Lookup beta/);
  assert.match(html, /class="kt-exec-step-desc">lookup_alpha · running</);
  assert.match(html, /class="kt-exec-step-desc">lookup_beta · requested</);
  assert.match(html, /class="kt-exec-step-duration">/);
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
  const html = render(
    createElement(ActivityTrace, {
      activity,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.equal((html.match(/data-status="success" data-step-id="tool:c1"/g) ?? []).length, 1);
  assert.match(html, /Fetch/);
  assert.match(html, /2 attempts/);
  assert.match(html, /failed → done/);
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
  const html = render(
    createElement(ActivityTrace, {
      activity,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.match(html, /Completed/);
  assert.equal(html.includes("Completed with errors"), false);
  assert.equal(html.includes("Thought:"), false);
  assert.match(html, /aria-expanded="false"/);
  assert.equal(html.includes("data-status=\"denied\""), false);
  assert.equal(html.includes("data-status=\"error\""), false);
  assert.equal(html.includes("Linear · List issues"), false);

  const grouped = runActivityToExecutionProps(activity);
  const linearRow = grouped.steps.find((step) => step.name === "Linear · List issues");
  assert.ok(linearRow);
  assert.match(linearRow.description ?? "", /mcp_linear__ListIssues/);
  assert.match(linearRow.description ?? "", /×3/);

  const failedRun = build([
    event("run.started", { timestampMs: now - 1000 }),
    event("tool.requested", { callId: "d1", toolName: "delete" }),
    event("tool.denied", { callId: "d1", toolName: "delete", reason: "Policy denied" }),
    event("run.failed", { message: "Failed" }),
  ]);
  const failedHtml = render(
    createElement(ActivityTrace, {
      activity: failedRun,
      canDecide: false,
      onDecide: noop,
    }),
  );
  assert.match(failedHtml, /Run failed/);
  assert.match(failedHtml, /data-status="denied"/);
  assert.match(failedHtml, /Policy denied/);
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
  const collapsed = render(
    createElement(ActivityTrace, { activity: clean, canDecide: true, onDecide: noop }),
  );
  assert.match(collapsed, /Completed/);
  assert.match(collapsed, /aria-expanded="false"/);
  assert.equal(collapsed.includes("kt-activity-completed"), false);
  assert.equal(collapsed.includes("Lookup"), false);

  const fast = createRunActivity(scope());
  const hidden = render(
    createElement(ActivityTrace, {
      activity: fast,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now,
    }),
  );
  assert.equal(hidden.includes("kt-exec-activity"), false);

  const slowNoSteps = createRunActivity(scope());
  const compact = render(
    createElement(ActivityTrace, {
      activity: slowNoSteps,
      canDecide: true,
      onDecide: noop,
      startedAtMs: now - 1000,
    }),
  );
  assert.match(compact, /Queued/);
  assert.match(compact, /aria-expanded="false"/);
  assert.equal(compact.includes("kt-exec-steps"), false);

  const finishedText = applyRunStatus(createRunActivity(scope()), "completed");
  const hiddenFinished = render(
    createElement(ActivityTrace, { activity: finishedText, canDecide: true, onDecide: noop }),
  );
  assert.equal(hiddenFinished.includes("kt-exec-activity"), false);

  const failedText = applyRunStatus(createRunActivity(scope()), "failed");
  const failedHtml = render(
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
  const html = render(
    createElement(ActivityTrace, { activity, canDecide: true, onDecide: noop }),
  );
  assert.match(html, />Simulated</);
  assert.match(html, /class="kt-exec-step-desc">save_report · simulated · running</);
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
  const html = render(
    createElement(ActivityTrace, { activity: eligible, canDecide: true, onDecide: noop }),
  );
  assert.match(html, /Waiting for approval/);
  assert.match(html, /save_report/);
  assert.match(html, /Writes a report/);
  assert.match(html, /<span>Approve once<\/span><\/button>/);
  assert.match(html, /<span>Deny<\/span><\/button>/);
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
  const ineligibleHtml = render(
    createElement(ActivityTrace, { activity: ineligible, canDecide: true, onDecide: noop }),
  );
  assert.match(ineligibleHtml, /Only the run owner can decide this request\./);
  assert.equal(ineligibleHtml.includes("Approve once"), false);
  assert.equal(ineligibleHtml.includes("<span>Deny</span></button>"), false);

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
  const expiredHtml = render(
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
  const busyHtml = render(
    createElement(ActivityTrace, {
      activity: twoApprovals,
      canDecide: true,
      onDecide: noop,
      decidingRequestIds: ["req-1"],
    }),
  );
  assert.match(busyHtml, /Sending…/);
  assert.equal((busyHtml.match(/<span>Approve once<\/span><\/button>/g) ?? []).length, 1);
  assert.equal((busyHtml.match(/<span>Deny<\/span><\/button>/g) ?? []).length, 2);
  assert.match(busyHtml, /disabled=""[^>]*>[\s\S]*?<span>Sending…<\/span><\/button>/);
  assert.equal((busyHtml.match(/disabled=""[^>]*><span>Deny<\/span><\/button>/g) ?? []).length, 1);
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
  const html = render(
    createElement(ActivityTrace, { activity, canDecide: true, onDecide: noop }),
  );
  assert.match(html, /Show 3 earlier groups/);
  assert.match(html, /Delete/);
  assert.match(html, /Tool 11/);
  assert.equal(html.includes("Tool 3"), false);
});

test("historical summaries collapse, lazy-load only after expansion, and show unavailable states", () => {
  const html = render(
    createElement(HistoricalActivityTrace, {
      runId: "hist-1",
      mode: "live",
      summary: { stepCount: 4, durationMs: 8400, status: "completed", hasErrors: false },
      scope: { installation: "inst-1" },
    }),
  );
  assert.match(html, /data-run-id="hist-1"/);
  assert.match(html, /Completed/);
  assert.equal(html.includes("8.4s"), false);
  assert.match(html, /aria-expanded="false"/);
  assert.equal(html.includes("kt-activity-completed"), false);
  assert.equal(html.includes("Loading run details"), false);

  const hidden = render(
    createElement(HistoricalActivityTrace, {
      runId: "hist-empty",
      mode: "live",
      summary: { stepCount: 0, durationMs: 200, status: "completed", hasErrors: false },
    }),
  );
  assert.equal(hidden.includes("kt-exec-activity"), false);

  const errors = render(
    createElement(HistoricalActivityTrace, {
      runId: "hist-err",
      mode: "live",
      summary: { stepCount: 2, durationMs: 1200, status: "completed", hasErrors: true },
    }),
  );
  assert.match(errors, /Completed/);
  assert.equal(errors.includes("Completed with errors"), false);

  const failed = render(
    createElement(HistoricalActivityTrace, {
      runId: "hist-fail",
      mode: "draft",
      summary: { stepCount: 1, durationMs: 600, status: "failed", hasErrors: true },
    }),
  );
  assert.match(failed, /Run failed/);
  assert.match(failed, /Simulated/);

  // Retained messages without summary evidence still expose an honest, lazy block.
  const noSummary = render(
    createElement(HistoricalActivityTrace, { runId: "hist-nosummary", mode: "live" }),
  );
  assert.match(noSummary, />Activity</);
  assert.match(noSummary, /aria-expanded="false"/);
  assert.equal(noSummary.includes("Completed ·"), false);
});

test("notice banners announce transport state without implying a failed run", () => {
  const html = render(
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

  const danger = render(
    createElement(ActivityNoticeBanner, {
      notice: { kind: "approval_forbidden", message: "No access", tone: "danger" },
    }),
  );
  assert.match(danger, /role="alert"/);
});
