import test from "node:test";
import assert from "node:assert/strict";

import {
  agencyApiRoutes,
  authApi,
  growthApiRoutes,
  setLiveApiMode,
} from "../src/shared/api";
import {
  buildAccountMenuItemDefs,
  resolveClientReviewerSession,
} from "../src/shared/shell/account-menu-model";

test("resolveClientReviewerSession distinguishes real client users and simulation reviewers", () => {
  assert.deepEqual(
    resolveClientReviewerSession({
      realAuthMode: "real",
      realUser: { audience: "client", tenantClientId: "client/harbor 1" },
      memberships: [],
      accountId: "u1",
    }),
    { isClientReviewer: true, reviewerClientId: "client/harbor 1" },
  );

  assert.deepEqual(
    resolveClientReviewerSession({
      realAuthMode: "real",
      realUser: { audience: "tenant" },
      memberships: [{ userId: "u1", role: "reviewer", clientId: "harbor" }],
      accountId: "u1",
    }),
    { isClientReviewer: false, reviewerClientId: null },
  );

  assert.deepEqual(
    resolveClientReviewerSession({
      realAuthMode: "simulation",
      realUser: null,
      memberships: [{ userId: "u1", role: "reviewer", clientId: "harbor" }],
      accountId: "u1",
    }),
    { isClientReviewer: true, reviewerClientId: "harbor" },
  );

  assert.deepEqual(
    resolveClientReviewerSession({
      realAuthMode: "simulation",
      realUser: null,
      memberships: [{ userId: "u1", role: "owner" }],
      accountId: "u1",
    }),
    { isClientReviewer: false, reviewerClientId: null },
  );
});

test("buildAccountMenuItemDefs filters items for Vessel client reviewers and permissions", () => {
  const reviewerItems = buildAccountMenuItemDefs({
    isAgency: true,
    isClientReviewer: true,
    reviewerClientId: "harbor / 1",
    canRequestUpgrade: true,
  });
  assert.deepEqual(reviewerItems, [
    {
      id: "settings",
      label: "Settings",
      href: "/agency/clients/harbor%20%2F%201/settings",
    },
    {
      id: "sign-out",
      label: "Sign out",
      separatorBefore: true,
      tone: "danger",
    },
  ]);

  const reviewerNoClient = buildAccountMenuItemDefs({
    isAgency: true,
    isClientReviewer: true,
    reviewerClientId: null,
    canRequestUpgrade: false,
  });
  assert.deepEqual(reviewerNoClient, [
    {
      id: "sign-out",
      label: "Sign out",
      separatorBefore: false,
      tone: "danger",
    },
  ]);

  const growthMember = buildAccountMenuItemDefs({
    isAgency: false,
    isClientReviewer: false,
    reviewerClientId: null,
    canRequestUpgrade: false,
  });
  assert.deepEqual(
    growthMember.map((item) => item.id),
    ["profile", "team", "settings", "sign-out"],
  );

  const growthOwner = buildAccountMenuItemDefs({
    isAgency: false,
    isClientReviewer: false,
    reviewerClientId: null,
    canRequestUpgrade: true,
  });
  assert.deepEqual(
    growthOwner.map((item) => item.id),
    ["profile", "team", "settings", "upgrade", "sign-out"],
  );
  assert.equal(growthOwner.find((item) => item.id === "upgrade")?.href, "/growth/upgrade");
});

test("client logout and settings endpoints use expected routes and methods", async () => {
  assert.equal(agencyApiRoutes.clientAuth.logout, "/api/client-auth/logout");
  assert.equal(growthApiRoutes.auth.account, "/api/auth/account");
  assert.equal(growthApiRoutes.profile.update, "/api/profile");
  assert.equal(growthApiRoutes.orgs.update("org/1 #2"), "/api/orgs/org%2F1%20%232");
  assert.equal(
    agencyApiRoutes.partner.updateBusinessBranding("biz/1 #2"),
    "/api/partner/businesses/biz%2F1%20%232/branding",
  );

  setLiveApiMode(true);
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; method?: string }> = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: typeof input === "string" ? input : input.toString(),
      method: init?.method,
    });
    return new Response(JSON.stringify({ message: "Signed out" }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;

  try {
    await authApi.agency.clientLogout();
    assert.deepEqual(calls, [{ url: "/api/tenant/api/client-auth/logout", method: "POST" }]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
