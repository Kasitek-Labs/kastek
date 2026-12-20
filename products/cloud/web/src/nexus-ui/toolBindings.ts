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
}

export interface WorkspaceToolRecord {
  id: string;
  name: string;
  kind: string;
  config?: Record<string, unknown>;
  latest_version?: number | null;
}

export type BuiltinToolId = "web_search" | "web_fetch" | "system_health";

export interface BuiltinToolOption {
  id: BuiltinToolId;
  label: string;
  description: string;
}

export const BUILTIN_TOOLS: readonly BuiltinToolOption[] = [
  { id: "web_search", label: "Web search", description: "Search the live web." },
  { id: "web_fetch", label: "Web fetch", description: "Read a public web page." },
  { id: "system_health", label: "System health", description: "Inspect service health." },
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
      "Requires GitHub Copilot access. Enter a GitHub OAuth app client ID and secret, or use a bearer token.",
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
    setupNote: "Requires a Slack app client ID and secret with the MCP feature enabled.",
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
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown here.",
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
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown here.",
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
      "Requires a Google Cloud OAuth 2.0 Web application client with AI-powered agent access enabled. Register the callback URL shown here.",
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
    setupNote: "Requires an Asana app client ID and secret.",
    icon: { text: "A", color: "#f06a6a" },
  },
];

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
