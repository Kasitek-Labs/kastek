import test from "node:test";
import assert from "node:assert/strict";
import { createProfileCreateState } from "../src/lib/profile-create";
import { profileDraftKey, readProfileDraft, saveProfileDraft, clearProfileDraft } from "../src/lib/profile-create-draft";

test("profile progress survives reopening, is scoped, and clears explicitly", () => {
  const entries = new Map<string, string>();
  const storage = { getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); }, removeItem: (key: string) => { entries.delete(key); } };
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
  try {
    const key = profileDraftKey("user1", "managed:workspace1");
    const document = {
      name: "policy.md",
      sha256: "b".repeat(64),
      sizeBytes: 64,
      mimeType: "text/markdown",
      artifactKey: "workspace-1/doc-1",
    };
    const draft = { state: { ...createProfileCreateState(), name: "Support", instructions: "Help customers", toolIds: ["legacy-config"], toolCatalogueIds: ["builtin:web_search"], knowledgeBases: [{ id: "kb-1", name: "Policy", description: "", documents: [document] }] }, step: "tools" as const };
    assert.equal(saveProfileDraft(key, draft), true);
    assert.deepEqual(readProfileDraft(key), draft);
    assert.equal(readProfileDraft(profileDraftKey("user2", "managed:workspace1")), null);
    assert.equal(readProfileDraft(profileDraftKey("user1", "managed:workspace2")), null);
    clearProfileDraft(key);
    assert.equal(readProfileDraft(key), null);
    entries.set(key, JSON.stringify({
      version: 1,
      step: "model",
      state: {
        ...createProfileCreateState(),
        name: "Old draft",
        instructions: "Help",
        providerKey: "preset:openai",
        providerPreset: "openai",
        providerName: "OpenAI",
        model: "old-preset-default",
      },
    }));
    const legacy = readProfileDraft(key);
    assert.equal(legacy?.state.providerKey, "preset:openai");
    assert.equal(legacy?.state.providerPreset, "openai");
    assert.equal(legacy?.state.model, "old-preset-default");
    clearProfileDraft(key);
    entries.set(key, JSON.stringify({
      version: 1,
      step: "tools",
      state: {
        name: "Legacy tools draft",
        description: "",
        instructions: "Help",
        providerKey: "openai",
        providerPreset: "openai",
        providerName: "OpenAI",
        model: "old-preset-default",
        toolIds: ["legacy-config"],
        knowledgeBases: [],
      },
    }));
    const legacyTools = readProfileDraft(key);
    assert.deepEqual(legacyTools?.state.toolIds, ["legacy-config"]);
    assert.deepEqual(legacyTools?.state.toolCatalogueIds, []);
    clearProfileDraft(key);
    entries.set(key, JSON.stringify({
      version: 1,
      step: "tools",
      state: {
        ...createProfileCreateState(),
        name: "Legacy knowledge draft",
        instructions: "Help",
        knowledgeBases: [{ id: "kb-1", name: "Policy", description: "" }],
      },
    }));
    const legacyKnowledge = readProfileDraft(key);
    assert.deepEqual(legacyKnowledge?.state.knowledgeBases, [{ id: "kb-1", name: "Policy", description: "", documents: [] }]);
    clearProfileDraft(key);
    entries.set(key, "invalid JSON");
    assert.equal(readProfileDraft(key), null);
    Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw new Error("Unavailable"); } });
    assert.equal(readProfileDraft(key), null);
    assert.equal(saveProfileDraft(key, draft), false);
    assert.doesNotThrow(() => clearProfileDraft(key));
  } finally {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});
