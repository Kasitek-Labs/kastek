import test from "node:test";
import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";
import { authorizedAdminRequest } from "../src/lib/admin-request-policy";

test("billing admin proxy allows viewers to read recovery data and denies unauthorized or viewer mutations", async () => {
  const original = globalThis.fetch;
  const call = (path: string, method = "GET", cookie?: string, origin?: string) =>
    proxy(
      new NextRequest(`http://localhost:3001${path}`, {
        method,
        headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}) },
      }),
    );
  try {
    assert.equal(authorizedAdminRequest("viewer", "GET", "/api/billing/catalog"), true);
    assert.equal(authorizedAdminRequest("viewer", "GET", "/api/billing/reconciliation-issues"), true);
    assert.equal(authorizedAdminRequest("viewer", "POST", "/api/billing/reconciliation-issues/abc/resolve"), false);
    assert.equal(authorizedAdminRequest("viewer", "POST", "/api/billing/plans"), false);
    assert.equal(authorizedAdminRequest("operator", "POST", "/api/billing/plans"), true);
    assert.equal(authorizedAdminRequest("owner", "POST", "/api/billing/accounts/abc/credits/balance"), true);
    assert.equal(authorizedAdminRequest("support", "POST", "/api/billing/disputes/abc/resolve"), false);

    assert.equal((await call("/api/billing/catalog")).status, 401);
    assert.equal((await call("/api/billing/catalog", "POST", undefined, "http://localhost:3001")).status, 401);
    assert.equal((await call("/api/billing/catalog", "POST", undefined, "https://attacker.test")).status, 403);

    globalThis.fetch = async () =>
      Response.json({ id: "viewer", role: "viewer", name: "Viewer", email: "viewer@example.test" });
    assert.equal(
      (await call("/api/billing/catalog", "GET", "kasitek_admin_session=synthetic")).headers.get("x-middleware-next"),
      "1",
    );
    assert.equal(
      (await call("/api/billing/reconciliation-issues", "GET", "kasitek_admin_session=synthetic")).headers.get("x-middleware-next"),
      "1",
    );
    assert.equal(
      (await call("/api/billing/catalog", "POST", "kasitek_admin_session=synthetic", "http://localhost:3001")).status,
      403,
    );
    assert.equal(
      (await call("/api/billing/reconciliation-issues/abc/resolve", "POST", "kasitek_admin_session=synthetic", "http://localhost:3001")).status,
      403,
    );

    for (const role of ["operator", "owner"]) {
      globalThis.fetch = async () =>
        Response.json({ id: role, role, name: role, email: `${role}@example.test` });
      assert.equal(
        (await call("/api/billing/reconciliation-issues/abc/resolve", "POST", "kasitek_admin_session=synthetic", "http://localhost:3001")).headers.get("x-middleware-next"),
        "1",
      );
      assert.equal(
        (await call("/api/billing/accounts/abc/credits/balance", "POST", "kasitek_admin_session=synthetic", "http://localhost:3001")).headers.get("x-middleware-next"),
        "1",
      );
    }
  } finally {
    globalThis.fetch = original;
  }
});
