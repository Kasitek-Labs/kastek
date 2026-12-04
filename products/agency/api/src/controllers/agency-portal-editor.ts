import type { PortalDesign, PortalEditorState } from '@kasitek-labs/contracts/agency-portal';
import { createId } from '@paralleldrive/cuid2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { PoolClient } from 'pg';
import { resolveAgencyFromRequest } from '../agency-context.js';
import {
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
  type AgencySession,
} from '../agency-session.js';
import type { TenantContext } from '../context.js';
import { transaction } from '../db.js';
import { TenantError, bad, missing } from '../error.js';
import { brandAssetId } from './agency-assets.js';
import { businessName, normalizeColor, normalizeSupportEmail, normalizeUrl } from './agency-console.js';

type DesignRow = {
  display_name: string;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  support_email: string | null;
  email_sender_name: string | null;
  draft: PortalDesign | null;
  published: PortalDesign | null;
  revision: number | null;
};

function object(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw bad(`${field} is required`);
  return value as Record<string, unknown>;
}

function text(value: unknown, field: string, limit: number) {
  if (typeof value !== 'string' || value.length > limit) throw bad(`${field} must be text up to ${limit} characters`);
  return value.trim();
}

function imageUrl(value: unknown, field: string) {
  if (value === null) return null;
  const url = text(value, field, 2048);
  return brandAssetId(url) ? url : normalizeUrl(url, field);
}

function readWriteBody(value: unknown): { design: PortalDesign; revision: number } {
  const body = object(value, 'body');
  const revision = body.revision;
  if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0 || revision >= 2147483647)
    throw bad('revision must be a non-negative integer');
  const design = object(body.design, 'design');
  const layout = design.layout;
  if (layout !== 'split' && layout !== 'centred') throw bad('layout must be split or centred');
  const primaryColor = normalizeColor(text(design.primaryColor, 'primaryColor', 7), 'primaryColor');
  const secondaryColor = normalizeColor(text(design.secondaryColor, 'secondaryColor', 7), 'secondaryColor');
  if (!primaryColor || !secondaryColor) throw bad('both brand colors are required');
  return {
    revision,
    design: {
      displayName: businessName(design.displayName),
      logoUrl: imageUrl(design.logoUrl, 'logoUrl'),
      faviconUrl: imageUrl(design.faviconUrl, 'faviconUrl'),
      primaryColor,
      secondaryColor,
      supportEmail: normalizeSupportEmail(design.supportEmail === null ? null : text(design.supportEmail, 'supportEmail', 320)),
      emailSenderName: design.emailSenderName === null ? null : text(design.emailSenderName, 'emailSenderName', 120) || null,
      headline: text(design.headline, 'headline', 120),
      welcomeMessage: text(design.welcomeMessage, 'welcomeMessage', 500),
      coverImageUrl: imageUrl(design.coverImageUrl, 'coverImageUrl'),
      layout,
      homeHeadline: text(design.homeHeadline, 'homeHeadline', 120),
      homeMessage: text(design.homeMessage, 'homeMessage', 500),
    },
  };
}

function liveDesign(row: DesignRow): PortalDesign {
  return {
    headline: `Welcome to ${row.display_name}`,
    welcomeMessage: 'Sign in to access your workspace, reports, and conversations.',
    coverImageUrl: null,
    layout: 'split',
    homeHeadline: 'Welcome back',
    homeMessage: '',
    ...row.published,
    displayName: row.display_name,
    logoUrl: row.logo_url,
    faviconUrl: row.favicon_url,
    primaryColor: row.primary_color ?? '#0f766e',
    secondaryColor: row.secondary_color ?? '#e0f2f1',
    supportEmail: row.support_email,
    emailSenderName: row.email_sender_name,
  };
}

async function loadDesign(context: TenantContext, agencyId: string): Promise<DesignRow> {
  const { rows } = await context.pool.query<DesignRow>(
    `SELECT COALESCE(b.display_name, a.name) AS display_name,
            b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,b.support_email,b.email_sender_name,
            p.draft,p.published,p.revision
       FROM agencies a
       LEFT JOIN agency_branding b ON b.agency_id=a.id
       LEFT JOIN agency_portal_designs p ON p.agency_id=a.id
      WHERE a.id=$1`,
    [agencyId],
  );
  if (!rows[0]) throw missing('agency not found');
  return rows[0];
}

async function validateAssets(tx: PoolClient, agencyId: string, design: PortalDesign, publish: boolean) {
  const ids = new Set<string>();
  for (const url of [design.logoUrl, design.faviconUrl, design.coverImageUrl]) {
    const id = url && brandAssetId(url);
    if (id) ids.add(id);
  }
  if (ids.size === 0) return;
  const { rowCount } = await tx.query(
    `SELECT id FROM brand_assets
      WHERE id=ANY($1::text[]) AND (draft_agency_id IS NULL OR draft_agency_id=$2 OR published_at IS NOT NULL)`,
    [[...ids], agencyId],
  );
  if (rowCount !== ids.size) throw bad('A portal image is unavailable. Upload it again.');
  if (publish) {
    await tx.query(
      `UPDATE brand_assets SET published_at=NOW()
        WHERE id=ANY($1::text[]) AND draft_agency_id=$2 AND published_at IS NULL`,
      [[...ids], agencyId],
    );
  }
}

async function savePortal(
  context: TenantContext,
  session: AgencySession,
  { design, revision }: ReturnType<typeof readWriteBody>,
  publish: boolean,
): Promise<PortalEditorState> {
  return transaction(context.pool, async (tx) => {
    await tx.query('SELECT id FROM agencies WHERE id=$1 FOR UPDATE', [session.agency_id]);
    const { rows: [current] } = await tx.query<{ revision: number; published: PortalDesign | null }>(
      'SELECT revision,published FROM agency_portal_designs WHERE agency_id=$1', [session.agency_id],
    );
    if ((current?.revision ?? 0) !== revision) {
      throw new TenantError(409, 'The portal has changed. Reload before saving.');
    }
    await validateAssets(tx, session.agency_id, design, publish);
    const nextRevision = revision + 1;
    const published = publish ? design : current?.published ?? null;
    if (publish) {
      await tx.query(
        `INSERT INTO agency_branding(agency_id,display_name,logo_url,favicon_url,primary_color,secondary_color,support_email,email_sender_name)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(agency_id) DO UPDATE SET display_name=EXCLUDED.display_name,logo_url=EXCLUDED.logo_url,
           favicon_url=EXCLUDED.favicon_url,primary_color=EXCLUDED.primary_color,secondary_color=EXCLUDED.secondary_color,
           support_email=EXCLUDED.support_email,email_sender_name=EXCLUDED.email_sender_name,updated_at=NOW()`,
        [session.agency_id, design.displayName, design.logoUrl, design.faviconUrl, design.primaryColor,
          design.secondaryColor, design.supportEmail, design.emailSenderName],
      );
      await tx.query(
        `INSERT INTO audit_logs(id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at)
         VALUES($1,NULL,'agency_identity',$2,'agency.portal.published','agency',$3,$4,NOW())`,
        [createId(), session.identity_id, session.agency_id, JSON.stringify({ revision: nextRevision })],
      );
    }
    await tx.query(
      `INSERT INTO agency_portal_designs(agency_id,draft,published,revision)
       VALUES($1,$2,$3,$4)
       ON CONFLICT(agency_id) DO UPDATE SET draft=EXCLUDED.draft,published=EXCLUDED.published,
          revision=EXCLUDED.revision,updated_at=NOW()`,
      [session.agency_id, JSON.stringify(design), published && JSON.stringify(published), nextRevision],
    );
    return { draft: design, published, revision: nextRevision };
  });
}

export function registerAgencyPortalEditorRoutes(app: FastifyInstance, context: TenantContext) {
  app.get('/api/agency/portal-editor', async (request, reply): Promise<PortalEditorState> => {
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    reply.header('cache-control', 'private, no-store');
    const row = await loadDesign(context, session.agency_id);
    const live = liveDesign(row);
    return { draft: row.draft ?? live, published: row.published ? live : null, revision: row.revision ?? 0 };
  });

  async function write(request: FastifyRequest, publish: boolean) {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    return savePortal(context, session, readWriteBody(request.body), publish);
  }

  app.put('/api/agency/portal-editor', { bodyLimit: 32 * 1024 }, async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    return write(request, false);
  });

  app.post('/api/agency/portal-editor/publish', { bodyLimit: 32 * 1024 }, async (request, reply) => {
    reply.header('cache-control', 'private, no-store');
    return write(request, true);
  });

  app.get<{ Querystring: { workspace?: string } }>('/api/public/agency-portal', async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const agency = await resolveAgencyFromRequest(request, context);
    const workspace = request.query.workspace;
    if (workspace !== undefined) {
      if (typeof workspace !== 'string' || !/^[a-z0-9-]{1,64}$/.test(workspace)) throw missing('portal not found');
      const { rowCount } = await context.pool.query(
        `SELECT 1 FROM agency_businesses b JOIN workspaces w ON w.id=b.workspace_id
          WHERE b.agency_id=$1 AND w.slug=$2 AND w.status='active'`,
        [agency.agency_id, workspace],
      );
      if (!rowCount) throw missing('portal not found');
    }
    return { design: liveDesign(await loadDesign(context, agency.agency_id)) };
  });
}
