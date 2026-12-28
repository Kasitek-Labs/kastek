import type { McpOAuthAppStatus } from "./oauthApps";

export type { McpOAuthAppStatus } from "./oauthApps";

export type ToolRiskLevel = "read" | "write" | "destructive" | "external" | "financial" | "admin";
export type ToolSourceKind = "builtin" | "mcp" | "http" | "custom";
export type ToolConnectionKind = "http" | "mcp" | "none";

export const TOOL_RISK_ORDER: Record<ToolRiskLevel, number> = {
  read: 0,
  write: 1,
  external: 1,
  financial: 2,
  destructive: 2,
  admin: 3,
};

export function normalizeToolRisk(value: unknown): ToolRiskLevel | null {
  return value === "read" ||
    value === "write" ||
    value === "destructive" ||
    value === "external" ||
    value === "financial" ||
    value === "admin"
    ? value
    : null;
}

export function toolRiskLabel(risk: ToolRiskLevel | null | undefined): string {
  switch (risk) {
    case "read":
      return "Read";
    case "write":
      return "Write";
    case "destructive":
      return "Destructive";
    case "external":
      return "External";
    case "financial":
      return "Financial";
    case "admin":
      return "Admin";
    default:
      return "Unknown";
  }
}

export function toolRiskTone(
  risk: ToolRiskLevel | null | undefined,
): "success" | "warning" | "danger" | "info" | "neutral" {
  switch (risk) {
    case "read":
      return "success";
    case "write":
    case "financial":
      return "warning";
    case "destructive":
    case "admin":
      return "danger";
    case "external":
      return "info";
    default:
      return "neutral";
  }
}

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
  accountIdentity?: string | null;
  risk?: ToolRiskLevel | null;
  catalogueReviewRequired?: boolean;
  catalogueReviewReason?: string | null;
}

export type HttpConnectionStatus = "available" | "unavailable" | "needs_auth" | "error" | "disabled";
export type HttpConnectionVerificationState =
  | "saved"
  | "unverified"
  | "verified"
  | "authentication_required"
  | "disabled";
export type HttpConnectionAuthType = "none" | "bearer" | "api_key" | "basic" | "custom_headers";

/** Safe HTTP connection summary. Credentials and secret values are never retained. */
export interface HttpConnectionRecord {
  id: string;
  name: string;
  baseUrl: string;
  healthPath: string | null;
  authType: HttpConnectionAuthType;
  hasAuth: boolean;
  status: HttpConnectionStatus;
  verificationState: HttpConnectionVerificationState;
  testProof: "none" | "reachability" | "authenticated";
  lastHealthAt: string | null;
  lastErrorCode: string | null;
  revision: number;
}

export interface WorkspaceAgentToolHolder {
  id: string;
  name: string;
  tools: readonly string[];
  builtinTools?: readonly string[];
}

export interface WorkspaceToolRecord {
  id: string;
  name: string;
  kind: string;
  config?: Record<string, unknown>;
  latest_version?: number | null;
  latestVersion?: number | null;
  schema?: Record<string, unknown>;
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
  prerequisites?: string[];
  risk?: ToolRiskLevel;
}

export interface BuiltinToolAvailability {
  available: boolean | null;
  selectableWhenUnchecked: boolean;
  statusLabel: string;
  reason: string | null;
}

export function builtinToolAvailability(option: BuiltinToolOption): BuiltinToolAvailability {
  const prerequisites = option.prerequisites?.filter(Boolean) ?? [];
  const reason =
    (option.setupNote && option.setupNote.trim()) ||
    prerequisites.join(" ") ||
    null;
  if (option.configured === false) {
    return {
      available: false,
      selectableWhenUnchecked: false,
      statusLabel: "Not configured",
      reason,
    };
  }
  if (option.configured === true) {
    return {
      available: true,
      selectableWhenUnchecked: true,
      statusLabel: "Available",
      reason: option.requiresSetup ? reason : null,
    };
  }
  return {
    available: null,
    selectableWhenUnchecked: true,
    statusLabel: "Availability unknown",
    reason: "Server does not report built-in tool availability.",
  };
}

export interface ToolCapabilities {
  detected: boolean;
  legacy: boolean;
  serverVersion: string | null;
  apiVersion: string | null;
  httpConnections: boolean;
  httpActionBuilder: boolean;
  httpImporters: string[];
  mcpCatalogueSearch: boolean;
  builtinMetadata: boolean;
}

export const LEGACY_TOOL_CAPABILITIES: ToolCapabilities = {
  detected: false,
  legacy: true,
  serverVersion: null,
  apiVersion: null,
  httpConnections: false,
  httpActionBuilder: false,
  httpImporters: [],
  mcpCatalogueSearch: false,
  builtinMetadata: false,
};

export function normalizeToolCapabilities(payload: unknown): ToolCapabilities {
  const root = asRecord(payload);
  const nested = asRecord(root.capabilities);
  const toolsSource =
    root.tools !== undefined ? root.tools : nested.tools !== undefined ? nested.tools : undefined;
  if (!toolsSource || typeof toolsSource !== "object" || Array.isArray(toolsSource)) {
    return {
      ...LEGACY_TOOL_CAPABILITIES,
      serverVersion: typeof root.serverVersion === "string" ? root.serverVersion : null,
      apiVersion: typeof root.apiVersion === "string" ? root.apiVersion : null,
    };
  }
  const tools = toolsSource as Record<string, unknown>;
  const importers = Array.isArray(tools.httpImporters)
    ? tools.httpImporters.filter(
        (entry): entry is string => entry === "openapi" || entry === "curl",
      )
    : [];
  return {
    detected: true,
    legacy: false,
    serverVersion: typeof root.serverVersion === "string" ? root.serverVersion : null,
    apiVersion: typeof root.apiVersion === "string" ? root.apiVersion : null,
    httpConnections: tools.httpConnections === true,
    httpActionBuilder: tools.httpActionBuilder === true,
    httpImporters: [...new Set(importers)],
    mcpCatalogueSearch: tools.mcpCatalogueSearch === true,
    builtinMetadata: tools.builtinMetadata === true,
  };
}

export function toolCapabilitiesUpgradeLabel(capabilities: ToolCapabilities): string | null {
  if (capabilities.legacy) return "Upgrade Agent Server to manage tool connections and actions.";
  if (!capabilities.httpConnections || !capabilities.httpActionBuilder) {
    return "Some HTTP tool management features require a newer Agent Server.";
  }
  return null;
}

export function createToolCatalogRequestGuard(): {
  activate: (scopeKey: string) => string;
  isCurrent: (token: string) => boolean;
  invalidate: () => void;
} {
  let active = "";
  let sequence = 0;
  return {
    activate(scopeKey: string) {
      sequence += 1;
      active = `${scopeKey}#${sequence}`;
      return active;
    },
    isCurrent(token: string) {
      return token.length > 0 && token === active;
    },
    invalidate() {
      sequence += 1;
      active = "";
    },
  };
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
  const accountIdentityRaw = raw.account_identity ?? raw.accountIdentity;
  const authConfig = asRecord(raw.auth_config ?? raw.authConfig);
  const risk = normalizeToolRisk(raw.risk ?? authConfig.risk);
  const catalogueReviewRequiredRaw =
    raw.catalogue_review_required ?? raw.catalogueReviewRequired;
  const catalogueReviewReasonRaw =
    raw.catalogue_review_reason ?? raw.catalogueReviewReason;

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
    accountIdentity:
      typeof accountIdentityRaw === "string" && accountIdentityRaw ? accountIdentityRaw : null,
    risk,
    ...(typeof catalogueReviewRequiredRaw === "boolean"
      ? { catalogueReviewRequired: catalogueReviewRequiredRaw }
      : {}),
    catalogueReviewReason:
      typeof catalogueReviewReasonRaw === "string" && catalogueReviewReasonRaw
        ? catalogueReviewReasonRaw
        : null,
  };
}

function normalizeHttpStatus(value: unknown): HttpConnectionStatus {
  return value === "available" ||
    value === "needs_auth" ||
    value === "error" ||
    value === "disabled"
    ? value
    : "unavailable";
}

function normalizeHttpVerificationState(
  value: unknown,
  status: HttpConnectionStatus,
): HttpConnectionVerificationState {
  if (
    value === "saved" ||
    value === "unverified" ||
    value === "verified" ||
    value === "authentication_required" ||
    value === "disabled"
  ) {
    return value;
  }
  if (status === "disabled") return "disabled";
  if (status === "needs_auth") return "authentication_required";
  return "saved";
}

/** Normalizes only non-secret HTTP connection metadata. */
export function normalizeHttpConnection(raw: Record<string, unknown>): HttpConnectionRecord {
  const status = normalizeHttpStatus(raw.status);
  const authTypeRaw = raw.authType ?? raw.auth_type;
  const authType: HttpConnectionAuthType =
    authTypeRaw === "bearer" ||
    authTypeRaw === "api_key" ||
    authTypeRaw === "basic" ||
    authTypeRaw === "custom_headers"
      ? authTypeRaw
      : "none";
  const revisionRaw = raw.revision;
  const revision = typeof revisionRaw === "number" && Number.isFinite(revisionRaw)
    ? revisionRaw
    : Number(revisionRaw) || 1;
  const testProofRaw = raw.testProof ?? raw.test_proof;
  const testProof =
    testProofRaw === "reachability" || testProofRaw === "authenticated"
      ? testProofRaw
      : "none";
  const baseUrlRaw = raw.baseUrl ?? raw.base_url;
  const healthPathRaw = raw.healthPath ?? raw.health_path;
  const lastHealthRaw = raw.lastHealthAt ?? raw.last_health_at;
  const lastErrorRaw = raw.lastErrorCode ?? raw.last_error_code;
  const verificationRaw = raw.verificationState ?? raw.verification_state;
  return {
    id: String(raw.id ?? ""),
    name: String(raw.name ?? "HTTP connection"),
    baseUrl: typeof baseUrlRaw === "string" ? baseUrlRaw : "",
    healthPath: typeof healthPathRaw === "string" && healthPathRaw ? healthPathRaw : null,
    authType,
    hasAuth: raw.hasAuth === true || raw.has_auth === true,
    status,
    verificationState: normalizeHttpVerificationState(verificationRaw, status),
    testProof,
    lastHealthAt:
      typeof lastHealthRaw === "string" && lastHealthRaw ? lastHealthRaw : null,
    lastErrorCode:
      typeof lastErrorRaw === "string" && lastErrorRaw ? lastErrorRaw : null,
    revision,
  };
}

export function normalizeHttpConnections(payload: unknown): HttpConnectionRecord[] {
  const raw = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as { connections?: unknown }).connections)
      ? (payload as { connections: unknown[] }).connections
      : [];
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object" && !Array.isArray(entry))
    .map(normalizeHttpConnection)
    .filter((entry) => Boolean(entry.id));
}

export function httpConnectionStatusLabel(connection: HttpConnectionRecord): string {
  if (connection.status === "disabled") return "Disabled";
  if (connection.status === "needs_auth" || connection.verificationState === "authentication_required") {
    return "Needs auth";
  }
  if (connection.status === "error") return "Error";
  if (connection.verificationState === "verified") return "Verified";
  if (connection.status === "available") return "Available";
  return "Unverified";
}

export function httpConnectionStatusTone(
  connection: HttpConnectionRecord,
): "success" | "warning" | "danger" | "neutral" {
  if (connection.status === "disabled") return "neutral";
  if (connection.status === "error") return "danger";
  if (connection.status === "needs_auth" || connection.status === "unavailable") return "warning";
  if (connection.verificationState === "verified" || connection.status === "available") return "success";
  return "neutral";
}

export function httpConnectionHost(connection: Pick<HttpConnectionRecord, "baseUrl">): string {
  return connection.baseUrl ? hostForUrl(connection.baseUrl) : "";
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

export interface ToolActionChoice {
  toolId: string;
  toolName: string;
  name: string;
  description: string;
  kind: string;
  sourceKind: ToolSourceKind;
  sourceLabel: string;
  risk: ToolRiskLevel;
  riskSource: "tool" | "connection" | "inferred";
  requiresApproval: boolean;
  requiredGrants: string[];
  version: number | null;
  method: string | null;
  path: string | null;
  target: string | null;
  connectionId: string | null;
  connectionKind: ToolConnectionKind;
  connectionName: string;
  connectionMissing: boolean;
  available: boolean;
  unavailableReason: string | null;
  selectedAgents: string[];
  catalogueId: string | null;
  iconData: string | null;
  toolCount: number;
  host: string;
  status: string;
}

export interface ToolConnectionGroup {
  key: string;
  kind: ToolConnectionKind | "custom";
  connectionId: string | null;
  name: string;
  accountLabel: string | null;
  host: string;
  status: string;
  statusLabel: string;
  statusTone: "success" | "warning" | "danger" | "neutral";
  missing: boolean;
  pending: boolean;
  risk: ToolRiskLevel | null;
  tools: ToolActionChoice[];
}

export interface ReadyMcpToolChoice {
  toolId: string;
  connectionId: string;
  name: string;
  catalogueId: string | null;
  iconData: string | null;
  status: McpConnectionStatus | "unavailable";
  toolCount: number;
  host: string;
  toolName: string;
  risk?: ToolRiskLevel;
  requiresApproval?: boolean;
  version?: number | null;
  sourceLabel?: string;
  selectedAgents?: string[];
  available?: boolean;
  unavailableReason?: string | null;
}

export interface OtherToolChoice {
  toolId: string;
  name: string;
  kind: string;
  description: string;
  risk?: ToolRiskLevel;
  requiresApproval?: boolean;
  requiredGrants?: string[];
  version?: number | null;
  sourceLabel?: string;
  connectionId?: string | null;
  connectionName?: string;
  connectionMissing?: boolean;
  available?: boolean;
  unavailableReason?: string | null;
  selectedAgents?: string[];
  host?: string;
  method?: string | null;
  path?: string | null;
  target?: string | null;
}

export interface WorkspaceToolChoices {
  mcpReady: ReadyMcpToolChoice[];
  mcpPending: McpConnectionRecord[];
  otherTools: OtherToolChoice[];
  unknownAttachedIds: string[];
  actions: ToolActionChoice[];
  connectionGroups: ToolConnectionGroup[];
}

export interface WorkspaceToolChoiceOptions {
  httpConnections?: readonly HttpConnectionRecord[];
  agents?: readonly WorkspaceAgentToolHolder[];
  selectedAgentsByTool?: Readonly<Record<string, readonly string[]>>;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0).map((entry) => entry.trim()))];
}

function toolVersionOf(tool: WorkspaceToolRecord): number | null {
  const raw: unknown = tool.latest_version ?? tool.latestVersion;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
  if (typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))) return Math.floor(Number(raw));
  return null;
}

function normalizeMethod(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const upper = value.trim().toUpperCase();
  return ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"].includes(upper) ? upper : null;
}

function inferHttpRisk(method: string | null, host: string): ToolRiskLevel {
  if (/(stripe|paypal|checkout|billing|payment)/.test(host.toLowerCase())) return "financial";
  if (/(admin|iam|identity|auth0|okta|vault|secrets)/.test(host.toLowerCase())) return "admin";
  if (method === "GET" || method === "HEAD") return "read";
  if (method === "DELETE") return "destructive";
  return "write";
}

function inferMcpRisk(config: Record<string, unknown>): ToolRiskLevel {
  const annotations = asRecord(config.annotations);
  if (annotations.destructiveHint === true) return "destructive";
  if (annotations.readOnlyHint === true) return "read";
  if (annotations.openWorldHint === true) return "external";
  return "write";
}

function httpSourceLabel(config: Record<string, unknown>): string {
  const source = asRecord(asRecord(config.httpAction).source);
  const kind = source.kind;
  if (kind === "openapi") return "OpenAPI";
  if (kind === "curl") return "cURL";
  if (kind === "manual") return "Manual";
  return "HTTP";
}

function pathFromConfig(config: Record<string, unknown>, method: string | null): string | null {
  const action = asRecord(config.httpAction);
  const template = nonEmptyString(action.pathTemplate);
  if (template) return template;
  const url = nonEmptyString(config.url);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return method ? url : null;
  }
}

function selectedAgentsFor(
  toolId: string,
  options: WorkspaceToolChoiceOptions,
): string[] {
  const direct = options.selectedAgentsByTool?.[toolId];
  if (direct) return [...new Set(direct.filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const fromAgents = (options.agents ?? [])
    .filter((agent) => agent.tools.includes(toolId) || (agent.builtinTools ?? []).includes(toolId))
    .map((agent) => agent.name || agent.id)
    .filter(Boolean);
  return [...new Set(fromAgents)].sort((a, b) => a.localeCompare(b));
}

export function listWorkspaceToolActions(
  tools: readonly WorkspaceToolRecord[],
  mcpConnections: readonly McpConnectionRecord[],
  httpConnections: readonly HttpConnectionRecord[] = [],
  options: WorkspaceToolChoiceOptions = {},
): ToolActionChoice[] {
  const mcpById = new Map<string, McpConnectionRecord>();
  for (const connection of mcpConnections) {
    if (connection.id) mcpById.set(connection.id, connection);
  }
  const httpById = new Map<string, HttpConnectionRecord>();
  for (const connection of httpConnections) {
    if (connection.id) httpById.set(connection.id, connection);
  }
  const actions: ToolActionChoice[] = [];
  for (const tool of tools) {
    if (!tool.id) continue;
    const config = asRecord(tool.config);
    const kind = tool.kind || "custom";
    const mcp = asRecord(config.mcp);
    const action = asRecord(config.httpAction);
    const isMcp = kind === "mcp";
    const isHttp = kind === "http";

    const mcpConnectionId = nonEmptyString(mcp.connectionId) ?? nonEmptyString(config.connectionId);
    let connectionId: string | null = null;
    let connectionKind: ToolConnectionKind = "none";
    let connectionName = isMcp ? "Unlinked MCP" : isHttp ? "Direct HTTP" : "Custom tools";
    let connectionMissing = false;
    let connectionStatus = "available";
    let connectionRisk: ToolRiskLevel | null = null;
    let host = "";
    let catalogueId: string | null = null;
    let iconData: string | null = null;
    let toolCount = 0;
    let available = true;
    let unavailableReason: string | null = null;

    if (isMcp) {
      connectionKind = "mcp";
      connectionId = mcpConnectionId;
      const connection = connectionId ? mcpById.get(connectionId) : undefined;
      if (connection) {
        connectionName = connection.name;
        connectionStatus = connection.status;
        connectionRisk = connection.risk ?? null;
        host = connection.serverUrl ? hostForUrl(connection.serverUrl) : "";
        catalogueId = connection.catalogueId;
        iconData = connection.iconData;
        toolCount = connection.toolCount;
        if (connection.status !== "connected") {
          available = false;
          unavailableReason = `Connection ${mcpStatusLabel(connection.status).toLowerCase()}`;
        }
      } else {
        connectionMissing = Boolean(connectionId);
        connectionStatus = "unavailable";
        connectionName = connectionId
          ? `Connection unavailable (${connectionId})`
          : "Unlinked MCP";
        available = false;
        unavailableReason = connectionId ? "Connection not found" : "No connection selected";
      }
    } else if (isHttp) {
      connectionKind = "http";
      connectionId = nonEmptyString(config.connectionId);
      const connection = connectionId ? httpById.get(connectionId) : undefined;
      const rawUrl = nonEmptyString(config.url);
      if (connection) {
        connectionName = connection.name;
        connectionStatus = connection.status;
        host = connection.baseUrl ? hostForUrl(connection.baseUrl) : "";
        if (!host && rawUrl) host = hostForUrl(rawUrl);
        if (
          connection.status === "disabled" ||
          connection.status === "needs_auth" ||
          connection.status === "error"
        ) {
          available = false;
          unavailableReason = `Connection ${httpConnectionStatusLabel(connection).toLowerCase()}`;
        }
      } else if (connectionId) {
        connectionMissing = true;
        connectionStatus = "unavailable";
        connectionName = `Connection unavailable (${connectionId})`;
        available = false;
        unavailableReason = "Connection not found";
      } else {
        connectionName = "Direct HTTP";
        connectionStatus = "unmanaged";
        if (rawUrl) host = hostForUrl(rawUrl);
      }
    }

    const method = normalizeMethod(action.method ?? config.method);
    const version = toolVersionOf(tool);
    const explicitRisk = normalizeToolRisk(config.risk);
    const risk = explicitRisk ??
      (isMcp ? connectionRisk ?? inferMcpRisk(config) : isHttp ? inferHttpRisk(method, host) : "write");
    const riskSource: ToolActionChoice["riskSource"] = explicitRisk
      ? "tool"
      : isMcp && connectionRisk
        ? "connection"
        : "inferred";
    const mcpApproval = mcp.requiresApproval;
    const explicitApproval =
      typeof config.requiresApproval === "boolean"
        ? config.requiresApproval
        : typeof mcpApproval === "boolean"
          ? mcpApproval
          : undefined;
    const retryMode = asRecord(config.retry).mode;
    const requiresApproval =
      explicitApproval === true ||
      (isHttp &&
        (risk === "destructive" || (risk === "write" && retryMode === "manual")));
    const requiredGrants = [
      ...stringList(config.requiredGrants),
      ...stringList(mcp.requiredGrants),
    ];
    const sourceKind: ToolSourceKind = isMcp ? "mcp" : isHttp ? "http" : "custom";
    const sourceLabel = isMcp
      ? "MCP"
      : isHttp
        ? httpSourceLabel(config)
        : kind === "echo"
          ? "Echo"
          : "Custom";
    const displayName = isMcp
      ? connectionName
      : nonEmptyString(config.displayName) ?? tool.name;
    const target =
      nonEmptyString(config.target) ??
      (isHttp && action ? `${method ?? "HTTP"} ${pathFromConfig(config, method) ?? ""}`.trim() : null);

    actions.push({
      toolId: tool.id,
      toolName: tool.name,
      name: displayName,
      description:
        nonEmptyString(config.description) ??
        (isMcp ? mcpById.get(connectionId ?? "")?.description ?? "" : ""),
      kind,
      sourceKind,
      sourceLabel,
      risk,
      riskSource,
      requiresApproval,
      requiredGrants: [...new Set(requiredGrants)].sort((a, b) => a.localeCompare(b)),
      version,
      method: isHttp ? method : null,
      path: isHttp ? pathFromConfig(config, method) : null,
      target,
      connectionId,
      connectionKind,
      connectionName,
      connectionMissing,
      available,
      unavailableReason,
      selectedAgents: selectedAgentsFor(tool.id, options),
      catalogueId,
      iconData,
      toolCount,
      host,
      status: connectionStatus,
    });

  }
  return actions;
}

export function buildWorkspaceToolChoices(
  tools: readonly WorkspaceToolRecord[],
  mcpConnections: readonly McpConnectionRecord[],
  attachedToolIds: readonly string[] = [],
  options: WorkspaceToolChoiceOptions = {},
): WorkspaceToolChoices {
  const httpConnections = options.httpConnections ?? [];
  const mcpById = new Map<string, McpConnectionRecord>();
  for (const connection of mcpConnections) {
    if (connection.id) mcpById.set(connection.id, connection);
  }
  const httpById = new Map<string, HttpConnectionRecord>();
  for (const connection of httpConnections) {
    if (connection.id) httpById.set(connection.id, connection);
  }

  const actions = listWorkspaceToolActions(tools, mcpConnections, httpConnections, options);
  const materializedMcpConnectionIds = new Set<string>();
  const knownToolIds = new Set<string>();

  const mcpReady: ReadyMcpToolChoice[] = [];
  const otherTools: OtherToolChoice[] = [];
  for (const action of actions) {
    knownToolIds.add(action.toolId);
    if (action.kind === "mcp") {
      if (action.connectionId) materializedMcpConnectionIds.add(action.connectionId);
      const connection = action.connectionId ? mcpById.get(action.connectionId) : undefined;
      mcpReady.push({
        toolId: action.toolId,
        connectionId: action.connectionId ?? "",
        name: action.name,
        catalogueId: action.catalogueId,
        iconData: action.iconData,
        status: connection?.status ?? "unavailable",
        toolCount: action.toolCount,
        host: action.host,
        toolName: action.toolName,
        risk: action.risk,
        requiresApproval: action.requiresApproval,
        version: action.version,
        sourceLabel: action.sourceLabel,
        selectedAgents: action.selectedAgents,
        available: action.available,
        unavailableReason: action.unavailableReason,
      });
    } else {
      otherTools.push({
        toolId: action.toolId,
        name: action.name,
        kind: action.kind,
        description: action.description,
        risk: action.risk,
        requiresApproval: action.requiresApproval,
        requiredGrants: action.requiredGrants,
        version: action.version,
        sourceLabel: action.sourceLabel,
        connectionId: action.connectionId,
        connectionName: action.connectionName,
        connectionMissing: action.connectionMissing,
        available: action.available,
        unavailableReason: action.unavailableReason,
        selectedAgents: action.selectedAgents,
        host: action.host,
        method: action.method,
        path: action.path,
        target: action.target,
      });
    }
  }

  mcpReady.sort((a, b) => a.name.localeCompare(b.name));
  otherTools.sort((a, b) => a.name.localeCompare(b.name));

  const mcpPending = mcpConnections
    .filter((connection) => connection.id && !materializedMcpConnectionIds.has(connection.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  const groupsByKey = new Map<string, ToolConnectionGroup>();
  const ensureGroup = (
    key: string,
    init: () => ToolConnectionGroup,
  ): ToolConnectionGroup => {
    const existing = groupsByKey.get(key);
    if (existing) return existing;
    const created = init();
    groupsByKey.set(key, created);
    return created;
  };

  for (const action of actions) {
    if (action.kind === "mcp") {
      const connection = action.connectionId ? mcpById.get(action.connectionId) : undefined;
      const key = action.connectionId ? `mcp:${action.connectionId}` : "mcp:unlinked";
      const group = ensureGroup(key, () => ({
        key,
        kind: "mcp",
        connectionId: action.connectionId,
        name: connection?.name ?? action.connectionName,
        accountLabel: connection?.accountLabel ?? connection?.accountEmail ?? null,
        host: action.host,
        status: connection?.status ?? "unavailable",
        statusLabel: connection
          ? mcpStatusLabel(connection.status)
          : "Unavailable",
        statusTone: connection ? mcpStatusTone(connection.status) : "warning",
        missing: action.connectionMissing || !connection,
        pending: false,
        risk: connection?.risk ?? null,
        tools: [],
      }));
      group.tools.push(action);
      continue;
    }
    if (action.kind === "http") {
      const connection = action.connectionId ? httpById.get(action.connectionId) : undefined;
      const key = action.connectionId ? `http:${action.connectionId}` : "http:direct";
      const group = ensureGroup(key, () => ({
        key,
        kind: "http",
        connectionId: action.connectionId,
        name: connection?.name ?? action.connectionName,
        accountLabel: null,
        host: action.host,
        status: connection?.status ?? action.status,
        statusLabel: connection
          ? httpConnectionStatusLabel(connection)
          : action.connectionMissing
            ? "Unavailable"
            : "Unmanaged",
        statusTone: connection
          ? httpConnectionStatusTone(connection)
          : action.connectionMissing
            ? "danger"
            : "neutral",
        missing: action.connectionMissing,
        pending: false,
        risk: null,
        tools: [],
      }));
      group.tools.push(action);
      continue;
    }
    const key = "custom";
    const group = ensureGroup(key, () => ({
      key,
      kind: "custom",
      connectionId: null,
      name: "Custom tools",
      accountLabel: null,
      host: "",
      status: "available",
      statusLabel: "Available",
      statusTone: "neutral",
      missing: false,
      pending: false,
      risk: null,
      tools: [],
    }));
    group.tools.push(action);
  }

  for (const connection of mcpPending) {
    const key = `mcp:${connection.id}`;
    if (groupsByKey.has(key)) continue;
    groupsByKey.set(key, {
      key,
      kind: "mcp",
      connectionId: connection.id,
      name: connection.name,
      accountLabel: connection.accountLabel ?? connection.accountEmail ?? null,
      host: connection.serverUrl ? hostForUrl(connection.serverUrl) : "",
      status: connection.status,
      statusLabel:
        connection.status === "needs_auth"
          ? mcpStatusLabel(connection.status)
          : "Discover tools",
      statusTone: mcpStatusTone(connection.status),
      missing: false,
      pending: true,
      risk: connection.risk ?? null,
      tools: [],
    });
  }

  const connectionGroups = [...groupsByKey.values()].sort((a, b) => {
    const rank = (group: ToolConnectionGroup) =>
      group.pending ? 3 : group.missing ? 2 : group.kind === "custom" ? 1 : 0;
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    return a.name.localeCompare(b.name);
  });

  const unknownAttachedIds = attachedToolIds.filter((id) => id && !knownToolIds.has(id));

  return {
    mcpReady,
    mcpPending,
    otherTools,
    unknownAttachedIds,
    actions,
    connectionGroups,
  };
}

export function actionForTool(
  choices: WorkspaceToolChoices,
  toolId: string,
): ToolActionChoice | undefined {
  return choices.actions.find((action) => action.toolId === toolId);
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
    const risk = normalizeToolRisk(record.risk);
    const prerequisites = Array.isArray(record.prerequisites)
      ? record.prerequisites.filter(
          (entry): entry is string => typeof entry === "string" && entry.trim().length > 0,
        )
      : [];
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
      ...(prerequisites.length > 0 ? { prerequisites } : {}),
      ...(risk ? { risk } : {}),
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

export interface AgentToolSelection {
  toolIds: string[];
  builtinTools: string[];
}

export function extractAgentToolSelection(config: unknown): AgentToolSelection {
  const record = asRecord(config);
  const toolsRaw = Array.isArray(record.toolIds)
    ? record.toolIds
    : Array.isArray(record.tools)
      ? record.tools
      : [];
  const toolIds = [
    ...new Set(
      toolsRaw
        .map((entry) => {
          if (typeof entry === "string") return entry.trim();
          if (entry && typeof entry === "object") {
            const object = asRecord(entry);
            return nonEmptyString(object.id) ?? nonEmptyString(object.name) ?? "";
          }
          return "";
        })
        .filter(Boolean),
    ),
  ];
  const builtinTools = [
    ...new Set(
      (Array.isArray(record.builtinTools) ? record.builtinTools : [])
        .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
        .map((entry) => entry.trim()),
    ),
  ];
  return { toolIds, builtinTools };
}

export function applyToolSelectionToConfig(
  config: unknown,
  selection: AgentToolSelection,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...asRecord(config) };
  if (selection.toolIds.length > 0) next.toolIds = [...selection.toolIds];
  else delete next.toolIds;
  if (selection.builtinTools.length > 0) next.builtinTools = [...selection.builtinTools];
  else delete next.builtinTools;
  return next;
}

export function nextAgentToolIds(
  existing: readonly string[],
  toolId: string,
  enabled: boolean,
): string[] {
  const current = existing.filter((entry) => entry && entry !== toolId);
  if (enabled) current.push(toolId);
  return [...new Set(current)];
}

export function mergeToolIntoAgentConfig(
  config: unknown,
  toolId: string,
  enabled: boolean,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...asRecord(config) };
  const field = BUILTIN_TOOLS.some(entry => entry.id === toolId) ? "builtinTools" : "toolIds";
  const values = next[field];
  const existing = Array.isArray(values)
    ? values.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  const nextIds = nextAgentToolIds(existing, toolId, enabled);
  if (nextIds.length > 0) next[field] = nextIds;
  else delete next[field];
  return next;
}

export function agentUsesTool(
  agent: { tools: readonly string[]; builtinTools?: readonly string[] },
  toolId: string,
): boolean {
  return agent.tools.includes(toolId) || (agent.builtinTools ?? []).includes(toolId);
}

export function selectedAgentsForTool(
  agents: readonly WorkspaceAgentToolHolder[],
  toolId: string,
): WorkspaceAgentToolHolder[] {
  return agents.filter((agent) => agentUsesTool(agent, toolId));
}

export interface AgentBoundToolSummary {
  id: string;
  name: string;
  kind: "tool" | "builtin";
  sourceKind: ToolSourceKind;
  sourceLabel: string;
  risk: ToolRiskLevel | null;
  requiresApproval: boolean;
  requiredGrants: string[];
  version: number | null;
  connectionId: string | null;
  connectionKind: ToolConnectionKind;
  connectionName: string;
  connectionMissing: boolean;
  available: boolean;
  unavailableReason: string | null;
  known: boolean;
}

export interface AgentPermissionAccount {
  key: string;
  kind: ToolConnectionKind | "custom";
  connectionId: string | null;
  name: string;
  toolIds: string[];
}

export interface AgentPermissionSummary {
  selection: AgentToolSelection;
  tools: AgentBoundToolSummary[];
  builtins: AgentBoundToolSummary[];
  grants: string[];
  approvalRequiredToolIds: string[];
  accounts: AgentPermissionAccount[];
}

export interface AgentPermissionDiff {
  before: AgentPermissionSummary;
  after: AgentPermissionSummary;
  addedTools: AgentBoundToolSummary[];
  removedTools: AgentBoundToolSummary[];
  changedTools: Array<{
    toolId: string;
    name: string;
    before: AgentBoundToolSummary;
    after: AgentBoundToolSummary;
    changes: string[];
  }>;
  addedBuiltins: AgentBoundToolSummary[];
  removedBuiltins: AgentBoundToolSummary[];
  addedGrants: string[];
  removedGrants: string[];
  approvalAdded: string[];
  approvalRemoved: string[];
  addedAccounts: AgentPermissionAccount[];
  removedAccounts: AgentPermissionAccount[];
  hasChanges: boolean;
  expandsPermissions: boolean;
}

export interface AgentPermissionContext {
  tools: readonly WorkspaceToolRecord[];
  mcpConnections: readonly McpConnectionRecord[];
  httpConnections?: readonly HttpConnectionRecord[];
  builtinTools?: readonly BuiltinToolOption[];
}

export interface AgentVersionBindingRef {
  version: number | null;
  toolVersionId: string | null;
}

export interface AgentLiveVersionSnapshot {
  config: Record<string, unknown>;
  createdAt: string | null;
  bindings: Record<string, AgentVersionBindingRef>;
}

export interface ToolVersionHistoryEntry {
  id: string | null;
  version: number;
  config: Record<string, unknown>;
  schema: Record<string, unknown> | null;
  createdAt: string | null;
  published: boolean;
}

export interface AgentPublishBaseline {
  config: Record<string, unknown>;
  pinnedTools: Record<string, WorkspaceToolRecord>;
  pinnedVersions: Record<string, number>;
}

export type AgentPublishBaselineResult =
  | { status: "ready"; baseline: AgentPublishBaseline }
  | { status: "unavailable"; error: string };

function parseVersionNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return Math.floor(value);
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) {
    const parsed = Number(value);
    return parsed >= 0 ? Math.floor(parsed) : null;
  }
  return null;
}

function parseAgentBindingRef(raw: unknown): AgentVersionBindingRef | null {
  const record = asRecord(raw);
  const version = parseVersionNumber(
    record.version ??
      record.toolVersion ??
      record.tool_version ??
      record.boundVersion ??
      record.bound_version,
  );
  const toolVersionId = nonEmptyString(
    record.toolVersionId ?? record.tool_version_id ?? record.versionId ?? record.version_id,
  );
  if (version === null && !toolVersionId) return null;
  return { version, toolVersionId };
}

function extractAgentVersionBindings(
  versionEntry: Record<string, unknown>,
): Record<string, AgentVersionBindingRef> {
  const sources = [
    versionEntry.bindings,
    versionEntry.toolBindings,
    versionEntry.tool_bindings,
    versionEntry.toolVersions,
    versionEntry.tool_versions,
    versionEntry.boundTools,
    versionEntry.bound_tools,
  ];
  const bindings: Record<string, AgentVersionBindingRef> = {};
  for (const source of sources) {
    if (Array.isArray(source)) {
      for (const entry of source) {
        const record = asRecord(entry);
        const toolId = nonEmptyString(record.toolId ?? record.tool_id ?? record.id ?? record.tool);
        if (!toolId) continue;
        const parsed = parseAgentBindingRef(record);
        if (parsed) bindings[toolId] = parsed;
      }
      continue;
    }
    if (source && typeof source === "object") {
      for (const [rawToolId, rawBinding] of Object.entries(source as Record<string, unknown>)) {
        const toolId = rawToolId.trim();
        if (!toolId) continue;
        if (typeof rawBinding === "number" || typeof rawBinding === "string") {
          const version = parseVersionNumber(rawBinding);
          if (version !== null) bindings[toolId] = { version, toolVersionId: null };
          else if (typeof rawBinding === "string" && rawBinding.trim()) {
            bindings[toolId] = { version: null, toolVersionId: rawBinding.trim() };
          }
        } else {
          const parsed = parseAgentBindingRef(rawBinding);
          if (parsed) bindings[toolId] = parsed;
        }
      }
    }
  }
  return bindings;
}

/** Read the published agent version's config and any explicit pinned tool bindings returned by the API. */
export function extractAgentLiveVersionSnapshot(
  payload: unknown,
  liveVersion: number,
): AgentLiveVersionSnapshot | null {
  const root = asRecord(payload);
  const versions = Array.isArray(root.versions) ? root.versions : [];
  const matching = versions
    .map((entry) => asRecord(entry))
    .find((entry) => parseVersionNumber(entry.version) === liveVersion);
  if (!matching) return null;
  const rawConfig = matching.config;
  if (!rawConfig || typeof rawConfig !== "object" || Array.isArray(rawConfig)) return null;
  return {
    config: rawConfig as Record<string, unknown>,
    createdAt: nonEmptyString(matching.created_at ?? matching.createdAt),
    bindings: extractAgentVersionBindings(matching),
  };
}

/** Read the immutable tool version history returned by `GET /v1/tools/:id`. */
export function extractToolVersionHistory(payload: unknown): ToolVersionHistoryEntry[] {
  const root = asRecord(payload);
  const versions = Array.isArray(root.versions) ? root.versions : [];
  const entries: ToolVersionHistoryEntry[] = [];
  for (const entry of versions) {
    const record = asRecord(entry);
    const version = parseVersionNumber(record.version);
    if (version === null) continue;
    const rawConfig = record.config;
    if (!rawConfig || typeof rawConfig !== "object" || Array.isArray(rawConfig)) continue;
    const rawSchema = record.schema;
    entries.push({
      id: nonEmptyString(record.id),
      version,
      config: rawConfig as Record<string, unknown>,
      schema:
        rawSchema && typeof rawSchema === "object" && !Array.isArray(rawSchema)
          ? (rawSchema as Record<string, unknown>)
          : null,
      createdAt: nonEmptyString(record.created_at ?? record.createdAt),
      published: record.published !== false,
    });
  }
  return entries;
}

/**
 * Resolve the tool version pinned by a published agent version. Explicit
 * bindings win; otherwise the newest published tool version created no later
 * than the agent version is the binding created at publish time. Missing
 * timestamps or history return null instead of falling back to workspace latest.
 */
export function resolvePinnedToolVersion(
  history: readonly ToolVersionHistoryEntry[],
  liveVersionCreatedAt: string | null,
  binding?: AgentVersionBindingRef | null,
): ToolVersionHistoryEntry | null {
  if (binding) {
    if (binding.version !== null) {
      const byVersion = history.find((entry) => entry.version === binding.version);
      if (byVersion) return byVersion;
    }
    if (binding.toolVersionId) {
      const byId = history.find((entry) => entry.id === binding.toolVersionId);
      if (byId) return byId;
    }
    return null;
  }
  if (!liveVersionCreatedAt) return null;
  const cutoff = Date.parse(liveVersionCreatedAt);
  if (!Number.isFinite(cutoff)) return null;
  let selected: ToolVersionHistoryEntry | null = null;
  for (const entry of history) {
    if (!entry.published) continue;
    if (!entry.createdAt) return null;
    const created = Date.parse(entry.createdAt);
    if (!Number.isFinite(created)) return null;
    if (created <= cutoff && (!selected || entry.version > selected.version)) {
      selected = entry;
    }
  }
  return selected;
}

function inlineConfigToolNames(config: Record<string, unknown>): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(config.tools)) return names;
  for (const entry of config.tools) {
    if (!entry || typeof entry !== "object") continue;
    const tool = asRecord(entry);
    const name = nonEmptyString(tool.name) ?? nonEmptyString(tool.id);
    if (name) names.add(name);
  }
  return names;
}

function copyPlainRecord(value: Record<string, unknown>): Record<string, unknown> {
  return { ...value };
}

/**
 * Read the live baseline from the Agent Server's read-only endpoints:
 * `GET /v1/agents/:id` supplies the published version config and timestamp,
 * and `GET /v1/tools/:id` supplies each tool's version history so the pinned
 * tool version/config is resolved without using workspace latest for live.
 */
export async function loadAgentPublishBaseline(options: {
  agentId: string;
  liveVersion: number;
  getJson: (path: string, signal?: AbortSignal) => Promise<unknown>;
  signal?: AbortSignal;
}): Promise<AgentPublishBaselineResult> {
  const { agentId, liveVersion, getJson, signal } = options;
  let payload: unknown;
  try {
    payload = await getJson(`/v1/agents/${encodeURIComponent(agentId)}`, signal);
  } catch (error) {
    return {
      status: "unavailable",
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const snapshot = extractAgentLiveVersionSnapshot(payload, liveVersion);
  if (!snapshot) {
    return { status: "unavailable", error: "The live version configuration was not returned." };
  }
  const selection = extractAgentToolSelection(snapshot.config);
  const inlineNames = inlineConfigToolNames(snapshot.config);
  const pinnedTools: Record<string, WorkspaceToolRecord> = {};
  const pinnedVersions: Record<string, number> = {};
  for (const toolId of selection.toolIds) {
    if (inlineNames.has(toolId)) continue;
    let detail: unknown;
    try {
      detail = await getJson(`/v1/tools/${encodeURIComponent(toolId)}`, signal);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      return {
        status: "unavailable",
        error: `Pinned live tool ${toolId} could not be loaded: ${reason}`,
      };
    }
    const history = extractToolVersionHistory(detail);
    const pinned = resolvePinnedToolVersion(
      history,
      snapshot.createdAt,
      snapshot.bindings[toolId] ?? null,
    );
    if (!pinned) {
      return {
        status: "unavailable",
        error: `Pinned live version for tool ${toolId} is unavailable.`,
      };
    }
    const root = asRecord(detail);
    const detailTool = asRecord(root.tool);
    const id = nonEmptyString(detailTool.id) ?? toolId;
    const name = nonEmptyString(detailTool.name) ?? toolId;
    const kind = nonEmptyString(detailTool.kind) ?? "custom";
    pinnedTools[toolId] = {
      id,
      name,
      kind,
      config: copyPlainRecord(pinned.config),
      ...(pinned.schema ? { schema: copyPlainRecord(pinned.schema) } : {}),
      latest_version: pinned.version,
      latestVersion: pinned.version,
    };
    pinnedVersions[toolId] = pinned.version;
  }
  return {
    status: "ready",
    baseline: {
      config: copyPlainRecord(snapshot.config),
      pinnedTools,
      pinnedVersions,
    },
  };
}

/** Build the live permission context with pinned tool versions while leaving the catalog untouched. */
export function applyPinnedToolRecordsToContext(
  context: AgentPermissionContext,
  pinnedTools: Readonly<Record<string, WorkspaceToolRecord>>,
): AgentPermissionContext {
  const pinnedList = Object.values(pinnedTools);
  const applied = new Set<WorkspaceToolRecord>();
  const tools = context.tools.map((tool) => {
    const pinned =
      pinnedList.find((entry) => entry.id === tool.id) ??
      pinnedList.find((entry) => entry.name === tool.name);
    if (!pinned) {
      return {
        ...tool,
        ...(tool.config ? { config: copyPlainRecord(tool.config) } : {}),
        ...(tool.schema ? { schema: copyPlainRecord(tool.schema) } : {}),
      };
    }
    applied.add(pinned);
    return {
      ...tool,
      ...pinned,
      config: copyPlainRecord(pinned.config),
      ...(pinned.schema
        ? { schema: copyPlainRecord(pinned.schema) }
        : tool.schema
          ? { schema: copyPlainRecord(tool.schema) }
          : {}),
    };
  });
  for (const pinned of pinnedList) {
    if (applied.has(pinned)) continue;
    const exists = tools.some((tool) => tool.id === pinned.id || tool.name === pinned.name);
    if (exists) continue;
    tools.push({
      id: pinned.id,
      name: pinned.name,
      kind: pinned.kind,
      config: copyPlainRecord(pinned.config),
      ...(pinned.schema ? { schema: copyPlainRecord(pinned.schema) } : {}),
      latest_version: pinned.latest_version ?? pinned.latestVersion ?? null,
      latestVersion: pinned.latestVersion ?? pinned.latest_version ?? null,
    });
  }
  return {
    ...context,
    tools,
    mcpConnections: [...context.mcpConnections],
    ...(context.httpConnections ? { httpConnections: [...context.httpConnections] } : {}),
    ...(context.builtinTools ? { builtinTools: [...context.builtinTools] } : {}),
  };
}

function accountKeyForTool(tool: AgentBoundToolSummary): string {
  if (tool.connectionKind === "mcp") return `mcp:${tool.connectionId ?? "unlinked"}`;
  if (tool.connectionKind === "http") return `http:${tool.connectionId ?? "direct"}`;
  return "custom";
}

function accountsForTools(tools: readonly AgentBoundToolSummary[]): AgentPermissionAccount[] {
  const byKey = new Map<string, AgentPermissionAccount>();
  for (const tool of tools) {
    const key = accountKeyForTool(tool);
    const existing = byKey.get(key);
    if (existing) {
      existing.toolIds.push(tool.id);
      continue;
    }
    byKey.set(key, {
      key,
      kind: tool.connectionKind === "none" ? "custom" : tool.connectionKind,
      connectionId: tool.connectionId,
      name: tool.connectionName || "Custom tools",
      toolIds: [tool.id],
    });
  }
  return [...byKey.values()]
    .map((account) => ({ ...account, toolIds: [...new Set(account.toolIds)].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}

export function summarizeAgentPermissions(
  config: unknown,
  context: AgentPermissionContext,
): AgentPermissionSummary {
  const record = asRecord(config);
  const selection = extractAgentToolSelection(record);
  const actions = listWorkspaceToolActions(
    context.tools,
    context.mcpConnections,
    context.httpConnections ?? [],
  );
  const actionById = new Map<string, ToolActionChoice>();
  const actionByName = new Map<string, ToolActionChoice>();
  for (const action of actions) {
    actionById.set(action.toolId, action);
    actionByName.set(action.toolName, action);
  }
  const inlineByName = new Map<string, Record<string, unknown>>();
  if (Array.isArray(record.tools)) {
    for (const entry of record.tools) {
      if (!entry || typeof entry !== "object") continue;
      const inline = asRecord(entry);
      const name = nonEmptyString(inline.name) ?? nonEmptyString(inline.id);
      if (name) inlineByName.set(name, inline);
    }
  }

  const tools: AgentBoundToolSummary[] = selection.toolIds.map((toolId) => {
    const action = actionById.get(toolId) ?? actionByName.get(toolId);
    if (action) {
      return {
        id: toolId,
        name: action.name,
        kind: "tool",
        sourceKind: action.sourceKind,
        sourceLabel: action.sourceLabel,
        risk: action.risk,
        requiresApproval: action.requiresApproval,
        requiredGrants: action.requiredGrants,
        version: action.version,
        connectionId: action.connectionId,
        connectionKind: action.connectionKind,
        connectionName: action.connectionName,
        connectionMissing: action.connectionMissing,
        available: action.available,
        unavailableReason: action.unavailableReason,
        known: true,
      };
    }
    const inline = inlineByName.get(toolId);
    if (inline) {
      const inlineRisk = normalizeToolRisk(inline.risk);
      const kind = nonEmptyString(inline.kind) ?? "custom";
      return {
        id: toolId,
        name: nonEmptyString(inline.displayName) ?? nonEmptyString(inline.name) ?? toolId,
        kind: "tool",
        sourceKind: kind === "http" ? "http" : kind === "mcp" ? "mcp" : "custom",
        sourceLabel: kind === "http" ? "HTTP" : kind === "mcp" ? "MCP" : "Custom",
        risk: inlineRisk ?? "write",
        requiresApproval: inline.requiresApproval === true || inlineRisk === "destructive",
        requiredGrants: stringList(inline.requiredGrants).sort((a, b) => a.localeCompare(b)),
        version: null,
        connectionId: nonEmptyString(inline.connectionId),
        connectionKind: kind === "http" ? "http" : kind === "mcp" ? "mcp" : "none",
        connectionName: kind === "mcp" ? "Unlinked MCP" : kind === "http" ? "Direct HTTP" : "Custom tools",
        connectionMissing: false,
        available: true,
        unavailableReason: null,
        known: true,
      };
    }
    return {
      id: toolId,
      name: toolId,
      kind: "tool",
      sourceKind: "custom",
      sourceLabel: "Tool",
      risk: null,
      requiresApproval: false,
      requiredGrants: [],
      version: null,
      connectionId: null,
      connectionKind: "none",
      connectionName: "Unavailable tools",
      connectionMissing: true,
      available: false,
      unavailableReason: "Tool not found",
      known: false,
    };
  });

  const builtinCatalog = context.builtinTools ?? BUILTIN_TOOLS;
  const builtins: AgentBoundToolSummary[] = selection.builtinTools.map((id) => {
    const option = builtinCatalog.find((entry) => entry.id === id);
    const availability = option ? builtinToolAvailability(option) : null;
    return {
      id,
      name: option?.label ?? id,
      kind: "builtin",
      sourceKind: "builtin",
      sourceLabel: "Built-in",
      risk: option?.risk ?? "read",
      requiresApproval: false,
      requiredGrants: [],
      version: null,
      connectionId: null,
      connectionKind: "none",
      connectionName: "Built-in tools",
      connectionMissing: false,
      available: availability ? availability.available !== false : true,
      unavailableReason: availability?.available === false ? availability.reason ?? "Not configured" : null,
      known: Boolean(option),
    };
  });

  const grants = new Set<string>();
  for (const tool of [...tools, ...builtins]) {
    for (const grant of tool.requiredGrants) grants.add(grant);
  }
  if (
    selection.builtinTools.includes("web_search") ||
    selection.builtinTools.includes("web_fetch")
  ) {
    grants.add("web:search");
  }
  if (Array.isArray(record.delegates) && record.delegates.length > 0) grants.add("agents:delegate");
  if (Array.isArray(record.knowledgeBaseIds) && record.knowledgeBaseIds.length > 0) {
    grants.add("knowledge:read");
  }

  return {
    selection,
    tools,
    builtins,
    grants: [...grants].sort((a, b) => a.localeCompare(b)),
    approvalRequiredToolIds: tools
      .filter((tool) => tool.requiresApproval)
      .map((tool) => tool.id)
      .sort((a, b) => a.localeCompare(b)),
    accounts: accountsForTools(tools),
  };
}

function diffStringSets(
  before: readonly string[],
  after: readonly string[],
): { added: string[]; removed: string[] } {
  const beforeSet = new Set(before);
  const afterSet = new Set(after);
  return {
    added: after.filter((entry) => !beforeSet.has(entry)).sort((a, b) => a.localeCompare(b)),
    removed: before.filter((entry) => !afterSet.has(entry)).sort((a, b) => a.localeCompare(b)),
  };
}

export function diffAgentPermissions(
  beforeConfig: unknown,
  afterConfig: unknown,
  context: AgentPermissionContext,
  afterContext: AgentPermissionContext = context,
): AgentPermissionDiff {
  const before = summarizeAgentPermissions(beforeConfig, context);
  const after = summarizeAgentPermissions(afterConfig, afterContext);
  const beforeTools = new Map(before.tools.map((tool) => [tool.id, tool]));
  const afterTools = new Map(after.tools.map((tool) => [tool.id, tool]));
  const addedTools = after.tools.filter((tool) => !beforeTools.has(tool.id));
  const removedTools = before.tools.filter((tool) => !afterTools.has(tool.id));

  const changedTools: AgentPermissionDiff["changedTools"] = [];
  for (const next of after.tools) {
    const previous = beforeTools.get(next.id);
    if (!previous) continue;
    const changes: string[] = [];
    if (previous.version !== next.version) {
      changes.push(`Version v${previous.version ?? "?"} → v${next.version ?? "?"}`);
    }
    if (previous.risk !== next.risk) {
      changes.push(`Risk ${toolRiskLabel(previous.risk)} → ${toolRiskLabel(next.risk)}`);
    }
    if (previous.requiresApproval !== next.requiresApproval) {
      changes.push(next.requiresApproval ? "Approval now required" : "Approval no longer required");
    }
    if (
      previous.connectionId !== next.connectionId ||
      previous.connectionName !== next.connectionName ||
      previous.connectionKind !== next.connectionKind
    ) {
      changes.push(`Account ${previous.connectionName} → ${next.connectionName}`);
    }
    if (previous.sourceLabel !== next.sourceLabel) {
      changes.push(`Source ${previous.sourceLabel} → ${next.sourceLabel}`);
    }
    const grantDiff = diffStringSets(previous.requiredGrants, next.requiredGrants);
    if (grantDiff.added.length > 0) changes.push(`Grants added: ${grantDiff.added.join(", ")}`);
    if (grantDiff.removed.length > 0) changes.push(`Grants removed: ${grantDiff.removed.join(", ")}`);
    if (changes.length > 0) {
      changedTools.push({
        toolId: next.id,
        name: next.name,
        before: previous,
        after: next,
        changes,
      });
    }
  }

  const beforeBuiltins = new Map(before.builtins.map((tool) => [tool.id, tool]));
  const afterBuiltins = new Map(after.builtins.map((tool) => [tool.id, tool]));
  const addedBuiltins = after.builtins.filter((tool) => !beforeBuiltins.has(tool.id));
  const removedBuiltins = before.builtins.filter((tool) => !afterBuiltins.has(tool.id));

  const beforeAccounts = new Map(before.accounts.map((account) => [account.key, account]));
  const afterAccounts = new Map(after.accounts.map((account) => [account.key, account]));
  const addedAccounts = after.accounts.filter((account) => !beforeAccounts.has(account.key));
  const removedAccounts = before.accounts.filter((account) => !afterAccounts.has(account.key));

  const grantDiff = diffStringSets(before.grants, after.grants);
  const beforeApproval = new Map(before.tools.map((tool) => [tool.id, tool]));
  const afterApproval = new Map(after.tools.map((tool) => [tool.id, tool]));
  const approvalAdded = after.tools
    .filter((tool) => tool.requiresApproval && !beforeApproval.get(tool.id)?.requiresApproval)
    .map((tool) => tool.name)
    .sort((a, b) => a.localeCompare(b));
  const approvalRemoved = before.tools
    .filter(
      (tool) =>
        tool.requiresApproval &&
        afterApproval.has(tool.id) &&
        !afterApproval.get(tool.id)?.requiresApproval,
    )
    .map((tool) => tool.name)
    .sort((a, b) => a.localeCompare(b));

  const riskExpanded = changedTools.some(({ before: previous, after: next }) => {
    const beforeRisk = previous.risk ? TOOL_RISK_ORDER[previous.risk] : 0;
    const afterRisk = next.risk ? TOOL_RISK_ORDER[next.risk] : 0;
    return afterRisk > beforeRisk || (previous.requiresApproval && !next.requiresApproval);
  });
  const expandsPermissions =
    addedTools.length > 0 ||
    addedBuiltins.length > 0 ||
    grantDiff.added.length > 0 ||
    approvalRemoved.length > 0 ||
    riskExpanded;

  const hasChanges =
    addedTools.length > 0 ||
    removedTools.length > 0 ||
    changedTools.length > 0 ||
    addedBuiltins.length > 0 ||
    removedBuiltins.length > 0 ||
    grantDiff.added.length > 0 ||
    grantDiff.removed.length > 0 ||
    addedAccounts.length > 0 ||
    removedAccounts.length > 0;

  return {
    before,
    after,
    addedTools,
    removedTools,
    changedTools,
    addedBuiltins,
    removedBuiltins,
    addedGrants: grantDiff.added,
    removedGrants: grantDiff.removed,
    approvalAdded,
    approvalRemoved,
    addedAccounts,
    removedAccounts,
    hasChanges,
    expandsPermissions,
  };
}
