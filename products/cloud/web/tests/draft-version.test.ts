import test from "node:test";
import assert from "node:assert/strict";
import { computeDraftVersion, mergeAgentSummaryWithExisting } from "../src/nexus-ui/agentVersions.ts";
import type { AgentFixture } from "../src/nexus-ui/types.ts";

test("computeDraftVersion tracks the next publishable version instead of draft revision", () => {
  // Never published: always v1 candidate.
  assert.equal(computeDraftVersion(null, [], "draft"), 1);

  // Live v2 with no pending edits stays v2.
  assert.equal(computeDraftVersion(2, [{ version: 2 }, { version: 1 }], "live"), 2);

  // Live v2 with pending edits targets v3 regardless of high draft autosave revision.
  assert.equal(computeDraftVersion(2, [{ version: 2 }, { version: 1 }], "live_with_changes"), 3);

  // List view before detail versions load still advances from liveVersion.
  assert.equal(computeDraftVersion(2, [], "live_with_changes"), 3);

  // Rolled back to Live v1 while v2 exists: next publish is v3.
  assert.equal(computeDraftVersion(1, [{ version: 2 }, { version: 1 }], "live_with_changes"), 3);
  assert.equal(computeDraftVersion(1, [{ version: 2 }, { version: 1 }], "live"), 1);

  // Negative sandbox versions are ignored.
  assert.equal(computeDraftVersion(null, [{ version: -1 }, { version: -8 }], "draft"), 1);
  assert.equal(computeDraftVersion(2, [{ version: -1 }, { version: 2 }, { version: 1 }], "live_with_changes"), 3);
});

function makeAgent(overrides: Partial<AgentFixture> = {}): AgentFixture {
  return {
    id: "ag_1",
    name: "Test agent",
    project: null,
    source: "Console",
    status: "live",
    liveVersion: 2,
    draftVersion: 2,
    draftChanges: [],
    updatedAt: "Just now",
    model: "openai/gpt-4.1-mini",
    connectionId: "pc_1",
    liveModel: null,
    liveConnectionId: null,
    instructions: "Be helpful",
    tools: [],
    knowledge: [],
    capabilities: [],
    liveDeployedAt: null,
    versions: [],
    configHash: "hash_v2",
    versionIds: {},
    history: [],
    ...overrides,
  };
}

test("mergeAgentSummaryWithExisting preserves detail fields on same liveVersion and configHash", () => {
  const existing = makeAgent({
    liveModel: "openai/gpt-4.1-mini",
    liveConnectionId: "pc_live",
    versions: [
      {
        version: 2,
        status: "live",
        createdAt: "Now",
        createdBy: "Workspace",
        summary: "Currently Live",
        evidence: "Live",
      },
      {
        version: 1,
        status: "superseded",
        createdAt: "Earlier",
        createdBy: "Workspace",
        summary: "Previously Live",
        evidence: "Published",
      },
    ],
    versionIds: { 1: "ver_1", 2: "ver_2" },
    history: [{ id: "h_1", action: "activated" }],
    lastTestRun: { id: "tr_1", status: "completed", output: "ok" },
    testStale: false,
    status: "live_with_changes",
    draftVersion: 3,
  });

  const incoming = makeAgent({
    liveModel: null,
    liveConnectionId: null,
    versions: [],
    versionIds: {},
    history: [],
    lastTestRun: null,
    testStale: true,
    status: "live_with_changes",
    draftVersion: 3,
  });

  const merged = mergeAgentSummaryWithExisting(incoming, existing);
  assert.equal(merged.liveModel, "openai/gpt-4.1-mini");
  assert.equal(merged.liveConnectionId, "pc_live");
  assert.deepEqual(merged.versions, existing.versions);
  assert.deepEqual(merged.versionIds, existing.versionIds);
  assert.deepEqual(merged.history, existing.history);
  assert.deepEqual(merged.lastTestRun, existing.lastTestRun);
  assert.equal(merged.testStale, false);
  assert.equal(merged.draftVersion, 3);
});

test("mergeAgentSummaryWithExisting clears stale live binding on liveVersion change and prefers incoming values", () => {
  const existing = makeAgent({
    liveVersion: 2,
    configHash: "hash_v2",
    liveModel: "openai/gpt-4.1-mini",
    liveConnectionId: "pc_old",
    versions: [
      {
        version: 2,
        status: "live",
        createdAt: "Now",
        createdBy: "Workspace",
        summary: "Currently Live",
        evidence: "Live",
      },
    ],
    versionIds: { 2: "ver_2" },
    history: [{ id: "h_1" }],
    lastTestRun: { id: "tr_1", status: "completed" },
    testStale: false,
  });

  // Version bumped from v2 -> v3 with null incoming binding: do not leak v2's binding.
  const bumpedNull = mergeAgentSummaryWithExisting(
    makeAgent({ liveVersion: 3, configHash: "hash_v3", liveModel: null, liveConnectionId: null }),
    existing,
  );
  assert.equal(bumpedNull.liveModel, null);
  assert.equal(bumpedNull.liveConnectionId, null);
  assert.deepEqual(bumpedNull.versions, []);
  assert.deepEqual(bumpedNull.versionIds, {});
  assert.deepEqual(bumpedNull.history, []);
  assert.equal(bumpedNull.lastTestRun, undefined);

  // Incoming backend provides live binding directly: use incoming values over existing.
  const updatedIncoming = mergeAgentSummaryWithExisting(
    makeAgent({
      liveVersion: 2,
      configHash: "hash_v2",
      liveModel: "anthropic/claude-sonnet-4",
      liveConnectionId: "pc_new",
    }),
    existing,
  );
  assert.equal(updatedIncoming.liveModel, "anthropic/claude-sonnet-4");
  assert.equal(updatedIncoming.liveConnectionId, "pc_new");
});
