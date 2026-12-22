import test from "node:test";
import assert from "node:assert/strict";
import {
  chatHeaderVersion,
  chatVersionTransitions,
} from "../src/nexus-ui/agentVersions.ts";

test("chatHeaderVersion prefers the chat's effective deployment version", () => {
  // Unpinned chat: next message uses the active deployment even when the last
  // run was on an older version.
  assert.equal(
    chatHeaderVersion(
      { effectiveVersion: 3, deploymentVersion: 2, activeVersion: 3, deploymentPinned: false },
      2,
      3,
    ),
    3,
  );

  // Pinned chat: keep reporting the pinned version while the active pointer moves.
  assert.equal(
    chatHeaderVersion(
      { effectiveVersion: 2, deploymentVersion: 2, activeVersion: 3, deploymentPinned: true },
      2,
      3,
    ),
    2,
  );

  // List rows without deployment metadata fall back to the latest run, then the agent.
  assert.equal(chatHeaderVersion(null, 4, 5), 4);
  assert.equal(chatHeaderVersion(null, null, 5), 5);
  assert.equal(chatHeaderVersion(null, null, null), null);
});

test("chatVersionTransitions marks deploy and rollback boundaries without repeating", () => {
  assert.deepEqual(
    chatVersionTransitions([
      { version: 2 },
      { version: 2 },
      { version: 3 },
      { version: 3 },
      { version: 2 },
    ]),
    [
      { version: 2, change: null },
      { version: 2, change: null },
      { version: 3, change: "updated" },
      { version: 3, change: null },
      { version: 2, change: "rolled_back" },
    ],
  );

  // Legacy transcript rows without run metadata do not create transitions.
  assert.deepEqual(chatVersionTransitions([{ version: null }, { version: 3 }, {}]), [
    { version: null, change: null },
    { version: 3, change: null },
    { version: null, change: null },
  ]);
});
