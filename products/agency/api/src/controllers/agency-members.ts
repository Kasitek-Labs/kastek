import { createId } from '@paralleldrive/cuid2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { TenantContext } from '../context.js';
import { transaction } from '../db.js';
import { TenantError, bad, forbidden, missing, unauthorized } from '../error.js';
import {
  createAgencySession,
  hashAgencyToken,
  newAgencyToken,
  requireAgencyRole,
  requireAgencySameOrigin,
  requireAgencySession,
  setAgencySessionCookie,
  type AgencySession,
} from '../agency-session.js';
import {
  agencyPortalUrl,
  resolveAgencyFromRequest,
} from '../agency-context.js';
import { sendAgencyInviteEmail } from '../agency-mail.js';
import { normalizeEmail, passwordValue } from './agency-auth.js';
import { hashPassword } from './auth.js';

type AgencyRole = 'owner' | 'admin' | 'member';

const ROLES: AgencyRole[] = ['owner', 'admin', 'member'];

function roleValue(value: unknown, fallback: AgencyRole | null = null): AgencyRole {
  const role = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!role && fallback) return fallback;
  if (!ROLES.includes(role as AgencyRole)) throw bad('role must be owner, admin, or member');
  return role as AgencyRole;
}

function requireManager(session: AgencySession) {
  requireAgencyRole(session, ['owner', 'admin']);
}

function memberView(row: Record<string, unknown>) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    lastLoginAt: row.last_login_at,
    createdAt: row.created_at,
  };
}

function inviteView(row: Record<string, unknown>) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    invitedByName: row.invited_by_name ?? null,
  };
}

async function ownerCount(context: TenantContext, agencyId: string) {
  return Number(
    (
      await context.pool.query(
        "SELECT COUNT(*) AS count FROM agency_identities WHERE agency_id=$1 AND role='owner' AND status='active'",
        [agencyId],
      )
    ).rows[0]?.count ?? 0,
  );
}

async function assertCanManageTarget(
  context: TenantContext,
  actor: AgencySession,
  target: { id: string; role: AgencyRole; email: string },
  nextRole?: AgencyRole,
) {
  if (actor.role === 'admin') {
    if (target.role !== 'member' || nextRole === 'owner')
      throw forbidden();
  }
  if (target.role === 'owner' && nextRole && nextRole !== 'owner') {
    if ((await ownerCount(context, actor.agency_id)) <= 1)
      throw bad('the last owner cannot be demoted');
  }
}

async function agencyForInvite(context: TenantContext, agencyId: string) {
  const row = (
    await context.pool.query(
      `SELECT a.id,a.name,a.slug,a.status,
              b.display_name,b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,b.support_email,
              (SELECT d.domain FROM agency_domains d
                WHERE d.agency_id=a.id AND d.is_primary AND d.dns_status='verified'
                ORDER BY d.created_at ASC LIMIT 1) AS primary_domain
       FROM agencies a
       LEFT JOIN agency_branding b ON b.agency_id=a.id
       WHERE a.id=$1 LIMIT 1`,
      [agencyId],
    )
  ).rows[0];
  if (!row) throw missing('agency not found');
  return row;
}

async function inviteById(
  context: TenantContext,
  agencyId: string,
  id: string,
) {
  return (
    await context.pool.query(
      `SELECT i.id,i.agency_id,i.email,i.role,i.expires_at,i.created_at,
              p.display_name AS invited_by_name
       FROM agency_invites i
       LEFT JOIN agency_identities p ON p.id=i.invited_by_identity_id
       WHERE i.id=$1 AND i.agency_id=$2 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
       LIMIT 1`,
      [id, agencyId],
    )
  ).rows[0];
}

async function createInvite(
  context: TenantContext,
  input: {
    agencyId: string;
    email: string;
    role: AgencyRole;
    invitedByIdentityId: string;
    agencyName: string;
    supportEmail: string | null;
    inviterName: string | null;
    agencySlug: string;
    primaryDomain: string | null;
  },
) {
  const token = newAgencyToken();
  const expiresAt = new Date(
    Date.now() + context.config.invite_ttl_hours * 3600000,
  );
  const id = createId();
  await context.pool.query(
    `INSERT INTO agency_invites(
       id,agency_id,email,role,token_hash,invited_by_identity_id,expires_at,created_at
     ) VALUES($1,$2,$3,$4,$5,$6,$7,NOW())`,
    [
      id,
      input.agencyId,
      input.email,
      input.role,
      hashAgencyToken(token),
      input.invitedByIdentityId,
      expiresAt,
    ],
  );
  const url = `${agencyPortalUrl(context, {
    agency_slug: input.agencySlug,
    primary_domain: input.primaryDomain,
  })}/accept-invite?token=${encodeURIComponent(token)}`;
  let sent = false;
  try {
    sent = await sendAgencyInviteEmail(context, {
      to: input.email,
      agencyName: input.agencyName,
      supportEmail: input.supportEmail,
      inviterName: input.inviterName,
      role: input.role,
      url,
      expiresAt,
    });
  } catch {
    sent = false;
  }
  return { id, email: input.email, role: input.role, expiresAt, url, sent };
}

function audit(
  context: TenantContext,
  actor: { identity_id: string; agency_id: string },
  action: string,
  metadata: Record<string, unknown>,
) {
  return context.pool.query(
    `INSERT INTO audit_logs(
       id,workspace_id,actor_type,actor_id,action,entity_type,entity_id,metadata,created_at
     ) VALUES($1,NULL,'agency_identity',$2,$3,'agency',$4,$5,NOW())`,
    [
      createId(),
      actor.identity_id,
      action,
      actor.agency_id,
      JSON.stringify(metadata),
    ],
  );
}

export function registerAgencyMemberRoutes(
  app: FastifyInstance,
  context: TenantContext,
) {
  app.get('/api/agency/members', async (request) => {
    const session = await requireAgencySession(request, context);
    const [members, invites] = await Promise.all([
      context.pool.query(
        `SELECT id,email,display_name,role,status,last_login_at,created_at
         FROM agency_identities WHERE agency_id=$1 ORDER BY created_at ASC`,
        [session.agency_id],
      ),
      context.pool.query(
        `SELECT i.id,i.email,i.role,i.expires_at,i.created_at,
                p.display_name AS invited_by_name
         FROM agency_invites i
         LEFT JOIN agency_identities p ON p.id=i.invited_by_identity_id
         WHERE i.agency_id=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
           AND i.expires_at>NOW()
         ORDER BY i.created_at DESC`,
        [session.agency_id],
      ),
    ]);
    return {
      members: members.rows.map(memberView),
      invites: invites.rows.map(inviteView),
    };
  });

  app.post<{
    Body: { email: string; role?: string };
  }>('/api/agency/members/invites', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    requireManager(session);
    const email = normalizeEmail(request.body.email);
    const role = roleValue(request.body.role, 'member');
    if (role === 'owner' && session.role !== 'owner') throw forbidden();
    const existing = (
      await context.pool.query(
        'SELECT id FROM agency_identities WHERE agency_id=$1 AND lower(email)=lower($2) LIMIT 1',
        [session.agency_id, email],
      )
    ).rows[0];
    if (existing) throw new TenantError(409, 'that email is already a member');
    const pending = (
      await context.pool.query(
        `SELECT id FROM agency_invites WHERE agency_id=$1 AND lower(email)=lower($2)
           AND accepted_at IS NULL AND revoked_at IS NULL LIMIT 1`,
        [session.agency_id, email],
      )
    ).rows[0];
    if (pending) throw new TenantError(409, 'that email already has a pending invite');
    const agency = await agencyForInvite(context, session.agency_id);
    const created = await createInvite(context, {
      agencyId: session.agency_id,
      email,
      role,
      invitedByIdentityId: session.identity_id,
      agencyName: agency.display_name ?? agency.name,
      supportEmail: agency.support_email ?? null,
      inviterName: session.display_name,
      agencySlug: agency.slug,
      primaryDomain: agency.primary_domain ?? null,
    });
    await audit(context, session, 'agency.member.invited', { email, role });
    return reply.code(201).send({
      invite: {
        id: created.id,
        email: created.email,
        role: created.role,
        expiresAt: created.expiresAt,
        createdAt: new Date(),
        invitedByName: session.display_name,
      },
      emailSent: created.sent,
      inviteUrl:
        !created.sent && context.config.environment !== 'production'
          ? created.url
          : undefined,
    });
  });

  app.post<{ Params: { id: string } }>(
    '/api/agency/members/invites/:id/resend',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireManager(session);
      const invite = await inviteById(context, session.agency_id, request.params.id);
      if (!invite) throw missing('invite not found');
      const agency = await agencyForInvite(context, session.agency_id);
      const token = newAgencyToken();
      const expiresAt = new Date(
        Date.now() + context.config.invite_ttl_hours * 3600000,
      );
      await context.pool.query(
        `UPDATE agency_invites
         SET token_hash=$1,expires_at=$2,created_at=NOW()
         WHERE id=$3 AND agency_id=$4 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [hashAgencyToken(token), expiresAt, invite.id, session.agency_id],
      );
      const url = `${agencyPortalUrl(context, {
        agency_slug: agency.slug,
        primary_domain: agency.primary_domain ?? null,
      })}/accept-invite?token=${encodeURIComponent(token)}`;
      let sent = false;
      try {
        sent = await sendAgencyInviteEmail(context, {
          to: invite.email,
          agencyName: agency.display_name ?? agency.name,
          supportEmail: agency.support_email ?? null,
          inviterName: session.display_name,
          role: invite.role,
          url,
          expiresAt,
        });
      } catch {
        sent = false;
      }
      return {
        invite: { ...inviteView(invite), expiresAt },
        emailSent: sent,
        inviteUrl:
          !sent && context.config.environment !== 'production' ? url : undefined,
      };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/agency/members/invites/:id',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireManager(session);
      const result = await context.pool.query(
        `UPDATE agency_invites SET revoked_at=NOW()
         WHERE id=$1 AND agency_id=$2 AND accepted_at IS NULL AND revoked_at IS NULL
         RETURNING id`,
        [request.params.id, session.agency_id],
      );
      if (!result.rows[0]) throw missing('invite not found');
      await audit(context, session, 'agency.member.invite_revoked', {
        inviteId: request.params.id,
      });
      return { revoked: true };
    },
  );

  app.patch<{ Params: { id: string }; Body: { role: string } }>(
    '/api/agency/members/:id',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireManager(session);
      const role = roleValue(request.body.role);
      const target = (
        await context.pool.query(
          'SELECT id,email,role FROM agency_identities WHERE id=$1 AND agency_id=$2 LIMIT 1',
          [request.params.id, session.agency_id],
        )
      ).rows[0];
      if (!target) throw missing('member not found');
      await assertCanManageTarget(context, session, target, role);
      const updated = (
        await context.pool.query(
          `UPDATE agency_identities SET role=$1,updated_at=NOW()
           WHERE id=$2 AND agency_id=$3
           RETURNING id,email,display_name,role,status,last_login_at,created_at`,
          [role, target.id, session.agency_id],
        )
      ).rows[0];
      await audit(context, session, 'agency.member.role_changed', {
        memberId: target.id,
        email: target.email,
        role,
      });
      return { member: memberView(updated) };
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/agency/members/:id',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      requireManager(session);
      if (request.params.id === session.identity_id)
        throw bad('you cannot remove your own account');
      const target = (
        await context.pool.query(
          'SELECT id,email,role FROM agency_identities WHERE id=$1 AND agency_id=$2 LIMIT 1',
          [request.params.id, session.agency_id],
        )
      ).rows[0];
      if (!target) throw missing('member not found');
      if (target.role === 'owner' && session.role !== 'owner') throw forbidden();
      if (target.role === 'owner' && (await ownerCount(context, session.agency_id)) <= 1)
        throw bad('the last owner cannot be removed');
      if (session.role === 'admin' && target.role !== 'member') throw forbidden();
      const owned = (
        await context.pool.query(
          `SELECT 1 FROM tenant_users u
           JOIN agency_businesses b ON b.workspace_id=u.workspace_id AND b.agency_id=$1
           WHERE u.agency_identity_id=$2 LIMIT 1`,
          [session.agency_id, target.id],
        )
      ).rows[0];
      if (owned)
        throw new TenantError(
          409,
          'transfer business ownership before removing this member',
        );
      await transaction(context.pool, async (tx) => {
        await tx.query(
          'DELETE FROM agency_identities WHERE id=$1 AND agency_id=$2',
          [target.id, session.agency_id],
        );
      });
      await audit(context, session, 'agency.member.removed', {
        memberId: target.id,
        email: target.email,
      });
      return { deleted: true };
    },
  );

  app.get<{ Querystring: { token?: string } }>(
    '/api/public/agency-invite',
    async (request) => {
      const token = request.query.token?.trim();
      if (!token) throw bad('token is required');
      const row = (
        await context.pool.query(
          `SELECT i.id,i.agency_id,i.email,i.role,i.expires_at,
                  a.name AS agency_name,a.slug AS agency_slug,
                  b.display_name,b.logo_url,b.favicon_url,b.primary_color,b.secondary_color,b.support_email
           FROM agency_invites i
           JOIN agencies a ON a.id=i.agency_id
           LEFT JOIN agency_branding b ON b.agency_id=a.id
           WHERE i.token_hash=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL
             AND i.expires_at>NOW() AND a.status='active'
           LIMIT 1`,
          [hashAgencyToken(token)],
        )
      ).rows[0];
      if (!row) throw missing('invite not found');
      return {
        agency: { id: row.agency_id, name: row.agency_name, slug: row.agency_slug },
        branding: {
          displayName: row.display_name ?? row.agency_name,
          logoUrl: row.logo_url,
          faviconUrl: row.favicon_url,
          primaryColor: row.primary_color,
          secondaryColor: row.secondary_color,
          supportEmail: row.support_email,
        },
        invite: {
          email: row.email,
          role: row.role,
          expiresAt: row.expires_at,
        },
      };
    },
  );

  app.post<{
    Body: { token: string; password: string; displayName?: string };
  }>('/api/agency/auth/accept-invite', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const token =
      typeof request.body.token === 'string' ? request.body.token.trim() : '';
    if (!token) throw bad('token is required');
    const password = passwordValue(request.body.password);
    const displayName =
      typeof request.body.displayName === 'string' && request.body.displayName.trim()
        ? request.body.displayName.trim().slice(0, 120)
        : null;
    const passwordHash = await hashPassword(password);
    const result = await transaction(context.pool, async (tx) => {
      const invite = (
        await tx.query(
          `SELECT id,agency_id,email,role
           FROM agency_invites
           WHERE token_hash=$1 AND accepted_at IS NULL AND revoked_at IS NULL
             AND expires_at>NOW()
           FOR UPDATE`,
          [hashAgencyToken(token)],
        )
      ).rows[0];
      if (!invite) throw unauthorized();
      const duplicate = (
        await tx.query(
          'SELECT id FROM agency_identities WHERE agency_id=$1 AND lower(email)=lower($2) LIMIT 1',
          [invite.agency_id, invite.email],
        )
      ).rows[0];
      if (duplicate) throw new TenantError(409, 'that email is already a member');
      const identityId = createId();
      await tx.query(
        `INSERT INTO agency_identities(
           id,agency_id,email,email_verified_at,password_hash,role,status,display_name,created_at,updated_at
         ) VALUES($1,$2,$3,NOW(),$4,$5,'active',$6,NOW(),NOW())`,
        [identityId, invite.agency_id, invite.email, passwordHash, invite.role, displayName],
      );
      await tx.query(
        'UPDATE agency_invites SET accepted_at=NOW() WHERE id=$1',
        [invite.id],
      );
      return {
        identityId,
        agencyId: invite.agency_id,
        email: invite.email,
        role: invite.role,
      };
    });
    const session = await createAgencySession(
      request,
      context,
      { id: result.identityId, agency_id: result.agencyId },
      'password',
    );
    setAgencySessionCookie(reply, context, session.token, session.expiresAt);
    await audit(
      context,
      { identity_id: result.identityId, agency_id: result.agencyId },
      'agency.member.joined',
      { email: result.email, role: result.role },
    );
    const agency = await resolveAgencyFromRequest(request, context).catch(
      () => null,
    );
    return {
      agency,
      identity: {
        id: result.identityId,
        email: result.email,
        role: result.role,
        displayName,
      },
      redirect: '/app/businesses',
    };
  });
}
