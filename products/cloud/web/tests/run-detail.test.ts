import assert from "node:assert/strict";
import test from "node:test";
import { setNexusTransport } from "../src/nexus-ui/api.ts";
import {
  buildActivitySnapshot,
  clearRunActivityCache,
  fetchRunActivity,
} from "../src/nexus-ui/runDetail.ts";
import {
  activityHeadline,
  activityStepCount,
  elapsedSince,
  type RunActivity,
} from "../src/nexus-ui/runActivity.ts";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("message boundaries keep pre-action commentary out of the recovered final answer", () => {
  const events = [
    { id: "1", type: "text.delta", data: { messageId: "m1", delta: "Checking issues." } },
    { id: "2", type: "message.completed", data: { messageId: "m1", turn: 1, content: "Checking issues.", hasToolCalls: true, toolCallIds: ["c1"] } },
    { id: "3", type: "tool.completed", data: { callId: "c1", toolName: "lookup", isError: false } },
    { id: "4", type: "text.delta", data: { messageId: "m2", delta: "Found three." } },
    { id: "5", type: "message.completed", data: { messageId: "m2", turn: 2, content: "Found three.", hasToolCalls: false, toolCallIds: [] } },
  ];
  const duringTools = buildActivitySnapshot(events.slice(0, 3), "r1");
  assert.equal(duringTools.hasMessageBoundaries, true);
  assert.equal(duringTools.baselineText, "");
  const reopened = buildActivitySnapshot([...events, events[4]], "r1");
  assert.equal(reopened.baselineText, "Found three.");
  assert.equal(reopened.hasMessageBoundaries, true);
});

function installFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
): { urls: string[]; restore: () => void } {
  const urls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    urls.push(url);
    return handler(url, init);
  };
  setNexusTransport({
    apiUrl: (path) => `http://agent.test${path}`,
    uiUrl: (path) => `http://agent.test${path}`,
    credentials: "omit",
    fetchImpl,
  });
  return {
    urls,
    restore: () => setNexusTransport(null),
  };
}

test("buildActivitySnapshot replays safe events once and reconstructs text", () => {
  const events = [
    { id: "1", type: "run.started", data: { agentId: "agent-1", timestampMs: 1000 }, created_at: "2026-01-01T00:00:01.000Z" },
    { id: "2", type: "text.delta", data: { delta: "Hel" }, created_at: "2026-01-01T00:00:01.100Z" },
    { id: "3", type: "tool.requested", data: { callId: "c1", toolName: "lookup" } },
    { id: "3", type: "tool.requested", data: { callId: "c1", toolName: "lookup" } },
    { id: "4", type: "tool.started", data: { callId: "c1", toolName: "lookup", attempt: 1, timestampMs: 1200 } },
    { id: "5", type: "text.delta", data: { delta: "lo" } },
    { id: "6", type: "tool.completed", data: { callId: "c1", toolName: "lookup", isError: false }, created_at: "2026-01-01T00:00:02.000Z" },
  ];
  const snapshot = buildActivitySnapshot(events, "run-42");
  assert.equal(snapshot.baselineText, "Hello");
  assert.equal(snapshot.lastEventId, "6");
  assert.equal(snapshot.activity.scope.runId, "run-42");
  assert.equal(snapshot.activity.steps.length, 1);
  assert.equal(snapshot.activity.steps[0]!.label, "Lookup");
  assert.equal(snapshot.activity.steps[0]!.state, "done");
  assert.equal(snapshot.activity.replayComplete, true);
  assert.equal(snapshot.activity.seenEventIds.length, 6);
  assert.equal(snapshot.activity.textEventIds.length, 2);
  assert.equal(snapshot.activity.cursor, "6");
  // Summary duration is never fabricated from unstarted steps.
  assert.equal(snapshot.activity.steps[0]!.startedAt, 1200);

  const draft = buildActivitySnapshot([], "draft-run", { mode: "draft", scope: { viewer: "v1", installation: "inst" } });
  assert.equal(draft.activity.mode, "draft");
  assert.equal(draft.activity.scope.installation, "inst");
  assert.equal(draft.activity.scope.viewer, "v1");
  assert.equal(draft.activity.scope.runId, "draft-run");
  assert.equal(draft.baselineText, "");
  assert.equal(draft.lastEventId, undefined);
});

test("fetchRunActivity uses the explicit activity view and builds pending approvals", async () => {
  clearRunActivityCache();
  const mock = installFetch(() =>
    jsonResponse(200, {
      view: "activity",
      status: "waiting",
      events: [
        { id: "1", type: "run.started", data: { agentId: "agent-1", timestampMs: 1000 }, created_at: "2026-01-01T00:00:01.000Z" },
        { id: "2", type: "text.delta", data: { delta: "Partial answer" }, created_at: "2026-01-01T00:00:01.100Z" },
        { id: "3", type: "tool.requested", data: { callId: "save-1", toolName: "save_report" } },
        { id: "4", type: "approval.requested", data: { requestId: "req-1", callId: "save-1", toolName: "save_report", summary: "Writes report" } },
      ],
      pendingApprovals: [
        {
          requestId: "req-1",
          callId: "save-1",
          toolName: "save_report",
          canDecide: true,
          summary: "Writes report",
          expiresAt: "2026-01-01T01:00:00.000Z",
          arguments: { secret: "PRIVATE_ARGUMENT" },
        },
      ],
    }),
  );
  try {
    const result = await fetchRunActivity("run-abc", {
      mode: "live",
      scope: { installation: "inst", viewer: "viewer" },
    });
    assert.equal(result.source, "replay");
    assert.equal(result.status, "waiting");
    assert.equal(result.pendingCount, 1);
    assert.equal(result.baselineText, "Partial answer");
    assert.equal(result.lastEventId, "4");
    assert.equal(result.activity.scope.runId, "run-abc");
    assert.equal(result.activity.scope.installation, "inst");
    assert.equal(result.activity.scope.viewer, "viewer");
    assert.equal(result.activity.phase, "waiting");
    assert.equal(result.activity.approvals.length, 1);
    assert.equal(result.activity.approvals[0]!.canDecide, true);
    assert.equal(result.activity.approvals[0]!.summary, "Writes report");
    assert.equal(result.activity.approvals[0]!.expiresAt, "2026-01-01T01:00:00.000Z");
    assert.equal(result.activity.steps.length, 1);
    assert.equal(result.activity.steps[0]!.state, "waiting");
    // The unsigned raw argument payload is never copied into the view model.
    assert.equal(JSON.stringify(result).includes("PRIVATE_ARGUMENT"), false);
    assert.equal(mock.urls.length, 1);
    assert.match(mock.urls[0]!, /\/v1\/runs\/run-abc\/activity\?view=activity$/);
  } finally {
    mock.restore();
  }
});

test("fetchRunActivity reports honest unavailable states for legacy or failed reads", async () => {
  clearRunActivityCache();
  let mock = installFetch(() =>
    jsonResponse(200, {
      events: [
        { id: "1", type: "tool.requested", data: { callId: "c1", toolName: "legacy" } },
      ],
    }),
  );
  try {
    // Legacy shape without the explicit view marker is never parsed as safe detail.
    const legacy = await fetchRunActivity("legacy-run");
    assert.equal(legacy.source, "unavailable");
    assert.equal(legacy.pendingCount, 0);
    assert.equal(legacy.unavailableReason, "unsupported");
    assert.equal(legacy.activity.steps.length, 0);
    assert.equal(legacy.activity.phase, "queued");
    assert.equal(legacy.activity.approvals.length, 0);
    assert.equal(legacy.baselineText, undefined);
  } finally {
    mock.restore();
  }

  // A response that claims the view but omits the event array is also rejected.
  mock = installFetch(() => jsonResponse(200, { view: "activity", status: "completed" }));
  try {
    const malformed = await fetchRunActivity("bad-run");
    assert.equal(malformed.source, "unavailable");
    assert.equal(malformed.unavailableReason, "unsupported");
    assert.equal(malformed.activity.steps.length, 0);
  } finally {
    mock.restore();
  }

  mock = installFetch(() => {
    throw new TypeError("offline");
  });
  try {
    const offline = await fetchRunActivity("offline-run");
    assert.equal(offline.source, "unavailable");
    assert.equal(offline.unavailableReason, "offline");
    assert.equal(offline.pendingCount, 0);
  } finally {
    mock.restore();
  }

  mock = installFetch(() =>
    jsonResponse(403, { error: { code: "FORBIDDEN", message: "No access" } }),
  );
  try {
    const forbidden = await fetchRunActivity("forbidden-run");
    assert.equal(forbidden.source, "unavailable");
    assert.equal(forbidden.unavailableReason, "forbidden");
    assert.equal(forbidden.activity.steps.length, 0);
  } finally {
    mock.restore();
  }
});

test("fetchRunActivity reconciles summary-style completed status with allowlisted events", async () => {
  clearRunActivityCache();
  const mock = installFetch(() =>
    jsonResponse(200, {
      view: "activity",
      status: "completed",
      events: [
        { id: "10", type: "tool.requested", data: { callId: "a", toolName: "lookup" } },
        { id: "11", type: "tool.started", data: { callId: "a", toolName: "lookup", attempt: 1, timestampMs: 10_000 } },
        { id: "12", type: "tool.completed", data: { callId: "a", toolName: "lookup", isError: false }, created_at: new Date(10_400).toISOString() },
        { id: "13", type: "run.completed", data: { finishReason: "stop" }, created_at: new Date(11_000).toISOString() },
      ],
      pendingApprovals: [],
    }),
  );
  try {
    const result = await fetchRunActivity("done-run", { mode: "draft" });
    assert.equal(result.source, "replay");
    const activity: RunActivity = result.activity;
    assert.equal(activity.mode, "draft");
    assert.equal(activity.phase, "completed");
    assert.equal(activity.terminal, true);
    assert.equal(activityStepCount(activity), 1);
    assert.equal(activityHeadline(activity).title, "Completed · 1 step");
    assert.equal(elapsedSince(activity, 999_999), 1000);
    assert.equal(activity.steps[0]!.endedAt! - activity.steps[0]!.startedAt!, 400);
  } finally {
    mock.restore();
  }
});

test("fetchRunActivity passes includeDeltas=0 when requested for historical expansion", async () => {
  clearRunActivityCache();
  const mock = installFetch(() =>
    jsonResponse(200, {
      view: "activity",
      status: "completed",
      events: [
        { id: "1", type: "run.completed", data: { finishReason: "stop" }, created_at: "2026-01-01T00:00:02.000Z" },
      ],
      pendingApprovals: [],
    }),
  );
  try {
    const result = await fetchRunActivity("hist-run", { includeDeltas: false });
    assert.equal(result.source, "replay");
    assert.equal(mock.urls.length, 1);
    assert.match(mock.urls[0]!, /\/v1\/runs\/hist-run\/activity\?view=activity&includeDeltas=0$/);
  } finally {
    mock.restore();
  }
});
