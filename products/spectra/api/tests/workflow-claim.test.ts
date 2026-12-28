import test from "node:test";
import assert from "node:assert/strict";
import { MemorySpectraStore } from "../src/store/memory.js";

test("concurrent installation claims have one winner and remain workspace scoped", async () => {
  const store = new MemorySpectraStore();
  const claims = await Promise.all(Array.from({ length: 20 }, (_, index) =>
    store.createWorkflowIfAbsent("workspace-a", "profile_installation_requests", "same-key", { owner: index }),
  ));
  assert.equal(claims.filter((claim) => claim.created).length, 1);
  const owner = claims.find((claim) => claim.created)!.record.data.owner;
  assert.ok(claims.every((claim) => claim.record.data.owner === owner));
  const other = await store.createWorkflowIfAbsent("workspace-b", "profile_installation_requests", "same-key", { owner: "other" });
  assert.equal(other.created, true);
  assert.equal(other.record.workspaceId, "workspace-b");
  claims[0]!.record.data.owner = "mutated";
  assert.equal((await store.getWorkflow("workspace-a", "profile_installation_requests", "same-key"))!.data.owner, owner);
});
