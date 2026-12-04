import { createId } from '@paralleldrive/cuid2';
import { createHash, randomBytes } from 'node:crypto';
import * as dns from 'node:dns/promises';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TenantContext } from '../context.js';
import { transaction } from '../db.js';
import { TenantError, bad, missing } from '../error.js';
import { createWorkspaceBase } from '../workspace-provisioning.js';
import {
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
} from '../agency-session.js';
import { hostedAgencyDomain } from '../agency-context.js';
import { issueAdminInvite } from './admin-invites.js';
import { hashPassword } from './auth.js';

export type AgencyDnsResolver = {
  resolveTxt(host: string): Promise<string[][]>;
  resolveCname(host: string): Promise<string[]>;
  resolve4(host: string): Promise<string[]>;
};

const defaultResolver: AgencyDnsResolver = {
  resolveTxt: (host) => dns.resolveTxt(host),
  resolveCname: (host) => dns.resolveCname(host),
  resolve4: (host) => dns.resolve4(host),
};

export function normalizeColor(value: string | null | undefined, name: string) {
  if (value === undefined || value === null || value === '') return null;
  const color = value.trim();
  if (!/^#[\da-fA-F]{6}$/.test(color))
    throw bad(`${name} must be a six-digit hex color`);
  return color.toLowerCase();
}

export function normalizeUrl(value: string | null | undefined, name: string) {
  if (value === undefined || value === null || value === '') return null;
  const raw = value.trim();
  if (raw.length > 2048) throw bad(`${name} is too long`);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw bad(`${name} must be a secure URL`);
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))
  )
    throw bad(`${name} must use HTTPS`);
  return url.toString();
}

export function normalizeSupportEmail(value: string | null | undefined) {
  if (value === undefined || value === null || value === '') return null;
  const email = value.trim().toLowerCase();
  if (email.length > 320 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw bad('supportEmail must be valid');
  return email;
}

function normalizeDomain(value: unknown) {
  if (typeof value !== 'string') throw bad('domain is required');
  const domain = value
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/+$/, '')
    .split('/')[0]!
    .trim();
  if (
    !domain ||
    domain.length > 253 ||
    domain.includes(' ') ||
    !domain.includes('.') ||
    !/^[a-z0-9.-]+$/.test(domain)
  )
    throw bad('domain must be a valid hostname');
  return domain;
}

export function businessName(value: unknown) {
  if (typeof value !== 'string') throw bad('name is required');
  const name = value.trim();
  if (name.length < 2 || name.length > 80)
    throw bad('name must be between 2 and 80 characters');
  return name;
}

function slugBase(name: string) {
  const slug = name
    .normalize('NFKD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42)
    .replace(/-+$/g, '');
  const reserved = new Set([
    'admin', 'agency', 'api', 'app', 'assets', 'auth', 'client', 'clients',
    'dashboard', 'health', 'kasitek', 'labs', 'login', 'localhost', 'portal',
    'register', 'settings', 'setup', 'www',
  ]);
  if (!slug) throw bad('name must include letters or numbers');
  return reserved.has(slug) ? `${slug}-business` : slug;
}

function chooseSlug(base: string, attempt: number) {
  if (attempt === 0) return base;
  const suffix = randomBytes(3).toString('hex');
  return `${base.slice(0, 41 - suffix.length)}-${suffix}`;
}

function normalizeReportingTimezone(value: string | undefined) {
  const timezone = value?.trim() || 'UTC';
  if (Buffer.byteLength(timezone) > 64 || !/^[A-Za-z0-9/_+\-]+$/.test(timezone))
    throw bad('reportingTimezone must be a valid timezone identifier');
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format();
  } catch {
    throw bad('reportingTimezone must be a valid timezone identifier');
  }
  return timezone;
}

function requestFingerprint(
  name: string,
  reportingTimezone: string,
  primaryColor: string | null,
  adminName: string,
  adminEmail: string,
) {
  const payload = JSON.stringify({ name, reportingTimezone, primaryColor, adminName, adminEmail });
  return createHash('sha256').update(payload).digest('hex');
}

function clientAdminEmail(value: unknown) {
  if (typeof value !== 'string' || !value.trim()) throw bad('client admin email is required');
  const email = normalizeSupportEmail(value);
  if (!email) throw bad('client admin email is required');
  return email;
}

function clientAdminName(value: unknown, email: string) {
  if (value === undefined || value === null) return email.split('@')[0]!.slice(0, 120);
  if (typeof value !== 'string') throw bad('client admin name must be text');
  const name = value.trim();
  if (name.length < 2 || name.length > 120) throw bad('client admin name must be between 2 and 120 characters');
  return name;
}

export async function ownedBusiness(
  context: TenantContext,
  agencyId: string,
  id: string,
) {
  const row = (
    await context.pool.query(
      `SELECT w.id,w.slug,w.display_name,w.status,w.created_at,
              b.primary_color,b.secondary_color,b.logo_url,
              m.primary_contact_user_id AS primary_contact_id,
              u.name AS primary_contact_name,u.email AS primary_contact_email,
              i.id AS invite_id,i.email AS invite_email,i.accepted_at AS invite_accepted_at,
              i.revoked_at AS invite_revoked_at,i.expires_at AS invite_expires_at,i.created_at AS invite_created_at,
              (SELECT COUNT(*) FROM tenant_users u2
                WHERE u2.workspace_id=w.id AND u2.agency_identity_id IS NULL) AS staff_count,
              (SELECT COUNT(*) FROM tenant_clients c
                WHERE c.workspace_id=w.id AND c.status='active') AS client_count
       FROM agency_businesses m
       JOIN workspaces w ON w.id=m.workspace_id
       LEFT JOIN workspace_branding b ON b.workspace_id=w.id
       LEFT JOIN tenant_users u ON u.id=m.primary_contact_user_id
       LEFT JOIN LATERAL (
         SELECT id,email,accepted_at,revoked_at,expires_at,created_at
         FROM tenant_user_invites
         WHERE workspace_id=w.id AND tenant_user_id=m.primary_contact_user_id
         ORDER BY created_at DESC LIMIT 1
       ) i ON true
       WHERE m.agency_id=$1 AND (w.id=$2 OR w.slug=$2) AND w.status='active'
       LIMIT 1`,
      [agencyId, id],
    )
  ).rows[0];
  if (!row) throw missing('business not found');
  return row;
}

function businessView(row: Record<string, unknown>) {
  return {
    id: row.id,
    slug: row.slug,
    portalPath: `/portal/${String(row.slug)}`,
    displayName: row.display_name,
    status: row.status,
    createdAt: row.created_at,
    branding: {
      primaryColor: row.primary_color ?? null,
      secondaryColor: row.secondary_color ?? null,
      logoUrl: row.logo_url ?? null,
    },
    ...(row.primary_contact_id
      ? { primaryContact: { id: row.primary_contact_id, name: row.primary_contact_name, email: row.primary_contact_email } }
      : {}),
    ...(row.invite_id
      ? { invite: {
          email: row.invite_email,
          state: row.invite_accepted_at ? "accepted" : row.invite_revoked_at ? "revoked"
            : new Date(String(row.invite_expires_at)).getTime() <= Date.now() ? "expired" : "pending",
          sentAt: row.invite_created_at,
          expiresAt: row.invite_expires_at,
        } }
      : {}),
    ...(row.staff_count !== undefined
      ? { staffCount: Number(row.staff_count) }
      : {}),
    ...(row.client_count !== undefined
      ? { clientCount: Number(row.client_count) }
      : {}),
  };
}

async function createBusiness(
  request: FastifyRequest,
  context: TenantContext,
  agencyId: string,
  identityId: string,
  identityEmail: string,
  identityName: string | null,
  name: string,
  reportingTimezone: string,
  initialPrimaryColor: string | null,
  adminName: string,
  adminEmail: string,
) {
  const rawKey = request.headers['idempotency-key'];
  if (typeof rawKey !== 'string' || rawKey.length < 16 || rawKey.length > 100)
    throw bad('Idempotency-Key header is required');
  const base = slugBase(name);
  const fingerprint = requestFingerprint(
    name,
    reportingTimezone,
    initialPrimaryColor,
    adminName,
    adminEmail,
  );
  const time = new Date();
  return transaction(context.pool, async (tx) => {
    const agency = (
      await tx.query(
        "SELECT status FROM agencies WHERE id=$1 FOR UPDATE",
        [agencyId],
      )
    ).rows[0];
    if (!agency || agency.status !== 'active') throw bad('agency is not active');
    const existing = (
      await tx.query(
        `SELECT w.id,w.slug,w.display_name,w.status,w.created_at,
                b.primary_color,b.secondary_color,b.logo_url,r.request_fingerprint,
                m.primary_contact_user_id,u.email AS primary_contact_email
         FROM agency_business_requests r
         JOIN workspaces w ON w.id=r.workspace_id
         JOIN agency_businesses m ON m.workspace_id=w.id
         LEFT JOIN workspace_branding b ON b.workspace_id=w.id
         LEFT JOIN tenant_users u ON u.id=m.primary_contact_user_id
         WHERE r.agency_id=$1 AND r.request_key=$2 LIMIT 1`,
        [agencyId, rawKey],
      )
    ).rows[0];
    if (existing) {
      if (
        existing.request_fingerprint &&
        existing.request_fingerprint !== fingerprint
      )
        throw new TenantError(
          409,
          'Idempotency-Key was already used for a different business',
        );
      return { workspaceId: existing.id, slug: existing.slug, adminUserId: existing.primary_contact_user_id ?? null,
        adminEmail: existing.primary_contact_email ?? null, replayed: true };
    }
    const count = Number(
      (
        await tx.query(
          'SELECT COUNT(*) AS count FROM agency_businesses WHERE agency_id=$1',
          [agencyId],
        )
      ).rows[0]?.count ?? 0,
    );
    if (count >= context.config.agency_max_businesses)
      throw new TenantError(409, 'business creation limit reached');

    let workspaceId = '';
    let slug = '';
    for (let attempt = 0; attempt < 6; attempt++) {
      slug = chooseSlug(base, attempt);
      workspaceId = createId();
      const inserted = await createWorkspaceBase(
        tx,
        {
          id: workspaceId,
          slug,
          name,
          reportingTimezone,
          primaryColor: initialPrimaryColor ?? '#0f766e',
          secondaryColor: '#e0f2f1',
          createdAt: time,
        },
        { ignoreSlugConflict: true },
      );
      if (inserted) break;
      if (attempt === 5)
        throw new TenantError(409, 'unable to reserve a business URL');
    }
    const ownerUserId = createId();
    await tx.query(
      `INSERT INTO tenant_users(
         id,workspace_id,email,password_hash,name,status,agency_identity_id,created_at,updated_at
       ) VALUES($1,$2,$3,NULL,$4,'active',$5,NOW(),NOW())`,
      [ownerUserId, workspaceId, identityEmail, identityName, identityId],
    );
    await tx.query(
      `INSERT INTO tenant_user_roles(tenant_user_id,role,created_at)
       VALUES($1,'owner',NOW())`,
      [ownerUserId],
    );
    const adminUserId = createId();
    const adminPassword = await hashPassword(randomBytes(24).toString('base64url'));
    await tx.query(
      `INSERT INTO tenant_users(
         id,workspace_id,email,password_hash,name,status,agency_identity_id,created_at,updated_at
       ) VALUES($1,$2,$3,$4,$5,'pending',NULL,NOW(),NOW())`,
      [adminUserId, workspaceId, adminEmail, adminPassword, adminName],
    );
    await tx.query(
      `INSERT INTO tenant_user_roles(tenant_user_id,role,created_at)
       VALUES($1,'owner',NOW())`,
      [adminUserId],
    );
    await tx.query(
      `INSERT INTO agency_businesses(agency_id,workspace_id,created_by_identity_id,primary_contact_user_id,created_at)
       VALUES($1,$2,$3,$4,NOW())`,
      [agencyId, workspaceId, identityId, adminUserId],
    );
    await tx.query(
      `INSERT INTO agency_business_requests(
         agency_id,identity_id,request_key,workspace_id,request_fingerprint,created_at
       ) VALUES($1,$2,$3,$4,$5,NOW())`,
      [agencyId, identityId, rawKey, workspaceId, fingerprint],
    );
    await tx.query(
      `INSERT INTO audit_logs(
         id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at
       ) VALUES($1,$2,'agency_identity',$3,'business.created','workspace',$4,$5,NOW())`,
      [createId(), workspaceId, identityId, workspaceId, JSON.stringify({ slug })],
    );
    return { workspaceId, slug, adminUserId, adminEmail, replayed: false };
  });
}

function domainView(
  context: TenantContext,
  row: Record<string, unknown>,
) {
  return {
    id: row.id,
    domain: row.domain,
    isPrimary: row.is_primary,
    dnsStatus: row.dns_status,
    verifiedAt: row.verified_at,
    createdAt: row.created_at,
    verification: {
      txtName: `_kasitek-agency.${String(row.domain)}`,
      txtValue: `kasitek-agency-verify=${String(row.verification_token)}`,
      cnameTarget: context.config.portal_host_target,
    },
  };
}

async function txtVerified(
  resolver: AgencyDnsResolver,
  domain: string,
  token: string,
) {
  try {
    const records = await resolver.resolveTxt(`_kasitek-agency.${domain}`);
    return records
      .flat()
      .some((value) => value.trim() === `kasitek-agency-verify=${token}`);
  } catch {
    return false;
  }
}

async function routingVerified(
  resolver: AgencyDnsResolver,
  domain: string,
  target: string | null,
) {
  if (!target) return false;
  const expected = target.trim().toLowerCase();
  try {
    const cnames = await resolver.resolveCname(domain);
    if (cnames.some((value) => value.trim().toLowerCase() === expected))
      return true;
  } catch {}
  try {
    const [addresses, targetAddresses] = await Promise.all([
      resolver.resolve4(domain),
      resolver.resolve4(expected),
    ]);
    const targetSet = new Set(targetAddresses.map((value) => value.trim()));
    return addresses.some((value) => targetSet.has(value.trim()));
  } catch {
    return false;
  }
}

export function registerAgencyConsoleRoutes(
  app: FastifyInstance,
  context: TenantContext,
  resolver: AgencyDnsResolver = defaultResolver,
) {
  app.get('/api/agency/branding', async (request) => {
    const session = await requireAgencySession(request, context);
    const row = (
      await context.pool.query(
        `SELECT agency_id,display_name,logo_url,favicon_url,primary_color,
                secondary_color,support_email,email_sender_name
         FROM agency_branding WHERE agency_id=$1 LIMIT 1`,
        [session.agency_id],
      )
    ).rows[0];
    return {
      branding: {
        agencyId: session.agency_id,
        displayName: row?.display_name ?? session.agency_name,
        logoUrl: row?.logo_url ?? null,
        faviconUrl: row?.favicon_url ?? null,
        primaryColor: row?.primary_color ?? null,
        secondaryColor: row?.secondary_color ?? null,
        supportEmail: row?.support_email ?? null,
        emailSenderName: row?.email_sender_name ?? null,
      },
    };
  });

  app.patch<{
    Body: {
      displayName?: string;
      logoUrl?: string | null;
      faviconUrl?: string | null;
      primaryColor?: string | null;
      secondaryColor?: string | null;
      supportEmail?: string | null;
      emailSenderName?: string | null;
    };
  }>('/api/agency/branding', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const current = (
      await context.pool.query(
        `SELECT display_name,logo_url,favicon_url,primary_color,secondary_color,
                support_email,email_sender_name
         FROM agency_branding WHERE agency_id=$1 LIMIT 1`,
        [session.agency_id],
      )
    ).rows[0];
    if (!current) throw missing('agency branding not found');
    const displayName =
      request.body.displayName === undefined
        ? String(current.display_name)
        : businessName(request.body.displayName);
    const logoUrl =
      request.body.logoUrl === undefined
        ? current.logo_url
        : normalizeUrl(request.body.logoUrl, 'logoUrl');
    const faviconUrl =
      request.body.faviconUrl === undefined
        ? current.favicon_url
        : normalizeUrl(request.body.faviconUrl, 'faviconUrl');
    const primaryColor =
      request.body.primaryColor === undefined
        ? current.primary_color
        : normalizeColor(request.body.primaryColor, 'primaryColor');
    const secondaryColor =
      request.body.secondaryColor === undefined
        ? current.secondary_color
        : normalizeColor(request.body.secondaryColor, 'secondaryColor');
    const supportEmail =
      request.body.supportEmail === undefined
        ? current.support_email
        : normalizeSupportEmail(request.body.supportEmail);
    const emailSenderName =
      request.body.emailSenderName === undefined
        ? current.email_sender_name
        : typeof request.body.emailSenderName === 'string' &&
            request.body.emailSenderName.trim()
          ? request.body.emailSenderName.trim().slice(0, 120)
          : null;
    await transaction(context.pool, async (tx) => {
      await tx.query(
        `UPDATE agency_branding
         SET display_name=$1,logo_url=$2,favicon_url=$3,primary_color=$4,
             secondary_color=$5,support_email=$6,email_sender_name=$7,updated_at=NOW()
         WHERE agency_id=$8`,
        [
          displayName,
          logoUrl,
          faviconUrl,
          primaryColor,
          secondaryColor,
          supportEmail,
          emailSenderName,
          session.agency_id,
        ],
      );
      await tx.query(
        `INSERT INTO audit_logs(
           id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at
         ) VALUES($1,NULL,'agency_identity',$2,'agency.branding.updated','agency',$3,$4,NOW())`,
        [
          createId(),
          session.identity_id,
          session.agency_id,
          JSON.stringify({ displayName }),
        ],
      );
    });
    return {
      branding: {
        agencyId: session.agency_id,
        displayName,
        logoUrl,
        faviconUrl,
        primaryColor,
        secondaryColor,
        supportEmail,
        emailSenderName,
      },
    };
  });

  app.get('/api/agency/domains', async (request) => {
    const session = await requireAgencySession(request, context);
    return {
      hostedDomain: hostedAgencyDomain(
        session.agency_slug,
        context.config.agency_base_domain,
      ),
      domains: (
        await context.pool.query(
          `SELECT id,domain,is_primary,dns_status,verified_at,verification_token,created_at
           FROM agency_domains WHERE agency_id=$1
           ORDER BY is_primary DESC,created_at ASC`,
          [session.agency_id],
        )
      ).rows.map((row) => domainView(context, row)),
      verification: {
        cnameTarget: context.config.portal_host_target,
      },
    };
  });

  app.post<{ Body: { domain: string; makePrimary?: boolean } }>(
    '/api/agency/domains',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ['owner', 'admin']);
      const domain = normalizeDomain(request.body.domain);
      const workspaceDomain = (
        await context.pool.query(
          'SELECT 1 FROM workspace_domains WHERE lower(domain)=lower($1) LIMIT 1',
          [domain],
        )
      ).rows[0];
      if (workspaceDomain)
        throw new TenantError(409, 'domain is already used by a business portal');
      const existing = (
        await context.pool.query(
          'SELECT agency_id FROM agency_domains WHERE lower(domain)=lower($1) LIMIT 1',
          [domain],
        )
      ).rows[0];
      if (existing) throw new TenantError(409, 'domain is already in use');
      const id = createId();
      const token = randomBytes(24).toString('base64url');
      const makePrimary = request.body.makePrimary === true;
      await transaction(context.pool, async (tx) => {
        if (makePrimary)
          await tx.query(
            'UPDATE agency_domains SET is_primary=FALSE,updated_at=NOW() WHERE agency_id=$1',
            [session.agency_id],
          );
        await tx.query(
          `INSERT INTO agency_domains(
             id,agency_id,domain,is_primary,dns_status,verification_token,created_at,updated_at
           ) VALUES($1,$2,$3,$4,'pending',$5,NOW(),NOW())`,
          [id, session.agency_id, domain, makePrimary, token],
        );
      });
      return reply.code(201).send({
        domain: domainView(context, {
          id,
          domain,
          is_primary: makePrimary,
          dns_status: 'pending',
          verified_at: null,
          verification_token: token,
          created_at: new Date(),
        }),
      });
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/agency/domains/:id/verify',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ['owner', 'admin']);
      const row = (
        await context.pool.query(
          `SELECT id,domain,verification_token FROM agency_domains
           WHERE id=$1 AND agency_id=$2 LIMIT 1`,
          [request.params.id, session.agency_id],
        )
      ).rows[0];
      if (!row) throw missing('domain not found');
      const ownsDomain = await txtVerified(
        resolver,
        row.domain,
        row.verification_token,
      );
      const routes = ownsDomain
        ? await routingVerified(
            resolver,
            row.domain,
            context.config.portal_host_target,
          )
        : false;
      const status = ownsDomain && routes ? 'verified' : ownsDomain ? 'misconfigured' : 'pending';
      await context.pool.query(
        `UPDATE agency_domains
         SET dns_status=$1,verified_at=CASE WHEN $1='verified' THEN NOW() ELSE NULL END,updated_at=NOW()
         WHERE id=$2 AND agency_id=$3`,
        [status, row.id, session.agency_id],
      );
      return {
        domain: domainView(context, {
          ...row,
          is_primary: false,
          dns_status: status,
          verified_at: status === 'verified' ? new Date() : null,
          created_at: new Date(),
        }),
        ownsDomain,
        routes,
      };
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/agency/domains/:id/primary',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ['owner', 'admin']);
      const row = (
        await context.pool.query(
          `SELECT id,dns_status FROM agency_domains WHERE id=$1 AND agency_id=$2 LIMIT 1`,
          [request.params.id, session.agency_id],
        )
      ).rows[0];
      if (!row) throw missing('domain not found');
      if (row.dns_status !== 'verified')
        throw new TenantError(409, 'verify the domain before making it primary');
      await transaction(context.pool, async (tx) => {
        await tx.query(
          'UPDATE agency_domains SET is_primary=FALSE,updated_at=NOW() WHERE agency_id=$1',
          [session.agency_id],
        );
        await tx.query(
          'UPDATE agency_domains SET is_primary=TRUE,updated_at=NOW() WHERE id=$1 AND agency_id=$2',
          [request.params.id, session.agency_id],
        );
      });
      return { primary: request.params.id };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/agency/domains/:id',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireAgencyRole(session, ['owner', 'admin']);
      await context.pool.query(
        'DELETE FROM agency_domains WHERE id=$1 AND agency_id=$2',
        [request.params.id, session.agency_id],
      );
      return { deleted: true };
    },
  );

  app.get('/api/agency/businesses', async (request) => {
    const session = await requireAgencySession(request, context);
    return {
      businesses: (
        await context.pool.query(
          `SELECT w.id,w.slug,w.display_name,w.status,w.created_at,
                  b.primary_color,b.secondary_color,b.logo_url,
                  m.primary_contact_user_id AS primary_contact_id,
                  u.name AS primary_contact_name,u.email AS primary_contact_email,
                  i.id AS invite_id,i.email AS invite_email,i.accepted_at AS invite_accepted_at,
                  i.revoked_at AS invite_revoked_at,i.expires_at AS invite_expires_at,i.created_at AS invite_created_at
           FROM agency_businesses m
           JOIN workspaces w ON w.id=m.workspace_id
           LEFT JOIN workspace_branding b ON b.workspace_id=w.id
           LEFT JOIN tenant_users u ON u.id=m.primary_contact_user_id
           LEFT JOIN LATERAL (
             SELECT id,email,accepted_at,revoked_at,expires_at,created_at
             FROM tenant_user_invites
             WHERE workspace_id=w.id AND tenant_user_id=m.primary_contact_user_id
             ORDER BY created_at DESC LIMIT 1
           ) i ON true
           WHERE m.agency_id=$1 AND w.status='active'
           ORDER BY m.created_at ASC`,
          [session.agency_id],
        )
      ).rows.map(businessView),
    };
  });

  app.post<{
    Body: { name: string; adminName?: string | null; adminEmail: string; reportingTimezone?: string; primaryColor?: string | null };
  }>('/api/agency/businesses', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const name = businessName(request.body.name);
    const adminEmail = clientAdminEmail(request.body.adminEmail);
    if (adminEmail === session.email.trim().toLowerCase())
      throw bad('Use a different email for the client admin');
    const adminName = clientAdminName(request.body.adminName, adminEmail);
    const timezone = normalizeReportingTimezone(request.body.reportingTimezone);
    const primaryColor = normalizeColor(request.body.primaryColor, 'primaryColor');
    const created = await createBusiness(
      request,
      context,
      session.agency_id,
      session.identity_id,
      session.email,
      session.display_name,
      name,
      timezone,
      primaryColor,
      adminName,
      adminEmail,
    );
    let adminInvite = null;
    if (!created.replayed && created.adminUserId) {
      try {
        const issued = await issueAdminInvite(context, created.workspaceId, created.slug, name, created.adminUserId, adminEmail);
        adminInvite = { email: adminEmail, state: issued.email_sent ? "sent" : "pending", emailSent: issued.email_sent,
          activationUrl: issued.activation_url, expiresAt: issued.expires_at };
      } catch {
        adminInvite = { email: adminEmail, state: "pending", emailSent: false, activationUrl: null, expiresAt: null, error: "INVITE_FAILED" };
      }
    }
    const business = await ownedBusiness(context, session.agency_id, created.workspaceId);
    return reply
      .code(created.replayed ? 200 : 201)
      .send({ business: businessView(business), adminInvite: adminInvite ?? (business.invite ?? null) });
  });

  app.post<{ Params: { id: string } }>('/api/agency/businesses/:id/invite', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const current = await ownedBusiness(context, session.agency_id, request.params.id);
    if (!current.primary_contact_id || !current.primary_contact_email)
      throw bad('This client has no primary contact');
    const issued = await issueAdminInvite(context, current.id, current.slug, current.display_name,
      current.primary_contact_id, current.primary_contact_email);
    const updated = await ownedBusiness(context, session.agency_id, current.id);
    return { business: businessView(updated), adminInvite: { email: current.primary_contact_email,
      state: issued.email_sent ? "sent" : "pending", emailSent: issued.email_sent,
      activationUrl: issued.activation_url, expiresAt: issued.expires_at } };
  });

  app.post<{ Params: { id: string } }>('/api/agency/businesses/:id/archive', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const current = await ownedBusiness(context, session.agency_id, request.params.id);
    await transaction(context.pool, async (tx) => {
      await tx.query("UPDATE workspaces SET status='archived',updated_at=NOW() WHERE id=$1", [current.id]);
      await tx.query("DELETE FROM tenant_sessions WHERE workspace_id=$1", [current.id]);
      await tx.query("UPDATE tenant_user_invites SET revoked_at=NOW(),updated_at=NOW() WHERE workspace_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [current.id]);
      await tx.query("UPDATE tenant_client_invites SET revoked_at=NOW(),updated_at=NOW() WHERE workspace_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL", [current.id]);
      await tx.query(
        `INSERT INTO audit_logs(id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at)
         VALUES($1,$2,'agency_identity',$3,'business.archived','workspace',$4,'{}',NOW())`,
        [createId(), current.id, session.identity_id, current.id],
      );
    });
    return { archived: true };
  });

  app.get<{ Params: { id: string } }>(
    '/api/agency/businesses/:id',
    async (request) => {
      const session = await requireAgencySession(request, context);
      const row = await ownedBusiness(
        context,
        session.agency_id,
        request.params.id,
      );
      const workspace = (
        await context.pool.query(
          'SELECT reporting_timezone FROM workspaces WHERE id=$1',
          [row.id],
        )
      ).rows[0];
      return {
        business: businessView(row),
        reportingTimezone: workspace?.reporting_timezone ?? 'UTC',
      };
    },
  );

  app.patch<{
    Params: { id: string };
    Body: {
      displayName?: string;
      primaryColor?: string | null;
      secondaryColor?: string | null;
      logoUrl?: string | null;
    };
  }>('/api/agency/businesses/:id/branding', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireAgencyRole(session, ['owner', 'admin']);
    const current = await ownedBusiness(
      context,
      session.agency_id,
      request.params.id,
    );
    const displayName =
      request.body.displayName === undefined
        ? String(current.display_name)
        : businessName(request.body.displayName);
    const primaryColor =
      request.body.primaryColor === undefined
        ? (current.primary_color as string | null)
        : normalizeColor(request.body.primaryColor, 'primaryColor');
    const secondaryColor =
      request.body.secondaryColor === undefined
        ? (current.secondary_color as string | null)
        : normalizeColor(request.body.secondaryColor, 'secondaryColor');
    const logoUrl =
      request.body.logoUrl === undefined
        ? (current.logo_url as string | null)
        : normalizeUrl(request.body.logoUrl, 'logoUrl');
    await transaction(context.pool, async (tx) => {
      await tx.query(
        'UPDATE workspaces SET display_name=$1,updated_at=NOW() WHERE id=$2',
        [displayName, current.id],
      );
      await tx.query(
        `UPDATE workspace_branding
         SET display_name=$1,primary_color=$2,secondary_color=$3,logo_url=$4,updated_at=NOW()
         WHERE workspace_id=$5`,
        [displayName, primaryColor, secondaryColor, logoUrl, current.id],
      );
      await tx.query(
        `INSERT INTO audit_logs(
           id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at
         ) VALUES($1,$2,'agency_identity',$3,'business.branding.updated','workspace',$4,$5,NOW())`,
        [
          createId(),
          current.id,
          session.identity_id,
          current.id,
          JSON.stringify({ displayName }),
        ],
      );
    });
    return {
      business: businessView(
        await ownedBusiness(context, session.agency_id, current.id),
      ),
    };
  });
}
