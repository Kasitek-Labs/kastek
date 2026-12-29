import test from "node:test";
import assert from "node:assert/strict";
import {
  CATALOGUE_SYNC_POLL_MAX_ATTEMPTS,
  buildCatalogueRefreshBody,
  catalogueRefreshScopeKey,
  catalogueSyncStatusChanged,
  createCatalogueRefreshClaimRegistry,
  isCatalogueSyncActive,
  normalizeCatalogueSyncResponse,
  requestBackgroundCatalogueRefresh,
  shouldContinueCatalogueSyncPolling,
  shouldRequestAppCatalogueRefresh,
} from "../src/nexus-ui/features/tool-discovery/catalogueRefresh.ts";
import { normalizeCatalogueStatus } from "../src/nexus-ui/features/tool-discovery/helpers.ts";
import { setNexusTransport } from "../src/nexus-ui/api.ts";

function status(overrides: Record<string, unknown> = {}) {
  return {
    indexId: "official",
    enabled: true,
    syncing: false,
    freshness: "fresh",
    activeGeneration: "gen_1",
    checkpoint: "2026-12-28T06:00:00.000Z",
    lastStartedAt: "2026-12-28T05:59:00.000Z",
    lastSucceededAt: "2026-12-28T06:00:00.000Z",
    lastDurationMs: 1200,
    lastError: null,
    lastErrorAt: null,
    counts: { total: 10, compatible: 4, curatedMatched: 2 },
    ...overrides,
  };
}

test("background trigger body is mode auto with background true and no force", () => {
  const body = buildCatalogueRefreshBody();
  assert.deepEqual(body, { mode: "auto", background: true });
  assert.equal("force" in body, false);
});

test("app-open refresh requires a live authenticated tenant and does not gate on admin permissions", () => {
  assert.equal(
    shouldRequestAppCatalogueRefresh({
      runtimeMode: "live",
      connectionState: "authenticated",
      tenantId: "tenant-a",
    }),
    true,
  );
  assert.equal(
    shouldRequestAppCatalogueRefresh({
      runtimeMode: "fixture",
      connectionState: "authenticated",
      tenantId: "tenant-a",
    }),
    false,
  );
  assert.equal(
    shouldRequestAppCatalogueRefresh({
      runtimeMode: "live",
      connectionState: "loading",
      tenantId: "tenant-a",
    }),
    false,
  );
  assert.equal(
    shouldRequestAppCatalogueRefresh({
      runtimeMode: "live",
      connectionState: "unauthenticated",
      tenantId: "tenant-a",
    }),
    false,
  );
  assert.equal(
    shouldRequestAppCatalogueRefresh({
      runtimeMode: "live",
      connectionState: "authenticated",
      tenantId: " ",
    }),
    false,
  );
});

test("scope keys distinguish server identities and page-lifetime claims dedupe remounts and StrictMode", () => {
  const serverA = catalogueRefreshScopeKey("https://a.example/v1", "tenant-a");
  const serverB = catalogueRefreshScopeKey("https://b.example/v1", "tenant-a");
  const otherTenant = catalogueRefreshScopeKey("https://a.example/v1", "tenant-b");
  assert.ok(serverA && serverB && otherTenant);
  assert.notEqual(serverA, serverB);
  assert.notEqual(serverA, otherTenant);
  assert.equal(catalogueRefreshScopeKey(" ", "tenant-a"), null);
  assert.equal(catalogueRefreshScopeKey("https://a.example/v1", null), null);

  const claims = createCatalogueRefreshClaimRegistry();
  assert.equal(claims.claim(serverA), true);
  assert.equal(claims.claim(serverA), false, "React StrictMode / remount replay is skipped");
  assert.equal(claims.claim(serverB), true, "server switch may request once for the new server");
  assert.equal(claims.claim(serverB), false);
  assert.equal(claims.claim(serverA), false, "switching back stays deduped for page lifetime");
  assert.equal(claims.claim(""), false);
});

test("async trigger outcomes distinguish started, in-progress, disabled and failures", () => {
  const started = normalizeCatalogueSyncResponse({
    accepted: true,
    reason: "started",
    status: status({ syncing: true }),
  });
  assert.equal(started.kind, "started");
  assert.equal(started.status?.syncing, true);

  const inProgress = normalizeCatalogueSyncResponse({
    accepted: false,
    reason: "in_progress",
    status: status({ syncing: true }),
  });
  assert.equal(inProgress.kind, "in_progress");
  assert.equal(inProgress.status?.syncing, true);

  const disabled = normalizeCatalogueSyncResponse({
    accepted: false,
    reason: "disabled",
    status: status({ enabled: false, freshness: "disabled", syncing: false }),
  });
  assert.equal(disabled.kind, "disabled");
  assert.equal(disabled.status?.enabled, false);

  const legacyFailure = normalizeCatalogueSyncResponse({
    result: { ok: false, mode: "incremental", error: "Registry sync failed" },
    status: status({ lastError: "Registry sync failed" }),
  });
  assert.equal(legacyFailure.kind, "failed");
  assert.equal(legacyFailure.kind === "failed" && legacyFailure.message, "Registry sync failed");

  const legacySkippedLease = normalizeCatalogueSyncResponse({
    result: { ok: true, mode: "skipped", skippedReason: "lease_held" },
    status: status({ syncing: true }),
  });
  assert.equal(legacySkippedLease.kind, "in_progress");

  const legacySuccess = normalizeCatalogueSyncResponse({
    result: { ok: true, mode: "auto" },
    status: status(),
  });
  assert.equal(legacySuccess.kind, "completed");
});

test("status parsing and active detection use syncing flag with timestamp fallback", () => {
  const parsed = normalizeCatalogueStatus({
    status: status({ syncing: true, lastStartedAt: "2026-12-28T07:00:00.000Z" }),
  });
  assert.equal(parsed?.syncing, true);
  assert.equal(isCatalogueSyncActive(parsed), true);
  assert.equal(isCatalogueSyncActive({ ...parsed!, syncing: false }), false);

  const withoutFlag = { ...parsed! } as Record<string, unknown>;
  delete withoutFlag.syncing;
  const activeFallback = withoutFlag as unknown as typeof parsed;
  assert.equal(isCatalogueSyncActive(activeFallback), true);

  const completedFallback = {
    ...activeFallback,
    lastSucceededAt: "2026-12-28T07:00:01.000Z",
  };
  assert.equal(isCatalogueSyncActive(completedFallback), false);

  const failedFallback = {
    ...activeFallback,
    lastError: "failed",
    lastErrorAt: "2026-12-28T07:00:01.000Z",
  };
  assert.equal(isCatalogueSyncActive(failedFallback), false);
});

test("status changes and finite polling bound stop after completion or a fixed attempt cap", () => {
  const before = normalizeCatalogueStatus({ status: status() })!;
  const afterSuccess = normalizeCatalogueStatus({
    status: status({ lastSucceededAt: "2026-12-28T06:05:00.000Z", syncing: false }),
  })!;
  const afterFailure = normalizeCatalogueStatus({
    status: status({ lastError: "failed", lastErrorAt: "2026-12-28T06:06:00.000Z" }),
  })!;
  assert.equal(catalogueSyncStatusChanged(before, before), false);
  assert.equal(catalogueSyncStatusChanged(before, afterSuccess), true);
  assert.equal(catalogueSyncStatusChanged(before, afterFailure), true);
  assert.equal(shouldContinueCatalogueSyncPolling(0), true);
  assert.equal(shouldContinueCatalogueSyncPolling(CATALOGUE_SYNC_POLL_MAX_ATTEMPTS - 1), true);
  assert.equal(shouldContinueCatalogueSyncPolling(CATALOGUE_SYNC_POLL_MAX_ATTEMPTS), false);
});

test("manual refresh uses the same apiV1 transport and async body without false success", async () => {
  let seen: { url: string; method: string; body: unknown } | null = null;
  setNexusTransport({
    apiUrl: (path) => `http://nexus.test${path}`,
    uiUrl: (path) => `http://nexus.test${path}`,
    credentials: "same-origin",
    fetchImpl: async (input, init) => {
      seen = {
        url: typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url,
        method: init?.method ?? "GET",
        body: typeof init?.body === "string" ? JSON.parse(init.body) : init?.body,
      };
      return new Response(
        JSON.stringify({
          accepted: true,
          reason: "started",
          status: status({ syncing: true }),
        }),
        { status: 202, headers: { "content-type": "application/json" } },
      );
    },
  });
  try {
    const outcome = await requestBackgroundCatalogueRefresh();
    assert.equal(seen?.url, "http://nexus.test/v1/mcp/catalogue/sync");
    assert.equal(seen?.method, "POST");
    assert.deepEqual(seen?.body, { mode: "auto", background: true });
    assert.equal(outcome.kind, "started");
    assert.equal(outcome.status?.syncing, true);
  } finally {
    setNexusTransport(null);
  }
});
