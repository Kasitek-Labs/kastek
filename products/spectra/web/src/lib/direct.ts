import { managedFetch, ApiError } from "./managed";
import {
  createDpopProof,
  deleteDpopKey,
  dpopKeyStore,
  generateDpopKey,
  loadDpopKey,
  purgeOrphanedDpopKeys,
  storeDpopKey,
  type DpopKeyRecord,
  type DpopPublicJwk,
} from "./dpop";
import type {
  ConfirmServerEnrollmentResponse,
  DirectBaseline,
  DirectCapabilities,
  DirectCompareOutput,
  DirectConnection,
  DirectResultDetail,
  DirectResultEntry,
  DirectServerIdentity,
  DirectSuiteDetail,
  DirectSuiteEntry,
  DirectTargetEntry,
  PairingPermission,
  RunCoverage,
  SkippedTaskRecord,
} from "./types";

export const PAIRINGS_KEY = "spectra.pairings.v1";
export const ACTIVE_PAIRING_KEY = "spectra.activePairing.v1";
/** Legacy static-credential metadata keys are purged on load and require re-pairing. */
export const LEGACY_DIRECT_CONNECTIONS_KEY = "spectra.directConnections.v1";
export const LEGACY_ACTIVE_DIRECT_KEY = "spectra.activeDirect.v1";
export const DIRECT_LEGACY_KEYS_FOR_TEST = {
  connections: LEGACY_DIRECT_CONNECTIONS_KEY,
  active: LEGACY_ACTIVE_DIRECT_KEY,
} as const;
export const SUPPORTED_DIRECT_API_VERSION = "1.0";
export const REQUIRED_DIRECT_CAPABILITIES = ["workspace", "suites", "targets", "runs", "results", "baselines", "compare", "serverPairing"] as const;
export const PAIRING_PROTOCOL_VERSION = "1.0";

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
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
 * Purge the former static API-token console credential metadata. The old
 * console never persisted tokens, but removing its keys ensures no stale
 * static-credential workflow is restored; users pair again with a one-time code.
 */
export function purgeLegacyConsoleCredentials(storage: StorageLike | null = browserStorage()): boolean {
  if (!storage) return false;
  let removed = false;
  for (const key of [LEGACY_DIRECT_CONNECTIONS_KEY, LEGACY_ACTIVE_DIRECT_KEY]) {
    try {
      if (storage.getItem(key) !== null) {
        storage.removeItem(key);
        removed = true;
      }
    } catch {
      // Ignore unavailable storage.
    }
  }
  return removed;
}

export async function purgeOrphanedBrowserKeys(connections: DirectConnection[]): Promise<void> {
  await purgeOrphanedDpopKeys(connections.map((connection) => connection.id));
}

export function normalizeServerUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new DirectError("invalid_url", "Enter the URL of your self-hosted evaluation server");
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
    throw new DirectError("invalid_url", "Server URL must not include credentials");
  }
  if (url.search || url.hash) {
    throw new DirectError("invalid_url", "Server URL must not contain a query string or fragment");
  }
  if (url.protocol === "http:" && !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
    throw new DirectError("insecure_url", "Use HTTPS for a remote evaluation server");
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

function textField(record: Record<string, unknown>, key: string, fallback = ""): string {
  return typeof record[key] === "string" ? record[key] as string : fallback;
}

export function loadDirectConnections(storage: StorageLike | null = browserStorage()): DirectConnection[] {
  if (!storage) return [];
  try {
    purgeLegacyConsoleCredentials(storage);
    const raw = storage.getItem(PAIRINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const result: DirectConnection[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const record = item as Record<string, unknown>;
      if (
        typeof record.id !== "string"
        || typeof record.pairingId !== "string"
        || typeof record.workspaceId !== "string"
        || typeof record.baseUrl !== "string"
        || typeof record.serverId !== "string"
        || typeof record.apiVersion !== "string"
        || !Array.isArray(record.capabilities)
        || !Array.isArray(record.permissions)
      ) {
        continue;
      }
      // Whitelist non-secret metadata only. Access tokens, pairing codes and
      // private keys can never be restored from browser storage.
      result.push({
        id: record.id,
        pairingId: record.pairingId,
        workspaceId: record.workspaceId,
        name: textField(record, "name", directServerLabel(record.baseUrl)),
        baseUrl: record.baseUrl,
        apiVersion: record.apiVersion,
        serverVersion: textField(record, "serverVersion"),
        workspaceName: textField(record, "workspaceName", "Local workspace"),
        serverId: record.serverId,
        serverName: textField(record, "serverName"),
        serverKeyThumbprint: textField(record, "serverKeyThumbprint"),
        issuer: textField(record, "issuer"),
        capabilities: (record.capabilities as unknown[]).filter((value): value is string => typeof value === "string"),
        permissions: (record.permissions as unknown[]).filter((value): value is string => typeof value === "string"),
        lastConnectedAt: textField(record, "lastConnectedAt"),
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
    storage.setItem(PAIRINGS_KEY, JSON.stringify(connections));
  } catch {
    // Storage unavailable; the paired session still works in this tab.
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
  if (getActiveDirectId(storage) === id) setActiveDirectId(null, storage);
  return next;
}

export function getActiveDirectId(storage: StorageLike | null = browserStorage()): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(ACTIVE_PAIRING_KEY);
  } catch {
    return null;
  }
}

export function setActiveDirectId(id: string | null, storage: StorageLike | null = browserStorage()): void {
  if (!storage) return;
  try {
    if (id) storage.setItem(ACTIVE_PAIRING_KEY, id);
    else storage.removeItem(ACTIVE_PAIRING_KEY);
  } catch {
    // Ignore storage errors.
  }
}

interface DirectTokenEntry {
  accessToken: string;
  expiresAt: number;
  permissions: string[];
  destination?: { workspaceId: string; serverUrl: string };
}

/** Access tokens live in module memory only and are cleared on logout, switch and revocation. */
const directTokens = new Map<string, DirectTokenEntry>();
const tokenRequests = new Map<string, Promise<DirectTokenEntry>>();
// A response can arrive after logout or a server switch. Invalidate work already
// in flight as well as cached tokens, including before a pairing has an ID.
let session = new AbortController();
const connectionSessions = new Map<string, AbortController>();

function connectionSignal(id: string): AbortSignal {
  let controller = connectionSessions.get(id);
  if (!controller) {
    controller = new AbortController();
    connectionSessions.set(id, controller);
  }
  return controller.signal;
}

export function getDirectToken(connectionId: string): string | null {
  return directTokens.get(connectionId)?.accessToken ?? null;
}

export function getDirectPermissions(connectionId: string): string[] | null {
  return directTokens.get(connectionId)?.permissions ?? null;
}

export function getDirectTokenExpiresAt(connectionId: string): number | null {
  return directTokens.get(connectionId)?.expiresAt ?? null;
}

export function setDirectToken(connectionId: string, token: string, expiresAt?: string | number, permissions?: string[]): void {
  if (!token) directTokens.delete(connectionId);
  else directTokens.set(connectionId, {
    accessToken: token,
    expiresAt: typeof expiresAt === "number" ? expiresAt : expiresAt ? Date.parse(expiresAt) : Date.now() + 60_000,
    permissions: permissions ?? ["read"],
  });
}

export function clearDirectToken(connectionId: string): void {
  connectionSessions.get(connectionId)?.abort();
  connectionSessions.delete(connectionId);
  tokenRequests.delete(connectionId);
  directTokens.delete(connectionId);
}

export function clearAllDirectTokens(): void {
  session.abort();
  session = new AbortController();
  for (const controller of connectionSessions.values()) controller.abort();
  connectionSessions.clear();
  directTokens.clear();
  tokenRequests.clear();
}

export interface DirectRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  method?: string;
  body?: unknown;
}

export interface DirectPairingOptions {
  fetchImpl?: typeof fetch;
  origin?: string;
  now?: () => Date;
  workspaceId?: string;
}

function currentOrigin(options: { origin?: string } = {}): string {
  if (options.origin) return options.origin;
  const location = (globalThis as { location?: { origin?: string } }).location;
  if (location?.origin && location.origin !== "null") return location.origin;
  return "";
}

function parseErrorPayload(body: unknown): {
  code?: string;
  message?: string;
  issues?: Array<{ path?: string; message: string }>;
  payload?: Record<string, unknown>;
} {
  if (!body || typeof body !== "object") return {};
  const payload = body as Record<string, unknown>;
  let code: string | undefined;
  let message: string | undefined;
  let rawIssues: unknown;
  const error = payload.error;
  if (typeof error === "string") message = error;
  else if (error && typeof error === "object") {
    const nested = error as Record<string, unknown>;
    if (typeof nested.message === "string") message = nested.message;
    if (typeof nested.code === "string") code = nested.code;
    rawIssues = nested.issues;
  }
  if (typeof payload.code === "string") code = payload.code;
  rawIssues ??= payload.issues;
  const issues = Array.isArray(rawIssues)
    ? rawIssues.map((issue) =>
        typeof issue === "string"
          ? { message: issue }
          : { ...(issue && typeof issue === "object" && "path" in issue ? { path: String((issue as { path?: unknown }).path) } : {}), message: String((issue as { message?: unknown })?.message ?? "Invalid value") },
      )
    : undefined;
  return {
    ...(code ? { code } : {}),
    ...(message ? { message } : {}),
    ...(issues ? { issues } : {}),
    payload,
  };
}

function networkError(error: unknown): DirectError {
  if (error instanceof DOMException && error.name === "AbortError") throw error;
  const detail = error instanceof Error ? `${error.name} ${error.message}`.toLowerCase() : "";
  if (/local network|private network|permission|blocked/.test(detail)) {
    return new DirectError(
      "local_network_denied",
      "The browser blocked local network access to this self-hosted server. Allow local network access for this page in site settings (or use HTTPS), then retry.",
    );
  }
  return new DirectError(
    "network",
    "Could not reach the self-hosted server. Check that it is running, that this page is allowed in EVALS_CORS_ORIGINS, and allow local network permission if the browser prompted for it, then retry.",
  );
}

async function directPublicRequest<T>(
  baseUrl: string,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  options: { fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}${path}`, {
      method: init.method ?? "GET",
      headers: {
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    throw networkError(error);
  }
  let body: unknown = undefined;
  try { body = await response.json(); } catch { body = undefined; }
  if (!response.ok) {
    const parsed = parseErrorPayload(body);
    const code = parsed.code ?? `HTTP_${response.status}`;
    throw new DirectError(code, parsed.message ?? `Self-hosted server returned ${response.status}`, {
      status: response.status,
      ...(parsed.issues ? { issues: parsed.issues } : {}),
      ...(parsed.payload ? { payload: parsed.payload } : {}),
    });
  }
  return body as T;
}

async function spectraApiRequest<T>(path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await managedFetch(path, {
      method: init.method ?? "GET",
      headers: init.headers,
      ...(init.body !== undefined ? { body: init.body } : {}),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new DirectError(error.code.toLowerCase(), error.message, { status: error.status, ...(error.issues ? { issues: error.issues } : {}) });
    }
    throw error;
  }
  return (await response.json()) as T;
}

async function spectraDpopProof(
  privateKey: CryptoKey,
  publicJwk: DpopPublicJwk,
  method: string,
  path: string,
  options: DirectPairingOptions = {},
): Promise<string> {
  return await createDpopProof({
    privateKey,
    publicJwk,
    method,
    url: `${currentOrigin(options)}${path}`,
  });
}

interface AccessTokenResponse {
  accessToken: string;
  tokenType: "DPoP";
  expiresAt: string;
  permissions: string[];
  pairingId: string;
  workspaceId: string;
  server?: { id: string; url: string; name: string; keyThumbprint: string };
}

async function requestAccessToken(
  connection: Pick<DirectConnection, "id" | "workspaceId" | "baseUrl">,
  key: DpopKeyRecord,
  options: DirectPairingOptions = {},
): Promise<DirectTokenEntry> {
  const path = `/api/workspaces/${encodeURIComponent(connection.workspaceId)}/server-pairings/${encodeURIComponent(connection.id)}/token`;
  const proof = await spectraDpopProof(key.privateKey, key.publicJwk, "POST", path, options);
  try {
    const result = await spectraApiRequest<AccessTokenResponse>(path, {
      method: "POST",
      headers: { dpop: proof },
      body: {},
    });
    if (!result?.accessToken || !result.expiresAt) {
      throw new DirectError("invalid_response", "Spectra did not return a paired access token");
    }
    if (result.pairingId !== connection.id || result.workspaceId !== connection.workspaceId ||
        result.server?.url !== connection.baseUrl || result.tokenType !== "DPoP") {
      throw new DirectError("invalid_response", "The paired server or workspace has changed. Check the connection.");
    }
    return {
      accessToken: result.accessToken,
      destination: { workspaceId: result.workspaceId, serverUrl: result.server.url },
      expiresAt: Date.parse(result.expiresAt),
      permissions: Array.isArray(result.permissions) ? result.permissions : ["read"],
    };
  } catch (error) {
    if (error instanceof DirectError) {
      const code = error.code.toUpperCase();
      if (code === "PAIRING_REVOKED" || code === "PAIRING_NOT_ACTIVE" || code === "NOT_FOUND") {
        throw new DirectError("revoked", "This server pairing was revoked. Pair it again with a new one-time code.", { status: error.status });
      }
      if (code === "UNAUTHORIZED" || error.status === 401) {
        throw new DirectError("reauth_required", "Sign in to Spectra to renew this paired server session.", { status: error.status });
      }
      throw new DirectError("token_failed", error.message, { status: error.status });
    }
    throw error;
  }
}

async function ensureAccessToken(
  connection: Pick<DirectConnection, "id" | "workspaceId" | "baseUrl">,
  options: DirectPairingOptions & { force?: boolean } = {},
): Promise<DirectTokenEntry> {
  const existing = directTokens.get(connection.id);
  // Browser storage is editable. Only send a cached or shared token to the
  // destination confirmed by the authenticated Spectra API.
  function checkDestination(entry: DirectTokenEntry) {
    const target = entry.destination;
    if (target && (target.workspaceId !== connection.workspaceId || target.serverUrl !== connection.baseUrl)) {
      throw new DirectError("invalid_response", "The server does not match this pairing.");
    }
    return entry;
  }
  const now = (options.now ? options.now() : new Date()).getTime();
  if (!options.force && existing && existing.expiresAt - now > 10_000) return checkDestination(existing);
  const pending = tokenRequests.get(connection.id);
  if (pending) return checkDestination(await pending);
  const signal = connectionSignal(connection.id);
  const request = (async () => {
    const key = await loadDpopKey(connection.id);
    signal.throwIfAborted();
    if (!key) {
      throw new DirectError("reauth_required", "This browser no longer has the pairing key. Pair the server again with a new one-time code.");
    }
    const entry = await requestAccessToken(connection, key, options);
    signal.throwIfAborted();
    directTokens.set(connection.id, entry);
    return entry;
  })();
  tokenRequests.set(connection.id, request);
  try {
    return await request;
  } finally {
    if (tokenRequests.get(connection.id) === request) tokenRequests.delete(connection.id);
  }
}

async function verifyDirectCapabilities(
  baseUrl: string,
  options: DirectPairingOptions = {},
): Promise<{ capabilities: DirectCapabilities; granted: Set<string> }> {
  const capabilities = await directPublicRequest<DirectCapabilities>(baseUrl, "/api/capabilities", {}, options);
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
  const pairingInfo = (capabilities as DirectCapabilities).pairing;
  if (!pairingInfo || pairingInfo.protocolVersion !== PAIRING_PROTOCOL_VERSION) {
    throw new DirectError("unsupported_capability", "Server does not support secure server pairing protocol 1.0");
  }
  if (!pairingInfo.enabled) {
    throw new DirectError(
      "pairing_disabled",
      "Server pairing is not enabled on this evaluation server. Run: evals pairing init --issuer <Spectra URL> --workspace <workspaceId> --permissions read,run",
    );
  }
  return { capabilities, granted };
}

interface PairingContextResponse {
  protocolVersion: string;
  serverId: string;
  serverName: string;
  serverUrl: string;
  publicJwk: DpopPublicJwk;
  keyThumbprint: string;
  expectedIssuer: string;
  expectedWorkspaceId: string;
  permissions: string[];
  expiresAt: string;
  apiVersion?: string;
  serverVersion?: string | null;
}

interface SpectraPairingPublic {
  id: string;
  workspaceId: string;
  serverId: string;
  serverUrl: string;
  serverName: string;
  serverKeyThumbprint: string;
  dpopJkt: string;
  localPermissions: string[];
  effectivePermissions: string[];
  issuer: string;
  status: string;
}

interface SpectraPairingResponse {
  pairing: SpectraPairingPublic;
  pairingToken: string;
  expiresAt: string;
  permissions: string[];
}

function pairingErrorMessage(error: unknown): DirectError {
  if (error instanceof DirectError) return error;
  if (error instanceof ApiError) {
    return new DirectError(error.code.toLowerCase(), error.message, { status: error.status, ...(error.issues ? { issues: error.issues } : {}) });
  }
  return new DirectError("pairing_failed", error instanceof Error ? error.message : String(error));
}

function workspaceIdFromConnection(connection: Pick<DirectConnection, "workspaceId">): string {
  return connection.workspaceId;
}

export interface DirectPairingResult {
  connection: DirectConnection;
  accessToken: string;
  permissions: string[];
}

export async function probeDirectServerIdentity(
  baseUrl: string,
  options: DirectPairingOptions = {},
): Promise<DirectServerIdentity> {
  const normalized = normalizeServerUrl(baseUrl);
  const identity = await directPublicRequest<DirectServerIdentity>(normalized, "/api/pairing/identity", {}, options);
  const hasServerId = typeof identity?.serverId === "string" && identity.serverId.trim().length > 0;
  const isUninitializedEnrollable =
    Boolean(identity) &&
    typeof identity === "object" &&
    identity.serverId === null &&
    typeof identity.protocolVersion === "string" &&
    identity.protocolVersion.trim().length > 0 &&
    (identity.enrollmentSupported === true || (Array.isArray(identity.modes) && identity.modes.includes("enrollment")));
  if (!identity || typeof identity !== "object" || (!hasServerId && !isUninitializedEnrollable)) {
    throw new DirectError("invalid_server", "Evaluation server did not return a valid pairing identity");
  }
  return {
    ...identity,
    serverId: hasServerId ? identity.serverId!.trim() : null,
    serverUrl: identity.serverUrl || normalized,
  };
}

export async function claimDirectServerEnrollment(
  input: {
    enrollmentId: string;
    workspaceId: string;
    name?: string;
    permissions?: PairingPermission[];
    expectedServerUrl?: string | null;
  },
  options: DirectPairingOptions = {},
): Promise<DirectPairingResult> {
  const signal = session.signal;
  const workspaceId = input.workspaceId;
  if (!workspaceId) throw new DirectError("invalid_workspace", "Select a Spectra workspace before connecting a server");
  const enrollmentId = input.enrollmentId.trim();
  if (!enrollmentId) throw new DirectError("invalid_enrollment", "Enrollment ID is required");
  try {
    const keyPair = await generateDpopKey();
    const dpopPublicJwk = keyPair.publicJwk;
    const confirmEnrollPath = `/api/workspaces/${encodeURIComponent(workspaceId)}/server-enrollments/${encodeURIComponent(enrollmentId)}/confirm`;
    const confirmEnrollProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: `${currentOrigin(options)}${confirmEnrollPath}`,
    });
    const confirmed = await spectraApiRequest<ConfirmServerEnrollmentResponse>(confirmEnrollPath, {
      method: "POST",
      headers: { dpop: confirmEnrollProof },
      body: {
        dpopPublicJwk,
        ...(input.name?.trim() ? { name: input.name.trim().slice(0, 120) } : {}),
        ...(input.permissions?.length ? { permissions: input.permissions } : {}),
      },
    });
    if (!confirmed?.pairing?.id || !confirmed.pairingToken || !confirmed.pairing.serverUrl) {
      throw new DirectError("invalid_response", "Spectra did not return a pairing token for this enrollment");
    }
    const serverUrl = normalizeServerUrl(confirmed.pairing.serverUrl);
    if (input.expectedServerUrl) {
      const expected = normalizeServerUrl(input.expectedServerUrl);
      if (new URL(serverUrl).origin !== new URL(expected).origin) {
        throw new DirectError("server_mismatch", "Claimed evaluation server origin does not match the expected server URL");
      }
    }
    if (confirmed.claimUrl) {
      let parsedClaim: URL;
      try {
        parsedClaim = new URL(confirmed.claimUrl);
      } catch {
        throw new DirectError("invalid_response", "Spectra returned an invalid claim URL");
      }
      if (parsedClaim.origin !== new URL(serverUrl).origin || !parsedClaim.pathname.endsWith("/api/pairing/claim")) {
        throw new DirectError("invalid_response", "Claim URL does not match the enrolled evaluation server");
      }
    }
    const claimUrl = `${serverUrl}/api/pairing/claim`;
    const pairingId = confirmed.pairing.id;
    signal.throwIfAborted();
    const claimProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: claimUrl,
      accessToken: confirmed.pairingToken,
    });
    const fetchImpl = options.fetchImpl ?? fetch;
    let claimResponse: Response;
    try {
      claimResponse = await fetchImpl(claimUrl, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `DPoP ${confirmed.pairingToken}`,
          dpop: claimProof,
        },
        body: JSON.stringify({
          enrollmentId,
          pairingToken: confirmed.pairingToken,
        }),
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      });
    } catch (error) {
      throw networkError(error);
    }
    let claimBody: unknown;
    try { claimBody = await claimResponse.json(); } catch { claimBody = undefined; }
    if (!claimResponse.ok) {
      const parsed = parseErrorPayload(claimBody);
      const codeValue = parsed.code ?? `HTTP_${claimResponse.status}`;
      throw new DirectError(codeValue.toLowerCase(), parsed.message ?? `Evaluation server rejected the enrollment claim (${claimResponse.status})`, {
        status: claimResponse.status,
        ...(parsed.payload ? { payload: parsed.payload } : {}),
      });
    }
    const claimed = claimBody as { receipt?: string };
    if (!claimed?.receipt) {
      throw new DirectError("invalid_response", "Evaluation server did not return a pairing receipt");
    }
    const confirmPairingPath = `/api/workspaces/${encodeURIComponent(workspaceId)}/server-pairings/${encodeURIComponent(pairingId)}/confirm`;
    const confirmPairingProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: `${currentOrigin(options)}${confirmPairingPath}`,
    });
    signal.throwIfAborted();
    const activated = await spectraApiRequest<{ pairing: SpectraPairingPublic }>(confirmPairingPath, {
      method: "POST",
      headers: { dpop: confirmPairingProof },
      body: { receipt: claimed.receipt },
    });
    const now = (options.now ? options.now() : new Date()).toISOString();
    await storeDpopKey({ pairingId, privateKey: keyPair.privateKey, publicJwk: dpopPublicJwk, createdAt: now });
    const capabilities = await directPublicRequest<DirectCapabilities>(serverUrl, "/api/capabilities", {}, options).catch(() => null);
    const serverName = input.name?.trim().slice(0, 80) || activated.pairing.serverName || confirmed.pairing.serverName || directServerLabel(serverUrl);
    const connection: DirectConnection = {
      id: pairingId,
      pairingId,
      workspaceId,
      name: serverName,
      baseUrl: serverUrl,
      apiVersion: typeof capabilities?.apiVersion === "string" ? capabilities.apiVersion : SUPPORTED_DIRECT_API_VERSION,
      serverVersion: typeof capabilities?.serverVersion === "string"
        ? capabilities.serverVersion
        : (confirmed.enrollment.serverVersion ?? ""),
      workspaceName: "Local workspace",
      serverId: activated.pairing.serverId,
      serverName: activated.pairing.serverName,
      serverKeyThumbprint: activated.pairing.serverKeyThumbprint,
      issuer: activated.pairing.issuer,
      capabilities: Array.isArray(capabilities?.capabilities) ? [...new Set(capabilities.capabilities)].sort() : [],
      permissions: activated.pairing.effectivePermissions ?? activated.pairing.localPermissions ?? [],
      lastConnectedAt: now,
    };
    signal.throwIfAborted();
    const tokenEntry = await ensureAccessToken(connection, options);
    try {
      const workspace = await pairedRequest<{ workspace?: { name?: string } }>(connection, "/api/workspace", {}, options);
      if (typeof workspace?.workspace?.name === "string") connection.workspaceName = workspace.workspace.name;
    } catch (error) {
      if (error instanceof DirectError && error.code === "revoked") {
        await deleteDpopKey(pairingId);
      }
      throw error;
    }
    signal.throwIfAborted();
    connection.permissions = tokenEntry.permissions;
    return { connection, accessToken: tokenEntry.accessToken, permissions: tokenEntry.permissions };
  } catch (error) {
    throw pairingErrorMessage(error);
  }
}

export async function pairDirectConnection(
  input: { name?: string; baseUrl: string; code: string; workspaceId: string },
  options: DirectPairingOptions = {},
): Promise<DirectPairingResult> {
  const baseUrl = normalizeServerUrl(input.baseUrl);
  const signal = session.signal;
  const code = String(input.code ?? "").trim();
  if (!code) throw new DirectError("invalid_code", "Enter the one-time pairing code from your evaluation server");
  const workspaceId = input.workspaceId;
  if (!workspaceId) throw new DirectError("invalid_workspace", "Select a Spectra workspace before pairing a server");
  try {
    const { capabilities, granted } = await verifyDirectCapabilities(baseUrl, options);
    const pairingConfig = await spectraApiRequest<{ issuer: string; protocolVersion: string }>("/api/pairing/config");
    if (pairingConfig.protocolVersion !== PAIRING_PROTOCOL_VERSION) {
      throw new DirectError("unsupported_capability", "Spectra server pairing protocol is not supported by this client");
    }
    const context = await directPublicRequest<PairingContextResponse>(baseUrl, "/api/pairing/context", { method: "POST", body: { code } }, options);
    if (context.protocolVersion !== PAIRING_PROTOCOL_VERSION) {
      throw new DirectError("unsupported_capability", "Evaluation server pairing protocol is not supported");
    }
    if (context.expectedIssuer !== pairingConfig.issuer) {
      throw new DirectError("issuer_mismatch", "This pairing code was issued for a different Spectra issuer.");
    }
    if (context.expectedWorkspaceId !== workspaceId) {
      throw new DirectError("workspace_mismatch", "This pairing code was issued for a different workspace.");
    }
    const serverUrl = normalizeServerUrl(context.serverUrl || baseUrl);
    if (serverUrl !== baseUrl) {
      // An admin-pinned public URL is authoritative; requests must use exactly that audience.
      const pinned = await directPublicRequest<{ serverId?: string }>(baseUrl, "/api/pairing/identity", {}, options).catch(() => null);
      if (pinned?.serverId && pinned.serverId !== context.serverId) {
        throw new DirectError("server_mismatch", "Evaluation server identity did not match the pairing context");
      }
    }
    const keyPair = await generateDpopKey();
    const dpopPublicJwk = keyPair.publicJwk;
    const requestPath = `/api/workspaces/${encodeURIComponent(workspaceId)}/server-pairings`;
    const requestProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: `${currentOrigin(options)}${requestPath}`,
    });
    const requested = await spectraApiRequest<SpectraPairingResponse>(requestPath, {
      method: "POST",
      headers: { dpop: requestProof },
      body: {
        serverUrl,
        serverId: context.serverId,
        ...(input.name?.trim() ? { serverName: input.name.trim().slice(0, 120) } : { serverName: context.serverName }),
        serverPublicKeyJwk: context.publicJwk,
        dpopPublicJwk,
      },
    });
    const pairingId = requested.pairing.id;
    signal.throwIfAborted();
    const claimProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: `${serverUrl}/api/pairing/claim`,
      accessToken: requested.pairingToken,
    });
    let claimResponse: Response;
    const fetchImpl = options.fetchImpl ?? fetch;
    try {
      claimResponse = await fetchImpl(`${serverUrl}/api/pairing/claim`, {
        method: "POST",
        headers: {
          accept: "application/json",
          "content-type": "application/json",
          authorization: `DPoP ${requested.pairingToken}`,
          dpop: claimProof,
        },
        body: JSON.stringify({ code }),
        credentials: "omit",
        cache: "no-store",
        redirect: "error",
      });
    } catch (error) {
      throw networkError(error);
    }
    let claimBody: unknown;
    try { claimBody = await claimResponse.json(); } catch { claimBody = undefined; }
    if (!claimResponse.ok) {
      const parsed = parseErrorPayload(claimBody);
      const codeValue = parsed.code ?? `HTTP_${claimResponse.status}`;
      const messages: Record<string, string> = {
        PAIRING_CODE_INVALID: "Pairing code is invalid or expired.",
        PAIRING_CODE_EXPIRED: "Pairing code has expired. Create a new one on the evaluation server.",
        PAIRING_CODE_USED: "Pairing code has already been used. Create a new one on the evaluation server.",
        PAIRING_WORKSPACE_MISMATCH: "This pairing code was issued for a different workspace.",
        PAIRING_ISSUER_MISMATCH: "This pairing code was issued for a different Spectra issuer.",
        PAIRING_SERVER_MISMATCH: "Evaluation server identity did not match the pairing code.",
      };
      throw new DirectError(codeValue.toLowerCase(), messages[codeValue] ?? parsed.message ?? `Evaluation server rejected the pairing (${claimResponse.status})`, {
        status: claimResponse.status,
        ...(parsed.payload ? { payload: parsed.payload } : {}),
      });
    }
    const claimed = claimBody as { receipt: string; pairing: { pairingId: string } };
    if (!claimed?.receipt) throw new DirectError("invalid_response", "Evaluation server did not return a pairing receipt");
    const confirmPath = `/api/workspaces/${encodeURIComponent(workspaceId)}/server-pairings/${encodeURIComponent(pairingId)}/confirm`;
    const confirmProof = await createDpopProof({
      privateKey: keyPair.privateKey,
      publicJwk: dpopPublicJwk,
      method: "POST",
      url: `${currentOrigin(options)}${confirmPath}`,
    });
    signal.throwIfAborted();
    const confirmed = await spectraApiRequest<{ pairing: SpectraPairingPublic }>(confirmPath, {
      method: "POST",
      headers: { dpop: confirmProof },
      body: { receipt: claimed.receipt },
    });
    const now = (options.now ? options.now() : new Date()).toISOString();
    const keyRecord: DpopKeyRecord = { pairingId, privateKey: keyPair.privateKey, publicJwk: dpopPublicJwk, createdAt: now };
    signal.throwIfAborted();
    await storeDpopKey(keyRecord);
    const serverName = input.name?.trim().slice(0, 80) || context.serverName || directServerLabel(serverUrl);
    const connection: DirectConnection = {
      id: pairingId,
      pairingId,
      workspaceId,
      name: serverName,
      baseUrl: serverUrl,
      apiVersion: capabilities.apiVersion,
      serverVersion: typeof capabilities.serverVersion === "string" ? capabilities.serverVersion : "",
      workspaceName: "Local workspace",
      serverId: context.serverId,
      serverName: context.serverName,
      serverKeyThumbprint: confirmed.pairing.serverKeyThumbprint,
      issuer: confirmed.pairing.issuer,
      capabilities: [...granted].sort(),
      permissions: confirmed.pairing.effectivePermissions ?? confirmed.pairing.localPermissions ?? [],
      lastConnectedAt: now,
    };
    signal.throwIfAborted();
    const tokenEntry = await ensureAccessToken(connection, options);
    try {
      const workspace = await pairedRequest<{ workspace?: { name?: string } }>(connection, "/api/workspace", {}, options);
      if (typeof workspace?.workspace?.name === "string") connection.workspaceName = workspace.workspace.name;
    } catch (error) {
      if (error instanceof DirectError && error.code === "revoked") {
        await deleteDpopKey(pairingId);
      }
      throw error;
    }
    signal.throwIfAborted();
    connection.permissions = tokenEntry.permissions;
    return { connection, accessToken: tokenEntry.accessToken, permissions: tokenEntry.permissions };
  } catch (error) {
    throw pairingErrorMessage(error);
  }
}

export async function reconnectDirectConnection(
  connection: DirectConnection,
  options: DirectPairingOptions = {},
): Promise<DirectPairingResult> {
  const signal = connectionSignal(connection.id);
  try {
    const { capabilities } = await verifyDirectCapabilities(connection.baseUrl, options);
    signal.throwIfAborted();
    const tokenEntry = await ensureAccessToken(connection, { ...options, force: true });
    let workspaceName = connection.workspaceName;
    try {
      const workspace = await pairedRequest<{ workspace?: { name?: string } }>(connection, "/api/workspace", {}, options);
      if (typeof workspace?.workspace?.name === "string") workspaceName = workspace.workspace.name;
    } catch (error) {
      if (error instanceof DirectError && error.code === "revoked") {
        await deleteDpopKey(connection.id);
        removeDirectConnection(connection.id, browserStorage());
      }
      throw error;
    }
    signal.throwIfAborted();
    const updated: DirectConnection = {
      ...connection,
      workspaceName,
      serverVersion: typeof capabilities.serverVersion === "string" ? capabilities.serverVersion : connection.serverVersion,
      apiVersion: capabilities.apiVersion,
      capabilities: [...new Set([...connection.capabilities, ...(Array.isArray(capabilities.capabilities) ? capabilities.capabilities : [])])].sort(),
      permissions: tokenEntry.permissions,
      lastConnectedAt: (options.now ? options.now() : new Date()).toISOString(),
    };
    const existing = loadDirectConnections(browserStorage()).some((item) => item.id === connection.id);
    if (existing) upsertDirectConnection(updated);
    return { connection: updated, accessToken: tokenEntry.accessToken, permissions: tokenEntry.permissions };
  } catch (error) {
    const direct = pairingErrorMessage(error);
    if (direct.code === "revoked") {
      await revokeSpectraRecord(connection);
      await deleteDpopKey(connection.id);
      removeDirectConnection(connection.id, browserStorage());
      clearDirectToken(connection.id);
    }
    throw direct;
  }
}

export async function revokeDirectPairing(
  connection: DirectConnection,
  options: DirectPairingOptions = {},
): Promise<{ serverRevoked: boolean; spectraRevoked: boolean; errors: string[] }> {
  const errors: string[] = [];
  let serverRevoked = false;
  let spectraRevoked = false;
  try {
    const token = await ensureAccessToken(connection, options);
    const proof = await createDpopProof({
      privateKey: (await loadDpopKey(connection.id))!.privateKey,
      publicJwk: (await loadDpopKey(connection.id))!.publicJwk,
      method: "POST",
      url: `${connection.baseUrl}/api/pairing/revoke`,
      accessToken: token.accessToken,
    });
    const fetchImpl = options.fetchImpl ?? fetch;
    const response = await fetchImpl(`${connection.baseUrl}/api/pairing/revoke`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", authorization: `DPoP ${token.accessToken}`, dpop: proof },
      body: JSON.stringify({ pairingId: connection.id, reason: "Revoked in Spectra" }),
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
    if (response.ok) serverRevoked = true;
    else {
      const payload = parseErrorPayload(await response.json().catch(() => undefined));
      if (response.status === 401 && ["PAIRING_REVOKED", "PAIRING_UNKNOWN"].includes(payload.code ?? "")) serverRevoked = true;
      else errors.push(payload.message ?? `Evaluation server revoke returned HTTP ${response.status}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof DirectError && error.code === "revoked") serverRevoked = true;
    else errors.push(message);
  }
  try {
    const path = `/api/workspaces/${encodeURIComponent(connection.workspaceId)}/server-pairings/${encodeURIComponent(connection.id)}/revoke`;
    await spectraApiRequest(path, { method: "POST", body: { reason: "Revoked in Spectra" } });
    spectraRevoked = true;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    errors.push(message);
  }
  clearDirectToken(connection.id);
  await deleteDpopKey(connection.id);
  removeDirectConnection(connection.id, browserStorage());
  return { serverRevoked, spectraRevoked, errors };
}

export async function rotateDirectBrowserKey(
  connection: DirectConnection,
  options: DirectPairingOptions = {},
): Promise<DirectPairingResult> {
  const signal = connectionSignal(connection.id);
  const current = await loadDpopKey(connection.id);
  if (!current) throw new DirectError("reauth_required", "This browser no longer has the pairing key. Pair the server again.");
  const next = await generateDpopKey();
  const path = `/api/workspaces/${encodeURIComponent(connection.workspaceId)}/server-pairings/${encodeURIComponent(connection.id)}/rotate-key`;
  const oldProof = await spectraDpopProof(current.privateKey, current.publicJwk, "POST", path, options);
  const newProof = await createDpopProof({
    privateKey: next.privateKey,
    publicJwk: next.publicJwk,
    method: "POST",
    url: `${currentOrigin(options)}${path}`,
  });
  await spectraApiRequest(path, {
    method: "POST",
    headers: { dpop: oldProof },
    body: { newDpopPublicJwk: next.publicJwk, proof: newProof },
  });
  await storeDpopKey({ pairingId: connection.id, privateKey: next.privateKey, publicJwk: next.publicJwk, createdAt: new Date().toISOString() });
  signal.throwIfAborted();
  clearDirectToken(connection.id);
  const tokenEntry = await ensureAccessToken(connection, options);
  const updated = { ...connection, permissions: tokenEntry.permissions, lastConnectedAt: new Date().toISOString() };
  if (loadDirectConnections(browserStorage()).some((item) => item.id === connection.id)) upsertDirectConnection(updated);
  return { connection: updated, accessToken: tokenEntry.accessToken, permissions: tokenEntry.permissions };
}

const serverKeyRotations = new Map<string, Promise<DirectConnection>>();

async function rotatePairedServerKey(
  connection: DirectConnection,
  options: DirectPairingOptions = {},
): Promise<DirectConnection> {
  const pending = serverKeyRotations.get(connection.id);
  if (pending) return await pending;
  const task = (async () => {
    const stored = loadDirectConnections(browserStorage()).find((item) => item.id === connection.id);
    if (stored && stored.serverKeyThumbprint !== connection.serverKeyThumbprint) {
      const synced = { ...connection, serverKeyThumbprint: stored.serverKeyThumbprint };
      Object.assign(connection, synced);
    }
    const identity = await directPublicRequest<{
      serverId: string;
      keyThumbprint: string;
      rotationProofs: Array<{ proof: string; fromThumbprint: string; toThumbprint: string }>;
    }>(connection.baseUrl, "/api/pairing/identity", {}, options);
    if (identity.serverId !== connection.serverId) {
      throw new DirectError("revoked", "Evaluation server identity changed. Pair it again with a new one-time code.");
    }
    let thumbprint = connection.serverKeyThumbprint;
    const key = await loadDpopKey(connection.id);
    if (!key) throw new DirectError("reauth_required", "Browser pairing key is missing. Pair the server again.");
    let applied = false;
    for (const step of identity.rotationProofs ?? []) {
      if (step.fromThumbprint !== thumbprint) continue;
      const path = `/api/workspaces/${encodeURIComponent(connection.workspaceId)}/server-pairings/${encodeURIComponent(connection.id)}/rotate-server-key`;
      const proof = await spectraDpopProof(key.privateKey, key.publicJwk, "POST", path, options);
      try {
        await spectraApiRequest(path, {
          method: "POST",
          headers: { dpop: proof },
          body: { rotationProof: step.proof },
        });
      } catch (error) {
        // A concurrent tab or request may already have rotated the Spectra record.
        const latest = await directPublicRequest<{ keyThumbprint: string }>(connection.baseUrl, "/api/pairing/identity", {}, options).catch(() => null);
        if (!latest || latest.keyThumbprint !== identity.keyThumbprint) throw error;
      }
      thumbprint = step.toThumbprint;
      applied = true;
    }
    if (!applied && identity.keyThumbprint === thumbprint) {
      // Public identity caught up but the old access token still carried the old key thumbprint.
      return connection;
    }
    if (thumbprint !== identity.keyThumbprint) {
      throw new DirectError("server_key_rotated", "Evaluation server key changed in a way this browser cannot verify. Pair it again with a new one-time code.");
    }
    const updated = { ...connection, serverKeyThumbprint: thumbprint };
    if (loadDirectConnections(browserStorage()).some((item) => item.id === connection.id)) upsertDirectConnection(updated);
    return updated;
  })();
  serverKeyRotations.set(connection.id, task);
  try {
    return await task;
  } finally {
    if (serverKeyRotations.get(connection.id) === task) serverKeyRotations.delete(connection.id);
  }
}

async function pairedRequest<T>(
  connection: DirectConnection,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {},
  options: DirectPairingOptions & { fetchImpl?: typeof fetch } = {},
): Promise<T> {
  const response = await pairedFetchResponse(connection, path, init, options);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new DirectError("invalid_response", "Self-hosted server returned invalid JSON");
  }
}

async function revokeSpectraRecord(connection: Pick<DirectConnection, "id" | "workspaceId">): Promise<void> {
  try {
    const path = `/api/workspaces/${encodeURIComponent(connection.workspaceId)}/server-pairings/${encodeURIComponent(connection.id)}/revoke`;
    await spectraApiRequest(path, { method: "POST", body: { reason: "Evaluation server revoked pairing" } });
  } catch {
    // Best effort: renewal stops immediately once the backend can be reached.
  }
}

async function pairedFetchResponse(
  connection: DirectConnection,
  path: string,
  init: { method?: string; body?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {},
  options: DirectPairingOptions & { fetchImpl?: typeof fetch; _retried?: boolean; _keyRotationRetried?: boolean } = {},
): Promise<Response> {
  if (!path.startsWith("/")) throw new DirectError("invalid_request", "Direct request path must be absolute");
  const fetchImpl = options.fetchImpl ?? fetch;
  const signal = connectionSignal(connection.id);
  const tokenEntry = await ensureAccessToken(connection, options);
  const key = await loadDpopKey(connection.id);
  if (!key) {
    clearDirectToken(connection.id);
    throw new DirectError("reauth_required", "This browser no longer has the pairing key. Pair the server again with a new one-time code.");
  }
  const method = (init.method ?? "GET").toUpperCase();
  const absoluteUrl = `${connection.baseUrl}${path}`;
  const proof = await createDpopProof({
    privateKey: key.privateKey,
    publicJwk: key.publicJwk,
    method,
    url: absoluteUrl,
    accessToken: tokenEntry.accessToken,
  });
  signal.throwIfAborted();
  let response: Response;
  try {
    response = await fetchImpl(absoluteUrl, {
      method,
      headers: {
        accept: "application/json",
        ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
        ...(init.headers ?? {}),
        authorization: `DPoP ${tokenEntry.accessToken}`,
        dpop: proof,
      },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      signal: init.signal,
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
    });
  } catch (error) {
    throw networkError(error);
  }
  signal.throwIfAborted();
  if (response.ok) return response;
  let body: unknown;
  try { body = await response.json(); } catch { body = undefined; }
  signal.throwIfAborted();
  const parsed = parseErrorPayload(body);
  const code = parsed.code ?? `HTTP_${response.status}`;
  if (code === "PAIRING_SERVER_KEY_ROTATED" && !options._keyRotationRetried) {
    const updated = await rotatePairedServerKey(connection, options);
    signal.throwIfAborted();
    Object.assign(connection, updated);
    if (directTokens.get(connection.id) === tokenEntry) directTokens.delete(connection.id);
    return await pairedFetchResponse(connection, path, init, { ...options, _keyRotationRetried: true });
  }
  if (["PAIRING_TOKEN_EXPIRED", "PAIRING_TOKEN_INVALID", "PAIRING_DPOP_INVALID", "PAIRING_DPOP_REQUIRED"].includes(code) && !options._retried) {
    if (directTokens.get(connection.id) === tokenEntry) directTokens.delete(connection.id);
    return await pairedFetchResponse(connection, path, init, { ...options, _retried: true });
  }
  if (["PAIRING_REVOKED", "PAIRING_UNKNOWN", "PAIRING_IDENTITY_MISMATCH", "PAIRING_SERVER_MISMATCH", "PAIRING_WORKSPACE_MISMATCH", "PAIRING_ISSUER_MISMATCH"].includes(code)) {
    clearDirectToken(connection.id);
    if (code === "PAIRING_REVOKED" || code === "PAIRING_UNKNOWN") await revokeSpectraRecord(connection);
    await deleteDpopKey(connection.id);
    removeDirectConnection(connection.id, browserStorage());
    throw new DirectError("revoked", parsed.message ?? "This server pairing was revoked. Pair it again with a new one-time code.", { status: response.status });
  }
  if (code === "PAIRING_PERMISSION_DENIED" || response.status === 403) {
    throw new DirectError("forbidden", parsed.message ?? "This paired session is not permitted to perform that action.", { status: response.status });
  }
  if (response.status === 401) {
    if (directTokens.get(connection.id) === tokenEntry) clearDirectToken(connection.id);
    throw new DirectError("reauth_required", parsed.message ?? "Sign in to Spectra to renew this paired server session.", { status: response.status });
  }
  throw new DirectError(code, parsed.message ?? `Self-hosted server returned ${response.status}`, {
    status: response.status,
    ...(parsed.issues ? { issues: parsed.issues } : {}),
    ...(parsed.payload ? { payload: parsed.payload } : {}),
  });
}

export async function directRequest<T>(
  connection: Pick<DirectConnection, "baseUrl"> & Partial<Pick<DirectConnection, "id" | "workspaceId">>,
  _token: string | null,
  path: string,
  options: DirectRequestOptions = {},
): Promise<T> {
  if (!connection.id || !connection.workspaceId) {
    throw new DirectError("pairing_required", "This server requires a paired browser session");
  }
  return await pairedRequest<T>(connection as DirectConnection, path, options, {
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
}

export interface DirectRunStartInput {
  suite: string;
  target: string;
  trials?: number;
  taskIds?: string[];
  allowPartial?: boolean;
  tasks?: string[];
  tags?: string[];
  runTags?: string[];
  experiment?: string;
}

export interface DirectRunProvenance {
  requestedTaskIds?: string[];
  executedTaskIds?: string[];
  skippedTasks?: SkippedTaskRecord[];
  coverage?: RunCoverage;
  admission?: Record<string, unknown> | null;
  pinnedResources?: Record<string, unknown> | null;
  executionRecheck?: Record<string, unknown> | null;
}

export interface DirectRunStarted extends DirectRunProvenance {
  id: string;
}

export interface DirectRunStatus extends DirectRunProvenance {
  id: string;
  status: string;
  summary?: Record<string, unknown> | null;
  bundle?: string | null;
  profileId?: string | null;
  log?: string[];
}

export interface DirectSuiteReadinessInput {
  targetId: string;
  taskIds?: string[];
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
  suiteReadiness: (
    connection: DirectConnection,
    token: string,
    suiteId: string,
    input: DirectSuiteReadinessInput,
    options?: DirectRequestOptions,
  ) =>
    directRequest<{ readiness: Record<string, unknown> }>(
      connection,
      token,
      `/api/suites/${encodeURIComponent(suiteId)}/readiness`,
      { ...options, method: "POST", body: input },
    ),
  results: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<{ results: DirectResultEntry[] }>(connection, token, "/api/results?enriched=1", options),
  result: (connection: DirectConnection, token: string, bundle: string, options?: DirectRequestOptions) =>
    directRequest<DirectResultDetail>(connection, token, `/api/results/${encodeURIComponent(bundle)}`, options),
  startRun: (connection: DirectConnection, token: string, input: DirectRunStartInput, options?: DirectRequestOptions) =>
    directRequest<DirectRunStarted>(connection, token, "/api/runs", {
      ...options,
      method: "POST",
      body: { ...input, trials: input.trials ?? 1 },
    }),
  runStatus: (connection: DirectConnection, token: string, runId: string, options?: DirectRequestOptions) =>
    directRequest<DirectRunStatus>(connection, token, `/api/runs/${encodeURIComponent(runId)}/status`, options),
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

  /* -------------------------------------------------- evaluation environments */
  environments: (connection: DirectConnection, token: string, includeArchived: boolean, options?: DirectRequestOptions) =>
    directRequest<{ environments: Array<Record<string, any>> }>(
      connection,
      token,
      `/api/environments?workspaceId=${encodeURIComponent(connection.workspaceId)}${includeArchived ? "&includeArchived=1" : ""}`,
      options,
    ),
  environment: (connection: DirectConnection, token: string, environmentId: string, revision: number | undefined, options?: DirectRequestOptions) =>
    directRequest<{ record: Record<string, any> }>(
      connection,
      token,
      `/api/environments/${encodeURIComponent(environmentId)}?workspaceId=${encodeURIComponent(connection.workspaceId)}${revision !== undefined ? `&revision=${revision}` : ""}`,
      options,
    ),
  environmentRevisions: (connection: DirectConnection, token: string, environmentId: string, options?: DirectRequestOptions) =>
    directRequest<{ revisions: Array<Record<string, any>> }>(
      connection,
      token,
      `/api/environments/${encodeURIComponent(environmentId)}/revisions?workspaceId=${encodeURIComponent(connection.workspaceId)}`,
      options,
    ),
  createEnvironment: (connection: DirectConnection, token: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, "/api/environments", {
      method: "POST",
      body: { ...body, workspaceId: connection.workspaceId },
    }),
  updateEnvironment: (connection: DirectConnection, token: string, environmentId: string, body: Record<string, unknown>) =>
    directRequest<Record<string, any>>(connection, token, `/api/environments/${encodeURIComponent(environmentId)}`, {
      method: "PUT",
      body: { ...body, workspaceId: connection.workspaceId },
    }),
  archiveEnvironment: (connection: DirectConnection, token: string, environmentId: string, reason?: string) =>
    directRequest<Record<string, any>>(connection, token, `/api/environments/${encodeURIComponent(environmentId)}/archive`, {
      method: "POST",
      body: { workspaceId: connection.workspaceId, ...(reason ? { reason } : {}) },
    }),
  previewEnvironment: (connection: DirectConnection, token: string, environmentId: string, body: Record<string, unknown> = {}, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, `/api/environments/${encodeURIComponent(environmentId)}/preflight`, {
      ...options,
      method: "POST",
      body: { workspaceId: connection.workspaceId, ...body },
    }),
  environmentLeases: (connection: DirectConnection, token: string, filters: Record<string, string> = {}, options?: DirectRequestOptions) => {
    const params = new URLSearchParams({ workspace: connection.workspaceId, ...filters });
    return directRequest<{ leases: Array<Record<string, any>> }>(connection, token, `/api/environment-host/leases?${params.toString()}`, options);
  },
  environmentQuarantines: (connection: DirectConnection, token: string, status?: string, options?: DirectRequestOptions) => {
    const params = new URLSearchParams({ workspace: connection.workspaceId, ...(status ? { status } : {}) });
    return directRequest<{ quarantines: Array<Record<string, any>> }>(connection, token, `/api/environment-host/quarantines?${params.toString()}`, options);
  },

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
  providerConfigs: (connection: DirectConnection, token: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(connection, token, "/api/settings/providers", options),
  providerModels: (connection: DirectConnection, token: string, providerId: string, options?: DirectRequestOptions) =>
    directRequest<Record<string, any>>(
      connection,
      token,
      `/api/settings/providers/${encodeURIComponent(providerId)}/models`,
      options,
    ),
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
  _token: string,
  path: string,
  fallbackName: string,
  options: DirectPairingOptions = {},
): Promise<{ blob: Blob; name: string }> {
  let response: Response;
  try {
    response = await pairedFetchResponse(connection, path, {}, options);
  } catch (error) {
    if (error instanceof DirectError && error.code === "network") {
      throw new DirectError("network", "Could not download from the self-hosted server");
    }
    throw error;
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
