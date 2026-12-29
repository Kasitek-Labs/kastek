import assert from "node:assert/strict";
import test from "node:test";
import {
  PLAYGROUND_FIXTURE_CATALOGUE,
  PLAYGROUND_FIXTURE_CONNECTIONS,
  PLAYGROUND_FIXTURE_MODELS,
  buildPlaygroundModelGroups,
  dedupeProviderModels,
  flattenPlaygroundModelOptions,
  modelDisplay,
  modelOptionKey,
  resolveEffectiveModel,
  resolveLiveModelBinding,
} from "../src/nexus-ui/features/playgroundModels.ts";
import {
  activeThreadOf,
  addThread,
  createAgentState,
  createThread,
  isThreadPristine,
  selectThread,
  updateThread,
} from "../src/nexus-ui/features/playgroundChat.ts";

test("fixture provider groups keep provider icons/names and free models with context metadata", () => {
  const groups = buildPlaygroundModelGroups({
    connections: PLAYGROUND_FIXTURE_CONNECTIONS,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "",
  });
  assert.deepEqual(
    groups.map((group) => group.brandName),
    ["Nexus", "OpenAI"],
  );
  const nexus = groups[0]!;
  assert.equal(nexus.accounts[0]!.connection.id, "pc_fixture_nexus");
  assert.ok(nexus.accounts[0]!.models.some((model) => model.id === "openrouter/free"));
  assert.ok(
    nexus.accounts[0]!.models.some(
      (model) => model.id === "meta-llama/llama-3.3-70b-instruct:free" && model.free === true,
    ),
  );
  const options = flattenPlaygroundModelOptions(groups);
  assert.ok(options.some((option) => option.key === modelOptionKey("pc_fixture_nexus", "openrouter/free")));
  const free = modelDisplay({ id: "openrouter/free", name: "Nexus Default", free: true, contextLength: 200_000 });
  assert.equal(free.secondaryName, null, "the synthetic Nexus Default name is not repeated");
  assert.equal(free.context, "200k");
  assert.equal(free.free, true);
  const longContext = modelDisplay({ id: "gpt-4.1", name: "GPT-4.1", contextLength: 1_047_576 });
  assert.equal(longContext.context, "1M");
  assert.equal(longContext.free, false);

  const starterCredit = modelDisplay({
    id: "deepseek/deepseek-v4.1-flash-1214",
    name: "DeepSeek Flash",
    free: false,
    tier: "free_credit",
    pricing: { inputMicroUsdPerMillion: 23_000, outputMicroUsdPerMillion: 115_000 },
  });
  assert.equal(starterCredit.tier, "free_credit");
  assert.equal(starterCredit.free, false);
  assert.equal(starterCredit.priceLabel, "$0.023 / $0.115 per 1M");

  const paid = modelDisplay({
    id: "openai/gpt-6-luna-pro",
    name: "Luna Pro",
    free: false,
    tier: "paid",
    pricing: { inputMicroUsdPerMillion: 115_000, outputMicroUsdPerMillion: 575_000 },
  });
  assert.equal(paid.tier, "paid");
  assert.equal(paid.priceLabel, "$0.115 / $0.575 per 1M");

  const untiered = modelDisplay({ id: "custom/model", name: "Custom model", free: false });
  assert.equal(untiered.tier, null);
  assert.equal(untiered.priceLabel, null);
});

test("grouped models search by provider, account, model name and respect active/live restrictions", () => {
  const disabled = {
    ...PLAYGROUND_FIXTURE_CONNECTIONS[0]!,
    id: "pc_disabled",
    name: "Disabled account",
    status: "disabled" as const,
  };
  const connections = [...PLAYGROUND_FIXTURE_CONNECTIONS, disabled];
  const searchFree = buildPlaygroundModelGroups({
    connections,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "llama",
  });
  assert.equal(searchFree.length, 1);
  assert.equal(searchFree[0]!.brandId, "nexus");
  assert.deepEqual(
    searchFree[0]!.accounts[0]!.models.map((model) => model.id),
    ["meta-llama/llama-3.3-70b-instruct:free"],
  );
  assert.equal(
    flattenPlaygroundModelOptions(searchFree).some((option) => option.connectionId === "pc_disabled"),
    false,
    "disabled connections stay out of the picker",
  );

  const providerSearch = buildPlaygroundModelGroups({
    connections,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "openai",
  });
  assert.ok(providerSearch.some((group) => group.brandId === "openai"));
  assert.ok(flattenPlaygroundModelOptions(providerSearch).some((option) => option.model.id === "gpt-4.1"));
  const brandSearch = buildPlaygroundModelGroups({
    connections,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "nexus",
  });
  assert.ok(brandSearch.some((group) => group.brandId === "nexus"), "matches account/brand names");
  assert.ok(flattenPlaygroundModelOptions(brandSearch).some((option) => option.model.id === "openrouter/free"));

  const liveOnly = buildPlaygroundModelGroups({
    connections,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "",
    allowedConnectionId: "pc_fixture_openai",
  });
  assert.deepEqual(
    liveOnly.flatMap((group) => group.accounts.map((account) => account.connection.id)),
    ["pc_fixture_openai"],
  );
  const noMatches = buildPlaygroundModelGroups({
    connections,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: PLAYGROUND_FIXTURE_MODELS,
    query: "missing-model",
  });
  assert.deepEqual(noMatches, []);
  const loading = buildPlaygroundModelGroups({
    connections: PLAYGROUND_FIXTURE_CONNECTIONS,
    catalogue: PLAYGROUND_FIXTURE_CATALOGUE,
    modelsByConnection: {},
    query: "",
  });
  assert.equal(loading.length, 2, "providers stay visible while their model lists load");
  assert.deepEqual(dedupeProviderModels([{ id: "a" }, { id: "a" }, { id: "b" }]).map((model) => model.id), ["a", "b"]);
});

test("effective model falls back to the agent/deployed binding until overridden", () => {
  const fallback = { connectionId: "pc_fixture_openai", model: "gpt-4.1-mini" };
  assert.deepEqual(resolveEffectiveModel(null, fallback), fallback);
  assert.deepEqual(
    resolveEffectiveModel({ connectionId: "pc_fixture_nexus", model: "openrouter/free" }, fallback),
    { connectionId: "pc_fixture_nexus", model: "openrouter/free" },
  );
  assert.equal(resolveEffectiveModel(null, { connectionId: null, model: "" }), null);
});

test("model overrides stay isolated per chat and new chats inherit the agent model", () => {
  const first = createThread({ id: "chat-a", input: "keep typing" });
  const second = createThread({ id: "chat-b" });
  assert.equal(first.modelOverride, null);
  assert.equal(second.modelOverride, null);
  let target = { threads: [first, second], activeThreadId: "chat-a" };
  target = updateThread(target, "chat-a", (thread) => ({
    ...thread,
    modelOverride: { connectionId: "pc_fixture_nexus", model: "openrouter/free" },
  }));
  assert.deepEqual(activeThreadOf(target).modelOverride, {
    connectionId: "pc_fixture_nexus",
    model: "openrouter/free",
  });
  assert.equal(target.threads.find((thread) => thread.id === "chat-b")!.modelOverride, null);
  assert.equal(activeThreadOf(target).input, "keep typing", "typing is preserved");
  assert.equal(isThreadPristine(target.threads.find((thread) => thread.id === "chat-a")!), false);

  // Changing selection on an otherwise empty chat is meaningful state, so a
  // new chat starts from the agent model rather than inheriting the old picker.
  const selectedOnly = createThread({
    id: "chat-c",
    modelOverride: { connectionId: "pc_fixture_nexus", model: "openrouter/free" },
  });
  assert.equal(isThreadPristine(selectedOnly), false);
  target = addThread(target, createThread({ id: "new-chat" }));
  assert.equal(activeThreadOf(target).modelOverride, null);
  target = selectThread(target, "chat-a");
  assert.equal(activeThreadOf(target).modelOverride?.model, "openrouter/free");
  target = updateThread(target, "chat-a", (thread) => ({ ...thread, modelOverride: null }));
  assert.equal(activeThreadOf(target).modelOverride, null, "reset returns to the agent model");
  assert.equal(activeThreadOf(target).input, "keep typing");

  const state = createAgentState({
    draftThread: createThread({
      id: "draft",
      modelOverride: { connectionId: "pc_fixture_openai", model: "gpt-4.1" },
    }),
    liveThread: createThread({ id: "live" }),
  });
  assert.equal(activeThreadOf(state.draft).modelOverride?.model, "gpt-4.1");
  assert.equal(activeThreadOf(state.live).modelOverride, null);
});

test("resolveLiveModelBinding prefers live binding and falls back safely", () => {
  // No live version returns null.
  assert.equal(
    resolveLiveModelBinding({
      liveVersion: null,
      liveModel: "openai/gpt-4.1-mini",
      liveConnectionId: "pc_live",
      status: "draft",
      draftModel: "openrouter/free",
      draftConnectionId: "pc_draft",
    }),
    null,
  );

  // Prefers deployed liveModel / liveConnectionId over provider, chat, and draft values.
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: "openai/gpt-4.1-mini",
      liveConnectionId: "pc_live",
      status: "live",
      draftModel: "openrouter/free",
      draftConnectionId: "pc_draft",
      effectiveProvider: { model: "other/model", actualModel: "other/actual", connectionId: "pc_run" },
      chatModel: "chat/model",
      chatConnectionId: "pc_chat",
    }),
    { connectionId: "pc_live", model: "openai/gpt-4.1-mini" },
  );

  // Falls back to effectiveProvider (model, then actualModel) when live binding is missing.
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: null,
      liveConnectionId: null,
      status: "live_with_changes",
      draftModel: "draft/model",
      draftConnectionId: "pc_draft",
      effectiveProvider: { model: "run/model", actualModel: "run/actual", connectionId: "pc_run" },
    }),
    { connectionId: "pc_run", model: "run/model" },
  );
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: null,
      liveConnectionId: null,
      status: "live_with_changes",
      effectiveProvider: { model: "", actualModel: "run/actual", connectionId: null },
      chatModel: "chat/model",
      chatConnectionId: "pc_chat",
    }),
    { connectionId: "pc_chat", model: "run/actual" },
  );

  // Falls back to draft model/connection when status === "live" (no pending changes).
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: null,
      liveConnectionId: null,
      status: "live",
      draftModel: "openrouter/free",
      draftConnectionId: "pc_draft",
    }),
    { connectionId: "pc_draft", model: "openrouter/free" },
  );

  // Does NOT fall back to draft model/connection when status === "live_with_changes".
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: null,
      liveConnectionId: null,
      status: "live_with_changes",
      draftModel: "openrouter/free",
      draftConnectionId: "pc_draft",
    }),
    { connectionId: null, model: null },
  );

  // Ignores placeholder "—" draft model even when status === "live".
  assert.deepEqual(
    resolveLiveModelBinding({
      liveVersion: 2,
      liveModel: null,
      liveConnectionId: null,
      status: "live",
      draftModel: "—",
      draftConnectionId: "pc_draft",
    }),
    { connectionId: "pc_draft", model: null },
  );
});
