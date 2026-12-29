/**
 * Browser-side Nexus pairing and DPoP client.
 *
 * - The ECDSA P-256 browser key is generated non-extractable and lives only in
 *   page memory. It is never persisted.
 * - Short-lived access tokens (<= 5 minutes) are cached in page memory only and
 *   renewed through the authenticated Cloud session cookie.
 * - The legacy static credential store is purged on load/upgrade.
 */

const LEGACY_DIRECT_CREDENTIALS_KEY = "kasitek-cloud:direct-credentials";

export function purgeLegacyDirectCredentials(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(LEGACY_DIRECT_CREDENTIALS_KEY);
  } catch {
    // Storage may be unavailable; nothing to purge.
  }
  try {
    window.sessionStorage.removeItem(LEGACY_DIRECT_CREDENTIALS_KEY);
  } catch {
    // Storage may be unavailable; nothing to purge.
  }
}

const DEVICE_ID_KEY = "kasitek-cloud:device-id";
let memoryDeviceId: string | null = null;

// Upgrade safety: static Agent Server credentials from older builds are
// removed before any connection state is loaded.
purgeLegacyDirectCredentials();

/** Non-secret browser/device identifier used to scope local connections and selection. */
export function getDeviceId(): string {
  if (typeof window === "undefined") return "server";
  try {
    const stored = window.localStorage.getItem(DEVICE_ID_KEY);
    if (stored && stored.length <= 128) return stored;
  } catch {
    // Storage can be unavailable in private contexts; fall back to memory.
  }
  if (!memoryDeviceId) {
    memoryDeviceId =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `device-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
  try {
    window.localStorage.setItem(DEVICE_ID_KEY, memoryDeviceId);
  } catch {
    // Keep the in-memory id for this tab.
  }
  return memoryDeviceId;
}

export class PairingClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PairingClientError";
    this.status = status;
    this.code = code;
  }
}

export interface DpopKey {
  privateKey: CryptoKey;
  publicJwk: { kty: "EC"; crv: "P-256"; x: string; y: string };
  thumbprint: string;
}

interface AccessState {
  token: string;
  expiresAtMs: number;
  key: DpopKey;
}

const accessStates = new Map<string, AccessState>();
const dpopKeys = new Map<string, Promise<DpopKey>>();
const accessRenewals = new Map<string, Promise<AccessState>>();

function scopeKey(workspaceId: string, hostId: string): string {
  return `${workspaceId}:${hostId}`;
}

export function clearPairedAccess(workspaceId: string, hostId: string): void {
  const key = scopeKey(workspaceId, hostId);
  accessStates.delete(key);
  accessRenewals.delete(key);
  dpopKeys.delete(key);
}

export function clearAllPairedAccess(): void {
  accessStates.clear();
  accessRenewals.clear();
  dpopKeys.clear();
  purgeLegacyDirectCredentials();
}

export function _resetPairingClientForTests(): void {
  clearAllPairedAccess();
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function encodeJson(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

function randomJti(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return base64url(crypto.getRandomValues(new Uint8Array(24)));
}

async function publicJwkFor(key: CryptoKey): Promise<{ kty: "EC"; crv: "P-256"; x: string; y: string }> {
  const exported = (await crypto.subtle.exportKey("jwk", key)) as JsonWebKey;
  if (!exported.x || !exported.y) throw new Error("Could not export DPoP public key");
  return { kty: "EC", crv: "P-256", x: exported.x, y: exported.y };
}

async function thumbprintFor(jwk: { kty: "EC"; crv: "P-256"; x: string; y: string }): Promise<string> {
  // RFC 7638 canonical member order for an EC public key.
  const canonical = `{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}","y":"${jwk.y}"}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return base64url(new Uint8Array(digest));
}

async function generateDpopKey(): Promise<DpopKey> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new PairingClientError(0, "CRYPTO_UNAVAILABLE", "This browser cannot create a sender-constrained pairing key.");
  }
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  );
  if (!("privateKey" in pair)) throw new Error("Unexpected key generation result");
  const privateKey = pair.privateKey;
  if (privateKey.extractable) throw new Error("DPoP private key must be non-extractable");
  const publicJwk = await publicJwkFor(pair.publicKey);
  return {
    privateKey,
    publicJwk,
    thumbprint: await thumbprintFor(publicJwk),
  };
}

export async function createDpopKey(): Promise<DpopKey> {
  return generateDpopKey();
}

function htuFor(url: string): string {
  const parsed = new URL(url);
  return `${parsed.origin}${parsed.pathname}`;
}

export async function createDpopProof(
  key: DpopKey,
  input: { method: string; url: string; token?: string },
): Promise<string> {
  const header = {
    typ: "dpop+jwt",
    alg: "ES256",
    jwk: key.publicJwk,
  };
  const payload: Record<string, unknown> = {
    htm: input.method.toUpperCase(),
    htu: htuFor(input.url),
    iat: Math.floor(Date.now() / 1000),
    jti: randomJti(),
  };
  if (input.token) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input.token));
    payload.ath = base64url(new Uint8Array(digest));
  }
  const signingInput = `${base64url(encodeJson(header))}.${base64url(encodeJson(payload))}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key.privateKey,
    new TextEncoder().encode(signingInput),
  );
  return `${signingInput}.${base64url(new Uint8Array(signature))}`;
}

function getOrCreateHostKey(workspaceId: string, hostId: string): Promise<DpopKey> {
  const id = scopeKey(workspaceId, hostId);
  let pending = dpopKeys.get(id);
  if (!pending) {
    pending = generateDpopKey();
    dpopKeys.set(id, pending);
    pending.catch(() => {
      if (dpopKeys.get(id) === pending) dpopKeys.delete(id);
    });
  }
  return pending;
}

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
const cloudApiBase = (env?.VITE_CLOUD_API_BASE ?? "").replace(/\/$/, "");

export function cloudAbsoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(cloudApiBase)) return `${cloudApiBase}${path}`;
  if (typeof window === "undefined") return `${cloudApiBase}${path}`;
  return `${window.location.origin}${cloudApiBase}${path}`;
}

async function parseErrorResponse(response: Response): Promise<PairingClientError> {
  let code = `HTTP_${response.status}`;
  let message = `Request failed with HTTP ${response.status}`;
  try {
    const payload = (await response.clone().json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof payload?.error?.code === "string") code = payload.error.code;
    if (typeof payload?.error?.message === "string") message = payload.error.message;
  } catch {
    // Keep the HTTP status fallback.
  }
  return new PairingClientError(response.status, code, message);
}

function tokenEndpoint(workspaceId: string, hostId: string): string {
  return `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/hosts/${encodeURIComponent(hostId)}/pairing/token`;
}

async function renewDirectAccessToken(
  workspaceId: string,
  hostId: string,
  key: DpopKey,
): Promise<AccessState> {
  const url = cloudAbsoluteUrl(tokenEndpoint(workspaceId, hostId));
  let proof: string;
  try {
    proof = await createDpopProof(key, { method: "POST", url });
  } catch (error) {
    throw new PairingClientError(
      0,
      "DPOP_UNAVAILABLE",
      error instanceof Error ? error.message : "Could not create a DPoP proof.",
    );
  }
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        dpop: proof,
        "x-cloud-device-id": getDeviceId(),
      },
      body: "{}",
      credentials: "include",
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    throw new PairingClientError(0, "NETWORK_ERROR", "Unable to reach Nexus to renew the server session.");
  }
  if (!response.ok) {
    const error = await parseErrorResponse(response);
    if (error.status === 401 && ["UNAUTHORIZED", "HTTP_401"].includes(error.code)) {
      throw new PairingClientError(401, "CLOUD_SESSION_EXPIRED", "Your Nexus login needs refreshing.");
    }
    throw error;
  }
  const payload = (await response.json()) as { accessToken?: unknown; expiresAt?: unknown };
  if (typeof payload.accessToken !== "string" || !payload.accessToken) {
    throw new PairingClientError(502, "INVALID_TOKEN_RESPONSE", "Nexus returned an invalid access token.");
  }
  const expiresAtMs = typeof payload.expiresAt === "string" ? Date.parse(payload.expiresAt) : NaN;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now()) {
    throw new PairingClientError(502, "INVALID_TOKEN_RESPONSE", "Nexus returned an expired access token.");
  }
  return { token: payload.accessToken, expiresAtMs, key };
}

async function getDirectAccessState(workspaceId: string, hostId: string): Promise<AccessState> {
  const id = scopeKey(workspaceId, hostId);
  const cached = accessStates.get(id);
  if (cached && cached.expiresAtMs > Date.now() + 15_000) return cached;
  const existing = accessRenewals.get(id);
  if (existing) return existing;
  const pending = renewDirectAccessState(workspaceId, hostId);
  accessRenewals.set(id, pending);
  try { return await pending; }
  finally { if (accessRenewals.get(id) === pending) accessRenewals.delete(id); }
}

async function renewDirectAccessState(workspaceId: string, hostId: string): Promise<AccessState> {
  const id = scopeKey(workspaceId, hostId);
  const pendingKey = getOrCreateHostKey(workspaceId, hostId);
  const key = await pendingKey;
  const assertCurrent = () => {
    if (dpopKeys.get(id) !== pendingKey) {
      throw new PairingClientError(401, "SESSION_CHANGED", "The server session has changed.");
    }
  };
  assertCurrent();
  try {
    const fresh = await renewDirectAccessToken(workspaceId, hostId, key);
    assertCurrent();
    accessStates.set(id, fresh);
    return fresh;
  } catch (error) {
    // Host-scoped key is single-use for this memory session; drop it on
    // invalidation so a renewed session starts with a fresh key.
    if (dpopKeys.get(id) === pendingKey && error instanceof PairingClientError && error.code !== "CLOUD_SESSION_EXPIRED" && [401, 403, 404, 409].includes(error.status)) {
      clearPairedAccess(workspaceId, hostId);
    }
    throw error;
  }
}

/**
 * Fetch a public Agent Server URL directly with a short-lived DPoP-bound
 * access token. Retries once with a renewed token on 401; never persists the
 * token or raw credential. Returns a synthetic 401/403 Response when Cloud
 * rejects renewal so the UI can surface revocation/expiry.
 */
export async function directDpopFetch(
  context: { workspaceId: string; hostId: string; endpointUrl: string },
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  if (new URL(url).origin !== new URL(context.endpointUrl).origin) {
    throw new Error("Request destination does not match the paired server.");
  }
  const id = scopeKey(context.workspaceId, context.hostId);
  const method = (init.method ?? "GET").toUpperCase();
  const attempt = async (state: AccessState): Promise<Response> => {
    const sessionKey = dpopKeys.get(id);
    if (!sessionKey || await sessionKey !== state.key) throw new DOMException("Session changed", "AbortError");
    const headers = new Headers(init.headers ?? undefined);
    headers.delete("authorization");
    headers.set("authorization", `DPoP ${state.token}`);
    headers.set("dpop", await createDpopProof(state.key, { method, url, token: state.token }));
    if (dpopKeys.get(id) !== sessionKey) throw new DOMException("Session changed", "AbortError");
    return fetch(url, {
      ...init,
      redirect: "error",
      method,
      headers,
      credentials: "omit",
    });
  };
  let state: AccessState;
  try {
    state = await getDirectAccessState(context.workspaceId, context.hostId);
  } catch (error) {
    if (error instanceof PairingClientError) {
      if (error.status === 0) throw new Error(error.message);
      return new Response(
        JSON.stringify({ error: { code: error.code, message: error.message } }),
        { status: error.status, headers: { "content-type": "application/json" } },
      );
    }
    throw error;
  }
  const rethrowTransport = (error: unknown): never => {
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) throw error;
    throw new Error("Unable to reach the Agent Server from this browser.");
  };
  const normalizeRevokedResponse = async (response: Response): Promise<Response> => {
    if (response.status !== 403) return response;
    try {
      const payload = (await response.clone().json()) as { error?: { code?: unknown } };
      const code = typeof payload?.error?.code === "string" ? payload.error.code : "";
      if (
        code.startsWith("PAIRING_") ||
        code.startsWith("DPOP_") ||
        code === "WORKSPACE_MISMATCH" ||
        code === "AUDIENCE_MISMATCH"
      ) {
        return new Response(await response.text(), {
          status: 401,
          headers: response.headers,
        });
      }
    } catch {
      // Keep the original 403 response when the body is not a pairing error.
    }
    return response;
  };
  let response: Response;
  try {
    response = await attempt(state);
  } catch (error) {
    rethrowTransport(error);
    throw error;
  }
  response = await normalizeRevokedResponse(response);
  if (response.status === 401) {
    if (!dpopKeys.has(id)) throw new DOMException("Session changed", "AbortError");
    if (accessStates.get(id) === state) accessStates.delete(id);
    try {
      state = await getDirectAccessState(context.workspaceId, context.hostId);
      response = await attempt(state);
    } catch (error) {
      if (error instanceof PairingClientError) {
        if (error.status === 0) throw new Error(error.message);
        return new Response(
          JSON.stringify({ error: { code: error.code, message: error.message } }),
          { status: error.status, headers: { "content-type": "application/json" } },
        );
      }
      rethrowTransport(error);
      throw error;
    }
    response = await normalizeRevokedResponse(response);
    if (response.status === 401 && accessStates.get(id) === state) clearPairedAccess(context.workspaceId, context.hostId);
  }
  return response;
}

async function readJson<T>(response: Response): Promise<T> {
  const text = await response.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }
  if (!response.ok) {
    const envelope =
      payload && typeof payload === "object" && "error" in payload
        ? (payload as { error?: { code?: unknown; message?: unknown } }).error
        : undefined;
    throw new PairingClientError(
      response.status,
      typeof envelope?.code === "string" ? envelope.code : `HTTP_${response.status}`,
      typeof envelope?.message === "string" ? envelope.message : `Request failed with HTTP ${response.status}`,
    );
  }
  return payload as T;
}

export function normalizeServerBase(endpointUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(endpointUrl.trim());
  } catch {
    throw new PairingClientError(400, "INVALID_SERVER_URL", "Enter a valid Agent Server URL.");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new PairingClientError(400, "INVALID_SERVER_URL", "Agent Server URL must use http or https.");
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new PairingClientError(400, "INVALID_SERVER_URL", "Agent Server URL must be an origin without credentials, query or fragment.");
  }
  if (parsed.pathname !== "/" && parsed.pathname !== "") {
    throw new PairingClientError(400, "INVALID_SERVER_URL", "Agent Server URL must be an origin without a path.");
  }
  return parsed.origin;
}

export async function inspectAgentServerPairing(
  endpointUrl: string,
  code: string,
): Promise<{ serverInfo: string }> {
  const base = normalizeServerBase(endpointUrl);
  let response: Response;
  try {
    response = await fetch(`${base}/v1/pairing/inspect`, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ code }),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new PairingClientError(0, "SERVER_UNREACHABLE", "Unable to reach the Agent Server from this browser.");
  }
  const payload = await readJson<{ serverInfo?: unknown }>(response);
  if (typeof payload.serverInfo !== "string") {
    throw new PairingClientError(502, "INVALID_SERVER_RESPONSE", "Agent Server did not return pairing information.");
  }
  return { serverInfo: payload.serverInfo };
}

export async function completeAgentServerPairing(input: {
  endpointUrl: string;
  code: string;
  grantToken: string;
  key: DpopKey;
}): Promise<{ receipt: string }> {
  const base = normalizeServerBase(input.endpointUrl);
  const url = `${base}/v1/pairing/complete`;
  const proof = await createDpopProof(input.key, {
    method: "POST",
    url,
    token: input.grantToken,
  });
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `DPoP ${input.grantToken}`,
        dpop: proof,
      },
      body: JSON.stringify({ code: input.code }),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new PairingClientError(0, "SERVER_UNREACHABLE", "Unable to reach the Agent Server from this browser.");
  }
  const payload = await readJson<{ receipt?: unknown }>(response);
  if (typeof payload.receipt !== "string") {
    throw new PairingClientError(502, "INVALID_SERVER_RESPONSE", "Agent Server did not return a pairing receipt.");
  }
  return { receipt: payload.receipt };
}

export async function discoverLocalAgentServer(endpointUrl: string): Promise<{
  reachable: boolean;
  serverOrigin: string;
  enrollmentSupported: boolean;
  interactiveApprovalSupported: boolean;
  legacyCodeSupported: boolean;
  serverId: string | null;
  keyThumbprint: string | null;
  modes: string[];
  protocolVersion: string | null;
}> {
  const base = normalizeServerBase(endpointUrl);
  const unavailable = {
    reachable: false,
    serverOrigin: base,
    enrollmentSupported: false,
    interactiveApprovalSupported: false,
    legacyCodeSupported: false,
    serverId: null,
    keyThumbprint: null,
    modes: [] as string[],
    protocolVersion: null,
  };
  let response: Response;
  try {
    response = await fetch(`${base}/v1/pairing/capabilities`, {
      method: "GET",
      headers: { accept: "application/json" },
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return unavailable;
  }
  if (response.status === 404 || response.status === 405) {
    try {
      const health = await fetch(`${base}/health`, {
        method: "GET",
        headers: { accept: "application/json" },
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      });
      if (!health.ok) return unavailable;
      return {
        reachable: true,
        serverOrigin: base,
        enrollmentSupported: false,
        interactiveApprovalSupported: false,
        legacyCodeSupported: true,
        serverId: null,
        keyThumbprint: null,
        modes: ["code"],
        protocolVersion: null,
      };
    } catch {
      return unavailable;
    }
  }
  if (!response.ok) return unavailable;
  let payload: Record<string, unknown> | null = null;
  try {
    const parsed = (await response.json()) as unknown;
    payload = parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return unavailable;
  }
  if (!payload) return unavailable;
  if (payload.product !== "nexus") {
    throw new PairingClientError(403, "PRODUCT_MISMATCH", "This server is not a Nexus Agent Server.");
  }
  const modes = Array.isArray(payload.modes)
    ? payload.modes.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    reachable: true,
    serverOrigin: base,
    enrollmentSupported: Boolean(payload.enrollmentSupported === true || modes.includes("enrollment")),
    interactiveApprovalSupported: Boolean(payload.interactiveApprovalSupported === true),
    legacyCodeSupported: modes.includes("code"),
    serverId: typeof payload.serverId === "string" ? payload.serverId : null,
    keyThumbprint: typeof payload.keyThumbprint === "string" ? payload.keyThumbprint : null,
    modes,
    protocolVersion: typeof payload.protocolVersion === "string" ? payload.protocolVersion : null,
  };
}

export async function activateAgentServerEnrollment(input: {
  activateUrl: string;
  enrollmentId: string;
  pairingId: string;
  grantToken: string;
  key: DpopKey;
}): Promise<{ receipt: string }> {
  const parsed = new URL(input.activateUrl);
  const url = `${parsed.origin}${parsed.pathname}`;
  const proof = await createDpopProof(input.key, {
    method: "POST",
    url,
    token: input.grantToken,
  });
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `DPoP ${input.grantToken}`,
        dpop: proof,
      },
      body: JSON.stringify({
        enrollmentId: input.enrollmentId,
        pairingId: input.pairingId,
      }),
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new PairingClientError(0, "SERVER_UNREACHABLE", "Unable to reach the Agent Server from this browser.");
  }
  const payload = await readJson<{ receipt?: unknown }>(response);
  if (typeof payload.receipt !== "string") {
    throw new PairingClientError(502, "INVALID_SERVER_RESPONSE", "Agent Server did not return a pairing receipt.");
  }
  return { receipt: payload.receipt };
}

export async function revokeAgentServerPairing(input: {
  endpointUrl: string;
  token: string;
  key: DpopKey;
}): Promise<void> {
  const base = normalizeServerBase(input.endpointUrl);
  const url = `${base}/v1/pairing/revoke`;
  const proof = await createDpopProof(input.key, {
    method: "POST",
    url,
    token: input.token,
  });
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `DPoP ${input.token}`,
        dpop: proof,
      },
      body: "{}",
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
  } catch {
    throw new PairingClientError(0, "SERVER_UNREACHABLE", "Unable to reach the Agent Server to revoke this pairing.");
  }
  await readJson<{ ok?: unknown }>(response);
}

export function errorMessageForPairing(error: unknown): string {
  if (error instanceof PairingClientError) return error.message;
  if (error instanceof Error) return error.message;
  return "Pairing failed";
}
