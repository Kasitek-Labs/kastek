import assert from "node:assert/strict";
import { test } from "node:test";
import type { CloudBillingOverview, CloudWorkspace, CloudWorkspaceOrganizationResponse } from "@kasitek-labs/contracts";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import { parseCoreOrganizations } from "../src/organizations/core.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { FakeBillingClient, PAID_PLAN } from "./fake-billing.js";
import { TEST_ISSUER, sessionHeaders, testAccount, testConfig } from "./helpers.js";

const CORE_URL = "http://core.example.test";
const CORE_TOKEN = "core-identity-service-token-value";
const ORIGIN = "http://localhost:3000";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function coreResponse(organisations: Array<Record<string, unknown>>) {
  return { organisations };
}

function createCoreFixture(
  bySubject: Record<string, Array<Record<string, unknown>>>,
  options: { fail?: boolean; malformed?: boolean } = {},
) {
  const calls: Array<{ url: string; authorization: string | null }> = [];
  const fetchImpl: FetchLike = async (input, init) => {
    const url = String(input);
    assert.ok(url.startsWith(`${CORE_URL}/v1/identities/`), `unexpected fetch ${url}`);
    const headers = new Headers(init?.headers);
    const authorization = headers.get("authorization");
    calls.push({ url, authorization });
    if (authorization !== `Bearer ${CORE_TOKEN}`) return jsonResponse({ error: "unauthorized" }, 401);
    if (options.fail) return jsonResponse({ error: "down" }, 503);
    if (options.malformed) return jsonResponse({ organisations: [{ id: "org-malformed", name: "Broken" }] });
    const rest = url.slice(`${CORE_URL}/v1/identities/`.length);
    const [encodedIssuer, encodedSubject] = rest.split("/organisations")[0]!.split("/");
    assert.equal(decodeURIComponent(encodedIssuer!), TEST_ISSUER);
    const subject = decodeURIComponent(encodedSubject!);
    return jsonResponse(coreResponse(bySubject[subject] ?? []));
  };
  return { fetchImpl, calls };
}

async function setup(options: {
  core?: { bySubject: Record<string, Array<Record<string, unknown>>>; fail?: boolean; malformed?: boolean };
  billing?: FakeBillingClient;
  coreConfig?: boolean;
} = {}) {
  const store = new MemoryCloudStore();
  const billing = options.billing ?? new FakeBillingClient();
  const core = options.core ? createCoreFixture(options.core.bySubject, options.core) : null;
  const fetchImpl: FetchLike =
    core?.fetchImpl ??
    (async (input) => {
      throw new Error(`unexpected fetch ${String(input)}`);
    });
  const app = await buildCloudApp({
    config: testConfig({
      CLOUD_FRONTEND_URL: ORIGIN,
      ...(options.coreConfig === false
        ? {}
        : {
            CLOUD_CORE_API_URL: CORE_URL,
            CLOUD_CORE_SERVICE_TOKEN: CORE_TOKEN,
          }),
    }),
    store,
    fetchImpl,
    billingClient: billing,
  });
  const ownerHeaders = { ...sessionHeaders("owner@example.com", "Owner"), origin: ORIGIN };
  const session = await app.inject({ method: "GET", url: "/api/v1/session", headers: ownerHeaders });
  assert.equal(session.statusCode, 200, session.body);
  const workspaceId = (session.json() as { workspaces: CloudWorkspace[] }).workspaces[0]!.id;
  return { app, store, billing, core, ownerHeaders, workspaceId };
}

test("Core organization parser requires explicit membership role and billing ownership", () => {
  const parsed = parseCoreOrganizations(
    coreResponse([
      { id: "org-b", name: "Beta", role: "editor", membershipRole: "ADMIN", billingOwner: false, entitlements: { spectra: true } },
      { id: "org-a", name: "Acme", role: "viewer", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
    ]),
  );
  assert.deepEqual(parsed, [
    { id: "org-a", name: "Acme", membershipRole: "OWNER", billingOwner: true },
    { id: "org-b", name: "Beta", membershipRole: "ADMIN", billingOwner: false },
  ]);
  assert.throws(
    () => parseCoreOrganizations(coreResponse([{ id: "org", name: "Org", role: "owner" }])),
    /membership role is required/,
  );
  assert.throws(
    () =>
      parseCoreOrganizations(
        coreResponse([
          { id: "org", name: "One", membershipRole: "OWNER" },
          { id: "org", name: "Two", membershipRole: "OWNER" },
        ]),
      ),
    /duplicate/,
  );
  assert.throws(() => parseCoreOrganizations({ nope: true }), /invalid/);
});

test("standalone deployments keep explicit workspace-scoped billing and reject organization linking", async () => {
  const { app, billing, ownerHeaders, workspaceId } = await setup({ coreConfig: false });
  try {
    const organization = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
    });
    assert.equal(organization.statusCode, 200, organization.body);
    assert.deepEqual(organization.json(), {
      mode: "standalone",
      link: null,
      organizations: [],
      canSelect: false,
    });
    const link = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(link.statusCode, 409, link.body);
    assert.equal(link.json().error.code, "ORGANIZATION_LINKING_UNAVAILABLE");

    const overview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers: ownerHeaders,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const billingOverview = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(billingOverview.configured, true);
    assert.equal(billingOverview.linked, true);
    assert.equal(billingOverview.organizationLinkRequired, false);
    assert.equal(billingOverview.organization, null);
    const ensured = billing.callsOf("ensureAccount").at(-1)!;
    assert.equal(ensured.tenantId, workspaceId);
    assert.equal("payerOrganizationId" in ensured, false);
  } finally {
    await app.close();
  }
});

test("only a workspace owner with verified Core organization ownership can link, and links are stable", async () => {
  const { app, store, billing, core, ownerHeaders, workspaceId } = await setup({
    core: {
      bySubject: {
        "owner@example.com": [
          { id: "org-a", name: "Acme", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
          { id: "org-b", name: "Beta", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
          { id: "org-c", name: "Admin Only", role: "editor", membershipRole: "ADMIN", billingOwner: false, entitlements: {} },
          { id: "org-d", name: "Member Only", role: "viewer", membershipRole: "MEMBER", billingOwner: false, entitlements: {} },
        ],
      },
    },
  });
  try {
    const unauthenticated = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
    });
    assert.equal(unauthenticated.statusCode, 401);

    const listed = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
    });
    assert.equal(listed.statusCode, 200, listed.body);
    const state = listed.json() as CloudWorkspaceOrganizationResponse;
    assert.equal(state.mode, "core");
    assert.equal(state.link, null);
    assert.equal(state.canSelect, true);
    assert.deepEqual(
      state.organizations.map((entry) => [entry.id, entry.membershipRole, entry.billingOwner]),
      [
        ["org-a", "OWNER", true],
        ["org-b", "OWNER", true],
        ["org-c", "ADMIN", false],
        ["org-d", "MEMBER", false],
      ],
    );
    assert.ok(core!.calls.length > 0);
    for (const call of core!.calls) {
      assert.equal(call.authorization, `Bearer ${CORE_TOKEN}`);
      assert.match(call.url, new RegExp(encodeURIComponent(TEST_ISSUER)));
      assert.match(call.url, new RegExp(encodeURIComponent("owner@example.com")));
    }

    // Ordinary workspace members and admins cannot select the paying organization.
    const memberAccount = await testAccount(store, "member@example.com", "Member");
    await store.addWorkspaceMember(workspaceId, memberAccount.id, "member");
    const memberHeaders = { ...sessionHeaders("member@example.com", "Member"), origin: ORIGIN };
    const memberState = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: memberHeaders,
    });
    assert.equal(memberState.statusCode, 200, memberState.body);
    assert.equal((memberState.json() as CloudWorkspaceOrganizationResponse).canSelect, false);
    const memberLink = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: memberHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(memberLink.statusCode, 403, memberLink.body);
    assert.equal(memberLink.json().error.code, "FORBIDDEN");

    await store.addWorkspaceMember(workspaceId, memberAccount.id, "admin");
    const adminLink = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: memberHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(adminLink.statusCode, 403, adminLink.body);

    // A workspace owner who is only a Core admin/member cannot link that org.
    const coreMemberAccount = await testAccount(store, "core-member@example.com", "Core Member");
    await store.addWorkspaceMember(workspaceId, coreMemberAccount.id, "owner");
    const coreMemberHeaders = { ...sessionHeaders("core-member@example.com", "Core Member"), origin: ORIGIN };
    for (const organizationId of ["org-c", "org-d", "org-unknown"]) {
      const rejected = await app.inject({
        method: "POST",
        url: `/api/v1/workspaces/${workspaceId}/organization`,
        headers: coreMemberHeaders,
        payload: { organizationId },
      });
      assert.equal(rejected.statusCode, 403, `${organizationId}: ${rejected.body}`);
      assert.equal(rejected.json().error.code, "ORGANIZATION_FORBIDDEN");
    }
    const smuggled = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-a", payerOrganizationId: "org-b" },
    });
    assert.equal(smuggled.statusCode, 400, smuggled.body);
    assert.equal(smuggled.json().error.code, "INVALID_INPUT");
    assert.equal(await store.getWorkspaceOrganization(workspaceId), null);

    const linked = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(linked.statusCode, 200, linked.body);
    const linkState = linked.json() as CloudWorkspaceOrganizationResponse;
    assert.equal(linkState.link?.organizationId, "org-a");
    assert.equal(linkState.link?.organizationName, "Acme");
    assert.equal(linkState.canSelect, false);
    assert.equal((await store.getWorkspaceOrganization(workspaceId))?.organizationId, "org-a");

    // Same-org selection is idempotent; relinking to another org is rejected.
    const replay = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(replay.statusCode, 200, replay.body);
    const relink = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-b" },
    });
    assert.equal(relink.statusCode, 409, relink.body);
    assert.equal(relink.json().error.code, "ORGANIZATION_LINK_CONFLICT");
    assert.equal((await store.getWorkspaceOrganization(workspaceId))?.organizationId, "org-a");

    // One organization cannot map to a second Nexus workspace.
    const second = await app.inject({
      method: "POST",
      url: "/api/v1/workspaces",
      headers: ownerHeaders,
      payload: { name: "Second workspace" },
    });
    assert.equal(second.statusCode, 201, second.body);
    const secondWorkspace = (second.json() as { workspace: CloudWorkspace }).workspace;
    const duplicateOrg = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${secondWorkspace.id}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(duplicateOrg.statusCode, 409, duplicateOrg.body);
    assert.equal(duplicateOrg.json().error.code, "ORGANIZATION_ALREADY_LINKED");

    const audit = (store as unknown as { auditEvents: Array<{ action: string; targetId: string | null }> }).auditEvents;
    assert.ok(audit.some((event) => event.action === "workspace.organization.linked" && event.targetId === "org-a"));
    assert.ok(audit.some((event) => event.action === "workspace.organization.link_replayed"));

    // Billing activation uses the workspace id as tenant and the Core org id as payer.
    const overview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers: ownerHeaders,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const billingOverview = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(billingOverview.linked, true);
    assert.equal(billingOverview.organizationLinkRequired, false);
    assert.deepEqual(billingOverview.organization, { id: "org-a", name: "Acme" });
    const ensured = billing.callsOf("ensureAccount").at(-1)!;
    assert.equal(ensured.tenantId, workspaceId);
    assert.equal(ensured.payerOrganizationId, "org-a");
    assert.equal(ensured.ownerIssuer, TEST_ISSUER);
    assert.equal(ensured.ownerSubject, "owner@example.com");
  } finally {
    await app.close();
  }
});

test("unlinked Core workspaces do not create workspace-only billing accounts and fail closed on Core errors", async () => {
  const { app, billing, ownerHeaders, workspaceId } = await setup({
    core: {
      bySubject: {
        "owner@example.com": [
          { id: "org-a", name: "Acme", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
        ],
      },
    },
  });
  try {
    const overview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers: ownerHeaders,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const unlinked = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(unlinked.configured, true);
    assert.equal(unlinked.linked, false);
    assert.equal(unlinked.organizationLinkRequired, true);
    assert.equal(unlinked.organization, null);
    assert.equal(unlinked.credits, null);
    assert.equal(billing.callsOf("ensureAccount").length, 0);

    for (const url of [
      `/api/v1/workspaces/${workspaceId}/billing/ledger`,
      `/api/v1/workspaces/${workspaceId}/billing/invoices`,
    ]) {
      const response = await app.inject({ method: "GET", url, headers: ownerHeaders });
      assert.equal(response.statusCode, 409, response.body);
      assert.equal(response.json().error.code, "ORGANIZATION_LINK_REQUIRED");
    }
    const checkout = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/billing/checkout/credit-pack`,
      headers: ownerHeaders,
      payload: { packKey: "kasitek-credits-10usd", idempotencyKey: "unlinked-pack" },
    });
    assert.equal(checkout.statusCode, 409, checkout.body);
    assert.equal(checkout.json().error.code, "ORGANIZATION_LINK_REQUIRED");
    assert.equal(billing.callsOf("ensureAccount").length, 0);
  } finally {
    await app.close();
  }

  const unavailable = await setup({
    core: { bySubject: {}, fail: true },
  });
  try {
    const listed = await unavailable.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${unavailable.workspaceId}/organization`,
      headers: unavailable.ownerHeaders,
    });
    assert.equal(listed.statusCode, 503, listed.body);
    assert.equal(listed.json().error.code, "CORE_UNAVAILABLE");
    const link = await unavailable.app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${unavailable.workspaceId}/organization`,
      headers: unavailable.ownerHeaders,
      payload: { organizationId: "org-a" },
    });
    assert.equal(link.statusCode, 503, link.body);
    assert.equal(await unavailable.store.getWorkspaceOrganization(unavailable.workspaceId), null);
  } finally {
    await unavailable.app.close();
  }

  const malformed = await setup({
    core: { bySubject: {}, malformed: true },
  });
  try {
    const listed = await malformed.app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${malformed.workspaceId}/organization`,
      headers: malformed.ownerHeaders,
    });
    assert.equal(listed.statusCode, 503, listed.body);
    assert.equal(listed.json().error.code, "CORE_RESPONSE_INVALID");
    assert.equal(await malformed.store.getWorkspaceOrganization(malformed.workspaceId), null);
  } finally {
    await malformed.app.close();
  }
});

test("linked workspace billing overview shares the mapped payer and preserves workspace tenant", async () => {
  const billing = new FakeBillingClient();
  billing.defaults = { ...PAID_PLAN };
  const { app, ownerHeaders, workspaceId } = await setup({
    billing,
    core: {
      bySubject: {
        "owner@example.com": [
          { id: "org-paid", name: "Paid Org", role: "owner", membershipRole: "OWNER", billingOwner: true, entitlements: {} },
        ],
      },
    },
  });
  try {
    const linked = await app.inject({
      method: "POST",
      url: `/api/v1/workspaces/${workspaceId}/organization`,
      headers: ownerHeaders,
      payload: { organizationId: "org-paid" },
    });
    assert.equal(linked.statusCode, 200, linked.body);
    const overview = await app.inject({
      method: "GET",
      url: `/api/v1/workspaces/${workspaceId}/billing/overview`,
      headers: ownerHeaders,
    });
    assert.equal(overview.statusCode, 200, overview.body);
    const body = (overview.json() as { billing: CloudBillingOverview }).billing;
    assert.equal(body.linked, true);
    assert.deepEqual(body.organization, { id: "org-paid", name: "Paid Org" });
    assert.equal(body.tenantId, workspaceId);
    assert.equal(body.plan?.key, "kasitek-starter");
    const ensured = billing.callsOf("ensureAccount");
    assert.ok(ensured.length >= 1);
    assert.equal(ensured.at(-1)!.tenantId, workspaceId);
    assert.equal(ensured.at(-1)!.payerOrganizationId, "org-paid");
    assert.equal(billing.callsOf("credits").at(-1)!.tenantId, workspaceId);
  } finally {
    await app.close();
  }
});
