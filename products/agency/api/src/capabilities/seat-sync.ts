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
): Promise<AgencySeatOutboxRow | null> {
  const result = await db.query<AgencySeatOutboxRow>(
    `SELECT ${OUTBOX_COLUMNS} FROM billing_seat_outbox
      WHERE tenant_id=$1 AND membership_ref=$2`,
    [tenantId, membershipRef],
  );
  return result.rows[0] ?? null;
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
  pool: Pool,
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
  pool: Pool,
  client: BillingClient,
  initial: AgencySeatOutboxRow,
): Promise<AgencySeatSyncOutcome> {
  let row = initial;
  if (row.action === "admit") {
    const local = await resolveLocalStaffSeat(
      pool,
      row.tenant_id,
      row.source_id,
    );
    if (!local.ok) {
      const converted = await convertToRelease(pool, row, local.reason);
      if (!converted) return { state: "noop" };
      row = converted;
    } else {
      try {
        await ensureAgencyWorkspaceBillingAccount(pool, client, row.tenant_id);
        const result = await client.admitSeat({
          tenantId: row.tenant_id,
          membershipRef: row.membership_ref,
          identity: local.identity,
          status: local.status,
          role: row.role ?? null,
          metadata: row.metadata,
        });
        if (result.admitted) {
          await markDelivered(pool, row);
          return { state: "admitted", replayed: result.replayed };
        }
        await markLimitExceeded(pool, row);
        return {
          state: "limit_exceeded",
          limit: result.limit,
          used: result.used,
        };
      } catch (error) {
        await markFailed(pool, row, error);
        return { state: "error", error };
      }
    }
  }
  try {
    const result = await client.releaseSeat({
      tenantId: row.tenant_id,
      membershipRef: row.membership_ref,
      reason: row.reason ?? "released",
    });
    await markDelivered(pool, row);
    return {
      state: "released",
      replayed: result.replayed,
      seatReleased: result.seatReleased,
    };
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      await markDelivered(pool, row);
      return { state: "released", replayed: true, seatReleased: false };
    }
    await markFailed(pool, row, error);
    return { state: "error", error };
  }
}

export async function settleAgencySeatAdmission(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
): Promise<AgencySeatSyncOutcome> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client) return { state: "noop" };
  const row = await loadOutboxRow(context.pool, tenantId, membershipRef);
  if (!row || row.delivered_at) return { state: "noop" };
  return processOutboxRow(context.pool, client, row);
}

export async function compensateAgencySeatAdmission(
  context: TenantContext,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const client = agencyBillingClient(context);
  if (!context.config.billing_enforcement || !client) return;
  const row = await loadOutboxRow(context.pool, tenantId, membershipRef);
  if (!row) return;
  const converted = await convertToRelease(context.pool, row, reason);
  if (!converted) return;
  await processOutboxRow(context.pool, client, converted);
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
  if (!agencySeatSyncEnabled(context)) return;
  await context.pool.query(
    `UPDATE billing_seat_outbox
        SET action='release', reason=$3, delivered_at=NOW(), last_error=$3,
            revision=revision+1, updated_at=NOW()
      WHERE tenant_id=$1 AND membership_ref=$2 AND delivered_at IS NULL`,
    [tenantId, membershipRef, reason],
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
  const rows = await pool.query<AgencySeatOutboxRow>(
    `SELECT ${OUTBOX_COLUMNS} FROM billing_seat_outbox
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
    const outcome = await processOutboxRow(pool, client, row);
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
