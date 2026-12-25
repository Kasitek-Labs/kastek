import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import {
  assertAgencyWorkspaceLimit,
  forwardAgencyUsageRow,
} from "../src/capabilities/billing.js";

const row = {
  id: "outbox-1",
  tenant_id: "workspace-1",
  meter_key: "agency_agent_commands",
  quantity: "1",
  source_type: "agency_agent_command",
  source_id: "request-1",
  idempotency_key: "agency:command:request-1",
  attempts: 0,
};

test("agency usage outbox marks a successful delivery once", async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  };
  const calls: unknown[] = [];
  const client = {
    usage: async (input: unknown) => {
      calls.push(input);
      return { accepted: true };
    },
  };
  const delivered = await forwardAgencyUsageRow(
    pool as never,
    client as never,
    row,
  );
  assert.equal(delivered, true);
  assert.deepEqual(calls, [
    {
      tenantId: "workspace-1",
      meterKey: "agency_agent_commands",
      quantity: "1",
      sourceType: "agency_agent_command",
      sourceId: "request-1",
      idempotencyKey: "agency:command:request-1",
    },
  ]);
  assert.match(queries[0]!.sql, /delivered_at=now\(\)/);
});

test("agency usage outbox schedules a retry after a failure", async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    },
  };
  const client = {
    usage: async () => {
      throw new Error("billing unavailable");
    },
  };
  const delivered = await forwardAgencyUsageRow(
    pool as never,
    client as never,
    row,
  );
  assert.equal(delivered, false);
  assert.match(queries[0]!.sql, /next_attempt_at=now\(\)\+/);
  assert.equal(queries[0]!.params[0], "outbox-1");
  assert.ok(Number(queries[0]!.params[1]) >= 5);
  assert.equal(queries[0]!.params[2], "billing unavailable");
});

test("assertAgencyWorkspaceLimit allows under cap and soft-locks at or above cap", async () => {
  const billingSecret = "agency-test-billing-secret-000000000000";
  const snapshotSecret = "agency-test-snapshot-secret-00000000000";
  const server = createServer((req, res) => {
    req.resume();
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    res.setHeader("content-type", "application/json");
    if (url.pathname === "/internal/accounts/ensure") {
      res.end(JSON.stringify({ accountId: "acct_1", product: "agency", tenantId: "ws_1", revision: "1" }));
      return;
    }
    if (url.pathname === "/internal/entitlements") {
      const issuedAt = new Date();
      const snapshot = {
        version: 1,
        accountId: "acct_1",
        product: "agency",
        tenantId: "ws_1",
        revision: "1",
        access: "active",
        plan: { key: "kasitek-starter", name: "Starter", version: 1 },
        subscription: null,
        features: { "agency.feature.client_portal": true },
        limits: { "limit.agency_workspaces": 2 },
        meters: {},
        credits: { balance: "1000000", reserved: "0", available: "1000000", currency: "USD" },
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
      };
      res.end(JSON.stringify({ snapshot, token: billingSnapshotToken(snapshot as never, snapshotSecret) }));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  const context = {
    config: {
      billing_enforcement: true,
      billing_service_url: baseUrl,
      billing_service_secret: billingSecret,
      billing_snapshot_secret: snapshotSecret,
    },
  };
  const partner = {
    id: "prt_1",
    issuer: "https://id.test",
    subject: "sub_1",
    email: "owner@agency.test",
    display_name: "Agency Owner",
  };
  try {
    await assertAgencyWorkspaceLimit(context as never, partner, 1, "ws_1");
    await assert.rejects(
      assertAgencyWorkspaceLimit(context as never, partner, 2, "ws_1"),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error as { status: number }).status === 403 &&
        /2 client workspaces/.test(String((error as { message?: string }).message)),
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
