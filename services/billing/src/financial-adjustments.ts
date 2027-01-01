import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { BillingCreditNoteSummary, BillingProduct } from "@kasitek-labs/contracts";
import { bumpEntitlementRevision } from "./accounts.js";
import {
  ensureCreditAccountTx,
  lockCreditAccountTx,
  type LockedCreditAccount,
} from "./credits.js";
import { transaction } from "./db.js";
import {
  createCreditNoteTx,
  markInvoiceRefunded,
  type CreditNoteRow,
} from "./invoices.js";
import { enqueueNotificationTx } from "./notifications.js";
import type { BillingProvider, ProviderEvent } from "./paystack.js";
import {
  bad,
  conflict,
  jsonStringify,
  missing,
  optionalText,
  roundDivide,
  text,
} from "./util.js";

interface ChargeRow {
  id: string;
  billing_account_id: string;
  provider: string;
  provider_transaction_id: string;
  reference: string;
  kind: "charge";
  status: string;
  amount_minor: string;
  currency: string;
  invoice_id: string | null;
  subscription_id: string | null;
  checkout_id: string | null;
}

interface InvoiceRow {
  id: string;
  invoice_number: string;
  billing_account_id: string;
  subscription_id: string | null;
  checkout_id: string | null;
  provider: string | null;
  status: string;
  currency: string;
  subtotal_minor: string;
  tax_minor: string;
  total_minor: string;
  period_start: Date | null;
  period_end: Date | null;
  snapshot: unknown;
}

interface GrantRow {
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
}

interface AdjustmentRow {
  id: string;
  charge_transaction_id: string;
  billing_account_id: string;
  provider: string;
  charge_reference: string;
  invoice_id: string | null;
  charge_amount_minor: bigint;
  currency: string;
  refunded_minor: bigint;
  dispute_loss_minor: bigint;
  reversed_minor: bigint;
  metadata: Record<string, unknown>;
}

interface DisputeRow {
  id: string;
  billing_account_id: string;
  provider: string;
  provider_dispute_id: string;
  charge_transaction_id: string;
  charge_reference: string;
  invoice_id: string | null;
  amount_minor: string;
  currency: string;
  status: "open" | "released" | "finalized";
  provider_status: string | null;
  resolution: string | null;
  loss_amount_minor: string | null;
  resolved_by: string | null;
  resolution_reason: string | null;
  resolved_at: Date | null;
  metadata: unknown;
  created_at: Date;
  updated_at: Date;
}

const CHARGE_COLUMNS = `id, billing_account_id, provider, provider_transaction_id,
  reference, kind, status, amount_minor::text, currency, invoice_id,
  subscription_id, checkout_id`;

const INVOICE_COLUMNS = `id, invoice_number, billing_account_id, subscription_id,
  checkout_id, provider, status, currency, subtotal_minor::text,
  tax_minor::text, total_minor::text, period_start, period_end, snapshot`;

const GRANT_COLUMNS = `id, account_id, product_key, source, amount::text,
  remaining::text, frozen::text, reversed::text, starts_at, ends_at,
  reference, metadata`;

const ADJUSTMENT_COLUMNS = `id, charge_transaction_id, billing_account_id,
  provider, charge_reference, invoice_id, charge_amount_minor::text, currency,
  refunded_minor::text, dispute_loss_minor::text, reversed_minor::text, metadata`;

const DISPUTE_COLUMNS = `id, billing_account_id, provider, provider_dispute_id,
  charge_transaction_id, charge_reference, invoice_id, amount_minor::text,
  currency, status, provider_status, resolution, loss_amount_minor::text,
  resolved_by, resolution_reason, resolved_at, metadata, created_at, updated_at`;

function grantFromRow(row: Record<string, unknown>): GrantRow {
  return {
    id: String(row.id),
    account_id: String(row.account_id),
    product_key: String(row.product_key),
    source: String(row.source),
    amount: BigInt(String(row.amount)),
    remaining: BigInt(String(row.remaining)),
    frozen: BigInt(String(row.frozen)),
    reversed: BigInt(String(row.reversed)),
    starts_at: row.starts_at as Date,
    ends_at: (row.ends_at as Date | null) ?? null,
    reference: (row.reference as string | null) ?? null,
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
  };
}

function adjustmentFromRow(row: Record<string, unknown>): AdjustmentRow {
  return {
    id: String(row.id),
    charge_transaction_id: String(row.charge_transaction_id),
    billing_account_id: String(row.billing_account_id),
    provider: String(row.provider),
    charge_reference: String(row.charge_reference),
    invoice_id: (row.invoice_id as string | null) ?? null,
    charge_amount_minor: BigInt(String(row.charge_amount_minor)),
    currency: String(row.currency),
    refunded_minor: BigInt(String(row.refunded_minor)),
    dispute_loss_minor: BigInt(String(row.dispute_loss_minor)),
    reversed_minor: BigInt(String(row.reversed_minor)),
    metadata: (row.metadata as Record<string, unknown> | null) ?? {},
  };
}

function mapCreditNote(row: CreditNoteRow): BillingCreditNoteSummary {
  return {
    id: row.id,
    creditNoteNumber: row.credit_note_number,
    invoiceId: row.invoice_id,
    kind: row.kind,
    status: row.status,
    currency: row.currency,
    subtotalMinor: row.subtotal_minor,
    taxMinor: row.tax_minor,
    totalMinor: row.total_minor,
    reason: row.reason,
    provider: row.provider,
    providerReference: row.provider_reference,
    issuedAt: row.issued_at.toISOString(),
  };
}

function mapDispute(row: DisputeRow, frozenMicroUsd: bigint) {
  return {
    id: row.id,
    billingAccountId: row.billing_account_id,
    provider: row.provider,
    providerDisputeId: row.provider_dispute_id,
    chargeReference: row.charge_reference,
    invoiceId: row.invoice_id,
    amountMinor: row.amount_minor,
    currency: row.currency,
    status: row.status,
    providerStatus: row.provider_status,
    resolution: row.resolution,
    lossAmountMinor: row.loss_amount_minor,
    frozenMicroUsd: frozenMicroUsd.toString(),
    resolvedBy: row.resolved_by,
    resolutionReason: row.resolution_reason,
    resolvedAt: row.resolved_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

async function recordIssue(
  db: Pool | PoolClient,
  input: {
    billingAccountId: string | null;
    provider: string;
    resourceType: string;
    resourceId: string;
    issueType: string;
    details: unknown;
  },
): Promise<void> {
  const fingerprint = `${input.provider}:${input.resourceType}:${input.resourceId}:${input.issueType}`;
  await db.query(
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
      input.billingAccountId,
      input.provider,
      input.resourceType,
      input.resourceId,
      input.issueType,
      jsonStringify(input.details ?? {}),
    ],
  );
}

async function findChargeByReference(
  db: Pool | PoolClient,
  provider: string,
  reference: string,
): Promise<ChargeRow | null> {
  const result = await db.query<ChargeRow>(
    `SELECT ${CHARGE_COLUMNS}
       FROM billing.provider_transactions
      WHERE provider=$1 AND reference=$2 AND kind='charge'
      ORDER BY created_at DESC LIMIT 1`,
    [provider, reference],
  );
  return result.rows[0] ?? null;
}

async function findChargeById(
  db: Pool | PoolClient,
  id: string,
): Promise<ChargeRow | null> {
  const result = await db.query<ChargeRow>(
    `SELECT ${CHARGE_COLUMNS}
       FROM billing.provider_transactions
      WHERE id=$1 AND kind='charge'`,
    [id],
  );
  return result.rows[0] ?? null;
}

async function loadInvoice(
  client: PoolClient,
  invoiceId: string,
): Promise<InvoiceRow | null> {
  const result = await client.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS} FROM billing.invoices WHERE id=$1`,
    [invoiceId],
  );
  return result.rows[0] ?? null;
}

async function lockAdjustmentTx(
  client: PoolClient,
  charge: ChargeRow,
): Promise<AdjustmentRow> {
  const existing = await client.query<AdjustmentRow>(
    `SELECT ${ADJUSTMENT_COLUMNS}
       FROM billing.payment_adjustments
      WHERE charge_transaction_id=$1 FOR UPDATE`,
    [charge.id],
  );
  if (existing.rows[0]) return adjustmentFromRow(existing.rows[0] as unknown as Record<string, unknown>);
  const chargeAmount = BigInt(charge.amount_minor);
  const priorRefund = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(amount_minor),0)::text AS total
       FROM billing.provider_transactions
      WHERE provider=$1 AND reference=$2 AND kind='refund' AND status='succeeded'`,
    [charge.provider, charge.reference],
  );
  const priorDispute = await client.query<{ total: string }>(
    `SELECT COALESCE(SUM(loss_amount_minor),0)::text AS total
       FROM billing.payment_disputes
      WHERE provider=$1 AND charge_transaction_id=$2 AND status='finalized'`,
    [charge.provider, charge.id],
  );
  const refunded = BigInt(priorRefund.rows[0]?.total ?? "0");
  const disputeLoss = BigInt(priorDispute.rows[0]?.total ?? "0");
  const combined = refunded > disputeLoss ? refunded : disputeLoss;
  const reversed = combined > chargeAmount ? chargeAmount : combined;
  const inserted = await client.query<AdjustmentRow>(
    `INSERT INTO billing.payment_adjustments(
       id, charge_transaction_id, billing_account_id, provider,
       charge_reference, invoice_id, charge_amount_minor, currency,
       refunded_minor, dispute_loss_minor, reversed_minor
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
     RETURNING ${ADJUSTMENT_COLUMNS}`,
    [
      `pad_${randomUUID()}`,
      charge.id,
      charge.billing_account_id,
      charge.provider,
      charge.reference,
      charge.invoice_id,
      chargeAmount.toString(),
      charge.currency,
      refunded.toString(),
      disputeLoss.toString(),
      reversed.toString(),
    ],
  );
  return adjustmentFromRow(inserted.rows[0] as unknown as Record<string, unknown>);
}

async function updateAdjustmentTx(
  client: PoolClient,
  adjustment: AdjustmentRow,
): Promise<void> {
  await client.query(
    `UPDATE billing.payment_adjustments
        SET refunded_minor=$2, dispute_loss_minor=$3, reversed_minor=$4,
            updated_at=now()
      WHERE id=$1`,
    [
      adjustment.id,
      adjustment.refunded_minor.toString(),
      adjustment.dispute_loss_minor.toString(),
      adjustment.reversed_minor.toString(),
    ],
  );
}

async function loadOriginalGrantsTx(
  client: PoolClient,
  charge: ChargeRow,
  invoice: InvoiceRow,
): Promise<GrantRow[]> {
  const account = await client.query<{ id: string }>(
    `SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1`,
    [charge.billing_account_id],
  );
  if (!account.rows[0]) return [];
  if (invoice.subscription_id) {
    const periodStart = invoice.period_start?.toISOString() ?? null;
    const result = await client.query<Record<string, unknown>>(
      `SELECT ${GRANT_COLUMNS.split(",")
        .map((column) => `g.${column.trim()}`)
        .join(", ")}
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
        account.rows[0].id,
        invoice.subscription_id,
        invoice.id,
        periodStart ? `plan:${invoice.subscription_id}:${periodStart}` : null,
        periodStart,
        invoice.period_end,
      ],
    );
    return result.rows.map(grantFromRow);
  }
  const checkoutId = invoice.checkout_id ?? charge.checkout_id;
  const result = await client.query<Record<string, unknown>>(
    `SELECT ${GRANT_COLUMNS.split(",")
      .map((column) => `g.${column.trim()}`)
      .join(", ")}
       FROM billing.credit_grants g
      WHERE g.account_id=$1 AND g.source='PURCHASE'
        AND (
          g.metadata->>'invoiceId'=$2
          OR g.reference=$3
          OR ($4::text IS NOT NULL AND g.metadata->>'checkoutId'=$4)
        )
      ORDER BY g.created_at, g.id
      FOR UPDATE OF g`,
    [account.rows[0].id, invoice.id, charge.reference, checkoutId],
  );
  return result.rows.map(grantFromRow);
}

async function reduceGrantFreezeAllocationsTx(
  client: PoolClient,
  grantId: string,
  amount: bigint,
): Promise<void> {
  if (amount <= 0n) return;
  let remaining = amount;
  const rows = await client.query<{ id: string; frozen_micro_usd: string }>(
    `SELECT id, frozen_micro_usd::text
       FROM billing.payment_dispute_freezes
      WHERE grant_id=$1 AND frozen_micro_usd>0
      ORDER BY created_at, id
      FOR UPDATE`,
    [grantId],
  );
  for (const row of rows.rows) {
    if (remaining <= 0n) break;
    const current = BigInt(row.frozen_micro_usd);
    const take = current < remaining ? current : remaining;
    await client.query(
      `UPDATE billing.payment_dispute_freezes
          SET frozen_micro_usd=frozen_micro_usd-$2, updated_at=now()
        WHERE id=$1`,
      [row.id, take.toString()],
    );
    remaining -= take;
  }
}

interface ReversalOutcome {
  grantedMicroUsd: bigint;
  targetReversedMicroUsd: bigint;
  revokedMicroUsd: bigint;
  consumedShortfallMicroUsd: bigint;
}

async function applyCreditReversalTx(
  client: PoolClient,
  input: {
    charge: ChargeRow;
    invoice: InvoiceRow;
    adjustment: AdjustmentRow;
    grants: GrantRow[];
    accountId: string;
    balance: { value: bigint };
    sourceKey: string;
    kind: "refund" | "dispute";
    providerReference: string;
    reason: string;
    metadata?: Record<string, unknown>;
  },
): Promise<ReversalOutcome> {
  const chargeAmount = input.adjustment.charge_amount_minor;
  let granted = 0n;
  let targetTotal = 0n;
  let revokedTotal = 0n;
  let shortfallTotal = 0n;
  for (const grant of input.grants) {
    const rounded =
      chargeAmount > 0n
        ? roundDivide(grant.amount * input.adjustment.reversed_minor, chargeAmount)
        : 0n;
    const target =
      rounded > grant.amount ? grant.amount : rounded < 0n ? 0n : rounded;
    const maxActual = grant.remaining + grant.reversed;
    const newActual =
      target > grant.reversed
        ? target < maxActual
          ? target
          : maxActual
        : grant.reversed;
    const revoke = newActual - grant.reversed;
    const shortfall = target > newActual ? target - newActual : 0n;
    granted += grant.amount;
    targetTotal += target;
    revokedTotal += revoke;
    shortfallTotal += shortfall;
    if (revoke <= 0n) continue;
    const oldFrozen = grant.frozen;
    const newRemaining = grant.remaining - revoke;
    // Reverse unfrozen credits first so a partial dispute freeze stays intact
    // until the remaining balance itself falls below the frozen share.
    const newFrozen = oldFrozen < newRemaining ? oldFrozen : newRemaining;
    const frozenReduction = oldFrozen - newFrozen;
    await client.query(
      `UPDATE billing.credit_grants
          SET remaining=$2, frozen=$3, reversed=$4
        WHERE id=$1`,
      [
        grant.id,
        newRemaining.toString(),
        newFrozen.toString(),
        newActual.toString(),
      ],
    );
    if (frozenReduction > 0n)
      await reduceGrantFreezeAllocationsTx(client, grant.id, frozenReduction);
    input.balance.value -= revoke;
    await client.query(
      `INSERT INTO billing.credit_ledger(
         id, account_id, product_key, grant_id, type, amount, balance_after,
         reference, idempotency_key, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        `crl_${randomUUID()}`,
        grant.account_id,
        grant.product_key,
        grant.id,
        input.kind === "refund" ? "refund" : "adjustment",
        (-revoke).toString(),
        input.balance.value.toString(),
        `${input.kind}:${input.providerReference}`,
        `adjustment:${input.sourceKey}:${grant.id}`,
        JSON.stringify({
          ...(input.metadata ?? {}),
          reason: input.reason,
          provider: input.charge.provider,
          providerReference: input.providerReference,
          chargeReference: input.charge.reference,
          kind: input.kind,
          grantAmountMicroUsd: grant.amount.toString(),
          targetReversedMicroUsd: target.toString(),
          shortfallMicroUsd: shortfall.toString(),
          cumulativeReversedMinor: input.adjustment.reversed_minor.toString(),
        }),
      ],
    );
    grant.remaining = newRemaining;
    grant.frozen = newFrozen;
    grant.reversed = newActual;
  }
  if (revokedTotal > 0n) {
    await client.query(
      `UPDATE billing.credit_accounts SET balance=$2, updated_at=now() WHERE id=$1`,
      [input.accountId, input.balance.value.toString()],
    );
  }
  if (shortfallTotal > 0n) {
    const isSubscription = Boolean(
      input.charge.subscription_id || input.invoice.subscription_id,
    );
    const issueType = `${isSubscription ? "subscription" : "credit_pack"}_${input.kind}_consumed_credits`;
    await recordIssue(client, {
      billingAccountId: input.charge.billing_account_id,
      provider: input.charge.provider,
      resourceType: isSubscription ? "subscription" : "credit_pack",
      resourceId: input.charge.reference,
      issueType,
      details: {
        kind: input.kind,
        providerReference: input.providerReference,
        chargeReference: input.charge.reference,
        product: input.grants[0]?.product_key ?? "kasitek",
        grantedMicroUsd: granted.toString(),
        targetReversedMicroUsd: targetTotal.toString(),
        revokedMicroUsd: revokedTotal.toString(),
        consumedMicroUsd: shortfallTotal.toString(),
        cumulativeReversedMinor: input.adjustment.reversed_minor.toString(),
      },
    });
  }
  return {
    grantedMicroUsd: granted,
    targetReversedMicroUsd: targetTotal,
    revokedMicroUsd: revokedTotal,
    consumedShortfallMicroUsd: shortfallTotal,
  };
}

async function releaseDisputeFreezeTx(
  client: PoolClient,
  disputeId: string,
): Promise<bigint> {
  const rows = await client.query<{
    id: string;
    grant_id: string;
    frozen_micro_usd: string;
  }>(
    `SELECT id, grant_id, frozen_micro_usd::text
       FROM billing.payment_dispute_freezes
      WHERE dispute_id=$1 AND frozen_micro_usd>0
      ORDER BY created_at, id
      FOR UPDATE`,
    [disputeId],
  );
  let released = 0n;
  for (const row of rows.rows) {
    const amount = BigInt(row.frozen_micro_usd);
    if (amount <= 0n) continue;
    await client.query(
      `UPDATE billing.credit_grants
          SET frozen=GREATEST(frozen-$2,0)
        WHERE id=$1`,
      [row.grant_id, amount.toString()],
    );
    await client.query(
      `UPDATE billing.payment_dispute_freezes
          SET frozen_micro_usd=0, updated_at=now()
        WHERE id=$1`,
      [row.id],
    );
    released += amount;
  }
  return released;
}

async function freezeForDisputeTx(
  client: PoolClient,
  input: {
    charge: ChargeRow;
    invoice: InvoiceRow;
    adjustment: AdjustmentRow;
    grants: GrantRow[];
    accountId: string;
    locked: LockedCreditAccount;
    disputeId: string;
    disputedAmountMinor: bigint;
  },
): Promise<{
  frozenMicroUsd: bigint;
  consumedShortfallMicroUsd: bigint;
}> {
  const chargeAmount = input.adjustment.charge_amount_minor;
  const potentialDisputeLoss =
    input.adjustment.dispute_loss_minor + input.disputedAmountMinor;
  const cappedDisputeLoss =
    potentialDisputeLoss > chargeAmount ? chargeAmount : potentialDisputeLoss;
  const potentialCombined =
    input.adjustment.refunded_minor > cappedDisputeLoss
      ? input.adjustment.refunded_minor
      : cappedDisputeLoss;
  const cappedCombined =
    potentialCombined > chargeAmount ? chargeAmount : potentialCombined;
  const frozenTotalRow = await client.query<{ frozen: string }>(
    `SELECT COALESCE(SUM(frozen),0)::text AS frozen
       FROM billing.credit_grants WHERE account_id=$1 AND remaining>0`,
    [input.accountId],
  );
  let totalFrozenAll = BigInt(frozenTotalRow.rows[0]?.frozen ?? "0");
  let frozenTotal = 0n;
  let consumedShortfallTotal = 0n;
  let targetAdditionalTotal = 0n;
  for (const grant of input.grants) {
    const rawTarget =
      chargeAmount > 0n
        ? roundDivide(grant.amount * cappedCombined, chargeAmount)
        : 0n;
    const potentialTarget = rawTarget > grant.amount ? grant.amount : rawTarget;
    const desiredAdditional =
      potentialTarget > grant.reversed ? potentialTarget - grant.reversed : 0n;
    const desiredFrozenTotal =
      grant.remaining < desiredAdditional ? grant.remaining : desiredAdditional;
    const additionalNeeded =
      desiredFrozenTotal > grant.frozen
        ? desiredFrozenTotal - grant.frozen
        : 0n;
    const consumedShortfall =
      desiredAdditional > grant.remaining
        ? desiredAdditional - grant.remaining
        : 0n;
    const rawAvailable = input.locked.balance - input.locked.reserved - totalFrozenAll;
    const accountAvailable = rawAvailable > 0n ? rawAvailable : 0n;
    const take =
      additionalNeeded < accountAvailable ? additionalNeeded : accountAvailable;
    targetAdditionalTotal += desiredAdditional;
    consumedShortfallTotal += consumedShortfall;
    if (take <= 0n) continue;
    await client.query(
      `UPDATE billing.credit_grants SET frozen=frozen+$2 WHERE id=$1`,
      [grant.id, take.toString()],
    );
    await client.query(
      `INSERT INTO billing.payment_dispute_freezes(
         id, dispute_id, grant_id, frozen_micro_usd
       ) VALUES($1,$2,$3,$4)
       ON CONFLICT (dispute_id, grant_id) DO UPDATE SET
         frozen_micro_usd=billing.payment_dispute_freezes.frozen_micro_usd + EXCLUDED.frozen_micro_usd,
         updated_at=now()`,
      [`pdf_${randomUUID()}`, input.disputeId, grant.id, take.toString()],
    );
    grant.frozen += take;
    totalFrozenAll += take;
    frozenTotal += take;
  }
  if (consumedShortfallTotal > 0n) {
    const isSubscription = Boolean(
      input.charge.subscription_id || input.invoice.subscription_id,
    );
    await recordIssue(client, {
      billingAccountId: input.charge.billing_account_id,
      provider: input.charge.provider,
      resourceType: isSubscription ? "subscription" : "credit_pack",
      resourceId: input.charge.reference,
      issueType: `${isSubscription ? "subscription" : "credit_pack"}_dispute_consumed_credits`,
      details: {
        stage: "dispute_open",
        product: input.grants[0]?.product_key ?? "kasitek",
        grantedMicroUsd: input.grants
          .reduce((sum, grant) => sum + grant.amount, 0n)
          .toString(),
        targetFrozenMicroUsd: targetAdditionalTotal.toString(),
        frozenMicroUsd: frozenTotal.toString(),
        consumedMicroUsd: consumedShortfallTotal.toString(),
        disputedAmountMinor: input.disputedAmountMinor.toString(),
        cumulativeReversedMinor: input.adjustment.reversed_minor.toString(),
      },
    });
  }
  return {
    frozenMicroUsd: frozenTotal,
    consumedShortfallMicroUsd: consumedShortfallTotal,
  };
}

async function loadDisputeByProviderTx(
  client: PoolClient,
  provider: string,
  providerDisputeId: string,
): Promise<DisputeRow | null> {
  const result = await client.query<DisputeRow>(
    `SELECT ${DISPUTE_COLUMNS}
       FROM billing.payment_disputes
      WHERE provider=$1 AND provider_dispute_id=$2 FOR UPDATE`,
    [provider, providerDisputeId],
  );
  return result.rows[0] ?? null;
}

async function loadDisputeByIdTx(
  client: PoolClient,
  id: string,
): Promise<DisputeRow | null> {
  const result = await client.query<DisputeRow>(
    `SELECT ${DISPUTE_COLUMNS}
       FROM billing.payment_disputes WHERE id=$1 FOR UPDATE`,
    [id],
  );
  return result.rows[0] ?? null;
}

interface ResolutionInput {
  outcome: "release" | "finalize";
  lossAmountMinor: bigint;
  resolution: string;
  providerStatus: string | null;
  resolvedBy: string;
  reason: string;
  metadata?: Record<string, unknown>;
}

async function resolveDisputeTx(
  client: PoolClient,
  context: {
    charge: ChargeRow;
    invoice: InvoiceRow;
    adjustment: AdjustmentRow;
    grants: GrantRow[];
    accountId: string;
    balance: { value: bigint };
  },
  dispute: DisputeRow,
  input: ResolutionInput,
): Promise<{
  dispute: DisputeRow;
  creditNote: BillingCreditNoteSummary | null;
  releasedMicroUsd: bigint;
  reversedDeltaMinor: bigint;
}> {
  let released = 0n;
  let reversedDelta = 0n;
  let creditNote: BillingCreditNoteSummary | null = null;
  if (input.outcome === "finalize") {
    const oldReversed = context.adjustment.reversed_minor;
    const newDisputeLoss =
      context.adjustment.dispute_loss_minor + input.lossAmountMinor;
    const combined =
      context.adjustment.refunded_minor > newDisputeLoss
        ? context.adjustment.refunded_minor
        : newDisputeLoss;
    const chargeAmount = context.adjustment.charge_amount_minor;
    const newReversed = combined > chargeAmount ? chargeAmount : combined;
    context.adjustment.dispute_loss_minor = newDisputeLoss;
    context.adjustment.reversed_minor = newReversed;
    await updateAdjustmentTx(client, context.adjustment);
    reversedDelta = newReversed > oldReversed ? newReversed - oldReversed : 0n;
    if (reversedDelta > 0n) {
      await applyCreditReversalTx(client, {
        charge: context.charge,
        invoice: context.invoice,
        adjustment: context.adjustment,
        grants: context.grants,
        accountId: context.accountId,
        balance: context.balance,
        sourceKey: `dispute:${context.charge.provider}:${dispute.provider_dispute_id}`,
        kind: "dispute",
        providerReference: dispute.provider_dispute_id,
        reason: `Dispute finalized (${input.resolution})`,
        metadata: {
          disputeId: dispute.provider_dispute_id,
          resolution: input.resolution,
          lossAmountMinor: input.lossAmountMinor.toString(),
        },
      });
    }
    released = await releaseDisputeFreezeTx(client, dispute.id);
    const updated = await client.query<DisputeRow>(
      `UPDATE billing.payment_disputes
          SET status='finalized', provider_status=$2, resolution=$3,
              loss_amount_minor=$4, resolved_by=$5, resolution_reason=$6,
              resolved_at=now(), metadata=metadata || $7::jsonb, updated_at=now()
        WHERE id=$1
        RETURNING ${DISPUTE_COLUMNS}`,
      [
        dispute.id,
        input.providerStatus,
        input.resolution,
        input.lossAmountMinor.toString(),
        input.resolvedBy,
        input.reason,
        jsonStringify(input.metadata ?? {}),
      ],
    );
    dispute = updated.rows[0]!;
    if (reversedDelta > 0n) {
      const invoiceTotal = BigInt(context.invoice.total_minor);
      await markInvoiceRefunded(
        client,
        context.invoice.id,
        newReversed >= invoiceTotal ? "refunded" : "partially_refunded",
      );
      const subscriptionId =
        context.charge.subscription_id ?? context.invoice.subscription_id;
      if (
        newReversed >= BigInt(context.charge.amount_minor) &&
        subscriptionId
      ) {
        await client.query(
          `UPDATE billing.subscriptions
              SET status='canceled', canceled_at=now(),
                  cancel_at_period_end=false, updated_at=now()
            WHERE id=$1`,
          [subscriptionId],
        );
      }
      const note = await createCreditNoteTx(client, {
        billingAccountId: context.charge.billing_account_id,
        invoiceId: context.invoice.id,
        kind: "dispute",
        amountMinor: reversedDelta,
        reason: `Dispute finalized (${input.resolution})`,
        provider: context.charge.provider,
        providerReference: dispute.provider_dispute_id,
        sourceKey: `dispute:${context.charge.provider}:${dispute.provider_dispute_id}`,
        metadata: {
          disputeId: dispute.provider_dispute_id,
          resolution: input.resolution,
          lossAmountMinor: input.lossAmountMinor.toString(),
          cumulativeReversedMinor: newReversed.toString(),
          refundedMinor: context.adjustment.refunded_minor.toString(),
          disputeLossMinor: newDisputeLoss.toString(),
        },
      });
      creditNote = note ? mapCreditNote(note.creditNote) : null;
      await enqueueNotificationTx(client, {
        billingAccountId: context.charge.billing_account_id,
        eventKey: `invoice:${context.invoice.id}:dispute:${context.charge.provider}:${dispute.provider_dispute_id}`,
        kind: "refund",
        payload: {
          invoiceId: context.invoice.id,
          invoiceNumber: context.invoice.invoice_number,
          amountMinor: reversedDelta.toString(),
          currency: context.invoice.currency,
          status: newReversed >= invoiceTotal ? "refunded" : "partially_refunded",
          reference: dispute.provider_dispute_id,
        },
      });
    }
    if (reversedDelta > 0n || released > 0n)
      await bumpEntitlementRevision(client, context.charge.billing_account_id);
  } else {
    released = await releaseDisputeFreezeTx(client, dispute.id);
    const updated = await client.query<DisputeRow>(
      `UPDATE billing.payment_disputes
          SET status='released', provider_status=$2, resolution=$3,
              loss_amount_minor=0, resolved_by=$4, resolution_reason=$5,
              resolved_at=now(), metadata=metadata || $6::jsonb, updated_at=now()
        WHERE id=$1
        RETURNING ${DISPUTE_COLUMNS}`,
      [
        dispute.id,
        input.providerStatus,
        input.resolution,
        input.resolvedBy,
        input.reason,
        jsonStringify(input.metadata ?? {}),
      ],
    );
    dispute = updated.rows[0]!;
    if (released > 0n)
      await bumpEntitlementRevision(client, context.charge.billing_account_id);
  }
  return {
    dispute,
    creditNote,
    releasedMicroUsd: released,
    reversedDeltaMinor: reversedDelta,
  };
}

export async function processProviderRefund(
  pool: Pool,
  provider: Pick<BillingProvider, "name">,
  event: Extract<ProviderEvent, { kind: "refund_processed" }>,
): Promise<boolean> {
  const charge = await findChargeByReference(
    pool,
    provider.name,
    event.transactionReference,
  );
  if (!charge) {
    await recordIssue(pool, {
      billingAccountId: null,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "refund_without_charge",
      details: { transactionReference: event.transactionReference },
    });
    return false;
  }
  if (!charge.invoice_id) {
    await recordIssue(pool, {
      billingAccountId: charge.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "refund_without_invoice",
      details: { reference: event.transactionReference },
    });
    return false;
  }
  const amount = event.amountMinor;
  if (amount == null || amount <= 0n) {
    await recordIssue(pool, {
      billingAccountId: charge.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "refund_amount_invalid",
      details: {
        transactionReference: event.transactionReference,
        amountMinor: amount?.toString() ?? null,
      },
    });
    return true;
  }
  const refundId =
    event.refundId ??
    `${event.transactionReference}:${amount.toString()}`;
  const providerRefundTransactionId = `${provider.name}-refund-${refundId}`;
  const chargeId = charge.id;
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `payment-adjustment:${chargeId}`,
    ]);
    const creditAccount = await ensureCreditAccountTx(
      client,
      charge.billing_account_id,
    );
    const locked = await lockCreditAccountTx(client, creditAccount.id);
    const existingRefund = await client.query<{ id: string }>(
      `SELECT id FROM billing.provider_transactions
        WHERE provider=$1 AND provider_transaction_id=$2`,
      [provider.name, providerRefundTransactionId],
    );
    if (existingRefund.rows[0]) return true;
    const invoice = await loadInvoice(client, charge.invoice_id!);
    if (!invoice) {
      await recordIssue(client, {
        billingAccountId: charge.billing_account_id,
        provider: provider.name,
        resourceType: "transaction",
        resourceId: event.transactionReference,
        issueType: "refund_without_invoice",
        details: { reference: event.transactionReference },
      });
      return false;
    }
    const adjustment = await lockAdjustmentTx(client, charge);
    const grants = await loadOriginalGrantsTx(client, charge, invoice);
    const insertedRefund = await client.query<{ id: string }>(
      `INSERT INTO billing.provider_transactions(
         id, billing_account_id, provider, provider_transaction_id, reference,
         kind, status, amount_minor, currency, invoice_id, subscription_id,
         checkout_id, payload
       ) VALUES($1,$2,$3,$4,$5,'refund','succeeded',$6,$7,$8,$9,$10,$11)
       ON CONFLICT (provider, provider_transaction_id) DO NOTHING
       RETURNING id`,
      [
        `ptx_${randomUUID()}`,
        charge.billing_account_id,
        provider.name,
        providerRefundTransactionId,
        event.transactionReference,
        amount.toString(),
        charge.currency,
        charge.invoice_id,
        charge.subscription_id,
        charge.checkout_id,
        jsonStringify(event),
      ],
    );
    if (!insertedRefund.rows[0]) return true;
    const oldReversed = adjustment.reversed_minor;
    adjustment.refunded_minor += amount;
    const combined =
      adjustment.refunded_minor > adjustment.dispute_loss_minor
        ? adjustment.refunded_minor
        : adjustment.dispute_loss_minor;
    adjustment.reversed_minor =
      combined > adjustment.charge_amount_minor
        ? adjustment.charge_amount_minor
        : combined;
    await updateAdjustmentTx(client, adjustment);
    if (adjustment.refunded_minor > adjustment.charge_amount_minor) {
      await recordIssue(client, {
        billingAccountId: charge.billing_account_id,
        provider: provider.name,
        resourceType: "transaction",
        resourceId: event.transactionReference,
        issueType: "refund_exceeds_charge",
        details: {
          providerReference: refundId,
          cumulativeRefundedMinor: adjustment.refunded_minor.toString(),
          chargeAmountMinor: adjustment.charge_amount_minor.toString(),
        },
      });
    }
    const reversedDelta =
      adjustment.reversed_minor > oldReversed
        ? adjustment.reversed_minor - oldReversed
        : 0n;
    const balance = { value: locked.balance };
    if (reversedDelta > 0n) {
      await applyCreditReversalTx(client, {
        charge,
        invoice,
        adjustment,
        grants,
        accountId: creditAccount.id,
        balance,
        sourceKey: `refund:${provider.name}:${refundId}`,
        kind: "refund",
        providerReference: refundId,
        reason: "Refund processed",
        metadata: {
          refundId,
          refundAmountMinor: amount.toString(),
          cumulativeRefundedMinor: adjustment.refunded_minor.toString(),
        },
      });
      const invoiceTotal = BigInt(invoice.total_minor);
      const status =
        adjustment.reversed_minor >= invoiceTotal
          ? "refunded"
          : "partially_refunded";
      await markInvoiceRefunded(client, invoice.id, status);
      const subscriptionId =
        charge.subscription_id ?? invoice.subscription_id;
      if (
        adjustment.reversed_minor >= adjustment.charge_amount_minor &&
        subscriptionId
      ) {
        await client.query(
          `UPDATE billing.subscriptions
              SET status='canceled', canceled_at=now(),
                  cancel_at_period_end=false, updated_at=now()
            WHERE id=$1`,
          [subscriptionId],
        );
      }
      const note = await createCreditNoteTx(client, {
        billingAccountId: charge.billing_account_id,
        invoiceId: invoice.id,
        kind: "refund",
        amountMinor: reversedDelta,
        reason: "Refund processed",
        provider: provider.name,
        providerReference: refundId,
        sourceKey: `refund:${provider.name}:${refundId}`,
        metadata: {
          refundId,
          refundAmountMinor: amount.toString(),
          cumulativeRefundedMinor: adjustment.refunded_minor.toString(),
          cumulativeReversedMinor: adjustment.reversed_minor.toString(),
        },
      });
      void note;
      await bumpEntitlementRevision(client, charge.billing_account_id);
    }
    const invoiceStatus =
      adjustment.reversed_minor >= BigInt(invoice.total_minor)
        ? "refunded"
        : "partially_refunded";
    await enqueueNotificationTx(client, {
      billingAccountId: charge.billing_account_id,
      eventKey: `invoice:${invoice.id}:refund:${provider.name}:${refundId}`,
      kind: "refund",
      payload: {
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_number,
        amountMinor: amount.toString(),
        currency: invoice.currency,
        status: invoiceStatus,
        reference: event.transactionReference,
      },
    });
    return true;
  });
}

export async function processProviderDisputeOpened(
  pool: Pool,
  provider: Pick<BillingProvider, "name">,
  event: Extract<ProviderEvent, { kind: "dispute_opened" }>,
): Promise<boolean> {
  const charge = await findChargeByReference(
    pool,
    provider.name,
    event.transactionReference,
  );
  if (!charge) {
    await recordIssue(pool, {
      billingAccountId: null,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "dispute_without_charge",
      details: { transactionReference: event.transactionReference },
    });
    return false;
  }
  if (!charge.invoice_id) {
    await recordIssue(pool, {
      billingAccountId: charge.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "dispute_without_invoice",
      details: { transactionReference: event.transactionReference },
    });
    return false;
  }
  const disputeId =
    event.disputeId ?? `transaction:${event.transactionReference}`;
  const disputedAmount =
    event.amountMinor != null && event.amountMinor > 0n
      ? event.amountMinor
      : BigInt(charge.amount_minor);
  const chargeId = charge.id;
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `payment-adjustment:${chargeId}`,
    ]);
    const creditAccount = await ensureCreditAccountTx(
      client,
      charge.billing_account_id,
    );
    const locked = await lockCreditAccountTx(client, creditAccount.id);
    const existing = await loadDisputeByProviderTx(client, provider.name, disputeId);
    if (existing) {
      if (existing.status === "open") return true;
      // A resolution arrived first or this is a duplicate create after the
      // dispute was already resolved; never freeze resolved credits again.
      return true;
    }
    const invoice = await loadInvoice(client, charge.invoice_id!);
    if (!invoice) {
      await recordIssue(client, {
        billingAccountId: charge.billing_account_id,
        provider: provider.name,
        resourceType: "transaction",
        resourceId: event.transactionReference,
        issueType: "dispute_without_invoice",
        details: { transactionReference: event.transactionReference },
      });
      return false;
    }
    const adjustment = await lockAdjustmentTx(client, charge);
    const grants = await loadOriginalGrantsTx(client, charge, invoice);
    const created = await client.query<DisputeRow>(
      `INSERT INTO billing.payment_disputes(
         id, billing_account_id, provider, provider_dispute_id,
         charge_transaction_id, charge_reference, invoice_id, amount_minor,
         currency, status, provider_status, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10,$11)
       RETURNING ${DISPUTE_COLUMNS}`,
      [
        `pds_${randomUUID()}`,
        charge.billing_account_id,
        provider.name,
        disputeId,
        charge.id,
        charge.reference,
        charge.invoice_id,
        disputedAmount.toString(),
        event.currency ?? charge.currency,
        "awaiting-merchant-feedback",
        jsonStringify({ opened: event }),
      ],
    );
    const dispute = created.rows[0]!;
    const frozen = await freezeForDisputeTx(client, {
      charge,
      invoice,
      adjustment,
      grants,
      accountId: creditAccount.id,
      locked,
      disputeId: dispute.id,
      disputedAmountMinor: disputedAmount,
    });
    await recordIssue(client, {
      billingAccountId: charge.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "dispute_opened",
      details: {
        disputeId,
        transactionReference: event.transactionReference,
        disputedAmountMinor: disputedAmount.toString(),
        frozenMicroUsd: frozen.frozenMicroUsd.toString(),
        consumedShortfallMicroUsd: frozen.consumedShortfallMicroUsd.toString(),
        status: "open",
      },
    });
    if (frozen.frozenMicroUsd > 0n)
      await bumpEntitlementRevision(client, charge.billing_account_id);
    return true;
  });
}

function classifyResolution(
  event: Extract<ProviderEvent, { kind: "dispute_resolved" }>,
  existing: DisputeRow | null,
  chargeAmount: bigint,
): { outcome: "release" | "finalize" | "ambiguous"; lossAmount: bigint } {
  const resolution = (event.resolution ?? "").toLowerCase();
  const refund = event.refundAmountMinor;
  if (refund != null && refund > 0n)
    return {
      outcome: "finalize",
      lossAmount: refund > chargeAmount ? chargeAmount : refund,
    };
  if (resolution.includes("declined"))
    return { outcome: "release", lossAmount: 0n };
  if (resolution.includes("accepted")) {
    const fallback = existing
      ? BigInt(existing.amount_minor)
      : chargeAmount;
    const loss = fallback > chargeAmount ? chargeAmount : fallback;
    return { outcome: "finalize", lossAmount: loss };
  }
  return { outcome: "ambiguous", lossAmount: 0n };
}

export async function processProviderDisputeResolved(
  pool: Pool,
  provider: Pick<BillingProvider, "name">,
  event: Extract<ProviderEvent, { kind: "dispute_resolved" }>,
): Promise<boolean> {
  const existingBefore = await pool.query<DisputeRow>(
    `SELECT ${DISPUTE_COLUMNS}
       FROM billing.payment_disputes
      WHERE provider=$1 AND provider_dispute_id=$2`,
    [provider.name, event.disputeId],
  );
  let charge: ChargeRow | null = null;
  if (existingBefore.rows[0]) {
    charge = await findChargeById(pool, existingBefore.rows[0].charge_transaction_id);
  } else if (event.transactionReference) {
    charge = await findChargeByReference(
      pool,
      provider.name,
      event.transactionReference,
    );
  }
  if (!charge) {
    await recordIssue(pool, {
      billingAccountId: existingBefore.rows[0]?.billing_account_id ?? null,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference ?? event.disputeId,
      issueType: "dispute_resolution_without_charge",
      details: { event },
    });
    return false;
  }
  if (!charge.invoice_id) {
    await recordIssue(pool, {
      billingAccountId: charge.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: charge.reference,
      issueType: "dispute_without_invoice",
      details: { disputeId: event.disputeId },
    });
    return false;
  }
  const chargeId = charge.id;
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `payment-adjustment:${chargeId}`,
    ]);
    const creditAccount = await ensureCreditAccountTx(
      client,
      charge!.billing_account_id,
    );
    const locked = await lockCreditAccountTx(client, creditAccount.id);
    const invoice = await loadInvoice(client, charge!.invoice_id!);
    if (!invoice) return false;
    let dispute = await loadDisputeByProviderTx(
      client,
      provider.name,
      event.disputeId,
    );
    const chargeAmount = BigInt(charge!.amount_minor);
    if (dispute) {
      const classification = classifyResolution(event, dispute, chargeAmount);
      if (classification.outcome === "ambiguous") {
        await recordIssue(client, {
          billingAccountId: charge!.billing_account_id,
          provider: provider.name,
          resourceType: "payment_dispute",
          resourceId: event.disputeId,
          issueType: "dispute_resolution_ambiguous",
          details: { event, status: dispute.status },
        });
        return true;
      }
      if (dispute.status === "finalized") {
        if (
          classification.outcome === "finalize" &&
          BigInt(dispute.loss_amount_minor ?? "0") === classification.lossAmount
        )
          return true;
        await recordIssue(client, {
          billingAccountId: charge!.billing_account_id,
          provider: provider.name,
          resourceType: "payment_dispute",
          resourceId: event.disputeId,
          issueType: "dispute_resolution_conflict",
          details: {
            existingResolution: dispute.resolution,
            existingLossMinor: dispute.loss_amount_minor,
            receivedOutcome: classification.outcome,
            receivedLossMinor: classification.lossAmount.toString(),
          },
        });
        return true;
      }
      if (
        dispute.status === "released" &&
        classification.outcome === "release"
      )
        return true;
      const adjustment = await lockAdjustmentTx(client, charge!);
      const grants = await loadOriginalGrantsTx(client, charge!, invoice);
      const balance = { value: locked.balance };
      await resolveDisputeTx(
        client,
        {
          charge: charge!,
          invoice,
          adjustment,
          grants,
          accountId: creditAccount.id,
          balance,
        },
        dispute,
        {
          outcome: classification.outcome,
          lossAmountMinor: classification.lossAmount,
          resolution: event.resolution ?? classification.outcome,
          providerStatus: event.status,
          resolvedBy: provider.name,
          reason:
            classification.outcome === "finalize"
              ? "Provider dispute resolved against merchant"
              : "Provider dispute declined",
          metadata: { providerPayload: event },
        },
      );
      return true;
    }
    // Out-of-order: resolve arrived before create. Record the verified outcome
    // directly so a later create event cannot freeze resolved credits.
    const adjustment = await lockAdjustmentTx(client, charge!);
    const classification = classifyResolution(event, null, chargeAmount);
    if (classification.outcome === "ambiguous") {
      await recordIssue(client, {
        billingAccountId: charge!.billing_account_id,
        provider: provider.name,
        resourceType: "payment_dispute",
        resourceId: event.disputeId,
        issueType: "dispute_resolution_ambiguous",
        details: { event, outOfOrder: true },
      });
      return true;
    }
    const inserted = await client.query<DisputeRow>(
      `INSERT INTO billing.payment_disputes(
         id, billing_account_id, provider, provider_dispute_id,
         charge_transaction_id, charge_reference, invoice_id, amount_minor,
         currency, status, provider_status, resolution, loss_amount_minor,
         metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'open',$10,NULL,NULL,$11)
       RETURNING ${DISPUTE_COLUMNS}`,
      [
        `pds_${randomUUID()}`,
        charge!.billing_account_id,
        provider.name,
        event.disputeId,
        charge!.id,
        charge!.reference,
        charge!.invoice_id,
        classification.lossAmount > 0n
          ? classification.lossAmount.toString()
          : chargeAmount.toString(),
        event.currency ?? charge!.currency,
        event.status,
        jsonStringify({ outOfOrderResolve: event }),
      ],
    );
    dispute = inserted.rows[0]!;
    const grants = await loadOriginalGrantsTx(client, charge!, invoice);
    const balance = { value: locked.balance };
    await resolveDisputeTx(
      client,
      {
        charge: charge!,
        invoice,
        adjustment,
        grants,
        accountId: creditAccount.id,
        balance,
      },
      dispute,
      {
        outcome: classification.outcome,
        lossAmountMinor: classification.lossAmount,
        resolution: event.resolution ?? classification.outcome,
        providerStatus: event.status,
        resolvedBy: provider.name,
        reason: "Provider dispute resolved before create event",
        metadata: { outOfOrderResolve: event },
      },
    );
    return true;
  });
}

export async function processProviderDisputeReminded(
  pool: Pool,
  provider: Pick<BillingProvider, "name">,
  event: Extract<ProviderEvent, { kind: "dispute_reminded" }>,
): Promise<boolean> {
  if (!event.disputeId && !event.transactionReference) return false;
  const existing = event.disputeId
    ? await pool.query<DisputeRow>(
        `SELECT ${DISPUTE_COLUMNS}
           FROM billing.payment_disputes
          WHERE provider=$1 AND provider_dispute_id=$2`,
        [provider.name, event.disputeId],
      )
    : null;
  const dispute = existing?.rows[0] ?? null;
  await recordIssue(pool, {
    billingAccountId: dispute?.billing_account_id ?? null,
    provider: provider.name,
    resourceType: dispute ? "payment_dispute" : "transaction",
    resourceId: event.disputeId ?? event.transactionReference ?? "unknown",
    issueType: "dispute_reminder",
    details: {
      disputeId: event.disputeId,
      transactionReference: event.transactionReference,
      status: dispute?.status ?? "unmatched",
    },
  });
  return true;
}

export async function listPaymentDisputes(
  pool: Pool,
  filters: {
    accountId?: string | null;
    status?: string | null;
    limit?: number;
  } = {},
) {
  const rows = await pool.query<DisputeRow & { frozen_micro_usd: string }>(
    `SELECT ${DISPUTE_COLUMNS.split(",")
      .map((column) => `d.${column.trim()}`)
      .join(", ")},
      COALESCE(SUM(f.frozen_micro_usd),0)::text AS frozen_micro_usd
       FROM billing.payment_disputes d
       LEFT JOIN billing.payment_dispute_freezes f ON f.dispute_id=d.id
      WHERE ($1::text IS NULL OR d.billing_account_id=$1)
        AND ($2::text IS NULL OR d.status=$2)
      GROUP BY d.id
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT $3`,
    [
      filters.accountId ?? null,
      filters.status ?? null,
      Math.min(500, Math.max(1, filters.limit ?? 100)),
    ],
  );
  return rows.rows.map((row) =>
    mapDispute(row, BigInt(row.frozen_micro_usd ?? "0")),
  );
}

export async function resolvePaymentDisputeOperator(
  pool: Pool,
  input: {
    disputeId: string;
    outcome: "release" | "finalize";
    reason: string;
    actorId: string;
    lossAmountMinor?: bigint | null;
  },
): Promise<{
  dispute: ReturnType<typeof mapDispute>;
  creditNote: BillingCreditNoteSummary | null;
  replayed: boolean;
}> {
  const found = await pool.query<DisputeRow>(
    `SELECT ${DISPUTE_COLUMNS}
       FROM billing.payment_disputes
      WHERE id=$1 OR provider_dispute_id=$1
      ORDER BY (id=$1) DESC, created_at DESC LIMIT 1`,
    [input.disputeId],
  );
  if (!found.rows[0]) missing("Payment dispute not found");
  const disputeId = found.rows[0].id;
  const charge = await findChargeById(pool, found.rows[0].charge_transaction_id);
  if (!charge) missing("Original charge not found");
  if (!charge.invoice_id) conflict("Original charge has no invoice");
  const chargeAmount = BigInt(charge.amount_minor);
  const lossAmount =
    input.outcome === "finalize"
      ? (input.lossAmountMinor ?? BigInt(found.rows[0].loss_amount_minor ?? found.rows[0].amount_minor))
      : 0n;
  if (lossAmount < 0n || lossAmount > chargeAmount)
    bad("Dispute finalize amount is out of range");
  const chargeId = charge.id;
  return transaction(pool, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `payment-adjustment:${chargeId}`,
    ]);
    const creditAccount = await ensureCreditAccountTx(
      client,
      charge.billing_account_id,
    );
    const locked = await lockCreditAccountTx(client, creditAccount.id);
    const dispute = await loadDisputeByIdTx(client, disputeId);
    if (!dispute) missing("Payment dispute not found");
    if (dispute.status === "finalized") {
      if (
        input.outcome === "finalize" &&
        BigInt(dispute.loss_amount_minor ?? "0") === lossAmount
      ) {
        const frozen = await client.query<{ total: string }>(
          `SELECT COALESCE(SUM(frozen_micro_usd),0)::text AS total
             FROM billing.payment_dispute_freezes WHERE dispute_id=$1`,
          [dispute.id],
        );
        return {
          dispute: mapDispute(dispute, BigInt(frozen.rows[0]?.total ?? "0")),
          creditNote: null,
          replayed: true,
        };
      }
      conflict("Payment dispute is already finalized");
    }
    if (dispute.status === "released" && input.outcome === "release") {
      const frozen = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(frozen_micro_usd),0)::text AS total
           FROM billing.payment_dispute_freezes WHERE dispute_id=$1`,
        [dispute.id],
      );
      return {
        dispute: mapDispute(dispute, BigInt(frozen.rows[0]?.total ?? "0")),
        creditNote: null,
        replayed: true,
      };
    }
    const invoice = await loadInvoice(client, charge.invoice_id!);
    if (!invoice) missing("Invoice not found");
    const adjustment = await lockAdjustmentTx(client, charge);
    const grants = await loadOriginalGrantsTx(client, charge, invoice);
    const balance = { value: locked.balance };
    const resolved = await resolveDisputeTx(
      client,
      {
        charge,
        invoice,
        adjustment,
        grants,
        accountId: creditAccount.id,
        balance,
      },
      dispute,
      {
        outcome: input.outcome,
        lossAmountMinor: lossAmount,
        resolution:
          input.outcome === "release"
            ? "operator-released"
            : "operator-finalized",
        providerStatus: null,
        resolvedBy: input.actorId,
        reason: input.reason,
        metadata: {
          operatorOutcome: input.outcome,
          actorId: input.actorId,
          reason: input.reason,
        },
      },
    );
    const frozen = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(frozen_micro_usd),0)::text AS total
         FROM billing.payment_dispute_freezes WHERE dispute_id=$1`,
      [resolved.dispute.id],
    );
    return {
      dispute: mapDispute(
        resolved.dispute,
        BigInt(frozen.rows[0]?.total ?? "0"),
      ),
      creditNote: resolved.creditNote,
      replayed: false,
    };
  });
}
