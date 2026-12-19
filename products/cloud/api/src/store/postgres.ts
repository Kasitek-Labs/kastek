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
import { DuplicateResourceError } from "./errors.js";
import type {
  AuditEventInput,
  CloudStore,
  CreateDeploymentInput,
  CreateHostInput,
  EnsureAccountInput,
  HostPatch,
  HostRecord,
} from "./types.js";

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
  created_at: Date;
  updated_at: Date;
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

  async listHosts(workspaceId: string): Promise<HostRecord[]> {
    const rows = await this.query<HostRow>(
      `SELECT id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
              credential_ciphertext, status, version, capabilities, server_identity, last_check,
              last_checked_at, created_at, updated_at
       FROM cloud_control.hosts
       WHERE workspace_id = $1
       ORDER BY created_at ASC`,
      [workspaceId],
    );
    return rows.map(mapHost);
  }

  async getHost(workspaceId: string, hostId: string): Promise<HostRecord | null> {
    const rows = await this.query<HostRow>(
      `SELECT id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
              credential_ciphertext, status, version, capabilities, server_identity, last_check,
              last_checked_at, created_at, updated_at
       FROM cloud_control.hosts
       WHERE workspace_id = $1 AND id = $2`,
      [workspaceId, hostId],
    );
    const row = rows[0];
    return row ? mapHost(row) : null;
  }

  async findHostByEndpoint(workspaceId: string, ownerAccountId: string, endpointUrl: string): Promise<HostRecord | null> {
    const rows = await this.query<HostRow>(
      `SELECT id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
              credential_ciphertext, status, version, capabilities, server_identity, last_check,
              last_checked_at, created_at, updated_at
       FROM cloud_control.hosts
       WHERE workspace_id = $1 AND owner_account_id = $2 AND endpoint_url = $3
       LIMIT 1`,
      [workspaceId, ownerAccountId, endpointUrl],
    );
    const row = rows[0];
    return row ? mapHost(row) : null;
  }

  async createHost(input: CreateHostInput): Promise<HostRecord> {
    try {
      const rows = await this.query<HostRow>(
        `INSERT INTO cloud_control.hosts
           (id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
            credential_ciphertext, status, version, capabilities, server_identity, last_check,
            last_checked_at, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::jsonb, $15, $16, $16)
         RETURNING id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
                   credential_ciphertext, status, version, capabilities, server_identity, last_check,
                   last_checked_at, created_at, updated_at`,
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
           updated_at = now()
       WHERE workspace_id = $1 AND id = $2
       RETURNING id, workspace_id, name, kind, endpoint_url, routing_mode, device_id, owner_account_id,
                 credential_ciphertext, status, version, capabilities, server_identity, last_check,
                 last_checked_at, created_at, updated_at`,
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
