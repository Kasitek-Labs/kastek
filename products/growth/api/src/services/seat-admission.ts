import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type { BillingSeatIdentity } from "@kasitek-labs/contracts";
import { ApiError } from "../error.js";
import { transaction } from "../db.js";
import {
  billingServiceConfig,
  admitServiceSeat,
  releaseServiceSeat,
  type BillingServiceConfig,
} from "./billing-service.js";

export type GrowthSeatSourceType = "member" | "invitation";

interface SeatOutboxRow {
  id: string;
  tenantId: string;
  membershipRef: string;
  action: "admit" | "release";
  status: "active" | "pending";
  role: string | null;
  sourceType: GrowthSeatSourceType;
  sourceId: string;
  reason: string | null;
  metadata: Record<string, unknown>;
  revision: number;
  attempts: number;
  nextAttemptAt: Date;
  deliveredAt: Date | null;
  lastError: string | null;
}

const OUTBOX_COLUMNS = `id, "tenantId", "membershipRef", action, status, role,
  "sourceType", "sourceId", reason, metadata, revision, attempts,
  "nextAttemptAt", "deliveredAt", "lastError"`;

export type GrowthSeatSyncOutcome =
  | { state: "noop" }
  | { state: "admitted"; replayed: boolean }
  | {
      state: "released";
      replayed: boolean;
      seatReleased: boolean;
    }
  | { state: "limit_exceeded"; limit: string | null; used: string }
  | { state: "error"; error: unknown };

export function growthSeatConfig(): BillingServiceConfig | null {
  return billingServiceConfig(process.env);
}

/**
 * Pending local memberships created by invitation acceptance must not
 * authorize paid access until their active seat admission is delivered.
 * Legacy rows with no outbox entry remain valid.
 */
export async function growthMemberAccessSql(
  _db: Pool | PoolClient,
  orgExpr: string,
  userExpr: string,
): Promise<string> {
  if (!growthSeatConfig()) return "TRUE";
  return `NOT EXISTS (
    SELECT 1 FROM "BillingSeatOutbox" seat_guard
     WHERE seat_guard."tenantId"=${orgExpr}
       AND seat_guard."membershipRef"='growth:member:'||${orgExpr}||':'||${userExpr}
       AND NOT (seat_guard.action='admit' AND seat_guard.status='active' AND seat_guard."deliveredAt" IS NOT NULL)
  )`;
}

async function withGrowthSeatRefLock<T>(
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
      [`growth-seat:${tenantId}:${membershipRef}`],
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

function growthAcceptedInvitationId(row: SeatOutboxRow): string | null {
  if (row.sourceType !== "member" || row.action !== "admit") return null;
  const invitationId = row.metadata?.invitationId;
  return typeof invitationId === "string" && invitationId.length > 0
    ? invitationId
    : null;
}

export async function growthSeatIdentity(
  pool: Pool | PoolClient,
  userId: string,
): Promise<BillingSeatIdentity> {
  const user = await pool.query<{ email: string | null }>(
    'SELECT email FROM "User" WHERE id=$1',
    [userId],
  );
  const email = user.rows[0]?.email?.trim().toLowerCase() ?? null;
  if (!email)
    throw new ApiError(
      409,
      "conflict",
      "The member needs an email before seat admission",
    );
  const present = await pool.query<{ present: boolean }>(
    `SELECT to_regclass('"ExternalIdentity"') IS NOT NULL AS present`,
  );
  if (present.rows[0]?.present) {
    const external = await pool.query<{ issuer: string; subject: string }>(
      'SELECT issuer, subject FROM "ExternalIdentity" WHERE "userId"=$1 LIMIT 1',
      [userId],
    );
    if (external.rows[0])
      return {
        issuer: external.rows[0].issuer,
        subject: external.rows[0].subject,
        email,
      };
  }
  return { email };
}

export function growthMemberRef(orgId: string, userId: string): string {
  return `growth:member:${orgId}:${userId}`;
}

export function growthInvitationRef(invitationId: string): string {
  return `growth:invitation:${invitationId}`;
}

function seatError(outcome: GrowthSeatSyncOutcome): never {
  if (outcome.state === "limit_exceeded")
    throw new ApiError(
      403,
      "forbidden",
      "This workspace has reached its seats limit",
    );
  if (outcome.state === "error")
    throw new ApiError(
      503,
      "service_unavailable",
      "Billing service is unavailable",
    );
  throw new ApiError(503, "service_unavailable", "Seat admission did not complete");
}

export async function enqueueGrowthSeatAdmission(
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    status: "active" | "pending";
    role?: string | null;
    metadata?: Record<string, unknown>;
    sourceType: GrowthSeatSourceType;
    sourceId: string;
  },
): Promise<boolean> {
  if (!growthSeatConfig()) return false;
  await db.query(
    `INSERT INTO "BillingSeatOutbox"(
       id, "tenantId", "membershipRef", action, status, role,
       "sourceType", "sourceId", metadata, revision, attempts,
       "nextAttemptAt", "createdAt", "updatedAt"
     ) VALUES($1,$2,$3,'admit',$4,$5,$6,$7,$8,1,0,NOW(),NOW(),NOW())
     ON CONFLICT ("tenantId","membershipRef") DO UPDATE SET
       action='admit',
       status=EXCLUDED.status,
       role=EXCLUDED.role,
       "sourceType"=EXCLUDED."sourceType",
       "sourceId"=EXCLUDED."sourceId",
       metadata=EXCLUDED.metadata,
       reason=NULL,
       revision="BillingSeatOutbox".revision+1,
       attempts=0,
       "nextAttemptAt"=NOW(),
       "deliveredAt"=NULL,
       "lastError"=NULL,
       "updatedAt"=NOW()`,
    [
      randomUUID(),
      input.tenantId,
      input.membershipRef,
      input.status,
      input.role ?? null,
      input.sourceType,
      input.sourceId,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return true;
}

export async function enqueueGrowthSeatRelease(
  db: Pool | PoolClient,
  input: {
    tenantId: string;
    membershipRef: string;
    reason: string;
    sourceType?: GrowthSeatSourceType;
    sourceId?: string;
    role?: string | null;
  },
): Promise<boolean> {
  if (!growthSeatConfig()) return false;
  await db.query(
    `INSERT INTO "BillingSeatOutbox"(
       id, "tenantId", "membershipRef", action, status, role,
       "sourceType", "sourceId", reason, metadata, revision, attempts,
       "nextAttemptAt", "createdAt", "updatedAt"
     ) VALUES($1,$2,$3,'release','active',$4,$5,$6,$7,'{}'::jsonb,1,0,NOW(),NOW(),NOW())
     ON CONFLICT ("tenantId","membershipRef") DO UPDATE SET
       action='release',
       status=EXCLUDED.status,
       role=COALESCE(EXCLUDED.role,"BillingSeatOutbox".role),
       reason=EXCLUDED.reason,
       revision="BillingSeatOutbox".revision+1,
       attempts=0,
       "nextAttemptAt"=NOW(),
       "deliveredAt"=NULL,
       "lastError"=NULL,
       "updatedAt"=NOW()`,
    [
      randomUUID(),
      input.tenantId,
      input.membershipRef,
      input.role ?? null,
      input.sourceType ?? "member",
      input.sourceId ?? input.membershipRef,
      input.reason,
    ],
  );
  return true;
}

async function loadOutboxRow(
  db: Pool | PoolClient,
  tenantId: string,
  membershipRef: string,
  lock = false,
): Promise<SeatOutboxRow | null> {
  const result = await db.query<SeatOutboxRow>(
    `SELECT ${OUTBOX_COLUMNS} FROM "BillingSeatOutbox"
      WHERE "tenantId"=$1 AND "membershipRef"=$2${lock ? " FOR UPDATE" : ""}`,
    [tenantId, membershipRef],
  );
  return result.rows[0] ?? null;
}

async function markDelivered(
  db: Pool | PoolClient,
  row: SeatOutboxRow,
): Promise<void> {
  await db.query(
    `UPDATE "BillingSeatOutbox"
        SET "deliveredAt"=NOW(), "lastError"=NULL, attempts=attempts+1,
            "updatedAt"=NOW()
      WHERE id=$1 AND revision=$2`,
    [row.id, row.revision],
  );
}

async function markLimitExceeded(
  db: Pool | PoolClient,
  row: SeatOutboxRow,
): Promise<void> {
  await db.query(
    `UPDATE "BillingSeatOutbox"
        SET attempts=attempts+1, "lastError"='limit_exceeded',
            "nextAttemptAt"=NOW()+interval '1 hour', "updatedAt"=NOW()
      WHERE id=$1 AND revision=$2`,
    [row.id, row.revision],
  );
}

async function markFailed(
  db: Pool | PoolClient,
  row: SeatOutboxRow,
  error: unknown,
): Promise<void> {
  const attempts = row.attempts + 1;
  const delaySeconds = Math.min(300, 2 ** Math.min(attempts, 8));
  await db.query(
    `UPDATE "BillingSeatOutbox"
        SET attempts=attempts+1,
            "nextAttemptAt"=NOW()+($2::int * interval '1 second'),
            "lastError"=$3, "updatedAt"=NOW()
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
  row: SeatOutboxRow,
  reason: string,
): Promise<SeatOutboxRow | null> {
  const updated = await db.query<SeatOutboxRow>(
    `UPDATE "BillingSeatOutbox"
        SET action='release', reason=$3, revision=revision+1, attempts=0,
            "nextAttemptAt"=NOW(), "deliveredAt"=NULL, "lastError"=NULL,
            "updatedAt"=NOW()
      WHERE id=$1 AND revision=$2
      RETURNING ${OUTBOX_COLUMNS}`,
    [row.id, row.revision, reason],
  );
  return updated.rows[0] ?? null;
}

async function rollbackPendingAcceptanceDb(
  db: Pool | PoolClient,
  row: SeatOutboxRow,
  reason: string,
): Promise<SeatOutboxRow | null> {
  const invitationId = growthAcceptedInvitationId(row);
  if (!invitationId) return null;
  const invite = await db.query<{ role: string }>(
    `SELECT role::text AS role FROM "OrganizationInvitation"
      WHERE id=$1 AND "orgId"=$2 FOR UPDATE`,
    [invitationId, row.tenantId],
  );
  const restoredInvite = await db.query(
    `UPDATE "OrganizationInvitation"
        SET "acceptedAt"=NULL, "updatedAt"=NOW()
      WHERE id=$1 AND "orgId"=$2 AND "acceptedAt" IS NOT NULL
      RETURNING id`,
    [invitationId, row.tenantId],
  );
  const removedMember = await db.query(
    `DELETE FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"=$2
      RETURNING id`,
    [row.tenantId, row.sourceId],
  );
  if (!(restoredInvite.rowCount ?? 0) && !(removedMember.rowCount ?? 0))
    return null;
  await db.query(
    `UPDATE "BillingSeatOutbox"
        SET action='admit', status='pending', role=COALESCE(role,$3),
            reason=NULL, revision=revision+1, attempts=0,
            "nextAttemptAt"=NOW(), "deliveredAt"=NULL, "lastError"=NULL,
            "updatedAt"=NOW()
      WHERE "tenantId"=$1 AND "membershipRef"=$2
        AND NOT (action='admit' AND status='pending' AND "deliveredAt" IS NULL)`,
    [
      row.tenantId,
      growthInvitationRef(invitationId),
      invite.rows[0]?.role ?? row.role,
    ],
  );
  return convertToRelease(db, row, reason);
}

async function prepareAdmission(
  pool: Pool | PoolClient,
  row: SeatOutboxRow,
): Promise<
  | { ok: true; identity: BillingSeatIdentity }
  | { ok: false; reason: string }
> {
  if (row.sourceType === "invitation") {
    const invitation = await pool.query<{
      email: string;
      expiresAt: Date;
      acceptedAt: Date | null;
      revokedAt: Date | null;
    }>(
      `SELECT email, "expiresAt", "acceptedAt", "revokedAt"
         FROM "OrganizationInvitation"
        WHERE id=$1 AND "orgId"=$2`,
      [row.sourceId, row.tenantId],
    );
    const invite = invitation.rows[0];
    if (!invite) return { ok: false, reason: "local_membership_missing" };
    if (invite.acceptedAt) return { ok: false, reason: "invitation_accepted" };
    if (invite.revokedAt) return { ok: false, reason: "invitation_revoked" };
    if (new Date(invite.expiresAt).getTime() <= Date.now())
      return { ok: false, reason: "invitation_expired" };
    const email = invite.email.trim().toLowerCase();
    if (!email) return { ok: false, reason: "invitation_email_missing" };
    return { ok: true, identity: { email } };
  }
  const member = await pool.query(
    `SELECT 1 FROM "OrganizationMember" WHERE "orgId"=$1 AND "userId"=$2`,
    [row.tenantId, row.sourceId],
  );
  if (!member.rows[0]) return { ok: false, reason: "local_membership_missing" };
  try {
    return { ok: true, identity: await growthSeatIdentity(pool, row.sourceId) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 409)
      return { ok: false, reason: "member_identity_unavailable" };
    throw error;
  }
}

async function processOutboxRow(
  db: Pool | PoolClient,
  config: BillingServiceConfig,
  initial: SeatOutboxRow,
): Promise<GrowthSeatSyncOutcome> {
  let row = initial;
  let limitOutcome: { limit: string | null; used: string } | null = null;
  if (row.action === "admit") {
    let prepared: Awaited<ReturnType<typeof prepareAdmission>>;
    try {
      prepared = await prepareAdmission(db, row);
    } catch (error) {
      await markFailed(db, row, error);
      return { state: "error", error };
    }
    if (!prepared.ok) {
      const converted =
        (growthAcceptedInvitationId(row)
          ? await rollbackPendingAcceptanceDb(db, row, prepared.reason)
          : null) ?? (await convertToRelease(db, row, prepared.reason));
      if (!converted) return { state: "noop" };
      row = converted;
    } else {
      try {
        const result = await admitServiceSeat(db, config, row.tenantId, {
          membershipRef: row.membershipRef,
          identity: prepared.identity,
          status: row.status,
          role: row.role,
          metadata: row.metadata,
          revision: row.revision,
        });
        if (result.stale) return { state: "noop" };
        if (result.admitted) {
          await markDelivered(db, row);
          return { state: "admitted", replayed: result.replayed };
        }
        if (growthAcceptedInvitationId(row)) {
          const converted = await rollbackPendingAcceptanceDb(
            db,
            row,
            "admission_rejected",
          );
          if (converted) {
            limitOutcome = { limit: result.limit, used: result.used };
            row = converted;
          } else {
            await markLimitExceeded(db, row);
            return {
              state: "limit_exceeded",
              limit: result.limit,
              used: result.used,
            };
          }
        } else {
          await markLimitExceeded(db, row);
          return {
            state: "limit_exceeded",
            limit: result.limit,
            used: result.used,
          };
        }
      } catch (error) {
        await markFailed(db, row, error);
        return { state: "error", error };
      }
    }
  }
  try {
    const result = await releaseServiceSeat(config, row.tenantId, {
      membershipRef: row.membershipRef,
      reason: row.reason ?? "released",
      revision: row.revision,
    });
    if (result?.stale) {
      return limitOutcome
        ? { state: "limit_exceeded", ...limitOutcome }
        : { state: "noop" };
    }
    await markDelivered(db, row);
    if (limitOutcome)
      return { state: "limit_exceeded", ...limitOutcome };
    return {
      state: "released",
      replayed: result?.replayed ?? true,
      seatReleased: result?.seatReleased ?? false,
    };
  } catch (error) {
    await markFailed(db, row, error);
    if (limitOutcome) return { state: "limit_exceeded", ...limitOutcome };
    return { state: "error", error };
  }
}

async function processGrowthSeatRefLocked(
  pool: Pool,
  config: BillingServiceConfig,
  tenantId: string,
  membershipRef: string,
  options: { requireDue: boolean },
): Promise<GrowthSeatSyncOutcome> {
  return withGrowthSeatRefLock(pool, tenantId, membershipRef, async (db) => {
    const row = await loadOutboxRow(db, tenantId, membershipRef, true);
    if (!row || row.deliveredAt) return { state: "noop" };
    if (
      options.requireDue &&
      new Date(row.nextAttemptAt).getTime() > Date.now()
    )
      return { state: "noop" };
    return processOutboxRow(db, config, row);
  });
}

export async function settleGrowthSeatAdmission(
  pool: Pool,
  tenantId: string,
  membershipRef: string,
): Promise<GrowthSeatSyncOutcome> {
  const config = growthSeatConfig();
  if (!config) return { state: "noop" };
  return processGrowthSeatRefLocked(pool, config, tenantId, membershipRef, {
    requireDue: false,
  });
}

export async function rollbackGrowthPendingAcceptance(
  pool: Pool,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  await withGrowthSeatRefLock(pool, tenantId, membershipRef, async (db) => {
    const row = await loadOutboxRow(db, tenantId, membershipRef, true);
    if (!row) return;
    if (row.action === "admit") {
      const converted = await rollbackPendingAcceptanceDb(db, row, reason);
      if (converted) await processOutboxRow(db, config, converted);
      return;
    }
    if (!row.deliveredAt) await processOutboxRow(db, config, row);
  });
}

export async function compensateGrowthSeatAdmission(
  pool: Pool,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  await withGrowthSeatRefLock(pool, tenantId, membershipRef, async (db) => {
    const row = await loadOutboxRow(db, tenantId, membershipRef, true);
    if (!row) return;
    if (row.action === "release" && row.deliveredAt) return;
    const converted =
      row.action === "admit"
        ? await convertToRelease(db, row, reason)
        : row;
    if (!converted) return;
    await processOutboxRow(db, config, converted);
  });
}

export async function cancelGrowthSeatAdmission(
  pool: Pool,
  tenantId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  await withGrowthSeatRefLock(pool, tenantId, membershipRef, async (db) => {
    const row = await loadOutboxRow(db, tenantId, membershipRef, true);
    if (!row) return;
    if (row.action === "release" && row.deliveredAt) return;
    const converted =
      row.action === "admit"
        ? await convertToRelease(db, row, reason)
        : row;
    if (!converted) return;
    await processOutboxRow(db, config, converted);
  });
}

export async function processGrowthSeatOutbox(
  pool: Pool,
  options: { limit?: number; membershipRef?: string } = {},
): Promise<{ processed: number; outcomes: Array<{ tenantId: string; membershipRef: string; outcome: GrowthSeatSyncOutcome }> }> {
  const config = growthSeatConfig();
  if (!config) return { processed: 0, outcomes: [] };
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const rows = await pool.query<{ tenantId: string; membershipRef: string }>(
    `SELECT "tenantId", "membershipRef" FROM "BillingSeatOutbox"
      WHERE "deliveredAt" IS NULL AND "nextAttemptAt"<=NOW()
        AND ($2::text IS NULL OR "membershipRef"=$2)
      ORDER BY "nextAttemptAt", "createdAt"
      LIMIT $1`,
    [limit, options.membershipRef ?? null],
  );
  const outcomes: Array<{
    tenantId: string;
    membershipRef: string;
    outcome: GrowthSeatSyncOutcome;
  }> = [];
  for (const row of rows.rows) {
    const outcome = await processGrowthSeatRefLocked(
      pool,
      config,
      row.tenantId,
      row.membershipRef,
      { requireDue: true },
    );
    outcomes.push({
      tenantId: row.tenantId,
      membershipRef: row.membershipRef,
      outcome,
    });
  }
  return { processed: outcomes.length, outcomes };
}

export async function sweepGrowthExpiredInvitations(pool: Pool): Promise<number> {
  const config = growthSeatConfig();
  if (!config) return 0;
  const expired = await transaction(pool, async (tx) => {
    const rows = await tx.query<{ id: string; orgId: string }>(
      `SELECT id, "orgId" FROM "OrganizationInvitation"
        WHERE "acceptedAt" IS NULL AND "revokedAt" IS NULL
          AND "expiresAt" <= NOW()
        ORDER BY "expiresAt"
        LIMIT 200
        FOR UPDATE SKIP LOCKED`,
    );
    for (const invite of rows.rows) {
      await tx.query(
        `UPDATE "OrganizationInvitation"
            SET "revokedAt"=NOW(), "updatedAt"=NOW()
          WHERE id=$1 AND "acceptedAt" IS NULL AND "revokedAt" IS NULL`,
        [invite.id],
      );
      await enqueueGrowthSeatRelease(tx, {
        tenantId: invite.orgId,
        membershipRef: growthInvitationRef(invite.id),
        reason: "invitation_expired",
        sourceType: "invitation",
        sourceId: invite.id,
      });
    }
    return rows.rows;
  });
  if (expired.length > 0)
    await processGrowthSeatOutbox(pool, { limit: Math.min(500, expired.length + 10) });
  return expired.length;
}

export async function reconcileGrowthSeats(
  pool: Pool,
): Promise<{ expiredInvitations: number; processed: number }> {
  const expiredInvitations = await sweepGrowthExpiredInvitations(pool);
  const result = await processGrowthSeatOutbox(pool, { limit: 100 });
  return { expiredInvitations, processed: result.processed };
}

// Kept as a named wrapper for callers/tests that used the pre-outbox helper.
export async function admitGrowthSeat(
  pool: Pool,
  orgId: string,
  input: {
    membershipRef: string;
    status: "active" | "pending";
    role?: string | null;
    metadata?: Record<string, unknown>;
    sourceType?: GrowthSeatSourceType;
    sourceId?: string;
  },
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  await enqueueGrowthSeatAdmission(pool, {
    tenantId: orgId,
    membershipRef: input.membershipRef,
    status: input.status,
    role: input.role,
    metadata: input.metadata,
    sourceType: input.sourceType ?? "member",
    sourceId: input.sourceId ?? input.membershipRef,
  });
  const outcome = await settleGrowthSeatAdmission(pool, orgId, input.membershipRef);
  if (outcome.state !== "admitted" && outcome.state !== "noop") seatError(outcome);
}

export async function releaseGrowthSeat(
  pool: Pool,
  orgId: string,
  membershipRef: string,
  reason: string,
): Promise<void> {
  const config = growthSeatConfig();
  if (!config) return;
  await enqueueGrowthSeatRelease(pool, {
    tenantId: orgId,
    membershipRef,
    reason,
  });
  await processGrowthSeatOutbox(pool, { membershipRef });
}
