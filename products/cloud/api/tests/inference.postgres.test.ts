import assert from "node:assert/strict";
import { test } from "node:test";
import { Pool } from "pg";
import type { CloudInferenceStatus, CloudWorkspace } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { runMigrations } from "../src/db/migrate.js";
import { schemaDirectory } from "../src/store/index.js";
import { PostgresCloudStore } from "../src/store/postgres.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { sessionHeaders, testConfig as baseTestConfig } from "./helpers.js";

const databaseUrl = process.env.CLOUD_TEST_DATABASE_URL ?? null;

const upstreamSecret = "sk-or-v1-postgres-secret-sentinel";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test(
  "managed inference accounting is durable and atomic across two Cloud API instances",
  { skip: !databaseUrl },
  async () => {
  if (!databaseUrl) return;
  const poolA = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
  const poolB = new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 });
  await runMigrations(poolA, schemaDirectory);
  await poolA.query(
    `TRUNCATE cloud_control.inference_requests, cloud_control.inference_daily_usage,
              cloud_control.inference_grants, cloud_control.inference_workspace_policies
     RESTART IDENTITY CASCADE`,
  );
  const storeA = new PostgresCloudStore(poolA);
  const storeB = new PostgresCloudStore(poolB);
  const config = baseTestConfig(
    {
      CLOUD_STORE: "postgres",
      CLOUD_DATABASE_URL: databaseUrl,
      CLOUD_PUBLIC_URL: "http://127.0.0.1:4160",
      CLOUD_OPENROUTER_API_KEY: upstreamSecret,
      CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS: "3",
      CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_REQUESTS: "3",
      CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS: "5",
      CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE: "100",
      CLOUD_INFERENCE_MAX_WORKSPACE_REQUESTS_PER_MINUTE: "100",
      CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE: "100",
      CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT: "2",
      CLOUD_INFERENCE_MAX_WORKSPACE_MAX_CONCURRENT: "2",
      CLOUD_INFERENCE_GLOBAL_MAX_CONCURRENT: "10",
      CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS: "100000",
      CLOUD_INFERENCE_MAX_WORKSPACE_DAILY_TOKENS: "100000",
      CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS: "100000",
    },
    "c".repeat(64),
  );

  let releaseGate: (() => void) | null = null;
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let upstreamCalls = 0;
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    assert.equal(url, "https://openrouter.ai/api/v1/chat/completions");
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), `Bearer ${upstreamSecret}`);
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    assert.equal(body.model, "openrouter/free");
    upstreamCalls += 1;
    await gate;
    return jsonResponse({
      id: `chatcmpl-pg-${upstreamCalls}`,
      model: "actual/postgres-free-model",
      choices: [{ index: 0, message: { role: "assistant", content: "pg-ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 11, completion_tokens: 7, total_tokens: 18 },
    });
  };

  const appA = await buildCloudApp({ config, store: storeA, fetchImpl });
  const appB = await buildCloudApp({ config, store: storeB, fetchImpl });
  try {
    const headers = sessionHeaders(`pg-${Date.now()}@example.com`);
    const session = await appA.inject({ method: "GET", url: "/api/v1/session", headers });
    assert.equal(session.statusCode, 200);
    const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
    const created = await appA.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/inference/grants`,
      headers,
      payload: { label: "Postgres cross-instance" },
    });
    assert.equal(created.statusCode, 201);
    const { grant, token } = created.json() as { grant: { id: string }; token: string };
    assert.match(token, /^ksi_/);

    const rawGrant = await poolA.query<{ token_hash: string; token_prefix: string }>(
      `SELECT token_hash, token_prefix FROM cloud_control.inference_grants WHERE id = $1`,
      [grant.id],
    );
    assert.equal(rawGrant.rows[0]?.token_hash.length, 64);
    assert.notEqual(rawGrant.rows[0]?.token_hash, token);
    assert.equal(rawGrant.rows[0]?.token_prefix, token.slice(0, 12));
    const rawDump = await poolA.query(
      `SELECT row_to_json(g)::text AS grant, (SELECT COALESCE(json_agg(row_to_json(a)), '[]'::json)::text FROM cloud_control.audit_events a WHERE a.target_id = $1::text) AS audit FROM cloud_control.inference_grants g WHERE g.id = $1::uuid`,
      [grant.id],
    );
    assert.doesNotMatch(JSON.stringify(rawDump.rows), new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.doesNotMatch(JSON.stringify(rawDump.rows), new RegExp(upstreamSecret));

    const body = { model: "openrouter/free", messages: [{ role: "user", content: "Postgres prompt sentinel" }] };
    const request = (app: typeof appA) =>
      app.inject({
        method: "POST",
        url: "/v1/inference/chat/completions",
        headers: { authorization: `Bearer ${token}` },
        payload: body,
      });

    // Two instances race for the same workspace concurrency cap of 2.
    const firstTwo = [request(appA), request(appB)];
    await new Promise((resolve) => setTimeout(resolve, 100));
    const concurrencyDenied = await request(appB);
    assert.equal(concurrencyDenied.statusCode, 429);
    assert.equal((concurrencyDenied.json() as { error: { code: string } }).error.code, "CONCURRENCY_LIMIT");
    releaseGate?.();
    const firstResponses = await Promise.all(firstTwo);
    assert.deepEqual(firstResponses.map((response) => response.statusCode), [200, 200]);
    assert.equal(upstreamCalls, 2);

    // The third request is admitted on the other instance, then daily quota applies.
    const third = await request(appB);
    assert.equal(third.statusCode, 200);
    const fourth = await request(appA);
    assert.equal(fourth.statusCode, 429);
    assert.equal((fourth.json() as { error: { code: string } }).error.code, "DAILY_REQUEST_QUOTA_EXCEEDED");

    // A fresh store/pool observes persisted allowance, actual model and redacted request rows.
    const storeC = new PostgresCloudStore(new Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 5_000 }));
    const appC = await buildCloudApp({ config, store: storeC, fetchImpl });
    try {
      const status = await appC.inject({
        method: "GET",
        url: `/api/v1/workspaces/${workspaceId}/inference`,
        headers,
      });
      assert.equal(status.statusCode, 200);
      const inference = (status.json() as { inference: CloudInferenceStatus }).inference;
      assert.equal(inference.allowance.requests.used, 3);
      assert.equal(inference.allowance.requests.remaining, 0);
      assert.equal(inference.allowance.tokens.used, 54);
      assert.equal(inference.allowance.concurrency.active, 0);
      assert.equal(inference.lastRequest?.actualModel, "actual/postgres-free-model");
      assert.equal(inference.lastRequest?.requestedModel, "openrouter/free");
      assert.equal(inference.grants[0]?.status, "active");
      assert.equal(status.body.includes(token), false);
      assert.equal(status.body.includes(upstreamSecret), false);
      assert.equal(status.body.includes("Postgres prompt sentinel"), false);

      const stored = await poolA.query(
        `SELECT status, actual_model, total_tokens FROM cloud_control.inference_requests WHERE workspace_id = $1`,
        [workspaceId],
      );
      assert.equal(stored.rows.length, 3);
      for (const row of stored.rows) {
        assert.equal(row.status, "completed");
        assert.equal(row.actual_model, "actual/postgres-free-model");
        assert.equal(Number(row.total_tokens), 18);
      }
      const daily = await poolA.query(
        `SELECT requests, total_tokens FROM cloud_control.inference_daily_usage WHERE scope = 'workspace' AND scope_id = $1`,
        [workspaceId],
      );
      assert.equal(Number(daily.rows[0]?.requests), 3);
      assert.equal(Number(daily.rows[0]?.total_tokens), 54);
    } finally {
      await storeC.close();
    }

    // Stale reservations are reclaimed atomically when another instance admits.
    const staleRequestId = "00000000-0000-4000-8000-000000000001";
    const stale = await storeB.admitInferenceRequest({
      requestId: staleRequestId,
      workspaceId,
      grantId: grant.id,
      accountId: null,
      requestedModel: "openrouter/free",
      stream: false,
      estimatedInputTokens: 10,
      maxOutputTokens: 10,
      reservedTokens: 20,
      now: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      workspaceLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
      globalLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
    });
    assert.equal(stale.admitted, true);
    const blocked = await storeA.admitInferenceRequest({
      requestId: "00000000-0000-4000-8000-000000000002",
      workspaceId,
      grantId: grant.id,
      accountId: null,
      requestedModel: "openrouter/free",
      stream: false,
      estimatedInputTokens: 10,
      maxOutputTokens: 10,
      reservedTokens: 20,
      now: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      workspaceLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
      globalLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
    });
    assert.equal(blocked.admitted, false);
    assert.equal(blocked.code, "CONCURRENCY_LIMIT");
    await poolA.query(
      `UPDATE cloud_control.inference_requests SET expires_at = now() - interval '1 minute' WHERE id = $1`,
      [staleRequestId],
    );
    const reclaimed = await storeA.admitInferenceRequest({
      requestId: "00000000-0000-4000-8000-000000000003",
      workspaceId,
      grantId: grant.id,
      accountId: null,
      requestedModel: "openrouter/free",
      stream: false,
      estimatedInputTokens: 10,
      maxOutputTokens: 10,
      reservedTokens: 20,
      now: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      workspaceLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
      globalLimits: { dailyRequestLimit: 100, dailyTokenLimit: 100_000, requestsPerMinute: 100, maxConcurrent: 1 },
    });
    assert.equal(reclaimed.admitted, true);
    const expired = await poolA.query<{ status: string; error_code: string | null }>(
      `SELECT status, error_code FROM cloud_control.inference_requests WHERE id = $1`,
      [staleRequestId],
    );
    assert.equal(expired.rows[0]?.status, "failed");
    assert.equal(expired.rows[0]?.error_code, "RESERVATION_EXPIRED");
  } finally {
    await appA.close();
    await appB.close();
    await storeA.close();
    await storeB.close();
  }
},
);

test(
  "Postgres store resolves the workspace owner billing contact",
  { skip: !databaseUrl },
  async () => {
    const pool = new Pool({ connectionString: databaseUrl!, connectionTimeoutMillis: 5_000 });
    try {
      await runMigrations(pool, schemaDirectory);
      const store = new PostgresCloudStore(pool);
      const suffix = `${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
      const owner = await store.ensureAccount({
        issuer: "https://auth.example.test",
        subject: `billing-owner-${suffix}@example.com`,
        email: `billing-owner-${suffix}@example.com`,
        displayName: "Billing Owner",
      });
      const workspace = await store.createWorkspace(owner.id, "Billing Contact Workspace", "owner");
      const member = await store.ensureAccount({
        issuer: "https://auth.example.test",
        subject: `billing-member-${suffix}@example.com`,
        email: `billing-member-${suffix}@example.com`,
        displayName: "Billing Member",
      });
      await store.addWorkspaceMember(workspace.id, member.id, "member");
      const contact = await store.getWorkspaceBillingContact(workspace.id);
      assert.deepEqual(contact, {
        workspaceId: workspace.id,
        workspaceName: "Billing Contact Workspace",
        ownerAccountId: owner.id,
        ownerIssuer: "https://auth.example.test",
        ownerSubject: `billing-owner-${suffix}@example.com`,
        billingEmail: `billing-owner-${suffix}@example.com`,
        billingName: "Billing Contact Workspace",
      });
      assert.equal(
        await store.getWorkspaceBillingContact("99999999-9999-4999-8999-999999999999"),
        null,
      );
    } finally {
      await pool.end();
    }
  },
);
