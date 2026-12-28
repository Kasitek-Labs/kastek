import type { McpOAuthAppStatus } from "../../oauthApps";
import type {
  McpAuthType,
  McpConnectionStatus,
  McpTransportType,
} from "../../toolBindings";

export type { McpOAuthAppStatus };

export type CatalogueSource = "curated" | "registry";
export type CatalogueVerification = "verified" | "community";
export type CatalogueCompatibility = "compatible" | "compatible_with_setup" | "incompatible";
export type CatalogueAuth = "oauth" | "bearer" | "none" | "unknown";
export type CatalogueRegistration = "auto" | "pre_registered" | null;
export type CatalogueUpstreamStatus = "active" | "deprecated" | "deleted";
export type CatalogueFreshness = "disabled" | "never_synced" | "fresh" | "stale";
export type CatalogueView = "recommended" | "explore";

export interface CatalogueIcon {
  text: string;
  color: string;
}

export interface CatalogueRemoteHeader {
  name: string;
  required?: boolean;
  isSecret?: boolean;
  description?: string;
}

export interface CatalogueRemoteEndpoint {
  type: "streamable-http" | "sse";
  url: string;
  headers?: CatalogueRemoteHeader[];
  hasVariables?: boolean;
}

export interface CataloguePackageInfo {
  registryType: string;
  identifier: string;
  transportType?: string;
}

export interface CatalogueSetupRequirements {
  requiresHeaders?: boolean;
  requiredHeaderNames?: string[];
  hasUrlVariables?: boolean;
  oauthLikely?: boolean;
  notes?: string[];
}

export interface CatalogueProvenance {
  source: "curated" | "registry";
  curatedId: string | null;
  registryName: string | null;
  version: string | null;
  upstreamUpdatedAt: string | null;
  publishedAt: string | null;
}

export interface CatalogueAuthHints {
  type: CatalogueAuth;
  requiredHeaders: string[];
  notes: string[];
}

export interface DiscoveryConnection {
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
  authConfig: Record<string, unknown>;
  catalogueReviewRequired: boolean;
  catalogueReviewReason: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface CatalogueListing {
  id: string;
  source: CatalogueSource;
  verification: CatalogueVerification;
  name: string;
  registryName: string | null;
  publisherNamespace: string | null;
  description: string;
  category: string;
  serverUrl: string | null;
  transport: McpTransportType | null;
  auth: CatalogueAuth;
  registration: CatalogueRegistration;
  risk: "low" | "medium" | "high" | null;
  requiresSetup: boolean;
  setupNote: string | null;
  docsUrl: string | null;
  websiteUrl: string | null;
  repositoryUrl: string | null;
  icon: CatalogueIcon | null;
  iconUrl: string | null;
  compatibility: CatalogueCompatibility;
  compatibilityReason: string | null;
  upstreamStatus: CatalogueUpstreamStatus;
  latestUpstreamVersion: string | null;
  lastReviewedVersion: string | null;
  metadataDigest: string;
  aliases: string[];
  toolCount: null;
  lastSyncedAt: string | null;
  connection: DiscoveryConnection | null;
  connectionCount: number;
  oauthApp: McpOAuthAppStatus | null;
  // Present on GET /v1/mcp/catalogue/:id
  remotes?: CatalogueRemoteEndpoint[];
  packages?: CataloguePackageInfo[];
  setupRequirements?: CatalogueSetupRequirements;
  provenance?: CatalogueProvenance;
  authHints?: CatalogueAuthHints;
  setupSteps?: string[];
}

export interface CatalogueSearchResult {
  entries: CatalogueListing[];
  nextCursor: string | null;
  total: number;
  freshness: CatalogueFreshness;
  lastSyncedAt: string | null;
  stale: boolean;
}

export interface CatalogueStatus {
  indexId: string;
  enabled: boolean;
  freshness: CatalogueFreshness;
  activeGeneration: string | null;
  checkpoint: string | null;
  lastStartedAt: string | null;
  lastSucceededAt: string | null;
  lastDurationMs: number | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** Optional explicit in-progress flag when the server advertises one. */
  syncing?: boolean;
  counts: {
    total: number;
    compatible: number;
    curatedMatched: number;
  };
}

export interface CatalogueSearchFilters {
  q: string;
  verification: "all" | "verified" | "community";
  includeDeprecated: boolean;
}

export interface ToolCapabilities {
  known: boolean;
  serverVersion: string | null;
  httpConnections: boolean;
  httpActionBuilder: boolean;
  httpImporters: string[];
  mcpCatalogueSearch: boolean;
  builtinMetadata: boolean;
}

export interface BuiltinTool {
  id: string;
  label: string;
  description: string;
  configured?: boolean;
  requiresSetup?: boolean;
  setupNote?: string;
  prerequisites?: string[];
  risk?: string;
  runtimeToolName?: string;
  inputSchema?: unknown;
}

export interface McpDiscoveryDiffEntry {
  name: string;
  digest: string;
  previousDigest?: string;
  effect: string;
  incompatible?: boolean;
}

export interface McpDiscoveryAffectedDeployment {
  deploymentId: string;
  deploymentName: string;
  agentId: string;
  agentName: string;
}

export interface McpDiscoveryDiff {
  added: McpDiscoveryDiffEntry[];
  changed: McpDiscoveryDiffEntry[];
  removed: McpDiscoveryDiffEntry[];
  unchanged: string[];
  affectedDeployments: McpDiscoveryAffectedDeployment[];
}

export interface McpDiscoveredTool {
  name: string;
  title: string | null;
  description: string | null;
  inputSchema: unknown;
  outputSchema: unknown;
  annotations: Record<string, unknown>;
  securitySchemes: unknown[];
  effect: string;
  digest: string;
  execution?: unknown;
}

export interface McpDiscoverySnapshot {
  id: string;
  connectionId: string;
  digest: string;
  status: "staged" | "accepted" | "rejected" | "superseded";
  tools: McpDiscoveredTool[];
  diff: McpDiscoveryDiff;
  createdBy: string | null;
  acceptedBy: string | null;
  acceptedAt: string | null;
  acceptedNames: string[] | null;
  createdAt: string;
}

export interface McpDiscoveryState {
  accepted: McpDiscoverySnapshot | null;
  pending: McpDiscoverySnapshot | null;
  diff: McpDiscoveryDiff | null;
  affectedDeployments: McpDiscoveryAffectedDeployment[];
}

export interface PendingOAuthSetup {
  connectionId: string;
  name: string;
  startedAt: string;
  catalogueId: string | null;
}

export interface DiscoveryActionError {
  message: string;
  code?: string;
  status?: number;
  details?: Record<string, unknown>;
}

export type DiscoveryActionResult<T = undefined> =
  | ({ ok: true } & (T extends undefined ? { value?: undefined } : { value: T }))
  | { ok: false; error: DiscoveryActionError };

export interface DiscoveryReviewState {
  connection: DiscoveryConnection;
  state: McpDiscoveryState | null;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
}

export interface CreateMcpConnectionInput {
  name: string;
  description?: string;
  serverUrl: string;
  transport?: McpTransportType;
  authType: McpAuthType;
  catalogueId?: string;
  expectedListingDigest?: string;
  scope?: string;
  headers?: Record<string, string>;
  token?: string;
  includeTools?: string[];
}
