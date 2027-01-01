import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { createId } from "@paralleldrive/cuid2";
import { canonicalJson } from "@kasitek-labs/server-support/json";
import type { BillingClient } from "@kasitek-labs/server-support/billing-client";
import {
  CAPTION_BILLING_METER,
  settleCaptionGeneration,
  type CaptionBillingLog,
  type CaptionBillingReceipt,
  type CaptionCostSource,
  type CaptionPricingBasis,
  type CaptionProviderUsage,
  type CaptionResolvedCostSource,
  type CaptionSettlementInput,
} from "./caption-billing.js";

export type CaptionOperationStatus =
  | "CREATED"
  | "RESERVED"
  | "PROVIDER_IN_FLIGHT"
  | "SETTLEMENT_PENDING"
  | "SETTLED"
  | "UNRESOLVED_COST"
  | "PROVIDER_AMBIGUOUS"
  | "RELEASED";

export type CaptionSettlementState =
  | "none"
  | "pending"
  | "settled"
  | "unresolved_cost"
  | "released"
  | "reconciliation_required";

export interface CaptionOperationRow {
  id: string;
  orgId: string;
  operationKey: string;
  reference: string;
  requestHash: string;
  mode: string;
  model: string;
  status: CaptionOperationStatus;
  settlementStatus: CaptionSettlementState;
  reconciliationRequired: boolean;
  reservationId: string | null;
  reservedMicroUsd: string | null;
  reserveMicroUsd: string;
  pricingBasis: CaptionPricingBasis;
  providerResult: unknown | null;
  providerUsage: CaptionProviderUsage | null;
  providerCostMicroUsd: string | null;
  billedMicroUsd: string | null;
  costSource: CaptionCostSource | null;
  receipt: CaptionBillingReceipt | null;
  settlementMethod: string | null;
  settlementAttempts: number;
  nextAttemptAt: Date;
  lastError: string | null;
  providerStartedAt: Date | null;
  providerCompletedAt: Date | null;
  settledAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const CAPTION_OPERATION_COLUMNS = `id, "orgId", "operationKey", reference,
  "requestHash", mode, model, status, "settlementStatus",
  "reconciliationRequired", "reservationId", "reservedMicroUsd",
  "reserveMicroUsd", "pricingBasis", "providerResult", "providerUsage",
  "providerCostMicroUsd", "billedMicroUsd", "costSource", receipt,
  "settlementMethod", "settlementAttempts", "nextAttemptAt", "lastError",
  "providerStartedAt", "providerCompletedAt", "settledAt", "createdAt",
  "updatedAt"`;

function parseJson<T>(value: unknown): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    try {
      return JSON.parse(value) as T;
    } catch {
      return null;
    }
  }
  return value as T;
}

function dateValue(value: unknown): Date | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  const parsed = new Date(String(value));
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

function requiredDate(value: unknown): Date {
  const parsed = dateValue(value);
  if (!parsed) throw new Error("Caption operation timestamp is invalid");
  return parsed;
}

function mapCaptionOperationRow(
  raw: Record<string, unknown>,
): CaptionOperationRow {
  return {
    id: String(raw.id),
    orgId: String(raw.orgId),
    operationKey: String(raw.operationKey),
    reference: String(raw.reference),
    requestHash: String(raw.requestHash),
    mode: String(raw.mode),
    model: String(raw.model),
    status: String(raw.status) as CaptionOperationStatus,
    settlementStatus: String(
      raw.settlementStatus,
    ) as CaptionSettlementState,
    reconciliationRequired: Boolean(raw.reconciliationRequired),
    reservationId:
      raw.reservationId === null || raw.reservationId === undefined
        ? null
        : String(raw.reservationId),
    reservedMicroUsd:
      raw.reservedMicroUsd === null || raw.reservedMicroUsd === undefined
        ? null
        : String(raw.reservedMicroUsd),
    reserveMicroUsd: String(raw.reserveMicroUsd),
    pricingBasis: parseJson<CaptionPricingBasis>(raw.pricingBasis) ?? {
      version: "caption-assist-v2",
      meterKey: CAPTION_BILLING_METER,
      markupBps: 0,
      model: String(raw.model),
      inputMicroUsdPerMillion: "0",
      outputMicroUsdPerMillion: "0",
      imageInputTokens: null,
      maxInputTokens: "1",
      maxOutputTokens: "1",
      requestMaxOutputTokens: "1",
    },
    providerResult: parseJson<unknown>(raw.providerResult),
    providerUsage: parseJson<CaptionProviderUsage>(raw.providerUsage),
    providerCostMicroUsd:
      raw.providerCostMicroUsd === null ||
      raw.providerCostMicroUsd === undefined
        ? null
        : String(raw.providerCostMicroUsd),
    billedMicroUsd:
      raw.billedMicroUsd === null || raw.billedMicroUsd === undefined
        ? null
        : String(raw.billedMicroUsd),
    costSource:
      raw.costSource === null || raw.costSource === undefined
        ? null
        : (String(raw.costSource) as CaptionCostSource),
    receipt: parseJson<CaptionBillingReceipt>(raw.receipt),
    settlementMethod:
      raw.settlementMethod === null || raw.settlementMethod === undefined
        ? null
        : String(raw.settlementMethod),
    settlementAttempts: Number(raw.settlementAttempts ?? 0),
    nextAttemptAt: requiredDate(raw.nextAttemptAt),
    lastError:
      raw.lastError === null || raw.lastError === undefined
        ? null
        : String(raw.lastError),
    providerStartedAt: dateValue(raw.providerStartedAt),
    providerCompletedAt: dateValue(raw.providerCompletedAt),
    settledAt: dateValue(raw.settledAt),
    createdAt: requiredDate(raw.createdAt),
    updatedAt: requiredDate(raw.updatedAt),
  };
}

export function captionRequestHash(request: unknown): string {
  const normalized = JSON.parse(JSON.stringify(request));
  return createHash("sha256").update(canonicalJson(normalized)).digest("hex");
}

export async function loadCaptionOperation(
  pool: Pool,
  orgId: string,
  operationKey: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `SELECT ${CAPTION_OPERATION_COLUMNS}
       FROM "CaptionGenerationOperation"
      WHERE "orgId"=$1 AND "operationKey"=$2`,
    [orgId, operationKey],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function ensureCaptionOperation(
  pool: Pool,
  input: {
    orgId: string;
    operationKey: string;
    reference: string;
    requestHash: string;
    mode: string;
    model: string;
    pricingBasis: CaptionPricingBasis;
    reserveMicroUsd: string;
  },
): Promise<{ created: boolean; operation: CaptionOperationRow }> {
  const inserted = await pool.query<Record<string, unknown>>(
    `INSERT INTO "CaptionGenerationOperation"(
       id, "orgId", "operationKey", reference, "requestHash", mode, model,
       status, "settlementStatus", "reconciliationRequired",
       "reserveMicroUsd", "pricingBasis", "nextAttemptAt", "createdAt", "updatedAt"
     ) VALUES($1,$2,$3,$4,$5,$6,$7,'CREATED','none',false,$8,$9::jsonb,NOW(),NOW(),NOW())
     ON CONFLICT ("orgId", "operationKey") DO NOTHING
     RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [
      createId(),
      input.orgId,
      input.operationKey,
      input.reference,
      input.requestHash,
      input.mode,
      input.model,
      input.reserveMicroUsd,
      JSON.stringify(input.pricingBasis),
    ],
  );
  if (inserted.rows[0]) {
    return {
      created: true,
      operation: mapCaptionOperationRow(inserted.rows[0]),
    };
  }
  const existing = await loadCaptionOperation(
    pool,
    input.orgId,
    input.operationKey,
  );
  if (!existing) {
    throw new Error("Caption operation insert did not return a row");
  }
  return { created: false, operation: existing };
}

export async function claimCaptionReservation(
  pool: Pool,
  id: string,
  reservationId: string,
  reservedMicroUsd: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status='RESERVED', "reservationId"=$2, "reservedMicroUsd"=$3,
            "updatedAt"=NOW()
      WHERE id=$1 AND status='CREATED'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id, reservationId, reservedMicroUsd],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function claimCaptionProvider(
  pool: Pool,
  id: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status='PROVIDER_IN_FLIGHT', "providerStartedAt"=NOW(),
            "updatedAt"=NOW()
      WHERE id=$1 AND status='RESERVED'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function recordCaptionProviderCompleted(
  pool: Pool,
  id: string,
  input: {
    providerResult: unknown;
    providerUsage: CaptionProviderUsage;
    providerCostMicroUsd: string | null;
    billedMicroUsd: string | null;
    costSource: CaptionCostSource;
    resolved: boolean;
    receipt: CaptionBillingReceipt | null;
  },
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status=$2, "settlementStatus"=$3,
            "reconciliationRequired"=$4,
            "providerResult"=$5::jsonb, "providerUsage"=$6::jsonb,
            "providerCostMicroUsd"=$7, "billedMicroUsd"=$8,
            "costSource"=$9, receipt=$10::jsonb,
            "nextAttemptAt"=NOW(), "providerCompletedAt"=NOW(),
            "lastError"=NULL, "updatedAt"=NOW()
      WHERE id=$1 AND status='PROVIDER_IN_FLIGHT'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [
      id,
      input.resolved ? "SETTLEMENT_PENDING" : "UNRESOLVED_COST",
      input.resolved ? "pending" : "unresolved_cost",
      !input.resolved,
      JSON.stringify(input.providerResult),
      JSON.stringify(input.providerUsage),
      input.providerCostMicroUsd,
      input.billedMicroUsd,
      input.costSource,
      input.receipt ? JSON.stringify(input.receipt) : null,
    ],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function markCaptionProviderFailed(
  pool: Pool,
  id: string,
  errorMessage: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status='RELEASED', "settlementStatus"='released',
            "lastError"=$2, "providerCompletedAt"=NOW(), "updatedAt"=NOW()
      WHERE id=$1 AND status='PROVIDER_IN_FLIGHT'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id, errorMessage.slice(0, 500)],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function markCaptionProviderAmbiguous(
  pool: Pool,
  id: string,
  errorMessage: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status='PROVIDER_AMBIGUOUS',
            "settlementStatus"='reconciliation_required',
            "reconciliationRequired"=true, "lastError"=$2,
            "updatedAt"=NOW()
      WHERE id=$1 AND status='PROVIDER_IN_FLIGHT'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id, errorMessage.slice(0, 500)],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function markCaptionSettled(
  pool: Pool,
  id: string,
  receipt: CaptionBillingReceipt,
  settlementMethod: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET status='SETTLED', "settlementStatus"='settled',
            receipt=$2::jsonb, "settlementMethod"=$3,
            "reconciliationRequired"=$4, "lastError"=NULL,
            "settledAt"=NOW(), "nextAttemptAt"=NOW(), "updatedAt"=NOW()
      WHERE id=$1
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id, JSON.stringify(receipt), settlementMethod, receipt.reconciliationRequired],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function markCaptionSettlementFailed(
  pool: Pool,
  id: string,
  errorMessage: string,
): Promise<CaptionOperationRow | null> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET "settlementAttempts"="settlementAttempts"+1,
            "nextAttemptAt"=NOW()+make_interval(
              secs=>LEAST(300, (2 ^ LEAST("settlementAttempts"+1, 8))::int)
            ),
            "lastError"=$2, "updatedAt"=NOW()
      WHERE id=$1 AND status='SETTLEMENT_PENDING'
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [id, errorMessage.slice(0, 500)],
  );
  return result.rows[0] ? mapCaptionOperationRow(result.rows[0]) : null;
}

export async function recoverStaleCaptionOperations(
  pool: Pool,
  limit = 100,
): Promise<number> {
  const result = await pool.query(
    `UPDATE "CaptionGenerationOperation"
        SET status='PROVIDER_AMBIGUOUS',
            "settlementStatus"='reconciliation_required',
            "reconciliationRequired"=true,
            "lastError"=COALESCE("lastError", 'provider_outcome_ambiguous'),
            "updatedAt"=NOW()
      WHERE id IN (
        SELECT id FROM "CaptionGenerationOperation"
         WHERE status='PROVIDER_IN_FLIGHT'
           AND COALESCE("providerStartedAt", "updatedAt") < NOW() - INTERVAL '60 seconds'
         ORDER BY COALESCE("providerStartedAt", "updatedAt")
         LIMIT $1
      )`,
    [Math.min(500, Math.max(1, limit))],
  );
  return result.rowCount ?? 0;
}

export async function claimPendingCaptionSettlements(
  pool: Pool,
  limit = 100,
): Promise<CaptionOperationRow[]> {
  const result = await pool.query<Record<string, unknown>>(
    `UPDATE "CaptionGenerationOperation"
        SET "nextAttemptAt"=NOW()+INTERVAL '60 seconds', "updatedAt"=NOW()
      WHERE id IN (
        SELECT id FROM "CaptionGenerationOperation"
         WHERE status='SETTLEMENT_PENDING' AND "nextAttemptAt" <= NOW()
         ORDER BY "nextAttemptAt" ASC
         FOR UPDATE SKIP LOCKED
         LIMIT $1
      )
      RETURNING ${CAPTION_OPERATION_COLUMNS}`,
    [Math.min(500, Math.max(1, limit))],
  );
  return result.rows.map(mapCaptionOperationRow);
}

export function storedCaptionSettlementInput(
  row: CaptionOperationRow,
  client: BillingClient,
): CaptionSettlementInput {
  if (
    !row.reservationId ||
    !row.reservedMicroUsd ||
    !row.providerUsage ||
    row.providerCostMicroUsd === null ||
    row.billedMicroUsd === null ||
    (row.costSource !== "provider_reported_cost" &&
      row.costSource !== "configured_token_rates")
  ) {
    throw new Error(
      `Caption operation ${row.id} is missing its settlement cost basis`,
    );
  }
  return {
    client,
    orgId: row.orgId,
    operationKey: row.operationKey,
    reference: row.reference,
    reservationId: row.reservationId,
    reservedMicroUsd: row.reservedMicroUsd,
    mode: row.mode,
    model: row.model,
    pricingBasis: row.pricingBasis,
    usage: row.providerUsage,
    baseMicroUsd: BigInt(row.providerCostMicroUsd),
    billedMicroUsd: BigInt(row.billedMicroUsd),
    costSource: row.costSource as CaptionResolvedCostSource,
  };
}

export function captionOperationCaptions(
  row: CaptionOperationRow,
): unknown[] | null {
  const result = parseJson<{ captions?: unknown }>(row.providerResult);
  return result && Array.isArray(result.captions) ? result.captions : null;
}

export async function recoverPendingCaptionSettlements(
  pool: Pool,
  client: BillingClient,
  log?: CaptionBillingLog,
  limit = 100,
): Promise<{ settled: number; failed: number; ambiguous: number }> {
  const ambiguous = await recoverStaleCaptionOperations(pool, limit);
  if (ambiguous > 0) {
    log?.warn?.(
      {
        event: "caption_assist.provider_ambiguous_recovered",
        worker: "billing_usage_forwarder",
        count: ambiguous,
      },
      "Marked stale in-flight caption operations ambiguous for reconciliation",
    );
  }
  const rows = await claimPendingCaptionSettlements(pool, limit);
  let settled = 0;
  let failed = 0;
  for (const row of rows) {
    try {
      const result = await settleCaptionGeneration({
        ...storedCaptionSettlementInput(row, client),
        log,
      });
      await markCaptionSettled(
        pool,
        row.id,
        result.receipt,
        result.settlementMethod,
      );
      settled++;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "caption settlement failed";
      await markCaptionSettlementFailed(pool, row.id, message);
      failed++;
      log?.error?.(
        {
          event: "caption_assist.billing_recovery_failed",
          worker: "billing_usage_forwarder",
          orgId: row.orgId,
          reference: row.reference,
          reservationId: row.reservationId,
        },
        "Caption settlement recovery failed",
      );
    }
  }
  return { settled, failed, ambiguous };
}
