import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import { readConfig } from '../src/config.js';
import { installErrorHandler } from '../src/error.js';
import { apiJson } from '../src/json.js';
import { runMigrations } from '../src/migrate.js';
import { installPgTimestampParsers } from '../src/db.js';
import { registerAgencyAuthRoutes } from '../src/controllers/agency-auth.js';
import { registerAgencyConsoleRoutes } from '../src/controllers/agency-console.js';
import { registerAgencyAssetRoutes } from '../src/controllers/agency-assets.js';
import { registerAgencyPortalEditorRoutes } from '../src/controllers/agency-portal-editor.js';

const url = process.env.TENANT_TEST_DATABASE_URL;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2n0kAAAAASUVORK5CYII=',
  'base64',
);

function form(boundary: string, bytes: Buffer, type = 'image/png') {
  return Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="logo.png"\r\nContent-Type: ${type}\r\n\r\n`,
    ),
    bytes,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
}

function tokenFrom(value: string | undefined) {
  assert.ok(value);
  return new URL(value).searchParams.get('token')!;
}

test(
  'Agency branding assets and portal drafts keep images private until publication',
  { skip: !url },
  async () => {
    installPgTimestampParsers();
    const admin = new pg.Pool({ connectionString: url }),
      schema = `agency_assets_${randomUUID().replaceAll('-', '')}`;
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
      await app.register(multipart, { limits: { fileSize: 2 * 1024 * 1024, files: 1 } });
      app.setReplySerializer(apiJson);
      installErrorHandler(app);
      registerAgencyAuthRoutes(app, context);
      registerAgencyConsoleRoutes(app, context);
      registerAgencyAssetRoutes(app, context);
      registerAgencyPortalEditorRoutes(app, context);

      const host = 'asset-agency.agencies.example';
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
          name: 'Asset Agency',
          email: 'owner@asset.test',
          password: 'correct horse battery staple',
        },
      });
      assert.equal(signup.statusCode, 201, signup.body);
      const verified = await inject({
        method: 'POST',
        url: '/api/agency/auth/verify-email',
        headers: { host, origin },
        payload: { token: tokenFrom(signup.json().verificationUrl) },
      });
      assert.equal(verified.statusCode, 200, verified.body);
      const ownerCookie = cookieFor(verified, config.agency_session_cookie_name);

      const boundary = `----asset-${randomUUID()}`;
      const upload = await inject({
        method: 'POST',
        url: '/api/agency/branding/logo',
        headers: {
          host,
          origin,
          cookie: ownerCookie,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: form(boundary, PNG),
      });
      assert.equal(upload.statusCode, 200, upload.body);
      const logoUrl = upload.json().url as string;
      assert.match(logoUrl, /^\/api\/tenant\/api\/public\/brand-assets\//);

      const asset = await inject({
        method: 'GET',
        url: logoUrl.replace(/^\/api\/tenant/, ''),
        headers: { host },
      });
      assert.equal(asset.statusCode, 200, asset.body);
      assert.match(asset.headers['content-type'] as string, /^image\/png/);
      assert.equal(asset.rawPayload.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

      const stored = await pool.query(
        "SELECT size,storage_key,bytes FROM brand_assets WHERE mime_type='image/png' ORDER BY created_at LIMIT 1",
      );
      assert.equal(Number(stored.rows[0].size), PNG.length);
      assert.equal(stored.rows[0].storage_key, null);
      assert.ok(stored.rows[0].bytes);

      const business = await inject({
        method: 'POST',
        url: '/api/agency/businesses',
        headers: {
          host,
          origin,
          cookie: ownerCookie,
          'idempotency-key': 'asset-business-request-0001',
        },
        payload: { name: 'Asset Client', adminName: 'Asset Admin', adminEmail: 'client-admin@asset.test', reportingTimezone: 'UTC' },
      });
      assert.equal(business.statusCode, 201, business.body);
      const businessId = business.json().business.id as string;
      assert.equal(business.json().business.primaryContact.email, 'client-admin@asset.test');
      assert.equal(business.json().business.invite.state, 'pending');
      assert.equal(business.json().adminInvite.email, 'client-admin@asset.test');
      assert.ok(business.json().adminInvite.activationUrl);
      const resent = await inject({
        method: 'POST', url: `/api/agency/businesses/${businessId}/invite`, headers: { host, origin, cookie: ownerCookie },
      });
      assert.equal(resent.statusCode, 200, resent.body);
      assert.equal(resent.json().adminInvite.email, 'client-admin@asset.test');
      assert.ok(resent.json().adminInvite.activationUrl);

      const businessBoundary = `----business-${randomUUID()}`;
      const businessUpload = await inject({
        method: 'POST',
        url: `/api/agency/businesses/${businessId}/branding/logo`,
        headers: {
          host,
          origin,
          cookie: ownerCookie,
          'content-type': `multipart/form-data; boundary=${businessBoundary}`,
        },
        payload: form(businessBoundary, PNG),
      });
      assert.equal(businessUpload.statusCode, 200, businessUpload.body);
      assert.match(businessUpload.json().url, /^\/api\/tenant\/api\/public\/brand-assets\//);

      const badBoundary = `----bad-${randomUUID()}`;
      const badUpload = await inject({
        method: 'POST',
        url: '/api/agency/branding/logo',
        headers: {
          host,
          origin,
          cookie: ownerCookie,
          'content-type': `multipart/form-data; boundary=${badBoundary}`,
        },
        payload: form(badBoundary, Buffer.from('not an image'), 'text/plain'),
      });
      assert.equal(badUpload.statusCode, 400);

      const anonymous = await inject({
        method: 'POST',
        url: '/api/agency/branding/logo',
        headers: {
          host,
          origin,
          'content-type': `multipart/form-data; boundary=${boundary}`,
        },
        payload: form(boundary, PNG),
      });
      assert.equal(anonymous.statusCode, 401);

      const authenticated = { host, origin, cookie: ownerCookie };
      const editorPath = '/api/agency/portal-editor';
      const portalPath = '/api/public/agency-portal';
      const initial = await inject({ method: 'GET', url: editorPath, headers: authenticated });
      assert.equal(initial.statusCode, 200, initial.body);
      assert.equal(initial.json().revision, 0);
      assert.equal(initial.json().published, null);
      assert.equal(initial.json().draft.logoUrl, logoUrl);
      const workspaceSlug = business.json().business.slug as string;
      const initialPortal = await inject({ method: 'GET', url: `${portalPath}?workspace=${workspaceSlug}`, headers: { host } });
      assert.equal(initialPortal.statusCode, 200, initialPortal.body);
      assert.equal(initialPortal.json().design.headline, 'Welcome to Asset Agency');
      const wrongWorkspace = await inject({ method: 'GET', url: `${portalPath}?workspace=someone-else`, headers: { host } });
      assert.equal(wrongWorkspace.statusCode, 404);

      const draftUpload = await inject({
        method: 'POST',
        url: `${editorPath}/assets`,
        headers: { ...authenticated, 'content-type': `multipart/form-data; boundary=${boundary}` },
        payload: form(boundary, PNG),
      });
      assert.equal(draftUpload.statusCode, 200, draftUpload.body);
      const coverImageUrl = draftUpload.json().url as string;
      const assetPath = coverImageUrl.replace(/^\/api\/tenant/, '');
      const draftImage = await inject({ method: 'GET', url: assetPath, headers: authenticated });
      assert.equal(draftImage.statusCode, 200);
      assert.equal(draftImage.headers['cache-control'], 'private, no-store');
      const privateImage = await inject({ method: 'GET', url: assetPath, headers: { host } });
      assert.equal(privateImage.statusCode, 404);

      const otherSignup = await inject({
        method: 'POST', url: '/api/public/agency-signup',
        payload: { name: 'Other Agency', email: 'owner@other.test', password: 'correct horse battery staple' },
      });
      assert.equal(otherSignup.statusCode, 201, otherSignup.body);
      const otherHost = 'other-agency.agencies.example';
      const otherOrigin = `http://${otherHost}`;
      const otherVerified = await inject({
        method: 'POST', url: '/api/agency/auth/verify-email', headers: { host: otherHost, origin: otherOrigin },
        payload: { token: tokenFrom(otherSignup.json().verificationUrl) },
      });
      assert.equal(otherVerified.statusCode, 200, otherVerified.body);
      const otherCookie = cookieFor(otherVerified, config.agency_session_cookie_name);
      assert.ok(otherCookie);
      const otherHeaders = { host: otherHost, origin: otherOrigin, cookie: otherCookie };
      const otherRead = await inject({ method: 'GET', url: assetPath, headers: otherHeaders });
      assert.equal(otherRead.statusCode, 404);
      const otherLink = await inject({ method: 'GET', url: `${portalPath}?workspace=${workspaceSlug}`, headers: otherHeaders });
      assert.equal(otherLink.statusCode, 404);

      const design = { ...initial.json().draft, displayName: 'Design Agency', headline: 'A new welcome', coverImageUrl };
      const otherSave = await inject({ method: 'PUT', url: editorPath, headers: otherHeaders, payload: { design, revision: 0 } });
      assert.equal(otherSave.statusCode, 400);
      const crossOriginSave = await inject({
        method: 'PUT', url: editorPath, headers: { ...authenticated, origin: otherOrigin }, payload: { design, revision: 0 },
      });
      assert.equal(crossOriginSave.statusCode, 403);
      const draft = await inject({ method: 'PUT', url: editorPath, headers: authenticated, payload: { design, revision: 0 } });
      assert.equal(draft.statusCode, 200, draft.body);
      assert.equal(draft.json().revision, 1);
      assert.equal(draft.json().published, null);
      const unpublished = await inject({ method: 'GET', url: portalPath, headers: { host } });
      assert.equal(unpublished.json().design.headline, 'Welcome to Asset Agency');
      assert.equal(unpublished.json().design.coverImageUrl, null);

      const stale = await inject({
        method: 'POST', url: `${editorPath}/publish`, headers: authenticated, payload: { design, revision: 0 },
      });
      assert.equal(stale.statusCode, 409);
      const published = await inject({
        method: 'POST', url: `${editorPath}/publish`, headers: authenticated, payload: { design, revision: 1 },
      });
      assert.equal(published.statusCode, 200, published.body);
      assert.equal(published.json().revision, 2);
      assert.deepEqual(published.json().published, design);

      const live = await inject({ method: 'GET', url: portalPath, headers: { host } });
      assert.equal(live.statusCode, 200, live.body);
      assert.deepEqual(live.json().design, design);
      const publishedImage = await inject({ method: 'GET', url: assetPath, headers: { host } });
      assert.equal(publishedImage.statusCode, 200);
      assert.deepEqual(publishedImage.rawPayload, PNG);
      assert.match(publishedImage.headers['cache-control'] as string, /^public/);

      const laterDraft = await inject({
        method: 'PUT', url: editorPath, headers: authenticated,
        payload: { design: { ...design, headline: 'Unsaved publicly' }, revision: 2 },
      });
      assert.equal(laterDraft.statusCode, 200, laterDraft.body);
      const stillLive = await inject({ method: 'GET', url: portalPath, headers: { host } });
      assert.equal(stillLive.json().design.headline, 'A new welcome');
      const unknownHost = await inject({ method: 'GET', url: portalPath, headers: { host: 'unrecognized.example' } });
      assert.equal(unknownHost.statusCode, 404);

      const archived = await inject({ method: 'POST', url: `/api/agency/businesses/${businessId}/archive`, headers: authenticated });
      assert.equal(archived.statusCode, 200, archived.body);
      const afterArchive = await inject({ method: 'GET', url: '/api/agency/businesses', headers: { host, cookie: ownerCookie } });
      assert.equal(afterArchive.statusCode, 200, afterArchive.body);
      assert.ok(afterArchive.json().businesses.every((row: { id: string }) => row.id !== businessId));
      const archivedDetail = await inject({ method: 'GET', url: `/api/agency/businesses/${businessId}`, headers: { host, cookie: ownerCookie } });
      assert.equal(archivedDetail.statusCode, 404);
    } finally {
      await app.close();
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
