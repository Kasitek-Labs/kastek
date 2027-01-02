import type { CloudInferenceGrant } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudStore } from "../store/types.js";
import type { InferenceGrantRecord } from "./types.js";
import { generateInferenceGrantToken } from "./upstream.js";

export function grantStatus(grant: InferenceGrantRecord, now = Date.now()): CloudInferenceGrant["status"] {
  if (grant.revokedAt) return "revoked";
  if (Date.parse(grant.expiresAt) <= now) return "expired";
  return "active";
}

export function publicInferenceGrant(grant: InferenceGrantRecord, now = Date.now()): CloudInferenceGrant {
  return {
    id: grant.id,
    workspaceId: grant.workspaceId,
    label: grant.label,
    tokenPrefix: grant.tokenPrefix,
    scope: grant.scope,
    status: grantStatus(grant, now),
    createdAt: grant.createdAt,
    expiresAt: grant.expiresAt,
    lastUsedAt: grant.lastUsedAt,
    revokedAt: grant.revokedAt,
  };
}

export async function createWorkspaceInferenceGrant(input: {
  store: CloudStore;
  config: CloudConfig;
  workspaceId: string;
  accountId: string;
  label: string;
  expiresInDays?: number;
}): Promise<{ grant: InferenceGrantRecord; token: string }> {
  const now = new Date();
  const existing = await input.store.listInferenceGrants(input.workspaceId);
  const activeCount = existing.filter(
    (grant) => grantStatus(grant, now.getTime()) === "active",
  ).length;
  const max = input.config.inference.maxGrantsPerWorkspace;
  if (activeCount >= max) {
    throw new CloudHttpError(
      409,
      "GRANT_LIMIT_REACHED",
      `at most ${max} active inference grants are allowed per workspace`,
    );
  }
  const ttlDays = Math.min(
    input.expiresInDays ?? input.config.inference.grantTtlDays,
    input.config.inference.grantTtlDays,
  );
  const expiresAt = new Date(now.getTime() + ttlDays * 86_400_000).toISOString();
  const generated = generateInferenceGrantToken();
  const grant = await input.store.createInferenceGrant({
    workspaceId: input.workspaceId,
    label: input.label,
    tokenHash: generated.tokenHash,
    tokenPrefix: generated.tokenPrefix,
    createdByAccountId: input.accountId,
    expiresAt,
  });
  await input.store.recordAudit({
    workspaceId: input.workspaceId,
    accountId: input.accountId,
    action: "inference.grant.create",
    targetType: "inference_grant",
    targetId: grant.id,
    metadata: { label: input.label, tokenPrefix: grant.tokenPrefix, expiresAt },
  });
  return { grant, token: generated.token };
}
