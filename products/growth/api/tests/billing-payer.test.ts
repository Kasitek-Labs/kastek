import test from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { ensureBillingAccount } from "../src/services/billing-service.js";

const BILLING_SECRET = "growth-payer-billing-secret-00000000000000";
const SNAPSHOT_SECRET = "growth-payer-snapshot-secret-0000000000000";

test("Growth account ensure sends the verified organization id as the canonical payer", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    response.setHeader("content-type", "application/json");
    if (request.method === "POST" && url.pathname === "/internal/accounts/ensure") {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
      calls.push(body);
      response.end(
        JSON.stringify({
          accountId: "acct_growth_payer",
          product: body.product,
          tenantId: body.tenantId,
          revision: "1",
        }),
      );
      return;
    }
    response.statusCode = 404;
    response.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const pool = {
    query: async (sql: string, params: unknown[]) => {
      assert.match(sql, /FROM "Organization" o/);
      assert.equal(params[0], "org_verified_growth");
      return {
        rows: [
          {
            name: "Verified Growth Org",
            email: "billing@verified-growth.test",
            issuer: "https://id.kasitek.test",
            subject: "subject-owner",
          },
        ],
        rowCount: 1,
      };
    },
  };
  try {
    const result = await ensureBillingAccount(
      pool as never,
      {
        url: `http://127.0.0.1:${address.port}`,
        secret: BILLING_SECRET,
        snapshotSecret: SNAPSHOT_SECRET,
        timeoutMs: 3000,
      },
      "org_verified_growth",
    );
    assert.equal(result.accountId, "acct_growth_payer");
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.tenantId, "org_verified_growth");
    assert.equal(calls[0]!.payerOrganizationId, "org_verified_growth");
    assert.equal(calls[0]!.product, "growth");
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
