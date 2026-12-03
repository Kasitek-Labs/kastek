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
  'Agency and business logos upload as files and are served from the public asset route',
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
        payload: { name: 'Asset Client', reportingTimezone: 'UTC' },
      });
      assert.equal(business.statusCode, 201, business.body);
      const businessId = business.json().business.id as string;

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
    } finally {
      await app.close();
      await pool.end();
      await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  },
);
