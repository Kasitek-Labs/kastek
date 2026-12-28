export type HttpToolsMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface HttpToolsRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export type HttpToolsRequest = <T>(
  method: HttpToolsMethod,
  path: string,
  body?: unknown,
  options?: HttpToolsRequestOptions,
) => Promise<T>;

export type HttpAuthType = "none" | "bearer" | "api_key" | "basic" | "custom_headers";

export type HttpConnectionStatus = "available" | "unavailable" | "needs_auth" | "error" | "disabled";

export type HttpConnectionVerificationState =
  | "saved"
  | "unverified"
  | "verified"
  | "authentication_required"
  | "disabled";

export type HttpConnectionTestProof = "none" | "reachability" | "authenticated";

export interface HttpConnectionAuthConfigView {
  headerName?: string;
  prefix?: string;
  location?: "header" | "query";
  paramName?: string;
  username?: string;
  headerNames?: string[];
  headerSecretRefs?: Record<string, string>;
}

export interface HttpConnectionView {
  id: string;
  tenantId: string;
  projectId: string | null;
  environmentId: string | null;
  name: string;
  baseUrl: string;
  healthPath: string | null;
  authType: HttpAuthType;
  hasAuth: boolean;
  secretRefId: string | null;
  authConfig: HttpConnectionAuthConfigView;
  status: HttpConnectionStatus;
  verificationState: HttpConnectionVerificationState;
  testProof: HttpConnectionTestProof;
  lastHealthAt: string | null;
  lastErrorCode: string | null;
  revision: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface HttpConnectionAuthInput {
  authType?: HttpAuthType;
  secretRefId?: string;
  secret?: string;
  username?: string;
  password?: string;
  headerName?: string;
  paramName?: string;
  location?: "header" | "query";
  prefix?: string;
  headers?: Record<string, string>;
  headerSecretRefs?: Record<string, string>;
}

export interface HttpConnectionPayload {
  name: string;
  baseUrl: string;
  healthPath?: string | null;
  auth?: HttpConnectionAuthInput;
}

export interface HttpConnectionDependencies {
  tools: Array<{ id: string; name: string }>;
  agents: Array<{ id: string; name: string }>;
  deployments: Array<{ id: string; name: string; agentId: string }>;
}

export interface HttpConnectionTestResult {
  ok: boolean;
  status: HttpConnectionStatus;
  verificationState: HttpConnectionVerificationState;
  proof: HttpConnectionTestProof;
  latencyMs: number;
  message: string;
}

export interface HttpConnectionRotateResponse {
  connection: HttpConnectionView;
  rotationId: string;
  credentialVersion: number;
  probed: boolean;
  proof: HttpConnectionTestProof;
}

export interface HttpConnectionDeleteResponse {
  deleted: boolean;
  disabled: boolean;
  references: number;
}

export type HttpToolRisk = "read" | "write" | "destructive" | "external" | "financial" | "admin";

export type HttpActionMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type HttpActionFieldType = "string" | "number" | "integer" | "boolean" | "array" | "object";

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export interface HttpActionInputField {
  name: string;
  type: HttpActionFieldType;
  description?: string;
  required?: boolean;
  default?: JsonValue;
  enum?: JsonValue[];
  properties?: HttpActionInputField[];
  items?: Omit<HttpActionInputField, "name" | "required">;
}

export type HttpContextField = "tenantId" | "runId" | "callId" | "principalId";

export type HttpActionValueSource =
  | { source: "input"; input: string }
  | { source: "fixed"; value: JsonValue }
  | { source: "context"; field: HttpContextField };

export type HttpActionBodySpec =
  | { mode: "none" }
  | { mode: "json"; template?: JsonObject; fields?: Record<string, HttpActionValueSource> }
  | { mode: "form"; fields: Record<string, HttpActionValueSource> };

export interface HttpActionResponseSpec {
  rootPath?: string;
  fields?: Record<string, string>;
  outputSchema?: Record<string, unknown>;
  previewMaxBytes?: number;
}

export interface HttpActionPaginationSpec {
  mode: "cursor";
  cursorParam: string;
  cursorLocation?: "query" | "header";
  nextCursorPath: string;
  itemsPath?: string;
  maxPages?: number;
  maxTotalBytes?: number;
}

export interface HttpActionSourceMeta {
  kind: "manual" | "openapi" | "curl";
  operationId?: string;
  specDigest?: string;
  importedAt?: string;
}

export interface HttpActionSpec {
  method: HttpActionMethod;
  pathTemplate: string;
  inputs: HttpActionInputField[];
  pathParams?: Record<string, HttpActionValueSource>;
  queryParams?: Record<string, HttpActionValueSource>;
  headers?: Record<string, HttpActionValueSource>;
  body?: HttpActionBodySpec;
  response?: HttpActionResponseSpec;
  pagination?: HttpActionPaginationSpec;
  source?: HttpActionSourceMeta;
}

export interface HttpActionDraft {
  name: string;
  description?: string;
  url?: string;
  connectionId?: string;
  risk?: HttpToolRisk;
  requiresApproval?: boolean;
  requiredGrants?: readonly string[];
  timeoutMs?: number;
  maxResponseBytes?: number;
  totalDeadlineMs?: number;
  allowedHosts?: readonly string[];
  approvedOrigin?: string;
  allowPrivateUrls?: boolean;
  idempotencyHeader?: string;
  signingSecretRef?: string;
  retry?: { mode?: "deduplicated" | "manual" | "none"; maxAttempts?: number; backoffMs?: number };
  httpAction: HttpActionSpec;
}

export interface HttpActionValidationIssue {
  fieldPath: string;
  code: string;
  message: string;
}

export interface HttpActionCompiled {
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  risk: HttpToolRisk;
  requiresApproval: boolean;
  httpAction: HttpActionSpec;
  config: Record<string, unknown>;
}

export interface HttpActionValidateResponse {
  valid: boolean;
  inferredPathParams: string[];
  errors: HttpActionValidationIssue[];
  compiled?: HttpActionCompiled;
}

export interface HttpToolCreateResponse {
  id: string;
  versionId: string;
  name: string;
  kind: string;
  version: number;
  projectId?: string | null;
  environmentId?: string | null;
  httpConnectionId?: string | null;
  connection?: HttpConnectionView;
}

export interface HttpToolVersionCreateResponse {
  id: string;
  toolId: string;
  version: number;
}

export interface HttpToolsListResponse {
  tools: HttpToolRecord[];
}

export interface HttpActionMaskedPreview {
  method: HttpActionMethod;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  risk: HttpToolRisk;
  sideEffectWarning: string | null;
}

export interface HttpActionTestResponse {
  ok: boolean;
  mode: "preview" | "live";
  confirmationRequired?: boolean;
  errors?: HttpActionValidationIssue[];
  maskedRequest: HttpActionMaskedPreview | null;
  statusCode: number | null;
  durationMs: number;
  rawPreview: string | null;
  projectedOutput: JsonValue | null;
  outputValid: boolean | null;
  outputErrors: string[];
  error?: { code: string; message: string };
}

export interface HttpToolRecord {
  id: string;
  name: string;
  kind: string;
  schema?: Record<string, unknown>;
  config?: Record<string, unknown>;
  latest_version?: number | null;
  httpConnectionId?: string | null;
}

export interface HttpToolVersion {
  id: string;
  version: number;
  schema: Record<string, unknown>;
  config: Record<string, unknown>;
  config_hash?: string;
  published?: boolean;
  created_at?: string;
}

export interface HttpToolDetailResponse {
  tool: {
    id: string;
    name: string;
    kind: string;
    schema: Record<string, unknown>;
    config: Record<string, unknown>;
    httpConnectionId?: string | null;
  };
  versions: HttpToolVersion[];
}

export interface HttpToolsCapabilitiesBlock {
  httpConnections?: boolean;
  httpActionBuilder?: boolean;
  httpImporters?: string[];
  mcpCatalogueSearch?: boolean;
  builtinMetadata?: boolean;
}

export interface HttpCapabilitiesResponse {
  serverVersion?: string;
  apiVersion?: string;
  tools?: HttpToolsCapabilitiesBlock;
}

export interface OpenApiUnsupportedSecurityScheme {
  name: string;
  type: string;
  reason: string;
  description?: string;
}

export interface OpenApiSupportedSecurityScheme {
  name: string;
  type: "http" | "apiKey";
  scheme?: "bearer" | "basic";
  location?: "header" | "query";
  paramName?: string;
  bearerFormat?: string;
  description?: string;
}

export interface OpenApiUnresolvedMapping {
  location: "path" | "query" | "header" | "cookie" | "body" | "parameter" | "response";
  name: string;
  required: boolean;
  reason: string;
  message: string;
}

export interface OpenApiImportWarning {
  code: string;
  message: string;
  fieldPath?: string;
  operationId?: string;
}

export interface OpenApiNameCollision {
  name: string;
  reason: "within_spec" | "existing_tool";
  operationIds?: string[];
  count?: number;
  existingToolId?: string;
  existingToolName?: string;
}

export interface OpenApiImportedOperation {
  name: string;
  baseName: string;
  operationId?: string;
  method: HttpActionMethod;
  path: string;
  url: string;
  summary?: string;
  description: string;
  tags: string[];
  primaryTag: string;
  deprecated: boolean;
  risk: HttpToolRisk;
  requiresApproval: boolean;
  selectedByDefault: boolean;
  unresolvedMappings: OpenApiUnresolvedMapping[];
  warnings: OpenApiImportWarning[];
  draft: HttpActionSpec;
}

export interface OpenApiTagGroup {
  tag: string;
  operations: OpenApiImportedOperation[];
}

export interface OpenApiImportDiffEntry {
  toolId?: string;
  name: string;
  operationId?: string;
  changes?: string[];
}

export interface OpenApiImportDiff {
  additions: OpenApiImportDiffEntry[];
  edits: OpenApiImportDiffEntry[];
  removals: OpenApiImportDiffEntry[];
  unchanged: OpenApiImportDiffEntry[];
}

export interface OpenApiImportPreviewResponse {
  openapiVersion: string;
  title?: string;
  specVersion?: string;
  specDigest: string;
  servers: Array<{ url: string; rawUrl: string; description?: string }>;
  supportedSecuritySchemes: OpenApiSupportedSecurityScheme[];
  unsupportedSecuritySchemes: OpenApiUnsupportedSecurityScheme[];
  totalOperations: number;
  operations: OpenApiImportedOperation[];
  groupsByTag: OpenApiTagGroup[];
  nameCollisions: OpenApiNameCollision[];
  warnings: OpenApiImportWarning[];
  diff?: OpenApiImportDiff;
}

export interface CurlDetectedAuth {
  type: "bearer" | "basic" | "api_key" | "custom";
  location: "header" | "query" | "flag" | "url";
  name: string;
  username?: string;
  prefix?: string;
  secretRedacted: true;
}

export interface CurlMaskedRequest {
  method: HttpActionMethod;
  url: string;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
  bodyMode: "none" | "json" | "form";
  body?: Record<string, unknown> | string;
}

export interface CurlPathLiteral {
  index: number;
  value: string;
  suggestedName: string;
}

export interface CurlRemainingLiterals {
  pathSegments: CurlPathLiteral[];
  queryParams: Record<string, string>;
  headers: Record<string, string>;
  bodyFields: Record<string, unknown>;
}

export interface CurlImportWarning {
  code: string;
  message: string;
}

export interface CurlImportPreviewResponse {
  name: string;
  description: string;
  url: string;
  draft: HttpActionSpec;
  inputSchema: Record<string, unknown>;
  risk: HttpToolRisk;
  requiresApproval: boolean;
  detectedAuth: CurlDetectedAuth[];
  maskedRequest: CurlMaskedRequest;
  remainingLiterals: CurlRemainingLiterals;
  warnings: CurlImportWarning[];
}

export interface CurlPromotion {
  location: "path" | "query" | "header" | "body";
  key: string;
  inputName?: string;
  required?: boolean;
}

export interface ImportCommitOperation {
  name: string;
  description?: string;
  httpAction: HttpActionSpec;
  risk?: HttpToolRisk;
  retry?: { mode?: "deduplicated" | "manual" | "none"; maxAttempts?: number; backoffMs?: number };
  idempotencyHeader?: string;
  outputSchema?: Record<string, unknown>;
  url?: string;
  allowedHosts?: readonly string[];
  signingSecretRef?: string;
}

export interface ImportCommitRequest {
  connectionId?: string;
  connection?: HttpConnectionPayload;
  operations: ImportCommitOperation[];
}

export interface ImportCommitResponse {
  connection?: HttpConnectionView;
  connectionId: string | null;
  created: Array<{ id: string; versionId: string; name: string; version: number }>;
  updated: Array<{ id: string; versionId: string; name: string; version: number }>;
}

export interface SecretRefView {
  id: string;
  name: string;
  provider: string;
  reference: string;
  resolverId?: string | null;
  projectId?: string | null;
  environmentId?: string | null;
  created_at?: string | null;
}

export type SecretRefProvider = "env" | "file" | "vault";

export interface SecretRefCreatePayload {
  name: string;
  provider: SecretRefProvider;
  reference: string;
}

export interface HttpToolsCapabilitiesState {
  loaded: boolean;
  serverVersion: string | null;
  apiVersion: string | null;
  httpConnections: boolean;
  httpActionBuilder: boolean;
  openapiImporter: boolean;
  curlImporter: boolean;
  raw: HttpToolsCapabilitiesBlock | null;
}
