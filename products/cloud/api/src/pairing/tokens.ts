import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import {
  SignJWT,
  calculateJwkThumbprint,
  compactVerify,
  decodeProtectedHeader,
  exportJWK,
  generateKeyPair,
  importJWK,
  type JWK,
  type JWTPayload,
} from "jose";
import type { CloudConfig } from "../config.js";

export const PAIRING_TOKEN_TTL_SECONDS = 300;
export const PAIRING_GRANT_TTL_SECONDS = 300;
export const DPOP_PROOF_MAX_AGE_SECONDS = 60;
export const NEXUS_PRODUCT = "nexus";

export const NEXUS_PAIRING_PERMISSIONS = [
  "agents:read",
  "agents:write",
  "agents:author",
  "agents:test",
  "agents:deploy",
  "agents:live-test",
  "agents:invoke",
  "sessions:read",
  "sessions:write",
  "runs:read",
  "runs:write",
  "tools:read",
  "tools:write",
  "knowledge:read",
  "knowledge:write",
  "memory:read",
  "memory:write",
  "approvals:write",
  "projects:read",
  "web:search",
  "agents:delegate",
  "providers:manage",
  "web_search:manage",
] as const;

export const NEXUS_PAIRING_PERMISSION_SET = new Set<string>(NEXUS_PAIRING_PERMISSIONS);

const MEMBER_PERMISSIONS = new Set<string>([
  "agents:read",
  "agents:invoke",
  "sessions:read",
  "sessions:write",
  "runs:read",
  "tools:read",
  "knowledge:read",
  "memory:read",
  "projects:read",
]);

type KeyLike = Awaited<ReturnType<typeof importJWK>>;

export class PairingHttpError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = "PairingHttpError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function base64urlSha256(value: string): string {
  return createHash("sha256").update(value).digest("base64url");
}

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function validatePublicEcJwk(value: unknown, errorFactory: (message: string) => never): JWK {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    errorFactory("A public EC P-256 JWK is required");
  }
  const candidate = value as JWK & { d?: unknown };
  if (candidate.kty !== "EC" || candidate.crv !== "P-256" || typeof candidate.x !== "string" || typeof candidate.y !== "string") {
    errorFactory("Only public EC P-256 keys are accepted");
  }
  if (candidate.d !== undefined) {
    errorFactory("Private key material is not accepted");
  }
  return candidate;
}

function publicJwkWithMetadata(jwk: JWK, kid: string): JWK {
  const { d: _d, ...rest } = jwk;
  void _d;
  return { ...rest, kid, alg: "ES256", use: "sig" };
}

export function permissionsForRole(
  role: "owner" | "admin" | "member",
  ceiling: readonly string[],
): string[] {
  const allowed = ceiling.filter((entry) => NEXUS_PAIRING_PERMISSION_SET.has(entry));
  if (role === "owner" || role === "admin") return [...new Set(allowed)];
  return [...new Set(allowed.filter((entry) => MEMBER_PERMISSIONS.has(entry)))];
}

export function validatePairingPermissions(value: unknown, errorFactory: (message: string) => never): string[] {
  if (!Array.isArray(value) || value.length === 0) {
    errorFactory("At least one permission is required");
  }
  const result: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !NEXUS_PAIRING_PERMISSION_SET.has(entry)) {
      errorFactory(`Unsupported permission: ${String(entry)}`);
    }
    if (!result.includes(entry)) result.push(entry);
  }
  return result;
}

export interface DpopVerificationInput {
  method: string;
  path: string;
  expectedAth?: string;
  requireAth?: boolean;
}

export interface CloudTokenAuthority {
  issuer: string;
  kid: string;
  jwks(): { keys: JWK[] };
  sign(
    claims: Record<string, unknown>,
    options?: { expiresInSeconds?: number; jti?: string },
  ): Promise<{ token: string; jti: string; expiresAt: string }>;
  gatewayDpopJkt: string;
  createGatewayDpopProof(input: { method: string; url: string; token?: string }): Promise<string>;
  verifyBrowserDpopProof(
    proof: string | undefined,
    input: DpopVerificationInput,
  ): Promise<{ jkt: string; jwk: JWK; payload: JWTPayload }>;
  verifyServerAssertion(token: string): Promise<{ payload: JWTPayload; jwk: JWK; kid: string | null }>;
}

export async function createDpopProofWithJwk(input: {
  privateKey: KeyLike;
  publicJwk: JWK;
  method: string;
  url: string;
  token?: string;
}): Promise<string> {
  const target = new URL(input.url);
  const htu = `${target.origin}${target.pathname}`;
  const publicJwk = validatePublicEcJwk(input.publicJwk, (message) => {
    throw new Error(message);
  });
  const payload: Record<string, unknown> = {
    htm: input.method.toUpperCase(),
    htu,
    iat: nowSeconds(),
    jti: randomUUID(),
  };
  if (input.token) payload.ath = base64urlSha256(input.token);
  return new SignJWT(payload)
    .setProtectedHeader({ typ: "dpop+jwt", alg: "ES256", jwk: publicJwk })
    .sign(input.privateKey);
}

export async function createCloudTokenAuthority(config: CloudConfig): Promise<CloudTokenAuthority> {
  let privateJwk: JWK;
  let publicJwk: JWK;
  let kid: string;
  if (config.tokenSigningKey) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(config.tokenSigningKey);
    } catch {
      throw new Error("CLOUD_TOKEN_SIGNING_KEY must be a JSON private EC P-256 JWK");
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("CLOUD_TOKEN_SIGNING_KEY must be a JSON private EC P-256 JWK");
    }
    const candidate = parsed as JWK & { d?: unknown };
    if (candidate.kty !== "EC" || candidate.crv !== "P-256" || typeof candidate.d !== "string") {
      throw new Error("CLOUD_TOKEN_SIGNING_KEY must be a private EC P-256 JWK");
    }
    privateJwk = candidate;
    const { d: _d, ...publicOnly } = candidate;
    void _d;
    publicJwk = publicOnly;
    kid = await calculateJwkThumbprint(publicJwk, "sha256");
  } else {
    const generated = await generateKeyPair("ES256", { extractable: true });
    privateJwk = await exportJWK(generated.privateKey);
    const exportedPublic = await exportJWK(generated.publicKey);
    publicJwk = exportedPublic;
    kid = await calculateJwkThumbprint(publicJwk, "sha256");
  }
  const signingKey = (await importJWK(privateJwk, "ES256")) as KeyLike;
  const currentPublic = publicJwkWithMetadata(publicJwk, kid);
  const previousKeys: JWK[] = [];
  if (config.tokenPreviousPublicKeys) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(config.tokenPreviousPublicKeys);
    } catch {
      throw new Error("CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS must be a JSON array of public JWKs");
    }
    if (!Array.isArray(parsed)) {
      throw new Error("CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS must be a JSON array of public JWKs");
    }
    for (const entry of parsed) {
      const validated = validatePublicEcJwk(entry, (message) => {
        throw new Error(`CLOUD_TOKEN_PREVIOUS_PUBLIC_KEYS: ${message}`);
      });
      const entryKid =
        typeof (entry as { kid?: unknown }).kid === "string"
          ? (entry as { kid: string }).kid
          : await calculateJwkThumbprint(validated, "sha256");
      previousKeys.push(publicJwkWithMetadata(validated, entryKid));
    }
  }

  const gateway = await generateKeyPair("ES256", { extractable: true });
  const gatewayPrivateKey = gateway.privateKey as unknown as KeyLike;
  const gatewayPublicJwk = await exportJWK(gateway.publicKey);
  const gatewayJkt = await calculateJwkThumbprint(gatewayPublicJwk, "sha256");

  const issuer = config.publicUrl.replace(/\/+$/, "");
  const allowedOrigins = new Set<string>([new URL(issuer).origin]);
  if (config.frontendUrl) {
    try {
      allowedOrigins.add(new URL(config.frontendUrl).origin);
    } catch {
      // Config validation already rejects invalid frontend URLs.
    }
  }

  const sign: CloudTokenAuthority["sign"] = async (claims, options = {}) => {
    const ttl = Math.max(1, Math.min(PAIRING_TOKEN_TTL_SECONDS, options.expiresInSeconds ?? PAIRING_TOKEN_TTL_SECONDS));
    const iat = nowSeconds();
    const exp = iat + ttl;
    const jti = options.jti ?? randomUUID();
    const token = await new SignJWT({ ...claims, jti })
      .setProtectedHeader({ alg: "ES256", kid, typ: "JWT" })
      .setIssuer(issuer)
      .setIssuedAt(iat)
      .setExpirationTime(exp)
      .sign(signingKey);
    return { token, jti, expiresAt: new Date(exp * 1000).toISOString() };
  };

  const verifyBrowserDpopProof: CloudTokenAuthority["verifyBrowserDpopProof"] = async (proof, input) => {
    function invalid(message: string): never {
      throw new PairingHttpError(401, "DPOP_PROOF_INVALID", message);
    }
    const value = proof?.trim();
    if (!value) invalid("A DPoP proof is required");
    let header: Record<string, unknown>;
    try {
      header = decodeProtectedHeader(value!) as Record<string, unknown>;
    } catch {
      invalid("DPoP proof is malformed");
    }
    if (header.typ !== "dpop+jwt") invalid("DPoP proof type is invalid");
    if (header.alg !== "ES256") invalid("DPoP proof algorithm is not supported");
    const jwk = validatePublicEcJwk(header.jwk, invalid);
    let publicKey: KeyLike;
    try {
      publicKey = (await importJWK(jwk, "ES256")) as KeyLike;
    } catch {
      invalid("DPoP public key is invalid");
    }
    let payload: JWTPayload;
    try {
      const verified = await compactVerify(value!, publicKey, { algorithms: ["ES256"] });
      payload = JSON.parse(new TextDecoder().decode(verified.payload)) as JWTPayload;
    } catch {
      invalid("DPoP proof signature is invalid");
    }
    const htm = typeof payload.htm === "string" ? payload.htm.toUpperCase() : "";
    if (htm !== input.method.toUpperCase()) invalid("DPoP proof method mismatch");
    let htu: URL;
    try {
      htu = new URL(String(payload.htu ?? ""));
    } catch {
      invalid("DPoP proof URI is invalid");
    }
    if (!allowedOrigins.has(htu.origin) || htu.pathname !== input.path) {
      invalid("DPoP proof URI mismatch");
    }
    if (htu.search || htu.hash) invalid("DPoP proof URI must not include query or fragment");
    const iat = typeof payload.iat === "number" ? payload.iat : null;
    if (iat === null || Math.abs(nowSeconds() - iat) > DPOP_PROOF_MAX_AGE_SECONDS) {
      invalid("DPoP proof is expired or not yet valid");
    }
    const jti = typeof payload.jti === "string" ? payload.jti : "";
    if (jti.length < 8 || jti.length > 200) invalid("DPoP proof jti is invalid");
    if (input.requireAth) {
      if (!input.expectedAth || typeof payload.ath !== "string") invalid("DPoP proof access token hash is missing");
      const expected = Buffer.from(input.expectedAth!);
      const actual = Buffer.from(payload.ath as string);
      if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
        invalid("DPoP proof access token hash mismatch");
      }
    } else if (payload.ath !== undefined) {
      invalid("DPoP proof must not include an access token hash for this request");
    }
    const jkt = await calculateJwkThumbprint(jwk, "sha256");
    return { jkt, jwk, payload };
  };

  const verifyServerAssertion: CloudTokenAuthority["verifyServerAssertion"] = async (token) => {
    function invalid(message: string): never {
      throw new PairingHttpError(401, "INVALID_SERVER_ASSERTION", message);
    }
    let header: Record<string, unknown>;
    try {
      header = decodeProtectedHeader(token) as Record<string, unknown>;
    } catch {
      invalid("Server assertion is malformed");
    }
    if (header.alg !== "ES256") invalid("Server assertion algorithm is not supported");
    const jwk = validatePublicEcJwk(header.jwk, invalid);
    let publicKey: KeyLike;
    try {
      publicKey = (await importJWK(jwk, "ES256")) as KeyLike;
    } catch {
      invalid("Server public key is invalid");
    }
    let payload: JWTPayload;
    try {
      const verified = await compactVerify(token, publicKey, { algorithms: ["ES256"] });
      payload = JSON.parse(new TextDecoder().decode(verified.payload)) as JWTPayload;
    } catch {
      invalid("Server assertion signature is invalid");
    }
    return {
      payload,
      jwk,
      kid: typeof header.kid === "string" ? header.kid : null,
    };
  };

  return {
    issuer,
    kid,
    jwks: () => ({ keys: [currentPublic, ...previousKeys] }),
    sign,
    gatewayDpopJkt: gatewayJkt,
    createGatewayDpopProof: (input) =>
      createDpopProofWithJwk({
        privateKey: gatewayPrivateKey,
        publicJwk: gatewayPublicJwk,
        method: input.method,
        url: input.url,
        ...(input.token ? { token: input.token } : {}),
      }),
    verifyBrowserDpopProof,
    verifyServerAssertion,
  };
}

export function isLoopbackOrPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (host === "::1" || host.startsWith("fc") || host.startsWith("fd") || host.startsWith("fe80:")) return true;
  if (/^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  if (/^169\.254\.\d{1,3}\.\d{1,3}$/.test(host)) return true;
  return false;
}
