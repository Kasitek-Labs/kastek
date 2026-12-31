import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { lookup } from "node:dns/promises";
import { join } from "node:path";
import {
  HostTargetExecutionError,
  canonicalTrialFingerprint,
  compileHostedPlan,
  executeHostedTrial,
  hostedTrialOutcome,
  assertHostNetworkAllowed,
  validateHostTargetUrl,
  type HostExecutionAdapter,
  type HostRuntimeOptions,
} from "@kasitek/evals-host";
import { AgentServerTargetAdapter } from "@kasitek/evals-targets";
import type { TargetAdapter } from "@kasitek/evals-contracts";
import { TargetExecutionError, type FetchLike, type LookupLike, type TargetPolicy } from "./engine.js";
import { compileNativeTrialPlan, executeCanonicalTrial, nativeTrialOutcome } from "./native/execution.js";

export interface RunnerJob {
  trialId: string;
  runId: string;
  caseId: string;
  caseTitle: string;
  input: string;
  expected: string;
  grader: { type: string; value?: string; ignoreCase?: boolean };
  planId: string;
  suite: {
    id: string;
    name: string;
    version: number;
    description?: string;
    cases: Array<{ id: string; title: string; input: string; expected: string; grader?: unknown }>;
    requirements?: unknown[];
    tasks?: unknown[];
  };
  target: { id: string; name: string; kind: "fixture" | "http-json" | "nexus"; config: Record<string, unknown> };
  runCreatedAt: string;
  leaseTtlMs: number;
  attempt: number;
  localCredentialRef?: string | null;
  credentialMode?: string;
}

export interface RunnerResultPayload {
  runId: string;
  trialId: string;
  status?: string;
  actual?: string;
  error?: string;
  latencyMs?: number;
  costUsd?: number;
  canonicalFingerprint?: string;
  errorKind?: "setup" | "infrastructure" | "agent";
  /** Sanitized canonical execution evidence (ATIF v1.8/v2, tool calls, metrics) for hosted inspection. */
  execution?: unknown;
  /** Present when execution evidence exceeded the runner upload bound and was omitted. */
  executionTruncated?: boolean;
}

export interface PrivateRunnerState {
  serverUrl: string;
  serverId: string;
  runnerId: string;
  workspaceId: string;
  grantToken: string;
  grantExpiresAt: string;
  leaseTtlMs: number;
  pendingResults: Array<{ trialId: string; result: RunnerResultPayload }>;
  completedTrialIds: string[];
  lastPollAt: string | null;
  pairedAt: string;
}

interface StateFile {
  servers: Record<string, PrivateRunnerState>;
}

export interface PrivateRunnerOptions {
  serverUrl: string;
  dataDir?: string;
  pairingToken?: string;
  tokenStdin?: boolean;
  stdin?: AsyncIterable<Uint8Array | string>;
  name?: string;
  capabilities?: Record<string, unknown>;
  fetchImpl?: FetchLike;
  policy?: TargetPolicy;
  lookupImpl?: LookupLike;
  resolveSecret?: (reference: string) => Promise<string | undefined> | string | undefined;
  credentials?: Record<string, string>;
  env?: Record<string, string | undefined>;
  requestTimeoutMs?: number;
}

export async function readRunnerPairingToken(options: {
  pairingToken?: string;
  env?: Record<string, string | undefined>;
  tokenStdin?: boolean;
  stdin?: AsyncIterable<Uint8Array | string>;
}): Promise<string | undefined> {
  if (typeof options.pairingToken === "string" && options.pairingToken.trim()) {
    return options.pairingToken.trim();
  }
  const env = options.env ?? process.env;
  const fromEnv = env.SPECTRA_RUNNER_PAIRING_TOKEN;
  if (typeof fromEnv === "string" && fromEnv.trim()) {
    return fromEnv.trim();
  }
  if (options.tokenStdin) {
    const stream = options.stdin ?? process.stdin;
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(typeof chunk === "string" ? Buffer.from(chunk, "utf8") : Buffer.from(chunk));
    }
    const fromStdin = Buffer.concat(chunks).toString("utf8").trim();
    if (fromStdin) return fromStdin;
  }
  return undefined;
}

const defaultPolicy: TargetPolicy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 10_000 };

function normaliseServerUrl(url: string): string {
  return url.replace(/\/+$/, "");
}

async function httpJson(fetchImpl: FetchLike, url: string, init: RequestInit): Promise<{ status: number; body: any }> {
  const response = await fetchImpl(url, init);
  const text = await response.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return { status: response.status, body };
}

function statePath(dataDir: string): string {
  return join(dataDir, "runner-state.json");
}

export async function loadRunnerStates(dataDir: string): Promise<StateFile> {
  try {
    const raw = await readFile(statePath(dataDir), "utf8");
    const parsed = JSON.parse(raw) as StateFile;
    return { servers: parsed?.servers && typeof parsed.servers === "object" ? parsed.servers : {} };
  } catch {
    return { servers: {} };
  }
}

async function saveRunnerStates(dataDir: string, state: StateFile): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  const tmp = `${statePath(dataDir)}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(state, null, 2), "utf8");
  await rename(tmp, statePath(dataDir));
}

export function runnerStateForServer(states: StateFile, serverUrl: string): PrivateRunnerState | null {
  const normalised = normaliseServerUrl(serverUrl);
  for (const entry of Object.values(states.servers)) {
    if (normaliseServerUrl(entry.serverUrl) === normalised) return entry;
  }
  return null;
}

function authHeaders(state: PrivateRunnerState): Record<string, string> {
  return { authorization: `Bearer ${state.grantToken}`, "content-type": "application/json" };
}

export function localCredentialKey(reference: string): string {
  return `SPECTRA_RUNNER_SECRET_${reference.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}`;
}

export async function resolveLocalCredential(
  reference: string,
  options: Pick<PrivateRunnerOptions, "resolveSecret" | "credentials" | "env">,
): Promise<string | undefined> {
  if (options.credentials && options.credentials[reference] !== undefined) return options.credentials[reference];
  if (options.resolveSecret) {
    const value = await options.resolveSecret(reference);
    if (value !== undefined && value !== null) return value;
  }
  const env = options.env ?? process.env;
  const fromEnv = env[localCredentialKey(reference)];
  return fromEnv && fromEnv.length > 0 ? fromEnv : undefined;
}

/**
 * Pair an outbound runner with a Spectra server using a short-lived pairing
 * token. The returned grant is short-lived and revocable, and is bound to the
 * server identity so overlapping runner ids across isolated servers never mix.
 */
export async function pairPrivateRunner(options: PrivateRunnerOptions): Promise<PrivateRunnerState> {
  const pairingToken = await readRunnerPairingToken(options);
  if (!pairingToken) throw new Error("pairingToken (or SPECTRA_RUNNER_PAIRING_TOKEN / --token-stdin) is required to pair a private runner");
  const fetchImpl = options.fetchImpl ?? fetch;
  const serverUrl = normaliseServerUrl(options.serverUrl);
  const { status, body } = await httpJson(fetchImpl, `${serverUrl}/api/runners/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      pairingToken,
      ...(options.name ? { name: options.name } : {}),
      ...(options.capabilities ? { capabilities: options.capabilities } : {}),
    }),
  });
  if (status !== 200) {
    const message = typeof body?.error?.message === "string" ? body.error.message : "unknown error";
    throw new Error(`Runner pairing failed (${status}): ${message}`);
  }
  const timestamp = new Date().toISOString();
  const state: PrivateRunnerState = {
    serverUrl,
    serverId: String(body.serverId),
    runnerId: String(body.runnerId),
    workspaceId: String(body.workspaceId),
    grantToken: String(body.grantToken),
    grantExpiresAt: String(body.grantExpiresAt),
    leaseTtlMs: Number(body.leaseTtlMs ?? 30_000),
    pendingResults: [],
    completedTrialIds: [],
    lastPollAt: null,
    pairedAt: timestamp,
  };
  if (options.dataDir) {
    const states = await loadRunnerStates(options.dataDir);
    // Keyed by server identity, not runner id, so two isolated servers may use
    // the same runner id without sharing tokens or pending results.
    states.servers[state.serverId] = state;
    await saveRunnerStates(options.dataDir, states);
  }
  return state;
}

const MAX_RUNNER_EXECUTION_UPLOAD_CHARS = 1_200_000;

function boundedExecutionUpload(execution: unknown): { execution?: unknown; executionTruncated?: boolean } {
  try {
    const serialized = JSON.stringify(execution);
    if (!serialized || serialized.length > MAX_RUNNER_EXECUTION_UPLOAD_CHARS) return { executionTruncated: true };
    return { execution: JSON.parse(serialized) as unknown };
  } catch {
    return { executionTruncated: true };
  }
}

/**
 * Execute one private runner job locally through the canonical engine. Target
 * credentials are resolved only from the runner's local configuration.
 */
export async function executeRunnerJob(job: RunnerJob, options: PrivateRunnerOptions): Promise<RunnerResultPayload> {
  const policy = options.policy ?? defaultPolicy;
  try {
    const isNexus = job.target.kind === "nexus";
    const nexusConfig = isNexus ? job.target.config : null;
    const credentialRef = job.target.kind === "http-json" && typeof job.target.config.secretRef === "string"
      ? job.target.config.secretRef
      : isNexus && typeof job.localCredentialRef === "string" && job.localCredentialRef
        ? job.localCredentialRef
        : undefined;
    let localSecret: string | undefined;
    if (credentialRef) {
      localSecret = await resolveLocalCredential(credentialRef, options);
    }

    if (isNexus) {
      const baseUrl = typeof nexusConfig?.baseUrl === "string" ? nexusConfig.baseUrl : "";
      if (!baseUrl) {
        return { runId: job.runId, trialId: job.trialId, status: "error", error: "nexus_config_missing: Nexus target snapshot has no connection baseUrl", errorKind: "setup" };
      }
      if (!localSecret) {
        return {
          runId: job.runId,
          trialId: job.trialId,
          status: "error",
          error: `nexus_credential_missing: set local credential ${credentialRef ?? "nexus_<connectionId>"} on this private runner`,
          errorKind: "setup",
        };
      }
      const timeoutMs = typeof nexusConfig?.timeoutMs === "number" && Number.isFinite(nexusConfig.timeoutMs) ? nexusConfig.timeoutMs : Math.max(120_000, policy.timeoutMs);
      try {
        validateHostTargetUrl(baseUrl, policy);
        await assertHostNetworkAllowed(new URL(baseUrl), policy, options.lookupImpl ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true })));
      } catch (error) {
        return {
          runId: job.runId,
          trialId: job.trialId,
          status: "error",
          error: `nexus_destination_blocked: ${error instanceof Error ? error.message : String(error)}`,
          errorKind: "infrastructure",
        };
      }
      const baseAdapter = new AgentServerTargetAdapter({
        id: job.target.id,
        title: job.target.name,
        adapter: "agent-server",
        baseUrl,
        apiKey: localSecret,
        agentId: String(nexusConfig?.agentId ?? ""),
        deploymentId: String(nexusConfig?.deploymentId ?? ""),
        ...(typeof nexusConfig?.model === "string" && nexusConfig.model ? { model: nexusConfig.model } : {}),
        timeoutMs,
        options: {
          sessionTitle: `spectra:trial:${job.runId}:${job.trialId}`,
          memoryTemporary: true,
          idempotencyKeyPrefix: `spectra:trial:${job.runId}:${job.trialId}`,
          nexusVersionId: String(nexusConfig?.versionId ?? ""),
          nexusConnectionId: String(nexusConfig?.connectionId ?? ""),
        },
      });
      let adapterFailure: string | undefined;
      const nexusAdapter: TargetAdapter = {
        id: baseAdapter.id,
        capabilities: baseAdapter.capabilities,
        healthCheck: () => baseAdapter.healthCheck(),
        async runTrial(task, context) {
          try {
            return await baseAdapter.runTrial(task, context);
          } catch (error) {
            adapterFailure = error instanceof Error ? error.message : String(error);
            throw error;
          }
        },
      };
      const { compiled, target: canonicalTarget } = compileNativeTrialPlan({
        suite: job.suite as never,
        target: { id: job.target.id, name: job.target.name, kind: "nexus", config: job.target.config } as never,
        planId: job.planId,
        now: job.runCreatedAt,
        taskId: job.caseId,
      });
      if (!compiled.ok || !compiled.plan) {
        const blockers = compiled.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; ");
        return { runId: job.runId, trialId: job.trialId, status: "error", error: `Plan compilation failed: ${blockers}`, errorKind: "setup" };
      }
      const canonical = await executeCanonicalTrial({
        plan: compiled.plan,
        runId: job.runId,
        target: canonicalTarget,
        targetAdapter: nexusAdapter,
        taskId: job.caseId,
        trial: 1,
        now: () => new Date().toISOString(),
        extraSecrets: [localSecret],
      });
      const outcome = nativeTrialOutcome(canonical, adapterFailure);
      return {
        runId: job.runId,
        trialId: job.trialId,
        status: outcome.status,
        ...(outcome.actual !== null ? { actual: outcome.actual } : {}),
        latencyMs: outcome.latencyMs,
        costUsd: outcome.costUsd,
        ...(outcome.error ? { error: outcome.error } : {}),
        ...(outcome.errorKind ? { errorKind: outcome.errorKind } : {}),
        canonicalFingerprint: canonicalTrialFingerprint(canonical),
        ...boundedExecutionUpload(canonical.execution),
      };
    }

    const suite = {
      id: job.suite.id,
      name: job.suite.name,
      version: job.suite.version,
      ...(job.suite.description ? { description: job.suite.description } : {}),
      cases: job.suite.cases,
    };
    const target = { id: job.target.id, name: job.target.name, kind: job.target.kind, config: job.target.config };
    const compiled = compileHostedPlan({ suite: suite as never, target: target as never, planId: job.planId, now: job.runCreatedAt });
    if (!compiled.ok || !compiled.plan) {
      const blockers = compiled.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; ");
      return { runId: job.runId, trialId: job.trialId, status: "error", error: `Plan compilation failed: ${blockers}` };
    }
    const runtime: HostRuntimeOptions = {
      storage: { recordTrial() {} },
      network: {
        policy,
        fetch: options.fetchImpl ?? fetch,
        lookup: options.lookupImpl ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true })),
      },
      credentials: {
        async resolve(reference) {
          if (credentialRef && reference === credentialRef && localSecret !== undefined) return localSecret;
          return null;
        },
      },
    };
    const canonical = await executeHostedTrial(runtime, {
      plan: compiled.plan,
      runId: job.runId,
      suite: suite as never,
      target: target as never,
      taskId: job.caseId,
      trial: 1,
      now: () => new Date().toISOString(),
      ...(localSecret ? { redaction: { extraSecrets: [localSecret] } } : {}),
    });
    const outcome = hostedTrialOutcome(canonical);
    return {
      runId: job.runId,
      trialId: job.trialId,
      status: outcome.status,
      ...(outcome.actual !== null ? { actual: outcome.actual } : {}),
      latencyMs: outcome.latencyMs,
      costUsd: outcome.costUsd,
      ...(outcome.error ? { error: outcome.error } : {}),
      canonicalFingerprint: canonicalTrialFingerprint(canonical),
      ...boundedExecutionUpload(canonical.execution),
    };
  } catch (error) {
    const code = error instanceof HostTargetExecutionError || error instanceof TargetExecutionError ? error.code : "worker_error";
    const message = error instanceof HostTargetExecutionError || error instanceof TargetExecutionError ? error.message : "Trial execution failed";
    return { runId: job.runId, trialId: job.trialId, status: "error", error: `${code}: ${message}`, errorKind: code === "worker_error" ? "setup" : "infrastructure" };
  }
}

export interface RunnerOnceResult {
  paired: boolean;
  processed: boolean;
  pending: boolean;
  trialId?: string;
  flushed?: number;
}

async function uploadResult(
  state: PrivateRunnerState,
  trialId: string,
  result: RunnerResultPayload,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<{ ok: boolean; permanent: boolean; body?: any }> {
  try {
    const { status, body } = await httpJson(fetchImpl, `${state.serverUrl}/api/runners/jobs/${encodeURIComponent(trialId)}/result`, {
      method: "POST",
      headers: authHeaders(state),
      body: JSON.stringify(result),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (status >= 200 && status < 300) return { ok: true, permanent: false, body };
    // 5xx / network errors are retried offline; 4xx (revoked grant, lease
    // lost, fingerprint mismatch) are permanent and must not block later work.
    return { ok: false, permanent: status >= 400 && status < 500, body };
  } catch {
    return { ok: false, permanent: false };
  }
}

/**
 * One outbound poll cycle: flush queued results, poll for a job, execute it
 * locally and upload the result. Network failures persist state for offline
 * recovery without falling back to hosted managed execution.
 */
export async function runPrivateRunnerOnce(options: PrivateRunnerOptions): Promise<RunnerOnceResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.requestTimeoutMs ?? 10_000;
  const serverUrl = normaliseServerUrl(options.serverUrl);
  let state: PrivateRunnerState | null = null;
  if (options.dataDir) {
    const states = await loadRunnerStates(options.dataDir);
    state = runnerStateForServer(states, serverUrl);
  }
  let paired = false;
  if (!state) {
    const pairingToken = await readRunnerPairingToken(options);
    if (!pairingToken) return { paired: false, processed: false, pending: false };
    state = await pairPrivateRunner({ ...options, pairingToken });
    paired = true;
  }
  const persist = async () => {
    if (!options.dataDir || !state) return;
    const states = await loadRunnerStates(options.dataDir);
    states.servers[state.serverId] = state;
    await saveRunnerStates(options.dataDir, states);
  };

  // 1. Flush results produced while the hosted server was unreachable.
  let flushed = 0;
  const stillPending: PrivateRunnerState["pendingResults"] = [];
  for (const pending of state.pendingResults) {
    const uploaded = await uploadResult(state, pending.trialId, pending.result, fetchImpl, timeoutMs);
    if (uploaded.ok) {
      flushed += 1;
      if (!state.completedTrialIds.includes(pending.trialId)) state.completedTrialIds.push(pending.trialId);
      if (state.completedTrialIds.length > 500) state.completedTrialIds = state.completedTrialIds.slice(-500);
    } else if (!uploaded.permanent) stillPending.push(pending);
  }
  state.pendingResults = stillPending;
  if (flushed > 0) await persist();

  // 2. Poll for a job.
  let pollResponse: { status: number; body: any };
  try {
    pollResponse = await httpJson(fetchImpl, `${serverUrl}/api/runners/poll`, {
      method: "POST",
      headers: authHeaders(state),
      body: JSON.stringify({ runnerId: state.runnerId, serverId: state.serverId }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    // Offline: keep state so the next cycle can recover.
    return { paired, processed: false, pending: flushed === 0, flushed };
  }
  if (pollResponse.status !== 200) {
    return { paired, processed: false, pending: false, flushed };
  }
  const pollBody = pollResponse.body ?? {};
  if (typeof pollBody.grantToken === "string") {
    state.grantToken = pollBody.grantToken;
    state.grantExpiresAt = String(pollBody.grantExpiresAt ?? state.grantExpiresAt);
  }
  if (typeof pollBody.leaseTtlMs === "number") state.leaseTtlMs = pollBody.leaseTtlMs;
  state.lastPollAt = new Date().toISOString();
  const job = pollBody.job as RunnerJob | null;
  if (!job) {
    await persist();
    return { paired, processed: false, pending: false, flushed };
  }
  await persist();

  // 3. Heartbeat while executing so a long job keeps its lease.
  const heartbeat = setInterval(() => {
    httpJson(fetchImpl, `${serverUrl}/api/runners/heartbeat`, {
      method: "POST",
      headers: authHeaders(state!),
      body: JSON.stringify({ runnerId: state!.runnerId, serverId: state!.serverId, jobId: job.trialId }),
      signal: AbortSignal.timeout(timeoutMs),
    })
      .then((response) => {
        if (response.status === 200 && typeof response.body?.grantToken === "string") {
          state!.grantToken = response.body.grantToken;
          state!.grantExpiresAt = String(response.body.grantExpiresAt ?? state!.grantExpiresAt);
        }
      })
      .catch(() => undefined);
  }, Math.max(1000, Math.floor((state.leaseTtlMs || 30_000) / 3)));
  if (typeof heartbeat.unref === "function") heartbeat.unref();
  let result: RunnerResultPayload;
  try {
    result = await executeRunnerJob(job, options);
  } finally {
    clearInterval(heartbeat);
  }

  // 4. Upload the result; on transient failure keep it for offline recovery.
  const uploaded = await uploadResult(state, job.trialId, result, fetchImpl, timeoutMs);
  if (uploaded.ok) {
    if (!state.completedTrialIds.includes(job.trialId)) state.completedTrialIds.push(job.trialId);
    if (state.completedTrialIds.length > 500) state.completedTrialIds = state.completedTrialIds.slice(-500);
    await persist();
    return { paired, processed: true, pending: false, trialId: job.trialId, flushed };
  }
  if (!uploaded.permanent) {
    state.pendingResults.push({ trialId: job.trialId, result });
    await persist();
  }
  return { paired, processed: false, pending: !uploaded.permanent, trialId: job.trialId, flushed };
}

export interface PrivateRunnerLoop {
  stop(): Promise<void>;
}

export function startPrivateRunnerLoop(options: PrivateRunnerOptions & { pollIntervalMs?: number; onError?: (error: unknown) => void }): PrivateRunnerLoop {
  const pollIntervalMs = options.pollIntervalMs ?? 500;
  let stopped = false;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const loop = (async () => {
    while (!stopped) {
      try {
        const result = await runPrivateRunnerOnce(options);
        if (result.processed) continue;
      } catch (error) {
        options.onError?.(error);
      }
      if (stopped) break;
      await wait(pollIntervalMs);
    }
  })();
  return {
    async stop() {
      stopped = true;
      await loop;
    },
  };
}
