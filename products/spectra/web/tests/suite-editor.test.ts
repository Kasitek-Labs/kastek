import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canonicalSuiteToWorkflowSuite,
  managedInputFromCanonicalSuite,
  normalizeReadiness,
  readinessFromError,
  workflowSuiteToCanonical,
  workflowSuiteToManagedPayload,
} from "../src/lib/workflow";
import { blankCase, emptyDraft, localSuiteIssues } from "../src/lib/suite-draft";
import type { JsonObject } from "../src/lib/types";

function richCanonicalSuite(): JsonObject {
  return {
    schemaVersion: "1.0",
    id: "refund-policy-rich",
    title: "Refund policy rich",
    description: "Imported rich suite",
    suiteKind: "capability",
    tags: ["support", "imported"],
    requirements: [
      {
        id: "support-tools",
        kind: "tool",
        label: "Support tools",
        criteria: { toolId: "lookup_order", requiredPermissions: ["orders:read"] },
      },
      {
        id: "refund-policy",
        kind: "knowledge",
        label: "Refund policy",
        criteria: { knowledgeBaseId: "support-policies", requiredIndexVersion: 3 },
      },
    ],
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
        requirementIds: ["support-tools", "refund-policy"],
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

test("managed canonical import preserves requirements, turns, graders and task references without loss", () => {
  const canonical = richCanonicalSuite();
  const converted = managedInputFromCanonicalSuite(canonical);
  assert.deepEqual(converted.issues, []);
  assert.deepEqual(converted.input.requirements, canonical.requirements);
  const first = converted.input.cases[0]!;
  assert.deepEqual(first.turns, ["What is the refund window?", "Cancel that request."]);
  assert.equal(first.extraGraders?.length, 9);
  assert.deepEqual(first.requirementIds, ["support-tools", "refund-policy"]);
  assert.equal(first.primaryGraderEditable, true);

  const payload = workflowSuiteToManagedPayload(converted.input);
  assert.deepEqual(payload.requirements, canonical.requirements);
  assert.deepEqual(payload.tasks, canonical.tasks);
  const serialized = workflowSuiteToCanonical({
    id: "refund-policy-rich",
    name: "Refund policy rich",
    description: "Imported rich suite",
    version: "1.0",
    suiteKind: "capability",
    tags: ["support", "imported"],
    requirements: converted.input.requirements,
    cases: converted.input.cases,
    raw: converted.input.raw,
  });
  assert.deepEqual(serialized, canonical);
});

test("managed canonical import accepts an empty suite draft", () => {
  const converted = managedInputFromCanonicalSuite({
    schemaVersion: "1.0",
    id: "empty-suite",
    title: "Empty suite",
    requirements: [],
    tasks: [],
  });
  assert.deepEqual(converted.issues, []);
  assert.deepEqual(converted.input.requirements, []);
  const payload = workflowSuiteToManagedPayload(converted.input);
  assert.equal(payload.name, "Empty suite");
  assert.deepEqual(payload.requirements, []);
  assert.deepEqual(payload.tasks, []);
});

test("suite validation rejects duplicate requirements, invalid task references and contradictions", () => {
  const draft = emptyDraft();
  draft.name = "Refund suite";
  draft.requirements = [
    { id: "refund-tool", kind: "tool", label: "Refund tool", criteria: { toolId: "refund_order" } },
    { id: "refund-tool", kind: "tool", label: "Duplicate", criteria: { toolId: "refund_order" } },
    { id: "policy", kind: "approval_policy", label: "Require approval", criteria: { toolId: "refund_order", action: "ask" } },
    { id: "policy-2", kind: "approval_policy", label: "Deny", criteria: { toolId: "refund_order", action: "deny" } },
  ];
  const task = blankCase([], "Refund window");
  task.id = "refund-window";
  task.title = "Refund window";
  task.turns = ["What is the refund window?"];
  task.requirementIds = ["refund-tool", "missing-requirement"];
  draft.cases = [task];

  const issues = localSuiteIssues(draft, { canMultiTurn: true });
  assert.ok(issues.some((issue) => issue.path === "requirements[1].id" && /duplicate requirement id/i.test(issue.message)));
  assert.ok(issues.some((issue) => issue.path === "cases[0].requirementIds" && /unknown requirement reference/i.test(issue.message)));
  assert.ok(issues.some((issue) => issue.path === "requirements[3]" && /contradictory approval policy/i.test(issue.message)));
  assert.ok(issues.some((issue) => issue.path === "cases[0].graders" && /choose a grader/i.test(issue.message)));
  assert.ok(!issues.some((issue) => issue.path === "cases[0].expected"));
});

test("new tasks require a deliberate grader and panel/workspace limits for turns", () => {
  const draft = emptyDraft();
  draft.name = "Grader choice";
  const task = blankCase([], "Greeting");
  task.title = "Greeting";
  task.turns = ["Say hello."];
  draft.cases = [task];

  let issues = localSuiteIssues(draft, { canMultiTurn: false });
  assert.ok(issues.some((issue) => issue.path === "cases[0].graders" && /choose a grader/i.test(issue.message)));

  task.gradingChosen = true;
  task.grader = { type: "equals", ignoreCase: true };
  task.expected = "";
  issues = localSuiteIssues(draft, { canMultiTurn: false });
  assert.ok(issues.some((issue) => issue.path === "cases[0].expected" && /expected reply is required/i.test(issue.message)));
  assert.ok(!issues.some((issue) => /choose a grader/i.test(issue.message)));

  task.expected = "hello";
  task.turns = ["First", "Second"];
  issues = localSuiteIssues(draft, { canMultiTurn: false });
  assert.ok(issues.some((issue) => issue.path === "cases[0].turns" && /single-turn/i.test(issue.message)));
  issues = localSuiteIssues(draft, { canMultiTurn: true });
  assert.ok(!issues.some((issue) => issue.path === "cases[0].turns"));

  const blank = emptyDraft();
  blank.name = "Authoring";
  blank.cases = [blankCase([], "")];
  issues = localSuiteIssues(blank, { canMultiTurn: true });
  assert.ok(issues.some((issue) => issue.path === "cases[0].title"));
  assert.ok(issues.some((issue) => issue.path === "cases[0].graders"));
});

test("readiness responses and 409 error payloads normalize both envelope and direct shapes", () => {
  const body = {
    suiteId: "refund-policy-rich",
    suiteVersion: 2,
    targetId: "target-1",
    status: "blocked",
    requirements: [
      {
        requirementId: "support-tools",
        kind: "tool",
        label: "Support tools",
        status: "missing",
        reason: "Tool lookup_order is not bound to this deployment",
        taskIds: ["refund-window-rich"],
      },
      {
        requirementId: "refund-policy",
        kind: "knowledge",
        label: "Refund policy",
        status: "unverified",
        reason: "Index readiness could not be inspected",
        taskIds: ["refund-window-rich"],
      },
    ],
    tasks: [
      {
        taskId: "refund-window-rich",
        title: "Refund window rich",
        status: "blocked",
        requirementIds: ["support-tools", "refund-policy"],
        blockers: [{ code: "MISSING_TOOL", message: "Tool lookup_order is missing" }],
      },
      {
        taskId: "compatible-task",
        title: "Compatible task",
        status: "ready",
        requirementIds: [],
        blockers: [],
      },
    ],
    eligibleTaskIds: ["compatible-task"],
    blockedTaskIds: ["refund-window-rich"],
    blockers: [{ code: "MISSING_TOOL", message: "Tool lookup_order is missing", taskIds: ["refund-window-rich"] }],
    warnings: [{ code: "UNVERIFIED_KNOWLEDGE", message: "Knowledge index was not inspected" }],
    observedAt: "2026-12-30T12:00:00.000Z",
    unverified: [{ code: "UNVERIFIED_KNOWLEDGE", message: "Knowledge index was not inspected", taskIds: ["refund-window-rich"] }],
  };
  const normalized = normalizeReadiness({ readiness: body });
  assert.equal(normalized.status, "blocked");
  assert.deepEqual(normalized.eligibleTaskIds, ["compatible-task"]);
  assert.deepEqual(normalized.blockedTaskIds, ["refund-window-rich"]);
  assert.equal(normalized.requirements[0]?.status, "missing");
  assert.equal(normalized.requirements[1]?.status, "unverified");
  assert.equal(normalized.unverified[0]?.code, "UNVERIFIED_KNOWLEDGE");

  const fromError = readinessFromError({ payload: { error: { code: "READINESS_BLOCKED", message: "blocked", readiness: body } } });
  assert.equal(fromError?.status, "blocked");
  assert.deepEqual(fromError?.eligibleTaskIds, ["compatible-task"]);

  const unavailable = normalizeReadiness({ status: "ready", targetId: "target-2", blockers: [{ code: "EMPTY_SELECTION", message: "Select at least one task" }] });
  assert.equal(unavailable.status, "blocked", "blockers override a ready status");
  assert.equal(unavailable.requirements.length, 0);
});
