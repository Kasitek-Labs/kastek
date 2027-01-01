import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { billingSnapshotToken } from "@kasitek-labs/server-support/billing-authority";
import {
  agencyPartnerPayerOrganizationId,
  assertAgencyWorkspaceLimit,
  assertAgencyBillingAccess,
  ensureAgencyBillingAccount,
  resolveAgencyWorkspacePartner,
} from "../src/capabilities/billing.js";
import { extractAccessContext } from "../src/middleware.js";

const BILLING_SECRET = "agency-payer-billing-secret-000000000000000";
const SNAPSHOT_SECRET = "agency-payer-snapshot-secret-00000000000000";

function partnerRow(workspaceId: string, id = "prt_1") {
  return {
    id,
    issuer: "https://id.agency.test",
    subject: `sub_${id}`,
    email: `${id}@agency.test`,
    display_name: `Partner ${id}`,
    workspace_id: workspaceId,
  };
}

function mockPool(options: {
  partners?: Record<string, Array<ReturnType<typeof partnerRow>>>;
  fallbackOwner?: Record<string, { display_name: string; email: string | null; issuer: string | null; subject: string | null }>;
}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    pool: {
      query: async (sql: string, params: unknown[] = []) => {
        queries.push({ sql, params });
        if (sql.includes("FROM agency_partner_memberships m")) {
          const rows = options.partners?.[String(params[0])] ?? [];
          return { rows, rowCount: rows.length };
        }
        if (sql.includes("FROM workspaces w")) {
          const row = options.fallbackOwner?.[String(params[0])];
          return { rows: row ? [row] : [], rowCount: row ? 1 : 0 };
        }
        throw new Error(`Unexpected query: ${sql}`);
      },
    },
  };
}

async function billingServer(options: { limit?: number; access?: string; commandsUsed?: number } = {}) {
  const ensureCalls: Array<Record<string, unknown>> = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    response.setHeader("content-type", "application/json");
    if (request.method === "POST" && url.pathname === "/internal/accounts/ensure") {
      const body = JSON.parse(raw || "{}") as Record<string, unknown>;
      ensureCalls.push(body);
      response.end(
        JSON.stringify({
          accountId: "acct_partner",
          product: "agency",
          tenantId: body.tenantId,
          revision: "1",
        }),
      );
      return;
    }
    if (request.method === "GET" && url.pathname === "/internal/entitlements") {
      const tenantId = url.searchParams.get("tenantId") ?? "";
      const issuedAt = new Date();
      const snapshot = {
        version: 1,
        accountId: "acct_partner",
        product: "agency",
        tenantId,
        revision: "1",
        access: options.access ?? "active",
        plan: { key: "kasitek-starter", name: "Starter", version: 1 },
        subscription: null,
        features: { "agency.feature.client_portal": true, "agency.feature.agents": true },
        limits: { "limit.agency_workspaces": options.limit ?? 2 },
        meters: { agency_agent_commands: { used: String(options.commandsUsed ?? 0), limit: "2" } },
        credits: { balance: "1000000", reserved: "0", available: "1000000", currency: "USD" },
        issuedAt: issuedAt.toISOString(),
        expiresAt: new Date(issuedAt.getTime() + 60_000).toISOString(),
      };
      response.end(
        JSON.stringify({
          snapshot,
          token: billingSnapshotToken(snapshot as never, SNAPSHOT_SECRET),
        }),
      );
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    ensureCalls,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function contextFor(url: string, pool: unknown) {
  return {
    pool,
    config: {
      billing_enforcement: true,
      billing_service_url: url,
      billing_service_secret: BILLING_SECRET,
      billing_snapshot_secret: SNAPSHOT_SECRET,
      session_cookie_name: "kasitenant.session",
      client_session_cookie_name: "kasitenant.client.session",
      partner_session_cookie_name: "kasitek.agency.partner",
    },
  };
}

test("Agency partner payer is resolved from workspace membership for every client workspace", async () => {
  const billing = await billingServer();
  const partner = partnerRow("ws_client_1");
  const mock = mockPool({
    partners: {
      ws_client_1: [partner],
      ws_client_2: [partner],
    },
    fallbackOwner: {
      ws_client_1: {
        display_name: "Staff Owner Name",
        email: "staff-owner@agency.test",
        issuer: "https://id.agency.test",
        subject: "staff-owner-subject",
      },
    },
  });
  try {
    const context = contextFor(billing.url, mock.pool) as never;
    await ensureAgencyBillingAccount(context, "ws_client_1");
    await ensureAgencyBillingAccount(context, "ws_client_2");
    assert.equal(billing.ensureCalls.length, 2);
    for (const [index, workspaceId] of ["ws_client_1", "ws_client_2"].entries()) {
      const call = billing.ensureCalls[index]!;
      assert.equal(call.tenantId, workspaceId);
      assert.equal(call.payerOrganizationId, agencyPartnerPayerOrganizationId("prt_1"));
      assert.equal(call.billingEmail, "prt_1@agency.test");
      assert.equal(call.ownerIssuer, partner.issuer);
      assert.equal(call.ownerSubject, partner.subject);
    }
    assert.equal(
      billing.ensureCalls[0]!.payerOrganizationId,
      billing.ensureCalls[1]!.payerOrganizationId,
    );
    assert.ok(!billing.ensureCalls.some((call) => call.billingEmail === "staff-owner@agency.test"));
  } finally {
    await billing.close();
  }
});

test("Agency partner limit check uses the same payer organization and reports ambiguous partner mapping", async () => {
  const billing = await billingServer({ limit: 2 });
  const mock = mockPool({
    partners: {
      ws_two_partners: [partnerRow("ws_two_partners", "prt_1"), partnerRow("ws_two_partners", "prt_2")],
    },
  });
  try {
    const context = contextFor(billing.url, mock.pool) as never;
    const partner = {
      id: "prt_1",
      issuer: "https://id.agency.test",
      subject: "sub_prt_1",
      email: "prt_1@agency.test",
      display_name: "Partner 1",
    };
    await assertAgencyWorkspaceLimit(context, partner, 1, "ws_existing");
    assert.equal(billing.ensureCalls[0]!.payerOrganizationId, agencyPartnerPayerOrganizationId("prt_1"));
    assert.equal(billing.ensureCalls[0]!.tenantId, "ws_existing");
    await assert.rejects(
      assertAgencyWorkspaceLimit(context, partner, 2, "ws_existing"),
      (error: unknown) =>
        typeof error === "object" &&
        error !== null &&
        "status" in error &&
        (error as { status: number }).status === 403,
    );
    await assert.rejects(
      resolveAgencyWorkspacePartner(mock.pool as never, "ws_two_partners"),
      /multiple Agency partners/i,
    );
    await assert.rejects(
      ensureAgencyBillingAccount(context, "ws_two_partners"),
      /multiple Agency partners/i,
    );
  } finally {
    await billing.close();
  }
});

test("Agency client portal session cannot resolve tenant billing access", async () => {
  let queried = false;
  const context = {
    config: {
      session_cookie_name: "kasitenant.session",
      client_session_cookie_name: "kasitenant.client.session",
      partner_session_cookie_name: "kasitek.agency.partner",
    },
    pool: {
      query: async () => {
        queried = true;
        throw new Error("portal session must not query tenant billing data");
      },
    },
  };
  await assert.rejects(
    extractAccessContext(
      {
        cookies: { "kasitenant.client.session": "client-session-token" },
        headers: {},
      } as never,
      context as never,
    ),
    /unauthorized/i,
  );
  assert.equal(queried, false);
});


test("Agency retains paid grace access while enforcing command limits and expiry", async () => {
  for (const scenario of [
    { access: "grace", commandsUsed: 0, denial: null },
    { access: "grace", commandsUsed: 2, denial: /allowance is used up/ },
    { access: "read_only", commandsUsed: 0, denial: /read-only/ },
    { access: "none", commandsUsed: 0, denial: /active Agency plan/ },
  ]) {
    const billing = await billingServer(scenario);
    const mock = mockPool({ partners: { ws_grace: [partnerRow("ws_grace")] } });
    try {
      const action = () => assertAgencyBillingAccess(contextFor(billing.url, mock.pool) as never, "ws_grace");
      if (scenario.denial) await assert.rejects(action, scenario.denial);
      else await action();
    } finally {
      await billing.close();
    }
  }
});
