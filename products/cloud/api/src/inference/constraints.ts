import type { CloudInferenceConfig } from "../config.js";

/**
 * Versioned, additive managed-inference constraints advertised on
 * `GET /v1/inference/models`.
 *
 * The gateway enforces these before any upstream call (see
 * `sanitizeInferenceChatRequest`). Agent Servers plan each model call against
 * them so an over-budget request never leaves the adapter. Older clients that
 * do not understand `constraints` keep working: the legacy `contextLength`
 * per model and the route-level checks are unchanged.
 *
 * This file is also the cross-repository contract fixture. Agent Server keeps
 * a mirrored copy in `packages/core/src/provider-catalog/constraints.ts` and
 * both test suites assert they produce identical payloads
 * (`products/cloud/api/tests/inference-constraints.test.ts` and
 * `agents/test/cloud-constraints-parity.test.ts`). Change one, change both.
 *
 * Bump this version for any semantic change (new accounting, stricter
 * bounds, or a field changing meaning). Agents must treat an unknown version
 * as unknown limits, not as "no limits" — see the Agent Server resolver.
 */
export const MANAGED_INFERENCE_CONSTRAINTS_VERSION = 1;
export const MANAGED_INFERENCE_ACCOUNTING = "nexus-v1" as const;

export type ManagedInferenceAccounting = typeof MANAGED_INFERENCE_ACCOUNTING;

/**
 * Route request limits. Every field is either a concrete number enforced by
 * this gateway or `null` to say explicitly "not limited here". Unknown is
 * never encoded by omitting a field; consumers should treat a missing field
 * as unknown/unbounded only for forward compatibility, never inferring a
 * *larger* gateway limit from a model's window.
 */
export interface ManagedInferenceRouteConstraints {
  /** Estimated input token cap enforced by this gateway (`MAX_INPUT_TOKENS`). */
  maxInputTokens: number | null;
  /** Serialized request body cap enforced by this gateway (`MAX_REQUEST_BYTES`). */
  maxRequestBytes: number | null;
  /** Maximum `tools` entries accepted by this gateway. */
  maxTools: number | null;
  /** Maximum `messages` entries accepted by this gateway. */
  maxMessages: number | null;
  /** Per-model context windows published by the upstream catalogue, when known. */
  contextWindow: number | null;
  /** Per-model output capacity published by the upstream catalogue, when known. */
  maxOutputTokens: number | null;
}

export interface ManagedInferenceConstraints {
  version: typeof MANAGED_INFERENCE_CONSTRAINTS_VERSION;
  /** Stable id for the accounting + estimation this gateway applies. */
  accounting: ManagedInferenceAccounting;
  /** Gateway advertisement label; not part of the upstream model id. */
  provider: "kasitek-cloud";
  defaultModel: string;
  /**
   * The gateway's per-model estimate is `ceil(serialized bytes / 4)` over the
   * normalized `{ messages, tools }` request. `bytesPerToken` documents that
   * so a client can reproduce it exactly with its own estimator.
   */
  accountingBytesPerToken: number;
  /**
   * Route-level bounds. `null` means the gateway does not limit the field
   * (e.g. output when the caller omits `max_tokens`).
   */
  limits: ManagedInferenceRouteConstraints;
  /** Models the gateway will accept, in catalogue order. */
  models: Array<{
    id: string;
    contextWindow: number | null;
  }>;
}

export const MANAGED_INFERENCE_BYTES_PER_TOKEN = 4;

/** Tools accepted by `sanitizeTools` (hard-coded in the sanitizer). */
export const SANITIZE_MAX_TOOLS = 128;

/**
 * Build the constraints payload from the same configuration the request
 * path enforces, plus the per-model windows already published by the
 * catalogue. Never raises the gateway settings: limits are read directly
 * from `config`.
 */
export function managedInferenceConstraints(
  config: Pick<CloudInferenceConfig, "maxInputTokens" | "maxRequestBytes" | "maxMessages" | "model">,
  models: ReadonlyArray<{ id: string; contextLength?: number }>,
): ManagedInferenceConstraints {
  const catalogue = models.length > 0 ? models : [{ id: config.model }];
  const byId = new Map<string, { contextWindow: number | null }>();
  for (const entry of catalogue) {
    if (byId.has(entry.id)) continue;
    byId.set(entry.id, {
      contextWindow:
        typeof entry.contextLength === "number" &&
        Number.isFinite(entry.contextLength) &&
        entry.contextLength > 0
          ? Math.trunc(entry.contextLength)
          : null,
    });
  }
  if (!byId.has(config.model)) byId.set(config.model, { contextWindow: null });
  const modelIds = [config.model, ...[...byId.keys()].filter((id) => id !== config.model)];
  // The route is not a per-model gateway: context windows come from the
  // upstream catalogue and are reported per model, not as a route limit.
  return {
    version: MANAGED_INFERENCE_CONSTRAINTS_VERSION,
    accounting: MANAGED_INFERENCE_ACCOUNTING,
    provider: "kasitek-cloud",
    defaultModel: config.model,
    accountingBytesPerToken: MANAGED_INFERENCE_BYTES_PER_TOKEN,
    limits: {
      maxInputTokens: boundedPositive(config.maxInputTokens),
      maxRequestBytes: boundedPositive(config.maxRequestBytes),
      maxTools: boundedPositive(SANITIZE_MAX_TOOLS),
      maxMessages: boundedPositive(config.maxMessages),
      contextWindow: null,
      maxOutputTokens: null,
    },
    models: modelIds.map((id) => ({ id, contextWindow: byId.get(id)?.contextWindow ?? null })),
  };
}

function boundedPositive(value: number | undefined | null): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return Math.trunc(value);
}
