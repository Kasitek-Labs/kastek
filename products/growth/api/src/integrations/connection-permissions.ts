import type { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import { generateToken } from "@kasitek-labs/server-support/crypto";
import {
  authorizationRequirement as sharedAuthorizationRequirement,
  effectiveRequestedCapabilities as sharedEffectiveRequestedCapabilities,
  instagramScopesForRequest as sharedInstagramScopesForRequest,
  metaScopesForRequest as sharedMetaScopesForRequest,
  normalizeRequestedCapabilities as sharedNormalizeRequestedCapabilities,
  parseRequestedCapabilities as sharedParseRequestedCapabilities,
  permissionSnapshots as sharedPermissionSnapshots,
  type PermissionDefinition,
  type PermissionSnapshot,
} from "@kasitek-labs/channel-providers";
import { ApiError } from "../error.js";
import {
  adapterFor,
  authMode,
  providerName,
  withProviderErrors,
  type Metadata,
} from "./provider-permissions.js";

export type { PermissionDefinition, PermissionSnapshot };

export interface ConnectionAccessContext {
  id: string;
  sourceType: string;
  sourceId: string;
  provider: string;
  displayName: string;
  handle: string | null;
  metadata: Metadata;
}

export interface AuthorizationAttempt {
  id: string;
  connectionId: string;
  provider: string;
  authMode: string;
  target: string;
  state: string;
  requestedCapabilities: string[];
}

const bad = (message: string): never => {
  throw new ApiError(400, "bad_request", message);
};

export function normalizeRequestedCapabilities(value?: string | null): string[] {
  return sharedNormalizeRequestedCapabilities(value);
}

export function parseRequestedCapabilities(value?: string | null): string[] {
  return withProviderErrors(() => sharedParseRequestedCapabilities(value));
}

export function permissionSnapshots(
  provider: string,
  metadata: Metadata = null,
): PermissionSnapshot[] {
  return sharedPermissionSnapshots(provider, metadata);
}

export function effectiveRequestedCapabilities(
  requested: string[],
  snapshots: PermissionSnapshot[],
): string[] {
  return sharedEffectiveRequestedCapabilities(requested, snapshots);
}

export function isAuthorizationError(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    (error.code === "unauthorized" ||
      error.code === "forbidden" ||
      (error.code === "bad_request" &&
        ["permission", "oauth", "unauthor", "forbidden", "access token", "scope"].some(
          (v) => error.message.toLowerCase().includes(v),
        )))
  );
}

export function metaScopesForRequest(target: string, requested: string[]): string[] {
  return sharedMetaScopesForRequest(target, requested);
}

export function instagramScopesForRequest(requested: string[]): string[] {
  return sharedInstagramScopesForRequest(requested);
}

export function authorizationRequirement(
  provider: string,
  metadata: Metadata,
  key: string,
) {
  return sharedAuthorizationRequirement(provider, metadata, key);
}

export async function syncPermissionInventory(
  pool: Pool,
  orgId: string,
): Promise<void> {
  const { rows } = await pool.query<{
    id: string;
    provider: string;
    metadata: Metadata;
  }>('SELECT id,provider,metadata FROM "ExternalConnection" WHERE "orgId"=$1', [orgId]);
  const tx = await pool.connect();
  try {
    await tx.query("BEGIN");
    for (const row of rows) {
      await tx.query('DELETE FROM "ExternalConnectionPermission" WHERE "connectionId"=$1', [
        row.id,
      ]);
      for (const snapshot of permissionSnapshots(row.provider, row.metadata)) {
        const d = snapshot.definition;
        await tx.query(
          'INSERT INTO "ExternalConnectionPermission" (id,"connectionId",key,"providerPermission",state,requestable,"reasonCode","authMode","verificationSource","observedAt","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW(),NOW())',
          [
            createId(),
            row.id,
            d.key,
            snapshot.providerPermission,
            d.state,
            d.requestable,
            d.reasonCode,
            d.authMode,
            d.verificationSource,
          ],
        );
      }
    }
    await tx.query("COMMIT");
  } catch (error) {
    await tx.query("ROLLBACK");
    throw error;
  } finally {
    tx.release();
  }
}

export async function getConnectionAccessContext(
  pool: Pool,
  orgId: string,
  id: string,
): Promise<ConnectionAccessContext> {
  const { rows } = await pool.query<ConnectionAccessContext>(
    'SELECT id,"sourceType","sourceId",provider,"displayName",handle,metadata FROM "ExternalConnection" WHERE id=$1 AND "orgId"=$2 LIMIT 1',
    [id, orgId],
  );
  if (!rows[0]) throw new ApiError(404, "not_found", "Connection not found");
  return rows[0];
}

export async function getAccessSnapshot(
  pool: Pool,
  orgId: string,
  id: string,
) {
  await syncPermissionInventory(pool, orgId);
  const row = await getConnectionAccessContext(pool, orgId, id);
  return {
    connectionId: row.id,
    provider: row.provider.toUpperCase(),
    displayName: row.displayName,
    handle: row.handle,
    authMode:
      typeof row.metadata?.authMethod === "string"
        ? row.metadata.authMethod
        : authMode(adapterFor(row.provider, null, row.metadata)),
    permissions: permissionSnapshots(row.provider, row.metadata).map(
      (v) => v.definition,
    ),
  };
}

export async function planAccessRequest(
  pool: Pool,
  orgId: string,
  id: string,
  requested: string[],
) {
  if (!requested.length) bad("At least one access capability is required");
  const context = await getConnectionAccessContext(pool, orgId, id);
  if (!["SOCIAL", "WHATSAPP"].includes(context.sourceType)) {
    bad("Access requests are not available for this connection type");
  }
  const adapter = adapterFor(
    context.provider,
    typeof context.metadata?.authMethod === "string" ? context.metadata.authMethod : null,
    context.metadata,
  );
  if (providerName(adapter) === "UNKNOWN") {
    bad("Access requests are not available for this provider yet");
  }
  const snapshots = permissionSnapshots(context.provider, context.metadata);
  for (const key of requested) {
    const snapshot = snapshots.find((v) => v.definition.key === key);
    if (!snapshot) bad("The access request contains an unsupported capability");
    if (!snapshot!.definition.requestable) {
      bad(
        `Access capability ${key} cannot be requested (${snapshot!.definition.reasonCode ?? "unsupported_access_request"})`,
      );
    }
  }
  return {
    context,
    adapter,
    effectiveCapabilities: effectiveRequestedCapabilities(requested, snapshots),
  };
}

export async function createAuthorizationAttempt(
  pool: Pool,
  orgId: string,
  userId: string,
  connectionId: string,
  provider: string,
  mode: string,
  target: string,
  requestedCapabilities: string[],
  state = generateToken(32),
): Promise<AuthorizationAttempt> {
  const id = createId();
  await pool.query(
    'INSERT INTO "ExternalConnectionAuthorizationAttempt" (id,"connectionId","orgId","userId",provider,"authMode",target,state,"requestedCapabilities",status,"expiresAt","createdAt","updatedAt") VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,\'STARTED\',$10,NOW(),NOW())',
    [
      id,
      connectionId,
      orgId,
      userId,
      provider,
      mode,
      target,
      state,
      requestedCapabilities,
      new Date(Date.now() + 600000),
    ],
  );
  return {
    id,
    connectionId,
    provider,
    authMode: mode,
    target,
    state,
    requestedCapabilities,
  };
}

export async function findAuthorizationAttempt(
  pool: Pool,
  orgId: string,
  userId: string,
  state: string,
): Promise<AuthorizationAttempt | null> {
  return (
    (
      await pool.query<AuthorizationAttempt>(
        'SELECT id,"connectionId",provider,"authMode",target,state,"requestedCapabilities" FROM "ExternalConnectionAuthorizationAttempt" WHERE state=$1 AND "orgId"=$2 AND "userId"=$3 AND status=\'STARTED\' AND "expiresAt">NOW()',
        [state, orgId, userId],
      )
    ).rows[0] ?? null
  );
}

export async function finishAuthorizationAttempt(
  pool: Pool,
  id: string,
  status: string,
  failureCode: string | null,
): Promise<void> {
  await pool.query(
    'UPDATE "ExternalConnectionAuthorizationAttempt" SET status=$1,"failureCode"=$2,"completedAt"=NOW(),"updatedAt"=NOW() WHERE id=$3',
    [status, failureCode, id],
  );
}
