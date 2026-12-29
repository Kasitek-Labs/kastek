import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify as verifySignature } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { CloudAccount } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import { CloudHttpError } from "../http/errors.js";
import type { PrincipalResolver } from "./session.js";
import type { FetchLike } from "../hosts/verify.js";

const SESSION_COOKIE = "kasitek_cloud_session";
const OIDC_COOKIE = "kasitek_cloud_oidc";
const SESSION_IDLE_TTL_SECONDS = 7 * 24 * 60 * 60;
const SESSION_MAX_LIFETIME_SECONDS = 30 * 24 * 60 * 60;
const SESSION_RENEWAL_WINDOW_SECONDS = SESSION_IDLE_TTL_SECONDS / 2;
const LEGACY_SESSION_TTL_SECONDS = 12 * 60 * 60;
const SESSION_CLOCK_SKEW_SECONDS = 60;

interface SessionPayload {
  iss: string;
  sub: string;
  email: string;
  name: string;
  issuedAt: number;
  exp: number;
}

interface OidcTransaction {
  state: string;
  nonce: string;
  verifier: string;
  returnTo: string;
  exp: number;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

interface Jwk {
  kid?: string;
  kty: string;
  alg?: string;
  n?: string;
  e?: string;
  crv?: string;
  x?: string;
  y?: string;
  [key: string]: unknown;
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!name) continue;
    try {
      result[name] = decodeURIComponent(value);
    } catch {
      result[name] = value;
    }
  }
  return result;
}

function serializeCookie(
  name: string,
  value: string,
  options: { maxAge?: number; path?: string; secure?: boolean; sameSite?: "Lax" | "Strict" } = {},
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${options.path ?? "/"}`, `HttpOnly`, `SameSite=${options.sameSite ?? "Lax"}`];
  if (typeof options.maxAge === "number") parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  if (options.secure) parts.push("Secure");
  return parts.join("; ");
}

function signValue(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

function encodeSigned(payload: unknown, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return `v1.${encoded}.${signValue(encoded, secret)}`;
}

function decodeSigned<T>(token: string | undefined, secret: string): T | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  const encoded = parts[1]!;
  const signature = parts[2]!;
  const expected = signValue(encoded, secret);
  const providedBytes = Buffer.from(signature);
  const expectedBytes = Buffer.from(expected);
  if (providedBytes.length !== expectedBytes.length || !timingSafeEqual(providedBytes, expectedBytes)) return null;
  try {
    return JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as T;
  } catch {
    return null;
  }
}

export function sanitizeReturnTo(value: unknown): string {
  if (typeof value !== "string") return "/overview";
  const trimmed = value.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\") || /[\u0000-\u001f]/.test(trimmed)) {
    return "/overview";
  }
  return trimmed;
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function canonicalLoopbackLoginRedirect(
  redirectUri: string,
  requestHost: string | undefined,
  returnTo: string,
): string | null {
  if (!requestHost) return null;
  let callback: URL;
  let current: URL;
  try {
    callback = new URL(redirectUri);
    current = new URL(`http://${requestHost}`);
  } catch {
    return null;
  }
  if (!LOOPBACK_HOSTS.has(callback.hostname.toLowerCase()) || !LOOPBACK_HOSTS.has(current.hostname.toLowerCase())) {
    return null;
  }
  if (current.host.toLowerCase() === callback.host.toLowerCase()) return null;
  const target = new URL("/api/auth/login", callback.origin);
  target.searchParams.set("returnTo", returnTo);
  return target.toString();
}

function base64url(input: Buffer): string {
  return input.toString("base64url");
}

function secureCookies(config: CloudConfig): boolean {
  return config.nodeEnv === "production" || Boolean(config.frontendUrl?.startsWith("https://"));
}

function redactMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "Identity provider request failed";
  return message
    .replace(/https?:\/\/[^\s)]+/gi, "[url]")
    .replace(/bearer\s+[a-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .slice(0, 200);
}

export interface OryAuth {
  principalFor: PrincipalResolver;
  registerRoutes(app: FastifyInstance): void;
}

export function createOryAuth(options: {
  config: CloudConfig;
  store: CloudStore;
  fetchImpl: FetchLike;
}): OryAuth {
  const { config, store, fetchImpl } = options;
  const ory = config.ory;
  if (!ory || !config.sessionSecret) throw new Error("Shared KasiTek Ory login configuration is required");
  const secret = config.sessionSecret;
  const frontendOrigin = config.frontendUrl ? new URL(config.frontendUrl).origin : null;

  let discoveryCache: { value: Discovery; expiresAt: number } | null = null;
  let jwksCache: { value: Jwk[]; expiresAt: number } | null = null;

  const loadDiscovery = async (): Promise<Discovery> => {
    if (discoveryCache && discoveryCache.expiresAt > Date.now()) return discoveryCache.value;
    let response: Response;
    try {
      response = await fetchImpl(`${ory.issuer}/.well-known/openid-configuration`, {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", redactMessage(error));
    }
    if (!response.ok) throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Identity provider discovery failed");
    const payload = (await response.json()) as Partial<Discovery>;
    if (
      typeof payload.authorization_endpoint !== "string" ||
      typeof payload.token_endpoint !== "string" ||
      typeof payload.jwks_uri !== "string" ||
      typeof payload.issuer !== "string"
    ) {
      throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Identity provider discovery is invalid");
    }
    if (payload.issuer.replace(/\/+$/, "") !== ory.issuer) {
      throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Identity provider issuer mismatch");
    }
    const value: Discovery = {
      issuer: payload.issuer.replace(/\/+$/, ""),
      authorization_endpoint: payload.authorization_endpoint,
      token_endpoint: payload.token_endpoint,
      jwks_uri: payload.jwks_uri,
      ...(typeof payload.end_session_endpoint === "string" ? { end_session_endpoint: payload.end_session_endpoint } : {}),
    };
    discoveryCache = { value, expiresAt: Date.now() + 5 * 60_000 };
    return value;
  };

  const loadJwks = async (discovery: Discovery): Promise<Jwk[]> => {
    if (jwksCache && jwksCache.expiresAt > Date.now()) return jwksCache.value;
    let response: Response;
    try {
      response = await fetchImpl(discovery.jwks_uri, {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", redactMessage(error));
    }
    if (!response.ok) throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Identity provider keys unavailable");
    const payload = (await response.json()) as { keys?: unknown };
    if (!Array.isArray(payload.keys)) throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", "Identity provider keys invalid");
    const keys = payload.keys.filter((entry): entry is Jwk => Boolean(entry) && typeof entry === "object" && "kty" in entry);
    jwksCache = { value: keys, expiresAt: Date.now() + 5 * 60_000 };
    return keys;
  };

  const verifyIdToken = async (idToken: string, discovery: Discovery, expectedNonce: string): Promise<Record<string, unknown>> => {
    const segments = idToken.split(".");
    if (segments.length !== 3) throw new CloudHttpError(401, "INVALID_CALLBACK", "Invalid identity token");
    let header: { alg?: string; kid?: string };
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(segments[0]!, "base64url").toString("utf8")) as { alg?: string; kid?: string };
      claims = JSON.parse(Buffer.from(segments[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
    } catch {
      throw new CloudHttpError(401, "INVALID_CALLBACK", "Invalid identity token");
    }
    if (header.alg !== "RS256" && header.alg !== "ES256") {
      throw new CloudHttpError(401, "INVALID_CALLBACK", "Unsupported identity token algorithm");
    }
    const keys = await loadJwks(discovery);
    const candidates = header.kid ? keys.filter((key) => key.kid === header.kid) : keys;
    const signingInput = Buffer.from(`${segments[0]}.${segments[1]}`, "utf8");
    const signature = Buffer.from(segments[2]!, "base64url");
    let verified = false;
    for (const jwk of candidates) {
      try {
        const key = createPublicKey({ key: jwk as never, format: "jwk" });
        if (header.alg === "RS256") {
          verified = verifySignature("RSA-SHA256", signingInput, key, signature);
        } else {
          verified = verifySignature("SHA256", signingInput, { key, dsaEncoding: "ieee-p1363" }, signature);
        }
        if (verified) break;
      } catch {
        // Try the next key.
      }
    }
    if (!verified) throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token signature is invalid");
    const issuer = typeof claims.iss === "string" ? claims.iss.replace(/\/+$/, "") : "";
    if (issuer !== discovery.issuer) throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token issuer mismatch");
    const audience = claims.aud;
    const audienceMatches =
      typeof audience === "string" ? audience === ory.clientId : Array.isArray(audience) && audience.includes(ory.clientId);
    if (!audienceMatches) throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token audience mismatch");
    const now = Math.floor(Date.now() / 1000);
    if (typeof claims.exp !== "number" || claims.exp <= now - 30) {
      throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token has expired");
    }
    if (claims.nonce !== expectedNonce) throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token nonce mismatch");
    if (typeof claims.sub !== "string" || !claims.sub) throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity token subject missing");
    return claims;
  };

  const readSession = (request: FastifyRequest): SessionPayload | null => {
    const now = Math.floor(Date.now() / 1000);
    const token = parseCookieHeader(request.headers.cookie)[SESSION_COOKIE];
    const payload = decodeSigned<Partial<SessionPayload>>(token, secret);
    if (!payload || typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) return null;
    if (payload.iss !== ory.issuer || typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.email !== "string" || !payload.email) return null;
    const exp = Math.floor(payload.exp);
    if (exp <= now) return null;
    let issuedAt: number;
    if (payload.issuedAt === undefined) {
      // Legacy 12-hour cookies had no login timestamp. Use the earliest plausible
      // login time (expiry minus the old fixed TTL) so the 30-day cap stays bounded.
      issuedAt = exp - LEGACY_SESSION_TTL_SECONDS;
    } else {
      if (typeof payload.issuedAt !== "number" || !Number.isFinite(payload.issuedAt)) return null;
      issuedAt = Math.floor(payload.issuedAt);
    }
    if (issuedAt > now + SESSION_CLOCK_SKEW_SECONDS) return null;
    const maxExpiry = issuedAt + SESSION_MAX_LIFETIME_SECONDS;
    if (maxExpiry <= now || exp > maxExpiry) return null;
    if (typeof payload.name !== "string") return null;
    return {
      iss: payload.iss,
      sub: payload.sub,
      email: payload.email,
      name: payload.name,
      issuedAt,
      exp,
    };
  };

  const serializeSessionCookie = (session: SessionPayload, now: number): string =>
    serializeCookie(SESSION_COOKIE, encodeSigned(session, secret), {
      maxAge: session.exp - now,
      path: "/",
      secure: secureCookies(config),
      sameSite: "Lax",
    });

  const renewalCookie = (request: FastifyRequest): string | null => {
    const now = Math.floor(Date.now() / 1000);
    const session = readSession(request);
    if (!session) return null;
    const maxExpiry = session.issuedAt + SESSION_MAX_LIFETIME_SECONDS;
    if (maxExpiry <= now || session.exp - now > SESSION_RENEWAL_WINDOW_SECONDS) return null;
    const exp = Math.min(now + SESSION_IDLE_TTL_SECONDS, maxExpiry);
    if (exp <= session.exp) return null;
    return serializeSessionCookie({ ...session, exp }, now);
  };

  const principalFor: PrincipalResolver = async (request) => {
    const session = readSession(request);
    if (!session) throw new CloudHttpError(401, "UNAUTHORIZED", "Sign in required");
    return store.ensureAccount({
      issuer: session.iss,
      subject: session.sub,
      email: session.email,
      displayName: session.name,
    });
  };

  const redirectToFrontend = (reply: FastifyReply, path: string) => {
    if (config.frontendUrl) return reply.redirect(`${config.frontendUrl}${path}`);
    return reply.redirect(path);
  };

  const registerRoutes = (app: FastifyInstance): void => {
    app.addHook("onSend", async (request, reply, payload) => {
      const pathname = request.url.split("?")[0] ?? "";
      if (pathname.startsWith("/api/auth/")) return payload;
      const cookie = renewalCookie(request);
      if (!cookie) return payload;
      const existing = reply.getHeader("set-cookie");
      if (existing === undefined) {
        reply.header("set-cookie", cookie);
      } else if (Array.isArray(existing)) {
        reply.header("set-cookie", [...existing.map(String), cookie]);
      } else {
        reply.header("set-cookie", [String(existing), cookie]);
      }
      return payload;
    });

    app.get("/api/auth/config", async () => ({
      mode: "ory",
      loginUrl: "/api/auth/login",
      logoutUrl: "/api/auth/logout",
    }));

    app.get("/api/auth/login", async (request, reply) => {
      const query = request.query as { returnTo?: string };
      const returnTo = sanitizeReturnTo(query.returnTo);
      const canonicalLogin = canonicalLoopbackLoginRedirect(ory.redirectUri, request.headers.host, returnTo);
      if (canonicalLogin) {
        reply.header("cache-control", "no-store");
        return reply.redirect(canonicalLogin);
      }
      let discovery: Discovery;
      try {
        discovery = await loadDiscovery();
      } catch (error) {
        return reply.code(error instanceof CloudHttpError ? error.statusCode : 503).send({
          error: {
            code: "IDENTITY_PROVIDER_UNAVAILABLE",
            message: error instanceof CloudHttpError ? error.message : "Identity provider unavailable",
          },
        });
      }
      const state = base64url(randomBytes(32));
      const nonce = base64url(randomBytes(32));
      const verifier = base64url(randomBytes(48));
      const challenge = base64url(createHash("sha256").update(verifier).digest());
      const tx: OidcTransaction = {
        state,
        nonce,
        verifier,
        returnTo,
        exp: Math.floor(Date.now() / 1000) + 600,
      };
      const authorize = new URL(discovery.authorization_endpoint);
      authorize.searchParams.set("response_type", "code");
      authorize.searchParams.set("client_id", ory.clientId);
      authorize.searchParams.set("redirect_uri", ory.redirectUri);
      authorize.searchParams.set("scope", ory.scopes);
      authorize.searchParams.set("state", state);
      authorize.searchParams.set("nonce", nonce);
      authorize.searchParams.set("code_challenge", challenge);
      authorize.searchParams.set("code_challenge_method", "S256");
      reply.header(
        "set-cookie",
        serializeCookie(OIDC_COOKIE, encodeSigned(tx, secret), {
          maxAge: 600,
          path: "/api/auth",
          secure: secureCookies(config),
          sameSite: "Lax",
        }),
      );
      reply.header("cache-control", "no-store");
      return reply.redirect(authorize.toString());
    });

    app.get("/api/auth/callback", async (request, reply) => {
      reply.header("cache-control", "no-store");
      const query = request.query as { code?: string; state?: string; error?: string };
      if (query.error) {
        return redirectToFrontend(reply, "/login?error=cancelled");
      }
      const cookies = parseCookieHeader(request.headers.cookie);
      const tx = decodeSigned<OidcTransaction>(cookies[OIDC_COOKIE], secret);
      const clearTx = serializeCookie(OIDC_COOKIE, "", {
        maxAge: 0,
        path: "/api/auth",
        secure: secureCookies(config),
        sameSite: "Lax",
      });
      if (
        !tx ||
        typeof tx.exp !== "number" ||
        tx.exp <= Math.floor(Date.now() / 1000) ||
        !query.code ||
        !query.state ||
        query.state !== tx.state
      ) {
        reply.header("set-cookie", clearTx);
        throw new CloudHttpError(401, "INVALID_CALLBACK", "Sign-in callback is invalid or expired");
      }
      let discovery: Discovery;
      try {
        discovery = await loadDiscovery();
      } catch (error) {
        reply.header("set-cookie", clearTx);
        throw error;
      }
      let tokenResponse: Response;
      try {
        tokenResponse = await fetchImpl(discovery.token_endpoint, {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/x-www-form-urlencoded",
          },
          // Existing KasiTek Ory clients (including `agents`) authenticate at
          // the token endpoint with client_secret_post; keep the confidential
          // secret out of URLs and logs while matching that registration.
          body: new URLSearchParams({
            grant_type: "authorization_code",
            code: query.code,
            redirect_uri: ory.redirectUri,
            client_id: ory.clientId,
            client_secret: ory.clientSecret,
            code_verifier: tx.verifier,
          }).toString(),
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        });
      } catch (error) {
        reply.header("set-cookie", clearTx);
        throw new CloudHttpError(503, "IDENTITY_PROVIDER_UNAVAILABLE", redactMessage(error));
      }
      if (!tokenResponse.ok) {
        reply.header("set-cookie", clearTx);
        throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity provider rejected the sign-in code");
      }
      const tokenPayload = (await tokenResponse.json()) as { id_token?: unknown };
      if (typeof tokenPayload.id_token !== "string") {
        reply.header("set-cookie", clearTx);
        throw new CloudHttpError(401, "INVALID_CALLBACK", "Identity provider did not return an identity token");
      }
      let claims: Record<string, unknown>;
      try {
        claims = await verifyIdToken(tokenPayload.id_token, discovery, tx.nonce);
      } catch (error) {
        reply.header("set-cookie", clearTx);
        throw error;
      }
      const subject = String(claims.sub);
      const email =
        typeof claims.email === "string" && claims.email.includes("@")
          ? claims.email.trim().toLowerCase()
          : `${subject}@user.kasitek.invalid`;
      const displayName =
        typeof claims.name === "string" && claims.name.trim()
          ? claims.name.trim().slice(0, 120)
          : typeof claims.given_name === "string" && claims.given_name.trim()
            ? claims.given_name.trim().slice(0, 120)
            : email;
      const account: CloudAccount = await store.ensureAccount({
        issuer: discovery.issuer,
        subject,
        email,
        displayName,
      });
      await store.ensureDefaultWorkspace(account.id);
      const now = Math.floor(Date.now() / 1000);
      const session: SessionPayload = {
        iss: discovery.issuer,
        sub: subject,
        email,
        name: displayName,
        issuedAt: now,
        exp: now + SESSION_IDLE_TTL_SECONDS,
      };
      reply.header("set-cookie", [clearTx, serializeSessionCookie(session, now)]);
      return redirectToFrontend(reply, tx.returnTo);
    });

    app.post("/api/auth/logout", async (request, reply) => {
      if (frontendOrigin && request.headers.origin && request.headers.origin !== frontendOrigin) {
        throw new CloudHttpError(403, "FORBIDDEN", "Invalid request origin");
      }
      reply.header("cache-control", "no-store");
      reply.header(
        "set-cookie",
        serializeCookie(SESSION_COOKIE, "", {
          maxAge: 0,
          path: "/",
          secure: secureCookies(config),
          sameSite: "Lax",
        }),
      );
      return { ok: true };
    });
  };

  return { principalFor, registerRoutes };
}
