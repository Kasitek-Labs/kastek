import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingProduct,
  BillingSeatAdmissionInput,
  BillingSeatAdmissionResult,
  BillingSeatIdentity,
  BillingSeatMembershipSummary,
  BillingSeatReleaseInput,
  BillingSeatReleaseResult,
  BillingSeatSummary,
} from "@kasitek-labs/contracts";
import { currentSubscription } from "./subscriptions.js";
import { getPlanEntitlements, getPlanVersionById } from "./catalog.js";
import { transaction } from "./db.js";
import {
  bad,
  conflict,
  jsonObject,
  missing,
  optionalText,
  text,
} from "./util.js";

const SEAT_LIMIT_KEY = "platform.limit.seats";
const MICROS = 1_000_000n;

interface HolderRow {
  id: string;
  billing_account_id: string;
  identity_key: string;
  identity_kind: "ory" | "email";
  issuer: string | null;
  subject: string | null;
  email_normalized: string | null;
  status: "active" | "released";
}

interface MembershipRow {
  id: string;
  billing_account_id: string;
  seat_holder_id: string;
  product_key: string;
  tenant_id: string;
  membership_ref: string;
  status: "active" | "pending" | "released";
  role: string | null;
  email_normalized: string | null;
}

interface SeatRevisionRow {
  revision: string;
  action: "admit" | "release";
  membership_id: string | null;
}

function seatRevision(value: number | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || value < 1)
    bad("Seat revision must be a positive integer");
  return BigInt(value);
}

async function loadSeatRevision(
  client: PoolClient,
  product: BillingProduct,
  tenantId: string,
  membershipRef: string,
): Promise<SeatRevisionRow | null> {
  const result = await client.query<SeatRevisionRow>(
    `SELECT revision::text AS revision, action, membership_id
       FROM billing.seat_membership_revisions
      WHERE product_key=$1 AND tenant_id=$2 AND membership_ref=$3
      FOR UPDATE`,
    [product, tenantId, membershipRef],
  );
  return result.rows[0] ?? null;
}

async function recordSeatRevision(
  client: PoolClient,
  input: {
    billingAccountId: string;
    product: BillingProduct;
    tenantId: string;
    membershipRef: string;
    revision: bigint;
    action: "admit" | "release";
    membershipId: string | null;
  },
): Promise<void> {
  await client.query(
    `INSERT INTO billing.seat_membership_revisions(
       product_key, tenant_id, membership_ref, billing_account_id, revision,
       action, membership_id, updated_at
     ) VALUES($1,$2,$3,$4,$5,$6,$7,now())
     ON CONFLICT (product_key, tenant_id, membership_ref) DO UPDATE SET
       billing_account_id=EXCLUDED.billing_account_id,
       revision=EXCLUDED.revision,
       action=EXCLUDED.action,
       membership_id=EXCLUDED.membership_id,
       updated_at=now()`,
    [
      input.product,
      input.tenantId,
      input.membershipRef,
      input.billingAccountId,
      input.revision.toString(),
      input.action,
      input.membershipId,
    ],
  );
}

const HOLDER_COLUMNS = `id, billing_account_id, identity_key, identity_kind,
  issuer, subject, email_normalized, status`;
const MEMBERSHIP_COLUMNS = `id, billing_account_id, seat_holder_id, product_key,
  tenant_id, membership_ref, status, role, email_normalized`;

function mergeValue(existing: unknown, next: unknown): unknown {
  if (typeof existing === "boolean" && typeof next === "boolean")
    return existing || next;
  if (
    typeof existing === "number" &&
    typeof next === "number" &&
    Number.isFinite(existing) &&
    Number.isFinite(next)
  )
    return Math.max(existing, next);
  if (typeof existing === "string" && typeof next === "string")
    return existing.length >= next.length ? existing : next;
  return next;
}

function parseLimitValue(raw: unknown): bigint | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 0) return 0n;
    return BigInt(Math.trunc(raw));
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) return BigInt(trimmed);
  if (/^\d+\.0+$/.test(trimmed)) return BigInt(trimmed.split(".")[0]!);
  const parsed = Number(trimmed);
  if (trimmed !== "" && Number.isFinite(parsed) && parsed >= 0)
    return BigInt(Math.trunc(parsed));
  return 0n;
}

function remaining(limit: bigint | null, used: bigint): string | null {
  if (limit === null) return null;
  const left = limit - used;
  return (left > 0n ? left : 0n).toString();
}

async function resolveSeatLimit(
  client: PoolClient,
  billingAccountId: string,
): Promise<bigint | null> {
  const capability = await client.query<{ key: string }>(
    `SELECT key FROM billing.capabilities
      WHERE key=$1 AND active=true AND kind='limit'`,
    [SEAT_LIMIT_KEY],
  );
  if (!capability.rows[0]) return null;

  const subscription = await currentSubscription(
    client,
    billingAccountId,
    "kasitek",
  );
  const plan = subscription
    ? await getPlanVersionById(client, subscription.plan_version_id)
    : null;
  const values = new Map<string, unknown>();
  if (plan) {
    for (const item of await getPlanEntitlements(client, plan.id)) {
      if (item.key === SEAT_LIMIT_KEY)
        values.set(item.key, mergeValue(values.get(item.key), item.value));
    }
  }
  const grants = await client.query<{
    key: string;
    value: unknown;
    source: string;
  }>(
    `SELECT key, value, source FROM billing.account_grants
      WHERE billing_account_id=$1 AND key=$2 AND starts_at<=now()
        AND (ends_at IS NULL OR ends_at>now())
      ORDER BY CASE WHEN source='MANUAL' THEN 2 ELSE 1 END, created_at`,
    [billingAccountId, SEAT_LIMIT_KEY],
  );
  for (const item of grants.rows) {
    if (item.source === "MANUAL") values.set(item.key, item.value);
    else values.set(item.key, mergeValue(values.get(item.key), item.value));
  }
  const parsed = parseLimitValue(values.get(SEAT_LIMIT_KEY));
  // No current subscription or plan means no paid/free seat allowance. A
  // MANUAL override may still grant a positive limit explicitly.
  if (parsed === null && !values.has(SEAT_LIMIT_KEY)) return 0n;
  return parsed;
}

async function countActiveSeats(
  client: PoolClient,
  billingAccountId: string,
): Promise<bigint> {
  const result = await client.query<{ used: string }>(
    `SELECT COUNT(*)::text AS used
       FROM billing.seat_holders
      WHERE billing_account_id=$1 AND status='active'`,
    [billingAccountId],
  );
  return BigInt(result.rows[0]?.used ?? "0");
}

function normalizeEmail(value: string | null | undefined): string | null {
  const email = optionalText(value, 320);
  if (!email) return null;
  const normalized = email.toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalized))
    bad("Seat email is invalid");
  return normalized;
}

interface NormalizedIdentity {
  issuer: string | null;
  subject: string | null;
  email: string | null;
  identityKey: string;
  identityKind: "ory" | "email";
}

function normalizeIdentity(input: BillingSeatIdentity): NormalizedIdentity {
  const issuer = optionalText(input.issuer, 512);
  const subject = optionalText(input.subject, 512);
  const email = normalizeEmail(input.email);
  if (Boolean(issuer) !== Boolean(subject))
    bad("Seat issuer and subject must be provided together");
  if (issuer && subject)
    return {
      issuer,
      subject,
      email,
      identityKey: `ory:${issuer}:${subject}`,
      identityKind: "ory",
    };
  if (!email) bad("Seat identity requires verified issuer/subject or email");
  return {
    issuer: null,
    subject: null,
    email,
    identityKey: `email:${email}`,
    identityKind: "email",
  };
}

function sameIdentity(holder: HolderRow, identity: NormalizedIdentity): boolean {
  if (
    identity.issuer &&
    identity.subject &&
    holder.issuer &&
    holder.subject &&
    (identity.issuer !== holder.issuer || identity.subject !== holder.subject)
  )
    return false;
  if (
    identity.email &&
    holder.email_normalized &&
    identity.email !== holder.email_normalized
  )
    return false;
  if (
    identity.issuer &&
    identity.subject &&
    !holder.issuer &&
    holder.email_normalized &&
    identity.email &&
    holder.email_normalized !== identity.email
  )
    return false;
  return true;
}

async function findHolder(
  client: PoolClient,
  billingAccountId: string,
  identity: NormalizedIdentity,
): Promise<HolderRow | null> {
  const byKey = await client.query<HolderRow>(
    `SELECT ${HOLDER_COLUMNS} FROM billing.seat_holders
      WHERE billing_account_id=$1 AND identity_key=$2
      LIMIT 1`,
    [billingAccountId, identity.identityKey],
  );
  let byEmail: HolderRow | null = null;
  if (identity.email) {
    const email = await client.query<HolderRow>(
      `SELECT ${HOLDER_COLUMNS} FROM billing.seat_holders
        WHERE billing_account_id=$1 AND email_normalized=$2
        LIMIT 1`,
      [billingAccountId, identity.email],
    );
    byEmail = email.rows[0] ?? null;
  }
  const byKeyRow = byKey.rows[0] ?? null;
  if (byKeyRow && byEmail && byKeyRow.id !== byEmail.id)
    conflict(
      "Seat identity conflicts with an existing member on this billing account",
    );
  const holder = byKeyRow ?? byEmail;
  if (!holder) return null;
  if (!sameIdentity(holder, identity))
    conflict(
      "Seat identity conflicts with an existing member on this billing account",
    );
  return holder;
}

async function upgradeHolderIdentity(
  client: PoolClient,
  holder: HolderRow,
  identity: NormalizedIdentity,
): Promise<HolderRow> {
  const issuer = holder.issuer ?? identity.issuer;
  const subject = holder.subject ?? identity.subject;
  const email = holder.email_normalized ?? identity.email;
  const kind: "ory" | "email" = issuer && subject ? "ory" : "email";
  const key = issuer && subject ? `ory:${issuer}:${subject}` : `email:${email}`;
  if (
    key === holder.identity_key &&
    issuer === holder.issuer &&
    subject === holder.subject &&
    email === holder.email_normalized &&
    kind === holder.identity_kind
  )
    return holder;
  const updated = await client.query<HolderRow>(
    `UPDATE billing.seat_holders
        SET identity_key=$2, identity_kind=$3, issuer=$4, subject=$5,
            email_normalized=$6, updated_at=now()
      WHERE id=$1
      RETURNING ${HOLDER_COLUMNS}`,
    [holder.id, key, kind, issuer, subject, email],
  );
  return updated.rows[0]!;
}

async function holderHasActiveMemberships(
  client: PoolClient,
  holderId: string,
): Promise<boolean> {
  const result = await client.query<{ exists: boolean }>(
    `SELECT EXISTS(
       SELECT 1 FROM billing.seat_memberships
        WHERE seat_holder_id=$1 AND status IN ('active','pending')
     ) AS exists`,
    [holderId],
  );
  return result.rows[0]?.exists === true;
}

function membershipResult(
  holder: HolderRow,
  membership: MembershipRow,
  limit: bigint | null,
  used: bigint,
  replayed: boolean,
): BillingSeatAdmissionResult {
  return {
    admitted: true,
    replayed,
    seatId: holder.id,
    identityKey: holder.identity_key,
    membershipId: membership.id,
    status: membership.status,
    limit: limit === null ? null : limit.toString(),
    used: used.toString(),
    remaining: remaining(limit, used),
    rejectionReason: null,
  };
}

export interface AdmitSeatInput extends BillingSeatAdmissionInput {
  billingAccountId: string;
  product: BillingProduct;
}

export async function admitSeat(
  pool: Pool,
  input: AdmitSeatInput,
): Promise<BillingSeatAdmissionResult> {
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const membershipRef = text(input.membershipRef, "Membership reference", 240);
  const status = input.status;
  if (status !== "active" && status !== "pending")
    bad("Seat membership status must be active or pending");
  const role = optionalText(input.role, 120);
  const metadata = jsonObject(input.metadata);
  const identity = normalizeIdentity(input.identity ?? {});
  const revision = seatRevision(input.revision);

  return transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`seat-admission:${input.billingAccountId}`],
    );
    const limit = await resolveSeatLimit(client, input.billingAccountId);
    const existing = await client.query<MembershipRow>(
      `SELECT ${MEMBERSHIP_COLUMNS} FROM billing.seat_memberships
        WHERE product_key=$1 AND tenant_id=$2 AND membership_ref=$3
        FOR UPDATE`,
      [input.product, tenantId, membershipRef],
    );
    const existingRow = existing.rows[0] ?? null;
    if (
      existingRow &&
      existingRow.billing_account_id !== input.billingAccountId
    )
      conflict("Seat membership reference belongs to another billing account");
    const heldRevision =
      revision === null
        ? null
        : await loadSeatRevision(
            client,
            input.product,
            tenantId,
            membershipRef,
          );
    if (revision !== null && heldRevision) {
      const stored = BigInt(heldRevision.revision);
      if (stored > revision) {
        const usedNow = await countActiveSeats(
          client,
          input.billingAccountId,
        );
        return {
          admitted: false,
          replayed: false,
          stale: true,
          seatId: existingRow?.seat_holder_id ?? null,
          identityKey: identity.identityKey,
          membershipId: existingRow?.id ?? null,
          status: existingRow?.status ?? null,
          limit: limit === null ? null : limit.toString(),
          used: usedNow.toString(),
          remaining: remaining(limit, usedNow),
          rejectionReason: null,
        } satisfies BillingSeatAdmissionResult;
      }
      if (stored === revision && heldRevision.action !== "admit")
        conflict("Seat membership revision was already used for release");
    }

    let holder: HolderRow | null = null;
    if (existingRow) {
      const holderRows = await client.query<HolderRow>(
        `SELECT ${HOLDER_COLUMNS} FROM billing.seat_holders
          WHERE id=$1 FOR UPDATE`,
        [existingRow.seat_holder_id],
      );
      holder = holderRows.rows[0] ?? null;
      if (!holder) missing("Seat holder not found");
      if (!sameIdentity(holder, identity))
        conflict(
          "Seat membership reference is already assigned to another member",
        );
    } else {
      holder = await findHolder(client, input.billingAccountId, identity);
    }

    if (!holder) {
      const usedBefore = await countActiveSeats(client, input.billingAccountId);
      if (limit !== null && usedBefore >= limit) {
        return {
          admitted: false,
          replayed: false,
          seatId: null,
          identityKey: identity.identityKey,
          membershipId: null,
          status: null,
          limit: limit.toString(),
          used: usedBefore.toString(),
          remaining: "0",
          rejectionReason: "limit_exceeded",
        } satisfies BillingSeatAdmissionResult;
      }
      const holderId = `seat_${randomUUID()}`;
      const inserted = await client.query<HolderRow>(
        `INSERT INTO billing.seat_holders(
           id, billing_account_id, identity_key, identity_kind, issuer, subject,
           email_normalized, status, metadata
         ) VALUES($1,$2,$3,$4,$5,$6,$7,'active',$8)
         RETURNING ${HOLDER_COLUMNS}`,
        [
          holderId,
          input.billingAccountId,
          identity.identityKey,
          identity.identityKind,
          identity.issuer,
          identity.subject,
          identity.email,
          JSON.stringify(metadata),
        ],
      );
      holder = inserted.rows[0]!;
    } else {
      if (holder.status === "released") {
        // Reactivation needs a slot unless another active membership already
        // keeps this holder counted (impossible while released, kept explicit).
        const usedBefore = await countActiveSeats(client, input.billingAccountId);
        if (limit !== null && usedBefore >= limit) {
          return {
            admitted: false,
            replayed: false,
            seatId: null,
            identityKey: identity.identityKey,
            membershipId: null,
            status: null,
            limit: limit.toString(),
            used: usedBefore.toString(),
            remaining: "0",
            rejectionReason: "limit_exceeded",
          } satisfies BillingSeatAdmissionResult;
        }
        const reactivated = await client.query<HolderRow>(
          `UPDATE billing.seat_holders
              SET status='active', metadata=metadata || $2::jsonb, updated_at=now()
            WHERE id=$1
            RETURNING ${HOLDER_COLUMNS}`,
          [holder.id, JSON.stringify(metadata)],
        );
        holder = reactivated.rows[0]!;
      }
      holder = await upgradeHolderIdentity(client, holder, identity);
    }

    const existingMembership = existingRow;
    if (existingMembership) {
      if (existingMembership.status === status && existingMembership.seat_holder_id === holder.id) {
        if (revision !== null)
          await recordSeatRevision(client, {
            billingAccountId: input.billingAccountId,
            product: input.product,
            tenantId,
            membershipRef,
            revision,
            action: "admit",
            membershipId: existingMembership.id,
          });
        const usedNow = await countActiveSeats(client, input.billingAccountId);
        return membershipResult(holder, existingMembership, limit, usedNow, true);
      }
      const updated = await client.query<MembershipRow>(
        `UPDATE billing.seat_memberships
            SET seat_holder_id=$2, status=$3, role=$4, email_normalized=$5,
                metadata=metadata || $6::jsonb, released_at=NULL,
                release_reason=NULL, updated_at=now()
          WHERE id=$1
          RETURNING ${MEMBERSHIP_COLUMNS}`,
        [
          existingMembership.id,
          holder.id,
          status,
          role,
          identity.email,
          JSON.stringify(metadata),
        ],
      );
      // If the membership moved off an old holder, release the old holder when
      // no other product membership keeps it active.
      if (existingMembership.seat_holder_id !== holder.id) {
        const oldHas = await holderHasActiveMemberships(
          client,
          existingMembership.seat_holder_id,
        );
        if (!oldHas)
          await client.query(
            `UPDATE billing.seat_holders SET status='released', updated_at=now() WHERE id=$1`,
            [existingMembership.seat_holder_id],
          );
      }
      if (revision !== null)
        await recordSeatRevision(client, {
          billingAccountId: input.billingAccountId,
          product: input.product,
          tenantId,
          membershipRef,
          revision,
          action: "admit",
          membershipId: updated.rows[0]!.id,
        });
      const usedNow = await countActiveSeats(client, input.billingAccountId);
      return membershipResult(holder, updated.rows[0]!, limit, usedNow, false);
    }

    const membershipId = `smem_${randomUUID()}`;
    const inserted = await client.query<MembershipRow>(
      `INSERT INTO billing.seat_memberships(
         id, billing_account_id, seat_holder_id, product_key, tenant_id,
         membership_ref, status, role, email_normalized, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING ${MEMBERSHIP_COLUMNS}`,
      [
        membershipId,
        input.billingAccountId,
        holder.id,
        input.product,
        tenantId,
        membershipRef,
        status,
        role,
        identity.email,
        JSON.stringify(metadata),
      ],
    );
    if (revision !== null)
      await recordSeatRevision(client, {
        billingAccountId: input.billingAccountId,
        product: input.product,
        tenantId,
        membershipRef,
        revision,
        action: "admit",
        membershipId: inserted.rows[0]!.id,
      });
    const usedNow = await countActiveSeats(client, input.billingAccountId);
    return membershipResult(holder, inserted.rows[0]!, limit, usedNow, false);
  });
}

export interface ReleaseSeatInput extends BillingSeatReleaseInput {
  billingAccountId: string;
  product: BillingProduct;
}

export async function releaseSeat(
  pool: Pool,
  input: ReleaseSeatInput,
): Promise<BillingSeatReleaseResult> {
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const membershipRef = text(input.membershipRef, "Membership reference", 240);
  const reason = optionalText(input.reason, 240);
  const revision = seatRevision(input.revision);

  return transaction(pool, async (client) => {
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`seat-admission:${input.billingAccountId}`],
    );
    const limit = await resolveSeatLimit(client, input.billingAccountId);
    const existing = await client.query<MembershipRow>(
      `SELECT ${MEMBERSHIP_COLUMNS} FROM billing.seat_memberships
        WHERE product_key=$1 AND tenant_id=$2 AND membership_ref=$3
        FOR UPDATE`,
      [input.product, tenantId, membershipRef],
    );
    const row = existing.rows[0] ?? null;
    if (
      row &&
      row.billing_account_id !== input.billingAccountId
    )
      conflict("Seat membership reference belongs to another billing account");
    const heldRevision =
      revision === null
        ? null
        : await loadSeatRevision(
            client,
            input.product,
            tenantId,
            membershipRef,
          );
    if (revision !== null && heldRevision) {
      const stored = BigInt(heldRevision.revision);
      if (stored > revision) {
        const usedNow = await countActiveSeats(
          client,
          input.billingAccountId,
        );
        return {
          released: false,
          replayed: false,
          stale: true,
          seatId: row?.seat_holder_id ?? null,
          membershipId: row?.id ?? null,
          membershipStatus: row?.status ?? "released",
          seatReleased: false,
          limit: limit === null ? null : limit.toString(),
          used: usedNow.toString(),
          remaining: remaining(limit, usedNow),
        } satisfies BillingSeatReleaseResult;
      }
      if (stored === revision && heldRevision.action !== "release")
        conflict("Seat membership revision was already used for admission");
    }
    if (!row) {
      if (revision !== null)
        await recordSeatRevision(client, {
          billingAccountId: input.billingAccountId,
          product: input.product,
          tenantId,
          membershipRef,
          revision,
          action: "release",
          membershipId: null,
        });
      const usedNow = await countActiveSeats(client, input.billingAccountId);
      return {
        released: false,
        replayed: true,
        seatId: null,
        membershipId: null,
        membershipStatus: "released",
        seatReleased: false,
        limit: limit === null ? null : limit.toString(),
        used: usedNow.toString(),
        remaining: remaining(limit, usedNow),
      };
    }
    if (row.status === "released") {
      if (revision !== null)
        await recordSeatRevision(client, {
          billingAccountId: input.billingAccountId,
          product: input.product,
          tenantId,
          membershipRef,
          revision,
          action: "release",
          membershipId: row.id,
        });
      const usedNow = await countActiveSeats(client, input.billingAccountId);
      return {
        released: false,
        replayed: true,
        seatId: row.seat_holder_id,
        membershipId: row.id,
        membershipStatus: "released",
        seatReleased: false,
        limit: limit === null ? null : limit.toString(),
        used: usedNow.toString(),
        remaining: remaining(limit, usedNow),
      };
    }
    await client.query(
      `UPDATE billing.seat_memberships
          SET status='released', released_at=now(), release_reason=$2,
              updated_at=now()
        WHERE id=$1`,
      [row.id, reason],
    );
    const stillActive = await holderHasActiveMemberships(
      client,
      row.seat_holder_id,
    );
    let seatReleased = false;
    if (!stillActive) {
      await client.query(
        `UPDATE billing.seat_holders SET status='released', updated_at=now()
          WHERE id=$1`,
        [row.seat_holder_id],
      );
      seatReleased = true;
    }
    if (revision !== null)
      await recordSeatRevision(client, {
        billingAccountId: input.billingAccountId,
        product: input.product,
        tenantId,
        membershipRef,
        revision,
        action: "release",
        membershipId: row.id,
      });
    const usedNow = await countActiveSeats(client, input.billingAccountId);
    return {
      released: true,
      replayed: false,
      seatId: row.seat_holder_id,
      membershipId: row.id,
      membershipStatus: "released",
      seatReleased,
      limit: limit === null ? null : limit.toString(),
      used: usedNow.toString(),
      remaining: remaining(limit, usedNow),
    };
  });
}

export async function seatSummary(
  pool: Pool,
  billingAccountId: string,
  product?: BillingProduct,
  tenantId?: string,
): Promise<BillingSeatSummary> {
  return transaction(pool, async (client) => {
    const limit = await resolveSeatLimit(client, billingAccountId);
    const used = await countActiveSeats(client, billingAccountId);
    const filters = ["m.billing_account_id=$1", "m.status IN ('active','pending')"];
    const params: unknown[] = [billingAccountId];
    if (product) {
      params.push(product);
      filters.push(`m.product_key=$${params.length}`);
    }
    if (tenantId) {
      params.push(tenantId);
      filters.push(`m.tenant_id=$${params.length}`);
    }
    const rows = await client.query<{
      id: string;
      membership_ref: string;
      product_key: string;
      tenant_id: string;
      status: "active" | "pending";
      role: string | null;
      seat_holder_id: string;
      identity_key: string;
      identity_kind: "ory" | "email";
      email_normalized: string | null;
    }>(
      `SELECT m.id, m.membership_ref, m.product_key, m.tenant_id, m.status,
              m.role, m.seat_holder_id, h.identity_key, h.identity_kind,
              h.email_normalized
         FROM billing.seat_memberships m
         JOIN billing.seat_holders h ON h.id=m.seat_holder_id
        WHERE ${filters.join(" AND ")}
        ORDER BY m.created_at ASC
        LIMIT 500`,
      params,
    );
    const memberships: BillingSeatMembershipSummary[] = rows.rows.map((row) => ({
      membershipId: row.id,
      membershipRef: row.membership_ref,
      product: row.product_key,
      tenantId: row.tenant_id,
      status: row.status,
      role: row.role,
      seatId: row.seat_holder_id,
      identityKey: row.identity_key,
      identityKind: row.identity_kind,
      email: row.email_normalized,
    }));
    return {
      limit: limit === null ? null : limit.toString(),
      used: used.toString(),
      remaining: remaining(limit, used),
      memberships,
    };
  });
}
