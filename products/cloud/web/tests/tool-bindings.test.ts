import test from "node:test";
import assert from "node:assert/strict";
import {
  ALL_TOOL_CATEGORY,
  BUILTIN_TOOLS,
  FALLBACK_MCP_CATALOGUE,
  LEGACY_TOOL_CAPABILITIES,
  applyPinnedToolRecordsToContext,
  applyToolSelectionToConfig,
  buildWorkspaceToolChoices,
  builtinToolAvailability,
  createToolCatalogRequestGuard,
  diffAgentPermissions,
  extractAgentLiveVersionSnapshot,
  extractAgentToolSelection,
  extractToolVersionHistory,
  filterToolCatalogue,
  loadAgentPublishBaseline,
  mergeToolIntoAgentConfig,
  nextAgentToolIds,
  normalizeBuiltinToolOptions,
  normalizeHttpConnection,
  normalizeMcpConnection,
  normalizeToolCapabilities,
  resolvePinnedToolVersion,
  resolveToolLabel,
  selectedAgentsForTool,
  suggestConnectionName,
  summarizeAgentPermissions,
  toolCapabilitiesUpgradeLabel,
  toolCatalogueCategories,
  type WorkspaceToolRecord,
} from "../src/nexus-ui/toolBindings.ts";
import { WORKSPACE_NAV_GROUPS, workspaceRouteTitle } from "../src/nexus-ui/workspaceNav.tsx";

test("normalizeMcpConnection handles snake_case live payloads and camelCase aliases", () => {
  const snake = normalizeMcpConnection({
    id: "conn_1",
    catalogue_id: "linear",
    name: "Linear — Product",
    server_url: "https://mcp.linear.app/mcp",
    auth_type: "oauth",
    status: "connected",
    tool_count: 14,
    oauth_callback_url: "https://api.example.com/oauth/callback",
    last_error: null,
  });
  assert.equal(snake.catalogueId, "linear");
  assert.equal(snake.authType, "oauth");
  assert.equal(snake.serverUrl, "https://mcp.linear.app/mcp");
  assert.equal(snake.toolCount, 14);
  assert.equal(snake.oauthCallbackUrl, "https://api.example.com/oauth/callback");

  const camel = normalizeMcpConnection({
    id: "conn_2",
    catalogueId: "github",
    name: "GitHub — Core",
    serverUrl: "https://api.githubcopilot.com/mcp/",
    authType: "bearer",
    status: "needs_auth",
    toolCount: 8,
    lastError: "Token expired",
  });
  assert.equal(camel.catalogueId, "github");
  assert.equal(camel.authType, "bearer");
  assert.equal(camel.toolCount, 8);
  assert.equal(camel.lastError, "Token expired");
});

test("suggestConnectionName generates unique numbered names for multiple accounts", () => {
  assert.equal(suggestConnectionName("Linear", []), "Linear");
  assert.equal(suggestConnectionName("Linear", ["linear"]), "Linear 2");
  assert.equal(suggestConnectionName("Linear", ["Linear", "linear 2"]), "Linear 3");
  assert.equal(suggestConnectionName("Linear", ["Linear", "Linear 3"]), "Linear 2");
});

test("buildWorkspaceToolChoices groups multiple accounts, pending connections, HTTP tools and unknown IDs", () => {
  const connections = [
    normalizeMcpConnection({
      id: "conn_linear_prod",
      catalogue_id: "linear",
      name: "Linear — Product",
      server_url: "https://mcp.linear.app/mcp",
      auth_type: "oauth",
      status: "connected",
      tool_count: 12,
    }),
    normalizeMcpConnection({
      id: "conn_linear_sup",
      catalogue_id: "linear",
      name: "Linear — Support",
      server_url: "https://mcp.linear.app/mcp",
      auth_type: "oauth",
      status: "connected",
      tool_count: 8,
    }),
    normalizeMcpConnection({
      id: "conn_slack_pending",
      catalogue_id: "slack",
      name: "Slack — Ops",
      server_url: "https://mcp.slack.com/mcp",
      auth_type: "oauth",
      status: "needs_auth",
      tool_count: 0,
    }),
  ];

  const tools: WorkspaceToolRecord[] = [
    {
      id: "tool_lin_1",
      name: "mcp_linear_product",
      kind: "mcp",
      config: { mcp: { connectionId: "conn_linear_prod", serverUrl: "https://mcp.linear.app/mcp" } },
    },
    {
      id: "tool_lin_2",
      name: "mcp_linear_support",
      kind: "mcp",
      config: { mcp: { connectionId: "conn_linear_sup", serverUrl: "https://mcp.linear.app/mcp" } },
    },
    {
      id: "tool_http_1",
      name: "lookup_invoice",
      kind: "http",
      config: { displayName: "Lookup invoice", description: "Fetch billing record" },
    },
  ];

  const choices = buildWorkspaceToolChoices(tools, connections, ["tool_lin_1", "tool_missing"]);
  assert.deepEqual(
    choices.mcpReady.map((item) => ({ toolId: item.toolId, name: item.name, count: item.toolCount })),
    [
      { toolId: "tool_lin_1", name: "Linear — Product", count: 12 },
      { toolId: "tool_lin_2", name: "Linear — Support", count: 8 },
    ],
  );
  assert.deepEqual(choices.mcpPending.map((item) => item.id), ["conn_slack_pending"]);
  assert.deepEqual(choices.otherTools.map((item) => item.toolId), ["tool_http_1"]);
  assert.deepEqual(choices.unknownAttachedIds, ["tool_missing"]);

  assert.equal(resolveToolLabel("tool_lin_2", tools, connections), "Linear — Support");
  assert.equal(resolveToolLabel("tool_http_1", tools, connections), "Lookup invoice");
  assert.equal(resolveToolLabel("web_search", tools, connections), "Web search");
  assert.equal(resolveToolLabel("tool_missing", tools, connections), "tool_missing");
});

test("built-in tool labels include the zero-setup utility tools", () => {
  assert.deepEqual(
    BUILTIN_TOOLS.map((tool) => tool.label),
    ["Web search", "Web fetch", "System health", "Current time", "Calculator", "JSON extract"],
  );
  assert.equal(resolveToolLabel("current_time", [], []), "Current time");
  assert.equal(resolveToolLabel("calculate", [], []), "Calculator");
  assert.equal(resolveToolLabel("json_extract", [], []), "JSON extract");
});

test("fallback catalogue is synced with the expanded 24-entry catalogue and category filtering helpers", () => {
  assert.equal(FALLBACK_MCP_CATALOGUE.length, 24);
  assert.equal(new Set(FALLBACK_MCP_CATALOGUE.map((entry) => entry.id)).size, 24);
  const ids = FALLBACK_MCP_CATALOGUE.map((entry) => entry.id);
  for (const id of [
    "vercel",
    "cloudflare",
    "neon",
    "posthog",
    "gitlab",
    "datadog",
    "hubspot",
    "paypal",
    "clickup",
    "monday",
    "airtable",
    "box",
    "zapier",
  ]) {
    assert.ok(ids.includes(id), `${id} missing from fallback catalogue`);
  }

  const categories = toolCatalogueCategories(FALLBACK_MCP_CATALOGUE);
  assert.equal(categories[0], ALL_TOOL_CATEGORY);
  assert.deepEqual(categories, [
    "All",
    "Productivity",
    "Developer",
    "CRM & Support",
    "Communication",
    "Data & payments",
    "Automation",
  ]);

  const developer = filterToolCatalogue(FALLBACK_MCP_CATALOGUE, { category: "Developer" });
  assert.ok(developer.some((entry) => entry.id === "vercel"));
  assert.ok(developer.some((entry) => entry.id === "datadog"));
  assert.equal(developer.some((entry) => entry.id === "linear"), false);
  assert.ok(developer.every((entry) => entry.category === "Developer"));

  const paymentSearch = filterToolCatalogue(FALLBACK_MCP_CATALOGUE, { search: "paypal" });
  assert.deepEqual(paymentSearch.map((entry) => entry.id), ["paypal"]);
  const combined = filterToolCatalogue(FALLBACK_MCP_CATALOGUE, {
    search: "zapier",
    category: "Automation",
  });
  assert.deepEqual(combined.map((entry) => entry.id), ["zapier"]);
  assert.equal(filterToolCatalogue(FALLBACK_MCP_CATALOGUE, { category: "All" }).length, 24);
});

test("workspace navigation exposes Tools and Providers cleanly and keeps legacy route matches", () => {
  const items = WORKSPACE_NAV_GROUPS.flatMap((group) => group.items);
  const tools = items.find((item) => item.id === "tools");
  const providers = items.find((item) => item.id === "providers");
  const settings = items.find((item) => item.id === "settings");

  assert.ok(tools);
  assert.ok(providers);
  assert.ok(settings);
  assert.equal(items.some((item) => item.id === "applications"), false);

  assert.equal(tools.path, "/tools");
  assert.equal(tools.match("/tools"), true);
  assert.equal(tools.match("/applications/app_1"), true);

  assert.equal(providers.path, "/providers");
  assert.equal(providers.match("/providers"), true);
  assert.equal(providers.match("/settings/providers"), true);
  assert.equal(settings.match("/settings/providers"), false);
  assert.equal(settings.match("/settings/account"), true);

  assert.equal(workspaceRouteTitle("/providers"), "Providers");
  assert.equal(workspaceRouteTitle("/tools"), "Tools");
  assert.equal(workspaceRouteTitle("/tools/conn_1"), "Tool");
  assert.equal(workspaceRouteTitle("/applications"), "Tools");
});

test("normalizeBuiltinToolOptions preserves configuration status and setup notes", () => {
  const options = normalizeBuiltinToolOptions({
    tools: [
      {
        id: "web_search",
        label: "Web search",
        description: "Search the live web.",
        configured: false,
        requiresSetup: true,
        setupNote: "Configure a web search provider under Providers → Web search.",
      },
      {
        id: "current_time",
        label: "Current time",
        description: "Get the current time.",
        configured: true,
        requiresSetup: false,
      },
    ],
  });
  assert.equal(options.length, 2);
  assert.deepEqual(options[0], {
    id: "web_search",
    label: "Web search",
    description: "Search the live web.",
    configured: false,
    requiresSetup: true,
    setupNote: "Configure a web search provider under Providers → Web search.",
  });
  assert.deepEqual(options[1], {
    id: "current_time",
    label: "Current time",
    description: "Get the current time.",
    configured: true,
    requiresSetup: false,
  });

  // Fallback keeps options usable when payload is empty.
  const fallback = normalizeBuiltinToolOptions({ tools: [] });
  assert.equal(fallback.length, BUILTIN_TOOLS.length);
  assert.equal(fallback[0]?.configured, undefined);
});

test("normalizeHttpConnection keeps safe metadata and drops secret material", () => {
  const connection = normalizeHttpConnection({
    id: "hconn_prod",
    name: "Acme CRM — Production",
    base_url: "https://api.acme-crm.example/",
    health_path: "/v1/me",
    auth_type: "bearer",
    authConfig: { headerName: "Authorization", secret: "do-not-retain" },
    secretRefId: "sec_secret_ref",
    has_auth: true,
    status: "available",
    verification_state: "verified",
    test_proof: "authenticated",
    revision: "4",
    last_error_code: null,
  });
  assert.equal(connection.id, "hconn_prod");
  assert.equal(connection.name, "Acme CRM — Production");
  assert.equal(connection.baseUrl, "https://api.acme-crm.example/");
  assert.equal(connection.authType, "bearer");
  assert.equal(connection.hasAuth, true);
  assert.equal(connection.status, "available");
  assert.equal(connection.verificationState, "verified");
  assert.equal(connection.testProof, "authenticated");
  assert.equal(connection.revision, 4);
  const serialized = JSON.stringify(connection);
  assert.equal(serialized.includes("do-not-retain"), false);
  assert.equal(serialized.includes("sec_secret_ref"), false);
  assert.equal("secretRefId" in connection, false);
});

test("tool grouping keeps named accounts separate and never falls back to another connection", () => {
  const httpConnections = [
    normalizeHttpConnection({
      id: "conn_prod",
      name: "Acme — Production",
      baseUrl: "https://api.acme.example",
      status: "available",
      verificationState: "verified",
    }),
    normalizeHttpConnection({
      id: "conn_sandbox",
      name: "Acme — Sandbox",
      baseUrl: "https://api.acme.example",
      status: "available",
      verificationState: "verified",
    }),
  ];
  const mcpConnections = [
    normalizeMcpConnection({
      id: "conn_linear_product",
      name: "Linear — Product",
      serverUrl: "https://mcp.linear.app/mcp",
      status: "connected",
      toolCount: 12,
      account_label: "product@example.com",
      auth_config: { risk: "write" },
    }),
  ];
  const tools: WorkspaceToolRecord[] = [
    {
      id: "tool_lookup",
      name: "lookup_stock",
      kind: "http",
      latest_version: 4,
      config: {
        displayName: "Lookup stock",
        connectionId: "conn_prod",
        risk: "read",
        requiresApproval: false,
        httpAction: {
          method: "GET",
          pathTemplate: "/products/{sku}/stock",
          source: { kind: "openapi" },
        },
      },
    },
    {
      id: "tool_update",
      name: "update_stock",
      kind: "http",
      latest_version: 2,
      config: {
        displayName: "Update stock",
        connectionId: "conn_sandbox",
        risk: "write",
        requiresApproval: true,
        retry: { mode: "manual" },
        requiredGrants: ["inventory:write"],
        httpAction: {
          method: "PATCH",
          pathTemplate: "/products/{sku}",
          source: { kind: "curl" },
        },
      },
    },
    {
      id: "tool_missing",
      name: "legacy_invoice",
      kind: "http",
      latest_version: 1,
      config: {
        displayName: "Legacy invoice",
        connectionId: "conn_removed",
        httpAction: { method: "GET", pathTemplate: "/invoices" },
      },
    },
    {
      id: "tool_direct",
      name: "legacy_ping",
      kind: "http",
      config: {
        displayName: "Ping",
        url: "https://api.acme.example/health",
        method: "GET",
      },
    },
    {
      id: "tool_linear",
      name: "mcp_linear",
      kind: "mcp",
      latest_version: 1,
      config: { mcp: { connectionId: "conn_linear_product" } },
    },
  ];
  const choices = buildWorkspaceToolChoices(tools, mcpConnections, ["tool_lookup"], {
    httpConnections,
    selectedAgentsByTool: { tool_lookup: ["Support Agent"] },
  });
  const groups = new Map(choices.connectionGroups.map((group) => [group.key, group]));
  assert.equal(groups.size, 5);

  const production = groups.get("http:conn_prod");
  assert.ok(production);
  assert.equal(production.name, "Acme — Production");
  assert.equal(production.tools.length, 1);
  assert.equal(production.tools[0]?.risk, "read");
  assert.equal(production.tools[0]?.requiresApproval, false);
  assert.equal(production.tools[0]?.version, 4);
  assert.equal(production.tools[0]?.sourceLabel, "OpenAPI");
  assert.equal(production.tools[0]?.method, "GET");
  assert.equal(production.tools[0]?.path, "/products/{sku}/stock");
  assert.deepEqual(production.tools[0]?.selectedAgents, ["Support Agent"]);

  const sandbox = groups.get("http:conn_sandbox");
  assert.ok(sandbox);
  assert.equal(sandbox.name, "Acme — Sandbox");
  assert.equal(sandbox.tools[0]?.risk, "write");
  assert.equal(sandbox.tools[0]?.requiresApproval, true);
  assert.deepEqual(sandbox.tools[0]?.requiredGrants, ["inventory:write"]);
  assert.equal(sandbox.tools[0]?.sourceLabel, "cURL");
  assert.equal(sandbox.tools[0]?.version, 2);

  const missing = groups.get("http:conn_removed");
  assert.ok(missing);
  assert.equal(missing.missing, true);
  assert.equal(missing.tools[0]?.available, false);
  assert.equal(missing.tools[0]?.unavailableReason, "Connection not found");

  const direct = groups.get("http:direct");
  assert.ok(direct);
  assert.equal(direct.name, "Direct HTTP");
  assert.equal(direct.tools[0]?.connectionId, null);
  assert.equal(direct.tools[0]?.available, true);

  const linear = groups.get("mcp:conn_linear_product");
  assert.ok(linear);
  assert.equal(linear.name, "Linear — Product");
  assert.equal(linear.accountLabel, "product@example.com");
  assert.equal(linear.risk, "write");
  assert.equal(linear.tools[0]?.available, true);
});

test("built-in availability explains unconfigured prerequisites and unknown old-server metadata", () => {
  const options = normalizeBuiltinToolOptions({
    tools: [
      {
        id: "web_search",
        label: "Web search",
        description: "Search the live web.",
        configured: false,
        requiresSetup: true,
        setupNote: "Configure a web search provider.",
        prerequisites: ["Configure a web search provider.", "Enable it in the workspace."],
        risk: "read",
      },
      {
        id: "current_time",
        label: "Current time",
        description: "Get time.",
        configured: true,
        requiresSetup: false,
        risk: "read",
      },
      {
        id: "calculate",
        label: "Calculator",
        description: "Evaluate math.",
      },
    ],
  });
  assert.deepEqual(options[0]?.prerequisites, [
    "Configure a web search provider.",
    "Enable it in the workspace.",
  ]);
  assert.equal(options[0]?.risk, "read");
  const unavailable = builtinToolAvailability(options[0]!);
  assert.equal(unavailable.available, false);
  assert.equal(unavailable.selectableWhenUnchecked, false);
  assert.equal(unavailable.statusLabel, "Not configured");
  assert.equal(unavailable.reason, "Configure a web search provider.");

  const available = builtinToolAvailability(options[1]!);
  assert.equal(available.available, true);
  assert.equal(available.statusLabel, "Available");

  const unknown = builtinToolAvailability(options[2]!);
  assert.equal(unknown.available, null);
  assert.equal(unknown.selectableWhenUnchecked, true);
  assert.equal(unknown.statusLabel, "Availability unknown");
});

test("tool capabilities describe old servers without breaking existing tools", () => {
  const current = normalizeToolCapabilities({
    serverVersion: "0.42.0",
    apiVersion: "1.0",
    tools: {
      httpConnections: true,
      httpActionBuilder: true,
      httpImporters: ["openapi", "curl", "unsupported"],
      mcpCatalogueSearch: true,
      builtinMetadata: true,
    },
  });
  assert.equal(current.detected, true);
  assert.equal(current.legacy, false);
  assert.equal(current.httpConnections, true);
  assert.equal(current.httpActionBuilder, true);
  assert.deepEqual(current.httpImporters, ["openapi", "curl"]);
  assert.equal(current.builtinMetadata, true);
  assert.equal(toolCapabilitiesUpgradeLabel(current), null);

  const legacy = normalizeToolCapabilities({ serverVersion: "0.30.0" });
  assert.equal(legacy.legacy, true);
  assert.equal(legacy.httpConnections, false);
  assert.equal(legacy.httpActionBuilder, false);
  assert.deepEqual(legacy.httpImporters, []);
  assert.equal(legacy.builtinMetadata, false);
  assert.match(toolCapabilitiesUpgradeLabel(legacy) ?? "", /Upgrade Agent Server/);

  const partial = normalizeToolCapabilities({
    tools: { httpConnections: true, httpImporters: ["openapi"] },
  });
  assert.equal(partial.detected, true);
  assert.equal(partial.httpConnections, true);
  assert.equal(partial.httpActionBuilder, false);
  assert.equal(partial.builtinMetadata, false);
  assert.deepEqual(partial.httpImporters, ["openapi"]);
  assert.match(toolCapabilitiesUpgradeLabel(partial) ?? "", /newer Agent Server/);
  assert.equal(LEGACY_TOOL_CAPABILITIES.legacy, true);
});

test("catalog request guard discards stale responses after a server switch", () => {
  const guard = createToolCatalogRequestGuard();
  const first = guard.activate("live:1");
  assert.equal(guard.isCurrent(first), true);
  const second = guard.activate("live:2");
  assert.equal(guard.isCurrent(first), false);
  assert.equal(guard.isCurrent(second), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(second), false);
});

test("agent permission summary groups tools by account and derives grants and approvals", () => {
  const httpConnections = [
    normalizeHttpConnection({
      id: "conn_prod",
      name: "Acme — Production",
      baseUrl: "https://api.acme.example",
      status: "available",
    }),
    normalizeHttpConnection({
      id: "conn_sandbox",
      name: "Acme — Sandbox",
      baseUrl: "https://api.acme.example",
      status: "available",
    }),
  ];
  const tools: WorkspaceToolRecord[] = [
    {
      id: "tool_lookup",
      name: "lookup_stock",
      kind: "http",
      latest_version: 4,
      config: {
        displayName: "Lookup stock",
        connectionId: "conn_prod",
        risk: "read",
        requiredGrants: ["inventory:read"],
        httpAction: { method: "GET", pathTemplate: "/products/{sku}/stock" },
      },
    },
    {
      id: "tool_update",
      name: "update_stock",
      kind: "http",
      latest_version: 2,
      config: {
        displayName: "Update stock",
        connectionId: "conn_sandbox",
        risk: "write",
        requiresApproval: true,
        requiredGrants: ["inventory:write"],
        httpAction: { method: "PATCH", pathTemplate: "/products/{sku}" },
      },
    },
  ];
  const summary = summarizeAgentPermissions(
    {
      toolIds: ["tool_lookup", "tool_update"],
      builtinTools: ["current_time", "web_search"],
      knowledgeBaseIds: ["kb_1"],
      delegates: [{ agentId: "agent_2" }],
    },
    {
      tools,
      mcpConnections: [],
      httpConnections,
      builtinTools: normalizeBuiltinToolOptions({
        tools: [
          { id: "web_search", configured: false, requiresSetup: true, setupNote: "Configure web search." },
          { id: "current_time", configured: true, requiresSetup: false },
        ],
      }),
    },
  );
  assert.deepEqual(summary.grants, [
    "agents:delegate",
    "inventory:read",
    "inventory:write",
    "knowledge:read",
    "web:search",
  ]);
  assert.deepEqual(summary.approvalRequiredToolIds, ["tool_update"]);
  assert.deepEqual(
    summary.accounts.map((account) => ({
      key: account.key,
      name: account.name,
      tools: account.toolIds,
    })),
    [
      { key: "http:conn_prod", name: "Acme — Production", tools: ["tool_lookup"] },
      { key: "http:conn_sandbox", name: "Acme — Sandbox", tools: ["tool_update"] },
    ],
  );
  assert.equal(summary.tools.find((tool) => tool.id === "tool_update")?.version, 2);
  assert.equal(summary.tools.find((tool) => tool.id === "tool_update")?.requiresApproval, true);
});

test("permission diff lists added and removed tools, grants, approvals and accounts", () => {
  const httpConnections = [
    normalizeHttpConnection({
      id: "conn_prod",
      name: "Acme — Production",
      baseUrl: "https://api.acme.example",
      status: "available",
    }),
    normalizeHttpConnection({
      id: "conn_sandbox",
      name: "Acme — Sandbox",
      baseUrl: "https://api.acme.example",
      status: "available",
    }),
  ];
  const tools: WorkspaceToolRecord[] = [
    {
      id: "tool_lookup",
      name: "lookup_stock",
      kind: "http",
      latest_version: 4,
      config: {
        displayName: "Lookup stock",
        connectionId: "conn_prod",
        risk: "read",
        requiredGrants: ["inventory:read"],
        httpAction: { method: "GET", pathTemplate: "/products/{sku}/stock" },
      },
    },
    {
      id: "tool_update",
      name: "update_stock",
      kind: "http",
      latest_version: 2,
      config: {
        displayName: "Update stock",
        connectionId: "conn_sandbox",
        risk: "write",
        requiresApproval: true,
        requiredGrants: ["inventory:write"],
        httpAction: { method: "PATCH", pathTemplate: "/products/{sku}" },
      },
    },
  ];
  const context = { tools, mcpConnections: [], httpConnections };
  const unchanged = diffAgentPermissions(
    { toolIds: ["tool_lookup"], builtinTools: ["current_time"] },
    { toolIds: ["tool_lookup"], builtinTools: ["current_time"] },
    context,
  );
  assert.equal(unchanged.hasChanges, false);
  assert.equal(unchanged.expandsPermissions, false);

  const expanded = diffAgentPermissions(
    { toolIds: ["tool_lookup"], builtinTools: ["current_time"] },
    { toolIds: ["tool_lookup", "tool_update"], builtinTools: ["current_time", "web_search"] },
    context,
  );
  assert.equal(expanded.expandsPermissions, true);
  assert.deepEqual(expanded.addedTools.map((tool) => tool.id), ["tool_update"]);
  assert.deepEqual(expanded.addedBuiltins.map((tool) => tool.id), ["web_search"]);
  assert.deepEqual(expanded.addedGrants, ["inventory:write", "web:search"]);
  assert.deepEqual(expanded.approvalAdded, ["Update stock"]);
  assert.deepEqual(expanded.addedAccounts.map((account) => account.key), ["http:conn_sandbox"]);
  assert.ok(expanded.addedTools[0]?.requiresApproval);

  const reduced = diffAgentPermissions(
    { toolIds: ["tool_lookup", "tool_update"], builtinTools: ["web_search"] },
    { toolIds: ["tool_lookup"], builtinTools: ["current_time"] },
    context,
  );
  // The draft removes web_search but adds current_time, which is new access.
  assert.equal(reduced.expandsPermissions, true);
  assert.deepEqual(reduced.removedTools.map((tool) => tool.id), ["tool_update"]);
  assert.deepEqual(reduced.removedBuiltins.map((tool) => tool.id), ["web_search"]);
  assert.deepEqual(reduced.removedGrants, ["inventory:write", "web:search"]);
  assert.deepEqual(reduced.approvalRemoved, []);
  assert.deepEqual(reduced.removedAccounts.map((account) => account.key), ["http:conn_sandbox"]);
});

test("agent tool assignment helpers preserve draft config and avoid duplicates", () => {
  assert.deepEqual(
    extractAgentToolSelection({
      toolIds: ["tool_a", "tool_b"],
      builtinTools: ["web_search", "current_time"],
    }),
    { toolIds: ["tool_a", "tool_b"], builtinTools: ["web_search", "current_time"] },
  );
  assert.deepEqual(
    extractAgentToolSelection({
      tools: [{ name: "legacy_http" }, { id: "tool_custom" }],
    }),
    { toolIds: ["legacy_http", "tool_custom"], builtinTools: [] },
  );

  const original = { instructions: "Help", toolIds: ["tool_a"], delegates: [{ agentId: "agent_2" }] };
  const applied = applyToolSelectionToConfig(original, { toolIds: ["tool_a", "tool_b"], builtinTools: [] });
  assert.deepEqual(applied.toolIds, ["tool_a", "tool_b"]);
  assert.equal("builtinTools" in applied, false);
  assert.deepEqual(original.toolIds, ["tool_a"]);
  const emptied = applyToolSelectionToConfig(original, { toolIds: [], builtinTools: ["calculate"] });
  assert.equal("toolIds" in emptied, false);
  assert.deepEqual(emptied.builtinTools, ["calculate"]);
  assert.deepEqual(emptied.delegates, [{ agentId: "agent_2" }]);

  assert.deepEqual(nextAgentToolIds(["tool_a", "tool_b"], "tool_a", false), ["tool_b"]);
  assert.deepEqual(nextAgentToolIds(["tool_a"], "tool_b", true), ["tool_a", "tool_b"]);
  assert.deepEqual(nextAgentToolIds(["tool_a"], "tool_a", true), ["tool_a"]);

  const merged = mergeToolIntoAgentConfig(original, "tool_c", true);
  assert.deepEqual(merged.toolIds, ["tool_a", "tool_c"]);
  assert.deepEqual(merged.delegates, [{ agentId: "agent_2" }]);
  assert.equal(merged.instructions, "Help");
  assert.deepEqual(original.toolIds, ["tool_a"]);
  const removed = mergeToolIntoAgentConfig(original, "tool_a", false);
  assert.equal("toolIds" in removed, false);
  assert.deepEqual(removed.delegates, [{ agentId: "agent_2" }]);

  const agents = [
    { id: "agent_1", name: "Support", tools: ["tool_a"], builtinTools: [] },
    { id: "agent_2", name: "Stock", tools: ["tool_b"], builtinTools: ["web_search"] },
    { id: "agent_3", name: "Ops", tools: ["tool_a"], builtinTools: [] },
  ];
  assert.deepEqual(
    selectedAgentsForTool(agents, "tool_a").map((agent) => agent.name),
    ["Support", "Ops"],
  );
});

test("assigning a builtin preserves managed tool bindings and other configuration", () => {
  const config = { toolIds: ["stock"], builtinTools: ["calculate"], model: {model:"fixture"}, instructions:"Keep" };
  assert.deepEqual(mergeToolIntoAgentConfig(config, "current_time", true), {
    ...config, builtinTools: ["calculate", "current_time"],
  });
  assert.deepEqual(mergeToolIntoAgentConfig(config, "calculate", false), {
    toolIds: ["stock"], model: {model:"fixture"}, instructions:"Keep",
  });
});

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

test("publish review diffs pinned live v1 against selected draft v2 and leaves published data untouched", async () => {
  const agentPayload = {
    agent: { id: "agent_1", name: "Inventory agent" },
    versions: [
      {
        id: "agent_version_1",
        version: 1,
        bindings: [{toolId:"tool_lookup",version:1}],
        config: {
          instructions: "Use pinned stock lookup.",
          model: { model: "scripted" },
          toolIds: ["tool_lookup"],
          builtinTools: ["current_time"],
        },
        config_hash: "hash-agent-v1",
        published: true,
        created_at: "2026-12-28T10:00:00.000Z",
      },
    ],
    deployments: [{ id: "dep_1", name: "default", version_id: "agent_version_1" }],
  };
  const toolPayload = {
    tool: {
      id: "tool_lookup",
      name: "lookup_stock",
      kind: "http",
      schema: { type: "object", properties: { sku: { type: "string" } } },
      config: {
        displayName: "Lookup stock",
        connectionId: "conn_prod",
        risk: "write",
        requiresApproval: true,
        requiredGrants: ["inventory:write"],
        httpAction: { method: "GET", pathTemplate: "/v2/products/{sku}" },
      },
      httpConnectionId: "conn_prod",
    },
    versions: [
      {
        id: "tool_version_2",
        version: 2,
        schema: { type: "object", properties: { sku: { type: "string" } } },
        config: {
          displayName: "Lookup stock",
          connectionId: "conn_prod",
          risk: "write",
          requiresApproval: true,
          requiredGrants: ["inventory:write"],
          httpAction: { method: "GET", pathTemplate: "/v2/products/{sku}" },
        },
        config_hash: "hash-tool-v2",
        published: true,
        created_at: "2026-12-28T11:00:00.000Z",
      },
      {
        id: "tool_version_1",
        version: 1,
        schema: { type: "object", properties: { sku: { type: "string" } } },
        config: {
          displayName: "Lookup stock",
          connectionId: "conn_prod",
          risk: "read",
          requiresApproval: false,
          requiredGrants: ["inventory:read"],
          httpAction: { method: "GET", pathTemplate: "/v1/products/{sku}" },
        },
        config_hash: "hash-tool-v1",
        published: true,
        created_at: "2026-12-28T09:00:00.000Z",
      },
    ],
  };
  const catalogTool: WorkspaceToolRecord = {
    id: "tool_lookup",
    name: "lookup_stock",
    kind: "http",
    latest_version: 2,
    config: {
      displayName: "Lookup stock",
      connectionId: "conn_prod",
      risk: "write",
      requiresApproval: true,
      requiredGrants: ["inventory:write"],
      httpAction: { method: "GET", pathTemplate: "/v2/products/{sku}" },
    },
  };
  const context = {
    tools: [catalogTool],
    mcpConnections: [],
    httpConnections: [
      normalizeHttpConnection({
        id: "conn_prod",
        name: "Acme — Production",
        baseUrl: "https://api.acme.example",
        status: "available",
      }),
    ],
  };
  const agentBefore = cloneJson(agentPayload);
  const toolBefore = cloneJson(toolPayload);
  const catalogBefore = cloneJson(context);
  const calls: string[] = [];
  const result = await loadAgentPublishBaseline({
    agentId: "agent_1",
    liveVersion: 1,
    getJson: async (path) => {
      calls.push(path);
      if (path === "/v1/agents/agent_1") return agentPayload;
      if (path === "/v1/tools/tool_lookup") return toolPayload;
      throw new Error(`unexpected read ${path}`);
    },
  });
  assert.equal(result.status, "ready");
  assert.deepEqual(calls, ["/v1/agents/agent_1", "/v1/tools/tool_lookup"]);
  assert.deepEqual(agentPayload, agentBefore);
  assert.deepEqual(toolPayload, toolBefore);
  assert.deepEqual(context, catalogBefore);

  if (result.status !== "ready") return;
  assert.deepEqual(result.baseline.pinnedVersions, { tool_lookup: 1 });
  const liveContext = applyPinnedToolRecordsToContext(context, result.baseline.pinnedTools);
  assert.deepEqual(context, catalogBefore);
  assert.equal(catalogTool.latest_version, 2);
  const liveTool = liveContext.tools.find((tool) => tool.id === "tool_lookup");
  assert.equal(liveTool?.latest_version, 1);
  assert.equal(liveTool?.config?.risk, "read");
  assert.equal(liveTool?.config?.requiresApproval, false);

  const draftConfig = applyToolSelectionToConfig(result.baseline.config, {
    toolIds: ["tool_lookup"],
    builtinTools: ["current_time"],
  });
  const liveConfigBefore = cloneJson(result.baseline.config);
  const diff = diffAgentPermissions(
    result.baseline.config,
    draftConfig,
    liveContext,
    context,
  );
  assert.deepEqual(result.baseline.config, liveConfigBefore);
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.expandsPermissions, true);
  assert.equal(diff.changedTools.length, 1);
  const change = diff.changedTools[0]!;
  assert.equal(change.before.version, 1);
  assert.equal(change.after.version, 2);
  assert.equal(change.before.risk, "read");
  assert.equal(change.after.risk, "write");
  assert.ok(change.changes.includes("Version v1 → v2"));
  assert.ok(change.changes.includes("Risk Read → Write"));
  assert.ok(change.changes.includes("Approval now required"));
  assert.ok(change.changes.includes("Grants added: inventory:write"));
  assert.ok(change.changes.includes("Grants removed: inventory:read"));

  const liveSummary = summarizeAgentPermissions(result.baseline.config, liveContext);
  const draftSummary = summarizeAgentPermissions(draftConfig, context);
  assert.equal(liveSummary.tools.find((tool) => tool.id === "tool_lookup")?.version, 1);
  assert.equal(draftSummary.tools.find((tool) => tool.id === "tool_lookup")?.version, 2);
});

test("publish baseline handles missing bindings and missing API data honestly", async () => {
  const liveConfig = { toolIds: ["tool_lookup"] };
  const liveHistory = extractToolVersionHistory({
    versions: [
      {
        id: "tv2",
        version: 2,
        config: { risk: "write" },
        created_at: "2026-12-28T11:00:00.000Z",
        published: true,
      },
    ],
  });
  // Only a tool version created after the live agent version exists: never use workspace latest.
  assert.equal(
    resolvePinnedToolVersion(liveHistory, "2026-12-28T10:00:00.000Z"),
    null,
  );
  // Explicit API bindings win over timestamp inference.
  assert.equal(
    resolvePinnedToolVersion(
      extractToolVersionHistory({
        versions: [
          {
            id: "tv2",
            version: 2,
            config: { risk: "write" },
            created_at: "2026-12-28T11:00:00.000Z",
          },
          {
            id: "tv1",
            version: 1,
            config: { risk: "read" },
            created_at: "2026-12-28T09:00:00.000Z",
          },
        ],
      }),
      "2026-12-28T10:00:00.000Z",
      { version: null, toolVersionId: "tv1" },
    )?.version,
    1,
  );
  const explicitSnapshot = extractAgentLiveVersionSnapshot(
    {
      versions: [
        {
          version: 1,
          created_at: "2026-12-28T10:00:00.000Z",
          config: liveConfig,
          bindings: [{ toolId: "tool_lookup", version: 1 }],
        },
      ],
    },
    1,
  );
  assert.deepEqual(explicitSnapshot?.bindings, {
    tool_lookup: { version: 1, toolVersionId: null },
  });

  const missingConfig = await loadAgentPublishBaseline({
    agentId: "agent_1",
    liveVersion: 1,
    getJson: async () => ({ versions: [{ version: 1, created_at: "2026-12-28T10:00:00.000Z" }] }),
  });
  assert.deepEqual(missingConfig, {
    status: "unavailable",
    error: "The live version configuration was not returned.",
  });

  const calls: string[] = [];
  const missingPinned = await loadAgentPublishBaseline({
    agentId: "agent_1",
    liveVersion: 1,
    getJson: async (path) => {
      calls.push(path);
      if (path === "/v1/agents/agent_1") {
        return {
          versions: [
            {
              version: 1,
              created_at: "2026-12-28T10:00:00.000Z",
              config: liveConfig,
            },
          ],
        };
      }
      if (path === "/v1/tools/tool_lookup") {
        return {
          tool: { id: "tool_lookup", name: "lookup_stock", kind: "http" },
          versions: [
            {
              id: "tv2",
              version: 2,
              config: { risk: "write" },
              created_at: "2026-12-28T11:00:00.000Z",
              published: true,
            },
          ],
        };
      }
      throw new Error(`unexpected read ${path}`);
    },
  });
  assert.deepEqual(calls, ["/v1/agents/agent_1", "/v1/tools/tool_lookup"]);
  assert.equal(missingPinned.status, "unavailable");
  if (missingPinned.status === "unavailable") {
    assert.match(missingPinned.error, /Pinned live version for tool tool_lookup is unavailable/);
  }

  const missingDetail = await loadAgentPublishBaseline({
    agentId: "agent_1",
    liveVersion: 1,
    getJson: async (path) => {
      if (path === "/v1/agents/agent_1") {
        return {
          versions: [
            {
              version: 1,
              created_at: "2026-12-28T10:00:00.000Z",
              config: liveConfig,
            },
          ],
        };
      }
      throw new Error("tool not found");
    },
  });
  assert.equal(missingDetail.status, "unavailable");
  if (missingDetail.status === "unavailable") {
    assert.match(missingDetail.error, /Pinned live tool tool_lookup could not be loaded/);
  }
});
