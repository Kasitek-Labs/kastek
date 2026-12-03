import { createId } from '@paralleldrive/cuid2';
import { randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TenantContext } from '../context.js';
import { transaction } from '../db.js';
import { bad, TenantError, unauthorized } from '../error.js';
import {
  agencyRateLimited,
  attemptKey,
  clearAgencySessionCookie,
  createAgencySession,
  deleteAgencySession,
  deleteAllAgencySessions,
  hashAgencyToken,
  newAgencyToken,
  recordAgencyAttempt,
  requireAgencySameOrigin,
  requireAgencySession,
  setAgencySessionCookie,
} from '../agency-session.js';
import {
  agencyContextById,
  agencyContextPayload,
  agencyPortalUrl,
  hostedAgencyDomain,
  requestHost,
  resolveAgencyFromRequest,
} from '../agency-context.js';
import {
  sendAgencyMagicLinkEmail,
  sendAgencyVerificationEmail,
} from '../agency-mail.js';
import { hashPassword, verifyPassword } from './auth.js';

const SIGNUP_AGENCY = 'platform';

const COMMON_PASSWORDS = new Set([
  '123456789012',
  'password1234',
  'qwertyuiop12',
  'letmein12345',
  'welcome12345',
  'admin1234567',
  'password12345',
  'iloveyou1234',
]);

export function normalizeEmail(value: unknown) {
  if (typeof value !== 'string') throw bad('email is required');
  const email = value.trim().toLowerCase();
  if (email.length > 320 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    throw bad('email must be valid');
  return email;
}

function normalizeAgencyName(value: unknown) {
  if (typeof value !== 'string') throw bad('agency name is required');
  const name = value.trim();
  if (name.length < 2 || name.length > 80)
    throw bad('agency name must be between 2 and 80 characters');
  return name;
}

export function passwordValue(value: unknown) {
  if (typeof value !== 'string') throw bad('password is required');
  const password = value.trim();
  if (password.length < 12 || password.length > 128)
    throw bad('password must be between 12 and 128 characters');
  if (COMMON_PASSWORDS.has(password.toLowerCase()))
    throw bad('choose a less common password');
  if (/^(.)\1+$/.test(password))
    throw bad('choose a less repetitive password');
  return password;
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
  if (!slug) throw bad('agency name must include letters or numbers');
  return reserved.has(slug) ? `${slug}-agency` : slug;
}

function chooseSlug(base: string, attempt: number) {
  if (attempt === 0) return base;
  const suffix = randomBytes(3).toString('hex');
  return `${base.slice(0, 41 - suffix.length)}-${suffix}`;
}

function protocolFor(host: string) {
  return host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.startsWith('127.') ||
    /^[0-9.]*$/.test(host)
    ? 'http'
    : 'https';
}

function requestPortalUrl(
  request: FastifyRequest,
  context: TenantContext,
  fallbackSlug: string,
) {
  // Development runs on localhost with a non-standard port. The normalized
  // request host drops that port, so use the configured app URL instead.
  if (context.config.environment.toLowerCase() !== 'production')
    return (
      context.config.app_base_url?.replace(/\/+$/, '') ??
      agencyPortalUrl(context, { agency_slug: fallbackSlug })
    );
  const host = requestHost(request, context);
  if (host) return `${protocolFor(host)}://${host}`;
  return agencyPortalUrl(context, { agency_slug: fallbackSlug });
}

function clientIp(request: FastifyRequest) {
  return request.raw.socket.remoteAddress ?? 'unknown';
}

async function issueToken(
  context: TenantContext,
  agencyId: string,
  identityId: string,
  purpose: 'login' | 'verify_email',
  ttlMinutes: number,
) {
  const token = newAgencyToken();
  const expiresAt = new Date(Date.now() + ttlMinutes * 60000);
  await context.pool.query(
    `INSERT INTO agency_login_tokens(
       id,agency_id,identity_id,purpose,token_hash,expires_at,created_at
     ) VALUES($1,$2,$3,$4,$5,$6,NOW())`,
    [createId(), agencyId, identityId, purpose, hashAgencyToken(token), expiresAt],
  );
  return { token, expiresAt };
}

async function consumeTokenByHash(
  context: TenantContext,
  token: string,
  purpose: 'login' | 'verify_email',
) {
  return transaction(context.pool, async (tx) => {
    const hash = hashAgencyToken(token);
    const row = (
      await tx.query(
        `SELECT agency_id,identity_id,used_at,expires_at
         FROM agency_login_tokens
         WHERE token_hash=$1 AND purpose=$2
         LIMIT 1`,
        [hash, purpose],
      )
    ).rows[0];
    if (!row?.identity_id)
      throw new TenantError(
        401,
        "This link isn't valid. Check the email and try again.",
      );
    if (row.used_at)
      throw new TenantError(
        409,
        'This link has already been used. Sign in instead.',
      );
    if (row.expires_at <= new Date())
      throw new TenantError(410, 'This link has expired. Request a new one.');
    const updated = (
      await tx.query(
        `UPDATE agency_login_tokens
         SET used_at=NOW()
         WHERE token_hash=$1 AND purpose=$2
           AND used_at IS NULL AND expires_at>NOW()
         RETURNING agency_id,identity_id`,
        [hash, purpose],
      )
    ).rows[0];
    if (!updated?.identity_id)
      throw new TenantError(
        409,
        'This link has already been used. Sign in instead.',
      );
    return {
      agency_id: updated.agency_id as string,
      identity_id: updated.identity_id as string,
    };
  });
}

async function findAgencyForLogin(
  request: FastifyRequest,
  context: TenantContext,
  email: string,
) {
  try {
    return await resolveAgencyFromRequest(request, context);
  } catch {}
  const row = (
    await context.pool.query(
      `SELECT a.id
       FROM agency_identities i
       JOIN agencies a ON a.id=i.agency_id
       WHERE lower(i.email)=lower($1) AND i.status='active' AND a.status='active'
       ORDER BY i.email_verified_at NULLS LAST, i.created_at ASC
       LIMIT 1`,
      [email],
    )
  ).rows[0];
  if (!row) return null;
  return agencyContextById(context, row.id);
}

async function identityForEmail(
  context: TenantContext,
  agencyId: string,
  email: string,
) {
  return (
    await context.pool.query(
      `SELECT id,agency_id,email,email_verified_at,password_hash,role,status,display_name
       FROM agency_identities
       WHERE agency_id=$1 AND lower(email)=lower($2) LIMIT 1`,
      [agencyId, email],
    )
  ).rows[0];
}

export function registerAgencyAuthRoutes(
  app: FastifyInstance,
  context: TenantContext,
) {
  app.get('/api/public/agency-context', async (request) =>
    agencyContextPayload(request, context),
  );

  app.post<{
    Body: { name: string; email: string; password: string; displayName?: string };
  }>('/api/public/agency-signup', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const ipKey = attemptKey(clientIp(request));
    if (
      await agencyRateLimited(context, SIGNUP_AGENCY, ipKey, 'signup', 5, 60)
    )
      return reply.code(429).send({ error: 'too many attempts' });

    const name = normalizeAgencyName(request.body.name);
    const email = normalizeEmail(request.body.email);
    const password = passwordValue(request.body.password);
    const displayName =
      typeof request.body.displayName === 'string' &&
      request.body.displayName.trim()
        ? request.body.displayName.trim().slice(0, 120)
        : null;
    const emailKey = attemptKey(email);
    if (
      await agencyRateLimited(context, SIGNUP_AGENCY, emailKey, 'signup', 5, 60)
    )
      return reply.code(429).send({ error: 'too many attempts' });

    await recordAgencyAttempt(context, SIGNUP_AGENCY, ipKey, 'signup');
    await recordAgencyAttempt(context, SIGNUP_AGENCY, emailKey, 'signup');

    const base = slugBase(name);
    const passwordHash = await hashPassword(password);
    const created = await transaction(context.pool, async (tx) => {
      let agencyId = '';
      let slug = '';
      for (let attempt = 0; attempt < 6; attempt++) {
        slug = chooseSlug(base, attempt);
        agencyId = createId();
        const inserted = (
          await tx.query(
            `INSERT INTO agencies(id,name,slug,status,created_at,updated_at)
             VALUES($1,$2,$3,'active',NOW(),NOW())
             ON CONFLICT (slug) DO NOTHING RETURNING id`,
            [agencyId, name, slug],
          )
        ).rows[0];
        if (inserted) break;
        if (attempt === 5) throw bad('unable to reserve an agency URL');
      }
      const identityId = createId();
      await tx.query(
        `INSERT INTO agency_branding(
           agency_id,display_name,primary_color,secondary_color,created_at,updated_at
         ) VALUES($1,$2,'#0f766e','#e0f2f1',NOW(),NOW())`,
        [agencyId, name],
      );
      await tx.query(
        `INSERT INTO agency_identities(
           id,agency_id,email,password_hash,role,status,display_name,created_at,updated_at
         ) VALUES($1,$2,$3,$4,'owner','active',$5,NOW(),NOW())`,
        [identityId, agencyId, email, passwordHash, displayName],
      );
      return { agencyId, identityId, slug };
    });

    const issued = await issueToken(
      context,
      created.agencyId,
      created.identityId,
      'verify_email',
      24 * 60,
    );
    const portalUrl = agencyPortalUrl(context, { agency_slug: created.slug });
    const url = `${portalUrl}/verify-email?token=${encodeURIComponent(issued.token)}`;
    let sent = false;
    try {
      sent = await sendAgencyVerificationEmail(context, {
        to: email,
        agencyName: name,
        supportEmail: null,
        url,
        expiresAt: issued.expiresAt,
      });
    } catch {
      sent = false;
    }
    return reply.code(201).send({
      agency: { id: created.agencyId, name, slug: created.slug },
      hostedDomain: hostedAgencyDomain(
        created.slug,
        context.config.agency_base_domain,
      ),
      portalUrl,
      verificationSent: sent,
      verificationUrl:
        !sent && context.config.environment !== 'production' ? url : undefined,
    });
  });

  app.post<{ Body: { email: string; slug: string } }>(
    '/api/public/agency-resend-verification',
    async (request, reply) => {
      const email = normalizeEmail(request.body.email);
      const slug =
        typeof request.body.slug === 'string'
          ? request.body.slug.trim().toLowerCase()
          : '';
      if (slug) {
        const agency = (
          await context.pool.query(
            "SELECT id,name,slug,status FROM agencies WHERE slug=$1 LIMIT 1",
            [slug],
          )
        ).rows[0];
        if (agency && agency.status === 'active') {
          const identity = await identityForEmail(context, agency.id, email);
          if (
            identity &&
            identity.status === 'active' &&
            !identity.email_verified_at
          ) {
            const issued = await issueToken(
              context,
              agency.id,
              identity.id,
              'verify_email',
              24 * 60,
            );
            const url = `${agencyPortalUrl(context, {
              agency_slug: agency.slug,
            })}/verify-email?token=${encodeURIComponent(issued.token)}`;
            try {
              await sendAgencyVerificationEmail(context, {
                to: email,
                agencyName: agency.name,
                supportEmail: null,
                url,
                expiresAt: issued.expiresAt,
              });
            } catch {}
          }
        }
      }
      return reply.code(202).send({ message: 'check your email' });
    },
  );

  app.post<{ Body: { token: string } }>(
    '/api/agency/auth/verify-email',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const token = typeof request.body.token === 'string' ? request.body.token : '';
      if (!token) throw bad('token is required');
      const consumed = await consumeTokenByHash(context, token, 'verify_email');
      const identity = (
        await context.pool.query(
          `UPDATE agency_identities
           SET email_verified_at=COALESCE(email_verified_at,NOW()),updated_at=NOW()
           WHERE id=$1 AND agency_id=$2 AND status='active'
           RETURNING id,agency_id,email,role,display_name`,
          [consumed.identity_id, consumed.agency_id],
        )
      ).rows[0];
      if (!identity) throw unauthorized();
      const agency = await agencyContextById(context, identity.agency_id);
      const session = await createAgencySession(
        request,
        context,
        { id: identity.id, agency_id: identity.agency_id },
        'magic_link',
      );
      setAgencySessionCookie(reply, context, session.token, session.expiresAt);
      return { agency, identity, redirect: '/app/businesses' };
    },
  );

  app.post<{ Body: { email: string; password: string } }>(
    '/api/agency/auth/password',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const email = normalizeEmail(request.body.email);
      const agency = await findAgencyForLogin(request, context, email);
      if (!agency) throw unauthorized();
      const password =
        typeof request.body.password === 'string' ? request.body.password : '';
      if (!password) throw unauthorized();
      const emailKey = attemptKey(email);
      const ipKey = attemptKey(clientIp(request));
      if (
        (await agencyRateLimited(context, agency.agency_id, emailKey, 'password', 5, 15)) ||
        (await agencyRateLimited(context, agency.agency_id, ipKey, 'password', 20, 15))
      )
        return reply.code(429).send({ error: 'too many attempts' });
      const identity = await identityForEmail(context, agency.agency_id, email);
      const valid =
        identity &&
        identity.status === 'active' &&
        typeof identity.password_hash === 'string' &&
        (await verifyPassword(password, identity.password_hash));
      if (!valid) {
        await recordAgencyAttempt(context, agency.agency_id, emailKey, 'password');
        await recordAgencyAttempt(context, agency.agency_id, ipKey, 'password');
        throw unauthorized();
      }
      if (!identity.email_verified_at) {
        return reply.code(403).send({ error: 'verify your email before signing in' });
      }
      await context.pool.query(
        'UPDATE agency_identities SET last_login_at=NOW(),updated_at=NOW() WHERE id=$1',
        [identity.id],
      );
      const session = await createAgencySession(
        request,
        context,
        { id: identity.id, agency_id: identity.agency_id },
        'password',
      );
      setAgencySessionCookie(reply, context, session.token, session.expiresAt);
      return {
        agency,
        identity: {
          id: identity.id,
          email: identity.email,
          role: identity.role,
          displayName: identity.display_name,
        },
      };
    },
  );

  app.post<{ Body: { email: string } }>(
    '/api/agency/auth/magic-link',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const email = normalizeEmail(request.body.email);
      const agency = await findAgencyForLogin(request, context, email);
      const emailKey = attemptKey(email);
      const ipKey = attemptKey(clientIp(request));
      if (agency) {
        if (
          (await agencyRateLimited(context, agency.agency_id, emailKey, 'magic_link', 3, 15)) ||
          (await agencyRateLimited(context, agency.agency_id, ipKey, 'magic_link', 10, 15))
        )
          return reply.code(429).send({ error: 'too many attempts' });
        await recordAgencyAttempt(context, agency.agency_id, emailKey, 'magic_link');
        await recordAgencyAttempt(context, agency.agency_id, ipKey, 'magic_link');
      }
      const identity = agency
        ? await identityForEmail(context, agency.agency_id, email)
        : null;
      if (agency && identity && identity.status === 'active') {
        const purpose = identity.email_verified_at ? 'login' : 'verify_email';
        const issued = await issueToken(
          context,
          agency.agency_id,
          identity.id,
          purpose,
          purpose === 'login' ? 15 : 24 * 60,
        );
        const base = requestPortalUrl(request, context, agency.agency_slug);
        const path = purpose === 'login' ? '/auth/magic' : '/verify-email';
        const url = `${base}${path}?token=${encodeURIComponent(issued.token)}`;
        try {
          if (purpose === 'login')
            await sendAgencyMagicLinkEmail(context, {
              to: email,
              agencyName: agency.display_name,
              supportEmail: agency.support_email,
              url,
              expiresAt: issued.expiresAt,
            });
          else
            await sendAgencyVerificationEmail(context, {
              to: email,
              agencyName: agency.display_name,
              supportEmail: agency.support_email,
              url,
              expiresAt: issued.expiresAt,
            });
        } catch {}
      }
      return reply.code(202).send({ message: 'check your email' });
    },
  );

  app.post<{ Body: { token: string } }>(
    '/api/agency/auth/magic-link/verify',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const token = typeof request.body.token === 'string' ? request.body.token : '';
      if (!token) throw bad('token is required');
      const consumed = await consumeTokenByHash(context, token, 'login');
      const identity = (
        await context.pool.query(
          `SELECT id,agency_id,email,role,display_name,status FROM agency_identities
           WHERE id=$1 AND agency_id=$2 AND status='active' LIMIT 1`,
          [consumed.identity_id, consumed.agency_id],
        )
      ).rows[0];
      if (!identity) throw unauthorized();
      await context.pool.query(
        'UPDATE agency_identities SET last_login_at=NOW(),updated_at=NOW() WHERE id=$1',
        [identity.id],
      );
      const agency = await agencyContextById(context, identity.agency_id);
      const session = await createAgencySession(
        request,
        context,
        { id: identity.id, agency_id: identity.agency_id },
        'magic_link',
      );
      setAgencySessionCookie(reply, context, session.token, session.expiresAt);
      return { agency, identity, redirect: '/app/businesses' };
    },
  );

  app.get('/api/agency/session', async (request) => {
    const session = await requireAgencySession(request, context);
    const agency = await agencyContextById(context, session.agency_id);
    const passkeys = (
      await context.pool.query(
        'SELECT COUNT(*) AS count FROM agency_passkeys WHERE identity_id=$1',
        [session.identity_id],
      )
    ).rows[0];
    return {
      agency,
      identity: {
        id: session.identity_id,
        email: session.email,
        displayName: session.display_name,
        role: session.role,
        authMethod: session.auth_method,
        passkeyCount: Number(passkeys?.count ?? 0),
      },
    };
  });

  app.patch<{ Body: { currentPassword: string; newPassword: string } }>(
    '/api/agency/session/password',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      const currentPassword =
        typeof request.body.currentPassword === 'string'
          ? request.body.currentPassword
          : '';
      const newPassword = passwordValue(request.body.newPassword);
      const identity = (
        await context.pool.query(
          'SELECT password_hash FROM agency_identities WHERE id=$1 LIMIT 1',
          [session.identity_id],
        )
      ).rows[0];
      if (
        !identity ||
        typeof identity.password_hash !== 'string' ||
        !(await verifyPassword(currentPassword, identity.password_hash))
      )
        throw unauthorized();
      const hash = await hashPassword(newPassword);
      await context.pool.query(
        'UPDATE agency_identities SET password_hash=$1,updated_at=NOW() WHERE id=$2',
        [hash, session.identity_id],
      );
      await deleteAllAgencySessions(context, session.identity_id);
      const next = await createAgencySession(
        request,
        context,
        { id: session.identity_id, agency_id: session.agency_id },
        'password',
      );
      setAgencySessionCookie(reply, context, next.token, next.expiresAt);
      return { message: 'password updated' };
    },
  );

  app.post('/api/agency/auth/logout', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    await deleteAgencySession(request, context);
    clearAgencySessionCookie(reply, context);
    return { message: 'logged out' };
  });

  app.post('/api/agency/auth/logout-all', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    await deleteAllAgencySessions(context, session.identity_id);
    clearAgencySessionCookie(reply, context);
    return { message: 'logged out everywhere' };
  });

}
