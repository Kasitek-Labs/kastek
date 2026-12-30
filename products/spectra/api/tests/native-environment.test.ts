import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { TargetAdapter, TargetConfig } from "@kasitek/evals-contracts";
import { compileNativeTrialPlan, executeCanonicalTrial } from "../src/native/execution.js";
import { NATIVE_AGENT_SERVER_CAPABILITIES } from "../src/native/readiness.js";

const TARGET_SNAPSHOT = {
  id: "target-native-env",
  name: "Native environment target",
  kind: "nexus",
  config: {
    connectionId: "connection-native-env",
    agentId: "agent-native-env",
    versionId: "version-native-env",
    deploymentId: "deployment-native-env",
  },
} as never;

const TARGET_CONFIG: TargetConfig = {
  id: "target-native-env",
  title: "Native environment target",
  adapter: "agent-server",
};

test("native canonical execution prepares task environments, exposes snapshots to outcome graders, and tears fixtures down", async () => {
  const { compiled, target } = compileNativeTrialPlan({
    suite: {
      id: "native-env-suite",
      name: "Native environment suite",
      requirements: [],
      tasks: [
        {
          id: "fixture-task",
          title: "Read seeded fixture",
          turns: [{ content: "Read seed.txt and write result.txt." }],
          environment: { kind: "temp-dir", seed: { files: { "seed.txt": "hello" } } },
          graders: [
            {
              type: "outcome_state",
              op: "equals",
              path: "files[\"result.txt\"]",
              value: "agent:hello",
              label: "fixture result file",
            },
          ],
        },
      ],
      cases: [],
    } as never,
    target: TARGET_SNAPSHOT,
    planId: "plan-native-env",
    now: "2026-12-30T00:00:00.000Z",
    taskId: "fixture-task",
  });
  assert.equal(compiled.ok, true, JSON.stringify(compiled.blockers));
  assert.ok(compiled.plan);

  let preparedCwd: string | undefined;
  const adapter: TargetAdapter = {
    id: "agent-server",
    capabilities: { ...NATIVE_AGENT_SERVER_CAPABILITIES },
    async healthCheck() {
      return { ok: true, message: "ok" };
    },
    async runTrial(task, context) {
      preparedCwd = context.environment.cwd;
      assert.equal(context.environment.provider, "temp-dir");
      assert.ok(preparedCwd, "temp-dir provider must give the target a working directory");
      const seed = await readFile(join(preparedCwd, "seed.txt"), "utf8");
      assert.equal(seed, "hello");
      await writeFile(join(preparedCwd, "result.txt"), `agent:${seed}`, "utf8");
      return {
        status: "completed",
        finalOutput: "wrote result",
        transcript: [
          { role: "user", content: task.turns[0]?.content ?? "" },
          { role: "assistant", content: "wrote result" },
        ],
        toolCalls: [],
        approvals: [],
        metrics: { latencyMs: 1, turns: 1, modelCalls: 1, toolCalls: 0, costUsd: 0 },
      };
    },
  };

  try {
    const trial = await executeCanonicalTrial({
      plan: compiled.plan,
      runId: "run-native-env",
      target: target ?? TARGET_CONFIG,
      targetAdapter: adapter,
      taskId: "fixture-task",
      trial: 1,
      now: () => "2026-12-30T00:00:01.000Z",
    });

    assert.equal(trial.passed, true);
    assert.equal(trial.grades.length, 1);
    assert.equal(trial.grades[0]?.type, "outcome_state");
    assert.equal(trial.grades[0]?.status, "passed");
    assert.deepEqual(trial.execution.environmentOutcome?.state, {
      files: {
        "seed.txt": "hello",
        "result.txt": "agent:hello",
      },
    });
    assert.ok(
      trial.execution.environmentOutcome?.sideEffects.some(
        (effect) => effect.kind === "file" && effect.target === "result.txt",
      ),
    );
    assert.ok(preparedCwd);
    assert.equal(existsSync(preparedCwd), false, "environment teardown must remove the prepared fixture");
  } finally {
    if (preparedCwd && existsSync(preparedCwd)) {
      await rm(preparedCwd, { recursive: true, force: true });
    }
  }
});

test("native capability negotiation rejects mock-mcp because the hosted agent adapter does not inject its endpoint", () => {
  assert.equal(NATIVE_AGENT_SERVER_CAPABILITIES.mcpEndpoint, false);
  const { compiled } = compileNativeTrialPlan({
    suite: {
      id: "native-mcp-suite",
      name: "Native MCP fixture suite",
      requirements: [],
      tasks: [
        {
          id: "mcp-fixture-task",
          title: "Use mock MCP fixture",
          turns: [{ content: "Call the fixture tool." }],
          environment: { kind: "mock-mcp" },
          graders: [{ type: "text", op: "contains", value: "done" }],
        },
      ],
      cases: [],
    } as never,
    target: TARGET_SNAPSHOT,
    planId: "plan-native-mcp",
    now: "2026-12-30T00:00:00.000Z",
    taskId: "mcp-fixture-task",
  });
  assert.equal(compiled.ok, false);
  assert.ok(
    compiled.blockers.some(
      (blocker) =>
        blocker.code === "UNSUPPORTED_CAPABILITY" &&
        /mcpEndpoint/i.test(blocker.message) &&
        /mock-mcp/i.test(blocker.message),
    ),
    JSON.stringify(compiled.blockers),
  );
});
