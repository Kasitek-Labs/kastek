import assert from "node:assert/strict";
import test from "node:test";
import {
  activeThreadOf,
  addThread,
  buildDraftTestContent,
  clearPlaygroundState,
  createAgentState,
  createThread,
  deriveConversationTitle,
  getPlaygroundAgentState,
  isThreadPristine,
  sanitizeInterruptedAgentState,
  selectThread,
  setPlaygroundAgentState,
  subscribePlaygroundCleared,
  updateActiveThread,
  updateThread,
} from "../src/nexus-ui/features/playgroundChat.ts";

test("threads isolate transcripts, inputs, errors, memory, provider and live session IDs", () => {
  const first = createThread({
    id: "thread-a",
    messages: [{ id: "m1", role: "user", content: "First thread", createdAt: 1 }],
    input: "draft input A",
    memory: { subjectType: "customer", subjectId: "c42", temporary: true },
    sessionId: "session-a",
    actualProvider: { model: "gpt-a", actualModel: "gpt-a-2026" },
  });
  const second = createThread({ id: "thread-b", input: "draft input B", sessionId: "session-b" });
  let target = { threads: [first, second], activeThreadId: "thread-a" };
  assert.equal(activeThreadOf(target).input, "draft input A");
  assert.equal(activeThreadOf(target).sessionId, "session-a");
  target = selectThread(target, "thread-b");
  assert.equal(activeThreadOf(target).input, "draft input B");
  assert.equal(activeThreadOf(target).sessionId, "session-b");
  assert.equal(activeThreadOf(target).messages.length, 0);
  target = updateActiveThread(target, (thread) => ({ ...thread, input: "edited B" }));
  assert.equal(activeThreadOf(target).input, "edited B");
  assert.equal(target.threads.find((thread) => thread.id === "thread-a")!.input, "draft input A");
  target = updateThread(target, "thread-a", (thread) => ({ ...thread, error: "Only A failed" }));
  assert.equal(activeThreadOf(target).error, null);
  assert.equal(target.threads.find((thread) => thread.id === "thread-a")!.error, "Only A failed");
});

test("draft and live target states stay separate for the same agent", () => {
  const state = createAgentState({
    draftThread: createThread({ id: "draft-thread", messages: [{ id: "d1", role: "user", content: "draft", createdAt: 1 }] }),
    liveThread: createThread({ id: "live-thread", sessionId: "live-session" }),
  });
  assert.equal(activeThreadOf(state.draft).id, "draft-thread");
  assert.equal(activeThreadOf(state.live).id, "live-thread");
  assert.equal(activeThreadOf(state.live).sessionId, "live-session");
  assert.equal(activeThreadOf(state.draft).sessionId, null);
});

test("new chats add a distinct active thread without dropping prior history", () => {
  const first = createThread({ id: "one", messages: [{ id: "u1", role: "user", content: "Keep this", createdAt: 1 }] });
  let target = { threads: [first], activeThreadId: "one" };
  const second = createThread({ id: "two" });
  target = addThread(target, second);
  assert.equal(target.threads.length, 2);
  assert.equal(target.activeThreadId, "two");
  assert.equal(activeThreadOf(target).messages.length, 0);
  assert.equal(isThreadPristine(second), true);
  assert.equal(isThreadPristine(first), false);
  target = selectThread(target, "one");
  assert.equal(activeThreadOf(target).messages[0]!.content, "Keep this");
});

test("conversation titles are derived from the first user message and stay compact", () => {
  assert.equal(deriveConversationTitle([]), "New chat");
  assert.equal(
    deriveConversationTitle([{ id: "u", role: "user", content: "  ## Draft a **weekly** plan for returning visitors  ", createdAt: 1 }]),
    "Draft a weekly plan for returning visitors",
  );
  const long = deriveConversationTitle([
    { id: "u", role: "user", content: "This is a very long request that should be truncated cleanly in the header and history list", createdAt: 1 },
  ]);
  assert.ok(long.length <= 48);
  assert.ok(long.endsWith("…"));
  assert.equal(
    deriveConversationTitle([
      { id: "a", role: "assistant", content: "Assistant first", createdAt: 1 },
      { id: "u", role: "user", content: "[Linked title](https://example.com) here", createdAt: 2 },
    ]),
    "Linked title here",
  );
});

test("draft first prompts stay isolated while follow-ups include bounded same-thread context", () => {
  const thread = createThread({
    id: "draft-one",
    messages: [
      { id: "u1", role: "user", content: "First question", createdAt: 1 },
      { id: "a1", role: "assistant", content: "First answer", status: "done", createdAt: 2 },
      { id: "u2", role: "user", content: "Second question", createdAt: 3 },
      { id: "a2", role: "assistant", content: "", status: "pending", createdAt: 4 },
    ],
  });
  const firstPrompt = buildDraftTestContent([], "Hello there");
  assert.equal(firstPrompt, "Hello there");
  const followUp = buildDraftTestContent(thread.messages, "Third question");
  assert.ok(followUp.includes("User: First question"));
  assert.ok(followUp.includes("Assistant: First answer"));
  assert.ok(followUp.includes("User: Second question"));
  assert.ok(followUp.includes("<latest_user_message>\nThird question\n</latest_user_message>"));
  assert.equal(followUp.includes("Assistant: "), true);
  assert.equal(followUp.includes("Second question\nAssistant"), false);
  // An empty pending assistant placeholder is not included as context.
  assert.equal(followUp.includes("Assistant: \n"), false);
  // Retrying the last user message excludes it from history to avoid duplicating it.
  const retry = buildDraftTestContent(thread.messages, "Second question", { excludeMessageId: "u2" });
  assert.ok(retry.includes("User: First question"));
  assert.ok(retry.includes("Assistant: First answer"));
  assert.equal(retry.includes("User: Second question"), false);
  assert.ok(retry.includes("<latest_user_message>\nSecond question\n</latest_user_message>"));
  // Two threads do not share context unless their messages are passed in.
  const otherThread = createThread({ id: "draft-two", messages: [] });
  assert.equal(buildDraftTestContent(otherThread.messages, "Isolated prompt"), "Isolated prompt");
});

test("draft context respects message, per-message and total bounds", () => {
  const messages = Array.from({ length: 12 }, (_, index) => ({
    id: `m${index}`,
    role: (index % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message ${index} ${"x".repeat(200)}`,
    status: "done" as const,
    createdAt: index,
  }));
  const context = buildDraftTestContent(messages, "Latest prompt", {
    maxMessages: 4,
    maxChars: 500,
    maxMessageChars: 120,
  });
  const body = context.split("<conversation_context>\n")[1]!.split("\n</conversation_context>")[0]!;
  assert.ok(context.includes("<latest_user_message>\nLatest prompt\n</latest_user_message>"));
  assert.ok(body.split("\n").length <= 4);
  assert.ok(body.length <= 500);
  assert.ok(body.includes("Message 11"));
  assert.ok(body.includes("Message 10"));
  assert.equal(body.includes("Message 0 "), false);
});

test("clearing playground state removes cached conversations and notifies listeners", () => {
  let cleared = 0;
  const unsubscribe = subscribePlaygroundCleared(() => {
    cleared += 1;
  });
  try {
    setPlaygroundAgentState("scope:agent", createAgentState());
    assert.ok(getPlaygroundAgentState("scope:agent"));
    clearPlaygroundState();
    assert.equal(getPlaygroundAgentState("scope:agent"), undefined);
    assert.equal(cleared, 1);
  } finally {
    unsubscribe();
  }
  clearPlaygroundState();
  assert.equal(cleared, 1);
});

test("restoring cached state marks abandoned pending or streaming responses as stopped", () => {
  const state = createAgentState({
    liveThread: createThread({
      id: "live-stream",
      messages: [
        { id: "u", role: "user", content: "Run", createdAt: 1 },
        { id: "a", role: "assistant", content: "Partial", status: "streaming", trace: "Live v1 · streaming", createdAt: 2 },
      ],
    }),
  });
  const sanitized = sanitizeInterruptedAgentState(state);
  const message = activeThreadOf(sanitized.live).messages[1]!;
  assert.equal(message.status, "stopped");
  assert.equal(message.content, "Partial");
  assert.match(message.trace ?? "", /interrupted/);
  assert.equal(activeThreadOf(sanitized.draft).messages.length, 0);
});
