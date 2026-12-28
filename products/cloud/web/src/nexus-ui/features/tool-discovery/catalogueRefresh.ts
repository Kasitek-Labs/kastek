import { apiV1 } from "../../api";
import { asRecord, normalizeCatalogueStatus, toolDiscoveryScopeKey } from "./helpers";
import type { CatalogueStatus } from "./types";

/** Brief status checks while a requested background sync is running. Never re-triggers sync. */
export const CATALOGUE_SYNC_POLL_INTERVAL_MS = 2_000;
export const CATALOGUE_SYNC_POLL_MAX_ATTEMPTS = 90;

export interface CatalogueRefreshBody {
  mode: "auto";
  background: true;
}

/** The background trigger path is available to any authenticated workspace member. */
export function buildCatalogueRefreshBody(): CatalogueRefreshBody {
  return { mode: "auto", background: true };
}

export function shouldRequestAppCatalogueRefresh(input: {
  runtimeMode: "fixture" | "live";
  connectionState: "loading" | "authenticated" | "unauthenticated" | "offline";
  tenantId: string | null | undefined;
}): boolean {
  return (
    input.runtimeMode === "live" &&
    input.connectionState === "authenticated" &&
    Boolean(input.tenantId?.trim())
  );
}

export function catalogueRefreshScopeKey(
  apiBase: string,
  tenantId: string | null | undefined,
): string | null {
  const base = apiBase.trim();
  const tenant = tenantId?.trim();
  if (!base || !tenant) return null;
  return toolDiscoveryScopeKey(base, tenant);
}

export interface CatalogueRefreshClaimRegistry {
  claim: (scopeKey: string) => boolean;
}

export function createCatalogueRefreshClaimRegistry(
  initial: Iterable<string> = [],
): CatalogueRefreshClaimRegistry {
  const claimed = new Set(initial);
  return {
    claim(scopeKey: string) {
      if (!scopeKey || claimed.has(scopeKey)) return false;
      claimed.add(scopeKey);
      return true;
    },
  };
}

/** Page-lifetime dedupe shared across remounts and React StrictMode effect replay. */
export const appCatalogueRefreshClaims = createCatalogueRefreshClaimRegistry();

export type CatalogueSyncOutcome =
  | { kind: "started" | "in_progress" | "disabled"; status: CatalogueStatus | null }
  | { kind: "completed"; status: CatalogueStatus | null }
  | { kind: "failed"; message: string; status: CatalogueStatus | null };

function outcomeStatus(root: Record<string, unknown>): CatalogueStatus | null {
  return normalizeCatalogueStatus(root.status ?? root);
}

/** Normalize background trigger responses and legacy synchronous sync responses. */
export function normalizeCatalogueSyncResponse(payload: unknown): CatalogueSyncOutcome {
  const root = asRecord(payload);
  const status = outcomeStatus(root);
  if (typeof root.accepted === "boolean") {
    if (root.accepted) return { kind: "started", status };
    if (root.reason === "disabled") return { kind: "disabled", status };
    if (root.reason === "in_progress") return { kind: "in_progress", status };
    return { kind: "in_progress", status };
  }
  const result = asRecord(root.result);
  if (Object.keys(result).length > 0) {
    if (result.ok === false) {
      const message =
        typeof result.error === "string" && result.error.trim()
          ? result.error
          : "Catalogue refresh failed.";
      return { kind: "failed", message, status };
    }
    if (result.skippedReason === "disabled") return { kind: "disabled", status };
    if (result.skippedReason === "lease_held") return { kind: "in_progress", status };
    if (result.ok === true) return { kind: "completed", status };
  }
  return { kind: "failed", message: "Unexpected catalogue refresh response.", status };
}

export async function requestBackgroundCatalogueRefresh(): Promise<CatalogueSyncOutcome> {
  const payload = await apiV1<unknown>(
    "POST",
    "/v1/mcp/catalogue/sync",
    buildCatalogueRefreshBody(),
  );
  return normalizeCatalogueSyncResponse(payload);
}

function timestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * A sync is active when the latest start is newer than both terminal
 * timestamps (success and failure). Servers may also send an explicit flag.
 */
export function isCatalogueSyncActive(status: CatalogueStatus | null | undefined): boolean {
  if (!status) return false;
  if (typeof status.syncing === "boolean") return status.syncing;
  const started = timestampMs(status.lastStartedAt);
  if (started === null) return false;
  const succeeded = timestampMs(status.lastSucceededAt);
  const failed = timestampMs(status.lastErrorAt);
  return (succeeded === null || started > succeeded) && (failed === null || started > failed);
}

export function catalogueSyncStatusChanged(
  before: CatalogueStatus | null | undefined,
  after: CatalogueStatus | null | undefined,
): boolean {
  if (!after) return false;
  if (!before) return true;
  return (
    before.lastStartedAt !== after.lastStartedAt ||
    before.lastSucceededAt !== after.lastSucceededAt ||
    before.lastErrorAt !== after.lastErrorAt ||
    before.freshness !== after.freshness
  );
}

const syncStartedListeners = new Set<() => void>();

export function subscribeCatalogueSyncStarted(listener: () => void): () => void {
  syncStartedListeners.add(listener);
  return () => {
    syncStartedListeners.delete(listener);
  };
}

export function notifyCatalogueSyncStarted(): void {
  for (const listener of syncStartedListeners) listener();
}

export function shouldContinueCatalogueSyncPolling(attempt: number): boolean {
  return attempt < CATALOGUE_SYNC_POLL_MAX_ATTEMPTS;
}
