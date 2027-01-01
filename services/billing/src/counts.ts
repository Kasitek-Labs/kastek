import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingCountAdmissionInput,
  BillingCountAdmissionResult,
  BillingCountCommitInput,
  BillingCountCommitResult,
  BillingCountReleaseInput,
  BillingCountReleaseResult,
  BillingProduct,
} from "@kasitek-labs/contracts";
import { currentSubscription } from "./subscriptions.js";
import { getPlanEntitlements, getPlanVersionById } from "./catalog.js";
import { transaction } from "./db.js";
import {
  bad,
  bigValue,
  conflict,
  iso,
  jsonObject,
  missing,
  optionalText,
  text,
} from "./util.js";

interface CountReservationRow {
  id: string;
  billing_account_id: string;
  product_key: string;
  tenant_id: string;
  workspace_id: string | null;
  meter_key: string;
  quantity: string;
  idempotency_key: string;
  usage_idempotency_key: string;
  reference: string | null;
  status: "pending" | "committed" | "released";
  reset_policy: "none" | "daily" | "monthly";
  scope: "org" | "workspace";
  period_start: Date;
  period_end: Date | null;
  usage_event_id: string | null;
  metadata: unknown;
}

interface CountMeterRow {
  key: string;
  product: string;
  kind: string;
  scope: "org" | "workspace";
  reset_policy: "none" | "daily" | "monthly";
  enforcement: string;
}

const RESERVATION_COLUMNS = `id, billing_account_id, product_key, tenant_id,
  workspace_id, meter_key, quantity::text, idempotency_key,
  usage_idempotency_key, reference, status, reset_policy, scope, period_start,
  period_end, usage_event_id, metadata`;

const MICROS = 1_000_000n;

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

function decimalMicros(value: string): bigint {
  const normalized = value.trim();
  const match = /^(-?)(\d+)(?:\.(\d{1,6}))?$/.exec(normalized);
  if (!match) return 0n;
  const sign = match[1] === "-" ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const fraction = BigInt((match[3] ?? "").padEnd(6, "0"));
  return sign * (whole * MICROS + fraction);
}

function microsWire(value: bigint): string {
  const sign = value < 0n ? "-" : "";
  const absolute = value < 0n ? -value : value;
  const whole = absolute / MICROS;
  const fraction = (absolute % MICROS).toString().padStart(6, "0").replace(/0+$/, "");
  return `${sign}${whole}${fraction ? `.${fraction}` : ""}`;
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

/**
 * The catalog publishes the web-search meter as `web_search` while its monthly
 * limit is `limit.web_search_monthly`. Other hard-limit meters use the
 * conventional `limit.<meterKey>` key.
 */
function limitKeyForMeter(meterKey: string): string {
  if (meterKey === "web_search") return "limit.web_search_monthly";
  return `limit.${meterKey}`;
}

async function loadCountMeter(
  client: PoolClient,
  product: BillingProduct,
  meterKey: string,
): Promise<CountMeterRow> {
  const result = await client.query<CountMeterRow>(
    `SELECT key, product, kind, scope, reset_policy, enforcement
       FROM billing.capabilities
      WHERE key=$1 AND active=true AND (product=$2 OR product='platform')`,
    [meterKey, product],
  );
  const meter = result.rows[0];
  if (
    !meter ||
    meter.kind !== "meter" ||
    meter.enforcement !== "hard_limit"
  )
    bad("Meter is not a published hard-limit quota");
  return meter;
}

async function resolveCountLimit(
  client: PoolClient,
  billingAccountId: string,
  product: BillingProduct,
  limitKey: string,
): Promise<bigint | null> {
  const subscription = await currentSubscription(client, billingAccountId, "kasitek");
  const plan = subscription
    ? await getPlanVersionById(client, subscription.plan_version_id)
    : null;
  const capabilities = await client.query<{ key: string }>(
    `SELECT key FROM billing.capabilities
      WHERE active=true AND (product=$1 OR product='platform')`,
    [product],
  );
  const allowedKeys = new Set(capabilities.rows.map((row) => row.key));
  if (!allowedKeys.has(limitKey)) return null;

  const values = new Map<string, unknown>();
  if (plan) {
    for (const item of await getPlanEntitlements(client, plan.id)) {
      if (allowedKeys.has(item.key))
        values.set(item.key, mergeValue(values.get(item.key), item.value));
    }
  }
  const grants = await client.query<{
    key: string;
    value: unknown;
    source: string;
  }>(
    `SELECT key, value, source FROM billing.account_grants
      WHERE billing_account_id=$1 AND starts_at<=now()
        AND (ends_at IS NULL OR ends_at>now())
      ORDER BY CASE WHEN source='MANUAL' THEN 2 ELSE 1 END, created_at`,
    [billingAccountId],
  );
  for (const item of grants.rows) {
    if (!allowedKeys.has(item.key)) continue;
    if (item.source === "MANUAL") values.set(item.key, item.value);
    else values.set(item.key, mergeValue(values.get(item.key), item.value));
  }
  return parseLimitValue(values.get(limitKey));
}

async function currentPeriod(
  client: PoolClient,
  resetPolicy: CountMeterRow["reset_policy"],
): Promise<{ periodStart: Date; periodEnd: Date | null }> {
  const result = await client.query<{
    period_start: Date;
    period_end: Date | null;
  }>(
    `SELECT
       CASE $1::text
         WHEN 'monthly' THEN date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
         WHEN 'daily' THEN date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
         ELSE now()
       END AS period_start,
       CASE $1::text
         WHEN 'monthly' THEN (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '1 month') AT TIME ZONE 'UTC'
         WHEN 'daily' THEN (date_trunc('day', now() AT TIME ZONE 'UTC') + interval '1 day') AT TIME ZONE 'UTC'
         ELSE NULL
       END AS period_end`,
    [resetPolicy],
  );
  return {
    periodStart: result.rows[0]!.period_start,
    periodEnd: result.rows[0]!.period_end,
  };
}

interface CountScope {
  billingAccountId: string;
  product: BillingProduct;
  meterKey: string;
  workspaceId: string | null;
  scope: "org" | "workspace";
  resetPolicy: CountMeterRow["reset_policy"];
  periodStart: Date;
  periodEnd: Date | null;
}

async function countTotals(
  client: PoolClient,
  scope: CountScope,
): Promise<{ used: bigint; pending: bigint }> {
  const usageValues: unknown[] = [
    scope.billingAccountId,
    scope.product,
    scope.meterKey,
  ];
  const usageConditions = [
    "billing_account_id=$1",
    "product=$2",
    "meter_key=$3",
  ];
  if (scope.scope === "workspace") {
    usageValues.push(scope.workspaceId);
    usageConditions.push(`workspace_id IS NOT DISTINCT FROM $${usageValues.length}`);
  }
  if (scope.resetPolicy !== "none") {
    usageValues.push(scope.periodStart);
    usageConditions.push(`occurred_at >= $${usageValues.length}`);
    if (scope.periodEnd) {
      usageValues.push(scope.periodEnd);
      usageConditions.push(`occurred_at < $${usageValues.length}`);
    }
  }
  const used = await client.query<{ used: string }>(
    `SELECT trim_scale(COALESCE(SUM(quantity),0))::text AS used
       FROM billing.usage_events
      WHERE ${usageConditions.join(" AND ")}`,
    usageValues,
  );

  const pendingValues: unknown[] = [
    scope.billingAccountId,
    scope.product,
    scope.meterKey,
  ];
  const pendingConditions = [
    "billing_account_id=$1",
    "product_key=$2",
    "meter_key=$3",
    "status='pending'",
  ];
  if (scope.scope === "workspace") {
    pendingValues.push(scope.workspaceId);
    pendingConditions.push(`workspace_id IS NOT DISTINCT FROM $${pendingValues.length}`);
  }
  if (scope.resetPolicy !== "none") {
    pendingValues.push(scope.periodStart);
    pendingConditions.push(`period_start=$${pendingValues.length}`);
    pendingValues.push(scope.periodEnd);
    pendingConditions.push(
      `period_end IS NOT DISTINCT FROM $${pendingValues.length}`,
    );
  }
  const pending = await client.query<{ pending: string }>(
    `SELECT COALESCE(SUM(quantity),0)::text AS pending
       FROM billing.count_reservations
      WHERE ${pendingConditions.join(" AND ")}`,
    pendingValues,
  );

  return {
    used: decimalMicros(used.rows[0]?.used ?? "0"),
    pending: decimalMicros(pending.rows[0]?.pending ?? "0"),
  };
}

function lockKey(scope: {
  billingAccountId: string;
  product: BillingProduct;
  meterKey: string;
  workspaceId: string | null;
  scope: "org" | "workspace";
}): string {
  return `count-admission:${scope.billingAccountId}:${scope.product}:${scope.meterKey}:${
    scope.scope === "workspace" ? (scope.workspaceId ?? "") : "*"
  }`;
}

function remainingMicros(
  limit: bigint | null,
  used: bigint,
  pending: bigint,
): bigint | null {
  if (limit === null) return null;
  const available = limit * MICROS - used - pending;
  return available > 0n ? available : 0n;
}

function admissionResult(
  row: CountReservationRow,
  limit: bigint | null,
  totals: { used: bigint; pending: bigint },
  replayed: boolean,
): BillingCountAdmissionResult {
  return {
    admitted: row.status === "pending" || row.status === "committed",
    replayed,
    reservationId: row.id,
    status: row.status,
    meterKey: row.meter_key,
    quantity: row.quantity,
    limit: limit === null ? null : limit.toString(),
    used: microsWire(totals.used),
    pending: microsWire(totals.pending),
    remaining:
      limit === null
        ? null
        : microsWire(remainingMicros(limit, totals.used, totals.pending) ?? 0n),
    periodStart: iso(row.period_start)!,
    periodEnd: iso(row.period_end),
    rejectionReason: null,
  };
}

export interface ReserveCountInput extends BillingCountAdmissionInput {
  billingAccountId: string;
  product: BillingProduct;
}

export async function reserveCount(
  pool: Pool,
  input: ReserveCountInput,
): Promise<BillingCountAdmissionResult> {
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const meterKey = text(input.meterKey, "Meter key", 120);
  const quantity = bigValue(
    input.quantity,
    "Count quantity",
    1n,
    9_007_199_254_740_991n,
  );
  const idempotencyKey = text(input.idempotencyKey, "Count idempotency key", 240);
  const usageIdempotencyKey = text(
    input.usageIdempotencyKey ?? idempotencyKey,
    "Count usage idempotency key",
    240,
  );
  const workspaceId = optionalText(input.workspaceId, 256);
  const reference = optionalText(input.reference, 240);
  const metadata = jsonObject(input.metadata);

  return transaction(pool, async (client) => {
    const meter = await loadCountMeter(client, input.product, meterKey);
    const lock = lockKey({
      billingAccountId: input.billingAccountId,
      product: input.product,
      meterKey,
      workspaceId,
      scope: meter.scope,
    });
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [lock],
    );

    const existing = await client.query<CountReservationRow>(
      `SELECT ${RESERVATION_COLUMNS}
         FROM billing.count_reservations
        WHERE idempotency_key=$1`,
      [idempotencyKey],
    );
    if (existing.rows[0]) {
      const row = existing.rows[0];
      if (
        row.billing_account_id !== input.billingAccountId ||
        row.product_key !== input.product ||
        row.tenant_id !== tenantId ||
        row.meter_key !== meterKey ||
        row.workspace_id !== workspaceId ||
        BigInt(row.quantity) !== quantity ||
        row.usage_idempotency_key !== usageIdempotencyKey
      )
        conflict(
          "Count reservation idempotency key is already used with different details",
        );
      const limit = await resolveCountLimit(
        client,
        input.billingAccountId,
        input.product,
        limitKeyForMeter(meterKey),
      );
      const totals = await countTotals(client, {
        billingAccountId: input.billingAccountId,
        product: input.product,
        meterKey,
        workspaceId: row.workspace_id,
        scope: row.scope,
        resetPolicy: row.reset_policy,
        periodStart: row.period_start,
        periodEnd: row.period_end,
      });
      return admissionResult(row, limit, totals, true);
    }

    const period = await currentPeriod(client, meter.reset_policy);
    const limit = await resolveCountLimit(
      client,
      input.billingAccountId,
      input.product,
      limitKeyForMeter(meterKey),
    );
    const scope: CountScope = {
      billingAccountId: input.billingAccountId,
      product: input.product,
      meterKey,
      workspaceId,
      scope: meter.scope,
      resetPolicy: meter.reset_policy,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
    };
    const totals = await countTotals(client, scope);
    const requested = quantity * MICROS;
    const limitMicros = limit === null ? null : limit * MICROS;
    if (limitMicros !== null && totals.used + totals.pending + requested > limitMicros) {
      return {
        admitted: false,
        replayed: false,
        reservationId: null,
        status: null,
        meterKey,
        quantity: quantity.toString(),
        limit: limit!.toString(),
        used: microsWire(totals.used),
        pending: microsWire(totals.pending),
        remaining: microsWire(remainingMicros(limit, totals.used, totals.pending) ?? 0n),
        periodStart: iso(period.periodStart)!,
        periodEnd: iso(period.periodEnd),
        rejectionReason: "limit_exceeded",
      };
    }

    const reservationId = `cnt_${randomUUID()}`;
    await client.query(
      `INSERT INTO billing.count_reservations(
         id, billing_account_id, product_key, tenant_id, workspace_id,
         meter_key, quantity, idempotency_key, usage_idempotency_key,
         reference, status, reset_policy, scope, period_start, period_end, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11,$12,$13,$14,$15)`,
      [
        reservationId,
        input.billingAccountId,
        input.product,
        tenantId,
        workspaceId,
        meterKey,
        quantity.toString(),
        idempotencyKey,
        usageIdempotencyKey,
        reference,
        meter.reset_policy,
        meter.scope,
        period.periodStart,
        period.periodEnd,
        JSON.stringify(metadata),
      ],
    );
    const pendingAfter = totals.pending + requested;
    return {
      admitted: true,
      replayed: false,
      reservationId,
      status: "pending",
      meterKey,
      quantity: quantity.toString(),
      limit: limit === null ? null : limit.toString(),
      used: microsWire(totals.used),
      pending: microsWire(pendingAfter),
      remaining:
        limit === null
          ? null
          : microsWire(remainingMicros(limit, totals.used, pendingAfter) ?? 0n),
      periodStart: iso(period.periodStart)!,
      periodEnd: iso(period.periodEnd),
      rejectionReason: null,
    };
  });
}

export interface CommitCountInput extends BillingCountCommitInput {
  billingAccountId: string;
  product: BillingProduct;
}

export async function commitCount(
  pool: Pool,
  input: CommitCountInput,
): Promise<BillingCountCommitResult> {
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const idempotencyKey = text(input.idempotencyKey, "Count idempotency key", 240);
  const meterKeyInput = optionalText(input.meterKey, 120);
  const workspaceId = optionalText(input.workspaceId, 256);
  const quantityInput =
    input.quantity == null
      ? null
      : bigValue(input.quantity, "Count quantity", 1n, 9_007_199_254_740_991n);
  const metadata = jsonObject(input.metadata);

  return transaction(pool, async (client) => {
    const initial = await client.query<CountReservationRow>(
      `SELECT ${RESERVATION_COLUMNS}
         FROM billing.count_reservations
        WHERE idempotency_key=$1`,
      [idempotencyKey],
    );
    const initialRow = initial.rows[0];
    if (
      !initialRow ||
      initialRow.billing_account_id !== input.billingAccountId ||
      initialRow.product_key !== input.product
    )
      missing("Count reservation not found");
    if (initialRow.tenant_id !== tenantId)
      conflict("Count reservation belongs to another tenant");
    if (meterKeyInput && initialRow.meter_key !== meterKeyInput)
      conflict("Count reservation belongs to another meter");
    if (workspaceId !== null && initialRow.workspace_id !== workspaceId)
      conflict("Count reservation belongs to another workspace");
    if (quantityInput !== null && BigInt(initialRow.quantity) !== quantityInput)
      conflict("Count reservation was admitted for another quantity");

    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [
        lockKey({
          billingAccountId: input.billingAccountId,
          product: input.product,
          meterKey: initialRow.meter_key,
          workspaceId: initialRow.workspace_id,
          scope: initialRow.scope,
        }),
      ],
    );

    const locked = await client.query<CountReservationRow>(
      `SELECT ${RESERVATION_COLUMNS}
         FROM billing.count_reservations
        WHERE id=$1 FOR UPDATE`,
      [initialRow.id],
    );
    const row = locked.rows[0]!;
    const limit = await resolveCountLimit(
      client,
      input.billingAccountId,
      input.product,
      limitKeyForMeter(row.meter_key),
    );
    const scope: CountScope = {
      billingAccountId: input.billingAccountId,
      product: input.product,
      meterKey: row.meter_key,
      workspaceId: row.workspace_id,
      scope: row.scope,
      resetPolicy: row.reset_policy,
      periodStart: row.period_start,
      periodEnd: row.period_end,
    };

    if (row.status === "committed") {
      const totals = await countTotals(client, scope);
      return {
        committed: true,
        replayed: true,
        reservationId: row.id,
        status: "committed",
        meterKey: row.meter_key,
        quantity: row.quantity,
        usageEventId: row.usage_event_id,
        usageIdempotencyKey: row.usage_idempotency_key,
        limit: limit === null ? null : limit.toString(),
        used: microsWire(totals.used),
        pending: microsWire(totals.pending),
        remaining:
          limit === null
            ? null
            : microsWire(remainingMicros(limit, totals.used, totals.pending) ?? 0n),
        periodStart: iso(row.period_start)!,
        periodEnd: iso(row.period_end),
      };
    }
    if (row.status !== "pending")
      conflict("Count reservation was released and cannot be committed");

    const usageId = `use_${randomUUID()}`;
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO billing.usage_events(
         id, billing_account_id, product, tenant_id, workspace_id, meter_key,
         quantity, occurred_at, source_type, source_id, idempotency_key, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'count_admission',$9,$10,$11)
       ON CONFLICT (idempotency_key) DO NOTHING
       RETURNING id`,
      [
        usageId,
        input.billingAccountId,
        input.product,
        row.tenant_id,
        row.workspace_id,
        row.meter_key,
        row.quantity,
        row.period_start,
        row.id,
        row.usage_idempotency_key,
        JSON.stringify({
          ...jsonObject(row.metadata),
          ...metadata,
          countReservationId: row.id,
        }),
      ],
    );
    let usageEventId = inserted.rows[0]?.id ?? null;
    if (!usageEventId) {
      const existing = await client.query<{
        id: string;
        billing_account_id: string;
        product: string;
        meter_key: string;
        quantity: string;
      }>(
        `SELECT id, billing_account_id, product, meter_key, quantity::text
           FROM billing.usage_events
          WHERE idempotency_key=$1`,
        [row.usage_idempotency_key],
      );
      const usage = existing.rows[0];
      if (
        !usage ||
        usage.billing_account_id !== input.billingAccountId ||
        usage.product !== input.product ||
        usage.meter_key !== row.meter_key ||
        decimalMicros(usage.quantity) !== BigInt(row.quantity) * MICROS
      )
        conflict(
          "Count usage idempotency key is already used with different details",
        );
      const claimed = await client.query<{ id: string }>(
        `SELECT id FROM billing.count_reservations
          WHERE usage_event_id=$1 AND id<>$2 AND status='committed'
          LIMIT 1`,
        [usage.id, row.id],
      );
      if (claimed.rows[0])
        conflict("Count usage idempotency key is already committed");
      usageEventId = usage.id;
    }
    await client.query(
      `UPDATE billing.count_reservations
          SET status='committed', usage_event_id=$2, committed_at=now(),
              metadata=metadata || $3::jsonb, updated_at=now()
        WHERE id=$1`,
      [row.id, usageEventId, JSON.stringify(metadata)],
    );
    const totals = await countTotals(client, scope);
    return {
      committed: true,
      replayed: false,
      reservationId: row.id,
      status: "committed",
      meterKey: row.meter_key,
      quantity: row.quantity,
      usageEventId,
      usageIdempotencyKey: row.usage_idempotency_key,
      limit: limit === null ? null : limit.toString(),
      used: microsWire(totals.used),
      pending: microsWire(totals.pending),
      remaining:
        limit === null
          ? null
          : microsWire(remainingMicros(limit, totals.used, totals.pending) ?? 0n),
      periodStart: iso(row.period_start)!,
      periodEnd: iso(row.period_end),
    };
  });
}

export interface ReleaseCountInput extends BillingCountReleaseInput {
  billingAccountId: string;
  product: BillingProduct;
}

export async function releaseCount(
  pool: Pool,
  input: ReleaseCountInput,
): Promise<BillingCountReleaseResult> {
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const idempotencyKey = text(input.idempotencyKey, "Count idempotency key", 240);
  const meterKeyInput = optionalText(input.meterKey, 120);
  const workspaceId = optionalText(input.workspaceId, 256);
  const reason = optionalText(input.reason, 240);

  return transaction(pool, async (client) => {
    const initial = await client.query<CountReservationRow>(
      `SELECT ${RESERVATION_COLUMNS}
         FROM billing.count_reservations
        WHERE idempotency_key=$1`,
      [idempotencyKey],
    );
    const initialRow = initial.rows[0];
    if (
      !initialRow ||
      initialRow.billing_account_id !== input.billingAccountId ||
      initialRow.product_key !== input.product
    )
      missing("Count reservation not found");
    if (initialRow.tenant_id !== tenantId)
      conflict("Count reservation belongs to another tenant");
    if (meterKeyInput && initialRow.meter_key !== meterKeyInput)
      conflict("Count reservation belongs to another meter");
    if (workspaceId !== null && initialRow.workspace_id !== workspaceId)
      conflict("Count reservation belongs to another workspace");

    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [
        lockKey({
          billingAccountId: input.billingAccountId,
          product: input.product,
          meterKey: initialRow.meter_key,
          workspaceId: initialRow.workspace_id,
          scope: initialRow.scope,
        }),
      ],
    );
    const locked = await client.query<CountReservationRow>(
      `SELECT ${RESERVATION_COLUMNS}
         FROM billing.count_reservations
        WHERE id=$1 FOR UPDATE`,
      [initialRow.id],
    );
    const row = locked.rows[0]!;
    if (row.status === "released")
      return {
        released: true,
        replayed: true,
        reservationId: row.id,
        status: "released",
      };
    if (row.status === "committed")
      conflict("Count reservation is committed and cannot be released");
    await client.query(
      `UPDATE billing.count_reservations
          SET status='released', released_at=now(), release_reason=$2,
              metadata=metadata || $3::jsonb, updated_at=now()
        WHERE id=$1`,
      [
        row.id,
        reason,
        JSON.stringify({ releasedAt: new Date().toISOString(), reason }),
      ],
    );
    return {
      released: true,
      replayed: false,
      reservationId: row.id,
      status: "released",
    };
  });
}
