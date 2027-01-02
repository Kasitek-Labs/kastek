import { randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  calculateJwkThumbprint,
  compactVerify,
  decodeProtectedHeader,
  importJWK,
  type JWK,
  type JWTPayload,
} from "jose";
import type { CloudAccount, CloudHostRoutingMode } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type {
  CloudStore,
  HostEnrollmentRecord,
  HostRecord,
} from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { DuplicateResourceError, NotFoundError } from "../store/errors.js";
import { requestDeviceId } from "../hosts/routes.js";
import {
  isPrivateHost,
  normalizeEndpointUrl,
  validateEndpointForRouting,
  type FetchLike,
} from "../hosts/verify.js";
import { publicHost } from "../hosts/public.js";
import {
  DPOP_PROOF_MAX_AGE_SECONDS,
  NEXUS_PAIRING_PERMISSIONS,
  NEXUS_PRODUCT,
  PAIRING_GRANT_TTL_SECONDS,
  isLoopbackOrPrivateHostname,
  permissionsForRole,
  sha256Hex,
  validatePairingPermissions,
  type CloudTokenAuthority,
} from "./tokens.js";
import { liveWorkspaceWithRole } from "./delegation.js";
import type { CloudBillingClient } from "../billing/client.js";
import { autoProvisionManagedSearchOnHost } from "../search/managed.js";

export const ENROLLMENT_PROTOCOL_VERSION = "1.0";
export const ENROLLMENT_TOKEN_TTL_SECONDS = 300;
export const ENROLLMENT_TOKEN_PREFIX = "nxe_";
export const BROWSER_APPROVAL_PATH = "/ui/nexus/connect";
export const ENROLLMENT_CLAIM_TYP = "nexus-enrollment-claim+jwt";
export const ENROLLMENT_CLAIM_TYPE = "nexus-enrollment-claim";
export const PAIRING_GRANT_TYPE = "nexus-pairing-grant";
export const PAIRING_RECEIPT_TYPE = "nexus-pairing-receipt";

export type EnrollmentPermissionPreset = "readonly" | "operator" | "full";

export const ENROLLMENT_PERMISSION_PRESETS: Record<EnrollmentPermissionPreset, readonly string[]> = {
  readonly: [
    "agents:read",
    "sessions:read",
    "runs:read",
    "tools:read",
    "knowledge:read",
    "memory:read",
    "projects:read",
  ],
  operator: [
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
  ],
  full: [...NEXUS_PAIRING_PERMISSIONS],
};

const createEnrollmentSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  expectedServerUrl: z.string().trim().url().optional(),
  routingMode: z.enum(["direct", "proxy"]).optional(),
  preset: z.enum(["readonly", "operator", "full"]).optional(),
  requestedPermissions: z.array(z.string().trim().min(1)).optional(),
  deviceId: z.string().trim().min(1).max(128).optional(),
});

const inspectEnrollmentSchema = z.object({
  token: z.string().trim().min(1).max(256),
});

const claimEnrollmentSchema = z.object({
  token: z.string().trim().min(1).max(256),
  claimJwt: z.string().trim().min(20).max(20_000),
});

const confirmEnrollmentSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    selectedPermissions: z.array(z.string().trim().min(1)).optional(),
    deviceId: z.string().trim().min(1).max(128).optional(),
  })
  .optional();

const finalizeEnrollmentSchema = z.object({
  receipt: z.string().trim().min(20).max(20_000),
});

const discoverHostSchema = z.object({
  serverUrl: z.string().trim().url(),
});

type KeyLike = Awaited<ReturnType<typeof importJWK>>;

export function generateEnrollmentToken(): string {
  return `${ENROLLMENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function endpointOrigin(raw: string): string {
  let normalized: string;
  try {
    normalized = normalizeEndpointUrl(raw);
  } catch (error) {
    throw new CloudHttpError(400, "INVALID_HOST_URL", error instanceof Error ? error.message : "Invalid Agent Server URL");
  }
  const parsed = new URL(normalized);
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new CloudHttpError(400, "INVALID_HOST_URL", "Pairing requires an Agent Server origin without a path");
  }
  return parsed.origin;
}

export function isPrivateOrLoopbackOrigin(origin: string): boolean {
  const host = new URL(origin).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isLoopbackOrPrivateHostname(host) || isPrivateHost(host)) return true;
  if (host === "0.0.0.0" || host === "::") return true;
  if (
    host.startsWith("::ffff:7f") ||
    host.startsWith("::ffff:127.") ||
    host.startsWith("::ffff:10.") ||
    host.startsWith("::ffff:c0a8:") ||
    host.startsWith("::ffff:a9fe:") ||
    /^::ffff:ac1[0-9a-f]:/.test(host) ||
    /^::ffff:0\.0\.0\.0$/.test(host)
  ) {
    return true;
  }
  return false;
}

export function parseClaimString(payload: JWTPayload, key: string): string {
  const value = payload[key];
  if (typeof value !== "string" || !value) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", `Server assertion is missing ${key}`);
  }
  return value;
}

export function assertAssertionLifetime(payload: JWTPayload, maxAgeSeconds = 900): void {
  const now = Math.floor(Date.now() / 1000);
  const iat = typeof payload.iat === "number" ? payload.iat : null;
  const exp = typeof payload.exp === "number" ? payload.exp : null;
  if (iat === null || exp === null || exp <= now || iat > now + 30 || exp - iat > maxAgeSeconds) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion lifetime is invalid or expired");
  }
}

export async function samePublicKey(left: unknown, right: unknown): Promise<boolean> {
  try {
    const a = await calculateJwkThumbprint(left as JWK, "sha256");
    const b = await calculateJwkThumbprint(right as JWK, "sha256");
    return a === b;
  } catch {
    return false;
  }
}

function validatePublicEcP256Jwk(value: unknown, statusCode: number, code: string): JWK {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new CloudHttpError(statusCode, code, "A public EC P-256 JWK is required");
  }
  const candidate = value as JWK & { d?: unknown };
  if (
    candidate.kty !== "EC" ||
    candidate.crv !== "P-256" ||
    typeof candidate.x !== "string" ||
    typeof candidate.y !== "string"
  ) {
    throw new CloudHttpError(statusCode, code, "Only public EC P-256 keys are accepted");
  }
  if (candidate.d !== undefined) {
    throw new CloudHttpError(statusCode, code, "Private key material is not accepted");
  }
  return { kty: "EC", crv: "P-256", x: candidate.x, y: candidate.y };
}

export async function upsertPairedHost(
  store: CloudStore,
  input: {
    workspaceId: string;
    accountId: string;
    kind?: "external" | "managed";
    name: string;
    endpointUrl: string;
    routingMode: CloudHostRoutingMode;
    deviceId: string | null;
    pairingId: string;
    serverId: string;
    serverOrigin: string;
    serverPublicJwk: JWK;
    permissionCeiling: string[];
    cloudIssuer: string;
    version: string | null;
    capabilities: string[];
  },
): Promise<{ host: HostRecord; created: boolean }> {
  const existing = (await store.listHosts(input.workspaceId)).find(
    (host) => host.endpointUrl === input.endpointUrl,
  );
  const checkedAt = new Date().toISOString();
  const serverIdentity = {
    tenantId: input.serverId,
    principalId: input.pairingId,
    role: input.kind === "managed" ? "managed" : "paired",
    serverVersion: input.version,
  };
  const patch = {
    name: input.name,
    status: "connected" as const,
    version: input.version,
    capabilities: input.capabilities,
    serverIdentity,
    lastCheck: { ok: true, category: "ok" as const, message: null, checkedAt },
    lastCheckedAt: checkedAt,
    credentialCiphertext: null,
    deviceId: input.deviceId,
    ownerAccountId: input.accountId,
    routingMode: input.routingMode,
    endpointUrl: input.endpointUrl,
    pairingId: input.pairingId,
    pairingStatus: "active" as const,
    serverId: input.serverId,
    serverOrigin: input.serverOrigin,
    serverPublicJwk: input.serverPublicJwk as Record<string, unknown>,
    permissionCeiling: input.permissionCeiling,
    cloudIssuer: input.cloudIssuer,
  };
  try {
    if (existing) {
      const updated = await store.updateHost(input.workspaceId, existing.id, patch);
      if (!updated) throw new NotFoundError(`Host ${existing.id} was not found`);
      return { host: updated, created: false };
    }
    const created = await store.createHost({
      workspaceId: input.workspaceId,
      name: input.name,
      kind: input.kind ?? "external",
      endpointUrl: input.endpointUrl,
      routingMode: input.routingMode,
      deviceId: input.deviceId,
      ownerAccountId: input.accountId,
      credentialCiphertext: null,
      status: "connected",
      version: input.version,
      capabilities: input.capabilities,
      serverIdentity,
      lastCheck: { ok: true, category: "ok", message: null, checkedAt },
      lastCheckedAt: checkedAt,
      pairingId: input.pairingId,
      pairingStatus: "active",
      serverId: input.serverId,
      serverOrigin: input.serverOrigin,
      serverPublicJwk: input.serverPublicJwk as Record<string, unknown>,
      permissionCeiling: input.permissionCeiling,
      cloudIssuer: input.cloudIssuer,
    });
    return { host: created, created: true };
  } catch (error) {
    if (error instanceof DuplicateResourceError) {
      throw new CloudHttpError(409, "DUPLICATE_RESOURCE", `Host "${input.name}" already exists`);
    }
    throw error;
  }
}

export async function callAgentServerJson(
  fetchImpl: FetchLike,
  url: string,
  init: {
    method: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: init.method,
      headers: { accept: "application/json", "content-type": "application/json", ...(init.headers ?? {}) },
      ...(init.body !== undefined ? { body: init.body } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not reach Agent Server";
    throw new CloudHttpError(502, "HOST_UNREACHABLE", message.replace(/https?:\/\/[^\s)]+/gi, "[url]").slice(0, 200));
  }
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed = (await response.json()) as unknown;
    payload =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error =
      payload && typeof payload.error === "object" && payload.error !== null
        ? (payload.error as { code?: unknown; message?: unknown })
        : null;
    const code = typeof error?.code === "string" ? error.code : "PAIRING_EXCHANGE_FAILED";
    const message = typeof error?.message === "string" ? error.message : `Agent Server returned HTTP ${response.status}`;
    const status = response.status >= 400 && response.status < 500 ? response.status : 502;
    throw new CloudHttpError(status, code, message.slice(0, 300));
  }
  if (!payload) throw new CloudHttpError(502, "PAIRING_EXCHANGE_FAILED", "Agent Server returned an invalid response");
  return payload;
}

export interface VerifiedProvisioningAssignment {
  workspaceId: string;
  accountId: string;
  name: string;
  serverId: string;
  serverOrigin: string;
  serverPublicJwk: JWK;
  pairingId: string;
  cloudIssuer: string;
  permissionCeiling: string[];
  requestedPermissions?: string[];
  version?: string | null;
  capabilities?: string[];
  assignedBy: string;
  assignmentVerified: boolean;
  revoked?: boolean;
  product: string;
}

/**
 * Attach a platform-provisioned managed Nexus server to a specific workspace
 * only after verifying provisioning ownership, issuer, product, public key,
 * remote HTTPS origin, permission ceiling and revocation state.
 */
export async function attachProvisionedManagedHost(
  store: CloudStore,
  tokens: CloudTokenAuthority,
  assignment: VerifiedProvisioningAssignment,
): Promise<{ host: HostRecord; created: boolean }> {
  if (!assignment.assignmentVerified) {
    throw new CloudHttpError(
      403,
      "PROVISIONING_NOT_VERIFIED",
      "Workspace provisioning assignment must be verified before attaching a managed host",
    );
  }
  if (assignment.revoked) {
    throw new CloudHttpError(
      409,
      "PROVISIONING_REVOKED",
      "Managed host provisioning assignment has been revoked",
    );
  }
  if (assignment.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(403, "PRODUCT_MISMATCH", "Managed host must be a Nexus server");
  }
  if (assignment.cloudIssuer !== tokens.issuer) {
    throw new CloudHttpError(403, "ISSUER_MISMATCH", "Managed host issuer does not match this Cloud issuer");
  }
  const serverOrigin = endpointOrigin(assignment.serverOrigin);
  if (isPrivateOrLoopbackOrigin(serverOrigin)) {
    throw new CloudHttpError(400, "INVALID_HOST_CONFIG", "Managed hosts must use a public HTTPS origin");
  }
  try {
    validateEndpointForRouting(serverOrigin, "proxy");
  } catch (error) {
    throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid managed host URL");
  }
  const publicJwk = validatePublicEcP256Jwk(assignment.serverPublicJwk, 400, "INVALID_SERVER_KEY");
  const ceiling = validatePairingPermissions(assignment.permissionCeiling, (message) => {
    throw new CloudHttpError(400, "INVALID_PERMISSION_CEILING", message);
  });
  let effectiveCeiling = ceiling;
  if (assignment.requestedPermissions !== undefined) {
    const requested = validatePairingPermissions(assignment.requestedPermissions, (message) => {
      throw new CloudHttpError(400, "INVALID_INPUT", message);
    });
    const ceilingSet = new Set(ceiling);
    if (requested.some((permission) => !ceilingSet.has(permission))) {
      throw new CloudHttpError(
        403,
        "PERMISSION_CEILING_EXCEEDED",
        "Requested permissions exceed the provisioned managed host ceiling",
      );
    }
    effectiveCeiling = requested;
  }
  const workspaceName = await store.getWorkspaceName(assignment.workspaceId);
  if (!workspaceName) {
    throw new NotFoundError(`Workspace ${assignment.workspaceId} was not found`);
  }
  const existingHosts = await store.listHosts(assignment.workspaceId);
  const revokedMatch = existingHosts.find(
    (host) => host.pairingId === assignment.pairingId && host.pairingStatus === "revoked",
  );
  if (revokedMatch) {
    throw new CloudHttpError(
      409,
      "PROVISIONING_REVOKED",
      "This managed host pairing has been revoked",
    );
  }
  const result = await upsertPairedHost(store, {
    workspaceId: assignment.workspaceId,
    accountId: assignment.accountId,
    kind: "managed",
    name: assignment.name.trim(),
    endpointUrl: serverOrigin,
    routingMode: "proxy",
    deviceId: null,
    pairingId: assignment.pairingId,
    serverId: assignment.serverId,
    serverOrigin,
    serverPublicJwk: publicJwk,
    permissionCeiling: effectiveCeiling,
    cloudIssuer: tokens.issuer,
    version: assignment.version ?? null,
    capabilities: Array.isArray(assignment.capabilities) ? assignment.capabilities.slice(0, 100) : [],
  });
  await store.recordAudit({
    workspaceId: assignment.workspaceId,
    accountId: assignment.accountId,
    action: result.created ? "host.managed_attached" : "host.managed_updated",
    targetType: "host",
    targetId: result.host.id,
    metadata: {
      serverId: assignment.serverId,
      pairingId: assignment.pairingId,
      assignedBy: assignment.assignedBy,
      permissionCeiling: effectiveCeiling,
    },
  });
  return result;
}

function approvalUrlFor(config: CloudConfig, tokens: CloudTokenAuthority, enrollmentId: string): string {
  const base = (config.frontendUrl ?? tokens.issuer).replace(/\/+$/, "");
  return `${base}/settings/connections/new?enrollment=${encodeURIComponent(enrollmentId)}`;
}

export function browserApprovalHandoff(input: {
  serverOrigin: string | null;
  token: string;
  issuer: string;
}): { origin: string; url: string } | null {
  if (!input.serverOrigin) return null;
  const origin = endpointOrigin(input.serverOrigin);
  const fragment = new URLSearchParams({
    token: input.token,
    cloudIssuer: input.issuer,
  }).toString();
  return {
    origin,
    url: `${origin}${BROWSER_APPROVAL_PATH}#${fragment}`,
  };
}

function shellArg(value: string): string {
  return /^[A-Za-z0-9:/._,-]+$/.test(value) ? value : `'${value.replace(/'/g, "'\\''")}'`;
}

function matchPreset(permissions: readonly string[]): EnrollmentPermissionPreset | null {
  const target = [...new Set(permissions)].sort().join(",");
  for (const preset of ["readonly", "operator", "full"] as const) {
    const candidate = [...new Set(ENROLLMENT_PERMISSION_PRESETS[preset])].sort().join(",");
    if (target === candidate) return preset;
  }
  return null;
}

export function buildEnrollmentCommands(input: {
  token: string;
  issuer: string;
  permissions: readonly string[];
  preset?: EnrollmentPermissionPreset;
  expectedServerUrl?: string | null;
}): { docker: string; cli: string; env: string } {
  const resolvedPreset = input.preset ?? matchPreset(input.permissions);
  const permFlag = resolvedPreset
    ? `--preset ${resolvedPreset}`
    : `--permissions ${shellArg(input.permissions.join(","))}`;
  const serverFlag = input.expectedServerUrl ? ` --server-url ${shellArg(input.expectedServerUrl)}` : "";
  const issuerArg = shellArg(input.issuer);
  return {
    env: `NEXUS_ENROLL_TOKEN=${input.token}\nKASITEK_ENTITLEMENTS_URL=${issuerArg}`,
    cli: `printf '%s\\n' "$NEXUS_ENROLL_TOKEN" | AGENTS_API_URL=http://127.0.0.1:3100 AGENTS_ADMIN_API_KEY="$ADMIN_KEY" pnpm pairing enroll --cloud-issuer ${issuerArg} ${permFlag} --token-stdin${serverFlag}`,
    docker: `printf '%s\\n' "$NEXUS_ENROLL_TOKEN" | docker exec -i -e NEXUS_ENROLL_TOKEN -e AGENTS_API_URL=http://127.0.0.1:3100 -e AGENTS_ADMIN_API_KEY="$ADMIN_KEY" <container-name> node /app/dist/apps/api/src/pairing-cli.js enroll --cloud-issuer ${issuerArg} ${permFlag} --token-stdin${serverFlag}`,
  };
}

function publicEnrollment(
  record: HostEnrollmentRecord,
  input: { workspaceName: string | null; issuer: string; approvalUrl: string },
) {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    workspaceName: input.workspaceName ?? "Workspace",
    product: NEXUS_PRODUCT,
    issuer: input.issuer,
    status: record.status,
    name: record.name,
    routingMode: record.routingMode,
    expectedServerUrl: record.expectedServerUrl,
    requestedPermissions: record.requestedPermissions,
    claimedServerId: record.claimedServerId,
    claimedServerOrigin: record.claimedServerOrigin,
    claimedServerKeyThumbprint: record.claimedServerKeyThumbprint,
    claimedServerVersion: record.claimedServerVersion,
    claimedCapabilities: record.claimedCapabilities,
    pairingId: record.pairingId,
    approvedPermissions: record.approvedPermissions,
    effectivePermissions: record.effectivePermissions,
    hostId: record.hostId,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    expiresAt: record.expiresAt,
    claimedAt: record.claimedAt,
    confirmedAt: record.confirmedAt,
    completedAt: record.completedAt,
    cancelledAt: record.cancelledAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    approvalUrl: input.approvalUrl,
  };
}

async function verifyEnrollmentClaimJwt(
  tokens: CloudTokenAuthority,
  claimJwt: string,
  expected: {
    enrollmentId: string;
    expectedServerUrl: string | null;
    routingMode: CloudHostRoutingMode | null;
  },
): Promise<{
  serverId: string;
  serverOrigin: string;
  serverPublicJwk: JWK;
  keyThumbprint: string;
  pairingId: string;
  approvedPermissions: string[];
  serverVersion: string | null;
  capabilities: string[];
  routingMode: CloudHostRoutingMode;
}> {
  let header: Record<string, unknown>;
  try {
    header = decodeProtectedHeader(claimJwt) as Record<string, unknown>;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim JWT is malformed");
  }
  if (header.alg !== "ES256") {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim algorithm must be ES256");
  }
  if (header.typ !== ENROLLMENT_CLAIM_TYP) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim typ is invalid");
  }
  if (typeof header.kid !== "string" || !header.kid.trim()) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim is missing kid");
  }
  const jwk = validatePublicEcP256Jwk(header.jwk, 401, "INVALID_SERVER_ASSERTION");
  const thumbprint = await calculateJwkThumbprint(jwk, "sha256");
  let publicKey: KeyLike;
  try {
    publicKey = (await importJWK(jwk, "ES256")) as KeyLike;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim public key is invalid");
  }
  let payload: JWTPayload;
  try {
    const verified = await compactVerify(claimJwt, publicKey, { algorithms: ["ES256"] });
    payload = JSON.parse(new TextDecoder().decode(verified.payload)) as JWTPayload;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim signature is invalid");
  }
  assertAssertionLifetime(payload, 900);
  if (payload.type !== ENROLLMENT_CLAIM_TYPE) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion is not an enrollment claim");
  }
  if (payload.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(403, "PRODUCT_MISMATCH", "Enrollment claim product must be nexus");
  }
  const serverId = parseClaimString(payload, "server_id");
  if (payload.iss !== serverId) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim issuer does not match server_id");
  }
  if (payload.sub !== expected.enrollmentId) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim subject does not match enrollment");
  }
  if (payload.aud !== tokens.issuer) {
    throw new CloudHttpError(403, "ISSUER_MISMATCH", "Enrollment claim audience does not match this Cloud issuer");
  }
  const keyThumbprint = parseClaimString(payload, "key_thumbprint");
  if (keyThumbprint !== thumbprint) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Enrollment claim key thumbprint mismatch");
  }
  const serverOrigin = endpointOrigin(parseClaimString(payload, "server_origin"));
  const pairingId = parseClaimString(payload, "pairing_id");
  parseClaimString({ jti: payload.jti }, "jti");
  const approvedPermissions = validatePairingPermissions(payload.approved_permissions, (message) => {
    throw new CloudHttpError(400, "INVALID_SERVER_ASSERTION", message);
  });
  if (expected.expectedServerUrl) {
    const expectedOrigin = endpointOrigin(expected.expectedServerUrl);
    if (serverOrigin !== expectedOrigin) {
      throw new CloudHttpError(403, "SERVER_ORIGIN_MISMATCH", "Claimed server origin does not match expected server URL");
    }
  }
  const routingMode: CloudHostRoutingMode = isPrivateOrLoopbackOrigin(serverOrigin) ? "direct" : "proxy";
  try {
    validateEndpointForRouting(serverOrigin, routingMode);
  } catch (error) {
    throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid server origin");
  }
  if (expected.routingMode && expected.routingMode !== routingMode) {
    throw new CloudHttpError(
      400,
      "INVALID_HOST_CONFIG",
      "Claimed server routing mode does not match the enrollment routing mode",
    );
  }
  const serverVersion = typeof payload.server_version === "string" ? payload.server_version.slice(0, 120) : null;
  const capabilities = Array.isArray(payload.capabilities)
    ? payload.capabilities.filter((entry): entry is string => typeof entry === "string").slice(0, 100)
    : payload.capabilities &&
        typeof payload.capabilities === "object" &&
        Array.isArray((payload.capabilities as { modes?: unknown }).modes)
      ? (payload.capabilities as { modes: unknown[] }).modes
          .filter((entry): entry is string => typeof entry === "string")
          .slice(0, 100)
      : [];
  return {
    serverId,
    serverOrigin,
    serverPublicJwk: jwk,
    keyThumbprint: thumbprint,
    pairingId,
    approvedPermissions,
    serverVersion,
    capabilities,
    routingMode,
  };
}

async function verifyEnrollmentReceipt(
  receipt: string,
  expected: {
    enrollmentId: string;
    workspaceId: string;
    pairingId: string;
    serverId: string;
    serverOrigin: string;
    cloudIssuer: string;
    approvedPermissions: string[];
    effectivePermissions: string[];
    grantJti: string;
    serverPublicJwk: JWK;
  },
): Promise<{
  serverVersion: string | null;
  capabilities: string[];
  permissions: string[];
  permissionCeiling: string[];
}> {
  let header: Record<string, unknown>;
  try {
    header = decodeProtectedHeader(receipt) as Record<string, unknown>;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt is malformed");
  }
  if (header.alg !== "ES256") {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt algorithm is not supported");
  }
  const jwk = validatePublicEcP256Jwk(header.jwk, 401, "INVALID_SERVER_ASSERTION");
  if (!(await samePublicKey(jwk, expected.serverPublicJwk))) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt key does not match the claimed server");
  }
  let publicKey: KeyLike;
  try {
    publicKey = (await importJWK(jwk, "ES256")) as KeyLike;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt public key is invalid");
  }
  let payload: JWTPayload;
  try {
    const verified = await compactVerify(receipt, publicKey, { algorithms: ["ES256"] });
    payload = JSON.parse(new TextDecoder().decode(verified.payload)) as JWTPayload;
  } catch {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt signature is invalid");
  }
  assertAssertionLifetime(payload, 900);
  if (payload.type !== PAIRING_RECEIPT_TYPE) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion is not a pairing receipt");
  }
  if (payload.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(403, "PRODUCT_MISMATCH", "Pairing receipt product mismatch");
  }
  if (payload.iss !== expected.serverId || payload.server_id !== expected.serverId) {
    throw new CloudHttpError(401, "SERVER_IDENTITY_MISMATCH", "Pairing receipt server identity mismatch");
  }
  if (payload.aud !== expected.cloudIssuer) {
    throw new CloudHttpError(401, "ISSUER_MISMATCH", "Pairing receipt issuer mismatch");
  }
  if (payload.workspace_id !== expected.workspaceId) {
    throw new CloudHttpError(403, "WORKSPACE_MISMATCH", "Pairing receipt workspace mismatch");
  }
  if (payload.enrollment_id !== expected.enrollmentId) {
    throw new CloudHttpError(403, "ENROLLMENT_MISMATCH", "Pairing receipt enrollment mismatch");
  }
  if (payload.pairing_id !== expected.pairingId) {
    throw new CloudHttpError(403, "PAIRING_MISMATCH", "Pairing receipt pairing mismatch");
  }
  if (payload.server_origin !== expected.serverOrigin) {
    throw new CloudHttpError(403, "SERVER_ORIGIN_MISMATCH", "Pairing receipt origin mismatch");
  }
  if (payload.grant_jti !== expected.grantJti) {
    throw new CloudHttpError(401, "PAIRING_GRANT_MISMATCH", "Pairing receipt does not match the issued grant");
  }
  const receiptCeiling = validatePairingPermissions(payload.permission_ceiling, (message) => {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", message);
  });
  const approvedSet = new Set(expected.approvedPermissions);
  if (receiptCeiling.some((entry) => !approvedSet.has(entry))) {
    throw new CloudHttpError(
      403,
      "PERMISSION_CEILING_EXCEEDED",
      "Pairing receipt ceiling exceeds the server's approved permissions",
    );
  }
  const receiptPermissions = validatePairingPermissions(payload.permissions, (message) => {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", message);
  });
  const effectiveSet = new Set(expected.effectivePermissions);
  const ceilingSet = new Set(receiptCeiling);
  if (receiptPermissions.some((entry) => !effectiveSet.has(entry) || !ceilingSet.has(entry))) {
    throw new CloudHttpError(
      403,
      "PERMISSION_CEILING_EXCEEDED",
      "Pairing receipt permissions exceed the confirmed permission ceiling",
    );
  }
  const serverVersionRaw = payload.server_version ?? payload.serverVersion;
  const capabilitiesRaw = payload.capabilities ?? payload.resource_kinds ?? payload.resourceKinds;
  return {
    serverVersion: typeof serverVersionRaw === "string" ? serverVersionRaw.slice(0, 120) : null,
    capabilities: Array.isArray(capabilitiesRaw)
      ? capabilitiesRaw.filter((entry): entry is string => typeof entry === "string").slice(0, 100)
      : [],
    permissions: receiptPermissions,
    permissionCeiling: receiptCeiling,
  };
}

function dpopHeader(request: FastifyRequest): string | undefined {
  const value = request.headers.dpop;
  return Array.isArray(value) ? value[0] : value;
}

function requestPath(request: FastifyRequest): string {
  return request.url.split("?")[0] ?? request.url;
}

async function expireIfPastDue(store: CloudStore, record: HostEnrollmentRecord): Promise<HostEnrollmentRecord> {
  if (
    (record.status === "pending" || record.status === "awaiting_confirmation") &&
    Date.parse(record.expiresAt) <= Date.now()
  ) {
    const updated = await store.updateHostEnrollment(record.workspaceId, record.id, { status: "expired" });
    return updated ?? { ...record, status: "expired" };
  }
  return record;
}

export function registerNexusEnrollmentRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    fetchImpl: FetchLike;
    tokens: CloudTokenAuthority;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, fetchImpl, tokens, billing } = options;

  async function consumeProof(request: FastifyRequest) {
    const proof = await tokens.verifyBrowserDpopProof(dpopHeader(request), {
      method: request.method,
      path: requestPath(request),
      requireAth: false,
    });
    const digest = sha256Hex(JSON.stringify([proof.jkt, proof.payload.jti]));
    if (!(await store.consumeBrowserProof(digest, 2 * DPOP_PROOF_MAX_AGE_SECONDS + 1))) {
      throw new CloudHttpError(401, "DPOP_REPLAY", "This proof has already been used");
    }
    return proof;
  }

  async function signEnrollmentGrant(input: {
    workspaceId: string;
    enrollment: HostEnrollmentRecord;
    permissions: string[];
    jkt: string;
    channel: "direct" | "gateway";
    expiresInSeconds: number;
  }) {
    const ttl = Math.max(1, Math.min(PAIRING_GRANT_TTL_SECONDS, input.expiresInSeconds));
    return tokens.sign(
      {
        type: PAIRING_GRANT_TYPE,
        token_use: "nexus-pairing-grant",
        product: NEXUS_PRODUCT,
        aud: input.enrollment.claimedServerOrigin!,
        sub: input.enrollment.claimedServerId!,
        workspace_id: input.workspaceId,
        pairing_id: input.enrollment.pairingId!,
        enrollment_id: input.enrollment.id,
        permissions: input.permissions,
        channel: input.channel,
        cnf: { jkt: input.jkt },
      },
      { expiresInSeconds: ttl },
    );
  }

  async function formatEnrollment(record: HostEnrollmentRecord) {
    const workspaceName = await store.getWorkspaceName(record.workspaceId);
    return publicEnrollment(record, {
      workspaceName,
      issuer: tokens.issuer,
      approvalUrl: approvalUrlFor(config, tokens, record.id),
    });
  }

  // Server-to-server routes mounted OUTSIDE /api/v1/ so CSRF browser Origin checks do not block CLI/server callers.
  app.post("/v1/enrollments/inspect", async (request) => {
    const input = inspectEnrollmentSchema.parse(request.body);
    if (!input.token.startsWith(ENROLLMENT_TOKEN_PREFIX)) {
      throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token was not found");
    }
    const record = await store.getHostEnrollmentByTokenHash(sha256Hex(input.token));
    if (!record || record.product !== NEXUS_PRODUCT) {
      throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token was not found");
    }
    if (record.status === "cancelled") {
      throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    if (record.status === "connected") {
      throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
    }
    const checked = await expireIfPastDue(store, record);
    if (checked.status === "expired") {
      throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    if (checked.status === "failed") {
      throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment is no longer active");
    }
    const workspaceName = (await store.getWorkspaceName(checked.workspaceId)) ?? "Workspace";
    return {
      enrollmentId: checked.id,
      product: NEXUS_PRODUCT,
      issuer: tokens.issuer,
      workspaceId: checked.workspaceId,
      workspaceName,
      name: checked.name,
      routingMode: checked.routingMode,
      expectedServerUrl: checked.expectedServerUrl,
      requestedPermissions: checked.requestedPermissions,
      expiresAt: checked.expiresAt,
      approvalUrl: approvalUrlFor(config, tokens, checked.id),
    };
  });

  app.post("/v1/enrollments/claim", async (request) => {
    const input = claimEnrollmentSchema.parse(request.body);
    if (!input.token.startsWith(ENROLLMENT_TOKEN_PREFIX)) {
      throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token was not found");
    }
    const tokenHash = sha256Hex(input.token);
    const existing = await store.getHostEnrollmentByTokenHash(tokenHash);
    if (!existing || existing.product !== NEXUS_PRODUCT) {
      throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token was not found");
    }
    if (existing.status === "cancelled") {
      throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    if (existing.status === "connected") {
      throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
    }
    const checked = await expireIfPastDue(store, existing);
    if (checked.status === "expired") {
      throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    const claim = await verifyEnrollmentClaimJwt(tokens, input.claimJwt, {
      enrollmentId: checked.id,
      expectedServerUrl: checked.expectedServerUrl,
      routingMode: checked.routingMode,
    });
    const result = await store.claimHostEnrollment({
      tokenHash,
      claimedServerId: claim.serverId,
      claimedServerOrigin: claim.serverOrigin,
      claimedServerPublicJwk: claim.serverPublicJwk as Record<string, unknown>,
      claimedServerKeyThumbprint: claim.keyThumbprint,
      claimedServerVersion: claim.serverVersion,
      claimedCapabilities: claim.capabilities,
      pairingId: claim.pairingId,
      approvedPermissions: claim.approvedPermissions,
      routingMode: claim.routingMode,
    });
    switch (result.outcome) {
      case "not_found":
        throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment token was not found");
      case "expired":
        throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
      case "cancelled":
        throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
      case "already_completed":
        throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
      case "already_claimed":
        throw new CloudHttpError(409, "ENROLLMENT_ALREADY_CLAIMED", "Enrollment token was already claimed by another server");
      case "claimed":
        await store.recordAudit({
          workspaceId: result.enrollment.workspaceId,
          accountId: result.enrollment.createdByAccountId,
          action: "host.enrollment_claimed",
          targetType: "host_enrollment",
          targetId: result.enrollment.id,
          metadata: {
            serverId: claim.serverId,
            serverOrigin: claim.serverOrigin,
            pairingId: claim.pairingId,
            routingMode: claim.routingMode,
          },
        });
        break;
      case "idempotent":
        break;
    }
    return {
      enrollmentId: result.enrollment.id,
      status: "awaiting_confirmation" as const,
      pairingId: result.enrollment.pairingId,
      approvalUrl: approvalUrlFor(config, tokens, result.enrollment.id),
      expiresAt: result.enrollment.expiresAt,
    };
  });

  // Browser-facing enrollment & discovery routes under /api/v1/ (owner/admin role required).
  app.post("/api/v1/workspaces/:workspaceId/hosts/discover", async (request) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = discoverHostSchema.parse(request.body);
    const origin = endpointOrigin(input.serverUrl);
    if (isPrivateOrLoopbackOrigin(origin)) {
      throw new CloudHttpError(
        400,
        "INVALID_HOST_CONFIG",
        "Local and private network servers must be discovered directly from the browser",
      );
    }
    try {
      validateEndpointForRouting(origin, "proxy");
    } catch (error) {
      throw new CloudHttpError(
        400,
        "INVALID_HOST_CONFIG",
        error instanceof Error ? error.message : "Invalid remote server URL",
      );
    }
    const unavailable = {
      reachable: false,
      serverOrigin: origin,
      enrollmentSupported: false,
      interactiveApprovalSupported: false,
      legacyCodeSupported: false,
      serverId: null,
      keyThumbprint: null,
      modes: [] as string[],
      protocolVersion: null,
    };
    let response: Response;
    try {
      response = await fetchImpl(`${origin}/v1/pairing/capabilities`, {
        method: "GET",
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(8_000),
      });
    } catch {
      return unavailable;
    }
    if (response.status === 404 || response.status === 405) {
      try {
        const health = await fetchImpl(`${origin}/health`, {
          method: "GET",
          headers: { accept: "application/json" },
          redirect: "error",
          signal: AbortSignal.timeout(5_000),
        });
        if (!health.ok) return unavailable;
        return {
          reachable: true,
          serverOrigin: origin,
          enrollmentSupported: false,
          interactiveApprovalSupported: false,
          legacyCodeSupported: true,
          serverId: null,
          keyThumbprint: null,
          modes: ["code"],
          protocolVersion: null,
        };
      } catch {
        return unavailable;
      }
    }
    if (!response.ok) return unavailable;
    let payload: Record<string, unknown> | null = null;
    try {
      const parsed = (await response.json()) as unknown;
      payload = parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return unavailable;
    }
    if (!payload) return unavailable;
    if (payload.product !== NEXUS_PRODUCT) {
      throw new CloudHttpError(403, "PRODUCT_MISMATCH", "Remote server is not a Nexus Agent Server");
    }
    const modes = Array.isArray(payload.modes)
      ? payload.modes.filter((entry): entry is string => typeof entry === "string").slice(0, 20)
      : [];
    return {
      reachable: true,
      serverOrigin: origin,
      enrollmentSupported: Boolean(payload.enrollmentSupported === true || modes.includes("enrollment")),
      interactiveApprovalSupported: Boolean(payload.interactiveApprovalSupported === true),
      legacyCodeSupported: modes.includes("code"),
      serverId: typeof payload.serverId === "string" ? payload.serverId : null,
      keyThumbprint: typeof payload.keyThumbprint === "string" ? payload.keyThumbprint : null,
      modes,
      protocolVersion: typeof payload.protocolVersion === "string" ? payload.protocolVersion : null,
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/enrollments", async (request, reply) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = createEnrollmentSchema.parse(request.body ?? {});
    let expectedServerUrl: string | null = null;
    let routingMode: CloudHostRoutingMode | null = input.routingMode ?? null;
    if (input.expectedServerUrl) {
      expectedServerUrl = endpointOrigin(input.expectedServerUrl);
      const inferredMode: CloudHostRoutingMode = isPrivateOrLoopbackOrigin(expectedServerUrl) ? "direct" : "proxy";
      if (routingMode && routingMode !== inferredMode) {
        throw new CloudHttpError(
          400,
          "INVALID_HOST_CONFIG",
          inferredMode === "direct"
            ? "Local and private network servers must use a direct browser connection"
            : "Public remote servers must use the Cloud proxy connection",
        );
      }
      routingMode = inferredMode;
      try {
        validateEndpointForRouting(expectedServerUrl, routingMode);
      } catch (error) {
        throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid server URL");
      }
    }
    const preset: EnrollmentPermissionPreset | undefined =
      input.preset ?? (input.requestedPermissions ? undefined : "operator");
    const requestedPermissions = input.requestedPermissions
      ? validatePairingPermissions(input.requestedPermissions, (message) => {
          throw new CloudHttpError(400, "INVALID_INPUT", message);
        })
      : [...ENROLLMENT_PERMISSION_PRESETS[preset ?? "operator"]];
    const token = generateEnrollmentToken();
    const enrollmentId = randomUUID();
    const expiresAt = new Date(Date.now() + ENROLLMENT_TOKEN_TTL_SECONDS * 1000).toISOString();
    const record = await store.createHostEnrollment({
      id: enrollmentId,
      workspaceId,
      createdByAccountId: account.id,
      product: NEXUS_PRODUCT,
      tokenHash: sha256Hex(token),
      name: input.name ?? "Nexus server",
      deviceId: input.deviceId ?? requestDeviceId(request) ?? "default",
      routingMode,
      expectedServerUrl,
      requestedPermissions,
      expiresAt,
    });
    const approvalUrl = approvalUrlFor(config, tokens, record.id);
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: "host.enrollment_created",
      targetType: "host_enrollment",
      targetId: record.id,
      metadata: {
        routingMode,
        expectedServerUrl,
        requestedPermissions,
        expiresAt,
      },
    });
    reply.code(201);
    return {
      enrollment: await formatEnrollment(record),
      token,
      expiresAt,
      commands: buildEnrollmentCommands({
        token,
        issuer: tokens.issuer,
        permissions: requestedPermissions,
        ...(preset ? { preset } : {}),
        expectedServerUrl,
      }),
      approvalUrl,
      browserApproval: browserApprovalHandoff({
        serverOrigin: expectedServerUrl,
        token,
        issuer: tokens.issuer,
      }),
    };
  });

  app.get("/api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, enrollmentId } = request.params as { workspaceId: string; enrollmentId: string };
    await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const record = await store.getHostEnrollmentById(workspaceId, enrollmentId);
    if (!record) throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment was not found");
    const checked = await expireIfPastDue(store, record);
    return { enrollment: await formatEnrollment(checked) };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId/confirm", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, enrollmentId } = request.params as { workspaceId: string; enrollmentId: string };
    const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = confirmEnrollmentSchema.parse(request.body ?? undefined);
    const record = await store.getHostEnrollmentById(workspaceId, enrollmentId);
    if (!record) throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment was not found");
    if (record.status === "connected") {
      const host = record.hostId ? await store.getHost(workspaceId, record.hostId) : null;
      return {
        mode: record.routingMode,
        enrollment: await formatEnrollment(record),
        ...(host ? { host: publicHost(host) } : {}),
      };
    }
    if (record.status === "cancelled") {
      throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    const checked = await expireIfPastDue(store, record);
    if (checked.status === "expired") {
      throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    if (checked.status !== "awaiting_confirmation") {
      throw new CloudHttpError(409, "ENROLLMENT_NOT_CLAIMED", "Enrollment has not been claimed by a server yet");
    }
    if (
      !checked.claimedServerOrigin ||
      !checked.claimedServerId ||
      !checked.claimedServerPublicJwk ||
      !checked.pairingId
    ) {
      throw new CloudHttpError(409, "ENROLLMENT_NOT_CLAIMED", "Enrollment claim data is incomplete");
    }
    const approvedSet = new Set(checked.approvedPermissions);
    let selectedSet: Set<string> | null = null;
    if (input?.selectedPermissions !== undefined) {
      const selected = validatePairingPermissions(input.selectedPermissions, (message) => {
        throw new CloudHttpError(400, "INVALID_INPUT", message);
      });
      if (selected.some((permission) => !approvedSet.has(permission))) {
        throw new CloudHttpError(
          403,
          "PERMISSION_CEILING_EXCEEDED",
          "Selected permissions exceed the server's approved permission ceiling",
        );
      }
      selectedSet = new Set(selected);
    }
    const requestedSet = new Set(checked.requestedPermissions);
    const roleAllowedSet = new Set(permissionsForRole(workspace.role, checked.approvedPermissions));
    const effectivePermissions = checked.approvedPermissions.filter(
      (permission) =>
        requestedSet.has(permission) &&
        roleAllowedSet.has(permission) &&
        (selectedSet ? selectedSet.has(permission) : true),
    );
    if (effectivePermissions.length === 0) {
      throw new CloudHttpError(
        403,
        "NO_PAIRING_PERMISSIONS",
        "No permissions remain within the requested, approved and role ceilings",
      );
    }
    const actualMode: CloudHostRoutingMode = isPrivateOrLoopbackOrigin(checked.claimedServerOrigin)
      ? "direct"
      : "proxy";
    try {
      validateEndpointForRouting(checked.claimedServerOrigin, actualMode);
    } catch (error) {
      throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid server origin");
    }
    const effectiveName = input?.name ?? checked.name;
    const effectiveDeviceId = input?.deviceId ?? requestDeviceId(request) ?? checked.deviceId ?? "default";
    const expiresInSeconds = Math.max(1, Math.floor((Date.parse(checked.expiresAt) - Date.now()) / 1000));
    const activateUrl = `${checked.claimedServerOrigin}/v1/pairing/enroll/activate`;
    const nowIso = new Date().toISOString();

    if (actualMode === "direct") {
      // NEVER connect to localhost/loopback/private hosts from the Cloud backend.
      const proof = await consumeProof(request);
      const grant = await signEnrollmentGrant({
        workspaceId,
        enrollment: checked,
        permissions: effectivePermissions,
        jkt: proof.jkt,
        channel: "direct",
        expiresInSeconds,
      });
      const updated = await store.updateHostEnrollment(workspaceId, checked.id, {
        name: effectiveName,
        deviceId: effectiveDeviceId,
        routingMode: "direct",
        effectivePermissions,
        grantJti: grant.jti,
        dpopJkt: proof.jkt,
        confirmedAt: nowIso,
      }, "awaiting_confirmation");
      if (!updated) {
        throw new CloudHttpError(409, "ENROLLMENT_STATE_CHANGED", "Enrollment state changed before confirmation completed");
      }
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.enrollment_confirmed_direct",
        targetType: "host_enrollment",
        targetId: checked.id,
        metadata: {
          serverId: checked.claimedServerId,
          pairingId: checked.pairingId,
          effectivePermissions,
        },
      });
      return {
        mode: "direct" as const,
        enrollment: await formatEnrollment(updated),
        grantToken: grant.token,
        activateUrl,
        pairingId: checked.pairingId,
        enrollmentId: checked.id,
      };
    }

    const grant = await signEnrollmentGrant({
      workspaceId,
      enrollment: checked,
      permissions: effectivePermissions,
      jkt: tokens.gatewayDpopJkt,
      channel: "gateway",
      expiresInSeconds,
    });
    const proof = await tokens.createGatewayDpopProof({
      method: "POST",
      url: activateUrl,
      token: grant.token,
    });
    const activated = await callAgentServerJson(fetchImpl, activateUrl, {
      method: "POST",
      headers: {
        authorization: `DPoP ${grant.token}`,
        dpop: proof,
      },
      body: JSON.stringify({
        enrollmentId: checked.id,
        pairingId: checked.pairingId,
      }),
    });
    if (typeof activated.receipt !== "string") {
      throw new CloudHttpError(502, "PAIRING_EXCHANGE_FAILED", "Agent Server did not return a pairing receipt");
    }
    const receipt = await verifyEnrollmentReceipt(activated.receipt, {
      enrollmentId: checked.id,
      workspaceId,
      pairingId: checked.pairingId,
      serverId: checked.claimedServerId,
      serverOrigin: checked.claimedServerOrigin,
      cloudIssuer: tokens.issuer,
      approvedPermissions: checked.approvedPermissions,
      effectivePermissions,
      grantJti: grant.jti,
      serverPublicJwk: checked.claimedServerPublicJwk as unknown as JWK,
    });
    const upserted = await upsertPairedHost(store, {
      workspaceId,
      accountId: account.id,
      kind: "external",
      name: effectiveName,
      endpointUrl: checked.claimedServerOrigin,
      routingMode: "proxy",
      deviceId: effectiveDeviceId,
      pairingId: checked.pairingId,
      serverId: checked.claimedServerId,
      serverOrigin: checked.claimedServerOrigin,
      serverPublicJwk: checked.claimedServerPublicJwk as unknown as JWK,
      permissionCeiling: receipt.permissions,
      cloudIssuer: tokens.issuer,
      version: receipt.serverVersion ?? checked.claimedServerVersion,
      capabilities: receipt.capabilities.length > 0 ? receipt.capabilities : checked.claimedCapabilities,
    });
    const completed = await store.updateHostEnrollment(
      workspaceId,
      checked.id,
      {
        status: "connected",
        name: effectiveName,
        deviceId: effectiveDeviceId,
        routingMode: "proxy",
        effectivePermissions: receipt.permissions,
        grantJti: grant.jti,
        dpopJkt: tokens.gatewayDpopJkt,
        hostId: upserted.host.id,
        confirmedAt: nowIso,
        completedAt: nowIso,
      },
      "awaiting_confirmation",
    );
    if (!completed) {
      const latest = await store.getHostEnrollmentById(workspaceId, checked.id);
      if (latest?.status === "connected") {
        return {
          mode: "proxy" as const,
          enrollment: await formatEnrollment(latest),
          host: publicHost(upserted.host),
        };
      }
      throw new CloudHttpError(409, "ENROLLMENT_STATE_CHANGED", "Enrollment state changed during activation");
    }
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: upserted.created ? "host.enrolled" : "host.reenrolled",
      targetType: "host",
      targetId: upserted.host.id,
      metadata: {
        enrollmentId: checked.id,
        routingMode: "proxy",
        serverId: checked.claimedServerId,
        pairingId: checked.pairingId,
        effectivePermissions: receipt.permissions,
      },
    });
    await autoProvisionManagedSearchOnHost({
      config,
      store,
      tokens,
      fetchImpl,
      billing,
      account,
      workspace,
      workspaceId,
      host: upserted.host,
    });
    return {
      mode: "proxy" as const,
      enrollment: await formatEnrollment(completed),
      host: publicHost(upserted.host),
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId/finalize", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, enrollmentId } = request.params as { workspaceId: string; enrollmentId: string };
    await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = finalizeEnrollmentSchema.parse(request.body);
    const proof = await consumeProof(request);
    const record = await store.getHostEnrollmentById(workspaceId, enrollmentId);
    if (!record) throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment was not found");
    if (record.status === "connected") {
      throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
    }
    if (record.status === "cancelled") {
      throw new CloudHttpError(409, "ENROLLMENT_CANCELLED", "Enrollment has been cancelled");
    }
    const checked = await expireIfPastDue(store, record);
    if (checked.status === "expired") {
      throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    if (
      checked.status !== "awaiting_confirmation" ||
      checked.routingMode !== "direct" ||
      !checked.grantJti ||
      !checked.dpopJkt ||
      !checked.claimedServerId ||
      !checked.claimedServerOrigin ||
      !checked.claimedServerPublicJwk ||
      !checked.pairingId
    ) {
      throw new CloudHttpError(409, "ENROLLMENT_NOT_CONFIRMED", "Direct enrollment has not been confirmed yet");
    }
    if (proof.jkt !== checked.dpopJkt) {
      throw new CloudHttpError(401, "DPOP_PROOF_INVALID", "DPoP proof key does not match the confirmed browser key");
    }
    const receipt = await verifyEnrollmentReceipt(input.receipt, {
      enrollmentId: checked.id,
      workspaceId,
      pairingId: checked.pairingId,
      serverId: checked.claimedServerId,
      serverOrigin: checked.claimedServerOrigin,
      cloudIssuer: tokens.issuer,
      approvedPermissions: checked.approvedPermissions,
      effectivePermissions: checked.effectivePermissions,
      grantJti: checked.grantJti,
      serverPublicJwk: checked.claimedServerPublicJwk as unknown as JWK,
    });
    const upserted = await upsertPairedHost(store, {
      workspaceId,
      accountId: account.id,
      kind: "external",
      name: checked.name,
      endpointUrl: checked.claimedServerOrigin,
      routingMode: "direct",
      deviceId: checked.deviceId,
      pairingId: checked.pairingId,
      serverId: checked.claimedServerId,
      serverOrigin: checked.claimedServerOrigin,
      serverPublicJwk: checked.claimedServerPublicJwk as unknown as JWK,
      permissionCeiling: receipt.permissions,
      cloudIssuer: tokens.issuer,
      version: receipt.serverVersion ?? checked.claimedServerVersion,
      capabilities: receipt.capabilities.length > 0 ? receipt.capabilities : checked.claimedCapabilities,
    });
    const completedAt = new Date().toISOString();
    const completed = await store.updateHostEnrollment(
      workspaceId,
      checked.id,
      {
        status: "connected",
        hostId: upserted.host.id,
        effectivePermissions: receipt.permissions,
        completedAt,
      },
      "awaiting_confirmation",
    );
    if (!completed) {
      throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
    }
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: upserted.created ? "host.enrolled" : "host.reenrolled",
      targetType: "host",
      targetId: upserted.host.id,
      metadata: {
        enrollmentId: checked.id,
        routingMode: "direct",
        serverId: checked.claimedServerId,
        pairingId: checked.pairingId,
        effectivePermissions: receipt.permissions,
      },
    });
    return {
      mode: "direct" as const,
      enrollment: await formatEnrollment(completed),
      host: publicHost(upserted.host),
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/enrollments/:enrollmentId/cancel", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, enrollmentId } = request.params as { workspaceId: string; enrollmentId: string };
    await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const record = await store.getHostEnrollmentById(workspaceId, enrollmentId);
    if (!record) throw new CloudHttpError(404, "ENROLLMENT_NOT_FOUND", "Enrollment was not found");
    if (record.status === "connected") {
      throw new CloudHttpError(409, "ENROLLMENT_ALREADY_COMPLETED", "Enrollment has already completed");
    }
    if (record.status === "cancelled") {
      return { enrollment: await formatEnrollment(record) };
    }
    const checked = await expireIfPastDue(store, record);
    if (checked.status === "expired") {
      throw new CloudHttpError(410, "ENROLLMENT_EXPIRED", "Enrollment token has expired");
    }
    const cancelledAt = new Date().toISOString();
    const updated = await store.updateHostEnrollment(workspaceId, checked.id, {
      status: "cancelled",
      cancelledAt,
    });
    const finalRecord = updated ?? { ...checked, status: "cancelled" as const, cancelledAt };
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: "host.enrollment_cancelled",
      targetType: "host_enrollment",
      targetId: checked.id,
      metadata: { previousStatus: checked.status },
    });
    return { enrollment: await formatEnrollment(finalRecord) };
  });
}

export type { CloudAccount };
