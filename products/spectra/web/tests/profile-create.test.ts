import test from "node:test";
import assert from "node:assert/strict";
import { buildProfileDraft, createProfileCreateState, firstInvalidProfileStep } from "../src/lib/profile-create";

test("profile wizard preserves configuration in managed and direct drafts", () => {
  const state = { ...createProfileCreateState(), name: "Support agent", instructions: "Help customers", providerKey: "connection:p1", providerPreset: "openai", model: "test-model", toolIds: ["orders", "orders"], knowledgeBases: [{ id: "kb-1", name: "Policy", description: "Support policies" }] };
  assert.equal(firstInvalidProfileStep(state), null);
  const managed = buildProfileDraft("managed", state);
  const direct = buildProfileDraft("direct", state);
  assert.deepEqual(managed.model, { provider: "openai", model: "test-model" });
  assert.deepEqual(managed.toolConfigIds, ["orders"]);
  assert.deepEqual(managed.knowledgeBases, [{ name: "Policy", description: "Support policies", documents: [] }]);
  const agent = direct.agent as Record<string, unknown>;
  assert.deepEqual(agent.model, managed.model);
  assert.deepEqual(agent.knowledgeBases, managed.knowledgeBases);
  assert.equal(direct.id, "support-agent");
  assert.equal(firstInvalidProfileStep(createProfileCreateState())?.step, "basics");
});
