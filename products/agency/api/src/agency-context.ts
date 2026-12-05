import type { FastifyRequest } from 'fastify';
import type { TenantContext } from './context.js';
import { forbidden, missing } from './error.js';
import { engagementUiEnabled } from './config.js';

export type AgencyContext = {
  agency_id: string;
  agency_name: string;
  agency_slug: string;
  status: string;
  display_name: string;
  logo_url: string | null;
  favicon_url: string | null;
  primary_color: string | null;
  secondary_color: string | null;
  support_email: string | null;
  hosted_domain: string | null;
  primary_domain: string | null;
  features: { engagement: boolean };
};

export function normalizeHost(host: string): string {
  return host
    .trim()
    .replace(/^(?:http:\/\/)+/, '')
    .replace(/^(?:https:\/\/)+/, '')
    .split(':')[0]!
    .trim()
    .replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/**
 * Resolve the public host for this request.
 *
 * Forwarded host headers are only trusted when the portal proxy presents the
 * shared secret. In production the secret is required, so a direct caller
 * cannot choose which agency or workspace it addresses.
 */
export function requestHost(
  request: FastifyRequest,
  context: TenantContext,
): string | undefined {
  const forwarded =
    request.headers['x-kasitek-tenant-host'] ??
    request.headers['x-forwarded-host'];
  const presented = request.headers['x-kasitek-proxy-secret'];
  const trusted = context.config.proxy_secret
    ? typeof presented === 'string' && presented === context.config.proxy_secret
    : context.config.environment !== 'production';
  const raw =
    trusted && typeof forwarded === 'string' && forwarded.trim()
      ? forwarded
      : request.headers.host;
  if (typeof raw !== 'string' || !raw.trim()) return;
  return normalizeHost(raw.trim().split(',')[0]!.trim());
}

export function hostedAgencyDomain(slug: string, base: string | null) {
  const value = base?.trim().replace(/^\.+|\.+$/g, '').toLowerCase();
  return value ? `${slug}.${value}` : null;
}

export function agencyPortalUrl(
  context: TenantContext,
  agency: { agency_slug: string; primary_domain?: string | null },
) {
  const appBase =
    context.config.app_base_url?.replace(/\/+$/, '') ?? 'http://localhost:3010';
  // In development the app runs on a non-standard port and the hosted
  // subdomain is not guaranteed to resolve. Use the working app URL instead.
  if (
    context.config.environment.toLowerCase() !== 'production' &&
    !agency.primary_domain
  )
    return appBase;
  const host =
    agency.primary_domain?.trim() ||
    hostedAgencyDomain(agency.agency_slug, context.config.agency_base_domain);
  if (!host) return appBase;
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.localhost')) {
    try {
      const app = new URL(appBase);
      return `${app.protocol}//${host}${app.port ? `:${app.port}` : ''}`;
    } catch {
      return appBase;
    }
  }
  const protocol = host.endsWith('.local') || host.startsWith('127.') || /^[0-9.]*$/.test(host)
    ? 'http'
    : 'https';
  return `${protocol}://${host}`;
}

function singleLabelUnder(host: string, base: string): string | undefined {
  const normalizedHost = host.replace(/^\.+|\.+$/g, '').toLowerCase();
  const normalizedBase = base.replace(/^\.+|\.+$/g, '').toLowerCase();
  if (
    !normalizedHost ||
    !normalizedBase ||
    normalizedHost === normalizedBase ||
    !normalizedHost.endsWith('.' + normalizedBase)
  )
    return;
  const slug = normalizedHost.slice(0, -normalizedBase.length - 1).trim();
  return slug && !slug.includes('.') ? slug : undefined;
}

async function agencyById(context: TenantContext, id: string) {
  return (
    await context.pool.query(
      `SELECT a.id AS agency_id,a.name AS agency_name,a.slug AS agency_slug,a.status,
              b.display_name,b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,
              b.support_email,
              (SELECT d.domain FROM agency_domains d
                WHERE d.agency_id=a.id AND d.is_primary AND d.dns_status='verified'
                ORDER BY d.created_at ASC LIMIT 1) AS primary_domain
       FROM agencies a
       LEFT JOIN agency_branding b ON b.agency_id=a.id
       WHERE a.id=$1 LIMIT 1`,
      [id],
    )
  ).rows[0];
}

function view(
  row: Record<string, unknown>,
  context: TenantContext,
): AgencyContext {
  if (row.status !== 'active') throw forbidden();
  const slug = String(row.agency_slug);
  return {
    agency_id: String(row.agency_id),
    agency_name: String(row.agency_name),
    agency_slug: slug,
    status: String(row.status),
    display_name: String(row.display_name ?? row.agency_name),
    logo_url: (row.logo_url as string | null) ?? null,
    favicon_url: (row.favicon_url as string | null) ?? null,
    primary_color: (row.primary_color as string | null) ?? null,
    secondary_color: (row.secondary_color as string | null) ?? null,
    support_email: (row.support_email as string | null) ?? null,
    hosted_domain: hostedAgencyDomain(slug, context.config.agency_base_domain),
    primary_domain: (row.primary_domain as string | null) ?? null,
    features: { engagement: engagementUiEnabled(context.config, slug) },
  };
}

export async function resolveAgencyFromRequest(
  request: FastifyRequest,
  context: TenantContext,
): Promise<AgencyContext> {
  const host = requestHost(request, context);
  if (host) {
    const row = (
      await context.pool.query(
        `SELECT a.id AS agency_id,a.name AS agency_name,a.slug AS agency_slug,a.status,
                b.display_name,b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,
                b.support_email,d.domain AS primary_domain
         FROM agency_domains d
         JOIN agencies a ON a.id=d.agency_id
         LEFT JOIN agency_branding b ON b.agency_id=a.id
         WHERE lower(d.domain)=lower($1) AND d.dns_status='verified'
         LIMIT 1`,
        [host],
      )
    ).rows[0];
    if (row) return view(row, context);
    if (context.config.agency_base_domain) {
      const slug = singleLabelUnder(host, context.config.agency_base_domain);
      if (slug) {
        const bySlug = (
          await context.pool.query(
            `SELECT a.id AS agency_id,a.name AS agency_name,a.slug AS agency_slug,a.status,
                    b.display_name,b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,
                    b.support_email,
                    (SELECT d.domain FROM agency_domains d
                      WHERE d.agency_id=a.id AND d.is_primary AND d.dns_status='verified'
                      ORDER BY d.created_at ASC LIMIT 1) AS primary_domain
             FROM agencies a
             LEFT JOIN agency_branding b ON b.agency_id=a.id
             WHERE a.slug=$1 LIMIT 1`,
            [slug],
          )
        ).rows[0];
        if (bySlug) return view(bySlug, context);
      }
    }
  }
  throw missing('agency not found');
}

export async function agencyContextPayload(
  request: FastifyRequest,
  context: TenantContext,
) {
  const agency = await resolveAgencyFromRequest(request, context);
  return {
    features: { engagement: engagementUiEnabled(context.config, agency.agency_slug) },
    agency: {
      id: agency.agency_id,
      name: agency.agency_name,
      slug: agency.agency_slug,
      hostedDomain: agency.hosted_domain,
      primaryDomain: agency.primary_domain,
    },
    branding: {
      displayName: agency.display_name,
      logoUrl: agency.logo_url,
      faviconUrl: agency.favicon_url,
      primaryColor: agency.primary_color,
      secondaryColor: agency.secondary_color,
      supportEmail: agency.support_email,
    },
  };
}

export async function agencyByIdOrThrow(context: TenantContext, id: string) {
  const row = await agencyById(context, id);
  if (!row) throw missing('agency not found');
  return row;
}

export async function agencyContextById(
  context: TenantContext,
  agencyId: string,
): Promise<AgencyContext> {
  const row = await agencyById(context, agencyId);
  if (!row) throw missing('agency not found');
  return view(row, context);
}
