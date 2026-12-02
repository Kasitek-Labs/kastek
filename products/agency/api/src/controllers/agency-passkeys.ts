import { createId } from '@paralleldrive/cuid2';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import type { TenantContext } from '../context.js';
import { bad, unauthorized } from '../error.js';
import {
  clearAgencySessionCookie,
  createAgencySession,
  requireAgencySameOrigin,
  requireAgencySession,
  setAgencySessionCookie,
} from '../agency-session.js';
import { requestHost, resolveAgencyFromRequest } from '../agency-context.js';

function webAuthnContext(request: FastifyRequest, context: TenantContext) {
  const host = requestHost(request, context);
  if (!host) throw bad('host is required for passkeys');
  const protocol = context.config.session_cookie_secure ? 'https' : 'http';
  return { rpID: host, origin: `${protocol}://${host}` };
}

async function storeChallenge(
  context: TenantContext,
  input: {
    agencyId: string;
    identityId: string | null;
    challenge: string;
    kind: 'registration' | 'authentication';
  },
) {
  const flowId = createId();
  await context.pool.query(
    `INSERT INTO agency_webauthn_challenges(
       flow_id,agency_id,identity_id,challenge,kind,expires_at,created_at
     ) VALUES($1,$2,$3,$4,$5,NOW()+INTERVAL '5 minutes',NOW())`,
    [flowId, input.agencyId, input.identityId, input.challenge, input.kind],
  );
  return flowId;
}

async function consumeChallenge(
  context: TenantContext,
  flowId: string,
  agencyId: string,
  kind: 'registration' | 'authentication',
) {
  const row = (
    await context.pool.query(
      `UPDATE agency_webauthn_challenges
       SET used_at=NOW()
       WHERE flow_id=$1 AND agency_id=$2 AND kind=$3
         AND used_at IS NULL AND expires_at>NOW()
       RETURNING identity_id,challenge`,
      [flowId, agencyId, kind],
    )
  ).rows[0];
  if (!row) throw unauthorized();
  return row as { identity_id: string | null; challenge: string };
}

export function registerAgencyPasskeyRoutes(
  app: FastifyInstance,
  context: TenantContext,
) {
  app.post('/api/agency/auth/passkey/options', async (request) => {
    requireAgencySameOrigin(request, context);
    const agency = await resolveAgencyFromRequest(request, context);
    const { rpID } = webAuthnContext(request, context);
    const options = await generateAuthenticationOptions({
      rpID,
      userVerification: 'required',
    });
    const flowId = await storeChallenge(context, {
      agencyId: agency.agency_id,
      identityId: null,
      challenge: options.challenge,
      kind: 'authentication',
    });
    return { flowId, options };
  });

  app.post<{
    Body: { flowId: string; response: AuthenticationResponseJSON };
  }>('/api/agency/auth/passkey/verify', async (request, reply) => {
    requireAgencySameOrigin(request, context);
    const agency = await resolveAgencyFromRequest(request, context);
    const flowId =
      typeof request.body.flowId === 'string' ? request.body.flowId : '';
    const response = request.body.response;
    if (!flowId || !response?.id) throw bad('passkey response is required');
    const challenge = await consumeChallenge(
      context,
      flowId,
      agency.agency_id,
      'authentication',
    );
    const { rpID, origin } = webAuthnContext(request, context);
    const credential = (
      await context.pool.query(
        `SELECT p.id,p.credential_id,p.public_key,p.counter,p.transports,
                i.id AS identity_id,i.email,i.role,i.display_name,i.status
         FROM agency_passkeys p
         JOIN agency_identities i ON i.id=p.identity_id
         WHERE p.credential_id=$1 AND i.agency_id=$2 AND i.status='active'
         LIMIT 1`,
        [response.id, agency.agency_id],
      )
    ).rows[0];
    if (!credential) throw unauthorized();
    let verified = false;
    let newCounter = Number(credential.counter);
    try {
      const result = await verifyAuthenticationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        credential: {
          id: credential.credential_id,
          publicKey: new Uint8Array(credential.public_key),
          counter: Number(credential.counter),
          transports: credential.transports ?? undefined,
        },
        requireUserVerification: true,
      });
      verified = result.verified;
      newCounter = result.authenticationInfo.newCounter;
    } catch {
      verified = false;
    }
    if (!verified) throw unauthorized();
    await context.pool.query(
      `UPDATE agency_passkeys SET counter=$1,last_used_at=NOW() WHERE id=$2`,
      [newCounter, credential.id],
    );
    await context.pool.query(
      'UPDATE agency_identities SET last_login_at=NOW(),updated_at=NOW() WHERE id=$1',
      [credential.identity_id],
    );
    const session = await createAgencySession(
      request,
      context,
      { id: credential.identity_id, agency_id: agency.agency_id },
      'passkey',
    );
    setAgencySessionCookie(reply, context, session.token, session.expiresAt);
    return {
      agency,
      identity: {
        id: credential.identity_id,
        email: credential.email,
        role: credential.role,
        displayName: credential.display_name,
      },
      redirect: '/app/businesses',
    };
  });

  app.post('/api/agency/auth/passkey/register/options', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    const agency = await resolveAgencyFromRequest(request, context);
    if (agency.agency_id !== session.agency_id) throw unauthorized();
    const { rpID } = webAuthnContext(request, context);
    const existing = (
      await context.pool.query(
        'SELECT credential_id,transports FROM agency_passkeys WHERE identity_id=$1',
        [session.identity_id],
      )
    ).rows;
    const options = await generateRegistrationOptions({
      rpName: agency.display_name,
      rpID,
      userID: new TextEncoder().encode(session.identity_id),
      userName: session.email,
      userDisplayName: session.display_name ?? session.email,
      attestationType: 'none',
      excludeCredentials: existing.map((row) => ({
        id: row.credential_id,
        transports: row.transports ?? undefined,
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
    });
    const flowId = await storeChallenge(context, {
      agencyId: agency.agency_id,
      identityId: session.identity_id,
      challenge: options.challenge,
      kind: 'registration',
    });
    return { flowId, options };
  });

  app.post<{
    Body: { flowId: string; response: RegistrationResponseJSON };
  }>('/api/agency/auth/passkey/register/verify', async (request) => {
    requireAgencySameOrigin(request, context);
    const session = await requireAgencySession(request, context);
    const agency = await resolveAgencyFromRequest(request, context);
    if (agency.agency_id !== session.agency_id) throw unauthorized();
    const flowId =
      typeof request.body.flowId === 'string' ? request.body.flowId : '';
    const response = request.body.response;
    if (!flowId || !response?.id) throw bad('passkey response is required');
    const challenge = await consumeChallenge(
      context,
      flowId,
      agency.agency_id,
      'registration',
    );
    if (challenge.identity_id !== session.identity_id) throw unauthorized();
    const { rpID, origin } = webAuthnContext(request, context);
    let registration;
    try {
      const result = await verifyRegistrationResponse({
        response,
        expectedChallenge: challenge.challenge,
        expectedOrigin: origin,
        expectedRPID: rpID,
        requireUserVerification: true,
      });
      if (!result.verified) throw unauthorized();
      registration = result.registrationInfo;
    } catch {
      throw unauthorized();
    }
    await context.pool.query(
      `INSERT INTO agency_passkeys(
         id,identity_id,credential_id,public_key,counter,transports,aaguid,rp_id,name,created_at
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
       ON CONFLICT (credential_id) DO NOTHING`,
      [
        createId(),
        session.identity_id,
        registration.credential.id,
        Buffer.from(registration.credential.publicKey),
        registration.credential.counter,
        registration.credential.transports ?? [],
        registration.aaguid,
        rpID,
        'Passkey',
      ],
    );
    return { message: 'passkey added' };
  });

  app.get('/api/agency/session/passkeys', async (request) => {
    const session = await requireAgencySession(request, context);
    return {
      passkeys: (
        await context.pool.query(
          `SELECT id,name,created_at,last_used_at,aaguid
           FROM agency_passkeys WHERE identity_id=$1 ORDER BY created_at DESC`,
          [session.identity_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        name: row.name,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        aaguid: row.aaguid,
      })),
    };
  });

  app.delete<{ Params: { id: string } }>(
    '/api/agency/session/passkeys/:id',
    async (request) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      await context.pool.query(
        'DELETE FROM agency_passkeys WHERE id=$1 AND identity_id=$2',
        [request.params.id, session.identity_id],
      );
      return { deleted: true };
    },
  );

  app.get('/api/agency/session/sessions', async (request) => {
    const session = await requireAgencySession(request, context);
    return {
      sessions: (
        await context.pool.query(
          `SELECT id,auth_method,created_at,last_used_at,expires_at,ip_address,user_agent
           FROM agency_sessions
           WHERE identity_id=$1 AND revoked_at IS NULL AND expires_at>NOW()
           ORDER BY last_used_at DESC`,
          [session.identity_id],
        )
      ).rows.map((row) => ({
        id: row.id,
        current: row.id === session.id,
        authMethod: row.auth_method,
        createdAt: row.created_at,
        lastUsedAt: row.last_used_at,
        expiresAt: row.expires_at,
        ipAddress: row.ip_address,
        userAgent: row.user_agent,
      })),
    };
  });

  app.delete<{ Params: { id: string } }>(
    '/api/agency/session/sessions/:id',
    async (request, reply) => {
      requireAgencySameOrigin(request, context);
      const session = await requireAgencySession(request, context);
      await context.pool.query(
        `UPDATE agency_sessions SET revoked_at=NOW(),updated_at=NOW()
         WHERE id=$1 AND identity_id=$2`,
        [request.params.id, session.identity_id],
      );
      if (request.params.id === session.id) {
        clearAgencySessionCookie(reply, context);
      }
      return { deleted: true };
    },
  );

}
