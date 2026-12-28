import type {
  CurlDetectedAuth,
  HttpAuthType,
  HttpConnectionAuthInput,
  HttpConnectionDependencies,
  HttpConnectionPayload,
  HttpConnectionTestProof,
  HttpConnectionTestResult,
  HttpConnectionView,
  HttpToolRisk,
} from "./types";

export type AuthSecretMode = "inline" | "secret_ref";

export interface AuthHeaderRow {
  id: string;
  name: string;
  value: string;
  secretRefId: string;
  mode: AuthSecretMode;
}

export interface AuthFormState {
  authType: HttpAuthType;
  secretMode: AuthSecretMode;
  secretRefId: string;
  secret: string;
  username: string;
  password: string;
  headerName: string;
  paramName: string;
  location: "header" | "query";
  prefix: string;
  headers: AuthHeaderRow[];
}

export interface ConnectionFormState {
  name: string;
  baseUrl: string;
  healthPath: string;
  authType: HttpAuthType;
  auth: AuthFormState;
  keepExistingAuth: boolean;
}

export const AUTH_TYPE_OPTIONS: ReadonlyArray<{ value: HttpAuthType; label: string }> = [
  { value: "none", label: "No authentication" },
  { value: "bearer", label: "Bearer token" },
  { value: "api_key", label: "API key" },
  { value: "basic", label: "Basic" },
  { value: "custom_headers", label: "Custom headers" },
];

export const HTTP_CONNECTION_SIGNING_NOTICE =
  "HMAC request signing is configured per HTTP action (signingSecretRef), not as connection authentication: the Agent Server HTTP connection API accepts only none, bearer, API key, basic, and custom headers, and rejects x-signature and x-timestamp as protected headers. Configure signing in the HTTP action editor; adding signing to connection auth requires a new connection auth contract on Agent Server.";

export const CONTEXT_FIELD_LABELS: Record<string, string> = {
  tenantId: "Tenant",
  runId: "Run",
  callId: "Tool call",
  principalId: "Principal",
};

const PROTECTED_OR_DENIED_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "host",
  "content-length",
  "transfer-encoding",
  "connection",
  "x-forwarded-for",
  "x-forwarded-host",
  "x-real-ip",
  "x-signature",
  "x-timestamp",
  "x-run-id",
  "x-tenant-id",
  "x-tool-call-id",
]);

const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const CONTEXT_LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

let rowCounter = 0;

export function nextHttpToolsRowId(prefix = "row"): string {
  rowCounter += 1;
  return `${prefix}-${rowCounter}`;
}

export function emptyAuthHeaderRow(): AuthHeaderRow {
  return {
    id: nextHttpToolsRowId("header"),
    name: "",
    value: "",
    secretRefId: "",
    mode: "inline",
  };
}

export function createAuthForm(
  authType: HttpAuthType = "none",
  existing?: HttpConnectionView | null,
): AuthFormState {
  const config = existing?.authConfig ?? {};
  const headerRefs = config.headerSecretRefs ?? {};
  const headerNames = new Set<string>([
    ...(config.headerNames ?? []),
    ...Object.keys(headerRefs),
  ]);
  const headers: AuthHeaderRow[] =
    headerNames.size > 0
      ? [...headerNames].map((name) => {
          const ref = headerRefs[name];
          return {
            id: nextHttpToolsRowId("header"),
            name,
            value: "",
            secretRefId: typeof ref === "string" ? ref : "",
            mode: ref ? "secret_ref" : "inline",
          };
        })
      : [emptyAuthHeaderRow()];
  const secretRefId = existing?.secretRefId ?? "";
  return {
    authType,
    secretMode: secretRefId ? "secret_ref" : "inline",
    secretRefId,
    secret: "",
    username: config.username ?? "",
    password: "",
    headerName: config.headerName ?? "",
    paramName: config.paramName ?? "",
    location: config.location ?? "header",
    prefix: config.prefix ? config.prefix.trim() : "",
    headers,
  };
}

export function emptyConnectionForm(): ConnectionFormState {
  return {
    name: "",
    baseUrl: "",
    healthPath: "",
    authType: "none",
    auth: createAuthForm("none"),
    keepExistingAuth: false,
  };
}

export function connectionFormFromView(view: HttpConnectionView): ConnectionFormState {
  return {
    name: view.name,
    baseUrl: view.baseUrl,
    healthPath: view.healthPath ?? "",
    authType: view.authType,
    auth: createAuthForm(view.authType, view),
    keepExistingAuth: true,
  };
}

/** Remove write-only credential values while keeping non-secret metadata. */
export function stripAuthSecrets(form: AuthFormState): AuthFormState {
  return {
    ...form,
    secret: "",
    password: "",
    headers: form.headers.map((row) => ({ ...row, value: "" })),
  };
}

export function stripConnectionFormSecrets(form: ConnectionFormState): ConnectionFormState {
  return {
    ...form,
    auth: stripAuthSecrets(form.auth),
  };
}

function hasControlChars(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0 || code === 10 || code === 13) return true;
  }
  return false;
}

function validateHeaderToken(value: string): boolean {
  return HEADER_NAME_RE.test(value) && !hasControlChars(value);
}

function validateBaseUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return "Base URL is required.";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return "Enter a valid URL.";
  }
  if (parsed.username || parsed.password) return "Remove credentials from the URL.";
  if (parsed.protocol === "https:") return null;
  if (parsed.protocol === "http:" && CONTEXT_LOOPBACK.has(parsed.hostname.toLowerCase())) return null;
  return "Use https, or http for a loopback host.";
}

export function validateAuthForm(auth: AuthFormState): Record<string, string> {
  const errors: Record<string, string> = {};
  if (auth.authType === "none") return errors;

  if (auth.authType === "bearer") {
    if (auth.secretMode === "secret_ref") {
      if (!auth.secretRefId.trim()) errors.secretRefId = "Secret reference is required.";
    } else if (auth.secret.length === 0) {
      errors.secret = "Token is required.";
    }
    if (auth.headerName.trim()) {
      if (!validateHeaderToken(auth.headerName.trim())) errors.headerName = "Invalid header name.";
      else if (PROTECTED_OR_DENIED_HEADERS.has(auth.headerName.trim().toLowerCase()) && auth.headerName.trim().toLowerCase() !== "authorization") {
        errors.headerName = "Header is protected.";
      }
    }
    if (hasControlChars(auth.prefix)) errors.prefix = "Prefix contains invalid characters.";
    return errors;
  }

  if (auth.authType === "api_key") {
    if (auth.location === "header") {
      if (!auth.headerName.trim()) errors.headerName = "Header name is required.";
      else if (!validateHeaderToken(auth.headerName.trim())) errors.headerName = "Invalid header name.";
      else if (
        PROTECTED_OR_DENIED_HEADERS.has(auth.headerName.trim().toLowerCase()) &&
        auth.headerName.trim().toLowerCase() !== "authorization"
      ) {
        errors.headerName = "Header is protected.";
      }
    } else if (!auth.paramName.trim() || /\s/.test(auth.paramName) || hasControlChars(auth.paramName)) {
      errors.paramName = "Query parameter name is required.";
    }
    if (auth.secretMode === "secret_ref") {
      if (!auth.secretRefId.trim()) errors.secretRefId = "Secret reference is required.";
    } else if (auth.secret.length === 0) {
      errors.secret = "API key is required.";
    }
    return errors;
  }

  if (auth.authType === "basic") {
    if (!auth.username) errors.username = "Username is required.";
    else if (auth.username.includes(":") || hasControlChars(auth.username)) {
      errors.username = "Username cannot contain a colon or control characters.";
    }
    if (auth.secretMode === "secret_ref") {
      if (!auth.secretRefId.trim()) errors.secretRefId = "Secret reference is required.";
    } else if (auth.password.length === 0) {
      errors.password = "Password is required.";
    }
    return errors;
  }

  // custom_headers
  const rows = auth.headers.filter((row) => row.name.trim().length > 0 || row.value.length > 0 || row.secretRefId.trim().length > 0);
  if (rows.length === 0) {
    errors.headers = "Add at least one header.";
    return errors;
  }
  const seen = new Set<string>();
  for (const row of rows) {
    const name = row.name.trim();
    if (!name) {
      errors[`header:${row.id}:name`] = "Header name is required.";
    } else if (!validateHeaderToken(name)) {
      errors[`header:${row.id}:name`] = "Invalid header name.";
    } else if (PROTECTED_OR_DENIED_HEADERS.has(name.toLowerCase())) {
      errors[`header:${row.id}:name`] = "Header is protected.";
    } else if (seen.has(name.toLowerCase())) {
      errors[`header:${row.id}:name`] = "Duplicate header.";
    } else {
      seen.add(name.toLowerCase());
    }
    if (row.mode === "secret_ref") {
      if (!row.secretRefId.trim()) errors[`header:${row.id}:secret`] = "Secret reference is required.";
    } else if (row.value.length === 0) {
      errors[`header:${row.id}:secret`] = "Header value is required.";
    } else if (hasControlChars(row.value)) {
      errors[`header:${row.id}:secret`] = "Value contains invalid characters.";
    }
  }
  return errors;
}

export function validateConnectionForm(
  form: ConnectionFormState,
  options: { editing?: boolean; keepExistingAuth?: boolean } = {},
): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = form.name.trim();
  if (!name) errors.name = "Connection name is required.";
  else if (name.length > 200) errors.name = "Connection name is too long.";
  const urlError = validateBaseUrl(form.baseUrl);
  if (urlError) errors.baseUrl = urlError;
  const health = form.healthPath.trim();
  if (health && !health.startsWith("/")) errors.healthPath = "Health path must start with /.";
  if (hasControlChars(health)) errors.healthPath = "Health path contains invalid characters.";
  const keepAuth = options.editing === true && (options.keepExistingAuth ?? form.keepExistingAuth);
  if (!keepAuth) {
    const authErrors = validateAuthForm(form.auth);
    for (const [key, message] of Object.entries(authErrors)) {
      errors[key.startsWith("header:") ? key : `auth.${key}`] = message;
    }
  }
  return errors;
}

export function buildConnectionAuthPayload(auth: AuthFormState): HttpConnectionAuthInput {
  if (auth.authType === "none") return { authType: "none" };
  if (auth.authType === "bearer") {
    return {
      authType: "bearer",
      ...(auth.secretMode === "secret_ref"
        ? { secretRefId: auth.secretRefId.trim() }
        : { secret: auth.secret }),
      ...(auth.headerName.trim() ? { headerName: auth.headerName.trim() } : {}),
      ...(auth.prefix.trim() ? { prefix: auth.prefix.trim() } : {}),
    };
  }
  if (auth.authType === "api_key") {
    return {
      authType: "api_key",
      location: auth.location,
      ...(auth.location === "header"
        ? { headerName: auth.headerName.trim() }
        : { paramName: auth.paramName.trim() }),
      ...(auth.secretMode === "secret_ref"
        ? { secretRefId: auth.secretRefId.trim() }
        : { secret: auth.secret }),
    };
  }
  if (auth.authType === "basic") {
    return {
      authType: "basic",
      username: auth.username,
      ...(auth.secretMode === "secret_ref"
        ? { secretRefId: auth.secretRefId.trim() }
        : { password: auth.password }),
    };
  }
  const headers: Record<string, string> = {};
  const headerSecretRefs: Record<string, string> = {};
  for (const row of auth.headers) {
    const name = row.name.trim();
    if (!name) continue;
    if (row.mode === "secret_ref") headerSecretRefs[name] = row.secretRefId.trim();
    else headers[name] = row.value;
  }
  return {
    authType: "custom_headers",
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(Object.keys(headerSecretRefs).length > 0 ? { headerSecretRefs } : {}),
  };
}

export function buildConnectionPayload(
  form: ConnectionFormState,
  options: { includeAuth?: boolean } = {},
): HttpConnectionPayload {
  const includeAuth = options.includeAuth ?? !form.keepExistingAuth;
  return {
    name: form.name.trim(),
    baseUrl: form.baseUrl.trim(),
    healthPath: form.healthPath.trim() || null,
    ...(includeAuth ? { auth: buildConnectionAuthPayload(form.auth) } : {}),
  };
}

export function validateConnectionTestPath(path: string): string | null {
  const trimmed = path.trim();
  if (!trimmed) return null;
  if (hasControlChars(trimmed)) return "Test path contains invalid characters.";
  if (!trimmed.startsWith("/")) {
    return "Test path must start with / and stay on the connection origin.";
  }
  if (trimmed.startsWith("//")) return "Test path must stay on the connection origin.";
  if (/\s/.test(trimmed)) return "Test path cannot contain whitespace.";
  return null;
}

export function suggestedConnectionFromCurl(
  base: ConnectionFormState,
  detectedAuth: readonly CurlDetectedAuth[],
  previewUrl?: string | null,
): ConnectionFormState {
  const next = stripConnectionFormSecrets({ ...base, auth: { ...base.auth } });
  if (!next.baseUrl.trim() && previewUrl) {
    try {
      next.baseUrl = new URL(previewUrl).origin;
    } catch {
      // Leave the base URL blank when the preview URL cannot be parsed.
    }
  }
  const first = detectedAuth[0];
  if (!first) return next;
  if (first.type === "bearer") {
    next.authType = "bearer";
    next.auth = {
      ...createAuthForm("bearer"),
      secretMode: "inline",
      headerName: first.name && first.name.toLowerCase() !== "authorization" ? first.name : "",
      prefix: first.prefix ? first.prefix.trim() : "",
    };
  } else if (first.type === "basic") {
    next.authType = "basic";
    next.auth = {
      ...createAuthForm("basic"),
      secretMode: "inline",
      username: first.username ?? "",
    };
  } else if (first.type === "api_key") {
    const query = first.location === "query";
    next.authType = "api_key";
    next.auth = {
      ...createAuthForm("api_key"),
      secretMode: "inline",
      location: query ? "query" : "header",
      headerName: query ? "" : first.name,
      paramName: query ? first.name : "",
    };
  } else if (first.name.toLowerCase() === "authorization") {
    next.authType = "bearer";
    next.auth = {
      ...createAuthForm("bearer"),
      secretMode: "inline",
      headerName: "Authorization",
      prefix: "Bearer",
    };
  }
  return next;
}

export interface TestOutcomeGuidanceInput {
  mode: "preview" | "live";
  ok: boolean;
  risk: HttpToolRisk;
  errorCode?: string | null;
  statusCode?: number | null;
}

export interface TestOutcomeGuidance {
  uncertainWrite: boolean;
  title: string;
  message: string;
}

const UNCERTAIN_WRITE_ERROR_CODES = new Set([
  "HTTP_TIMEOUT",
  "HTTP_ABORTED",
  "HTTP_NETWORK_ERROR",
  "HTTP_MALFORMED_RESPONSE",
  "HTTP_RESPONSE_TOO_LARGE",
]);

export function isUncertainWriteError(
  code: string | null | undefined,
  statusCode?: number | null,
): boolean {
  const normalized = (code ?? "").trim().toUpperCase();
  if (UNCERTAIN_WRITE_ERROR_CODES.has(normalized)) return true;
  if (normalized === "HTTP_408" || normalized === "HTTP_429" || /^HTTP_5\d\d$/.test(normalized)) {
    return true;
  }
  return statusCode !== null && statusCode !== undefined && statusCode >= 500;
}

export function testOutcomeGuidance(
  input: TestOutcomeGuidanceInput,
): TestOutcomeGuidance | null {
  if (input.mode !== "live" || input.ok) return null;
  const code = (input.errorCode ?? "").trim().toUpperCase();
  if (input.risk !== "read" && isUncertainWriteError(code, input.statusCode)) {
    return {
      uncertainWrite: true,
      title: "Write outcome uncertain",
      message:
        "The request may have reached the destination before timing out or failing. Do not retry automatically: verify whether the change exists at the destination and reconcile before sending another live write.",
    };
  }
  if (code === "HTTP_TIMEOUT" || code === "HTTP_ABORTED" || code === "HTTP_NETWORK_ERROR") {
    return {
      uncertainWrite: false,
      title: "Request did not complete",
      message:
        "The live request timed out or was interrupted before a complete response was received. Review the diagnostics before running it again.",
    };
  }
  return null;
}

export function buildRotateRequest(
  auth: AuthFormState,
  testPath = "",
): { auth: HttpConnectionAuthInput; testPath?: string } {
  return {
    auth: buildConnectionAuthPayload(auth),
    ...(testPath.trim() ? { testPath: testPath.trim() } : {}),
  };
}

export function verificationLabel(view: HttpConnectionView): string {
  if (view.status === "disabled" || view.verificationState === "disabled") return "Disabled";
  if (view.status === "needs_auth" || view.verificationState === "authentication_required") return "Needs auth";
  if (view.status === "error") return "Error";
  if (view.verificationState === "verified") {
    if (view.testProof === "authenticated") return "Authenticated";
    if (view.testProof === "reachability") return "Reachable";
    return "Verified";
  }
  if (view.verificationState === "unverified") return "Unverified";
  return "Saved";
}

export function verificationTone(view: HttpConnectionView): "success" | "warning" | "danger" | "neutral" | "info" {
  if (view.status === "disabled" || view.verificationState === "disabled") return "neutral";
  if (view.status === "needs_auth" || view.status === "error" || view.verificationState === "authentication_required") {
    return "danger";
  }
  if (view.verificationState === "verified") return "success";
  if (view.verificationState === "unverified") return "warning";
  return "neutral";
}

export function proofLabel(proof: HttpConnectionTestProof): string {
  if (proof === "authenticated") return "Authenticated";
  if (proof === "reachability") return "Reachable";
  return "Not verified";
}

export function connectionAuthSummary(view: HttpConnectionView): string {
  if (view.authType === "none") return "No authentication";
  if (view.authType === "bearer") {
    const header =
      view.authConfig.headerName && view.authConfig.headerName.toLowerCase() !== "authorization"
        ? ` · ${view.authConfig.headerName}`
        : "";
    const prefix = view.authConfig.prefix ? ` · prefix ${view.authConfig.prefix.trim()}` : "";
    return `Bearer${header}${prefix}`;
  }
  if (view.authType === "api_key") {
    const target =
      view.authConfig.location === "query"
        ? `query ${view.authConfig.paramName ?? "key"}`
        : `header ${view.authConfig.headerName ?? "key"}`;
    return `API key · ${target}`;
  }
  if (view.authType === "basic") {
    return `Basic · ${view.authConfig.username || "username saved"}`;
  }
  const names = [
    ...(view.authConfig.headerNames ?? []),
    ...Object.keys(view.authConfig.headerSecretRefs ?? {}),
  ];
  const unique = [...new Set(names)];
  return unique.length > 0 ? `Headers · ${unique.join(", ")}` : "Custom headers";
}

export function testResultSummary(result: HttpConnectionTestResult): {
  label: string;
  tone: "success" | "warning" | "danger" | "neutral" | "info";
  message: string;
} {
  const message = redactSensitiveText(result.message);
  if (!result.ok) {
    if (result.status === "needs_auth" || result.verificationState === "authentication_required") {
      return { label: "Authentication failed", tone: "danger", message };
    }
    return { label: "Test failed", tone: "danger", message };
  }
  if (result.proof === "authenticated") {
    return { label: "Authenticated access verified", tone: "success", message };
  }
  if (result.proof === "reachability") {
    return { label: "Reachable · authentication not verified", tone: "info", message };
  }
  return { label: "No endpoint tested", tone: "neutral", message };
}

export function dependenciesSummary(dependencies: HttpConnectionDependencies | null): {
  toolCount: number;
  agentCount: number;
  deploymentCount: number;
  hasReferences: boolean;
  disableInsteadOfDelete: boolean;
} {
  const toolCount = dependencies?.tools.length ?? 0;
  const agentCount = dependencies?.agents.length ?? 0;
  const deploymentCount = dependencies?.deployments.length ?? 0;
  return {
    toolCount,
    agentCount,
    deploymentCount,
    hasReferences: toolCount + agentCount + deploymentCount > 0,
    disableInsteadOfDelete: toolCount > 0,
  };
}

/** Redact credential-shaped text before showing errors or diagnostics. */
export function redactSensitiveText(value: string): string {
  let out = value;
  out = out.replace(/(authorization\s*[:=]\s*)(bearer|basic|token)\s+[^\s"',}]+/gi, "$1$2 [REDACTED]");
  out = out.replace(/((?:--?user|-u)\s+["']?)[^:\s"']+:[^\s"']+/gi, "$1[REDACTED]");
  out = out.replace(
    /((?:api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret|password|secret|token)\s*[=:]\s*["']?)[^\s&"',}\]]+/gi,
    "$1[REDACTED]",
  );
  out = out.replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, "$1[REDACTED]@");
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]");
  return out;
}
