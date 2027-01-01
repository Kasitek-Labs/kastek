import type {
  Artifact,
  AuditEvent,
  Baseline,
  ConfirmServerEnrollmentResponse,
  CreateServerEnrollmentResponse,
  Invitation,
  Member,
  PairingPermission,
  ProfileKnowledgeDocument,
  Run,
  RunComparison,
  RunDetail,
  RunEvent,
  SecretRecord,
  ServerEnrollment,
  Suite,
  SuiteCase,
  SuitePreviewResult,
  ReadinessResult,
  TargetResources,
  WorkflowSuiteRevision,
  Target,
  TargetKind,
  TrialTrajectoryResponse,
  AgentServerDetail,
  ProductTelemetryStatus,
  Usage,
  WorkspaceLimits,
  WorkspaceRole,
} from "./types";

export class ApiError extends Error {
  status: number;
  code: string;
  issues?: Array<{ path: string; message: string }>;
  payload?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    issues?: Array<{ path: string; message: string }>,
    payload?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.issues = issues;
    this.payload = payload;
  }
}

const API_BASE = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_SPECTRA_API_BASE ?? "").replace(/\/+$/, "");

export interface RequestOptions {
  method?: string;
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

async function parseError(response: Response): Promise<ApiError> {
  let code = `HTTP_${response.status}`;
  let message = response.statusText || `Request failed (${response.status})`;
  let issues: Array<{ path: string; message: string }> | undefined;
  let payload: Record<string, unknown> | undefined;
  try {
    const text = await response.text();
    if (text) {
      const body = JSON.parse(text) as { error?: { code?: string; message?: string; issues?: Array<{ path: string; message: string }> } };
      payload = body as Record<string, unknown>;
      if (body.error?.code) code = body.error.code;
      if (body.error?.message) message = body.error.message;
      if (Array.isArray(body.error?.issues)) issues = body.error.issues;
    }
  } catch {
    // Keep generic message.
  }
  return new ApiError(response.status, code, message, issues, payload);
}

export async function managedFetch(path: string, options: RequestOptions = {}): Promise<Response> {
  const headers: Record<string, string> = { accept: "application/json", ...(options.headers ?? {}) };
  if (options.body !== undefined) headers["content-type"] = "application/json";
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

export async function managedUpload<T>(
  path: string,
  body: BodyInit,
  headers: Record<string, string>,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { accept: "application/json", ...headers },
      body,
      signal,
      cache: "no-store",
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(0, "NETWORK_ERROR", "Spectra API could not be reached. Check your connection and try again.");
  }
  if (!response.ok) throw await parseError(response);
  return (await response.json()) as T;
}

export interface RunStreamHandlers {
  onEvent(event: RunEvent): void;
  onEnd?(status: string): void;
}

/**
 * Open the managed run SSE stream with an explicit `after` cursor. The caller
 * is responsible for reconnecting from the last received event seq so a dropped
 * connection never duplicates trials or events.
 */
export async function streamRunEvents(
  workspaceId: string,
  runId: string,
  after: number,
  signal: AbortSignal,
  handlers: RunStreamHandlers,
): Promise<"ended" | "closed"> {
  const response = await managedFetch(
    `/api/workspaces/${workspaceId}/runs/${runId}/stream?after=${Math.max(0, Number(after) || 0)}`,
    { headers: { accept: "text/event-stream" }, signal },
  );
  const reader = response.body?.getReader();
  if (!reader) throw new ApiError(0, "STREAM_UNAVAILABLE", "The job event stream is not available in this browser.");
  const decoder = new TextDecoder();
  let buffer = "";
  let ended = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        let eventName = "message";
        let data = "";
        for (const line of frame.split("\n")) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) data += line.slice(5).trim();
        }
        if (data) {
          try {
            const parsed = JSON.parse(data) as Record<string, unknown>;
            if (eventName === "stream.end") {
              ended = true;
              handlers.onEnd?.(String(parsed.status ?? ""));
            } else if (typeof parsed.seq === "number") {
              handlers.onEvent(parsed as unknown as RunEvent);
            }
          } catch {
            // Ignore malformed frames; the cursor reconnect will retry from the last valid seq.
          }
        }
        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
  return ended ? "ended" : "closed";
}

export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function filenameFromDisposition(disposition: string | null, fallbackName: string): string {
  const match = /filename="?([^";]+)"?/i.exec(disposition ?? "");
  return match?.[1]?.replace(/[^a-zA-Z0-9._-]/g, "_") ?? fallbackName;
}

export async function managedDownloadBlob(path: string, fallbackName: string, signal?: AbortSignal): Promise<{ blob: Blob; name: string }> {
  const response = await managedFetch(path, { signal });
  return {
    blob: await response.blob(),
    name: filenameFromDisposition(response.headers.get("content-disposition"), fallbackName),
  };
}

async function download(path: string, fallbackName: string, signal?: AbortSignal): Promise<void> {
  const { blob, name } = await managedDownloadBlob(path, fallbackName, signal);
  saveBlob(blob, name);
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
    billingTenantId: string;
    billingOrganizationId: string | null;
  }>;
}

export interface SubmitRunOptions {
  concurrency?: number;
  [key: string]: unknown;
}

export const managedApi = {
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
  createSuite: (workspaceId: string, body: Record<string, unknown>) =>
    request<{ suite: Suite }>(`/api/workspaces/${workspaceId}/suites`, { method: "POST", body }),
  updateSuite: (
    workspaceId: string,
    suiteId: string,
    body: Record<string, unknown>,
  ) => request<{ suite: Suite }>(`/api/workspaces/${workspaceId}/suites/${suiteId}`, { method: "PUT", body }),
  deleteSuite: (workspaceId: string, suiteId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/suites/${suiteId}`, { method: "DELETE" }),
  previewSuite: (workspaceId: string, body: Record<string, unknown>, signal?: AbortSignal) =>
    request<SuitePreviewResult>(`/api/workspaces/${workspaceId}/suites/preview`, { method: "POST", body, signal }),
  suiteReadiness: (workspaceId: string, suiteId: string, body: { targetId: string; taskIds?: string[] }, signal?: AbortSignal) =>
    request<{ readiness: ReadinessResult }>(
      `/api/workspaces/${workspaceId}/suites/${encodeURIComponent(suiteId)}/readiness`,
      { method: "POST", body, signal },
    ),
  draftSuiteReadiness: (
    workspaceId: string,
    body: { targetId: string; suite: Record<string, unknown>; taskIds?: string[] },
    signal?: AbortSignal,
  ) =>
    request<{ readiness: ReadinessResult }>(`/api/workspaces/${workspaceId}/suites/readiness`, { method: "POST", body, signal }),
  suiteRevisions: (workspaceId: string, suiteId: string, signal?: AbortSignal) =>
    request<{ suiteId: string; currentVersion: number; revisions: WorkflowSuiteRevision[] }>(
      `/api/workspaces/${workspaceId}/suites/${suiteId}/revisions`,
      { signal },
    ),
  revertSuite: (workspaceId: string, suiteId: string, revisionId: string) =>
    request<{ suite: Suite }>(`/api/workspaces/${workspaceId}/suites/${suiteId}/revert`, { method: "POST", body: { revisionId } }),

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
  targetResources: (workspaceId: string, targetId: string, signal?: AbortSignal) =>
    request<TargetResources>(`/api/workspaces/${workspaceId}/targets/${encodeURIComponent(targetId)}/resources`, { signal }),

  runs: (workspaceId: string, limit = 50, signal?: AbortSignal) =>
    request<{ runs: Run[]; limit: number }>(`/api/workspaces/${workspaceId}/runs?limit=${limit}`, { signal }),
  submitRun: (workspaceId: string, suiteId: string, targetId: string, idempotencyKey: string, extra: SubmitRunOptions = {}) =>
    request<{ run: Run; created: boolean }>(`/api/workspaces/${workspaceId}/runs`, {
      method: "POST",
      headers: { "idempotency-key": idempotencyKey },
      body: { ...extra, ...(suiteId ? { suiteId } : {}), targetId, idempotencyKey },
    }),
  run: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<RunDetail>(`/api/workspaces/${workspaceId}/runs/${runId}`, { signal }),
  trialTrajectory: (workspaceId: string, runId: string, trialId: string, signal?: AbortSignal) =>
    request<TrialTrajectoryResponse>(
      `/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/trials/${encodeURIComponent(trialId)}/trajectory`,
      { signal },
    ),
  downloadTrialTrajectory: (workspaceId: string, runId: string, trialId: string, format: "atif-v2" | "atif-v2-events", filename?: string) =>
    download(
      `/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/trials/${encodeURIComponent(trialId)}/trajectory?format=${format}`,
      filename ?? `trial-${trialId}-${format}.jsonl`,
    ),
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
  promoteBaseline: (workspaceId: string, suiteId: string, runId: string, label: string, expectedActiveId?: string | null) =>
    request<{ baseline: Baseline }>(`/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`, {
      method: "POST",
      body: { runId, label, ...(expectedActiveId !== undefined ? { expectedActiveId } : {}) },
    }),
  promoteRunBaseline: (workspaceId: string, runId: string, label: string, expectedActiveId?: string | null) =>
    request<{ baseline: Baseline }>(`/api/workspaces/${workspaceId}/runs/${runId}/baseline`, {
      method: "POST",
      body: { label, ...(expectedActiveId !== undefined ? { expectedActiveId } : {}) },
    }),
  artifacts: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<{ artifacts: Artifact[] }>(`/api/workspaces/${workspaceId}/runs/${runId}/artifacts`, { signal }),
  createEvidence: (workspaceId: string, runId: string) =>
    request<{ artifact: Artifact }>(`/api/workspaces/${workspaceId}/runs/${runId}/evidence`, { method: "POST", body: {} }),
  downloadEvidence: (workspaceId: string, runId: string) => download(`/api/workspaces/${workspaceId}/runs/${runId}/evidence`, `run-${runId}-evidence.json`),
  evidenceJson: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<Record<string, unknown>>(`/api/workspaces/${workspaceId}/runs/${runId}/evidence`, { signal }),
  deleteRun: (workspaceId: string, runId: string) =>
    request<{ ok: boolean; deleted: boolean; runId: string; artifactsDeleted: number; artifactCleanupFailures: number }>(
      `/api/workspaces/${workspaceId}/runs/${runId}`,
      { method: "DELETE" },
    ),
  pruneRuns: (workspaceId: string, body: { olderThanDays: number; dryRun?: boolean }) =>
    request<{
      workspaceId: string;
      cutoff: string;
      dryRun: boolean;
      deletedRunIds: string[];
      skippedRunIds: string[];
      deletedTrialCount: number;
      artifactsDeleted: number;
      artifactCleanupFailures: number;
    }>(`/api/workspaces/${workspaceId}/retention/prune`, { method: "POST", body }),
  downloadArtifact: (workspaceId: string, artifactId: string, name: string) =>
    download(`/api/workspaces/${workspaceId}/artifacts/${artifactId}/download`, name),
  audit: (workspaceId: string, limit = 50, signal?: AbortSignal) =>
    request<{ events: AuditEvent[] }>(`/api/workspaces/${workspaceId}/audit?limit=${limit}`, { signal }),

  capabilities: (signal?: AbortSignal) =>
    request<{
      apiVersion: string;
      serverVersion: string;
      engineVersion?: string;
      authMode?: string;
      capabilities: string[];
      features: Record<string, unknown>;
      localOnlyActions?: Record<string, unknown>;
    }>("/api/capabilities", { signal }),

  /* ---------------------------------------------------------- profiles */
  profiles: (
    workspaceId: string,
    filters: { includeArchived?: boolean; lifecycle?: string; suiteId?: string; planId?: string; baselineStatus?: string; q?: string } = {},
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    if (filters.includeArchived) params.set("includeArchived", "1");
    if (filters.lifecycle) params.set("lifecycle", filters.lifecycle);
    if (filters.suiteId) params.set("suiteId", filters.suiteId);
    if (filters.planId) params.set("planId", filters.planId);
    if (filters.baselineStatus) params.set("baselineStatus", filters.baselineStatus);
    if (filters.q) params.set("q", filters.q);
    const query = params.toString();
    return request<{ profiles: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/profiles${query ? `?${query}` : ""}`, { signal });
  },
  profile: (workspaceId: string, profileId: string, signal?: AbortSignal) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}`, { signal }),
  validateProfile: (workspaceId: string, draft: unknown) =>
    request<{ ok: boolean; draft: Record<string, any>; issues: Array<{ path: string; message: string }> }>(
      `/api/workspaces/${workspaceId}/profiles/validate`,
      { method: "POST", body: { draft } },
    ),
  createProfile: (workspaceId: string, body: Record<string, unknown>) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles`, { method: "POST", body }),
  uploadProfileDocument: (
    workspaceId: string,
    input: { filename: string; mimeType: string; bytes: ArrayBuffer },
    signal?: AbortSignal,
  ) => {
    const query = new URLSearchParams({ filename: input.filename, mimeType: input.mimeType });
    return managedUpload<{ document: ProfileKnowledgeDocument }>(
      `/api/workspaces/${workspaceId}/profile-documents?${query.toString()}`,
      input.bytes,
      { "content-type": "application/octet-stream" },
      signal,
    );
  },
  saveProfileDraft: (workspaceId: string, profileId: string, draft: unknown) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}`, {
      method: "PUT",
      body: { draft },
    }),
  discardProfileDraft: (workspaceId: string, profileId: string) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/draft`, { method: "DELETE" }),
  restoreProfileRevision: (workspaceId: string, profileId: string, revision: number) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/restore-revision`, {
      method: "POST",
      body: { revision },
    }),
  exportProfile: (workspaceId: string, profileId: string, signal?: AbortSignal) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/export`, { signal }),
  duplicateProfile: (workspaceId: string, profileId: string, body: { id?: string; newId?: string; name?: string }) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/duplicate`, {
      method: "POST",
      body,
    }),
  publishProfile: (workspaceId: string, profileId: string, note?: string) =>
    request<{ profile: Record<string, any>; revision: Record<string, any>; createdRevision: boolean }>(
      `/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/publish`,
      { method: "POST", body: note ? { note } : {} },
    ),
  profileRevisions: (workspaceId: string, profileId: string, signal?: AbortSignal) =>
    request<{ revisions: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/revisions`, { signal }),
  importProfile: (workspaceId: string, body: Record<string, unknown>, preview = false) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/profiles/import${preview ? "?preview=1" : ""}`, { method: "POST", body }),
  archiveProfile: (workspaceId: string, profileId: string) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/archive`, {
      method: "POST",
      body: {},
    }),
  restoreProfile: (workspaceId: string, profileId: string) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/restore`, {
      method: "POST",
      body: {},
    }),
  attachProfileSuite: (workspaceId: string, profileId: string, suiteId: string) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/suites`, {
      method: "POST",
      body: { suiteId, action: "attach" },
    }),
  detachProfileSuite: (workspaceId: string, profileId: string, suiteId: string) =>
    request<{ profile: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/suites`, {
      method: "POST",
      body: { suiteId, action: "detach" },
    }),
  preflightProfile: (workspaceId: string, profileId: string) =>
    request<{ preflight: Record<string, any> }>(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/preflight`, {
      method: "POST",
      body: {},
    }),
  profileInstallDestinations: (workspaceId: string, signal?: AbortSignal) =>
    request<{ destinations: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/profile-installations/destinations`,
      { signal },
    ),
  previewProfileInstall: (workspaceId: string, profileId: string, revision: number, body: Record<string, unknown>) =>
    request<{ preview: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/revisions/${revision}/install-preview`,
      { method: "POST", body },
    ),
  createProfileInstallation: (workspaceId: string, profileId: string, body: Record<string, unknown>) =>
    request<{ installation: Record<string, any>; replayed: boolean; deployment?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(profileId)}/installations`,
      { method: "POST", body },
    ),
  profileInstallations: (
    workspaceId: string,
    filters: { profileId?: string; connectionId?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const params = new URLSearchParams();
    if (filters.profileId) params.set("profileId", filters.profileId);
    if (filters.connectionId) params.set("connectionId", filters.connectionId);
    if (filters.limit) params.set("limit", String(filters.limit));
    const query = params.toString();
    return request<{ installations: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/profile-installations${query ? `?${query}` : ""}`,
      { signal },
    );
  },
  profileInstallationUpgradePreview: (workspaceId: string, installationId: string, body: Record<string, unknown>) =>
    request<{ preview: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profile-installations/${encodeURIComponent(installationId)}/upgrade-preview`,
      { method: "POST", body },
    ),
  profileInstallationRebindPreview: (workspaceId: string, installationId: string, body: Record<string, unknown>) =>
    request<{ preview: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profile-installations/${encodeURIComponent(installationId)}/rebind-preview`,
      { method: "POST", body },
    ),
  upgradeProfileInstallation: (workspaceId: string, installationId: string, body: Record<string, unknown>) =>
    request<{ installation: Record<string, any>; replayed: boolean; deployment?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profile-installations/${encodeURIComponent(installationId)}/upgrade`,
      { method: "POST", body },
    ),
  rebindProfileInstallation: (workspaceId: string, installationId: string, body: Record<string, unknown>) =>
    request<{ installation: Record<string, any>; replayed: boolean; deployment?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/profile-installations/${encodeURIComponent(installationId)}/rebind`,
      { method: "POST", body },
    ),
  startProfileInstallOauth: (workspaceId: string, body: Record<string, unknown>) =>
    request<Record<string, any>>(
      `/api/workspaces/${workspaceId}/profile-installations/oauth/start`,
      { method: "POST", body },
    ),

  /* ------------------------------------------------- evaluation environments */
  environments: (workspaceId: string, includeArchived = false, signal?: AbortSignal) =>
    request<{ environments: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/environments${includeArchived ? "?includeArchived=1" : ""}`,
      { signal },
    ),
  environment: (workspaceId: string, environmentId: string, revision?: number, signal?: AbortSignal) =>
    request<{ environment: Record<string, any>; revisions: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/environments/${encodeURIComponent(environmentId)}${revision !== undefined ? `?revision=${revision}` : ""}`,
      { signal },
    ),
  createEnvironment: (workspaceId: string, body: Record<string, unknown>) =>
    request<{ environment: Record<string, any>; createdRevision: boolean }>(
      `/api/workspaces/${workspaceId}/environments`,
      { method: "POST", body },
    ),
  updateEnvironment: (workspaceId: string, environmentId: string, body: Record<string, unknown>) =>
    request<{ environment: Record<string, any>; createdRevision: boolean }>(
      `/api/workspaces/${workspaceId}/environments/${encodeURIComponent(environmentId)}`,
      { method: "PUT", body },
    ),
  archiveEnvironment: (workspaceId: string, environmentId: string, reason?: string) =>
    request<{ environment: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/environments/${encodeURIComponent(environmentId)}/archive`,
      { method: "POST", body: reason ? { reason } : {} },
    ),
  previewEnvironment: (workspaceId: string, environmentId: string, body: Record<string, unknown> = {}, signal?: AbortSignal) =>
    request<{ preview: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/environments/${encodeURIComponent(environmentId)}/preview`,
      { method: "POST", body, signal },
    ),
  environmentLeases: (workspaceId: string, filters: { executionId?: string; environmentId?: string; status?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, String(value));
    const query = params.toString();
    return request<{ leases: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/environment-leases${query ? `?${query}` : ""}`, { signal });
  },
  environmentLease: (workspaceId: string, leaseId: string, signal?: AbortSignal) =>
    request<{ lease: Record<string, any> }>(`/api/workspaces/${workspaceId}/environment-leases/${encodeURIComponent(leaseId)}`, { signal }),
  environmentQuarantines: (workspaceId: string, status?: string, signal?: AbortSignal) =>
    request<{ quarantines: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/environment-quarantines${status ? `?status=${encodeURIComponent(status)}` : ""}`,
      { signal },
    ),

  /* ------------------------------------------------------------- plans */
  planPresets: (workspaceId: string, signal?: AbortSignal) =>
    request<{ presets: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/regression-plans/presets`, { signal }),
  plans: (workspaceId: string, includeArchived = false, signal?: AbortSignal) =>
    request<{ plans: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/regression-plans${includeArchived ? "?includeArchived=1" : ""}`, { signal }),
  plan: (workspaceId: string, planId: string, signal?: AbortSignal) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}`, { signal }),
  validatePlan: (workspaceId: string, input: Record<string, unknown>) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/regression-plans/validate`, { method: "POST", body: input }),
  previewPlan: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ valid: boolean; preview: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/preview`, { method: "POST", body: input }),
  previewSavedPlan: (workspaceId: string, planId: string, signal?: AbortSignal) =>
    request<{ preview: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}/preview`, { signal }),
  createPlan: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans`, { method: "POST", body: input }),
  updatePlan: (workspaceId: string, planId: string, input: Record<string, unknown>) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}`, {
      method: "PUT",
      body: input,
    }),
  exportPlan: (workspaceId: string, planId: string, signal?: AbortSignal) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}/export`, { signal }),
  importPlan: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/import`, { method: "POST", body: input }),
  duplicatePlan: (workspaceId: string, planId: string, body: { newId?: string; id?: string; name?: string }) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}/duplicate`, {
      method: "POST",
      body,
    }),
  archivePlan: (workspaceId: string, planId: string) =>
    request<{ plan: Record<string, any>; record: Record<string, any> }>(`/api/workspaces/${workspaceId}/regression-plans/${encodeURIComponent(planId)}/archive`, {
      method: "POST",
      body: {},
    }),
  planExecutions: (workspaceId: string, filters: { plan?: string; status?: string; limit?: number } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    if (filters.plan) params.set("plan", filters.plan);
    if (filters.status) params.set("status", filters.status);
    if (filters.limit) params.set("limit", String(filters.limit));
    const query = params.toString();
    return request<{ executions: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/plan-executions${query ? `?${query}` : ""}`, { signal });
  },
  launchPlanExecution: (workspaceId: string, body: Record<string, unknown>, idempotencyKey?: string) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/plan-executions`, {
      method: "POST",
      headers: idempotencyKey ? { "idempotency-key": idempotencyKey } : undefined,
      body,
    }),
  planExecution: (workspaceId: string, executionId: string, signal?: AbortSignal) =>
    request<{ execution: Record<string, any> }>(`/api/workspaces/${workspaceId}/plan-executions/${encodeURIComponent(executionId)}`, { signal }),
  cancelPlanExecution: (workspaceId: string, executionId: string, reason?: string) =>
    request<{ execution: Record<string, any> }>(`/api/workspaces/${workspaceId}/plan-executions/${encodeURIComponent(executionId)}/cancel`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  resumePlanExecution: (workspaceId: string, executionId: string) =>
    request<{ execution: Record<string, any> }>(`/api/workspaces/${workspaceId}/plan-executions/${encodeURIComponent(executionId)}/resume`, {
      method: "POST",
      body: {},
    }),
  rerunPlanExecution: (workspaceId: string, executionId: string, body: Record<string, unknown> = {}) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/plan-executions/${encodeURIComponent(executionId)}/rerun`, {
      method: "POST",
      body,
    }),

  /* ----------------------------------------------------------- library */
  datasets: (workspaceId: string, signal?: AbortSignal) =>
    request<{ datasets: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/datasets`, { signal }),
  dataset: (workspaceId: string, datasetId: string, signal?: AbortSignal) =>
    request<{ dataset: Record<string, any> }>(`/api/workspaces/${workspaceId}/datasets/${encodeURIComponent(datasetId)}`, { signal }),
  datasetRevisions: (workspaceId: string, signal?: AbortSignal) =>
    request<{ datasets: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/datasets/revisions`, { signal }),
  previewDataset: (workspaceId: string, input: { format: string; content: string }) =>
    request<{ preview: Record<string, any> }>(`/api/workspaces/${workspaceId}/datasets/preview`, { method: "POST", body: input }),
  createDataset: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ dataset: Record<string, any> }>(`/api/workspaces/${workspaceId}/datasets`, { method: "POST", body: input }),
  pinDataset: (workspaceId: string, datasetId: string, pinned: boolean) =>
    request<{ dataset: Record<string, any> }>(`/api/workspaces/${workspaceId}/datasets/${encodeURIComponent(datasetId)}/pin`, {
      method: "POST",
      body: { pinned },
    }),
  downloadDataset: (workspaceId: string, datasetId: string, fallbackName: string) =>
    download(`/api/workspaces/${workspaceId}/datasets/${encodeURIComponent(datasetId)}/download`, fallbackName),
  graders: (workspaceId: string, signal?: AbortSignal) =>
    request<{ graders: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/graders`, { signal }),
  createGrader: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ grader: Record<string, any> }>(`/api/workspaces/${workspaceId}/graders`, { method: "POST", body: input }),
  updateGrader: (workspaceId: string, graderId: string, input: Record<string, unknown>) =>
    request<{ grader: Record<string, any> }>(`/api/workspaces/${workspaceId}/graders/${encodeURIComponent(graderId)}`, { method: "PUT", body: input }),
  deleteGrader: (workspaceId: string, graderId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/graders/${encodeURIComponent(graderId)}`, { method: "DELETE" }),
  qualifyGrader: (workspaceId: string, graderId: string, samples?: unknown[]) =>
    request<{ grader: Record<string, any> }>(`/api/workspaces/${workspaceId}/graders/${encodeURIComponent(graderId)}/qualify`, {
      method: "POST",
      body: samples ? { samples } : {},
    }),
  invalidateGrader: (workspaceId: string, graderId: string, reason: string) =>
    request<{ grader: Record<string, any> }>(`/api/workspaces/${workspaceId}/graders/${encodeURIComponent(graderId)}/invalidate`, {
      method: "POST",
      body: { reason },
    }),
  recalibrateGrader: (workspaceId: string, graderId: string, samples?: unknown[]) =>
    request<{ grader: Record<string, any> }>(`/api/workspaces/${workspaceId}/graders/${encodeURIComponent(graderId)}/recalibrate`, {
      method: "POST",
      body: samples ? { samples } : {},
    }),
  trustCheck: (workspaceId: string, targetId: string) =>
    request<{ trust: Record<string, any> }>(`/api/workspaces/${workspaceId}/targets/${encodeURIComponent(targetId)}/trust-check`, {
      method: "POST",
      body: {},
    }),

  /* ------------------------------------------------------------ quality */
  baselineHistory: (workspaceId: string, suiteId: string, signal?: AbortSignal) =>
    request<{ active: Baseline | null; baselines: Baseline[]; history: Baseline[]; audit: AuditEvent[] }>(
      `/api/workspaces/${workspaceId}/suites/${encodeURIComponent(suiteId)}/baselines/history`,
      { signal },
    ),
  rollbackBaseline: (workspaceId: string, suiteId: string, baselineId: string, reason: string) =>
    request<{ baseline: Baseline; active: Baseline; previousActive: Baseline | null }>(
      `/api/workspaces/${workspaceId}/suites/${encodeURIComponent(suiteId)}/baselines/${encodeURIComponent(baselineId)}/rollback`,
      { method: "POST", body: { reason } },
    ),
  resolveBaseline: (workspaceId: string, suiteId: string, runId: string, signal?: AbortSignal) =>
    request<{ resolution: Record<string, unknown> }>(
      `/api/workspaces/${workspaceId}/suites/${encodeURIComponent(suiteId)}/baselines/resolve?runId=${encodeURIComponent(runId)}`,
      { signal },
    ),
  approveBaseline: (
    workspaceId: string,
    suiteId: string,
    body: { runId: string; reason: string; label?: string; note?: string; expectedActiveId?: string | null },
  ) =>
    request<{ baseline: Baseline; active: Baseline; resolution: Record<string, unknown> }>(
      `/api/workspaces/${workspaceId}/suites/${encodeURIComponent(suiteId)}/baselines/approve`,
      { method: "POST", body },
    ),
  baselineResolution: (workspaceId: string, runId: string, signal?: AbortSignal) =>
    request<{ resolution: Record<string, any> }>(`/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/baseline-resolution`, { signal }),

  syncRegressions: (workspaceId: string, runId: string) =>
    request<{ regressions: Array<Record<string, any>>; created: number; updated: number; comparison: Record<string, any> | null; message?: string }>(
      `/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/regressions/sync`,
      { method: "POST", body: {} },
    ),
  regressions: (workspaceId: string, filters: { status?: string; runId?: string; caseId?: string; ownerId?: string; q?: string } = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
    const query = params.toString();
    return request<{ regressions: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/regressions${query ? `?${query}` : ""}`, { signal });
  },
  regression: (workspaceId: string, regressionId: string, signal?: AbortSignal) =>
    request<{ regression: Record<string, any> }>(`/api/workspaces/${workspaceId}/regressions/${encodeURIComponent(regressionId)}`, { signal }),
  transitionRegression: (workspaceId: string, regressionId: string, body: Record<string, unknown>) =>
    request<{ regression: Record<string, any> }>(`/api/workspaces/${workspaceId}/regressions/${encodeURIComponent(regressionId)}/transition`, {
      method: "POST",
      body,
    }),

  previewCapture: (workspaceId: string, runId: string, caseId: string) =>
    request<{ preview: Record<string, any> }>(`/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/captures/preview`, {
      method: "POST",
      body: { caseId },
    }),
  createCapture: (workspaceId: string, body: Record<string, unknown>) =>
    request<{ capture: Record<string, any> }>(`/api/workspaces/${workspaceId}/captures`, { method: "POST", body }),
  captures: (workspaceId: string, status?: string, signal?: AbortSignal) =>
    request<{ captures: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/captures${status ? `?status=${encodeURIComponent(status)}` : ""}`, { signal }),
  capture: (workspaceId: string, captureId: string, signal?: AbortSignal) =>
    request<{ capture: Record<string, any> }>(`/api/workspaces/${workspaceId}/captures/${encodeURIComponent(captureId)}`, { signal }),
  draftCaptureCase: (workspaceId: string, captureId: string, body: Record<string, unknown>) =>
    request<{ capture: Record<string, any>; draftCase: Record<string, any>; case: Record<string, any>; created?: boolean }>(
      `/api/workspaces/${workspaceId}/captures/${encodeURIComponent(captureId)}/draft-case`,
      { method: "POST", body },
    ),
  publishCapture: (workspaceId: string, captureId: string, body: Record<string, unknown>) =>
    request<{ capture: Record<string, any>; case: Record<string, any>; publishedCase?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/captures/${encodeURIComponent(captureId)}/publish`,
      { method: "POST", body },
    ),
  rerunCapture: (workspaceId: string, captureId: string, body: Record<string, unknown> = {}) =>
    request<{ run: Run; created?: boolean }>(`/api/workspaces/${workspaceId}/captures/${encodeURIComponent(captureId)}/rerun`, {
      method: "POST",
      body,
    }),

  /* -------------------------------------------------------- connections */
  providerCatalogue: (workspaceId: string, signal?: AbortSignal) =>
    request<{ providers: Array<Record<string, any>>; source?: string; updatedAt?: string; error?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/provider-catalogue`,
      { signal },
    ),
  toolCatalogue: (workspaceId: string, signal?: AbortSignal) =>
    request<{ version: string; tools: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/tool-catalogue`,
      { signal },
    ),
  providerCatalogueModels: (workspaceId: string, providerId: string, signal?: AbortSignal) =>
    request<{ provider: string; models: Array<Record<string, any>>; source?: string; updatedAt?: string; error?: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/provider-catalogue/${encodeURIComponent(providerId)}/models`,
      { signal },
    ),
  providerPresets: (workspaceId: string, signal?: AbortSignal) =>
    request<{ presets: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/connections/provider-presets`, { signal }),
  oauthStatus: (workspaceId: string, signal?: AbortSignal) =>
    request<{ supported: boolean; replacement?: string }>(`/api/workspaces/${workspaceId}/connections/oauth/status`, { signal }),
  startOauth: (workspaceId: string, input: Record<string, unknown>) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/connections/oauth/start`, { method: "POST", body: input }),
  oauthSession: (workspaceId: string, sessionId: string, signal?: AbortSignal) =>
    request<Record<string, any>>(
      `/api/workspaces/${workspaceId}/connections/oauth/status?session=${encodeURIComponent(sessionId)}`,
      { signal },
    ),
  connectAgentServer: (workspaceId: string, input: Record<string, unknown>) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/connections/agent-servers`, { method: "POST", body: input }),
  syncConnectionTargets: (workspaceId: string, connectionId: string) =>
    request<{ created: number; targets: Array<Record<string, unknown>> }>(
      `/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}/sync-targets`,
      { method: "POST", body: {} },
    ),
  connectionHealth: (workspaceId: string, connectionId?: string, signal?: AbortSignal) =>
    request<{ connections: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/connections/health${connectionId ? `?id=${encodeURIComponent(connectionId)}` : ""}`,
      { signal },
    ),
  connectionAgents: (workspaceId: string, connectionId: string, signal?: AbortSignal) =>
    request<{ connection?: Record<string, any>; agents: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}/agents`,
      { signal },
    ),
  agentServerAgentDetail: (workspaceId: string, connectionId: string, agentId: string, signal?: AbortSignal) =>
    request<AgentServerDetail>(
      `/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}/agents/${encodeURIComponent(agentId)}`,
      { signal },
    ),
  providerModels: (workspaceId: string, connectionId: string, signal?: AbortSignal) =>
    request<{ provider: string; models: Array<{ id: string; name?: string }> }>(
      `/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}/models`,
      { signal },
    ),
  settingsTools: (workspaceId: string, signal?: AbortSignal) =>
    request<{ secretsConfigured: boolean; tools: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/settings/tools`, { signal }),
  createSettingTool: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ tool: Record<string, any> }>(`/api/workspaces/${workspaceId}/settings/tools`, { method: "POST", body: input }),
  updateSettingTool: (workspaceId: string, toolId: string, input: Record<string, unknown>) =>
    request<{ tool: Record<string, any> }>(`/api/workspaces/${workspaceId}/settings/tools/${encodeURIComponent(toolId)}`, { method: "PUT", body: input }),
  deleteSettingTool: (workspaceId: string, toolId: string) =>
    request<{ deleted: boolean }>(`/api/workspaces/${workspaceId}/settings/tools/${encodeURIComponent(toolId)}`, { method: "DELETE" }),
  webSearchSettings: (workspaceId: string, signal?: AbortSignal) =>
    request<{ secretsConfigured: boolean; providers: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/settings/web-search`,
      { signal },
    ),
  saveWebSearch: (workspaceId: string, provider: string, input: Record<string, unknown>) =>
    request<{ credential: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/settings/web-search/${encodeURIComponent(provider)}`,
      { method: "PUT", body: input },
    ),
  deleteWebSearch: (workspaceId: string, provider: string) =>
    request<{ deleted: boolean }>(
      `/api/workspaces/${workspaceId}/settings/web-search/${encodeURIComponent(provider)}`,
      { method: "DELETE" },
    ),
  testWebSearch: (workspaceId: string, provider: string, input: Record<string, unknown> = {}) =>
    request<Record<string, any>>(
      `/api/workspaces/${workspaceId}/settings/web-search/${encodeURIComponent(provider)}/test`,
      { method: "POST", body: input },
    ),
  mcpConnections: (workspaceId: string, signal?: AbortSignal) =>
    request<{ secretsConfigured: boolean; connections: Array<Record<string, any>> }>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections`,
      { signal },
    ),
  createMcpConnection: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ connection: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections`,
      { method: "POST", body: input },
    ),
  updateMcpConnection: (workspaceId: string, connectionId: string, input: Record<string, unknown>) =>
    request<{ connection: Record<string, any> }>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections/${encodeURIComponent(connectionId)}`,
      { method: "PUT", body: input },
    ),
  deleteMcpConnection: (workspaceId: string, connectionId: string) =>
    request<{ deleted: boolean }>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections/${encodeURIComponent(connectionId)}`,
      { method: "DELETE" },
    ),
  testMcpConnection: (workspaceId: string, connectionId: string) =>
    request<Record<string, any>>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections/${encodeURIComponent(connectionId)}/test`,
      { method: "POST", body: {} },
    ),
  startMcpOauth: (workspaceId: string, input: Record<string, unknown>) =>
    request<Record<string, any>>(
      `/api/workspaces/${workspaceId}/settings/mcp-connections/oauth/start`,
      { method: "POST", body: input },
    ),
  connections: (workspaceId: string, signal?: AbortSignal) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/connections`, { signal }),
  createProvider: (workspaceId: string, input: Record<string, unknown>) =>
    request<{ connection: Record<string, any> }>(`/api/workspaces/${workspaceId}/connections/providers`, { method: "POST", body: input }),
  updateProvider: (workspaceId: string, connectionId: string, input: Record<string, unknown>) =>
    request<{ connection: Record<string, any> }>(`/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}`, { method: "PUT", body: input }),
  deleteProvider: (workspaceId: string, connectionId: string) =>
    request<{ ok: boolean }>(`/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" }),
  testConnection: (workspaceId: string, connectionId: string, input: Record<string, unknown> = {}) =>
    request<{ test: Record<string, any>; connection?: Record<string, any> }>(`/api/workspaces/${workspaceId}/connections/${encodeURIComponent(connectionId)}/test`, {
      method: "POST",
      body: input,
    }),
  runners: (workspaceId: string, signal?: AbortSignal) =>
    request<{ runners: Array<Record<string, any>>; serverId?: string }>(`/api/workspaces/${workspaceId}/runners`, { signal }),
  createRunner: (workspaceId: string, input: Record<string, unknown>) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/runners`, { method: "POST", body: input }),
  runnerPairingToken: (workspaceId: string, runnerId: string, body: Record<string, unknown> = {}) =>
    request<Record<string, any>>(`/api/workspaces/${workspaceId}/runners/${encodeURIComponent(runnerId)}/pairing-token`, { method: "POST", body }),
  runnerJobs: (workspaceId: string, runnerId: string, signal?: AbortSignal) =>
    request<{ jobs: Array<Record<string, any>> }>(`/api/workspaces/${workspaceId}/runners/${encodeURIComponent(runnerId)}/jobs`, { signal }),
  revokeRunner: (workspaceId: string, runnerId: string, reason?: string) =>
    request<{ runner: Record<string, any> }>(`/api/workspaces/${workspaceId}/runners/${encodeURIComponent(runnerId)}/revoke`, {
      method: "POST",
      body: reason ? { reason } : {},
    }),
  assignRunRunner: (workspaceId: string, runId: string, runnerId: string | null) =>
    request<{ run: Run }>(`/api/workspaces/${workspaceId}/runs/${encodeURIComponent(runId)}/runner`, { method: "POST", body: { runnerId } }),
  pairingConfig: (signal?: AbortSignal) =>
    request<{
      protocolVersion: string;
      product?: string;
      issuer: string;
      enrollment_protocol_version?: string;
      enrollment_inspect_url?: string;
      enrollment_claim_url?: string;
      enrollment_token_ttl_seconds?: number;
      permissions: PairingPermission[];
    }>("/api/pairing/config", { signal }),
  createServerEnrollment: (
    workspaceId: string,
    body: { name?: string; expectedServerUrl?: string | null; requestedPermissions?: PairingPermission[] },
  ) =>
    request<CreateServerEnrollmentResponse>(`/api/workspaces/${workspaceId}/server-enrollments`, {
      method: "POST",
      body,
    }),
  getServerEnrollment: (workspaceId: string, enrollmentId: string, signal?: AbortSignal) =>
    request<{ enrollment: ServerEnrollment }>(
      `/api/workspaces/${workspaceId}/server-enrollments/${encodeURIComponent(enrollmentId)}`,
      { signal },
    ),
  confirmServerEnrollment: (
    workspaceId: string,
    enrollmentId: string,
    body: { dpopPublicJwk: unknown; name?: string; permissions?: PairingPermission[] },
    dpopProof: string,
  ) =>
    request<ConfirmServerEnrollmentResponse>(
      `/api/workspaces/${workspaceId}/server-enrollments/${encodeURIComponent(enrollmentId)}/confirm`,
      { method: "POST", headers: { dpop: dpopProof }, body },
    ),
  cancelServerEnrollment: (workspaceId: string, enrollmentId: string) =>
    request<{ enrollment: ServerEnrollment }>(
      `/api/workspaces/${workspaceId}/server-enrollments/${encodeURIComponent(enrollmentId)}/cancel`,
      { method: "POST", body: {} },
    ),
  telemetry: (signal?: AbortSignal) => request<ProductTelemetryStatus>("/api/telemetry", { signal }),
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.issues?.length) return `${error.message}: ${error.issues.map((issue) => issue.path ? `${issue.path}: ${issue.message}` : issue.message).join("; ")}`;
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return String(error);
}

export function hasRole(role: WorkspaceRole | undefined, required: WorkspaceRole): boolean {
  const rank: Record<WorkspaceRole, number> = { viewer: 1, runner: 2, editor: 3, owner: 4 };
  return Boolean(role && rank[role] >= rank[required]);
}
