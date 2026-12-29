import test from "node:test";
import assert from "node:assert/strict";
import {
  budgetMetrics,
  toolCallAvailability,
  trajectoryFromExecution,
  trajectoryFromResponse,
  trajectoryToExecutionSteps,
  type InspectionTrajectoryStep,
} from "../src/lib/trajectory.js";

const trajectoryNdjson = [
  { type: "meta", meta: { schema_version: "ATIF-v2.0", document_type: "trajectories" } },
  {
    type: "trajectory",
    trajectory_id: "run-1",
    trajectory: { status: "completed", agent: { name: "Nexus Agent" } },
  },
  {
    type: "step",
    trajectory_id: "run-1",
    step: {
      step_id: 1,
      event_ids: ["ev-1"],
      source: "user",
      content: [{ type: "text", text: "say hello" }],
    },
  },
  {
    type: "step",
    trajectory_id: "run-1",
    step: {
      step_id: 2,
      event_ids: ["ev-2", "ev-3"],
      source: "agent",
      model: { name: "served-model", provider: "openai" },
      content: [
        { type: "text", text: "done" },
        { type: "action", action_id: "call-1" },
      ],
      actions: [
        {
          action_id: "call-1",
          event_ids: ["ev-3"],
          type: "tool",
          name: "echo",
          arguments: { value: "hello" },
          output: [{ type: "data", data: { ok: true } }],
          errored: false,
        },
      ],
      metrics: { input_tokens: 10, output_tokens: 3, cost_usd: 0.001 },
    },
  },
]
  .map((line) => JSON.stringify(line))
  .join("\n") + "\n";

test("trajectoryFromExecution projects ATIF v2 evidence with coverage, actions and event refs", () => {
  const trajectory = trajectoryFromExecution({
    status: "completed",
    finalOutput: "done",
    transcript: [{ role: "user", content: "say hello" }, { role: "assistant", content: "done" }],
    toolCalls: [{ id: "call-1", name: "echo", arguments: { value: "hello" }, status: "ok" }],
    approvals: [],
    metrics: { latencyMs: 500, turns: 1, modelCalls: 1, toolCalls: 1, inputTokens: 10, outputTokens: 3, totalTokens: 13, costUsd: 0.001 },
    externalExecution: { provider: "nexus-agent-server", sessionId: "sess-1", runIds: ["run-1"] },
    atifV2: {
      schemaVersion: "ATIF-v2.0",
      source: "native",
      captureMode: "post_run",
      producer: "nexus-agent-server",
      capturedAt: "2026-12-21T18:00:00.000Z",
      coverage: { trajectory: "reported", model_calls: "reported", tools: "reported", tokens: "reported", cost: "reported" },
      warnings: [],
      losses: [],
      runs: [
        {
          runId: "run-1",
          sessionId: "sess-1",
          warnings: [],
          metrics: { modelCalls: 1, toolCalls: 1, inputTokens: 10, outputTokens: 3, costUsd: 0.001 },
          documents: [
            {
              format: "trajectories",
              schemaVersion: "ATIF-v2.0",
              ndjson: trajectoryNdjson,
              recordCount: 4,
            },
          ],
        },
      ],
    },
  });
  assert.equal(trajectory.available, true);
  assert.equal(trajectory.sourceFormat, "ATIF-v2.0");
  assert.equal(trajectory.sourceKind, "native");
  assert.equal(trajectory.captureMode, "post_run");
  assert.equal(trajectory.coverage.model_calls, "reported");
  assert.equal(trajectory.steps.length, 2);
  assert.equal(trajectory.steps[0]?.text, "say hello");
  assert.deepEqual(trajectory.steps[0]?.eventIds, ["ev-1"]);
  assert.equal(trajectory.steps[1]?.modelName, "served-model");
  assert.equal(trajectory.steps[1]?.modelProvider, "openai");
  assert.equal(trajectory.steps[1]?.actions[0]?.name, "echo");
  assert.equal(trajectory.steps[1]?.actions[0]?.actionId, "call-1");
  assert.deepEqual(trajectory.steps[1]?.actions[0]?.output, { ok: true });
  assert.deepEqual(trajectory.steps[1]?.actions[0]?.eventIds, ["ev-3"]);
  assert.equal(trajectory.steps[1]?.metrics?.input_tokens, 10);
  assert.equal(trajectory.externalExecution?.sessionId, "sess-1");
  assert.equal(trajectory.totalWork?.modelCalls, 1);
  assert.equal(trajectory.finalOutput, "done");
});

test("trajectoryFromExecution marks response-only evidence explicitly instead of faking a trajectory", () => {
  const trajectory = trajectoryFromExecution({
    status: "completed",
    finalOutput: "hello",
    transcript: [{ role: "user", content: "hi" }, { role: "assistant", content: "hello" }],
    toolCalls: [],
    approvals: [],
    metrics: { latencyMs: 10, turns: 1, toolCalls: 0 },
  });
  assert.equal(trajectory.available, false);
  assert.match(trajectory.reason ?? "", /No immutable trajectory artifact/);
  assert.equal(trajectory.coverage.trajectory, "unavailable");
  assert.equal(trajectory.steps.length, 2);
  assert.equal(trajectory.emptyIsMeaningful, false);
});

test("trajectoryFromResponse maps the hosted trial trajectory endpoint view", () => {
  const trajectory = trajectoryFromResponse({
    available: true,
    sourceFormat: "ATIF-v2.0",
    sourceKind: "native",
    warnings: [],
    losses: [],
    externalExecution: { sessionId: "sess-1" },
    atifV2: {
      schemaVersion: "ATIF-v2.0",
      source: "native",
      captureMode: "post_run",
      producer: "nexus-agent-server",
      capturedAt: "2026-12-21T18:00:00.000Z",
      coverage: { trajectory: "reported", model_calls: "reported" },
      warnings: [],
      losses: [],
      documents: [{ format: "trajectories", schemaVersion: "ATIF-v2.0", recordCount: 4 }],
    },
    trajectory: {
      schema_version: "ATIF-v1.8",
      steps: [
        {
          step_id: 1,
          source: "agent",
          message: "done",
          model_name: "served-model",
          tool_calls: [{ tool_call_id: "call-1", function_name: "echo", arguments: { value: "hello" } }],
          observation: { results: [{ source_call_id: "call-1", content: '{"ok":true}', extra: { status: "ok", event_ids: ["ev-3"] } }] },
          extra: { event_ids: ["ev-2"] },
        },
      ],
    },
  });
  assert.equal(trajectory.available, true);
  assert.equal(trajectory.steps.length, 1);
  assert.equal(trajectory.steps[0]?.actions[0]?.name, "echo");
  assert.equal(trajectory.steps[0]?.actions[0]?.output, '{"ok":true}');
  assert.deepEqual(trajectory.steps[0]?.actions[0]?.eventIds, ["ev-3"]);
  assert.equal(trajectory.steps[0]?.modelName, "served-model");
  assert.equal(trajectory.producer, "nexus-agent-server");
});

test("budget metrics ignore missing, malformed and auxiliary data", () => {
  const event = { type: "context.budget", version: 1, estimatedInputTokens: 4000, limit: 16000,
    toolTokens: 1800, activeTools: 3, evictedTools: 5, privateText: "hidden" };
  const trace = (...contextEvents: unknown[]) => ({ "com.kasitek.nexus": { context: { contextEvents } } });
  assert.deepEqual(budgetMetrics(undefined), []);
  assert.deepEqual(budgetMetrics(trace({ ...event, limit: "hidden" })), []);
  assert.deepEqual(budgetMetrics(trace(event, { ...event, auxiliary: true, activeTools: 0 })),
    ["estimated input 4000 / 16000", "3 tools · 1800 tokens · 5 evicted"]);
});

test("tool call availability distinguishes unavailable evidence from a reported zero", () => {
  assert.deepEqual(
    toolCallAvailability({
      toolCalls: [],
      metrics: { toolCalls: 0 },
      atifV2: { coverage: { tools: "unavailable" } },
    }),
    { available: false, count: null },
  );
  assert.deepEqual(
    toolCallAvailability({ toolCalls: [], metrics: { toolCalls: 0 } }),
    { available: true, count: 0 },
  );
  assert.deepEqual(
    toolCallAvailability({ toolCalls: [{ id: "call-1", name: "lookup" }], metrics: { toolCalls: 1 } }),
    { available: true, count: 1 },
  );
});

test("trajectoryToExecutionSteps maps steps and nested actions with parentId, statuses, payloads, and metadata", () => {
  const steps: InspectionTrajectoryStep[] = [
    {
      stepId: 1,
      source: "agent",
      timestamp: "2026-12-21T18:00:01.000Z",
      text: "Running tools",
      modelName: "served-model",
      modelProvider: "openai",
      stopReason: "tool_calls",
      metrics: {
        prompt_tokens: 120,
        completion_tokens: 45,
        cached_tokens: 20,
        cost_usd: 0.0125,
        duration_ms: 350,
        retry_count: 1,
      },
      eventIds: ["ev-1"],
      extensions: {
        "com.kasitek.nexus": {
          context: {
            contextEvents: [
              {
                type: "context.budget",
                version: 1,
                estimatedInputTokens: 4000,
                limit: 16000,
                toolTokens: 1800,
                activeTools: 3,
                evictedTools: 5,
              },
            ],
          },
        },
        "com.kasitek.nexus.run-event": { modelProvider: "openai" },
        "com.kasitek.evals.codex.child": { childSessionId: "child-session-123456" },
        "com.evals.otlp": { spanId: "span-abcdef012345" },
      },
      actions: [
        {
          actionId: "call-ok",
          name: "search",
          type: "mcp",
          arguments: { query: "spectra" },
          output: { hits: 2 },
          status: "ok",
          eventIds: ["ev-2", "ev-3"],
          startTime: "18:00:01",
          endTime: "18:00:02",
          extensions: {
            "com.kasitek.nexus.run-event": { mcpServerName: "docs" },
          },
        },
        {
          actionId: "call-denied",
          name: "shell",
          arguments: { cmd: "rm -rf /" },
          status: "error",
          denied: true,
          errorMessage: "Denied by policy",
          eventIds: [],
        },
        {
          actionId: "call-err",
          name: "fetch",
          arguments: { url: "https://example.invalid" },
          output: "timeout",
          status: "error",
          errorMessage: "Request timed out",
          eventIds: ["ev-4"],
        },
        {
          actionId: "call-pending",
          name: "deploy",
          arguments: { env: "staging" },
          status: "pending",
          eventIds: [],
        },
      ],
    },
    {
      stepId: 2,
      source: "agent",
      incomplete: true,
      eventIds: [],
      actions: [],
    },
    {
      stepId: 3,
      source: "agent",
      errorMessage: "Model crashed",
      metrics: { duration_ms: Number.POSITIVE_INFINITY },
      eventIds: [],
      actions: [],
    },
  ];

  const mapped = trajectoryToExecutionSteps(steps, {
    renderStepDetails: (step) => (step.text ? `detail:${step.text}` : null),
    renderActionDetails: (action) => (action.output === undefined ? "no-output" : undefined),
  });

  assert.equal(mapped.length, 7);

  const [step1, actionOk, actionDenied, actionErr, actionPending, step2, step3] = mapped;

  assert.equal(step1?.id, "step-1");
  assert.equal(step1?.kind, "step");
  assert.equal(step1?.name, "Step 1 · agent");
  assert.equal(step1?.description, "served-model (openai) · stop tool_calls · parallel · 4 actions");
  assert.equal(step1?.status, "success");
  assert.equal(step1?.durationMs, 350);
  assert.equal(step1?.error, undefined);
  assert.equal(step1?.details, "detail:Running tools");
  assert.equal(
    step1?.meta,
    [
      "estimated input 4000 / 16000",
      "3 tools · 1800 tokens · 5 evicted",
      "in 120",
      "out 45",
      "cached 20",
      "$0.0125",
      "retries 1",
      "2026-12-21T18:00:01.000Z",
      "provider openai",
      "child session child-se",
      "span span-abc",
    ].join(" · "),
  );

  assert.equal(actionOk?.id, "step-1-action-0-call-ok");
  assert.equal(actionOk?.parentId, "step-1");
  assert.equal(actionOk?.kind, "tool");
  assert.equal(actionOk?.name, "search");
  assert.equal(actionOk?.description, "call-ok · MCP docs · mcp");
  assert.equal(actionOk?.status, "success");
  assert.equal(actionOk?.input, JSON.stringify({ query: "spectra" }, null, 2));
  assert.equal(actionOk?.output, JSON.stringify({ hits: 2 }, null, 2));
  assert.equal(actionOk?.meta, "18:00:01 → 18:00:02 · events: ev-2, ev-3");
  assert.equal(actionOk?.details, undefined);

  assert.equal(actionDenied?.id, "step-1-action-1-call-denied");
  assert.equal(actionDenied?.parentId, "step-1");
  assert.equal(actionDenied?.status, "denied");
  assert.equal(actionDenied?.error, "Denied by policy");
  assert.equal(actionDenied?.output, undefined);
  assert.equal(actionDenied?.details, "no-output");

  assert.equal(actionErr?.id, "step-1-action-2-call-err");
  assert.equal(actionErr?.parentId, "step-1");
  assert.equal(actionErr?.status, "error");
  assert.equal(actionErr?.output, "timeout");
  assert.equal(actionErr?.error, "Request timed out");
  assert.equal(actionErr?.meta, "events: ev-4");

  assert.equal(actionPending?.id, "step-1-action-3-call-pending");
  assert.equal(actionPending?.parentId, "step-1");
  assert.equal(actionPending?.status, "pending");
  assert.equal(actionPending?.output, undefined);
  assert.equal(actionPending?.details, "no-output");

  assert.equal(step2?.id, "step-2");
  assert.equal(step2?.status, "error");
  assert.equal(step2?.description, "incomplete");
  assert.equal(step2?.details, undefined);

  assert.equal(step3?.id, "step-3");
  assert.equal(step3?.status, "error");
  assert.equal(step3?.error, "Model crashed");
  assert.equal(step3?.durationMs, undefined);
});
