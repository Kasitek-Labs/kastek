import { ApiError, errorMessage } from "../../api";
import { BUILTIN_TOOLS, type BuiltinToolOption, type McpAuthType, type McpConnectionStatus, type McpTransportType } from "../../toolBindings";
import type { McpOAuthAppStatus } from "../../oauthApps";
import type {
  BuiltinTool,
  CatalogueAuth,
  CatalogueAuthHints,
  CatalogueCompatibility,
  CatalogueFreshness,
  CatalogueIcon,
  CatalogueListing,
  CataloguePackageInfo,
  CatalogueProvenance,
  CatalogueRemoteEndpoint,
  CatalogueSearchFilters,
  CatalogueSearchResult,
  CatalogueSetupRequirements,
  CatalogueSource,
  CatalogueStatus,
  CatalogueUpstreamStatus,
  CatalogueVerification,
  CatalogueView,
  CreateMcpConnectionInput,
  DiscoveryActionError,
  DiscoveryActionResult,
  DiscoveryConnection,
  McpDiscoveredTool,
  McpDiscoveryAffectedDeployment,
  McpDiscoveryDiff,
  McpDiscoveryDiffEntry,
  McpDiscoverySnapshot,
  McpDiscoveryState,
  PendingOAuthSetup,
  ToolCapabilities,
} from "./types";

export const DEFAULT_CATALOGUE_FILTERS: CatalogueSearchFilters = {
  q: "",
  verification: "all",
  includeDeprecated: false,
};

export const CATALOGUE_PAGE_LIMIT = 24;

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function stringOrEmpty(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function asAuthType(value: unknown): McpAuthType {
  return value === "oauth" || value === "bearer" ? value : "none";
}

function asTransport(value: unknown): McpTransportType {
  return value === "sse" ? "sse" : "streamable_http";
}

function asConnectionStatus(value: unknown): McpConnectionStatus {
  return value === "connected" || value === "needs_auth" || value === "error" || value === "disabled"
    ? value
    : "pending";
}

function asCatalogueSource(value: unknown): CatalogueSource {
  return value === "registry" ? "registry" : "curated";
}

function asVerification(value: unknown): CatalogueVerification {
  return value === "community" ? "community" : "verified";
}

function asCompatibility(value: unknown): CatalogueCompatibility {
  return value === "incompatible" || value === "compatible_with_setup" ? value : "compatible";
}

function asCatalogueAuth(value: unknown): CatalogueAuth {
  return value === "oauth" || value === "bearer" || value === "none" || value === "unknown"
    ? value
    : "unknown";
}

function asRegistration(value: unknown): "auto" | "pre_registered" | null {
  return value === "auto" || value === "pre_registered" ? value : null;
}

function asRisk(value: unknown): "low" | "medium" | "high" | null {
  return value === "low" || value === "medium" || value === "high" ? value : null;
}

function asUpstreamStatus(value: unknown): CatalogueUpstreamStatus {
  return value === "deprecated" || value === "deleted" ? value : "active";
}

function asFreshness(value: unknown): CatalogueFreshness {
  return value === "disabled" || value === "never_synced" || value === "fresh" || value === "stale"
    ? value
    : "never_synced";
}

function normalizeIcon(value: unknown): CatalogueIcon | null {
  const record = asRecord(value);
  const text = stringOrEmpty(record.text);
  const color = stringOrEmpty(record.color);
  if (!text && !color) return null;
  return { text: text || "?", color: color || "var(--kt-muted)" };
}

function normalizeOAuthApp(value: unknown): McpOAuthAppStatus | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const family = stringOrEmpty(record.family);
  const name = stringOrEmpty(record.name);
  if (!family && !name) return null;
  const source = record.source === "workspace" || record.source === "deployment" ? record.source : "none";
  return {
    family: family || name,
    name: name || family,
    description: stringOrEmpty(record.description),
    setupNote: stringOrEmpty(record.setupNote),
    docsUrl: stringOrEmpty(record.docsUrl),
    scopes: stringArray(record.scopes),
    providers: Array.isArray(record.providers)
      ? record.providers
          .map((entry) => asRecord(entry))
          .map((entry) => ({ id: stringOrEmpty(entry.id), name: stringOrEmpty(entry.name) }))
          .filter((entry) => entry.id || entry.name)
      : [],
    configured: booleanOr(record.configured, false),
    source,
    workspaceConfigured: booleanOr(record.workspaceConfigured, false),
    deploymentConfigured: booleanOr(record.deploymentConfigured, false),
    callbackUrl: stringOrEmpty(record.callbackUrl),
  };
}

export function normalizeDiscoveryConnection(raw: unknown): DiscoveryConnection {
  const record = asRecord(raw);
  const authTypeRaw = record.auth_type ?? record.authType;
  const transportRaw = record.transport;
  const statusRaw = record.status;
  const toolCountRaw = record.tool_count ?? record.toolCount;
  const catalogueIdRaw = record.catalogue_id ?? record.catalogueId;
  const descriptionRaw = record.description;
  const iconDataRaw = record.icon_data ?? record.iconData;
  const serverUrlRaw = record.server_url ?? record.serverUrl;
  const lastErrorRaw = record.last_error ?? record.lastError;
  const oauthCallbackRaw = record.oauth_callback_url ?? record.oauthCallbackUrl;
  const accountLabelRaw = record.account_label ?? record.accountLabel;
  const accountEmailRaw = record.account_email ?? record.accountEmail;
  const reviewRequiredRaw = record.catalogue_review_required ?? record.catalogueReviewRequired;
  const reviewReasonRaw = record.catalogue_review_reason ?? record.catalogueReviewReason;
  return {
    id: stringOrEmpty(record.id),
    catalogueId: stringOrNull(catalogueIdRaw),
    name: stringOrEmpty(record.name) || "MCP connection",
    description: stringOrNull(descriptionRaw),
    iconData: stringOrNull(iconDataRaw),
    serverUrl: stringOrEmpty(serverUrlRaw),
    transport: asTransport(transportRaw),
    authType: asAuthType(authTypeRaw),
    status: asConnectionStatus(statusRaw),
    lastError: stringOrNull(lastErrorRaw),
    oauthCallbackUrl: stringOrNull(oauthCallbackRaw),
    toolCount:
      typeof toolCountRaw === "number" && Number.isFinite(toolCountRaw)
        ? toolCountRaw
        : Number(toolCountRaw) || 0,
    accountLabel: stringOrNull(accountLabelRaw),
    accountEmail: stringOrNull(accountEmailRaw),
    authConfig: asRecord(record.auth_config ?? record.authConfig),
    catalogueReviewRequired: booleanOr(reviewRequiredRaw, false),
    catalogueReviewReason: stringOrNull(reviewReasonRaw),
    createdAt: stringOrNull(record.created_at ?? record.createdAt),
    updatedAt: stringOrNull(record.updated_at ?? record.updatedAt),
  };
}

export function normalizeCatalogueListing(raw: unknown): CatalogueListing | null {
  const record = asRecord(raw);
  const id = stringOrEmpty(record.id);
  if (!id) return null;
  const source = asCatalogueSource(record.source);
  const connectionRaw = record.connection;
  const connection = connectionRaw ? normalizeDiscoveryConnection(connectionRaw) : null;
  const connectionCountRaw = record.connectionCount ?? record.connection_count;
  const connectionCount =
    typeof connectionCountRaw === "number" && Number.isFinite(connectionCountRaw)
      ? connectionCountRaw
      : connection
        ? 1
        : 0;
  return {
    id,
    source,
    verification: record.verification === "community" ? "community" : source === "curated" ? "verified" : "community",
    name: stringOrEmpty(record.name) || id,
    registryName: stringOrNull(record.registryName ?? record.registry_name),
    publisherNamespace: stringOrNull(record.publisherNamespace ?? record.publisher_namespace),
    description: stringOrEmpty(record.description),
    category: stringOrEmpty(record.category),
    serverUrl: stringOrNull(record.serverUrl ?? record.server_url),
    transport: record.transport === "sse" ? "sse" : record.transport === "streamable_http" ? "streamable_http" : null,
    auth: asCatalogueAuth(record.auth),
    registration: asRegistration(record.registration),
    risk: asRisk(record.risk),
    requiresSetup: booleanOr(record.requiresSetup ?? record.requires_setup, false),
    setupNote: stringOrNull(record.setupNote ?? record.setup_note),
    docsUrl: stringOrNull(record.docsUrl ?? record.docs_url),
    websiteUrl: stringOrNull(record.websiteUrl ?? record.website_url),
    repositoryUrl: stringOrNull(record.repositoryUrl ?? record.repository_url),
    icon: normalizeIcon(record.icon),
    iconUrl: stringOrNull(record.iconUrl ?? record.icon_url),
    compatibility: asCompatibility(record.compatibility),
    compatibilityReason: stringOrNull(record.compatibilityReason ?? record.compatibility_reason),
    upstreamStatus: asUpstreamStatus(record.upstreamStatus ?? record.upstream_status),
    latestUpstreamVersion: stringOrNull(record.latestUpstreamVersion ?? record.latest_upstream_version),
    lastReviewedVersion: stringOrNull(record.lastReviewedVersion ?? record.last_reviewed_version),
    metadataDigest: stringOrEmpty(record.metadataDigest ?? record.metadata_digest),
    aliases: stringArray(record.aliases),
    toolCount: null,
    lastSyncedAt: stringOrNull(record.lastSyncedAt ?? record.last_synced_at),
    connection,
    connectionCount,
    oauthApp: normalizeOAuthApp(record.oauthApp ?? record.oauth_app),
    ...(stringArray(record.setupSteps ?? record.setup_steps).length > 0
      ? { setupSteps: stringArray(record.setupSteps ?? record.setup_steps) }
      : {}),
  };
}

function normalizeRemoteHeader(raw: unknown): {
  name: string;
  required?: boolean;
  isSecret?: boolean;
  description?: string;
} | null {
  const record = asRecord(raw);
  const name = stringOrEmpty(record.name);
  if (!name) return null;
  return {
    name,
    ...(typeof record.required === "boolean" ? { required: record.required } : {}),
    ...(typeof record.isSecret === "boolean" ? { isSecret: record.isSecret } : {}),
    ...(typeof record.description === "string" ? { description: record.description } : {}),
  };
}

function normalizeRemote(raw: unknown): CatalogueRemoteEndpoint | null {
  const record = asRecord(raw);
  const url = stringOrEmpty(record.url);
  if (!url) return null;
  const type = record.type === "sse" ? "sse" : "streamable-http";
  const headers = Array.isArray(record.headers)
    ? record.headers
        .map((entry) => normalizeRemoteHeader(entry))
        .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))
    : undefined;
  return {
    type,
    url,
    ...(headers && headers.length > 0 ? { headers } : {}),
    ...(typeof record.hasVariables === "boolean" ? { hasVariables: record.hasVariables } : {}),
  };
}

function normalizeSetupRequirements(raw: unknown): CatalogueSetupRequirements {
  const record = asRecord(raw);
  return {
    ...(typeof record.requiresHeaders === "boolean" ? { requiresHeaders: record.requiresHeaders } : {}),
    ...(Array.isArray(record.requiredHeaderNames)
      ? { requiredHeaderNames: stringArray(record.requiredHeaderNames) }
      : {}),
    ...(typeof record.hasUrlVariables === "boolean" ? { hasUrlVariables: record.hasUrlVariables } : {}),
    ...(typeof record.oauthLikely === "boolean" ? { oauthLikely: record.oauthLikely } : {}),
    ...(Array.isArray(record.notes) ? { notes: stringArray(record.notes) } : {}),
  };
}

function normalizePackages(raw: unknown): CataloguePackageInfo[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry) => asRecord(entry))
    .map((entry) => ({
      registryType: stringOrEmpty(entry.registryType),
      identifier: stringOrEmpty(entry.identifier),
      ...(typeof entry.transportType === "string" ? { transportType: entry.transportType } : {}),
    }))
    .filter((entry) => entry.registryType || entry.identifier);
}

function normalizeProvenance(raw: unknown): CatalogueProvenance | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  return {
    source: asCatalogueSource(record.source),
    curatedId: stringOrNull(record.curatedId),
    registryName: stringOrNull(record.registryName),
    version: stringOrNull(record.version),
    upstreamUpdatedAt: stringOrNull(record.upstreamUpdatedAt),
    publishedAt: stringOrNull(record.publishedAt),
  };
}

function normalizeAuthHints(raw: unknown): CatalogueAuthHints | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const record = raw as Record<string, unknown>;
  return {
    type: asCatalogueAuth(record.type),
    requiredHeaders: stringArray(record.requiredHeaders),
    notes: stringArray(record.notes),
  };
}

export function normalizeCatalogueDetail(payload: unknown): CatalogueListing | null {
  const root = asRecord(payload);
  const raw = root.listing ?? root;
  const listing = normalizeCatalogueListing(raw);
  if (!listing) return null;
  const record = asRecord(raw);
  const remotes = Array.isArray(record.remotes)
    ? record.remotes
        .map((entry) => normalizeRemote(entry))
        .filter((entry): entry is CatalogueRemoteEndpoint => Boolean(entry))
    : [];
  const provenance = normalizeProvenance(record.provenance);
  const authHints = normalizeAuthHints(record.authHints);
  return {
    ...listing,
    remotes,
    packages: normalizePackages(record.packages),
    setupRequirements: normalizeSetupRequirements(record.setupRequirements),
    ...(provenance ? { provenance } : {}),
    ...(authHints ? { authHints } : {}),
    setupSteps: stringArray(record.setupSteps),
  };
}

export function catalogueListingFromLegacy(raw: unknown): CatalogueListing | null {
  const record = asRecord(raw);
  const id = stringOrEmpty(record.id);
  if (!id) return null;
  const connectionRaw = record.connection;
  const connection = connectionRaw ? normalizeDiscoveryConnection(connectionRaw) : null;
  const serverUrl = stringOrNull(record.serverUrl ?? record.server_url);
  return {
    id,
    source: "curated",
    verification: "verified",
    name: stringOrEmpty(record.name) || id,
    registryName: null,
    publisherNamespace: null,
    description: stringOrEmpty(record.description),
    category: stringOrEmpty(record.category),
    serverUrl,
    transport: serverUrl ? "streamable_http" : null,
    auth: asCatalogueAuth(record.auth),
    registration: asRegistration(record.registration),
    risk: asRisk(record.risk),
    requiresSetup: booleanOr(record.requiresSetup ?? record.requires_setup, false),
    setupNote: stringOrNull(record.setupNote ?? record.setup_note),
    docsUrl: stringOrNull(record.docsUrl ?? record.docs_url),
    websiteUrl: null,
    repositoryUrl: null,
    icon: normalizeIcon(record.icon),
    iconUrl: null,
    compatibility: "compatible",
    compatibilityReason: null,
    upstreamStatus: "active",
    latestUpstreamVersion: null,
    lastReviewedVersion: null,
    metadataDigest: stringOrEmpty(record.metadataDigest ?? record.metadata_digest),
    aliases: stringArray(record.aliases),
    toolCount: null,
    lastSyncedAt: null,
    connection,
    connectionCount: connection ? 1 : 0,
    oauthApp: normalizeOAuthApp(record.oauthApp ?? record.oauth_app),
  };
}

export function normalizeCatalogueSearchResponse(payload: unknown): CatalogueSearchResult {
  const record = asRecord(payload);
  const entries = Array.isArray(record.entries)
    ? record.entries
        .map((entry) => normalizeCatalogueListing(entry))
        .filter((entry): entry is CatalogueListing => Boolean(entry))
    : [];
  const totalRaw = record.total;
  const total = typeof totalRaw === "number" && Number.isFinite(totalRaw) ? totalRaw : entries.length;
  const freshness = asFreshness(record.freshness);
  return {
    entries,
    nextCursor: stringOrNull(record.nextCursor ?? record.next_cursor),
    total,
    freshness,
    lastSyncedAt: stringOrNull(record.lastSyncedAt ?? record.last_synced_at),
    stale: booleanOr(record.stale, freshness === "stale"),
  };
}

export function normalizeCatalogueStatus(payload: unknown): CatalogueStatus | null {
  const root = asRecord(payload);
  const record = asRecord(root.status ?? root);
  if (!record || Object.keys(record).length === 0) return null;
  const counts = asRecord(record.counts);
  return {
    indexId: stringOrEmpty(record.indexId) || "official",
    enabled: booleanOr(record.enabled, true),
    freshness: asFreshness(record.freshness),
    activeGeneration: stringOrNull(record.activeGeneration),
    checkpoint: stringOrNull(record.checkpoint),
    lastStartedAt: stringOrNull(record.lastStartedAt),
    lastSucceededAt: stringOrNull(record.lastSucceededAt),
    lastDurationMs: typeof record.lastDurationMs === "number" ? record.lastDurationMs : null,
    lastError: stringOrNull(record.lastError),
    lastErrorAt: stringOrNull(record.lastErrorAt),
    ...(typeof record.syncing === "boolean" ? { syncing: record.syncing } : {}),
    counts: {
      total: numberOr(counts.total, 0),
      compatible: numberOr(counts.compatible, 0),
      curatedMatched: numberOr(counts.curatedMatched, 0),
    },
  };
}

export const LEGACY_TOOL_CAPABILITIES: ToolCapabilities = {
  known: false,
  serverVersion: null,
  httpConnections: false,
  httpActionBuilder: false,
  httpImporters: [],
  mcpCatalogueSearch: false,
  builtinMetadata: false,
};

export function normalizeCapabilities(payload: unknown): ToolCapabilities {
  const record = asRecord(payload);
  const tools = asRecord(record.tools);
  const known = Object.keys(tools).length > 0;
  return {
    known,
    serverVersion: stringOrNull(record.serverVersion),
    httpConnections: tools.httpConnections === true,
    httpActionBuilder: tools.httpActionBuilder === true,
    httpImporters: stringArray(tools.httpImporters),
    mcpCatalogueSearch: tools.mcpCatalogueSearch === true,
    builtinMetadata: tools.builtinMetadata === true,
  };
}

export function normalizeBuiltinTools(payload: unknown, includeMetadata: boolean): BuiltinTool[] {
  const raw = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload).tools)
      ? (asRecord(payload).tools as unknown[])
      : [];
  const options = raw
    .map((entry) => asRecord(entry))
    .filter((entry) => typeof entry.id === "string" && entry.id.trim().length > 0);
  if (options.length === 0) return [];
  return options.map((record) => {
    const id = String(record.id).trim();
    const fallback = BUILTIN_TOOLS.find((entry) => entry.id === id);
    const tool: BuiltinTool = {
      id,
      label:
        typeof record.label === "string" && record.label.trim()
          ? record.label.trim()
          : fallback?.label ?? id,
      description:
        typeof record.description === "string" && record.description.trim()
          ? record.description.trim()
          : fallback?.description ?? "",
    };
    if (typeof record.configured === "boolean") tool.configured = record.configured;
    if (typeof record.requiresSetup === "boolean") tool.requiresSetup = record.requiresSetup;
    if (typeof record.setupNote === "string" && record.setupNote.trim()) {
      tool.setupNote = record.setupNote.trim();
    }
    if (includeMetadata) {
      if (Array.isArray(record.prerequisites)) {
        tool.prerequisites = stringArray(record.prerequisites);
      }
      if (typeof record.risk === "string" && record.risk.trim()) tool.risk = record.risk.trim();
      if (typeof record.runtimeToolName === "string" && record.runtimeToolName.trim()) {
        tool.runtimeToolName = record.runtimeToolName.trim();
      }
      if (record.inputSchema !== undefined) tool.inputSchema = record.inputSchema;
    }
    return tool;
  });
}

export function fallbackBuiltinTools(
  includeMetadata: boolean,
  fixtureMode = false,
): BuiltinTool[] {
  return BUILTIN_TOOLS.map((entry: BuiltinToolOption) => {
    const needsWebSetup = entry.id === "web_search" || entry.id === "web_fetch";
    return {
      id: entry.id,
      label: entry.label,
      description: entry.description,
      configured: fixtureMode ? !needsWebSetup : undefined,
      requiresSetup: fixtureMode ? needsWebSetup : undefined,
      ...(fixtureMode && needsWebSetup
        ? { setupNote: "Configure a web search provider under Providers → Web search." }
        : {}),
      ...(includeMetadata
        ? {
            prerequisites: needsWebSetup
              ? ["Configure and enable a web search provider under Providers → Web search."]
              : [],
            risk: "read",
            runtimeToolName: entry.id,
          }
        : {}),
    };
  });
}

function normalizeDiffEntry(raw: unknown): McpDiscoveryDiffEntry | null {
  const record = asRecord(raw);
  const name = stringOrEmpty(record.name);
  if (!name) return null;
  return {
    name,
    digest: stringOrEmpty(record.digest),
    ...(typeof record.previousDigest === "string" ? { previousDigest: record.previousDigest } : {}),
    effect: stringOrEmpty(record.effect) || "write",
    ...(typeof record.incompatible === "boolean" ? { incompatible: record.incompatible } : {}),
  };
}

function normalizeAffectedDeployment(raw: unknown): McpDiscoveryAffectedDeployment | null {
  const record = asRecord(raw);
  const deploymentId = stringOrEmpty(record.deploymentId);
  const agentId = stringOrEmpty(record.agentId);
  if (!deploymentId && !agentId) return null;
  return {
    deploymentId,
    deploymentName: stringOrEmpty(record.deploymentName) || deploymentId,
    agentId,
    agentName: stringOrEmpty(record.agentName) || agentId,
  };
}

export function normalizeDiscoveryDiff(raw: unknown): McpDiscoveryDiff {
  const record = asRecord(raw);
  return {
    added: Array.isArray(record.added)
      ? record.added.map(normalizeDiffEntry).filter((entry): entry is McpDiscoveryDiffEntry => Boolean(entry))
      : [],
    changed: Array.isArray(record.changed)
      ? record.changed.map(normalizeDiffEntry).filter((entry): entry is McpDiscoveryDiffEntry => Boolean(entry))
      : [],
    removed: Array.isArray(record.removed)
      ? record.removed.map(normalizeDiffEntry).filter((entry): entry is McpDiscoveryDiffEntry => Boolean(entry))
      : [],
    unchanged: stringArray(record.unchanged),
    affectedDeployments: Array.isArray(record.affectedDeployments)
      ? record.affectedDeployments
          .map(normalizeAffectedDeployment)
          .filter((entry): entry is McpDiscoveryAffectedDeployment => Boolean(entry))
      : [],
  };
}

export function normalizeDiscoveredTool(raw: unknown): McpDiscoveredTool | null {
  const record = asRecord(raw);
  const name = stringOrEmpty(record.name);
  if (!name) return null;
  const annotations = asRecord(record.annotations);
  const effectRaw = record.effect;
  const effect =
    effectRaw === "read" || effectRaw === "write" || effectRaw === "destructive"
      ? effectRaw
      : annotations.readOnlyHint === true
        ? "read"
        : annotations.destructiveHint === true
          ? "destructive"
          : "write";
  return {
    name,
    title: stringOrNull(record.title),
    description: stringOrNull(record.description),
    inputSchema: record.inputSchema ?? record.input_schema ?? { type: "object", properties: {} },
    outputSchema: record.outputSchema ?? record.output_schema ?? null,
    annotations,
    securitySchemes: Array.isArray(record.securitySchemes)
      ? record.securitySchemes
      : Array.isArray(record.security_schemes)
        ? record.security_schemes
        : [],
    effect,
    digest: stringOrEmpty(record.digest),
    ...(record.execution !== undefined ? { execution: record.execution } : {}),
  };
}

export function normalizeDiscoverySnapshot(raw: unknown): McpDiscoverySnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const id = stringOrEmpty(record.id);
  if (!id) return null;
  const tools = Array.isArray(record.tools)
    ? record.tools
        .map(normalizeDiscoveredTool)
        .filter((entry): entry is McpDiscoveredTool => Boolean(entry))
    : [];
  const statusRaw = record.status;
  const status =
    statusRaw === "accepted" || statusRaw === "rejected" || statusRaw === "superseded"
      ? statusRaw
      : "staged";
  return {
    id,
    connectionId: stringOrEmpty(record.connectionId ?? record.connection_id),
    digest: stringOrEmpty(record.digest),
    status,
    tools,
    diff: normalizeDiscoveryDiff(record.diff),
    createdBy: stringOrNull(record.createdBy),
    acceptedBy: stringOrNull(record.acceptedBy),
    acceptedAt: stringOrNull(record.acceptedAt),
    acceptedNames: Array.isArray(record.acceptedNames) ? stringArray(record.acceptedNames) : null,
    createdAt: stringOrEmpty(record.createdAt),
  };
}

export function normalizeDiscoveryState(payload: unknown): McpDiscoveryState {
  const root = asRecord(payload);
  const state = root.discovery && typeof root.discovery === "object" ? asRecord(root.discovery) : root;
  const accepted = normalizeDiscoverySnapshot(state.accepted);
  const pending = normalizeDiscoverySnapshot(state.pending);
  const diff = state.diff ? normalizeDiscoveryDiff(state.diff) : pending ? pending.diff : null;
  const affectedRaw = state.affectedDeployments ?? (pending ? pending.diff.affectedDeployments : []);
  return {
    accepted,
    pending,
    diff,
    affectedDeployments: Array.isArray(affectedRaw)
      ? affectedRaw
          .map(normalizeAffectedDeployment)
          .filter((entry): entry is McpDiscoveryAffectedDeployment => Boolean(entry))
      : [],
  };
}

export function normalizeConnectionList(payload: unknown): DiscoveryConnection[] {
  const record = asRecord(payload);
  const rows = Array.isArray(record.connections) ? record.connections : [];
  return rows
    .map(normalizeDiscoveryConnection)
    .filter((connection) => Boolean(connection.id))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function normalizeLegacyCatalogue(payload: unknown): CatalogueListing[] {
  const record = asRecord(payload);
  const rows = Array.isArray(record.entries) ? record.entries : [];
  return rows
    .map(catalogueListingFromLegacy)
    .filter((entry): entry is CatalogueListing => Boolean(entry));
}

export function buildCatalogueSearchPath(
  view: CatalogueView,
  filters: CatalogueSearchFilters,
  cursor?: string | null,
  limit = CATALOGUE_PAGE_LIMIT,
): string {
  const params = new URLSearchParams();
  params.set("source", view === "recommended" ? "curated" : "registry");
  params.set("compatibility", "connectable");
  const q = filters.q.trim();
  if (q) params.set("q", q);
  if (filters.verification !== "all") params.set("verification", filters.verification);
  if (view === "explore" && filters.includeDeprecated) params.set("includeDeprecated", "true");
  params.set("limit", String(Math.max(1, Math.min(100, Math.floor(limit)))));
  if (cursor) params.set("cursor", cursor);
  return `/v1/mcp/catalogue/search?${params.toString()}`;
}

export function filterLegacyCatalogue(
  entries: readonly CatalogueListing[],
  filters: CatalogueSearchFilters,
): CatalogueListing[] {
  if (filters.verification === "community") return [];
  const query = filters.q.trim().toLowerCase();
  if (!query) return [...entries];
  return entries.filter((entry) =>
    [
      entry.name,
      entry.id,
      entry.description,
      entry.category,
      entry.registryName ?? "",
      entry.publisherNamespace ?? "",
      ...entry.aliases,
    ]
      .join(" ")
      .toLowerCase()
      .includes(query),
  );
}

export function normalizeServerIdentityUrl(raw: string): string {
  try {
    const url = new URL(raw.trim());
    const path = url.pathname.replace(/\/+$/, "").toLowerCase();
    return `${url.origin.toLowerCase()}${path}`;
  } catch {
    return raw.trim().replace(/\/+$/, "").toLowerCase();
  }
}

function cataloguePriority(entry: CatalogueListing): number {
  let score = 0;
  if (entry.verification === "verified") score += 100;
  if (entry.source === "curated") score += 50;
  if (entry.compatibility === "compatible") score += 3;
  else if (entry.compatibility === "compatible_with_setup") score += 2;
  else score += 1;
  if (entry.connection) score += 1;
  return score;
}

function catalogueIdentityKeys(entry: CatalogueListing): string[] {
  const keys = [`id:${entry.id}`];
  if (entry.registryName) keys.push(`registry:${entry.registryName.trim().toLowerCase()}`);
  if (entry.serverUrl) keys.push(`url:${normalizeServerIdentityUrl(entry.serverUrl)}`);
  return keys;
}

/**
 * Deduplicate catalogue entries by server identity (id, verified registry name,
 * or normalized remote URL). Prefer verified/curated/connectable records while
 * preserving the first-seen order.
 */
export function dedupeCatalogueListings(entries: readonly CatalogueListing[]): CatalogueListing[] {
  const result: CatalogueListing[] = [];
  const indexByKey = new Map<string, number>();
  for (const entry of entries) {
    const keys = catalogueIdentityKeys(entry);
    let existingIndex = -1;
    for (const key of keys) {
      const found = indexByKey.get(key);
      if (found !== undefined) {
        existingIndex = found;
        break;
      }
    }
    if (existingIndex === -1) {
      const index = result.length;
      result.push(entry);
      for (const key of keys) indexByKey.set(key, index);
      continue;
    }
    if (cataloguePriority(entry) > cataloguePriority(result[existingIndex]!)) {
      result[existingIndex] = entry;
    }
    for (const key of keys) {
      if (!indexByKey.has(key)) indexByKey.set(key, existingIndex);
    }
  }
  return result;
}

export function cataloguePublisher(entry: CatalogueListing): string {
  if (entry.publisherNamespace) return entry.publisherNamespace;
  if (entry.registryName?.includes("/")) return entry.registryName.split("/")[0] ?? entry.registryName;
  return entry.source === "curated" ? "Curated" : "Unknown publisher";
}

export function catalogueAuthLabel(entry: CatalogueListing): string {
  switch (entry.auth) {
    case "oauth":
      return entry.registration === "pre_registered" ? "OAuth · app required" : "OAuth";
    case "bearer":
      return "Bearer token";
    case "none":
      return "No authentication";
    default:
      return "Authentication unspecified";
  }
}

export function catalogueReadiness(entry: CatalogueListing): {
  state: "connectable" | "setup_required" | "incompatible";
  label: string;
  reason: string | null;
} {
  if (entry.compatibility === "incompatible") {
    return {
      state: "incompatible",
      label: "Incompatible",
      reason: entry.compatibilityReason ?? entry.setupNote ?? "No connectable remote endpoint.",
    };
  }
  if (entry.oauthApp && entry.oauthApp.configured === false) {
    return {
      state: "setup_required",
      label: "Setup required",
      reason: entry.setupNote ?? entry.oauthApp.setupNote ?? "Configure an OAuth app before connecting.",
    };
  }
  if (entry.requiresSetup || entry.compatibility === "compatible_with_setup") {
    return {
      state: "setup_required",
      label: "Setup required",
      reason: entry.setupNote ?? entry.compatibilityReason ?? "Additional setup is required before connecting.",
    };
  }
  if (entry.auth === "unknown") {
    return {
      state: "setup_required",
      label: "Auth required",
      reason: "Choose an authentication method when connecting.",
    };
  }
  return { state: "connectable", label: "Ready to connect", reason: null };
}

export function catalogueDestination(entry: CatalogueListing): string {
  if (!entry.serverUrl) return "No remote endpoint";
  try {
    const url = new URL(entry.serverUrl);
    const path = url.pathname.replace(/\/+$/, "");
    return `${url.host}${path}`;
  } catch {
    return entry.serverUrl;
  }
}

export function catalogueRequiredHeaders(entry: CatalogueListing): string[] {
  const names = entry.setupRequirements?.requiredHeaderNames ?? entry.authHints?.requiredHeaders ?? [];
  return [...new Set(names.filter((name) => name.trim().length > 0))];
}

export function catalogueAuthOptions(entry: CatalogueListing): McpAuthType[] {
  switch (entry.auth) {
    case "oauth":
      return ["oauth", "bearer"];
    case "bearer":
      return ["bearer", "none"];
    case "none":
      return ["none"];
    default:
      return ["bearer", "oauth", "none"];
  }
}

export function defaultCatalogueAuthType(entry: CatalogueListing): McpAuthType {
  const options = catalogueAuthOptions(entry);
  if (entry.auth === "oauth") {
    if (entry.registration === "pre_registered" && entry.oauthApp?.configured === false) {
      return options.includes("bearer") ? "bearer" : options[0] ?? "oauth";
    }
    return "oauth";
  }
  if (entry.auth === "none") return "none";
  if (entry.auth === "bearer") return "bearer";
  const headers = catalogueRequiredHeaders(entry);
  if (headers.some((name) => name.toLowerCase() === "authorization")) return "bearer";
  if (headers.length > 0) return "none";
  return "bearer";
}

export function oauthSetupBlocked(entry: CatalogueListing, authType: McpAuthType): boolean {
  if (authType !== "oauth") return false;
  return entry.registration === "pre_registered" && entry.oauthApp?.configured !== true;
}

export function suggestUniqueConnectionName(
  baseName: string,
  existingNames: readonly string[],
): string {
  const base = baseName.trim() || "Tool";
  const taken = new Set(existingNames.map((entry) => entry.trim().toLowerCase()).filter(Boolean));
  if (!taken.has(base.toLowerCase())) return base;
  let suffix = 2;
  while (taken.has(`${base} ${suffix}`.toLowerCase())) suffix += 1;
  return `${base} ${suffix}`;
}

export function discoveryEffectLabel(effect: string): string {
  if (effect === "read") return "Read";
  if (effect === "destructive") return "Destructive";
  if (effect === "write") return "Write";
  return effect || "Write";
}

export function discoveryEffectTone(effect: string): "success" | "warning" | "danger" | "neutral" {
  if (effect === "read") return "success";
  if (effect === "destructive") return "danger";
  if (effect === "write") return "warning";
  return "neutral";
}

export function defaultDiscoverySelection(
  pending: McpDiscoverySnapshot,
  accepted: McpDiscoverySnapshot | null,
): string[] {
  const acceptedNames = accepted?.acceptedNames ?? accepted?.tools.map((tool) => tool.name) ?? [];
  const pendingNames = new Set(pending.tools.map((tool) => tool.name));
  return acceptedNames.filter((name) => pendingNames.has(name));
}

export function reconcileDiscoverySelection(
  pending: McpDiscoverySnapshot,
  previousSelection: readonly string[],
  diff: McpDiscoveryDiff,
): string[] {
  const pendingNames = new Set(pending.tools.map((tool) => tool.name));
  const changedNames = new Set(diff.changed.map((entry) => entry.name));
  return previousSelection.filter((name) => pendingNames.has(name) && !changedNames.has(name));
}

export function discoveryToolMatchesSearch(tool: McpDiscoveredTool, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [
    tool.name,
    tool.title ?? "",
    tool.description ?? "",
    discoveryEffectLabel(tool.effect),
  ]
    .join(" ")
    .toLowerCase()
    .includes(normalized);
}

export function discoveryDiffSummary(diff: McpDiscoveryDiff | null): {
  added: number;
  changed: number;
  removed: number;
  unchanged: number;
  hasChanges: boolean;
  hasBreakingChanges: boolean;
} {
  const added = diff?.added.length ?? 0;
  const changed = diff?.changed.length ?? 0;
  const removed = diff?.removed.length ?? 0;
  const unchanged = diff?.unchanged.length ?? 0;
  return {
    added,
    changed,
    removed,
    unchanged,
    hasChanges: added > 0 || changed > 0 || removed > 0,
    hasBreakingChanges: Boolean(diff?.changed.some((entry) => entry.incompatible)),
  };
}

export function formatSyncedAt(value: string | null | undefined): string {
  if (!value) return "Never";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString();
}

export function formatTimestamp(value: string | null | undefined): string {
  if (!value) return "";
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString();
}

export function connectionAccountLabel(connection: DiscoveryConnection): string | null {
  return connection.accountEmail || connection.accountLabel || null;
}

export function connectionMatchesSearch(connection: DiscoveryConnection, query: string): boolean {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return true;
  return [
    connection.name,
    connection.catalogueId ?? "",
    connection.serverUrl,
    connection.accountLabel ?? "",
    connection.accountEmail ?? "",
    connection.authType,
    connection.status,
  ]
    .join(" ")
    .toLowerCase()
    .includes(normalized);
}

export function toDiscoveryActionError(error: unknown): DiscoveryActionError {
  if (error instanceof ApiError) {
    return {
      message: errorMessage(error),
      code: error.code,
      status: error.status,
      ...(error.details ? { details: error.details } : {}),
    };
  }
  return { message: errorMessage(error) };
}

export function okResult<T>(value: T): { ok: true; value: T } {
  return { ok: true, value };
}

export function okVoid(): DiscoveryActionResult {
  return { ok: true };
}

export function errorResult<T = undefined>(error: unknown): DiscoveryActionResult<T> {
  return { ok: false, error: toDiscoveryActionError(error) };
}

export function oauthCallbackFromError(error: DiscoveryActionError): string | null {
  const callback = error.details?.callbackUrl;
  return typeof callback === "string" && callback ? callback : null;
}

export function oauthErrorWithCallback(error: DiscoveryActionError): string {
  const callback = oauthCallbackFromError(error);
  if (!callback) return error.message;
  return `${error.message} Callback URL: ${callback}`;
}

// ---------------------------------------------------------------------------
// Pending OAuth setup storage (non-secret, scoped to active server/workspace)
// ---------------------------------------------------------------------------

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function oauthPendingStorageKey(scope: string): string {
  return `nexus.toolDiscovery.oauth.${encodeURIComponent(scope)}`;
}

export function readPendingOAuth(storage: StorageLike | undefined, scope: string): PendingOAuthSetup | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(oauthPendingStorageKey(scope));
    if (!raw) return null;
    const record = asRecord(JSON.parse(raw));
    const connectionId = stringOrEmpty(record.connectionId);
    if (!connectionId) return null;
    return {
      connectionId,
      name: stringOrEmpty(record.name) || "MCP connection",
      startedAt: stringOrEmpty(record.startedAt),
      catalogueId: stringOrNull(record.catalogueId),
    };
  } catch {
    return null;
  }
}

export function writePendingOAuth(
  storage: StorageLike | undefined,
  scope: string,
  pending: PendingOAuthSetup,
): void {
  if (!storage) return;
  try {
    storage.setItem(oauthPendingStorageKey(scope), JSON.stringify(pending));
  } catch {
    // Storage may be unavailable in private mode; the pending connection still exists on the server.
  }
}

export function clearPendingOAuth(
  storage: StorageLike | undefined,
  scope: string,
  connectionId?: string,
): void {
  if (!storage) return;
  try {
    if (connectionId) {
      const existing = readPendingOAuth(storage, scope);
      if (existing && existing.connectionId !== connectionId) return;
    }
    storage.removeItem(oauthPendingStorageKey(scope));
  } catch {
    // Ignore unavailable storage.
  }
}

export function browserSessionStorage(): StorageLike | undefined {
  try {
    return typeof window === "undefined" ? undefined : window.sessionStorage;
  } catch {
    return undefined;
  }
}

export function openBlankOAuthPopup(): Window | null {
  if (typeof window === "undefined") return null;
  try {
    const popup = window.open("", "_blank");
    if (!popup) return null;
    popup.opener = null;
    return popup;
  } catch {
    return null;
  }
}

export function toolDiscoveryScopeKey(apiBase: string, tenantId: string | null | undefined): string {
  return `${tenantId ?? "unknown"}::${apiBase}`;
}

export function buildCreateConnectionBody(input: CreateMcpConnectionInput): Record<string, unknown> {
  return {
    name: input.name,
    ...(input.description?.trim() ? { description: input.description.trim() } : {}),
    serverUrl: input.serverUrl,
    ...(input.transport ? { transport: input.transport } : {}),
    authType: input.authType,
    ...(input.catalogueId ? { catalogueId: input.catalogueId } : {}),
    ...(input.expectedListingDigest ? { expectedListingDigest: input.expectedListingDigest } : {}),
    ...(input.scope?.trim() ? { scope: input.scope.trim() } : {}),
    ...(input.headers && Object.keys(input.headers).length > 0 ? { headers: input.headers } : {}),
    ...(input.token?.trim() ? { token: input.token.trim() } : {}),
    ...(input.includeTools !== undefined ? { includeTools: [...input.includeTools] } : {}),
  };
}
