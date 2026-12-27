import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  SignJWT,
  calculateJwkThumbprint,
  compactVerify,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  jwtVerify,
  type JWK,
} from "jose";
import { decodeSecretKey, type SpectraConfig } from "./config.js";
import { decryptSecret, encryptSecret } from "./crypto.js";
import { SpectraError, badRequest, conflict, forbidden, notFound } from "./errors.js";
import type { SpectraStore } from "./store/types.js";
import type {
  PairingPermission,
  PairingSigningKeyRecord,
  ServerEnrollmentRecord,
  ServerPairingRecord,
  WorkspaceRole,
} from "./types.js";
import { headerValue, requireWorkspace, type PrincipalResolver } from "./accounts/session.js";

export const PAIRING_PROTOCOL_VERSION = "1.0";
export const ENROLLMENT_PROTOCOL_VERSION = "1.0";
export const ENROLLMENT_TOKEN_PREFIX = "spe_";
export const ENROLLMENT_TOKEN_TTL_SECONDS = 300;
export const PAIRING_DISCOVERY_PATH = "/.well-known/spectra-server-pairing";
export const PAIRING_JWKS_PATH = "/.well-known/spectra-server-pairing/jwks";
export const PAIRING_PERMISSIONS: readonly PairingPermission[] = ["read", "run", "write", "manage"];
export const MAX_PAIRING_TOKEN_TTL_SECONDS = 300;
export const PAIRING_REQUEST_TTL_SECONDS = 300;
export const PAIRING_DPOP_MAX_AGE_SECONDS = 120;
export const PAIRING_DPOP_CLOCK_SKEW_SECONDS = 15;

const ROLE_PERMISSIONS: Record<WorkspaceRole, PairingPermission[]> = {
  viewer: ["read"],
  runner: ["read", "run"],
  editor: ["read", "run", "write"],
  owner: ["read", "run", "write", "manage"],
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SERVER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/;

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function enrollmentApprovalUrl(config: SpectraConfig, enrollmentId: string): string {
  const base = (config.frontendUrl || config.pairingIssuer).replace(/\/+$/, "");
  return `${base}/servers?enrollment=${encodeURIComponent(enrollmentId)}`;
}

function enrollmentCommands(config: SpectraConfig, expectedServerUrl: string | null) {
  const issuer = config.pairingIssuer;
  const serverArg = expectedServerUrl ? ` --server-url ${shellQuote(expectedServerUrl)}` : "";
  return {
    env: `read -r -s EVALS_ENROLL_TOKEN && export EVALS_ENROLL_TOKEN`,
    cli: `printf '%s\\n' "$EVALS_ENROLL_TOKEN" | evals pairing enroll --issuer ${shellQuote(issuer)}${serverArg} --token-stdin`,
    docker: `printf '%s\\n' "$EVALS_ENROLL_TOKEN" | docker run --rm -i -v "$PWD/spectra-workspace:/data" ghcr.io/kasitek/evals:latest pairing enroll --issuer ${shellQuote(issuer)}${serverArg} --data-dir /data --token-stdin`,
  };
}

function publicEnrollment(record: ServerEnrollmentRecord) {
  const expired =
    (record.status === "pending" || record.status === "awaiting_confirmation")
    && Date.parse(record.expiresAt) <= Date.now();
  return {
    id: record.id,
    product: record.product,
    workspaceId: record.workspaceId,
    accountId: record.accountId,
    issuer: record.issuer,
    name: record.name,
    expectedServerUrl: record.expectedServerUrl,
    requestedPermissions: [...record.requestedPermissions],
    status: expired ? "expired" : record.status,
    claimedServerId: record.claimedServerId,
    claimedServerName: record.claimedServerName,
    claimedServerUrl: record.claimedServerUrl,
    claimedServerKeyThumbprint: record.claimedServerKeyThumbprint,
    approvedPermissions: [...record.approvedPermissions],
    serverVersion: record.serverVersion,
    capabilities: record.capabilities,
    claimedAt: record.claimedAt,
    pairingId: record.pairingId,
    confirmedAt: record.confirmedAt,
    cancelledAt: record.cancelledAt,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function permissionCeiling(value: unknown): PairingPermission[] {
  if (!Array.isArray(value) || value.length === 0) return [];
  const set = new Set(value.map(String));
  if ([...set].some((entry) => !(PAIRING_PERMISSIONS as readonly string[]).includes(entry))) return [];
  return PAIRING_PERMISSIONS.filter((permission) => set.has(permission));
}

function intersectPermissions(left: PairingPermission[], right: PairingPermission[]): PairingPermission[] {
  const rightSet = new Set(right);
  return PAIRING_PERMISSIONS.filter((permission) => left.includes(permission) && rightSet.has(permission));
}

function rolePermissions(role: WorkspaceRole): PairingPermission[] {
  return [...ROLE_PERMISSIONS[role]];
}

function normalizePublicJwk(raw: unknown): JWK {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw badRequest("EC P-256 public JWK is required", "PAIRING_KEY_INVALID");
  }
  const candidate = raw as Record<string, unknown>;
  if (candidate.kty !== "EC" || candidate.crv !== "P-256" || typeof candidate.x !== "string" || typeof candidate.y !== "string") {
    throw badRequest("JWK must be an EC P-256 public key", "PAIRING_KEY_INVALID");
  }
  for (const privateField of ["d", "p", "q", "dp", "dq", "qi"]) {
    if (privateField in candidate) throw badRequest("Private key material is not accepted", "PAIRING_KEY_INVALID");
  }
  if (!/^[A-Za-z0-9_-]{43}$/.test(candidate.x) || !/^[A-Za-z0-9_-]{43}$/.test(candidate.y)) {
    throw badRequest("EC P-256 coordinates are invalid", "PAIRING_KEY_INVALID");
  }
  return { kty: "EC", crv: "P-256", x: candidate.x, y: candidate.y, alg: "ES256", use: "sig" };
}

async function publicThumbprint(jwk: JWK): Promise<string> {
  return await calculateJwkThumbprint({ kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y }, "sha256");
}

function normalizeServerUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw badRequest("serverUrl is required", "PAIRING_SERVER_URL_INVALID");
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    throw badRequest("serverUrl must be a valid URL", "PAIRING_SERVER_URL_INVALID");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw badRequest("serverUrl must use http or https", "PAIRING_SERVER_URL_INVALID");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw badRequest("serverUrl must not include credentials, query or fragment", "PAIRING_SERVER_URL_INVALID");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]", "::1"].includes(url.hostname);
  if (url.protocol === "http:" && !loopback) {
    throw badRequest("serverUrl must use HTTPS except on loopback", "PAIRING_SERVER_URL_INVALID");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function base64urlSha256(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function publicPairing(record: ServerPairingRecord) {
  const expired = record.status === "pending" && Date.parse(record.expiresAt) <= Date.now();
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    accountId: record.accountId,
    email: record.email,
    displayName: record.displayName,
    issuer: record.issuer,
    server: {
      id: record.serverId,
      url: record.serverUrl,
      name: record.serverName,
      keyThumbprint: record.serverKeyThumbprint,
    },
    serverId: record.serverId,
    serverUrl: record.serverUrl,
    serverName: record.serverName,
    serverKeyThumbprint: record.serverKeyThumbprint,
    dpopJkt: record.dpopJkt,
    localPermissions: [...record.localPermissions],
    effectivePermissions: [...record.effectivePermissions],
    status: expired ? "expired" : record.status,
    expiresAt: record.expiresAt,
    pairedAt: record.pairedAt,
    activatedAt: record.activatedAt,
    revokedAt: record.revokedAt,
    lastTokenIssuedAt: record.lastTokenIssuedAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

interface StoredSigningKey {
  kid: string;
  publicJwk: JWK;
  privateJwk: JWK;
}

export interface PairingService {
  ensureReady(): Promise<void>;
  listPublicJwks(): Promise<{ keys: Array<Record<string, unknown>> }>;
  discoveryDocument(): Record<string, unknown>;
  rotateSigningKey(): Promise<{ kid: string; publicJwk: Record<string, unknown> }>;
  signJwt(payload: Record<string, unknown>): Promise<string>;
  verifyServerSignedJwt(token: string, publicJwk: JWK, expectedIssuer: string, expectedAudience: string): Promise<Record<string, unknown>>;
  verifyDpop(options: {
    proof: string | undefined;
    method: string;
    pathname: string;
    expectedJkt: string;
    accessToken?: string | null;
    scope: string;
  }): Promise<{ jkt: string; jwk: JWK }>;
}

export function createPairingService(options: { config: SpectraConfig; store: SpectraStore }): PairingService {
  const { config, store } = options;
  const secretKey = config.secretKey ? decodeSecretKey(config.secretKey) : null;
  let configuredKeys: StoredSigningKey[] | null = null;

  async function prepareConfiguredKey(raw: Record<string, unknown>, index: number): Promise<StoredSigningKey> {
    if (raw.kty !== "EC" || raw.crv !== "P-256" || typeof raw.x !== "string" || typeof raw.y !== "string" || typeof raw.d !== "string") {
      throw new SpectraError(503, "PAIRING_CONFIG_INVALID", "Configured pairing signing keys must be ES256 private JWKs");
    }
    const publicJwk = normalizePublicJwk({ kty: raw.kty, crv: raw.crv, x: raw.x, y: raw.y });
    const privateJwk: JWK = { kty: "EC", crv: "P-256", x: raw.x, y: raw.y, d: raw.d, alg: "ES256" };
    const thumbprint = await publicThumbprint(publicJwk);
    const kid = typeof raw.kid === "string" && raw.kid.trim() ? raw.kid.trim() : `${thumbprint.slice(0, 16)}-${index}`;
    return { kid, publicJwk: { ...publicJwk, kid }, privateJwk };
  }

  async function loadKeys(): Promise<StoredSigningKey[]> {
    if (config.pairingPrivateJwks) {
      if (!configuredKeys) {
        configuredKeys = [];
        for (let index = 0; index < config.pairingPrivateJwks.length; index += 1) {
          configuredKeys.push(await prepareConfiguredKey(config.pairingPrivateJwks[index]!, index));
        }
      }
      return configuredKeys;
    }
    if (!secretKey) throw new SpectraError(503, "PAIRING_NOT_CONFIGURED", "SPECTRA_SECRET_KEY is required for secure server pairing");
    const stored = await store.listPairingSigningKeys();
    const active = stored.filter((entry) => entry.status === "active");
    if (active.length > 0) {
      const ordered = [...stored].sort((left, right) => {
        if (left.status !== right.status) return left.status === "active" ? -1 : 1;
        return left.createdAt.localeCompare(right.createdAt);
      });
      const keys: StoredSigningKey[] = [];
      for (const entry of ordered) {
        const privateJwk = JSON.parse(decryptSecret(entry.encryptedPrivateJwk, secretKey)) as JWK;
        keys.push({ kid: entry.kid, publicJwk: entry.publicJwk as JWK, privateJwk });
      }
      return keys;
    }
    const generated = await generateKeyPair("ES256", { extractable: true });
    const publicJwk = normalizePublicJwk(await exportJWK(generated.publicKey));
    const privateJwk = await exportJWK(generated.privateKey);
    const kid = randomUUID();
    const record: PairingSigningKeyRecord = {
      kid,
      publicJwk: { ...publicJwk, kid },
      encryptedPrivateJwk: encryptSecret(JSON.stringify({ ...privateJwk, alg: "ES256", kid, key_ops: ["sign"] }), secretKey),
      status: "active",
      createdAt: new Date().toISOString(),
      rotatedAt: null,
    };
    await store.savePairingSigningKey(record);
    return [{ kid, publicJwk: record.publicJwk as JWK, privateJwk: { ...privateJwk, alg: "ES256" } as JWK }];
  }

  async function activeKey(): Promise<StoredSigningKey> {
    const keys = await loadKeys();
    const first = keys[0];
    if (!first) throw new SpectraError(503, "PAIRING_NOT_CONFIGURED", "No pairing signing key is configured");
    return first;
  }

  async function signJwt(payload: Record<string, unknown>): Promise<string> {
    const key = await activeKey();
    const privateKey = await importJWK(key.privateJwk, "ES256");
    return await new SignJWT(payload)
      .setProtectedHeader({ alg: "ES256", kid: key.kid, typ: "JWT" })
      .sign(privateKey);
  }

  async function verifyServerSignedJwt(
    token: string,
    publicJwk: JWK,
    expectedIssuer: string,
    expectedAudience: string,
  ): Promise<Record<string, unknown>> {
    const key = await importJWK(normalizePublicJwk(publicJwk), "ES256");
    let verified;
    try {
      verified = await jwtVerify(token, key, {
        algorithms: ["ES256"],
        issuer: expectedIssuer,
        audience: expectedAudience,
        clockTolerance: 5,
      });
    } catch {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt is invalid");
    }
    return verified.payload as Record<string, unknown>;
  }

  async function verifyDpop(input: {
    proof: string | undefined;
    method: string;
    pathname: string;
    expectedJkt: string;
    accessToken?: string | null;
    scope: string;
  }): Promise<{ jkt: string; jwk: JWK }> {
    const proof = input.proof;
    if (typeof proof !== "string" || proof.length > 16_000) {
      throw new SpectraError(401, "PAIRING_DPOP_REQUIRED", "A DPoP proof header is required");
    }
    let header;
    try {
      header = decodeProtectedHeader(proof);
    } catch {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof header is invalid");
    }
    if (String(header.typ ?? "").toLowerCase() !== "dpop+jwt") {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof type must be dpop+jwt");
    }
    if (header.alg !== "ES256") throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof algorithm must be ES256");
    let jwk: JWK;
    try {
      jwk = normalizePublicJwk(header.jwk);
    } catch {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof JWK is invalid");
    }
    const jkt = await publicThumbprint(jwk);
    if (jkt !== input.expectedJkt) throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof key does not match the registered key");
    let payload: Uint8Array;
    try {
      const key = await importJWK(jwk, "ES256");
      const verified = await compactVerify(proof, key, { algorithms: ["ES256"] });
      if (verified.protectedHeader.alg !== "ES256") throw new Error("alg");
      payload = verified.payload;
    } catch {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof signature is invalid");
    }
    let claims: Record<string, unknown>;
    try {
      claims = JSON.parse(Buffer.from(payload).toString("utf8")) as Record<string, unknown>;
    } catch {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof payload is invalid");
    }
    const expectedHtu = `${config.pairingIssuer}${input.pathname}`;
    const now = nowSeconds();
    if (typeof claims.jti !== "string" || !claims.jti || claims.jti.length > 200) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof jti is required");
    }
    if (String(claims.htm ?? "").toUpperCase() !== input.method.toUpperCase()) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof method mismatch");
    }
    if (claims.htu !== expectedHtu) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof URI mismatch");
    }
    if (typeof claims.iat !== "number" || !Number.isFinite(claims.iat)) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof iat is required");
    }
    if (claims.iat > now + PAIRING_DPOP_CLOCK_SKEW_SECONDS || claims.iat < now - PAIRING_DPOP_MAX_AGE_SECONDS) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof has expired or was issued in the future");
    }
    if (input.accessToken) {
      if (typeof claims.ath !== "string" || claims.ath !== base64urlSha256(input.accessToken)) {
        throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof ath does not match the access token");
      }
    } else if (claims.ath !== undefined) {
      throw new SpectraError(401, "PAIRING_DPOP_INVALID", "DPoP proof ath is not valid without an access token");
    }
    const expiresAt = new Date((Math.max(claims.iat, now - PAIRING_DPOP_CLOCK_SKEW_SECONDS) + PAIRING_DPOP_MAX_AGE_SECONDS + 30) * 1000).toISOString();
    const fresh = await store.consumePairingReplay(input.scope, sha256Hex(`${jkt}:${claims.jti}`), expiresAt);
    if (!fresh) throw new SpectraError(401, "PAIRING_REPLAY", "DPoP proof has already been used");
    return { jkt, jwk };
  }

  async function ensureReady(): Promise<void> {
    await activeKey();
  }

  async function listPublicJwks() {
    const keys = await loadKeys();
    await store.prunePairingReplay(new Date().toISOString()).catch(() => undefined);
    return {
      keys: keys.map((key) => ({
        kty: "EC",
        crv: "P-256",
        x: key.publicJwk.x,
        y: key.publicJwk.y,
        kid: key.kid,
        alg: "ES256",
        use: "sig",
      })),
    };
  }

  async function rotateSigningKey() {
    if (!secretKey) throw new SpectraError(503, "PAIRING_NOT_CONFIGURED", "SPECTRA_SECRET_KEY is required to rotate signing keys");
    const stored = await store.listPairingSigningKeys();
    for (const entry of stored.filter((item) => item.status === "active")) {
      await store.updatePairingSigningKey(entry.kid, { status: "retired", rotatedAt: new Date().toISOString() });
    }
    const generated = await generateKeyPair("ES256", { extractable: true });
    const publicJwk = normalizePublicJwk(await exportJWK(generated.publicKey));
    const privateJwk = await exportJWK(generated.privateKey);
    const kid = randomUUID();
    const record: PairingSigningKeyRecord = {
      kid,
      publicJwk: { ...publicJwk, kid },
      encryptedPrivateJwk: encryptSecret(JSON.stringify({ ...privateJwk, alg: "ES256", kid, key_ops: ["sign"] }), secretKey),
      status: "active",
      createdAt: new Date().toISOString(),
      rotatedAt: null,
    };
    await store.savePairingSigningKey(record);
    configuredKeys = null;
    return { kid, publicJwk: record.publicJwk };
  }

  return {
    ensureReady,
    listPublicJwks,
    discoveryDocument: () => ({
      schemaVersion: "1.0",
      protocolVersion: PAIRING_PROTOCOL_VERSION,
      product: "spectra",
      issuer: config.pairingIssuer,
      jwks_uri: `${config.pairingIssuer}${PAIRING_JWKS_PATH}`,
      algorithms: ["ES256"],
      access_token_ttl_seconds: config.pairingAccessTokenTtlSeconds,
      max_token_ttl_seconds: MAX_PAIRING_TOKEN_TTL_SECONDS,
      enrollment_protocol_version: ENROLLMENT_PROTOCOL_VERSION,
      enrollment_inspect_url: `${config.pairingIssuer}/api/server-enrollments/inspect`,
      enrollment_claim_url: `${config.pairingIssuer}/api/server-enrollments/claim`,
      enrollment_token_ttl_seconds: ENROLLMENT_TOKEN_TTL_SECONDS,
    }),
    rotateSigningKey,
    signJwt,
    verifyServerSignedJwt,
    verifyDpop,
  };
}

export interface PairingRouteOptions {
  config: SpectraConfig;
  store: SpectraStore;
  principalFor: PrincipalResolver;
  pairing: PairingService;
}

function assertSameOrigin(request: FastifyRequest, config: SpectraConfig): void {
  const origin = headerValue(request.headers.origin);
  if (!origin) return;
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new SpectraError(403, "FORBIDDEN", "Invalid request origin");
  }
  const expected = new URL(config.pairingIssuer).origin;
  const host = headerValue(request.headers.host);
  if (parsedOrigin.origin !== expected && !(host && parsedOrigin.host === host)) {
    throw new SpectraError(403, "FORBIDDEN", "Invalid request origin");
  }
}

function workspaceIdParam(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw notFound("Workspace");
  return value;
}

function pairingIdParam(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw notFound("Server pairing");
  return value;
}

function enrollmentIdParam(value: unknown): string {
  if (typeof value !== "string" || !UUID_PATTERN.test(value)) throw notFound("Server enrollment");
  return value;
}

function requestPathname(request: FastifyRequest): string {
  return (request.url.split("?")[0] ?? request.url) || "/";
}

const createRequestSchema = z.object({
  serverUrl: z.string().min(1).max(2048),
  serverId: z.string().trim().min(3).max(128).regex(SERVER_ID_PATTERN),
  serverName: z.string().trim().min(1).max(120).optional(),
  serverPublicKeyJwk: z.unknown(),
  dpopPublicJwk: z.unknown(),
});

const confirmSchema = z.object({
  receipt: z.string().min(20).max(16_000),
});

const rotateKeySchema = z.object({
  newDpopPublicJwk: z.unknown(),
  proof: z.string().min(20).max(16_000),
});

const rotateServerKeySchema = z.object({
  rotationProof: z.string().min(20).max(16_000),
});

const createEnrollmentSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  expectedServerUrl: z.string().trim().min(1).max(2048).optional().nullable(),
  requestedPermissions: z.array(z.enum(["read", "run", "write", "manage"])).min(1).max(4).optional(),
});

const inspectEnrollmentSchema = z.object({
  token: z.string().min(1).max(512),
});

const claimEnrollmentSchema = z.object({
  token: z.string().min(1).max(512),
  claimJwt: z.string().min(20).max(16_000),
});

const confirmEnrollmentSchema = z.object({
  dpopPublicJwk: z.unknown(),
  name: z.string().trim().min(1).max(120).optional(),
  permissions: z.array(z.enum(["read", "run", "write", "manage"])).min(1).max(4).optional(),
});

export function registerPairingRoutes(app: FastifyInstance, options: PairingRouteOptions): void {
  const { config, store, principalFor, pairing } = options;

  async function audit(
    workspaceId: string,
    accountId: string | null,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await store.recordAudit({
      workspaceId,
      accountId,
      action,
      targetType: "server_pairing",
      targetId,
      metadata,
    });
  }

  app.get(PAIRING_DISCOVERY_PATH, async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { ...pairing.discoveryDocument(), jwks_uri: `${config.pairingIssuer}${PAIRING_JWKS_PATH}` };
  });

  app.get(PAIRING_JWKS_PATH, async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return await pairing.listPublicJwks();
  });

  app.get("/api/pairing/config", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return {
      protocolVersion: PAIRING_PROTOCOL_VERSION,
      product: "spectra",
      issuer: config.pairingIssuer,
      discoveryUrl: `${config.pairingIssuer}${PAIRING_DISCOVERY_PATH}`,
      jwksUrl: `${config.pairingIssuer}${PAIRING_JWKS_PATH}`,
      accessTokenTtlSeconds: config.pairingAccessTokenTtlSeconds,
      maxTokenTtlSeconds: MAX_PAIRING_TOKEN_TTL_SECONDS,
      permissions: [...PAIRING_PERMISSIONS],
      enrollment_protocol_version: ENROLLMENT_PROTOCOL_VERSION,
      enrollment_inspect_url: `${config.pairingIssuer}/api/server-enrollments/inspect`,
      enrollment_claim_url: `${config.pairingIssuer}/api/server-enrollments/claim`,
      enrollment_token_ttl_seconds: ENROLLMENT_TOKEN_TTL_SECONDS,
    };
  });

  async function auditEnrollment(
    workspaceId: string,
    accountId: string | null,
    action: string,
    targetId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await store.recordAudit({
      workspaceId,
      accountId,
      action,
      targetType: "server_enrollment",
      targetId,
      metadata,
    });
  }

  async function expireEnrollmentIfPast(record: ServerEnrollmentRecord): Promise<ServerEnrollmentRecord> {
    if (
      (record.status === "pending" || record.status === "awaiting_confirmation")
      && Date.parse(record.expiresAt) <= Date.now()
    ) {
      const updated = await store.updateServerEnrollment(record.id, {
        status: "expired",
        updatedAt: new Date().toISOString(),
      });
      return updated ?? { ...record, status: "expired" };
    }
    return record;
  }

  // Server-to-server enrollment inspection (no Origin header required).
  app.post("/api/server-enrollments/inspect", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const body = inspectEnrollmentSchema.parse(request.body ?? {});
    if (!body.token.startsWith(ENROLLMENT_TOKEN_PREFIX)) {
      throw new SpectraError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token not found");
    }
    const existing = await store.getServerEnrollmentByTokenHash(sha256Hex(body.token));
    if (!existing || existing.product !== "spectra") {
      throw new SpectraError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token not found");
    }
    const enrollment = await expireEnrollmentIfPast(existing);
    if (enrollment.status === "cancelled") {
      throw conflict("ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    if (enrollment.status === "connected") {
      throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
    }
    if (enrollment.status === "expired") {
      throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    const workspace = await store.getWorkspace(enrollment.workspaceId);
    return {
      enrollmentId: enrollment.id,
      product: "spectra",
      issuer: enrollment.issuer,
      workspaceId: enrollment.workspaceId,
      workspaceName: workspace?.name ?? "Workspace",
      name: enrollment.name,
      expectedServerUrl: enrollment.expectedServerUrl,
      requestedPermissions: [...enrollment.requestedPermissions],
      expiresAt: enrollment.expiresAt,
      approvalUrl: enrollmentApprovalUrl(config, enrollment.id),
    };
  });

  // Server-to-server enrollment claim (no Origin header required).
  app.post("/api/server-enrollments/claim", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const body = claimEnrollmentSchema.parse(request.body ?? {});
    if (!body.token.startsWith(ENROLLMENT_TOKEN_PREFIX)) {
      throw new SpectraError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token not found");
    }
    const existing = await store.getServerEnrollmentByTokenHash(sha256Hex(body.token));
    if (!existing || existing.product !== "spectra") {
      throw new SpectraError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token not found");
    }
    const enrollment = await expireEnrollmentIfPast(existing);
    if (enrollment.status === "cancelled") {
      throw conflict("ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    if (enrollment.status === "connected") {
      throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
    }
    if (enrollment.status === "expired") {
      throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }

    let claimHeader: Record<string, unknown>;
    try {
      claimHeader = decodeProtectedHeader(body.claimJwt) as Record<string, unknown>;
    } catch {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim JWT header is invalid");
    }
    if (claimHeader.alg !== "ES256" || claimHeader.typ !== "spectra-enrollment-claim+jwt") {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim JWT header type or algorithm is invalid");
    }
    if (typeof claimHeader.kid !== "string" || !claimHeader.kid.trim()) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim JWT kid is required");
    }
    let serverPublicJwk: JWK;
    try {
      serverPublicJwk = normalizePublicJwk(claimHeader.jwk);
    } catch {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim JWT JWK must be an EC P-256 public key");
    }
    const keyThumbprint = await publicThumbprint(serverPublicJwk);
    let claims: Record<string, unknown>;
    try {
      const verifyKey = await importJWK(serverPublicJwk, "ES256");
      const verified = await jwtVerify(body.claimJwt, verifyKey, {
        algorithms: ["ES256"],
        audience: config.pairingIssuer,
        clockTolerance: PAIRING_DPOP_CLOCK_SKEW_SECONDS,
      });
      claims = verified.payload as Record<string, unknown>;
    } catch {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim JWT signature or claims are invalid");
    }

    if (claims.type !== "spectra-enrollment-claim") {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim type must be spectra-enrollment-claim");
    }
    if (claims.product !== "spectra") {
      throw new SpectraError(403, "ENROLLMENT_PRODUCT_MISMATCH", "Enrollment claim product must be spectra");
    }
    const serverId = typeof claims.server_id === "string" ? claims.server_id.trim() : "";
    if (serverId.length < 3 || serverId.length > 128 || !SERVER_ID_PATTERN.test(serverId)) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim server_id is invalid");
    }
    if (claims.iss !== serverId) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim issuer must match server_id");
    }
    if (claims.sub !== enrollment.id) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim subject does not match enrollment");
    }
    const serverName = typeof claims.server_name === "string" ? claims.server_name.trim() : "";
    if (!serverName || serverName.length > 120) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim server_name is invalid");
    }
    let serverUrl: string;
    try {
      serverUrl = normalizeServerUrl(claims.server_url);
    } catch {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim server_url is invalid");
    }
    if (claims.key_thumbprint !== keyThumbprint) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim key_thumbprint does not match embedded JWK");
    }
    if (enrollment.expectedServerUrl) {
      if (new URL(serverUrl).origin !== new URL(enrollment.expectedServerUrl).origin) {
        throw conflict("ENROLLMENT_SERVER_MISMATCH", "Claimed server URL origin does not match expectedServerUrl");
      }
    }
    if (
      typeof claims.iat !== "number"
      || !Number.isFinite(claims.iat)
      || typeof claims.exp !== "number"
      || !Number.isFinite(claims.exp)
      || claims.exp <= claims.iat
      || claims.exp - claims.iat > ENROLLMENT_TOKEN_TTL_SECONDS + 1
      || claims.iat > nowSeconds() + PAIRING_DPOP_CLOCK_SKEW_SECONDS
    ) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim timestamps are invalid");
    }
    if (typeof claims.jti !== "string" || !claims.jti.trim() || claims.jti.length > 200) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim jti is required");
    }
    const approvedPermissions = permissionCeiling(claims.approved_permissions);
    if (approvedPermissions.length === 0) {
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim approved_permissions must be valid Spectra permissions");
    }
    const serverVersion = (() => {
      if (claims.server_version === undefined || claims.server_version === null) return null;
      if (typeof claims.server_version !== "string" || claims.server_version.length > 80) {
        throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim server_version is invalid");
      }
      return claims.server_version.trim() || null;
    })();
    const capabilities = (() => {
      if (claims.capabilities === undefined || claims.capabilities === null) return null;
      if (
        Array.isArray(claims.capabilities)
        && claims.capabilities.length <= 100
        && claims.capabilities.every((entry) => typeof entry === "string" && entry.length <= 100)
      ) {
        return [...new Set(claims.capabilities as string[])];
      }
      if (typeof claims.capabilities === "object" && !Array.isArray(claims.capabilities)) {
        const serialized = JSON.stringify(claims.capabilities);
        if (serialized && serialized.length <= 8_000) return claims.capabilities as Record<string, unknown>;
      }
      throw new SpectraError(401, "ENROLLMENT_CLAIM_INVALID", "Enrollment claim capabilities are invalid");
    })();

    const now = new Date().toISOString();
    const result = await store.claimServerEnrollment({
      id: enrollment.id,
      claimedServerId: serverId,
      claimedServerName: serverName,
      claimedServerUrl: serverUrl,
      claimedServerPublicJwk: serverPublicJwk as unknown as Record<string, unknown>,
      claimedServerKeyThumbprint: keyThumbprint,
      approvedPermissions,
      serverVersion,
      capabilities,
      claimedAt: now,
      updatedAt: now,
    });
    if (result.outcome === "not_found") throw new SpectraError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token not found");
    if (result.outcome === "cancelled") throw conflict("ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    if (result.outcome === "already_completed") throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
    if (result.outcome === "expired") throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    if (result.outcome === "already_claimed") {
      throw conflict("ENROLLMENT_ALREADY_CLAIMED", "Enrollment token has already been claimed by another server or key");
    }
    if (result.outcome === "claimed") {
      await auditEnrollment(enrollment.workspaceId, enrollment.accountId, "server_enrollment.claimed", enrollment.id, {
        serverId,
        serverUrl,
        serverKeyThumbprint: keyThumbprint,
        approvedPermissions,
      });
    }
    return {
      enrollmentId: result.record.id,
      status: "awaiting_confirmation",
      approvalUrl: enrollmentApprovalUrl(config, result.record.id),
      expiresAt: result.record.expiresAt,
    };
  });

  app.post("/api/workspaces/:workspaceId/server-enrollments", async (request, reply) => {
    assertSameOrigin(request, config);
    reply.header("cache-control", "no-store");
    const workspaceId = workspaceIdParam((request.params as Record<string, unknown>).workspaceId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const body = createEnrollmentSchema.parse(request.body ?? {});
    const roleCeiling = rolePermissions(ctx.role);
    const requestedPermissions = body.requestedPermissions
      ? permissionCeiling(body.requestedPermissions)
      : roleCeiling;
    if (requestedPermissions.length === 0) {
      throw badRequest("At least one valid Spectra permission is required", "ENROLLMENT_PERMISSIONS_INVALID");
    }
    if (requestedPermissions.some((permission) => !roleCeiling.includes(permission))) {
      throw forbidden("Requested permissions exceed your workspace role");
    }
    const expectedServerUrl = body.expectedServerUrl ? normalizeServerUrl(body.expectedServerUrl) : null;
    const enrollmentId = randomUUID();
    const token = `${ENROLLMENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
    const tokenHash = sha256Hex(token);
    const now = new Date();
    const createdAt = now.toISOString();
    const expiresAt = new Date(now.getTime() + ENROLLMENT_TOKEN_TTL_SECONDS * 1000).toISOString();
    const record: ServerEnrollmentRecord = {
      id: enrollmentId,
      product: "spectra",
      workspaceId,
      accountId: ctx.account.id,
      issuer: config.pairingIssuer,
      name: body.name ?? "Spectra evaluation server",
      expectedServerUrl,
      tokenHash,
      requestedPermissions,
      status: "pending",
      claimedServerId: null,
      claimedServerName: null,
      claimedServerUrl: null,
      claimedServerPublicJwk: null,
      claimedServerKeyThumbprint: null,
      approvedPermissions: [],
      serverVersion: null,
      capabilities: null,
      claimedAt: null,
      pairingId: null,
      confirmedAt: null,
      cancelledAt: null,
      expiresAt,
      createdAt,
      updatedAt: createdAt,
    };
    await store.createServerEnrollment(record);
    await auditEnrollment(workspaceId, ctx.account.id, "server_enrollment.created", enrollmentId, {
      name: record.name,
      expectedServerUrl: record.expectedServerUrl,
      requestedPermissions,
      expiresAt,
    });
    return reply.code(201).send({
      enrollment: publicEnrollment(record),
      token,
      expiresAt,
      commands: enrollmentCommands(config, expectedServerUrl),
      approvalUrl: enrollmentApprovalUrl(config, enrollmentId),
    });
  });

  app.get("/api/workspaces/:workspaceId/server-enrollments/:enrollmentId", async (request, reply) => {
    reply.header("cache-control", "no-store");
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const enrollmentId = enrollmentIdParam(params.enrollmentId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const existing = await store.getServerEnrollmentById(enrollmentId);
    if (!existing || existing.product !== "spectra" || existing.workspaceId !== workspaceId) {
      throw notFound("Server enrollment");
    }
    if (existing.accountId !== ctx.account.id && ctx.role !== "owner") {
      throw notFound("Server enrollment");
    }
    const enrollment = await expireEnrollmentIfPast(existing);
    return { enrollment: publicEnrollment(enrollment) };
  });

  app.post("/api/workspaces/:workspaceId/server-enrollments/:enrollmentId/confirm", async (request, reply) => {
    assertSameOrigin(request, config);
    reply.header("cache-control", "no-store");
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const enrollmentId = enrollmentIdParam(params.enrollmentId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const existing = await store.getServerEnrollmentById(enrollmentId);
    if (!existing || existing.product !== "spectra" || existing.workspaceId !== workspaceId) {
      throw notFound("Server enrollment");
    }
    if (existing.accountId !== ctx.account.id) {
      throw forbidden("Only the workspace member who created this enrollment can confirm it");
    }
    const enrollment = await expireEnrollmentIfPast(existing);
    if (enrollment.status === "cancelled") {
      throw conflict("ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    if (enrollment.status === "connected") {
      throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
    }
    if (enrollment.status === "expired") {
      throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    if (
      enrollment.status !== "awaiting_confirmation"
      || !enrollment.claimedServerId
      || !enrollment.claimedServerUrl
      || !enrollment.claimedServerPublicJwk
      || !enrollment.claimedServerKeyThumbprint
    ) {
      throw conflict("ENROLLMENT_NOT_CLAIMED", "Evaluation server has not claimed this enrollment yet");
    }
    const body = confirmEnrollmentSchema.parse(request.body ?? {});
    const dpopPublicJwk = normalizePublicJwk(body.dpopPublicJwk);
    const dpopThumbprint = await publicThumbprint(dpopPublicJwk);
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: dpopThumbprint,
      scope: `enrollment-confirm:${enrollment.id}`,
    });

    const roleCeiling = rolePermissions(ctx.role);
    const approvedPermissions = permissionCeiling(enrollment.approvedPermissions);
    if (approvedPermissions.length === 0) {
      throw conflict("ENROLLMENT_PERMISSIONS_INVALID", "Enrollment has no valid approved server permissions");
    }
    let effectivePermissions: PairingPermission[];
    if (body.permissions) {
      const requested = permissionCeiling(body.permissions);
      if (requested.length === 0) {
        throw badRequest("At least one valid permission is required", "ENROLLMENT_PERMISSIONS_INVALID");
      }
      if (requested.some((permission) => !approvedPermissions.includes(permission) || !roleCeiling.includes(permission))) {
        throw forbidden("Requested permissions exceed the approved server permissions or your workspace role");
      }
      effectivePermissions = requested;
    } else {
      effectivePermissions = intersectPermissions(
        approvedPermissions,
        intersectPermissions(enrollment.requestedPermissions, roleCeiling),
      );
    }
    if (effectivePermissions.length === 0) {
      throw forbidden("No effective permissions remain after applying server and workspace role ceilings");
    }

    if (enrollment.pairingId) {
      const previousPairing = await store.getServerPairing(enrollment.pairingId);
      if (previousPairing?.status === "active") {
        throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
      }
      if (previousPairing?.status === "pending") {
        const replacedAt = new Date().toISOString();
        await store.updateServerPairing(previousPairing.id, {
          status: "revoked",
          revokedAt: replacedAt,
          revokedBy: ctx.account.id,
          challenge: null,
          tokenJti: null,
          updatedAt: replacedAt,
        });
      }
    }

    const existingPairings = await store.listServerPairings(workspaceId);
    const activeConflict = existingPairings.find((record) =>
      record.status === "active"
      && record.serverId === enrollment.claimedServerId
      && record.serverUrl === enrollment.claimedServerUrl);
    if (activeConflict) {
      if (activeConflict.accountId !== ctx.account.id) {
        throw conflict("PAIRING_EXISTS", "This evaluation server is already paired to the workspace. Revoke the existing pairing first.");
      }
      const replacedAt = new Date().toISOString();
      await store.updateServerPairing(activeConflict.id, {
        status: "revoked",
        revokedAt: replacedAt,
        revokedBy: ctx.account.id,
        challenge: null,
        tokenJti: null,
        updatedAt: replacedAt,
      });
      await audit(workspaceId, ctx.account.id, "server_pairing.replaced", activeConflict.id, {
        serverId: activeConflict.serverId,
        replacedByRequestAccountId: ctx.account.id,
      });
    }

    const identity = await store.getAccountIdentity(ctx.account.id);
    const pairingId = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    const tokenJti = randomUUID();
    const iat = nowSeconds();
    const expiresAt = new Date((iat + PAIRING_REQUEST_TTL_SECONDS) * 1000).toISOString();
    const pairingToken = await pairing.signJwt({
      aud: [enrollment.claimedServerId, enrollment.claimedServerUrl],
      sub: ctx.account.id,
      account_id: ctx.account.id,
      ory_issuer: identity?.issuer ?? "",
      ory_subject: identity?.subject ?? ctx.account.email,
      email: ctx.account.email,
      name: ctx.account.displayName,
      workspace: workspaceId,
      product: "spectra",
      token_use: "pairing",
      pairing: pairingId,
      enrollment_id: enrollment.id,
      nonce: challenge,
      server_id: enrollment.claimedServerId,
      server_url: enrollment.claimedServerUrl,
      server_key_thumbprint: enrollment.claimedServerKeyThumbprint,
      permissions: effectivePermissions,
      cnf: { jkt: dpopThumbprint, jwk: dpopPublicJwk },
      jti: tokenJti,
      iat,
      exp: iat + PAIRING_REQUEST_TTL_SECONDS,
      iss: config.pairingIssuer,
    });
    const createdAt = new Date().toISOString();
    const pairingRecord: ServerPairingRecord = {
      id: pairingId,
      workspaceId,
      accountId: ctx.account.id,
      issuer: config.pairingIssuer,
      oryIssuer: identity?.issuer ?? "",
      orySubject: identity?.subject ?? ctx.account.email,
      email: ctx.account.email,
      displayName: ctx.account.displayName,
      serverId: enrollment.claimedServerId,
      serverUrl: enrollment.claimedServerUrl,
      serverName: body.name ?? enrollment.claimedServerName ?? enrollment.name,
      serverPublicJwk: enrollment.claimedServerPublicJwk,
      serverKeyThumbprint: enrollment.claimedServerKeyThumbprint,
      dpopJwk: dpopPublicJwk as unknown as Record<string, unknown>,
      dpopJkt: dpopThumbprint,
      localPermissions: approvedPermissions,
      effectivePermissions,
      status: "pending",
      challenge,
      tokenJti,
      expiresAt,
      pairedAt: null,
      activatedAt: null,
      revokedAt: null,
      revokedBy: null,
      lastTokenIssuedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    await store.createServerPairing(pairingRecord);
    const updatedEnrollment = await store.updateServerEnrollment(enrollment.id, {
      pairingId,
      updatedAt: createdAt,
    });
    await auditEnrollment(workspaceId, ctx.account.id, "server_enrollment.confirmed", enrollment.id, {
      pairingId,
      serverId: pairingRecord.serverId,
      serverUrl: pairingRecord.serverUrl,
      effectivePermissions,
    });
    return {
      enrollment: publicEnrollment(updatedEnrollment ?? { ...enrollment, pairingId, updatedAt: createdAt }),
      pairing: publicPairing(pairingRecord),
      pairingToken,
      claimUrl: `${enrollment.claimedServerUrl}/api/pairing/claim`,
    };
  });

  app.post("/api/workspaces/:workspaceId/server-enrollments/:enrollmentId/cancel", async (request, reply) => {
    assertSameOrigin(request, config);
    reply.header("cache-control", "no-store");
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const enrollmentId = enrollmentIdParam(params.enrollmentId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const existing = await store.getServerEnrollmentById(enrollmentId);
    if (!existing || existing.product !== "spectra" || existing.workspaceId !== workspaceId) {
      throw notFound("Server enrollment");
    }
    if (existing.accountId !== ctx.account.id && ctx.role !== "owner") {
      throw forbidden("Only the workspace member who created this enrollment or a workspace owner can cancel it");
    }
    const enrollment = await expireEnrollmentIfPast(existing);
    if (enrollment.status === "cancelled") {
      return { enrollment: publicEnrollment(enrollment) };
    }
    if (enrollment.status === "connected") {
      throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
    }
    if (enrollment.status === "expired") {
      throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    const now = new Date().toISOString();
    if (enrollment.pairingId) {
      const pendingPairing = await store.getServerPairing(enrollment.pairingId);
      if (pendingPairing?.status === "pending") {
        await store.updateServerPairing(pendingPairing.id, {
          status: "revoked",
          revokedAt: now,
          revokedBy: ctx.account.id,
          challenge: null,
          tokenJti: null,
          updatedAt: now,
        });
      }
    }
    const updated = await store.updateServerEnrollment(enrollment.id, {
      status: "cancelled",
      cancelledAt: now,
      updatedAt: now,
    });
    await auditEnrollment(workspaceId, ctx.account.id, "server_enrollment.cancelled", enrollment.id, {
      previousStatus: enrollment.status,
    });
    return { enrollment: publicEnrollment(updated ?? { ...enrollment, status: "cancelled", cancelledAt: now, updatedAt: now }) };
  });

  app.get("/api/workspaces/:workspaceId/server-pairings", async (request) => {
    const workspaceId = workspaceIdParam((request.params as Record<string, unknown>).workspaceId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const records = await store.listServerPairings(workspaceId);
    const visible = ctx.role === "owner" || ctx.role === "editor"
      ? records
      : records.filter((record) => record.accountId === ctx.account.id);
    return { pairings: visible.map(publicPairing) };
  });

  app.get("/api/workspaces/:workspaceId/server-pairings/:pairingId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id && ctx.role !== "owner" && ctx.role !== "editor") throw notFound("Server pairing");
    return { pairing: publicPairing(record) };
  });

  app.post("/api/workspaces/:workspaceId/server-pairings", async (request, reply) => {
    assertSameOrigin(request, config);
    const workspaceId = workspaceIdParam((request.params as Record<string, unknown>).workspaceId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const body = createRequestSchema.parse(request.body ?? {});
    const serverUrl = normalizeServerUrl(body.serverUrl);
    const serverPublicJwk = normalizePublicJwk(body.serverPublicKeyJwk);
    const dpopPublicJwk = normalizePublicJwk(body.dpopPublicJwk);
    const serverThumbprint = await publicThumbprint(serverPublicJwk);
    const dpopThumbprint = await publicThumbprint(dpopPublicJwk);
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: dpopThumbprint,
      scope: `pairing-request:${dpopThumbprint}`,
    });
    const identity = await store.getAccountIdentity(ctx.account.id);
    const now = new Date();
    const existing = await store.listServerPairings(workspaceId);
    const activeConflict = existing.find((record) =>
      record.status === "active" && record.serverId === body.serverId && record.serverUrl === serverUrl);
    if (activeConflict) {
      if (activeConflict.accountId !== ctx.account.id) {
        throw conflict("PAIRING_EXISTS", "This evaluation server is already paired to the workspace. Revoke the existing pairing first.");
      }
      // The evaluation server admin may have revoked locally while offline; re-pairing with a
      // fresh one-time code replaces the stale active record for the same member and server.
      const replacedAt = new Date().toISOString();
      await store.updateServerPairing(activeConflict.id, {
        status: "revoked",
        revokedAt: replacedAt,
        revokedBy: ctx.account.id,
        challenge: null,
        tokenJti: null,
        updatedAt: replacedAt,
      });
      await audit(workspaceId, ctx.account.id, "server_pairing.replaced", activeConflict.id, {
        serverId: activeConflict.serverId,
        replacedByRequestAccountId: ctx.account.id,
      });
    }
    const pairingId = randomUUID();
    const challenge = randomBytes(32).toString("base64url");
    const tokenJti = randomUUID();
    const iat = nowSeconds();
    const expiresAt = new Date((iat + PAIRING_REQUEST_TTL_SECONDS) * 1000).toISOString();
    const permissions = rolePermissions(ctx.role);
    const pairingToken = await pairing.signJwt({
      aud: [body.serverId, serverUrl],
      sub: ctx.account.id,
      account_id: ctx.account.id,
      ory_issuer: identity?.issuer ?? "",
      ory_subject: identity?.subject ?? ctx.account.email,
      email: ctx.account.email,
      name: ctx.account.displayName,
      workspace: workspaceId,
      product: "spectra",
      token_use: "pairing",
      pairing: pairingId,
      nonce: challenge,
      server_id: body.serverId,
      server_url: serverUrl,
      server_key_thumbprint: serverThumbprint,
      permissions,
      cnf: { jkt: dpopThumbprint, jwk: dpopPublicJwk },
      jti: tokenJti,
      iat,
      exp: iat + PAIRING_REQUEST_TTL_SECONDS,
      iss: config.pairingIssuer,
    });
    const createdAt = now.toISOString();
    const record: ServerPairingRecord = {
      id: pairingId,
      workspaceId,
      accountId: ctx.account.id,
      issuer: config.pairingIssuer,
      oryIssuer: identity?.issuer ?? "",
      orySubject: identity?.subject ?? ctx.account.email,
      email: ctx.account.email,
      displayName: ctx.account.displayName,
      serverId: body.serverId,
      serverUrl,
      serverName: body.serverName ?? "Spectra evaluation server",
      serverPublicJwk: serverPublicJwk as unknown as Record<string, unknown>,
      serverKeyThumbprint: serverThumbprint,
      dpopJwk: dpopPublicJwk as unknown as Record<string, unknown>,
      dpopJkt: dpopThumbprint,
      localPermissions: [],
      effectivePermissions: permissions,
      status: "pending",
      challenge,
      tokenJti,
      expiresAt,
      pairedAt: null,
      activatedAt: null,
      revokedAt: null,
      revokedBy: null,
      lastTokenIssuedAt: null,
      createdAt,
      updatedAt: createdAt,
    };
    await store.createServerPairing(record);
    await audit(workspaceId, ctx.account.id, "server_pairing.requested", pairingId, {
      serverId: record.serverId,
      serverUrl: record.serverUrl,
      expiresAt,
      permissions,
    });
    return reply.code(201).send({
      pairing: publicPairing(record),
      pairingToken,
      expiresAt,
      permissions,
    });
  });

  app.post("/api/workspaces/:workspaceId/server-pairings/:pairingId/confirm", async (request) => {
    assertSameOrigin(request, config);
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "editor");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id) throw forbidden("Only the workspace member who requested this pairing can confirm it");
    if (record.status !== "pending") throw conflict("PAIRING_NOT_PENDING", "Pairing request is not pending");
    if (Date.parse(record.expiresAt) <= Date.now()) throw new SpectraError(401, "PAIRING_EXPIRED", "Pairing request has expired");
    if (!record.challenge || !record.tokenJti) throw new SpectraError(409, "PAIRING_INVALID", "Pairing request is incomplete");
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: record.dpopJkt,
      scope: `pairing-confirm:${record.id}`,
    });
    const body = confirmSchema.parse(request.body ?? {});
    let receiptHeader: Record<string, unknown>;
    try {
      receiptHeader = decodeProtectedHeader(body.receipt) as Record<string, unknown>;
    } catch {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt is invalid");
    }
    if (receiptHeader.typ !== "spectra-pairing-receipt+jwt" || receiptHeader.alg !== "ES256") {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt type is invalid");
    }
    const claims = await pairing.verifyServerSignedJwt(
      body.receipt,
      record.serverPublicJwk as JWK,
      record.serverId,
      config.pairingIssuer,
    );
    const matches = (key: string, expected: string) => typeof claims[key] === "string" && claims[key] === expected;
    if (
      !matches("sub", record.id)
      || !matches("pairing", record.id)
      || !matches("nonce", record.challenge)
      || !matches("pairing_token_jti", record.tokenJti)
      || !matches("server_id", record.serverId)
      || !matches("server_url", record.serverUrl)
      || !matches("server_key_thumbprint", record.serverKeyThumbprint)
      || !matches("workspace", record.workspaceId)
      || !matches("issuer", record.issuer)
      || !matches("account_id", record.accountId)
      || !matches("ory_issuer", record.oryIssuer)
      || !matches("ory_subject", record.orySubject)
      || !matches("email", record.email)
      || !matches("dpop_jkt", record.dpopJkt)
    ) {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt does not match the pairing request");
    }
    if (typeof claims.iat !== "number" || typeof claims.exp !== "number" || claims.exp <= claims.iat || claims.exp - claims.iat > MAX_PAIRING_TOKEN_TTL_SECONDS + 1) {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt timestamps are invalid");
    }
    const localPermissions = permissionCeiling(claims.permissions);
    if (localPermissions.length === 0) {
      throw new SpectraError(401, "PAIRING_RECEIPT_INVALID", "Evaluation server receipt has no valid local permissions");
    }
    const effectivePermissions = intersectPermissions(localPermissions, rolePermissions(ctx.role));
    if (effectivePermissions.length === 0) {
      throw forbidden("The evaluation server permission ceiling does not allow this workspace role to use it");
    }
    const linkedEnrollment = await store.getServerEnrollmentByPairingId(pairingId);
    if (linkedEnrollment) {
      if (linkedEnrollment.product !== "spectra" || linkedEnrollment.workspaceId !== workspaceId) {
        throw conflict("PAIRING_INVALID", "Linked enrollment does not match this pairing");
      }
      if (linkedEnrollment.status === "cancelled") {
        throw conflict("ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
      }
      if (linkedEnrollment.status === "connected") {
        throw conflict("ENROLLMENT_ALREADY_COMPLETED", "Enrollment is already connected");
      }
      if (linkedEnrollment.status === "expired" || Date.parse(linkedEnrollment.expiresAt) <= Date.now()) {
        await expireEnrollmentIfPast(linkedEnrollment);
        throw new SpectraError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
      }
    }
    const now = new Date().toISOString();
    const updated = await store.updateServerPairing(pairingId, {
      status: "active",
      localPermissions,
      effectivePermissions,
      pairedAt: now,
      activatedAt: now,
      challenge: null,
      tokenJti: null,
      updatedAt: now,
    });
    if (!updated) throw notFound("Server pairing");
    if (linkedEnrollment && linkedEnrollment.status === "awaiting_confirmation") {
      await store.updateServerEnrollment(linkedEnrollment.id, {
        status: "connected",
        confirmedAt: now,
        updatedAt: now,
      });
      await auditEnrollment(workspaceId, ctx.account.id, "server_enrollment.connected", linkedEnrollment.id, {
        pairingId,
        serverId: updated.serverId,
        serverUrl: updated.serverUrl,
        effectivePermissions,
      });
    }
    await audit(workspaceId, ctx.account.id, "server_pairing.activated", pairingId, {
      serverId: updated.serverId,
      serverUrl: updated.serverUrl,
      localPermissions,
      effectivePermissions,
    });
    return { pairing: publicPairing(updated) };
  });

  app.post("/api/workspaces/:workspaceId/server-pairings/:pairingId/token", async (request) => {
    assertSameOrigin(request, config);
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id) throw forbidden("This pairing belongs to a different workspace member");
    if (record.status === "revoked") throw new SpectraError(401, "PAIRING_REVOKED", "Server pairing has been revoked");
    if (record.status !== "active") throw new SpectraError(401, "PAIRING_NOT_ACTIVE", "Server pairing is not active");
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: record.dpopJkt,
      scope: `pairing-token:${record.id}`,
    });
    const effectivePermissions = intersectPermissions(record.localPermissions, rolePermissions(ctx.role));
    if (effectivePermissions.length === 0) {
      throw forbidden("The evaluation server permission ceiling does not allow this workspace role");
    }
    const identity = await store.getAccountIdentity(ctx.account.id);
    const iat = nowSeconds();
    const ttl = Math.max(30, Math.min(MAX_PAIRING_TOKEN_TTL_SECONDS, config.pairingAccessTokenTtlSeconds));
    const exp = iat + ttl;
    const tokenJti = randomUUID();
    const accessToken = await pairing.signJwt({
      aud: [record.serverId, record.serverUrl],
      sub: ctx.account.id,
      account_id: ctx.account.id,
      ory_issuer: identity?.issuer ?? record.oryIssuer,
      ory_subject: identity?.subject ?? record.orySubject,
      email: ctx.account.email,
      name: ctx.account.displayName,
      workspace: workspaceId,
      product: "spectra",
      token_use: "access",
      pairing: record.id,
      server_id: record.serverId,
      server_url: record.serverUrl,
      server_key_thumbprint: record.serverKeyThumbprint,
      permissions: effectivePermissions,
      cnf: { jkt: record.dpopJkt },
      jti: tokenJti,
      iat,
      exp,
      iss: config.pairingIssuer,
    });
    const now = new Date().toISOString();
    await store.updateServerPairing(pairingId, {
      effectivePermissions,
      lastTokenIssuedAt: now,
      updatedAt: now,
    });
    await audit(workspaceId, ctx.account.id, "server_pairing.token_issued", pairingId, {
      serverId: record.serverId,
      permissions: effectivePermissions,
      expiresAt: new Date(exp * 1000).toISOString(),
      tokenJti,
    });
    return {
      accessToken,
      tokenType: "DPoP",
      expiresAt: new Date(exp * 1000).toISOString(),
      permissions: effectivePermissions,
      pairingId: record.id,
      workspaceId,
      issuer: config.pairingIssuer,
      server: {
        id: record.serverId,
        url: record.serverUrl,
        name: record.serverName,
        keyThumbprint: record.serverKeyThumbprint,
      },
      subject: {
        accountId: ctx.account.id,
        email: ctx.account.email,
        displayName: ctx.account.displayName,
      },
    };
  });

  app.post("/api/workspaces/:workspaceId/server-pairings/:pairingId/revoke", async (request) => {
    assertSameOrigin(request, config);
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id && ctx.role !== "owner") {
      throw forbidden("Only the paired workspace member or a workspace owner can revoke this pairing");
    }
    const body = z.object({ reason: z.string().trim().max(300).optional() }).parse(request.body ?? {});
    if (record.status === "revoked") return { pairing: publicPairing(record) };
    const now = new Date().toISOString();
    const updated = await store.updateServerPairing(pairingId, {
      status: "revoked",
      revokedAt: now,
      revokedBy: ctx.account.id,
      challenge: null,
      tokenJti: null,
      updatedAt: now,
    });
    if (!updated) throw notFound("Server pairing");
    await audit(workspaceId, ctx.account.id, "server_pairing.revoked", pairingId, {
      serverId: record.serverId,
      ...(body.reason ? { reason: body.reason } : {}),
    });
    return { pairing: publicPairing(updated) };
  });

  app.post("/api/workspaces/:workspaceId/server-pairings/:pairingId/rotate-key", async (request) => {
    assertSameOrigin(request, config);
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id) throw forbidden("This pairing belongs to a different workspace member");
    if (record.status !== "active") throw new SpectraError(401, "PAIRING_NOT_ACTIVE", "Server pairing is not active");
    const body = rotateKeySchema.parse(request.body ?? {});
    const newDpopPublicJwk = normalizePublicJwk(body.newDpopPublicJwk);
    const newJkt = await publicThumbprint(newDpopPublicJwk);
    if (newJkt === record.dpopJkt) throw badRequest("The new browser key must differ from the current key", "PAIRING_KEY_UNCHANGED");
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: record.dpopJkt,
      scope: `pairing-rotate-old:${record.id}`,
    });
    await pairing.verifyDpop({
      proof: body.proof,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: newJkt,
      scope: `pairing-rotate-new:${record.id}`,
    });
    const now = new Date().toISOString();
    const updated = await store.updateServerPairing(pairingId, {
      dpopJwk: newDpopPublicJwk as unknown as Record<string, unknown>,
      dpopJkt: newJkt,
      updatedAt: now,
    });
    if (!updated) throw notFound("Server pairing");
    await audit(workspaceId, ctx.account.id, "server_pairing.key_rotated", pairingId, {
      serverId: record.serverId,
      previousJkt: record.dpopJkt,
      nextJkt: newJkt,
    });
    return { pairing: publicPairing(updated) };
  });

  app.post("/api/workspaces/:workspaceId/server-pairings/:pairingId/rotate-server-key", async (request) => {
    assertSameOrigin(request, config);
    const params = request.params as Record<string, unknown>;
    const workspaceId = workspaceIdParam(params.workspaceId);
    const pairingId = pairingIdParam(params.pairingId);
    const ctx = await requireWorkspace(store, request, principalFor, workspaceId, "viewer");
    const record = await store.getServerPairing(pairingId);
    if (!record || record.workspaceId !== workspaceId) throw notFound("Server pairing");
    if (record.accountId !== ctx.account.id) throw forbidden("This pairing belongs to a different workspace member");
    if (record.status !== "active") throw new SpectraError(401, "PAIRING_NOT_ACTIVE", "Server pairing is not active");
    await pairing.verifyDpop({
      proof: headerValue(request.headers.dpop) ?? undefined,
      method: "POST",
      pathname: requestPathname(request),
      expectedJkt: record.dpopJkt,
      scope: `pairing-rotate-server:${record.id}`,
    });
    const body = rotateServerKeySchema.parse(request.body ?? {});
    let header;
    let claims: Record<string, unknown>;
    try {
      header = decodeProtectedHeader(body.rotationProof);
      if (header.alg !== "ES256" || header.typ !== "spectra-server-key-rotation+jwt") throw new Error("header");
      const key = await importJWK(normalizePublicJwk(record.serverPublicJwk), "ES256");
      const verified = await compactVerify(body.rotationProof, key, { algorithms: ["ES256"] });
      claims = JSON.parse(Buffer.from(verified.payload).toString("utf8")) as Record<string, unknown>;
    } catch {
      throw new SpectraError(401, "PAIRING_ROTATION_INVALID", "Server key rotation proof is invalid");
    }
    const nextPublicJwk = normalizePublicJwk(claims.to_public_jwk);
    const nextThumbprint = await publicThumbprint(nextPublicJwk);
    if (
      claims.server_id !== record.serverId
      || claims.iss !== record.serverId
      || claims.aud !== record.serverId
      || claims.sub !== "server-key-rotation"
      || claims.from_thumbprint !== record.serverKeyThumbprint
      || claims.to_thumbprint !== nextThumbprint
      || typeof claims.iat !== "number"
      || claims.iat > nowSeconds() + PAIRING_DPOP_CLOCK_SKEW_SECONDS
    ) {
      throw new SpectraError(401, "PAIRING_ROTATION_INVALID", "Server key rotation proof does not match this pairing");
    }
    const now = new Date().toISOString();
    const updated = await store.updateServerPairing(pairingId, {
      serverPublicJwk: nextPublicJwk as unknown as Record<string, unknown>,
      serverKeyThumbprint: nextThumbprint,
      updatedAt: now,
    });
    if (!updated) throw notFound("Server pairing");
    await audit(workspaceId, ctx.account.id, "server_pairing.server_key_rotated", pairingId, {
      serverId: record.serverId,
      previousKeyThumbprint: record.serverKeyThumbprint,
      nextKeyThumbprint: nextThumbprint,
    });
    return { pairing: publicPairing(updated) };
  });
}
