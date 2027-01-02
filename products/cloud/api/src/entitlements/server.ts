import type { FastifyInstance, FastifyRequest } from "fastify";
import { calculateJwkThumbprint, type JWK, type JWTPayload } from "jose";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudBillingClient } from "../billing/client.js";
import { billingHttpError, loadWorkspaceBillingSigned } from "../billing/service.js";
import {
  NEXUS_PRODUCT,
  PairingHttpError,
  type CloudTokenAuthority,
} from "../pairing/tokens.js";

export const NEXUS_ENTITLEMENT_REQUEST_TYPE = "nexus-entitlement-request";

function bearerAssertion(request: FastifyRequest): string {
  const header = request.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  const match = /^NexusServer\s+(\S+)$/i.exec(value?.trim() ?? "");
  if (!match?.[1] || match[1].length > 20_000) {
    throw new CloudHttpError(
      401,
      "AUTH_REQUIRED",
      "A paired Agent Server assertion is required",
    );
  }
  return match[1];
}

function claimString(payload: JWTPayload, key: string): string {
  const value = payload[key];
  if (typeof value !== "string" || !value.trim() || value.length > 512) {
    throw new CloudHttpError(
      401,
      "INVALID_SERVER_ASSERTION",
      `Server assertion is missing ${key}`,
    );
  }
  return value;
}

function assertLifetime(payload: JWTPayload): void {
  const now = Math.floor(Date.now() / 1000);
  const iat = typeof payload.iat === "number" ? payload.iat : null;
  const exp = typeof payload.exp === "number" ? payload.exp : null;
  if (
    iat === null ||
    exp === null ||
    iat > now + 30 ||
    exp <= now ||
    exp - iat > 300
  ) {
    throw new CloudHttpError(
      401,
      "INVALID_SERVER_ASSERTION",
      "Server assertion lifetime is invalid or expired",
    );
  }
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

async function authenticatePairedServer(
  request: FastifyRequest,
  options: { store: CloudStore; tokens: CloudTokenAuthority },
) {
  const assertion = bearerAssertion(request);
  let verified: Awaited<ReturnType<CloudTokenAuthority["verifyServerAssertion"]>>;
  try {
    verified = await options.tokens.verifyServerAssertion(assertion);
  } catch (error) {
    if (error instanceof PairingHttpError) {
      throw new CloudHttpError(error.statusCode, error.code, error.message);
    }
    throw error;
  }
  const { payload, jwk } = verified;
  assertLifetime(payload);
  if (payload.type !== NEXUS_ENTITLEMENT_REQUEST_TYPE) {
    throw new CloudHttpError(
      401,
      "INVALID_SERVER_ASSERTION",
      "Server assertion is not an entitlement request",
    );
  }
  if (payload.product !== NEXUS_PRODUCT) {
    throw new CloudHttpError(
      403,
      "PRODUCT_MISMATCH",
      "Server assertion product must be nexus",
    );
  }
  const serverId = claimString(payload, "serverId");
  if (payload.iss !== serverId) {
    throw new CloudHttpError(
      401,
      "INVALID_SERVER_ASSERTION",
      "Server assertion issuer does not match server identity",
    );
  }
  if (payload.aud !== options.tokens.issuer) {
    throw new CloudHttpError(
      403,
      "ISSUER_MISMATCH",
      "Server assertion is bound to another Cloud issuer",
    );
  }
  const cloudIssuer = claimString(payload, "cloudIssuer");
  if (cloudIssuer !== options.tokens.issuer) {
    throw new CloudHttpError(
      403,
      "ISSUER_MISMATCH",
      "Server assertion is bound to another Cloud issuer",
    );
  }
  const pairingId = claimString(payload, "pairingId");
  const workspaceId = claimString(payload, "cloudWorkspaceId");
  const hosts = await options.store.listHosts(workspaceId);
  const host = hosts.find(
    (entry) =>
      entry.pairingStatus === "active" &&
      entry.pairingId === pairingId &&
      entry.serverId === serverId,
  );
  if (!host) {
    throw new CloudHttpError(
      403,
      "PAIRING_MISMATCH",
      "No active pairing matches this Agent Server assertion",
    );
  }
  if (host.cloudIssuer !== options.tokens.issuer) {
    throw new CloudHttpError(
      403,
      "ISSUER_MISMATCH",
      "Paired host issuer does not match this Cloud",
    );
  }
  if (!(await samePublicKey(jwk, host.serverPublicJwk))) {
    throw new CloudHttpError(
      401,
      "INVALID_SERVER_ASSERTION",
      "Server assertion key does not match the paired server",
    );
  }
  return { host, workspaceId, pairingId, serverId };
}

export function registerPairedEntitlementRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    tokens: CloudTokenAuthority;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, tokens, billing } = options;

  app.post("/v1/entitlements/snapshot", async (request) => {
    const verified = await authenticatePairedServer(request, { store, tokens });
    if (!billing) {
      return {
        configured: false,
        managed: false,
        workspaceId: verified.workspaceId,
        snapshot: null,
        token: null,
      };
    }
    try {
      const { snapshot, token } = await loadWorkspaceBillingSigned(
        store,
        billing,
        verified.workspaceId,
        { config, forceFresh: true },
      );
      if (snapshot.product !== "agents" || snapshot.tenantId !== verified.workspaceId) {
        throw new CloudHttpError(
          503,
          "BILLING_SNAPSHOT_INVALID",
          "Billing snapshot does not match the paired Nexus workspace",
        );
      }
      return {
        configured: true,
        managed: true,
        workspaceId: verified.workspaceId,
        snapshot,
        token,
      };
    } catch (error) {
      throw billingHttpError(error);
    }
  });
}
