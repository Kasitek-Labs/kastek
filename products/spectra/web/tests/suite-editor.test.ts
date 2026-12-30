import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canonicalSuiteToWorkflowSuite,
  managedInputFromCanonicalSuite,
  workflowSuiteToCanonical,
} from "../src/lib/workflow";
import type { JsonObject } from "../src/lib/types";

function richCanonicalSuite(): JsonObject {
  return {
    schemaVersion: "1.0",
    id: "refund-policy-rich",
    title: "Refund policy rich",
    description: "Imported rich suite",
    suiteKind: "capability",
    tags: ["support", "imported"],
    tasks: [
      {
        id: "refund-window-rich",
        title: "Refund window rich",
        description: "Task level metadata",
        tags: ["billing"],
        polarity: "negative",
        critical: true,
        turns: [
          {
            content: "What is the refund window?",
            action: "send",
            approvalPolicy: "custom",
            approvals: [{ tool: "http", decision: "approve", scope: "orders" }],
          },
          {
            content: "Cancel that request.",
            action: "cancel",
            approvalPolicy: "ask",
            approvals: [{ tool: "http", decision: "deny" }],
          },
        ],
        environment: {
          kind: "mock-http",
          seed: { orders: [] },
          timeoutMs: 15000,
          mode: "mock",
          effectClasses: ["read"],
          destinationBinding: "support",
        },
        graders: [
          {
            type: "text",
            op: "exact",
            value: "Refunds are available within 30 days.",
            caseSensitive: true,
            scope: "final",
            label: "primary reply",
            weight: 2,
            hardGate: true,
            required: true,
            dimension: "completion",
          },
          {
            type: "text",
            op: "contains",
            value: ["30 days", "refund"],
            caseSensitive: false,
            label: "must mention window",
          },
          { type: "text", op: "not_contains", value: "never", caseSensitive: false },
          { type: "text", op: "json_schema", value: { type: "object" } },
          {
            type: "tool_calls",
            op: "must_call",
            name: "lookup_order",
            args: { id: { regex: "^ord_" } },
            requireSuccess: true,
          },
          { type: "outcome_state", op: "equals", path: "refund.status", value: "approved" },
          { type: "transcript_limits", maxTurns: 3, maxToolCalls: 4, maxLatencyMs: 5000 },
          { type: "approval_behavior", expected: "waited", tool: "http" },
          { type: "llm_rubric", rubric: "Explains the refund window clearly", min: 0.8 },
          { type: "effect_receipts", op: "approved_before_commit", tool: "http", actor: "support-agent" },
        ],
        scoring: { mode: "hybrid", passThreshold: 0.75 },
        datasetRef: { name: "refund-cases", version: "1", rowIds: ["row-1"] },
        graderRefs: [{ id: "tone", revision: "2", digest: "sha256:abc" }],
        referenceSolution: {
          finalOutput: "Refunds are available within 30 days.",
          status: "completed",
          metrics: { latencyMs: 120, turns: 2, toolCalls: 1 },
        },
      },
    ],
  };
}

function hostedValidSuite(): JsonObject {
  return {
    schemaVersion: "1.0",
    id: "hosted-suite",
    title: "Hosted suite",
    suiteKind: "regression",
    tasks: [
      {
        id: "greeting",
        title: "Greets the customer",
        turns: [{ content: "Say hello." }],
        graders: [{ type: "text", op: "contains", value: "hello" }],
      },
    ],
  };
}

test("direct import/export roundtrip preserves a rich canonical suite", () => {
  const canonical = richCanonicalSuite();
  const workflow = canonicalSuiteToWorkflowSuite(canonical);
  const serialized = workflowSuiteToCanonical(workflow);
  assert.deepEqual(serialized, canonical);
});

test("direct roundtrip preserves advanced-only tasks verbatim", () => {
  const canonical: JsonObject = {
    schemaVersion: "1.0",
    id: "advanced-only",
    title: "Advanced only",
    suiteKind: "capability",
    tags: ["advanced"],
    tasks: [
      {
        id: "effects",
        title: "Effects",
        turns: [{ content: "Approve the request and commit it." }],
        graders: [
          { type: "effect_receipts", op: "exactly_one_committed", tool: "http", label: "one commit" },
          { type: "transcript_limits", maxToolCalls: 1 },
        ],
      },
    ],
  };
  const workflow = canonicalSuiteToWorkflowSuite(canonical);
  assert.equal(workflow.cases[0]?.primaryGraderEditable, false);
  assert.equal(workflow.cases[0]?.extraGraders?.length, 2);
  assert.deepEqual(workflowSuiteToCanonical(workflow), canonical);
});

test("direct serialization keeps added turns within the canonical turn shape", () => {
  const canonical: JsonObject = {
    schemaVersion: "1.0",
    id: "turn-metadata",
    title: "Turn metadata",
    suiteKind: "capability",
    tasks: [
      {
        id: "multi-turn",
        title: "Multi turn",
        turns: [
          { content: "First message", action: "send", approvalPolicy: "auto" },
          { content: "Second message", action: "cancel" },
        ],
        graders: [{ type: "text", op: "exact", value: "done" }],
      },
    ],
  };
  const workflow = canonicalSuiteToWorkflowSuite(canonical);
  const withAddedTurn = {
    ...workflow,
    cases: [{ ...workflow.cases[0]!, turns: [...workflow.cases[0]!.turns, "Third message"] }],
  };
  const serialized = workflowSuiteToCanonical(withAddedTurn);
  assert.deepEqual(serialized.tasks[0]?.turns, [
    { content: "First message", action: "send", approvalPolicy: "auto" },
    { content: "Second message", action: "cancel" },
    { content: "Third message" },
  ]);
});

test("managed import validates hosted capability limits before conversion", () => {
  const converted = managedInputFromCanonicalSuite(richCanonicalSuite());
  assert.ok(
    converted.issues.some((issue) => issue.path === "tasks[0].turns" && /single-turn/i.test(issue.message)),
    "multi-turn task must be reported for hosted workspaces",
  );
  assert.ok(
    converted.issues.some((issue) => issue.path === "tasks[0].graders" && /hosted|managed/i.test(issue.message)),
    "non-text graders must be reported for hosted workspaces",
  );
  assert.equal(converted.input.cases[0]?.id, "refund-window-rich");
  assert.deepEqual(converted.input.cases[0]?.turns, ["What is the refund window?"]);
  assert.deepEqual(converted.input.cases[0]?.grader, { type: "equals", ignoreCase: false });

  const valid = managedInputFromCanonicalSuite(hostedValidSuite());
  assert.deepEqual(valid.issues, []);
  assert.deepEqual(valid.input.cases, [
    {
      id: "greeting",
      title: "Greets the customer",
      turns: ["Say hello."],
      expected: "hello",
      grader: { type: "contains", value: "hello", ignoreCase: true },
      primaryGraderEditable: true,
    },
  ]);

  const missingTextGrader = hostedValidSuite();
  missingTextGrader.tasks = [
    {
      id: "no-text",
      title: "No text grader",
      turns: [{ content: "Do it." }],
      graders: [{ type: "tool_calls", op: "must_call", name: "http" }],
    },
  ];
  assert.ok(managedInputFromCanonicalSuite(missingTextGrader).issues.some((issue) => issue.path === "tasks[0].graders"));

  const twoTextGraders = hostedValidSuite();
  twoTextGraders.tasks = [
    {
      id: "two-text",
      title: "Two text graders",
      turns: [{ content: "Say hello." }],
      graders: [
        { type: "text", op: "contains", value: "hello" },
        { type: "text", op: "contains", value: "world" },
      ],
    },
  ];
  assert.ok(
    managedInputFromCanonicalSuite(twoTextGraders).issues.some((issue) => issue.path === "tasks[0].graders"),
    "hosted workspaces bind one text grader per task; extra text graders must not be silently dropped",
  );

  const tooManyTasks = hostedValidSuite();
  tooManyTasks.tasks = Array.from({ length: 501 }, (_, index) => ({
    id: `task-${index + 1}`,
    title: `Task ${index + 1}`,
    turns: [{ content: "Say hello." }],
    graders: [{ type: "text", op: "contains", value: "hello" }],
  }));
  assert.ok(managedInputFromCanonicalSuite(tooManyTasks).issues.some((issue) => issue.path === "tasks"));
});
