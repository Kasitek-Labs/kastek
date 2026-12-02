import { createHash, randomBytes } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { createId } from '@paralleldrive/cuid2';
import type { TenantContext } from './context.js';
import { forbidden, unauthorized } from './error.js';

export type AgencyAuthMethod = 'password' | 'magic_link' | 'passkey';

export type AgencySession = {
  id: string;
  agency_id: string;
  agency_name: string;
  agency_slug: string;
  identity_id: string;
  email: string;
  display_name: string | null;
  role: 'owner' | 'admin' | 'member';
  auth_method: AgencyAuthMethod;
  expires_at: Date;
  last_used_at: Date;
};

export const hashAgencyToken = (token: string) =>
  createHash('sha256').update(token).digest('hex');

export const newAgencyToken = () => randomBytes(48).toString('base64url');

export function agencyCookieOptions(context: TenantContext, expiresAt?: Date) {
  return {
    path: '/',
    httpOnly: true,
    secure: context.config.session_cookie_secure,
    sameSite: 'lax' as const,
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}

export function setAgencySessionCookie(
  reply: FastifyReply,
  context: TenantContext,
  token: string,
  expiresAt: Date,
) {
  reply.setCookie(
    context.config.agency_session_cookie_name,
    token,
    agencyCookieOptions(context, expiresAt),
  );
}

export function clearAgencySessionCookie(
  reply: FastifyReply,
  context: TenantContext,
) {
  reply.setCookie(
    context.config.agency_session_cookie_name,
    '',
    { ...agencyCookieOptions(context), expires: new Date(0), maxAge: 0 },
  );
}

export function agencySessionToken(
  request: FastifyRequest,
  context: TenantContext,
): string | null {
  const value =
    request.cookies[context.config.agency_session_cookie_name]?.trim();
  return value || null;
}

export function hasAgencySessionCookie(
  request: FastifyRequest,
  context: TenantContext,
) {
  return !!agencySessionToken(request, context);
}

export async function createAgencySession(
  request: FastifyRequest,
  context: TenantContext,
  identity: { id: string; agency_id: string },
  authMethod: AgencyAuthMethod,
) {
  const token = newAgencyToken();
  const expiresAt = new Date(
    Date.now() + context.config.agency_session_absolute_days * 86400000,
  );
  await context.pool.query(
    `INSERT INTO agency_sessions(
       id,agency_id,identity_id,token_hash,auth_method,expires_at,last_used_at,
       ip_address,user_agent,created_at,updated_at
     ) VALUES($1,$2,$3,$4,$5,$6,NOW(),$7,$8,NOW(),NOW())`,
    [
      createId(),
      identity.agency_id,
      identity.id,
      hashAgencyToken(token),
      authMethod,
      expiresAt,
      request.raw.socket.remoteAddress ?? null,
      request.headers['user-agent'] ?? null,
    ],
  );
  return { token, expiresAt };
}

export async function requireAgencySession(
  request: FastifyRequest,
  context: TenantContext,
): Promise<AgencySession> {
  const token = agencySessionToken(request, context);
  if (!token) throw unauthorized();
  const idleCutoff = new Date(
    Date.now() - context.config.agency_session_idle_days * 86400000,
  );
  const row = (
    await context.pool.query(
      `SELECT s.id,s.agency_id,s.identity_id,s.auth_method,s.expires_at,s.last_used_at,
              a.name AS agency_name,a.slug AS agency_slug,a.status AS agency_status,
              i.email,i.display_name,i.role,i.status AS identity_status
       FROM agency_sessions s
       JOIN agencies a ON a.id=s.agency_id
       JOIN agency_identities i ON i.id=s.identity_id
       WHERE s.token_hash=$1 AND s.revoked_at IS NULL
         AND s.expires_at>NOW() AND s.last_used_at>$2
         AND a.status='active' AND i.status='active'
       LIMIT 1`,
      [hashAgencyToken(token), idleCutoff],
    )
  ).rows[0];
  if (!row) throw unauthorized();
  await context.pool.query(
    'UPDATE agency_sessions SET last_used_at=NOW(),updated_at=NOW() WHERE id=$1',
    [row.id],
  );
  return {
    id: row.id,
    agency_id: row.agency_id,
    agency_name: row.agency_name,
    agency_slug: row.agency_slug,
    identity_id: row.identity_id,
    email: row.email,
    display_name: row.display_name,
    role: row.role,
    auth_method: row.auth_method,
    expires_at: row.expires_at,
    last_used_at: row.last_used_at,
  };
}

export async function deleteAgencySession(
  request: FastifyRequest,
  context: TenantContext,
) {
  const token = agencySessionToken(request, context);
  if (!token) return;
  await context.pool.query(
    `UPDATE agency_sessions SET revoked_at=NOW(),updated_at=NOW()
     WHERE token_hash=$1 AND revoked_at IS NULL`,
    [hashAgencyToken(token)],
  );
}

export async function deleteAllAgencySessions(
  context: TenantContext,
  identityId: string,
) {
  await context.pool.query(
    `UPDATE agency_sessions SET revoked_at=NOW(),updated_at=NOW()
     WHERE identity_id=$1 AND revoked_at IS NULL`,
    [identityId],
  );
}

export function requireAgencyRole(
  session: AgencySession,
  roles: Array<'owner' | 'admin' | 'member'>,
) {
  if (!roles.includes(session.role)) throw forbidden();
}

/** Reject state-changing requests whose Origin is not the resolved host. */
export function requireAgencySameOrigin(
  request: FastifyRequest,
  context: TenantContext,
) {
  const origin = request.headers.origin;
  if (!origin) return;
  const expectedProtocol = context.config.session_cookie_secure ? 'https' : 'http';
  const host =
    request.headers['x-kasitek-tenant-host'] ??
    request.headers['x-forwarded-host'] ??
    request.headers.host;
  if (typeof host !== 'string' || !host.trim()) throw forbidden();
  const normalized = host.trim().split(',')[0]!.trim().toLowerCase();
  const allowed = new Set([
    `${expectedProtocol}://${normalized}`,
    `http://${normalized}`,
    `https://${normalized}`,
  ]);
  if (!allowed.has(origin)) throw forbidden();
}

export function attemptKey(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

export async function recordAgencyAttempt(
  context: TenantContext,
  agencyId: string,
  key: string,
  kind: 'password' | 'magic_link' | 'signup',
) {
  await context.pool.query(
    `INSERT INTO agency_login_attempts(agency_id,key_hash,kind,occurred_at)
     VALUES($1,$2,$3,NOW())`,
    [agencyId, key, kind],
  );
  await context.pool.query(
    `DELETE FROM agency_login_attempts WHERE occurred_at < NOW() - INTERVAL '1 day'`,
  );
}

export async function agencyRateLimited(
  context: TenantContext,
  agencyId: string,
  key: string,
  kind: 'password' | 'magic_link' | 'signup',
  limit: number,
  windowMinutes: number,
) {
  const row = (
    await context.pool.query(
      `SELECT COUNT(*) AS count FROM agency_login_attempts
       WHERE agency_id=$1 AND key_hash=$2 AND kind=$3
         AND occurred_at > NOW() - ($4 || ' minutes')::interval`,
      [agencyId, key, kind, String(windowMinutes)],
    )
  ).rows[0];
  return Number(row?.count ?? 0) >= limit;
}
