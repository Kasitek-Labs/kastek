import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { readConfig } from '../src/config.js';
import { installErrorHandler } from '../src/error.js';
import { apiJson } from '../src/json.js';
import { runMigrations } from '../src/migrate.js';
import { installPgTimestampParsers } from '../src/db.js';
import { registerAuthRoutes, hashPassword } from '../src/controllers/auth.js';
import { registerSessionRoutes } from '../src/controllers/session.js';
import { registerClientAuthRoutes } from '../src/controllers/client-auth.js';
import { registerAdminInvitesRoutes } from '../src/controllers/admin-invites.js';
import { registerAdminRoutes } from '../src/controllers/admin.js';
import { registerWorkspaceRoutes } from '../src/controllers/workspace.js';
import { registerClientsRoutes } from '../src/controllers/clients.js';
import { registerAgencyAuthRoutes } from '../src/controllers/agency-auth.js';
import { registerAgencyConsoleRoutes } from '../src/controllers/agency-console.js';
import { registerAgencyPasskeyRoutes } from '../src/controllers/agency-passkeys.js';
import { extractAccessContext } from '../src/middleware.js';
import { hashAgencyToken } from '../src/agency-session.js';

const url = process.env.TENANT_TEST_DATABASE_URL;

test(
  'Agency host isolation, branded signup, password and magic-link auth, business access and domains',
  { skip: !url },
  async () => {
    installPgTimestampParsers();
    const admin = new pg.Pool({ connectionString: url }),
      schema = `tenant_auth_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: url,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
    const resolver = {
      async resolveTxt(host: string) {
        return host === '_kasitek-agency.portal.acme.test'
          ? [['kasitek-agency-verify=fixture-token']]
          : [];
      },
      async resolveCname(host: string) {
        return host === 'portal.acme.test' ? ['portal.example'] : [];
      },
      async resolve4() {
        return [];
      },
    };
    const app = Fastify({
      logger: false,
      ajv: { customOptions: { coerceTypes: false, removeAdditional: false, useDefaults: false } },
    });
    const config = readConfig({
      TENANT_DATABASE_URL: url,
      TENANT_PLATFORM_BASE_DOMAIN: 'business.example',
      TENANT_AGENCY_BASE_DOMAIN: 'agencies.example',
      TENANT_APP_BASE_URL: 'http://localhost:3010',
      TENANT_PORTAL_HOST_TARGET: 'portal.example',
      TENANT_PROXY_SECRET: 'fixture-proxy-secret',
      TENANT_SESSION_COOKIE_SECURE: 'false',
      TENANT_AGENCY_SESSION_COOKIE_NAME: 'kasitek.agency.session',
      TENANT_RESEND_API_KEY: '',
    });
    const context = { pool, config };
    try {
      await runMigrations(pool);
      await app.register(cookie);
      app.setReplySerializer(apiJson);
      installErrorHandler(app);
      registerAuthRoutes(app, context);
      registerSessionRoutes(app, context);
      registerClientAuthRoutes(app, context);
      registerAdminInvitesRoutes(app, context);
      registerAdminRoutes(app, context);
      registerWorkspaceRoutes(app, context);
      registerClientsRoutes(app, context);
      registerAgencyAuthRoutes(app, context);
      registerAgencyConsoleRoutes(app, context, resolver);
      registerAgencyPasskeyRoutes(app, context);
      app.get('/fixture/access', (request) => extractAccessContext(request, context));

      const hash = await hashPassword('fixture password');
      await pool.query(
        "INSERT INTO workspaces(id,slug,display_name) VALUES ('tenant-a','tenant-a','Tenant A')",
      );
      await pool.query(
        "INSERT INTO workspace_branding(workspace_id,display_name) VALUES ('tenant-a','Tenant A')",
      );
      await pool.query(
        "INSERT INTO tenant_users(id,workspace_id,email,password_hash,status) VALUES ('staff-a','tenant-a','staff@example.test',$1,'active')",
        [hash],
      );
      await pool.query(
        "INSERT INTO tenant_user_roles(tenant_user_id,role) VALUES ('staff-a','owner')",
      );
      await pool.query(
        "INSERT INTO tenant_clients(id,workspace_id,name,slug) VALUES ('client-a','tenant-a','Client A','client-a')",
      );
      await pool.query(
        "INSERT INTO tenant_client_users(id,workspace_id,tenant_client_id,email,password_hash,status) VALUES ('customer-a','tenant-a','client-a','customer@example.test',$1,'active')",
        [hash],
      );
      await pool.query(
        "INSERT INTO tenant_client_user_roles(tenant_client_user_id,role) VALUES ('customer-a','client')",
      );

      const inject = (options: Parameters<typeof app.inject>[0]) => app.inject(options);
      const cookieFor = (response: Awaited<ReturnType<typeof app.inject>>, name: string) => {
        const found = response.cookies.find((entry) => entry.name === name);
        return found ? `${found.name}=${found.value}` : '';
      };

      // Tenant staff and client login remain workspace-scoped.
      const staffLogin = await inject({
        method: 'POST',
        url: '/api/auth/session/login',
        headers: { host: 'tenant-a.business.example' },
        payload: { email: 'staff@example.test', password: 'fixture password' },
      });
      assert.equal(staffLogin.statusCode, 200, staffLogin.body);
      assert.equal(staffLogin.json().audience, 'tenant');
      const staffCookie = cookieFor(staffLogin, config.session_cookie_name);
      assert.ok(staffCookie);
      const staffWorkspace = await inject({
        method: 'GET',
        url: '/api/workspace',
        headers: { host: 'tenant-a.business.example', cookie: staffCookie },
      });
      assert.equal(staffWorkspace.statusCode, 200, staffWorkspace.body);

      const clientLogin = await inject({
        method: 'POST',
        url: '/api/auth/session/login',
        headers: { host: 'tenant-a.business.example' },
        payload: { email: 'customer@example.test', password: 'fixture password' },
      });
      assert.equal(clientLogin.statusCode, 200, clientLogin.body);
      assert.equal(clientLogin.json().audience, 'client');

      // Agency signup is public and returns a local verification link without Resend.
      const signup = await inject({
        method: 'POST',
        url: '/api/public/agency-signup',
        payload: {
          name: 'Acme Agency',
          email: 'owner@acme.test',
          password: 'correct horse battery staple',
        },
      });
      assert.equal(signup.statusCode, 201, signup.body);
      const signupBody = signup.json();
      assert.equal(signupBody.agency.slug, 'acme-agency');
      assert.equal(signupBody.hostedDomain, 'acme-agency.agencies.example');
      assert.ok(signupBody.verificationUrl);
      const verificationToken = new URL(signupBody.verificationUrl).searchParams.get('token')!;
      assert.ok(verificationToken);

      const agencyHost = 'acme-agency.agencies.example';
      const publicContext = await inject({
        method: 'GET',
        url: '/api/public/agency-context',
        headers: { host: agencyHost },
      });
      assert.equal(publicContext.statusCode, 200, publicContext.body);
      assert.equal(publicContext.json().branding.displayName, 'Acme Agency');

      const verified = await inject({
        method: 'POST',
        url: '/api/agency/auth/verify-email',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: { token: verificationToken },
      });
      assert.equal(verified.statusCode, 200, verified.body);
      const agencyCookie = cookieFor(verified, config.agency_session_cookie_name);
      assert.ok(agencyCookie);

      const session = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: { host: agencyHost, cookie: agencyCookie },
      });
      assert.equal(session.statusCode, 200, session.body);
      assert.equal(session.json().identity.email, 'owner@acme.test');
      assert.equal(session.json().identity.role, 'owner');

      // The session belongs to the agency in its token, not the request host.
      // The browser cookie is host-only, so another host would not receive it;
      // when presented directly it must still identify only its own agency.
      const otherAgencyHost = 'other.agencies.example';
      const wrongHostSession = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: { host: otherAgencyHost, cookie: agencyCookie },
      });
      assert.equal(wrongHostSession.statusCode, 200);
      assert.equal(wrongHostSession.json().agency.agency_name, 'Acme Agency');

      const registrationOptions = await inject({
        method: 'POST',
        url: '/api/agency/auth/passkey/register/options',
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: agencyCookie,
        },
        payload: {},
      });
      assert.equal(registrationOptions.statusCode, 200, registrationOptions.body);
      assert.equal(registrationOptions.json().options.rp.id, agencyHost);
      assert.ok(registrationOptions.json().options.challenge);
      const authenticationOptions = await inject({
        method: 'POST',
        url: '/api/agency/auth/passkey/options',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: {},
      });
      assert.equal(authenticationOptions.statusCode, 200, authenticationOptions.body);
      assert.equal(authenticationOptions.json().options.rpId, agencyHost);
      assert.ok(authenticationOptions.json().flowId);
      const invalidAssertion = await inject({
        method: 'POST',
        url: '/api/agency/auth/passkey/verify',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: {
          flowId: authenticationOptions.json().flowId,
          response: { id: 'unknown-credential' },
        },
      });
      assert.equal(invalidAssertion.statusCode, 401);

      // Spoofing the forwarded host without the proxy secret falls back to the real host.
      const spoofed = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: {
          host: agencyHost,
          'x-kasitek-tenant-host': otherAgencyHost,
          cookie: agencyCookie,
        },
      });
      assert.equal(spoofed.statusCode, 200, spoofed.body);

      // Create a business and reach its workspace through the agency projection.
      const created = await inject({
        method: 'POST',
        url: '/api/agency/businesses',
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: agencyCookie,
          'idempotency-key': 'fixture-agency-business-key-0001',
        },
        payload: {
          name: 'Northstar Creative',
          adminName: 'Northstar Admin',
          adminEmail: 'client-owner@northstar.test',
          reportingTimezone: 'Africa/Johannesburg',
          primaryColor: '#123456',
        },
      });
      assert.equal(created.statusCode, 201, created.body);
      const business = created.json().business;
      assert.equal(business.displayName, 'Northstar Creative');

      const businessList = await inject({
        method: 'GET',
        url: '/api/agency/businesses',
        headers: { host: agencyHost, cookie: agencyCookie },
      });
      assert.equal(businessList.statusCode, 200, businessList.body);
      assert.equal(businessList.json().businesses.length, 1);

      const businessHost = `${business.slug}.business.example`;
      const access = await inject({
        method: 'GET',
        url: '/fixture/access',
        headers: { host: businessHost, cookie: agencyCookie },
      });
      assert.equal(access.statusCode, 200, access.body);
      assert.deepEqual(access.json(), {
        workspace_id: business.id,
        workspace_slug: business.slug,
        scopes: ['tenant:portal'],
        tenant_user_id: access.json().tenant_user_id,
        tenant_user_roles: ['owner'],
      });
      assert.ok(access.json().tenant_user_id);

      const agencyWorkspace = await inject({
        method: 'GET',
        url: '/api/workspace',
        headers: { host: businessHost, cookie: agencyCookie },
      });
      assert.equal(agencyWorkspace.statusCode, 200, agencyWorkspace.body);
      assert.deepEqual(agencyWorkspace.json().workspace.tenantUserRoles, ['owner']);

      // A second agency cannot use its session on the first agency's business host.
      const secondSignup = await inject({
        method: 'POST',
        url: '/api/public/agency-signup',
        payload: {
          name: 'Beta Agency',
          email: 'owner@beta.test',
          password: 'correct horse battery staple',
        },
      });
      assert.equal(secondSignup.statusCode, 201, secondSignup.body);
      const secondToken = new URL(secondSignup.json().verificationUrl).searchParams.get('token')!;
      const secondVerified = await inject({
        method: 'POST',
        url: '/api/agency/auth/verify-email',
        headers: { host: 'beta-agency.agencies.example', origin: 'http://beta-agency.agencies.example' },
        payload: { token: secondToken },
      });
      assert.equal(secondVerified.statusCode, 200, secondVerified.body);
      const secondCookie = cookieFor(secondVerified, config.agency_session_cookie_name);
      const crossAgency = await inject({
        method: 'GET',
        url: '/fixture/access',
        headers: { host: businessHost, cookie: secondCookie },
      });
      assert.equal(crossAgency.statusCode, 401);

      // Password login works after sign-out.
      await inject({
        method: 'POST',
        url: '/api/agency/auth/logout',
        headers: { host: agencyHost, origin: `http://${agencyHost}`, cookie: agencyCookie },
      });
      const wrongPassword = await inject({
        method: 'POST',
        url: '/api/agency/auth/password',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: { email: 'owner@acme.test', password: 'wrong password value' },
      });
      assert.equal(wrongPassword.statusCode, 401);
      const passwordLogin = await inject({
        method: 'POST',
        url: '/api/agency/auth/password',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: { email: 'owner@acme.test', password: 'correct horse battery staple' },
      });
      assert.equal(passwordLogin.statusCode, 200, passwordLogin.body);
      const passwordCookie = cookieFor(passwordLogin, config.agency_session_cookie_name);
      assert.ok(passwordCookie);

      // Magic link is single use.
      const agency = (
        await pool.query("SELECT id FROM agencies WHERE slug='acme-agency'")
      ).rows[0];
      const identity = (
        await pool.query("SELECT id FROM agency_identities WHERE email='owner@acme.test'")
      ).rows[0];
      const rawMagic = 'fixture-magic-token-value';
      await pool.query(
        `INSERT INTO agency_login_tokens(id,agency_id,identity_id,purpose,token_hash,expires_at,created_at)
         VALUES('magic-1',$1,$2,'login',$3,NOW()+INTERVAL '15 minutes',NOW())`,
        [agency.id, identity.id, hashAgencyToken(rawMagic)],
      );
      const magicVerify = await inject({
        method: 'POST',
        url: '/api/agency/auth/magic-link/verify',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: { token: rawMagic },
      });
      assert.equal(magicVerify.statusCode, 200, magicVerify.body);
      const replay = await inject({
        method: 'POST',
        url: '/api/agency/auth/magic-link/verify',
        headers: { host: agencyHost, origin: `http://${agencyHost}` },
        payload: { token: rawMagic },
      });
      assert.equal(replay.statusCode, 409);

      // Domain add and verify uses the injected resolver.
      const domain = await inject({
        method: 'POST',
        url: '/api/agency/domains',
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: passwordCookie,
        },
        payload: { domain: 'portal.acme.test' },
      });
      assert.equal(domain.statusCode, 201, domain.body);
      const domainId = domain.json().domain.id;
      // The resolver fixture expects its own token value; update the stored token to match.
      await pool.query(
        "UPDATE agency_domains SET verification_token='fixture-token' WHERE id=$1",
        [domainId],
      );
      const verifiedDomain = await inject({
        method: 'POST',
        url: `/api/agency/domains/${domainId}/verify`,
        headers: {
          host: agencyHost,
          origin: `http://${agencyHost}`,
          cookie: passwordCookie,
        },
        payload: {},
      });
      assert.equal(verifiedDomain.statusCode, 200, verifiedDomain.body);
      assert.equal(verifiedDomain.json().domain.dnsStatus, 'verified');

      // Verified custom domains resolve the agency.
      const customContext = await inject({
        method: 'GET',
        url: '/api/public/agency-context',
        headers: { host: 'portal.acme.test' },
      });
      assert.equal(customContext.statusCode, 200, customContext.body);
      assert.equal(customContext.json().agency.slug, 'acme-agency');

      // Accepting a workspace admin invite switches the browser principal from
      // the agency session to the workspace session.
      const activationUrl = created.json().adminInvite?.activationUrl as string | undefined;
      assert.ok(activationUrl);
      const inviteToken = new URL(activationUrl).searchParams.get('token');
      assert.ok(inviteToken);
      const acceptedInvite = await inject({
        method: 'POST',
        url: '/api/auth/accept-admin-invite',
        headers: {
          host: businessHost,
          origin: `http://${businessHost}`,
          cookie: passwordCookie,
        },
        payload: {
          token: inviteToken,
          password: 'client owner password',
          name: 'Northstar Admin',
        },
      });
      assert.equal(acceptedInvite.statusCode, 200, acceptedInvite.body);
      const clearedAgency = acceptedInvite.cookies.find(
        (entry) => entry.name === config.agency_session_cookie_name,
      );
      assert.ok(clearedAgency);
      assert.equal(clearedAgency.value, '');
      const tenantCookie = cookieFor(acceptedInvite, config.session_cookie_name);
      assert.ok(tenantCookie);
      const tenantSession = await inject({
        method: 'GET',
        url: '/api/auth/session',
        headers: { host: businessHost, cookie: tenantCookie },
      });
      assert.equal(tenantSession.statusCode, 200, tenantSession.body);
      assert.equal(tenantSession.json().audience, 'tenant');
      assert.equal(tenantSession.json().user.workspaceSlug, business.slug);
      assert.equal(tenantSession.json().user.email, 'client-owner@northstar.test');
      const revokedAgency = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: { host: agencyHost, cookie: passwordCookie },
      });
      assert.equal(revokedAgency.statusCode, 401);
    } finally {
      await app.close();
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
