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
import { registerAgencyAuthRoutes } from '../src/controllers/agency-auth.js';
import { registerAgencyMemberRoutes } from '../src/controllers/agency-members.js';
import { registerAgencyConsoleRoutes } from '../src/controllers/agency-console.js';

const url = process.env.TENANT_TEST_DATABASE_URL;

function tokenFrom(url: string | undefined) {
  assert.ok(url, 'expected a development invite or verification URL');
  return new URL(url).searchParams.get('token')!;
}

test(
  'Agency members invite, accept, role enforcement and last-owner protection',
  { skip: !url },
  async () => {
    installPgTimestampParsers();
    const admin = new pg.Pool({ connectionString: url }),
      schema = `agency_members_${randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    const pool = new pg.Pool({
      connectionString: url,
      options: `-c search_path=${schema} -c timezone=UTC`,
    });
    const app = Fastify({
      logger: false,
      ajv: { customOptions: { coerceTypes: false, removeAdditional: false, useDefaults: false } },
    });
    const config = readConfig({
      TENANT_DATABASE_URL: url,
      TENANT_AGENCY_BASE_DOMAIN: 'agencies.example',
      TENANT_APP_BASE_URL: 'http://localhost:3010',
      TENANT_PROXY_SECRET: 'fixture-proxy-secret-at-least-24-bytes',
      TENANT_SESSION_COOKIE_SECURE: 'false',
      TENANT_RESEND_API_KEY: '',
    });
    const context = { pool, config };
    try {
      await runMigrations(pool);
      await app.register(cookie);
      app.setReplySerializer(apiJson);
      installErrorHandler(app);
      registerAgencyAuthRoutes(app, context);
      registerAgencyMemberRoutes(app, context);
      registerAgencyConsoleRoutes(app, context);

      const host = 'acme-agency.agencies.example';
      const origin = `http://${host}`;
      const inject = (options: Parameters<typeof app.inject>[0]) => app.inject(options);
      const cookieFor = (response: Awaited<ReturnType<typeof app.inject>>, name: string) => {
        const found = response.cookies.find((entry) => entry.name === name);
        return found ? `${found.name}=${found.value}` : '';
      };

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
      const verifyToken = tokenFrom(signup.json().verificationUrl);
      const verified = await inject({
        method: 'POST',
        url: '/api/agency/auth/verify-email',
        headers: { host, origin },
        payload: { token: verifyToken },
      });
      assert.equal(verified.statusCode, 200, verified.body);
      const ownerCookie = cookieFor(verified, config.agency_session_cookie_name);
      assert.ok(ownerCookie);

      const localDomains = await inject({
        method: 'GET',
        url: '/api/agency/domains',
        headers: { host: 'localhost:3010', cookie: ownerCookie },
      });
      assert.equal(localDomains.statusCode, 200, localDomains.body);
      assert.equal(localDomains.json().hostedDomain, host);
      assert.deepEqual(localDomains.json().domains, []);

      const inviteAdmin = await inject({
        method: 'POST',
        url: '/api/agency/members/invites',
        headers: { host, origin, cookie: ownerCookie },
        payload: { email: 'admin@acme.test', role: 'admin' },
      });
      assert.equal(inviteAdmin.statusCode, 201, inviteAdmin.body);
      assert.equal(inviteAdmin.json().invite.role, 'admin');
      const adminToken = tokenFrom(inviteAdmin.json().inviteUrl);

      const publicInvite = await inject({
        method: 'GET',
        url: `/api/public/agency-invite?token=${encodeURIComponent(adminToken)}`,
        headers: { host },
      });
      assert.equal(publicInvite.statusCode, 200, publicInvite.body);
      assert.equal(publicInvite.json().agency.name, 'Acme Agency');
      assert.equal(publicInvite.json().invite.email, 'admin@acme.test');
      assert.equal(publicInvite.json().invite.role, 'admin');

      const acceptedAdmin = await inject({
        method: 'POST',
        url: '/api/agency/auth/accept-invite',
        headers: { host, origin },
        payload: {
          token: adminToken,
          password: 'another correct horse battery staple',
          displayName: 'Admin Person',
        },
      });
      assert.equal(acceptedAdmin.statusCode, 200, acceptedAdmin.body);
      const adminCookie = cookieFor(acceptedAdmin, config.agency_session_cookie_name);
      assert.ok(adminCookie);
      const adminSession = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: { host, cookie: adminCookie },
      });
      assert.equal(adminSession.statusCode, 200, adminSession.body);
      assert.equal(adminSession.json().identity.role, 'admin');

      const inviteMember = await inject({
        method: 'POST',
        url: '/api/agency/members/invites',
        headers: { host, origin, cookie: adminCookie },
        payload: { email: 'member@acme.test', role: 'member' },
      });
      assert.equal(inviteMember.statusCode, 201, inviteMember.body);
      const memberToken = tokenFrom(inviteMember.json().inviteUrl);
      const acceptedMember = await inject({
        method: 'POST',
        url: '/api/agency/auth/accept-invite',
        headers: { host, origin },
        payload: {
          token: memberToken,
          password: 'third correct horse battery staple',
        },
      });
      assert.equal(acceptedMember.statusCode, 200, acceptedMember.body);
      const memberCookie = cookieFor(acceptedMember, config.agency_session_cookie_name);
      assert.ok(memberCookie);

      const memberInviteAttempt = await inject({
        method: 'POST',
        url: '/api/agency/members/invites',
        headers: { host, origin, cookie: memberCookie },
        payload: { email: 'other@acme.test', role: 'member' },
      });
      assert.equal(memberInviteAttempt.statusCode, 403);

      const memberBranding = await inject({
        method: 'PATCH',
        url: '/api/agency/branding',
        headers: { host, origin, cookie: memberCookie },
        payload: { displayName: 'Nope' },
      });
      assert.equal(memberBranding.statusCode, 403);
      const adminBranding = await inject({
        method: 'PATCH',
        url: '/api/agency/branding',
        headers: { host, origin, cookie: adminCookie },
        payload: { displayName: 'Acme Agency Team' },
      });
      assert.equal(adminBranding.statusCode, 200, adminBranding.body);

      const members = await inject({
        method: 'GET',
        url: '/api/agency/members',
        headers: { host, cookie: adminCookie },
      });
      assert.equal(members.statusCode, 200, members.body);
      assert.equal(members.json().members.length, 3);
      const owner = members.json().members.find((m: { role: string }) => m.role === 'owner');
      assert.ok(owner);

      const adminPromoteOwner = await inject({
        method: 'PATCH',
        url: `/api/agency/members/${owner.id}`,
        headers: { host, origin, cookie: adminCookie },
        payload: { role: 'member' },
      });
      assert.equal(adminPromoteOwner.statusCode, 403);

      const ownerDemoteSelf = await inject({
        method: 'PATCH',
        url: `/api/agency/members/${owner.id}`,
        headers: { host, origin, cookie: ownerCookie },
        payload: { role: 'member' },
      });
      assert.equal(ownerDemoteSelf.statusCode, 400);

      const member = members.json().members.find((m: { role: string }) => m.role === 'member');
      const promoted = await inject({
        method: 'PATCH',
        url: `/api/agency/members/${member.id}`,
        headers: { host, origin, cookie: ownerCookie },
        payload: { role: 'admin' },
      });
      assert.equal(promoted.statusCode, 200, promoted.body);
      assert.equal(promoted.json().member.role, 'admin');

      const removed = await inject({
        method: 'DELETE',
        url: `/api/agency/members/${member.id}`,
        headers: { host, origin, cookie: ownerCookie },
      });
      assert.equal(removed.statusCode, 200, removed.body);
      const removedSession = await inject({
        method: 'GET',
        url: '/api/agency/session',
        headers: { host, cookie: memberCookie },
      });
      assert.equal(removedSession.statusCode, 401);

      // A second agency cannot manage the first agency's members.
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
      const secondToken = tokenFrom(secondSignup.json().verificationUrl);
      const secondHost = 'beta-agency.agencies.example';
      const secondVerified = await inject({
        method: 'POST',
        url: '/api/agency/auth/verify-email',
        headers: { host: secondHost, origin: `http://${secondHost}` },
        payload: { token: secondToken },
      });
      assert.equal(secondVerified.statusCode, 200, secondVerified.body);
      const secondCookie = cookieFor(secondVerified, config.agency_session_cookie_name);
      const crossAgency = await inject({
        method: 'PATCH',
        url: `/api/agency/members/${owner.id}`,
        headers: { host: secondHost, origin: `http://${secondHost}`, cookie: secondCookie },
        payload: { role: 'member' },
      });
      assert.equal(crossAgency.statusCode, 404);
      const secondMembers = await inject({
        method: 'GET',
        url: '/api/agency/members',
        headers: { host: secondHost, cookie: secondCookie },
      });
      assert.equal(secondMembers.statusCode, 200, secondMembers.body);
      assert.equal(secondMembers.json().members.length, 1);
    } finally {
      await app.close();
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
