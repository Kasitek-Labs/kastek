import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, session } from "./helpers.js";

const DIGEST = "sha256:" + "e".repeat(64);
const POSTGRES_DIGEST = "sha256:" + "f".repeat(64);

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

test("Spectra ephemeral runner selects the Daytona adapter when the host capability is managed", async () => {
  const state = {
    created: [] as Array<Record<string, unknown>>,
    sandboxes: new Map<string, string>(),
    deleted: [] as string[],
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && url.pathname === "/sandbox") {
      const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
      state.created.push(payload);
      const id = `sbx-${state.created.length}`;
      state.sandboxes.set(id, "started");
      res.statusCode = 200;
      res.end(JSON.stringify({ id, state: "started", desiredState: "started" }));
      return;
    }
    const match = url.pathname.match(/^\/sandbox\/([^/]+)$/);
    if (match && req.method === "GET") {
      const id = decodeURIComponent(match[1]!);
      if (!state.sandboxes.has(id)) {
        res.statusCode = 404;
        res.end(JSON.stringify({ detail: "not found" }));
        return;
      }
      res.end(JSON.stringify({ id, state: "started", desiredState: "started" }));
      return;
    }
    if (match && req.method === "DELETE") {
      const id = decodeURIComponent(match[1]!);
      state.deleted.push(id);
      state.sandboxes.delete(id);
      res.statusCode = 204;
      res.end();
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ detail: `${req.method} ${url.pathname} not found` }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const fakeDaytonaUrl = `http://127.0.0.1:${address.port}`;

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
  process.env.DAYTONA_API_URL = fakeDaytonaUrl;
  process.env.DAYTONA_TOOLBOX_URL = `${fakeDaytonaUrl}/toolbox`;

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
    assert.equal(state.created.length, 1, "Daytona sandbox was provisioned through the managed adapter");
    assert.ok(state.deleted.length <= 1);
    assert.ok(state.sandboxes.size === 0, "Daytona sandbox was cleaned up");
    const leases = (await app.inject({ method: "GET", url: `${base}/environment-leases`, headers })).json().leases as any[];
    assert.equal(leases.length, 1);
    assert.equal(leases[0].provider, "daytona");
    assert.equal(leases[0].phase, "released");
    assert.equal(leases[0].cleanupStatus, "cleaned");
    const quarantines = (await app.inject({ method: "GET", url: `${base}/environment-quarantines`, headers })).json().quarantines as any[];
    assert.equal(quarantines.length, 0);
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    // Daytona currently provides a sandbox workdir, not a server endpoint; the runner
    // fails closed rather than silently falling back to local containers.
    assert.equal(detail.run.status, "failed");
    assert.match(String(detail.trials[0].error), /ENV_LEASE_NOT_READY|endpoint|ready/i);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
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
