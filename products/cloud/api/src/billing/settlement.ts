import { BillingRequestError, type CloudBillingClient } from "./client.js";
import type { CloudStore } from "../store/types.js";

export type SettlementIntentKind = "inference" | "search";

export type SettlementIntentStatus =
  | "in_flight"
  | "settlement_pending"
  | "release_pending"
  | "settled"
  | "released"
  | "reconciliation_required";

export type SettlementCountStatus =
  | "none"
  | "reserve_pending"
  | "held"
  | "provider_active"
  | "commit_pending"
  | "release_pending"
  | "committed"
  | "released"
  | "reconciliation_required";

export interface SettlementIntentRecord {
  id: string;
  workspaceId: string;
  kind: SettlementIntentKind;
  reference: string;
  status: SettlementIntentStatus;
  reservationId: string | null;
  reservedMicroUsd: string | null;
  actualMicroUsd: string | null;
  meterKey: string | null;
  pricingBasis: Record<string, unknown> | null;
  usage: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  receipt: Record<string, unknown> | null;
  releaseReason: string | null;
  attempts: number;
  nextAttemptAt: string;
  lastError: string | null;
  countStatus: SettlementCountStatus;
  countIdempotencyKey: string | null;
  countUsageIdempotencyKey: string | null;
  countReservationId: string | null;
  countReleaseReason: string | null;
  countAttempts: number;
  countNextAttemptAt: string;
  countLastError: string | null;
  createdAt: string;
  updatedAt: string;
  settledAt: string | null;
  releasedAt: string | null;
}

export interface CreateSettlementIntentInput {
  workspaceId: string;
  kind: SettlementIntentKind;
  reference: string;
  reservationId: string;
  reservedMicroUsd: string;
  pricingBasis?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  countIdempotencyKey?: string | null;
  countUsageIdempotencyKey?: string | null;
}

export interface MarkSettlementPendingInput {
  workspaceId: string;
  reference: string;
  actualMicroUsd: string;
  meterKey: string;
  pricingBasis?: Record<string, unknown> | null;
  usage?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
  /** Mark a held search-count reservation ready to commit in the same update. */
  commitCount?: boolean;
  now?: Date;
}

export interface MarkSettlementReleasePendingInput {
  workspaceId: string;
  reference: string;
  reason: string;
  /** Mark a held search-count reservation ready to release in the same update. */
  releaseCount?: boolean;
  now?: Date;
}

export interface ClaimSettlementIntentsInput {
  now: Date;
  limit: number;
  leaseMs: number;
}

export interface StaleSettlementIntentsInput {
  now: Date;
  staleBefore: Date;
  limit: number;
}

export interface RecordSettlementCountReservationInput {
  workspaceId: string;
  reference: string;
  countReservationId: string;
  countIdempotencyKey: string;
  countUsageIdempotencyKey: string;
  now?: Date;
}

export interface SettlementRecoveryResult {
  settled: number;
  released: number;
  failed: number;
  ambiguous: number;
  countsCommitted: number;
  countsReleased: number;
  countsFailed: number;
}

export interface SettlementIntentLog {
  info?(fields: Record<string, unknown>, message?: string): void;
  error?(fields: Record<string, unknown>, message?: string): void;
}

const MAX_ERROR_LENGTH = 500;

function boundedError(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : fallback;
  return message.slice(0, MAX_ERROR_LENGTH);
}

function isPermanentBillingError(error: unknown): boolean {
  return (
    error instanceof BillingRequestError &&
    (error.status === 400 || error.status === 404 || error.status === 409)
  );
}

export async function settleStoredSettlementIntent(input: {
  store: CloudStore;
  billing: CloudBillingClient;
  record: SettlementIntentRecord;
  log?: SettlementIntentLog;
}): Promise<{ settled: boolean; replayed?: boolean; receipt?: Record<string, unknown>; error?: string }> {
  const { store, billing, record, log } = input;
  if (
    !record.reservationId ||
    record.actualMicroUsd === null ||
    !record.meterKey
  ) {
    const message = `Settlement intent ${record.reference} is missing its priced reservation basis`;
    await store
      .markSettlementReconciliationRequired(record.workspaceId, record.reference, message)
      .catch(() => undefined);
    log?.error?.(
      { event: "cloud.settlement_basis_missing", workspaceId: record.workspaceId, reference: record.reference },
      message,
    );
    return { settled: false, error: message };
  }
  let result;
  try {
    result = await billing.settleCreditReservation(record.reservationId, {
      tenantId: record.workspaceId,
      workspaceId: record.workspaceId,
      actualMicroUsd: record.actualMicroUsd,
      meterKey: record.meterKey,
      reference: record.reference,
      metadata: settlementSettleMetadata(record, {}),
    });
  } catch (error) {
    const message = boundedError(error, "settlement failed");
    if (isPermanentBillingError(error)) {
      await store
        .markSettlementReconciliationRequired(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    } else {
      await store
        .markSettlementAttemptFailed(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    }
    log?.error?.(
      {
        event: "cloud.settlement_failed",
        workspaceId: record.workspaceId,
        reference: record.reference,
        reservationId: record.reservationId,
        kind: record.kind,
      },
      "Cloud credit settlement failed",
    );
    return { settled: false, error: message };
  }
  const receipt = {
    settled: result.settled,
    replayed: result.replayed,
    reservationId: result.reservationId,
    status: result.status,
    chargedMicroUsd: result.chargedMicroUsd,
    shortfallMicroUsd: result.shortfallMicroUsd,
    balance: result.balance,
    ledgerId: result.ledgerId,
  };
  try {
    await store.markSettlementSettled(record.workspaceId, record.reference, receipt);
  } catch (error) {
    // Billing already committed. Leave the intent pending so a later replay
    // receives Billing's idempotent result and records the receipt.
    log?.error?.(
      {
        event: "cloud.settlement_receipt_persist_failed",
        workspaceId: record.workspaceId,
        reference: record.reference,
        reservationId: record.reservationId,
      },
      "Cloud settlement receipt could not be persisted; worker will replay",
    );
  }
  return { settled: true, replayed: result.replayed, receipt };
}

export async function releaseStoredSettlementIntent(input: {
  store: CloudStore;
  billing: CloudBillingClient;
  record: SettlementIntentRecord;
  log?: SettlementIntentLog;
}): Promise<{ released: boolean; error?: string }> {
  const { store, billing, record, log } = input;
  if (!record.reservationId) {
    const message = `Release intent ${record.reference} is missing its reservation identity`;
    await store
      .markSettlementReconciliationRequired(record.workspaceId, record.reference, message)
      .catch(() => undefined);
    return { released: false, error: message };
  }
  try {
    await billing.releaseCreditReservation(record.reservationId, {
      tenantId: record.workspaceId,
      reason: record.releaseReason ?? "released",
    });
  } catch (error) {
    const message = boundedError(error, "release failed");
    if (isPermanentBillingError(error)) {
      await store
        .markSettlementReconciliationRequired(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    } else {
      await store
        .markSettlementAttemptFailed(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    }
    log?.error?.(
      {
        event: "cloud.settlement_release_failed",
        workspaceId: record.workspaceId,
        reference: record.reference,
        reservationId: record.reservationId,
        kind: record.kind,
      },
      "Cloud credit release failed",
    );
    return { released: false, error: message };
  }
  try {
    await store.markSettlementReleased(record.workspaceId, record.reference);
  } catch {
    // A later worker replay releases idempotently and records the state.
  }
  return { released: true };
}

export function settlementSettleMetadata(
  record: SettlementIntentRecord,
  detail: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...record.metadata,
    ...detail,
  };
}

export async function commitStoredCountIntent(input: {
  store: CloudStore;
  billing: CloudBillingClient;
  record: SettlementIntentRecord;
  log?: SettlementIntentLog;
}): Promise<{ committed: boolean; replayed?: boolean; error?: string }> {
  const { store, billing, record, log } = input;
  if (!record.countIdempotencyKey) {
    const message = `Count intent ${record.reference} is missing its reservation identity`;
    await store
      .markSettlementCountReconciliationRequired(record.workspaceId, record.reference, message)
      .catch(() => undefined);
    return { committed: false, error: message };
  }
  try {
    const result = await billing.commitCount({
      tenantId: record.workspaceId,
      idempotencyKey: record.countIdempotencyKey,
      meterKey: "web_search",
      quantity: "1",
      workspaceId: record.workspaceId,
      metadata: {
        provider: record.metadata.provider,
        queryCount: 1,
        requestId: record.reference,
      },
    });
    try {
      await store.markSettlementCountCommitted(record.workspaceId, record.reference);
    } catch {
      // Billing committed; a later worker replay commits idempotently and
      // records the state.
    }
    return { committed: true, replayed: result.replayed };
  } catch (error) {
    const message = boundedError(error, "count commit failed");
    if (isPermanentBillingError(error)) {
      await store
        .markSettlementCountReconciliationRequired(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    } else {
      await store
        .markSettlementCountAttemptFailed(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    }
    log?.error?.(
      {
        event: "cloud.search_count_commit_failed",
        workspaceId: record.workspaceId,
        reference: record.reference,
        countReservationId: record.countReservationId,
      },
      "Managed search count commit failed",
    );
    return { committed: false, error: message };
  }
}

export async function releaseStoredCountIntent(input: {
  store: CloudStore;
  billing: CloudBillingClient;
  record: SettlementIntentRecord;
  log?: SettlementIntentLog;
}): Promise<{ released: boolean; error?: string }> {
  const { store, billing, record, log } = input;
  if (!record.countIdempotencyKey) {
    const message = `Count release intent ${record.reference} is missing its reservation identity`;
    await store
      .markSettlementCountReconciliationRequired(record.workspaceId, record.reference, message)
      .catch(() => undefined);
    return { released: false, error: message };
  }
  try {
    await billing.releaseCount({
      tenantId: record.workspaceId,
      idempotencyKey: record.countIdempotencyKey,
      meterKey: "web_search",
      workspaceId: record.workspaceId,
      reason: record.countReleaseReason ?? "released",
    });
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      // The reserve request never created a reservation (or was already
      // reaped); there is nothing left to release.
      try {
        await store.markSettlementCountReleased(record.workspaceId, record.reference);
      } catch {
        // ignore
      }
      return { released: true };
    }
    const message = boundedError(error, "count release failed");
    if (isPermanentBillingError(error)) {
      await store
        .markSettlementCountReconciliationRequired(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    } else {
      await store
        .markSettlementCountAttemptFailed(record.workspaceId, record.reference, message)
        .catch(() => undefined);
    }
    log?.error?.(
      {
        event: "cloud.search_count_release_failed",
        workspaceId: record.workspaceId,
        reference: record.reference,
        countReservationId: record.countReservationId,
      },
      "Managed search count release failed",
    );
    return { released: false, error: message };
  }
  try {
    await store.markSettlementCountReleased(record.workspaceId, record.reference);
  } catch {
    // A later worker replay releases idempotently.
  }
  return { released: true };
}

/**
 * Replays pending settlement/release intents against Billing using the stored
 * original reservation identity and priced amount. Never calls a provider and
 * never stores prompt, response or provider credential content.
 */
export async function recoverPendingSettlementIntents(
  store: CloudStore,
  billing: CloudBillingClient,
  options: {
    now?: Date;
    limit?: number;
    leaseMs?: number;
    staleAfterMs?: number;
    log?: SettlementIntentLog;
  } = {},
): Promise<SettlementRecoveryResult> {
  const now = options.now ?? new Date();
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  const leaseMs = Math.min(600_000, Math.max(1_000, options.leaseMs ?? 60_000));
  // Longest configured inference request timeout is 5 minutes; keep the
  // stale-in-flight window comfortably above it so active streams are not
  // marked ambiguous while still running.
  const staleAfterMs = Math.min(86_400_000, Math.max(1_000, options.staleAfterMs ?? 600_000));
  const ambiguous = await store.markStaleSettlementIntentsReconciliation({
    now,
    staleBefore: new Date(now.getTime() - staleAfterMs),
    limit,
  });
  const pending = await store.claimPendingSettlementIntents({ now, limit, leaseMs });
  let settled = 0;
  let released = 0;
  let failed = 0;
  for (const record of pending) {
    if (record.status === "release_pending") {
      const outcome = await releaseStoredSettlementIntent({ store, billing, record, log: options.log });
      if (outcome.released) released += 1;
      else failed += 1;
      continue;
    }
    if (record.status !== "settlement_pending") {
      failed += 1;
      continue;
    }
    const outcome = await settleStoredSettlementIntent({ store, billing, record, log: options.log });
    if (outcome.settled) settled += 1;
    else failed += 1;
  }
  const pendingCounts = await store.claimPendingCountIntents({ now, limit, leaseMs });
  let countsCommitted = 0;
  let countsReleased = 0;
  let countsFailed = 0;
  for (const record of pendingCounts) {
    if (record.countStatus === "release_pending") {
      const outcome = await releaseStoredCountIntent({ store, billing, record, log: options.log });
      if (outcome.released) countsReleased += 1;
      else countsFailed += 1;
      continue;
    }
    if (record.countStatus !== "commit_pending") {
      countsFailed += 1;
      continue;
    }
    const outcome = await commitStoredCountIntent({ store, billing, record, log: options.log });
    if (outcome.committed) countsCommitted += 1;
    else countsFailed += 1;
  }
  if (
    settled > 0 ||
    released > 0 ||
    failed > 0 ||
    ambiguous > 0 ||
    countsCommitted > 0 ||
    countsReleased > 0 ||
    countsFailed > 0
  ) {
    options.log?.info?.(
      {
        event: "cloud.settlement_recovered",
        settled,
        released,
        failed,
        ambiguous,
        countsCommitted,
        countsReleased,
        countsFailed,
      },
      "Cloud settlement intents recovered",
    );
  }
  return {
    settled,
    released,
    failed,
    ambiguous,
    countsCommitted,
    countsReleased,
    countsFailed,
  };
}
