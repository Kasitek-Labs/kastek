import test from "node:test";
import assert from "node:assert/strict";
import {
  buildWorkspaceToolChoices,
  normalizeMcpConnection,
  resolveToolLabel,
  suggestConnectionName,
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
