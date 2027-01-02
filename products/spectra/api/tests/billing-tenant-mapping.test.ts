import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Client, Pool } from "pg";
import { chargeManagedGraderWithWallet, chargeTrialWithWallet } from "../src/billing.js";
import { runWorkerOnce } from "../src/worker.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { PostgresSpectraStore } from "../src/store/postgres.js";
import { as, createTestApp, session } from "./helpers.js";

function captureBilling() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const client = {
    reserveCredits: async (input: Record<string, unknown>) => {
      calls.push({ method: "reserveCredits", args: [input] });
      return {
        reserved: true,
        replayed: false,
        reservationId: "res_1",
        status: "reserved",
        reservedMicroUsd: String(input.amountMicroUsd),
        availableMicroUsd: "1000000",
        requiredMicroUsd: String(input.amountMicroUsd),
        rejectionReason: null,
      };
    },
    settleCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "settleCreditReservation", args: [id, input] });
      return {
        settled: true,
        replayed: false,
        reservationId: id,
        status: "settled",
        chargedMicroUsd: String(input.actualMicroUsd),
        shortfallMicroUsd: "0",
        balance: "999000",
        ledgerId: "crl_1",
      };
    },
    releaseCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "releaseCreditReservation", args: [id, input] });
      return { released: true, replayed: false, reservationId: id, status: "released" };
    },
  };
  return { calls, client };
}

test("managed operation keeps canonical tenant and local workspace attribution separate", async () => {
  const store = new MemorySpectraStore();
  const account = await store.ensureAccount({
    issuer: "test",
    subject: "tenant-mapping@example.com",
    email: "tenant-mapping@example.com",
    displayName: "Tenant Mapping",
  });
  const workspace = await store.ensurePersonalWorkspace(account.id);
  const suite = await store.createSuite({
    workspaceId: workspace.id,
    name: "Tenant mapping suite",
    cases: [{ id: "c1", title: "C1", input: "hi", expected: "hi", grader: { type: "equals" } }],
    createdBy: account.id,
  });
  const target = await store.createTarget({
    workspaceId: workspace.id,
    name: "HTTP target",
    kind: "http-json",
    config: { url: "https://agent.example.test/respond" },
    createdBy: account.id,
  });
  const { run } = await store.createRun({
    workspaceId: workspace.id,
    suiteId: suite.id,
    targetId: target.id,
    idempotencyKey: null,
    createdBy: account.id,
    createdByEmail: account.email,
    createdByName: account.displayName,
  });
  const trial = await store.claimNextTrial("worker-tenant", 30_000);
  assert.ok(trial);
  const billing = captureBilling();
  const { billedMicroUsd } = await chargeManagedGraderWithWallet({
    store,
    billing: billing.client as never,
    markupBps: 1500,
    tenantId: "core-org-1",
    workspaceId: workspace.id,
    runId: run.id,
    trialId: trial!.id,
    maxBaseCostUsd: 0.002,
    bounds: { model: "judge", maxOutputTokens: 128, maxSteps: 1 },
    execute: async () => ({ result: { score: 1 }, actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
  });
  assert.equal(billedMicroUsd, 1150n);
  assert.deepEqual(
    billing.calls.map((call) => call.method),
    ["reserveCredits", "settleCreditReservation"],
  );
  const reserve = billing.calls[0]!.args[0] as Record<string, unknown>;
  assert.equal(reserve.tenantId, "core-org-1");
  assert.equal(reserve.workspaceId, workspace.id);
  const settle = billing.calls[1]!.args[1] as Record<string, unknown>;
  assert.equal(settle.tenantId, "core-org-1");
  assert.equal(settle.workspaceId, workspace.id);
});

test("worker bills a Core-mapped Spectra workspace through its Core organization tenant", async () => {
  const fakeFetch = (async () =>
    new Response(JSON.stringify({ output: "Hello! How can I help?" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as unknown as typeof fetch;
  const lookupImpl = async () => [{ address: "203.0.113.10", family: 4 as const }];
  const { app, store, evidenceStore } = await createTestApp({}, { fetchImpl: fakeFetch, lookupImpl });
  try {
    const email = "spectra-org-billing@example.com";
    const { body } = await session(app, email);
    const accountId = body.account.id as string;
    const orgId = "core-org-spectra-billing";
    await store.syncCoreMemberships(accountId, [
      { orgId, name: "Core Billing Org", role: "owner" },
    ]);
    const workspaces = await store.listWorkspaces(accountId);
    const team = workspaces.find((workspace) => workspace.kind === "team");
    assert.ok(team);
    assert.equal(await store.getBillingTenantId(team!.id), orgId);
    const personal = workspaces.find((workspace) => workspace.kind === "personal");
    assert.ok(personal);
    assert.equal(await store.getBillingTenantId(personal!.id), personal!.id);

    const headers = as(email);
    const base = `/api/workspaces/${team!.id}`;
    const suiteRes = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Billing mapping suite",
        cases: [
          {
            id: "hello",
            title: "Hello",
            input: "Say hello to a customer.",
            expected: "Hello! How can I help?",
            grader: { type: "equals" },
          },
        ],
      },
    });
    assert.equal(suiteRes.statusCode, 201, suiteRes.body);
    const targetRes = await app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "HTTP target",
        kind: "http-json",
        config: {
          url: "https://agent.example.test/respond",
          method: "POST",
          requestTemplate: '{"input":"{{input}}"}',
          outputPath: "output",
        },
      },
    });
    assert.equal(targetRes.statusCode, 201, targetRes.body);
    const runRes = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId: suiteRes.json().suite.id,
        targetId: targetRes.json().target.id,
      },
    });
    assert.equal(runRes.statusCode, 201, runRes.body);

    const billing = captureBilling();
    while (
      await runWorkerOnce({
        store,
        policy: { allowHttpTargets: true, allowPrivateTargets: false, timeoutMs: 5000 },
        evidenceStore,
        fetchImpl: fakeFetch,
        lookupImpl,
        billing: billing.client as never,
        markupBps: 1500,
      })
    ) {
      // drain
    }
    // External HTTP target work is analytics-only: no Spectra wallet debit
    // even though the target reports a cost.
    assert.equal(billing.calls.length, 0, JSON.stringify(billing.calls));
    const detail = (await app.inject({
      method: "GET",
      url: `${base}/runs/${runRes.json().run.id}`,
      headers,
    })).json();
    assert.equal(detail.run.costUsd, 0.001);
    assert.equal(detail.run.billedMicroUsd, "0");
    assert.ok(detail.trials.every((trial: any) => trial.billing?.some((entry: any) => entry.chargeOwner === "none")));

    // A genuine Spectra-managed operation resolves the canonical Core
    // organization tenant while retaining the local workspace attribution.
    const managedRunRes = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId: suiteRes.json().suite.id,
        targetId: targetRes.json().target.id,
        idempotencyKey: "managed-tenant-run",
      },
    });
    assert.equal(managedRunRes.statusCode, 201, managedRunRes.body);
    const managedTrial = await store.claimNextTrial("worker-managed-tenant", 30_000);
    assert.ok(managedTrial);
    const managed = await chargeManagedGraderWithWallet({
      store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: await store.getBillingTenantId(team!.id),
      workspaceId: team!.id,
      runId: managedRunRes.json().run.id,
      trialId: managedTrial!.id,
      maxBaseCostUsd: 0.002,
      bounds: { model: "judge", maxOutputTokens: 128, maxSteps: 1 },
      execute: async () => ({ result: { score: 1 }, actualBaseCostUsd: 0.001, costSource: "provider_reported" }),
    });
    assert.equal(managed.billedMicroUsd, 1150n);
    const reserve = billing.calls.find((call) => call.method === "reserveCredits");
    assert.ok(reserve, JSON.stringify(billing.calls));
    const input = reserve!.args[0] as Record<string, unknown>;
    assert.equal(input.tenantId, orgId);
    assert.equal(input.workspaceId, team!.id);
    const followUp = billing.calls.find((call) => call.method !== "reserveCredits");
    assert.ok(followUp, JSON.stringify(billing.calls));
    const followUpInput = followUp!.args[1] as Record<string, unknown>;
    assert.equal(followUpInput.tenantId, orgId);
    assert.equal(followUpInput.workspaceId, team!.id);
  } finally {
    await app.close();
  }
});

test("memory store maps only Core organizations to canonical billing tenants", async () => {
  const store = new MemorySpectraStore();
  const account = await store.ensureAccount({
    issuer: "test",
    subject: "mapping@example.com",
    email: "mapping@example.com",
    displayName: "Mapping",
  });
  const personal = await store.ensurePersonalWorkspace(account.id);
  assert.equal(await store.getBillingTenantId(personal.id), personal.id);
  await store.syncCoreMemberships(account.id, [
    { orgId: "core_org_memory", name: "Memory Org", role: "owner" },
  ]);
  const team = (await store.listWorkspaces(account.id)).find((workspace) => workspace.kind === "team");
  assert.ok(team);
  assert.equal(await store.getBillingTenantId(team!.id), "core_org_memory");
});

const baseDatabaseUrl = process.env.SPECTRA_TEST_DATABASE_URL;
const skip = baseDatabaseUrl
  ? false
  : "Set SPECTRA_TEST_DATABASE_URL to a disposable PostgreSQL database";

function databaseUrlFor(base: string, name: string): string {
  const [withoutQuery, ...queryParts] = base.split("?");
  const replaced = withoutQuery!.replace(/\/[^/]*$/, `/${name}`);
  return queryParts.length > 0 ? `${replaced}?${queryParts.join("?")}` : replaced;
}

test("PostgreSQL Spectra store resolves the Core billing tenant while keeping the local workspace id", { skip }, async () => {
  const admin = new Client({ connectionString: baseDatabaseUrl });
  await admin.connect();
  const databaseName = `spectra_payer_${randomBytes(5).toString("hex")}`;
  let created = false;
  let pool: Pool | null = null;
  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    created = true;
    pool = new Pool({ connectionString: databaseUrlFor(baseDatabaseUrl!, databaseName), max: 4 });
    pool.on("error", () => undefined);
    await runMigrations(pool, schemaDirectory);
    const store = new PostgresSpectraStore(pool);
    const account = await store.ensureAccount({
      issuer: "https://issuer.spectra.test",
      subject: "pg-mapping@example.com",
      email: "pg-mapping@example.com",
      displayName: "PG Mapping",
    });
    const personal = await store.ensurePersonalWorkspace(account.id);
    assert.equal(await store.getBillingTenantId(personal.id), personal.id);
    await store.syncCoreMemberships(account.id, [
      { orgId: "core_org_pg_mapping", name: "PG Core Org", role: "owner" },
    ]);
    const team = (await store.listWorkspaces(account.id)).find((workspace) => workspace.kind === "team");
    assert.ok(team);
    assert.equal(await store.getBillingTenantId(team!.id), "core_org_pg_mapping");
    const mapping = await pool.query<{ org_id: string; workspace_id: string }>(
      `SELECT org_id, workspace_id::text FROM spectra.core_organisations WHERE workspace_id=$1`,
      [team!.id],
    );
    assert.equal(mapping.rows[0]!.org_id, "core_org_pg_mapping");
    assert.equal(mapping.rows[0]!.workspace_id, team!.id);
  } finally {
    await pool?.end().catch(() => undefined);
    if (created) {
      assert.match(databaseName, /^spectra_payer_[a-f0-9]{10}$/);
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}" WITH (FORCE)`).catch(() => undefined);
    }
    await admin.end().catch(() => undefined);
  }
});
