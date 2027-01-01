import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const DIGEST = "sha256:" + "e".repeat(64);

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

async function startFakeDaytonaServer() {
  const state = {
    created: [] as Array<Record<string, unknown>>,
    sandboxes: new Map<string, string>(),
    uploads: [] as Array<{ path: string; body: string }>,
    commands: [] as Array<{ command: string; cwd?: string; envs?: Record<string, string> }>,
    deleted: [] as string[],
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const bodyText = Buffer.concat(chunks).toString("utf8");
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && url.pathname === "/sandbox") {
      const payload = JSON.parse(bodyText || "{}") as Record<string, unknown>;
      state.created.push(payload);
      const id = `sbx-${state.created.length}`;
      state.sandboxes.set(id, "started");
      res.statusCode = 200;
      res.end(JSON.stringify({ id, state: "started", desiredState: "started" }));
      return;
    }
    const sandboxMatch = url.pathname.match(/^\/sandbox\/([^/]+)$/);
    if (sandboxMatch && req.method === "GET") {
      const id = decodeURIComponent(sandboxMatch[1]!);
      if (!state.sandboxes.has(id)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ detail: "not found" }));
        return;
      }
      res.end(JSON.stringify({ id, state: "started", desiredState: "started" }));
      return;
    }
    if (sandboxMatch && req.method === "DELETE") {
      const id = decodeURIComponent(sandboxMatch[1]!);
      state.deleted.push(id);
      state.sandboxes.delete(id);
      res.statusCode = 204;
      res.end();
      return;
    }
    const folderMatch = url.pathname.match(/^\/toolbox\/([^/]+)\/files\/folder$/);
    if (folderMatch && req.method === "POST") {
      res.statusCode = 201;
      res.end();
      return;
    }
    const uploadMatch = url.pathname.match(/^\/toolbox\/([^/]+)\/files\/upload-v2$/);
    if (uploadMatch && req.method === "POST") {
      state.uploads.push({ path: url.searchParams.get("path") ?? "", body: bodyText });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    const execMatch = url.pathname.match(/^\/toolbox\/([^/]+)\/process\/execute$/);
    if (execMatch && req.method === "POST") {
      const parsed = JSON.parse(bodyText || "{}") as { command: string; cwd?: string; envs?: Record<string, string> };
      state.commands.push(parsed);
      if (parsed.command.includes("opencode")) {
        const events = [
          JSON.stringify({ type: "step_start", timestamp: Date.now(), sessionID: "sess-daytona-1", part: { type: "step-start" } }),
          JSON.stringify({ type: "text", timestamp: Date.now(), sessionID: "sess-daytona-1", part: { type: "text", text: "Hello from Daytona OpenCode!" } }),
          JSON.stringify({ type: "step_finish", timestamp: Date.now(), sessionID: "sess-daytona-1", part: { type: "step-finish", reason: "stop", cost: 0.002, tokens: { input: 20, output: 10 } } }),
        ].join("\n");
        res.end(JSON.stringify({ exitCode: 0, result: events }));
        return;
      }
      res.end(JSON.stringify({ exitCode: 0, result: "verifier ok" }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ detail: `${req.method} ${url.pathname} not found` }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { server, state, url: `http://127.0.0.1:${address.port}` };
}

test("Spectra executes an opencode trial end to end inside a Daytona sandbox and cleans up", async () => {
  const fake = await startFakeDaytonaServer();
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "daytona-cli@example.com");
  const temp = await mkdtemp(join(tmpdir(), "spectra-daytona-cli-"));
  const capabilitiesPath = join(temp, "host-capabilities.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "daytona-runner",
      placement: "managed",
      workspaceId,
      lifecycles: ["ephemeral"],
      adapters: ["opencode", "codex"],
      capabilities: ["container", "file-sync", "verified-destroy"],
      available: true,
      resetModes: ["fresh"],
      approvedRuntimeRefs: ["daytona-small"],
      maxConcurrency: 2,
    }],
  }));
  const bindingsPath = join(temp, "host-bindings.json");
  await writeFile(bindingsPath, JSON.stringify({ bindings: [] }));
  const previous = {
    capabilities: process.env.EVALS_HOST_CAPABILITIES_FILE,
    bindings: process.env.EVALS_HOST_BINDINGS_FILE,
    daytonaKey: process.env.DAYTONA_API_KEY,
    daytonaUrl: process.env.DAYTONA_API_URL,
    daytonaToolbox: process.env.DAYTONA_TOOLBOX_URL,
  };
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  process.env.DAYTONA_API_KEY = "daytona-test-key";
  process.env.DAYTONA_API_URL = fake.url;
  process.env.DAYTONA_TOOLBOX_URL = `${fake.url}/toolbox`;
  try {
    const env = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: {
        schemaVersion: "1.0",
        id: "env-daytona-opencode",
        name: "Daytona ephemeral OpenCode",
        lifecycle: "ephemeral",
        adapter: { id: "opencode" },
        runtimeRef: "daytona-small",
        runtimeDigest: DIGEST,
        reset: { mode: "fresh" },
        retention: { mode: "destroy-on-completion" },
      },
    });
    assert.equal(env.statusCode, 201, env.body);
    const target = await app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "Daytona OpenCode",
        kind: "opencode",
        config: {
          model: "openai/gpt-4o-mini",
          timeoutMs: 30_000,
          options: {
            files: { "greet.js": "export const hi = 'old';\n" },
            verifier: { command: "node", args: ["-e", "process.exit(0)"] },
          },
        },
      },
    });
    assert.equal(target.statusCode, 201, target.body);
    const suite = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Daytona OpenCode suite",
        cases: [{ id: "c1", title: "C1", input: "Say hello", expected: "Hello from Daytona OpenCode!", grader: { type: "contains", value: "Hello from Daytona OpenCode!" } }],
      },
    });
    assert.equal(suite.statusCode, 201, suite.body);
    const submitted = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId: suite.json().suite.id,
        targetId: target.json().target.id,
        environmentId: "env-daytona-opencode",
        environmentRevision: 1,
        idempotencyKey: "daytona-opencode-run",
      },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const runId = submitted.json().run.id;
    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 10_000 };
    const billingCalls: unknown[] = [];
    const billing = {
      reserveCredits: async (...args: unknown[]) => { billingCalls.push(["reserveCredits", ...args]); throw new Error("no reserve expected"); },
      settleCreditReservation: async (...args: unknown[]) => { billingCalls.push(["settleCreditReservation", ...args]); throw new Error("no settle expected"); },
      releaseCreditReservation: async (...args: unknown[]) => { billingCalls.push(["releaseCreditReservation", ...args]); throw new Error("no release expected"); },
    };
    let guard = 0;
    while (await runWorkerOnce({ store, policy, evidenceStore, workerId: "daytona-worker", billing: billing as never, markupBps: 1500 })) {
      guard += 1;
      if (guard > 10) throw new Error("worker did not drain");
    }
    assert.equal(fake.state.created.length, 1);
    assert.equal(fake.state.uploads.length, 1);
    assert.equal(fake.state.uploads[0]?.path, "/home/daytona/workspace/greet.js");
    assert.equal(fake.state.commands.length, 2, "ran CLI command and sandbox verifier");
    assert.match(fake.state.commands[0]!.command, /'opencode' 'run' '--format' 'json' '--model' 'openai\/gpt-4o-mini' 'Say hello'/);
    assert.match(fake.state.commands[1]!.command, /'node' '-e' 'process\.exit\(0\)'/);
    assert.equal(fake.state.sandboxes.size, 0, "Daytona sandbox destroyed");

    const leases = (await app.inject({ method: "GET", url: `${base}/environment-leases`, headers })).json().leases as any[];
    assert.equal(leases.length, 1);
    assert.equal(leases[0].provider, "daytona");
    assert.equal(leases[0].phase, "released");
    assert.equal(leases[0].cleanupStatus, "cleaned");
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify(detail.trials));
    assert.equal(detail.trials[0].status, "passed", String(detail.trials[0].error ?? ""));
    assert.equal(detail.trials[0].actual, "Hello from Daytona OpenCode!");
    assert.equal(detail.trials[0].canonical.trial.execution.atifV2.schemaVersion, "ATIF-v2.0");
    assert.equal(detail.environment.environmentInfo.verifierExitCode, 0);
    assert.equal(billingCalls.length, 0);
    assert.equal(detail.run.costUsd, 0.002);
    assert.equal(detail.run.billedMicroUsd, "0");
    const envTargetBilling = detail.trials[0].billing.find((entry: any) => entry.operationKind === "target");
    assert.equal(envTargetBilling.chargeOwner, "none");
    assert.equal(envTargetBilling.fundingSource, "external");
  } finally {
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("EVALS_HOST_CAPABILITIES_FILE", previous.capabilities);
    restore("EVALS_HOST_BINDINGS_FILE", previous.bindings);
    restore("DAYTONA_API_KEY", previous.daytonaKey);
    restore("DAYTONA_API_URL", previous.daytonaUrl);
    restore("DAYTONA_TOOLBOX_URL", previous.daytonaToolbox);
  }
});

test("Daytona-only managed capability fails closed without provisioning for server adapters (agno)", async () => {
  const fake = await startFakeDaytonaServer();
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "daytona-owner@example.com");
  const temp = await mkdtemp(join(tmpdir(), "spectra-daytona-"));
  const capabilitiesPath = join(temp, "host-capabilities.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "daytona-runner",
      placement: "managed",
      workspaceId,
      lifecycles: ["ephemeral"],
      adapters: ["agno", "nexus-agent-server"],
      capabilities: ["container", "file-sync", "verified-destroy"],
      available: true,
      resetModes: ["fresh"],
      approvedRuntimeRefs: ["daytona-small"],
      maxConcurrency: 2,
    }],
  }));
  const bindingsPath = join(temp, "host-bindings.json");
  await writeFile(bindingsPath, JSON.stringify({ bindings: [] }));
  const previous = {
    capabilities: process.env.EVALS_HOST_CAPABILITIES_FILE,
    bindings: process.env.EVALS_HOST_BINDINGS_FILE,
    daytonaKey: process.env.DAYTONA_API_KEY,
    daytonaUrl: process.env.DAYTONA_API_URL,
    daytonaToolbox: process.env.DAYTONA_TOOLBOX_URL,
  };
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  process.env.DAYTONA_API_KEY = "daytona-test-key";
  process.env.DAYTONA_API_URL = fake.url;
  process.env.DAYTONA_TOOLBOX_URL = `${fake.url}/toolbox`;
  try {
    const env = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: {
        schemaVersion: "1.0",
        id: "env-daytona-ephemeral",
        name: "Daytona ephemeral Agno",
        lifecycle: "ephemeral",
        adapter: { id: "agno" },
        runtimeRef: "daytona-small",
        runtimeDigest: DIGEST,
        reset: { mode: "fresh" },
        retention: { mode: "destroy-on-completion" },
      },
    });
    assert.equal(env.statusCode, 201, env.body);
    const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
    const targetId = targets[0].id;
    const profile = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: {
        id: "daytona-agno-profile",
        draft: {
          name: "Daytona Agno Profile",
          runtimeKind: "agno",
          instructions: "Reply with OK.",
          model: { provider: "openrouter", model: "openai/gpt-4o-mini" },
          tools: [],
          targetId,
        },
      },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    assert.equal((await app.inject({ method: "POST", url: `${base}/profiles/daytona-agno-profile/publish`, headers, payload: {} })).statusCode, 201);
    const suite = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: { name: "Daytona suite", cases: [{ id: "c1", title: "C1", input: "hi", expected: "OK", grader: { type: "contains", value: "OK" } }] },
    });
    assert.equal(suite.statusCode, 201, suite.body);
    const submitted = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId: suite.json().suite.id,
        targetId,
        environmentId: "env-daytona-ephemeral",
        environmentRevision: 1,
        profileId: "daytona-agno-profile",
        profileRevision: 1,
        idempotencyKey: "daytona-ephemeral-run",
      },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const runId = submitted.json().run.id;
    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 10_000 };
    let guard = 0;
    while (await runWorkerOnce({ store, policy, evidenceStore, workerId: "daytona-worker" })) {
      guard += 1;
      if (guard > 10) throw new Error("worker did not drain");
    }
    assert.equal(fake.state.created.length, 0, "no Daytona sandbox should be wasted for server adapters");
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "failed");
    assert.match(String(detail.trials[0].error), /ENV_HOST_ADAPTER_MISSING|no environment host adapter|unsupported/i);
  } finally {
    await new Promise<void>((resolve) => fake.server.close(() => resolve()));
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("EVALS_HOST_CAPABILITIES_FILE", previous.capabilities);
    restore("EVALS_HOST_BINDINGS_FILE", previous.bindings);
    restore("DAYTONA_API_KEY", previous.daytonaKey);
    restore("DAYTONA_API_URL", previous.daytonaUrl);
    restore("DAYTONA_TOOLBOX_URL", previous.daytonaToolbox);
  }
});
