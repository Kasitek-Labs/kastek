import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCatalogueSearchPath,
  buildCreateConnectionBody,
  catalogueAuthLabel,
  catalogueAuthOptions,
  catalogueDestination,
  catalogueListingFromLegacy,
  cataloguePublisher,
  catalogueReadiness,
  catalogueRequiredHeaders,
  clearPendingOAuth,
  connectionAccountLabel,
  connectionMatchesSearch,
  defaultCatalogueAuthType,
  defaultDiscoverySelection,
  dedupeCatalogueListings,
  discoveryDiffSummary,
  discoveryEffectLabel,
  discoveryToolMatchesSearch,
  fallbackBuiltinTools,
  filterLegacyCatalogue,
  normalizeBuiltinTools,
  normalizeCapabilities,
  normalizeCatalogueDetail,
  normalizeCatalogueListing,
  normalizeCatalogueSearchResponse,
  normalizeCatalogueStatus,
  normalizeDiscoveryConnection,
  normalizeDiscoveryState,
  oauthSetupBlocked,
  readPendingOAuth,
  reconcileDiscoverySelection,
  suggestUniqueConnectionName,
  toolDiscoveryScopeKey,
  writePendingOAuth,
  type StorageLike,
} from "../src/nexus-ui/features/tool-discovery/helpers.ts";
import type {
  CatalogueListing,
  McpDiscoveryDiff,
  McpDiscoverySnapshot,
} from "../src/nexus-ui/features/tool-discovery/types.ts";
import {
  buildCustomMcpConnectionInput,
  emptyMcpCustomHeaderRow,
  mcpCustomHeadersReducer,
  validateCustomMcpHeaders,
  type McpCustomHeaderRow,
} from "../src/nexus-ui/features/tool-discovery/ConnectMcpDialog.tsx";

function listing(overrides: Partial<CatalogueListing> = {}): CatalogueListing {
  return {
    id: "linear",
    source: "curated",
    verification: "verified",
    name: "Linear",
    registryName: "app.linear/mcp",
    publisherNamespace: "app.linear",
    description: "Issues and projects.",
    category: "Productivity",
    serverUrl: "https://mcp.linear.app/mcp",
    transport: "streamable_http",
    auth: "oauth",
    registration: "auto",
    risk: "medium",
    requiresSetup: false,
    setupNote: null,
    docsUrl: null,
    websiteUrl: null,
    repositoryUrl: null,
    icon: { text: "L", color: "#5e6ad2" },
    iconUrl: null,
    compatibility: "compatible",
    compatibilityReason: null,
    upstreamStatus: "active",
    latestUpstreamVersion: null,
    lastReviewedVersion: null,
    metadataDigest: "digest-linear",
    aliases: ["issues"],
    toolCount: null,
    lastSyncedAt: null,
    connection: null,
    connectionCount: 0,
    oauthApp: null,
    ...overrides,
  };
}

function snapshot(
  id: string,
  names: string[],
  overrides: Partial<McpDiscoverySnapshot> = {},
): McpDiscoverySnapshot {
  const tools = names.map((name) => ({
    name,
    title: null,
    description: `${name} description`,
    inputSchema: { type: "object", properties: {} },
    outputSchema: null,
    annotations: {},
    securitySchemes: [],
    effect: "read",
    digest: `digest-${name}`,
  }));
  const diff: McpDiscoveryDiff = {
    added: [],
    changed: [],
    removed: [],
    unchanged: names,
    affectedDeployments: [],
  };
  return {
    id,
    connectionId: "conn_1",
    digest: `snapshot-${id}`,
    status: "staged",
    tools,
    diff,
    createdBy: null,
    acceptedBy: null,
    acceptedAt: null,
    acceptedNames: null,
    createdAt: "2026-12-28T00:00:00.000Z",
    ...overrides,
  };
}

test("normalizeCapabilities reads the tools block and falls back to legacy", () => {
  const current = normalizeCapabilities({
    serverVersion: "0.2.0",
    tools: {
      httpConnections: true,
      httpActionBuilder: true,
      httpImporters: ["openapi", "curl"],
      mcpCatalogueSearch: true,
      builtinMetadata: true,
    },
  });
  assert.equal(current.known, true);
  assert.equal(current.serverVersion, "0.2.0");
  assert.equal(current.httpConnections, true);
  assert.equal(current.httpActionBuilder, true);
  assert.deepEqual(current.httpImporters, ["openapi", "curl"]);
  assert.equal(current.mcpCatalogueSearch, true);
  assert.equal(current.builtinMetadata, true);

  const legacy = normalizeCapabilities({ serverVersion: "0.1.0" });
  assert.equal(legacy.known, false);
  assert.equal(legacy.httpConnections, false);
  assert.equal(legacy.mcpCatalogueSearch, false);
  assert.equal(legacy.builtinMetadata, false);
});

test("buildCatalogueSearchPath uses one server search endpoint with view-specific source and cursor", () => {
  const recommended = buildCatalogueSearchPath(
    "recommended",
    { q: "  postgres ", verification: "verified", includeDeprecated: true },
    "cursor-1",
    10,
  );
  assert.match(recommended, /^\/v1\/mcp\/catalogue\/search\?/);
  const params = new URL(recommended, "https://example.test").searchParams;
  assert.equal(params.get("source"), "curated");
  assert.equal(params.get("compatibility"), "connectable");
  assert.equal(params.get("q"), "postgres");
  assert.equal(params.get("verification"), "verified");
  assert.equal(params.get("includeDeprecated"), null);
  assert.equal(params.get("cursor"), "cursor-1");
  assert.equal(params.get("limit"), "10");

  const explore = buildCatalogueSearchPath(
    "explore",
    { q: "", verification: "all", includeDeprecated: true },
  );
  const exploreParams = new URL(explore, "https://example.test").searchParams;
  assert.equal(exploreParams.get("source"), "registry");
  assert.equal(exploreParams.get("compatibility"), "connectable");
  assert.equal(exploreParams.get("verification"), null);
  assert.equal(exploreParams.get("includeDeprecated"), "true");
  assert.equal(exploreParams.get("limit"), "24");
  assert.equal(exploreParams.get("q"), null);
});

test("catalogue normalizers preserve publisher, auth, setup, readiness and connection counts", () => {
  const summary = normalizeCatalogueListing({
    id: "reg_123",
    source: "registry",
    verification: "community",
    name: "Postgres Explorer",
    registryName: "io.example/postgres-mcp",
    publisherNamespace: "io.example",
    description: "Read-only SQL explorer.",
    category: "Community",
    serverUrl: "https://mcp.example.com/postgres",
    transport: "streamable_http",
    auth: "unknown",
    requiresSetup: true,
    setupNote: "Requires header(s): Authorization",
    compatibility: "compatible_with_setup",
    compatibilityReason: "Requires header(s): Authorization",
    metadataDigest: "abc123",
    connectionCount: 2,
    connection: {
      id: "conn_1",
      catalogue_id: "reg_123",
      name: "Postgres Explorer — Prod",
      server_url: "https://mcp.example.com/postgres",
      auth_type: "bearer",
      status: "connected",
      tool_count: 3,
      account_email: "ops@example.com",
    },
  });
  assert.ok(summary);
  assert.equal(summary.publisherNamespace, "io.example");
  assert.equal(summary.auth, "unknown");
  assert.equal(summary.requiresSetup, true);
  assert.equal(summary.compatibility, "compatible_with_setup");
  assert.equal(summary.connectionCount, 2);
  assert.equal(summary.connection?.accountEmail, "ops@example.com");
  assert.equal(summary.toolCount, null);

  const detail = normalizeCatalogueDetail({
    listing: {
      id: "reg_123",
      source: "registry",
      verification: "community",
      name: "Postgres Explorer",
      serverUrl: "https://mcp.example.com/postgres",
      auth: "unknown",
      compatibility: "compatible_with_setup",
      remotes: [
        {
          type: "streamable-http",
          url: "https://mcp.example.com/postgres",
          headers: [{ name: "Authorization", required: true, isSecret: true }],
        },
      ],
      setupRequirements: {
        requiresHeaders: true,
        requiredHeaderNames: ["Authorization"],
        notes: ["Bearer API token"],
      },
      authHints: { type: "unknown", requiredHeaders: ["Authorization"], notes: [] },
      setupSteps: ["Provide the required request headers: Authorization."],
    },
  });
  assert.ok(detail);
  assert.equal(detail.remotes?.length, 1);
  assert.deepEqual(detail.setupRequirements?.requiredHeaderNames, ["Authorization"]);
  assert.deepEqual(detail.authHints?.requiredHeaders, ["Authorization"]);
  assert.equal(detail.setupSteps?.length, 1);
  assert.deepEqual(catalogueRequiredHeaders(detail), ["Authorization"]);

  const legacy = catalogueListingFromLegacy({
    id: "github",
    name: "GitHub",
    description: "Issues and PRs.",
    category: "Developer",
    serverUrl: "https://api.githubcopilot.com/mcp/",
    auth: "oauth",
    registration: "pre_registered",
    risk: "high",
    requiresSetup: true,
    setupNote: "Configure OAuth app",
    icon: { text: "G", color: "#24292f" },
    oauthApp: {
      family: "github",
      name: "GitHub",
      setupNote: "Configure OAuth app",
      callbackUrl: "https://agents.example.com/v1/mcp/oauth/callback",
      configured: false,
    },
  });
  assert.ok(legacy);
  assert.equal(legacy.source, "curated");
  assert.equal(legacy.verification, "verified");
  assert.equal(legacy.compatibility, "compatible");
  assert.equal(legacy.oauthApp?.configured, false);
  assert.equal(legacy.auth, "oauth");
});

test("search response and status normalizers handle freshness, stale and totals", () => {
  const search = normalizeCatalogueSearchResponse({
    entries: [{ id: "linear", source: "curated", name: "Linear" }],
    nextCursor: "next-1",
    total: 5,
    freshness: "stale",
    lastSyncedAt: "2026-12-28T06:00:00.000Z",
    stale: true,
  });
  assert.equal(search.entries.length, 1);
  assert.equal(search.nextCursor, "next-1");
  assert.equal(search.total, 5);
  assert.equal(search.freshness, "stale");
  assert.equal(search.stale, true);

  const status = normalizeCatalogueStatus({
    status: {
      indexId: "official",
      enabled: false,
      freshness: "disabled",
      lastSucceededAt: "2026-12-28T05:00:00.000Z",
      lastError: "sync failed",
      counts: { total: 412, compatible: 185, curatedMatched: 14 },
    },
  });
  assert.ok(status);
  assert.equal(status.enabled, false);
  assert.equal(status.freshness, "disabled");
  assert.equal(status.lastError, "sync failed");
  assert.equal(status.counts.compatible, 185);
});

test("dedupeCatalogueListings deduplicates by server identity and prefers verified curated entries", () => {
  const community = listing({
    id: "reg_dup",
    source: "registry",
    verification: "community",
    name: "Linear (community)",
    registryName: "app.linear/mcp",
    serverUrl: "https://mcp.linear.app/mcp/",
    compatibility: "compatible_with_setup",
  });
  const curated = listing({ id: "linear" });
  const sameUrl = listing({
    id: "reg_url",
    source: "registry",
    verification: "community",
    name: "Linear mirror",
    registryName: "io.example/linear",
    serverUrl: "https://MCP.LINEAR.APP/mcp",
  });
  const unique = listing({
    id: "reg_unique",
    source: "registry",
    verification: "community",
    name: "Other",
    registryName: "io.example/other",
    serverUrl: "https://other.example/mcp",
  });
  const deduped = dedupeCatalogueListings([community, curated, sameUrl, unique]);
  assert.deepEqual(
    deduped.map((entry) => entry.id),
    ["linear", "reg_unique"],
  );
  assert.equal(deduped[0]?.source, "curated");
});

test("readiness, auth, publisher and destination keep their meanings distinct", () => {
  const ready = listing();
  assert.equal(catalogueReadiness(ready).state, "connectable");
  assert.equal(cataloguePublisher(ready), "app.linear");
  assert.equal(catalogueAuthLabel(ready), "OAuth");
  assert.equal(catalogueDestination(ready), "mcp.linear.app/mcp");

  const preRegistered = listing({
    id: "github",
    auth: "oauth",
    registration: "pre_registered",
    requiresSetup: true,
    setupNote: "Configure OAuth app",
    oauthApp: {
      family: "github",
      name: "GitHub",
      description: "",
      setupNote: "Configure OAuth app",
      docsUrl: "",
      scopes: [],
      providers: [],
      configured: false,
      source: "none",
      workspaceConfigured: false,
      deploymentConfigured: false,
      callbackUrl: "https://agents.example.com/v1/mcp/oauth/callback",
    },
  });
  assert.equal(catalogueReadiness(preRegistered).state, "setup_required");
  assert.equal(catalogueAuthLabel(preRegistered), "OAuth · app required");
  assert.deepEqual(catalogueAuthOptions(preRegistered), ["oauth", "bearer"]);
  assert.equal(defaultCatalogueAuthType(preRegistered), "bearer");
  assert.equal(oauthSetupBlocked(preRegistered, "oauth"), true);
  assert.equal(oauthSetupBlocked(preRegistered, "bearer"), false);

  const incompatible = listing({
    id: "reg_bad",
    source: "registry",
    verification: "community",
    compatibility: "incompatible",
    compatibilityReason: "No remote HTTP endpoint",
    serverUrl: null,
  });
  const readiness = catalogueReadiness(incompatible);
  assert.equal(readiness.state, "incompatible");
  assert.equal(readiness.reason, "No remote HTTP endpoint");
  assert.equal(catalogueDestination(incompatible), "No remote endpoint");

  const unknownAuth = listing({
    id: "reg_unknown",
    source: "registry",
    verification: "community",
    auth: "unknown",
    compatibility: "compatible",
    requiresSetup: false,
  });
  assert.equal(catalogueReadiness(unknownAuth).state, "setup_required");
  assert.equal(catalogueAuthLabel(unknownAuth), "Authentication unspecified");
});

test("normalizeBuiltinTools keeps server availability and gates extended metadata by capability", () => {
  const payload = {
    tools: [
      {
        id: "web_search",
        label: "Web search",
        description: "Search the live web.",
        configured: false,
        requiresSetup: true,
        setupNote: "Configure a web search provider under Providers → Web search.",
        prerequisites: ["Configure and enable a web search provider."],
        risk: "read",
        runtimeToolName: "web_search",
        inputSchema: { type: "object" },
      },
      {
        id: "current_time",
        label: "Current time",
        description: "Get the current time.",
        configured: true,
        requiresSetup: false,
      },
    ],
  };
  const full = normalizeBuiltinTools(payload, true);
  assert.equal(full.length, 2);
  assert.equal(full[0]?.configured, false);
  assert.deepEqual(full[0]?.prerequisites, ["Configure and enable a web search provider."]);
  assert.equal(full[0]?.risk, "read");
  assert.equal(full[0]?.runtimeToolName, "web_search");

  const legacy = normalizeBuiltinTools(payload, false);
  assert.equal(legacy[0]?.prerequisites, undefined);
  assert.equal(legacy[0]?.risk, undefined);
  assert.equal(legacy[0]?.configured, false);
  assert.equal(legacy[0]?.setupNote, "Configure a web search provider under Providers → Web search.");

  const fallback = fallbackBuiltinTools(false, false);
  assert.equal(fallback.length, 6);
  assert.equal(fallback[0]?.configured, undefined);
});

test("discovery state normalization and selective acceptance never imply all tools", () => {
  const state = normalizeDiscoveryState({
    discovery: {
      accepted: {
        id: "snap_old",
        connectionId: "conn_1",
        status: "accepted",
        acceptedNames: ["inventory_status"],
        tools: [{ name: "inventory_status", effect: "read" }],
        diff: { added: [], changed: [], removed: [], unchanged: ["inventory_status"], affectedDeployments: [] },
      },
      pending: {
        id: "snap_new",
        connectionId: "conn_1",
        status: "staged",
        tools: [
          { name: "inventory_status", effect: "read", annotations: { readOnlyHint: true } },
          { name: "stock_lookup", effect: "write", annotations: { readOnlyHint: false } },
        ],
        diff: {
          added: [{ name: "stock_lookup", digest: "d2", effect: "write" }],
          changed: [],
          removed: [],
          unchanged: ["inventory_status"],
          affectedDeployments: [],
        },
      },
    },
  });
  assert.equal(state.pending?.tools.length, 2);
  assert.equal(state.pending?.tools[1]?.effect, "write");
  const accepted = state.accepted!;
  const pending = state.pending!;
  assert.deepEqual(defaultDiscoverySelection(pending, accepted), ["inventory_status"]);
  assert.deepEqual(defaultDiscoverySelection(pending, null), []);
  assert.equal(discoveryToolMatchesSearch(pending.tools[1]!, "stock"), true);
  assert.equal(discoveryToolMatchesSearch(pending.tools[1]!, "read"), false);
  assert.equal(discoveryEffectLabel("destructive"), "Destructive");
  assert.equal(discoveryDiffSummary(pending.diff).added, 1);

  const changedPending = snapshot("snap_changed", ["inventory_status", "stock_lookup"], {
    diff: {
      added: [],
      changed: [
        { name: "inventory_status", digest: "new", previousDigest: "old", effect: "read", incompatible: true },
      ],
      removed: [],
      unchanged: ["stock_lookup"],
      affectedDeployments: [],
    },
  });
  assert.deepEqual(
    reconcileDiscoverySelection(changedPending, ["inventory_status", "stock_lookup"], changedPending.diff),
    ["stock_lookup"],
  );
  assert.equal(discoveryDiffSummary(changedPending.diff).hasBreakingChanges, true);

  // Server snapshot without acceptedNames falls back to accepted tool names.
  const acceptedNoNames = snapshot("snap_old", ["inventory_status"]);
  assert.deepEqual(defaultDiscoverySelection(pending, acceptedNoNames), ["inventory_status"]);
});

test("connection normalization/search and scoped pending OAuth storage", () => {
  const connection = normalizeDiscoveryConnection({
    id: "conn_1",
    catalogue_id: "linear",
    name: "Linear — Product",
    server_url: "https://mcp.linear.app/mcp",
    transport: "sse",
    auth_type: "oauth",
    status: "needs_auth",
    last_error: "Token expired",
    tool_count: 14,
    account_label: "Product",
    account_email: "product@example.com",
    oauth_callback_url: "https://agents.example.com/v1/mcp/oauth/callback",
    auth_config: { risk: "read" },
    catalogue_review_required: true,
    catalogue_review_reason: "Review required",
  });
  assert.equal(connection.transport, "sse");
  assert.equal(connection.authType, "oauth");
  assert.equal(connection.status, "needs_auth");
  assert.equal(connection.toolCount, 14);
  assert.equal(connectionAccountLabel(connection), "product@example.com");
  assert.equal(connectionMatchesSearch(connection, "product@example.com"), true);
  assert.equal(connectionMatchesSearch(connection, "linear"), true);
  assert.equal(connectionMatchesSearch(connection, "slack"), false);
  assert.equal(connection.catalogueReviewRequired, true);
  assert.equal(connection.authConfig.risk, "read");

  const values = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
  const scopeA = toolDiscoveryScopeKey("https://a.example/v1", "tenant-a");
  const scopeB = toolDiscoveryScopeKey("https://b.example/v1", "tenant-a");
  assert.notEqual(scopeA, scopeB);
  const pending = {
    connectionId: "conn_1",
    name: "Linear",
    startedAt: "2026-12-28T00:00:00.000Z",
    catalogueId: "linear",
  };
  writePendingOAuth(storage, scopeA, pending);
  assert.deepEqual(readPendingOAuth(storage, scopeA), pending);
  assert.equal(readPendingOAuth(storage, scopeB), null);
  clearPendingOAuth(storage, scopeA, "conn_other");
  assert.deepEqual(readPendingOAuth(storage, scopeA), pending);
  clearPendingOAuth(storage, scopeA, "conn_1");
  assert.equal(readPendingOAuth(storage, scopeA), null);

  assert.equal(suggestUniqueConnectionName("Linear", []), "Linear");
  assert.equal(suggestUniqueConnectionName("Linear", ["linear", "Linear 2"]), "Linear 3");
  assert.equal(filterLegacyCatalogue([listing()], { q: "linear", verification: "all", includeDeprecated: false }).length, 1);
  assert.equal(filterLegacyCatalogue([listing()], { q: "linear", verification: "community", includeDeprecated: false }).length, 0);

  const body = buildCreateConnectionBody({
    name: "Postgres Explorer",
    serverUrl: "https://mcp.example.com/postgres",
    authType: "bearer",
    catalogueId: "reg_123",
    expectedListingDigest: "digest",
    token: "secret-token",
    includeTools: [],
  });
  assert.equal(body.catalogueId, "reg_123");
  assert.equal(body.expectedListingDigest, "digest");
  assert.deepEqual(body.includeTools, []);
  assert.equal(body.token, "secret-token");
});

test("custom MCP headers use the managed connection headers payload and clear write-only state", () => {
  let rows = mcpCustomHeadersReducer([], { type: "add" });
  const firstId = rows[0]!.id;
  rows = mcpCustomHeadersReducer(rows, {
    type: "update",
    id: firstId,
    patch: { name: "X-API-Key", value: "secret-one" },
  });
  rows = mcpCustomHeadersReducer(rows, { type: "add" });
  const secondId = rows[1]!.id;
  rows = mcpCustomHeadersReducer(rows, {
    type: "update",
    id: secondId,
    patch: { name: "Authorization", value: "Basic c3RhdGlj" },
  });
  rows = mcpCustomHeadersReducer(rows, { type: "add" });
  rows = mcpCustomHeadersReducer(rows, {
    type: "update",
    id: rows[2]!.id,
    patch: { name: "X-Protected-Header", value: "protected-value" },
  });

  const validated = validateCustomMcpHeaders(rows, "none");
  assert.deepEqual(validated.rowErrors, {});
  assert.deepEqual(validated.headers, {
    "X-API-Key": "secret-one",
    Authorization: "Basic c3RhdGlj",
    "X-Protected-Header": "protected-value",
  });
  const input = buildCustomMcpConnectionInput({
    name: " Field MCP ",
    description: " Internal server ",
    serverUrl: " https://mcp.example.com/mcp ",
    transport: "sse",
    authType: "none",
    token: "",
    scope: "",
    headers: validated.headers,
  });
  assert.deepEqual(input, {
    name: "Field MCP",
    description: "Internal server",
    serverUrl: "https://mcp.example.com/mcp",
    transport: "sse",
    authType: "none",
    includeTools: [],
    headers: {
      "X-API-Key": "secret-one",
      Authorization: "Basic c3RhdGlj",
      "X-Protected-Header": "protected-value",
    },
  });

  const bearerInput = buildCustomMcpConnectionInput({
    name: "Field MCP",
    description: "",
    serverUrl: "https://mcp.example.com/mcp",
    transport: "streamable_http",
    authType: "bearer",
    token: "tok-secret",
    scope: "",
    headers: { "X-API-Key": "secret-one" },
  });
  assert.equal(bearerInput.token, "tok-secret");
  assert.deepEqual(bearerInput.headers, { "X-API-Key": "secret-one" });
  assert.equal("scope" in bearerInput, false);

  const badName = validateCustomMcpHeaders(
    [{ id: "bad-name", name: "Bad Header", value: "x" }],
    "none",
  );
  assert.equal(badName.rowErrors["bad-name:name"], "Invalid header name.");
  const badValue = validateCustomMcpHeaders(
    [{ id: "bad-value", name: "X-Key", value: "line1\nline2" }],
    "none",
  );
  assert.equal(badValue.rowErrors["bad-value:value"], "Value contains invalid characters.");
  const missingValue = validateCustomMcpHeaders(
    [{ id: "missing-value", name: "X-Key", value: "   " }],
    "none",
  );
  assert.equal(missingValue.rowErrors["missing-value:value"], "Header value is required.");
  const duplicate = validateCustomMcpHeaders(
    [
      { id: "first", name: "X-Key", value: "one" },
      { id: "second", name: "x-key", value: "two" },
    ],
    "none",
  );
  assert.equal(duplicate.rowErrors["second:name"], "Duplicate header.");
  const oauthAuthorization = validateCustomMcpHeaders(
    [{ id: "oauth", name: "authorization", value: "Bearer token" }],
    "oauth",
  );
  assert.match(oauthAuthorization.rowErrors["oauth:name"] ?? "", /OAuth connections manage/);
  const bearerAuthorization = validateCustomMcpHeaders(
    [{ id: "bearer", name: "Authorization", value: "Bearer token" }],
    "bearer",
  );
  assert.match(bearerAuthorization.rowErrors["bearer:name"] ?? "", /bearer token field/);
  assert.deepEqual(validateCustomMcpHeaders([emptyMcpCustomHeaderRow()], "none").headers, {});

  // Cancel, successful save and target/server switch all reset the write-only rows.
  assert.deepEqual(mcpCustomHeadersReducer(rows, { type: "reset" }), []);
  assert.deepEqual(rows.map((row) => row.value), [
    "secret-one",
    "Basic c3RhdGlj",
    "protected-value",
  ]);
});
