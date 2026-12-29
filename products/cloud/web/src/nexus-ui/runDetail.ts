import { useEffect, useState } from "react";
import { apiV1, ApiError, subscribeNexusTransport } from "./api";
import {
  applyPendingApprovals,
  applyRunEvent,
  applyRunStatus,
  createRunActivity,
  normalizeRunEvent,
  textDeltaOf,
  type RunActivity,
  type RunActivityMode,
  type RunScope,
} from "./runActivity";

export type RunDetailUnavailableReason = "unsupported" | "forbidden" | "offline" | "error";

export interface RunDetailState {
  hasMessageBoundaries?: boolean;
  activity: RunActivity;
  source: "replay" | "unavailable";
  status?: string;
  pendingCount: number;
  /** Text reconstructed from allowlisted `text.delta` events, when available. */
  baselineText?: string;
  /** Last replayed event ID, usable as a matching stream cursor. */
  lastEventId?: string;
  /** Why detail is unavailable; never used as a substitute for real activity. */
  unavailableReason?: RunDetailUnavailableReason;
}

/**
 * Lazy-load safe run detail for a historical or expanded reply.
 *
 * Uses the explicit `view=activity` projection. The legacy `/v1/runs/:id/activity`
 * shape is a different contract and is never parsed as a stand-in; a server
 * without the view is reported as unavailable instead of invented activity.
 */
export async function fetchRunActivity(
  runId: string,
  options: {
    scope?: Partial<RunScope>;
    mode?: RunActivityMode;
    signal?: AbortSignal;
    after?: string;
    includeDeltas?: boolean;
  } = {},
): Promise<RunDetailState> {
  const query = new URLSearchParams({ view: "activity" });
  if (options.after) query.set("after", options.after);
  if (options.includeDeltas === false) query.set("includeDeltas", "0");
  const mode = options.mode ?? "live";
  const baseScope: Partial<RunScope> = { ...(options.scope ?? {}) };
  const base = createRunActivity({ ...baseScope, runId }, mode);
  try {
    const payload = await apiV1<{
      view?: string;
      events?: unknown[];
      status?: string;
      pendingApprovals?: unknown[];
    }>(
      "GET",
      `/v1/runs/${encodeURIComponent(runId)}/activity?${query.toString()}`,
      undefined,
      { signal: options.signal, skipUnauthorizedHandler: true },
    );
    if (!payload || payload.view !== "activity" || !Array.isArray(payload.events)) {
      return { activity: base, source: "unavailable", pendingCount: 0, unavailableReason: "unsupported" };
    }
    const snapshot = buildActivitySnapshot(payload.events, runId, {
      scope: baseScope,
      mode,
    });
    let activity = snapshot.activity;
    const status = typeof payload.status === "string" && payload.status ? payload.status : undefined;
    if (status) activity = applyRunStatus(activity, status);
    if (Array.isArray(payload.pendingApprovals)) {
      activity = applyPendingApprovals(activity, payload.pendingApprovals);
    }
    return {
      activity,
      source: "replay",
      ...(status ? { status } : {}),
      pendingCount: activity.approvals.length,
      baselineText: snapshot.baselineText,
      hasMessageBoundaries: snapshot.hasMessageBoundaries,
      ...(snapshot.lastEventId ? { lastEventId: snapshot.lastEventId } : {}),
    };
  } catch (error) {
    const status = error instanceof ApiError ? error.status : undefined;
    const unavailableReason: RunDetailUnavailableReason =
      status === 401 || status === 403
        ? "forbidden"
        : status === 404
          ? "unsupported"
          : status === 0
            ? "offline"
            : "error";
    return { activity: base, source: "unavailable", pendingCount: 0, unavailableReason };
  }
}

function activityCacheKey(
  runId: string,
  mode: RunActivityMode | undefined,
  scope: Partial<RunScope> | undefined,
  includeDeltas?: boolean,
): string {
  return [
    runId,
    mode ?? "live",
    scope?.installation ?? "",
    scope?.workspace ?? "",
    scope?.project ?? "",
    scope?.environment ?? "",
    scope?.viewer ?? "",
    includeDeltas === false ? "nodeltas" : "deltas",
  ].join("\u0000");
}

/** Session-scoped cache so expanding and collapsing never refetches. */
const detailCache = new Map<string, RunDetailState>();
const detailInflight = new Map<string, Promise<RunDetailState>>();

export function clearRunActivityCache(): void {
  detailCache.clear();
  detailInflight.clear();
}

// Connection, identity or server changes discard cached execution detail so a
// revoked or different scope never shows another server's run.
subscribeNexusTransport(() => clearRunActivityCache());
if (typeof window !== "undefined") {
  window.addEventListener("kasitek:logout", () => clearRunActivityCache());
}

export function useRunDetail(
  runId: string | null | undefined,
  options: { enabled: boolean; scope?: Partial<RunScope>; mode?: RunActivityMode; includeDeltas?: boolean },
): { detail: RunDetailState | null; loading: boolean; reload: () => void } {
  const [nonce, setNonce] = useState(0);
  const cacheKey = runId
    ? activityCacheKey(runId, options.mode, options.scope, options.includeDeltas)
    : "";
  const [detail, setDetail] = useState<RunDetailState | null>(() =>
    cacheKey ? detailCache.get(cacheKey) ?? null : null,
  );
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!runId || !options.enabled) {
      setLoading(false);
      return;
    }
    const key = activityCacheKey(runId, options.mode, options.scope, options.includeDeltas);
    const cached = detailCache.get(key);
    if (cached && nonce === 0) {
      setDetail(cached);
      setLoading(false);
      return;
    }
    if (nonce === 0) setDetail(null);
    const controller = new AbortController();
    setLoading(true);
    let pending = nonce === 0 ? detailInflight.get(key) : undefined;
    if (!pending) {
      pending = fetchRunActivity(runId, {
        ...(options.scope ? { scope: options.scope } : {}),
        ...(options.mode ? { mode: options.mode } : {}),
        ...(options.includeDeltas !== undefined ? { includeDeltas: options.includeDeltas } : {}),
        signal: controller.signal,
      });
      detailInflight.set(key, pending);
    }
    const current = pending;
    current
      .then((result) => {
        if (controller.signal.aborted) return;
        if (detailInflight.get(key) === current) detailInflight.delete(key);
        detailCache.set(key, result);
        setDetail(result);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
      if (detailInflight.get(key) === current) detailInflight.delete(key);
    };
    // `options.scope` is represented by the primitive cacheKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, options.enabled, cacheKey, nonce]);

  return { detail, loading, reload: () => setNonce((value) => value + 1) };
}

export interface ActivityReplayState {
  hasMessageBoundaries?: boolean;
  activity: RunActivity;
  /** Text reconstructed from unique text.delta event IDs. */
  baselineText: string;
  lastEventId?: string;
}

/**
 * Build a consistent snapshot before resuming: replay safe events from the
 * beginning with event-ID deduplication, and collect the text deltas those
 * events carry so a reconnect never repeats text.
 */
export function buildActivitySnapshot(
  events: readonly unknown[],
  runId: string,
  options: { scope?: Partial<RunScope>; mode?: RunActivityMode } = {},
): ActivityReplayState {
  let activity = createRunActivity(
    { ...(options.scope ?? {}), runId },
    options.mode ?? "live",
  );
  const seen = new Set<string>();
  let baselineText = "";
  let hasMessageBoundaries = false;
  let lastEventId: string | undefined;
  for (const input of events) {
    const normalized = normalizeRunEvent(input, "replay");
    if (!normalized) continue;
    if (seen.has(normalized.id)) continue;
    seen.add(normalized.id);
    activity = applyRunEvent(activity, normalized, { frameId: normalized.id });
    if (normalized.type === "text.delta") {
      const delta = textDeltaOf(normalized.data);
      if (delta !== undefined) baselineText += delta;
    }
    if (normalized.type === "message.completed") {
      hasMessageBoundaries = true;
      baselineText = normalized.data.hasToolCalls === true ? ""
        : typeof normalized.data.content === "string" ? normalized.data.content : "";
    }
    lastEventId = normalized.id;
  }
  return {
    activity: { ...activity, replayComplete: true },
    baselineText,
    hasMessageBoundaries,
    ...(lastEventId ? { lastEventId } : {}),
  };
}
