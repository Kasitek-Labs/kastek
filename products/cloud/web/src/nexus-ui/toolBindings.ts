import type { McpOAuthAppStatus } from "./oauthApps";

export type { McpOAuthAppStatus } from "./oauthApps";

export interface McpCatalogueItem {
  id: string;
  name: string;
  description: string;
  category: string;
  serverUrl: string;
  auth: "oauth" | "none";
  registration: "auto" | "pre_registered";
  scopes?: string[];
  docsUrl?: string;
  risk: "low" | "medium" | "high";
  requiresSetup: boolean;
  setupNote?: string;
  icon: { text: string; color: string };
  oauthApp?: McpOAuthAppStatus | null;
}

export type McpConnectionStatus = "pending" | "connected" | "needs_auth" | "error" | "disabled";
export type McpAuthType = "none" | "bearer" | "oauth";
export type McpTransportType = "streamable_http" | "sse";

export interface McpConnectionRecord {
  id: string;
  catalogueId: string | null;
  name: string;
  description: string | null;
  iconData: string | null;
  serverUrl: string;
  transport: McpTransportType;
  authType: McpAuthType;
  status: McpConnectionStatus;
  lastError: string | null;
  oauthCallbackUrl: string | null;
  toolCount: number;
  accountLabel: string | null;
  accountEmail: string | null;
}

export interface WorkspaceToolRecord {
  id: string;
  name: string;
  kind: string;
  config?: Record<string, unknown>;
  latest_version?: number | null;
}

export type BuiltinToolId =
  | "web_search"
  | "web_fetch"
  | "system_health"
  | "current_time"
  | "calculate"
  | "json_extract";

export interface BuiltinToolOption {
  id: BuiltinToolId;
  label: string;
  description: string;
  configured?: boolean;
  requiresSetup?: boolean;
  setupNote?: string;
}

export const BUILTIN_TOOLS: readonly BuiltinToolOption[] = [
  { id: "web_search", label: "Web search", description: "Search the live web." },
  { id: "web_fetch", label: "Web fetch", description: "Read a public web page." },
  { id: "system_health", label: "System health", description: "Inspect service health." },
  {
    id: "current_time",
    label: "Current time",
    description: "Get the current time in any timezone, with date math.",
  },
  {
    id: "calculate",
    label: "Calculator",
    description: "Evaluate arithmetic, percentages and totals safely.",
  },
  {
    id: "json_extract",
    label: "JSON extract",
    description: "Extract values from JSON with dot and bracket paths.",
  },
];

export const FALLBACK_MCP_CATALOGUE: readonly McpCatalogueItem[] = [
  {
    id: "linear",
    name: "Linear",
    description: "Search and manage issues, projects, and cycles.",
    category: "Productivity",
    serverUrl: "https://mcp.linear.app/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://linear.app/docs/mcp",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "L", color: "#5e6ad2" },
  },
  {
    id: "notion",
    name: "Notion",
    description: "Search pages and databases, and create or update content.",
    category: "Productivity",
    serverUrl: "https://mcp.notion.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://developers.notion.com/guides/mcp/get-started-with-mcp",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "N", color: "#111111" },
  },
  {
    id: "sentry",
    name: "Sentry",
    description: "Inspect issues, events, traces, and project health.",
    category: "Developer",
    serverUrl: "https://mcp.sentry.dev/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://docs.sentry.io/product/sentry-mcp/",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "S", color: "#362d59" },
  },
  {
    id: "atlassian",
    name: "Atlassian",
    description: "Work with Jira, Confluence, and Compass.",
    category: "Developer",
    serverUrl: "https://mcp.atlassian.com/v2/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl:
      "https://support.atlassian.com/atlassian-ai-gateway/docs/get-started-with-the-atlassian-remote-mcp-server",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "A", color: "#0052cc" },
  },
  {
    id: "stripe",
    name: "Stripe",
    description: "Query payments, customers, invoices, and products.",
    category: "Data & payments",
    serverUrl: "https://mcp.stripe.com",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://docs.stripe.com/mcp",
    risk: "high",
    requiresSetup: false,
    icon: { text: "S", color: "#635bff" },
  },
  {
    id: "github",
    name: "GitHub",
    description: "Triage issues, pull requests, CI, and repositories.",
    category: "Developer",
    serverUrl: "https://api.githubcopilot.com/mcp/",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl:
      "https://docs.github.com/en/copilot/how-tos/copilot-in-your-ide/customize-copilot/extend-copilot-with-tools-and-context/set-up-the-github-mcp-server",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Requires GitHub Copilot access. Configure a GitHub OAuth app in Settings → OAuth apps or use a bearer token.",
    icon: { text: "G", color: "#24292f" },
  },
  {
    id: "slack",
    name: "Slack",
    description: "Search conversations, read channels, and send messages.",
    category: "Communication",
    serverUrl: "https://mcp.slack.com/mcp",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://docs.slack.dev/ai/slack-mcp-server",
    risk: "high",
    requiresSetup: true,
    setupNote: "Configure a Slack OAuth app with the MCP feature enabled in Settings → OAuth apps.",
    icon: { text: "S", color: "#4a154b" },
  },
  {
    id: "google-drive",
    name: "Google Drive",
    description: "Find, read, and manage Drive files.",
    category: "Productivity",
    serverUrl: "https://drivemcp.googleapis.com/mcp/v1",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown in Settings → OAuth apps.",
    icon: { text: "D", color: "#4285f4" },
  },
  {
    id: "gmail",
    name: "Gmail",
    description: "Search, read, and compose email.",
    category: "Communication",
    serverUrl: "https://gmailmcp.googleapis.com/mcp/v1",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown in Settings → OAuth apps.",
    icon: { text: "M", color: "#ea4335" },
  },
  {
    id: "google-calendar",
    name: "Google Calendar",
    description: "Read calendars and manage events.",
    category: "Productivity",
    serverUrl: "https://calendarmcp.googleapis.com/mcp/v1",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown in Settings → OAuth apps.",
    icon: { text: "C", color: "#4285f4" },
  },
  {
    id: "asana",
    name: "Asana",
    description: "Manage projects, tasks, and team work.",
    category: "Productivity",
    serverUrl: "https://mcp.asana.com/v2/mcp",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developers.asana.com/docs/using-asanas-mcp-server",
    risk: "high",
    requiresSetup: true,
    setupNote: "Configure an Asana OAuth app in Settings → OAuth apps.",
    icon: { text: "A", color: "#f06a6a" },
  },
  {
    id: "vercel",
    name: "Vercel",
    description: "Inspect projects, deployments, logs, and analytics.",
    category: "Developer",
    serverUrl: "https://mcp.vercel.com",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://vercel.com/docs/mcp/vercel-mcp",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "V", color: "#000000" },
  },
  {
    id: "cloudflare",
    name: "Cloudflare",
    description: "Manage Workers, KV, R2, D1, and DNS resources.",
    category: "Developer",
    serverUrl: "https://mcp.cloudflare.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://developers.cloudflare.com/agents/model-context-protocol/",
    risk: "high",
    requiresSetup: false,
    icon: { text: "C", color: "#f38020" },
  },
  {
    id: "neon",
    name: "Neon",
    description: "Manage Postgres projects, branches, and databases.",
    category: "Developer",
    serverUrl: "https://mcp.neon.tech/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://neon.com/docs/ai/neon-mcp-server",
    risk: "high",
    requiresSetup: false,
    icon: { text: "N", color: "#00e599" },
  },
  {
    id: "posthog",
    name: "PostHog",
    description: "Query product analytics, flags, and experiments.",
    category: "Developer",
    serverUrl: "https://mcp.posthog.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://posthog.com/docs/model-context-protocol",
    risk: "medium",
    requiresSetup: false,
    icon: { text: "P", color: "#1d4aff" },
  },
  {
    id: "gitlab",
    name: "GitLab",
    description: "Work with projects, merge requests, issues, and pipelines.",
    category: "Developer",
    serverUrl: "https://gitlab.com/api/v4/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://docs.gitlab.com/user/model_context_protocol/",
    risk: "high",
    requiresSetup: false,
    icon: { text: "G", color: "#fc6d26" },
  },
  {
    id: "datadog",
    name: "Datadog",
    description: "Search logs, metrics, monitors, and incidents.",
    category: "Developer",
    serverUrl: "https://mcp.datadoghq.com/v1/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://docs.datadoghq.com/mcp_server/",
    risk: "high",
    requiresSetup: false,
    icon: { text: "D", color: "#632ca6" },
  },
  {
    id: "hubspot",
    name: "HubSpot",
    description: "Search and manage CRM contacts, companies, deals, and tickets.",
    category: "CRM & Support",
    serverUrl: "https://mcp.hubspot.com",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://developers.hubspot.com/docs/guides/apps/mcp/overview",
    risk: "high",
    requiresSetup: false,
    icon: { text: "H", color: "#ff7a59" },
  },
  {
    id: "paypal",
    name: "PayPal",
    description: "Query payments, invoices, subscriptions, and disputes.",
    category: "Data & payments",
    serverUrl: "https://mcp.paypal.com/mcp",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developer.paypal.com/community/blog/paypal-mcp-server/",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Configure a PayPal OAuth app with MCP features enabled in Settings → OAuth apps.",
    icon: { text: "P", color: "#003087" },
  },
  {
    id: "clickup",
    name: "ClickUp",
    description: "Manage tasks, docs, spaces, and time tracking.",
    category: "Productivity",
    serverUrl: "https://mcp.clickup.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://help.clickup.com/hc/en-us/articles/42911096375831-ClickUp-MCP",
    risk: "high",
    requiresSetup: false,
    icon: { text: "C", color: "#7b68ee" },
  },
  {
    id: "monday",
    name: "monday.com",
    description: "Manage boards, items, workspaces, and updates.",
    category: "Productivity",
    serverUrl: "https://mcp.monday.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://developer.monday.com/apps/docs/mondaycom-mcp",
    risk: "high",
    requiresSetup: false,
    icon: { text: "M", color: "#ff3d57" },
  },
  {
    id: "airtable",
    name: "Airtable",
    description: "Search, read, and update bases, tables, and records.",
    category: "Productivity",
    serverUrl: "https://mcp.airtable.com/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://support.airtable.com/docs/airtable-mcp-server",
    risk: "high",
    requiresSetup: false,
    icon: { text: "A", color: "#18bfff" },
  },
  {
    id: "box",
    name: "Box",
    description: "Search and manage files, folders, and Box AI content.",
    category: "Productivity",
    serverUrl: "https://mcp.box.com",
    auth: "oauth",
    registration: "pre_registered",
    docsUrl: "https://developer.box.com/guides/box-mcp/remote/",
    risk: "high",
    requiresSetup: true,
    setupNote:
      "Configure a Box OAuth app for the remote MCP server in Settings → OAuth apps and register the callback URL shown there.",
    icon: { text: "B", color: "#0061d5" },
  },
  {
    id: "zapier",
    name: "Zapier",
    description: "Connect to thousands of apps through Zapier automations.",
    category: "Automation",
    serverUrl: "https://mcp.zapier.com/api/mcp/mcp",
    auth: "oauth",
    registration: "auto",
    docsUrl: "https://docs.zapier.com/mcp/home",
    risk: "high",
    requiresSetup: false,
    icon: { text: "Z", color: "#ff4f00" },
  },
];

export const ALL_TOOL_CATEGORY = "All";

const PREFERRED_TOOL_CATEGORIES = [
  "Productivity",
  "Developer",
  "CRM & Support",
  "Communication",
  "Data & payments",
  "Automation",
] as const;

/** Dynamic category list for the Connect tool picker, in a stable readable order. */
export function toolCatalogueCategories(
  entries: readonly McpCatalogueItem[],
): string[] {
  const found = [...new Set(entries.map((entry) => entry.category.trim()).filter(Boolean))];
  const preferred = PREFERRED_TOOL_CATEGORIES.filter((category) => found.includes(category));
  const remaining = found
    .filter((category) => !(PREFERRED_TOOL_CATEGORIES as readonly string[]).includes(category))
    .sort((a, b) => a.localeCompare(b));
  return [ALL_TOOL_CATEGORY, ...preferred, ...remaining];
}

/** Search + category filter shared by the Connect tool modal and unit tests. */
export function filterToolCatalogue(
  entries: readonly McpCatalogueItem[],
  options: { search?: string; category?: string } = {},
): McpCatalogueItem[] {
  const query = (options.search ?? "").trim().toLowerCase();
  const category = (options.category ?? ALL_TOOL_CATEGORY).trim();
  return entries.filter((entry) => {
    if (category && category !== ALL_TOOL_CATEGORY && entry.category !== category) {
      return false;
    }
    if (!query) return true;
    return [entry.name, entry.category, entry.description, entry.id]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function hostForUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function normalizeMcpConnection(raw: Record<string, unknown>): McpConnectionRecord {
  const authTypeRaw = raw.auth_type ?? raw.authType;
  const authType: McpAuthType =
    authTypeRaw === "oauth" || authTypeRaw === "bearer" ? authTypeRaw : "none";
  const transportRaw = raw.transport;
  const transport: McpTransportType = transportRaw === "sse" ? "sse" : "streamable_http";
  const statusRaw = raw.status;
  const status: McpConnectionStatus =
    statusRaw === "connected" ||
    statusRaw === "needs_auth" ||
    statusRaw === "error" ||
    statusRaw === "disabled"
      ? statusRaw
      : "pending";
  const toolCountRaw = raw.tool_count ?? raw.toolCount;
  const toolCount =
    typeof toolCountRaw === "number" && Number.isFinite(toolCountRaw)
      ? toolCountRaw
      : Number(toolCountRaw) || 0;
  const catalogueIdRaw = raw.catalogue_id ?? raw.catalogueId;
  const descriptionRaw = raw.description;
  const iconDataRaw = raw.icon_data ?? raw.iconData;
  const serverUrlRaw = raw.server_url ?? raw.serverUrl;
  const lastErrorRaw = raw.last_error ?? raw.lastError;
  const oauthCallbackRaw = raw.oauth_callback_url ?? raw.oauthCallbackUrl;
  const accountLabelRaw = raw.account_label ?? raw.accountLabel;
  const accountEmailRaw = raw.account_email ?? raw.accountEmail;

  return {
    id: String(raw.id ?? ""),
    catalogueId: typeof catalogueIdRaw === "string" && catalogueIdRaw ? catalogueIdRaw : null,
    name: String(raw.name ?? "MCP connection"),
    description: typeof descriptionRaw === "string" && descriptionRaw ? descriptionRaw : null,
    iconData: typeof iconDataRaw === "string" && iconDataRaw ? iconDataRaw : null,
    serverUrl: typeof serverUrlRaw === "string" ? serverUrlRaw : "",
    transport,
    authType,
    status,
    lastError: typeof lastErrorRaw === "string" && lastErrorRaw ? lastErrorRaw : null,
    oauthCallbackUrl: typeof oauthCallbackRaw === "string" && oauthCallbackRaw ? oauthCallbackRaw : null,
    toolCount,
    accountLabel: typeof accountLabelRaw === "string" && accountLabelRaw ? accountLabelRaw : null,
    accountEmail: typeof accountEmailRaw === "string" && accountEmailRaw ? accountEmailRaw : null,
  };
}

export function suggestConnectionName(baseName: string, existingNames: readonly string[]): string {
  const base = baseName.trim() || "Tool";
  const taken = new Set(existingNames.map((entry) => entry.trim().toLowerCase()).filter(Boolean));
  if (!taken.has(base.toLowerCase())) return base;
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${base} ${suffix}`;
}

export interface ReadyMcpToolChoice {
  toolId: string;
  connectionId: string;
  name: string;
  catalogueId: string | null;
  iconData: string | null;
  status: McpConnectionStatus;
  toolCount: number;
  host: string;
  toolName: string;
}

export interface OtherToolChoice {
  toolId: string;
  name: string;
  kind: string;
  description: string;
}

export interface WorkspaceToolChoices {
  mcpReady: ReadyMcpToolChoice[];
  mcpPending: McpConnectionRecord[];
  otherTools: OtherToolChoice[];
  unknownAttachedIds: string[];
}

export function buildWorkspaceToolChoices(
  tools: readonly WorkspaceToolRecord[],
  mcpConnections: readonly McpConnectionRecord[],
  attachedToolIds: readonly string[] = [],
): WorkspaceToolChoices {
  const connectionsById = new Map<string, McpConnectionRecord>();
  for (const connection of mcpConnections) {
    if (connection.id) connectionsById.set(connection.id, connection);
  }

  const mcpReady: ReadyMcpToolChoice[] = [];
  const otherTools: OtherToolChoice[] = [];
  const materializedConnectionIds = new Set<string>();
  const knownToolIds = new Set<string>();

  for (const tool of tools) {
    if (!tool.id) continue;
    knownToolIds.add(tool.id);
    const config = asRecord(tool.config);
    if (tool.kind === "mcp") {
      const mcp = asRecord(config.mcp);
      const connectionId = typeof mcp.connectionId === "string" ? mcp.connectionId : "";
      if (connectionId) materializedConnectionIds.add(connectionId);
      const connection = connectionId ? connectionsById.get(connectionId) : undefined;
      const displayName =
        connection?.name ||
        (typeof config.displayName === "string" && config.displayName.trim() ? config.displayName.trim() : "") ||
        tool.name;
      const serverUrl =
        connection?.serverUrl || (typeof mcp.serverUrl === "string" ? mcp.serverUrl : "");
      mcpReady.push({
        toolId: tool.id,
        connectionId,
        name: displayName,
        catalogueId: connection?.catalogueId ?? null,
        iconData: connection?.iconData ?? null,
        status: connection?.status ?? "connected",
        toolCount: connection?.toolCount ?? 0,
        host: serverUrl ? hostForUrl(serverUrl) : "",
        toolName: tool.name,
      });
    } else {
      otherTools.push({
        toolId: tool.id,
        name: typeof config.displayName === "string" && config.displayName.trim()
          ? config.displayName.trim()
          : tool.name,
        kind: tool.kind || "custom",
        description: typeof config.description === "string" ? config.description : "",
      });
    }
  }

  mcpReady.sort((a, b) => a.name.localeCompare(b.name));
  otherTools.sort((a, b) => a.name.localeCompare(b.name));

  const mcpPending = mcpConnections
    .filter((connection) => connection.id && !materializedConnectionIds.has(connection.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  const unknownAttachedIds = attachedToolIds.filter((id) => id && !knownToolIds.has(id));

  return { mcpReady, mcpPending, otherTools, unknownAttachedIds };
}

export function resolveToolLabel(
  toolId: string,
  tools: readonly WorkspaceToolRecord[],
  mcpConnections: readonly McpConnectionRecord[],
): string {
  const builtin = BUILTIN_TOOLS.find((entry) => entry.id === toolId);
  if (builtin) return builtin.label;

  const tool = tools.find((entry) => entry.id === toolId || entry.name === toolId);
  if (tool) {
    const config = asRecord(tool.config);
    if (tool.kind === "mcp") {
      const mcp = asRecord(config.mcp);
      const connectionId = typeof mcp.connectionId === "string" ? mcp.connectionId : "";
      const connection = connectionId
        ? mcpConnections.find((entry) => entry.id === connectionId)
        : undefined;
      if (connection?.name) return connection.name;
    }
    if (typeof config.displayName === "string" && config.displayName.trim()) {
      return config.displayName.trim();
    }
    return tool.name;
  }

  return toolId;
}

export function mcpStatusLabel(status: McpConnectionStatus): string {
  switch (status) {
    case "connected":
      return "Connected";
    case "needs_auth":
      return "Needs auth";
    case "error":
      return "Error";
    case "disabled":
      return "Disabled";
    default:
      return "Pending";
  }
}

export function normalizeBuiltinToolOptions(payload: unknown): BuiltinToolOption[] {
  const raw = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { tools?: unknown }).tools)
      ? (payload as { tools: unknown[] }).tools
      : [];
  const options: BuiltinToolOption[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id.trim()) continue;
    const id = record.id.trim();
    const fallback = BUILTIN_TOOLS.find((item) => item.id === id);
    options.push({
      id: id as BuiltinToolOption["id"],
      label:
        typeof record.label === "string" && record.label.trim()
          ? record.label.trim()
          : fallback?.label ?? id,
      description:
        typeof record.description === "string" && record.description.trim()
          ? record.description.trim()
          : fallback?.description ?? "",
      ...(typeof record.configured === "boolean" ? { configured: record.configured } : {}),
      ...(typeof record.requiresSetup === "boolean" ? { requiresSetup: record.requiresSetup } : {}),
      ...(typeof record.setupNote === "string" && record.setupNote.trim()
        ? { setupNote: record.setupNote.trim() }
        : {}),
    });
  }
  return options.length > 0 ? options : [...BUILTIN_TOOLS];
}

export function mcpStatusTone(status: McpConnectionStatus): "success" | "warning" | "danger" | "neutral" {
  switch (status) {
    case "connected":
      return "success";
    case "needs_auth":
    case "pending":
      return "warning";
    case "error":
      return "danger";
    default:
      return "neutral";
  }
}

export function isWebSearchBuiltinTool(id: string): boolean {
  return id === "web_search" || id === "web_fetch";
}

const catalogListeners = new Set<() => void>();

export function subscribeWorkspaceToolCatalog(listener: () => void): () => void {
  catalogListeners.add(listener);
  return () => {
    catalogListeners.delete(listener);
  };
}

export function notifyWorkspaceToolCatalogChanged(): void {
  for (const listener of catalogListeners) {
    listener();
  }
}
