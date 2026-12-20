import type {
  DirectBaseline,
  DirectCapabilities,
  DirectCompareOutput,
  DirectConnection,
  DirectResultDetail,
  DirectResultEntry,
  DirectSuiteDetail,
  DirectSuiteEntry,
  DirectTargetEntry,
} from "./types";

export const DIRECT_CONNECTIONS_KEY = "spectra.directConnections.v1";
export const ACTIVE_DIRECT_KEY = "spectra.activeDirect.v1";
export const SUPPORTED_DIRECT_API_VERSION = "1.0";
export const REQUIRED_DIRECT_CAPABILITIES = ["workspace", "suites", "targets", "runs", "results", "baselines", "compare"] as const;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class DirectError extends Error {
  code: string;
  status?: number;
  issues?: Array<{ path?: string; message: string }>;
  payload?: Record<string, unknown>;
  constructor(
    code: string,
    message: string,
    detail: { status?: number; issues?: Array<{ path?: string; message: string }>; payload?: Record<string, unknown> } = {},
  ) {
    super(message);
    this.name = "DirectError";
    this.code = code;
    this.status = detail.status;
    this.issues = detail.issues;
    this.payload = detail.payload;
  }
}

export function browserStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Normalize a self-hosted server base URL. Only plain HTTP(S) origins and
 * optional base paths are accepted: no credentials, query strings or
 * fragments, so the URL can be stored as non-secret connection metadata.
 */
export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new DirectError("invalid_url", "Enter the URL of your self-hosted evals server");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new DirectError("invalid_url", "Server URL is not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new DirectError("invalid_url", "Server URL must start with http:// or https://");
  }
  if (url.username || url.password) {
    throw new DirectError("invalid_url", "Put credentials in the token field, not in the server URL");
  }
  if (url.search || url.hash) {
    throw new DirectError("invalid_url", "Server URL must not contain a query string or fragment");
  }
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new DirectError("insecure_url", "Use HTTPS for a remote self-hosted server");
  }
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

export function directServerLabel(baseUrl: string): string {
  try {
    const url = new URL(baseUrl);
    return url.host;
  } catch {
    return baseUrl;
  }
}

export function loadDirectConnections(storage: StorageLike | null = browserStorage()): DirectConnection[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(DIRECT_CONNECTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: DirectConnection[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (
        typeof record.id !== "string" ||
        typeof record.name !== "string" ||
        typeof record.baseUrl !== "string" ||
        typeof record.apiVersion !== "string" ||
        typeof record.capabilities !== "object" ||
        !Array.isArray(record.capabilities)
      ) {
        continue;
      }
      // Never restore token-like fields from storage.
      result.push({
        id: record.id,
        name: record.name,
        baseUrl: record.baseUrl,
        apiVersion: record.apiVersion,
        serverVersion: typeof record.serverVersion === "string" ? record.serverVersion : "",
        workspaceName: typeof record.workspaceName === "string" ? record.workspaceName : "Local workspace",
        capabilities: (record.capabilities as unknown[]).filter((value): value is string => typeof value === "string"),
        lastConnectedAt: typeof record.lastConnectedAt === "string" ? record.lastConnectedAt : "",
      });
    }
    return result;
  } catch {
    return [];
  }
}

export function saveDirectConnections(connections: DirectConnection[], storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(DIRECT_CONNECTIONS_KEY, JSON.stringify(connections));
  } catch {
    // Storage unavailable; the connection still works in this tab.
  }
}

export function upsertDirectConnection(connection: DirectConnection, storage: StorageLike | null = browserStorage()): DirectConnection[] {
  const existing = loadDirectConnections(storage).filter((item) => item.id !== connection.id);
  const next = [connection, ...existing].sort((a, b) => (b.lastConnectedAt || "").localeCompare(a.lastConnectedAt || ""));
  saveDirectConnections(next, storage);
  return next;
}

export function removeDirectConnection(id: string, storage: StorageLike | null = browserStorage()): DirectConnection[] {
  const next = loadDirectConnections(storage).filter((item) => item.id !== id);
  saveDirectConnections(next, storage);
  return next;
}

export function getActiveDirectId(storage: StorageLike | null = browserStorage()): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(ACTIVE_DIRECT_KEY);
  } catch {
    return null;
  }
}

export function setActiveDirectId(id: string | null, storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    if (id) storage.setItem(ACTIVE_DIRECT_KEY, id);
    else storage.removeItem(ACTIVE_DIRECT_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Direct-server bearer tokens are held in module memory only. They are never
 * written to localStorage, sessionStorage, cookies or URL state, so a reload
 * requires an explicit reconnect and disconnect drops the token immediately.
 */
const directTokens = new Map<string, string>();

export function setDirectToken(connectionId: string, token: string): void {
  if (token) directTokens.set(connectionId, token);
  else directTokens.delete(connectionId);
}

export function getDirectToken(connectionId: string): string | null {
  return directTokens.get(connectionId) ?? null;
}

export function clearDirectToken(connectionId: string): void {
  directTokens.delete(connectionId);
}

export function clearAllDirectTokens(): void {
  directTokens.clear();
}

export interface DirectRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  method?: string;
  body?: unknown;
}

function sanitizeToken(token: string): string {
  const trimmed = token.trim();
  if (/[\r\n]/.test(trimmed)) throw new DirectError("invalid_token", "API token must be a single line");
  return trimmed;
}

export async function directRequest<T>(
  connection: Pick<DirectConnection, "baseUrl">,
  token: string | null,
  path: string,
  options: DirectRequestOptions = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = { accept: "application/json" };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const cleanToken = token ? sanitizeToken(token) : "";
  if (cleanToken) headers.authorization = `Bearer ${cleanToken}`;
  let response: Response;
  try {
    response = await fetchImpl(`${connection.baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      // Never send hosted cookies to a user-controlled server.
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    const detail = error instanceof Error ? `${error.name} ${error.message}`.toLowerCase() : "";
    if (/local network|private network|permission|blocked/.test(detail)) {
      throw new DirectError(
        "local_network_denied",
        "The browser blocked local network access to this self-hosted server. Allow local network access for this page in site settings (or use HTTPS), then retry the connection.",
      );
    }
    throw new DirectError(
      "network",
      "Could not reach the self-hosted server. Check that it is running, that this page is allowed in EVALS_CORS_ORIGINS, and allow local network permission if the browser prompted for it, then retry.",
    );
  }
  if (!response.ok) {
    let code = `HTTP_${response.status}`;
    let message = `Self-hosted server returned ${response.status}`;
    let issues: Array<{ path?: string; message: string }> | undefined;
    let payload: Record<string, unknown> | undefined;
    try {
      const body = (await response.json()) as {
        error?: string | { message?: string; code?: string; issues?: Array<{ path?: string; message?: string } | string> };
        code?: string;
        issues?: Array<{ path?: string; message?: string } | string>;
        [key: string]: unknown;
      };
      payload = body as Record<string, unknown>;
      if (typeof body.error === "string") message = body.error;
      else if (body.error?.message) message = body.error.message;
      if (body.error && typeof body.error === "object" && body.error.code) code = body.error.code;
      else if (typeof body.code === "string") code = body.code;
      const rawIssues = body.issues ?? (body.error && typeof body.error === "object" ? body.error.issues : undefined);
      if (Array.isArray(rawIssues)) {
        issues = rawIssues.map((issue) =>
          typeof issue === "string"
            ? { message: issue }
            : { ...(issue?.path ? { path: String(issue.path) } : {}), message: String(issue?.message ?? "Invalid value") },
        );
      }
    } catch {
      // Keep generic message.
    }
    if (response.status === 401 || response.status === 403) {
      throw new DirectError("unauthorized", "The self-hosted server rejected these credentials. Reconnect with a valid API token.", {
        status: response.status,
        ...(payload ? { payload } : {}),
      });
    }
    throw new DirectError(code, message, { status: response.status, ...(issues ? { issues } : {}), ...(payload ? { payload } : {}) });
  }
  return (await response.json()) as T;
}

export interface DirectTestResult {
  connection: DirectConnection;
  token: string;
  capabilities: DirectCapabilities;
  workspaceName: string;
}

export async function testDirectConnection(
  input: { name?: string; baseUrl: string; token: string },
  options: { fetchImpl?: typeof fetch; now?: () => Date } = {},
): Promise<DirectTestResult> {
  const baseUrl = normalizeServerUrl(input.baseUrl);
  const token = sanitizeToken(input.token ?? "");
  const probe = { baseUrl };
  const capabilities = await directRequest<DirectCapabilities>(probe, token || null, "/api/capabilities", { fetchImpl: options.fetchImpl });
  if (!capabilities || typeof capabilities !== "object") {
    throw new DirectError("invalid_server", "Server did not return evals capabilities");
  }
  if (capabilities.apiVersion !== SUPPORTED_DIRECT_API_VERSION) {
    throw new DirectError(
      "unsupported_version",
      `Unsupported evals API version ${String(capabilities.apiVersion ?? "unknown")}. This client supports API version ${SUPPORTED_DIRECT_API_VERSION}.`,
    );
  }
  if (capabilities.directBrowserAccess === false) {
    throw new DirectError("unsupported_capability", "This server disables direct browser access");
  }
  const granted = new Set(Array.isArray(capabilities.capabilities) ? capabilities.capabilities : []);
  const missing = REQUIRED_DIRECT_CAPABILITIES.filter((capability) => !granted.has(capability));
  if (missing.length > 0) {
    throw new DirectError("unsupported_capability", `Server is missing required capabilities: ${missing.join(", ")}`);
  }
  const workspace = await directRequest<{ workspace?: { name?: string } }>(probe, token || null, "/api/workspace", { fetchImpl: options.fetchImpl });
  const workspaceName = typeof workspace?.workspace?.name === "string" ? workspace.workspace.name : "Local workspace";
  const host = directServerLabel(baseUrl);
  const name = input.name?.trim() ? input.name.trim().slice(0, 80) : host;
  const connection: DirectConnection = {
    id: baseUrl,
    name,
    baseUrl,
    apiVersion: capabilities.apiVersion,
    serverVersion: typeof capabilities.serverVersion === "string" ? capabilities.serverVersion : "",
    workspaceName,
    capabilities: [...granted].sort(),
    lastConnectedAt: (options.now ? options.now() : new Date()).toISOString(),
  };
  return { connection, token, capabilities, workspaceName };
}

export const directApi = {
  capabilities: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<DirectCapabilities>(connection, token, "/api/capabilities", options),
  suites: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<{ suites: DirectSuiteEntry[] }>(connection, token, "/api/suites?enriched=1", options),
  suite: (connection: DirectConnection, token: string, suiteId: string, options?: DirectRequestOptions) =>
    directRequest<DirectSuiteDetail>(connection, token, `/api/suites/${encodeURIComponent(suiteId)}`, options),
  createSuite: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/suites", { method: "POST", body }),
  updateSuite: (connection: DirectConnection, token: string, suiteId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/suites/${encodeURIComponent(suiteId)}`, { method: "PUT", body }),
  planSuite: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/suites/plan", { method: "POST", body }),
  suiteRevisions: (connection: DirectConnection, token: string, suiteId: string, options?: DirectRequestOptions) =>
    directRequest<{ suiteId: string; revisions: Array<Record<string, unknown>> }>(
      connection,
      token,
      `/api/suites/${encodeURIComponent(suiteId)}/revisions`,
      options,
    ),
  targets: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<{ targets: DirectTargetEntry[] }>(connection, token, "/api/targets?enriched=1", options),
  target: (connection: DirectConnection, token: string, targetId: string, options?: DirectRequestOptions) =>
    directRequest<{ target: DirectTargetEntry; config: Record<string, unknown> }>(
      connection,
      token,
      `/api/targets/${encodeURIComponent(targetId)}`,
      options,
    ),
  createTarget: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/targets", { method: "POST", body }),
  updateTarget: (connection: DirectConnection, token: string, targetId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/targets/${encodeURIComponent(targetId)}`, { method: "PUT", body }),
  deleteTarget: (connection: DirectConnection, token: string, targetId: string) =>
    directRequest<{ ok: boolean }>(connection, token, `/api/targets/${encodeURIComponent(targetId)}`, { method: "DELETE" }),
  previewTarget: (connection: DirectConnection, token: string, body: Record<string, unknown>, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/targets/preview", { ...options, method: "POST", body }),
  results: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<{ results: DirectResultEntry[] }>(connection, token, "/api/results?enriched=1", options),
  result: (connection: DirectConnection, token: string, bundle: string, options?: DirectRequestOptions) =>
    directRequest<DirectResultDetail>(connection, token, `/api/results/${encodeURIComponent(bundle)}`, options),
  startRun: (connection: DirectConnection, token: string, input: { suite: string; target: string; trials?: number }, options?: DirectRequestOptions) =>
    directRequest<{ id: string }>(connection, token, "/api/runs", { ...options, method: "POST", body: { ...input, trials: input.trials ?? 1 } }),
  runStatus: (connection: DirectConnection, token: string, runId: string, options?: DirectRequestOptions) =>
    directRequest<{
      id: string;
      status: string;
      summary?: Record<string, unknown> | null;
      bundle?: string | null;
      log?: string[];
    }>(connection, token, `/api/runs/${encodeURIComponent(runId)}/status`, options),
  stopRun: (connection: DirectConnection, token: string, runId: string) =>
    directRequest<{ id: string; status: string }>(connection, token, `/api/runs/${encodeURIComponent(runId)}/stop`, { method: "POST", body: {} }),
  baselines: (connection: DirectConnection, token: string, suiteId: string, options?: DirectRequestOptions) =>
    directRequest<{ baselines: DirectBaseline[]; active: DirectBaseline | null }>(
      connection,
      token,
      `/api/baselines?suite=${encodeURIComponent(suiteId)}`,
      options,
    ),
  promoteBaseline: (connection: DirectConnection, token: string, input: { suiteId: string; runId: string; label?: string }) =>
    directRequest<{ baseline: DirectBaseline }>(connection, token, "/api/baselines", { method: "POST", body: input }),
  baselineHistory: (connection: DirectConnection, token: string, scopeKey: string, options?: DirectRequestOptions) =>
    directRequest<{ scopeKey: string; active?: DirectBaseline | null; baselines?: DirectBaseline[]; history?: DirectBaseline[]; events?: Array<Record<string, unknown>> }>(
      connection,
      token,
      `/api/baselines/history?scopeKey=${encodeURIComponent(scopeKey)}`,
      options,
    ),
  resolveBaseline: (connection: DirectConnection, token: string, input: { runId: string }, options?: DirectRequestOptions) =>
    directRequest<{ resolution: Record<string, unknown> }>(
      connection,
      token,
      `/api/baselines/resolve?runId=${encodeURIComponent(input.runId)}`,
      options,
    ),
  approveBaseline: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/baselines/approve", { method: "POST", body }),
  rollbackBaseline: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/baselines/rollback", { method: "POST", body }),
  compare: (connection: DirectConnection, token: string, bundles: [string, string], options?: DirectRequestOptions) =>
    directRequest<DirectCompareOutput>(connection, token, "/api/compare", { ...options, method: "POST", body: { bundles } }),

  /* --------------------------------------------------------------- profiles */
  profileSummaries: (connection: DirectConnection, token: string, includeArchived: boolean, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/agent-profiles/summaries${includeArchived ? "?includeArchived=1" : ""}`,
      options,
    ),
  profileDetail: (connection: DirectConnection, token: string, profileId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/detail`, options),
  createProfile: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/agent-profiles/create", { method: "POST", body }),
  validateProfile: (connection: DirectConnection, token: string, draft: unknown) =>
    directRequest<Record<string, any>>(connection, token, "/api/agent-profiles/validate", { method: "POST", body: { draft } }),
  saveProfileDraft: (connection: DirectConnection, token: string, profileId: string, draft: unknown) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/draft`, {
      method: "PUT",
      body: { draft },
    }),
  discardProfileDraft: (connection: DirectConnection, token: string, profileId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/draft`, { method: "DELETE" }),
  publishProfile: (connection: DirectConnection, token: string, profileId: string, note?: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/publish`, {
      method: "POST",
      body: note ? { note } : {},
    }),
  restoreProfileRevision: (connection: DirectConnection, token: string, profileId: string, revision: number) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/restore`, {
      method: "POST",
      body: { revision },
    }),
  duplicateProfile: (connection: DirectConnection, token: string, profileId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/duplicate`, { method: "POST", body }),
  archiveProfile: (connection: DirectConnection, token: string, profileId: string, restore: boolean) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/agent-profiles/${encodeURIComponent(profileId)}/${restore ? "unarchive" : "archive"}`,
      { method: "POST", body: {} },
    ),
  attachProfileSuite: (connection: DirectConnection, token: string, profileId: string, suiteId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/suites`, {
      method: "POST",
      body: { suiteId },
    }),
  detachProfileSuite: (connection: DirectConnection, token: string, profileId: string, suiteId: string) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/agent-profiles/${encodeURIComponent(profileId)}/suites/${encodeURIComponent(suiteId)}`,
      { method: "DELETE" },
    ),
  preflightProfile: (connection: DirectConnection, token: string, profileId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/agent-profiles/${encodeURIComponent(profileId)}/preflight-revision`, {
      method: "POST",
      body,
    }),

  /* ------------------------------------------------------------------ plans */
  planPresets: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/regression-plans/presets", options),
  plans: (connection: DirectConnection, token: string, includeArchived: boolean, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/regression-plans${includeArchived ? "?includeArchived=1" : ""}`,
      options,
    ),
  plan: (connection: DirectConnection, token: string, planId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-plans/${encodeURIComponent(planId)}`, options),
  previewPlan: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/regression-plans/preview", { method: "POST", body }),
  validatePlan: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/regression-plans/validate", { method: "POST", body }),
  createPlan: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/regression-plans", { method: "POST", body }),
  exportPlan: (connection: DirectConnection, token: string, planId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-plans/${encodeURIComponent(planId)}/export`, options),
  importPlan: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/regression-plans/import", { method: "POST", body }),
  duplicatePlan: (connection: DirectConnection, token: string, planId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-plans/${encodeURIComponent(planId)}/duplicate`, { method: "POST", body }),
  archivePlan: (connection: DirectConnection, token: string, planId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-plans/${encodeURIComponent(planId)}/archive`, { method: "POST", body: {} }),
  planExecutions: (connection: DirectConnection, token: string, filters: { plan?: string; status?: string; limit?: number }, options?: DirectRequestOptions) => {
    const params = new URLSearchParams();
    if (filters.plan) params.set("plan", filters.plan);
    if (filters.status) params.set("status", filters.status);
    if (filters.limit) params.set("limit", String(filters.limit));
    const query = params.toString();
    return directRequest<Record<string, any>>(
      connection,
      token,
      `/api/plan-executions${query ? `?${query}` : ""}`,
      options,
    );
  },
  launchPlanExecution: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/plan-executions", { method: "POST", body }),
  planExecution: (connection: DirectConnection, token: string, executionId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/plan-executions/${encodeURIComponent(executionId)}`, options),
  cancelPlanExecution: (connection: DirectConnection, token: string, executionId: string, reason?: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/plan-executions/${encodeURIComponent(executionId)}/cancel`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  resumePlanExecution: (connection: DirectConnection, token: string, executionId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/plan-executions/${encodeURIComponent(executionId)}/resume`, { method: "POST", body: {} }),
  rerunPlanExecution: (connection: DirectConnection, token: string, executionId: string, body: Record<string, unknown> = {}) =>
    directRequest<Record<string, any>>(connection, token, `/api/plan-executions/${encodeURIComponent(executionId)}/rerun`, {
      method: "POST",
      body,
    }),
  gateVerdict: (connection: DirectConnection, token: string, verdictId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/gate-verdicts/${encodeURIComponent(verdictId)}`, options),

  /* ---------------------------------------------------------------- library */
  datasets: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/datasets", options),
  datasetRevisions: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/datasets/revisions", options),
  previewDataset: (connection: DirectConnection, token: string, input: { format: string; content: string }) =>
    directRequest<Record<string, any>>(connection, token, "/api/datasets/preview", { method: "POST", body: input }),
  createDataset: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/datasets", { method: "POST", body: input }),

  /* ------------------------------------------------------------ triage */
  triageQueue: (connection: DirectConnection, token: string, status?: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/regression-triage${status ? `?status=${encodeURIComponent(status)}` : ""}`,
      options,
    ),
  triageDetail: (connection: DirectConnection, token: string, regressionId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-triage/${encodeURIComponent(regressionId)}`, options),
  updateTriage: (connection: DirectConnection, token: string, regressionId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/regression-triage/${encodeURIComponent(regressionId)}`, {
      method: "POST",
      body,
    }),
  regressions: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/regressions", options),

  /* ----------------------------------------------------------- captures */
  captureReview: (connection: DirectConnection, token: string, input: { runId: string; taskId: string; trial?: number }, options?: DirectRequestOptions) => {
    const params = new URLSearchParams({ runId: input.runId, taskId: input.taskId, trial: String(input.trial ?? 1) });
    return directRequest<Record<string, any>>(connection, token, `/api/captures/review?${params.toString()}`, options);
  },
  captureFromTrial: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/captures/trial", { method: "POST", body: input }),
  captureDecisions: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/captures/decisions", options),
  setCaptureDecision: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/captures/decisions", { method: "POST", body: input }),

  /* ---------------------------------------------------------- connections */
  connections: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/connections", options),
  connectAgentServer: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/connections", { method: "POST", body: input }),
  removeAgentConnection: (connection: DirectConnection, token: string, connectionId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" }),
  connectionHealth: (connection: DirectConnection, token: string, connectionId?: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/connections/health${connectionId ? `?id=${encodeURIComponent(connectionId)}` : ""}`,
      options,
    ),
  connectionAgents: (connection: DirectConnection, token: string, connectionId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/connections/${encodeURIComponent(connectionId)}/agents`, options),
  startOauth: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/connections/oauth/start", { method: "POST", body: input }),
  oauthStatus: (connection: DirectConnection, token: string, sessionId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/connections/oauth/status?session=${encodeURIComponent(sessionId)}`, options),
  settingsTools: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/tools", options),
  createSettingTool: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/tools", { method: "POST", body: input }),
  updateSettingTool: (connection: DirectConnection, token: string, toolId: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/tools/${encodeURIComponent(toolId)}`, { method: "PUT", body: input }),
  deleteSettingTool: (connection: DirectConnection, token: string, toolId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/tools/${encodeURIComponent(toolId)}`, { method: "DELETE" }),
  webSearchSettings: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/web-search", options),
  saveWebSearch: (connection: DirectConnection, token: string, provider: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/web-search/${encodeURIComponent(provider)}`, { method: "PUT", body: input }),
  deleteWebSearch: (connection: DirectConnection, token: string, provider: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/web-search/${encodeURIComponent(provider)}`, { method: "DELETE" }),
  testWebSearch: (connection: DirectConnection, token: string, provider: string, input: Record<string, unknown> = {}) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/web-search/${encodeURIComponent(provider)}/test`, { method: "POST", body: input }),
  mcpConnections: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/mcp-connections", options),
  createMcpConnection: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/mcp-connections", { method: "POST", body: input }),
  updateMcpConnection: (connection: DirectConnection, token: string, connectionId: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/mcp-connections/${encodeURIComponent(connectionId)}`, { method: "PUT", body: input }),
  deleteMcpConnection: (connection: DirectConnection, token: string, connectionId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/mcp-connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" }),
  testMcpConnection: (connection: DirectConnection, token: string, connectionId: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/settings/mcp-connections/${encodeURIComponent(connectionId)}/test`, { method: "POST", body: {} }),
  startMcpOauth: (connection: DirectConnection, token: string, input: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/mcp-connections/oauth/start", { method: "POST", body: input }),
};

async function directBlobResponse(
  connection: DirectConnection,
  token: string,
  path: string,
  fallbackName: string,
): Promise<{ blob: Blob; name: string }> {
  const cleanToken = sanitizeToken(token);
  let response: Response;
  try {
    response = await fetch(`${connection.baseUrl}${path}`, {
      headers: cleanToken ? { authorization: `Bearer ${cleanToken}` } : undefined,
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new DirectError("network", "Could not download from the self-hosted server");
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new DirectError("unauthorized", "The self-hosted server rejected these credentials. Reconnect with a valid API token.");
    }
    throw new DirectError(`HTTP_${response.status}`, `Self-hosted server returned ${response.status}`);
  }
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const name = match?.[1]?.replace(/[^a-zA-Z0-9._-]/g, "_") ?? fallbackName;
  return { blob: await response.blob(), name };
}

export async function directDownloadBlob(
  connection: DirectConnection,
  token: string,
  path: string,
  fallbackName: string,
): Promise<{ blob: Blob; name: string }> {
  return await directBlobResponse(connection, token, path, fallbackName);
}

export async function downloadDirectFile(connection: DirectConnection, token: string, bundle: string, path: string): Promise<Blob> {
  const { blob } = await directBlobResponse(
    connection,
    token,
    `/api/results/${encodeURIComponent(bundle)}/file?path=${encodeURIComponent(path)}`,
    "artifact",
  );
  return blob;
}
