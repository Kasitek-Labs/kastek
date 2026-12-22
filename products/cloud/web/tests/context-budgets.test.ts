import test from "node:test";
import assert from "node:assert/strict";
import { contextBudgets } from "../src/nexus-ui/contextBudgets.ts";

test("activity displays numeric budget counters only for supported model requests", () => {
  const data = { turn: 3, version: 1, limit: 16000, estimatedInputTokens: 4200, activeTools: 2,
    toolTokens: 1800, evictedTools: 4, payload: "hidden" };
  const event = { type: "context.budget", data };
  assert.deepEqual(contextBudgets([
    {}, event, { ...event, data: { ...data, auxiliary: true } },
    { ...event, data: { ...data, turn: "hidden" } }, { ...event, data: { ...data, version: 99 } },
  ]), ["Turn 3 · 4200 / 16000 estimated input tokens · 2 tools (1800 tokens) · 4 evicted"]);
});
