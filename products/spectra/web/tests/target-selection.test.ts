import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultSuite, defaultTarget, targetOptionLabel } from "../src/lib/targets";
import type { NexusTargetConfig, Suite, Target } from "../src/lib/types";

function target(overrides: Partial<Target> & Pick<Target, "id" | "name" | "kind">): Target {
  return {
    workspaceId: "ws-1",
    config: { variant: "good" },
    sample: false,
    createdAt: "2026-12-21T10:00:00.000Z",
    updatedAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  } as Target;
}

function suite(overrides: Partial<Suite> & Pick<Suite, "id" | "name">): Suite {
  return {
    workspaceId: "ws-1",
    description: "",
    version: 1,
    cases: [],
    sample: false,
    createdAt: "2026-12-21T10:00:00.000Z",
    updatedAt: "2026-12-21T10:00:00.000Z",
    ...overrides,
  };
}

const nexusConfig: NexusTargetConfig = {
  connectionId: "conn-1",
  agentId: "agent-1",
  agentName: "Support agent",
  agentVersion: 3,
  versionId: "version-12345678",
  deploymentId: "deployment-1",
};

test("defaultTarget prefers a real Nexus target over the seeded sample fixture", () => {
  const targets = [
    target({ id: "sample", name: "Sample agent (good)", kind: "fixture", sample: true, config: { variant: "good", responses: {} } }),
    target({ id: "nexus", name: "Production support", kind: "nexus", config: nexusConfig }),
  ];
  assert.equal(defaultTarget(targets)?.id, "nexus");
});

test("defaultTarget prefers a user-created fixture over the seeded sample", () => {
  const targets = [
    target({ id: "sample", name: "Sample agent (good)", kind: "fixture", sample: true, config: { variant: "good", responses: {} } }),
    target({ id: "mine", name: "My fixture", kind: "fixture", sample: false, config: { variant: "good", responses: {} } }),
  ];
  assert.equal(defaultTarget(targets)?.id, "mine");
});

test("defaultTarget falls back to the good sample fixture when only samples exist", () => {
  const targets = [
    target({ id: "broken", name: "Sample agent (broken variant)", kind: "fixture", sample: true, config: { variant: "broken", responses: {} } }),
    target({ id: "good", name: "Sample agent (good)", kind: "fixture", sample: true, config: { variant: "good", responses: {} } }),
  ];
  assert.equal(defaultTarget(targets)?.id, "good");
  assert.equal(defaultTarget([]), null);
});

test("defaultSuite prefers a non-sample suite", () => {
  const suites = [
    suite({ id: "sample", name: "Sample: support replies", sample: true }),
    suite({ id: "mine", name: "Support regression" }),
  ];
  assert.equal(defaultSuite(suites)?.id, "mine");
  assert.equal(defaultSuite([suite({ id: "sample", name: "Sample: support replies", sample: true })])?.id, "sample");
  assert.equal(defaultSuite([]), null);
});

test("targetOptionLabel identifies Nexus targets instead of labeling them HTTP JSON", () => {
  assert.equal(
    targetOptionLabel(target({ id: "nexus", name: "Production support", kind: "nexus", config: nexusConfig })),
    "Nexus · Support agent · v3",
  );
  assert.equal(
    targetOptionLabel(target({ id: "sample", name: "Sample agent (good)", kind: "fixture", sample: true, config: { variant: "good" } })),
    "Sample agent (good) · sample good",
  );
  assert.equal(
    targetOptionLabel(target({ id: "http", name: "Billing API", kind: "http-json", config: { url: "https://example.com" } })),
    "Billing API · HTTP JSON",
  );
});
