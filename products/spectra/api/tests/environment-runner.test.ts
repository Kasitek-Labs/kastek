import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const DIGEST = "sha256:" + "a".repeat(64);
const RUNTIME_REF = "ghcr.io/kasitek/evals-runtime:rehearsal";
const POSTGRES_DIGEST = "sha256:" + "b".repeat(64);

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

test("ephemeral environment lease -> pinned profile deploy -> execution -> cleanup through the worker", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "env-runner@example.com");
  const temp = await mkdtemp(join(tmpdir(), "spectra-env-runner-"));
  const stateDir = join(temp, "state");
  const fakeBin = join(temp, "fake-podman");
  const rehearsalDir = resolve("tests/helpers/rehearsal");
  await writeFile(
    fakeBin,
    `#!/bin/sh\nexport EVALS_FAKE_PODMAN_STATE="${stateDir}"\nexec node "${join(rehearsalDir, "fake-podman.mjs")}" "$@"\n`,
  );
  await chmod(fakeBin, 0o755);
  const capabilitiesPath = join(temp, "host-capabilities.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "local-test-runner",
      placement: "local",
      workspaceId,
      lifecycles: ["ephemeral"],
      adapters: ["nexus-agent-server"],
      capabilities: ["tool-calls"],
      available: true,
      resetModes: ["fresh"],
      approvedImages: [DIGEST, POSTGRES_DIGEST],
      approvedRuntimeRefs: [RUNTIME_REF],
      postgresImage: "postgres:16-alpine",
      postgresImageDigest: POSTGRES_DIGEST,
      maxConcurrency: 2,
    }],
  }));
  const bindingsPath = join(temp, "host-bindings.json");
  await writeFile(bindingsPath, JSON.stringify({ bindings: [] }));
  const previous = {
    capabilities: process.env.EVALS_HOST_CAPABILITIES_FILE,
    bindings: process.env.EVALS_HOST_BINDINGS_FILE,
    command: process.env.EVALS_CONTAINER_COMMAND,
  };
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  process.env.EVALS_CONTAINER_COMMAND = fakeBin;

  try {
    const env = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: {
        schemaVersion: "1.0",
        id: "env-ephemeral-test",
        name: "Ephemeral test runtime",
        lifecycle: "ephemeral",
        adapter: { id: "nexus-agent-server", capabilities: ["tool-calls"] },
        runtimeRef: RUNTIME_REF,
        runtimeDigest: DIGEST,
        reset: { mode: "fresh" },
        retention: { mode: "destroy-on-completion" },
        resourceLimits: { cpu: 1, memoryMb: 512, diskMb: 512, pids: 128, timeoutSeconds: 60, maxCostUsd: 1 },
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
        id: "rehearsal-profile",
        draft: {
          name: "Rehearsal Profile",
          runtimeKind: "nexus",
          instructions: "Dispatch the nearest qualified technician.",
          model: { model: "rehearsal/model" },
          targetId,
        },
      },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    const published = await app.inject({ method: "POST", url: `${base}/profiles/rehearsal-profile/publish`, headers, payload: {} });
    assert.equal(published.statusCode, 201, published.body);

    const suite = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Rehearsal dispatch",
        description: "Single dispatch case",
        cases: [{ id: "dispatch", title: "Dispatch", input: "Dispatch the nearest qualified technician.", expected: "Booked the nearest qualified technician.", grader: { type: "contains", value: "Booked", ignoreCase: true } }],
      },
    });
    assert.equal(suite.statusCode, 201, suite.body);
    const suiteId = suite.json().suite.id;

    const submitted = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId,
        targetId,
        environmentId: "env-ephemeral-test",
        environmentRevision: 1,
        profileId: "rehearsal-profile",
        profileRevision: 1,
        idempotencyKey: "ephemeral-run",
      },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const runId = submitted.json().run.id;

    const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 60_000 };
    let guard = 0;
    while (await runWorkerOnce({ store, policy, evidenceStore, workerId: "env-worker" })) {
      guard += 1;
      if (guard > 20) throw new Error("worker did not drain");
    }
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify({ error: detail.run.error, trials: detail.trials.map((t: any) => ({ status: t.status, error: t.error })) }));
    assert.equal(detail.trials.length, 1);
    assert.equal(detail.trials[0].status, "passed", detail.trials[0].error ?? "");
    assert.equal(detail.trials[0].actual, "Booked the nearest qualified technician.");
    assert.ok(detail.environment, "environment context exposed on run detail");
    assert.equal(detail.environment.environmentId, "env-ephemeral-test");
    assert.equal(detail.environment.environmentInfo.profileId, "rehearsal-profile");
    assert.equal(detail.environment.environmentInfo.profileRevision, 1);
    assert.equal(detail.environment.environmentInfo.cleanupStatus, "cleaned");
    assert.match(String(detail.environment.environmentInfo.runtimeDigest), /^sha256:/);
    assert.ok(detail.environment.environmentInfo.leaseId, "lease id recorded");
    assert.equal(detail.environment.environmentInfo.deployedAgentId !== undefined, true);

    const leases = (await app.inject({ method: "GET", url: `${base}/environment-leases`, headers })).json().leases as any[];
    assert.equal(leases.length, 1);
    assert.equal(leases[0].phase, "released");
    assert.equal(leases[0].cleanupStatus, "cleaned");
    const quarantines = (await app.inject({ method: "GET", url: `${base}/environment-quarantines`, headers })).json().quarantines as any[];
    assert.equal(quarantines.length, 0);
    const canonical = detail.trials[0].canonical?.trial?.execution;
    assert.ok(canonical, "canonical trial retained");
    assert.ok(canonical.toolCalls.length >= 0);
    assert.ok(canonical.environmentOutcome, "environment outcome captured");
  } finally {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("EVALS_HOST_CAPABILITIES_FILE", previous.capabilities);
    restore("EVALS_HOST_BINDINGS_FILE", previous.bindings);
    restore("EVALS_CONTAINER_COMMAND", previous.command);
  }
});
