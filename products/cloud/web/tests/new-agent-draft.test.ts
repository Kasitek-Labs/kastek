import test from "node:test";
import assert from "node:assert/strict";
import {
  clearNewAgentDraft,
  hasNewAgentDraftContent,
  loadNewAgentDraft,
  newAgentDraftStorageKey,
  normalizeNewAgentDraft,
  saveNewAgentDraft,
  type NewAgentWizardDraft,
  type StorageLike,
} from "../src/nexus-ui/newAgentDraft.ts";

function memoryStorage(): StorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

const draft: NewAgentWizardDraft = {
  version: 1,
  name: "Support agent",
  project: "Support",
  instructions: "Help customers.",
  model: "openai/gpt-5",
  connectionId: "conn-1",
  toolIds: ["tool-1"],
  builtinTools: ["web_search"],
  step: 1,
  maxStep: 1,
};

test("newAgentDraftStorageKey scopes the wizard to the Agent Server workspace", () => {
  assert.equal(
    newAgentDraftStorageKey("/settings/connections/host-1/workspace/agents"),
    "nexus:new-agent-draft:v1:/settings/connections/host-1/workspace",
  );
  assert.equal(newAgentDraftStorageKey("/agents?new=1"), "nexus:new-agent-draft:v1:/");
  assert.equal(
    newAgentDraftStorageKey("/settings/connections/host-2/workspace/agents/"),
    "nexus:new-agent-draft:v1:/settings/connections/host-2/workspace",
  );
});

test("new-agent wizard draft round-trips through storage and clears on cancel", () => {
  const storage = memoryStorage();
  const key = newAgentDraftStorageKey("/agents");
  saveNewAgentDraft(storage, key, draft);
  assert.deepEqual(loadNewAgentDraft(storage, key), draft);
  clearNewAgentDraft(storage, key);
  assert.equal(loadNewAgentDraft(storage, key), null);
});

test("new-agent draft normalization clamps steps and ignores corrupt input", () => {
  assert.deepEqual(
    normalizeNewAgentDraft({
      ...draft,
      step: 99,
      maxStep: -4,
      toolIds: ["tool-1", 3, null],
      builtinTools: "not-an-array",
    }),
    {
      ...draft,
      toolIds: ["tool-1"],
      builtinTools: [],
      step: 2,
      maxStep: 2,
    },
  );
  assert.equal(normalizeNewAgentDraft({ ...draft, version: 2 }), null);
  assert.equal(normalizeNewAgentDraft("bad"), null);
  const storage = memoryStorage();
  storage.setItem("bad-json", "{not json");
  assert.equal(loadNewAgentDraft(storage, "bad-json"), null);
  assert.equal(loadNewAgentDraft(storage, "missing"), null);
});

test("empty new-agent wizard shells are not persisted or reopened", () => {
  assert.equal(
    hasNewAgentDraftContent({
      name: "   ",
      project: "",
      instructions: "",
      connectionId: "",
      toolIds: [],
      builtinTools: [],
      step: 0,
    }),
    false,
  );
  assert.equal(
    hasNewAgentDraftContent({
      name: "Lina",
      project: "",
      instructions: "",
      connectionId: "",
      toolIds: [],
      builtinTools: [],
      step: 0,
    }),
    true,
  );
  assert.equal(
    hasNewAgentDraftContent({
      name: "",
      project: "",
      instructions: "",
      connectionId: "",
      toolIds: [],
      builtinTools: [],
      step: 1,
    }),
    true,
  );
});

test("storage failures do not break the wizard", () => {
  const broken: StorageLike = {
    getItem: () => {
      throw new Error("blocked");
    },
    setItem: () => {
      throw new Error("full");
    },
    removeItem: () => {
      throw new Error("blocked");
    },
  };
  assert.equal(loadNewAgentDraft(broken, "key"), null);
  assert.doesNotThrow(() => saveNewAgentDraft(broken, "key", draft));
  assert.doesNotThrow(() => clearNewAgentDraft(broken, "key"));
});
