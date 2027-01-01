import { randomBytes } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { createId } from '@paralleldrive/cuid2';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { CoreContext } from '../context.js';
import { ApiError } from '../error.js';
import { setting, unauthorized, unavailable } from '../identity/provider.js';
import {
  CONSOLE_SESSION_PREFIX,
  sha256,
} from '../identity/session.js';
import { authenticationDeadline } from './auth.js';

interface ConsoleDiscovery {
  issuer: string;
  jwksUri: string;
  key: JWTVerifyGetKey;
  expiresAt: number;
}

const discoveryCache = new Map<string, ConsoleDiscovery>();

async function consoleVerifier(context: CoreContext): Promise<ConsoleDiscovery> {
  const issuer = setting(context, 'OIDC_ISSUER_URL').replace(/\/$/, '');
  const cached = discoveryCache.get(issuer);
  if (cached && cached.expiresAt > Date.now()) return cached;
  let discovery: Record<string, unknown>;
  try {
    const response = await fetch(`${issuer}/.well-known/openid-configuration`, {
      headers: { accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('discovery failed');
    discovery = (await response.json()) as Record<string, unknown>;
  } catch {
    throw unavailable();
  }
  const discoveredIssuer =
    typeof discovery.issuer === 'string' ? discovery.issuer.replace(/\/$/, '') : '';
  const jwksUri = typeof discovery.jwks_uri === 'string' ? discovery.jwks_uri : '';
  if (discoveredIssuer !== issuer || !jwksUri) throw unavailable();
  let parsed: URL;
  try {
    parsed = new URL(jwksUri);
  } catch {
    throw unavailable();
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw unavailable();
  const value: ConsoleDiscovery = {
    issuer,
    jwksUri,
    key: createRemoteJWKSet(parsed),
    expiresAt: Date.now() + 5 * 60_000,
  };
  discoveryCache.set(issuer, value);
  return value;
}

interface ConsoleClaims {
  sub: string;
  email: string;
  name: string | null;
  authTime: number | null;
  sid: string | null;
}

async function verifyConsoleToken(
  context: CoreContext,
  idToken: string,
): Promise<ConsoleClaims> {
  const verifier = await consoleVerifier(context);
  let payload: Record<string, unknown>;
  try {
    const verified = await jwtVerify(idToken, verifier.key, {
      issuer: verifier.issuer,
      audience: context.config.consoleOidcClientId,
      algorithms: ['RS256'],
    });
    payload = verified.payload as Record<string, unknown>;
  } catch {
    throw unauthorized();
  }
  if (typeof payload.sub !== 'string' || !payload.sub.trim()) throw unauthorized();
  if (payload.email_verified !== true) {
    throw new ApiError(403, 'forbidden', 'Verify your email before accessing your workspace');
  }
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  if (!email || !email.includes('@') || email.length > 320) throw unauthorized();
  const authTime =
    typeof payload.auth_time === 'number' && Number.isFinite(payload.auth_time)
      ? payload.auth_time
      : null;
  return {
    sub: payload.sub.trim(),
    email,
    name: typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim().slice(0, 120) : null,
    authTime,
    sid: typeof payload.sid === 'string' && payload.sid ? payload.sid : null,
  };
}

export function registerConsoleAuthRoutes(
  app: FastifyInstance,
  context: CoreContext,
): void {
  app.post('/api/auth/console/session', async (request, reply) => {
    const body = request.body as { idToken?: unknown } | null;
    if (typeof body?.idToken !== 'string' || !body.idToken.trim() || body.idToken.length > 16_384) {
      throw new ApiError(400, 'bad_request', 'Console identity token is required');
    }
    const claims = await verifyConsoleToken(context, body.idToken.trim());
    const issuer = setting(context, 'OIDC_ISSUER_URL').replace(/\/$/, '');
    const now = Date.now();
    const authTime = claims.authTime;
    const expires =
      authTime === null
        ? new Date(now + 30 * 86_400_000)
        : authenticationDeadline(authTime, now);
    const token = randomBytes(32).toString('base64url');
    const db = await context.pool.connect();
    let user: { id: string; name: string | null; email: string | null };
    try {
      await db.query('BEGIN');
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
        `${issuer}:${claims.sub}`,
      ]);
      const identity = await db.query<{ userId: string }>(
        'SELECT "userId" FROM "ExternalIdentity" WHERE issuer=$1 AND subject=$2',
        [issuer, claims.sub],
      );
      const userId = identity.rows[0]?.userId ?? createId();
      if (!identity.rows[0]) {
        try {
          await db.query(
            'INSERT INTO "User" (id,name,email,"emailVerified","createdAt","updatedAt") VALUES ($1,$2,$3,NOW(),NOW(),NOW())',
            [userId, claims.name, claims.email],
          );
        } catch {
          throw new ApiError(
            409,
            'conflict',
            'This email belongs to another identity; manage login methods in your existing account',
          );
        }
        await db.query(
          'INSERT INTO "ExternalIdentity" (issuer,subject,"userId") VALUES ($1,$2,$3)',
          [issuer, claims.sub, userId],
        );
      }
      try {
        await db.query(
          'UPDATE "User" SET email=$2,"emailVerified"=NOW(),"updatedAt"=NOW() WHERE id=$1',
          [userId, claims.email],
        );
      } catch {
        throw new ApiError(409, 'conflict', 'Email is already used by another identity');
      }
      await db.query(
        `INSERT INTO "Session" (id,"sessionToken","userId",expires,"lastActivityAt","identityCheckedAt","providerRefreshedAt","refreshToken","idToken","providerSid")
         VALUES ($1,$2,$3,$4,NOW(),NOW(),NOW(),$5,$6,$7)`,
        [
          createId(),
          sha256(token),
          userId,
          expires,
          `${CONSOLE_SESSION_PREFIX}${claims.sub}`,
          body.idToken.trim(),
          claims.sid,
        ],
      );
      const result = await db.query<{ id: string; name: string | null; email: string | null }>(
        'SELECT id,name,email FROM "User" WHERE id=$1',
        [userId],
      );
      user = result.rows[0]!;
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally {
      db.release();
    }
    return reply
      .header('cache-control', 'no-store')
      .send({
        token,
        expiresAt: expires.toISOString(),
        user: { id: user.id, name: user.name, email: user.email },
      });
  });

  app.post('/api/auth/console/logout', async (request, reply) => {
    const header = request.headers.authorization;
    const match = typeof header === 'string' ? /^Bearer\s+(.+)$/i.exec(header.trim()) : null;
    const token = match?.[1]?.trim();
    if (!token) throw unauthorized();
    await context.pool.query('DELETE FROM "Session" WHERE "sessionToken"=$1', [sha256(token)]);
    return reply.header('cache-control', 'no-store').send({ ok: true });
  });
}
