import { createId } from '@paralleldrive/cuid2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TenantContext } from '../context.js';
import { TenantError, bad, missing } from '../error.js';
import {
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
} from '../agency-session.js';
import { agencyObjectStore } from '../object-store.js';
import { ownedBusiness } from './agency-console.js';
import { transaction } from '../db.js';

const MAX_BYTES = 2 * 1024 * 1024;
const BRAND_ASSET_PATH = '/api/tenant/api/public/brand-assets/';

export function brandAssetId(url: string) {
  if (!url.startsWith(BRAND_ASSET_PATH)) return null;
  const id = url.slice(BRAND_ASSET_PATH.length);
  return /^[a-z0-9]{24}$/.test(id) ? id : null;
}

function detectMime(buffer: Buffer): string | null {
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    )
  )
    return 'image/png';
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  )
    return 'image/jpeg';
  if (
    buffer.length >= 6 &&
    ['GIF87a', 'GIF89a'].includes(buffer.subarray(0, 6).toString('ascii'))
  )
    return 'image/gif';
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  )
    return 'image/webp';
  return null;
}

function extension(mime: string) {
  if (mime === 'image/png') return 'png';
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'gif';
}

async function readImage(request: FastifyRequest) {
  if (!request.isMultipart()) throw bad('Choose an image to upload.');
  const upload = await request.file();
  if (!upload) throw bad('Choose an image to upload.');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of upload.file) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BYTES) throw bad('Image must be 2 MB or smaller.');
    chunks.push(buffer);
  }
  if (upload.file.truncated) throw bad('Image must be 2 MB or smaller.');
  const bytes = Buffer.concat(chunks);
  const mime = detectMime(bytes);
  if (!mime) throw bad('Use a PNG, JPEG, WebP, or GIF image.');
  return { bytes, mime };
}

async function storeAsset(
  context: TenantContext,
  bytes: Buffer,
  mime: string,
) {
  const id = createId();
  const store = agencyObjectStore(context);
  if (store) {
    const key = `agency/brand/${id}.${extension(mime)}`;
    await store.put(key, bytes, mime);
    await context.pool.query(
      `INSERT INTO brand_assets(id,mime_type,size,storage_key,created_at)
       VALUES($1,$2,$3,$4,NOW())`,
      [id, mime, bytes.length, key],
    );
    return store.publicUrl(key) ?? `${BRAND_ASSET_PATH}${id}`;
  }
  await context.pool.query(
    `INSERT INTO brand_assets(id,mime_type,size,bytes,created_at)
     VALUES($1,$2,$3,$4,NOW())`,
    [id, mime, bytes.length, bytes],
  );
  return `${BRAND_ASSET_PATH}${id}`;
}

function audit(
  context: TenantContext,
  session: { identity_id: string; agency_id: string },
  action: string,
  workspaceId: string | null,
  metadata: Record<string, unknown>,
) {
  return context.pool.query(
    `INSERT INTO audit_logs(
       id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at
     ) VALUES($1,$2,'agency_identity',$3,$4,$5,$6,$7,NOW())`,
    [
      createId(),
      workspaceId,
      session.identity_id,
      action,
      workspaceId ? 'workspace' : 'agency',
      workspaceId ?? session.agency_id,
      JSON.stringify(metadata),
    ],
  );
}

export function registerAgencyAssetRoutes(
  app: FastifyInstance,
  context: TenantContext,
) {
  app.post('/api/agency/portal-editor/assets', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const { bytes, mime } = await readImage(request);
    const id = createId();
    await context.pool.query(
      `INSERT INTO brand_assets(id,mime_type,size,bytes,draft_agency_id)
       VALUES($1,$2,$3,$4,$5)`,
      [id, mime, bytes.length, bytes, session.agency_id],
    );
    return { url: `${BRAND_ASSET_PATH}${id}` };
  });

  app.post('/api/agency/branding/logo', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const { bytes, mime } = await readImage(request);
    const url = await storeAsset(context, bytes, mime);
    await transaction(context.pool, async (tx) => {
      await tx.query(
        'UPDATE agency_branding SET logo_url=$1,updated_at=NOW() WHERE agency_id=$2',
        [url, session.agency_id],
      );
    });
    await audit(context, session, 'agency.branding.logo_uploaded', null, {
      url,
    });
    return { url };
  });

  app.post('/api/agency/branding/favicon', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const { bytes, mime } = await readImage(request);
    const url = await storeAsset(context, bytes, mime);
    await transaction(context.pool, async (tx) => {
      await tx.query(
        'UPDATE agency_branding SET favicon_url=$1,updated_at=NOW() WHERE agency_id=$2',
        [url, session.agency_id],
      );
    });
    await audit(context, session, 'agency.branding.favicon_uploaded', null, {
      url,
    });
    return { url };
  });

  app.post<{ Params: { id: string } }>(
    '/api/agency/businesses/:id/branding/logo',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ['owner', 'admin']);
      const business = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      const { bytes, mime } = await readImage(request);
      const url = await storeAsset(context, bytes, mime);
      await transaction(context.pool, async (tx) => {
        await tx.query(
          'UPDATE workspace_branding SET logo_url=$1,updated_at=NOW() WHERE workspace_id=$2',
          [url, business.id],
        );
      });
      await audit(
        context,
        session,
        'business.branding.logo_uploaded',
        String(business.id),
        { url },
      );
      return { url };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/public/brand-assets/:id',
    async (request, reply) => {
      const row = (
        await context.pool.query(
          `SELECT mime_type,bytes,storage_key,draft_agency_id,published_at
           FROM brand_assets WHERE id=$1 LIMIT 1`,
          [request.params.id],
        )
      ).rows[0];
      if (!row) throw missing('image not found');
      const privateDraft = row.draft_agency_id && !row.published_at;
      if (privateDraft) {
        const session = await requireAgencySession(request, context).catch((reason: unknown) => {
          if (reason instanceof TenantError && reason.status === 401) throw missing('image not found');
          throw reason;
        });
        if (session.agency_id !== row.draft_agency_id || session.role === 'member')
          throw missing('image not found');
      }
      let bytes: Buffer | null = row.bytes ? Buffer.from(row.bytes) : null;
      if (!bytes) {
        const store = agencyObjectStore(context);
        if (!store || !row.storage_key) throw missing('image not found');
        bytes = await store.get(row.storage_key);
      }
      return reply
        .header('cache-control', privateDraft ? 'private, no-store' : 'public, max-age=31536000, immutable')
        .type(row.mime_type)
        .send(bytes);
    },
  );
}
