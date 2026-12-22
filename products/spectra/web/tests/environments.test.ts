import assert from "node:assert/strict";
import { test } from "node:test";
import {
  environmentDraftFromRecord,
  environmentPayloadFromDraft,
  normalizeEnvironmentLease,
  normalizeEnvironmentPreview,
  normalizeEnvironmentQuarantine,
  normalizeEnvironmentRecord,
  validateEnvironmentDraft,
} from "../src/lib/environments";

test("environment normalizers preserve lifecycle, adapter, revisions and raw metadata", () => {
  const record = normalizeEnvironmentRecord({
    id: "env-1",
    revision: 2,
    status: "published",
    workspaceId: "ws-1",
    contentHash: "hash",
    createdAt: "2026-12-22T00:00:00.000Z",
    updatedAt: "2026-12-22T01:00:00.000Z",
    definition: {
      id: "env-1",
      name: "Ephemeral runtime",
      workspaceId: "ws-1",
      lifecycle: "ephemeral",
      adapter: { id: "nexus-agent-server", capabilities: ["tool-calls"] },
      runtimeRef: "ghcr.io/kasitek/evals-runtime:agent",
      runtimeDigest: "sha256:" + "a".repeat(64),
      reset: { mode: "fresh" },
      retention: { mode: "destroy-on-completion" },
      resourceLimits: { cpu: 1, memoryMb: 512 },
      tags: ["nightly"],
    },
  }, "ws-fallback");
  assert.equal(record.id, "env-1");
  assert.equal(record.revision, 2);
  assert.equal(record.lifecycle, "ephemeral");
  assert.equal(record.adapterId, "nexus-agent-server");
  assert.deepEqual(record.definition.adapter.capabilities, ["tool-calls"]);
  assert.equal(record.definition.reset?.mode, "fresh");
  assert.deepEqual(record.definition.tags, ["nightly"]);

  const preview = normalizeEnvironmentPreview({
    preview: {
      ok: false,
      environment: { id: "env-1", name: "Ephemeral runtime", revision: 2, status: "published", workspaceId: "ws-1", definition: { lifecycle: "ephemeral", adapter: { id: "nexus-agent-server" } } },
      runner: { runnerId: "local-runner", placement: "local" },
      blockers: ["runner_not_found: none"],
      warnings: ["managed placement requires digest"],
      capabilities: [{ runnerId: "local-runner", available: true }],
      revisions: [{ revision: 2 }, { revision: 1 }],
      provisioning: true,
    },
  }, "env-1", "ws-1");
  assert.equal(preview.ok, false);
  assert.equal(preview.provisioning, false);
  assert.equal(preview.runner?.runnerId, "local-runner");
  assert.deepEqual(preview.revisions, [2, 1]);
  assert.match(preview.blockers[0]!, /runner_not_found/);
});

test("lease and quarantine normalizers expose cleanup and reset status safely", () => {
  const lease = normalizeEnvironmentLease({
    id: "lease-1",
    workspaceId: "ws-1",
    environmentId: "env-1",
    environmentRevision: 2,
    executionId: "exec-1",
    jobId: "job-1",
    arm: "candidate",
    attempt: 1,
    phase: "ready",
    provider: "local-container",
    scopeId: "scope-1",
    cleanupStatus: "pending",
    resetStatus: "fresh",
    endpoint: { baseUrl: "http://127.0.0.1:4310", hostPort: 4310 },
    resources: [{ kind: "container", resourceId: "container-1" }],
    acquiredAt: "2026-12-22T00:00:00.000Z",
    expiresAt: "2026-12-22T00:05:00.000Z",
  });
  assert.equal(lease.phase, "ready");
  assert.equal(lease.endpoint?.baseUrl, "http://127.0.0.1:4310");
  assert.equal(lease.resources.length, 1);

  const quarantine = normalizeEnvironmentQuarantine({
    id: "q-1",
    workspaceId: "ws-1",
    provider: "local-container",
    resourceId: "container-1",
    reason: "cleanup failed",
    status: "active",
    cleanupVerified: false,
    createdAt: "2026-12-22T00:00:00.000Z",
  });
  assert.equal(quarantine.status, "active");
  assert.equal(quarantine.cleanupVerified, false);
});

test("environment draft validation catches each lifecycle's required contract fields", () => {
  assert.match(
    validateEnvironmentDraft({ name: "C", lifecycle: "connected", adapterId: "nexus-agent-server" }).join(" "),
    /connection reference/,
  );
  assert.match(
    validateEnvironmentDraft({ name: "E", lifecycle: "ephemeral", adapterId: "nexus-agent-server" }).join(" "),
    /runtime reference.*runtime digest/,
  );
  assert.match(
    validateEnvironmentDraft({ name: "E", lifecycle: "ephemeral", adapterId: "nexus-agent-server", runtimeRef: "img", runtimeDigest: "not-a-digest" }).join(" "),
    /immutable sha256/,
  );
  assert.match(
    validateEnvironmentDraft({ name: "P", lifecycle: "persistent", adapterId: "nexus-agent-server", runtimeRef: "img", runtimeDigest: "sha256:" + "a".repeat(64) }).join(" "),
    /testOnly.*verified-reset/,
  );
  assert.deepEqual(
    validateEnvironmentDraft({
      name: "E",
      lifecycle: "ephemeral",
      adapterId: "nexus-agent-server",
      runtimeRef: "img",
      runtimeDigest: "sha256:" + "a".repeat(64),
      resetMode: "fresh",
    }),
    [],
  );
  assert.match(
    validateEnvironmentDraft({ id: "Bad ID", name: "E", lifecycle: "connected", adapterId: "nexus-agent-server", connectionRef: "conn-1" }).join(" "),
    /ID must start/,
  );
});

test("environment payload omits provisioning fields for connected environments and round-trips drafts", () => {
  const connected = environmentPayloadFromDraft({
    id: "ignored-id",
    name: "Connected Nexus",
    lifecycle: "connected",
    adapterId: "nexus-agent-server",
    connectionRef: "conn-1",
    runtimeRef: "should-drop",
    runtimeDigest: "should-drop",
    resetMode: "none",
    retentionMode: "destroy-on-completion",
  });
  assert.deepEqual(connected, {
    schemaVersion: "1.0",
    name: "Connected Nexus",
    lifecycle: "connected",
    adapter: { id: "nexus-agent-server" },
    connectionRef: "conn-1",
  });

  const ephemeral = environmentPayloadFromDraft({
    name: "Ephemeral",
    lifecycle: "ephemeral",
    adapterId: "nexus-agent-server",
    runtimeRef: "ghcr.io/kasitek/evals-runtime:agent",
    runtimeDigest: "sha256:" + "b".repeat(64),
    resetMode: "fresh",
    retentionMode: "destroy-after-ttl",
    retentionTtlSeconds: 300,
    cpu: 2,
    memoryMb: 1024,
    timeoutSeconds: 120,
    maxCostUsd: 3,
    tags: ["nightly"],
  });
  assert.equal(ephemeral.id, undefined);
  assert.deepEqual(ephemeral.retention, { mode: "destroy-after-ttl", ttlSeconds: 300 });
  assert.deepEqual(ephemeral.resourceLimits, { cpu: 2, memoryMb: 1024, timeoutSeconds: 120, maxCostUsd: 3 });
  assert.deepEqual(ephemeral.tags, ["nightly"]);

  const record = normalizeEnvironmentRecord({
    id: "env-roundtrip",
    revision: 1,
    status: "published",
    workspaceId: "ws-1",
    definition: {
      id: "env-roundtrip",
      name: "Round trip",
      workspaceId: "ws-1",
      lifecycle: "persistent",
      adapter: { id: "nexus-agent-server" },
      runtimeRef: "img",
      runtimeDigest: "sha256:" + "c".repeat(64),
      testOnly: true,
      reset: { mode: "verified-reset" },
      retention: { mode: "retain-on-failure" },
      resourceLimits: { timeoutSeconds: 600 },
    },
  });
  const draft = environmentDraftFromRecord(record);
  assert.equal(draft.lifecycle, "persistent");
  assert.equal(draft.testOnly, true);
  assert.equal(draft.resetMode, "verified-reset");
  assert.equal(draft.retentionMode, "retain-on-failure");
  assert.equal(draft.timeoutSeconds, 600);
});
