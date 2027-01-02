import test from "node:test";
import assert from "node:assert/strict";
import { verifyAdminAuthority } from "@kasitek-labs/server-support/admin-authority";
import { billingRequest } from "../src/lib/billing-api";

test("billing BFF signs authorized recovery calls and denies viewer writes before fetch", async () => {
  const originalFetch = globalThis.fetch;
  const originalSecret = process.env.KASITEK_ADMIN_SERVICE_SECRET;
  const originalUrl = process.env.BILLING_BACKEND_URL;
  const secret = "billing-bff-test-secret-000000000000000000";
  process.env.KASITEK_ADMIN_SERVICE_SECRET = secret;
  process.env.BILLING_BACKEND_URL = "http://billing.test";
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  try {
    globalThis.fetch = async (input, init) => {
      calls.push({
        url: String(input),
        method: init?.method ?? "GET",
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
      });
      return Response.json({ ok: true });
    };
    const viewer = { id: "viewer", name: "Viewer", email: "viewer@example.test", role: "viewer" };
    const denied = await billingRequest(viewer, "POST", "/admin/reconciliation-issues/issue-1/resolve", {
      reason: "x",
    });
    assert.equal(denied.status, 403);
    assert.equal(calls.length, 0);

    const operator = { id: "operator", name: "Operator", email: "operator@example.test", role: "operator" };
    const read = await billingRequest(operator, "GET", "/admin/reconciliation-issues?status=open");
    assert.equal(read.status, 200);
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.url, "http://billing.test/admin/reconciliation-issues?status=open");
    const readAuthority = verifyAdminAuthority(calls[0]!.headers["x-kasitek-admin-authority"]!, {
      secret,
      audience: "billing",
      method: "GET",
      path: "/admin/reconciliation-issues",
      capability: "admin:read",
    });
    assert.equal(readAuthority.id, "operator");

    const write = await billingRequest(operator, "POST", "/admin/accounts/acct-1/credits/balance", {
      targetBalance: "1",
      reason: "test",
      idempotencyKey: "test",
    });
    assert.equal(write.status, 200);
    assert.equal(calls.length, 2);
    const writeAuthority = verifyAdminAuthority(calls[1]!.headers["x-kasitek-admin-authority"]!, {
      secret,
      audience: "billing",
      method: "POST",
      path: "/admin/accounts/acct-1/credits/balance",
      body: JSON.stringify({ targetBalance: "1", reason: "test", idempotencyKey: "test" }),
      capability: "admin:write",
    });
    assert.equal(writeAuthority.id, "operator");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.KASITEK_ADMIN_SERVICE_SECRET;
    else process.env.KASITEK_ADMIN_SERVICE_SECRET = originalSecret;
    if (originalUrl === undefined) delete process.env.BILLING_BACKEND_URL;
    else process.env.BILLING_BACKEND_URL = originalUrl;
  }
});
