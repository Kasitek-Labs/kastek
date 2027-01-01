import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { badRequest, conflict, notFound, quotaExceeded } from "../errors.js";
import {
  canonicalTaskTrialFields,
  casesToCanonicalTasks,
} from "../native/requirements.js";
import type {
  AdmitBillingOperationInput,
  AdmitBillingOperationResult,
  ArtifactRecord,
  BillingOperationRecord,
  AuditInput,
  AuditRecord,
  BaselineRecord,
  CanonicalTask,
  CompleteTrialInput,
  CreateRunInput,
  CreateSuiteInput,
  CreateTargetInput,
  EnsureAccountInput,
  ExecutionRecheck,
  Grader,
  InvitationRecord,
  PairingSigningKeyRecord,
  PromoteBaselineInput,
  RunEventRecord,
  RunRecord,
  SecretRecord,
  ServerEnrollmentRecord,
  ServerPairingRecord,
  SpectraAccount,
  SpectraWorkspace,
  SuiteCase,
  SuiteRecord,
  SuiteRequirement,
  TargetConfig,
  TargetKind,
  TargetRecord,
  TrialBillingProvenance,
  TrialRecord,
  UsageSummary,
  WorkspaceLimits,
  WorkspaceMember,
  WorkspaceRole,
  WorkflowRecord,
} from "../types.js";
import { DEFAULT_RUN_CONCURRENCY, MAX_RUN_CONCURRENCY, MIN_RUN_CONCURRENCY } from "../types.js";
import type {
  AcceptInvitationWithSeatInput,
  ClaimServerEnrollmentInput,
  ClaimServerEnrollmentResult,
  CoreMembershipInput,
  CreateArtifactInput,
  CreateInvitationInput,
  RollbackAcceptedInvitationSeatInput,
  SeatOutboxInput,
  SeatOutboxRecord,
  SpectraStore,
} from "./types.js";

type Row = Record<string, any>;

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return `${base || "workspace"}-${randomUUID().slice(0, 8)}`;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return new Date(String(value)).toISOString();
}
function isoOrNull(value: unknown): string | null {
  return value === null || value === undefined ? null : iso(value);
}
function num(value: unknown): number {
  return Number(value ?? 0);
}

function runConcurrency(value: number | undefined): number {
  const concurrency = value ?? DEFAULT_RUN_CONCURRENCY;
  if (!Number.isInteger(concurrency) || concurrency < MIN_RUN_CONCURRENCY || concurrency > MAX_RUN_CONCURRENCY) {
    throw badRequest(`Run concurrency must be an integer between ${MIN_RUN_CONCURRENCY} and ${MAX_RUN_CONCURRENCY}`);
  }
  return concurrency;
}

function mapAccount(row: Row): SpectraAccount {
  return { id: row.id, email: row.email, displayName: row.display_name, createdAt: iso(row.created_at) };
}

function mapWorkspace(row: Row): SpectraWorkspace {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    kind: row.kind,
    role: row.role ?? "owner",
    limits: {
      maxCasesPerRun: num(row.max_cases_per_run),
      maxConcurrentRuns: num(row.max_concurrent_runs),
      maxCostUsd: num(row.max_cost_usd),
      maxRunsPerDay: num(row.max_runs_per_day),
    },
    createdAt: iso(row.created_at),
  };
}

function mapSuite(row: Row): SuiteRecord {
  const cases = (row.cases ?? []) as SuiteCase[];
  const storedTasks = Array.isArray(row.tasks) ? (row.tasks as CanonicalTask[]) : [];
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    version: row.version,
    cases,
    requirements: Array.isArray(row.requirements) ? (row.requirements as SuiteRequirement[]) : [],
    tasks: storedTasks.length > 0 ? storedTasks : casesToCanonicalTasks(cases),
    sample: row.sample,
    ephemeral: Boolean(row.ephemeral),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapTarget(row: Row): TargetRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    kind: row.kind,
    config: row.config as TargetConfig,
    sample: row.sample,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapSeatOutbox(row: Row): SeatOutboxRecord {
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    tenantId: String(row.tenant_id),
    membershipRef: String(row.membership_ref),
    action: row.action,
    status: row.status,
    role: row.role ?? null,
    sourceType: row.source_type,
    sourceId: String(row.source_id),
    reason: row.reason ?? null,
    metadata: (row.metadata ?? {}) as Record<string, unknown>,
    revision: num(row.revision),
    attempts: num(row.attempts),
    nextAttemptAt: iso(row.next_attempt_at),
    deliveredAt: isoOrNull(row.delivered_at),
    lastError: row.last_error ?? null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

async function upsertSeatOutboxRow(
  db: Pool | PoolClient,
  input: SeatOutboxInput,
): Promise<void> {
  await db.query(
    `INSERT INTO spectra.membership_seat_outbox(
       id, workspace_id, tenant_id, membership_ref, action, status, role,
       source_type, source_id, reason, metadata, revision, attempts,
       next_attempt_at, created_at, updated_at
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,1,0,now(),now(),now())
     ON CONFLICT (tenant_id, membership_ref) DO UPDATE SET
       workspace_id=EXCLUDED.workspace_id,
       action=EXCLUDED.action,
       status=EXCLUDED.status,
       role=EXCLUDED.role,
       source_type=EXCLUDED.source_type,
       source_id=EXCLUDED.source_id,
       reason=EXCLUDED.reason,
       metadata=EXCLUDED.metadata,
       revision=spectra.membership_seat_outbox.revision+1,
       attempts=0,
       next_attempt_at=now(),
       delivered_at=NULL,
       last_error=NULL,
       updated_at=now()`,
    [
      randomUUID(),
      input.workspaceId,
      input.tenantId,
      input.membershipRef,
      input.action,
      input.status,
      input.role ?? null,
      input.sourceType,
      input.sourceId,
      input.reason ?? null,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
}

function mapRun(row: Row): RunRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    suiteId: row.suite_id,
    suiteVersion: row.suite_version,
    suiteSnapshot: row.suite_snapshot,
    targetId: row.target_id,
    targetSnapshot: row.target_snapshot,
    status: row.status,
    idempotencyKey: row.idempotency_key,
    concurrency: num(row.concurrency ?? 1),
    totalCases: row.total_cases,
    completedCases: row.completed_cases,
    passedCases: row.passed_cases,
    passRate: row.pass_rate === null ? null : num(row.pass_rate),
    costUsd: num(row.cost_usd),
    reservedCases: row.reserved_cases ?? 0,
    reservedCostUsd: num(row.reserved_cost_usd),
    billedMicroUsd: String(row.billed_micro_usd ?? "0"),
    reservedBilledMicroUsd: String(row.reserved_billed_micro_usd ?? "0"),
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
    startedAt: isoOrNull(row.started_at),
    completedAt: isoOrNull(row.completed_at),
    cancelledAt: isoOrNull(row.cancelled_at),
    error: row.error,
    baselineRunId: row.baseline_run_id,
    executionMode: row.private_runner_id ? "private" : "managed",
    privateRunnerId: row.private_runner_id ?? null,
    ...(Array.isArray(row.requested_task_ids) ? { requestedTaskIds: row.requested_task_ids } : {}),
    ...(Array.isArray(row.executed_task_ids) ? { executedTaskIds: row.executed_task_ids } : {}),
    ...(Array.isArray(row.skipped_tasks) ? { skippedTasks: row.skipped_tasks } : {}),
    ...(row.coverage ? { coverage: row.coverage } : {}),
    ...(row.admission ? { admission: row.admission } : {}),
    ...(row.execution_recheck ? { executionRecheck: row.execution_recheck } : {}),
    ...(row.pinned_resources ? { pinnedResources: row.pinned_resources } : {}),
  };
}

function mapTrial(row: Row): TrialRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    runId: row.run_id,
    caseId: row.case_id,
    taskId: row.case_id,
    caseTitle: row.case_title,
    position: row.position,
    input: row.input,
    expected: row.expected,
    grader: row.grader as Grader,
    status: row.status,
    attempt: row.attempt,
    dispatchAttemptedAt: isoOrNull(row.dispatch_attempted_at),
    workerId: row.worker_id,
    leaseExpiresAt: isoOrNull(row.lease_expires_at),
    actual: row.actual,
    grades: row.grades,
    passed: row.passed,
    latencyMs: row.latency_ms,
    costUsd: row.cost_usd === null || row.cost_usd === undefined ? null : num(row.cost_usd),
    error: row.error,
    ...(row.error_kind ? { errorKind: row.error_kind } : {}),
    ...(row.setup_error ? { setupError: row.setup_error } : {}),
    startedAt: isoOrNull(row.started_at),
    completedAt: isoOrNull(row.completed_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    ...(row.engine ? { canonical: row.engine } : {}),
    ...(row.billing ? { billing: row.billing } : {}),
  };
}

function mapBillingOperation(row: Row): BillingOperationRecord {
  return {
    reference: row.reference,
    workspaceId: row.workspace_id,
    runId: row.run_id,
    trialId: row.trial_id ?? null,
    operationKind: row.operation_kind,
    tenantId: row.tenant_id,
    fundingSource: row.funding_source,
    chargeOwner: row.charge_owner,
    credentialSource: row.credential_source,
    meterKey: row.meter_key,
    reservationId: row.reservation_id ?? null,
    reservedMicroUsd: String(row.reserved_micro_usd ?? "0"),
    actualBaseMicroUsd: row.actual_base_micro_usd === null || row.actual_base_micro_usd === undefined ? null : String(row.actual_base_micro_usd),
    billedMicroUsd: row.billed_micro_usd === null || row.billed_micro_usd === undefined ? null : String(row.billed_micro_usd),
    markupBps: num(row.markup_bps),
    status: row.status,
    upstreamChargeReference: row.upstream_charge_reference ?? null,
    receipt: row.receipt ?? null,
    releaseReason: row.release_reason ?? null,
    metadata: row.metadata ?? {},
    attempts: num(row.attempts),
    lastError: row.last_error ?? null,
    nextAttemptAt: iso(row.next_attempt_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    settledAt: isoOrNull(row.settled_at),
    releasedAt: isoOrNull(row.released_at),
  };
}

function mapWorkflow(row: Row): WorkflowRecord {
  return {
    workspaceId: row.workspace_id,
    collection: row.collection,
    id: row.id,
    data: row.data ?? {},
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapServerPairing(row: Row): ServerPairingRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    accountId: row.account_id,
    issuer: row.issuer,
    oryIssuer: row.ory_issuer,
    orySubject: row.ory_subject,
    email: row.email,
    displayName: row.display_name,
    serverId: row.server_id,
    serverUrl: row.server_url,
    serverName: row.server_name,
    serverPublicJwk: row.server_public_jwk,
    serverKeyThumbprint: row.server_key_thumbprint,
    dpopJwk: row.dpop_jwk,
    dpopJkt: row.dpop_jkt,
    localPermissions: row.local_permissions,
    effectivePermissions: row.effective_permissions,
    status: row.status,
    challenge: row.challenge,
    tokenJti: row.token_jti,
    expiresAt: iso(row.expires_at),
    pairedAt: isoOrNull(row.paired_at),
    activatedAt: isoOrNull(row.activated_at),
    revokedAt: isoOrNull(row.revoked_at),
    revokedBy: row.revoked_by,
    lastTokenIssuedAt: isoOrNull(row.last_token_issued_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapPairingSigningKey(row: Row): PairingSigningKeyRecord {
  return {
    kid: row.kid,
    publicJwk: row.public_jwk,
    encryptedPrivateJwk: row.encrypted_private_jwk,
    status: row.status,
    createdAt: iso(row.created_at),
    rotatedAt: isoOrNull(row.rotated_at),
  };
}

function mapServerEnrollment(row: Row): ServerEnrollmentRecord {
  return {
    id: row.id,
    product: row.product,
    workspaceId: row.workspace_id,
    accountId: row.account_id,
    issuer: row.issuer,
    name: row.name,
    expectedServerUrl: row.expected_server_url ?? null,
    tokenHash: row.token_hash,
    requestedPermissions: row.requested_permissions ?? [],
    status: row.status,
    claimedServerId: row.claimed_server_id ?? null,
    claimedServerName: row.claimed_server_name ?? null,
    claimedServerUrl: row.claimed_server_url ?? null,
    claimedServerPublicJwk: row.claimed_server_public_jwk ?? null,
    claimedServerKeyThumbprint: row.claimed_server_key_thumbprint ?? null,
    approvedPermissions: row.approved_permissions ?? [],
    serverVersion: row.server_version ?? null,
    capabilities: row.capabilities ?? null,
    claimedAt: isoOrNull(row.claimed_at),
    pairingId: row.pairing_id ?? null,
    confirmedAt: isoOrNull(row.confirmed_at),
    cancelledAt: isoOrNull(row.cancelled_at),
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapEvent(row: Row): RunEventRecord {
  return {
    id: Number(row.id),
    workspaceId: row.workspace_id,
    runId: row.run_id,
    seq: row.seq,
    type: row.type,
    payload: row.payload,
    createdAt: iso(row.created_at),
  };
}

function mapBaseline(row: Row): BaselineRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    suiteId: row.suite_id,
    runId: row.run_id,
    label: row.label,
    active: row.active,
    createdBy: row.created_by,
    createdAt: iso(row.created_at),
  };
}

function mapInvitation(row: Row): InvitationRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    email: row.email,
    role: row.role,
    expiresAt: iso(row.expires_at),
    acceptedAt: isoOrNull(row.accepted_at),
    acceptedBy: row.accepted_by,
    createdAt: iso(row.created_at),
  };
}

function mapArtifact(row: Row): ArtifactRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    runId: row.run_id,
    name: row.name,
    contentType: row.content_type,
    sha256: row.sha256,
    storageKey: row.storage_key,
    sizeBytes: row.size_bytes,
    createdAt: iso(row.created_at),
  };
}

function mapAudit(row: Row): AuditRecord {
  return {
    id: Number(row.id),
    workspaceId: row.workspace_id,
    accountId: row.account_id,
    action: row.action,
    targetType: row.target_type,
    targetId: row.target_id,
    metadata: row.metadata,
    createdAt: iso(row.created_at),
  };
}

const TERMINAL = new Set(["passed", "failed", "error", "cancelled"]);

async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export class PostgresSpectraStore implements SpectraStore {
  constructor(private readonly pool: Pool) {}

  private async refreshRunBillingTx(client: PoolClient, runId: string): Promise<void> {
    const sums = (
      await client.query<Row>(
        `SELECT
           COALESCE(SUM(CASE WHEN status='settled' THEN COALESCE(
             CASE WHEN (receipt->>'chargedMicroUsd') ~ '^[0-9]+$' THEN (receipt->>'chargedMicroUsd')::bigint END,
             billed_micro_usd, 0) ELSE 0 END), 0)::text AS billed,
           COALESCE(SUM(CASE WHEN status IN ('reserving','reserved','in_flight','settlement_pending','release_pending','reconciliation_required')
             THEN reserved_micro_usd ELSE 0 END), 0)::text AS reserved
         FROM spectra.billing_operations WHERE run_id = $1`,
        [runId],
      )
    ).rows[0]!;
    await client.query(
      "UPDATE spectra.runs SET billed_micro_usd = $2, reserved_billed_micro_usd = $3 WHERE id = $1",
      [runId, sums.billed ?? "0", sums.reserved ?? "0"],
    );
    const operations = await client.query<Row>(
      "SELECT * FROM spectra.billing_operations WHERE run_id = $1 AND trial_id IS NOT NULL",
      [runId],
    );
    for (const operation of operations.rows) {
      const trialRow = (
        await client.query<Row>("SELECT billing FROM spectra.trials WHERE id = $1 FOR UPDATE", [operation.trial_id])
      ).rows[0];
      if (!trialRow) continue;
      const entries = Array.isArray(trialRow.billing) ? [...(trialRow.billing as TrialBillingProvenance[])] : [];
      const index = entries.findIndex(
        (entry) => entry.operationKind === operation.operation_kind && entry.reference === operation.reference,
      );
      const existing = index >= 0 ? entries[index] : undefined;
      const metadata = operation.metadata && typeof operation.metadata === "object" ? operation.metadata as Record<string, unknown> : {};
      const basis = existing?.basis ?? (typeof metadata.basis === "string" ? metadata.basis : undefined);
      const pricingBasis = typeof metadata.pricingBasis === "string" ? metadata.pricingBasis : undefined;
      const summary: TrialBillingProvenance = {
        operationKind: operation.operation_kind,
        fundingSource: operation.funding_source,
        chargeOwner: operation.charge_owner,
        credentialSource: operation.credential_source,
        ...(basis ? { basis } : {}),
        reference: operation.reference,
        upstreamChargeReference: operation.upstream_charge_reference ?? existing?.upstreamChargeReference ?? null,
        status: operation.status,
        reservationId: operation.reservation_id ?? null,
        reservedMicroUsd: String(operation.reserved_micro_usd ?? "0"),
        ...(operation.actual_base_micro_usd !== null && operation.actual_base_micro_usd !== undefined
          ? { actualBaseMicroUsd: String(operation.actual_base_micro_usd) }
          : {}),
        ...(operation.billed_micro_usd !== null && operation.billed_micro_usd !== undefined
          ? { billedMicroUsd: String(operation.billed_micro_usd) }
          : {}),
        ...(pricingBasis ? { pricingBasis } : {}),
        ...(operation.last_error ? { lastError: String(operation.last_error) } : {}),
        ...(operation.receipt ? { receipt: operation.receipt } : {}),
      };
      if (index >= 0) entries[index] = summary;
      else entries.push(summary);
      await client.query(
        "UPDATE spectra.trials SET billing = $2::jsonb WHERE id = $1",
        [operation.trial_id, JSON.stringify(entries)],
      );
    }
  }

  private async billingBudgetUsedForRunTx(client: PoolClient, runId: string): Promise<bigint> {
    const ops = (
      await client.query<Row>(
        `SELECT
           COALESCE(SUM(CASE WHEN status='settled' THEN COALESCE(
             CASE WHEN (receipt->>'chargedMicroUsd') ~ '^[0-9]+$' THEN (receipt->>'chargedMicroUsd')::bigint END,
             billed_micro_usd, 0) ELSE 0 END), 0)::text AS billed,
           COALESCE(SUM(CASE WHEN status IN ('reserving','reserved','in_flight','settlement_pending','release_pending','reconciliation_required')
             THEN reserved_micro_usd ELSE 0 END), 0)::text AS reserved
         FROM spectra.billing_operations WHERE run_id = $1`,
        [runId],
      )
    ).rows[0]!;
    const external = (
      await client.query<Row>(
        `SELECT COALESCE(SUM(ROUND(t.cost_usd * 1000000)), 0)::text AS reported
         FROM spectra.trials t
         WHERE t.run_id = $1 AND t.cost_usd IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM spectra.billing_operations o
             WHERE o.run_id = t.run_id AND o.trial_id = t.id AND o.operation_kind = 'target'
           )`,
        [runId],
      )
    ).rows[0]!;
    return BigInt(ops.billed ?? "0") + BigInt(ops.reserved ?? "0") + BigInt(external.reported ?? "0");
  }

  private async appendEventTx(client: PoolClient, runId: string, type: string, payload: Record<string, unknown> = {}): Promise<RunEventRecord> {
    await client.query("SELECT id FROM spectra.runs WHERE id = $1 FOR UPDATE", [runId]);
    const row = (
      await client.query<Row>(
        `INSERT INTO spectra.run_events (workspace_id, run_id, seq, type, payload)
         SELECT workspace_id, id, COALESCE((SELECT MAX(seq) FROM spectra.run_events WHERE run_id = $1), 0) + 1, $2, $3::jsonb
         FROM spectra.runs WHERE id = $1
         RETURNING *`,
        [runId, type, JSON.stringify(payload)],
      )
    ).rows[0];
    if (!row) throw notFound("Run");
    return mapEvent(row);
  }

  async appendEvent(runId: string, type: string, payload: Record<string, unknown> = {}): Promise<RunEventRecord> {
    return transaction(this.pool, (client) => this.appendEventTx(client, runId, type, payload));
  }

  async listEvents(runId: string, afterSeq: number): Promise<RunEventRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.run_events WHERE run_id = $1 AND seq > $2 ORDER BY seq ASC",
      [runId, afterSeq],
    );
    return result.rows.map(mapEvent);
  }

  async ensureAccount(input: EnsureAccountInput): Promise<SpectraAccount> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.accounts (id, issuer, subject, email, display_name)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (issuer, subject) DO UPDATE SET email = EXCLUDED.email, display_name = EXCLUDED.display_name
         RETURNING *`,
        [randomUUID(), input.issuer, input.subject, input.email.toLowerCase(), input.displayName],
      )
    ).rows[0]!;
    return mapAccount(row);
  }

  async getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null> {
    const row = (await this.pool.query<Row>("SELECT issuer, subject FROM spectra.accounts WHERE id = $1", [accountId])).rows[0];
    return row ? { issuer: row.issuer, subject: row.subject } : null;
  }

  async getAccount(accountId: string): Promise<SpectraAccount | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.accounts WHERE id = $1", [accountId])).rows[0];
    return row ? mapAccount(row) : null;
  }

  async ensurePersonalWorkspace(accountId: string): Promise<SpectraWorkspace> {
    return transaction(this.pool, async (client) => {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [accountId]);
      const existing = (
        await client.query<Row>(
          `SELECT w.*, m.role FROM spectra.workspaces w
           JOIN spectra.workspace_members m ON m.workspace_id = w.id AND m.account_id = $2
           WHERE w.personal_account_id = $1`,
          [accountId, accountId],
        )
      ).rows[0];
      if (existing) return mapWorkspace(existing);
      const account = (await client.query<Row>("SELECT id FROM spectra.accounts WHERE id = $1", [accountId])).rows[0];
      if (!account) throw notFound("Account");
      const id = randomUUID();
      await client.query(
        `INSERT INTO spectra.workspaces (id, name, slug, kind, personal_account_id)
         VALUES ($1, 'Personal workspace', $2, 'personal', $3)`,
        [id, slugify("personal-workspace"), accountId],
      );
      await client.query(
        "INSERT INTO spectra.workspace_members (workspace_id, account_id, role) VALUES ($1, $2, 'owner')",
        [id, accountId],
      );
      const row = (
        await client.query<Row>(
          `SELECT w.*, 'owner'::text AS role FROM spectra.workspaces w WHERE w.id = $1`,
          [id],
        )
      ).rows[0]!;
      return mapWorkspace(row);
    });
  }

  async createWorkspace(accountId: string, name: string): Promise<SpectraWorkspace> {
    return transaction(this.pool, async (client) => {
      const id = randomUUID();
      await client.query(
        `INSERT INTO spectra.workspaces (id, name, slug, kind) VALUES ($1, $2, $3, 'team')`,
        [id, name, slugify(name)],
      );
      await client.query(
        "INSERT INTO spectra.workspace_members (workspace_id, account_id, role) VALUES ($1, $2, 'owner')",
        [id, accountId],
      );
      const row = (await client.query<Row>("SELECT w.*, 'owner'::text AS role FROM spectra.workspaces w WHERE w.id = $1", [id])).rows[0]!;
      return mapWorkspace(row);
    });
  }

  async listWorkspaces(accountId: string): Promise<SpectraWorkspace[]> {
    const result = await this.pool.query<Row>(
      `SELECT w.*, m.role FROM spectra.workspaces w
       JOIN spectra.workspace_members m ON m.workspace_id = w.id
       WHERE m.account_id = $1
       ORDER BY w.created_at ASC`,
      [accountId],
    );
    return result.rows.map(mapWorkspace);
  }

  async getBillingTenantId(workspaceId: string): Promise<string> {
    const rows = await this.pool.query<{ org_id: string }>(
      "SELECT org_id FROM spectra.core_organisations WHERE workspace_id::text = $1 LIMIT 2",
      [workspaceId],
    );
    if (rows.rows.length > 1) {
      throw conflict(
        "BILLING_TENANT_AMBIGUOUS",
        "Workspace maps to multiple Core organizations",
      );
    }
    return rows.rows[0]?.org_id ?? workspaceId;
  }

  async getWorkspace(workspaceId: string): Promise<SpectraWorkspace | null> {
    const row = (await this.pool.query<Row>("SELECT w.*, 'owner'::text AS role FROM spectra.workspaces w WHERE w.id = $1", [workspaceId])).rows[0];
    return row ? mapWorkspace(row) : null;
  }

  async updateWorkspace(workspaceId: string, patch: { name?: string; limits?: Partial<WorkspaceLimits> }): Promise<SpectraWorkspace | null> {
    const current = await this.getWorkspace(workspaceId);
    if (!current) return null;
    const limits = patch.limits ?? {};
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.workspaces SET
           name = COALESCE($2, name),
           max_cases_per_run = COALESCE($3, max_cases_per_run),
           max_concurrent_runs = COALESCE($4, max_concurrent_runs),
           max_cost_usd = COALESCE($5, max_cost_usd),
           max_runs_per_day = COALESCE($6, max_runs_per_day)
         WHERE id = $1 RETURNING *, 'owner'::text AS role`,
        [
          workspaceId,
          patch.name ?? null,
          limits.maxCasesPerRun ?? null,
          limits.maxConcurrentRuns ?? null,
          limits.maxCostUsd ?? null,
          limits.maxRunsPerDay ?? null,
        ],
      )
    ).rows[0];
    return row ? mapWorkspace(row) : null;
  }

  async getMembership(workspaceId: string, accountId: string): Promise<WorkspaceRole | null> {
    const row = (
      await this.pool.query<Row>("SELECT role FROM spectra.workspace_members WHERE workspace_id = $1 AND account_id = $2", [workspaceId, accountId])
    ).rows[0];
    return row ? (row.role as WorkspaceRole) : null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const result = await this.pool.query<Row>(
      `SELECT m.account_id, a.email, a.display_name, m.role, m.created_at
       FROM spectra.workspace_members m JOIN spectra.accounts a ON a.id = m.account_id
       WHERE m.workspace_id = $1 ORDER BY m.created_at ASC`,
      [workspaceId],
    );
    return result.rows.map((row) => ({
      accountId: row.account_id,
      email: row.email,
      displayName: row.display_name,
      role: row.role,
      createdAt: iso(row.created_at),
    }));
  }

  async addMember(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<void> {
    await this.pool.query(
      `INSERT INTO spectra.workspace_members (workspace_id, account_id, role)
       VALUES ($1, $2, $3)
       ON CONFLICT (workspace_id, account_id) DO UPDATE SET role = EXCLUDED.role`,
      [workspaceId, accountId, role],
    );
  }

  async updateMemberRole(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<boolean> {
    const result = await this.pool.query(
      "UPDATE spectra.workspace_members SET role = $3 WHERE workspace_id = $1 AND account_id = $2",
      [workspaceId, accountId, role],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async removeMember(workspaceId: string, accountId: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM spectra.workspace_members WHERE workspace_id = $1 AND account_id = $2",
      [workspaceId, accountId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async syncCoreMemberships(accountId: string, memberships: CoreMembershipInput[]): Promise<void> {
    const previousRows = await this.pool.query<Row>(
      "SELECT org_id, workspace_id FROM spectra.core_org_memberships WHERE account_id = $1",
      [accountId],
    );
    const previous = new Map<string, string>(previousRows.rows.map((row) => [String(row.org_id), String(row.workspace_id)]));
    const desired = new Map<string, string>();
    const defaults: WorkspaceLimits = { maxCasesPerRun: 100, maxConcurrentRuns: 4, maxCostUsd: 25, maxRunsPerDay: 200 };
    for (const membership of memberships) {
      let orgRow = (await this.pool.query<Row>("SELECT workspace_id FROM spectra.core_organisations WHERE org_id = $1", [membership.orgId])).rows[0];
      let workspaceId: string;
      if (!orgRow) {
        workspaceId = randomUUID();
        await transaction(this.pool, async (client) => {
          await client.query("INSERT INTO spectra.workspaces (id, name, slug, kind) VALUES ($1, $2, $3, 'team')", [workspaceId, membership.name.slice(0, 80), slugify(`core-${membership.name}`)]);
          await client.query("INSERT INTO spectra.core_organisations (org_id, workspace_id, name) VALUES ($1, $2, $3)", [membership.orgId, workspaceId, membership.name.slice(0, 80)]);
        });
      } else {
        workspaceId = String(orgRow.workspace_id);
      }
      const limits = { ...defaults, ...(membership.limits ?? {}) };
      await this.pool.query(
        `UPDATE spectra.workspaces SET name = $2,
           max_cases_per_run = $3, max_concurrent_runs = $4, max_cost_usd = $5, max_runs_per_day = $6
         WHERE id = $1`,
        [workspaceId, membership.name.slice(0, 80), limits.maxCasesPerRun, limits.maxConcurrentRuns, limits.maxCostUsd, limits.maxRunsPerDay],
      );
      await this.pool.query(
        `INSERT INTO spectra.workspace_members (workspace_id, account_id, role) VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, account_id) DO UPDATE SET role = EXCLUDED.role`,
        [workspaceId, accountId, membership.role],
      );
      await this.pool.query(
        `INSERT INTO spectra.core_org_memberships (org_id, account_id, workspace_id) VALUES ($1, $2, $3)
         ON CONFLICT (org_id, account_id) DO UPDATE SET workspace_id = EXCLUDED.workspace_id`,
        [membership.orgId, accountId, workspaceId],
      );
      desired.set(membership.orgId, workspaceId);
    }
    for (const [orgId, workspaceId] of previous) {
      if (desired.get(orgId) === workspaceId) continue;
      await this.pool.query("DELETE FROM spectra.workspace_members WHERE workspace_id = $1 AND account_id = $2", [workspaceId, accountId]);
      await this.pool.query("DELETE FROM spectra.core_org_memberships WHERE org_id = $1 AND account_id = $2", [orgId, accountId]);
      await this.cancelRunsByCreator(workspaceId, accountId);
    }
  }

  async countOwners(workspaceId: string): Promise<number> {
    const row = (
      await this.pool.query<Row>("SELECT COUNT(*)::int AS count FROM spectra.workspace_members WHERE workspace_id = $1 AND role = 'owner'", [workspaceId])
    ).rows[0];
    return num(row?.count);
  }

  async createInvitation(input: CreateInvitationInput): Promise<InvitationRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.workspace_invitations (id, workspace_id, email, role, token_hash, invited_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
        [randomUUID(), input.workspaceId, input.email.toLowerCase(), input.role, input.tokenHash, input.invitedBy, input.expiresAt],
      )
    ).rows[0]!;
    return mapInvitation(row);
  }

  async listInvitations(workspaceId: string): Promise<InvitationRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.workspace_invitations WHERE workspace_id = $1 ORDER BY created_at DESC",
      [workspaceId],
    );
    return result.rows.map(mapInvitation);
  }

  async getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.workspace_invitations WHERE token_hash = $1", [tokenHash])).rows[0];
    return row ? mapInvitation(row) : null;
  }

  async acceptInvitation(invitationId: string, accountId: string): Promise<boolean> {
    return transaction(this.pool, async (client) => {
      const invitation = (
        await client.query<Row>("SELECT * FROM spectra.workspace_invitations WHERE id = $1 FOR UPDATE", [invitationId])
      ).rows[0];
      if (!invitation || invitation.accepted_at || new Date(invitation.expires_at).getTime() <= Date.now()) return false;
      const account = (await client.query<Row>("SELECT email FROM spectra.accounts WHERE id = $1", [accountId])).rows[0];
      if (!account || String(account.email).toLowerCase() !== String(invitation.email).toLowerCase()) return false;
      await client.query(
        "UPDATE spectra.workspace_invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        [invitationId, accountId],
      );
      await client.query(
        `INSERT INTO spectra.workspace_members (workspace_id, account_id, role)
         VALUES ($1, $2, $3) ON CONFLICT (workspace_id, account_id) DO UPDATE SET role = EXCLUDED.role`,
        [invitation.workspace_id, accountId, invitation.role],
      );
      return true;
    });
  }

  async revokeInvitation(workspaceId: string, invitationId: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM spectra.workspace_invitations WHERE workspace_id = $1 AND id = $2 AND accepted_at IS NULL",
      [workspaceId, invitationId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listExpiredInvitations(limit = 200): Promise<InvitationRecord[]> {
    const result = await this.pool.query<Row>(
      `SELECT * FROM spectra.workspace_invitations
        WHERE accepted_at IS NULL AND expires_at <= now()
        ORDER BY expires_at
        LIMIT $1`,
      [Math.min(500, Math.max(1, limit))],
    );
    return result.rows.map(mapInvitation);
  }

  async rollbackAcceptedInvitation(invitationId: string, accountId: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE spectra.workspace_invitations
          SET accepted_at=NULL, accepted_by=NULL
        WHERE id=$1 AND accepted_by=$2 AND accepted_at IS NOT NULL`,
      [invitationId, accountId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async acceptInvitationWithSeat(
    input: AcceptInvitationWithSeatInput,
  ): Promise<{ accepted: boolean; priorRole: WorkspaceRole | null }> {
    return transaction(this.pool, async (client) => {
      const invitation = (
        await client.query<Row>(
          "SELECT * FROM spectra.workspace_invitations WHERE id = $1 FOR UPDATE",
          [input.invitationId],
        )
      ).rows[0];
      if (
        !invitation ||
        invitation.workspace_id !== input.workspaceId ||
        invitation.accepted_at ||
        new Date(invitation.expires_at).getTime() <= Date.now()
      )
        return { accepted: false, priorRole: null };
      const account = (
        await client.query<Row>("SELECT email FROM spectra.accounts WHERE id = $1", [
          input.accountId,
        ])
      ).rows[0];
      if (
        !account ||
        String(account.email).toLowerCase() !==
          String(invitation.email).toLowerCase()
      )
        return { accepted: false, priorRole: null };
      const prior = (
        await client.query<Row>(
          `SELECT role FROM spectra.workspace_members
            WHERE workspace_id=$1 AND account_id=$2 FOR UPDATE`,
          [input.workspaceId, input.accountId],
        )
      ).rows[0];
      const priorRole = prior ? (prior.role as WorkspaceRole) : null;
      await client.query(
        "UPDATE spectra.workspace_invitations SET accepted_at = now(), accepted_by = $2 WHERE id = $1",
        [input.invitationId, input.accountId],
      );
      await client.query(
        `INSERT INTO spectra.workspace_members (workspace_id, account_id, role)
         VALUES ($1, $2, $3) ON CONFLICT (workspace_id, account_id) DO UPDATE SET role = EXCLUDED.role`,
        [input.workspaceId, input.accountId, invitation.role],
      );
      if (!priorRole) {
        await upsertSeatOutboxRow(client, {
          workspaceId: input.workspaceId,
          tenantId: input.tenantId,
          membershipRef: input.membershipRef,
          action: "admit",
          status: "active",
          role: input.role,
          sourceType: "member",
          sourceId: input.accountId,
          metadata: {
            workspaceId: input.workspaceId,
            accountId: input.accountId,
            invitationId: input.invitationId,
            ...(input.metadata ?? {}),
          },
        });
      }
      return { accepted: true, priorRole };
    });
  }

  async rollbackAcceptedInvitationSeat(
    input: RollbackAcceptedInvitationSeatInput,
  ): Promise<SeatOutboxRecord | null> {
    return transaction(this.pool, async (client) => {
      const invitation = (
        await client.query<Row>(
          `SELECT * FROM spectra.workspace_invitations
            WHERE id=$1 AND workspace_id=$2 FOR UPDATE`,
          [input.invitationId, input.workspaceId],
        )
      ).rows[0];
      if (
        !invitation ||
        invitation.accepted_by !== input.accountId ||
        !invitation.accepted_at
      )
        return null;
      await client.query(
        `UPDATE spectra.workspace_invitations
            SET accepted_at=NULL, accepted_by=NULL
          WHERE id=$1`,
        [input.invitationId],
      );
      await client.query(
        `DELETE FROM spectra.workspace_members
          WHERE workspace_id=$1 AND account_id=$2`,
        [input.workspaceId, input.accountId],
      );
      const invitationRef = `spectra:invitation:${input.invitationId}`;
      const existingInvitation = (
        await client.query<Row>(
          `SELECT * FROM spectra.membership_seat_outbox
            WHERE tenant_id=$1 AND membership_ref=$2 FOR UPDATE`,
          [input.tenantId, invitationRef],
        )
      ).rows[0];
      if (!existingInvitation) {
        await upsertSeatOutboxRow(client, {
          workspaceId: input.workspaceId,
          tenantId: input.tenantId,
          membershipRef: invitationRef,
          action: "admit",
          status: "pending",
          role: invitation.role,
          sourceType: "invitation",
          sourceId: input.invitationId,
          metadata: {
            workspaceId: input.workspaceId,
            invitationId: input.invitationId,
          },
        });
      } else if (
        !(
          existingInvitation.action === "admit" &&
          existingInvitation.status === "pending" &&
          existingInvitation.delivered_at === null
        )
      ) {
        await client.query(
          `UPDATE spectra.membership_seat_outbox
              SET action='admit', status='pending',
                  role=COALESCE(role,$3), reason=NULL, revision=revision+1,
                  attempts=0, next_attempt_at=now(), delivered_at=NULL,
                  last_error=NULL, updated_at=now()
            WHERE id=$1 AND revision=$2`,
          [
            existingInvitation.id,
            existingInvitation.revision,
            invitation.role,
          ],
        );
      }
      const memberOutbox = (
        await client.query<Row>(
          `SELECT * FROM spectra.membership_seat_outbox
            WHERE tenant_id=$1 AND membership_ref=$2 FOR UPDATE`,
          [input.tenantId, input.membershipRef],
        )
      ).rows[0];
      if (
        !memberOutbox ||
        memberOutbox.action !== "admit" ||
        memberOutbox.metadata?.invitationId !== input.invitationId
      )
        return null;
      const converted = (
        await client.query<Row>(
          `UPDATE spectra.membership_seat_outbox
              SET action='release', reason=$3, revision=revision+1,
                  attempts=0, next_attempt_at=now(), delivered_at=NULL,
                  last_error=NULL, updated_at=now()
            WHERE id=$1 AND revision=$2
            RETURNING *`,
          [memberOutbox.id, memberOutbox.revision, input.reason],
        )
      ).rows[0];
      return converted ? mapSeatOutbox(converted) : null;
    });
  }

  async deleteWorkspace(workspaceId: string): Promise<boolean> {
    const result = await this.pool.query("DELETE FROM spectra.workspaces WHERE id = $1", [workspaceId]);
    return (result.rowCount ?? 0) > 0;
  }

  async enqueueSeatOutbox(input: SeatOutboxInput): Promise<void> {
    await upsertSeatOutboxRow(this.pool, input);
  }

  async withSeatOutboxLock<T>(
    tenantId: string,
    membershipRef: string,
    run: () => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    const key = `spectra-seat:${tenantId}:${membershipRef}`;
    try {
      await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [
        key,
      ]);
      return await run();
    } finally {
      await client
        .query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [key])
        .catch(() => undefined);
      client.release();
    }
  }

  async getSeatOutbox(tenantId: string, membershipRef: string): Promise<SeatOutboxRecord | null> {
    const row = (
      await this.pool.query<Row>(
        `SELECT * FROM spectra.membership_seat_outbox
          WHERE tenant_id=$1 AND membership_ref=$2`,
        [tenantId, membershipRef],
      )
    ).rows[0];
    return row ? mapSeatOutbox(row) : null;
  }

  async listPendingSeatOutbox(limit = 100): Promise<SeatOutboxRecord[]> {
    const result = await this.pool.query<Row>(
      `SELECT * FROM spectra.membership_seat_outbox
        WHERE delivered_at IS NULL AND next_attempt_at <= now()
        ORDER BY next_attempt_at, created_at
        LIMIT $1`,
      [Math.min(500, Math.max(1, limit))],
    );
    return result.rows.map(mapSeatOutbox);
  }

  async markSeatOutboxDelivered(id: string, revision: number): Promise<void> {
    await this.pool.query(
      `UPDATE spectra.membership_seat_outbox
          SET delivered_at=now(), attempts=attempts+1, last_error=NULL, updated_at=now()
        WHERE id=$1 AND revision=$2`,
      [id, revision],
    );
  }

  async markSeatOutboxFailed(id: string, revision: number, error: string, delaySeconds: number): Promise<void> {
    await this.pool.query(
      `UPDATE spectra.membership_seat_outbox
          SET attempts=attempts+1,
              next_attempt_at=now()+($3::int * interval '1 second'),
              last_error=$4, updated_at=now()
        WHERE id=$1 AND revision=$2`,
      [id, revision, Math.max(1, Math.round(delaySeconds)), error.slice(0, 1000)],
    );
  }

  async markSeatOutboxLimitExceeded(id: string, revision: number): Promise<void> {
    await this.pool.query(
      `UPDATE spectra.membership_seat_outbox
          SET attempts=attempts+1, last_error='limit_exceeded',
              next_attempt_at=now()+interval '1 hour', updated_at=now()
        WHERE id=$1 AND revision=$2`,
      [id, revision],
    );
  }

  async convertSeatOutboxToRelease(id: string, revision: number, reason: string): Promise<SeatOutboxRecord | null> {
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.membership_seat_outbox
            SET action='release', reason=$3, revision=revision+1, attempts=0,
                next_attempt_at=now(), delivered_at=NULL, last_error=NULL, updated_at=now()
          WHERE id=$1 AND revision=$2
          RETURNING *`,
        [id, revision, reason],
      )
    ).rows[0];
    return row ? mapSeatOutbox(row) : null;
  }

  async cancelSeatOutbox(id: string, revision: number, reason: string): Promise<void> {
    await this.pool.query(
      `UPDATE spectra.membership_seat_outbox
          SET action='release', reason=$3, revision=revision+1,
              attempts=0, next_attempt_at=now(), delivered_at=NULL,
              last_error=NULL, updated_at=now()
        WHERE id=$1 AND revision=$2 AND delivered_at IS NULL`,
      [id, revision, reason],
    );
  }

  async setSecret(workspaceId: string, name: string, ciphertext: string, createdBy: string | null): Promise<SecretRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.workspace_secrets (workspace_id, name, ciphertext, created_by)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (workspace_id, name) DO UPDATE SET ciphertext = EXCLUDED.ciphertext, updated_at = now()
         RETURNING name, created_at, updated_at`,
        [workspaceId, name, ciphertext, createdBy],
      )
    ).rows[0]!;
    return { name: row.name, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) };
  }

  async listSecrets(workspaceId: string): Promise<SecretRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT name, created_at, updated_at FROM spectra.workspace_secrets WHERE workspace_id = $1 ORDER BY name",
      [workspaceId],
    );
    return result.rows.map((row) => ({ name: row.name, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at) }));
  }

  async getSecretCiphertext(workspaceId: string, name: string): Promise<string | null> {
    const row = (
      await this.pool.query<Row>("SELECT ciphertext FROM spectra.workspace_secrets WHERE workspace_id = $1 AND name = $2", [workspaceId, name])
    ).rows[0];
    return row ? row.ciphertext : null;
  }

  async deleteSecret(workspaceId: string, name: string): Promise<boolean> {
    const result = await this.pool.query("DELETE FROM spectra.workspace_secrets WHERE workspace_id = $1 AND name = $2", [workspaceId, name]);
    return (result.rowCount ?? 0) > 0;
  }

  async listSuites(workspaceId: string): Promise<SuiteRecord[]> {
    const result = await this.pool.query<Row>("SELECT * FROM spectra.suites WHERE workspace_id = $1 AND NOT ephemeral ORDER BY created_at ASC", [workspaceId]);
    return result.rows.map(mapSuite);
  }

  async getSuite(workspaceId: string, suiteId: string): Promise<SuiteRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.suites WHERE workspace_id = $1 AND id = $2", [workspaceId, suiteId])).rows[0];
    return row ? mapSuite(row) : null;
  }

  async createSuite(input: CreateSuiteInput): Promise<SuiteRecord> {
    const tasks = input.tasks && input.tasks.length > 0 ? input.tasks : casesToCanonicalTasks(input.cases ?? []);
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.suites (id, workspace_id, name, description, cases, requirements, tasks, sample, ephemeral, created_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9, $10) RETURNING *`,
        [
          randomUUID(),
          input.workspaceId,
          input.name,
          input.description ?? "",
          JSON.stringify(input.cases ?? []),
          JSON.stringify(input.requirements ?? []),
          JSON.stringify(tasks),
          input.sample ?? false,
          input.ephemeral ?? false,
          input.createdBy ?? null,
        ],
      )
    ).rows[0]!;
    return mapSuite(row);
  }

  async updateSuite(
    workspaceId: string,
    suiteId: string,
    patch: { name?: string; description?: string; cases?: SuiteCase[]; requirements?: SuiteRequirement[]; tasks?: CanonicalTask[] },
  ): Promise<SuiteRecord | null> {
    const casesJson = patch.cases ? JSON.stringify(patch.cases) : null;
    const requirementsJson = patch.requirements ? JSON.stringify(patch.requirements) : null;
    const tasksJson = patch.tasks ? JSON.stringify(patch.tasks) : null;
    const changed = casesJson !== null || requirementsJson !== null || tasksJson !== null;
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.suites SET
           name = COALESCE($3, name),
           description = COALESCE($4, description),
           cases = COALESCE($5::jsonb, cases),
           requirements = COALESCE($6::jsonb, requirements),
           tasks = COALESCE($7::jsonb, tasks),
           version = version + $8,
           updated_at = now()
         WHERE workspace_id = $1 AND id = $2 RETURNING *`,
        [workspaceId, suiteId, patch.name ?? null, patch.description ?? null, casesJson, requirementsJson, tasksJson, changed ? 1 : 0],
      )
    ).rows[0];
    return row ? mapSuite(row) : null;
  }

  async deleteSuite(workspaceId: string, suiteId: string): Promise<boolean> {
    const suite = await this.getSuite(workspaceId, suiteId);
    if (!suite) return false;
    const used = (await this.pool.query<Row>("SELECT 1 FROM spectra.runs WHERE workspace_id = $1 AND suite_id = $2 LIMIT 1", [workspaceId, suiteId])).rows[0];
    if (used) throw conflict("SUITE_IN_USE", "Suite has runs and cannot be deleted");
    const result = await this.pool.query("DELETE FROM spectra.suites WHERE workspace_id = $1 AND id = $2", [workspaceId, suiteId]);
    return (result.rowCount ?? 0) > 0;
  }

  async listTargets(workspaceId: string): Promise<TargetRecord[]> {
    const result = await this.pool.query<Row>("SELECT * FROM spectra.targets WHERE workspace_id = $1 ORDER BY created_at ASC", [workspaceId]);
    return result.rows.map(mapTarget);
  }

  async getTarget(workspaceId: string, targetId: string): Promise<TargetRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.targets WHERE workspace_id = $1 AND id = $2", [workspaceId, targetId])).rows[0];
    return row ? mapTarget(row) : null;
  }

  async createTarget(input: CreateTargetInput): Promise<TargetRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.targets (id, workspace_id, name, kind, config, sample, created_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7) RETURNING *`,
        [randomUUID(), input.workspaceId, input.name, input.kind, JSON.stringify(input.config), input.sample ?? false, input.createdBy ?? null],
      )
    ).rows[0]!;
    return mapTarget(row);
  }

  async updateTarget(workspaceId: string, targetId: string, patch: { name?: string; kind?: TargetKind; config?: TargetConfig }): Promise<TargetRecord | null> {
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.targets SET
           name = COALESCE($3, name),
           kind = COALESCE($4, kind),
           config = COALESCE($5::jsonb, config),
           updated_at = now()
         WHERE workspace_id = $1 AND id = $2 RETURNING *`,
        [workspaceId, targetId, patch.name ?? null, patch.kind ?? null, patch.config ? JSON.stringify(patch.config) : null],
      )
    ).rows[0];
    return row ? mapTarget(row) : null;
  }

  async deleteTarget(workspaceId: string, targetId: string): Promise<boolean> {
    const target = await this.getTarget(workspaceId, targetId);
    if (!target) return false;
    const used = (await this.pool.query<Row>("SELECT 1 FROM spectra.runs WHERE workspace_id = $1 AND target_id = $2 LIMIT 1", [workspaceId, targetId])).rows[0];
    if (used) throw conflict("TARGET_IN_USE", "Target has runs and cannot be deleted");
    const result = await this.pool.query("DELETE FROM spectra.targets WHERE workspace_id = $1 AND id = $2", [workspaceId, targetId]);
    return (result.rowCount ?? 0) > 0;
  }

  async createRun(input: CreateRunInput): Promise<{ run: RunRecord; created: boolean }> {
    const concurrency = runConcurrency(input.concurrency);
    try {
      return await transaction(this.pool, async (client) => {
        if (input.idempotencyKey) {
          const existing = (
            await client.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND idempotency_key = $2", [input.workspaceId, input.idempotencyKey])
          ).rows[0];
          if (existing) return { run: mapRun(existing), created: false };
        }
        const workspaceRow = (await client.query<Row>("SELECT * FROM spectra.workspaces WHERE id = $1 FOR UPDATE", [input.workspaceId])).rows[0];
        if (!workspaceRow) throw notFound("Workspace");
        const suite = (
          await client.query<Row>("SELECT * FROM spectra.suites WHERE workspace_id = $1 AND id = $2", [input.workspaceId, input.suiteId])
        ).rows[0];
        if (!suite) throw notFound("Suite");
        const target = (
          await client.query<Row>("SELECT * FROM spectra.targets WHERE workspace_id = $1 AND id = $2", [input.workspaceId, input.targetId])
        ).rows[0];
        if (!target) throw notFound("Target");
        const mappedSuite = mapSuite(suite);
        const cases = mappedSuite.cases;
        if (cases.length > num(workspaceRow.max_cases_per_run)) {
          throw quotaExceeded(`Suite exceeds the ${num(workspaceRow.max_cases_per_run)}-case limit per run`);
        }
        const canonicalTasks = mappedSuite.tasks.length > 0 ? mappedSuite.tasks : casesToCanonicalTasks(cases);
        const executedTaskIds = input.executedTaskIds ?? canonicalTasks.map((task) => task.id);
        const executedSet = new Set(executedTaskIds);
        const executedTasks = canonicalTasks.filter((task) => executedSet.has(task.id));
        const requestedTaskIds = input.requestedTaskIds ?? canonicalTasks.map((task) => task.id);
        const skippedTasks = input.skippedTasks ?? [];
        const coverage = input.coverage ?? {
          selected: requestedTaskIds.length,
          executed: executedTasks.length,
          skipped: skippedTasks.length,
          complete: skippedTasks.length === 0 && executedTasks.length === requestedTaskIds.length,
          skippedTaskIds: skippedTasks.map((task) => task.taskId),
        };
        const aggregate = (
          await client.query<Row>(
            `SELECT
               COUNT(*) FILTER (WHERE status IN ('queued','running'))::int AS active_runs,
               COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS runs_today,
               COALESCE(SUM(reserved_cost_usd) FILTER (WHERE status IN ('queued','running')), 0) AS reserved_cost
             FROM spectra.runs WHERE workspace_id = $1`,
            [input.workspaceId],
          )
        ).rows[0]!;
        if (num(aggregate.active_runs) >= num(workspaceRow.max_concurrent_runs)) {
          throw quotaExceeded(`Workspace concurrency limit of ${num(workspaceRow.max_concurrent_runs)} active runs reached`);
        }
        if (num(aggregate.runs_today) >= num(workspaceRow.max_runs_per_day)) {
          throw quotaExceeded("Workspace daily run limit reached");
        }
        // No fixed trial estimate is reserved for external/BYOK targets. The
        // workspace `max_cost_usd` limit is the public per-run cost ceiling,
        // not a lifetime workspace cap. Non-free targets are rejected when
        // that ceiling is zero; managed operations admit their marked-up
        // ceiling atomically against the run's committed/reserved budget.
        const reservedCostUsd = 0;
        const maxCostMicroUsd = BigInt(Math.round(num(workspaceRow.max_cost_usd) * 1_000_000));
        if (maxCostMicroUsd <= 0n && target.kind !== "fixture") {
          throw quotaExceeded(`Run cost limit of $${num(workspaceRow.max_cost_usd)} would be exceeded`);
        }
        const runId = randomUUID();
        const activeBaseline = (
          await client.query<Row>(
            "SELECT run_id FROM spectra.baselines WHERE workspace_id = $1 AND suite_id = $2 AND active LIMIT 1",
            [input.workspaceId, suite.id],
          )
        ).rows[0];
        const suiteSnapshot = {
          id: suite.id,
          name: suite.name,
          version: suite.version,
          ...(mappedSuite.description ? { description: mappedSuite.description } : {}),
          cases,
          requirements: mappedSuite.requirements,
          tasks: canonicalTasks,
        };
        const targetSnapshot = { id: target.id, name: target.name, kind: target.kind, config: target.config };
        const runRow = (
          await client.query<Row>(
            `INSERT INTO spectra.runs
              (id, workspace_id, suite_id, suite_version, suite_snapshot, target_id, target_snapshot, status,
               idempotency_key, concurrency, total_cases, reserved_cases, reserved_cost_usd, created_by, baseline_run_id, private_runner_id,
               requested_task_ids, executed_task_ids, skipped_tasks, coverage, admission, pinned_resources)
             VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7::jsonb, 'queued', $8, $9, $10, $10, $11, $12, $13, $14, $15::jsonb, $16::jsonb, $17::jsonb, $18::jsonb, $19::jsonb, $20::jsonb)
             RETURNING *`,
            [
              runId,
              input.workspaceId,
              suite.id,
              suite.version,
              JSON.stringify(suiteSnapshot),
              target.id,
              JSON.stringify(targetSnapshot),
              input.idempotencyKey,
              concurrency,
              executedTasks.length,
              reservedCostUsd,
              input.createdBy,
              activeBaseline?.run_id ?? null,
              input.privateRunnerId ?? null,
              JSON.stringify(requestedTaskIds),
              JSON.stringify(executedTaskIds),
              JSON.stringify(skippedTasks),
              JSON.stringify(coverage),
              input.admission ? JSON.stringify(input.admission) : null,
              input.pinnedResources ? JSON.stringify(input.pinnedResources) : null,
            ],
          )
        ).rows[0]!;
        for (const [index, task] of executedTasks.entries()) {
          const fields = canonicalTaskTrialFields(task);
          await client.query(
            `INSERT INTO spectra.trials
              (id, workspace_id, run_id, case_id, case_title, position, input, expected, grader)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
            [
              randomUUID(),
              input.workspaceId,
              runId,
              fields.caseId,
              fields.title,
              index,
              JSON.stringify(fields.input),
              JSON.stringify(fields.expected),
              JSON.stringify(fields.grader),
            ],
          );
        }
        await this.appendEventTx(client, runId, "run.queued", { totalCases: executedTasks.length });
        return { run: mapRun(runRow), created: true };
      });
    } catch (error) {
      if ((error as { code?: string }).code === "23505" && input.idempotencyKey) {
        const existing = await this.pool.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND idempotency_key = $2", [
          input.workspaceId,
          input.idempotencyKey,
        ]);
        if (existing.rows[0]) return { run: mapRun(existing.rows[0]), created: false };
      }
      throw error;
    }
  }

  async getRunByIdempotencyKey(workspaceId: string, idempotencyKey: string): Promise<RunRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND idempotency_key = $2", [
        workspaceId,
        idempotencyKey,
      ])
    ).rows[0];
    return row ? mapRun(row) : null;
  }

  async getRun(workspaceId: string, runId: string): Promise<RunRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND id = $2", [workspaceId, runId])).rows[0];
    return row ? mapRun(row) : null;
  }

  async getRunById(runId: string): Promise<RunRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.runs WHERE id = $1", [runId])).rows[0];
    return row ? mapRun(row) : null;
  }

  async listRuns(workspaceId: string, limit: number): Promise<RunRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.runs WHERE workspace_id = $1 ORDER BY created_at DESC LIMIT $2",
      [workspaceId, limit],
    );
    return result.rows.map(mapRun);
  }

  async getTrials(runId: string): Promise<TrialRecord[]> {
    const result = await this.pool.query<Row>("SELECT * FROM spectra.trials WHERE run_id = $1 ORDER BY position ASC", [runId]);
    return result.rows.map(mapTrial);
  }

  private async claimTrialFromLockedRun(
    client: PoolClient,
    run: Row,
    workerId: string,
    leaseMs: number,
    runEventPayload: Record<string, unknown>,
    trialEventExtra: Record<string, unknown>,
  ): Promise<TrialRecord | null> {
    // The run row is already locked FOR UPDATE in this transaction, so the
    // running count and trial claim are serialized per job across workers.
    const running = (
      await client.query<Row>(
        "SELECT COUNT(*)::int AS count FROM spectra.trials WHERE run_id = $1 AND status = 'running'",
        [run.id],
      )
    ).rows[0]!;
    if (num(running.count) >= num(run.concurrency ?? 1)) return null;
    const trialRow = (
      await client.query<Row>(
        `SELECT t.* FROM spectra.trials t
         WHERE t.run_id = $1 AND t.status = 'queued'
         ORDER BY t.position ASC, t.created_at ASC
         FOR UPDATE OF t SKIP LOCKED
         LIMIT 1`,
        [run.id],
      )
    ).rows[0];
    if (!trialRow) return null;
    const claimed = (
      await client.query<Row>(
        `UPDATE spectra.trials SET
           status = 'running',
           attempt = attempt + 1,
           worker_id = $2,
           lease_expires_at = now() + ($3 * interval '1 millisecond'),
           started_at = COALESCE(started_at, now()),
           updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [trialRow.id, workerId, leaseMs],
      )
    ).rows[0]!;
    if (run.status === "queued") {
      await client.query(
        "UPDATE spectra.runs SET status = 'running', started_at = COALESCE(started_at, now()) WHERE id = $1",
        [run.id],
      );
      await this.appendEventTx(client, run.id, "run.running", runEventPayload);
    }
    await this.appendEventTx(client, run.id, "trial.claimed", {
      trialId: claimed.id,
      caseId: claimed.case_id,
      workerId,
      ...trialEventExtra,
      attempt: claimed.attempt,
    });
    return mapTrial(claimed);
  }

  async claimNextTrial(workerId: string, leaseMs: number): Promise<TrialRecord | null> {
    return transaction(this.pool, async (client) => {
      const skipped: string[] = [];
      while (true) {
        const run = (
          await client.query<Row>(
            `SELECT r.* FROM spectra.runs r
             WHERE r.status IN ('queued', 'running')
               AND r.private_runner_id IS NULL
               AND NOT (r.id = ANY($1::uuid[]))
               AND EXISTS (SELECT 1 FROM spectra.trials t WHERE t.run_id = r.id AND t.status = 'queued')
             ORDER BY r.created_at ASC, r.id ASC
             FOR UPDATE OF r
             LIMIT 1`,
            [skipped],
          )
        ).rows[0];
        if (!run) return null;
        const claimed = await this.claimTrialFromLockedRun(client, run, workerId, leaseMs, {}, {});
        if (claimed) return claimed;
        skipped.push(String(run.id));
      }
    });
  }

  async claimRunnerTrial(workspaceId: string, runnerId: string, workerId: string, leaseMs: number): Promise<TrialRecord | null> {
    return transaction(this.pool, async (client) => {
      const skipped: string[] = [];
      while (true) {
        const run = (
          await client.query<Row>(
            `SELECT r.* FROM spectra.runs r
             WHERE r.status IN ('queued', 'running')
               AND r.workspace_id = $1 AND r.private_runner_id = $2
               AND NOT (r.id = ANY($3::uuid[]))
               AND EXISTS (SELECT 1 FROM spectra.trials t WHERE t.run_id = r.id AND t.status = 'queued')
             ORDER BY r.created_at ASC, r.id ASC
             FOR UPDATE OF r
             LIMIT 1`,
            [workspaceId, runnerId, skipped],
          )
        ).rows[0];
        if (!run) return null;
        const claimed = await this.claimTrialFromLockedRun(
          client,
          run,
          workerId,
          leaseMs,
          { executionMode: "private", runnerId },
          { runnerId },
        );
        if (claimed) return claimed;
        skipped.push(String(run.id));
      }
    });
  }

  async assignRunRunner(workspaceId: string, runId: string, runnerId: string | null): Promise<RunRecord | null> {
    const updated = (
      await this.pool.query<Row>(
        `UPDATE spectra.runs SET private_runner_id = $3,
           error = error
         WHERE workspace_id = $1 AND id = $2 RETURNING *`,
        [workspaceId, runId, runnerId],
      )
    ).rows[0];
    if (!updated) return null;
    await this.appendEvent(runId, runnerId ? "run.runner_assigned" : "run.runner_cleared", { runnerId });
    return mapRun(updated);
  }

  async markDispatchAttempted(trialId: string, workerId: string): Promise<void> {
    const result = await this.pool.query(
      `UPDATE spectra.trials SET dispatch_attempted_at = now(), updated_at = now()
       WHERE id = $1 AND worker_id = $2 AND status = 'running'`,
      [trialId, workerId],
    );
    if ((result.rowCount ?? 0) === 0) throw conflict("LEASE_LOST", "Trial lease is no longer held");
  }

  async heartbeatTrial(trialId: string, workerId: string, leaseMs: number): Promise<void> {
    await this.pool.query(
      `UPDATE spectra.trials SET lease_expires_at = now() + ($3 * interval '1 millisecond')
       WHERE id = $1 AND worker_id = $2 AND status = 'running'`,
      [trialId, workerId, leaseMs],
    );
  }

  private async recomputeRunTx(client: PoolClient, runId: string): Promise<RunRecord> {
    const runRow = (await client.query<Row>("SELECT * FROM spectra.runs WHERE id = $1 FOR UPDATE", [runId])).rows[0];
    if (!runRow) throw notFound("Run");
    if (runRow.status === "cancelled") return mapRun(runRow);
    const trialRows = (await client.query<Row>("SELECT * FROM spectra.trials WHERE run_id = $1 ORDER BY position", [runId])).rows;
    const trials = trialRows.map(mapTrial);
    const completed = trials.filter((trial) => ["passed", "failed", "error"].includes(trial.status));
    const terminal = trials.filter((trial) => TERMINAL.has(trial.status));
    const passed = completed.filter((trial) => trial.status === "passed").length;
    const passRate = completed.length ? Number((passed / completed.length).toFixed(4)) : null;
    const cost = Number(trials.reduce((sum, trial) => sum + (trial.costUsd ?? 0), 0).toFixed(6));
    let status = runRow.status;
    let completedAt = runRow.completed_at;
    let error = runRow.error;
    let completedEvent = false;
    if (completed.length === trials.length && trials.length > 0 && terminal.length === trials.length) {
      const allErrors = completed.every((trial) => trial.status === "error");
      status = allErrors ? "failed" : "completed";
      completedAt = new Date();
      error = allErrors ? "All trials failed with execution errors" : null;
      completedEvent = true;
    }
    const updated = (
      await client.query<Row>(
        `UPDATE spectra.runs SET
           status = $2, completed_cases = $3, passed_cases = $4, pass_rate = $5, cost_usd = $6,
           reserved_cases = $7,
           reserved_cost_usd = CASE WHEN $2 IN ('completed', 'failed') THEN 0 ELSE reserved_cost_usd END,
           completed_at = COALESCE($8, completed_at), error = $9
         WHERE id = $1 RETURNING *`,
        [runId, status, completed.length, passed, passRate, cost, Math.max(0, trials.length - completed.length), completedAt, error],
      )
    ).rows[0]!;
    const run = mapRun(updated);
    if (completedEvent) {
      await this.appendEventTx(client, runId, "run.completed", {
        status: run.status,
        passedCases: run.passedCases,
        completedCases: run.completedCases,
        passRate: run.passRate,
      });
    }
    return run;
  }

  async setRunExecutionRecheck(workspaceId: string, runId: string, recheck: ExecutionRecheck): Promise<RunRecord | null> {
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.runs SET execution_recheck = $3::jsonb WHERE workspace_id = $1 AND id = $2 RETURNING *`,
        [workspaceId, runId, JSON.stringify(recheck)],
      )
    ).rows[0];
    if (!row) return null;
    await this.appendEvent(runId, "run.execution_recheck", {
      status: recheck.status,
      reasons: recheck.reasons,
      checkedAt: recheck.checkedAt,
    });
    return mapRun(row);
  }

  async completeTrial(input: CompleteTrialInput): Promise<{ trial: TrialRecord; run: RunRecord }> {
    return transaction(this.pool, async (client) => {
      const locator = (await client.query<Row>("SELECT run_id FROM spectra.trials WHERE id = $1", [input.trialId])).rows[0];
      if (!locator) throw notFound("Trial");
      // Lock the run before its trial so completion, cancellation and lease
      // expiry share one lock order and cannot deadlock each other.
      const runRow = (await client.query<Row>("SELECT * FROM spectra.runs WHERE id = $1 FOR UPDATE", [locator.run_id])).rows[0];
      if (!runRow) throw notFound("Run");
      const trialRow = (await client.query<Row>("SELECT * FROM spectra.trials WHERE id = $1 FOR UPDATE", [input.trialId])).rows[0];
      if (!trialRow) throw notFound("Trial");
      if (TERMINAL.has(trialRow.status)) {
        return { trial: mapTrial(trialRow), run: mapRun(runRow) };
      }
      if (trialRow.status !== "running" || trialRow.worker_id !== input.workerId) {
        throw conflict("LEASE_LOST", "Trial lease is no longer held");
      }
      if (runRow.status === "cancelled") {
        const cancelled = (
          await client.query<Row>(
            "UPDATE spectra.trials SET status = 'cancelled', completed_at = now(), updated_at = now(), lease_expires_at = NULL WHERE id = $1 RETURNING *",
            [input.trialId],
          )
        ).rows[0]!;
        return { trial: mapTrial(cancelled), run: mapRun(runRow) };
      }
      const updatedTrial = (
        await client.query<Row>(
          `UPDATE spectra.trials SET
             status = $2, actual = $3, grades = $4::jsonb, passed = $5, latency_ms = $6, cost_usd = $7,
             error = $8, completed_at = $9, updated_at = $9, lease_expires_at = NULL,
             engine = COALESCE($10::jsonb, engine),
             error_kind = COALESCE($11, error_kind),
             setup_error = COALESCE($12::jsonb, setup_error),
             billing = COALESCE($13::jsonb, billing)
           WHERE id = $1 RETURNING *`,
          [
            input.trialId,
            input.status,
            input.actual,
            JSON.stringify(input.grades),
            input.passed,
            input.latencyMs,
            input.costUsd,
            input.error,
            input.completedAt,
            input.canonical ? JSON.stringify(input.canonical) : null,
            input.errorKind ?? null,
            input.setupError ? JSON.stringify(input.setupError) : null,
            input.billing !== undefined ? JSON.stringify(input.billing) : null,
          ],
        )
      ).rows[0]!;
      await client.query(
        `INSERT INTO spectra.usage_events (workspace_id, run_id, trial_id, kind, quantity, unit, cost_usd)
         VALUES ($1, $2, $3, 'trial', 1, 'trial', $4)
         ON CONFLICT (run_id, trial_id, kind) WHERE trial_id IS NOT NULL DO NOTHING`,
        [trialRow.workspace_id, trialRow.run_id, trialRow.id, input.costUsd],
      );
      await this.appendEventTx(client, trialRow.run_id, "trial.completed", {
        trialId: trialRow.id,
        caseId: trialRow.case_id,
        status: input.status,
        passed: input.passed,
      });
      const run = await this.recomputeRunTx(client, trialRow.run_id);
      return { trial: mapTrial(updatedTrial), run };
    });
  }

  private async lockBillingOperationTx(client: PoolClient, reference: string): Promise<Row | null> {
    const locator = (
      await client.query<Row>("SELECT run_id FROM spectra.billing_operations WHERE reference = $1", [reference])
    ).rows[0];
    if (!locator) return null;
    await client.query("SELECT id FROM spectra.runs WHERE id = $1 FOR UPDATE", [locator.run_id]);
    const row = (
      await client.query<Row>("SELECT * FROM spectra.billing_operations WHERE reference = $1 FOR UPDATE", [reference])
    ).rows[0];
    return row ?? null;
  }

  async admitBillingOperation(input: AdmitBillingOperationInput): Promise<AdmitBillingOperationResult> {
    return transaction(this.pool, async (client) => {
      const workspaceRow = (
        await client.query<Row>("SELECT * FROM spectra.workspaces WHERE id = $1 FOR UPDATE", [input.workspaceId])
      ).rows[0];
      if (!workspaceRow) throw notFound("Workspace");
      const runRow = (
        await client.query<Row>("SELECT * FROM spectra.runs WHERE id = $1 AND workspace_id = $2 FOR UPDATE", [input.runId, input.workspaceId])
      ).rows[0];
      if (!runRow) throw notFound("Run");
      const existing = (
        await client.query<Row>("SELECT * FROM spectra.billing_operations WHERE reference = $1 FOR UPDATE", [input.reference])
      ).rows[0];
      if (existing) {
        if (
          existing.workspace_id !== input.workspaceId ||
          existing.run_id !== input.runId ||
          existing.tenant_id !== input.tenantId ||
          String(existing.reserved_micro_usd) !== input.reservedMicroUsd ||
          existing.operation_kind !== input.operationKind
        ) {
          return { admitted: false, replayed: false, operation: mapBillingOperation(existing), rejectionReason: "reference_conflict" };
        }
        return { admitted: true, replayed: true, operation: mapBillingOperation(existing) };
      }
      const trialRow = (
        await client.query<Row>("SELECT id FROM spectra.trials WHERE id = $1 AND run_id = $2", [input.trialId, input.runId])
      ).rows[0];
      if (!trialRow) throw notFound("Trial");
      if (runRow.status === "cancelled") {
        return { admitted: false, replayed: false, operation: null, rejectionReason: "cancelled" };
      }
      const reserved = BigInt(input.reservedMicroUsd);
      if (reserved <= 0n) throw badRequest("Billing operation reservation must be positive");
      const maxCostMicroUsd = BigInt(Math.round(num(workspaceRow.max_cost_usd) * 1_000_000));
      const runUsed = await this.billingBudgetUsedForRunTx(client, input.runId);
      const runRemaining = maxCostMicroUsd > runUsed ? maxCostMicroUsd - runUsed : 0n;
      if (reserved > runRemaining) {
        return {
          admitted: false,
          replayed: false,
          operation: null,
          rejectionReason: "run_cost_limit_exceeded",
          remainingRunMicroUsd: runRemaining.toString(),
        };
      }
      const inserted = (
        await client.query<Row>(
          `INSERT INTO spectra.billing_operations(
             reference, workspace_id, run_id, trial_id, operation_kind, tenant_id,
             funding_source, charge_owner, credential_source, meter_key,
             reserved_micro_usd, markup_bps, status, upstream_charge_reference, metadata, next_attempt_at
           ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'reserving',$13,$14::jsonb, now() + interval '15 seconds')
           RETURNING *`,
          [
            input.reference,
            input.workspaceId,
            input.runId,
            input.trialId,
            input.operationKind,
            input.tenantId,
            input.fundingSource,
            input.chargeOwner,
            input.credentialSource,
            input.meterKey ?? "spectra_ai_cost",
            reserved.toString(),
            input.markupBps,
            input.upstreamChargeReference ?? null,
            JSON.stringify(input.metadata ?? {}),
          ],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, input.runId);
      return { admitted: true, replayed: false, operation: mapBillingOperation(inserted) };
    });
  }

  async getBillingOperation(reference: string): Promise<BillingOperationRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.billing_operations WHERE reference = $1", [reference])
    ).rows[0];
    return row ? mapBillingOperation(row) : null;
  }

  async listBillingOperationsForRun(runId: string): Promise<BillingOperationRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.billing_operations WHERE run_id = $1 ORDER BY created_at ASC",
      [runId],
    );
    return result.rows.map(mapBillingOperation);
  }

  async listBillingOperationsForTrial(trialId: string): Promise<BillingOperationRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.billing_operations WHERE trial_id = $1 ORDER BY created_at ASC",
      [trialId],
    );
    return result.rows.map(mapBillingOperation);
  }

  async markBillingOperationReserved(reference: string, input: { reservationId: string; reservedMicroUsd?: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET reservation_id = $2,
                  reserved_micro_usd = COALESCE($3::bigint, reserved_micro_usd),
                  status = 'reserved', updated_at = now(),
                  next_attempt_at = now() + interval '15 seconds'
            WHERE reference = $1 AND status IN ('reserving', 'reserved')
            RETURNING *`,
          [reference, input.reservationId, input.reservedMicroUsd ?? null],
        )
      ).rows[0];
      const finalRow = updated ?? (await client.query<Row>("SELECT * FROM spectra.billing_operations WHERE reference = $1", [reference])).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(finalRow);
    });
  }

  async markBillingOperationReserveFailed(reference: string, input: { definitive: boolean; reason?: string; error?: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          input.definitive
            ? `UPDATE spectra.billing_operations
                  SET status = 'released', release_reason = $2, released_at = now(),
                      attempts = attempts + 1, last_error = COALESCE($3, last_error), updated_at = now()
                WHERE reference = $1 RETURNING *`
            : `UPDATE spectra.billing_operations
                  SET attempts = attempts + 1, last_error = COALESCE($2, last_error),
                      next_attempt_at = now(), updated_at = now()
                WHERE reference = $1 RETURNING *`,
          input.definitive
            ? [reference, input.reason ?? "reservation_rejected", input.error ?? null]
            : [reference, input.error ?? null],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async startBillingOperationExecution(reference: string): Promise<{ started: boolean; reason?: "cancelled" | "not_running" | "already_started" | "not_found"; operation: BillingOperationRecord | null }> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) return { started: false, reason: "not_found", operation: null };
      if (["in_flight", "settlement_pending", "release_pending", "settled", "released", "reconciliation_required"].includes(row.status)) {
        return { started: false, reason: "already_started", operation: mapBillingOperation(row) };
      }
      const runRow = (
        await client.query<Row>("SELECT status FROM spectra.runs WHERE id = $1", [row.run_id])
      ).rows[0];
      if (!runRow || runRow.status === "cancelled") {
        return { started: false, reason: "cancelled", operation: mapBillingOperation(row) };
      }
      const trialRow = row.trial_id
        ? (await client.query<Row>("SELECT status FROM spectra.trials WHERE id = $1", [row.trial_id])).rows[0]
        : undefined;
      if (!trialRow || trialRow.status !== "running") {
        return { started: false, reason: "not_running", operation: mapBillingOperation(row) };
      }
      const updated = (
        await client.query<Row>(
          "UPDATE spectra.billing_operations SET status = 'in_flight', updated_at = now() WHERE reference = $1 RETURNING *",
          [reference],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return { started: true, operation: mapBillingOperation(updated) };
    });
  }

  async markBillingOperationSettlementPending(reference: string, input: { billedMicroUsd: string; actualBaseMicroUsd?: string | null; pricingBasis?: string; metadata?: Record<string, unknown> }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const extra = {
        ...(input.pricingBasis ? { pricingBasis: input.pricingBasis } : {}),
        ...(input.metadata ?? {}),
      };
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET status = 'settlement_pending', billed_micro_usd = $2::bigint,
                  actual_base_micro_usd = COALESCE($3::bigint, actual_base_micro_usd),
                  metadata = metadata || $4::jsonb, updated_at = now(), next_attempt_at = now()
            WHERE reference = $1 AND status = 'in_flight' RETURNING *`,
          [reference, input.billedMicroUsd, input.actualBaseMicroUsd ?? null, JSON.stringify(extra)],
        )
      ).rows[0];
      const finalRow = updated ?? (await client.query<Row>("SELECT * FROM spectra.billing_operations WHERE reference = $1", [reference])).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(finalRow);
    });
  }

  async markBillingOperationReleasePending(reference: string, input: { reason: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET status = 'release_pending', release_reason = $2, updated_at = now(), next_attempt_at = now()
            WHERE reference = $1 RETURNING *`,
          [reference, input.reason],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async markBillingOperationSettled(reference: string, input: { receipt: Record<string, unknown>; billedMicroUsd?: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET status = 'settled', receipt = $2::jsonb,
                  billed_micro_usd = COALESCE($3::bigint, billed_micro_usd),
                  settled_at = now(), updated_at = now(), last_error = NULL
            WHERE reference = $1 RETURNING *`,
          [reference, JSON.stringify(input.receipt), input.billedMicroUsd ?? null],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async markBillingOperationReleased(reference: string, input?: { reason?: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET status = 'released', release_reason = COALESCE($2, release_reason),
                  released_at = now(), updated_at = now(), last_error = NULL
            WHERE reference = $1 RETURNING *`,
          [reference, input?.reason ?? null],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async markBillingOperationReconciliationRequired(reference: string, input: {
    error: string;
    actualBaseMicroUsd?: string | null;
    pricingBasis?: string;
    metadata?: Record<string, unknown>;
  }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const extra = {
        ...(input.pricingBasis ? { pricingBasis: input.pricingBasis } : {}),
        ...(input.metadata ?? {}),
      };
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET status = 'reconciliation_required', last_error = $2,
                  actual_base_micro_usd = COALESCE($3::bigint, actual_base_micro_usd),
                  metadata = metadata || $4::jsonb, updated_at = now()
            WHERE reference = $1 RETURNING *`,
          [reference, input.error.slice(0, 500), input.actualBaseMicroUsd ?? null, JSON.stringify(extra)],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async markBillingOperationAttemptFailed(reference: string, input: { error: string; nextAttemptAt?: string }): Promise<BillingOperationRecord> {
    return transaction(this.pool, async (client) => {
      const row = await this.lockBillingOperationTx(client, reference);
      if (!row) throw notFound("Billing operation");
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.billing_operations
              SET attempts = attempts + 1, last_error = $2,
                  next_attempt_at = COALESCE($3::timestamptz, now()), updated_at = now()
            WHERE reference = $1 RETURNING *`,
          [reference, input.error.slice(0, 500), input.nextAttemptAt ?? null],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, row.run_id);
      return mapBillingOperation(updated);
    });
  }

  async claimRecoverableBillingOperations(input: { now: Date; limit: number; leaseMs: number }): Promise<BillingOperationRecord[]> {
    return transaction(this.pool, async (client) => {
      const claimed = await client.query<Row>(
        `WITH candidates AS (
           SELECT reference FROM spectra.billing_operations
            WHERE status IN ('reserving','reserved','settlement_pending','release_pending')
              AND next_attempt_at <= $1
            ORDER BY created_at ASC
            FOR UPDATE SKIP LOCKED
            LIMIT $2
         )
         UPDATE spectra.billing_operations operation
            SET next_attempt_at = $3, updated_at = $1
           FROM candidates
          WHERE operation.reference = candidates.reference
         RETURNING operation.*`,
        [input.now, input.limit, new Date(input.now.getTime() + input.leaseMs)],
      );
      return claimed.rows.map(mapBillingOperation);
    });
  }

  async markStaleBillingOperationsReconciliation(input: { now: Date; staleBefore: Date; limit: number }): Promise<number> {
    return transaction(this.pool, async (client) => {
      const candidates = await client.query<Row>(
        `SELECT reference FROM spectra.billing_operations
          WHERE status = 'in_flight' AND updated_at <= $1
          ORDER BY created_at ASC LIMIT $2`,
        [input.staleBefore, input.limit],
      );
      let count = 0;
      for (const candidate of candidates.rows) {
        const row = await this.lockBillingOperationTx(client, String(candidate.reference));
        if (!row || row.status !== "in_flight" || new Date(row.updated_at).getTime() > input.staleBefore.getTime()) continue;
        await client.query(
          `UPDATE spectra.billing_operations
              SET status = 'reconciliation_required',
                  last_error = 'Stale in-flight managed operation requires reconciliation',
                  updated_at = $2
            WHERE reference = $1`,
          [candidate.reference, input.now],
        );
        await this.refreshRunBillingTx(client, row.run_id);
        count += 1;
      }
      return count;
    });
  }

  async expireLeases(now: Date, maxAttempts: number): Promise<number> {
    return transaction(this.pool, async (client) => {
      const lockedRuns = (
        await client.query<Row>(
          `SELECT r.id, r.status FROM spectra.runs r
           WHERE r.status <> 'cancelled'
             AND EXISTS (
               SELECT 1 FROM spectra.trials t
               WHERE t.run_id = r.id AND t.status = 'running'
                 AND t.lease_expires_at IS NOT NULL AND t.lease_expires_at <= $1
             )
           ORDER BY r.id ASC
           FOR UPDATE OF r SKIP LOCKED`,
          [now],
        )
      ).rows;
      if (lockedRuns.length === 0) return 0;
      const runStatus = new Map(lockedRuns.map((run) => [String(run.id), String(run.status)]));
      const expired = (
        await client.query<Row>(
          `SELECT t.* FROM spectra.trials t
           WHERE t.run_id = ANY($1::uuid[]) AND t.status = 'running'
             AND t.lease_expires_at IS NOT NULL AND t.lease_expires_at <= $2
           ORDER BY t.run_id ASC, t.created_at ASC
           FOR UPDATE OF t`,
          [lockedRuns.map((run) => run.id), now],
        )
      ).rows;
      let changed = 0;
      const affectedRuns = new Set<string>();
      for (const row of expired) {
        if (runStatus.get(String(row.run_id)) === "cancelled") continue;
        const timestamp = now.toISOString();
        changed += 1;
        if (!row.dispatch_attempted_at && row.attempt < maxAttempts) {
          await client.query(
            `UPDATE spectra.trials SET status = 'queued', worker_id = NULL, lease_expires_at = NULL, updated_at = $2 WHERE id = $1`,
            [row.id, timestamp],
          );
          await this.appendEventTx(client, row.run_id, "trial.requeued", {
            trialId: row.id,
            attempt: row.attempt,
            reason: "lease_expired",
          });
        } else {
          const message = row.dispatch_attempted_at
            ? "Lease expired after dispatch; manual retry required"
            : "Trial lease expired";
          await client.query(
            `UPDATE spectra.trials SET status = 'error', passed = false, grades = '[]'::jsonb, error = $2,
               completed_at = $3, updated_at = $3, worker_id = NULL, lease_expires_at = NULL WHERE id = $1`,
            [row.id, message, timestamp],
          );
          await client.query(
            `INSERT INTO spectra.usage_events (workspace_id, run_id, trial_id, kind, quantity, unit, cost_usd)
             VALUES ($1, $2, $3, 'trial', 1, 'trial', 0)
             ON CONFLICT (run_id, trial_id, kind) WHERE trial_id IS NOT NULL DO NOTHING`,
            [row.workspace_id, row.run_id, row.id],
          );
          await this.appendEventTx(client, row.run_id, "trial.failed", { trialId: row.id, error: message });
          affectedRuns.add(row.run_id);
        }
      }
      for (const runId of affectedRuns) await this.recomputeRunTx(client, runId);
      return changed;
    });
  }

  async cancelRun(workspaceId: string, runId: string): Promise<RunRecord | null> {
    return transaction(this.pool, async (client) => {
      const runRow = (await client.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND id = $2 FOR UPDATE", [workspaceId, runId])).rows[0];
      if (!runRow) return null;
      if (["completed", "failed", "cancelled"].includes(runRow.status)) return mapRun(runRow);
      const timestamp = new Date();
      await client.query(
        `UPDATE spectra.trials SET status = 'cancelled', completed_at = $2, updated_at = $2, lease_expires_at = NULL
         WHERE run_id = $1 AND status IN ('queued', 'running')`,
        [runId, timestamp],
      );
      await client.query(
        `UPDATE spectra.billing_operations
            SET status = 'release_pending', release_reason = 'run_cancelled', updated_at = $2, next_attempt_at = $2
          WHERE run_id = $1 AND status IN ('reserving', 'reserved')`,
        [runId, timestamp],
      );
      const updated = (
        await client.query<Row>(
          `UPDATE spectra.runs SET status = 'cancelled', cancelled_at = $2, completed_at = $2,
             error = 'Run cancelled', reserved_cases = 0, reserved_cost_usd = 0
           WHERE id = $1 RETURNING *`,
          [runId, timestamp],
        )
      ).rows[0]!;
      await this.refreshRunBillingTx(client, runId);
      await this.appendEventTx(client, runId, "run.cancelled", {});
      const refreshed = (await client.query<Row>("SELECT * FROM spectra.runs WHERE id = $1", [runId])).rows[0] ?? updated;
      return mapRun(refreshed);
    });
  }

  async cancelRunsByCreator(workspaceId: string, accountId: string): Promise<number> {
    const rows = await this.pool.query<Row>(
      "SELECT id FROM spectra.runs WHERE workspace_id = $1 AND created_by = $2 AND status IN ('queued','running')",
      [workspaceId, accountId],
    );
    let cancelled = 0;
    for (const row of rows.rows) {
      const run = await this.cancelRun(workspaceId, row.id);
      if (run && run.status === "cancelled") {
        await this.pool.query(
          "UPDATE spectra.runs SET error = $3 WHERE workspace_id = $1 AND id = $2",
          [workspaceId, row.id, "Run cancelled because the creator's workspace access was revoked"],
        );
        cancelled += 1;
      }
    }
    return cancelled;
  }

  async deleteRun(workspaceId: string, runId: string): Promise<{ deleted: boolean; storageKeys: string[] }> {
    return transaction(this.pool, async (client) => {
      const run = (await client.query<Row>("SELECT id, status FROM spectra.runs WHERE workspace_id = $1 AND id = $2 FOR UPDATE", [workspaceId, runId])).rows[0];
      if (!run) return { deleted: false, storageKeys: [] };
      if (run.status === "queued" || run.status === "running") {
        throw conflict("RUN_ACTIVE", "Active runs cannot be deleted; cancel the run first");
      }
      const baseline = (await client.query<Row>("SELECT 1 FROM spectra.baselines WHERE workspace_id = $1 AND run_id = $2 LIMIT 1", [workspaceId, runId])).rows[0];
      if (baseline) throw conflict("RUN_BASELINE_REFERENCE", "Runs referenced by baseline history cannot be deleted");
      const artifacts = await client.query<Row>("DELETE FROM spectra.artifacts WHERE workspace_id = $1 AND run_id = $2 RETURNING storage_key", [workspaceId, runId]);
      await client.query("UPDATE spectra.runs SET baseline_run_id = NULL WHERE workspace_id = $1 AND baseline_run_id = $2", [workspaceId, runId]);
      await client.query("DELETE FROM spectra.runs WHERE workspace_id = $1 AND id = $2", [workspaceId, runId]);
      return { deleted: true, storageKeys: artifacts.rows.map((row) => String(row.storage_key)) };
    });
  }

  async setRunBaselineRef(runId: string, baselineRunId: string): Promise<void> {
    await this.pool.query("UPDATE spectra.runs SET baseline_run_id = $2 WHERE id = $1", [runId, baselineRunId]);
  }

  async promoteBaseline(input: PromoteBaselineInput): Promise<BaselineRecord> {
    return transaction(this.pool, async (client) => {
      const run = (await client.query<Row>("SELECT * FROM spectra.runs WHERE workspace_id = $1 AND id = $2 FOR UPDATE", [input.workspaceId, input.runId])).rows[0];
      if (!run) throw notFound("Run");
      if (run.status !== "completed") throw conflict("RUN_INCOMPLETE", "Only a completed run can be promoted to baseline");
      if (run.suite_id !== input.suiteId) throw badRequest("Run does not belong to this suite");
      if (input.expectedActiveBaselineId !== undefined) {
        const current = (
          await client.query<Row>(
            "SELECT id FROM spectra.baselines WHERE workspace_id = $1 AND suite_id = $2 AND active FOR UPDATE",
            [input.workspaceId, input.suiteId],
          )
        ).rows[0];
        if ((current?.id ?? null) !== input.expectedActiveBaselineId) {
          throw conflict(
            "BASELINE_CONFLICT",
            `Active baseline changed while saving (current: ${current?.id ?? "none"}). Reload baselines before retrying.`,
          );
        }
      }
      await client.query(
        "UPDATE spectra.baselines SET active = false WHERE workspace_id = $1 AND suite_id = $2 AND active",
        [input.workspaceId, input.suiteId],
      );
      const row = (
        await client.query<Row>(
          `INSERT INTO spectra.baselines (id, workspace_id, suite_id, run_id, label, active, created_by)
           VALUES ($1, $2, $3, $4, $5, true, $6) RETURNING *`,
          [randomUUID(), input.workspaceId, input.suiteId, input.runId, input.label, input.createdBy],
        )
      ).rows[0]!;
      return mapBaseline(row);
    });
  }

  async rollbackBaseline(workspaceId: string, suiteId: string, baselineId: string): Promise<BaselineRecord | null> {
    return transaction(this.pool, async (client) => {
      const target = (
        await client.query<Row>(
          "SELECT * FROM spectra.baselines WHERE workspace_id = $1 AND suite_id = $2 AND id = $3 FOR UPDATE",
          [workspaceId, suiteId, baselineId],
        )
      ).rows[0];
      if (!target) return null;
      await client.query("UPDATE spectra.baselines SET active = false WHERE workspace_id = $1 AND suite_id = $2 AND active", [workspaceId, suiteId]);
      const updated = (
        await client.query<Row>("UPDATE spectra.baselines SET active = true WHERE id = $1 RETURNING *", [baselineId])
      ).rows[0]!;
      return mapBaseline(updated);
    });
  }

  async getActiveBaseline(workspaceId: string, suiteId: string): Promise<BaselineRecord | null> {
    const row = (
      await this.pool.query<Row>(
        "SELECT * FROM spectra.baselines WHERE workspace_id = $1 AND suite_id = $2 AND active LIMIT 1",
        [workspaceId, suiteId],
      )
    ).rows[0];
    return row ? mapBaseline(row) : null;
  }

  async getBaseline(workspaceId: string, baselineId: string): Promise<BaselineRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.baselines WHERE workspace_id = $1 AND id = $2", [workspaceId, baselineId])
    ).rows[0];
    return row ? mapBaseline(row) : null;
  }

  async listBaselines(workspaceId: string, suiteId: string): Promise<BaselineRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.baselines WHERE workspace_id = $1 AND suite_id = $2 ORDER BY created_at DESC",
      [workspaceId, suiteId],
    );
    return result.rows.map(mapBaseline);
  }

  async getUsage(workspaceId: string): Promise<UsageSummary> {
    const workspace = (await this.pool.query<Row>("SELECT * FROM spectra.workspaces WHERE id = $1", [workspaceId])).rows[0];
    if (!workspace) throw notFound("Workspace");
    const runs = (
      await this.pool.query<Row>(
        `SELECT
           COUNT(*)::int AS run_count,
           COUNT(*) FILTER (WHERE status IN ('queued','running'))::int AS active_runs,
           COUNT(*) FILTER (WHERE created_at >= date_trunc('day', now()))::int AS runs_today,
           COALESCE(SUM(reserved_cost_usd) FILTER (WHERE status IN ('queued','running')), 0) AS reserved_cost
         FROM spectra.runs WHERE workspace_id = $1`,
        [workspaceId],
      )
    ).rows[0]!;
    const usage = (
      await this.pool.query<Row>(
        `SELECT COALESCE(SUM(quantity), 0) AS trial_count, COALESCE(SUM(cost_usd), 0) AS cost
         FROM spectra.usage_events WHERE workspace_id = $1 AND kind = 'trial'`,
        [workspaceId],
      )
    ).rows[0]!;
    const billing = (
      await this.pool.query<Row>(
        `SELECT COALESCE(SUM(billed_micro_usd), 0)::text AS billed,
                COALESCE(SUM(reserved_billed_micro_usd), 0)::text AS reserved
         FROM spectra.runs WHERE workspace_id = $1`,
        [workspaceId],
      )
    ).rows[0]!;
    return {
      workspaceId,
      runCount: num(runs.run_count),
      trialCount: num(usage.trial_count),
      costUsd: Number(num(usage.cost).toFixed(6)),
      reservedCostUsd: Number(num(runs.reserved_cost).toFixed(6)),
      billedMicroUsd: String(billing.billed ?? "0"),
      reservedBilledMicroUsd: String(billing.reserved ?? "0"),
      runsToday: num(runs.runs_today),
      activeRuns: num(runs.active_runs),
      limits: {
        maxCasesPerRun: num(workspace.max_cases_per_run),
        maxConcurrentRuns: num(workspace.max_concurrent_runs),
        maxCostUsd: num(workspace.max_cost_usd),
        maxRunsPerDay: num(workspace.max_runs_per_day),
      },
    };
  }

  async recordAudit(input: AuditInput): Promise<void> {
    await this.pool.query(
      `INSERT INTO spectra.audit_events (workspace_id, account_id, action, target_type, target_id, metadata)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [input.workspaceId, input.accountId, input.action, input.targetType, input.targetId ?? null, JSON.stringify(input.metadata ?? {})],
    );
  }

  async listAudit(workspaceId: string, limit: number): Promise<AuditRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.audit_events WHERE workspace_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
      [workspaceId, limit],
    );
    return result.rows.map(mapAudit);
  }

  async createArtifact(input: CreateArtifactInput): Promise<ArtifactRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.artifacts (id, workspace_id, run_id, name, content_type, sha256, storage_key, size_bytes)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [randomUUID(), input.workspaceId, input.runId, input.name, input.contentType, input.sha256, input.storageKey, input.sizeBytes],
      )
    ).rows[0]!;
    return mapArtifact(row);
  }

  async getArtifact(workspaceId: string, artifactId: string): Promise<ArtifactRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.artifacts WHERE workspace_id = $1 AND id = $2", [workspaceId, artifactId])
    ).rows[0];
    return row ? mapArtifact(row) : null;
  }

  async listArtifacts(workspaceId: string, runId?: string | null): Promise<ArtifactRecord[]> {
    const result = runId
      ? await this.pool.query<Row>("SELECT * FROM spectra.artifacts WHERE workspace_id = $1 AND run_id = $2 ORDER BY created_at DESC", [workspaceId, runId])
      : await this.pool.query<Row>("SELECT * FROM spectra.artifacts WHERE workspace_id = $1 ORDER BY created_at DESC", [workspaceId]);
    return result.rows.map(mapArtifact);
  }

  async listWorkflow(workspaceId: string, collection: string): Promise<WorkflowRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.workflow_records WHERE workspace_id = $1 AND collection = $2 ORDER BY created_at ASC, id ASC",
      [workspaceId, collection],
    );
    return result.rows.map(mapWorkflow);
  }

  async getWorkflow(workspaceId: string, collection: string, id: string): Promise<WorkflowRecord | null> {
    const row = (
      await this.pool.query<Row>(
        "SELECT * FROM spectra.workflow_records WHERE workspace_id = $1 AND collection = $2 AND id = $3",
        [workspaceId, collection, id],
      )
    ).rows[0];
    return row ? mapWorkflow(row) : null;
  }

  async putWorkflow(workspaceId: string, collection: string, id: string, data: Record<string, unknown>): Promise<WorkflowRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.workflow_records (workspace_id, collection, id, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4::jsonb, now(), now())
         ON CONFLICT (workspace_id, collection, id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = now()
         RETURNING *`,
        [workspaceId, collection, id, JSON.stringify(data)],
      )
    ).rows[0]!;
    return mapWorkflow(row);
  }

  async createWorkflowIfAbsent(
    workspaceId: string,
    collection: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<{ created: boolean; record: WorkflowRecord }> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const inserted = (
        await this.pool.query<Row>(
          `INSERT INTO spectra.workflow_records (workspace_id, collection, id, data, created_at, updated_at)
           VALUES ($1, $2, $3, $4::jsonb, now(), now())
           ON CONFLICT (workspace_id, collection, id) DO NOTHING
           RETURNING *`,
          [workspaceId, collection, id, JSON.stringify(data)],
        )
      ).rows[0];
      if (inserted) return { created: true, record: mapWorkflow(inserted) };
      const existing = (
        await this.pool.query<Row>(
          "SELECT * FROM spectra.workflow_records WHERE workspace_id = $1 AND collection = $2 AND id = $3",
          [workspaceId, collection, id],
        )
      ).rows[0];
      if (existing) return { created: false, record: mapWorkflow(existing) };
    }
    throw new Error("workflow record claim conflict");
  }

  async deleteWorkflow(workspaceId: string, collection: string, id: string): Promise<boolean> {
    const result = await this.pool.query(
      "DELETE FROM spectra.workflow_records WHERE workspace_id = $1 AND collection = $2 AND id = $3",
      [workspaceId, collection, id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async createServerPairing(record: ServerPairingRecord): Promise<ServerPairingRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.server_pairings (
           id, workspace_id, account_id, issuer, ory_issuer, ory_subject, email, display_name,
           server_id, server_url, server_name, server_public_jwk, server_key_thumbprint,
           dpop_jwk, dpop_jkt, local_permissions, effective_permissions, status, challenge,
           token_jti, expires_at, paired_at, activated_at, revoked_at, revoked_by,
           last_token_issued_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8,
           $9, $10, $11, $12::jsonb, $13,
           $14::jsonb, $15, $16::jsonb, $17::jsonb, $18, $19,
           $20, $21, $22, $23, $24, $25,
           $26, $27, $28
         ) RETURNING *`,
        [
          record.id, record.workspaceId, record.accountId, record.issuer, record.oryIssuer, record.orySubject,
          record.email, record.displayName, record.serverId, record.serverUrl, record.serverName,
          JSON.stringify(record.serverPublicJwk), record.serverKeyThumbprint, JSON.stringify(record.dpopJwk),
          record.dpopJkt, JSON.stringify(record.localPermissions), JSON.stringify(record.effectivePermissions),
          record.status, record.challenge, record.tokenJti, record.expiresAt, record.pairedAt, record.activatedAt,
          record.revokedAt, record.revokedBy, record.lastTokenIssuedAt, record.createdAt, record.updatedAt,
        ],
      )
    ).rows[0]!;
    return mapServerPairing(row);
  }

  async getServerPairing(id: string): Promise<ServerPairingRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.server_pairings WHERE id = $1", [id])).rows[0];
    return row ? mapServerPairing(row) : null;
  }

  async listServerPairings(workspaceId: string): Promise<ServerPairingRecord[]> {
    const result = await this.pool.query<Row>(
      "SELECT * FROM spectra.server_pairings WHERE workspace_id = $1 ORDER BY created_at DESC",
      [workspaceId],
    );
    return result.rows.map(mapServerPairing);
  }

  async updateServerPairing(id: string, patch: Partial<ServerPairingRecord>): Promise<ServerPairingRecord | null> {
    const existing = await this.getServerPairing(id);
    if (!existing) return null;
    const next = { ...existing, ...patch, id: existing.id, workspaceId: existing.workspaceId };
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.server_pairings SET
           account_id = $2, issuer = $3, ory_issuer = $4, ory_subject = $5, email = $6, display_name = $7,
           server_id = $8, server_url = $9, server_name = $10, server_public_jwk = $11::jsonb,
           server_key_thumbprint = $12, dpop_jwk = $13::jsonb, dpop_jkt = $14,
           local_permissions = $15::jsonb, effective_permissions = $16::jsonb, status = $17,
           challenge = $18, token_jti = $19, expires_at = $20, paired_at = $21, activated_at = $22,
           revoked_at = $23, revoked_by = $24, last_token_issued_at = $25, updated_at = $26
         WHERE id = $1 RETURNING *`,
        [
          id, next.accountId, next.issuer, next.oryIssuer, next.orySubject, next.email, next.displayName,
          next.serverId, next.serverUrl, next.serverName, JSON.stringify(next.serverPublicJwk),
          next.serverKeyThumbprint, JSON.stringify(next.dpopJwk), next.dpopJkt,
          JSON.stringify(next.localPermissions), JSON.stringify(next.effectivePermissions), next.status,
          next.challenge, next.tokenJti, next.expiresAt, next.pairedAt, next.activatedAt,
          next.revokedAt, next.revokedBy, next.lastTokenIssuedAt, next.updatedAt,
        ],
      )
    ).rows[0];
    return row ? mapServerPairing(row) : null;
  }

  async consumePairingReplay(scope: string, jtiHash: string, expiresAt: string): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO spectra.pairing_replay_guards (scope, jti_hash, expires_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (scope, jti_hash) DO NOTHING`,
      [scope, jtiHash, expiresAt],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async prunePairingReplay(now: string): Promise<void> {
    await this.pool.query("DELETE FROM spectra.pairing_replay_guards WHERE expires_at <= $1", [now]);
  }

  async listPairingSigningKeys(): Promise<PairingSigningKeyRecord[]> {
    const result = await this.pool.query<Row>("SELECT * FROM spectra.pairing_signing_keys ORDER BY created_at ASC, kid ASC");
    return result.rows.map(mapPairingSigningKey);
  }

  async savePairingSigningKey(record: PairingSigningKeyRecord): Promise<PairingSigningKeyRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.pairing_signing_keys (kid, public_jwk, encrypted_private_jwk, status, created_at, rotated_at)
         VALUES ($1, $2::jsonb, $3, $4, $5, $6)
         ON CONFLICT (kid) DO UPDATE SET public_jwk = EXCLUDED.public_jwk, encrypted_private_jwk = EXCLUDED.encrypted_private_jwk,
           status = EXCLUDED.status, rotated_at = EXCLUDED.rotated_at
         RETURNING *`,
        [record.kid, JSON.stringify(record.publicJwk), record.encryptedPrivateJwk, record.status, record.createdAt, record.rotatedAt],
      )
    ).rows[0]!;
    return mapPairingSigningKey(row);
  }

  async updatePairingSigningKey(kid: string, patch: Partial<PairingSigningKeyRecord>): Promise<PairingSigningKeyRecord | null> {
    const existing = (await this.pool.query<Row>("SELECT * FROM spectra.pairing_signing_keys WHERE kid = $1", [kid])).rows[0];
    if (!existing) return null;
    const current = mapPairingSigningKey(existing);
    const next = { ...current, ...patch, kid: current.kid };
    const row = (
      await this.pool.query<Row>(
        "UPDATE spectra.pairing_signing_keys SET status = $2, rotated_at = $3, public_jwk = $4::jsonb, encrypted_private_jwk = $5 WHERE kid = $1 RETURNING *",
        [kid, next.status, next.rotatedAt, JSON.stringify(next.publicJwk), next.encryptedPrivateJwk],
      )
    ).rows[0];
    return row ? mapPairingSigningKey(row) : null;
  }

  async createServerEnrollment(record: ServerEnrollmentRecord): Promise<ServerEnrollmentRecord> {
    const row = (
      await this.pool.query<Row>(
        `INSERT INTO spectra.server_enrollments (
           id, product, workspace_id, account_id, issuer, name, expected_server_url,
           token_hash, requested_permissions, status, claimed_server_id, claimed_server_name,
           claimed_server_url, claimed_server_public_jwk, claimed_server_key_thumbprint,
           approved_permissions, server_version, capabilities, claimed_at, pairing_id,
           confirmed_at, cancelled_at, expires_at, created_at, updated_at
         ) VALUES (
           $1, $2, $3, $4, $5, $6, $7,
           $8, $9::jsonb, $10, $11, $12,
           $13, $14::jsonb, $15,
           $16::jsonb, $17, $18::jsonb, $19, $20,
           $21, $22, $23, $24, $25
         ) RETURNING *`,
        [
          record.id, record.product, record.workspaceId, record.accountId, record.issuer, record.name,
          record.expectedServerUrl, record.tokenHash, JSON.stringify(record.requestedPermissions), record.status,
          record.claimedServerId, record.claimedServerName, record.claimedServerUrl,
          record.claimedServerPublicJwk ? JSON.stringify(record.claimedServerPublicJwk) : null,
          record.claimedServerKeyThumbprint, JSON.stringify(record.approvedPermissions), record.serverVersion,
          record.capabilities !== null ? JSON.stringify(record.capabilities) : null,
          record.claimedAt, record.pairingId, record.confirmedAt, record.cancelledAt,
          record.expiresAt, record.createdAt, record.updatedAt,
        ],
      )
    ).rows[0]!;
    return mapServerEnrollment(row);
  }

  async getServerEnrollmentById(id: string): Promise<ServerEnrollmentRecord | null> {
    const row = (await this.pool.query<Row>("SELECT * FROM spectra.server_enrollments WHERE id = $1 AND product = 'spectra'", [id])).rows[0];
    return row ? mapServerEnrollment(row) : null;
  }

  async getServerEnrollmentByTokenHash(tokenHash: string): Promise<ServerEnrollmentRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.server_enrollments WHERE token_hash = $1 AND product = 'spectra'", [tokenHash])
    ).rows[0];
    return row ? mapServerEnrollment(row) : null;
  }

  async getServerEnrollmentByPairingId(pairingId: string): Promise<ServerEnrollmentRecord | null> {
    const row = (
      await this.pool.query<Row>("SELECT * FROM spectra.server_enrollments WHERE pairing_id = $1 AND product = 'spectra'", [pairingId])
    ).rows[0];
    return row ? mapServerEnrollment(row) : null;
  }

  async claimServerEnrollment(input: ClaimServerEnrollmentInput): Promise<ClaimServerEnrollmentResult> {
    return transaction(this.pool, async (client) => {
      const row = (
        await client.query<Row>("SELECT * FROM spectra.server_enrollments WHERE id = $1 FOR UPDATE", [input.id])
      ).rows[0];
      if (!row || row.product !== "spectra") return { outcome: "not_found" };
      const existing = mapServerEnrollment(row);
      if (existing.status === "cancelled") return { outcome: "cancelled", record: existing };
      if (existing.status === "connected") return { outcome: "already_completed", record: existing };
      if (existing.status === "expired" || Date.parse(existing.expiresAt) <= Date.parse(input.claimedAt)) {
        if (existing.status === "pending" || existing.status === "awaiting_confirmation") {
          const expiredRow = (
            await client.query<Row>(
              "UPDATE spectra.server_enrollments SET status = 'expired', updated_at = $2 WHERE id = $1 RETURNING *",
              [input.id, input.updatedAt],
            )
          ).rows[0]!;
          return { outcome: "expired", record: mapServerEnrollment(expiredRow) };
        }
        return { outcome: "expired", record: existing };
      }
      if (existing.status === "awaiting_confirmation") {
        if (
          existing.claimedServerId === input.claimedServerId
          && existing.claimedServerKeyThumbprint === input.claimedServerKeyThumbprint
          && existing.claimedServerUrl === input.claimedServerUrl
        ) {
          return { outcome: "idempotent", record: existing };
        }
        return { outcome: "already_claimed", record: existing };
      }
      const claimedRow = (
        await client.query<Row>(
          `UPDATE spectra.server_enrollments SET
             status = 'awaiting_confirmation',
             claimed_server_id = $2,
             claimed_server_name = $3,
             claimed_server_url = $4,
             claimed_server_public_jwk = $5::jsonb,
             claimed_server_key_thumbprint = $6,
             approved_permissions = $7::jsonb,
             server_version = $8,
             capabilities = $9::jsonb,
             claimed_at = $10,
             updated_at = $11
           WHERE id = $1 AND status = 'pending' AND product = 'spectra'
           RETURNING *`,
          [
            input.id,
            input.claimedServerId,
            input.claimedServerName,
            input.claimedServerUrl,
            JSON.stringify(input.claimedServerPublicJwk),
            input.claimedServerKeyThumbprint,
            JSON.stringify(input.approvedPermissions),
            input.serverVersion,
            input.capabilities !== null ? JSON.stringify(input.capabilities) : null,
            input.claimedAt,
            input.updatedAt,
          ],
        )
      ).rows[0];
      if (!claimedRow) return { outcome: "already_claimed", record: existing };
      return { outcome: "claimed", record: mapServerEnrollment(claimedRow) };
    });
  }

  async updateServerEnrollment(id: string, patch: Partial<ServerEnrollmentRecord>): Promise<ServerEnrollmentRecord | null> {
    const existing = await this.getServerEnrollmentById(id);
    if (!existing) return null;
    const next = {
      ...existing,
      ...patch,
      id: existing.id,
      product: existing.product,
      workspaceId: existing.workspaceId,
      tokenHash: existing.tokenHash,
    };
    const row = (
      await this.pool.query<Row>(
        `UPDATE spectra.server_enrollments SET
           name = $2, expected_server_url = $3, requested_permissions = $4::jsonb, status = $5,
           claimed_server_id = $6, claimed_server_name = $7, claimed_server_url = $8,
           claimed_server_public_jwk = $9::jsonb, claimed_server_key_thumbprint = $10,
           approved_permissions = $11::jsonb, server_version = $12, capabilities = $13::jsonb,
           claimed_at = $14, pairing_id = $15, confirmed_at = $16, cancelled_at = $17,
           expires_at = $18, updated_at = $19
         WHERE id = $1 AND product = 'spectra' RETURNING *`,
        [
          id, next.name, next.expectedServerUrl, JSON.stringify(next.requestedPermissions), next.status,
          next.claimedServerId, next.claimedServerName, next.claimedServerUrl,
          next.claimedServerPublicJwk ? JSON.stringify(next.claimedServerPublicJwk) : null,
          next.claimedServerKeyThumbprint, JSON.stringify(next.approvedPermissions), next.serverVersion,
          next.capabilities !== null ? JSON.stringify(next.capabilities) : null,
          next.claimedAt, next.pairingId, next.confirmedAt, next.cancelledAt,
          next.expiresAt, next.updatedAt,
        ],
      )
    ).rows[0];
    return row ? mapServerEnrollment(row) : null;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export type { WorkspaceLimits };
