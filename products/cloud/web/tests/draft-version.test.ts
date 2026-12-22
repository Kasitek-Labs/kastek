import test from "node:test";
import assert from "node:assert/strict";
import { computeDraftVersion } from "../src/nexus-ui/agentVersions.ts";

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
