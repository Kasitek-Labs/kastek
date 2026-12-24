import type { FastifyRequest } from "fastify";
import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudStore } from "../store/types.js";
import type { InferenceGrantRecord, InferencePolicyRecord } from "./types.js";
import { sha256Hex } from "./upstream.js";

export function parseBearerToken(header: string | string[] | undefined): string {
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw || typeof raw !== "string") {
    throw new CloudHttpError(401, "AUTH_REQUIRED", "A workspace inference grant is required");
  }
  const match = /^Bearer\s+(\S+)$/i.exec(raw.trim());
  if (!match?.[1] || match[1].length > 512) {
    throw new CloudHttpError(401, "INVALID_GRANT", "The inference grant is invalid");
  }
  return match[1];
}

/**
 * Authenticates a workspace grant bearer token and enforces revocation, expiry,
 * feature enablement and workspace inference policy.
 */
export async function authenticateInferenceGrant(
  store: CloudStore,
  config: CloudConfig,
  request: FastifyRequest,
  options: { requireFreeApiKey?: boolean } = {},
): Promise<{
  grant: InferenceGrantRecord;
  policy: InferencePolicyRecord | null;
  apiKey: string | null;
}> {
  const inferenceConfig = config.inference;
  const token = parseBearerToken(request.headers.authorization);
  const grant = await store.findInferenceGrantByTokenHash(sha256Hex(token));
  if (!grant) {
    throw new CloudHttpError(401, "INVALID_GRANT", "The inference grant is invalid");
  }
  if (grant.scope !== "inference:invoke") {
    throw new CloudHttpError(403, "INVALID_GRANT_SCOPE", "The inference grant does not allow inference");
  }
  if (grant.revokedAt) {
    throw new CloudHttpError(403, "GRANT_REVOKED", "The inference grant has been revoked");
  }
  if (Date.parse(grant.expiresAt) <= Date.now()) {
    throw new CloudHttpError(401, "GRANT_EXPIRED", "The inference grant has expired");
  }
  if (!inferenceConfig.enabled) {
    throw new CloudHttpError(503, "INFERENCE_DISABLED", "Platform inference is disabled");
  }
  const apiKey = inferenceConfig.openRouterApiKey;
  if (options.requireFreeApiKey && !apiKey) {
    throw new CloudHttpError(
      503,
      "INFERENCE_NOT_CONFIGURED",
      "Platform inference is not configured: CLOUD_OPENROUTER_API_KEY is missing",
    );
  }
  const policy = await store.getInferencePolicy(grant.workspaceId);
  if (policy && policy.enabled === false) {
    throw new CloudHttpError(403, "INFERENCE_NOT_ENTITLED", "Platform inference is disabled for this workspace");
  }
  return { grant, policy, apiKey };
}
