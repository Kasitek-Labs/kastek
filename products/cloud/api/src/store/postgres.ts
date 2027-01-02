import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type {
  CloudAccount,
  CloudDeployment,
  CloudEntitlementSummary,
  CloudUsageSummary,
  CloudWorkspace,
  CloudWorkspaceRole,
} from "@kasitek-labs/contracts";
import { ConflictError, DuplicateResourceError } from "./errors.js";
import type {
  AuditEventInput,
  ClaimHostEnrollmentInput,
  ClaimHostEnrollmentResult,
  CloudStore,
  CreateDeploymentInput,
  CreateHostInput,
  EnsureAccountInput,
  HostEnrollmentInput,
  HostEnrollmentPatch,
  HostEnrollmentRecord,
  HostEnrollmentStatus,
  HostPatch,
  HostRecord,
  LinkWorkspaceOrganizationInput,
  PendingPairingInput,
  PendingPairingRecord,
  WorkspaceBillingContact,
  WorkspaceOrganizationLink,
} from "./types.js";
import type {
  CreateInferenceGrantInput,
  InferenceAdmissionInput,
  InferenceAdmissionResult,
  InferenceFinalizationInput,
  InferenceGrantRecord,
  InferencePolicyPatch,
  InferencePolicyRecord,
  InferenceRequestRecord,
  InferenceUsageCounters,
  InferenceUsageSnapshot,
} from "../inference/types.js";
import type {
  ClaimSettlementIntentsInput,
  CreateSettlementIntentInput,
  MarkSettlementPendingInput,
  MarkSettlementReleasePendingInput,
  RecordSettlementCountReservationInput,
  SettlementIntentRecord,
  StaleSettlementIntentsInput,
} from "../billing/settlement.js";

interface AccountRow {
  id: string;
  email: string;
  display_name: string;
  created_at: Date;
}

interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  role: CloudWorkspaceRole;
  created_at: Date;
}

interface OrganizationLinkRow {
  workspace_id: string;
  core_organization_id: string;
  core_organization_name: string;
  linked_by_account_id: string | null;
  linked_at: Date | string;
  updated_at: Date | string;
}

interface HostRow {
  id: string;
  workspace_id: string;
  name: string;
  kind: HostRecord["kind"];
  endpoint_url: string | null;
  routing_mode: HostRecord["routingMode"];
  device_id: string | null;
  owner_account_id: string | null;
  credential_ciphertext: string | null;
  status: HostRecord["status"];
  version: string | null;
  capabilities: unknown;
  server_identity: unknown;
  last_check: unknown;
  last_checked_at: Date | null;
  pairing_id: string | null;
  pairing_status: HostRecord["pairingStatus"];
  server_id: string | null;
  server_origin: string | null;
  server_public_jwk: unknown;
  permission_ceiling: unknown;
  cloud_issuer: string | null;
  created_at: Date;
  updated_at: Date;
}

interface PendingPairingRow {
  id: string;
  workspace_id: string;
  account_id: string;
  routing_mode: "direct" | "proxy";
  name: string;
  endpoint_url: string;
  device_id: string | null;
  pairing_id: string;
  server_id: string;
  server_origin: string;
  server_public_jwk: unknown;
  cloud_issuer: string;
  cloud_workspace_id: string;
  permission_ceiling: unknown;
  permissions: unknown;
  grant_jti: string;
  code_hash: string;
  dpop_jkt: string;
  expires_at: Date | string;
  used_at: Date | string | null;
  created_at: Date | string;
}

function mapPendingPairing(row: PendingPairingRow): PendingPairingRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    accountId: row.account_id,
    routingMode: row.routing_mode,
    name: row.name,
    endpointUrl: row.endpoint_url,
    deviceId: row.device_id,
    pairingId: row.pairing_id,
    serverId: row.server_id,
    serverOrigin: row.server_origin,
    serverPublicJwk:
      row.server_public_jwk && typeof row.server_public_jwk === "object"
        ? (row.server_public_jwk as Record<string, unknown>)
        : {},
    cloudIssuer: row.cloud_issuer,
    cloudWorkspaceId: row.cloud_workspace_id,
    permissionCeiling: Array.isArray(row.permission_ceiling)
      ? row.permission_ceiling.filter((entry): entry is string => typeof entry === "string")
      : [],
    permissions: Array.isArray(row.permissions)
      ? row.permissions.filter((entry): entry is string => typeof entry === "string")
      : [],
    grantJti: row.grant_jti,
    codeHash: row.code_hash,
    dpopJkt: row.dpop_jkt,
    expiresAt: requiredTimestamp(row.expires_at),
    usedAt: timestamp(row.used_at),
    createdAt: requiredTimestamp(row.created_at),
  };
}

interface HostEnrollmentRow {
  id: string;
  workspace_id: string;
  created_by_account_id: string;
  product: "nexus";
  token_hash: string;
  status: HostEnrollmentStatus;
  name: string;
  device_id: string | null;
  routing_mode: "direct" | "proxy" | null;
  expected_server_url: string | null;
  requested_permissions: unknown;
  claimed_server_id: string | null;
  claimed_server_origin: string | null;
  claimed_server_public_jwk: unknown;
  claimed_server_key_thumbprint: string | null;
  claimed_server_version: string | null;
  claimed_capabilities: unknown;
  pairing_id: string | null;
  approved_permissions: unknown;
  effective_permissions: unknown;
  grant_jti: string | null;
  dpop_jkt: string | null;
  host_id: string | null;
  error_code: string | null;
  error_message: string | null;
  expires_at: Date | string;
  claimed_at: Date | string | null;
  confirmed_at: Date | string | null;
  completed_at: Date | string | null;
  cancelled_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function mapHostEnrollment(row: HostEnrollmentRow): HostEnrollmentRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    createdByAccountId: row.created_by_account_id,
    product: row.product,
    tokenHash: row.token_hash,
    status: row.status,
    name: row.name,
    deviceId: row.device_id,
    routingMode: row.routing_mode,
    expectedServerUrl: row.expected_server_url,
    requestedPermissions: stringList(row.requested_permissions),
    claimedServerId: row.claimed_server_id,
    claimedServerOrigin: row.claimed_server_origin,
    claimedServerPublicJwk:
      row.claimed_server_public_jwk && typeof row.claimed_server_public_jwk === "object" && !Array.isArray(row.claimed_server_public_jwk)
        ? (row.claimed_server_public_jwk as Record<string, unknown>)
        : null,
    claimedServerKeyThumbprint: row.claimed_server_key_thumbprint,
    claimedServerVersion: row.claimed_server_version,
    claimedCapabilities: stringList(row.claimed_capabilities),
    pairingId: row.pairing_id,
    approvedPermissions: stringList(row.approved_permissions),
    effectivePermissions: stringList(row.effective_permissions),
    grantJti: row.grant_jti,
    dpopJkt: row.dpop_jkt,
    hostId: row.host_id,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    expiresAt: requiredTimestamp(row.expires_at),
    claimedAt: timestamp(row.claimed_at),
    confirmedAt: timestamp(row.confirmed_at),
    completedAt: timestamp(row.completed_at),
    cancelledAt: timestamp(row.cancelled_at),
    createdAt: requiredTimestamp(row.created_at),
    updatedAt: requiredTimestamp(row.updated_at),
  };
}

interface DeploymentRow {
  id: string;
  workspace_id: string;
  host_id: string | null;
  name: string;
  status: DeploymentRowStatus;
  region: string | null;
  created_at: Date;
  updated_at: Date;
}

type DeploymentRowStatus = CloudDeployment["status"];

interface SettlementIntentRow {
  id: string;
  workspace_id: string;
  kind: SettlementIntentRecord["kind"];
  reference: string;
  status: SettlementIntentRecord["status"];
  reservation_id: string | null;
  reserved_micro_usd: string | null;
  actual_micro_usd: string | null;
  meter_key: string | null;
  pricing_basis: unknown;
  usage: unknown;
  metadata: unknown;
  receipt: unknown;
  release_reason: string | null;
  attempts: number;
  next_attempt_at: Date | string;
  last_error: string | null;
  count_status: SettlementIntentRecord["countStatus"];
  count_idempotency_key: string | null;
  count_usage_idempotency_key: string | null;
  count_reservation_id: string | null;
  count_release_reason: string | null;
  count_attempts: number;
  count_next_attempt_at: Date | string;
  count_last_error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
  settled_at: Date | string | null;
  released_at: Date | string | null;
}

function jsonObjectOrNull(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  return typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function mapSettlementIntent(row: SettlementIntentRow): SettlementIntentRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    kind: row.kind,
    reference: row.reference,
    status: row.status,
    reservationId: row.reservation_id,
    reservedMicroUsd: row.reserved_micro_usd,
    actualMicroUsd: row.actual_micro_usd,
    meterKey: row.meter_key,
    pricingBasis: jsonObjectOrNull(row.pricing_basis),
    usage: jsonObjectOrNull(row.usage),
    metadata: jsonObjectOrNull(row.metadata) ?? {},
    receipt: jsonObjectOrNull(row.receipt),
    releaseReason: row.release_reason,
    attempts: Number(row.attempts ?? 0),
    nextAttemptAt: requiredTimestamp(row.next_attempt_at),
    lastError: row.last_error,
    countStatus: row.count_status,
    countIdempotencyKey: row.count_idempotency_key,
    countUsageIdempotencyKey: row.count_usage_idempotency_key,
    countReservationId: row.count_reservation_id,
    countReleaseReason: row.count_release_reason,
    countAttempts: Number(row.count_attempts ?? 0),
    countNextAttemptAt: requiredTimestamp(row.count_next_attempt_at),
    countLastError: row.count_last_error,
    createdAt: requiredTimestamp(row.created_at),
    updatedAt: requiredTimestamp(row.updated_at),
    settledAt: timestamp(row.settled_at),
    releasedAt: timestamp(row.released_at),
  };
}

interface InferencePolicyRow {
  workspace_id: string;
  enabled: boolean;
  daily_request_limit: number | null;
  daily_token_limit: string | number | null;
  requests_per_minute: number | null;
  max_concurrent: number | null;
  updated_at: Date | string;
}

interface InferenceGrantRow {
  id: string;
  workspace_id: string;
  label: string;
  token_hash: string;
  token_prefix: string;
  scope: "inference:invoke";
  created_by_account_id: string | null;
  created_at: Date | string;
  expires_at: Date | string;
  revoked_at: Date | string | null;
  revoked_by_account_id: string | null;
  last_used_at: Date | string | null;
}

interface InferenceRequestRow {
  id: string;
  workspace_id: string;
  grant_id: string | null;
  status: "reserved" | "completed" | "failed" | "cancelled";
  requested_model: string;
  actual_model: string | null;
  stream: boolean;
  input_tokens: number;
  output_tokens: number;
  total_tokens: number;
  upstream_status: number | null;
  error_code: string | null;
  duration_ms: number | null;
  created_at: Date | string;
  completed_at: Date | string | null;
}

function mapInferencePolicy(row: InferencePolicyRow): InferencePolicyRecord {
  return {
    workspaceId: row.workspace_id,
    enabled: Boolean(row.enabled),
    overrides: {
      dailyRequestLimit: row.daily_request_limit === null ? null : Number(row.daily_request_limit),
      dailyTokenLimit: row.daily_token_limit === null ? null : Number(row.daily_token_limit),
      requestsPerMinute: row.requests_per_minute === null ? null : Number(row.requests_per_minute),
      maxConcurrent: row.max_concurrent === null ? null : Number(row.max_concurrent),
    },
    updatedAt: requiredTimestamp(row.updated_at),
  };
}

function mapInferenceGrant(row: InferenceGrantRow): InferenceGrantRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    label: row.label,
    tokenHash: row.token_hash,
    tokenPrefix: row.token_prefix,
    scope: row.scope,
    createdByAccountId: row.created_by_account_id,
    createdAt: requiredTimestamp(row.created_at),
    expiresAt: requiredTimestamp(row.expires_at),
    revokedAt: timestamp(row.revoked_at),
    revokedByAccountId: row.revoked_by_account_id,
    lastUsedAt: timestamp(row.last_used_at),
  };
}

function mapInferenceRequest(row: InferenceRequestRow): InferenceRequestRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    grantId: row.grant_id,
    status: row.status as InferenceRequestRecord["status"],
    requestedModel: row.requested_model,
    actualModel: row.actual_model,
    stream: Boolean(row.stream),
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
    totalTokens: Number(row.total_tokens),
    upstreamStatus: row.upstream_status === null ? null : Number(row.upstream_status),
    errorCode: row.error_code,
    durationMs: row.duration_ms === null ? null : Number(row.duration_ms),
    createdAt: requiredTimestamp(row.created_at),
    completedAt: timestamp(row.completed_at),
  };
}

const timestamp = (value: Date | string | null): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : new Date(value).toISOString();

function requiredTimestamp(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapAccount(row: AccountRow): CloudAccount {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    createdAt: requiredTimestamp(row.created_at),
  };
}

function mapWorkspace(row: WorkspaceRow): CloudWorkspace {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role: row.role,
    createdAt: requiredTimestamp(row.created_at),
  };
}

function mapOrganizationLink(row: OrganizationLinkRow): WorkspaceOrganizationLink {
  return {
    workspaceId: row.workspace_id,
    organizationId: row.core_organization_id,
    organizationName: row.core_organization_name,
    linkedByAccountId: row.linked_by_account_id,
    linkedAt: requiredTimestamp(row.linked_at),
    updatedAt: requiredTimestamp(row.updated_at),
  };
}

function mapHost(row: HostRow): HostRecord {
  const capabilities = Array.isArray(row.capabilities)
    ? row.capabilities.filter((item): item is string => typeof item === "string")
    : [];
  const serverIdentity =
    row.server_identity && typeof row.server_identity === "object" && !Array.isArray(row.server_identity)
      ? (row.server_identity as HostRecord["serverIdentity"])
      : null;
  const lastCheck =
    row.last_check && typeof row.last_check === "object" && !Array.isArray(row.last_check)
      ? (row.last_check as HostRecord["lastCheck"])
      : null;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    kind: row.kind,
    endpointUrl: row.endpoint_url,
    routingMode: row.routing_mode,
    deviceId: row.device_id,
    ownerAccountId: row.owner_account_id,
    credentialCiphertext: row.credential_ciphertext,
    status: row.status,
    version: row.version,
    capabilities,
    serverIdentity,
    lastCheck,
    lastCheckedAt: timestamp(row.last_checked_at),
    hasCredential: Boolean(row.credential_ciphertext),
    pairingId: row.pairing_id ?? null,
    pairingStatus: row.pairing_status ?? "unpaired",
    serverId: row.server_id ?? null,
    serverOrigin: row.server_origin ?? null,
    serverPublicJwk:
      row.server_public_jwk && typeof row.server_public_jwk === "object" && !Array.isArray(row.server_public_jwk)
        ? (row.server_public_jwk as Record<string, unknown>)
        : null,
    permissionCeiling: Array.isArray(row.permission_ceiling)
      ? row.permission_ceiling.filter((entry): entry is string => typeof entry === "string")
      : [],
    cloudIssuer: row.cloud_issuer ?? null,
    createdAt: requiredTimestamp(row.created_at),
    updatedAt: requiredTimestamp(row.updated_at),
  };
}

function mapDeployment(row: DeploymentRow): CloudDeployment {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    hostId: row.host_id,
    name: row.name,
    status: row.status,
    region: row.region,
    createdAt: requiredTimestamp(row.created_at),
    updatedAt: requiredTimestamp(row.updated_at),
  };
}

function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "workspace"}-${randomUUID().slice(0, 8)}`;
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(error && typeof error === "object" && "code" in error && error.code === "23505");
}

export class PostgresCloudStore implements CloudStore {
  constructor(private readonly pool: Pool) {}

  private async query<T>(text: string, values: unknown[] = []): Promise<T[]> {
    const result = await this.pool.query(text, values);
    return result.rows as T[];
  }

  async ensureAccount(input: EnsureAccountInput): Promise<CloudAccount> {
    const rows = await this.query<AccountRow>(
      `INSERT INTO cloud_control.accounts (id, issuer, subject, email, display_name)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (issuer, subject)
       DO UPDATE SET email = EXCLUDED.email, display_name = EXCLUDED.display_name
       RETURNING id, email, display_name, created_at`,
      [randomUUID(), input.issuer, input.subject, input.email, input.displayName],
    );
    const row = rows[0];
    if (!row) throw new Error("Account upsert returned no row");
    return mapAccount(row);
  }

  async getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null> {
    const rows = await this.query<{ issuer: string; subject: string }>(
      `SELECT issuer, subject FROM cloud_control.accounts WHERE id = $1`,
      [accountId],
    );
    return rows[0] ?? null;
  }

  async ensureDefaultWorkspace(accountId: string): Promise<CloudWorkspace> {
    const existing = await this.listWorkspaces(accountId);
    if (existing[0]) return existing[0];
    return this.createWorkspace(accountId, "My workspace", "owner");
  }

  async listWorkspaces(accountId: string): Promise<CloudWorkspace[]> {
    const rows = await this.query<WorkspaceRow>(
      `SELECT w.id, w.name, w.slug, m.role, w.created_at
       FROM cloud_control.workspaces w
       JOIN cloud_control.workspace_members m ON m.workspace_id = w.id
       WHERE m.account_id = $1
       ORDER BY w.created_at ASC`,
      [accountId],
    );
    return rows.map(mapWorkspace);
  }

  async getWorkspace(accountId: string, workspaceId: string): Promise<CloudWorkspace | null> {
    const rows = await this.query<WorkspaceRow>(
      `SELECT w.id, w.name, w.slug, m.role, w.created_at
       FROM cloud_control.workspaces w
       JOIN cloud_control.workspace_members m ON m.workspace_id = w.id
       WHERE m.account_id = $1 AND w.id = $2`,
      [accountId, workspaceId],
    );
    const row = rows[0];
    return row ? mapWorkspace(row) : null;
  }

  async getWorkspaceName(workspaceId: string): Promise<string | null> {
    const rows = await this.query<{ name: string }>(
      `SELECT name FROM cloud_control.workspaces WHERE id = $1`,
      [workspaceId],
    );
    return rows[0]?.name ?? null;
  }

  async getWorkspaceBillingContact(workspaceId: string): Promise<WorkspaceBillingContact | null> {
    const rows = await this.query<{
      workspace_id: string;
      workspace_name: string;
      owner_account_id: string | null;
      owner_issuer: string | null;
      owner_subject: string | null;
      email: string | null;
      display_name: string | null;
    }>(
      `SELECT w.id::text AS workspace_id, w.name AS workspace_name,
              a.id::text AS owner_account_id, a.issuer AS owner_issuer,
              a.subject AS owner_subject, a.email, a.display_name
         FROM cloud_control.workspaces w
         LEFT JOIN LATERAL (
           SELECT m.account_id
             FROM cloud_control.workspace_members m
            WHERE m.workspace_id = w.id
            ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.created_at
            LIMIT 1
         ) owner ON true
         LEFT JOIN cloud_control.accounts a ON a.id = owner.account_id
        WHERE w.id::text = $1`,
      [workspaceId],
    );
    const row = rows[0];
    if (!row || !row.owner_account_id || !row.email) return null;
    return {
      workspaceId: row.workspace_id,
      workspaceName: row.workspace_name,
      ownerAccountId: row.owner_account_id,
      ownerIssuer: row.owner_issuer,
      ownerSubject: row.owner_subject,
      billingEmail: row.email,
      billingName: row.workspace_name || row.display_name || row.email,
    };
  }

  async getWorkspaceOrganization(workspaceId: string): Promise<WorkspaceOrganizationLink | null> {
    const rows = await this.query<OrganizationLinkRow>(
      `SELECT * FROM cloud_control.organization_links WHERE workspace_id = $1`,
      [workspaceId],
    );
    return rows[0] ? mapOrganizationLink(rows[0]) : null;
  }

  async linkWorkspaceOrganization(
    input: LinkWorkspaceOrganizationInput,
  ): Promise<{ link: WorkspaceOrganizationLink; created: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `cloud-workspace-organization:${input.workspaceId}`,
      ]);
      const existing = await client.query<OrganizationLinkRow>(
        `SELECT * FROM cloud_control.organization_links WHERE workspace_id = $1 FOR UPDATE`,
        [input.workspaceId],
      );
      if (existing.rows[0]) {
        if (existing.rows[0].core_organization_id !== input.organizationId) {
          throw new ConflictError(
            "Workspace is already linked to another organization",
            "ORGANIZATION_LINK_CONFLICT",
          );
        }
        const updated = await client.query<OrganizationLinkRow>(
          `UPDATE cloud_control.organization_links
              SET core_organization_name = $2, updated_at = now()
            WHERE workspace_id = $1
          RETURNING *`,
          [input.workspaceId, input.organizationName],
        );
        await client.query("COMMIT");
        return { link: mapOrganizationLink(updated.rows[0]!), created: false };
      }
      const other = await client.query<{ workspace_id: string }>(
        `SELECT workspace_id FROM cloud_control.organization_links
          WHERE core_organization_id = $1`,
        [input.organizationId],
      );
      if (other.rows[0]) {
        throw new ConflictError(
          "Organization is already linked to another Nexus workspace",
          "ORGANIZATION_ALREADY_LINKED",
        );
      }
      const inserted = await client.query<OrganizationLinkRow>(
        `INSERT INTO cloud_control.organization_links(
           workspace_id, core_organization_id, core_organization_name, linked_by_account_id
         ) VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [
          input.workspaceId,
          input.organizationId,
          input.organizationName,
          input.linkedByAccountId,
        ],
      );
      await client.query("COMMIT");
      return { link: mapOrganizationLink(inserted.rows[0]!), created: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (isUniqueViolation(error)) {
        throw new ConflictError(
          "Organization is already linked to another Nexus workspace",
          "ORGANIZATION_ALREADY_LINKED",
        );
      }
      throw error;
    } finally {
      client.release();
    }
  }

  async createWorkspace(
    accountId: string,
    name: string,
    role: CloudWorkspaceRole = "owner",
  ): Promise<CloudWorkspace> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const workspaceId = randomUUID();
      const rows = await client.query<{ id: string; name: string; slug: string; created_at: Date }>(
        `INSERT INTO cloud_control.workspaces (id, name, slug)
         VALUES ($1, $2, $3)
         RETURNING id, name, slug, created_at`,
        [workspaceId, name, slugify(name)],
      );
      await client.query(
        `INSERT INTO cloud_control.workspace_members (workspace_id, account_id, role)
         VALUES ($1, $2, $3)`,
        [workspaceId, accountId, role],
      );
      await client.query("COMMIT");
      const row = rows.rows[0];
      if (!row) throw new Error("Workspace insert returned no row");
      return mapWorkspace({ ...row, role });
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async addWorkspaceMember(workspaceId: string, accountId: string, role: CloudWorkspaceRole): Promise<void> {
    await this.pool.query(
      `INSERT INTO cloud_control.workspace_members (workspace_id, account_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, account_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, accountId, role],
    );
  }

  async removeWorkspaceMember(workspaceId: string, accountId: string): Promise<void> {
    await this.pool.query(
      `DELETE FROM cloud_control.workspace_members WHERE workspace_id = $1 AND account_id = $2`,
      [workspaceId, accountId],
    );
  }

  async consumeBrowserProof(hash: string, ttlSeconds: number): Promise<boolean> {
    await this.query("DELETE FROM cloud_control.browser_proofs WHERE expires_at <= now()", []);
    const rows = await this.query<{ proof_hash: string }>(
      `INSERT INTO cloud_control.browser_proofs (proof_hash, expires_at)
       VALUES ($1, now() + $2::integer * interval '1 second')
       ON CONFLICT DO NOTHING RETURNING proof_hash`,
      [hash, ttlSeconds],
    );
    return rows.length === 1;
  }

  async createPendingPairing(input: PendingPairingInput): Promise<PendingPairingRecord> {
    const rows = await this.query<PendingPairingRow>(
      `INSERT INTO cloud_control.pending_pairings(
         id, workspace_id, account_id, routing_mode, name, endpoint_url, device_id, pairing_id,
         server_id, server_origin, server_public_jwk, cloud_issuer, cloud_workspace_id,
         permission_ceiling, permissions, grant_jti, code_hash, dpop_jkt, expires_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14::jsonb, $15::jsonb, $16, $17, $18, $19::timestamptz)
       RETURNING *`,
      [
        input.id,
        input.workspaceId,
        input.accountId,
        input.routingMode,
        input.name,
        input.endpointUrl,
        input.deviceId,
        input.pairingId,
        input.serverId,
        input.serverOrigin,
        JSON.stringify(input.serverPublicJwk),
        input.cloudIssuer,
        input.cloudWorkspaceId,
        JSON.stringify(input.permissionCeiling),
        JSON.stringify(input.permissions),
        input.grantJti,
        input.codeHash,
        input.dpopJkt,
        input.expiresAt,
      ],
    );
    return mapPendingPairing(rows[0]!);
  }

  async getPendingPairing(workspaceId: string, pendingId: string): Promise<PendingPairingRecord | null> {
    const rows = await this.query<PendingPairingRow>(
      `SELECT * FROM cloud_control.pending_pairings WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, pendingId],
    );
    return rows[0] ? mapPendingPairing(rows[0]) : null;
  }

  async consumePendingPairing(
    workspaceId: string,
    pendingId: string,
    accountId: string,
  ): Promise<PendingPairingRecord | null> {
    const rows = await this.query<PendingPairingRow>(
      `UPDATE cloud_control.pending_pairings
       SET used_at = now()
       WHERE workspace_id = $1 AND id = $2 AND account_id = $3
         AND used_at IS NULL AND expires_at > now()
       RETURNING *`,
      [workspaceId, pendingId, accountId],
    );
    return rows[0] ? mapPendingPairing(rows[0]) : null;
  }

  async createHostEnrollment(input: HostEnrollmentInput): Promise<HostEnrollmentRecord> {
    try {
      const rows = await this.query<HostEnrollmentRow>(
        `INSERT INTO cloud_control.host_enrollments(
           id, workspace_id, created_by_account_id, product, token_hash, status,
           name, device_id, routing_mode, expected_server_url, requested_permissions, expires_at
         ) VALUES ($1, $2, $3, 'nexus', $4, 'pending', $5, $6, $7, $8, $9::jsonb, $10::timestamptz)
         RETURNING *`,
        [
          input.id,
          input.workspaceId,
          input.createdByAccountId,
          input.tokenHash,
          input.name,
          input.deviceId,
          input.routingMode,
          input.expectedServerUrl,
          JSON.stringify(input.requestedPermissions),
          input.expiresAt,
        ],
      );
      return mapHostEnrollment(rows[0]!);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateResourceError("Enrollment token already exists");
      throw error;
    }
  }

  async getHostEnrollmentById(workspaceId: string, enrollmentId: string): Promise<HostEnrollmentRecord | null> {
    const rows = await this.query<HostEnrollmentRow>(
      `SELECT * FROM cloud_control.host_enrollments
       WHERE workspace_id = $1 AND id = $2 AND product = 'nexus'`,
      [workspaceId, enrollmentId],
    );
    return rows[0] ? mapHostEnrollment(rows[0]) : null;
  }

  async getHostEnrollmentByTokenHash(tokenHash: string): Promise<HostEnrollmentRecord | null> {
    const rows = await this.query<HostEnrollmentRow>(
      `SELECT * FROM cloud_control.host_enrollments
       WHERE token_hash = $1 AND product = 'nexus'`,
      [tokenHash],
    );
    return rows[0] ? mapHostEnrollment(rows[0]) : null;
  }

  async claimHostEnrollment(input: ClaimHostEnrollmentInput): Promise<ClaimHostEnrollmentResult> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const found = await client.query<HostEnrollmentRow>(
        `SELECT * FROM cloud_control.host_enrollments
         WHERE token_hash = $1 AND product = 'nexus'
         FOR UPDATE`,
        [input.tokenHash],
      );
      const row = found.rows[0];
      if (!row) {
        await client.query("COMMIT");
        return { outcome: "not_found" };
      }
      if (row.status === "cancelled") {
        await client.query("COMMIT");
        return { outcome: "cancelled", enrollment: mapHostEnrollment(row) };
      }
      if (row.status === "connected") {
        await client.query("COMMIT");
        return { outcome: "already_completed", enrollment: mapHostEnrollment(row) };
      }
      const expiresAtMs = row.expires_at instanceof Date ? row.expires_at.getTime() : Date.parse(row.expires_at);
      if (row.status === "expired" || expiresAtMs <= Date.now()) {
        let current = row;
        if (row.status === "pending" || row.status === "awaiting_confirmation") {
          const expired = await client.query<HostEnrollmentRow>(
            `UPDATE cloud_control.host_enrollments
             SET status = 'expired', updated_at = now()
             WHERE id = $1 AND product = 'nexus'
             RETURNING *`,
            [row.id],
          );
          current = expired.rows[0] ?? row;
        }
        await client.query("COMMIT");
        return { outcome: "expired", enrollment: mapHostEnrollment(current) };
      }
      if (row.status === "awaiting_confirmation") {
        const sameServer =
          row.claimed_server_id === input.claimedServerId &&
          row.claimed_server_key_thumbprint === input.claimedServerKeyThumbprint &&
          row.claimed_server_origin === input.claimedServerOrigin;
        await client.query("COMMIT");
        return {
          outcome: sameServer ? "idempotent" : "already_claimed",
          enrollment: mapHostEnrollment(row),
        };
      }
      if (row.status !== "pending") {
        await client.query("COMMIT");
        return { outcome: "already_claimed", enrollment: mapHostEnrollment(row) };
      }
      const updated = await client.query<HostEnrollmentRow>(
        `UPDATE cloud_control.host_enrollments
         SET status = 'awaiting_confirmation',
             routing_mode = $2,
             claimed_server_id = $3,
             claimed_server_origin = $4,
             claimed_server_public_jwk = $5::jsonb,
             claimed_server_key_thumbprint = $6,
             claimed_server_version = $7,
             claimed_capabilities = $8::jsonb,
             pairing_id = $9,
             approved_permissions = $10::jsonb,
             claimed_at = now(),
             updated_at = now()
         WHERE id = $1 AND product = 'nexus' AND status = 'pending'
         RETURNING *`,
        [
          row.id,
          input.routingMode,
          input.claimedServerId,
          input.claimedServerOrigin,
          JSON.stringify(input.claimedServerPublicJwk),
          input.claimedServerKeyThumbprint,
          input.claimedServerVersion,
          JSON.stringify(input.claimedCapabilities),
          input.pairingId,
          JSON.stringify(input.approvedPermissions),
        ],
      );
      await client.query("COMMIT");
      return { outcome: "claimed", enrollment: mapHostEnrollment(updated.rows[0]!) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async updateHostEnrollment(
    workspaceId: string,
    enrollmentId: string,
    patch: HostEnrollmentPatch,
    expectedStatus?: HostEnrollmentStatus,
  ): Promise<HostEnrollmentRecord | null> {
    const rows = await this.query<HostEnrollmentRow>(
      `UPDATE cloud_control.host_enrollments
       SET status = COALESCE($3, status),
           name = COALESCE($4, name),
           device_id = CASE WHEN $5::boolean THEN $6 ELSE device_id END,
           routing_mode = CASE WHEN $7::boolean THEN $8 ELSE routing_mode END,
           effective_permissions = CASE WHEN $9::boolean THEN $10::jsonb ELSE effective_permissions END,
           grant_jti = CASE WHEN $11::boolean THEN $12 ELSE grant_jti END,
           dpop_jkt = CASE WHEN $13::boolean THEN $14 ELSE dpop_jkt END,
           host_id = CASE WHEN $15::boolean THEN $16::uuid ELSE host_id END,
           error_code = CASE WHEN $17::boolean THEN $18 ELSE error_code END,
           error_message = CASE WHEN $19::boolean THEN $20 ELSE error_message END,
           confirmed_at = CASE WHEN $21::boolean THEN $22::timestamptz ELSE confirmed_at END,
           completed_at = CASE WHEN $23::boolean THEN $24::timestamptz ELSE completed_at END,
           cancelled_at = CASE WHEN $25::boolean THEN $26::timestamptz ELSE cancelled_at END,
           updated_at = now()
       WHERE workspace_id = $1 AND id = $2 AND product = 'nexus'
         AND ($27::text IS NULL OR status = $27::text)
       RETURNING *`,
      [
        workspaceId,
        enrollmentId,
        patch.status ?? null,
        patch.name ?? null,
        "deviceId" in patch,
        patch.deviceId ?? null,
        "routingMode" in patch,
        patch.routingMode ?? null,
        "effectivePermissions" in patch,
        JSON.stringify(patch.effectivePermissions ?? []),
        "grantJti" in patch,
        patch.grantJti ?? null,
        "dpopJkt" in patch,
        patch.dpopJkt ?? null,
        "hostId" in patch,
        patch.hostId ?? null,
        "errorCode" in patch,
        patch.errorCode ?? null,
        "errorMessage" in patch,
        patch.errorMessage ?? null,
        "confirmedAt" in patch,
        patch.confirmedAt ?? null,
        "completedAt" in patch,
        patch.completedAt ?? null,
        "cancelledAt" in patch,
        patch.cancelledAt ?? null,
        expectedStatus ?? null,
      ],
    );
    return rows[0] ? mapHostEnrollment(rows[0]) : null;
  }

  private readonly hostColumns = `id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
              credential_ciphertext, status, version, capabilities, server_identity, last_check,
              last_checked_at, pairing_id, pairing_status, server_id, server_origin, server_public_jwk,
              permission_ceiling, cloud_issuer, created_at, updated_at`;

  async listHosts(workspaceId: string): Promise<HostRecord[]> {
    const rows = await this.query<HostRow>(
      `SELECT ${this.hostColumns}
       FROM cloud_control.hosts
       WHERE workspace_id = $1
       ORDER BY created_at ASC`,
      [workspaceId],
    );
    return rows.map(mapHost);
  }

  async getHost(workspaceId: string, hostId: string): Promise<HostRecord | null> {
    const rows = await this.query<HostRow>(
      `SELECT ${this.hostColumns}
       FROM cloud_control.hosts
       WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, hostId],
    );
    const row = rows[0];
    return row ? mapHost(row) : null;
  }

  async findHostByEndpoint(workspaceId: string, ownerAccountId: string, endpointUrl: string): Promise<HostRecord | null> {
    const rows = await this.query<HostRow>(
      `SELECT ${this.hostColumns}
       FROM cloud_control.hosts
       WHERE workspace_id = $1 AND owner_account_id = $2 AND endpoint_url = $3
       LIMIT 1`,
      [workspaceId, ownerAccountId, endpointUrl],
    );
    const row = rows[0];
    return row ? mapHost(row) : null;
  }

  async withWorkspaceHostLock<T>(
    workspaceId: string,
    hostId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    const key = `cloud-workspace-host:${workspaceId}:${hostId}`;
    let locked = false;
    try {
      // Bound how long an API request waits for another process's host
      // operation. The callback itself keeps its remote calls time-bounded.
      await client.query("SET lock_timeout = '15000ms'");
      await client.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [key]);
      locked = true;
      await client.query("RESET lock_timeout");
      return await fn();
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        error.code === "55P03"
      ) {
        throw new ConflictError(
          "Another host operation is already in progress",
          "HOST_OPERATION_IN_PROGRESS",
        );
      }
      throw error;
    } finally {
      if (locked) {
        await client
          .query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [key])
          .catch(() => undefined);
      } else {
        await client.query("RESET lock_timeout").catch(() => undefined);
      }
      client.release();
    }
  }

  async createHost(input: CreateHostInput): Promise<HostRecord> {
    try {
      const rows = await this.query<HostRow>(
        `INSERT INTO cloud_control.hosts
           (id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
            credential_ciphertext, status, version, capabilities, server_identity, last_check,
            last_checked_at, pairing_id, pairing_status, server_id, server_origin, server_public_jwk,
            permission_ceiling, cloud_issuer, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb, $15, $16, $17, $18, $19, $20::jsonb, $21::jsonb, $22, $23, $23)
         RETURNING ${this.hostColumns}`,
        [
          randomUUID(),
          input.workspaceId,
          input.name,
          input.kind,
          input.endpointUrl,
          input.routingMode,
          input.deviceId,
          input.ownerAccountId,
          input.credentialCiphertext,
          input.status,
          input.version,
          JSON.stringify(input.capabilities),
          JSON.stringify(input.serverIdentity),
          JSON.stringify(input.lastCheck),
          input.lastCheckedAt,
          input.pairingId ?? null,
          input.pairingStatus ?? "unpaired",
          input.serverId ?? null,
          input.serverOrigin ?? null,
          JSON.stringify(input.serverPublicJwk ?? null),
          JSON.stringify(input.permissionCeiling ?? []),
          input.cloudIssuer ?? null,
          new Date().toISOString(),
        ],
      );
      const row = rows[0];
      if (!row) throw new Error("Host insert returned no row");
      return mapHost(row);
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateResourceError(`Host "${input.name}" already exists`);
      throw error;
    }
  }

  async updateHost(workspaceId: string, hostId: string, patch: HostPatch): Promise<HostRecord | null> {
    try {
      const rows = await this.query<HostRow>(
      `UPDATE cloud_control.hosts
       SET name = COALESCE($3, name),
           status = COALESCE($4, status),
           version = CASE WHEN $5::boolean THEN $6 ELSE version END,
           capabilities = CASE WHEN $7::boolean THEN $8::jsonb ELSE capabilities END,
           last_checked_at = CASE WHEN $9::boolean THEN $10::timestamptz ELSE last_checked_at END,
           credential_ciphertext = CASE WHEN $11::boolean THEN $12 ELSE credential_ciphertext END,
           last_check = CASE WHEN $13::boolean THEN $14::jsonb ELSE last_check END,
           server_identity = CASE WHEN $15::boolean THEN $16::jsonb ELSE server_identity END,
           device_id = CASE WHEN $17::boolean THEN $18 ELSE device_id END,
           owner_account_id = CASE WHEN $19::boolean THEN $20 ELSE owner_account_id END,
           routing_mode = COALESCE($21, routing_mode),
           pairing_id = CASE WHEN $22::boolean THEN $23 ELSE pairing_id END,
           pairing_status = COALESCE($24, pairing_status),
           server_id = CASE WHEN $25::boolean THEN $26 ELSE server_id END,
           server_origin = CASE WHEN $27::boolean THEN $28 ELSE server_origin END,
           server_public_jwk = CASE WHEN $29::boolean THEN $30::jsonb ELSE server_public_jwk END,
           permission_ceiling = CASE WHEN $31::boolean THEN $32::jsonb ELSE permission_ceiling END,
           cloud_issuer = CASE WHEN $33::boolean THEN $34 ELSE cloud_issuer END,
           endpoint_url = CASE WHEN $35::boolean THEN $36 ELSE endpoint_url END,
           updated_at = now()
       WHERE workspace_id = $1 AND id = $2
       RETURNING ${this.hostColumns}`,
      [
        workspaceId,
        hostId,
        patch.name ?? null,
        patch.status ?? null,
        "version" in patch,
        patch.version ?? null,
        "capabilities" in patch,
        JSON.stringify(patch.capabilities ?? []),
        "lastCheckedAt" in patch,
        patch.lastCheckedAt ?? null,
        "credentialCiphertext" in patch,
        patch.credentialCiphertext ?? null,
        "lastCheck" in patch,
        JSON.stringify(patch.lastCheck ?? null),
        "serverIdentity" in patch,
        JSON.stringify(patch.serverIdentity ?? null),
        "deviceId" in patch,
        patch.deviceId ?? null,
        "ownerAccountId" in patch,
        patch.ownerAccountId ?? null,
        patch.routingMode ?? null,
        "pairingId" in patch,
        patch.pairingId ?? null,
        patch.pairingStatus ?? null,
        "serverId" in patch,
        patch.serverId ?? null,
        "serverOrigin" in patch,
        patch.serverOrigin ?? null,
        "serverPublicJwk" in patch,
        JSON.stringify(patch.serverPublicJwk ?? null),
        "permissionCeiling" in patch,
        JSON.stringify(patch.permissionCeiling ?? []),
        "cloudIssuer" in patch,
        patch.cloudIssuer ?? null,
        "endpointUrl" in patch,
        patch.endpointUrl ?? null,
      ],
    );
      const row = rows[0];
      return row ? mapHost(row) : null;
    } catch (error) {
      if (isUniqueViolation(error)) throw new DuplicateResourceError(`Host "${patch.name ?? ""}" already exists`);
      throw error;
    }
  }

  async deleteHost(workspaceId: string, hostId: string): Promise<boolean> {
    await this.pool.query(
      "DELETE FROM cloud_control.connection_selections WHERE workspace_id = $1 AND host_id = $2",
      [workspaceId, hostId],
    );
    const result = await this.pool.query(
      "DELETE FROM cloud_control.hosts WHERE workspace_id = $1 AND id = $2",
      [workspaceId, hostId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async getHostSelection(accountId: string, workspaceId: string, deviceId: string): Promise<string | null> {
    const rows = await this.query<{ host_id: string | null }>(
      `SELECT host_id FROM cloud_control.connection_selections
       WHERE account_id = $1 AND workspace_id = $2 AND device_id = $3`,
      [accountId, workspaceId, deviceId],
    );
    return rows[0]?.host_id ?? null;
  }

  async setHostSelection(accountId: string, workspaceId: string, deviceId: string, hostId: string | null): Promise<void> {
    if (hostId === null) {
      await this.pool.query(
        "DELETE FROM cloud_control.connection_selections WHERE account_id = $1 AND workspace_id = $2 AND device_id = $3",
        [accountId, workspaceId, deviceId],
      );
      return;
    }
    await this.pool.query(
      `INSERT INTO cloud_control.connection_selections (account_id, workspace_id, device_id, host_id, updated_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (account_id, workspace_id, device_id)
       DO UPDATE SET host_id = EXCLUDED.host_id, updated_at = now()`,
      [accountId, workspaceId, deviceId, hostId],
    );
  }

  async listDeployments(workspaceId: string): Promise<CloudDeployment[]> {
    const rows = await this.query<DeploymentRow>(
      `SELECT id, workspace_id, host_id, name, status, region, created_at, updated_at
       FROM cloud_control.deployments
       WHERE workspace_id = $1
       ORDER BY created_at ASC`,
      [workspaceId],
    );
    return rows.map(mapDeployment);
  }

  async createDeployment(input: CreateDeploymentInput): Promise<CloudDeployment> {
    try {
      const rows = await this.query<DeploymentRow>(
        `INSERT INTO cloud_control.deployments
           (id, workspace_id, host_id, name, status, region, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, now(), now())
         RETURNING id, workspace_id, host_id, name, status, region, created_at, updated_at`,
        [randomUUID(), input.workspaceId, input.hostId, input.name, input.status, input.region],
      );
      const row = rows[0];
      if (!row) throw new Error("Deployment insert returned no row");
      return mapDeployment(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new DuplicateResourceError(`Deployment "${input.name}" already exists`);
      }
      throw error;
    }
  }

  async usageSummary(workspaceId: string): Promise<CloudUsageSummary> {
    const now = new Date();
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const rows = await this.query<{ metric: string; total: string; unit: string }>(
      `SELECT metric, SUM(quantity)::text AS total, unit
       FROM cloud_control.usage_events
       WHERE workspace_id = $1 AND occurred_at >= $2 AND occurred_at <= $3
       GROUP BY metric, unit
       ORDER BY metric ASC`,
      [workspaceId, periodStart.toISOString(), now.toISOString()],
    );
    return {
      periodStart: periodStart.toISOString(),
      periodEnd: now.toISOString(),
      metrics: rows.map((row) => ({ metric: row.metric, total: Number(row.total), unit: row.unit })),
    };
  }

  async entitlements(_workspaceId: string): Promise<CloudEntitlementSummary> {
    return fetchEntitlementsStub();
  }

  private async inferencePolicy(
    exec: { query(text: string, values?: unknown[]): Promise<{ rows: InferencePolicyRow[] }> },
    workspaceId: string,
  ): Promise<InferencePolicyRecord | null> {
    const result = await exec.query(
      `SELECT workspace_id, enabled, daily_request_limit, daily_token_limit,
              requests_per_minute, max_concurrent, updated_at
       FROM cloud_control.inference_workspace_policies
       WHERE workspace_id = $1`,
      [workspaceId],
    );
    const row = result.rows[0];
    return row ? mapInferencePolicy(row) : null;
  }

  async getInferencePolicy(workspaceId: string): Promise<InferencePolicyRecord | null> {
    return this.inferencePolicy(this.pool, workspaceId);
  }

  async setInferencePolicy(
    workspaceId: string,
    patch: InferencePolicyPatch,
    accountId: string | null,
  ): Promise<InferencePolicyRecord> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const existing = await this.inferencePolicy(client, workspaceId);
      const overrides = {
        ...(existing?.overrides ?? {
          dailyRequestLimit: null,
          dailyTokenLimit: null,
          requestsPerMinute: null,
          maxConcurrent: null,
        }),
      };
      if (patch.overrides) {
        for (const key of ["dailyRequestLimit", "dailyTokenLimit", "requestsPerMinute", "maxConcurrent"] as const) {
          if (key in patch.overrides && patch.overrides[key] !== undefined) {
            overrides[key] = patch.overrides[key] ?? null;
          }
        }
      }
      const enabled = patch.enabled ?? existing?.enabled ?? true;
      const result = await client.query<InferencePolicyRow>(
        `INSERT INTO cloud_control.inference_workspace_policies(
           workspace_id, enabled, daily_request_limit, daily_token_limit,
           requests_per_minute, max_concurrent, updated_by_account_id, updated_at
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (workspace_id) DO UPDATE SET
           enabled = EXCLUDED.enabled,
           daily_request_limit = EXCLUDED.daily_request_limit,
           daily_token_limit = EXCLUDED.daily_token_limit,
           requests_per_minute = EXCLUDED.requests_per_minute,
           max_concurrent = EXCLUDED.max_concurrent,
           updated_by_account_id = EXCLUDED.updated_by_account_id,
           updated_at = now()
         RETURNING workspace_id, enabled, daily_request_limit, daily_token_limit,
                   requests_per_minute, max_concurrent, updated_at`,
        [
          workspaceId,
          enabled,
          overrides.dailyRequestLimit,
          overrides.dailyTokenLimit,
          overrides.requestsPerMinute,
          overrides.maxConcurrent,
          accountId,
        ],
      );
      await client.query("COMMIT");
      return mapInferencePolicy(result.rows[0]!);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async listInferenceGrants(workspaceId: string): Promise<InferenceGrantRecord[]> {
    const rows = await this.query<InferenceGrantRow>(
      `SELECT * FROM cloud_control.inference_grants
       WHERE workspace_id = $1
       ORDER BY created_at DESC, id DESC`,
      [workspaceId],
    );
    return rows.map(mapInferenceGrant);
  }

  async createInferenceGrant(input: CreateInferenceGrantInput): Promise<InferenceGrantRecord> {
    const rows = await this.query<InferenceGrantRow>(
      `INSERT INTO cloud_control.inference_grants(
         id, workspace_id, label, token_hash, token_prefix, scope,
         created_by_account_id, expires_at
       ) VALUES ($1, $2, $3, $4, $5, 'inference:invoke', $6, $7::timestamptz)
       RETURNING *`,
      [
        randomUUID(),
        input.workspaceId,
        input.label,
        input.tokenHash,
        input.tokenPrefix,
        input.createdByAccountId,
        input.expiresAt,
      ],
    );
    return mapInferenceGrant(rows[0]!);
  }

  async findInferenceGrantByTokenHash(tokenHash: string): Promise<InferenceGrantRecord | null> {
    const rows = await this.query<InferenceGrantRow>(
      `SELECT * FROM cloud_control.inference_grants WHERE token_hash = $1 LIMIT 1`,
      [tokenHash],
    );
    return rows[0] ? mapInferenceGrant(rows[0]) : null;
  }

  async revokeInferenceGrant(
    workspaceId: string,
    grantId: string,
    accountId: string | null,
  ): Promise<InferenceGrantRecord | null> {
    const rows = await this.query<InferenceGrantRow>(
      `UPDATE cloud_control.inference_grants
       SET revoked_at = COALESCE(revoked_at, now()),
           revoked_by_account_id = COALESCE(revoked_by_account_id, $3)
       WHERE workspace_id = $1 AND id = $2
       RETURNING *`,
      [workspaceId, grantId, accountId],
    );
    return rows[0] ? mapInferenceGrant(rows[0]) : null;
  }

  async admitInferenceRequest(input: InferenceAdmissionInput): Promise<InferenceAdmissionResult> {
    const client = await this.pool.connect();
    const nowIso = input.now.toISOString();
    const day = nowIso.slice(0, 10);
    const windowStartMs = Math.floor(input.now.getTime() / 60_000) * 60_000;
    const windowStart = new Date(windowStartMs).toISOString();
    const windowEnd = new Date(windowStartMs + 60_000).toISOString();
    try {
      await client.query("BEGIN");
      await client.query(
        `SELECT id FROM cloud_control.inference_global_state WHERE id = 'global' FOR UPDATE`,
      );
      await client.query(
        `INSERT INTO cloud_control.inference_workspace_policies(workspace_id)
         VALUES ($1) ON CONFLICT (workspace_id) DO NOTHING`,
        [input.workspaceId],
      );
      const policyResult = await client.query<{ enabled: boolean }>(
        `SELECT enabled FROM cloud_control.inference_workspace_policies
         WHERE workspace_id = $1 FOR UPDATE`,
        [input.workspaceId],
      );
      if (policyResult.rows[0]?.enabled === false) {
        await client.query("ROLLBACK");
        return {
          admitted: false,
          code: "INFERENCE_NOT_ENTITLED",
          message: "Managed inference is disabled for this workspace",
        };
      }
      await client.query(
        `UPDATE cloud_control.inference_requests
         SET status = 'failed',
             error_code = 'RESERVATION_EXPIRED',
             completed_at = $1::timestamptz,
             duration_ms = GREATEST(0, FLOOR(EXTRACT(EPOCH FROM ($1::timestamptz - created_at)) * 1000)::int)
         WHERE status = 'reserved' AND expires_at <= $1::timestamptz`,
        [nowIso],
      );
      const workspaceDaily = await client.query<{ requests: number; total_tokens: string }>(
        `SELECT requests, total_tokens FROM cloud_control.inference_daily_usage
         WHERE scope = 'workspace' AND scope_id = $1 AND day = $2::date`,
        [input.workspaceId, day],
      );
      const globalDaily = await client.query<{ requests: number; total_tokens: string }>(
        `SELECT requests, total_tokens FROM cloud_control.inference_daily_usage
         WHERE scope = 'global' AND scope_id = 'global' AND day = $1::date`,
        [day],
      );
      const workspaceMinute = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM cloud_control.inference_requests
         WHERE workspace_id = $1 AND created_at >= $2::timestamptz AND created_at <= $3::timestamptz`,
        [input.workspaceId, windowStart, nowIso],
      );
      const globalMinute = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM cloud_control.inference_requests
         WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz`,
        [windowStart, nowIso],
      );
      const workspaceConcurrent = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM cloud_control.inference_requests
         WHERE workspace_id = $1 AND status = 'reserved'`,
        [input.workspaceId],
      );
      const globalConcurrent = await client.query<{ count: number }>(
        `SELECT count(*)::int AS count FROM cloud_control.inference_requests
         WHERE status = 'reserved'`,
      );
      const workspaceReserved = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(reserved_tokens), 0)::text AS total FROM cloud_control.inference_requests
         WHERE workspace_id = $1 AND status = 'reserved'`,
        [input.workspaceId],
      );
      const globalReserved = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(reserved_tokens), 0)::text AS total FROM cloud_control.inference_requests
         WHERE status = 'reserved'`,
      );
      const deny = async (
        code: NonNullable<InferenceAdmissionResult["code"]>,
        message: string,
        details: Record<string, number | string> = {},
        retryAfterSeconds?: number,
      ): Promise<InferenceAdmissionResult> => {
        await client.query("ROLLBACK");
        return {
          admitted: false,
          code,
          message,
          ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}),
          details,
        };
      };

      const workspaceDailyRequests = Number(workspaceDaily.rows[0]?.requests ?? 0);
      const globalDailyRequests = Number(globalDaily.rows[0]?.requests ?? 0);
      const workspaceDailyTokens = Number(workspaceDaily.rows[0]?.total_tokens ?? 0);
      const globalDailyTokens = Number(globalDaily.rows[0]?.total_tokens ?? 0);
      const workspaceMinuteRequests = Number(workspaceMinute.rows[0]?.count ?? 0);
      const globalMinuteRequests = Number(globalMinute.rows[0]?.count ?? 0);
      const workspaceActive = Number(workspaceConcurrent.rows[0]?.count ?? 0);
      const globalActive = Number(globalConcurrent.rows[0]?.count ?? 0);
      const workspaceReservedTokens = Number(workspaceReserved.rows[0]?.total ?? 0);
      const globalReservedTokens = Number(globalReserved.rows[0]?.total ?? 0);

      if (workspaceDailyRequests >= input.workspaceLimits.dailyRequestLimit) {
        return await deny("DAILY_REQUEST_QUOTA_EXCEEDED", "Daily request allowance reached for this workspace", {
          used: workspaceDailyRequests,
          limit: input.workspaceLimits.dailyRequestLimit,
        });
      }
      if (globalDailyRequests >= input.globalLimits.dailyRequestLimit) {
        return await deny("DAILY_REQUEST_QUOTA_EXCEEDED", "Platform daily request capacity reached", {
          scope: "global",
        });
      }
      if (workspaceDailyTokens + workspaceReservedTokens + input.reservedTokens > input.workspaceLimits.dailyTokenLimit) {
        return await deny("DAILY_TOKEN_QUOTA_EXCEEDED", "Daily token allowance exceeded for this workspace", {
          used: workspaceDailyTokens + workspaceReservedTokens,
          limit: input.workspaceLimits.dailyTokenLimit,
          requested: input.reservedTokens,
        });
      }
      if (globalDailyTokens + globalReservedTokens + input.reservedTokens > input.globalLimits.dailyTokenLimit) {
        return await deny("DAILY_TOKEN_QUOTA_EXCEEDED", "Platform daily token capacity reached", {
          scope: "global",
        });
      }
      if (workspaceMinuteRequests >= input.workspaceLimits.requestsPerMinute) {
        return await deny(
          "RATE_LIMITED",
          "Request rate limit reached for this workspace",
          { used: workspaceMinuteRequests, limit: input.workspaceLimits.requestsPerMinute },
          Math.max(1, Math.ceil((Date.parse(windowEnd) - input.now.getTime()) / 1000)),
        );
      }
      if (globalMinuteRequests >= input.globalLimits.requestsPerMinute) {
        return await deny(
          "RATE_LIMITED",
          "Platform request rate limit reached",
          { scope: "global" },
          Math.max(1, Math.ceil((Date.parse(windowEnd) - input.now.getTime()) / 1000)),
        );
      }
      if (workspaceActive >= input.workspaceLimits.maxConcurrent) {
        return await deny("CONCURRENCY_LIMIT", "Concurrent request limit reached for this workspace", {
          active: workspaceActive,
          limit: input.workspaceLimits.maxConcurrent,
        }, 1);
      }
      if (globalActive >= input.globalLimits.maxConcurrent) {
        return await deny("CONCURRENCY_LIMIT", "Platform concurrency limit reached", { scope: "global" }, 1);
      }

      await client.query(
        `INSERT INTO cloud_control.inference_requests(
           id, workspace_id, grant_id, account_id, status, requested_model, stream,
           estimated_input_tokens, max_output_tokens, reserved_tokens, created_at, expires_at
         ) VALUES ($1, $2, $3, $4, 'reserved', $5, $6, $7, $8, $9, $10::timestamptz, $11::timestamptz)`,
        [
          input.requestId,
          input.workspaceId,
          input.grantId,
          input.accountId,
          input.requestedModel,
          input.stream,
          input.estimatedInputTokens,
          input.maxOutputTokens,
          input.reservedTokens,
          nowIso,
          input.expiresAt.toISOString(),
        ],
      );
      for (const [scope, scopeId] of [
        ["workspace", input.workspaceId],
        ["global", "global"],
      ] as const) {
        await client.query(
          `INSERT INTO cloud_control.inference_daily_usage(scope, scope_id, day, requests)
           VALUES ($1, $2, $3::date, 1)
           ON CONFLICT (scope, scope_id, day) DO UPDATE
             SET requests = cloud_control.inference_daily_usage.requests + 1`,
          [scope, scopeId, day],
        );
      }
      if (input.grantId) {
        await client.query(
          `UPDATE cloud_control.inference_grants SET last_used_at = $2::timestamptz
           WHERE id = $1 AND workspace_id = $3`,
          [input.grantId, nowIso, input.workspaceId],
        );
      }
      await client.query("COMMIT");
      return { admitted: true };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async finalizeInferenceRequest(input: InferenceFinalizationInput): Promise<void> {
    const client = await this.pool.connect();
    const nowIso = input.now.toISOString();
    const day = nowIso.slice(0, 10);
    const inputTokens = Math.max(0, Math.trunc(input.inputTokens) || 0);
    const outputTokens = Math.max(0, Math.trunc(input.outputTokens) || 0);
    const totalTokens = Math.max(0, Math.trunc(input.totalTokens) || 0, inputTokens + outputTokens);
    try {
      await client.query("BEGIN");
      await client.query(
        `SELECT id FROM cloud_control.inference_global_state WHERE id = 'global' FOR UPDATE`,
      );
      const existing = await client.query<{ status: string }>(
        `SELECT status FROM cloud_control.inference_requests
         WHERE id = $1 AND workspace_id = $2 FOR UPDATE`,
        [input.requestId, input.workspaceId],
      );
      if (!existing.rows[0] || existing.rows[0].status !== "reserved") {
        await client.query("COMMIT");
        return;
      }
      await client.query(
        `UPDATE cloud_control.inference_requests
         SET status = $3,
             input_tokens = $4,
             output_tokens = $5,
             total_tokens = $6,
             actual_model = $7,
             upstream_status = $8,
             error_code = $9,
             duration_ms = $10,
             completed_at = $11::timestamptz
         WHERE id = $1 AND workspace_id = $2`,
        [
          input.requestId,
          input.workspaceId,
          input.status,
          inputTokens,
          outputTokens,
          totalTokens,
          input.actualModel,
          input.upstreamStatus,
          input.errorCode,
          Math.max(0, Math.trunc(input.durationMs) || 0),
          nowIso,
        ],
      );
      const completedInc = input.status === "completed" ? 1 : 0;
      const failedInc = input.status === "failed" ? 1 : 0;
      const cancelledInc = input.status === "cancelled" ? 1 : 0;
      for (const [scope, scopeId] of [
        ["workspace", input.workspaceId],
        ["global", "global"],
      ] as const) {
        await client.query(
          `INSERT INTO cloud_control.inference_daily_usage(
             scope, scope_id, day, completed, failed, cancelled,
             input_tokens, output_tokens, total_tokens
           ) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9)
           ON CONFLICT (scope, scope_id, day) DO UPDATE SET
             completed = cloud_control.inference_daily_usage.completed + EXCLUDED.completed,
             failed = cloud_control.inference_daily_usage.failed + EXCLUDED.failed,
             cancelled = cloud_control.inference_daily_usage.cancelled + EXCLUDED.cancelled,
             input_tokens = cloud_control.inference_daily_usage.input_tokens + EXCLUDED.input_tokens,
             output_tokens = cloud_control.inference_daily_usage.output_tokens + EXCLUDED.output_tokens,
             total_tokens = cloud_control.inference_daily_usage.total_tokens + EXCLUDED.total_tokens`,
          [
            scope,
            scopeId,
            day,
            completedInc,
            failedInc,
            cancelledInc,
            inputTokens,
            outputTokens,
            totalTokens,
          ],
        );
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private async inferenceCountersFor(
    scope: "workspace" | "global",
    scopeId: string,
    now: Date,
  ): Promise<InferenceUsageCounters> {
    const nowIso = now.toISOString();
    const day = nowIso.slice(0, 10);
    const windowStartMs = Math.floor(now.getTime() / 60_000) * 60_000;
    const windowStart = new Date(windowStartMs).toISOString();
    const windowEnd = new Date(windowStartMs + 60_000).toISOString();
    const dailyParams = scope === "workspace" ? [day, scopeId] : [day];
    const daily = await this.query<{ requests: number; total_tokens: string }>(
      scope === "workspace"
        ? `SELECT requests, total_tokens FROM cloud_control.inference_daily_usage
           WHERE scope = 'workspace' AND scope_id = $2 AND day = $1::date`
        : `SELECT requests, total_tokens FROM cloud_control.inference_daily_usage
           WHERE scope = 'global' AND scope_id = 'global' AND day = $1::date`,
      dailyParams,
    );
    const minute = await this.query<{ count: number; active: number }>(
      `SELECT
         count(*) FILTER (WHERE created_at >= $1::timestamptz AND created_at <= $2::timestamptz)::int AS count,
         count(*) FILTER (WHERE status = 'reserved' AND expires_at > $2::timestamptz)::int AS active
       FROM cloud_control.inference_requests
       WHERE ${scope === "workspace" ? "workspace_id = $3" : "true"}`,
      scope === "workspace" ? [windowStart, nowIso, scopeId] : [windowStart, nowIso],
    );
    return {
      day,
      windowStart,
      windowEnd,
      dailyRequests: Number(daily[0]?.requests ?? 0),
      dailyTokens: Number(daily[0]?.total_tokens ?? 0),
      minuteRequests: Number(minute[0]?.count ?? 0),
      activeConcurrent: Number(minute[0]?.active ?? 0),
    };
  }

  async inferenceUsage(workspaceId: string, nowValue: Date = new Date()): Promise<InferenceUsageSnapshot> {
    const workspace = await this.inferenceCountersFor("workspace", workspaceId, nowValue);
    const global = await this.inferenceCountersFor("global", "global", nowValue);
    const recentRows = await this.query<InferenceRequestRow>(
      `SELECT id, workspace_id, grant_id, status, requested_model, actual_model, stream,
              input_tokens, output_tokens, total_tokens, upstream_status, error_code,
              duration_ms, created_at, completed_at
       FROM cloud_control.inference_requests
       WHERE workspace_id = $1 AND status <> 'reserved'
       ORDER BY created_at DESC, id DESC
       LIMIT 10`,
      [workspaceId],
    );
    return { workspace, global, recent: recentRows.map(mapInferenceRequest) };
  }

  async createSettlementIntent(input: CreateSettlementIntentInput): Promise<SettlementIntentRecord> {
    const inserted = await this.query<SettlementIntentRow>(
      `INSERT INTO cloud_control.billing_settlement_intents(
         id, workspace_id, kind, reference, status, reservation_id,
         reserved_micro_usd, pricing_basis, metadata, count_status,
         count_idempotency_key, count_usage_idempotency_key,
         next_attempt_at, count_next_attempt_at, created_at, updated_at
       ) VALUES($1, $2, $3, $4, 'in_flight', $5, $6, $7::jsonb, $8::jsonb, $11,
                $9, $10, now(), now(), now(), now())
       ON CONFLICT (workspace_id, reference) DO NOTHING
       RETURNING *`,
      [
        randomUUID(),
        input.workspaceId,
        input.kind,
        input.reference,
        input.reservationId,
        input.reservedMicroUsd,
        input.pricingBasis ? JSON.stringify(input.pricingBasis) : null,
        JSON.stringify(input.metadata ?? {}),
        input.countIdempotencyKey ?? null,
        input.countUsageIdempotencyKey ?? null,
        input.countIdempotencyKey ? "reserve_pending" : "none",
      ],
    );
    if (inserted[0]) return mapSettlementIntent(inserted[0]);
    const existing = await this.getSettlementIntent(input.workspaceId, input.reference);
    if (!existing) throw new Error("Settlement intent insert returned no row");
    return existing;
  }

  async getSettlementIntent(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `SELECT * FROM cloud_control.billing_settlement_intents
        WHERE workspace_id = $1 AND reference = $2`,
      [workspaceId, reference],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementPending(
    input: MarkSettlementPendingInput,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (input.now ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET status = 'settlement_pending',
              actual_micro_usd = $3,
              meter_key = $4,
              pricing_basis = CASE WHEN $5::boolean THEN $6::jsonb ELSE pricing_basis END,
              usage = CASE WHEN $7::boolean THEN $8::jsonb ELSE usage END,
              metadata = metadata || $9::jsonb,
              count_status = CASE WHEN $11::boolean AND count_reservation_id IS NOT NULL
                                       AND count_status IN ('held', 'provider_active', 'reconciliation_required')
                                  THEN 'commit_pending' ELSE count_status END,
              count_next_attempt_at = CASE WHEN $11::boolean AND count_reservation_id IS NOT NULL
                                                AND count_status IN ('held', 'provider_active', 'reconciliation_required')
                                           THEN $10::timestamptz ELSE count_next_attempt_at END,
              next_attempt_at = $10::timestamptz,
              last_error = NULL,
              updated_at = $10::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND status NOT IN ('settled', 'released')
        RETURNING *`,
      [
        input.workspaceId,
        input.reference,
        input.actualMicroUsd,
        input.meterKey,
        input.pricingBasis !== undefined,
        input.pricingBasis ? JSON.stringify(input.pricingBasis) : null,
        input.usage !== undefined,
        input.usage ? JSON.stringify(input.usage) : null,
        JSON.stringify(input.metadata ?? {}),
        timestamp,
        input.commitCount === true,
      ],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementReleasePending(
    input: MarkSettlementReleasePendingInput,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (input.now ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET status = 'release_pending',
              release_reason = $3,
              count_status = CASE WHEN $5::boolean AND count_idempotency_key IS NOT NULL
                                       AND count_status IN ('none', 'reserve_pending', 'held', 'provider_active', 'commit_pending')
                                  THEN 'release_pending' ELSE count_status END,
              count_release_reason = CASE WHEN $5::boolean AND count_idempotency_key IS NOT NULL
                                               AND count_status IN ('none', 'reserve_pending', 'held', 'provider_active', 'commit_pending')
                                          THEN $3 ELSE count_release_reason END,
              count_next_attempt_at = CASE WHEN $5::boolean AND count_idempotency_key IS NOT NULL
                                                AND count_status IN ('none', 'reserve_pending', 'held', 'provider_active', 'commit_pending')
                                           THEN $4::timestamptz ELSE count_next_attempt_at END,
              count_last_error = CASE WHEN $5::boolean AND count_idempotency_key IS NOT NULL
                                           AND count_status IN ('none', 'reserve_pending', 'held', 'provider_active', 'commit_pending')
                                      THEN NULL ELSE count_last_error END,
              next_attempt_at = $4::timestamptz,
              last_error = NULL,
              updated_at = $4::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND status NOT IN ('settled', 'released')
        RETURNING *`,
      [input.workspaceId, input.reference, input.reason, timestamp, input.releaseCount === true],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementSettled(
    workspaceId: string,
    reference: string,
    receipt: Record<string, unknown>,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET status = 'settled',
              receipt = $3::jsonb,
              settled_at = now(),
              next_attempt_at = now(),
              last_error = NULL,
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
          AND status <> 'released'
        RETURNING *`,
      [workspaceId, reference, JSON.stringify(receipt)],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET status = 'released',
              released_at = now(),
              next_attempt_at = now(),
              last_error = NULL,
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
          AND status <> 'settled'
        RETURNING *`,
      [workspaceId, reference],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (nowValue ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET attempts = attempts + 1,
              next_attempt_at = $4::timestamptz + make_interval(
                secs => LEAST(300, (2 ^ LEAST(attempts + 2, 8))::int)
              ),
              last_error = $3,
              updated_at = $4::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND status IN ('settlement_pending', 'release_pending')
        RETURNING *`,
      [workspaceId, reference, errorMessage.slice(0, 500), timestamp],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET status = 'reconciliation_required',
              last_error = $3,
              next_attempt_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
        RETURNING *`,
      [workspaceId, reference, errorMessage.slice(0, 500)],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async claimPendingSettlementIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]> {
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const leaseUntil = new Date(input.now.getTime() + Math.max(1, input.leaseMs)).toISOString();
    const timestamp = input.now.toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `WITH claimed AS (
         SELECT id FROM cloud_control.billing_settlement_intents
          WHERE status IN ('settlement_pending', 'release_pending')
            AND next_attempt_at <= $1::timestamptz
          ORDER BY next_attempt_at ASC, id ASC
          FOR UPDATE SKIP LOCKED
          LIMIT $2
       )
       UPDATE cloud_control.billing_settlement_intents intent
          SET next_attempt_at = $3::timestamptz,
              updated_at = $1::timestamptz
         FROM claimed
        WHERE intent.id = claimed.id
       RETURNING intent.*`,
      [timestamp, limit, leaseUntil],
    );
    return rows.map(mapSettlementIntent);
  }

  async markStaleSettlementIntentsReconciliation(
    input: StaleSettlementIntentsInput,
  ): Promise<number> {
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const timestamp = input.now.toISOString();
    const staleBefore = input.staleBefore.toISOString();
    const rows = await this.query<{ status: SettlementIntentRecord["status"] }>(
      `WITH stale AS (
         SELECT id,
                (count_idempotency_key IS NOT NULL
                 AND count_status IN ('none', 'reserve_pending', 'held')) AS pre_provider
           FROM cloud_control.billing_settlement_intents
          WHERE status = 'in_flight'
            AND updated_at <= $2::timestamptz
          ORDER BY updated_at ASC, id ASC
          FOR UPDATE SKIP LOCKED
          LIMIT $3
       ),
       updated AS (
         UPDATE cloud_control.billing_settlement_intents intent
            SET status = CASE WHEN stale.pre_provider
                              THEN 'release_pending' ELSE 'reconciliation_required' END,
                release_reason = CASE WHEN stale.pre_provider
                                      THEN 'provider_not_started' ELSE intent.release_reason END,
                last_error = CASE WHEN stale.pre_provider
                                  THEN NULL
                                  ELSE COALESCE(intent.last_error, 'provider_outcome_ambiguous') END,
                count_status = CASE WHEN stale.pre_provider
                                    THEN 'release_pending'
                                    WHEN intent.count_status IN ('held', 'provider_active', 'commit_pending')
                                    THEN 'reconciliation_required'
                                    ELSE intent.count_status END,
                count_release_reason = CASE WHEN stale.pre_provider
                                            THEN 'provider_not_started'
                                            ELSE intent.count_release_reason END,
                count_last_error = CASE WHEN stale.pre_provider
                                        THEN NULL
                                        WHEN intent.count_status IN ('held', 'provider_active', 'commit_pending')
                                        THEN COALESCE(intent.count_last_error, 'provider_outcome_ambiguous')
                                        ELSE intent.count_last_error END,
                count_next_attempt_at = CASE WHEN stale.pre_provider
                                             THEN $1::timestamptz ELSE intent.count_next_attempt_at END,
                next_attempt_at = $1::timestamptz,
                updated_at = $1::timestamptz
           FROM stale
          WHERE intent.id = stale.id
         RETURNING intent.status
       )
       SELECT status FROM updated`,
      [timestamp, staleBefore, limit],
    );
    return rows.filter((row) => row.status === "reconciliation_required").length;
  }

  async recordSettlementCountReservation(
    input: RecordSettlementCountReservationInput,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (input.now ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'held',
              count_reservation_id = $3,
              count_idempotency_key = $4,
              count_usage_idempotency_key = $5,
              count_next_attempt_at = $6::timestamptz,
              count_last_error = NULL,
              updated_at = $6::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND count_status IN ('none', 'reserve_pending', 'held')
        RETURNING *`,
      [
        input.workspaceId,
        input.reference,
        input.countReservationId,
        input.countIdempotencyKey,
        input.countUsageIdempotencyKey,
        timestamp,
      ],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountProviderStarted(
    workspaceId: string,
    reference: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (nowValue ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'provider_active',
              count_next_attempt_at = $3::timestamptz,
              count_last_error = NULL,
              updated_at = $3::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND count_status = 'held'
        RETURNING *`,
      [workspaceId, reference, timestamp],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountCommitPending(
    workspaceId: string,
    reference: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (nowValue ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'commit_pending',
              count_next_attempt_at = $3::timestamptz,
              count_last_error = NULL,
              updated_at = $3::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND count_status IN ('none', 'reserve_pending', 'held', 'provider_active')
        RETURNING *`,
      [workspaceId, reference, timestamp],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountReleasePending(
    workspaceId: string,
    reference: string,
    reason: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (nowValue ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'release_pending',
              count_release_reason = $3,
              count_next_attempt_at = $4::timestamptz,
              count_last_error = NULL,
              updated_at = $4::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND count_status NOT IN ('committed', 'released')
        RETURNING *`,
      [workspaceId, reference, reason, timestamp],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountCommitted(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'committed',
              count_next_attempt_at = now(),
              count_last_error = NULL,
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
        RETURNING *`,
      [workspaceId, reference],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountReleased(
    workspaceId: string,
    reference: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'released',
              count_next_attempt_at = now(),
              count_last_error = NULL,
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
        RETURNING *`,
      [workspaceId, reference],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountAttemptFailed(
    workspaceId: string,
    reference: string,
    errorMessage: string,
    nowValue?: Date,
  ): Promise<SettlementIntentRecord | null> {
    const timestamp = (nowValue ?? new Date()).toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_attempts = count_attempts + 1,
              count_next_attempt_at = $4::timestamptz + make_interval(
                secs => LEAST(300, (2 ^ LEAST(count_attempts + 2, 8))::int)
              ),
              count_last_error = $3,
              updated_at = $4::timestamptz
        WHERE workspace_id = $1 AND reference = $2
          AND count_status IN ('commit_pending', 'release_pending')
        RETURNING *`,
      [workspaceId, reference, errorMessage.slice(0, 500), timestamp],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async markSettlementCountReconciliationRequired(
    workspaceId: string,
    reference: string,
    errorMessage: string,
  ): Promise<SettlementIntentRecord | null> {
    const rows = await this.query<SettlementIntentRow>(
      `UPDATE cloud_control.billing_settlement_intents
          SET count_status = 'reconciliation_required',
              count_last_error = $3,
              count_next_attempt_at = now(),
              updated_at = now()
        WHERE workspace_id = $1 AND reference = $2
        RETURNING *`,
      [workspaceId, reference, errorMessage.slice(0, 500)],
    );
    return rows[0] ? mapSettlementIntent(rows[0]) : null;
  }

  async claimPendingCountIntents(
    input: ClaimSettlementIntentsInput,
  ): Promise<SettlementIntentRecord[]> {
    const limit = Math.min(500, Math.max(1, Math.trunc(input.limit) || 1));
    const leaseUntil = new Date(input.now.getTime() + Math.max(1, input.leaseMs)).toISOString();
    const timestamp = input.now.toISOString();
    const rows = await this.query<SettlementIntentRow>(
      `WITH claimed AS (
         SELECT id FROM cloud_control.billing_settlement_intents
          WHERE count_status IN ('commit_pending', 'release_pending')
            AND count_next_attempt_at <= $1::timestamptz
          ORDER BY count_next_attempt_at ASC, id ASC
          FOR UPDATE SKIP LOCKED
          LIMIT $2
       )
       UPDATE cloud_control.billing_settlement_intents intent
          SET count_next_attempt_at = $3::timestamptz,
              updated_at = $1::timestamptz
         FROM claimed
        WHERE intent.id = claimed.id
       RETURNING intent.*`,
      [timestamp, limit, leaseUntil],
    );
    return rows.map(mapSettlementIntent);
  }

  async recordAudit(input: AuditEventInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO cloud_control.audit_events
         (workspace_id, account_id, action, target_type, target_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.workspaceId,
        input.accountId,
        input.action,
        input.targetType,
        input.targetId,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function fetchEntitlementsStub(): CloudEntitlementSummary {
  return {
    configured: false,
    planKey: null,
    planName: null,
    features: [],
    limits: {},
  };
}
