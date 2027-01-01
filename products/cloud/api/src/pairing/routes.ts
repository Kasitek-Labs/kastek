import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { calculateJwkThumbprint, type JWK, type JWTPayload } from "jose";
import type { CloudAccount, CloudWorkspace } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore, HostRecord, PendingPairingRecord } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { DuplicateResourceError, NotFoundError } from "../store/errors.js";
import { hostVisibleTo, requestDeviceId } from "../hosts/routes.js";
import type { FetchLike } from "../hosts/verify.js";
import { normalizeEndpointUrl, validateEndpointForRouting } from "../hosts/verify.js";
import { publicHost, type PublicCloudHost } from "../hosts/public.js";
import {
  DPOP_PROOF_MAX_AGE_SECONDS,
  NEXUS_PRODUCT,
  PAIRING_GRANT_TTL_SECONDS,
  PairingHttpError,
  isLoopbackOrPrivateHostname,
  permissionsForRole,
  sha256Hex,
  validatePairingPermissions,
  type CloudTokenAuthority,
} from "./tokens.js";
import {
  issueDelegatedAccessToken,
  liveWorkspace,
  liveWorkspaceWithRole,
  requireActivePairedHost,
  signRevocationToken,
} from "./delegation.js";
import type { CloudBillingClient } from "../billing/client.js";
import { autoProvisionManagedSearchOnHost } from "../search/managed.js";

const PAIRING_INFO_TYPE = "nexus-pairing-info";
const PAIRING_RECEIPT_TYPE = "nexus-pairing-receipt";
const PAIRING_GRANT_TYPE = "nexus-pairing-grant";

const startPairingSchema = z.object({
  name: z.string().trim().min(1).max(80),
  endpointUrl: z.string().trim().url(),
  routingMode: z.enum(["direct", "proxy"]).optional(),
  code: z.string().trim().min(16).max(256),
  deviceId: z.string().trim().min(1).max(128).optional(),
  serverInfo: z.string().trim().min(20).max(20000).optional(),
  clientVerification: z.unknown().optional(),
});

const finalizePairingSchema = z.object({
  pendingId: z.string().trim().uuid(),
  receipt: z.string().trim().min(20).max(20000),
});

function dpopHeader(request: FastifyRequest): string | undefined {
  const value = request.headers.dpop;
  return Array.isArray(value) ? value[0] : value;
}

function pairingPath(request: FastifyRequest): string {
  return request.url.split("?")[0] ?? request.url;
}

function endpointOrigin(raw: string): string {
  const normalized = normalizeEndpointUrl(raw);
  const parsed = new URL(normalized);
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new CloudHttpError(400, "INVALID_HOST_URL", "Pairing requires an Agent Server origin without a path");
  }
  return parsed.origin;
}

function parseClaimString(payload: JWTPayload, key: string): string {
  const value = payload[key];
  if (typeof value !== "string" || !value) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", `Server assertion is missing ${key}`);
  }
  return value;
}

function assertAssertionLifetime(payload: JWTPayload, maxAgeSeconds = 900): void {
  const now = Math.floor(Date.now() / 1000);
  const iat = typeof payload.iat === "number" ? payload.iat : null;
  const exp = typeof payload.exp === "number" ? payload.exp : null;
  if (iat === null || exp === null || exp <= now || iat > now + 30 || exp - iat > maxAgeSeconds) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion lifetime is invalid or expired");
  }
}

interface VerifiedPairingInfo {
  pairingId: string;
  serverId: string;
  serverOrigin: string;
  cloudIssuer: string;
  cloudWorkspaceId: string;
  permissionCeiling: string[];
  serverVersion: string | null;
  capabilities: string[];
  serverPublicJwk: JWK;
  codeExpiresAt: string;
}

async function verifyPairingInfo(
  tokens: CloudTokenAuthority,
  serverInfo: string,
  expected: { workspaceId: string; endpointOrigin: string },
): Promise<VerifiedPairingInfo> {
  let verified: Awaited<ReturnType<CloudTokenAuthority["verifyServerAssertion"]>>;
  try {
    verified = await tokens.verifyServerAssertion(serverInfo);
  } catch (error) {
    if (error instanceof PairingHttpError) {
      throw new CloudHttpError(error.statusCode, error.code, error.message);
    }
    throw error;
  }
  const { payload, jwk } = verified;
  assertAssertionLifetime(payload, 900);
  if (payload.type !== PAIRING_INFO_TYPE) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion is not pairing information");
  }
  const serverId = parseClaimString(payload, "serverId");
  if (payload.iss !== serverId) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion issuer does not match server identity");
  }
  const pairingId = parseClaimString(payload, "pairingId");
  const serverOrigin = parseClaimString(payload, "serverOrigin");
  const cloudIssuer = parseClaimString(payload, "cloudIssuer");
  const cloudWorkspaceId = parseClaimString(payload, "cloudWorkspaceId");
  if (payload.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server pairing product mismatch");
  }
  if (cloudIssuer !== tokens.issuer) {
    throw new CloudHttpError(403, "ISSUER_MISMATCH", "Pairing code was approved for another Cloud issuer");
  }
  if (cloudWorkspaceId !== expected.workspaceId) {
    throw new CloudHttpError(403, "WORKSPACE_MISMATCH", "Pairing code was approved for another workspace");
  }
  if (serverOrigin !== expected.endpointOrigin) {
    throw new CloudHttpError(403, "SERVER_ORIGIN_MISMATCH", "Pairing code was approved for another server origin");
  }
  let permissionCeiling: string[];
  try {
    permissionCeiling = validatePairingPermissions(payload.permissionCeiling, (message) => {
      throw new CloudHttpError(400, "INVALID_SERVER_ASSERTION", message);
    });
  } catch (error) {
    if (error instanceof CloudHttpError) throw error;
    throw new CloudHttpError(400, "INVALID_SERVER_ASSERTION", "Server permission ceiling is invalid");
  }
  const codeExpiresAt = parseClaimString(payload, "codeExpiresAt");
  if (Number.isNaN(Date.parse(codeExpiresAt)) || Date.parse(codeExpiresAt) <= Date.now()) {
    throw new CloudHttpError(410, "PAIRING_CODE_EXPIRED", "Pairing code has expired");
  }
  const resourceKinds = Array.isArray(payload.resourceKinds)
    ? payload.resourceKinds.filter((entry): entry is string => typeof entry === "string").slice(0, 100)
    : [];
  return {
    pairingId,
    serverId,
    serverOrigin,
    cloudIssuer,
    cloudWorkspaceId,
    permissionCeiling,
    serverVersion: typeof payload.serverVersion === "string" ? payload.serverVersion.slice(0, 120) : null,
    capabilities: resourceKinds,
    serverPublicJwk: jwk,
    codeExpiresAt,
  };
}

async function samePublicKey(left: unknown, right: unknown): Promise<boolean> {
  try {
    const a = await calculateJwkThumbprint(left as JWK, "sha256");
    const b = await calculateJwkThumbprint(right as JWK, "sha256");
    return a === b;
  } catch {
    return false;
  }
}

async function verifyPairingReceipt(
  tokens: CloudTokenAuthority,
  receipt: string,
  expected: {
    workspaceId: string;
    pairingId: string;
    serverId: string;
    serverOrigin: string;
    cloudIssuer: string;
    permissionCeiling: string[];
    grantJti: string;
    serverPublicJwk: JWK;
  },
): Promise<{
  serverVersion: string | null;
  capabilities: string[];
  permissions: string[];
}> {
  let verified: Awaited<ReturnType<CloudTokenAuthority["verifyServerAssertion"]>>;
  try {
    verified = await tokens.verifyServerAssertion(receipt);
  } catch (error) {
    if (error instanceof PairingHttpError) {
      throw new CloudHttpError(error.statusCode, error.code, error.message);
    }
    throw error;
  }
  const { payload, jwk } = verified;
  assertAssertionLifetime(payload, 900);
  if (!(await samePublicKey(jwk, expected.serverPublicJwk))) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt key does not match the paired server");
  }
  if (payload.type !== PAIRING_RECEIPT_TYPE) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Server assertion is not a pairing receipt");
  }
  if (payload.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", "Pairing receipt product mismatch");
  }
  if (payload.iss !== expected.serverId || payload.serverId !== expected.serverId) {
    throw new CloudHttpError(401, "SERVER_IDENTITY_MISMATCH", "Pairing receipt server identity mismatch");
  }
  if (payload.aud !== expected.cloudIssuer || payload.cloudIssuer !== expected.cloudIssuer) {
    throw new CloudHttpError(401, "ISSUER_MISMATCH", "Pairing receipt issuer mismatch");
  }
  if (payload.cloudWorkspaceId !== expected.workspaceId) {
    throw new CloudHttpError(403, "WORKSPACE_MISMATCH", "Pairing receipt workspace mismatch");
  }
  if (payload.pairingId !== expected.pairingId) {
    throw new CloudHttpError(403, "PAIRING_MISMATCH", "Pairing receipt pairing mismatch");
  }
  if (payload.serverOrigin !== expected.serverOrigin) {
    throw new CloudHttpError(403, "SERVER_ORIGIN_MISMATCH", "Pairing receipt origin mismatch");
  }
  if (payload.grantJti !== expected.grantJti) {
    throw new CloudHttpError(401, "PAIRING_GRANT_MISMATCH", "Pairing receipt does not match the issued grant");
  }
  const receiptCeiling = validatePairingPermissions(payload.permissionCeiling, (message) => {
    throw new CloudHttpError(401, "INVALID_SERVER_ASSERTION", message);
  });
  const expectedCeiling = [...expected.permissionCeiling].sort();
  if (JSON.stringify([...receiptCeiling].sort()) !== JSON.stringify(expectedCeiling)) {
    throw new CloudHttpError(401, "PERMISSION_CEILING_MISMATCH", "Pairing receipt ceiling does not match the approved ceiling");
  }
  const permissions = Array.isArray(payload.permissions)
    ? payload.permissions.filter((entry): entry is string => typeof entry === "string")
    : [];
  const resourceKinds = Array.isArray(payload.resourceKinds)
    ? payload.resourceKinds.filter((entry): entry is string => typeof entry === "string").slice(0, 100)
    : [];
  return {
    serverVersion: typeof payload.serverVersion === "string" ? payload.serverVersion.slice(0, 120) : null,
    capabilities: resourceKinds,
    permissions,
  };
}

async function upsertPairedHost(
  store: CloudStore,
  input: {
    workspaceId: string;
    account: CloudAccount;
    name: string;
    endpointUrl: string;
    routingMode: "direct" | "proxy";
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
    role: "paired",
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
    ownerAccountId: input.account.id,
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
      kind: "external",
      endpointUrl: input.endpointUrl,
      routingMode: input.routingMode,
      deviceId: input.deviceId,
      ownerAccountId: input.account.id,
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

async function callAgentServerJson(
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
    payload = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = payload && typeof payload.error === "object" && payload.error !== null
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

export function registerNexusPairingRoutes(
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
      path: pairingPath(request),
      requireAth: false,
    });
    // A proof can be issued up to one skew window ahead and accepted one window later.
    const digest = sha256Hex(JSON.stringify([proof.jkt, proof.payload.jti]));
    if (!(await store.consumeBrowserProof(digest, 2 * DPOP_PROOF_MAX_AGE_SECONDS + 1))) {
      throw new CloudHttpError(401, "DPOP_REPLAY", "This proof has already been used");
    }
    return proof;
  }

  const pendingGrantToken = async (input: {
    account: CloudAccount;
    workspace: CloudWorkspace;
    info: VerifiedPairingInfo;
    permissions: string[];
    jkt: string;
    channel: "direct" | "gateway";
    expiresInSeconds: number;
    jti?: string;
  }) => {
    const exp = Math.max(1, Math.min(PAIRING_GRANT_TTL_SECONDS, input.expiresInSeconds));
    const issued = await tokens.sign(
      {
        type: PAIRING_GRANT_TYPE,
        token_use: "nexus-pairing-grant",
        aud: input.info.serverId,
        sub: input.account.id,
        email: input.account.email,
        name: input.account.displayName,
        workspace: input.workspace.id,
        pairing: input.info.pairingId,
        product: NEXUS_PRODUCT,
        permissions: input.permissions,
        channel: input.channel,
        cnf: { jkt: input.jkt },
      },
      { expiresInSeconds: exp, ...(input.jti ? { jti: input.jti } : {}) },
    );
    return issued;
  };

  app.post("/api/v1/workspaces/:workspaceId/hosts/pairing/start", async (request, reply) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = startPairingSchema.parse(request.body);
    const endpointUrl = endpointOrigin(input.endpointUrl);
    const autoMode = isLoopbackOrPrivateHostname(new URL(endpointUrl).hostname) ? "direct" : "proxy";
    const routingMode = input.routingMode ?? autoMode;
    try {
      validateEndpointForRouting(endpointUrl, routingMode);
    } catch (error) {
      throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid routing configuration");
    }
    const deviceId = input.deviceId ?? requestDeviceId(request) ?? "default";

    if (routingMode === "direct") {
      if (!input.serverInfo) {
        throw new CloudHttpError(422, "SERVER_INFO_REQUIRED", "Inspect the Agent Server pairing code from this browser first");
      }
      const proof = await consumeProof(request);
      const info = await verifyPairingInfo(tokens, input.serverInfo, { workspaceId, endpointOrigin: endpointUrl });
      const permissions = permissionsForRole(workspace.role, info.permissionCeiling);
      if (permissions.length === 0) {
        throw new CloudHttpError(403, "NO_PAIRING_PERMISSIONS", "No permissions are permitted by the local ceiling");
      }
      const now = Date.now();
      const expiresAtMs = Math.min(now + PAIRING_GRANT_TTL_SECONDS * 1000, Date.parse(info.codeExpiresAt));
      if (expiresAtMs <= now) {
        throw new CloudHttpError(410, "PAIRING_CODE_EXPIRED", "Pairing code has expired");
      }
      const pendingId = randomUUID();
      const grantJti = randomUUID();
      const pending = await store.createPendingPairing({
        id: pendingId,
        workspaceId,
        accountId: account.id,
        routingMode,
        name: input.name,
        endpointUrl,
        deviceId,
        pairingId: info.pairingId,
        serverId: info.serverId,
        serverOrigin: info.serverOrigin,
        serverPublicJwk: info.serverPublicJwk as unknown as Record<string, unknown>,
        cloudIssuer: info.cloudIssuer,
        cloudWorkspaceId: info.cloudWorkspaceId,
        permissionCeiling: info.permissionCeiling,
        permissions,
        grantJti,
        codeHash: sha256Hex(input.code),
        dpopJkt: proof.jkt,
        expiresAt: new Date(expiresAtMs).toISOString(),
      });
      const grant = await pendingGrantToken({
        account,
        workspace,
        info,
        permissions,
        jkt: proof.jkt,
        channel: "direct",
        expiresInSeconds: Math.max(1, Math.floor((expiresAtMs - now) / 1000)),
        jti: grantJti,
      });
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.pairing_started",
        targetType: "host",
        targetId: null,
        metadata: { routingMode, serverId: info.serverId, pairingId: info.pairingId },
      });
      return {
        mode: "direct",
        pendingId: pending.id,
        grantToken: grant.token,
        expiresAt: pending.expiresAt,
        pairing: {
          pairingId: info.pairingId,
          serverId: info.serverId,
          serverOrigin: info.serverOrigin,
          cloudIssuer: info.cloudIssuer,
          cloudWorkspaceId: info.cloudWorkspaceId,
          permissionCeiling: info.permissionCeiling,
          permissions,
          serverVersion: info.serverVersion,
        },
      };
    }

    // Remote servers exchange through this authenticated Cloud gateway.
    const inspected = await callAgentServerJson(fetchImpl, `${endpointUrl}/v1/pairing/inspect`, {
      method: "POST",
      body: JSON.stringify({ code: input.code }),
    });
    if (typeof inspected.serverInfo !== "string") {
      throw new CloudHttpError(502, "PAIRING_EXCHANGE_FAILED", "Agent Server did not return pairing information");
    }
    const info = await verifyPairingInfo(tokens, inspected.serverInfo, { workspaceId, endpointOrigin: endpointUrl });
    const permissions = permissionsForRole(workspace.role, info.permissionCeiling);
    if (permissions.length === 0) {
      throw new CloudHttpError(403, "NO_PAIRING_PERMISSIONS", "No permissions are permitted by the local ceiling");
    }
    const expiresAtMs = Math.min(Date.now() + PAIRING_GRANT_TTL_SECONDS * 1000, Date.parse(info.codeExpiresAt));
    if (expiresAtMs <= Date.now()) {
      throw new CloudHttpError(410, "PAIRING_CODE_EXPIRED", "Pairing code has expired");
    }
    const grant = await pendingGrantToken({
      account,
      workspace,
      info,
      permissions,
      jkt: tokens.gatewayDpopJkt,
      channel: "gateway",
      expiresInSeconds: Math.max(1, Math.floor((expiresAtMs - Date.now()) / 1000)),
    });
    const completeUrl = `${endpointUrl}/v1/pairing/complete`;
    const proof = await tokens.createGatewayDpopProof({
      method: "POST",
      url: completeUrl,
      token: grant.token,
    });
    const completed = await callAgentServerJson(fetchImpl, completeUrl, {
      method: "POST",
      headers: {
        authorization: `DPoP ${grant.token}`,
        dpop: proof,
      },
      body: JSON.stringify({ code: input.code }),
    });
    if (typeof completed.receipt !== "string") {
      throw new CloudHttpError(502, "PAIRING_EXCHANGE_FAILED", "Agent Server did not return a pairing receipt");
    }
    const receipt = await verifyPairingReceipt(tokens, completed.receipt, {
      workspaceId,
      pairingId: info.pairingId,
      serverId: info.serverId,
      serverOrigin: info.serverOrigin,
      cloudIssuer: info.cloudIssuer,
      permissionCeiling: info.permissionCeiling,
      grantJti: grant.jti,
      serverPublicJwk: info.serverPublicJwk,
    });
    const upserted = await upsertPairedHost(store, {
      workspaceId,
      account,
      name: input.name,
      endpointUrl,
      routingMode: "proxy",
      deviceId,
      pairingId: info.pairingId,
      serverId: info.serverId,
      serverOrigin: info.serverOrigin,
      serverPublicJwk: info.serverPublicJwk,
      permissionCeiling: info.permissionCeiling,
      cloudIssuer: info.cloudIssuer,
      version: receipt.serverVersion ?? info.serverVersion,
      capabilities: receipt.capabilities.length > 0 ? receipt.capabilities : info.capabilities,
    });
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: upserted.created ? "host.paired" : "host.repaired",
      targetType: "host",
      targetId: upserted.host.id,
      metadata: {
        routingMode: "proxy",
        serverId: info.serverId,
        pairingId: info.pairingId,
        permissionCeiling: info.permissionCeiling,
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
    reply.code(upserted.created ? 201 : 200);
    return {
      mode: "proxy",
      host: publicHost(upserted.host),
      pairing: {
        pairingId: info.pairingId,
        serverId: info.serverId,
        serverOrigin: info.serverOrigin,
        cloudIssuer: info.cloudIssuer,
        cloudWorkspaceId: info.cloudWorkspaceId,
        permissionCeiling: info.permissionCeiling,
        permissions,
        serverVersion: receipt.serverVersion ?? info.serverVersion,
      },
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/pairing/finalize", async (request) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const input = finalizePairingSchema.parse(request.body);
    const pending = await store.getPendingPairing(workspaceId, input.pendingId);
    if (
      !pending ||
      pending.routingMode !== "direct" ||
      pending.accountId !== account.id ||
      pending.usedAt !== null ||
      new Date(pending.expiresAt).getTime() <= Date.now()
    ) {
      throw new CloudHttpError(409, "PENDING_PAIRING_INVALID", "Pending pairing was not found or has expired");
    }
    const receipt = await verifyPairingReceipt(tokens, input.receipt, {
      workspaceId,
      pairingId: pending.pairingId,
      serverId: pending.serverId,
      serverOrigin: pending.serverOrigin,
      cloudIssuer: pending.cloudIssuer,
      permissionCeiling: pending.permissionCeiling,
      grantJti: pending.grantJti,
      serverPublicJwk: pending.serverPublicJwk as unknown as JWK,
    });
    if (receipt.permissions.some((entry) => !pending.permissionCeiling.includes(entry))) {
      throw new CloudHttpError(403, "PERMISSION_CEILING_EXCEEDED", "Pairing receipt permissions exceed the local ceiling");
    }
    const consumed = await store.consumePendingPairing(workspaceId, input.pendingId, account.id);
    if (!consumed) {
      throw new CloudHttpError(409, "PENDING_PAIRING_USED", "Pending pairing has already been completed");
    }
    const upserted = await upsertPairedHost(store, {
      workspaceId,
      account,
      name: consumed.name,
      endpointUrl: consumed.endpointUrl,
      routingMode: "direct",
      deviceId: consumed.deviceId,
      pairingId: consumed.pairingId,
      serverId: consumed.serverId,
      serverOrigin: consumed.serverOrigin,
      serverPublicJwk: consumed.serverPublicJwk as unknown as JWK,
      permissionCeiling: consumed.permissionCeiling,
      cloudIssuer: consumed.cloudIssuer,
      version: receipt.serverVersion,
      capabilities: receipt.capabilities,
    });
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: upserted.created ? "host.paired" : "host.repaired",
      targetType: "host",
      targetId: upserted.host.id,
      metadata: {
        routingMode: "direct",
        serverId: consumed.serverId,
        pairingId: consumed.pairingId,
        permissionCeiling: consumed.permissionCeiling,
      },
    });
    return { mode: "direct", host: publicHost(upserted.host) };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/:hostId/pairing/token", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
    const workspace = await liveWorkspace(store, account.id, workspaceId);
    const host = await store.getHost(workspaceId, hostId);
    if (!host || !hostVisibleTo(host, account.id, requestDeviceId(request))) throw new NotFoundError(`Host ${hostId} was not found`);
    requireActivePairedHost(host);
    if (host.routingMode !== "direct") {
      throw new CloudHttpError(409, "HOST_NOT_DIRECT", "Only browser-direct connections issue browser tokens");
    }
    const proof = await consumeProof(request);
    const issued = await issueDelegatedAccessToken(tokens, {
      account,
      workspace,
      host,
      channel: "direct",
      jkt: proof.jkt,
      store,
      config,
      billing,
    });
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: "host.token_issued",
      targetType: "host",
      targetId: host.id,
      metadata: { channel: "direct", permissions: issued.permissions, expiresAt: issued.expiresAt },
    });
    return {
      accessToken: issued.token,
      tokenType: "DPoP",
      expiresAt: issued.expiresAt,
      serverId: host.serverId,
      hostId: host.id,
      permissions: issued.permissions,
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/hosts/:hostId/revoke-token", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
    const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
    const host = await store.getHost(workspaceId, hostId);
    if (!host || !hostVisibleTo(host, account.id, requestDeviceId(request))) throw new NotFoundError(`Host ${hostId} was not found`);
    if (host.routingMode !== "direct") {
      throw new CloudHttpError(409, "HOST_NOT_DIRECT", "Only browser-direct connections use browser revocation tokens");
    }
    const proof = await consumeProof(request);
    const signed = await signRevocationToken(tokens, {
      account,
      workspace,
      host,
      jkt: proof.jkt,
    });
    return { ...signed, tokenType: "DPoP" };
  });

  app.get("/api/v1/workspaces/:workspaceId/hosts/:hostId/pairing", async (request) => {
    const account = await principalFor(request);
    const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
    await liveWorkspace(store, account.id, workspaceId);
    const host = await store.getHost(workspaceId, hostId);
    if (!host || !hostVisibleTo(host, account.id, requestDeviceId(request))) throw new NotFoundError(`Host ${hostId} was not found`);
    return {
      host: publicHost(host),
      pairing: host.pairingId
        ? {
            pairingId: host.pairingId,
            status: host.pairingStatus,
            serverId: host.serverId,
            serverOrigin: host.serverOrigin,
            cloudIssuer: host.cloudIssuer,
            permissionCeiling: host.permissionCeiling,
          }
        : null,
    };
  });
}

export type { PublicCloudHost };
