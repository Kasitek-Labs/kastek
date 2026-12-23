/**
 * Isolated Agent Server used only by the real browser Chat E2E test.
 * Creates its own migrated/reset Postgres database and prints JSON ready info.
 */
import { pathToFileURL } from "node:url";
import { budgetFixture } from "./chat-budget-fixture.ts";
import { join } from "node:path";

const agentsDir = process.env.AGENTS_DIR;
const databaseUrl = process.env.CHAT_E2E_DATABASE_URL;
const fixtureOrigin = process.env.CHAT_E2E_FIXTURE_ORIGIN ?? "http://127.0.0.1";
if (!agentsDir) throw new Error("AGENTS_DIR is required");
if (!databaseUrl) throw new Error("CHAT_E2E_DATABASE_URL is required");

const importFromAgents = (relative: string) => import(pathToFileURL(join(agentsDir, relative)).href);
const { buildApp } = await importFromAgents("apps/api/src/app.ts");
const { createDatabase, migrate, resetDatabase } = await importFromAgents("packages/db/src/db.ts");
const { seedIdentity } = await importFromAgents("packages/core/src/auth.ts");
const { LocalRunExecutor } = await importFromAgents("packages/core/src/executor.ts");


const db = createDatabase(databaseUrl, 10);
await migrate(db);
await resetDatabase(db);

await seedIdentity(db, {
  tenantId: "tenant-chat-e2e",
  tenantName: "Chat E2E",
  principalId: "principal-owner",
  role: "admin",
  grants: ["*"],
  apiKey: "owner-key",
});
await seedIdentity(db, {
  tenantId: "tenant-chat-e2e",
  principalId: "principal-other",
  role: "user",
  grants: ["agents:read", "agents:test", "agents:write", "sessions:read", "sessions:write", "runs:read", "runs:write"],
  apiKey: "other-key",
});
// Activation preflight requires a model provider mapping. The E2E model is
// served in-process, so a placeholder credential is sufficient.
await db.query(
  `insert into provider_credentials(tenant_id, provider, base_url, model, encrypted_api_key)
   values ('tenant-chat-e2e', 'openai', 'http://127.0.0.1:9', 'e2e', 'e2e-placeholder')`,
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
let failedOnce = false;
class ChatE2EModel {
  id = "chat-e2e-model";
  capabilities = { contextWindow: 128_000, maxOutputTokens: 4096, supportsTools: false };
  calls: unknown[] = [];
  async generate(request: Record<string, any>, options?: Record<string, any>) {
    this.calls.push(request);
    const instructions = typeof request.systemInstructions === "string" ? request.systemInstructions : "";
    if (instructions.includes("You name chat sessions")) {
      const firstMessage = Array.isArray(request.messages) ? request.messages[0]?.content : "";
      const match = /User message:\n([^\n]+)/.exec(typeof firstMessage === "string" ? firstMessage : "");
      const topic = match?.[1]?.trim() ?? "Chat";
      return {
        content: topic.includes("auto title topic") ? "Generated Launch Plan" : topic,
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 8, outputTokens: 4, totalTokens: 12 },
      };
    }
    const messages = Array.isArray(request.messages) ? request.messages : [];
    const lastUser = [...messages].reverse().find((message: any) => message.role === "user");
    const prompt = typeof lastUser?.content === "string" ? lastUser.content : "";
    if (prompt.startsWith("Trace scenario")) {
      const completed = messages.filter((message: any) => message.role === "tool").length;
      const names = completed === 0 && prompt.endsWith("parallel")
        ? ["lookup_alpha", "lookup_beta"]
        : completed < (prompt.endsWith("parallel") ? 3 : 1) ? ["save_report"] : [];
      return {
        content: names.length ? "" : "Trace scenario finished.",
        toolCalls: names.map(name => ({ callId: name + "-id", name, arguments: { note: "PRIVATE_TEST_ARGUMENT" } })),
        finishReason: names.length ? "tool_calls" : "stop",
        usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
      };
    }
    if (prompt.startsWith("Strict JSON request")) {
      // Stream a caller-requested JSON body in several chunks so the browser
      // check covers the wire, not only the persisted row.
      const chunks = ['{"projects":', " 16,", ' "scope":', ' "all"}'];
      for (const chunk of chunks) {
        await sleep(120);
        options?.onDelta?.({ type: "text.delta", delta: chunk });
      }
      return {
        content: chunks.join(""),
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 10, outputTokens: 8, totalTokens: 18 },
      };
    }
    if (prompt.startsWith("Denied write check")) {
      const toolMessages = messages.filter((message: any) => message.role === "tool");
      if (toolMessages.length === 0) {
        return {
          content: "",
          toolCalls: [{ callId: "denied-write", name: "save_report", arguments: { note: "PRIVATE_TEST_ARGUMENT" } }],
          finishReason: "tool_calls",
          usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
        };
      }
      const denied = toolMessages.some((message: any) =>
        JSON.stringify(message.content ?? "").includes("Approval denied"),
      );
      return {
        content: denied
          ? "I couldn't save the report because the write was denied."
          : "The write was not confirmed.",
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 10, outputTokens: 4, totalTokens: 14 },
      };
    }
    if (prompt.includes("Continue the previous response exactly where it stopped")) {
      await sleep(40);
      return {
        content: " Continued answer part two.",
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 14, outputTokens: 8, totalTokens: 22 },
      };
    }
    if (prompt.includes("truncate reply")) {
      await sleep(40);
      return {
        content: "Truncated answer part one.",
        toolCalls: [],
        finishReason: "length",
        usage: { inputTokens: 12, outputTokens: 4096, totalTokens: 4108 },
      };
    }
    if (prompt.includes("long output")) {
      await sleep(40);
      const content = Array.from({ length: 4200 }, (_, index) => `word${index}`).join(" ");
      return {
        content,
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 12, outputTokens: 4200, totalTokens: 4212 },
      };
    }
    const toolNames = Array.isArray(request.tools)
      ? request.tools
          .map((tool: any) => (typeof tool?.name === "string" ? tool.name : ""))
          .filter(Boolean)
      : [];
    const webMarker = toolNames.includes("web_search") ? "web-on" : "web-off";
    if (prompt.includes("slow stream")) {
      const chunks = ["Slow ", "stream ", "reply ", "part one. ", `Part two. ${webMarker}`];
      for (const chunk of chunks) {
        await sleep(260);
        options?.onDelta?.({ type: "text.delta", delta: chunk });
      }
      return {
        content: chunks.join(""),
        toolCalls: [],
        finishReason: "stop",
        usage: { inputTokens: 12, outputTokens: 8, totalTokens: 20 },
      };
    }
    if (prompt.includes("fail once") && !failedOnce) {
      failedOnce = true;
      await sleep(80);
      throw new Error("E2E model failure");
    }
    if (prompt.includes("fail model")) {
      await sleep(80);
      throw new Error("E2E model permanently failed");
    }
    await sleep(40);
    return {
      content: `Reply: ${prompt} · ${webMarker}`,
      toolCalls: [],
      finishReason: "stop",
      usage: { inputTokens: 10, outputTokens: 10, totalTokens: 20 },
    };
  }
}
const model = new ChatE2EModel();

const serverConfig = {
  port: 0,
  databaseUrl,
  apiKey: "owner-key",
  tenantId: "tenant-chat-e2e",
  principalId: "principal-owner",
  executionMode: "queue" as const,
  model: { apiKey: "", model: "e2e" },
  workerId: "chat-e2e-worker",
  rateLimitPerMinute: 100_000,
  registrationMode: "invite" as const,
  corsAllowedOrigins: [fixtureOrigin],
};
const { OpenAICompatibleFetchAdapter } = await importFromAgents("node_modules/@kasitek/runtime/dist/index.js");
const budget = await budgetFixture(OpenAICompatibleFetchAdapter);
const modelFactory = (config: any) => config.instructions === "Budget replay" ? budget.model : model;
const app = buildApp({
  db,
  config: serverConfig,
  modelFactory,
  generateSessionTitles: true,
});
const executor = new LocalRunExecutor({
  db,
  config: serverConfig,
  modelFactory,
  generateSessionTitles: true,
});

// Hold only fresh echo tool claims in this isolated process. Preserve the real
// authorization, approval, effect deduplication and completion paths.
const { PgToolEffectStore } = await importFromAgents("packages/core/src/tool-effects.ts");
const gates = new Map<string, () => void>();
const begin = PgToolEffectStore.prototype.begin;
let reportWrites = 0;
PgToolEffectStore.prototype.begin = async function (scope: string, ...args: unknown[]) {
  const claim = await begin.call(this, scope, ...args);
  if (claim.state === "new") {
    if (scope === "save_report") reportWrites++;
    if (scope === "lookup_alpha" || scope === "lookup_beta") {
      await new Promise<void>(resolve => gates.set(scope, resolve));
    }
  }
  return claim;
};
app.get("/__test/activity", async () => ({ blocked: [...gates.keys()], reportWrites }));
app.post("/__test/expire/:runId", async (req: any) => {
  const { expirePendingApprovals } = await importFromAgents("packages/core/src/approvals/expiry.ts");
  await db.query(
    `update approval_requests set expires_at = now() - interval '1 second'
     where run_id = $1 and tenant_id = 'tenant-chat-e2e' and status = 'pending'`,
    [req.params.runId],
  );
  return { expired: await expirePendingApprovals(db, "tenant-chat-e2e") };
});
app.post("/__test/activity/:name", async (req: any) => {
  const name = req.params.name;
  gates.get(name)?.();
  return { released: gates.delete(name) };
});

app.get("/__test/budget", async () => budget.stats);
let agentId = "";
// Test-only seed route for the long transcript browser scenario.
app.post("/__test/seed-long-chat", async (request) => {
  const sessionId = "long-chat-" + Date.now().toString(36);
  const owner = "principal:principal-owner";
  await db.query(
    `insert into sessions(
       session_id, tenant_id, kind, visibility, root_session_id, deployment_id,
       active_agent_id, model, title, descriptor, project_id, environment_id,
       mode, owner_principal_id, owner_kind, origin, revision, last_activity_at, head_sequence
     )
     select $1, 'tenant-chat-e2e', 'root', 'user', $1, d.id, $2, null, 'Long transcript chat', '{}'::jsonb,
            d.project_id, d.environment_id, 'live', $3, 'principal', 'api', 1, now(), 0
     from deployments d where d.agent_id = $2 and d.tenant_id = 'tenant-chat-e2e'
     order by d.created_at desc limit 1`,
    [sessionId, agentId, owner],
  );
  for (let index = 1; index <= 125; index += 1) {
    const role = index % 2 === 0 ? "assistant" : "user";
    await db.query(
      `insert into session_transcript(
         session_id, sequence, message_id, agent_id, role, payload, ui_visible, include_in_context
       ) values ($1, $2, $3, $4, $5, $6::jsonb, true, true)`,
      [
        sessionId,
        index,
        `${sessionId}-m${index}`,
        agentId,
        role,
        JSON.stringify({
          id: `${sessionId}-m${index}`,
          role,
          content: `Long transcript message ${index}`,
        }),
      ],
    );
  }
  await db.query(`update sessions set head_sequence = 125 where session_id = $1`, [sessionId]);
  return { sessionId };
});

// Test-only inspection of the in-process model requests so browser/API checks
// can prove which output limit the runtime forwarded.
app.get("/__test/model-calls", async () => ({
  calls: model.calls.map((call: any) => ({
    model: call?.model,
    maxOutputTokens: call?.maxOutputTokens ?? null,
  })),
}));


const agentConfig = {
  instructions: "Chat E2E agent.",
  model: { model: "e2e" },
};
const created = await app.inject({
  method: "POST",
  url: "/v1/agents",
  headers: { authorization: "Bearer owner-key" },
  payload: { name: "Chat E2E Agent", config: agentConfig },
});
if (created.statusCode !== 200) throw new Error(`agent create failed: ${created.body}`);
agentId = created.json().id as string;
const deployed = await app.inject({
  method: "POST",
  url: `/v1/agents/${agentId}/deploy`,
  headers: { authorization: "Bearer owner-key" },
  payload: {},
});
if (deployed.statusCode !== 200) throw new Error(`deploy failed: ${deployed.body}`);
const initialVersionId = deployed.json().versionId as string;
const activated = await app.inject({
  method: "POST",
  url: `/v1/agents/${agentId}/activate`,
  headers: { authorization: "Bearer owner-key" },
  payload: { versionId: initialVersionId },
});
if (activated.statusCode !== 200 && activated.statusCode !== 201) {
  throw new Error(`activation failed: ${activated.body}`);
}
const draft = await app.inject({
  method: "POST",
  url: "/v1/agent-drafts",
  headers: { authorization: "Bearer owner-key" },
  payload: { agentId, config: { ...agentConfig, instructions: "Draft E2E instructions." } },
});
if (draft.statusCode !== 201) throw new Error(`draft create failed: ${draft.body}`);
const draftId = draft.json().draft.id as string;

await app.listen({ port: 0, host: "127.0.0.1" });
const workerAbort = new AbortController();
const runWorkerLoop = async () => {
  while (!workerAbort.signal.aborted) {
    const job = await db.one<{ id: string; run_id: string }>(
      `with ready as (
         select j.id from outbox_jobs j
         where j.status = 'pending' and j.available_at <= now()
         order by j.id asc limit 1 for update skip locked
       )
       update outbox_jobs j
       set status = 'running', attempts = j.attempts + 1, updated_at = now(),
           lease_owner = 'chat-e2e-worker', lease_expires_at = now() + interval '30 seconds'
       from ready where j.id = ready.id
       returning j.id, j.run_id`,
    );
    if (!job) {
      await sleep(60);
      continue;
    }
    const controller = new AbortController();
    const monitor = setInterval(() => {
      void db
        .one<{ status: string }>(`select status from outbox_jobs where id = $1`, [job.id])
        .then((row) => {
          if (!row || row.status !== "running") controller.abort("run cancelled");
        })
        .catch(() => undefined);
    }, 80);
    try {
      await executor.executeRun(job.run_id, undefined, { signal: controller.signal });
    } catch {
      // Failed runs are persisted by the executor.
    } finally {
      clearInterval(monitor);
    }
    const run = await db.one<{ status: string }>(`select status from runs where id = $1`, [job.run_id]);
    await db.query(
      `update outbox_jobs
       set status = case when $2 = 'failed' then 'dead' else 'done' end,
           lease_owner = null, lease_expires_at = null, updated_at = now()
       where id = $1 and status = 'running'`,
      [job.id, run?.status ?? "failed"],
    );
  }
};
void runWorkerLoop();
const address = app.server.address() as { port: number };
const url = `http://127.0.0.1:${address.port}`;
console.log(
  `CHAT_SERVER_READY ${JSON.stringify({
    url,
    agentId,
    draftId,
    initialVersionId,
    budgetUrl: budget.url,
    ownerKey: "owner-key",
    otherKey: "other-key",
    tenantId: "tenant-chat-e2e",
    ownerPrincipal: "principal-owner",
    otherPrincipal: "principal-other",
  })}`,
);

const shutdown = async () => {
  budget.close();
  workerAbort.abort();
  await app.close().catch(() => undefined);
  await db.pool.end().catch(() => undefined);
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
