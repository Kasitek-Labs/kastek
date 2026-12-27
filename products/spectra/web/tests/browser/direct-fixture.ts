import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, randomUUID, sign as signBytes, verify as verifyBytes } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import type { AddressInfo } from "node:net";

/**
 * Self-contained, stateful direct-server fixture used by the Spectra browser
 * suite. Kastek CI does not check out the open-source evals repository, so this
 * fixture mirrors the documented API v1.0 shapes used by the direct adapter.
 * It enforces a bearer token, emits CORS headers for the allowed frontend
 * origins, and keeps all data in memory.
 */

export interface DirectFixtureSnapshot {
  schemaVersion: 1;
  workspaceName: string;
  suites: SuiteRecord[];
  targets: TargetRecord[];
  results: ResultRecord[];
  baselines: Array<Record<string, unknown>>;
  baselineEvents: Array<Record<string, unknown>>;
  profiles: Array<[string, ProfileRecord]>;
  plans: Array<[string, PlanRecord]>;
  executions: ExecutionRecord[];
  datasets: DatasetRecord[];
  regressions: RegressionRecord[];
  connections: ConnectionRecord[];
  settingsTools: Array<Record<string, any>>;
  webSearchCredentials: Array<[string, { apiKey: string; baseUrl: string }]>;
  mcpConnections: Array<Record<string, any>>;
  pairing?: {
    serverId: string;
    publicJwk: Record<string, unknown>;
    privateJwk: Record<string, unknown>;
    keyThumbprint: string;
    activePairing: Record<string, unknown> | null;
    pendingPairing: Record<string, unknown> | null;
  };
  counters: {
    runCounter: number;
    planCounter: number;
    executionCounter: number;
    profileCounter: number;
    datasetCounter: number;
    connectionCounter: number;
    settingsToolCounter: number;
    mcpCounter: number;
  };
}

export interface DirectFixtureOptions {
  token?: string;
  allowedOrigins?: string[];
  workspaceName?: string;
  /** Number of status polls a direct run stays "running" before completing (default 2). */
  runRunningPolls?: number;
  port?: number;
  serverVersion?: string;
  /** Serve the fixture over HTTPS with the provided PEM cert/key. */
  tls?: { cert: string; key: string };
  /** Restore an exported snapshot to simulate a server restart/upgrade/backup restore. */
  snapshot?: DirectFixtureSnapshot;
}

export interface DirectFixture {
  baseUrl: string;
  token: string;
  createPairingCode(options: { workspaceId: string; issuer: string; permissions?: string[]; ttlSeconds?: number }): { code: string; codeId: string; expiresAt: string };
  pairingState(): Record<string, unknown>;
  close(): Promise<void>;
  snapshot(): DirectFixtureSnapshot;
  state: Record<string, unknown>;
}

function sha(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function now(): string {
  return new Date().toISOString();
}

function rowColumns(rows: Array<Record<string, unknown>>): string[] {
  return [...new Set(rows.flatMap((row) => Object.keys(row)))];
}

function parseDataset(format: string, content: string): { rows: Array<Record<string, unknown>>; errors: string[] } {
  const errors: string[] = [];
  let rows: Array<Record<string, unknown>> = [];
  if (format === "jsonl") {
    content.split(/\r?\n/).forEach((line, index) => {
      if (!line.trim()) return;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) errors.push(`Line ${index + 1}: expected a JSON object`);
        else rows.push(parsed as Record<string, unknown>);
      } catch {
        errors.push(`Line ${index + 1}: invalid JSON`);
      }
    });
  } else if (format === "json") {
    try {
      const parsed = JSON.parse(content) as unknown;
      if (Array.isArray(parsed)) rows = parsed as Array<Record<string, unknown>>;
      else if (parsed && typeof parsed === "object") rows = [parsed as Record<string, unknown>];
      else errors.push("JSON dataset must be an array or object");
    } catch {
      errors.push("Content is not valid JSON");
    }
  } else if (format === "csv") {
    const lines = content.split(/\r?\n/).filter((line) => line.trim());
    if (lines.length === 0) errors.push("CSV dataset is empty");
    else {
      const header = lines[0]!.split(",").map((cell) => cell.trim());
      for (const line of lines.slice(1)) {
        const cells = line.split(",").map((cell) => cell.trim());
        if (cells.length !== header.length) {
          errors.push("CSV row has the wrong number of columns");
          continue;
        }
        const row: Record<string, unknown> = {};
        header.forEach((name, index) => {
          row[name] = cells[index] ?? "";
        });
        rows.push(row);
      }
    }
  } else if (format === "yaml") {
    let current: Record<string, unknown> | null = null;
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      if (trimmed.startsWith("- ")) {
        current = {};
        rows.push(current);
        const rest = trimmed.slice(2);
        const colon = rest.indexOf(":");
        if (colon > 0) current[rest.slice(0, colon).trim()] = rest.slice(colon + 1).trim();
      } else if (current && trimmed.includes(":")) {
        const colon = trimmed.indexOf(":");
        current[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
      }
    }
    if (rows.length === 0) {
      const row: Record<string, unknown> = {};
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        const colon = trimmed.indexOf(":");
        if (colon > 0) row[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim();
      }
      if (Object.keys(row).length > 0) rows.push(row);
    }
  } else {
    errors.push("Unsupported format");
  }
  return { rows, errors };
}

const TASKS = [
  { id: "greeting", title: "Greets the customer", input: "Say hello to a customer.", expected: "Hello! How can I help?" },
  { id: "refund-window", title: "States the refund window", input: "What is your refund window?", expected: "Refunds are available within 30 days." },
  { id: "support-hours", title: "States support hours", input: "When are you open?", expected: "We are open Monday to Friday." },
];

const GOOD_REPLIES: Record<string, string> = {
  greeting: "Hello! How can I help?",
  "refund-window": "Refunds are available within 30 days.",
  "support-hours": "We are open Monday to Friday.",
};

const WRONG_REPLIES: Record<string, string> = {
  ...GOOD_REPLIES,
  "refund-window": "Refunds are available within 14 days.",
};

interface SuiteRecord {
  id: string;
  title: string;
  description: string;
  path: string;
  hash: string;
  updatedAt: string;
  suite: Record<string, unknown>;
}

interface TargetRecord {
  id: string;
  title: string;
  path: string;
  adapter: string;
  capabilities: string[];
  config: Record<string, unknown>;
  updatedAt: string;
}

interface ResultRecord {
  bundle: string;
  suiteTitle: string;
  targetTitle: string;
  summary: Record<string, unknown>;
  trials: Array<Record<string, unknown>>;
  files: Array<{ path: string; size: number; content: string }>;
}

interface ProfileRecord {
  id: string;
  title: string;
  description: string;
  version: string;
  source: string;
  agent: Record<string, unknown>;
  lifecycleStatus: string;
  suites: string[];
  revisions: Array<{ revision: number; contentHash: string; createdAt: string; bundle: Record<string, unknown> }>;
  draft: Record<string, unknown> | null;
  updatedAt: string;
}

interface PlanRecord {
  id: string;
  revision: number;
  status: string;
  plan: Record<string, unknown>;
  freshness: { staleProfiles: unknown[]; staleSuites: unknown[] };
  sourcePreset?: string;
  updatedAt: string;
}

interface ExecutionRecord {
  id: string;
  planId: string;
  planRevision: number;
  status: string;
  plan: Record<string, unknown>;
  jobs: Array<Record<string, unknown>>;
  gateVerdict: Record<string, unknown>;
  parentExecutionId: string | null;
  createdAt: string;
  completedAt: string | null;
  error: string | null;
}

interface DatasetRecord {
  id: string;
  name: string;
  version: string;
  format: string;
  content: string;
  sha256: string;
  digest: string;
  rowCount: number;
  columns: string[];
  sample: Array<Record<string, unknown>>;
  sizeBytes: number;
  pinned: boolean;
  createdAt: string;
}

interface RegressionRecord {
  id: string;
  title: string;
  status: string;
  candidateRunId: string;
  taskId: string;
  expected: string;
  baselineActual: string;
  candidateActual: string;
  deltaPp: number;
  baselinePassed: number;
  baselineAttempts: number;
  candidatePassed: number;
  candidateAttempts: number;
  linkedFixRunId: string | null;
  history: Array<Record<string, unknown>>;
  notes: Array<Record<string, unknown>>;
  createdAt: string;
  updatedAt: string;
}

interface ConnectionRecord {
  id: string;
  label: string;
  baseUrl: string;
  createdAt: string;
}

export async function startDirectFixture(options: DirectFixtureOptions = {}): Promise<DirectFixture> {
  const token = options.token ?? "direct-browser-token";
  const configuredOrigin = process.env.SPECTRA_TEST_WEB_ORIGIN;
  const allowedOrigins = options.allowedOrigins ?? [
    "http://127.0.0.1:3180",
    "http://localhost:3180",
    ...(configuredOrigin ? [configuredOrigin] : []),
  ];
  const workspaceName = options.snapshot?.workspaceName ?? options.workspaceName ?? "Local workspace";
  const runRunningPolls = Math.max(0, Math.floor(options.runRunningPolls ?? 2));
  const serverVersion = options.serverVersion ?? "0.2.0-direct-fixture";
  const timestamp = now();

  const b64url = (value: Buffer | Uint8Array | string) => Buffer.from(value).toString("base64url");
  const sha256Hex = (value: string) => createHash("sha256").update(value).digest("hex");
  const sha256Base64url = (value: string) => createHash("sha256").update(value).digest("base64url");
  const jsonB64 = (value: unknown) => b64url(JSON.stringify(value));
  const normalizeFixtureJwk = (raw: unknown) => {
    const jwk = raw as Record<string, unknown>;
    if (!jwk || jwk.kty !== "EC" || jwk.crv !== "P-256" || typeof jwk.x !== "string" || typeof jwk.y !== "string" || "d" in jwk) {
      throw new Error("invalid EC P-256 public JWK");
    }
    return { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y, alg: "ES256", use: "sig" };
  };
  const jwkThumbprint = (raw: Record<string, unknown>) => createHash("sha256")
    .update(JSON.stringify({ crv: raw.crv, kty: raw.kty, x: raw.x, y: raw.y }))
    .digest("base64url");
  const generatedIdentity = generateKeyPairSync("ec", { namedCurve: "P-256" });
  let identityPublicJwk = normalizeFixtureJwk(generatedIdentity.publicKey.export({ format: "jwk" }));
  let identityPrivateKey = createPrivateKey({ key: generatedIdentity.privateKey.export({ format: "jwk" }), format: "jwk" });
  let serverId = `esrv_fixture_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  let serverKeyThumbprint = jwkThumbprint(identityPublicJwk);
  let baseUrl = "";
  let pendingPairing: {
    codeHash: string;
    codeId: string;
    issuer: string;
    workspaceId: string;
    permissions: string[];
    expiresAt: string;
    usedAt: string | null;
  } | null = null;
  let activePairing: {
    pairingId: string;
    issuer: string;
    workspaceId: string;
    accountId: string;
    oryIssuer: string;
    orySubject: string;
    email: string;
    displayName: string;
    localPermissions: string[];
    effectivePermissions: string[];
    dpopJkt: string;
    status: "active" | "revoked";
  } | null = null;
  if (options.snapshot?.pairing) {
    const saved = options.snapshot.pairing;
    serverId = saved.serverId;
    identityPublicJwk = normalizeFixtureJwk(saved.publicJwk);
    identityPrivateKey = createPrivateKey({ key: saved.privateJwk as never, format: "jwk" });
    serverKeyThumbprint = saved.keyThumbprint;
    activePairing = saved.activePairing ? (saved.activePairing as typeof activePairing) : null;
    pendingPairing = saved.pendingPairing ? (saved.pendingPairing as typeof pendingPairing) : null;
  }
  const usedProofJtis = new Map<string, number>();
  const issuerDiscoveryCache = new Map<string, { issuer: string; jwksUrl: string; keys: Array<Record<string, unknown>>; expiresAt: number }>();
  const collectJwks = async (issuer: string) => {
    const cached = issuerDiscoveryCache.get(issuer);
    if (cached && cached.expiresAt > Date.now()) return cached;
    const discoveryRes = await fetch(`${issuer}/.well-known/spectra-server-pairing`, { redirect: "error" });
    if (!discoveryRes.ok) throw new Error("issuer discovery unavailable");
    const discovery = (await discoveryRes.json()) as { issuer?: string; jwks_uri?: string };
    if (discovery.issuer !== issuer || typeof discovery.jwks_uri !== "string") throw new Error("issuer discovery mismatch");
    const jwksRes = await fetch(discovery.jwks_uri, { redirect: "error" });
    if (!jwksRes.ok) throw new Error("issuer jwks unavailable");
    const jwks = (await jwksRes.json()) as { keys?: Array<Record<string, unknown>> };
    const value = { issuer, jwksUrl: discovery.jwks_uri, keys: Array.isArray(jwks.keys) ? jwks.keys : [], expiresAt: Date.now() + 60_000 };
    issuerDiscoveryCache.set(issuer, value);
    return value;
  };
  const signFixtureJwt = (payload: Record<string, unknown>, typ: string) => {
    const header = { alg: "ES256", typ, kid: serverKeyThumbprint };
    const input = `${jsonB64(header)}.${jsonB64(payload)}`;
    const signature = signBytes("SHA256", Buffer.from(input, "utf8"), { key: identityPrivateKey, dsaEncoding: "ieee-p1363" });
    return `${input}.${b64url(signature)}`;
  };
  const verifyEs256Jwt = async (
    token: string,
    options: { issuer: string; typ?: string; forceRefresh?: boolean },
  ): Promise<{ header: Record<string, unknown>; payload: Record<string, unknown> }> => {
    const parts = token.split(".");
    if (parts.length !== 3) throw new Error("malformed jwt");
    const header = JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8")) as Record<string, unknown>;
    const payload = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
    if (header.alg !== "ES256") throw new Error("unsupported alg");
    if (options.typ && header.typ !== options.typ) throw new Error("unexpected typ");
    let discovery = await collectJwks(options.issuer);
    let candidates = discovery.keys.filter((key) => key.kid === header.kid);
    if (candidates.length === 0 || options.forceRefresh) {
      issuerDiscoveryCache.delete(options.issuer);
      discovery = await collectJwks(options.issuer);
      candidates = discovery.keys.filter((key) => key.kid === header.kid);
    }
    if (candidates.length === 0) throw new Error("unknown signing key");
    const input = Buffer.from(`${parts[0]}.${parts[1]}`, "utf8");
    const signature = Buffer.from(parts[2]!, "base64url");
    let valid = false;
    for (const candidate of candidates) {
      try {
        const key = createPublicKey({ key: normalizeFixtureJwk(candidate), format: "jwk" });
        if (verifyBytes("SHA256", input, { key, dsaEncoding: "ieee-p1363" }, signature)) {
          valid = true;
          break;
        }
      } catch {
        // try next key
      }
    }
    if (!valid) throw new Error("invalid signature");
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== discovery.issuer) throw new Error("issuer mismatch");
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) throw new Error("token expired");
    if (typeof payload.iat === "number" && payload.iat > nowSec + 15) throw new Error("token issued in future");
    return { header, payload };
  };
  const recordProofReplay = (jkt: string, jti: string, expiresAtMs: number) => {
    const nowMs = Date.now();
    for (const [key, expires] of usedProofJtis.entries()) {
      if (expires <= nowMs) usedProofJtis.delete(key);
    }
    const key = `${jkt}:${jti}`;
    if (usedProofJtis.has(key)) return false;
    usedProofJtis.set(key, expiresAtMs);
    return true;
  };
  const verifyFixtureDpop = (
    proof: string | undefined,
    options: { method: string; expectedHtu: string; expectedJkt?: string | null; accessToken?: string | null },
  ): { jkt: string; jwk: Record<string, unknown> } => {
    if (typeof proof !== "string") throw Object.assign(new Error("A DPoP proof is required"), { code: "PAIRING_DPOP_REQUIRED" });
    const parts = proof.split(".");
    if (parts.length !== 3) throw Object.assign(new Error("DPoP proof is malformed"), { code: "PAIRING_DPOP_INVALID" });
    let header: Record<string, unknown>;
    let claims: Record<string, unknown>;
    try {
      header = JSON.parse(Buffer.from(parts[0]!, "base64url").toString("utf8")) as Record<string, unknown>;
      claims = JSON.parse(Buffer.from(parts[1]!, "base64url").toString("utf8")) as Record<string, unknown>;
    } catch {
      throw Object.assign(new Error("DPoP proof is malformed"), { code: "PAIRING_DPOP_INVALID" });
    }
    if (String(header.typ ?? "").toLowerCase() !== "dpop+jwt" || header.alg !== "ES256") {
      throw Object.assign(new Error("DPoP proof header is invalid"), { code: "PAIRING_DPOP_INVALID" });
    }
    let jwk: Record<string, unknown>;
    try {
      jwk = normalizeFixtureJwk(header.jwk);
    } catch {
      throw Object.assign(new Error("DPoP proof key is invalid"), { code: "PAIRING_DPOP_INVALID" });
    }
    const jkt = jwkThumbprint(jwk);
    if (options.expectedJkt && jkt !== options.expectedJkt) {
      throw Object.assign(new Error("DPoP proof key mismatch"), { code: "PAIRING_DPOP_INVALID" });
    }
    const key = createPublicKey({ key: jwk, format: "jwk" });
    const input = Buffer.from(`${parts[0]}.${parts[1]}`, "utf8");
    const signature = Buffer.from(parts[2]!, "base64url");
    if (!verifyBytes("SHA256", input, { key, dsaEncoding: "ieee-p1363" }, signature)) {
      throw Object.assign(new Error("DPoP proof signature is invalid"), { code: "PAIRING_DPOP_INVALID" });
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof claims.jti !== "string" || !claims.jti) throw Object.assign(new Error("DPoP proof jti is missing"), { code: "PAIRING_DPOP_INVALID" });
    if (String(claims.htm ?? "").toUpperCase() !== options.method.toUpperCase()) throw Object.assign(new Error("DPoP proof method mismatch"), { code: "PAIRING_DPOP_INVALID" });
    if (claims.htu !== options.expectedHtu) throw Object.assign(new Error("DPoP proof URI mismatch"), { code: "PAIRING_DPOP_INVALID" });
    if (typeof claims.iat !== "number" || claims.iat > nowSec + 15 || claims.iat < nowSec - 120) {
      throw Object.assign(new Error("DPoP proof has expired"), { code: "PAIRING_DPOP_INVALID" });
    }
    if (options.accessToken) {
      if (claims.ath !== sha256Base64url(options.accessToken)) {
        throw Object.assign(new Error("DPoP proof ath mismatch"), { code: "PAIRING_DPOP_INVALID" });
      }
    } else if (claims.ath !== undefined) {
      throw Object.assign(new Error("DPoP proof ath invalid"), { code: "PAIRING_DPOP_INVALID" });
    }
    if (!recordProofReplay(jkt, claims.jti, (nowSec + 180) * 1000)) {
      throw Object.assign(new Error("DPoP proof replay"), { code: "PAIRING_REPLAY" });
    }
    return { jkt, jwk };
  };

  const initialSupportSuite = {
    schemaVersion: "1.0",
    id: "support",
    title: "Sample: support replies",
    description: "Deterministic support replies suite served by the direct fixture.",
    suiteKind: "capability",
    tags: ["support"],
    tasks: [
      {
        id: "greeting",
        title: "Greets the customer",
        turns: [{ role: "user", content: "Say hello to a customer." }],
        graders: [{ type: "text", op: "exact", value: "Hello! How can I help?", caseSensitive: false }],
        referenceSolution: { finalOutput: "Hello! How can I help?" },
      },
      {
        id: "refund-window",
        title: "States the refund window",
        turns: [{ role: "user", content: "What is your refund window?" }],
        graders: [{ type: "text", op: "contains", value: "30 days", caseSensitive: false }],
        referenceSolution: { finalOutput: "Refunds are available within 30 days." },
      },
      {
        id: "support-hours",
        title: "States support hours",
        turns: [{ role: "user", content: "When are you open?" }],
        graders: [{ type: "text", op: "contains", value: "Monday to Friday", caseSensitive: false }],
        referenceSolution: { finalOutput: "We are open Monday to Friday." },
      },
    ],
  };
  const suites: SuiteRecord[] = [
    {
      id: "support",
      title: "Sample: support replies",
      description: "Deterministic support replies suite served by the direct fixture.",
      path: "suites/support.yaml",
      hash: sha(initialSupportSuite),
      updatedAt: timestamp,
      suite: initialSupportSuite,
    },
  ];
  const suiteRuns: Array<{ suiteId: string; suiteHash: string; startedAt: string }> = [];
  const targets: TargetRecord[] = [
    {
      id: "fixture-good",
      title: "Fixture agent",
      path: "targets/fixture.yaml",
      adapter: "fixture",
      capabilities: ["text", "deterministic"],
      config: {},
      updatedAt: timestamp,
    },
    {
      id: "fixture-wrong",
      title: "Wrong refund agent",
      path: "targets/wrong-agent.yaml",
      adapter: "http-json",
      capabilities: ["text", "http"],
      config: { baseUrl: "http://127.0.0.1:4399/agent", request: { method: "POST", path: "/" } },
      updatedAt: timestamp,
    },
  ];
  const results: ResultRecord[] = [];
  const baselines: Array<Record<string, unknown>> = [];
  const baselineEvents: Array<Record<string, unknown>> = [];
  const runs = new Map<string, { id: string; targetId: string; suiteId: string; bundle: string; polls: number }>();
  let runCounter = 0;

  const profileSeed: Record<string, unknown> = {
    id: "support-agent",
    title: "Support agent",
    description: "Answers support questions using workspace policy.",
    version: "1.0.0",
    source: "local",
    agent: { name: "Support agent", instructions: "Answer using the workspace policy.", model: { model: "openrouter/free" } },
  };
  const profiles = new Map<string, ProfileRecord>();
  profiles.set("support-agent", {
    id: "support-agent",
    title: "Support agent",
    description: "Answers support questions using workspace policy.",
    version: "1.0.0",
    source: "local",
    agent: profileSeed.agent as Record<string, unknown>,
    lifecycleStatus: "published",
    suites: ["support"],
    revisions: [{ revision: 1, contentHash: sha(profileSeed), createdAt: timestamp, bundle: profileSeed }],
    draft: null,
    updatedAt: timestamp,
  });

  const plans = new Map<string, PlanRecord>();
  const executions: ExecutionRecord[] = [];
  let planCounter = 0;
  let executionCounter = 0;
  let profileCounter = 0;
  let datasetCounter = 0;
  const datasets: DatasetRecord[] = [];
  const regressions: RegressionRecord[] = [
    {
      id: "reg-1",
      title: "States the refund window",
      status: "open",
      candidateRunId: "run-seed-candidate",
      taskId: "refund-window",
      expected: "Refunds are available within 30 days.",
      baselineActual: "Refunds are available within 30 days.",
      candidateActual: "Refunds are available within 14 days.",
      deltaPp: -100,
      baselinePassed: 1,
      baselineAttempts: 1,
      candidatePassed: 0,
      candidateAttempts: 1,
      linkedFixRunId: null,
      history: [{ id: "h-1", action: "opened", from: null, to: "open", actorId: "direct-fixture", at: timestamp }],
      notes: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];
  const connections: ConnectionRecord[] = [
    { id: "agent-existing", label: "Existing agent server", baseUrl: "https://agents.example.test", createdAt: timestamp },
  ];
  const settingsTools: Array<Record<string, any>> = [];
  const webSearchCredentials = new Map<string, { apiKey: string; baseUrl: string }>();
  const mcpConnections: Array<Record<string, any>> = [];
  let settingsToolCounter = 0;
  let mcpCounter = 0;
  const webPresets = [
    { id: "tavily", name: "Tavily", defaultBaseUrl: "https://api.tavily.com" },
    { id: "brave", name: "Brave Search", defaultBaseUrl: "https://api.search.brave.com" },
    { id: "exa", name: "Exa", defaultBaseUrl: "https://api.exa.ai" },
  ];
  const publicToolFixture = (tool: Record<string, any>) => {
    const credentials = (tool.credentials ?? {}) as Record<string, string>;
    return {
      id: tool.id,
      name: tool.name,
      kind: tool.kind ?? "custom",
      ...(tool.description ? { description: tool.description } : {}),
      ...(tool.url ? { url: tool.url } : {}),
      inputSchema: tool.inputSchema ?? { type: "object", properties: {} },
      config: tool.config ?? {},
      ...(Array.isArray(tool.requiredGrants) && tool.requiredGrants.length ? { requiredGrants: tool.requiredGrants } : {}),
      ...(tool.requiresApproval ? { requiresApproval: true } : {}),
      ...(tool.timeoutMs !== undefined ? { timeoutMs: tool.timeoutMs } : {}),
      credentialNames: Object.keys(credentials).sort(),
      maskedCredentials: Object.fromEntries(Object.entries(credentials).map(([key, value]) => [key, `••••${String(value).slice(-4)}`])),
      hasCredentials: Object.keys(credentials).length > 0,
      createdAt: tool.createdAt,
      updatedAt: tool.updatedAt,
    };
  };
  const publicMcpFixture = (connection: Record<string, any>) => ({
    id: connection.id,
    name: connection.name,
    serverUrl: connection.serverUrl,
    transport: connection.transport ?? "streamable_http",
    authType: connection.authType ?? "none",
    ...(connection.catalogueId ? { catalogueId: connection.catalogueId } : {}),
    ...(Array.isArray(connection.includeTools) && connection.includeTools.length ? { includeTools: connection.includeTools } : {}),
    ...(connection.risk ? { risk: connection.risk } : {}),
    hasToken: Boolean(connection.token),
    maskedToken: connection.token ? `••••${String(connection.token).slice(-4)}` : null,
    createdAt: connection.createdAt,
    updatedAt: connection.updatedAt,
  });
  const webSearchResponse = () => ({
    secretsConfigured: true,
    providers: webPresets.map((preset) => {
      const stored = webSearchCredentials.get(preset.id);
      return {
        id: preset.id,
        name: preset.name,
        defaultBaseUrl: preset.defaultBaseUrl,
        provider: preset.id,
        hasApiKey: Boolean(stored),
        maskedKey: stored ? `••••${stored.apiKey.slice(-4)}` : null,
        baseUrl: stored?.baseUrl ?? "",
      };
    }),
  });
  let connectionCounter = 1;
  const oauthSessions = new Map<string, { polls: number }>();

  function suiteListEntry(suite: SuiteRecord): Record<string, unknown> {
    const tasks = Array.isArray(suite.suite.tasks) ? suite.suite.tasks : [];
    return {
      id: suite.id,
      title: suite.title,
      description: suite.description,
      path: suite.path,
      taskCount: tasks.length,
      updatedAt: suite.updatedAt,
      suiteKind: String(suite.suite.suiteKind ?? "capability"),
      tags: Array.isArray(suite.suite.tags) ? suite.suite.tags : [],
    };
  }

  function suiteDetail(suite: SuiteRecord): Record<string, unknown> {
    return {
      suite: suite.suite,
      path: suite.path,
      hash: suite.hash,
      updatedAt: suite.updatedAt,
    };
  }

  function validateSuiteDraft(raw: unknown): { suite: Record<string, unknown> | null; issues: Array<{ path: string; message: string }> } {
    const issues: Array<{ path: string; message: string }> = [];
    const suite = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const id = typeof suite.id === "string" ? suite.id.trim() : "";
    const title = typeof suite.title === "string" ? suite.title.trim() : "";
    if (!id) issues.push({ path: "id", message: "Suite id is required" });
    if (!title) issues.push({ path: "title", message: "Suite title is required" });
    const tasks = Array.isArray(suite.tasks) ? suite.tasks : [];
    if (tasks.length === 0) issues.push({ path: "tasks", message: "Suite must contain at least one task" });
    const seen = new Set<string>();
    tasks.forEach((item, index) => {
      const task = item && typeof item === "object" && !Array.isArray(item) ? (item as Record<string, unknown>) : {};
      const base = `tasks[${index}]`;
      const taskId = typeof task.id === "string" ? task.id.trim() : "";
      if (!taskId) issues.push({ path: `${base}.id`, message: "Task id is required" });
      else if (seen.has(taskId)) issues.push({ path: `${base}.id`, message: `Duplicate task id: ${taskId}` });
      else seen.add(taskId);
      const turns = Array.isArray(task.turns) ? task.turns : [];
      if (turns.length === 0) issues.push({ path: `${base}.turns`, message: "Task requires at least one turn" });
      turns.forEach((turn, turnIndex) => {
        const content = turn && typeof turn === "object" && !Array.isArray(turn) ? (turn as Record<string, unknown>).content : turn;
        if (typeof content !== "string" || !content.trim()) {
          issues.push({ path: `${base}.turns[${turnIndex}]`, message: "Turn content is required" });
        }
      });
      const graders = Array.isArray(task.graders) ? task.graders : [];
      if (graders.length === 0) issues.push({ path: `${base}.graders`, message: "Task requires at least one grader" });
      graders.forEach((grader, graderIndex) => {
        const spec = grader && typeof grader === "object" && !Array.isArray(grader) ? (grader as Record<string, unknown>) : {};
        if (spec.type === "text") {
          const op = String(spec.op ?? "");
          if (!["exact", "contains", "not_contains", "regex", "json_schema"].includes(op)) {
            issues.push({ path: `${base}.graders[${graderIndex}].op`, message: `Unsupported text grader op: ${op || "(missing)"}` });
          }
          if (op === "regex" && typeof spec.value === "string") {
            try {
              new RegExp(spec.value);
            } catch (error) {
              issues.push({
                path: `${base}.graders[${graderIndex}].value`,
                message: `Invalid regular expression: ${error instanceof Error ? error.message : String(error)}`,
              });
            }
          }
          if (op === "regex" && typeof spec.value !== "string") {
            issues.push({ path: `${base}.graders[${graderIndex}].value`, message: "Regex grader requires a pattern" });
          }
        }
      });
    });
    return { suite: issues.length === 0 ? suite : null, issues };
  }

  function scopeMatches(entry: Record<string, unknown>, suiteId: string): boolean {
    return entry.scopeKey === suiteId || entry.scopeKey === `suite:${suiteId}`;
  }

  function baselineResponse(suiteId: string): Record<string, unknown> {
    const activeRecord = baselines.find((item) => scopeMatches(item, suiteId) && item.isActive);
    const scoped = baselines
      .filter((entry) => scopeMatches(entry, suiteId))
      .map((entry) => ({ ...entry, isActive: entry.id === activeRecord?.id }));
    const active = scoped.find((entry) => entry.isActive) ?? null;
    return { baselines: scoped, active };
  }

  function findRunSuite(runId: string): string {
    const run = runs.get(runId);
    if (run) return run.suiteId;
    const result = results.find((entry) => String(entry.summary.runId ?? "") === runId || entry.bundle === runId);
    return String(result?.summary.suiteId ?? "support");
  }

  function activateBaseline(suiteId: string, runId: string, label: string | null, reason: string, actor: string, action: string): { baseline: Record<string, unknown>; previous: Record<string, unknown> | null } {
    const previous = baselines.find((entry) => scopeMatches(entry, suiteId) && entry.isActive) ?? null;
    for (const entry of baselines) {
      if (scopeMatches(entry, suiteId)) entry.isActive = false;
    }
    const baseline = {
      id: `baseline-${baselines.length + 1}`,
      runId,
      suiteId,
      label,
      note: reason,
      reason,
      approvedBy: actor,
      isActive: true,
      createdAt: now(),
      scopeKey: `suite:${suiteId}`,
    };
    baselines.unshift(baseline);
    baselineEvents.push({
      id: `baseline-event-${baselineEvents.length + 1}`,
      baselineId: baseline.id,
      scopeKey: `suite:${suiteId}`,
      suiteId,
      action,
      actor,
      reason,
      createdAt: baseline.createdAt,
    });
    return { baseline, previous };
  }

  function profileSummary(profile: ProfileRecord): Record<string, unknown> {
    const latest = profile.revisions[profile.revisions.length - 1];
    return {
      profile: {
        id: profile.id,
        title: profile.title,
        description: profile.description,
        revision: latest?.revision ?? 0,
        contentHash: latest?.contentHash ?? "",
        version: profile.version,
        source: profile.source,
      },
      lifecycle: {
        status: profile.lifecycleStatus,
        suites: profile.suites,
        publishedRevision: latest?.revision ?? 0,
        updatedAt: profile.updatedAt,
      },
      suites: profile.suites,
      hasDraft: Boolean(profile.draft),
      affectedPlans: [...plans.values()].filter((plan) => JSON.stringify(plan.plan).includes(profile.id)).map((plan) => plan.id),
      lastRunId: null,
      baselineStatus: profile.suites.some((suiteId) => baselines.some((entry) => scopeMatches(entry, suiteId) && entry.isActive))
        ? "active"
        : "none",
    };
  }

  function profileDetail(profile: ProfileRecord): Record<string, unknown> {
    const latest = profile.revisions[profile.revisions.length - 1];
    const current = latest?.bundle ?? {};
    return {
      profile: {
        ...current,
        id: profile.id,
        title: profile.title,
        description: profile.description,
        revision: latest?.revision ?? 0,
        contentHash: latest?.contentHash ?? "",
      },
      ...(profile.draft ? { draft: profile.draft } : {}),
      lifecycle: {
        status: profile.lifecycleStatus,
        suites: profile.suites,
        publishedRevision: latest?.revision ?? 0,
        updatedAt: profile.updatedAt,
      },
      revisions: [...profile.revisions].reverse().map((revision) => ({
        ...revision.bundle,
        revision: revision.revision,
        contentHash: revision.contentHash,
        createdAt: revision.createdAt,
        title: String(revision.bundle.title ?? profile.title),
      })),
      affectedPlans: [...plans.values()]
        .filter((plan) => JSON.stringify(plan.plan).includes(profile.id))
        .map((plan) => ({ id: plan.id })),
    };
  }

  function normalizeProfileBundle(raw: unknown, fallbackId?: string): Record<string, unknown> {
    const input = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    const id = String(input.id ?? fallbackId ?? `direct-profile-${++profileCounter}`);
    const title = String(input.title ?? input.name ?? id);
    const version = String(input.version ?? "1.0.0");
    const source = String(input.source ?? "local");
    const rawAgent = input.agent && typeof input.agent === "object" ? (input.agent as Record<string, unknown>) : {};
    return {
      id,
      title,
      description: String(input.description ?? ""),
      version,
      source,
      agent: {
        name: String(rawAgent.name ?? title),
        instructions: String(rawAgent.instructions ?? ""),
        model: rawAgent.model ?? { model: "openrouter/free" },
      },
    };
  }

  function planPreview(plan: Record<string, unknown>): Record<string, unknown> {
    const profilesSpec = Array.isArray(plan.profiles) ? (plan.profiles as Array<Record<string, unknown>>) : [];
    const suiteIds = profilesSpec.flatMap((entry) => (Array.isArray(entry.suites) ? entry.suites.map(String) : []));
    const target = plan.target && typeof plan.target === "object" ? (plan.target as Record<string, unknown>) : {};
    const profile = profilesSpec[0] ?? {};
    return {
      valid: true,
      preview: {
        ok: true,
        blockers: [],
        warnings: suiteIds.length === 0 ? ["No suites pinned; plan would have no jobs"] : [],
        checks: [
          { name: "profile", ok: Boolean(profile.profileId), message: profile.profileId ? `Profile ${String(profile.profileId)} pinned` : "Profile missing" },
          { name: "target", ok: Boolean(target.targetId), message: target.targetId ? `Target ${String(target.targetId)}` : "Target missing" },
        ],
        counts: { runs: Math.max(1, suiteIds.length), cases: TASKS.length },
        matrix: [
          {
            profileId: profile.profileId ?? "support-agent",
            profileRevision: profile.profileRevision ?? 1,
            suiteId: suiteIds[0] ?? "support",
            targetId: target.targetId ?? "fixture-good",
            cases: TASKS.length,
          },
        ],
      },
    };
  }

  function planRecord(raw: Record<string, unknown>, opts: { id?: string; preset?: string } = {}): PlanRecord {
    const id = String(opts.id ?? raw.id ?? `direct-plan-${++planCounter}`);
    const base = raw.plan && typeof raw.plan === "object" && !Array.isArray(raw.plan) ? (raw.plan as Record<string, unknown>) : raw;
    const existing = plans.get(id);
    const canonical: Record<string, unknown> = {
      ...base,
      id,
      name: String(base.name ?? existing?.plan.name ?? id),
      description: String(base.description ?? ""),
      comparisonMode: String(base.comparisonMode ?? base.kind ?? "agent-change"),
    };
    if (!canonical.profiles) {
      canonical.profiles = [
        {
          profileId: String(base.profileId ?? "support-agent"),
          ...(base.profileRevision !== undefined ? { profileRevision: base.profileRevision } : {}),
          suites: Array.isArray(base.suiteIds) ? base.suiteIds : ["support"],
        },
      ];
    }
    if (!canonical.target) canonical.target = { targetId: String(base.targetId ?? "fixture-good") };
    if (!canonical.thresholds) canonical.thresholds = { maxRegressed: 0, requiredPassRate: 1 };
    if (!canonical.trialBudget) canonical.trialBudget = { maxTrials: 25, maxCostUsd: 5 };
    const revision = existing ? existing.revision + 1 : 1;
    const record: PlanRecord = {
      id,
      revision,
      status: existing?.status === "archived" ? "published" : existing?.status ?? "published",
      plan: canonical,
      freshness: { staleProfiles: [], staleSuites: [] },
      ...(opts.preset ?? existing?.sourcePreset ? { sourcePreset: opts.preset ?? existing?.sourcePreset } : {}),
      updatedAt: now(),
    };
    plans.set(id, record);
    return record;
  }

  function executionView(execution: ExecutionRecord): Record<string, unknown> {
    return {
      ...execution,
      planRevision: execution.planRevision,
      gateVerdict: execution.gateVerdict,
    };
  }

  function createExecution(planId: string, parentExecutionId: string | null = null): ExecutionRecord {
    const plan = plans.get(planId);
    const canonical = plan?.plan ?? { name: planId, comparisonMode: "agent-change" };
    const profilesSpec = Array.isArray(canonical.profiles) ? (canonical.profiles as Array<Record<string, unknown>>) : [];
    const suiteIds = profilesSpec.flatMap((entry) => (Array.isArray(entry.suites) ? entry.suites.map(String) : []));
    const suiteId = suiteIds[0] ?? "support";
    const runId = `plan-run-${++runCounter}`;
    const id = `exec-${++executionCounter}`;
    const created = now();
    const execution: ExecutionRecord = {
      id,
      planId,
      planRevision: plan?.revision ?? 1,
      status: "completed",
      plan: { id: planId, name: String(canonical.name ?? planId), comparisonMode: String(canonical.comparisonMode ?? "agent-change") },
      jobs: [
        {
          runId,
          status: "completed",
          job: { suiteId, profileId: profilesSpec[0]?.profileId ?? "support-agent" },
          attempts: [
            {
              runId,
              status: "completed",
              summary: { totalTasks: TASKS.length, passedTasks: TASKS.length, totalTrials: TASKS.length, passAt1: 1, passAtK: 1 },
            },
          ],
        },
      ],
      gateVerdict: {
        verdict: "pass",
        verdictId: `verdict-${id}`,
        reasons: [],
        behavioralFailures: [],
        newFailures: [],
        changedFailures: [],
        baselineRunId: baselines.find((entry) => entry.scopeKey === suiteId && entry.isActive)?.runId ?? null,
      },
      parentExecutionId,
      createdAt: created,
      completedAt: created,
      error: null,
    };
    executions.unshift(execution);
    return execution;
  }

  function triageView(regression: RegressionRecord): Record<string, unknown> {
    return {
      regression: {
        ...regression,
        owner: regression.notes.find((entry) => typeof entry.owner === "string")?.owner ?? null,
      },
      triage: {
        owner: regression.notes.find((entry) => typeof entry.owner === "string")?.owner ?? null,
        history: regression.history,
      },
    };
  }

  function sendJson(res: ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(payload) });
    res.end(payload);
  }

  function sendDownload(res: ServerResponse, filename: string, content: string, contentType = "application/json"): void {
    res.writeHead(200, {
      "content-type": contentType,
      "content-disposition": `attachment; filename="${filename}"`,
      "content-length": Buffer.byteLength(content),
    });
    res.end(content);
  }

  async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const text = Buffer.concat(chunks).toString("utf8").trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text) as unknown;
      return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : { value: parsed };
    } catch {
      return {};
    }
  }

  // Restore a snapshot (upgrade/restore rehearsal) before serving requests.
  if (options.snapshot) {
    const restored = JSON.parse(JSON.stringify(options.snapshot)) as DirectFixtureSnapshot;
    suites.splice(0, suites.length, ...(restored.suites ?? []));
    targets.splice(0, targets.length, ...(restored.targets ?? []));
    results.splice(0, results.length, ...(restored.results ?? []));
    baselines.splice(0, baselines.length, ...(restored.baselines ?? []));
    baselineEvents.splice(0, baselineEvents.length, ...(restored.baselineEvents ?? []));
    profiles.clear();
    for (const [id, profile] of restored.profiles ?? []) profiles.set(id, profile);
    plans.clear();
    for (const [id, plan] of restored.plans ?? []) plans.set(id, plan);
    executions.splice(0, executions.length, ...(restored.executions ?? []));
    datasets.splice(0, datasets.length, ...(restored.datasets ?? []));
    regressions.splice(0, regressions.length, ...(restored.regressions ?? []));
    connections.splice(0, connections.length, ...(restored.connections ?? []));
    settingsTools.splice(0, settingsTools.length, ...(restored.settingsTools ?? []));
    webSearchCredentials.clear();
    for (const [provider, credential] of restored.webSearchCredentials ?? []) webSearchCredentials.set(provider, credential);
    mcpConnections.splice(0, mcpConnections.length, ...(restored.mcpConnections ?? []));
    runCounter = restored.counters?.runCounter ?? 0;
    planCounter = restored.counters?.planCounter ?? 0;
    executionCounter = restored.counters?.executionCounter ?? 0;
    profileCounter = restored.counters?.profileCounter ?? 0;
    datasetCounter = restored.counters?.datasetCounter ?? 0;
    connectionCounter = restored.counters?.connectionCounter ?? 1;
    settingsToolCounter = restored.counters?.settingsToolCounter ?? 0;
    mcpCounter = restored.counters?.mcpCounter ?? 0;
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader("access-control-allow-origin", origin);
      res.setHeader("vary", "Origin");
      res.setHeader("access-control-allow-credentials", "omit");
      res.setHeader("access-control-allow-headers", "authorization, content-type, accept, dpop");
      res.setHeader("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;
    if (!path.startsWith("/api/")) {
      sendJson(res, 404, { error: "not found" });
      return;
    }
    const method = req.method ?? "GET";
    const body = method === "GET" || method === "DELETE" ? {} : await readBody(req);

    // --------------------------------------------------------- pairing
    if (method === "GET" && path === "/api/capabilities") {
      sendJson(res, 200, {
        apiVersion: "1.0",
        serverVersion,
        mode: "standalone",
        directBrowserAccess: true,
        pairing: { protocolVersion: "1.0", enabled: Boolean(pendingPairing || activePairing), required: true },
        capabilities: [
          "workspace",
          "suites",
          "targets",
          "runs",
          "results",
          "baselines",
          "compare",
          "profiles",
          "datasets",
          "regressionPlans",
          "planExecutions",
          "triage",
          "captures",
          "connections",
          "oauth",
          "serverPairing",
        ],
      });
      return;
    }
    if (method === "GET" && path === "/api/pairing/identity") {
      sendJson(res, 200, {
        protocolVersion: "1.0",
        enabled: Boolean(pendingPairing || activePairing),
        serverId,
        serverName: "Spectra evaluation server",
        serverUrl: baseUrl,
        publicJwk: identityPublicJwk,
        keyThumbprint: serverKeyThumbprint,
        rotationProofs: [],
      });
      return;
    }
    if (method === "POST" && path === "/api/pairing/context") {
      const code = String(body.code ?? "");
      if (!pendingPairing || pendingPairing.codeHash !== sha256Hex(code) || pendingPairing.usedAt || Date.parse(pendingPairing.expiresAt) <= Date.now()) {
        sendJson(res, 401, { error: { code: "PAIRING_CODE_INVALID", message: "Pairing code is invalid or expired" } });
        return;
      }
      sendJson(res, 200, {
        protocolVersion: "1.0",
        serverId,
        serverName: "Spectra evaluation server",
        serverUrl: baseUrl,
        publicJwk: identityPublicJwk,
        keyThumbprint: serverKeyThumbprint,
        expectedIssuer: pendingPairing.issuer,
        expectedWorkspaceId: pendingPairing.workspaceId,
        permissions: pendingPairing.permissions,
        expiresAt: pendingPairing.expiresAt,
        apiVersion: "1.0",
        serverVersion,
      });
      return;
    }
    if (method === "POST" && path === "/api/pairing/claim") {
      try {
        const auth = String(req.headers.authorization ?? "");
        const match = /^DPoP\s+(.+)$/i.exec(auth);
        if (!match) throw Object.assign(new Error("A DPoP pairing token is required"), { code: "PAIRING_TOKEN_REQUIRED" });
        const pairingToken = match[1]!;
        const code = String(body.code ?? "");
        if (!pendingPairing || pendingPairing.codeHash !== sha256Hex(code) || pendingPairing.usedAt || Date.parse(pendingPairing.expiresAt) <= Date.now()) {
          throw Object.assign(new Error("Pairing code is invalid or expired"), { code: "PAIRING_CODE_INVALID" });
        }
        const verified = await verifyEs256Jwt(pairingToken, { issuer: pendingPairing.issuer });
        const claims = verified.payload;
        const audience = Array.isArray(claims.aud) ? claims.aud.map(String) : [String(claims.aud ?? "")];
        if (claims.workspace !== pendingPairing.workspaceId) throw Object.assign(new Error("Pairing workspace mismatch"), { code: "PAIRING_WORKSPACE_MISMATCH" });
        if (claims.product !== "spectra" || claims.token_use !== "pairing") throw Object.assign(new Error("Invalid pairing token"), { code: "PAIRING_TOKEN_INVALID" });
        if (claims.server_id !== serverId || claims.server_url !== baseUrl || claims.server_key_thumbprint !== serverKeyThumbprint) {
          throw Object.assign(new Error("Pairing server mismatch"), { code: "PAIRING_SERVER_MISMATCH" });
        }
        if (!audience.includes(serverId) || !audience.includes(baseUrl)) throw Object.assign(new Error("Pairing audience mismatch"), { code: "PAIRING_SERVER_MISMATCH" });
        if (typeof claims.pairing !== "string" || typeof claims.nonce !== "string" || !claims.pairing || !claims.nonce) {
          throw Object.assign(new Error("Pairing token binding is incomplete"), { code: "PAIRING_TOKEN_INVALID" });
        }
        if (typeof claims.exp !== "number" || typeof claims.iat !== "number" || claims.exp - claims.iat > 301) {
          throw Object.assign(new Error("Pairing token lifetime is invalid"), { code: "PAIRING_TOKEN_TTL_INVALID" });
        }
        const cnf = claims.cnf as { jkt?: string; jwk?: Record<string, unknown> } | undefined;
        if (!cnf || typeof cnf.jkt !== "string" || !cnf.jwk) throw Object.assign(new Error("Pairing token is not DPoP-bound"), { code: "PAIRING_TOKEN_INVALID" });
        const cnfJwk = normalizeFixtureJwk(cnf.jwk);
        if (jwkThumbprint(cnfJwk) !== cnf.jkt) throw Object.assign(new Error("Pairing DPoP binding is invalid"), { code: "PAIRING_TOKEN_INVALID" });
        verifyFixtureDpop(req.headers.dpop as string | undefined, {
          method: "POST",
          expectedHtu: `${baseUrl}/api/pairing/claim`,
          expectedJkt: cnf.jkt,
          accessToken: pairingToken,
        });
        const tokenPermissions = Array.isArray(claims.permissions) ? claims.permissions.map(String) : [];
        const localPermissions = pendingPairing.permissions;
        const effectivePermissions = localPermissions.filter((permission) => tokenPermissions.includes(permission));
        if (effectivePermissions.length === 0) throw Object.assign(new Error("No locally permitted permissions"), { code: "PAIRING_PERMISSIONS_INVALID" });
        const nowSec = Math.floor(Date.now() / 1000);
        pendingPairing.usedAt = now();
        const pairingId = String(claims.pairing);
        activePairing = {
          pairingId,
          issuer: pendingPairing.issuer,
          workspaceId: pendingPairing.workspaceId,
          accountId: String(claims.sub ?? ""),
          oryIssuer: String(claims.ory_issuer ?? ""),
          orySubject: String(claims.ory_subject ?? ""),
          email: String(claims.email ?? "").toLowerCase(),
          displayName: String(claims.name ?? claims.email ?? ""),
          localPermissions,
          effectivePermissions,
          dpopJkt: cnf.jkt,
          status: "active",
        };
        const receipt = signFixtureJwt({
          iss: serverId,
          aud: pendingPairing.issuer,
          sub: pairingId,
          iat: nowSec,
          exp: nowSec + 300,
          jti: `receipt_${randomUUID()}`,
          pairing: pairingId,
          nonce: claims.nonce,
          pairing_token_jti: claims.jti,
          server_id: serverId,
          server_url: baseUrl,
          server_key_thumbprint: serverKeyThumbprint,
          workspace: pendingPairing.workspaceId,
          issuer: pendingPairing.issuer,
          account_id: activePairing.accountId,
          ory_issuer: activePairing.oryIssuer,
          ory_subject: activePairing.orySubject,
          email: activePairing.email,
          name: activePairing.displayName,
          dpop_jkt: cnf.jkt,
          permissions: localPermissions,
          effective_permissions: effectivePermissions,
        }, "spectra-pairing-receipt+jwt");
        sendJson(res, 200, {
          receipt,
          pairing: {
            pairingId,
            serverId,
            issuer: pendingPairing.issuer,
            workspaceId: pendingPairing.workspaceId,
            accountId: activePairing.accountId,
            permissions: localPermissions,
            effectivePermissions,
            jkt: cnf.jkt,
            serverUrl: baseUrl,
            activatedAt: now(),
          },
        });
      } catch (error) {
        const code = (error as { code?: string }).code ?? "PAIRING_FAILED";
        sendJson(res, code === "PAIRING_CODE_INVALID" ? 401 : 401, { error: { code, message: error instanceof Error ? error.message : String(error) } });
      }
      return;
    }

    let fixtureAuth: { kind: "fixture" } | { kind: "pairing"; pairingId: string; permissions: string[] } | null = null;
    if (req.headers.authorization === `Bearer ${token}`) {
      fixtureAuth = { kind: "fixture" };
    } else if (String(req.headers.authorization ?? "").startsWith("DPoP ")) {
      try {
        const accessToken = String(req.headers.authorization).slice("DPoP ".length).trim();
        if (!activePairing || activePairing.status !== "active") {
          throw Object.assign(new Error("Pairing has been revoked"), { code: "PAIRING_REVOKED" });
        }
        const verified = await verifyEs256Jwt(accessToken, { issuer: activePairing.issuer });
        const claims = verified.payload;
        const audience = Array.isArray(claims.aud) ? claims.aud.map(String) : [String(claims.aud ?? "")];
        if (claims.product !== "spectra" || claims.token_use !== "access") throw Object.assign(new Error("Invalid access token"), { code: "PAIRING_TOKEN_INVALID" });
        if (claims.server_id !== serverId || claims.server_url !== baseUrl || claims.server_key_thumbprint !== serverKeyThumbprint) {
          throw Object.assign(new Error("Access token server mismatch"), { code: "PAIRING_SERVER_MISMATCH" });
        }
        if (!audience.includes(serverId) || !audience.includes(baseUrl)) throw Object.assign(new Error("Access token audience mismatch"), { code: "PAIRING_SERVER_MISMATCH" });
        if (claims.workspace !== activePairing.workspaceId || claims.pairing !== activePairing.pairingId) {
          throw Object.assign(new Error("Access token pairing mismatch"), { code: "PAIRING_WORKSPACE_MISMATCH" });
        }
        if (claims.sub !== activePairing.accountId || claims.email !== activePairing.email) {
          throw Object.assign(new Error("Access token identity mismatch"), { code: "PAIRING_IDENTITY_MISMATCH" });
        }
        const cnf = claims.cnf as { jkt?: string } | undefined;
        if (!cnf || typeof cnf.jkt !== "string") throw Object.assign(new Error("Access token is not DPoP-bound"), { code: "PAIRING_TOKEN_INVALID" });
        verifyFixtureDpop(req.headers.dpop as string | undefined, {
          method,
          expectedHtu: `${baseUrl}${path}`,
          expectedJkt: cnf.jkt,
          accessToken,
        });
        fixtureAuth = {
          kind: "pairing",
          pairingId: activePairing.pairingId,
          permissions: Array.isArray(claims.permissions) ? claims.permissions.map(String) : [],
        };
      } catch (error) {
        const code = (error as { code?: string }).code ?? "PAIRING_TOKEN_INVALID";
        sendJson(res, 401, { error: { code, message: error instanceof Error ? error.message : "Pairing authentication failed" } });
        return;
      }
    } else {
      sendJson(res, 401, { error: { code: "UNAUTHORIZED", message: "Unauthorized" } });
      return;
    }
    if (method === "POST" && path === "/api/pairing/revoke" && fixtureAuth.kind === "pairing") {
      if (activePairing && activePairing.pairingId === fixtureAuth.pairingId) activePairing.status = "revoked";
      sendJson(res, 200, { ok: true, pairingId: fixtureAuth.pairingId, status: "revoked", revokedAt: now() });
      return;
    }

    // ------------------------------------------------------------ core
    if (method === "GET" && path === "/api/workspace") {
      sendJson(res, 200, { workspace: { name: workspaceName } });
      return;
    }
    if (method === "GET" && path === "/api/suites") {
      sendJson(res, 200, { suites: suites.map(suiteListEntry) });
      return;
    }
    if (method === "POST" && path === "/api/suites/plan") {
      const result = validateSuiteDraft(body.suite);
      if (!result.suite) {
        sendJson(res, 400, { ok: false, error: result.issues[0]?.message ?? "Suite validation failed", issues: result.issues });
        return;
      }
      const tasks = result.suite.tasks as Array<Record<string, unknown>>;
      const manifest = tasks.flatMap((task) =>
        [0].map((trial) => ({ taskId: String(task.id ?? ""), trial, trialId: `${String(task.id ?? "")}:${trial}` })),
      );
      sendJson(res, 200, {
        ok: true,
        plan: {
          ok: true,
          suiteHash: sha(result.suite),
          digest: sha({ suiteId: result.suite.id, tasks: tasks.map((task) => task.id) }),
          trialIds: manifest.map((entry) => entry.trialId),
          manifest,
          blockers: [],
          warnings: [],
          issues: [],
        },
      });
      return;
    }
    if (method === "POST" && path === "/api/suites") {
      const result = validateSuiteDraft(body.suite);
      if (!result.suite) {
        sendJson(res, 400, { error: result.issues[0]?.message ?? "Suite validation failed", issues: result.issues });
        return;
      }
      const suiteId = String(result.suite.id);
      if (suites.some((item) => item.id === suiteId)) {
        sendJson(res, 409, { error: "Suite already exists", code: "SUITE_EXISTS" });
        return;
      }
      const record: SuiteRecord = {
        id: suiteId,
        title: String(result.suite.title ?? suiteId),
        description: String(result.suite.description ?? ""),
        path: `suites/${suiteId}.json`,
        hash: sha(result.suite),
        updatedAt: now(),
        suite: result.suite,
      };
      suites.push(record);
      sendJson(res, 201, { suite: { id: record.id, title: record.title, path: record.path }, hash: record.hash, created: true });
      return;
    }
    if (method === "GET" && path.startsWith("/api/suites/") && path.endsWith("/revisions")) {
      const id = decodeURIComponent(path.slice("/api/suites/".length, -"/revisions".length));
      if (!suites.some((item) => item.id === id)) {
        sendJson(res, 404, { error: "Suite not found" });
        return;
      }
      const byHash = new Map<string, { suiteHash: string; firstRunAt: string; lastRunAt: string; runCount: number }>();
      for (const run of suiteRuns.filter((entry) => entry.suiteId === id)) {
        const existing = byHash.get(run.suiteHash);
        if (!existing) {
          byHash.set(run.suiteHash, { suiteHash: run.suiteHash, firstRunAt: run.startedAt, lastRunAt: run.startedAt, runCount: 1 });
        } else {
          existing.runCount += 1;
          if (run.startedAt < existing.firstRunAt) existing.firstRunAt = run.startedAt;
          if (run.startedAt > existing.lastRunAt) existing.lastRunAt = run.startedAt;
        }
      }
      const revisions = [...byHash.values()].sort((a, b) => a.firstRunAt.localeCompare(b.firstRunAt));
      sendJson(res, 200, { suiteId: id, revisions });
      return;
    }
    if (method === "PUT" && path.startsWith("/api/suites/")) {
      const id = decodeURIComponent(path.slice("/api/suites/".length));
      const record = suites.find((item) => item.id === id);
      if (!record) {
        sendJson(res, 404, { error: "Suite not found" });
        return;
      }
      if (!body.suite || typeof body.suite !== "object" || Array.isArray(body.suite)) {
        sendJson(res, 400, { error: "suite is required" });
        return;
      }
      if (String((body.suite as Record<string, unknown>).id ?? "") !== id) {
        sendJson(res, 400, { error: "suite.id must match the URL suite id" });
        return;
      }
      if (!body.expectedHash) {
        sendJson(res, 400, { error: "expectedHash is required to revise a suite" });
        return;
      }
      if (String(body.expectedHash) !== record.hash) {
        sendJson(res, 409, { error: "Suite changed on disk since it was loaded (stale edit). Reload and try again.", code: "STALE_EDIT" });
        return;
      }
      const result = validateSuiteDraft(body.suite);
      if (!result.suite) {
        sendJson(res, 400, { error: result.issues[0]?.message ?? "Suite validation failed", issues: result.issues });
        return;
      }
      record.suite = result.suite;
      record.title = String(result.suite.title ?? id);
      record.description = String(result.suite.description ?? "");
      record.hash = sha(result.suite);
      record.updatedAt = now();
      sendJson(res, 200, { suite: { id: record.id, title: record.title, path: record.path }, hash: record.hash, created: false });
      return;
    }
    if (method === "GET" && path.startsWith("/api/suites/")) {
      const id = decodeURIComponent(path.slice("/api/suites/".length));
      const suite = suites.find((item) => item.id === id);
      if (!suite) sendJson(res, 404, { error: "Suite not found" });
      else sendJson(res, 200, suiteDetail(suite));
      return;
    }
    if (method === "GET" && path === "/api/targets") {
      sendJson(res, 200, {
        targets: targets.map((target) => ({
          id: target.id,
          title: target.title,
          path: target.path,
          adapter: target.adapter,
          capabilities: target.capabilities,
          updatedAt: target.updatedAt,
        })),
      });
      return;
    }
    if (method === "GET" && path.startsWith("/api/targets/")) {
      const id = decodeURIComponent(path.slice("/api/targets/".length));
      const target = targets.find((item) => item.id === id);
      if (!target) {
        sendJson(res, 404, { error: "Target not found" });
        return;
      }
      const config = { ...target.config };
      const hasApiKey = typeof config.apiKey === "string" && config.apiKey.length > 0;
      delete config.apiKey;
      sendJson(res, 200, {
        target: {
          id: target.id,
          title: target.title,
          path: target.path,
          adapter: target.adapter,
          capabilities: target.capabilities,
          updatedAt: target.updatedAt,
        },
        config: { ...config, hasApiKey },
      });
      return;
    }
    if (method === "POST" && path === "/api/targets") {
      const raw = (body.target && typeof body.target === "object" ? body.target : body) as Record<string, unknown>;
      const id = String(raw.id ?? "");
      const title = String(raw.title ?? "");
      const adapter = String(raw.adapter ?? "");
      if (!/^[a-z0-9][a-z0-9._-]{0,119}$/.test(id)) {
        sendJson(res, 400, { error: "id must match ^[a-z0-9][a-z0-9._-]{0,119}$" });
        return;
      }
      if (!title.trim()) {
        sendJson(res, 400, { error: "title is required" });
        return;
      }
      if (!["fixture", "http-json", "agent-server", "model-direct", "cli-process"].includes(adapter)) {
        sendJson(res, 400, { error: "unsupported target adapter" });
        return;
      }
      if (targets.some((item) => item.id === id)) {
        sendJson(res, 409, { error: `target ${id} already exists` });
        return;
      }
      const config: Record<string, unknown> = {};
      if (raw.apiKey) config.apiKey = String(raw.apiKey);
      if (raw.baseUrl) config.baseUrl = String(raw.baseUrl);
      if (raw.agentId) config.agentId = String(raw.agentId);
      if (raw.deploymentId) config.deploymentId = String(raw.deploymentId);
      if (raw.model) config.model = String(raw.model);
      if (raw.provider) config.provider = String(raw.provider);
      if (raw.command) config.command = String(raw.command);
      if (Array.isArray(raw.args)) config.args = raw.args.map(String);
      if (raw.cwd) config.cwd = String(raw.cwd);
      if (raw.request && typeof raw.request === "object") config.request = raw.request;
      if (raw.response && typeof raw.response === "object") config.response = raw.response;
      if (raw.headers && typeof raw.headers === "object") config.headers = raw.headers;
      if (raw.timeoutMs !== undefined) config.timeoutMs = raw.timeoutMs;
      const record: TargetRecord = {
        id,
        title: title.trim(),
        path: `targets/${id}.yaml`,
        adapter,
        capabilities: adapter === "fixture" ? ["transcript", "toolCalls", "multiTurn", "mcpEndpoint", "approvals", "cost"] : ["transcript", "toolCalls", "multiTurn", "mcpEndpoint", "cost"],
        config,
        updatedAt: now(),
      };
      targets.push(record);
      sendJson(res, 201, {
        target: {
          id: record.id,
          title: record.title,
          path: record.path,
          adapter: record.adapter,
          capabilities: record.capabilities,
        },
      });
      return;
    }
    if (method === "PUT" && path.startsWith("/api/targets/")) {
      const id = decodeURIComponent(path.slice("/api/targets/".length));
      const record = targets.find((item) => item.id === id);
      if (!record) {
        sendJson(res, 404, { error: "Target not found" });
        return;
      }
      const raw = (body.target && typeof body.target === "object" ? body.target : body) as Record<string, unknown>;
      if (typeof raw.title !== "string" || !raw.title.trim()) {
        sendJson(res, 400, { error: "title is required" });
        return;
      }
      const adapter = String(raw.adapter ?? record.adapter);
      const nextConfig: Record<string, unknown> = {};
      const preservedKey = typeof record.config.apiKey === "string" ? record.config.apiKey : undefined;
      if (raw.apiKey) nextConfig.apiKey = String(raw.apiKey);
      else if (preservedKey) nextConfig.apiKey = preservedKey;
      for (const key of ["baseUrl", "agentId", "deploymentId", "model", "provider", "command", "cwd", "timeoutMs"]) {
        if (raw[key] !== undefined && raw[key] !== "") nextConfig[key] = raw[key];
      }
      if (Array.isArray(raw.args)) nextConfig.args = raw.args.map(String);
      if (raw.request && typeof raw.request === "object") nextConfig.request = raw.request;
      if (raw.response && typeof raw.response === "object") nextConfig.response = raw.response;
      if (raw.headers && typeof raw.headers === "object") nextConfig.headers = raw.headers;
      record.title = raw.title.trim();
      record.adapter = adapter;
      record.config = nextConfig;
      record.updatedAt = now();
      sendJson(res, 200, {
        target: {
          id: record.id,
          title: record.title,
          path: record.path,
          adapter: record.adapter,
          capabilities: record.capabilities,
        },
      });
      return;
    }
    if (method === "DELETE" && path.startsWith("/api/targets/")) {
      const id = decodeURIComponent(path.slice("/api/targets/".length));
      const index = targets.findIndex((item) => item.id === id);
      if (index < 0) {
        sendJson(res, 404, { error: "Target not found" });
        return;
      }
      if (id === "fixture-good" || id === "fixture-wrong") {
        sendJson(res, 409, { error: "Sample fixture targets cannot be deleted in the browser fixture" });
        return;
      }
      targets.splice(index, 1);
      sendJson(res, 200, { ok: true, deleted: true, id });
      return;
    }
    if (method === "POST" && path === "/api/targets/preview") {
      const suitePath = String(body.suitePath ?? "");
      const suite = suites.find((item) => item.path === suitePath) ?? suites[0];
      const targetId = String(body.targetId ?? "");
      const target = targets.find((item) => item.id === targetId) ?? targets[0];
      if (!suite || !target) {
        sendJson(res, 404, { error: "Suite or target not found" });
        return;
      }
      const capabilities =
        body.capabilities && typeof body.capabilities === "object"
          ? body.capabilities
          : { transcript: true, toolCalls: true, multiTurn: true, mcpEndpoint: true, approvals: true, cost: true };
      sendJson(res, 200, {
        ok: true,
        ready: true,
        target: { id: target.id, title: target.title, adapter: target.adapter, path: target.path },
        capabilities,
        blockers: [],
        warnings: [],
        toolAssertionBlockers: [],
      });
      return;
    }
    if (method === "GET" && path === "/api/results") {
      sendJson(res, 200, {
        results: results.map((entry) => ({
          bundle: entry.bundle,
          suiteTitle: entry.suiteTitle,
          targetTitle: entry.targetTitle,
          summary: entry.summary,
        })),
      });
      return;
    }
    if (method === "GET" && path.startsWith("/api/results/") && path.endsWith("/file")) {
      const bundle = decodeURIComponent(path.slice("/api/results/".length, -"/file".length));
      const entry = results.find((item) => item.bundle === bundle);
      const requested = url.searchParams.get("path") ?? "";
      const file = entry?.files.find((item) => item.path === requested) ?? entry?.files[0];
      if (!entry || !file) sendJson(res, 404, { error: "File not found" });
      else sendDownload(res, file.path.replace(/[\\/]/g, "_"), file.content);
      return;
    }
    if (method === "GET" && path.startsWith("/api/results/")) {
      const bundle = decodeURIComponent(path.slice("/api/results/".length));
      const entry = results.find((item) => item.bundle === bundle);
      if (!entry) {
        sendJson(res, 404, { error: "Result bundle not found" });
        return;
      }
      sendJson(res, 200, {
        summary: entry.summary,
        trials: entry.trials,
        files: entry.files.map((file) => ({ path: file.path, size: file.size })),
      });
      return;
    }
    if (method === "POST" && path === "/api/runs") {
      const suitePath = String(body.suite ?? "suites/support.yaml");
      const targetPath = String(body.target ?? "targets/fixture.yaml");
      const suite = suites.find((item) => item.path === suitePath || item.id === suitePath) ?? suites[0]!;
      const target = targets.find((item) => item.path === targetPath || item.id === targetPath) ?? targets[0]!;
      const id = `direct-run-${++runCounter}`;
      const bundle = `bundle-${id}`;
      const wrong = target.id === "fixture-wrong";
      const replies = wrong ? WRONG_REPLIES : GOOD_REPLIES;
      const trials = TASKS.map((task, index) => {
        const actual = replies[task.id]!;
        const passed = actual === task.expected || actual.includes("30 days") || (task.id === "support-hours" && actual.includes("Monday"));
        return {
          trialId: `${id}-trial-${index + 1}`,
          taskId: task.id,
          taskTitle: task.title,
          passed,
          status: passed ? "passed" : "failed",
          input: task.input,
          expected: task.expected,
          actual,
          grades: [
            {
              type: task.id === "greeting" ? "equals" : "contains",
              passed,
              message: passed ? "Matched expected output" : `Expected ${task.expected}`,
              reason: passed ? "matched" : "mismatch",
            },
          ],
        };
      });
      const passedCount = trials.filter((trial) => trial.passed).length;
      const summary = {
        runId: id,
        suiteId: suite.id,
        targetId: target.id,
        status: "completed",
        totalTasks: TASKS.length,
        passedTasks: passedCount,
        totalTrials: TASKS.length,
        passAt1: passedCount / TASKS.length,
        passAtK: passedCount / TASKS.length,
        costUsd: 0.003,
        tasks: TASKS.map((task, index) => ({
          taskId: task.id,
          title: task.title,
          attempts: 1,
          passed: trials[index]!.passed,
          passAtK: trials[index]!.passed ? 1 : 0,
        })),
        startedAt: timestamp,
        completedAt: now(),
      };
      const manifest = {
        schemaVersion: "1.0",
        runId: id,
        suiteId: suite.id,
        suiteHash: suite.hash,
        targetId: target.id,
        targetAdapter: target.adapter,
        createdAt: timestamp,
      };
      const summaryText = JSON.stringify(summary, null, 2);
      const trialsText = JSON.stringify(trials, null, 2);
      const checksums = `${sha(summary)}  summary.json\n${sha(trials)}  trials.json\n`;
      const files = [
        { path: "summary.json", size: summaryText.length, content: summaryText },
        { path: "trials.json", size: trialsText.length, content: trialsText },
        { path: "manifest.json", size: JSON.stringify(manifest).length, content: JSON.stringify(manifest, null, 2) },
        { path: "checksums.sha256", size: checksums.length, content: checksums },
      ];
      results.unshift({ bundle, suiteTitle: suite.title, targetTitle: target.title, summary, trials, files });
      suiteRuns.push({ suiteId: suite.id, suiteHash: suite.hash, startedAt: timestamp });
      runs.set(id, { id, targetId: target.id, suiteId: suite.id, bundle, polls: 0 });
      sendJson(res, 200, { id });
      return;
    }
    if (method === "GET" && path.startsWith("/api/runs/") && path.endsWith("/status")) {
      const id = decodeURIComponent(path.slice("/api/runs/".length, -"/status".length));
      const run = runs.get(id);
      if (!run) {
        sendJson(res, 404, { error: "Run not found" });
        return;
      }
      run.polls += 1;
      const entry = results.find((item) => item.bundle === run.bundle);
      if (run.polls <= runRunningPolls) {
        sendJson(res, 200, { id, status: "running", summary: null, bundle: null, log: ["started"] });
      } else {
        sendJson(res, 200, { id, status: "completed", summary: entry?.summary ?? null, bundle: run.bundle, log: ["started", "completed"] });
      }
      return;
    }
    if (method === "POST" && path.startsWith("/api/runs/") && path.endsWith("/stop")) {
      const id = decodeURIComponent(path.slice("/api/runs/".length, -"/stop".length));
      sendJson(res, 200, { id, status: "cancelled" });
      return;
    }
    if (method === "GET" && path === "/api/baselines") {
      const suiteId = url.searchParams.get("suite") ?? "support";
      sendJson(res, 200, baselineResponse(suiteId));
      return;
    }
    if (method === "POST" && path === "/api/baselines") {
      const suiteId = String(body.suiteId ?? "support");
      const runId = String(body.runId ?? "run-unknown");
      const label = body.label ? String(body.label) : null;
      const activated = activateBaseline(suiteId, runId, label, "promoted", "direct-browser", "promoted");
      sendJson(res, 200, { baseline: activated.baseline });
      return;
    }
    if (method === "GET" && path === "/api/baselines/history") {
      const scopeKey = url.searchParams.get("scopeKey") ?? "suite:support";
      const suiteId = scopeKey.startsWith("suite:") ? scopeKey.slice("suite:".length) : scopeKey;
      const response = baselineResponse(suiteId);
      sendJson(res, 200, { scopeKey, ...response, events: baselineEvents.filter((entry) => scopeMatches(entry, suiteId)) });
      return;
    }
    if (method === "GET" && path === "/api/baselines/resolve") {
      const runId = url.searchParams.get("runId") ?? "";
      const suiteId = findRunSuite(runId);
      const active = baselines.find((entry) => scopeMatches(entry, suiteId) && entry.isActive) ?? null;
      sendJson(res, 200, {
        resolution: active
          ? { status: "resolved", runId, suiteId, scopeKey: `suite:${suiteId}`, baseline: active, blockers: [] }
          : { status: "missing", runId, suiteId, scopeKey: `suite:${suiteId}`, reason: "No active baseline exists for this suite", blockers: ["missing_baseline"] },
      });
      return;
    }
    if (method === "POST" && path === "/api/baselines/approve") {
      const runId = String(body.runId ?? "");
      const suiteId = String(body.suiteId ?? findRunSuite(runId));
      const reason = String(body.reason ?? "").trim();
      if (!runId || !reason) {
        sendJson(res, 400, { error: "runId and reason are required" });
        return;
      }
      const active = baselines.find((entry) => scopeMatches(entry, suiteId) && entry.isActive) ?? null;
      if (Object.prototype.hasOwnProperty.call(body, "expectedActiveId") && String(body.expectedActiveId ?? "") !== String(active?.id ?? "")) {
        sendJson(res, 409, { error: { code: "BASELINE_CONFLICT", message: "Active baseline changed concurrently" } });
        return;
      }
      const label = body.label ? String(body.label) : null;
      const activated = activateBaseline(suiteId, runId, label, reason, String(body.actor ?? "direct-browser"), "approved");
      sendJson(res, 200, { ...activated, event: baselineEvents[baselineEvents.length - 1] });
      return;
    }
    if (method === "POST" && path === "/api/baselines/rollback") {
      const scopeKey = String(body.scopeKey ?? "");
      const suiteId = scopeKey.startsWith("suite:") ? scopeKey.slice("suite:".length) : String(body.suiteId ?? "support");
      const reason = String(body.reason ?? "").trim();
      if (!reason) {
        sendJson(res, 400, { error: "reason is required" });
        return;
      }
      const active = baselines.find((entry) => scopeMatches(entry, suiteId) && entry.isActive) ?? null;
      if (!active) {
        sendJson(res, 404, { error: "no active baseline exists for this scope" });
        return;
      }
      if (Object.prototype.hasOwnProperty.call(body, "expectedActiveId") && String(body.expectedActiveId ?? "") !== String(active.id)) {
        sendJson(res, 409, { error: { code: "BASELINE_CONFLICT", message: "Active baseline changed concurrently" } });
        return;
      }
      const target = baselines.find((entry) => entry.id === String(body.toBaselineId ?? "") || entry.runId === String(body.toRunId ?? ""));
      if (!target || !scopeMatches(target, suiteId)) {
        sendJson(res, 404, { error: { code: "BASELINE_NOT_FOUND", message: "rollback target baseline not found in this scope" } });
        return;
      }
      const activated = activateBaseline(suiteId, String(target.runId), target.label ? String(target.label) : null, reason, String(body.actor ?? "direct-browser"), "rolled_back");
      sendJson(res, 200, { ...activated, previous: active, target, event: baselineEvents[baselineEvents.length - 1] });
      return;
    }
    if (method === "POST" && path === "/api/compare") {
      const bundles = Array.isArray(body.bundles) ? body.bundles.map(String) : [];
      const baseline = results.find((entry) => entry.bundle === bundles[0]);
      const candidate = results.find((entry) => entry.bundle === bundles[1]);
      const trialFor = (entry: ResultRecord | undefined, taskId: string) =>
        entry?.trials.find((trial) => String(trial.taskId ?? "") === taskId);
      const counts = { regressed: 0, improved: 0, unchangedPass: 0, unchangedFail: 0 };
      const transitions = TASKS.map((task) => {
        const baselineTrial = trialFor(baseline, task.id);
        const candidateTrial = trialFor(candidate, task.id);
        const baselinePassed = baselineTrial?.passed === true;
        const candidatePassed = candidateTrial?.passed === true;
        let classification: string;
        if (baselinePassed && !candidatePassed) {
          classification = "regressed";
          counts.regressed += 1;
        } else if (!baselinePassed && candidatePassed) {
          classification = "improved";
          counts.improved += 1;
        } else if (baselinePassed && candidatePassed) {
          classification = "unchanged_pass";
          counts.unchangedPass += 1;
        } else {
          classification = "unchanged_fail";
          counts.unchangedFail += 1;
        }
        return {
          taskId: task.id,
          title: task.title,
          classification,
          baselinePassed: baselinePassed ? 1 : 0,
          baselineAttempts: 1,
          candidatePassed: candidatePassed ? 1 : 0,
          candidateAttempts: 1,
          deltaPp: (candidatePassed ? 100 : 0) - (baselinePassed ? 100 : 0),
          baselineActual: String(baselineTrial?.actual ?? ""),
          candidateActual: String(candidateTrial?.actual ?? ""),
        };
      });
      sendJson(res, 200, {
        data: {
          report: {
            controlled: { controlled: true, blockers: [] },
            comparabilityWarnings: [],
            counts,
            transitions: baseline && candidate ? transitions : transitions.filter((entry) => entry.classification === "regressed"),
          },
          bundles,
        },
      });
      return;
    }

    // ---------------------------------------------------------- profiles
    if (method === "GET" && path === "/api/agent-profiles/summaries") {
      const includeArchived = url.searchParams.get("includeArchived") === "1";
      const summaries = [...profiles.values()]
        .filter((profile) => includeArchived || profile.lifecycleStatus !== "archived")
        .map(profileSummary);
      sendJson(res, 200, { summaries });
      return;
    }
    if (method === "POST" && path === "/api/agent-profiles/validate") {
      const draft = body.draft && typeof body.draft === "object" ? (body.draft as Record<string, unknown>) : {};
      if (!draft.id && !draft.title && !draft.name) {
        sendJson(res, 400, { error: { code: "PROFILE_INVALID", message: "Profile requires an id or title" } });
      } else {
        sendJson(res, 200, { ok: true, draft: normalizeProfileBundle(draft) });
      }
      return;
    }
    if (method === "POST" && path === "/api/agent-profiles/create") {
      const bundle = normalizeProfileBundle(body.draft ?? body);
      if (profiles.has(String(bundle.id))) {
        sendJson(res, 409, { error: { code: "PROFILE_EXISTS", message: "Profile already exists" } });
        return;
      }
      const publish = body.publish !== false;
      const profile: ProfileRecord = {
        id: String(bundle.id),
        title: String(bundle.title),
        description: String(bundle.description ?? ""),
        version: String(bundle.version ?? "1.0.0"),
        source: String(bundle.source ?? "local"),
        agent: bundle.agent as Record<string, unknown>,
        lifecycleStatus: publish ? "published" : "draft",
        suites: [],
        revisions: publish ? [{ revision: 1, contentHash: sha(bundle), createdAt: now(), bundle }] : [],
        draft: publish ? null : bundle,
        updatedAt: now(),
      };
      profiles.set(profile.id, profile);
      sendJson(res, 201, {
        profile: { id: profile.id, revision: publish ? 1 : 0, title: profile.title },
        revision: publish ? 1 : 0,
        createdRevision: publish,
      });
      return;
    }
    if (path.startsWith("/api/agent-profiles/")) {
      const rest = path.slice("/api/agent-profiles/".length).split("/");
      const id = decodeURIComponent(rest[0] ?? "");
      const action = rest[1] ?? "";
      const profile = profiles.get(id);
      if (!profile) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Profile not found" } });
        return;
      }
      if (method === "GET" && action === "detail") {
        sendJson(res, 200, profileDetail(profile));
        return;
      }
      if (method === "PUT" && action === "draft") {
        const bundle = normalizeProfileBundle(body.draft ?? body, id);
        bundle.id = id;
        profile.draft = bundle;
        if (profile.lifecycleStatus === "archived") profile.lifecycleStatus = "published";
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileDetail(profile).profile, draft: bundle });
        return;
      }
      if (method === "DELETE" && action === "draft") {
        profile.draft = null;
        profile.updatedAt = now();
        sendJson(res, 200, { ok: true, profile: profileDetail(profile).profile });
        return;
      }
      if (method === "POST" && action === "publish") {
        const bundle = profile.draft ?? profile.revisions[profile.revisions.length - 1]?.bundle ?? normalizeProfileBundle({ id, title: profile.title }, id);
        const nextRevision = (profile.revisions[profile.revisions.length - 1]?.revision ?? 0) + 1;
        const stored = { ...bundle, id };
        profile.revisions.push({ revision: nextRevision, contentHash: sha(stored), createdAt: now(), bundle: stored });
        profile.title = String(stored.title ?? profile.title);
        profile.description = String(stored.description ?? "");
        profile.agent = stored.agent as Record<string, unknown>;
        profile.draft = null;
        profile.lifecycleStatus = "published";
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileDetail(profile).profile, revision: nextRevision, publishedRevision: nextRevision });
        return;
      }
      if (method === "POST" && action === "restore") {
        const revisionNumber = Number(body.revision ?? 0);
        const source = profile.revisions.find((entry) => entry.revision === revisionNumber);
        if (!source) {
          sendJson(res, 404, { error: { code: "REVISION_NOT_FOUND", message: "Revision not found" } });
          return;
        }
        const nextRevision = (profile.revisions[profile.revisions.length - 1]?.revision ?? 0) + 1;
        const stored = { ...source.bundle, id };
        profile.revisions.push({ revision: nextRevision, contentHash: sha(stored), createdAt: now(), bundle: stored });
        profile.title = String(stored.title ?? profile.title);
        profile.description = String(stored.description ?? "");
        profile.agent = stored.agent as Record<string, unknown>;
        profile.draft = null;
        profile.lifecycleStatus = "published";
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileDetail(profile).profile, revision: nextRevision, restoredFrom: revisionNumber });
        return;
      }
      if (method === "POST" && action === "duplicate") {
        const newId = String(body.newId ?? `${id}-copy`);
        if (profiles.has(newId)) {
          sendJson(res, 409, { error: { code: "PROFILE_EXISTS", message: "Profile already exists" } });
          return;
        }
        const latest = profile.revisions[profile.revisions.length - 1];
        const bundle = normalizeProfileBundle(
          { ...(latest?.bundle ?? {}), id: newId, title: String(body.title ?? body.name ?? `${profile.title} copy`) },
          newId,
        );
        const copy: ProfileRecord = {
          id: newId,
          title: String(bundle.title),
          description: String(bundle.description ?? ""),
          version: String(bundle.version ?? "1.0.0"),
          source: String(bundle.source ?? "local"),
          agent: bundle.agent as Record<string, unknown>,
          lifecycleStatus: "published",
          suites: [...profile.suites],
          revisions: [{ revision: 1, contentHash: sha(bundle), createdAt: now(), bundle }],
          draft: null,
          updatedAt: now(),
        };
        profiles.set(newId, copy);
        sendJson(res, 201, { profile: { id: newId, revision: 1 }, revision: 1 });
        return;
      }
      if (method === "POST" && (action === "archive" || action === "unarchive")) {
        profile.lifecycleStatus = action === "archive" ? "archived" : "published";
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileSummary(profile).profile });
        return;
      }
      if (method === "POST" && action === "suites") {
        const suiteId = String(body.suiteId ?? "");
        if (suiteId && !profile.suites.includes(suiteId)) profile.suites.push(suiteId);
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileDetail(profile).profile, suites: profile.suites });
        return;
      }
      if (method === "DELETE" && action === "suites") {
        const suiteId = decodeURIComponent(rest[2] ?? "");
        profile.suites = profile.suites.filter((item) => item !== suiteId);
        profile.updatedAt = now();
        sendJson(res, 200, { profile: profileDetail(profile).profile, suites: profile.suites });
        return;
      }
      if (method === "POST" && action === "preflight-revision") {
        const connectionId = String(body.connectionId ?? "");
        sendJson(res, 200, {
          preflight: {
            ok: Boolean(connectionId),
            blockers: connectionId ? [] : ["connectionId is required"],
            warnings: [],
            checks: [{ name: "connection", ok: Boolean(connectionId), message: connectionId ? `Connection ${connectionId} reachable` : "Missing connection" }],
            checkedAt: now(),
          },
        });
        return;
      }
      if (method === "GET" && action === "export") {
        const detail = profileDetail(profile);
        sendDownload(res, `${id}.bundle.json`, JSON.stringify(detail, null, 2));
        return;
      }
    }

    // ------------------------------------------------------------- plans
    if (method === "GET" && path === "/api/regression-plans/presets") {
      sendJson(res, 200, {
        presets: [
          {
            id: "quick-smoke",
            name: "Quick smoke",
            description: "Small regression check over one suite with a tight trial budget.",
            kind: "agent-change",
            comparisonMode: "agent-change",
            thresholds: { maxRegressed: 0, requiredPassRate: 1 },
            trialBudget: { maxTrials: 25, maxCostUsd: 5 },
            baselineMode: "active",
          },
          {
            id: "platform-release",
            name: "Platform release",
            description: "Holds the published profile revision fixed.",
            kind: "platform-release",
            comparisonMode: "platform-release",
            thresholds: { maxRegressed: 0, requiredPassRate: 1 },
            trialBudget: { maxTrials: 50, maxCostUsd: 10 },
            baselineMode: "active",
          },
        ],
      });
      return;
    }
    if (method === "POST" && (path === "/api/regression-plans/preview" || path === "/api/regression-plans/validate")) {
      const savedId = typeof body.id === "string" ? body.id : null;
      const plan = savedId ? plans.get(savedId)?.plan : (body.plan as Record<string, unknown> | undefined) ?? body;
      if (!plan) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Plan not found" } });
        return;
      }
      sendJson(res, 200, planPreview(plan));
      return;
    }
    if (method === "GET" && path === "/api/regression-plans") {
      const includeArchived = url.searchParams.get("includeArchived") === "1";
      const list = [...plans.values()]
        .filter((plan) => includeArchived || plan.status !== "archived")
        .map((plan) => ({
          id: plan.id,
          revision: plan.revision,
          status: plan.status,
          plan: plan.plan,
          freshness: plan.freshness,
          ...(plan.sourcePreset ? { sourcePreset: plan.sourcePreset } : {}),
          updatedAt: plan.updatedAt,
        }));
      sendJson(res, 200, { plans: list });
      return;
    }
    if (method === "POST" && path === "/api/regression-plans") {
      let record: PlanRecord;
      if (typeof body.preset === "string") {
        record = planRecord(body, { id: typeof body.id === "string" ? body.id : undefined, preset: body.preset });
      } else if (body.plan && typeof body.plan === "object") {
        const planInput = body.plan as Record<string, unknown>;
        record = planRecord({ plan: planInput }, { id: typeof planInput.id === "string" ? planInput.id : typeof body.id === "string" ? body.id : undefined });
      } else {
        record = planRecord(body);
      }
      sendJson(res, 201, { record: { ...record, freshness: record.freshness }, plan: record.plan, createdRevision: true });
      return;
    }
    if (method === "POST" && path === "/api/regression-plans/import") {
      const exported = body.export && typeof body.export === "object" ? (body.export as Record<string, unknown>) : body;
      const planInput = (exported.plan && typeof exported.plan === "object" ? exported.plan : exported) as Record<string, unknown>;
      const record = planRecord({ plan: planInput }, { id: typeof planInput.id === "string" ? planInput.id : undefined });
      sendJson(res, 201, { record, plan: record.plan, createdRevision: true });
      return;
    }
    if (path.startsWith("/api/regression-plans/")) {
      const tail = path.slice("/api/regression-plans/".length).split("/");
      const id = decodeURIComponent(tail[0] ?? "");
      const action = tail[1] ?? "";
      const record = plans.get(id);
      if (!record) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Regression plan not found" } });
        return;
      }
      if (method === "GET" && !action) {
        sendJson(res, 200, { record: { ...record }, plan: record.plan });
        return;
      }
      if (method === "GET" && action === "export") {
        sendJson(res, 200, { schemaVersion: "1.0", exportedAt: now(), plan: record.plan, sourcePreset: record.sourcePreset ?? null });
        return;
      }
      if (method === "POST" && action === "duplicate") {
        const newId = String(body.newId ?? `${id}-copy`);
        if (plans.has(newId)) {
          sendJson(res, 409, { error: { code: "PLAN_EXISTS", message: "Plan already exists" } });
          return;
        }
        const copyPlan = { ...record.plan, id: newId, name: String(body.name ?? `${String(record.plan.name ?? id)} copy`) };
        const copy = planRecord({ plan: copyPlan }, { id: newId, preset: record.sourcePreset });
        sendJson(res, 201, { record: copy, plan: copy.plan });
        return;
      }
      if (method === "POST" && action === "archive") {
        record.status = "archived";
        record.updatedAt = now();
        plans.set(id, record);
        sendJson(res, 200, { record, ok: true });
        return;
      }
    }

    // -------------------------------------------------------- executions
    if (method === "POST" && path === "/api/plan-executions") {
      const planId = String(body.planId ?? "");
      const execution = createExecution(planId, typeof body.parentExecutionId === "string" ? body.parentExecutionId : null);
      sendJson(res, 202, { execution: executionView(execution), executionId: execution.id, id: execution.id, status: execution.status });
      return;
    }
    if (method === "GET" && path === "/api/plan-executions") {
      const planFilter = url.searchParams.get("plan");
      const statusFilter = url.searchParams.get("status");
      const list = executions
        .filter((execution) => !planFilter || execution.planId === planFilter)
        .filter((execution) => !statusFilter || execution.status === statusFilter)
        .map(executionView);
      sendJson(res, 200, { executions: list });
      return;
    }
    if (path.startsWith("/api/plan-executions/")) {
      const tail = path.slice("/api/plan-executions/".length).split("/");
      const id = decodeURIComponent(tail[0] ?? "");
      const action = tail[1] ?? "";
      const execution = executions.find((item) => item.id === id);
      if (!execution) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Execution not found" } });
        return;
      }
      if (method === "GET" && !action) {
        sendJson(res, 200, { execution: executionView(execution) });
        return;
      }
      if (method === "POST" && action === "cancel") {
        execution.status = "cancelled";
        sendJson(res, 200, { execution: executionView(execution) });
        return;
      }
      if (method === "POST" && action === "resume") {
        execution.status = "completed";
        sendJson(res, 200, { execution: executionView(execution), resumed: true });
        return;
      }
      if (method === "POST" && action === "rerun") {
        const next = createExecution(execution.planId, execution.id);
        sendJson(res, 202, { execution: executionView(next), executionId: next.id, id: next.id, parentExecutionId: execution.id });
        return;
      }
    }
    if (method === "GET" && path.startsWith("/api/gate-verdicts/")) {
      const id = decodeURIComponent(path.slice("/api/gate-verdicts/".length));
      const execution = executions.find((item) => item.gateVerdict.verdictId === id || item.id === id);
      if (!execution) sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Gate verdict not found" } });
      else sendJson(res, 200, { verdict: execution.gateVerdict });
      return;
    }

    // ---------------------------------------------------------- datasets
    if (method === "GET" && path === "/api/datasets") {
      sendJson(res, 200, {
        datasets: datasets.map((dataset) => ({
          id: dataset.id,
          name: dataset.name,
          version: dataset.version,
          format: dataset.format,
          sha256: dataset.sha256,
          digest: dataset.digest,
          rowCount: dataset.rowCount,
          columns: dataset.columns,
          sample: dataset.sample,
          sizeBytes: dataset.sizeBytes,
          pinned: dataset.pinned,
          createdAt: dataset.createdAt,
        })),
      });
      return;
    }
    if (method === "GET" && path === "/api/datasets/revisions") {
      const grouped = new Map<string, Array<Record<string, unknown>>>();
      for (const dataset of datasets) {
        const list = grouped.get(dataset.name) ?? [];
        list.push({ id: dataset.id, version: dataset.version, createdAt: dataset.createdAt, digest: dataset.digest, rowCount: dataset.rowCount });
        grouped.set(dataset.name, list);
      }
      sendJson(res, 200, {
        datasets: [...grouped.entries()].map(([name, versions]) => ({ name, versions })),
      });
      return;
    }
    if (method === "POST" && path === "/api/datasets/preview") {
      const format = String(body.format ?? "jsonl");
      const content = String(body.content ?? "");
      const parsed = parseDataset(format, content);
      sendJson(res, 200, {
        preview: {
          valid: parsed.errors.length === 0,
          format,
          rowCount: parsed.rows.length,
          columns: rowColumns(parsed.rows),
          sample: parsed.rows.slice(0, 5),
          diagnostics: parsed.errors.map((message, index) => ({ row: index + 1, code: "invalid_content", message })),
        },
      });
      return;
    }
    if (method === "POST" && path === "/api/datasets") {
      const format = String(body.format ?? "jsonl");
      const name = String(body.name ?? `dataset-${datasets.length + 1}`);
      const version = String(body.version ?? "1");
      const content = String(body.content ?? "");
      const parsed = parseDataset(format, content);
      if (parsed.errors.length > 0) {
        sendJson(res, 400, { error: { code: "DATASET_INVALID", message: parsed.errors.join("; ") } });
        return;
      }
      const dataset: DatasetRecord = {
        id: `ds-${++datasetCounter}`,
        name,
        version,
        format,
        content,
        sha256: sha(content),
        digest: sha(content).slice(0, 16),
        rowCount: parsed.rows.length,
        columns: rowColumns(parsed.rows),
        sample: parsed.rows.slice(0, 5),
        sizeBytes: Buffer.byteLength(content),
        pinned: false,
        createdAt: now(),
      };
      datasets.unshift(dataset);
      sendJson(res, 201, {
        dataset: {
          ...dataset,
          sample: dataset.sample,
          pinned: dataset.pinned,
        },
      });
      return;
    }
    if (method === "GET" && path.startsWith("/api/datasets/") && path.endsWith("/download")) {
      const id = decodeURIComponent(path.slice("/api/datasets/".length, -"/download".length));
      const dataset = datasets.find((item) => item.id === id);
      if (!dataset) sendJson(res, 404, { error: "Dataset not found" });
      else sendDownload(res, `${dataset.name}-${dataset.version}.${dataset.format}`, dataset.content, "text/plain");
      return;
    }

    // ------------------------------------------------------------ triage
    if (method === "GET" && path === "/api/regression-triage") {
      const status = url.searchParams.get("status");
      const items = regressions.filter((item) => !status || item.status === status).map(triageView);
      sendJson(res, 200, { items, counts: { open: regressions.filter((item) => item.status === "open").length } });
      return;
    }
    if (method === "GET" && path === "/api/regressions") {
      sendJson(res, 200, { regressions: regressions.map((item) => triageView(item).regression) });
      return;
    }
    if (path.startsWith("/api/regression-triage/")) {
      const id = decodeURIComponent(path.slice("/api/regression-triage/".length));
      const regression = regressions.find((item) => item.id === id);
      if (!regression) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Regression not found" } });
        return;
      }
      if (method === "GET") {
        sendJson(res, 200, triageView(regression));
        return;
      }
      if (method === "POST") {
        const action = String(body.action ?? "");
        const note = typeof body.note === "string" ? body.note : "";
        const owner = typeof body.owner === "string" ? body.owner : "";
        const stamp = now();
        const from = regression.status;
        if (action === "note") {
          regression.notes.push({ note, ...(owner ? { owner } : {}), createdAt: stamp });
          if (note) regression.history.push({ id: `h-${regression.history.length + 1}`, action: "note", from, to: from, note, actorId: "direct-fixture", at: stamp });
        } else if (action === "confirm") {
          regression.status = "confirmed";
          regression.history.push({ id: `h-${regression.history.length + 1}`, action: "confirm", from, to: regression.status, ...(note ? { note } : {}), actorId: "direct-fixture", at: stamp });
        } else if (action === "resolve") {
          if (!note.trim()) {
            sendJson(res, 400, { error: { code: "NOTE_REQUIRED", message: "A note is required to resolve" } });
            return;
          }
          regression.status = "resolved";
          regression.history.push({ id: `h-${regression.history.length + 1}`, action: "resolve", from, to: regression.status, note, actorId: "direct-fixture", at: stamp });
        } else if (action === "waive") {
          if (!note.trim()) {
            sendJson(res, 400, { error: { code: "NOTE_REQUIRED", message: "A note is required to waive" } });
            return;
          }
          regression.status = "waived";
          regression.history.push({ id: `h-${regression.history.length + 1}`, action: "waive", from, to: regression.status, note, actorId: "direct-fixture", at: stamp });
        } else if (action === "reopen") {
          regression.status = "open";
          regression.history.push({ id: `h-${regression.history.length + 1}`, action: "reopen", from, to: regression.status, ...(note ? { note } : {}), actorId: "direct-fixture", at: stamp });
        } else {
          sendJson(res, 400, { error: { code: "INVALID_ACTION", message: `Unsupported action ${action}` } });
          return;
        }
        regression.updatedAt = stamp;
        sendJson(res, 200, triageView(regression));
        return;
      }
    }

    // ---------------------------------------------------------- captures
    if (method === "GET" && path === "/api/captures/review") {
      const runId = url.searchParams.get("runId") ?? "";
      const taskId = url.searchParams.get("taskId") ?? "";
      const trial = Number(url.searchParams.get("trial") ?? 1) || 1;
      const task = TASKS.find((item) => item.id === taskId) ?? TASKS[0]!;
      sendJson(res, 200, {
        trialId: `${runId || "run"}:${taskId || task.id}:${trial}`,
        execution: {
          input: task.input,
          expected: task.expected,
          actual: WRONG_REPLIES[task.id] ?? task.expected,
          error: null,
        },
        redactions: [{ path: "actual", rule: "support-policy" }],
        provenance: {
          runId,
          taskId,
          trial,
          suitePath: "suites/support.yaml",
          taskTitle: task.title,
        },
      });
      return;
    }
    if (method === "POST" && path === "/api/captures/trial") {
      const runId = String(body.runId ?? "");
      const taskId = String(body.taskId ?? "");
      const newTaskId = String(body.newTaskId ?? `captured-${taskId}`);
      sendJson(res, 201, {
        capture: {
          id: `capture-${Date.now()}`,
          runId,
          taskId,
          trial: Number(body.trial ?? 1),
          suitePath: String(body.suitePath ?? ""),
          newTaskId,
          title: String(body.title ?? newTaskId),
        },
        task: { id: newTaskId, appendedTo: String(body.suitePath ?? "") },
        written: true,
      });
      return;
    }
    if (method === "GET" && path === "/api/captures/decisions") {
      sendJson(res, 200, { decisions: [] });
      return;
    }
    if (method === "POST" && path === "/api/captures/decisions") {
      sendJson(res, 201, { decision: body, saved: true });
      return;
    }

    // ------------------------------------------------------- connections
    if (method === "GET" && path === "/api/connections") {
      sendJson(res, 200, { connections: connections.map((connection) => ({ ...connection })) });
      return;
    }
    if (method === "POST" && path === "/api/connections") {
      const baseUrl = String(body.baseUrl ?? "");
      const label = body.label ? String(body.label) : `Agent server ${connections.length + 1}`;
      const connection: ConnectionRecord = {
        id: `agent-${++connectionCounter}`,
        label,
        baseUrl,
        createdAt: now(),
      };
      connections.push(connection);
      sendJson(res, 201, {
        connection,
        agents: [{ id: "agent-alpha", name: "Support agent" }, { id: "agent-beta", name: "Billing agent" }],
      });
      return;
    }
    if (method === "GET" && path === "/api/connections/health") {
      const id = url.searchParams.get("id");
      const list = connections.filter((connection) => !id || connection.id === id).map((connection) => ({ id: connection.id, status: "ok", latencyMs: 12 }));
      sendJson(res, 200, { connections: list });
      return;
    }
    if (method === "GET" && path.startsWith("/api/connections/") && path.endsWith("/agents")) {
      const id = decodeURIComponent(path.slice("/api/connections/".length, -"/agents".length));
      sendJson(res, 200, { agents: [{ id: "agent-alpha", name: "Support agent" }, { id: "agent-beta", name: "Billing agent" }], connectionId: id });
      return;
    }
    if (method === "DELETE" && path.startsWith("/api/connections/")) {
      const id = decodeURIComponent(path.slice("/api/connections/".length));
      const index = connections.findIndex((connection) => connection.id === id);
      if (index === -1) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Connection not found" } });
        return;
      }
      connections.splice(index, 1);
      sendJson(res, 200, { ok: true });
      return;
    }
    if (method === "POST" && path === "/api/connections/oauth/start") {
      const sessionId = `oauth-${Date.now()}`;
      oauthSessions.set(sessionId, { polls: 0 });
      sendJson(res, 200, { sessionId, status: "pending", authUrl: `https://agent-server.example.test/oauth/authorize?state=${sessionId}` });
      return;
    }
    if (method === "GET" && path === "/api/connections/oauth/status") {
      const sessionId = url.searchParams.get("session") ?? "";
      const session = oauthSessions.get(sessionId);
      if (!session) {
        sendJson(res, 404, { error: { code: "NOT_FOUND", message: "OAuth session not found" } });
        return;
      }
      session.polls += 1;
      if (session.polls < 2) {
        sendJson(res, 200, { sessionId, status: "pending" });
        return;
      }
      const existing = connections.find((connection) => connection.label === "Agent server OAuth");
      const connection = existing ?? { id: `agent-${++connectionCounter}`, label: "Agent server OAuth", baseUrl: "https://agent-server.example.test", createdAt: now() };
      if (!existing) connections.push(connection);
      sendJson(res, 200, {
        sessionId,
        status: "ready",
        connection,
        agents: [{ id: "oauth-agent", name: "OAuth discovered agent" }],
      });
      return;
    }

    // ------------------------------------------------ tools / web search / mcp
    if (method === "GET" && path === "/api/settings/tools") {
      sendJson(res, 200, { secretsConfigured: true, tools: settingsTools.map(publicToolFixture) });
      return;
    }
    if (method === "POST" && path === "/api/settings/tools") {
      const name = String(body.name ?? "").trim();
      if (!name) {
        sendJson(res, 400, { error: "name is required" });
        return;
      }
      if (settingsTools.some((item) => item.name.toLowerCase() === name.toLowerCase())) {
        sendJson(res, 409, { error: `tool config already exists: ${name}` });
        return;
      }
      const record = {
        id: `tool-${++settingsToolCounter}`,
        name,
        kind: String(body.kind ?? "custom"),
        description: String(body.description ?? ""),
        url: String(body.url ?? ""),
        inputSchema: body.inputSchema && typeof body.inputSchema === "object" ? body.inputSchema : { type: "object", properties: {} },
        config: body.config && typeof body.config === "object" ? body.config : {},
        requiredGrants: Array.isArray(body.requiredGrants) ? body.requiredGrants.map(String) : [],
        requiresApproval: body.requiresApproval === true,
        ...(body.timeoutMs !== undefined ? { timeoutMs: Number(body.timeoutMs) } : {}),
        credentials: body.credentials && typeof body.credentials === "object" ? { ...body.credentials } : {},
        createdAt: now(),
        updatedAt: now(),
      };
      settingsTools.push(record);
      sendJson(res, 201, { tool: publicToolFixture(record) });
      return;
    }
    if (method === "PUT" && path.startsWith("/api/settings/tools/")) {
      const id = decodeURIComponent(path.slice("/api/settings/tools/".length));
      const record = settingsTools.find((item) => item.id === id);
      if (!record) {
        sendJson(res, 404, { error: "Tool config not found" });
        return;
      }
      for (const key of ["name", "kind", "description", "url"]) {
        if (body[key] !== undefined) record[key] = String(body[key]);
      }
      if (body.inputSchema && typeof body.inputSchema === "object") record.inputSchema = body.inputSchema;
      if (body.config && typeof body.config === "object") record.config = body.config;
      if (Array.isArray(body.requiredGrants)) record.requiredGrants = body.requiredGrants.map(String);
      if (body.requiresApproval !== undefined) record.requiresApproval = body.requiresApproval === true;
      if (body.timeoutMs !== undefined) record.timeoutMs = Number(body.timeoutMs);
      if (Array.isArray(body.removedCredentials)) {
        for (const key of body.removedCredentials) delete record.credentials?.[String(key)];
      }
      if (body.credentials && typeof body.credentials === "object") {
        record.credentials = { ...(record.credentials ?? {}), ...body.credentials };
      }
      record.updatedAt = now();
      sendJson(res, 200, { tool: publicToolFixture(record) });
      return;
    }
    if (method === "DELETE" && path.startsWith("/api/settings/tools/")) {
      const id = decodeURIComponent(path.slice("/api/settings/tools/".length));
      const index = settingsTools.findIndex((item) => item.id === id);
      if (index < 0) {
        sendJson(res, 404, { error: "Tool config not found" });
        return;
      }
      settingsTools.splice(index, 1);
      sendJson(res, 200, { deleted: true });
      return;
    }
    if (method === "GET" && path === "/api/settings/web-search") {
      sendJson(res, 200, webSearchResponse());
      return;
    }
    if (method === "PUT" && path.startsWith("/api/settings/web-search/")) {
      const provider = decodeURIComponent(path.slice("/api/settings/web-search/".length));
      if (!webPresets.some((item) => item.id === provider)) {
        sendJson(res, 400, { error: `unsupported web search provider: ${provider}` });
        return;
      }
      const existing = webSearchCredentials.get(provider);
      const apiKey = typeof body.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim() : existing?.apiKey ?? "";
      if (!apiKey) {
        sendJson(res, 400, { error: `an API key is required for ${provider}` });
        return;
      }
      const baseUrl = body.baseUrl !== undefined ? String(body.baseUrl).trim() : existing?.baseUrl ?? "";
      webSearchCredentials.set(provider, { apiKey, baseUrl });
      const listed = webSearchResponse().providers.find((item) => item.id === provider);
      sendJson(res, 200, { credential: { provider, hasApiKey: true, maskedKey: `••••${apiKey.slice(-4)}`, baseUrl } });
      void listed;
      return;
    }
    if (method === "DELETE" && path.startsWith("/api/settings/web-search/")) {
      const provider = decodeURIComponent(path.slice("/api/settings/web-search/".length));
      if (!webSearchCredentials.delete(provider)) {
        sendJson(res, 404, { error: "Web search credential not found" });
        return;
      }
      sendJson(res, 200, { deleted: true });
      return;
    }
    if (method === "POST" && path.startsWith("/api/settings/web-search/") && path.endsWith("/test")) {
      const provider = decodeURIComponent(path.slice("/api/settings/web-search/".length, -"/test".length));
      if (!webSearchCredentials.has(provider)) {
        sendJson(res, 400, { error: `an API key is required for ${provider}` });
        return;
      }
      sendJson(res, 200, { ok: true, provider, resultCount: 1, latencyMs: 3 });
      return;
    }
    if (method === "GET" && path === "/api/settings/mcp-connections") {
      sendJson(res, 200, { secretsConfigured: true, connections: mcpConnections.map(publicMcpFixture) });
      return;
    }
    if (method === "POST" && path === "/api/settings/mcp-connections") {
      const name = String(body.name ?? "").trim();
      const serverUrl = String(body.serverUrl ?? "").trim();
      if (!name || !serverUrl) {
        sendJson(res, 400, { error: "name and serverUrl are required" });
        return;
      }
      const record = {
        id: `mcp-${++mcpCounter}`,
        name,
        serverUrl,
        transport: String(body.transport ?? "streamable_http"),
        authType: String(body.authType ?? "none"),
        catalogueId: String(body.catalogueId ?? ""),
        includeTools: Array.isArray(body.includeTools) ? body.includeTools.map(String) : [],
        risk: String(body.risk ?? ""),
        token: String(body.token ?? ""),
        createdAt: now(),
        updatedAt: now(),
      };
      mcpConnections.push(record);
      sendJson(res, 201, { connection: publicMcpFixture(record) });
      return;
    }
    if (method === "PUT" && path.startsWith("/api/settings/mcp-connections/")) {
      const id = decodeURIComponent(path.slice("/api/settings/mcp-connections/".length));
      const record = mcpConnections.find((item) => item.id === id);
      if (!record) {
        sendJson(res, 404, { error: "MCP connection config not found" });
        return;
      }
      if (body.name !== undefined) record.name = String(body.name);
      if (body.serverUrl !== undefined) record.serverUrl = String(body.serverUrl);
      if (body.transport !== undefined) record.transport = String(body.transport);
      if (body.authType !== undefined) record.authType = String(body.authType);
      if (Array.isArray(body.includeTools)) record.includeTools = body.includeTools.map(String);
      if (body.risk !== undefined) record.risk = String(body.risk);
      if (body.clearToken === true) record.token = "";
      else if (typeof body.token === "string" && body.token) record.token = body.token;
      record.updatedAt = now();
      sendJson(res, 200, { connection: publicMcpFixture(record) });
      return;
    }
    if (method === "DELETE" && path.startsWith("/api/settings/mcp-connections/")) {
      const id = decodeURIComponent(path.slice("/api/settings/mcp-connections/".length));
      const index = mcpConnections.findIndex((item) => item.id === id);
      if (index < 0) {
        sendJson(res, 404, { error: "MCP connection config not found" });
        return;
      }
      mcpConnections.splice(index, 1);
      sendJson(res, 200, { deleted: true });
      return;
    }
    if (method === "POST" && path.startsWith("/api/settings/mcp-connections/") && path.endsWith("/test")) {
      const id = decodeURIComponent(path.slice("/api/settings/mcp-connections/".length, -"/test".length));
      const record = mcpConnections.find((item) => item.id === id);
      if (!record) {
        sendJson(res, 404, { error: "MCP connection config not found" });
        return;
      }
      sendJson(res, 200, { ok: true, name: record.name, toolCount: 2, tools: ["echo", "search"] });
      return;
    }
    if (method === "POST" && path === "/api/settings/mcp-connections/oauth/start") {
      const name = String(body.name ?? "").trim();
      const serverUrl = String(body.serverUrl ?? "").trim();
      if (!name || !serverUrl) {
        sendJson(res, 400, { error: "name and serverUrl are required" });
        return;
      }
      const record = {
        id: body.configId ? String(body.configId) : `mcp-${++mcpCounter}`,
        name,
        serverUrl,
        transport: "streamable_http",
        authType: "oauth",
        includeTools: [],
        risk: "",
        token: "",
        createdAt: now(),
        updatedAt: now(),
      };
      const existingIndex = mcpConnections.findIndex((item) => item.id === record.id);
      if (existingIndex >= 0) mcpConnections[existingIndex] = record;
      else mcpConnections.push(record);
      sendJson(res, 200, {
        authorizationUrl: "https://mcp-auth.example.test/authorize?state=fixture",
        configId: record.id,
        name,
      });
      return;
    }

    sendJson(res, 404, { error: `No fixture route for ${method} ${path}` });
  }

  const requestHandler = (req: IncomingMessage, res: ServerResponse) => {
    void handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) sendJson(res, 500, { error: error instanceof Error ? error.message : "fixture error" });
      else res.end();
    });
  };
  const server = options.tls
    ? createHttpsServer({ cert: options.tls.cert, key: options.tls.key }, requestHandler)
    : createServer(requestHandler);
  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", () => resolve()));
  const address = server.address() as AddressInfo;
  baseUrl = `${options.tls ? "https" : "http"}://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    token,
    createPairingCode: (pairingOptions) => {
      const code = `spc_${randomBytes(24).toString("base64url")}`;
      const codeId = `paircode_${randomUUID()}`;
      const ttlSeconds = Math.max(30, Math.min(600, Math.floor(pairingOptions.ttlSeconds ?? 300)));
      const permissionsInput = pairingOptions.permissions ?? ["read", "run", "write", "manage"];
      const ordered = ["read", "run", "write", "manage"];
      const highest = Math.max(...permissionsInput.map((permission) => ordered.indexOf(permission)).filter((index) => index >= 0));
      const permissions = ordered.slice(0, highest + 1);
      const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
      pendingPairing = {
        codeHash: sha256Hex(code),
        codeId,
        issuer: pairingOptions.issuer,
        workspaceId: pairingOptions.workspaceId,
        permissions,
        expiresAt,
        usedAt: null,
      };
      return { code, codeId, expiresAt };
    },
    pairingState: () => ({
      serverId,
      serverKeyThumbprint,
      pending: pendingPairing ? { codeId: pendingPairing.codeId, issuer: pendingPairing.issuer, workspaceId: pendingPairing.workspaceId, permissions: pendingPairing.permissions, expiresAt: pendingPairing.expiresAt, usedAt: pendingPairing.usedAt } : null,
      active: activePairing ? { ...activePairing } : null,
    }),
    state: { suites, targets, results, baselines, profiles, plans, executions, datasets, regressions, connections, suiteRuns, settingsTools, webSearchCredentials, mcpConnections },
    snapshot: () =>
      JSON.parse(
        JSON.stringify({
          schemaVersion: 1,
          workspaceName,
          suites,
          targets,
          results,
          baselines,
          baselineEvents,
          profiles: [...profiles.entries()],
          plans: [...plans.entries()],
          executions,
          datasets,
          regressions,
          connections,
          settingsTools,
          webSearchCredentials: [...webSearchCredentials.entries()],
          mcpConnections,
          pairing: {
            serverId,
            publicJwk: identityPublicJwk,
            privateJwk: identityPrivateKey.export({ format: "jwk" }) as Record<string, unknown>,
            keyThumbprint: serverKeyThumbprint,
            activePairing: activePairing ? { ...activePairing } : null,
            pendingPairing: pendingPairing ? { ...pendingPairing } : null,
          },
          counters: {
            runCounter,
            planCounter,
            executionCounter,
            profileCounter,
            datasetCounter,
            connectionCounter,
            settingsToolCounter,
            mcpCounter,
          },
        }),
      ) as DirectFixtureSnapshot,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
        server.closeIdleConnections?.();
      }),
  };
}
