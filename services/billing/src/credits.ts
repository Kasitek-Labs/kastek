import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingCreditReleaseResult,
  BillingCreditReservationResult,
  BillingCreditSettlementResult,
  BillingCreditSummary,
  BillingProduct,
  BillingSpendCap,
} from "@kasitek-labs/contracts";
import { transaction } from "./db.js";
import {
  bad,
  bigValue,
  conflict,
  jsonStringify,
  missing,
  optionalText,
  roundDivide,
  slug,
  text,
  wire,
} from "./util.js";

export interface CreditGrantInput {
  billingAccountId: string;
  product: BillingProduct;
  source: "PLAN" | "TRIAL" | "PURCHASE" | "REFERRAL" | "MIGRATION" | "PROMOTION" | "ADJUSTMENT";
  amount: bigint;
  startsAt?: Date;
  endsAt?: Date | null;
  reference?: string | null;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

export interface CreditDebitResult {
  charged: bigint;
  shortfall: bigint;
  balance: bigint;
  ledgerId: string | null;
}

export interface LockedCreditAccount {
  id: string;
  balance: bigint;
  reserved: bigint;
}

// Every wallet mutation takes the account-scoped advisory lock before locking
// rows. This gives grants, debits, reservations, settlement, expiry and
// revocation one consistent lock order: account lock -> account row ->
// grant/reservation rows. Operation idempotency-key advisory locks are always
// acquired before the account lock.
export async function lockCreditAccountTx(
  client: PoolClient,
  accountId: string,
): Promise<LockedCreditAccount> {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `credit-account:${accountId}`,
  ]);
  const locked = await client.query<{ id: string; balance: string; reserved_balance: string }>(
    `SELECT id, balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE id=$1 FOR UPDATE`,
    [accountId],
  );
  if (!locked.rows[0]) missing("Credit account not found");
  return {
    id: locked.rows[0].id,
    balance: BigInt(locked.rows[0].balance),
    reserved: BigInt(locked.rows[0].reserved_balance),
  };
}

interface ReconcileGrantRow {
  id: string;
  account_id: string;
  product_key: BillingProduct;
  source: string;
  amount: bigint;
  remaining: bigint;
  frozen: bigint;
  reversed: bigint;
  starts_at: Date;
  ends_at: Date | null;
  reference: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
}

interface OpenDisputeChargeRow {
  dispute_id: string;
  provider: string;
  provider_dispute_id: string;
  charge_transaction_id: string;
  charge_reference: string;
  amount_minor: string;
  created_at: Date;
  charge_amount_minor: string;
  charge_invoice_id: string | null;
  charge_subscription_id: string | null;
  charge_checkout_id: string | null;
  invoice_id: string | null;
  invoice_subscription_id: string | null;
  invoice_period_start: Date | null;
  invoice_period_end: Date | null;
  invoice_checkout_id: string | null;
  refunded_minor: string | null;
  dispute_loss_minor: string | null;
  reversed_minor: string | null;
}

interface ChargeDisputeGroup {
  chargeId: string;
  provider: string;
  chargeReference: string;
  chargeAmount: bigint;
  invoiceId: string | null;
  invoiceSubscriptionId: string | null;
  chargeSubscriptionId: string | null;
  invoicePeriodStart: Date | null;
  invoicePeriodEnd: Date | null;
  invoiceCheckoutId: string | null;
  chargeCheckoutId: string | null;
  refundedMinor: bigint;
  disputeLossMinor: bigint;
  reversedMinor: bigint;
  disputedAmountMinor: bigint;
  disputes: Array<{ id: string; providerDisputeId: string; createdAt: Date }>;
}

interface DesiredGrantFreeze {
  grant: ReconcileGrantRow;
  desiredFrozen: bigint;
  desiredByDispute: Map<string, bigint>;
}

export interface OpenDisputeFreezeReconciliation {
  openDisputeCount: number;
  totalFrozenMicroUsd: bigint;
  disputeFrozenMicroUsd: Map<string, bigint>;
  chargeConsumedShortfallMicroUsd: Map<string, bigint>;
  changed: boolean;
}

function reconcileGrantFromRow(row: Record<string, unknown>): ReconcileGrantRow {
  return {
    id: String(row.id),
    account_id: String(row.account_id),
    product_key: String(row.product_key) as BillingProduct,
    source: String(row.source),
    amount: BigInt(String(row.amount)),
    remaining: BigInt(String(row.remaining)),
    frozen: BigInt(String(row.frozen)),
    reversed: BigInt(String(row.reversed)),
    starts_at: row.starts_at as Date,
    ends_at: (row.ends_at as Date | null) ?? null,
    reference: (row.reference as string | null) ?? null,
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
    created_at: row.created_at as Date,
  };
}

async function loadReconcileOriginalGrantsTx(
  client: PoolClient,
  accountId: string,
  group: ChargeDisputeGroup,
): Promise<ReconcileGrantRow[]> {
  const columns = `g.id, g.account_id, g.product_key, g.source, g.amount::text,
    g.remaining::text, g.frozen::text, g.reversed::text, g.starts_at,
    g.ends_at, g.reference, g.metadata, g.created_at`;
  if (group.invoiceSubscriptionId) {
    const periodStart = group.invoicePeriodStart?.toISOString() ?? null;
    const result = await client.query<Record<string, unknown>>(
      `SELECT ${columns}
         FROM billing.credit_grants g
        WHERE g.account_id=$1 AND g.source='PLAN'
          AND g.metadata->>'subscriptionId'=$2
          AND (
            g.metadata->>'invoiceId'=$3
            OR ($4::text IS NOT NULL AND g.reference=$4)
            OR ($5::text IS NOT NULL AND g.metadata->>'periodStart'=$5)
            OR ($6::timestamptz IS NOT NULL AND g.ends_at=$6::timestamptz)
          )
        ORDER BY g.created_at, g.id
        FOR UPDATE OF g`,
      [
        accountId,
        group.invoiceSubscriptionId,
        group.invoiceId,
        periodStart ? `plan:${group.invoiceSubscriptionId}:${periodStart}` : null,
        periodStart,
        group.invoicePeriodEnd,
      ],
    );
    return result.rows.map(reconcileGrantFromRow);
  }
  const checkoutId = group.invoiceCheckoutId ?? group.chargeCheckoutId;
  const result = await client.query<Record<string, unknown>>(
    `SELECT ${columns}
       FROM billing.credit_grants g
      WHERE g.account_id=$1 AND g.source='PURCHASE'
        AND (
          g.metadata->>'invoiceId'=$2
          OR g.reference=$3
          OR ($4::text IS NOT NULL AND g.metadata->>'checkoutId'=$4)
        )
      ORDER BY g.created_at, g.id
      FOR UPDATE OF g`,
    [accountId, group.invoiceId, group.chargeReference, checkoutId],
  );
  return result.rows.map(reconcileGrantFromRow);
}

/**
 * Reconcile open dispute freezes against current wallet capacity and original
 * payment grants. Callers must already hold the account-scoped advisory lock.
 * This function never takes another wallet lock and only rewrites freeze rows
 * and grant.frozen values, so reservation release, expiry, settlement, top-ups
 * and balance adjustments can all call it safely inside their transaction.
 */
export async function reconcileOpenDisputeFreezesTx(
  client: PoolClient,
  accountId: string,
  options: { stage?: string; preserveExisting?: boolean } = {},
): Promise<OpenDisputeFreezeReconciliation> {
  const result: OpenDisputeFreezeReconciliation = {
    openDisputeCount: 0,
    totalFrozenMicroUsd: 0n,
    disputeFrozenMicroUsd: new Map(),
    chargeConsumedShortfallMicroUsd: new Map(),
    changed: false,
  };
  const accountRow = await client.query<{
    billing_account_id: string;
    balance: string;
    reserved_balance: string;
  }>(
    `SELECT billing_account_id, balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE id=$1`,
    [accountId],
  );
  if (!accountRow.rows[0]) return result;
  const billingAccountId = accountRow.rows[0].billing_account_id;
  const openRows = await client.query<OpenDisputeChargeRow>(
    `SELECT d.id AS dispute_id, d.provider, d.provider_dispute_id,
            d.charge_transaction_id, d.charge_reference,
            d.amount_minor::text, d.created_at,
            ptx.amount_minor::text AS charge_amount_minor,
            ptx.invoice_id AS charge_invoice_id,
            ptx.subscription_id AS charge_subscription_id,
            ptx.checkout_id AS charge_checkout_id,
            i.id AS invoice_id,
            i.subscription_id AS invoice_subscription_id,
            i.period_start AS invoice_period_start,
            i.period_end AS invoice_period_end,
            i.checkout_id AS invoice_checkout_id,
            COALESCE(a.refunded_minor,0)::text AS refunded_minor,
            COALESCE(a.dispute_loss_minor,0)::text AS dispute_loss_minor,
            COALESCE(a.reversed_minor,0)::text AS reversed_minor
       FROM billing.payment_disputes d
       JOIN billing.provider_transactions ptx
         ON ptx.id=d.charge_transaction_id AND ptx.kind='charge'
       LEFT JOIN billing.invoices i
         ON i.id=COALESCE(d.invoice_id, ptx.invoice_id)
       LEFT JOIN billing.payment_adjustments a
         ON a.charge_transaction_id=d.charge_transaction_id
      WHERE d.billing_account_id=$1 AND d.status='open'
      ORDER BY d.created_at, d.id`,
    [billingAccountId],
  );
  if (!openRows.rows.length) return result;
  result.openDisputeCount = openRows.rows.length;

  const groups = new Map<string, ChargeDisputeGroup>();
  const disputeMeta = new Map<string, Date>();
  for (const row of openRows.rows) {
    let group = groups.get(row.charge_transaction_id);
    if (!group) {
      group = {
        chargeId: row.charge_transaction_id,
        provider: row.provider,
        chargeReference: row.charge_reference,
        chargeAmount: BigInt(row.charge_amount_minor),
        invoiceId: row.invoice_id ?? row.charge_invoice_id,
        invoiceSubscriptionId: row.invoice_subscription_id,
        chargeSubscriptionId: row.charge_subscription_id,
        invoicePeriodStart: row.invoice_period_start,
        invoicePeriodEnd: row.invoice_period_end,
        invoiceCheckoutId: row.invoice_checkout_id,
        chargeCheckoutId: row.charge_checkout_id,
        refundedMinor: BigInt(row.refunded_minor ?? "0"),
        disputeLossMinor: BigInt(row.dispute_loss_minor ?? "0"),
        reversedMinor: BigInt(row.reversed_minor ?? "0"),
        disputedAmountMinor: 0n,
        disputes: [],
      };
      groups.set(row.charge_transaction_id, group);
    }
    group.disputedAmountMinor += BigInt(row.amount_minor);
    group.disputes.push({
      id: row.dispute_id,
      providerDisputeId: row.provider_dispute_id,
      createdAt: row.created_at,
    });
    disputeMeta.set(row.dispute_id, row.created_at);
    result.disputeFrozenMicroUsd.set(row.dispute_id, 0n);
  }

  const desiredByGrant = new Map<string, DesiredGrantFreeze>();
  const chargeDetails = new Map<
    string,
    {
      group: ChargeDisputeGroup;
      granted: bigint;
      targetAdditional: bigint;
      consumed: bigint;
      grantIds: Set<string>;
      product: string;
    }
  >();
  for (const group of groups.values()) {
    const grants = await loadReconcileOriginalGrantsTx(client, accountId, group);
    const chargeAmount = group.chargeAmount;
    const potentialDisputeLoss =
      group.disputeLossMinor + group.disputedAmountMinor;
    const cappedDisputeLoss =
      potentialDisputeLoss > chargeAmount ? chargeAmount : potentialDisputeLoss;
    const potentialCombined =
      group.refundedMinor > cappedDisputeLoss
        ? group.refundedMinor
        : cappedDisputeLoss;
    const desiredCombined =
      potentialCombined > chargeAmount ? chargeAmount : potentialCombined;
    let granted = 0n;
    let targetAdditional = 0n;
    let consumed = 0n;
    const grantIds = new Set<string>();
    for (const grant of grants) {
      const rawTarget =
        chargeAmount > 0n
          ? roundDivide(grant.amount * desiredCombined, chargeAmount)
          : 0n;
      const potentialTarget =
        rawTarget > grant.amount ? grant.amount : rawTarget < 0n ? 0n : rawTarget;
      const desiredAdditional =
        potentialTarget > grant.reversed ? potentialTarget - grant.reversed : 0n;
      const remaining = grant.remaining > 0n ? grant.remaining : 0n;
      const desiredFrozen =
        remaining < desiredAdditional ? remaining : desiredAdditional;
      const shortfall =
        desiredAdditional > grant.remaining ? desiredAdditional - grant.remaining : 0n;
      granted += grant.amount;
      targetAdditional += desiredAdditional;
      consumed += shortfall;
      grantIds.add(grant.id);
      let entry = desiredByGrant.get(grant.id);
      if (!entry) {
        entry = { grant, desiredFrozen: 0n, desiredByDispute: new Map() };
        desiredByGrant.set(grant.id, entry);
      }
      if (desiredFrozen > entry.desiredFrozen) entry.desiredFrozen = desiredFrozen;
      for (const dispute of group.disputes) {
        const existing = entry.desiredByDispute.get(dispute.id) ?? 0n;
        if (desiredFrozen > existing) {
          entry.desiredByDispute.set(dispute.id, desiredFrozen);
        }
      }
    }
    result.chargeConsumedShortfallMicroUsd.set(group.chargeId, consumed);
    chargeDetails.set(group.chargeId, {
      group,
      granted,
      targetAdditional,
      consumed,
      grantIds,
      product: grants[0]?.product_key ?? "kasitek",
    });
  }

  const existingGrants = await client.query<{
    id: string;
    frozen: string;
    remaining: string;
  }>(
    `SELECT id, frozen::text, remaining::text
       FROM billing.credit_grants
      WHERE account_id=$1
      ORDER BY id
      FOR UPDATE`,
    [accountId],
  );
  const existingGrantFrozen = new Map<string, bigint>();
  for (const row of existingGrants.rows) {
    existingGrantFrozen.set(row.id, BigInt(row.frozen));
  }
  if (options.preserveExisting) {
    for (const entry of desiredByGrant.values()) {
      const current = existingGrantFrozen.get(entry.grant.id) ?? 0n;
      const preserved =
        current > entry.grant.remaining ? entry.grant.remaining : current;
      if (preserved <= entry.desiredFrozen) continue;
      entry.desiredFrozen = preserved;
      for (const disputeId of entry.desiredByDispute.keys()) {
        const existing = entry.desiredByDispute.get(disputeId) ?? 0n;
        if (preserved > existing) {
          entry.desiredByDispute.set(disputeId, preserved);
        }
      }
    }
  }

  const balance = BigInt(accountRow.rows[0].balance);
  const reserved = BigInt(accountRow.rows[0].reserved_balance);
  let capacity = balance > reserved ? balance - reserved : 0n;
  const sortedEntries = [...desiredByGrant.values()].sort((a, b) => {
    const time = a.grant.created_at.getTime() - b.grant.created_at.getTime();
    return time !== 0 ? time : a.grant.id.localeCompare(b.grant.id);
  });
  const allocatedByGrant = new Map<string, bigint>();
  for (const entry of sortedEntries) {
    const remaining =
      entry.grant.remaining > 0n ? entry.grant.remaining : 0n;
    const desired = entry.desiredFrozen > remaining ? remaining : entry.desiredFrozen;
    const allocate = desired < capacity ? desired : capacity;
    allocatedByGrant.set(entry.grant.id, allocate);
    result.totalFrozenMicroUsd += allocate;
    capacity -= allocate;
  }

  const allocationMap = new Map<string, bigint>();
  const allocationList: Array<{
    disputeId: string;
    grantId: string;
    amount: bigint;
  }> = [];
  for (const entry of sortedEntries) {
    let remainingAllocation = allocatedByGrant.get(entry.grant.id) ?? 0n;
    const disputeIds = [...entry.desiredByDispute.keys()].sort((a, b) => {
      const aTime = disputeMeta.get(a)?.getTime() ?? 0;
      const bTime = disputeMeta.get(b)?.getTime() ?? 0;
      return aTime !== bTime ? aTime - bTime : a.localeCompare(b);
    });
    for (const disputeId of disputeIds) {
      if (remainingAllocation <= 0n) break;
      const cap = entry.desiredByDispute.get(disputeId) ?? 0n;
      const take = remainingAllocation < cap ? remainingAllocation : cap;
      if (take <= 0n) continue;
      allocationMap.set(`${disputeId}:${entry.grant.id}`, take);
      allocationList.push({ disputeId, grantId: entry.grant.id, amount: take });
      result.disputeFrozenMicroUsd.set(
        disputeId,
        (result.disputeFrozenMicroUsd.get(disputeId) ?? 0n) + take,
      );
      remainingAllocation -= take;
    }
  }

  const existingFreezeRows = await client.query<{
    id: string;
    dispute_id: string;
    grant_id: string;
    frozen_micro_usd: string;
  }>(
    `SELECT f.id, f.dispute_id, f.grant_id, f.frozen_micro_usd::text
       FROM billing.payment_dispute_freezes f
       JOIN billing.payment_disputes d ON d.id=f.dispute_id
      WHERE d.billing_account_id=$1 AND d.status='open'
      ORDER BY f.id
      FOR UPDATE OF f`,
    [billingAccountId],
  );
  const seenKeys = new Set<string>();
  for (const row of existingFreezeRows.rows) {
    const key = `${row.dispute_id}:${row.grant_id}`;
    seenKeys.add(key);
    const target = allocationMap.get(key) ?? 0n;
    if (BigInt(row.frozen_micro_usd) !== target) {
      await client.query(
        `UPDATE billing.payment_dispute_freezes
            SET frozen_micro_usd=$2, updated_at=now()
          WHERE id=$1`,
        [row.id, target.toString()],
      );
      result.changed = true;
    }
  }
  for (const allocation of allocationList) {
    const key = `${allocation.disputeId}:${allocation.grantId}`;
    if (seenKeys.has(key) || allocation.amount <= 0n) continue;
    await client.query(
      `INSERT INTO billing.payment_dispute_freezes(
         id, dispute_id, grant_id, frozen_micro_usd
       ) VALUES($1,$2,$3,$4)
       ON CONFLICT (dispute_id, grant_id) DO UPDATE SET
         frozen_micro_usd=EXCLUDED.frozen_micro_usd, updated_at=now()`,
      [
        `pdf_${randomUUID()}`,
        allocation.disputeId,
        allocation.grantId,
        allocation.amount.toString(),
      ],
    );
    result.changed = true;
  }
  for (const row of existingGrants.rows) {
    const target = allocatedByGrant.get(row.id) ?? 0n;
    if (BigInt(row.frozen) !== target) {
      await client.query(
        `UPDATE billing.credit_grants SET frozen=$2 WHERE id=$1`,
        [row.id, target.toString()],
      );
      result.changed = true;
    }
  }

  for (const detail of chargeDetails.values()) {
    if (detail.consumed <= 0n) continue;
    const isSubscription = Boolean(
      detail.group.chargeSubscriptionId || detail.group.invoiceSubscriptionId,
    );
    const resourceType = isSubscription ? "subscription" : "credit_pack";
    const issueType = `${resourceType}_dispute_consumed_credits`;
    let frozenForCharge = 0n;
    for (const grantId of detail.grantIds) {
      frozenForCharge += allocatedByGrant.get(grantId) ?? 0n;
    }
    const fingerprint = `${detail.group.provider}:${resourceType}:${detail.group.chargeReference}:${issueType}`;
    await client.query(
      `INSERT INTO billing.reconciliation_issues(
         id, fingerprint, billing_account_id, provider, resource_type, resource_id,
         issue_type, details
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (fingerprint) DO UPDATE SET
         details=EXCLUDED.details, updated_at=now(),
         status=CASE WHEN billing.reconciliation_issues.status='resolved' THEN 'open' ELSE billing.reconciliation_issues.status END`,
      [
        `rci_${randomUUID()}`,
        fingerprint,
        billingAccountId,
        detail.group.provider,
        resourceType,
        detail.group.chargeReference,
        issueType,
        jsonStringify({
          stage: options.stage ?? "dispute_freeze_reconcile",
          disputeIds: detail.group.disputes.map((dispute) => dispute.providerDisputeId),
          product: detail.product,
          grantedMicroUsd: detail.granted.toString(),
          targetFrozenMicroUsd: detail.targetAdditional.toString(),
          frozenMicroUsd: frozenForCharge.toString(),
          consumedMicroUsd: detail.consumed.toString(),
          disputedAmountMinor: detail.group.disputedAmountMinor.toString(),
          cumulativeReversedMinor: detail.group.reversedMinor.toString(),
        }),
      ],
    );
  }
  return result;
}

export async function ensureCreditAccountTx(
  client: PoolClient,
  billingAccountId: string,
): Promise<{ id: string; balance: bigint; reserved: bigint }> {
  const existing = await client.query<{ id: string; balance: string; reserved_balance: string }>(
    `SELECT id, balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [billingAccountId],
  );
  if (existing.rows[0]) {
    return {
      id: existing.rows[0].id,
      balance: BigInt(existing.rows[0].balance),
      reserved: BigInt(existing.rows[0].reserved_balance),
    };
  }
  const id = `cra_${randomUUID()}`;
  await client.query(
    `INSERT INTO billing.credit_accounts(id, billing_account_id) VALUES($1,$2)
     ON CONFLICT (billing_account_id) DO NOTHING`,
    [id, billingAccountId],
  );
  const row = await client.query<{ id: string; balance: string; reserved_balance: string }>(
    `SELECT id, balance::text, reserved_balance::text FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [billingAccountId],
  );
  return {
    id: row.rows[0]!.id,
    balance: BigInt(row.rows[0]!.balance),
    reserved: BigInt(row.rows[0]!.reserved_balance),
  };
}

export async function grantCreditsTx(
  client: PoolClient,
  input: CreditGrantInput,
): Promise<{ grantId: string; ledgerId: string; balance: bigint; replayed: boolean }> {
  if (input.amount <= 0n) bad("Credit amount must be positive");
  const key = text(input.idempotencyKey, "Credit idempotency key", 240);
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `credit:${key}`,
  ]);
  const account = await ensureCreditAccountTx(client, input.billingAccountId);
  const locked = await lockCreditAccountTx(client, account.id);
  const existing = await client.query<{
    id: string;
    account_id: string;
    product_key: string;
    source: string;
    amount: string;
  }>(
    `SELECT id, account_id, product_key, source, amount::text
       FROM billing.credit_grants WHERE idempotency_key=$1`,
    [key],
  );
  if (existing.rows[0]) {
    const grant = existing.rows[0];
    if (
      grant.account_id !== account.id ||
      grant.product_key !== input.product ||
      grant.source !== input.source ||
      BigInt(grant.amount) !== input.amount
    )
      conflict("Credit grant idempotency key is already used with different grant details");
    const ledger = await client.query<{ id: string; balance_after: string }>(
      `SELECT id, balance_after::text FROM billing.credit_ledger WHERE idempotency_key=$1`,
      [`grant:${key}`],
    );
    return {
      grantId: grant.id,
      ledgerId: ledger.rows[0]?.id ?? "",
      balance: ledger.rows[0] ? BigInt(ledger.rows[0].balance_after) : locked.balance,
      replayed: true,
    };
  }
  const grantId = `crg_${randomUUID()}`;
  const ledgerId = `crl_${randomUUID()}`;
  const balance = locked.balance + input.amount;
  await client.query(
    `INSERT INTO billing.credit_grants(
       id, account_id, product_key, source, amount, remaining,
       starts_at, ends_at, reference, idempotency_key, metadata
     ) VALUES($1,$2,$3,$4,$5,$5,$6,$7,$8,$9,$10)`,
    [
      grantId,
      account.id,
      input.product,
      input.source,
      input.amount.toString(),
      input.startsAt ?? new Date(),
      input.endsAt ?? null,
      input.reference ?? null,
      key,
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  await client.query(
    `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
    [account.id, balance.toString()],
  );
  await client.query(
    `INSERT INTO billing.credit_ledger(
       id, account_id, product_key, grant_id, type, amount, balance_after,
       reference, idempotency_key, metadata
     ) VALUES($1,$2,$3,$4,'grant',$5,$6,$7,$8,$9)`,
    [
      ledgerId,
      account.id,
      input.product,
      grantId,
      input.amount.toString(),
      balance.toString(),
      input.reference ?? null,
      `grant:${key}`,
      JSON.stringify({ source: input.source, ...input.metadata }),
    ],
  );
  await reconcileOpenDisputeFreezesTx(client, account.id, {
    stage: "grant_reconcile",
  });
  return { grantId, ledgerId, balance, replayed: false };
}

export async function grantCredits(
  pool: Pool,
  input: CreditGrantInput,
): Promise<{ grantId: string; ledgerId: string; balance: bigint; replayed: boolean }> {
  return transaction(pool, async (client) => {
    const result = await grantCreditsTx(client, input);
    if (!result.replayed)
      await client.query(
        `UPDATE billing.accounts
            SET entitlements_revision=entitlements_revision+1, updated_at=now()
          WHERE id=$1`,
        [input.billingAccountId],
      );
    return result;
  });
}

interface CreditDebitInput {
  billingAccountId: string;
  product: BillingProduct;
  amount: bigint;
  reference: string;
  idempotencyKey: string;
  metadata?: Record<string, unknown>;
}

// Requires the account-scoped advisory lock to already be held by this
// transaction.
async function debitCreditsLockedTx(
  client: PoolClient,
  accountId: string,
  input: CreditDebitInput,
): Promise<CreditDebitResult> {
  const existingLedger = await client.query<{
    id: string;
    account_id: string;
    product_key: string;
    amount: string;
    balance_after: string;
    metadata: Record<string, unknown> | null;
  }>(
    `SELECT id, account_id, product_key, amount::text, balance_after::text, metadata
       FROM billing.credit_ledger WHERE idempotency_key=$1`,
    [`debit:${input.idempotencyKey}`],
  );
  if (existingLedger.rows[0]) {
    const row = existingLedger.rows[0];
    if (row.account_id !== accountId || row.product_key !== input.product)
      conflict("Debit idempotency key is already used for another account or product");
    const metadata = row.metadata ?? {};
    if (
      metadata.requestedMicroUsd != null &&
      BigInt(String(metadata.requestedMicroUsd)) !== input.amount
    )
      conflict("Debit idempotency key is already used with another amount");
    const charged = -BigInt(row.amount);
    const shortfall =
      metadata.shortfall != null
        ? BigInt(String(metadata.shortfall))
        : input.amount > charged
          ? input.amount - charged
          : 0n;
    return {
      charged,
      shortfall,
      balance: BigInt(row.balance_after),
      ledgerId: row.id,
    };
  }
  const current = await client.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text FROM billing.credit_accounts WHERE id=$1`,
    [accountId],
  );
  const frozen = await client.query<{ frozen: string }>(
    `SELECT COALESCE(SUM(frozen),0)::text AS frozen
       FROM billing.credit_grants WHERE account_id=$1 AND remaining>0`,
    [accountId],
  );
  const balance = BigInt(current.rows[0]!.balance);
  const reserved = BigInt(current.rows[0]!.reserved_balance);
  const frozenTotal = BigInt(frozen.rows[0]?.frozen ?? "0");
  const rawAvailable = balance - reserved - frozenTotal;
  const available = rawAvailable > 0n ? rawAvailable : 0n;
  const charged = input.amount < available ? input.amount : available;
  const shortfall = input.amount - charged;

  const allocations: Array<{ grantId: string; amount: string }> = [];
  if (charged > 0n) {
    let remaining = charged;
    const grants = await client.query<{
      id: string;
      remaining: string;
      frozen: string;
      ends_at: string | null;
    }>(
      `SELECT id, remaining::text, frozen::text, ends_at::text
         FROM billing.credit_grants
        WHERE account_id=$1 AND remaining>frozen
          AND starts_at<=now() AND (ends_at IS NULL OR ends_at>now())
        ORDER BY
          CASE source
            WHEN 'PROMOTION' THEN 1
            WHEN 'TRIAL' THEN 2
            WHEN 'PLAN' THEN 3
            WHEN 'PURCHASE' THEN 5
            ELSE 4
          END,
          ends_at NULLS LAST,
          starts_at,
          created_at
        FOR UPDATE`,
      [accountId],
    );
    for (const grant of grants.rows) {
      if (remaining === 0n) break;
      const grantRemaining = BigInt(grant.remaining) - BigInt(grant.frozen);
      const take = grantRemaining < remaining ? grantRemaining : remaining;
      if (take <= 0n) continue;
      await client.query(
        `UPDATE billing.credit_grants SET remaining=remaining-$2 WHERE id=$1`,
        [grant.id, take.toString()],
      );
      allocations.push({ grantId: grant.id, amount: take.toString() });
      remaining -= take;
    }
  }
  const remainingAfter = balance - charged;
  const ledgerId = `crl_${randomUUID()}`;
  if (charged > 0n)
    await client.query(
      `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
      [accountId, remainingAfter.toString()],
    );
  await client.query(
    `INSERT INTO billing.credit_ledger(
       id, account_id, product_key, type, amount, balance_after,
       reference, idempotency_key, metadata
     ) VALUES($1,$2,$3,'debit',$4,$5,$6,$7,$8)`,
    [
      ledgerId,
      accountId,
      input.product,
      (-charged).toString(),
      remainingAfter.toString(),
      input.reference,
      `debit:${input.idempotencyKey}`,
      JSON.stringify({
        ...input.metadata,
        requestedMicroUsd: input.amount.toString(),
        allocations,
        shortfall: shortfall.toString(),
      }),
    ],
  );
  return { charged, shortfall, balance: remainingAfter, ledgerId };
}

export async function debitCreditsTx(
  client: PoolClient,
  input: CreditDebitInput,
): Promise<CreditDebitResult> {
  if (input.amount < 0n) bad("Credit debit cannot be negative");
  if (input.amount === 0n)
    return {
      charged: 0n,
      shortfall: 0n,
      balance: (await ensureCreditAccountTx(client, input.billingAccountId)).balance,
      ledgerId: null,
    };
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `credit-debit:${input.idempotencyKey}`,
  ]);
  const account = await ensureCreditAccountTx(client, input.billingAccountId);
  const locked = await lockCreditAccountTx(client, account.id);
  const result = await debitCreditsLockedTx(client, locked.id, input);
  await reconcileOpenDisputeFreezesTx(client, locked.id, {
    stage: "debit_reconcile",
  });
  return result;
}

export async function getCreditSummary(
  pool: Pool | PoolClient,
  billingAccountId: string,
  currency = "USD",
): Promise<BillingCreditSummary> {
  const row = await pool.query<{ balance: string; reserved_balance: string }>(
    `SELECT balance::text, reserved_balance::text
       FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [billingAccountId],
  );
  const balance = BigInt(row.rows[0]?.balance ?? "0");
  const reserved = BigInt(row.rows[0]?.reserved_balance ?? "0");
  const frozenRow = await pool.query<{ frozen: string }>(
    `SELECT COALESCE(SUM(g.frozen),0)::text AS frozen
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.remaining>0`,
    [billingAccountId],
  );
  const frozen = BigInt(frozenRow.rows[0]?.frozen ?? "0");
  const rawAvailable = balance - reserved - frozen;
  const available = rawAvailable > 0n ? rawAvailable : 0n;
  const split = await pool.query<{ source: string; remaining: string }>(
    `SELECT g.source,
            COALESCE(SUM(GREATEST(g.remaining - g.frozen, 0)),0)::text AS remaining
       FROM billing.credit_grants g
       JOIN billing.credit_accounts c ON c.id=g.account_id
      WHERE c.billing_account_id=$1 AND g.remaining>0
        AND g.starts_at<=now() AND (g.ends_at IS NULL OR g.ends_at>now())
      GROUP BY g.source`,
    [billingAccountId],
  );
  let expiring = 0n;
  let purchased = 0n;
  for (const grant of split.rows) {
    const remaining = BigInt(grant.remaining);
    if (grant.source === "PURCHASE") purchased += remaining;
    else expiring += remaining;
  }
  return {
    balance: wire(balance),
    reserved: wire(reserved),
    frozen: wire(frozen),
    available: wire(available),
    currency,
    expiringAvailable: wire(expiring),
    purchasedAvailable: wire(purchased),
    totalAvailable: wire(available),
  };
}

export async function listCreditLedger(
  pool: Pool,
  billingAccountId: string,
  limit = 100,
): Promise<Array<Record<string, unknown>>> {
  const account = await pool.query<{ id: string }>(
    `SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [billingAccountId],
  );
  if (!account.rows[0]) return [];
  const rows = await pool.query(
    `SELECT id, product_key, type, amount::text, balance_after::text,
            reference, metadata, created_at
       FROM billing.credit_ledger WHERE account_id=$1
      ORDER BY created_at DESC LIMIT $2`,
    [account.rows[0].id, Math.min(500, Math.max(1, limit))],
  );
  return rows.rows.map((row) => ({
    id: row.id,
    product: row.product_key,
    type: row.type,
    amount: row.amount,
    balanceAfter: row.balance_after,
    reference: row.reference,
    metadata: row.metadata,
    createdAt: row.created_at,
  }));
}

export function creditCost(
  quantity: string,
  costPerUnit: string | null,
  minimum: string | number,
): bigint {
  const min = bigValue(minimum, "Minimum credits", 0n);
  if (costPerUnit == null) return 0n;
  const scale = 1_000_000n;
  const quantityMicros = decimalToMicros(quantity);
  const costMicros = decimalToMicros(costPerUnit);
  if (quantityMicros === 0n || costMicros === 0n) return min;
  const product = quantityMicros * costMicros;
  const credits = (product + scale * scale - 1n) / (scale * scale);
  return credits + min;
}

function decimalToMicros(value: string): bigint {
  const normalized = value.trim();
  if (!/^\d+(?:\.\d{1,6})?$/.test(normalized)) return 0n;
  const [whole, fraction = ""] = normalized.split(".");
  return BigInt(whole!) * 1_000_000n + BigInt(fraction.padEnd(6, "0"));
}

export async function expireCreditGrants(pool: Pool, limit = 100): Promise<number> {
  return transaction(pool, async (client) => {
    const candidates = await client.query<{ id: string; account_id: string }>(
      `SELECT id, account_id
         FROM billing.credit_grants
        WHERE remaining>0 AND ends_at IS NOT NULL AND ends_at<=now()
        ORDER BY ends_at LIMIT $1`,
      [Math.min(500, Math.max(1, limit))],
    );
    // Lock accounts in a deterministic order so concurrent sweeps cannot
    // deadlock, then re-check each grant under the account lock.
    const ordered = [...candidates.rows].sort((a, b) =>
      a.account_id === b.account_id
        ? a.id.localeCompare(b.id)
        : a.account_id.localeCompare(b.account_id),
    );
    let expired = 0;
    for (const candidate of ordered) {
      const locked = await lockCreditAccountTx(client, candidate.account_id);
      const grantResult = await client.query<{
        id: string;
        account_id: string;
        product_key: string;
        remaining: string;
      }>(
        `SELECT id, account_id, product_key, remaining::text
           FROM billing.credit_grants
          WHERE id=$1 AND remaining>0 AND ends_at IS NOT NULL AND ends_at<=now()
          FOR UPDATE`,
        [candidate.id],
      );
      const grant = grantResult.rows[0];
      if (!grant) continue;
      const amount = BigInt(grant.remaining);
      if (amount <= 0n) continue;
      const after = locked.balance - amount;
      await client.query(
        `UPDATE billing.credit_grants SET remaining=0, frozen=0 WHERE id=$1`,
        [grant.id],
      );
      await client.query(
        `UPDATE billing.payment_dispute_freezes
            SET frozen_micro_usd=0, updated_at=now()
          WHERE grant_id=$1 AND frozen_micro_usd>0`,
        [grant.id],
      );
      await client.query(
        `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
        [grant.account_id, after.toString()],
      );
      await client.query(
        `INSERT INTO billing.credit_ledger(
           id, account_id, product_key, grant_id, type, amount, balance_after, reference, idempotency_key
         ) VALUES($1,$2,$3,$4,'expiry',$5,$6,$7,$8)`,
        [
          `crl_${randomUUID()}`,
          grant.account_id,
          grant.product_key,
          grant.id,
          (-amount).toString(),
          after.toString(),
          `expiry:${grant.id}`,
          `expiry:${grant.id}`,
        ],
      );
      await client.query(
        `UPDATE billing.accounts a
            SET entitlements_revision=a.entitlements_revision+1, updated_at=now()
           FROM billing.credit_accounts c
          WHERE c.id=$1 AND a.id=c.billing_account_id`,
        [grant.account_id],
      );
      await reconcileOpenDisputeFreezesTx(client, grant.account_id, {
        stage: "grant_expiry_reconcile",
      });
      expired++;
    }
    return expired;
  });
}

export async function revokeUnspentPlanCreditsTx(
  client: PoolClient,
  billingAccountId: string,
  product: BillingProduct,
  subscriptionId: string,
  reason: string,
): Promise<bigint> {
  const account = await ensureCreditAccountTx(client, billingAccountId);
  const locked = await lockCreditAccountTx(client, account.id);
  const grants = await client.query<{ id: string; remaining: string }>(
    `SELECT id, remaining::text FROM billing.credit_grants
      WHERE account_id=$1 AND product_key=$2 AND source='PLAN' AND remaining>0
        AND metadata->>'subscriptionId'=$3
      FOR UPDATE`,
    [account.id, product, subscriptionId],
  );
  let revoked = 0n;
  let balance = locked.balance;
  for (const grant of grants.rows) {
    const amount = BigInt(grant.remaining);
    if (amount <= 0n) continue;
    revoked += amount;
    await client.query(
      `UPDATE billing.credit_grants SET remaining=0, frozen=0 WHERE id=$1`,
      [grant.id],
    );
    await client.query(
      `UPDATE billing.payment_dispute_freezes
          SET frozen_micro_usd=0, updated_at=now()
        WHERE grant_id=$1 AND frozen_micro_usd>0`,
      [grant.id],
    );
    balance -= amount;
    await client.query(
      `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
      [account.id, balance.toString()],
    );
    await client.query(
      `INSERT INTO billing.credit_ledger(
         id, account_id, product_key, grant_id, type, amount, balance_after, reference, idempotency_key, metadata
       ) VALUES($1,$2,$3,$4,'adjustment',$5,$6,$7,$8,$9)`,
      [
        `crl_${randomUUID()}`,
        account.id,
        product,
        grant.id,
        (-amount).toString(),
        balance.toString(),
        `revoke:${grant.id}`,
        `revoke:${grant.id}`,
        JSON.stringify({ reason, subscriptionId }),
      ],
    );
  }
  if (revoked > 0n) {
    await reconcileOpenDisputeFreezesTx(client, account.id, {
      stage: "revoke_reconcile",
    });
  }
  return revoked;
}

export async function revokeUnspentPlanCredits(
  pool: Pool,
  billingAccountId: string,
  product: BillingProduct,
  subscriptionId: string,
  reason: string,
): Promise<bigint> {
  return transaction(pool, (client) =>
    revokeUnspentPlanCreditsTx(
      client,
      billingAccountId,
      product,
      subscriptionId,
      reason,
    ),
  );
}

export async function revokeCreditGrant(
  pool: Pool,
  grantId: string,
  reason: string,
  idempotencyKey: string,
): Promise<{ revoked: bigint; balance: bigint }> {
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `credit-revoke:${idempotencyKey}`,
    ]);
    const found = await client.query<{ account_id: string }>(
      `SELECT account_id FROM billing.credit_grants WHERE id=$1`,
      [grantId],
    );
    if (!found.rows[0]) missing("Credit grant not found");
    const locked = await lockCreditAccountTx(client, found.rows[0].account_id);
    const grant = await client.query<{
      id: string;
      account_id: string;
      product_key: string;
      remaining: string;
      billing_account_id: string;
    }>(
      `SELECT g.id, g.account_id, g.product_key, g.remaining::text, a.billing_account_id
         FROM billing.credit_grants g
         JOIN billing.credit_accounts a ON a.id=g.account_id
        WHERE g.id=$1 FOR UPDATE`,
      [grantId],
    );
    if (!grant.rows[0]) missing("Credit grant not found");
    const row = grant.rows[0];
    const existing = await client.query<{
      id: string;
      account_id: string;
      grant_id: string | null;
      amount: string;
      balance_after: string;
    }>(
      `SELECT id, account_id, grant_id, amount::text, balance_after::text
         FROM billing.credit_ledger WHERE idempotency_key=$1`,
      [`revoke:${idempotencyKey}`],
    );
    if (existing.rows[0]) {
      const prior = existing.rows[0];
      if (prior.account_id !== row.account_id || prior.grant_id !== grantId)
        conflict("Revocation idempotency key is already used for another grant");
      return {
        revoked: -BigInt(prior.amount),
        balance: BigInt(prior.balance_after),
      };
    }
    const amount = BigInt(row.remaining);
    if (amount <= 0n) return { revoked: 0n, balance: locked.balance };
    await client.query(
      `UPDATE billing.credit_grants SET remaining=0, frozen=0 WHERE id=$1`,
      [grantId],
    );
    await client.query(
      `UPDATE billing.payment_dispute_freezes
          SET frozen_micro_usd=0, updated_at=now()
        WHERE grant_id=$1 AND frozen_micro_usd>0`,
      [grantId],
    );
    const after = locked.balance - amount;
    await client.query(
      `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
      [row.account_id, after.toString()],
    );
    await client.query(
      `INSERT INTO billing.credit_ledger(
         id, account_id, product_key, grant_id, type, amount, balance_after,
         reference, idempotency_key, metadata
       ) VALUES($1,$2,$3,$4,'adjustment',$5,$6,$7,$8,$9)`,
      [
        `crl_${randomUUID()}`,
        row.account_id,
        row.product_key,
        grantId,
        (-amount).toString(),
        after.toString(),
        `revoke:${idempotencyKey}`,
        `revoke:${idempotencyKey}`,
        JSON.stringify({ reason }),
      ],
    );
    await client.query(
      `UPDATE billing.accounts
          SET entitlements_revision=entitlements_revision+1, updated_at=now()
        WHERE id=$1`,
      [row.billing_account_id],
    );
    await reconcileOpenDisputeFreezesTx(client, row.account_id, {
      stage: "revoke_reconcile",
    });
    return { revoked: amount, balance: after };
  });
}

export async function setCreditBalance(
  pool: Pool,
  input: {
    billingAccountId: string;
    product: BillingProduct;
    targetBalance: bigint;
    reason: string;
    reference: string | null;
    actorId: string;
    idempotencyKey: string;
  },
): Promise<{ balance: bigint; adjustment: bigint; replayed: boolean }> {
  if (input.targetBalance < 0n) bad("Credit balance cannot be negative");
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `credit-balance:${input.idempotencyKey}`,
    ]);
    const account = await ensureCreditAccountTx(client, input.billingAccountId);
    const locked = await lockCreditAccountTx(client, account.id);
    const existing = await client.query<{
      account_id: string;
      product_key: string;
      amount: string;
      balance_after: string;
    }>(
      `SELECT account_id, product_key, amount::text, balance_after::text
         FROM billing.credit_ledger WHERE idempotency_key=$1`,
      [`balance:${input.idempotencyKey}`],
    );
    if (existing.rows[0]) {
      const prior = existing.rows[0];
      if (
        prior.account_id !== account.id ||
        prior.product_key !== input.product ||
        BigInt(prior.balance_after) !== input.targetBalance
      )
        conflict("Balance adjustment idempotency key is already used with different details");
      return {
        balance: BigInt(prior.balance_after),
        adjustment: BigInt(prior.amount),
        replayed: true,
      };
    }
    const balance = locked.balance;
    const adjustment = input.targetBalance - balance;
    if (adjustment !== 0n)
      await client.query(
        `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
        [account.id, input.targetBalance.toString()],
      );
    await client.query(
      `INSERT INTO billing.credit_ledger(
         id, account_id, product_key, type, amount, balance_after,
         reference, idempotency_key, metadata
       ) VALUES($1,$2,$3,'adjustment',$4,$5,$6,$7,$8)`,
      [
        `crl_${randomUUID()}`,
        account.id,
        input.product,
        adjustment.toString(),
        input.targetBalance.toString(),
        input.reference,
        `balance:${input.idempotencyKey}`,
        JSON.stringify({ reason: input.reason, actorId: input.actorId }),
      ],
    );
    await client.query(
      `UPDATE billing.accounts
          SET entitlements_revision=entitlements_revision+1, updated_at=now()
        WHERE id=$1`,
      [input.billingAccountId],
    );
    if (adjustment !== 0n) {
      await reconcileOpenDisputeFreezesTx(client, account.id, {
        stage: "balance_adjustment_reconcile",
      });
    }
    return {
      balance: input.targetBalance,
      adjustment,
      replayed: false,
    };
  });
}

interface ReservationRow {
  id: string;
  account_id: string;
  product_key: BillingProduct;
  workspace_id: string | null;
  reference: string | null;
  idempotency_key: string;
  reserved_micro_usd: string;
  settled_micro_usd: string;
  status: "reserved" | "settled" | "released" | "expired";
  expires_at: Date;
  metadata: Record<string, unknown> | null;
}

const RESERVATION_COLUMNS = `id, account_id, product_key, workspace_id, reference, idempotency_key,
  reserved_micro_usd::text, settled_micro_usd::text, status, expires_at, metadata`;

export interface ReserveCreditsInput {
  billingAccountId: string;
  product: BillingProduct;
  workspaceId?: string | null;
  amountMicroUsd: bigint | number | string;
  reference?: string | null;
  idempotencyKey: string;
  expiresAt: Date;
  metadata?: Record<string, unknown>;
}

async function monthlyProductSpendMicroUsd(
  client: Pool | PoolClient,
  billingAccountId: string,
  creditAccountId: string,
  product: BillingProduct,
  workspaceId: string | null,
): Promise<bigint> {
  const result = await client.query<{ spent: string }>(
    `SELECT (
       COALESCE((
         SELECT SUM(credits_charged)
           FROM billing.usage_events
          WHERE billing_account_id = $1
            AND product = $2
            AND ($3::text IS NULL OR workspace_id = $3)
            AND occurred_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
       ), 0)
       +
       COALESCE((
         SELECT SUM(reserved_micro_usd)
           FROM billing.credit_reservations
          WHERE account_id = $4
            AND product_key = $2
            AND ($3::text IS NULL OR workspace_id = $3)
            AND status = 'reserved'
            AND expires_at > now()
       ), 0)
     )::text AS spent`,
    [billingAccountId, product, workspaceId, creditAccountId],
  );
  return BigInt(result.rows[0]?.spent ?? "0");
}

export async function listSpendCaps(
  pool: Pool | PoolClient,
  billingAccountId: string,
): Promise<BillingSpendCap[]> {
  const account = await pool.query<{ id: string }>(
    `SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [billingAccountId],
  );
  const creditAccountId = account.rows[0]?.id ?? "";
  const caps = await pool.query<{
    id: string;
    product_key: BillingProduct;
    workspace_id: string | null;
    monthly_limit_micro_usd: string;
    active: boolean;
  }>(
    `SELECT id, product_key, workspace_id, monthly_limit_micro_usd::text, active
       FROM billing.spend_caps
      WHERE billing_account_id=$1
      ORDER BY product_key, workspace_id NULLS FIRST`,
    [billingAccountId],
  );
  const out: BillingSpendCap[] = [];
  for (const row of caps.rows) {
    const spent = creditAccountId
      ? await monthlyProductSpendMicroUsd(
          pool,
          billingAccountId,
          creditAccountId,
          row.product_key,
          row.workspace_id,
        )
      : 0n;
    out.push({
      id: row.id,
      product: row.product_key,
      workspaceId: row.workspace_id,
      monthlyLimitMicroUsd: row.monthly_limit_micro_usd,
      active: row.active,
      currentSpentMicroUsd: spent.toString(),
    });
  }
  return out;
}

export async function upsertSpendCap(
  pool: Pool,
  input: {
    billingAccountId: string;
    product: BillingProduct;
    workspaceId?: string | null;
    monthlyLimitMicroUsd: bigint | number | string;
    active?: boolean;
  },
): Promise<BillingSpendCap> {
  const product = slug(input.product, "Product");
  const workspaceId = optionalText(input.workspaceId, 256);
  const limit = bigValue(input.monthlyLimitMicroUsd, "Monthly spend cap", 0n);
  const active = input.active ?? true;
  const existingProduct = await pool.query(
    `SELECT 1 FROM billing.catalog_products WHERE key=$1 AND active=true`,
    [product],
  );
  if (!existingProduct.rowCount) bad(`Unknown or inactive product: ${product}`);
  const result = await pool.query<{
    id: string;
    product_key: BillingProduct;
    workspace_id: string | null;
    monthly_limit_micro_usd: string;
    active: boolean;
  }>(
    `INSERT INTO billing.spend_caps(
       id, billing_account_id, product_key, workspace_id, monthly_limit_micro_usd, active
     ) VALUES($1,$2,$3,$4,$5,$6)
     ON CONFLICT (billing_account_id, product_key, COALESCE(workspace_id, '')) DO UPDATE SET
       monthly_limit_micro_usd=EXCLUDED.monthly_limit_micro_usd,
       active=EXCLUDED.active,
       updated_at=now()
     RETURNING id, product_key, workspace_id, monthly_limit_micro_usd::text, active`,
    [`cap_${randomUUID()}`, input.billingAccountId, product, workspaceId, limit.toString(), active],
  );
  const row = result.rows[0]!;
  return {
    id: row.id,
    product: row.product_key,
    workspaceId: row.workspace_id,
    monthlyLimitMicroUsd: row.monthly_limit_micro_usd,
    active: row.active,
  };
}

export async function deleteSpendCap(
  pool: Pool,
  billingAccountId: string,
  capId: string,
): Promise<{ deleted: boolean }> {
  const result = await pool.query(
    `DELETE FROM billing.spend_caps WHERE id=$1 AND billing_account_id=$2`,
    [capId, billingAccountId],
  );
  if (!result.rowCount) missing("Spend cap not found");
  return { deleted: true };
}

/**
 * Atomically reserve credit balance for an in-flight charge. Locks the credit
 * account row so concurrent requests can never reserve more than the available
 * balance (balance - reserved_balance) or bypass active spend caps.
 */
export async function reserveCredits(
  pool: Pool,
  input: ReserveCreditsInput,
): Promise<BillingCreditReservationResult> {
  const amount = bigValue(input.amountMicroUsd, "Reservation amount", 1n);
  const idempotencyKey = text(input.idempotencyKey, "Reservation idempotency key", 240);
  const reference = optionalText(input.reference, 240);
  const workspaceId = optionalText(input.workspaceId, 256);
  if (!(input.expiresAt instanceof Date) || !Number.isFinite(input.expiresAt.getTime()))
    bad("Reservation expiry is invalid");
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `credit-reservation:${idempotencyKey}`,
    ]);
    const account = await ensureCreditAccountTx(client, input.billingAccountId);
    const locked = await lockCreditAccountTx(client, account.id);
    const existing = await client.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM billing.credit_reservations
        WHERE idempotency_key=$1`,
      [idempotencyKey],
    );
    if (existing.rows[0]) {
      const reservation = existing.rows[0];
      if (reservation.account_id !== account.id || reservation.product_key !== input.product)
        conflict("Reservation idempotency key is already used for another account or product");
      if (BigInt(reservation.reserved_micro_usd) !== amount)
        conflict("Reservation idempotency key is already used with another amount");
      if (reservation.workspace_id !== workspaceId)
        conflict("Reservation idempotency key is already used for another workspace");
      const summary = await getCreditSummary(client, input.billingAccountId);
      return {
        reserved: reservation.status === "reserved" || reservation.status === "settled",
        replayed: true,
        reservationId: reservation.id,
        status: reservation.status,
        reservedMicroUsd: reservation.reserved_micro_usd,
        availableMicroUsd: summary.available,
        requiredMicroUsd: amount.toString(),
        rejectionReason: null,
      };
    }
    const balance = locked.balance;
    const reserved = locked.reserved;
    const frozenRow = await client.query<{ frozen: string }>(
      `SELECT COALESCE(SUM(frozen),0)::text AS frozen
         FROM billing.credit_grants WHERE account_id=$1 AND remaining>0`,
      [account.id],
    );
    const frozenTotal = BigInt(frozenRow.rows[0]?.frozen ?? "0");
    const rawAvailable = balance - reserved - frozenTotal;
    const available = rawAvailable > 0n ? rawAvailable : 0n;

    const caps = await client.query<{
      workspace_id: string | null;
      monthly_limit_micro_usd: string;
    }>(
      `SELECT workspace_id, monthly_limit_micro_usd::text
         FROM billing.spend_caps
        WHERE billing_account_id=$1
          AND product_key=$2
          AND active=true
          AND (workspace_id IS NULL OR ($3::text IS NOT NULL AND workspace_id=$3))`,
      [input.billingAccountId, input.product, workspaceId],
    );
    for (const cap of caps.rows) {
      const spent = await monthlyProductSpendMicroUsd(
        client,
        input.billingAccountId,
        account.id,
        input.product,
        cap.workspace_id,
      );
      if (spent + amount > BigInt(cap.monthly_limit_micro_usd)) {
        return {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: available.toString(),
          requiredMicroUsd: amount.toString(),
          rejectionReason: "spend_cap_exceeded" as const,
        };
      }
    }

    if (amount > available)
      return {
        reserved: false,
        replayed: false,
        reservationId: null,
        status: null,
        reservedMicroUsd: "0",
        availableMicroUsd: available.toString(),
        requiredMicroUsd: amount.toString(),
        rejectionReason: "insufficient_balance" as const,
      };
    const reservationId = `crr_${randomUUID()}`;
    await client.query(
      `UPDATE billing.credit_accounts
          SET reserved_balance=reserved_balance+$2, updated_at=now()
        WHERE id=$1`,
      [account.id, amount.toString()],
    );
    await client.query(
      `INSERT INTO billing.credit_reservations(
         id, account_id, product_key, workspace_id, reference, idempotency_key,
         reserved_micro_usd, status, expires_at, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,'reserved',$8,$9)`,
      [
        reservationId,
        account.id,
        input.product,
        workspaceId,
        reference,
        idempotencyKey,
        amount.toString(),
        input.expiresAt,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    return {
      reserved: true,
      replayed: false,
      reservationId,
      status: "reserved" as const,
      reservedMicroUsd: amount.toString(),
      availableMicroUsd: (available - amount).toString(),
      requiredMicroUsd: amount.toString(),
      rejectionReason: null,
    };
  });
}

export interface SettleCreditReservationInput {
  billingAccountId: string;
  product: BillingProduct;
  tenantId: string;
  workspaceId?: string | null;
  reservationId: string;
  actualMicroUsd: bigint | number | string;
  meterKey?: string | null;
  reference?: string | null;
  metadata?: Record<string, unknown>;
}

/**
 * Release the held reservation and debit the actual settled amount. Any
 * shortfall beyond available credit is recorded rather than overdrawing the
 * wallet or consuming other active holds. A reservation that expired after
 * provider delivery may still settle once under the original reservation
 * identity; expiry already released the hold so reserved balance is not
 * reduced twice. Explicitly released reservations cannot be settled.
 * Idempotent once the reservation is settled.
 */
export async function settleCreditReservation(
  pool: Pool,
  input: SettleCreditReservationInput,
): Promise<BillingCreditSettlementResult> {
  const actual = bigValue(input.actualMicroUsd, "Settled amount", 0n);
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const reference = optionalText(input.reference, 240);
  const meterKey = optionalText(input.meterKey, 120);
  return transaction(pool, async (client) => {
    const account = await ensureCreditAccountTx(client, input.billingAccountId);
    const locked = await lockCreditAccountTx(client, account.id);
    const reservation = await client.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM billing.credit_reservations
        WHERE id=$1 FOR UPDATE`,
      [input.reservationId],
    );
    const row = reservation.rows[0];
    if (!row || row.account_id !== account.id || row.product_key !== input.product)
      missing("Credit reservation not found");
    if (row.status === "settled") {
      if (BigInt(row.settled_micro_usd) !== actual)
        conflict("Credit reservation was already settled with a different amount");
      const metadata = row.metadata ?? {};
      const existingLedger = await client.query<{
        id: string;
        amount: string;
        balance_after: string;
      }>(
        `SELECT id, amount::text, balance_after::text
           FROM billing.credit_ledger WHERE idempotency_key=$1`,
        [`debit:reservation:${row.id}`],
      );
      const ledger = existingLedger.rows[0];
      const charged =
        metadata.chargedMicroUsd != null
          ? BigInt(String(metadata.chargedMicroUsd))
          : ledger
            ? -BigInt(ledger.amount)
            : 0n;
      const shortfall =
        metadata.shortfallMicroUsd != null
          ? BigInt(String(metadata.shortfallMicroUsd))
          : BigInt(row.settled_micro_usd) > charged
            ? BigInt(row.settled_micro_usd) - charged
            : 0n;
      const summary = await getCreditSummary(client, input.billingAccountId);
      return {
        settled: true,
        replayed: true,
        reservationId: row.id,
        status: "settled" as const,
        chargedMicroUsd: wire(charged),
        shortfallMicroUsd: wire(shortfall),
        balance:
          metadata.balanceAfterMicroUsd != null
            ? String(metadata.balanceAfterMicroUsd)
            : (ledger?.balance_after ?? summary.balance),
        ledgerId:
          typeof metadata.ledgerId === "string"
            ? metadata.ledgerId
            : (ledger?.id ?? null),
      };
    }
    const expired = row.status === "expired";
    if (row.status !== "reserved" && !expired)
      conflict(`Credit reservation is ${row.status} and cannot be settled`);
    // Expiry already released the hold. Only a still-reserved hold needs its
    // reserved balance removed; settling an expired hold must not release it a
    // second time or touch other active holds.
    if (row.status === "reserved") {
      const reservedAmount = BigInt(row.reserved_micro_usd);
      const nextReserved = locked.reserved > reservedAmount ? locked.reserved - reservedAmount : 0n;
      await client.query(
        `UPDATE billing.credit_accounts
            SET reserved_balance=$2, updated_at=now()
          WHERE id=$1`,
        [account.id, nextReserved.toString()],
      );
    }
    const workspaceId = optionalText(input.workspaceId, 256) ?? row.workspace_id;
    const debit = await debitCreditsLockedTx(client, account.id, {
      billingAccountId: input.billingAccountId,
      product: input.product,
      amount: actual,
      reference: reference ?? `reservation:${row.id}`,
      idempotencyKey: `reservation:${row.id}`,
      metadata: {
        reservationId: row.id,
        workspaceId,
        ...(expired ? { settledAfterExpiry: true } : {}),
        ...(input.metadata ?? {}),
      },
    });
    await client.query(
      `UPDATE billing.credit_reservations
          SET status='settled', settled_micro_usd=$2,
              metadata=metadata || $3::jsonb, updated_at=now()
        WHERE id=$1`,
      [
        row.id,
        actual.toString(),
        JSON.stringify({
          settledAt: new Date().toISOString(),
          meterKey,
          reference,
          workspaceId,
          chargedMicroUsd: debit.charged.toString(),
          shortfallMicroUsd: debit.shortfall.toString(),
          reconciliationRequired: debit.shortfall > 0n,
          ledgerId: debit.ledgerId,
          balanceAfterMicroUsd: debit.balance.toString(),
          ...(expired
            ? { settledAfterExpiry: true, priorStatus: "expired" }
            : {}),
        }),
      ],
    );
    if (meterKey) {
      await client.query(
        `INSERT INTO billing.usage_events(
           id, billing_account_id, product, tenant_id, workspace_id, meter_key, quantity,
           occurred_at, source_type, source_id, idempotency_key,
           currency, credits_charged, credit_ledger_id, metadata
         ) VALUES($1,$2,$3,$4,$5,$6,$7,now(),'credit_reservation',$8,$9,'USD',$10,$11,$12)
         ON CONFLICT (idempotency_key) DO NOTHING`,
        [
          `use_${randomUUID()}`,
          input.billingAccountId,
          input.product,
          tenantId,
          workspaceId,
          meterKey,
          actual.toString(),
          row.id,
          `settlement:${row.id}:${meterKey}`,
          debit.charged.toString(),
          debit.ledgerId,
          JSON.stringify({
            reference: reference ?? row.reference,
            ...(input.metadata ?? {}),
            ...(expired ? { settledAfterExpiry: true } : {}),
            ...(debit.shortfall > 0n ? { reconciliationRequired: true } : {}),
          }),
        ],
      );
    }
    await reconcileOpenDisputeFreezesTx(client, account.id, {
      stage: "reservation_settle_reconcile",
    });
    await client.query(
      `UPDATE billing.accounts
          SET entitlements_revision=entitlements_revision+1, updated_at=now()
        WHERE id=$1`,
      [input.billingAccountId],
    );
    return {
      settled: true,
      replayed: false,
      reservationId: row.id,
      status: "settled" as const,
      chargedMicroUsd: wire(debit.charged),
      shortfallMicroUsd: wire(debit.shortfall),
      balance: wire(debit.balance),
      ledgerId: debit.ledgerId,
    };
  });
}

export async function releaseCreditReservation(
  pool: Pool,
  input: {
    billingAccountId: string;
    reservationId: string;
    reason?: string | null;
  },
): Promise<BillingCreditReleaseResult> {
  const reason = optionalText(input.reason, 240);
  return transaction(pool, async (client) => {
    const account = await ensureCreditAccountTx(client, input.billingAccountId);
    const locked = await lockCreditAccountTx(client, account.id);
    const reservation = await client.query<ReservationRow>(
      `SELECT ${RESERVATION_COLUMNS} FROM billing.credit_reservations
        WHERE id=$1 FOR UPDATE`,
      [input.reservationId],
    );
    const row = reservation.rows[0];
    if (!row || row.account_id !== account.id) missing("Credit reservation not found");
    if (row.status === "released" || row.status === "expired")
      return { released: true, replayed: true, reservationId: row.id, status: row.status };
    if (row.status !== "reserved")
      conflict(`Credit reservation is ${row.status} and cannot be released`);
    const amount = BigInt(row.reserved_micro_usd);
    const nextReserved = locked.reserved > amount ? locked.reserved - amount : 0n;
    await client.query(
      `UPDATE billing.credit_accounts
          SET reserved_balance=$2, updated_at=now()
        WHERE id=$1`,
      [account.id, nextReserved.toString()],
    );
    await client.query(
      `UPDATE billing.credit_reservations
          SET status='released', metadata=metadata || $2::jsonb, updated_at=now()
        WHERE id=$1`,
      [row.id, JSON.stringify({ releasedAt: new Date().toISOString(), reason })],
    );
    await reconcileOpenDisputeFreezesTx(client, account.id, {
      stage: "reservation_release_reconcile",
    });
    return { released: true, replayed: false, reservationId: row.id, status: "released" as const };
  });
}

/**
 * Expire reservations past their TTL so crashed or abandoned requests cannot
 * permanently hold customer credit balance.
 */
export async function expireCreditReservations(pool: Pool, limit = 100): Promise<number> {
  return transaction(pool, async (client) => {
    const candidates = await client.query<{ id: string; account_id: string }>(
      `SELECT id, account_id
         FROM billing.credit_reservations
        WHERE status='reserved' AND expires_at<=now()
        ORDER BY expires_at
        LIMIT $1`,
      [Math.min(500, Math.max(1, limit))],
    );
    const ordered = [...candidates.rows].sort((a, b) =>
      a.account_id === b.account_id
        ? a.id.localeCompare(b.id)
        : a.account_id.localeCompare(b.account_id),
    );
    let expired = 0;
    for (const candidate of ordered) {
      const locked = await lockCreditAccountTx(client, candidate.account_id);
      const rowResult = await client.query<{ id: string; reserved_micro_usd: string }>(
        `SELECT id, reserved_micro_usd::text
           FROM billing.credit_reservations
          WHERE id=$1 AND status='reserved' AND expires_at<=now()
          FOR UPDATE`,
        [candidate.id],
      );
      const row = rowResult.rows[0];
      if (!row) continue;
      const amount = BigInt(row.reserved_micro_usd);
      const nextReserved = locked.reserved > amount ? locked.reserved - amount : 0n;
      await client.query(
        `UPDATE billing.credit_accounts
            SET reserved_balance=$2, updated_at=now()
          WHERE id=$1`,
        [candidate.account_id, nextReserved.toString()],
      );
      await client.query(
        `UPDATE billing.credit_reservations
            SET status='expired', metadata=metadata || $2::jsonb, updated_at=now()
          WHERE id=$1`,
        [row.id, JSON.stringify({ expiredAt: new Date().toISOString() })],
      );
      await reconcileOpenDisputeFreezesTx(client, candidate.account_id, {
        stage: "reservation_expire_reconcile",
      });
      expired++;
    }
    return expired;
  });
}

/**
 * Revoke the remaining balance of PURCHASE credit grants matching a checkout
 * reference (full refund or disputed payment). Returns granted vs revoked
 * totals so callers can flag consumed credits for reconciliation.
 */
export async function revokeUnspentPurchaseCreditsTx(
  client: PoolClient,
  billingAccountId: string,
  product: BillingProduct,
  reference: string,
  reason: string,
): Promise<{ granted: bigint; revoked: bigint }> {
  const account = await ensureCreditAccountTx(client, billingAccountId);
  const locked = await lockCreditAccountTx(client, account.id);
  const grants = await client.query<{ id: string; amount: string; remaining: string }>(
    `SELECT id, amount::text, remaining::text
       FROM billing.credit_grants
      WHERE account_id=$1 AND product_key=$2 AND source='PURCHASE'
        AND reference=$3
      FOR UPDATE`,
    [account.id, product, reference],
  );
  let granted = 0n;
  let revoked = 0n;
  let balance = locked.balance;
  for (const grant of grants.rows) {
    const amount = BigInt(grant.amount);
    const remaining = BigInt(grant.remaining);
    granted += amount;
    if (remaining <= 0n) continue;
    revoked += remaining;
    await client.query(
      `UPDATE billing.credit_grants SET remaining=0, frozen=0 WHERE id=$1`,
      [grant.id],
    );
    await client.query(
      `UPDATE billing.payment_dispute_freezes
          SET frozen_micro_usd=0, updated_at=now()
        WHERE grant_id=$1 AND frozen_micro_usd>0`,
      [grant.id],
    );
    balance -= remaining;
    await client.query(
      `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
      [account.id, balance.toString()],
    );
    await client.query(
      `INSERT INTO billing.credit_ledger(
         id, account_id, product_key, grant_id, type, amount, balance_after,
         reference, idempotency_key, metadata
       ) VALUES($1,$2,$3,$4,'adjustment',$5,$6,$7,$8,$9)
       ON CONFLICT (idempotency_key) DO NOTHING`,
      [
        `crl_${randomUUID()}`,
        account.id,
        product,
        grant.id,
        (-remaining).toString(),
        balance.toString(),
        `revoke:${grant.id}`,
        `revoke:${grant.id}`,
        JSON.stringify({ reason, reference }),
      ],
    );
  }
  if (revoked > 0n) {
    await reconcileOpenDisputeFreezesTx(client, account.id, {
      stage: "revoke_reconcile",
    });
  }
  return { granted, revoked };
}
