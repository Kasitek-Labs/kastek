import { createRoot } from "react-dom/client";
import "../../../src/nexus-ui/styles/app.css";
import { AgentDetail } from "../../../src/nexus-ui/features/AgentDetail";
import { AgentsUiProvider, type AgentsUiStore } from "../../../src/nexus-ui/context";
import { setNexusTransport } from "../../../src/nexus-ui/api";

const params = new URLSearchParams(window.location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";

const richMarkdown = [
  "# Streaming answer",
  "",
  "Here is **bold**, *italic*, ~~strike~~, `inline`, and a [link](https://example.com/docs).",
  "",
  "- [x] done task",
  "- [ ] open task",
  "",
  "> Quoted note",
  "",
  "| Coordinate | Description | Owner | Status |",
  "| --- | --- | --- | --- |",
  "| Returning visitors | Re-engage high-intent visitors with a short reminder | Growth team | In progress |",
  "| Pricing page | Highlight the current plan comparison and approval note | Web team | Planned |",
  "",
  "```ts",
  "const answer = 42;",
  "const message = \"A deliberately long fenced code line that needs its own horizontal scroll on narrow viewports\";",
  "```",
  "",
  "Footnote reference[^1].",
  "",
  "[^1]: Streaming footnote.",
  "",
  "![Tracking pixel](https://tracker.example/live.png)",
].join("\n");

const longMarkdown = `${Array.from(
  { length: 28 },
  (_, index) => `Paragraph ${index + 1}. ${"Bounded history keeps reading comfortable while new output arrives. ".repeat(3)}`,
).join("\n\n")}\n\n**End of long stream**`;

const mockState = {
  draftTestCalls: [] as Array<{ agentId: string; draftId: string | null; content: string }>,
  sessionCreateBodies: [] as Array<{ sessionId: string; body: Record<string, unknown> }>,
  messageRequests: [] as Array<{ sessionId: string; body: Record<string, unknown>; runId: string }>,
  streamRequests: [] as string[],
  cancels: [] as string[],
  toasts: [] as string[],
};
(window as unknown as { __chatMock: typeof mockState }).__chatMock = mockState;

let sessionCounter = 0;
let runCounter = 0;
let failOnceUsed = false;
let draftFailOnceUsed = false;
const encoder = new TextEncoder();

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function chunkText(text: string, size: number): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < text.length; index += size) {
    chunks.push(text.slice(index, index + size));
  }
  return chunks;
}

function createEventStream(
  runId: string,
  content: string,
  signal: AbortSignal | null | undefined,
): ReadableStream<Uint8Array> {
  return new ReadableStream({
    async start(controller) {
      let closed = false;
      const abort = () => {
        if (closed) return;
        closed = true;
        try {
          controller.error(new DOMException("Aborted", "AbortError"));
        } catch {
          // Stream already closed.
        }
      };
      signal?.addEventListener("abort", abort, { once: true });
      const wait = (ms: number) =>
        new Promise<void>((resolve) => {
          if (closed || signal?.aborted) return resolve();
          const timer = window.setTimeout(() => resolve(), ms);
          signal?.addEventListener(
            "abort",
            () => {
              window.clearTimeout(timer);
              closed = true;
              resolve();
            },
            { once: true },
          );
        });
      const emit = (event: string, data: Record<string, unknown>) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };
      try {
        if (content === "fail once" && !failOnceUsed) {
          failOnceUsed = true;
          await wait(40);
          emit("run.failed", { type: "run.failed", runId, error: "Fixture failure" });
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
          return;
        }
        if (content === "slow") {
          await wait(40);
          emit("text.delta", { runId, delta: "Streaming **part**" });
          await wait(10_000);
          emit("run.completed", { runId });
        } else if (content === "stream all" || content === "long stream") {
          if (content === "stream all") {
            emit("provider.resolved", {
              runId,
              model: "openai/gpt-live",
              connectionId: "conn-live",
              presetId: "openai",
            });
          }
          const text = content === "stream all" ? richMarkdown : longMarkdown;
          const chunks = chunkText(text, content === "stream all" ? 70 : 110);
          for (let index = 0; index < chunks.length; index += 1) {
            if (closed) return;
            await wait(index === 0 ? 25 : content === "stream all" ? 40 : 50);
            emit("text.delta", { runId, delta: chunks[index] });
            if (index === 1 && content === "stream all") {
              emit("tool.started", { runId, toolName: "analytics.read" });
            }
          }
          if (closed) return;
          await wait(50);
          if (content === "stream all") {
            emit("provider.served", { runId, actualModel: "openai/gpt-live-2026" });
          }
          emit("run.completed", { runId });
        } else {
          await wait(30);
          emit("text.delta", { runId, delta: `Live reply for **${content.slice(0, 40)}**` });
          await wait(30);
          emit("run.completed", { runId });
        }
      } finally {
        signal?.removeEventListener("abort", abort);
        if (!closed) {
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        }
      }
    },
  });
}

async function mockFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init.method ?? "GET").toUpperCase();
  const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
  if (url.endsWith("/v1/capabilities")) {
    return jsonResponse({ providerConnections: { supported: false, canManage: false } });
  }
  if (url.endsWith("/v1/tools") || url.endsWith("/v1/tools/builtin")) {
    return jsonResponse({ tools: [] });
  }
  if (url.endsWith("/v1/mcp/connections")) {
    return jsonResponse({ connections: [] });
  }
  if (url.endsWith("/v1/sessions") && method === "POST") {
    sessionCounter += 1;
    const sessionId = `sess-test-${sessionCounter}`;
    mockState.sessionCreateBodies.push({ sessionId, body: body ?? {} });
    return jsonResponse({ sessionId });
  }
  const messageMatch = /\/v1\/sessions\/([^/]+)\/messages$/.exec(url);
  if (messageMatch && method === "POST") {
    runCounter += 1;
    const runId = `run-${runCounter}`;
    mockState.messageRequests.push({
      sessionId: decodeURIComponent(messageMatch[1]!),
      body: body ?? {},
      runId,
    });
    return jsonResponse({ runId });
  }
  const cancelMatch = /\/v1\/runs\/([^/]+)\/cancel$/.exec(url);
  if (cancelMatch && method === "POST") {
    mockState.cancels.push(decodeURIComponent(cancelMatch[1]!));
    return jsonResponse({ ok: true });
  }
  const streamMatch = /\/ui\/run-events\/stream\?runId=([^&]+)/.exec(url);
  if (streamMatch && method === "GET") {
    const runId = decodeURIComponent(streamMatch[1]!);
    mockState.streamRequests.push(runId);
    const request = mockState.messageRequests.find((item) => item.runId === runId);
    const content = typeof request?.body.content === "string" ? request.body.content : "";
    return new Response(createEventStream(runId, content, init.signal), {
      status: 200,
      headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
    });
  }
  return jsonResponse({});
}

function installMockTransport() {
  setNexusTransport({
    apiUrl: (path) => path,
    uiUrl: (path) => path,
    credentials: "same-origin",
    fetchImpl: mockFetch,
  });
}

installMockTransport();
(window as unknown as { __resetTransport: () => void }).__resetTransport = installMockTransport;
(window as unknown as { __chatMock: typeof mockState }).__chatMock = mockState;

const fixtureAgent = {
  id: "fx-support",
  name: "Support Assistant",
  project: "Growth",
  source: "Console" as const,
  status: "live_with_changes" as const,
  liveVersion: 2,
  draftVersion: 3,
  draftChanges: ["Draft changes pending"],
  updatedAt: "Just now",
  model: "openai/gpt-4.1-mini",
  connectionId: null,
  liveModel: "openai/gpt-4.1-mini",
  liveConnectionId: null,
  instructions: "Help customers.",
  tools: [],
  builtinTools: [],
  knowledge: [],
  capabilities: [],
  liveDeployedAt: "Just now",
  versions: [],
  draftId: "draft-1",
  draftRevision: 3,
  configHash: "fixture-hash",
  versionIds: {},
  pointerRevision: 0,
  paused: false,
  can: { read: true, author: true, test: true, deploy: true, invoke: true },
  rawConfig: {},
  memoryBindingId: null,
  history: [],
  lastTestRun: null,
};

const store = {
  runtimeMode: "live",
  connectionState: "authenticated",
  session: {
    authenticated: true,
    tenantId: "tenant-test",
    principalId: "user-test",
    role: "admin",
    grants: [],
    hasPasswordAccount: false,
    csrfToken: "",
    expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    email: "fixture@example.test",
    displayName: "Fixture Owner",
  },
  permissions: {
    author: true,
    test: true,
    deploy: true,
    invoke: true,
    manageWorkspace: true,
    approve: true,
  },
  role: "owner",
  allAgents: [fixtureAgent],
  agents: [fixtureAgent],
  runs: [],
  knowledgeBases: [],
  projects: [],
  navigate: () => undefined,
  pushToast: (message: string) => {
    mockState.toasts.push(message);
  },
  loadAgentDetail: async () => fixtureAgent,
  saveAgentDraft: async () => ({ ok: true, revision: 3, configHash: "fixture-hash" }),
  deployAgent: async () => ({ ok: true, version: 4 }),
  rollbackAgent: async () => ({ ok: true, version: 2 }),
  pauseAgent: async () => ({ ok: true }),
  resumeAgent: async () => ({ ok: true }),
  discardDraft: async () => ({ ok: true }),
  deleteAgent: async () => ({ ok: true }),
  moveAgent: async () => ({ ok: true }),
  runDraftTest: async (agentId: string, draftId: string | null, content: string) => {
    mockState.draftTestCalls.push({ agentId, draftId, content });
    const hasContext = content.includes("<conversation_context>");
    const latest = content.includes("<latest_user_message>")
      ? content.split("<latest_user_message>\n")[1]?.split("\n</latest_user_message>")[0] ?? content
      : content;
    const isHold = latest.includes("hold draft");
    await new Promise((resolve) => window.setTimeout(resolve, isHold ? 500 : 140));
    if (latest.includes("fail draft once") && !draftFailOnceUsed) {
      draftFailOnceUsed = true;
      throw new Error("Draft fixture failure");
    }
    if (latest.trim() === "all markdown") {
      return {
        output: `**Draft reply**\n\n${richMarkdown}`,
        status: "completed",
        runId: `draft-run-${mockState.draftTestCalls.length}`,
        provider: { model: "openai/gpt-4.1-mini", actualModel: "openai/gpt-4.1-mini-2026" },
      };
    }
    return {
      output: `**Draft reply**\n\n| Context | Value |\n| --- | --- |\n| Mode | ${hasContext ? "follow-up" : "fresh"} |\n\n\`\`\`txt\n${hasContext ? "bounded-context" : "isolated-first"}\n\`\`\``,
      status: "completed",
      runId: `draft-run-${mockState.draftTestCalls.length}`,
      provider: { model: "openai/gpt-4.1-mini", actualModel: "openai/gpt-4.1-mini-2026" },
    };
  },
};

const root = document.getElementById("root");
if (!root) throw new Error("Missing fixture root");
createRoot(root).render(
  <AgentsUiProvider value={store as unknown as AgentsUiStore}>
    <div style={{ maxWidth: 1180, margin: "0 auto", padding: "20px 16px" }}>
      <AgentDetail agentId="fx-support" tab="playground" />
    </div>
  </AgentsUiProvider>,
);
