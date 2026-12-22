import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { as, createTestApp, session } from "./helpers.js";

const RUNTIME_REF = "ghcr.io/kasitek/evals-runtime:agent";
const RUNTIME_DIGEST = "sha256:" + "1".repeat(64);

function ephemeralDefinition(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: "1.0",
    id: "env-ephemeral",
    name: "Ephemeral Nexus",
    lifecycle: "ephemeral",
    adapter: { id: "nexus-agent-server", capabilities: ["tool-calls"] },
    runtimeRef: RUNTIME_REF,
    runtimeDigest: RUNTIME_DIGEST,
    reset: { mode: "fresh" },
    retention: { mode: "destroy-on-completion" },
    resourceLimits: { cpu: 1, memoryMb: 512, diskMb: 1024, pids: 128, timeoutSeconds: 300, maxCostUsd: 5 },
    policy: { network: "approved-only", allowedDestinations: ["api.example.test"], isolation: "container" },
    ...overrides,
  };
}

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

test("evaluation environments: CRUD revisions, archive, secret rejection and validation", async () => {
  const { app, store } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "env-owner@example.com");

  const created = await app.inject({
    method: "POST",
    url: `${base}/environments`,
    headers,
    payload: ephemeralDefinition(),
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().environment.revision, 1);
  assert.equal(created.json().environment.status, "published");
  assert.equal(created.json().createdRevision, true);

  const list = await app.inject({ method: "GET", url: `${base}/environments`, headers });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().environments.length, 1);
  assert.equal(list.json().environments[0].id, "env-ephemeral");

  const detail = await app.inject({ method: "GET", url: `${base}/environments/env-ephemeral`, headers });
  assert.equal(detail.statusCode, 200);
  assert.equal(detail.json().environment.id, "env-ephemeral");
  assert.equal(detail.json().revisions.length, 1);

  // Identical content is an idempotent no-op.
  const same = await app.inject({ method: "PUT", url: `${base}/environments/env-ephemeral`, headers, payload: ephemeralDefinition() });
  assert.equal(same.statusCode, 200, same.body);
  assert.equal(same.json().createdRevision, false);
  assert.equal(same.json().environment.revision, 1);

  // Changed content creates a new immutable revision and respects optimistic concurrency.
  const updated = await app.inject({
    method: "PUT",
    url: `${base}/environments/env-ephemeral`,
    headers,
    payload: { ...ephemeralDefinition({ name: "Ephemeral Nexus r2", resourceLimits: { cpu: 2, memoryMb: 1024 } }), expectedRevision: 1 },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().createdRevision, true);
  assert.equal(updated.json().environment.revision, 2);
  assert.equal(updated.json().environment.definition.name, "Ephemeral Nexus r2");

  const conflictAttempt = await app.inject({
    method: "PUT",
    url: `${base}/environments/env-ephemeral`,
    headers,
    payload: { ...ephemeralDefinition({ name: "Stale edit" }), expectedRevision: 1 },
  });
  assert.equal(conflictAttempt.statusCode, 409);
  assert.equal(conflictAttempt.json().error.code, "ENVIRONMENT_REVISION_CONFLICT");

  const revisions = await app.inject({ method: "GET", url: `${base}/environments/env-ephemeral/revisions`, headers });
  assert.equal(revisions.statusCode, 200);
  assert.deepEqual(revisions.json().revisions.map((entry: any) => entry.revision), [2, 1]);
  assert.equal(revisions.json().revisions[1].definition.name, "Ephemeral Nexus");

  // Inline credentials, executable fields and unknown fields fail closed.
  for (const payload of [
    ephemeralDefinition({ apiKey: "sk-secret" }),
    ephemeralDefinition({ policy: { network: "approved-only", isolation: "container", tools: [{ name: "shell", mode: "real", connectionRef: "conn-1" }], command: "sh -c id" } }),
    ephemeralDefinition({ unknownField: true }),
    ephemeralDefinition({ runtimeRef: "https://user:pass@example.test/runtime" }),
  ]) {
    const rejected = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: { ...payload, id: `rejected-${Math.random().toString(16).slice(2)}` },
    });
    assert.equal(rejected.statusCode, 400, JSON.stringify(payload));
    assert.match(rejected.json().error.message, /must not|unknown|inline|invalid/i);
  }

  // Persistent lifecycle requires testOnly + verified-reset; connected requires connectionRef.
  const badPersistent = await app.inject({
    method: "POST",
    url: `${base}/environments`,
    headers,
    payload: { id: "bad-persistent", name: "Bad persistent", lifecycle: "persistent", adapter: { id: "nexus-agent-server" }, runtimeRef: RUNTIME_REF, runtimeDigest: RUNTIME_DIGEST },
  });
  assert.equal(badPersistent.statusCode, 400);
  const badConnected = await app.inject({
    method: "POST",
    url: `${base}/environments`,
    headers,
    payload: { id: "bad-connected", name: "Bad connected", lifecycle: "connected", adapter: { id: "nexus-agent-server" } },
  });
  assert.equal(badConnected.statusCode, 400);

  const race = await app.inject({
    method: "POST",
    url: `${base}/environments`,
    headers,
    payload: ephemeralDefinition(),
  });
  assert.equal(race.statusCode, 409);

  const archived = await app.inject({ method: "POST", url: `${base}/environments/env-ephemeral/archive`, headers, payload: { reason: "done" } });
  assert.equal(archived.statusCode, 200);
  assert.equal(archived.json().environment.status, "archived");
  const editArchived = await app.inject({ method: "PUT", url: `${base}/environments/env-ephemeral`, headers, payload: ephemeralDefinition({ name: "revive" }) });
  assert.equal(editArchived.statusCode, 409);
  const defaultList = await app.inject({ method: "GET", url: `${base}/environments`, headers });
  assert.equal(defaultList.json().environments.length, 0);
  const withArchived = await app.inject({ method: "GET", url: `${base}/environments?includeArchived=1`, headers });
  assert.equal(withArchived.json().environments.length, 1);
  assert.equal((await store.getWorkflow(workspaceId, "environments", "env-ephemeral"))?.data.status, "archived");
});

test("evaluation environments: offline preview uses host capabilities without provisioning and RBAC enforces editor", async () => {
  const { app, store } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "env-owner2@example.com");
  const dir = await mkdtemp(join(tmpdir(), "spectra-env-host-"));
  const capabilitiesPath = join(dir, "host-capabilities.json");
  const bindingsPath = join(dir, "host-bindings.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "local-test-runner",
      placement: "local",
      workspaceId,
      lifecycles: ["ephemeral", "connected"],
      adapters: ["nexus-agent-server"],
      available: true,
      approvedImages: [RUNTIME_DIGEST],
      approvedRuntimeRefs: [RUNTIME_REF],
    }],
  }));
  await writeFile(bindingsPath, JSON.stringify({ bindings: [] }));
  const previousCapabilities = process.env.EVALS_HOST_CAPABILITIES_FILE;
  const previousBindings = process.env.EVALS_HOST_BINDINGS_FILE;
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  try {
    const created = await app.inject({ method: "POST", url: `${base}/environments`, headers, payload: ephemeralDefinition({ id: "env-preview" }) });
    assert.equal(created.statusCode, 201, created.body);

    const preview = await app.inject({ method: "POST", url: `${base}/environments/env-preview/preview`, headers, payload: {} });
    assert.equal(preview.statusCode, 200, preview.body);
    assert.equal(preview.json().preview.provisioning, false);
    assert.equal(preview.json().preview.ok, true);
    assert.equal(preview.json().preview.runner.runnerId, "local-test-runner");
    assert.equal(preview.json().preview.blockers.length, 0);

    // Zero provisioning: no lease/quarantine records were created by preview.
    assert.equal((await store.listWorkflow(workspaceId, "environment_leases")).length, 0);
    assert.equal((await store.listWorkflow(workspaceId, "environment_quarantines")).length, 0);

    // Unsupported capability blocks preview.
    await writeFile(capabilitiesPath, JSON.stringify({ capabilities: [{ runnerId: "wrong-runner", placement: "local", workspaceId, lifecycles: ["ephemeral"], adapters: ["http-json"], available: true }] }));
    const blocked = await app.inject({ method: "GET", url: `${base}/environments/env-preview/preview`, headers });
    assert.equal(blocked.statusCode, 200);
    assert.equal(blocked.json().preview.ok, false);
    assert.match(blocked.json().preview.blockers.join(" "), /runner_not_found/);

    // Leases and quarantines are visible when present, scoped to the workspace.
    await store.putWorkflow(workspaceId, "environment_leases", "lease-1", {
      schemaVersion: "1.0",
      id: "lease-1",
      workspaceId,
      environmentId: "env-preview",
      environmentRevision: 1,
      executionId: "exec-1",
      jobId: "job-1",
      arm: "candidate",
      attempt: 1,
      leaseEpoch: 1,
      owner: "worker",
      scopeId: "scope",
      provider: "local-container",
      phase: "ready",
      acquiredAt: new Date().toISOString(),
      heartbeatAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      resources: [],
      cleanupStatus: "pending",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await store.putWorkflow(workspaceId, "environment_quarantines", "q-1", {
      id: "q-1",
      workspaceId,
      provider: "local-container",
      resourceId: "container-1",
      reason: "cleanup failed",
      status: "active",
      cleanupVerified: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    const leases = await app.inject({ method: "GET", url: `${base}/environment-leases?environmentId=env-preview`, headers });
    assert.equal(leases.statusCode, 200);
    assert.equal(leases.json().leases.length, 1);
    assert.equal(leases.json().leases[0].phase, "ready");
    const lease = await app.inject({ method: "GET", url: `${base}/environment-leases/lease-1`, headers });
    assert.equal(lease.statusCode, 200);
    const quarantines = await app.inject({ method: "GET", url: `${base}/environment-quarantines?status=active`, headers });
    assert.equal(quarantines.statusCode, 200);
    assert.equal(quarantines.json().quarantines.length, 1);

    // Viewers can read but cannot mutate.
    const invited = await app.inject({ method: "POST", url: `${base}/invitations`, headers, payload: { email: "env-viewer@example.com", role: "viewer" } });
    assert.equal(invited.statusCode, 201);
    const guest = await session(app, "env-viewer@example.com");
    const accepted = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("env-viewer@example.com"), payload: { token: invited.json().token } });
    assert.equal(accepted.statusCode, 200);
    const viewerHeaders = as("env-viewer@example.com");
    const viewerList = await app.inject({ method: "GET", url: `${base}/environments`, headers: viewerHeaders });
    assert.equal(viewerList.statusCode, 200);
    const viewerCreate = await app.inject({ method: "POST", url: `${base}/environments`, headers: viewerHeaders, payload: ephemeralDefinition({ id: "env-viewer" }) });
    assert.equal(viewerCreate.statusCode, 403);
    void guest;
  } finally {
    if (previousCapabilities === undefined) delete process.env.EVALS_HOST_CAPABILITIES_FILE;
    else process.env.EVALS_HOST_CAPABILITIES_FILE = previousCapabilities;
    if (previousBindings === undefined) delete process.env.EVALS_HOST_BINDINGS_FILE;
    else process.env.EVALS_HOST_BINDINGS_FILE = previousBindings;
  }
});
