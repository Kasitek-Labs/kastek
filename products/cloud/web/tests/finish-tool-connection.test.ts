import assert from "node:assert/strict";
import test from "node:test";
import { finishToolConnection } from "../src/nexus-ui/features/tool-discovery/finishConnection.ts";
import type { McpDiscoveryState } from "../src/nexus-ui/features/tool-discovery/types.ts";

const state = {
  pending: { id: "snapshot-1", tools: [{ name: "first" }, { name: "later-page" }, { name: "first" }] },
  accepted: null,
} as McpDiscoveryState;

test("connection setup accepts every discovered tool and confirms the tool count", async () => {
  const calls: unknown[] = [];
  const count = await finishToolConnection(async () => state,
    async (id, names) => { calls.push({ id, names }); }, () => true);
  assert.deepEqual(calls, [{ id: "snapshot-1", names: ["first", "later-page"] }]);
  assert.equal(count, 2);
});

test("switching server during discovery prevents accepting into another scope", async () => {
  let accepted = false;
  assert.equal(await finishToolConnection(async () => state,
    async () => { accepted = true; }, () => false), null);
  assert.equal(accepted, false);
});

test("failed discovery or acceptance never claims connection completion", async () => {
  await assert.rejects(finishToolConnection(async () => { throw Error("Discovery failed"); },
    async () => {}, () => true), /Discovery failed/);
  await assert.rejects(finishToolConnection(async () => state,
    async () => { throw Error("Acceptance failed"); }, () => true), /Acceptance failed/);
});

test("already accepted tools are counted without another approval request", async () => {
  let accepted = false;
  const existing = { accepted: { acceptedNames: ["first"], tools: [] }, pending: null } as unknown as McpDiscoveryState;
  assert.equal(await finishToolConnection(async () => existing,
    async () => { accepted = true; }, () => true), 1);
  assert.equal(accepted, false);
});
