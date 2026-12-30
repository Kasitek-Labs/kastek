import test from "node:test";
import assert from "node:assert/strict";
import { compileNativeTrialPlan } from "../src/native/execution.js";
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
