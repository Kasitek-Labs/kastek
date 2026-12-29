import test from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const DIGEST = "sha256:" + "d".repeat(64);
const API_KEY = "test-persistent-runtime-key";

async function freePort(): Promise<number> {
  const net = await import("node:net");
  return await new Promise((resolvePort, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") return reject(new Error("no port"));
      const port = address.port;
      server.close(() => resolvePort(port));
    });
  });
}

async function waitForHealth(url: string): Promise<void> {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${url}/health`);
      if (response.ok) return;
    } catch {
      // server still booting
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error(`fake Nexus server did not start at ${url}`);
}

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

test("persistent evaluation-only server verifies empty state, deploys pinned profile, runs and verifies reset", async () => {
  const port = await freePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const stateDir = await mkdtemp(join(tmpdir(), "spectra-persistent-"));
  const serverScript = resolve("tests/helpers/rehearsal/fake-nexus-server.mjs");
  const child: ChildProcess = spawn(process.execPath, [serverScript], {
    env: {
      PATH: process.env.PATH ?? "",
      HOME: process.env.HOME ?? "",
      EVALS_FAKE_NEXUS_PORT: String(port),
      EVALS_FAKE_NEXUS_DIGEST: DIGEST,
      EVALS_FAKE_NEXUS_API_KEY: API_KEY,
      EVALS_FAKE_NEXUS_STATE: stateDir,
    },
    stdio: "ignore",
  });
  await waitForHealth(baseUrl);

  const persistentConfigPath = join(stateDir, "persistent-servers.json");
  await writeFile(persistentConfigPath, JSON.stringify({
    servers: [{
      schemaVersion: "1.0",
      serverId: "persistent-nexus",
      baseUrl,
      credentialRef: "env:FAKE_PERSISTENT_KEY",
      connectionRef: "conn-persistent-test",
      adapterId: "nexus-agent-server",
      testOnly: true,
      resetMode: "verified-reset",
      capabilities: ["seed", "reset", "verify-empty"],
      expectedBuildDigest: DIGEST,
    }],
  }));
  const capabilitiesPath = join(stateDir, "host-capabilities.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "persistent-test-runner",
      placement: "private",
      lifecycles: ["persistent"],
      adapters: ["nexus-agent-server"],
      available: true,
      resetModes: ["verified-reset"],
    }],
  }));
  const bindingsPath = join(stateDir, "host-bindings.json");
  await writeFile(bindingsPath, JSON.stringify({
    bindings: [{
      schemaVersion: "1.0",
      environmentId: "env-persistent-test",
      environmentRevision: 1,
      runnerId: "persistent-test-runner",
      persistentServerId: "persistent-nexus",
      approved: true,
    }],
  }));
  const previous = {
    persistent: process.env.EVALS_PERSISTENT_SERVERS_FILE,
    capabilities: process.env.EVALS_HOST_CAPABILITIES_FILE,
    bindings: process.env.EVALS_HOST_BINDINGS_FILE,
    key: process.env.FAKE_PERSISTENT_KEY,
  };
  process.env.EVALS_PERSISTENT_SERVERS_FILE = persistentConfigPath;
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  process.env.FAKE_PERSISTENT_KEY = API_KEY;

  try {
    const { app, store, evidenceStore } = await createTestApp();
    const { base, headers } = await workspaceBase(app, "persistent-owner@example.com");
    const env = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: {
        schemaVersion: "1.0",
        id: "env-persistent-test",
        name: "Persistent staging Nexus",
        lifecycle: "persistent",
        adapter: { id: "nexus-agent-server" },
        connectionRef: "conn-persistent-test",
        testOnly: true,
        reset: { mode: "verified-reset" },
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
        id: "persistent-profile",
        draft: { name: "Persistent Profile", runtimeKind: "nexus", instructions: "Dispatch.", model: { model: "rehearsal/model" }, targetId },
      },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    await app.inject({ method: "POST", url: `${base}/profiles/persistent-profile/publish`, headers, payload: {} });
    const suite = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Persistent dispatch",
        cases: [{ id: "dispatch", title: "Dispatch", input: "Dispatch the nearest qualified technician.", expected: "Booked the nearest qualified technician.", grader: { type: "contains", value: "Booked", ignoreCase: true } }],
      },
    });
    assert.equal(suite.statusCode, 201, suite.body);
    const suiteId = suite.json().suite.id;
    const submit = async (key: string) => {
      const response = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: {
          suiteId,
          targetId,
          environmentId: "env-persistent-test",
          environmentRevision: 1,
          profileId: "persistent-profile",
          profileRevision: 1,
          idempotencyKey: key,
        },
      });
      assert.equal(response.statusCode, 201, response.body);
      return response.json().run.id as string;
    };
    const runId1 = await submit("persistent-run-1");
    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 60_000 };
    const drain = async () => {
      let guard = 0;
      while (await runWorkerOnce({ store, policy, evidenceStore, workerId: "persistent-worker" })) {
        guard += 1;
        if (guard > 20) throw new Error("worker did not drain");
      }
    };
    await drain();
    const detail1 = (await app.inject({ method: "GET", url: `${base}/runs/${runId1}`, headers })).json();
    assert.equal(detail1.run.status, "completed", JSON.stringify({ error: detail1.run.error, trials: detail1.trials.map((t: any) => ({ status: t.status, error: t.error })) }));
    assert.equal(detail1.trials[0].status, "passed", detail1.trials[0].error ?? "");
    assert.equal(detail1.environment.environmentInfo.resetStatus, "reset");
    assert.equal(detail1.environment.environmentInfo.cleanupStatus, "cleaned");
    assert.equal(detail1.environment.environmentInfo.profileRevision, 1);

    // A second trial on the same persistent server must pass the verified-empty proof and reset again.
    const runId2 = await submit("persistent-run-2");
    await drain();
    const detail2 = (await app.inject({ method: "GET", url: `${base}/runs/${runId2}`, headers })).json();
    assert.equal(detail2.run.status, "completed", JSON.stringify({ error: detail2.run.error, trials: detail2.trials.map((t: any) => ({ status: t.status, error: t.error })) }));
    assert.equal(detail2.trials[0].status, "passed", detail2.trials[0].error ?? "");
    assert.equal(detail2.environment.environmentInfo.resetStatus, "reset");
    const leases = (await app.inject({ method: "GET", url: `${base}/environment-leases?environmentId=env-persistent-test`, headers })).json().leases as any[];
    assert.equal(leases.length, 2);
    assert.ok(leases.every((lease) => lease.phase === "released" && lease.resetStatus === "reset" && lease.cleanupStatus === "cleaned"));
    const quarantines = (await app.inject({ method: "GET", url: `${base}/environment-quarantines`, headers })).json().quarantines as any[];
    assert.equal(quarantines.length, 0);
  } finally {
    child.kill("SIGTERM");
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("EVALS_PERSISTENT_SERVERS_FILE", previous.persistent);
    restore("EVALS_HOST_CAPABILITIES_FILE", previous.capabilities);
    restore("EVALS_HOST_BINDINGS_FILE", previous.bindings);
    restore("FAKE_PERSISTENT_KEY", previous.key);
  }
});
