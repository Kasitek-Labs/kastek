import test from "node:test";
import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSpectraConfig } from "../src/config.js";
import { buildSpectraApp } from "../src/app.js";
import { MemorySpectraStore } from "../src/store/memory.js";
import { parseCoreOrganisations } from "../src/accounts/core.js";
import { seedTestCatalog } from "./helpers.js";

function cookieFrom(setCookie: string | string[] | undefined, name: string): string | null {
  const values = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  for (const value of values) {
    const first = value.split(";")[0] ?? "";
    if (first.startsWith(`${name}=`)) return first;
  }
  return null;
}

test("Core organisation parser enforces explicit Spectra entitlements and bounds limits", () => {
  const orgs = parseCoreOrganisations({
    organisations: [
      { id: "org-a", name: "Acme", role: "owner", entitlements: { spectra: { enabled: true, role: "editor", limits: { maxCasesPerRun: 7, maxConcurrentRuns: 999, maxCostUsd: 3.5 } } } },
      { id: "org-b", name: "Flag", role: "owner", entitlements: { spectra: true } },
      { id: "org-c", name: "Disabled", role: "owner", entitlements: { spectra: { enabled: false } } },
      { id: "org-d", name: "No entitlement", role: "owner", entitlements: {} },
    ],
  });
  assert.equal(orgs.length, 2);
  assert.deepEqual(orgs[0], { orgId: "org-a", name: "Acme", role: "editor", limits: { maxCasesPerRun: 7, maxCostUsd: 3.5 } });
  assert.equal(orgs[1]!.orgId, "org-b");
  assert.equal(orgs[1]!.role, "owner");
  assert.throws(() => parseCoreOrganisations({ nope: true }), /invalid/);
  assert.throws(() => parseCoreOrganisations({ organisations: [{ id: "", name: "x" }] }), /required/);
});

test("Ory + Core identity maps org memberships and entitlements, handles concurrent callbacks, invitations, revocation and cross-tenant denial", async () => {
  const issuer = "https://auth.example.test";
  const clientId = "spectra";
  const frontendUrl = "https://spectra.example.test";
  const redirectUri = `${frontendUrl}/api/auth/callback`;
  const coreUrl = "https://core.example.test";
  const serviceToken = "core-service-token-value";
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-key", alg: "RS256", use: "sig" };
  let coreFailure = false;
  const coreCalls: Array<{ url: string; authorization: string | null }> = [];
  let coreOrgs: Record<string, unknown[]> = {};
  const codes = new Map<string, { nonce: string; sub: string; email: string; name: string; accessToken: string }>();

  const signToken = (claims: Record<string, unknown>) => {
    const header = Buffer.from(JSON.stringify({ alg: "RS256", kid: "test-key", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
    const signer = createSign("RSA-SHA256");
    signer.update(`${header}.${payload}`);
    signer.end();
    return `${header}.${payload}.${signer.sign(privateKey).toString("base64url")}`;
  };

  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = String(input);
    const headers = init.headers ?? {};
    if (url === `${issuer}/.well-known/openid-configuration`) {
      return new Response(
        JSON.stringify({
          issuer,
          authorization_endpoint: `${issuer}/oauth2/auth`,
          token_endpoint: `${issuer}/oauth2/token`,
          jwks_uri: `${issuer}/.well-known/jwks.json`,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }
    if (url === `${issuer}/.well-known/jwks.json`) {
      return new Response(JSON.stringify({ keys: [jwk] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url === `${issuer}/oauth2/token`) {
      const form = new URLSearchParams(String(init.body));
      const context = codes.get(form.get("code") ?? "");
      if (!context) return new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
      const now = Math.floor(Date.now() / 1000);
      const idToken = signToken({
        iss: issuer,
        aud: [clientId],
        sub: context.sub,
        email: context.email,
        name: context.name,
        exp: now + 300,
        iat: now,
        nonce: context.nonce,
      });
      return new Response(JSON.stringify({ id_token: idToken, access_token: context.accessToken, token_type: "Bearer" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.startsWith(`${coreUrl}/v1/identities/`)) {
      coreCalls.push({ url, authorization: headers.authorization ?? null });
      if (coreFailure) return new Response("upstream failure", { status: 500 });
      assert.equal(String(headers.authorization ?? ""), `Bearer ${serviceToken}`);
      const rest = url.slice(`${coreUrl}/v1/identities/`.length);
      const [encodedIssuer, encodedSubject] = rest.split("/organisations")[0]!.split("/");
      assert.equal(decodeURIComponent(encodedIssuer!), issuer);
      const subject = decodeURIComponent(encodedSubject!);
      return new Response(JSON.stringify({ organisations: coreOrgs[subject] ?? [] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error(`unexpected fetch ${url}`);
  }) as typeof fetch;

  const dir = await mkdtemp(join(tmpdir(), "spectra-core-test-"));
  const config = loadSpectraConfig({
    NODE_ENV: "test",
    SPECTRA_STORE: "memory",
    SPECTRA_FRONTEND_URL: frontendUrl,
    SPECTRA_ARTIFACT_DIR: dir,
    SPECTRA_SESSION_SECRET: "session-secret-value-that-is-long-enough-1234",
    SPECTRA_SECRET_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    SPECTRA_ORY_ISSUER: issuer,
    SPECTRA_ORY_CLIENT_ID: clientId,
    SPECTRA_ORY_CLIENT_SECRET: "client-secret-value",
    SPECTRA_ORY_REDIRECT_URI: redirectUri,
    SPECTRA_CORE_API_URL: coreUrl,
    SPECTRA_CORE_SERVICE_TOKEN: serviceToken,
  });
  assert.equal(config.core?.apiUrl, coreUrl);
  const store = new MemorySpectraStore();
  const app = await buildSpectraApp({ config, store, fetchImpl });
  await app.ready();

  const beginLogin = async (returnTo: string) => {
    const response = await app.inject({ method: "GET", url: `/api/auth/login?returnTo=${encodeURIComponent(returnTo)}` });
    assert.equal(response.statusCode, 302);
    const location = new URL(response.headers.location as string);
    const cookie = cookieFrom(response.headers["set-cookie"], "kasitek_spectra_oidc");
    return { state: location.searchParams.get("state")!, nonce: location.searchParams.get("nonce")!, cookie: cookie! };
  };
  const completeLogin = async (subject: { sub: string; email: string; name: string; accessToken?: string }, returnTo = "/overview") => {
    const tx = await beginLogin(returnTo);
    const code = `code-${randomBytes(6).toString("hex")}`;
    codes.set(code, { nonce: tx.nonce, sub: subject.sub, email: subject.email, name: subject.name, accessToken: subject.accessToken ?? "ory-access-token" });
    return app.inject({ method: "GET", url: `/api/auth/callback?code=${code}&state=${encodeURIComponent(tx.state)}`, headers: { cookie: tx.cookie } });
  };
  const login = async (subject: { sub: string; email: string; name: string }, returnTo = "/overview") => {
    const response = await completeLogin(subject, returnTo);
    assert.equal(response.statusCode, 302, response.body);
    assert.equal(response.headers.location, `${frontendUrl}${returnTo.startsWith("/") && !returnTo.startsWith("//") ? returnTo : "/overview"}`);
    const setCookies = (Array.isArray(response.headers["set-cookie"]) ? response.headers["set-cookie"] : [response.headers["set-cookie"]]) as string[];
    const sessionCookie = setCookies.find((value) => value.startsWith("kasitek_spectra_session="));
    assert.ok(sessionCookie);
    assert.match(sessionCookie!, /HttpOnly/);
    assert.match(sessionCookie!, /Secure/);
    assert.match(sessionCookie!, /SameSite=Lax/);
    return cookieFrom(response.headers["set-cookie"], "kasitek_spectra_session")!;
  };

  coreOrgs = {
    "ory-alice": [
      { id: "org-1", name: "Acme", role: "owner", entitlements: { spectra: { enabled: true, role: "editor", limits: { maxCasesPerRun: 7, maxCostUsd: 3 } } } },
      { id: "org-2", name: "Beta", role: "owner", entitlements: { spectra: true } },
      { id: "org-disabled", name: "Disabled", role: "owner", entitlements: { spectra: { enabled: false } } },
    ],
    "ory-bob": [
      { id: "org-1", name: "Acme", role: "viewer", entitlements: { spectra: { enabled: true, role: "viewer" } } },
    ],
  };

  // Simultaneous callbacks with separate OIDC transaction cookies must not cross sessions.
  const [callbackAlice, callbackBob] = await Promise.all([
    completeLogin({ sub: "ory-alice", email: "alice@example.com", name: "Alice", accessToken: "alice-access-token" }, "/runs?view=mine"),
    completeLogin({ sub: "ory-bob", email: "bob@example.com", name: "Bob", accessToken: "bob-access-token" }, "/runs"),
  ]);
  assert.equal(callbackAlice.statusCode, 302);
  assert.equal(callbackBob.statusCode, 302);
  assert.equal(callbackAlice.headers.location, `${frontendUrl}/runs?view=mine`);
  assert.equal(callbackBob.headers.location, `${frontendUrl}/runs`);
  const aliceCookie = cookieFrom(callbackAlice.headers["set-cookie"], "kasitek_spectra_session")!;
  const bobCookie = cookieFrom(callbackBob.headers["set-cookie"], "kasitek_spectra_session")!;
  assert.ok(aliceCookie && bobCookie && aliceCookie !== bobCookie);
  assert.ok(coreCalls.some((call) => call.url.includes(encodeURIComponent("ory-alice"))));
  assert.ok(coreCalls.some((call) => call.authorization === `Bearer ${serviceToken}`));

  const aliceSession = (await app.inject({ method: "GET", url: "/api/session", headers: { cookie: aliceCookie } })).json();
  const bobSession = (await app.inject({ method: "GET", url: "/api/session", headers: { cookie: bobCookie } })).json();
  assert.equal(aliceSession.account.email, "alice@example.com");
  assert.equal(bobSession.account.email, "bob@example.com");
  const aliceWorkspaces = aliceSession.workspaces as any[];
  const bobWorkspaces = bobSession.workspaces as any[];
  const aliceOrg1 = aliceWorkspaces.find((ws) => ws.name === "Acme");
  const aliceOrg2 = aliceWorkspaces.find((ws) => ws.name === "Beta");
  const bobOrg1 = bobWorkspaces.find((ws) => ws.name === "Acme");
  assert.ok(aliceOrg1 && aliceOrg2 && bobOrg1);
  assert.equal(aliceOrg1.id, bobOrg1.id, "same Core org maps to one shared workspace");
  assert.equal(aliceOrg1.role, "editor");
  assert.equal(aliceOrg1.limits.maxCasesPerRun, 7);
  assert.equal(aliceOrg1.limits.maxCostUsd, 3);
  assert.equal(bobOrg1.role, "viewer");
  assert.equal(aliceWorkspaces.some((ws) => ws.name === "Disabled"), false, "disabled Spectra entitlement is not provisioned");
  assert.notEqual(aliceOrg2.id, bobOrg1.id);
  assert.equal(aliceOrg1.billingOrganizationId, "org-1");
  assert.equal(aliceOrg1.billingTenantId, "org-1");
  assert.notEqual(aliceOrg1.id, aliceOrg1.billingOrganizationId, "local workspace id stays separate from the Core billing org");
  assert.equal(aliceOrg2.billingOrganizationId, "org-2");
  assert.equal(aliceOrg2.billingTenantId, "org-2");
  assert.equal(bobOrg1.billingOrganizationId, "org-1");

  const alicePersonal = aliceWorkspaces.find((ws) => ws.kind === "personal");
  const bobPersonal = bobWorkspaces.find((ws) => ws.kind === "personal");
  assert.ok(alicePersonal && bobPersonal);
  assert.notEqual(alicePersonal.id, bobPersonal.id);
  assert.equal(alicePersonal.billingOrganizationId, null);
  assert.equal(alicePersonal.billingTenantId, alicePersonal.id);
  const workspacesResponse = (await app.inject({ method: "GET", url: "/api/workspaces", headers: { cookie: aliceCookie } })).json();
  const listedOrg1 = (workspacesResponse.workspaces as any[]).find((ws) => ws.id === aliceOrg1.id);
  assert.equal(listedOrg1?.billingOrganizationId, "org-1");
  const workspaceResponse = (await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}`, headers: { cookie: aliceCookie } })).json();
  assert.equal(workspaceResponse.workspace.billingOrganizationId, "org-1");
  assert.equal(workspaceResponse.workspace.billingTenantId, "org-1");

  // Cross-tenant denial by ID: Bob cannot read or mutate Alice's personal workspace or Beta org workspace.
  const crossRead = await app.inject({ method: "GET", url: `/api/workspaces/${alicePersonal.id}/suites`, headers: { cookie: bobCookie } });
  assert.equal(crossRead.statusCode, 404);
  const crossWrite = await app.inject({ method: "POST", url: `/api/workspaces/${aliceOrg2.id}/suites`, headers: { cookie: bobCookie }, payload: { name: "Intruder", cases: [] } });
  assert.equal(crossWrite.statusCode, 404);
  const crossAudit = await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg2.id}/audit`, headers: { cookie: bobCookie } });
  assert.equal(crossAudit.statusCode, 404);

  // Entitlement role governs permissions in the shared org workspace.
  const bobWrite = await app.inject({ method: "POST", url: `/api/workspaces/${bobOrg1.id}/suites`, headers: { cookie: bobCookie }, payload: { name: "Viewer attempt", cases: [{ id: "a", title: "A", input: "a", expected: "a", grader: { type: "equals" } }] } });
  assert.equal(bobWrite.statusCode, 403);
  const aliceCreateSuite = await app.inject({ method: "POST", url: `/api/workspaces/${aliceOrg1.id}/suites`, headers: { cookie: aliceCookie }, payload: { name: "Org suite", cases: [{ id: "a", title: "A", input: "a", expected: "a", grader: { type: "equals" } }] } });
  assert.equal(aliceCreateSuite.statusCode, 201);
  const orgSuite = aliceCreateSuite.json().suite;
  const bobReadSuite = await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}/suites/${orgSuite.id}`, headers: { cookie: bobCookie } });
  assert.equal(bobReadSuite.statusCode, 200);

  // Invitation from Alice's personal workspace to Bob's email: accept and revoke during an active run.
  const invited = await app.inject({ method: "POST", url: `/api/workspaces/${alicePersonal.id}/invitations`, headers: { cookie: aliceCookie }, payload: { email: "bob@example.com", role: "runner" } });
  assert.equal(invited.statusCode, 201);
  const invitationToken = invited.json().token as string;
  const bobAccept = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: { cookie: bobCookie }, payload: { token: invitationToken } });
  assert.equal(bobAccept.statusCode, 200);
  const wrongEmailInvite = await app.inject({ method: "POST", url: `/api/workspaces/${alicePersonal.id}/invitations`, headers: { cookie: aliceCookie }, payload: { email: "carol@example.com", role: "viewer" } });
  const wrongAccept = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: { cookie: bobCookie }, payload: { token: wrongEmailInvite.json().token } });
  assert.equal(wrongAccept.statusCode, 403);
  await seedTestCatalog(app, alicePersonal.id, { cookie: aliceCookie });
  const aliceSuites = (await app.inject({ method: "GET", url: `/api/workspaces/${alicePersonal.id}/suites`, headers: { cookie: aliceCookie } })).json().suites;
  const aliceTargets = (await app.inject({ method: "GET", url: `/api/workspaces/${alicePersonal.id}/targets`, headers: { cookie: aliceCookie } })).json().targets;
  const bobRun = await app.inject({
    method: "POST",
    url: `/api/workspaces/${alicePersonal.id}/runs`,
    headers: { cookie: bobCookie },
    payload: { suiteId: aliceSuites[0].id, targetId: aliceTargets[0].id },
  });
  assert.equal(bobRun.statusCode, 201);
  const bobRunId = bobRun.json().run.id as string;
  const bobMembers = (await app.inject({ method: "GET", url: `/api/workspaces/${alicePersonal.id}/members`, headers: { cookie: aliceCookie } })).json().members as any[];
  const bobMember = bobMembers.find((member) => member.email === "bob@example.com");
  assert.ok(bobMember);
  const removed = await app.inject({ method: "DELETE", url: `/api/workspaces/${alicePersonal.id}/members/${bobMember.accountId}`, headers: { cookie: aliceCookie } });
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.json().cancelledRuns, 1);
  const cancelledRun = await store.getRun(alicePersonal.id, bobRunId);
  assert.equal(cancelledRun?.status, "cancelled");
  const bobAfterRemoval = await app.inject({ method: "GET", url: `/api/workspaces/${alicePersonal.id}/runs/${bobRunId}`, headers: { cookie: bobCookie } });
  assert.equal(bobAfterRemoval.statusCode, 404);

  // Core revocation during an active session removes workspace access and cancels in-flight runs immediately.
  await seedTestCatalog(app, aliceOrg1.id, { cookie: aliceCookie });
  const orgTargets = (await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}/targets`, headers: { cookie: aliceCookie } })).json().targets;
  const orgRun = await app.inject({ method: "POST", url: `/api/workspaces/${aliceOrg1.id}/runs`, headers: { cookie: aliceCookie }, payload: { suiteId: orgSuite.id, targetId: orgTargets[0].id } });
  assert.equal(orgRun.statusCode, 201);
  const orgRunId = orgRun.json().run.id as string;
  coreOrgs = {
    ...coreOrgs,
    "ory-alice": [{ id: "org-1", name: "Acme", role: "owner", entitlements: { spectra: { enabled: true, role: "viewer" } } }],
  };
  const downgraded = await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}/suites`, headers: { cookie: aliceCookie } });
  assert.equal(downgraded.statusCode, 200);
  const afterDowngradeSession = (await app.inject({ method: "GET", url: "/api/session", headers: { cookie: aliceCookie } })).json();
  const aliceOrg1Downgraded = (afterDowngradeSession.workspaces as any[]).find((ws) => ws.id === aliceOrg1.id);
  assert.equal(aliceOrg1Downgraded.role, "viewer");
  const viewerWrite = await app.inject({ method: "POST", url: `/api/workspaces/${aliceOrg1.id}/suites`, headers: { cookie: aliceCookie }, payload: { name: "Locked", cases: [{ id: "b", title: "B", input: "b", expected: "b", grader: { type: "equals" } }] } });
  assert.equal(viewerWrite.statusCode, 403);
  assert.equal((afterDowngradeSession.workspaces as any[]).some((ws) => ws.id === aliceOrg2.id), false, "removed Core org disappears from workspace list");
  // Revoke org-1 completely: access denied and the active org run is cancelled.
  coreOrgs = { ...coreOrgs, "ory-alice": [] };
  const afterOrgRevoke = await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}/suites`, headers: { cookie: aliceCookie } });
  assert.equal(afterOrgRevoke.statusCode, 404);
  const orgRunAfter = await store.getRun(aliceOrg1.id, orgRunId);
  assert.equal(orgRunAfter?.status, "cancelled");
  const orgEvidence = await app.inject({ method: "GET", url: `/api/workspaces/${aliceOrg1.id}/runs/${orgRunId}/evidence`, headers: { cookie: aliceCookie } });
  assert.equal(orgEvidence.statusCode, 404);
  assert.equal(orgEvidence.body.includes("sample"), false);

  // Fail-closed if Core is unavailable: authenticated requests are refused rather than using stale memberships.
  coreOrgs = { ...coreOrgs, "ory-bob": [{ id: "org-1", name: "Acme", role: "viewer", entitlements: { spectra: { enabled: true, role: "viewer" } } }] };
  coreFailure = true;
  const coreDown = await app.inject({ method: "GET", url: "/api/session", headers: { cookie: bobCookie } });
  assert.equal(coreDown.statusCode, 503);
  assert.equal(coreDown.json().error.code, "CORE_UNAVAILABLE");
  assert.equal(coreDown.body.includes("alice"), false);
  coreFailure = false;
  const recovered = await app.inject({ method: "GET", url: "/api/session", headers: { cookie: bobCookie } });
  assert.equal(recovered.statusCode, 200);
  await app.close();
});
