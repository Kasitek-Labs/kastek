import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  canonicalTrialFingerprint,
  capabilitiesForHostedTarget,
  compileHostedPlan,
  executeHostedTrial,
  hostedTrialOutcome,
  redactValue,
  sha256Json,
} from "@kasitek/evals-host";
import { sha256Hex } from "../crypto.js";
import { badRequest, conflict, forbidden, notFound, SpectraError } from "../errors.js";
import { createRunEvidence, resolveAgentConnectionCredential } from "../worker.js";
import {
  graderOperationReference,
  resolveGraderCostProvenance,
  resolveTargetCostProvenance,
  targetOperationReference,
} from "../billing.js";
import type { RunRecord, TrialBillingProvenance } from "../types.js";
import { compileNativeTrialPlan, executeCanonicalTrial, nativeTrialOutcome } from "../native/execution.js";
import { NATIVE_AGENT_SERVER_CAPABILITIES } from "../native/readiness.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  clone,
  getData,
  getParams,
  listData,
  newId,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

const RUNNER_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const DEFAULT_GRANT_TTL = 900;
const DEFAULT_PAIRING_TTL = 300;
const MAX_PAIRING_TTL = 300;
const LEASE_TTL_MS = 30_000;
const MAX_ATTEMPTS = 3;

interface RunnerRecord {
  id: string;
  workspaceId: string;
  name: string;
  serverId: string;
  status: "pending" | "active" | "revoked";
  tokenVersion: number;
  grantTtlSeconds: number;
  pairingTtlSeconds: number;
  pairingTokenHash: string | null;
  pairingExpiresAt: string | null;
  pairingUsedAt: string | null;
  capabilities: Record<string, unknown>;
  lastSeenAt: string | null;
  lastJobAt: string | null;
  revokedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

interface TokenPayload {
  typ: "pair" | "grant";
  sid: string;
  wid: string;
  rid: string;
  exp: number;
  ver?: number;
  jti?: string;
}

export interface RunnerCrypto {
  serverId: string;
  sign(payload: TokenPayload): string;
  verify(token: string): TokenPayload | null;
}

function clampTtl(value: unknown, fallback: number, min = 60, max = 3600): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(Math.max(Math.floor(value), min), max);
}

export function runnerServerId(deps: Pick<WorkflowDeps, "config">): string {
  return sha256Hex(
    [deps.config.nodeEnv, deps.config.store, deps.config.databaseUrl ?? "", deps.config.artifactDir, String(deps.config.port)].join("|"),
  ).slice(0, 16);
}

export function createRunnerCrypto(deps: Pick<WorkflowDeps, "config" | "secretKey">): RunnerCrypto {
  const serverId = runnerServerId(deps);
  const key = deps.secretKey ?? (deps.config.sessionSecret ? Buffer.from(deps.config.sessionSecret, "utf8") : null);
  if (!key) throw new Error("Runner signing key is not configured");
  return {
    serverId,
    sign(payload) {
      const body = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
      const signature = createHmac("sha256", key).update(body).digest("hex");
      return `${body}.${signature}`;
    },
    verify(token) {
      if (typeof token !== "string") return null;
      const dot = token.lastIndexOf(".");
      if (dot <= 0) return null;
      const body = token.slice(0, dot);
      const signature = token.slice(dot + 1);
      const expected = createHmac("sha256", key).update(body).digest("hex");
      if (signature.length !== expected.length) return null;
      try {
        if (!timingSafeEqual(Buffer.from(signature, "utf8"), Buffer.from(expected, "utf8"))) return null;
      } catch {
        return null;
      }
      try {
        const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as TokenPayload;
        if (payload.sid !== serverId) return null;
        if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) return null;
        return payload;
      } catch {
        return null;
      }
    },
  };
}

function publicRunner(record: RunnerRecord): Record<string, unknown> {
  return {
    id: record.id,
    name: record.name,
    workspaceId: record.workspaceId,
    serverId: record.serverId,
    kind: "private-runner",
    status: record.status,
    capabilities: record.capabilities,
    pairingExpiresAt: record.pairingExpiresAt,
    pairingUsedAt: record.pairingUsedAt,
    lastSeenAt: record.lastSeenAt,
    lastJobAt: record.lastJobAt,
    revokedAt: record.revokedAt,
    grantTtlSeconds: record.grantTtlSeconds,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function issueGrant(crypto: RunnerCrypto, record: RunnerRecord): { grantToken: string; grantExpiresAt: string; expiresInSeconds: number } {
  const ttl = clampTtl(record.grantTtlSeconds, DEFAULT_GRANT_TTL);
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const grantToken = crypto.sign({ typ: "grant", sid: crypto.serverId, wid: record.workspaceId, rid: record.id, exp, ver: record.tokenVersion });
  return { grantToken, grantExpiresAt: new Date(exp * 1000).toISOString(), expiresInSeconds: ttl };
}

async function issuePairingToken(
  deps: WorkflowDeps,
  crypto: RunnerCrypto,
  workspaceId: string,
  runnerId: string,
  ttlSeconds: number,
): Promise<{ pairingToken: string; pairingExpiresAt: string }> {
  const record = await getData(deps, workspaceId, "runners", runnerId);
  if (!record) throw notFound("Runner");
  if (record.status === "revoked" || record.revokedAt) throw conflict("RUNNER_REVOKED", "Revoked runners cannot be paired again; create a new runner");
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const pairingToken = crypto.sign({
    typ: "pair",
    sid: crypto.serverId,
    wid: workspaceId,
    rid: runnerId,
    exp,
    jti: randomBytes(16).toString("base64url"),
  });
  await putData(deps, workspaceId, "runners", runnerId, {
    ...asRecord(record),
    status: "pending",
    pairingTokenHash: sha256Hex(pairingToken),
    pairingExpiresAt: new Date(exp * 1000).toISOString(),
    updatedAt: nowIso(),
  });
  return { pairingToken, pairingExpiresAt: new Date(exp * 1000).toISOString() };
}

function bearer(request: FastifyRequest): string {
  const header = request.headers.authorization;
  if (typeof header !== "string" || !header.toLowerCase().startsWith("bearer ")) {
    throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner bearer grant is required");
  }
  return header.slice(7).trim();
}

async function authenticateRunner(
  request: FastifyRequest,
  deps: WorkflowDeps,
  crypto: RunnerCrypto,
): Promise<{ record: RunnerRecord; workspaceId: string }> {
  const payload = crypto.verify(bearer(request));
  if (!payload || payload.typ !== "grant") throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner grant is invalid or expired");
  if (!(await deps.store.getWorkspace(payload.wid))) throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner workspace no longer exists");
  const record = (await getData(deps, payload.wid, "runners", payload.rid)) as RunnerRecord | null;
  if (!record) throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner is not registered on this server");
  if (record.revokedAt || record.status === "revoked") throw new SpectraError(401, "RUNNER_REVOKED", "Runner access has been revoked");
  if (Number(payload.ver) !== Number(record.tokenVersion)) throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner grant was rotated or revoked");
  if (record.serverId !== crypto.serverId) throw new SpectraError(401, "RUNNER_UNAUTHORIZED", "Runner grant belongs to another Spectra server");
  return { record, workspaceId: payload.wid };
}

function maybeRotateGrant(crypto: RunnerCrypto, record: RunnerRecord, payloadExp?: number): Record<string, unknown> {
  const ttl = clampTtl(record.grantTtlSeconds, DEFAULT_GRANT_TTL);
  const remaining = (payloadExp ?? 0) - Math.floor(Date.now() / 1000);
  if (remaining > Math.ceil(ttl / 2)) return {};
  return issueGrant(crypto, record);
}

async function activeRunner(deps: WorkflowDeps, workspaceId: string, runnerId: string): Promise<RunnerRecord> {
  const record = (await getData(deps, workspaceId, "runners", runnerId)) as RunnerRecord | null;
  if (!record) throw notFound("Runner");
  if (record.revokedAt || record.status === "revoked") throw conflict("RUNNER_REVOKED", "Runner has been revoked");
  return record;
}

function jobPayload(run: Record<string, unknown>, trial: Record<string, unknown>): Record<string, unknown> {
  const target = asRecord(run.targetSnapshot);
  const config = asRecord(target.config);
  // Target credentials stay local to the runner. The hosted server never sends
  // workspace secret values; a secretRef is only the runner-local credential name.
  const credentialMode = target.kind === "http-json" || target.kind === "nexus" ? "runner-local" : "none";
  const localCredentialRef = target.kind === "http-json" && typeof config.secretRef === "string"
    ? config.secretRef
    : target.kind === "nexus" && typeof config.connectionId === "string"
      ? `nexus_${config.connectionId}`
      : null;
  return {
    trialId: trial.id,
    runId: run.id,
    caseId: trial.caseId,
    caseTitle: trial.caseTitle,
    position: trial.position,
    input: trial.input,
    expected: trial.expected,
    grader: trial.grader,
    executionMode: "private",
    credentialMode,
    localCredentialRef,
    planId: `run:${String(run.id)}:${String(trial.caseId)}:1`,
    suite: run.suiteSnapshot,
    target: { id: target.id, name: target.name, kind: target.kind, config },
    runCreatedAt: run.createdAt,
    leaseTtlMs: LEASE_TTL_MS,
    attempt: trial.attempt,
  };
}

const MAX_RUNNER_EXECUTION_BYTES = 1_200_000;

function runnerExecutionObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw badRequest(`${label} must be an object`);
  return value as Record<string, unknown>;
}

function normalizeRunnerExecution(raw: unknown, extraSecrets: string[] = []): Record<string, unknown> {
  const source = runnerExecutionObject(raw, "execution");
  const serialized = JSON.stringify(source);
  if (!serialized || serialized.length > MAX_RUNNER_EXECUTION_BYTES) {
    throw badRequest("execution evidence exceeds the size bound", "RUNNER_EXECUTION_TOO_LARGE");
  }
  const status = source.status === "completed" || source.status === "failed" || source.status === "cancelled"
    ? source.status
    : null;
  if (!status) throw badRequest("execution.status must be completed, failed or cancelled");
  const transcriptRaw = source.transcript === undefined ? [] : source.transcript;
  if (!Array.isArray(transcriptRaw) || transcriptRaw.length > 2_000) {
    throw badRequest(`execution.transcript must be an array of at most 2000 messages`);
  }
  const transcript = transcriptRaw.map((item, index) => {
    const entry = runnerExecutionObject(item, `execution.transcript[${index}]`);
    const role = entry.role;
    if (role !== "system" && role !== "user" && role !== "assistant" && role !== "tool") {
      throw badRequest(`execution.transcript[${index}].role is invalid`);
    }
    if (typeof entry.content !== "string") throw badRequest(`execution.transcript[${index}].content must be a string`);
    return {
      role,
      content: entry.content.slice(0, 200_000),
      ...(typeof entry.name === "string" ? { name: entry.name.slice(0, 200) } : {}),
      ...(typeof entry.toolCallId === "string" ? { toolCallId: entry.toolCallId.slice(0, 200) } : {}),
    };
  });
  const toolCallsRaw = source.toolCalls === undefined ? [] : source.toolCalls;
  if (!Array.isArray(toolCallsRaw) || toolCallsRaw.length > 2_000) {
    throw badRequest(`execution.toolCalls must be an array of at most 2000 calls`);
  }
  const toolCalls = toolCallsRaw.map((item, index) => {
    const call = runnerExecutionObject(item, `execution.toolCalls[${index}]`);
    if (typeof call.name !== "string" || !call.name.trim()) throw badRequest(`execution.toolCalls[${index}].name is required`);
    if (call.arguments !== undefined && (typeof call.arguments !== "object" || call.arguments === null || Array.isArray(call.arguments))) {
      throw badRequest(`execution.toolCalls[${index}].arguments must be an object`);
    }
    const callStatus = call.status;
    if (callStatus !== undefined && callStatus !== "ok" && callStatus !== "error" && callStatus !== "denied" && callStatus !== "pending") {
      throw badRequest(`execution.toolCalls[${index}].status is invalid`);
    }
    return {
      id: typeof call.id === "string" && call.id ? call.id.slice(0, 200) : `call-${index + 1}`,
      name: call.name.trim().slice(0, 200),
      arguments: asRecord(call.arguments),
      ...(call.result !== undefined ? { result: call.result as never } : {}),
      ...(callStatus ? { status: callStatus } : {}),
    };
  });
  const approvalsRaw = source.approvals === undefined ? [] : source.approvals;
  if (!Array.isArray(approvalsRaw) || approvalsRaw.length > 1_000) {
    throw badRequest(`execution.approvals must be an array of at most 1000 records`);
  }
  const approvals = approvalsRaw.map((item, index) => {
    const approval = runnerExecutionObject(item, `execution.approvals[${index}]`);
    if (typeof approval.toolName !== "string" || !approval.toolName.trim()) {
      throw badRequest(`execution.approvals[${index}].toolName is required`);
    }
    if (approval.decision !== "approved" && approval.decision !== "denied" && approval.decision !== "expired") {
      throw badRequest(`execution.approvals[${index}].decision is invalid`);
    }
    return {
      ...(typeof approval.id === "string" ? { id: approval.id.slice(0, 200) } : {}),
      toolName: approval.toolName.trim().slice(0, 200),
      decision: approval.decision,
      ...(approval.arguments !== undefined ? { arguments: asRecord(approval.arguments) } : {}),
      ...(typeof approval.requestedAt === "string" ? { requestedAt: approval.requestedAt.slice(0, 80) } : {}),
      ...(typeof approval.decidedAt === "string" ? { decidedAt: approval.decidedAt.slice(0, 80) } : {}),
    };
  });
  const metricsRaw = asRecord(source.metrics);
  const finite = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
  const numericKeys = [
    "modelCalls",
    "inputTokens",
    "outputTokens",
    "cacheReadTokens",
    "cacheWriteTokens",
    "reasoningTokens",
    "totalTokens",
    "costUsd",
  ] as const;
  const metrics: Record<string, unknown> = {
    latencyMs: finite(metricsRaw.latencyMs) ?? 0,
    turns: finite(metricsRaw.turns) ?? 1,
    toolCalls: finite(metricsRaw.toolCalls) ?? toolCalls.length,
  };
  for (const key of numericKeys) {
    const value = finite(metricsRaw[key]);
    if (value !== undefined) metrics[key] = value;
  }
  if (typeof metricsRaw.costSource === "string") metrics.costSource = metricsRaw.costSource.slice(0, 100);
  const cleaned: Record<string, unknown> = {
    status,
    finalOutput: typeof source.finalOutput === "string" ? source.finalOutput.slice(0, 200_000) : "",
    transcript,
    toolCalls,
    approvals,
    metrics,
  };
  if (typeof source.error === "string" && source.error.trim()) cleaned.error = source.error.slice(0, 4_000);
  if (Array.isArray(source.cleanupFailures)) {
    cleaned.cleanupFailures = source.cleanupFailures
      .filter((item): item is string => typeof item === "string")
      .slice(0, 100)
      .map((item) => item.slice(0, 1_000));
  }
  for (const key of ["environmentOutcome", "trajectory", "atifV2", "externalExecution"] as const) {
    if (source[key] !== undefined && source[key] !== null) cleaned[key] = source[key];
  }
  const sanitized = redactValue(cleaned, extraSecrets.length > 0 ? { extraSecrets } : {});
  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) {
    throw badRequest("execution evidence could not be sanitized");
  }
  return sanitized as Record<string, unknown>;
}

function privateRunnerBilling(run: RunRecord, trial: { id: string; grader?: { type?: string } }): TrialBillingProvenance[] {
  const targetProvenance = resolveTargetCostProvenance({
    kind: run.targetSnapshot.kind,
    credentialSource: "private_runner_local_credential",
  });
  const graderProvenance = resolveGraderCostProvenance({ graderType: trial.grader?.type });
  return [
    {
      operationKind: "target",
      fundingSource: targetProvenance.fundingSource,
      chargeOwner: "none",
      credentialSource: targetProvenance.credentialSource,
      basis: "private_runner_local_credential",
      reference: targetOperationReference(run.id, trial.id),
      status: "not_billable",
    },
    {
      operationKind: "grader",
      fundingSource: graderProvenance.fundingSource,
      chargeOwner: graderProvenance.chargeOwner,
      credentialSource: graderProvenance.credentialSource,
      basis: graderProvenance.basis,
      reference: graderOperationReference(run.id, trial.id),
      status: "not_billable",
    },
  ];
}

async function completeRunnerResult(
  deps: WorkflowDeps,
  crypto: RunnerCrypto,
  record: RunnerRecord,
  request: FastifyRequest,
): Promise<Record<string, unknown>> {
  const trialId = String(getParams(request).trialId ?? "");
  if (!trialId) throw badRequest("trialId is required");
  const body = bodyOf(request);
  const runId = str(body.runId, "runId")!;
  const run = await deps.store.getRun(record.workspaceId, runId);
  if (!run) throw notFound("Run");
  const trials = await deps.store.getTrials(runId);
  const trial = trials.find((item) => item.id === trialId);
  if (!trial) throw notFound("Trial");
  const workerId = `runner:${record.id}`;
  if (["passed", "failed", "error", "cancelled"].includes(trial.status)) {
    // Idempotent result acknowledgement for offline recovery and retried uploads.
    return { trial, run, duplicate: true, completed: true };
  }
  if (trial.status !== "running" || trial.workerId !== workerId) {
    throw conflict("LEASE_LOST", "Runner no longer holds this job lease");
  }
  const latencyMs = typeof body.latencyMs === "number" && Number.isFinite(body.latencyMs) ? Math.max(0, Math.min(body.latencyMs, 600_000)) : 0;
  const costUsd = typeof body.costUsd === "number" && Number.isFinite(body.costUsd) ? Math.max(0, Math.min(body.costUsd, 1000)) : 0;
  const targetConfig = asRecord(run.targetSnapshot.config);
  const connectionCredential = run.targetSnapshot.kind === "nexus" && typeof targetConfig.connectionId === "string"
    ? await resolveAgentConnectionCredential(deps.store, deps.secretKey, run.workspaceId, targetConfig.connectionId)
    : null;
  const uploadedExecution = body.execution !== undefined && body.execution !== null
    ? normalizeRunnerExecution(body.execution, connectionCredential?.token ? [connectionCredential.token] : [])
    : null;
  const executionNotCompleted = uploadedExecution !== null && uploadedExecution.status !== "completed";
  const failed = body.status === "error" || typeof body.error === "string" || executionNotCompleted;
  const uploadedError = uploadedExecution && typeof uploadedExecution.error === "string" ? uploadedExecution.error : "";
  const failureMessage = typeof body.error === "string" && body.error.trim()
    ? body.error.trim().slice(0, 400)
    : uploadedError.trim().slice(0, 400) || "Runner execution error";
  const actual = typeof body.actual === "string" ? body.actual : null;
  if (!failed && actual === null) throw badRequest("actual output must be a string");
  if (run.targetSnapshot.kind === "nexus") {
    const { compiled, target: canonicalTarget } = compileNativeTrialPlan({
      suite: run.suiteSnapshot as never,
      target: run.targetSnapshot as never,
      planId: `run:${run.id}:${trial.caseId}:1`,
      now: run.startedAt ?? run.createdAt,
      taskId: trial.caseId,
    });
    if (!compiled.ok || !compiled.plan) throw conflict("WORKER_ERROR", "Could not compile canonical replay plan for runner result");
    const targetAdapter = {
      id: run.targetSnapshot.id,
      capabilities: { ...NATIVE_AGENT_SERVER_CAPABILITIES },
      async healthCheck() {
        return {
          ok: uploadedExecution ? uploadedExecution.status === "completed" : !failed,
          message: uploadedExecution
            ? uploadedExecution.status === "completed" ? "runner execution evidence accepted" : failureMessage
            : failed ? failureMessage : "runner output accepted",
        };
      },
      async runTrial(task: { turns?: Array<{ content?: string }> }) {
        if (uploadedExecution) return structuredClone(uploadedExecution) as never;
        if (failed) {
          return {
            status: "failed" as const,
            finalOutput: "",
            transcript: [],
            toolCalls: [],
            approvals: [],
            metrics: { latencyMs: 0, turns: task.turns?.length ?? 1, modelCalls: 1, toolCalls: 0, costUsd: 0 },
            error: failureMessage,
          } as never;
        }
        return {
          status: "completed" as const,
          finalOutput: actual ?? "",
          transcript: [
            ...(task.turns ?? []).map((turn) => ({ role: "user" as const, content: String(turn.content ?? "") })),
            { role: "assistant" as const, content: actual ?? "" },
          ],
          toolCalls: [],
          approvals: [],
          metrics: {
            latencyMs,
            turns: task.turns?.length ?? 1,
            modelCalls: 1,
            toolCalls: 0,
            costUsd,
          },
        } as never;
      },
    };
    const canonical = await executeCanonicalTrial({
      plan: compiled.plan,
      runId: run.id,
      target: canonicalTarget,
      targetAdapter: targetAdapter as never,
      taskId: trial.caseId,
      trial: 1,
      extraSecrets: connectionCredential?.token ? [connectionCredential.token] : [],
    });
    const outcome = nativeTrialOutcome(canonical);
    const fingerprint = canonicalTrialFingerprint(canonical);
    if (typeof body.canonicalFingerprint === "string" && body.canonicalFingerprint && body.canonicalFingerprint !== fingerprint) {
      throw conflict("RUNNER_FINGERPRINT_MISMATCH", "Runner result fingerprint does not match canonical hosted grading");
    }
    const storedActual = failed
      ? null
      : uploadedExecution
        ? (typeof uploadedExecution.finalOutput === "string" ? uploadedExecution.finalOutput : outcome.actual)
        : actual;
    const rawErrorKind = body.errorKind;
    const errorKind = rawErrorKind === "setup" || rawErrorKind === "infrastructure" || rawErrorKind === "agent"
      ? rawErrorKind
      : failed
        ? uploadedExecution ? "infrastructure" : "setup"
        : outcome.errorKind;
    const completed = await deps.store.completeTrial({
      trialId,
      workerId,
      status: outcome.status,
      actual: storedActual,
      grades: outcome.grades,
      passed: outcome.passed,
      latencyMs,
      costUsd,
      error: outcome.error,
      completedAt: nowIso(),
      canonical: {
        engineVersion: "0.2.0",
        planId: compiled.plan.planId,
        planDigest: compiled.plan.digest ?? sha256Json(compiled.plan as never),
        suiteHash: compiled.plan.suiteHash,
        trialFingerprint: fingerprint,
        score: outcome.score,
        passAtK: null,
        verdict: outcome.status,
        trial: canonical,
      },
      ...(errorKind ? { errorKind } : {}),
      ...(errorKind === "setup" ? { setupError: { code: "RUNNER_SETUP_ERROR", message: failureMessage } } : {}),
      billing: privateRunnerBilling(run, trial),
    });
    if (deps.evidenceStore && ["completed", "failed"].includes(completed.run.status)) {
      await createRunEvidence(deps.store, deps.evidenceStore, record.workspaceId, run.id).catch(() => undefined);
    }
    return { trial: completed.trial, run: completed.run };
  }
  // Recompute canonical grading/fingerprint on the hosted side from the
  // runner's evidence (or failure) so private provenance matches managed/CLI
  // runs and a runner cannot forge passes, verdicts or fingerprints. Newer
  // runners upload sanitized canonical execution evidence so the persisted
  // private trace keeps ATIF v1.8/v2, tools, metrics and verifications instead
  // of a response-only fixture replay.
  const suite = { id: run.suiteSnapshot.id, name: run.suiteSnapshot.name, version: run.suiteSnapshot.version, cases: run.suiteSnapshot.cases };
  const replayTarget = uploadedExecution
    ? (run.targetSnapshot as never)
    : {
        id: run.targetSnapshot.id,
        name: run.targetSnapshot.name,
        kind: "fixture" as const,
        config: { variant: "good" as const, ...(failed ? {} : { responses: { [trial.input]: actual ?? "" } }) },
      };
  const capabilities = uploadedExecution ? capabilitiesForHostedTarget(run.targetSnapshot as never) : undefined;
  const compiled = compileHostedPlan({
    suite,
    target: replayTarget as never,
    ...(capabilities ? { capabilities } : {}),
    planId: `run:${run.id}:${trial.caseId}:1`,
    now: run.startedAt ?? run.createdAt,
  });
  if (!compiled.ok || !compiled.plan) throw conflict("WORKER_ERROR", "Could not compile canonical replay plan for runner result");
  const runtime = {
    storage: { recordTrial() {} },
    network: { policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 }, fetch: fetch, lookup: async () => [] },
    credentials: { async resolve() { return null; } },
  };
  const uploadedAdapter = uploadedExecution ? {
    createTargetAdapter(target: { id: string }) {
      return {
        id: target.id,
        capabilities: capabilitiesForHostedTarget(run.targetSnapshot as never),
        async healthCheck() {
          return { ok: uploadedExecution.status === "completed", message: uploadedExecution.status === "completed" ? "runner execution evidence accepted" : failureMessage };
        },
        async runTrial() {
          return structuredClone(uploadedExecution) as never;
        },
      };
    },
  } : undefined;
  // Legacy runners without uploaded execution are replayed as a canonical
  // fixture execution using only bounded output/error text; even then the
  // runner never supplies grades or verdicts.
  const failedExecution = !uploadedExecution && failed ? {
    createTargetAdapter(target: { id: string }) {
      return {
        id: target.id,
        capabilities: { transcript: true, toolCalls: true, multiTurn: true, mcpEndpoint: true, approvals: true, cost: true, outcomeState: true },
        async healthCheck() {
          return { ok: false, message: failureMessage };
        },
        async runTrial(task: { turns: unknown[] }) {
          return {
            status: "failed" as const,
            finalOutput: "",
            transcript: [],
            toolCalls: [],
            approvals: [],
            metrics: { latencyMs: 0, turns: task.turns.length, modelCalls: 1, toolCalls: 0, costUsd: 0 },
            error: failureMessage,
          };
        },
      };
    },
  } : undefined;
  const executionAdapter = uploadedAdapter ?? failedExecution;
  const canonical = await executeHostedTrial(runtime as never, {
    plan: compiled.plan,
    runId: run.id,
    suite,
    target: replayTarget as never,
    taskId: trial.caseId,
    trial: 1,
    now: () => new Date().toISOString(),
    ...(executionAdapter ? { execution: executionAdapter as never } : {}),
  });
  const outcome = hostedTrialOutcome(canonical);
  const fingerprint = canonicalTrialFingerprint(canonical);
  if (typeof body.canonicalFingerprint === "string" && body.canonicalFingerprint && body.canonicalFingerprint !== fingerprint) {
    throw conflict("RUNNER_FINGERPRINT_MISMATCH", "Runner result fingerprint does not match canonical hosted grading");
  }
  const storedActual = failed
    ? null
    : uploadedExecution
      ? (typeof uploadedExecution.finalOutput === "string" ? uploadedExecution.finalOutput : outcome.actual)
      : actual;
  const completed = await deps.store.completeTrial({
    trialId,
    workerId,
    status: outcome.status,
    actual: storedActual,
    grades: outcome.grades,
    passed: outcome.passed,
    latencyMs,
    costUsd,
    error: outcome.error,
    completedAt: nowIso(),
    canonical: {
      engineVersion: "0.2.0",
      planId: compiled.plan.planId,
      planDigest: compiled.plan.digest ?? sha256Json(compiled.plan as never),
      suiteHash: compiled.plan.suiteHash,
      trialFingerprint: fingerprint,
      score: outcome.score,
      passAtK: null,
      verdict: outcome.status,
      trial: canonical,
    },
    billing: privateRunnerBilling(run, trial),
  });
  if (deps.evidenceStore && ["completed", "failed"].includes(completed.run.status)) {
    await createRunEvidence(deps.store, deps.evidenceStore, record.workspaceId, run.id).catch(() => undefined);
  }
  return { trial: completed.trial, run: completed.run };
}

export function registerRunnerRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  const crypto = createRunnerCrypto(deps);

  // ------------------------------------------------ workspace management
  app.get("/api/workspaces/:workspaceId/runners", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const runners = (await listData(deps, workspaceId, "runners")).map((record) => publicRunner(record as unknown as RunnerRecord));
    runners.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { runners, serverId: crypto.serverId };
  });

  app.post("/api/workspaces/:workspaceId/runners", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const providedId = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;
    if (providedId && !RUNNER_ID.test(providedId)) throw badRequest("Runner id must match [A-Za-z0-9_-] and be at most 64 characters");
    const id = providedId ?? `runner-${newId().slice(0, 8)}`;
    if (await getData(deps, workspaceId, "runners", id)) throw conflict("RUNNER_EXISTS", `A runner with id ${id} already exists`);
    const timestamp = nowIso();
    const grantTtlSeconds = clampTtl(body.grantTtlSeconds, DEFAULT_GRANT_TTL);
    const pairingTtlSeconds = clampTtl(body.pairingTtlSeconds, DEFAULT_PAIRING_TTL, 60, MAX_PAIRING_TTL);
    const record: RunnerRecord = {
      id,
      workspaceId,
      name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : `Private runner ${id}`,
      serverId: crypto.serverId,
      status: "pending",
      tokenVersion: 1,
      grantTtlSeconds,
      pairingTtlSeconds,
      pairingTokenHash: null,
      pairingExpiresAt: null,
      pairingUsedAt: null,
      capabilities: {},
      lastSeenAt: null,
      lastJobAt: null,
      revokedAt: null,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "runners", id, record as unknown as Record<string, unknown>);
    const pairing = await issuePairingToken(deps, crypto, workspaceId, id, pairingTtlSeconds);
    await deps.audit(ctx, "runner.created", "runner", id, { name: record.name, pairingExpiresAt: pairing.pairingExpiresAt });
    const latest = (await getData(deps, workspaceId, "runners", id)) as unknown as RunnerRecord;
    return reply.code(201).send({ runner: publicRunner(latest), ...pairing, serverId: crypto.serverId });
  });

  app.post("/api/workspaces/:workspaceId/runners/:runnerId/pairing-token", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const runnerId = String(getParams(request).runnerId ?? "");
    const record = await activeRunner(deps, workspaceId, runnerId);
    const body = bodyOf(request);
    const ttl = clampTtl(body.ttlSeconds, clampTtl(record.pairingTtlSeconds, DEFAULT_PAIRING_TTL, 60, MAX_PAIRING_TTL), 60, MAX_PAIRING_TTL);
    const pairing = await issuePairingToken(deps, crypto, workspaceId, runnerId, ttl);
    await deps.audit(ctx, "runner.pairing_token_issued", "runner", runnerId, { pairingExpiresAt: pairing.pairingExpiresAt });
    return { runnerId, ...pairing, serverId: crypto.serverId };
  });

  app.post("/api/workspaces/:workspaceId/runners/:runnerId/revoke", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const runnerId = String(getParams(request).runnerId ?? "");
    const record = (await getData(deps, workspaceId, "runners", runnerId)) as RunnerRecord | null;
    if (!record) throw notFound("Runner");
    const timestamp = nowIso();
    const updated: RunnerRecord = {
      ...record,
      status: "revoked",
      revokedAt: record.revokedAt ?? timestamp,
      pairingTokenHash: null,
      pairingExpiresAt: null,
      tokenVersion: Number(record.tokenVersion ?? 1) + 1,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "runners", runnerId, updated as unknown as Record<string, unknown>);
    await deps.audit(ctx, "runner.revoked", "runner", runnerId, { reason: typeof bodyOf(request).reason === "string" ? bodyOf(request).reason : undefined });
    return { runner: publicRunner(updated) };
  });

  app.post("/api/workspaces/:workspaceId/runs/:runId/runner", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const runId = String(getParams(request).runId ?? "");
    const run = await deps.store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    if (["completed", "failed", "cancelled"].includes(run.status)) throw conflict("RUN_TERMINAL", "Finished runs cannot be reassigned");
    const body = bodyOf(request);
    let runnerId: string | null = null;
    if (body.runnerId !== null && body.runnerId !== undefined && body.runnerId !== "") {
      if (typeof body.runnerId !== "string") throw badRequest("runnerId must be a string or null");
      const record = await activeRunner(deps, workspaceId, body.runnerId);
      if (record.status !== "active" && !record.pairingUsedAt) {
        // Switching to a runner that has never paired is allowed only if it is
        // still pending (the job stays queued until that runner connects).
        if (record.status === "revoked") throw conflict("RUNNER_REVOKED", "Runner has been revoked");
      }
      if (record.status === "pending" && !record.pairingExpiresAt) throw conflict("RUNNER_NOT_PAIRED", "Runner has no outstanding pairing token");
      runnerId = record.id;
    }
    const updated = await deps.store.assignRunRunner(workspaceId, runId, runnerId);
    await deps.audit(ctx, runnerId ? "run.runner_assigned" : "run.runner_cleared", "run", runId, { runnerId, previousRunnerId: run.privateRunnerId ?? null });
    return { run: updated };
  });

  app.get("/api/workspaces/:workspaceId/runners/:runnerId/jobs", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const runnerId = String(getParams(request).runnerId ?? "");
    if (!(await getData(deps, workspaceId, "runners", runnerId))) throw notFound("Runner");
    const runs = (await deps.store.listRuns(workspaceId, 200)).filter((run) => run.privateRunnerId === runnerId);
    const jobs: Array<Record<string, unknown>> = [];
    for (const run of runs) {
      const target = asRecord(run.targetSnapshot);
      const targetConfig = asRecord(target.config);
      const credentialMode = target.kind === "http-json" || target.kind === "nexus" ? "runner-local" : "none";
      for (const trial of await deps.store.getTrials(run.id)) {
        const terminal = ["passed", "failed", "error", "cancelled"].includes(trial.status);
        const canonical = asRecord((trial as unknown as Record<string, unknown>).canonical);
        jobs.push({
          runId: run.id,
          trialId: trial.id,
          caseId: trial.caseId,
          caseTitle: trial.caseTitle,
          status: trial.status,
          attempt: trial.attempt,
          workerId: trial.workerId,
          leaseExpiresAt: trial.leaseExpiresAt,
          outbound: {
            input: trial.input,
            expected: trial.expected,
            grader: trial.grader,
            targetId: run.targetId,
            targetName: typeof target.name === "string" ? target.name : run.targetId,
            targetKind: typeof target.kind === "string" ? target.kind : "unknown",
            credentialMode,
            localCredentialRef: target.kind === "http-json" && typeof targetConfig.secretRef === "string"
              ? targetConfig.secretRef
              : target.kind === "nexus" && typeof targetConfig.connectionId === "string"
                ? `nexus_${targetConfig.connectionId}`
                : null,
            planId: `run:${run.id}:${trial.caseId}:1`,
          },
          returned: terminal
            ? {
                actual: trial.actual,
                passed: trial.passed,
                grades: trial.grades,
                latencyMs: trial.latencyMs,
                costUsd: trial.costUsd,
                completedAt: trial.completedAt,
                workerId: trial.workerId,
                canonicalFingerprint: typeof canonical.trialFingerprint === "string" ? canonical.trialFingerprint : null,
              }
            : null,
        });
      }
    }
    return { jobs: jobs.filter((job) => job.workerId === `runner:${runnerId}` || job.status === "queued" || job.status === "running") };
  });

  // ------------------------------------------------- public runner protocol
  app.post("/api/runners/register", async (request) => {
    const body = bodyOf(request);
    const pairingToken = str(body.pairingToken, "pairingToken", { max: 4000 })!;
    const payload = crypto.verify(pairingToken);
    if (!payload || payload.typ !== "pair") throw new SpectraError(401, "RUNNER_PAIRING_INVALID", "Pairing token is invalid or expired");
    const record = (await getData(deps, payload.wid, "runners", payload.rid)) as RunnerRecord | null;
    if (!record) throw new SpectraError(401, "RUNNER_PAIRING_INVALID", "Runner does not exist on this server");
    if (record.revokedAt || record.status === "revoked") throw new SpectraError(401, "RUNNER_REVOKED", "Runner access has been revoked");
    const tokenHash = sha256Hex(pairingToken);
    if (!record.pairingTokenHash || record.pairingTokenHash !== tokenHash) {
      throw new SpectraError(401, "RUNNER_PAIRING_INVALID", "Pairing token has already been used or was rotated");
    }
    if (!record.pairingExpiresAt || Date.parse(record.pairingExpiresAt) <= Date.now()) {
      throw new SpectraError(401, "RUNNER_PAIRING_EXPIRED", "Pairing token has expired");
    }
    // Atomically consume the pairing token so concurrent /api/runners/register calls
    // with the same token cannot both succeed.
    const consumed = await deps.store.consumePairingReplay(
      `runner-pairing:${payload.wid}:${payload.rid}`,
      tokenHash,
      record.pairingExpiresAt,
    );
    if (!consumed) {
      throw new SpectraError(401, "RUNNER_PAIRING_INVALID", "Pairing token has already been used or was rotated");
    }
    const timestamp = nowIso();
    const updated: RunnerRecord = {
      ...record,
      name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 120) : record.name,
      capabilities: body.capabilities && typeof body.capabilities === "object" && !Array.isArray(body.capabilities) ? clone(body.capabilities as Record<string, unknown>) : record.capabilities,
      status: "active",
      pairingTokenHash: null,
      pairingUsedAt: timestamp,
      lastSeenAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, payload.wid, "runners", payload.rid, updated as unknown as Record<string, unknown>);
    await deps.store.recordAudit({
      workspaceId: payload.wid,
      accountId: updated.createdBy,
      action: "runner.paired",
      targetType: "runner",
      targetId: payload.rid,
      metadata: { capabilities: updated.capabilities },
    });
    const grant = issueGrant(crypto, updated);
    return {
      runnerId: payload.rid,
      workspaceId: payload.wid,
      serverId: crypto.serverId,
      ...grant,
      leaseTtlMs: LEASE_TTL_MS,
      maxAttempts: MAX_ATTEMPTS,
    };
  });

  app.post("/api/runners/poll", async (request) => {
    const { record, workspaceId } = await authenticateRunner(request, deps, crypto);
    const tokenPayload = crypto.verify(bearer(request))!;
    if (record.status !== "active") throw new SpectraError(401, "RUNNER_NOT_PAIRED", "Runner is not active");
    const body = bodyOf(request);
    if (typeof body.runnerId === "string" && body.runnerId !== record.id) throw forbidden("Runner id does not match grant");
    const workerId = `runner:${record.id}`;
    if (typeof body.jobId === "string" && body.jobId) {
      await deps.store.heartbeatTrial(body.jobId, workerId, LEASE_TTL_MS);
    }
    // Offline recovery: leases of disconnected runners expire and are requeued
    // here (private local execution is safe to retry before result upload).
    await deps.store.expireLeases(new Date(), MAX_ATTEMPTS);
    const trial = await deps.store.claimRunnerTrial(workspaceId, record.id, workerId, LEASE_TTL_MS);
    const timestamp = nowIso();
    const updated: RunnerRecord = { ...record, lastSeenAt: timestamp, lastJobAt: trial ? timestamp : record.lastJobAt, updatedAt: timestamp };
    await putData(deps, workspaceId, "runners", record.id, updated as unknown as Record<string, unknown>);
    let job: Record<string, unknown> | null = null;
    if (trial) {
      const run = await deps.store.getRunById(trial.runId);
      if (run) {
        job = jobPayload(run as unknown as Record<string, unknown>, trial as unknown as Record<string, unknown>);
        await deps.store.appendEvent(run.id, "trial.dispatched_to_runner", { trialId: trial.id, runnerId: record.id, executionMode: "private" });
      }
    }
    return { job, leaseTtlMs: LEASE_TTL_MS, ...maybeRotateGrant(crypto, updated, tokenPayload.exp), runnerId: record.id, serverId: crypto.serverId };
  });

  app.post("/api/runners/heartbeat", async (request) => {
    const { record, workspaceId } = await authenticateRunner(request, deps, crypto);
    const tokenPayload = crypto.verify(bearer(request))!;
    const body = bodyOf(request);
    const workerId = `runner:${record.id}`;
    if (typeof body.jobId === "string" && body.jobId) await deps.store.heartbeatTrial(body.jobId, workerId, LEASE_TTL_MS);
    const timestamp = nowIso();
    const updated: RunnerRecord = { ...record, lastSeenAt: timestamp, updatedAt: timestamp };
    await putData(deps, workspaceId, "runners", record.id, updated as unknown as Record<string, unknown>);
    return { ok: true, ...maybeRotateGrant(crypto, updated, tokenPayload.exp) };
  });

  app.post("/api/runners/jobs/:trialId/result", async (request) => {
    const { record } = await authenticateRunner(request, deps, crypto);
    return completeRunnerResult(deps, crypto, record, request);
  });
}
