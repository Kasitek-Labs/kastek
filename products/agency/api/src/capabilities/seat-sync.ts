import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { BillingSeatIdentity } from "@kasitek-labs/contracts";
import {
  BillingClient,
  BillingRequestError,
} from "@kasitek-labs/server-support/billing-client";
import type { TenantContext } from "../context.js";
import { TenantError } from "../error.js";
import { transaction } from "../db.js";
import {
  agencyBillingClient,
  agencyStaffMembershipRef,
  ensureAgencyWorkspaceBillingAccount,
} from "./billing.js";

interface AgencySeatOutboxRow {
  id: string;
  tenant_id: string;
  membership_ref: string;
  action: "admit" | "release";
  status: "active" | "pending";
  role: string | null;
  source_type: "member";
  source_id: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  revision: number;
  attempts: number;
  next_attempt_at: Date;
  delivered_at: Date | null;
  last_error: string | null;
}

const OUTBOX_COLUMNS = `id, tenant_id, membership_ref, action, status, role,
  source_type, source_id, reason, metadata, revision, attempts,
  next_attempt_at, delivered_at, last_error`;

export type AgencySeatSyncOutcome =
  | { state: "noop" }
  | { state: "admitted"; replayed: boolean }
  | { state: "released"; replayed: boolean; seatReleased: boolean }
  | { state: "limit_exceeded"; limit: string | null; used: string }
  | { state: "error"; error: unknown };

export function agencySeatSyncEnabled(context: TenantContext): boolean {
  return (
    context.config.billing_enforcement && agencyBillingClient(context) !== null
  );
}

export function agencyStaffSeatAccessSql(
  enabled: boolean,
  workspaceExpr: string,
  userExpr: string,
): string {
  if (!enabled) return "TRUE";
  return `NOT EXISTS (
    SELECT 1 FROM billing_seat_outbox seat_guard
     WHERE seat_guard.tenant_id=${workspaceExpr}
       AND seat_guard.membership_ref='agency:staff:'||${workspaceExpr}||':'||${userExpr}
       AND NOT (seat_guard.action='admit' AND seat_guard.status='active' AND seat_guard.delivered_at IS NOT NULL)
  )`;
}

async function withAgencySeatRefLock<T>(
  pool: Pool,
  tenantId: string,
  membershipRef: string,
  run: (db: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
      [`agency-seat:${tenantId}:${membershipRef}`],
    );
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

function agencyAcceptedInviteId(row: AgencySeatOutboxRow): string | null {
  if (row.source_type !== "member" || row.action !== "admit") return null;
  const inviteId = row.metadata?.acceptedInviteId;
  return typeof inviteId === "string" && inviteId.length > 0 ? inviteId : null;
}

function seatFailure(outcome: AgencySeatSyncOutcome): never {
  if (outcome.state === "limit_exceeded")
    throw new TenantError(
      403,
      `This KasiTek plan allows up to ${outcome.limit ?? 0} organization seats`,
    );
  throw new TenantError(503, "Billing service is unavailable");
}

async function enqueueAdmissionDb(
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    status: "active" | "pending";
    role?: string | null;
    metadata?: Record<string, unknown>;
    sourceId: string;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO billing_seat_outbox(
       id, tenant_id, membership_ref, action, status, role,
       source_type, source_id, metadata, revision, attempts,
       next_attempt_at, created_at, updated_at
     ) VALUES($1,$2,$3,'admit',$4,$5,'member',$6,$7,1,0,NOW(),NOW(),NOW())
     ON CONFLICT (tenant_id, membership_ref) DO UPDATE SET
       action='admit',
       status=EXCLUDED.status,
       role=EXCLUDED.role,
       source_type='member',
       source_id=EXCLUDED.source_id,
       metadata=EXCLUDED.metadata,
       reason=NULL,
       revision=billing_seat_outbox.revision+1,
       attempts=0,
       next_attempt_at=NOW(),
       delivered_at=NULL,
       last_error=NULL,
       updated_at=NOW()`,
    [
      randomUUID(),
      input.tenantId,
      input.membershipRef,
      input.status,
      input.role ?? null,
      input.sourceId,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
}

async function enqueueReleaseDb(
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    reason: string;
    sourceId?: string;
    role?: string | null;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO billing_seat_outbox(
       id, tenant_id, membership_ref, action, status, role,
       source_type, source_id, reason, metadata, revision, attempts,
       next_attempt_at, created_at, updated_at
     ) VALUES($1,$2,$3,'release','active',$4,'member',$5,$6,'{}'::jsonb,1,0,NOW(),NOW(),NOW())
     ON CONFLICT (tenant_id, membership_ref) DO UPDATE SET
       action='release',
       status=EXCLUDED.status,
       role=COALESCE(EXCLUDED.role, billing_seat_outbox.role),
       reason=EXCLUDED.reason,
       revision=billing_seat_outbox.revision+1,
       attempts=0,
       next_attempt_at=NOW(),
       delivered_at=NULL,
       last_error=NULL,
       updated_at=NOW()`,
    [
      randomUUID(),
      input.tenantId,
      input.membershipRef,
      input.role ?? null,
      input.sourceId ?? input.membershipRef,
      input.reason,
    ],
  );
}

export async function enqueueAgencySeatAdmission(
  context: TenantContext,
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    status: "active" | "pending";
    role?: string | null;
    metadata?: Record<string, unknown>;
    sourceId: string;
  },
): Promise<boolean> {
  if (!agencySeatSyncEnabled(context)) return false;
  await enqueueAdmissionDb(db, input);
  return true;
}

export async function enqueueAgencySeatRelease(
  context: TenantContext,
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    reason: string;
    sourceId?: string;
    role?: string | null;
  },
): Promise<boolean> {
  if (!agencySeatSyncEnabled(context)) return false;
  await enqueueReleaseDb(db, input);
  return true;
}

async function loadOutboxRow(
  db: Pool | PoolClient,
  tenantId: string,
  membershipRef: string,
  lock = false,
): Promise<AgencySeatOutboxRow | null> {
  const result = await db.query<AgencySeatOutboxRow>(
    `SELECT ${OUTBOX_COLUMNS} FROM billing_seat_outbox
      WHERE tenant_id=$1 AND membership_ref=$2${lock ? " FOR UPDATE" : ""}`,
    [tenantId, membershipRef],
  );
  return result.rows[0] ?? null;
}

async function rollbackAgencyAcceptanceDb(
  db: Pool | PoolClient,
  input: {
    workspaceId: string;
    userId: string;
    inviteId?: string | null;
    previous?: {
      status: string;
      password_hash: string | null;
      name: string | null;
    } | null;
    sessionTokenHash?: string | null;
    role?: string | null;
    reason: string;
  },
): Promise<boolean> {
  let inviteId = input.inviteId ?? null;
  if (!inviteId) {
    const accepted = await db.query<{ id: string }>(
      `SELECT id FROM tenant_user_invites
        WHERE workspace_id=$1 AND tenant_user_id=$2 AND accepted_at IS NOT NULL
        ORDER BY accepted_at DESC LIMIT 1`,
      [input.workspaceId, input.userId],
    );
    inviteId = accepted.rows[0]?.id ?? null;
  }
  let restoredInvite = false;
  if (inviteId) {
    const updated = await db.query(
      `UPDATE tenant_user_invites
          SET accepted_at=NULL, updated_at=NOW()
        WHERE id=$1 AND workspace_id=$2 AND tenant_user_id=$3
          AND accepted_at IS NOT NULL
        RETURNING id`,
      [inviteId, input.workspaceId, input.userId],
    );
    restoredInvite = (updated.rowCount ?? 0) > 0;
  }
  let restoredUser = false;
  if (input.previous) {
    const updated = await db.query(
      `UPDATE tenant_users
          SET status=$1, password_hash=$2, name=$3, updated_at=NOW()
        WHERE id=$4 AND workspace_id=$5
        RETURNING id`,
      [
        input.previous.status,
        input.previous.password_hash,
        input.previous.name,
        input.userId,
        input.workspaceId,
      ],
    );
    restoredUser = (updated.rowCount ?? 0) > 0;
  } else {
    const updated = await db.query(
      `UPDATE tenant_users
          SET status='pending', updated_at=NOW()
        WHERE id=$1 AND workspace_id=$2 AND status='active'
        RETURNING id`,
      [input.userId, input.workspaceId],
    );
    restoredUser = (updated.rowCount ?? 0) > 0;
  }
  if (input.sessionTokenHash) {
    await db.query(`DELETE FROM tenant_sessions WHERE token_hash=$1`, [
      input.sessionTokenHash,
    ]);
  } else if (restoredInvite || restoredUser) {
    await db.query(
      `DELETE FROM tenant_sessions WHERE tenant_user_id=$1 AND workspace_id=$2`,
      [input.userId, input.workspaceId],
    );
  }
  if (restoredInvite || restoredUser) {
    const role =
      input.role ??
      (
        await db.query<{ role: string }>(
          `SELECT role FROM tenant_user_roles WHERE tenant_user_id=$1
            ORDER BY role ASC LIMIT 1`,
          [input.userId],
        )
      ).rows[0]?.role ??
      null;
    await db.query(
      `UPDATE billing_seat_outbox
          SET action='admit', status='pending', role=COALESCE(role,$3),
              reason=NULL, revision=revision+1, attempts=0,
              next_attempt_at=NOW(), delivered_at=NULL, last_error=NULL,
              metadata=metadata - 'acceptedInviteId', updated_at=NOW()
        WHERE tenant_id=$1 AND membership_ref=$2
          AND NOT (action='admit' AND status='pending' AND delivered_at IS NULL)`,
      [
        input.workspaceId,
        agencyStaffMembershipRef(input.workspaceId, input.userId),
        role,
      ],
    );
  }
  return restoredInvite || restoredUser;
}

async function markDelivered(
  db: Pool | PoolClient,
  row: AgencySeatOutboxRow,
): Promise<void> {
  await db.query(
    `UPDATE billing_seat_outbox
        SET delivered_at=NOW(), last_error=NULL, attempts=attempts+1,
            updated_at=NOW()
      WHERE id=$1 AND revision=$2`,
    [row.id, row.revision],
  );
}

async function markLimitExceeded(
  db: Pool | PoolClient,
  row: AgencySeatOutboxRow,
): Promise<void> {
  await db.query(
    `UPDATE billing_seat_outbox
        SET attempts=attempts+1, last_error='limit_exceeded',
            next_attempt_at=NOW()+interval '1 hour', updated_at=NOW()
      WHERE id=$1 AND revision=$2`,
    [row.id, row.revision],
  );
}

async function markFailed(
  db: Pool | PoolClient,
  row: AgencySeatOutboxRow,
  error: unknown,
): Promise<void> {
  const attempts = row.attempts + 1;
  const delaySeconds = Math.min(300, 2 ** Math.min(attempts, 8));
  await db.query(
    `UPDATE billing_seat_outbox
        SET attempts=attempts+1,
            next_attempt_at=NOW()+($2::int * interval '1 second'),
            last_error=$3, updated_at=NOW()
      WHERE id=$1 AND revision=$4`,
    [
      row.id,
      delaySeconds,
      error instanceof Error ? error.message.slice(0, 1000) : "seat sync failed",
      row.revision,
    ],
  );
}

async function convertToRelease(
  db: Pool | PoolClient,
  row: AgencySeatOutboxRow,
  reason: string,
): Promise<AgencySeatOutboxRow | null> {
  const updated = await db.query<AgencySeatOutboxRow>(
    `UPDATE billing_seat_outbox
        SET action='release', reason=$3, revision=revision+1, attempts=0,
            next_attempt_at=NOW(), delivered_at=NULL, last_error=NULL,
            updated_at=NOW()
      WHERE id=$1 AND revision=$2
      RETURNING ${OUTBOX_COLUMNS}`,
    [row.id, row.revision, reason],
  );
  return updated.rows[0] ?? null;
}

async function resolveLocalStaffSeat(
  pool: Pool | PoolClient,
  workspaceId: string,
  tenantUserId: string,
): Promise<
  | {
      ok: true;
      identity: BillingSeatIdentity;
      status: "active" | "pending";
    }
  | { ok: false; reason: string }
> {
  const user = await pool.query<{ email: string; status: string }>(
    `SELECT email, status FROM tenant_users
      WHERE id=$1 AND workspace_id=$2`,
    [tenantUserId, workspaceId],
  );
  const row = user.rows[0];
  if (!row) return { ok: false, reason: "local_membership_missing" };
  const email = row.email.trim().toLowerCase();
  if (!email) return { ok: false, reason: "member_identity_unavailable" };
  const partner = await pool.query<{ issuer: string; subject: string }>(
    `SELECT p.issuer, p.subject
       FROM agency_partner_memberships m
       JOIN agency_partners p ON p.id=m.partner_id
      WHERE m.workspace_id=$1 AND m.tenant_user_id=$2
      LIMIT 1`,
    [workspaceId, tenantUserId],
  );
  const identity: BillingSeatIdentity = partner.rows[0]
    ? {
        issuer: partner.rows[0].issuer,
        subject: partner.rows[0].subject,
        email,
      }
    : { email };
  return {
    ok: true,
    identity,
    status: row.status === "active" ? "active" : "pending",
  };
}

async function processOutboxRow(
  db: Pool | PoolClient,
  client: BillingClient,
  initial: AgencySeatOutboxRow,
): Promise<AgencySeatSyncOutcome> {
  let row = initial;
  if (row.action === "admit") {
    const local = await resolveLocalStaffSeat(
      db,
      row.tenant_id,
      row.source_id,
    );
    if (!local.ok) {
      const converted = await convertToRelease(db, row, local.reason);
      if (!converted) return { state: "noop" };
      row = converted;
    } else {
      try {
        await ensureAgencyWorkspaceBillingAccount(db, client, row.tenant_id);
        const result = await client.admitSeat({
          tenantId: row.tenant_id,
          membershipRef: row.membership_ref,
          identity: local.identity,
          status: local.status,
          role: row.role ?? null,
          metadata: row.metadata,
          revision: row.revision,
        });
        if (result.stale) return { state: "noop" };
        if (result.admitted) {
          await markDelivered(db, row);
          return { state: "admitted", replayed: result.replayed };
        }
        if (agencyAcceptedInviteId(row)) {
          await rollbackAgencyAcceptanceDb(db, {
            workspaceId: row.tenant_id,
            userId: row.source_id,
            inviteId: agencyAcceptedInviteId(row),
            role: row.role,
            reason: "admission_rejected",
          });
          return {
            state: "limit_exceeded",
            limit: result.limit,
            used: result.used,
          };
        }
        await markLimitExceeded(db, row);
        return {
          state: "limit_exceeded",
          limit: result.limit,
          used: result.used,
        };
      } catch (error) {
        await markFailed(db, row, error);
        return { state: "error", error };
      }
    }
  }
  try {
    const result = await client.releaseSeat({
      tenantId: row.tenant_id,
      membershipRef: row.membership_ref,
      reason: row.reason ?? "released",
      revision: row.revision,
    });
    if (result.stale) return { state: "noop" };
    await markDelivered(db, row);
    return {
      state: "released",
      replayed: result.replayed,
      seatReleased: result.seatReleased,
    };
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      await markDelivered(db, row);
      return { state: "released", replayed: true, seatReleased: false };
    }
    await markFailed(db, row, error);
    return { state: "error", error };
  }
}

async function processAgencySeatRefLocked(
  context: TenantContext,
  client: BillingClient,
  tenantId: string,
  membershipRef: string,
  options: { requireDue: boolean },
): Promise<AgencySeatSyncOutcome> {
  return withAgencySeatRefLock(
    context.pool,
    tenantId,
    membershipRef,
    async (db) => {
      const row = await loadOutboxRow(db, tenantId, membershipRef, true);
      if (!row || row.delivered_at) return { state: "noop" };
      if (
        options.requireDue &&
        new Date(row.next_attempt_at).getTime() > Date.now()
      )
        return { state: "noop" };
      return processOutboxRow(db, client, row);
    },
  );
}

export async function settleAgencySeatAdmission(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
): Promise<AgencySeatSyncOutcome> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client) return { state: "noop" };
  return processAgencySeatRefLocked(
    context,
    client,
    tenantId,
    membershipRef,
    { requireDue: false },
  );
}

export async function rollbackAgencySeatAcceptance(
  context: TenantContext,
  input: {
    workspaceId: string;
    userId: string;
    inviteId?: string | null;
    previous?: {
      status: string;
      password_hash: string | null;
      name: string | null;
    } | null;
    sessionTokenHash?: string | null;
    role?: string | null;
    reason: string;
  },
): Promise<void> {
  if (!agencySeatSyncEnabled(context)) return;
  const membershipRef = agencyStaffMembershipRef(input.workspaceId, input.userId);
  await withAgencySeatRefLock(
    context.pool,
    input.workspaceId,
    membershipRef,
    async (db) => {
      const row = await loadOutboxRow(
        db,
        input.workspaceId,
        membershipRef,
        true,
      );
      const inviteId =
        input.inviteId ?? (row ? agencyAcceptedInviteId(row) : null);
      await rollbackAgencyAcceptanceDb(db, {
        ...input,
        inviteId,
        role: input.role ?? row?.role ?? null,
      });
    },
  );
}

export async function compensateAgencySeatAdmission(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client) return;
  await withAgencySeatRefLock(
    context.pool,
    tenantId,
    membershipRef,
    async (db) => {
      const row = await loadOutboxRow(db, tenantId, membershipRef, true);
      if (!row) return;
      if (row.action === "release" && row.delivered_at) return;
      const converted =
        row.action === "admit" ? await convertToRelease(db, row, reason) : row;
      if (!converted) return;
      await processOutboxRow(db, client, converted);
    },
  );
}

export async function restoreAgencySeatPending(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
  sourceId: string,
  role?: string | null,
): Promise<void> {
  if (!agencySeatSyncEnabled(context)) return;
  await enqueueAdmissionDb(context.pool, {
    tenantId,
    membershipRef,
    status: "pending",
    role: role ?? null,
    sourceId,
  });
}

export async function cancelAgencySeatAdmission(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client) return;
  await withAgencySeatRefLock(
    context.pool,
    tenantId,
    membershipRef,
    async (db) => {
      const row = await loadOutboxRow(db, tenantId, membershipRef, true);
      if (!row) return;
      if (row.action === "release" && row.delivered_at) return;
      const converted =
        row.action === "admit" ? await convertToRelease(db, row, reason) : row;
      if (!converted) return;
      await processOutboxRow(db, client, converted);
    },
  );
}

export async function processAgencySeatOutboxWithClient(
  pool: Pool,
  client: BillingClient,
  options: { limit?: number; membershipRef?: string } = {},
): Promise<{
  processed: number;
  outcomes: Array<{
    tenantId: string;
    membershipRef: string;
    outcome: AgencySeatSyncOutcome;
  }>;
}> {
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const rows = await pool.query<{ tenant_id: string; membership_ref: string }>(
    `SELECT tenant_id, membership_ref FROM billing_seat_outbox
      WHERE delivered_at IS NULL AND next_attempt_at<=NOW()
        AND ($2::text IS NULL OR membership_ref=$2)
      ORDER BY next_attempt_at, created_at
      LIMIT $1`,
    [limit, options.membershipRef ?? null],
  );
  const outcomes: Array<{
    tenantId: string;
    membershipRef: string;
    outcome: AgencySeatSyncOutcome;
  }> = [];
  for (const row of rows.rows) {
    const outcome = await withAgencySeatRefLock(
      pool,
      row.tenant_id,
      row.membership_ref,
      async (db) => {
        const current = await loadOutboxRow(
          db,
          row.tenant_id,
          row.membership_ref,
          true,
        );
        if (!current || current.delivered_at) return { state: "noop" as const };
        if (new Date(current.next_attempt_at).getTime() > Date.now())
          return { state: "noop" as const };
        return processOutboxRow(db, client, current);
      },
    );
    outcomes.push({
      tenantId: row.tenant_id,
      membershipRef: row.membership_ref,
      outcome,
    });
  }
  return { processed: outcomes.length, outcomes };
}

export async function processAgencySeatOutbox(
  context: TenantContext,
  options: { limit?: number; membershipRef?: string } = {},
) {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client)
    return { processed: 0, outcomes: [] };
  return processAgencySeatOutboxWithClient(context.pool, client, options);
}

export async function sweepAgencyExpiredStaffInvitesWithClient(
  pool: Pool,
  client: BillingClient,
): Promise<number> {
  const expired = await transaction(pool, async (tx) => {
    const rows = await tx.query<{
      id: string;
      workspace_id: string;
      tenant_user_id: string;
    }>(
      `SELECT i.id, i.workspace_id, i.tenant_user_id
         FROM tenant_user_invites i
         JOIN tenant_users u ON u.id=i.tenant_user_id
        WHERE i.accepted_at IS NULL AND i.revoked_at IS NULL
          AND i.expires_at <= NOW()
          AND u.status='pending'
        ORDER BY i.expires_at
        LIMIT 200
        FOR UPDATE OF i SKIP LOCKED`,
    );
    for (const invite of rows.rows) {
      await tx.query(
        `UPDATE tenant_user_invites
            SET revoked_at=NOW(), updated_at=NOW()
          WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL`,
        [invite.id],
      );
      await enqueueReleaseDb(tx, {
        tenantId: invite.workspace_id,
        membershipRef: agencyStaffMembershipRef(
          invite.workspace_id,
          invite.tenant_user_id,
        ),
        reason: "invitation_expired",
        sourceId: invite.tenant_user_id,
      });
    }
    return rows.rows;
  });
  if (expired.length > 0)
    await processAgencySeatOutboxWithClient(pool, client, {
      limit: Math.min(500, expired.length + 10),
    });
  return expired.length;
}

export async function reconcileAgencySeatsWithClient(
  pool: Pool,
  client: BillingClient,
): Promise<{ expiredInvitations: number; processed: number }> {
  const expiredInvitations = await sweepAgencyExpiredStaffInvitesWithClient(
    pool,
    client,
  );
  const result = await processAgencySeatOutboxWithClient(pool, client, {
    limit: 100,
  });
  return { expiredInvitations, processed: result.processed };
}

export async function reconcileAgencySeats(
  context: TenantContext,
): Promise<{ expiredInvitations: number; processed: number }> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client)
    return { expiredInvitations: 0, processed: 0 };
  return reconcileAgencySeatsWithClient(context.pool, client);
}

export async function admitAgencyStaffSeatTx(
  context: TenantContext,
  tx: PoolClient,
  input: {
    workspaceId: string;
    tenantUserId: string;
    status: "active" | "pending";
    role?: string | null;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  await enqueueAgencySeatAdmission(context, tx, {
    tenantId: input.workspaceId,
    membershipRef: agencyStaffMembershipRef(
      input.workspaceId,
      input.tenantUserId,
    ),
    status: input.status,
    role: input.role ?? null,
    metadata: {
      workspaceId: input.workspaceId,
      tenantUserId: input.tenantUserId,
      ...(input.metadata ?? {}),
    },
    sourceId: input.tenantUserId,
  });
}

export async function settleAgencyStaffSeat(
  context: TenantContext,
  workspaceId: string,
  tenantUserId: string,
): Promise<AgencySeatSyncOutcome> {
  return settleAgencySeatAdmission(
    context,
    workspaceId,
    agencyStaffMembershipRef(workspaceId, tenantUserId),
  );
}

export function assertAgencySeatOutcome(
  outcome: AgencySeatSyncOutcome,
): void {
  if (outcome.state === "admitted" || outcome.state === "noop") return;
  seatFailure(outcome);
}

export async function releaseAgencyStaffSeatDurable(
  context: TenantContext,
  workspaceId: string,
  tenantUserId: string,
  reason: string,
): Promise<void> {
  await enqueueAgencySeatRelease(context, context.pool, {
    tenantId: workspaceId,
    membershipRef: agencyStaffMembershipRef(workspaceId, tenantUserId),
    reason,
    sourceId: tenantUserId,
  });
  await processAgencySeatOutbox(context, {
    membershipRef: agencyStaffMembershipRef(workspaceId, tenantUserId),
  }).catch(() => undefined);
}
