import type {
  Artifact,
  AuditEvent,
  Baseline,
  Invitation,
  Member,
  Run,
  RunComparison,
  RunDetail,
  RunEvent,
  SecretRecord,
  Suite,
  SuiteCase,
  Target,
  TargetKind,
  Usage,
  WorkspaceLimits,
  WorkspaceRole,
} from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  issues?: Array<{ path: string; message: string }>;

  constructor(status: number, code: string, message: string, issues?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
  }
}

const API_BASE = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SPECTRA_API_BASE ?? "").replace(/\/+$/, "");

export interface DevIdentity {
  email: string;
  name: string;
}

export const DEV_IDENTITY_KEY = "spectra.devIdentity.v1";

export function readDevIdentity(): DevIdentity | null {
  try {
    const raw = globalThis.localStorage?.getItem(DEV_IDENTITY_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DevIdentity>;
    if (typeof parsed.email === "string" && typeof parsed.name === "string" && parsed.email.includes("@")) {
      return { email: parsed.email, name: parsed.name || parsed.email };
    }
  } catch {
    // Ignore corrupt storage.
  }
  return null;
}

export function writeDevIdentity(identity: DevIdentity | null): void {
  try {
    if (!identity) globalThis.localStorage?.removeItem(DEV_IDENTITY_KEY);
    else globalThis.localStorage?.setItem(DEV_IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    // Storage may be unavailable (private mode); the in-memory session still asks again.
  }
}

let devIdentity: DevIdentity | null = readDevIdentity();

export function currentDevIdentity(): DevIdentity | null {
  return devIdentity;
}

export function setDevIdentity(identity: DevIdentity | null): void {
  devIdentity = identity;
  writeDevIdentity(identity);
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  /** Attach development identity headers. Only honoured by a development-mode API. */
  identity?: DevIdentity | null;
}

async function parseError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`;
  let message = response.statusText || `Request failed (${response.status})`;
  let issues: Array<{ path: string; message: string }> | undefined;
  try {
    const text = await response.text();
    if (text) {
      const body = JSON.parse(text) as { error?: { code?: string; message?: string; issues?: Array<{ path: string; message: string }> } };
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
      if (Array.isArray(body.error?.issues)) issues = body.error.issues;
    }
  } catch {
    // Keep generic message.
  }
  return new ApiError(response.status, code, message, issues);
}

export async function managedFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { accept: "application/json", ...(options.headers ?? {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const identity = options.identity === undefined ? devIdentity : options.identity;
  if (identity) {
    headers["x-spectra-account-email"] = identity.email;
    headers["x-spectra-account-name"] = identity.name;
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: options.method ?? "GET",
      credentials: "include",
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Spectra API could not be reached. Check your connection and try again.");
  }
  if (!response.ok) throw await parseError(response);
  return response;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await managedFetch(path, options);
  return (await response.json()) as T;
}

async function download(path: string, fallbackName: string, signal?: AbortSignal): Promise<void> {
  const response = await managedFetch(path, { signal });
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const name = match?.[1]?.replace(/[^a-zA-Z0-9._-]/g, "_") ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface SessionResponse {
  account: { id: string; email: string; displayName: string; createdAt: string };
  workspaces: Array<{
    id: string;
    name: string;
    slug: string;
    kind: "personal" | "team";
    role: WorkspaceRole;
    limits: WorkspaceLimits;
    createdAt: string;
  }>;
  authMode: "development" | "ory";
}

export const managedApi = {
  authConfig: (signal?: AbortSignal) => request<{ mode: string; loginUrl: string; logoutUrl: string }>("/api/auth/config", { signal }),
  session: (signal?: AbortSignal) => request<SessionResponse>("/api/session", { signal }),
  logout: () => request<{ ok: boolean }>("/api/auth/logout", { method: "POST", body: {} }),

  createWorkspace: (name: string) => request<{ workspace: SessionResponse["workspaces"][number] }>("/api/workspaces", { method: "POST", body: { name } }),
  updateWorkspace: (workspaceId: string, body: { name?: string; limits?: Partial<WorkspaceLimits> }) =>
    request<{ workspace: SessionResponse["workspaces"][number] }>(`/api/workspaces/${workspaceId}`, { method: "PATCH", body }),
  usage: (workspaceId: string, signal?: AbortSignal) => request<{ usage: Usage }>(`/api/workspaces/${workspaceId}/usage`, { signal }),
  acceptInvitation: (token: string) => request<{ workspaceId: string }>("/api/invitations/accept", { method: "POST", body: { token } }),

  members: (workspaceId: string, signal?: AbortSignal) => request<{ members: Member[] }>(`/api/workspaces/${workspaceId}/members`, { signal }),
  invitations: (workspaceId: string, signal?: AbortSignal) => request<{ invitations: Invitation[] }>(`/api/workspaces/${workspaceId}/invitations`, { signal }),
  invite: (workspaceId: string, email: string, role: WorkspaceRole) =>
    request<{ invitation: Invitation; token: string }>(`/api/workspaces/${workspaceId}/invitations`, { method: "POST", body: { email, role } }),
  revokeInvitation: (workspaceId: string, invitationId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/invitations/${invitationId}`, { method: "DELETE" }),
  updateMemberRole: (workspaceId: string, accountId: string, role: WorkspaceRole) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/members/${accountId}`, { method: "PATCH", body: { role } }),
  removeMember: (workspaceId: string, accountId: string) =>
    request<{ ok: boolean; cancelledRuns: number }>(`/api/workspaces/${workspaceId}/members/${accountId}`, { method: "DELETE" }),

  secrets: (workspaceId: string, signal?: AbortSignal) => request<{ secrets: SecretRecord[] }>(`/api/workspaces/${workspaceId}/secrets`, { signal }),
  setSecret: (workspaceId: string, name: string, value: string) =>
    request<{ secret: SecretRecord }>(`/api/workspaces/${workspaceId}/secrets`, { method: "PUT", body: { name, value } }),
  deleteSecret: (workspaceId: string, name: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/secrets/${encodeURIComponent(name)}`, { method: "DELETE" }),

  suites: (workspaceId: string, signal?: AbortSignal) => request<{ suites: Suite[] }>(`/api/workspaces/${workspaceId}/suites`, { signal }),
  suite: (workspaceId: string, suiteId: string, signal?: AbortSignal) =>
    request<{ suite: Suite; baselines: Baseline[] }>(`/api/workspaces/${workspaceId}/suites/${suiteId}`, { signal }),
  createSuite: (workspaceId: string, body: { name: string; description?: string; cases: SuiteCase[] }) =>
    request<{ suite: Suite }>(`/api/workspaces/${workspaceId}/suites`, { method: "POST", body }),
  updateSuite: (workspaceId: string, suiteId: string, body: { name?: string; description?: string; cases?: SuiteCase[] }) =>
    request<{ suite: Suite }>(`/api/workspaces/${workspaceId}/suites/${suiteId}`, { method: "PUT", body }),
  deleteSuite: (workspaceId: string, suiteId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/suites/${suiteId}`, { method: "DELETE" }),

  targets: (workspaceId: string, signal?: AbortSignal) =>
    request<{ targets: Target[]; policy: { allowHttpTargets: boolean; allowPrivateTargets: boolean } }>(`/api/workspaces/${workspaceId}/targets`, { signal }),
  target: (workspaceId: string, targetId: string, signal?: AbortSignal) =>
    request<{ target: Target }>(`/api/workspaces/${workspaceId}/targets/${targetId}`, { signal }),
  createTarget: (workspaceId: string, body: { name: string; kind: TargetKind; config: unknown }) =>
    request<{ target: Target }>(`/api/workspaces/${workspaceId}/targets`, { method: "POST", body }),
  updateTarget: (workspaceId: string, targetId: string, body: { name?: string; kind?: TargetKind; config?: unknown }) =>
    request<{ target: Target }>(`/api/workspaces/${workspaceId}/targets/${targetId}`, { method: "PUT", body }),
  deleteTarget: (workspaceId: string, targetId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/targets/${targetId}`, { method: "DELETE" }),
  testTarget: (workspaceId: string, targetId: string, input: string) =>
    request<{ ok: boolean; actual?: string; latencyMs?: number; error?: string; message?: string }>(
      `/api/workspaces/${workspaceId}/targets/${targetId}/test`,
      { method: "POST", body: { input } },
    ),

  runs: (workspaceId: string, limit = 50, signal?: AbortSignal) =>
    request<{ runs: Run[]; limit: number }>(`/api/workspaces/${workspaceId}/runs?limit=${limit}`, { signal }),
  submitRun: (workspaceId: string, suiteId: string, targetId: string, idempotencyKey: string) =>
    request<{ run: Run; created: boolean }>(`/api/workspaces/${workspaceId}/runs`, {
      method: "POST",
      headers: { "idempotency-key": idempotencyKey },
      body: { suiteId, targetId, idempotencyKey },
    }),
  run: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<RunDetail>(`/api/workspaces/${workspaceId}/runs/${runId}`, { signal }),
  cancelRun: (workspaceId: string, runId: string) =>
    request<{ run: Run }>(`/api/workspaces/${workspaceId}/runs/${runId}/cancel`, { method: "POST", body: {} }),
  runEvents: (workspaceId: string, runId: string, after = 0, signal?: AbortSignal) =>
    request<{ events: RunEvent[]; runStatus: string }>(`/api/workspaces/${workspaceId}/runs/${runId}/events?after=${after}`, { signal }),
  compare: (workspaceId: string, runId: string, baselineRunId?: string, signal?: AbortSignal) =>
    request<{ comparison: RunComparison }>(
      `/api/workspaces/${workspaceId}/runs/${runId}/compare${baselineRunId ? `?baselineRunId=${encodeURIComponent(baselineRunId)}` : ""}`,
      { signal },
    ),
  baselines: (workspaceId: string, suiteId: string, signal?: AbortSignal) =>
    request<{ active: Baseline | null; baselines: Baseline[] }>(`/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`, { signal }),
  promoteBaseline: (workspaceId: string, suiteId: string, runId: string, label: string) =>
    request<{ baseline: Baseline }>(`/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`, { method: "POST", body: { runId, label } }),
  promoteRunBaseline: (workspaceId: string, runId: string, label: string) =>
    request<{ baseline: Baseline }>(`/api/workspaces/${workspaceId}/runs/${runId}/baseline`, { method: "POST", body: { label } }),
  artifacts: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<{ artifacts: Artifact[] }>(`/api/workspaces/${workspaceId}/runs/${runId}/artifacts`, { signal }),
  createEvidence: (workspaceId: string, runId: string) =>
    request<{ artifact: Artifact }>(`/api/workspaces/${workspaceId}/runs/${runId}/evidence`, { method: "POST", body: {} }),
  downloadEvidence: (workspaceId: string, runId: string) => download(`/api/workspaces/${workspaceId}/runs/${runId}/evidence`, `run-${runId}-evidence.json`),
  downloadArtifact: (workspaceId: string, artifactId: string, name: string) =>
    download(`/api/workspaces/${workspaceId}/artifacts/${artifactId}/download`, name),
  audit: (workspaceId: string, limit = 50, signal?: AbortSignal) =>
    request<{ events: AuditEvent[] }>(`/api/workspaces/${workspaceId}/audit?limit=${limit}`, { signal }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.issues?.length) return `${error.message}: ${error.issues.map((issue) => issue.message).join("; ")}`;
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export function hasRole(role: WorkspaceRole | undefined, required: WorkspaceRole): boolean {
  const rank: Record<WorkspaceRole, number> = { viewer: 1, runner: 2, editor: 3, owner: 4 };
  return Boolean(role && rank[role] >= rank[required]);
}
