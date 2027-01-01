import { randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import {
  HostTargetExecutionError,
  canonicalTrialFingerprint,
  compileHostedPlan,
  createSpectraEvidenceV1,
  executeHostedTrial,
  hostedTrialOutcome,
  sha256Json,
  type HostExecutionAdapter,
  type HostRuntimeOptions,
} from "@kasitek/evals-host";
import { AgentServerTargetAdapter } from "@kasitek/evals-targets";
import type { JudgeOptions, RubricJudgeProvider, TargetAdapter } from "@kasitek/evals-contracts";
import {
  EnvironmentRunnerError,
  executeEnvironmentTrial,
  readRunEnvironmentContext,
  writeRunEnvironmentInfo,
} from "./environment-runner.js";
import { executeRuntimeCliTrial } from "./runtime-cli-target.js";
import { decryptSecret, sha256Hex } from "./crypto.js";
import {
  TargetExecutionError,
  assertNetworkAllowed,
  compareRunToBaseline,
  validateTargetConfig,
  validateTargetUrl,
  type FetchLike,
  type LookupLike,
  type TargetPolicy,
} from "./engine.js";
import type { BillingClient } from "@kasitek-labs/server-support/billing-client";
import {
  chargeTrialWithWallet,
  graderOperationReference,
  recoverSpectraBillingOperations,
  resolveGraderCostProvenance,
  resolveTargetCostProvenance,
  spectraMarkupBps,
  type SpectraCostProvenance,
} from "./billing.js";
import type { EvidenceStore } from "./evidence.js";
import type { SpectraStore } from "./store/types.js";
import type { ArtifactRecord, HttpTargetConfig, NexusTargetConfig, RunRecord, RuntimeCliTargetConfig, SafeTargetSnapshot, TrialBillingProvenance, TrialRecord } from "./types.js";
import { sanitizeTrialEvidence } from "./run-evidence.js";
import { compileNativeTrialPlan, executeCanonicalTrial, nativeTrialOutcome } from "./native/execution.js";
import { recheckRunReadiness } from "./native/service.js";
import { DEFAULT_WORKER_CAPACITY, MAX_WORKER_CAPACITY, type SpectraManagedGraderConfig } from "./config.js";
import { NATIVE_AGENT_SERVER_CAPABILITIES } from "./native/readiness.js";
import {
  compileCanonicalHostedPlan,
  createManagedGraderProvider,
  managedGraderKeysForTask,
  taskHasManagedRubricGraders,
} from "./managed-grader.js";
import {
  ProductTelemetryClient,
  bucketCaseCount,
  bucketDurationMs,
  bucketTrialCount,
  classifyModelFamily,
  sanitizeTelemetryError,
} from "@kasitek-labs/server-support/product-telemetry";

export interface WorkerOptions {
  store: SpectraStore;
  workerId?: string;
  policy: TargetPolicy;
  resolveSecret?: (workspaceId: string, name: string) => Promise<string | null>;
  /** Resolve an authorized workspace agent-server connection at dispatch time. */
  resolveConnection?: (workspaceId: string, connectionId: string) => Promise<{ baseUrl: string; token: string } | null>;
  /** Resolve a short-lived per-trial OTLP scope token; the endpoint is absolute and host-reachable. */
  resolveOtlpToken?: (input: {
    workspaceId: string;
    runId: string;
    trialId: string;
    caseId: string;
    suiteId: string;
    profileId?: string;
  }) => Promise<{ token: string; authorizationHeader: string; endpoint: string } | null>
    | { token: string; authorizationHeader: string; endpoint: string }
    | null;
  evidenceStore?: EvidenceStore;
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  leaseMs?: number;
  maxAttempts?: number;
  productTelemetry?: ProductTelemetryClient;
  billing?: BillingClient | null;
  markupBps?: number;
  /** Server-side bounded Spectra-managed rubric grader configuration. */
  managedGrader?: SpectraManagedGraderConfig | null;
}

/** Resolve an authorized workspace agent-server connection at dispatch time. */
export async function resolveAgentConnectionCredential(
  store: SpectraStore,
  secretKey: Buffer | null,
  workspaceId: string,
  connectionId: string,
): Promise<{ baseUrl: string; token: string } | null> {
  if (!secretKey) return null;
  const record = await store.getWorkflow(workspaceId, "agent_connections", connectionId);
  if (!record) return null;
  const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : {};
  const baseUrl = typeof data.baseUrl === "string" ? data.baseUrl.replace(/\/+$/, "") : "";
  const encrypted = typeof data.encryptedApiKey === "string" ? data.encryptedApiKey : "";
  if (!baseUrl || !encrypted) return null;
  try {
    return { baseUrl, token: decryptSecret(encrypted, secretKey) };
  } catch {
    return null;
  }
}

export interface WorkerLoopOptions extends WorkerOptions {
  /** Maximum trials this worker process may execute concurrently. */
  capacity?: number;
  pollIntervalMs?: number;
  leaseSweepIntervalMs?: number;
  /** Return false while draining so workers finish in-flight work and claim nothing new. */
  isClaimingEnabled?: () => boolean;
}

export function targetSnapshotForRun(target: SafeTargetSnapshot): SafeTargetSnapshot {
  // Snapshots only ever contain validated, non-secret config. Strip anything
  // unknown so future fields cannot leak credentials into run history.
  const { id, name, kind, config } = target;
  if (kind === "http-json") {
    const safe = validateTargetConfig("http-json", config) as HttpTargetConfig;
    return { id, name, kind, config: safe };
  }
  if (kind === "nexus") {
    const safe = validateTargetConfig("nexus", config) as NexusTargetConfig;
    return { id, name, kind, config: safe };
  }
  if (kind === "codex" || kind === "opencode") {
    return { id, name, kind, config: validateTargetConfig(kind, config) };
  }
  return { id, name, kind, config: validateTargetConfig("fixture", config) };
}

function evidenceDocumentFor(
  run: RunRecord,
  trials: TrialRecord[],
  events: unknown[],
  baselineRun: RunRecord | null,
  baselineTrials: TrialRecord[],
) {
  const comparison = baselineRun ? compareRunToBaseline(run, trials, baselineRun, baselineTrials) : null;
  return createSpectraEvidenceV1({
    exportedAt: new Date().toISOString(),
    run,
    trials,
    events,
    comparison,
  });
}

const evidenceCreationInFlight = new Map<string, Promise<ArtifactRecord>>();

export async function createRunEvidence(
  store: SpectraStore,
  evidenceStore: EvidenceStore,
  workspaceId: string,
  runId: string,
): Promise<ArtifactRecord> {
  const key = `${workspaceId}:${runId}`;
  const inFlight = evidenceCreationInFlight.get(key);
  if (inFlight) return inFlight;
  const creation = (async () => {
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw new Error("Run not found while creating evidence");
    const name = `run-${run.id}-evidence.json`;
    const existing = (await store.listArtifacts(workspaceId, runId)).find((artifact) => artifact.name === name);
    if (existing) return existing;
    const trials = (await store.getTrials(runId)).map((trial) => sanitizeTrialEvidence(trial));
    const events = await store.listEvents(runId, 0);
    let baselineRun: RunRecord | null = null;
    let baselineTrials: TrialRecord[] = [];
    if (run.baselineRunId) {
      baselineRun = await store.getRun(workspaceId, run.baselineRunId);
      if (baselineRun) baselineTrials = await store.getTrials(baselineRun.id);
    }
    const document = evidenceDocumentFor(run, trials, events, baselineRun, baselineTrials);
    const body = JSON.stringify(document, null, 2);
    const written = await evidenceStore.write(workspaceId, body, "application/json");
    return store.createArtifact({
      workspaceId,
      runId,
      name,
      contentType: "application/json",
      sha256: sha256Hex(body),
      storageKey: written.storageKey,
      sizeBytes: written.sizeBytes,
    });
  })().finally(() => {
    evidenceCreationInFlight.delete(key);
  });
  evidenceCreationInFlight.set(key, creation);
  return creation;
}

async function resolveTargetSecret(run: RunRecord, options: WorkerOptions): Promise<string | undefined> {
  if (run.targetSnapshot.kind !== "http-json") return undefined;
  const config = run.targetSnapshot.config as HttpTargetConfig;
  if (!config.secretRef) return undefined;
  if (!options.resolveSecret) {
    throw new TargetExecutionError("secret_unavailable", "Workspace secret could not be resolved");
  }
  const value = await options.resolveSecret(run.workspaceId, config.secretRef);
  if (!value) throw new TargetExecutionError("secret_unavailable", `Workspace secret "${config.secretRef}" is missing`);
  return value;
}

function hostedSuiteForRun(run: RunRecord) {
  return {
    id: run.suiteSnapshot.id,
    name: run.suiteSnapshot.name,
    version: run.suiteSnapshot.version,
    cases: run.suiteSnapshot.cases,
  };
}

function taskForTrial(run: RunRecord, trial: TrialRecord) {
  return run.suiteSnapshot.tasks?.find((entry) => entry.id === trial.caseId);
}

function trialGraderTypes(run: RunRecord, trial: TrialRecord): string[] {
  const task = taskForTrial(run, trial);
  const fromTask = (task?.graders ?? [])
    .map((grader) => (grader && typeof grader === "object" && typeof (grader as { type?: unknown }).type === "string"
      ? String((grader as { type: string }).type)
      : "unknown"));
  if (fromTask.length > 0) return fromTask;
  return [trial.grader?.type ?? "equals"];
}

function upsertTrialBilling(trialBilling: TrialBillingProvenance[], summary: TrialBillingProvenance): void {
  const existing = trialBilling.findIndex(
    (entry) => entry.operationKind === summary.operationKind && entry.reference === summary.reference,
  );
  if (existing >= 0) trialBilling[existing] = summary;
  else trialBilling.push(summary);
}

function assertTrialGraderFunding(
  run: RunRecord,
  trial: TrialRecord,
  trialBilling: TrialBillingProvenance[],
  options: WorkerOptions,
): void {
  const task = taskForTrial(run, trial);
  const types = trialGraderTypes(run, trial);
  let hasManagedRubric = false;
  for (const type of types) {
    if (type === "llm_rubric") {
      hasManagedRubric = true;
      if (!options.managedGrader) {
        throw new TargetExecutionError(
          "grader_funding_unresolved",
          `Grader "llm_rubric" requires a configured Spectra managed grader provider`,
        );
      }
      if (!options.billing) {
        throw new TargetExecutionError(
          "billing_unavailable",
          "Spectra managed grader requires the Billing service; refusing unmetered grading",
        );
      }
      continue;
    }
    const provenance = resolveGraderCostProvenance({ graderType: type });
    if (provenance.fundingSource === "unresolved") {
      throw new TargetExecutionError(
        "grader_funding_unresolved",
        `Grader "${type}" requires a managed model provider that Spectra does not configure`,
      );
    }
  }
  if (hasManagedRubric) {
    const keys = managedGraderKeysForTask(task);
    for (const key of keys.length > 0 ? keys : ["primary"]) {
      const provenance = resolveGraderCostProvenance({ graderType: "llm_rubric", managed: true });
      upsertTrialBilling(trialBilling, {
        operationKind: "grader",
        fundingSource: provenance.fundingSource,
        chargeOwner: provenance.chargeOwner,
        credentialSource: provenance.credentialSource,
        basis: provenance.basis,
        reference: graderOperationReference(run.id, trial.id, key),
        status: "pending",
      });
    }
    return;
  }
  const provenance = resolveGraderCostProvenance({ graderType: types[0] });
  const reference = graderOperationReference(run.id, trial.id);
  upsertTrialBilling(trialBilling, {
    operationKind: "grader",
    fundingSource: provenance.fundingSource,
    chargeOwner: provenance.chargeOwner,
    credentialSource: provenance.credentialSource,
    basis: provenance.basis,
    reference,
    status: "not_billable",
  });
}

function externalExecutionReference(execution: unknown): string | undefined {
  const external = (execution as { externalExecution?: { sessionId?: string; runIds?: string[] } } | null)?.externalExecution;
  const runId = external?.runIds?.filter((value) => typeof value === "string" && value.length > 0).slice(-1)[0];
  if (runId) return `nexus:run:${runId}`;
  if (external?.sessionId) return `nexus:session:${external.sessionId}`;
  return undefined;
}

function shouldRecheckNativeRun(run: RunRecord): boolean {
  return run.targetSnapshot.kind === "nexus";
}

function classifyWorkerError(error: unknown, code: string): "setup" | "infrastructure" | "agent" {
  if (
    code === "nexus_connection_unavailable" ||
    code === "nexus_destination_blocked" ||
    code === "nexus_execution_failed" ||
    code.startsWith("ENV_RUNNER_")
  ) {
    return "infrastructure";
  }
  return "setup";
}

/**
 * Claim and execute at most one trial through the canonical engine. Returns
 * true when a trial was claimed. External HTTP targets mark the dispatch
 * before the outbound request so a lease expiry after an uncertain write fails
 * closed instead of replaying it.
 */
export async function runWorkerOnce(options: WorkerOptions): Promise<boolean> {
  const { store, policy } = options;
  const workerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const leaseMs = options.leaseMs ?? 30_000;
  if (options.billing) {
    await recoverSpectraBillingOperations({ store, billing: options.billing, limit: 20 }).catch(() => undefined);
  }
  const trial = await store.claimNextTrial(workerId, leaseMs);
  if (!trial) return false;
  const run = await store.getRunById(trial.runId);
  if (!run) return true;
  if (run.status === "cancelled") {
    await store.completeTrial({
      trialId: trial.id,
      workerId,
      status: "error",
      actual: null,
      grades: [],
      passed: false,
      latencyMs: 0,
      costUsd: 0,
      error: "Run cancelled",
      completedAt: new Date().toISOString(),
    }).catch(() => undefined);
    return true;
  }
  const heartbeatIntervalMs = Math.max(50, Math.floor(leaseMs / 3));
  const heartbeat = setInterval(() => {
    void store.heartbeatTrial(trial.id, workerId, leaseMs).catch(() => undefined);
  }, heartbeatIntervalMs);
  heartbeat.unref?.();
  const trialBilling: TrialBillingProvenance[] = [];
  const onBilling = (summary: TrialBillingProvenance): void => {
    const index = trialBilling.findIndex(
      (entry) => entry.operationKind === summary.operationKind && entry.reference === summary.reference,
    );
    if (index >= 0) trialBilling[index] = summary;
    else trialBilling.push(summary);
  };
  try {
    const workspace = await store.getWorkspace(run.workspaceId);
    const runMaxCostUsd = workspace?.limits.maxCostUsd ?? 0;
    const billingTenantId = options.billing
      ? await store.getBillingTenantId(run.workspaceId)
      : run.workspaceId;
    const trialTask = taskForTrial(run, trial);
    const needsManagedGrader = taskHasManagedRubricGraders(trialTask);
    assertTrialGraderFunding(run, trial, trialBilling, options);
    let managedProvider: RubricJudgeProvider | undefined;
    let judgeOptions: JudgeOptions | undefined;
    if (needsManagedGrader) {
      if (!options.managedGrader || !options.billing) {
        throw new TargetExecutionError(
          !options.managedGrader ? "grader_funding_unresolved" : "billing_unavailable",
          !options.managedGrader
            ? "Grader \"llm_rubric\" requires a configured Spectra managed grader provider"
            : "Spectra managed grader requires the Billing service; refusing unmetered grading",
        );
      }
      managedProvider = createManagedGraderProvider({
        config: options.managedGrader,
        store,
        billing: options.billing,
        markupBps: options.markupBps ?? spectraMarkupBps(),
        tenantId: billingTenantId,
        workspaceId: run.workspaceId,
        runId: run.id,
        trialId: trial.id,
        keys: managedGraderKeysForTask(trialTask),
        ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
        onBilling,
      });
      judgeOptions = { retries: 0, timeoutMs: options.managedGrader.timeoutMs };
    }
    if (run.targetSnapshot.kind === "http-json") {
      // Mark before dispatch: an expired lease from here on becomes a manual
      // retry rather than an automatic duplicate external write.
      await store.markDispatchAttempted(trial.id, workerId);
    }
    const runEnvironment = await readRunEnvironmentContext(store, run.workspaceId, run.id);
    if (runEnvironment) {
      const environmentRecord = await store.getWorkflow(run.workspaceId, "environments", runEnvironment.environmentId);
      const environmentDefinition = environmentRecord && typeof environmentRecord.data === "object"
        ? (environmentRecord.data as Record<string, unknown>).definition as Record<string, unknown> | undefined
        : undefined;
      const environmentLifecycle = environmentDefinition && typeof environmentDefinition.lifecycle === "string"
        ? environmentDefinition.lifecycle
        : undefined;
      if (environmentLifecycle && environmentLifecycle !== "connected") {
        await store.markDispatchAttempted(trial.id, workerId);
        let compiledForEnvironment: ReturnType<typeof compileHostedPlan> | undefined;
        const environmentProvenance: SpectraCostProvenance = {
          operation: "target",
          fundingSource: runEnvironment.providerConnectionId ? "customer_byok" : "external",
          chargeOwner: "none",
          credentialSource: runEnvironment.providerConnectionId
            ? "workspace_provider_secret"
            : "environment_runtime_credential",
          basis: "environment_provider_resolved_outside_spectra_wallet",
        };
        const { result: environmentResult } = await chargeTrialWithWallet({
          store,
          billing: options.billing ?? null,
          markupBps: options.markupBps ?? spectraMarkupBps(),
          tenantId: billingTenantId,
          workspaceId: run.workspaceId,
          runId: run.id,
          trialId: trial.id,
          targetKind: run.targetSnapshot.kind,
          provenance: environmentProvenance,
          runMaxCostUsd,
          currentRunCostUsd: run.costUsd,
          onBilling,
          execute: async () => {
            const value = await executeEnvironmentTrial(
              {
                store,
                workspaceId: run.workspaceId,
                run,
                trial,
                context: runEnvironment,
                owner: workerId,
                ...(options.resolveSecret ? { resolveSecret: options.resolveSecret } : {}),
                ...(options.resolveConnection ? { resolveConnection: options.resolveConnection } : {}),
                ...(options.resolveOtlpToken ? { issueOtlpToken: options.resolveOtlpToken } : {}),
                ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
                ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
                ...(managedProvider && trialTask
                  ? { task: trialTask as unknown as Record<string, unknown>, rubricJudge: managedProvider }
                  : {}),
                ...(judgeOptions ? { judgeOptions } : {}),
                timeoutMs: policy.timeoutMs,
              },
              async ({ targetSnapshot, executionAdapter, extraSecrets }) => {
                const suite = hostedSuiteForRun(run);
                const planId = `run:${run.id}:${trial.caseId}:1`;
                const compiled = managedProvider
                  ? compileCanonicalHostedPlan({
                      run,
                      targetSnapshot,
                      planId,
                      now: run.startedAt ?? run.createdAt,
                      managedGrader: true,
                    })
                  : compileHostedPlan({
                      suite,
                      target: targetSnapshot as any,
                      planId,
                      now: run.startedAt ?? run.createdAt,
                    });
                compiledForEnvironment = compiled;
                if (!compiled.ok || !compiled.plan) {
                  throw new TargetExecutionError(
                    "worker_error",
                    `Plan compilation failed: ${compiled.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; ")}`,
                  );
                }
                const runtime: HostRuntimeOptions = {
                  storage: { recordTrial() {} },
                  network: {
                    policy,
                    fetch: options.fetchImpl ?? fetch,
                    lookup: options.lookupImpl ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true })),
                  },
                  credentials: { async resolve() { return null; } },
                  execution: executionAdapter,
                  ...(managedProvider ? { rubricJudge: managedProvider } : {}),
                  ...(judgeOptions ? { judgeOptions } : {}),
                };
                return await executeHostedTrial(runtime, {
                  plan: compiled.plan,
                  runId: run.id,
                  suite,
                  target: targetSnapshot as any,
                  taskId: trial.caseId,
                  trial: 1,
                  now: () => new Date().toISOString(),
                  ...(extraSecrets.length > 0 ? { redaction: { extraSecrets } } : {}),
                });
              },
            );
            return { result: value, reportedCostUsd: hostedTrialOutcome(value.trial).costUsd };
          },
        });
        const outcome = hostedTrialOutcome(environmentResult.trial);
        const canonical = environmentResult.trial;
        const trialFingerprint = canonicalTrialFingerprint(canonical);
        const compiled = compiledForEnvironment;
        const completed = await store.completeTrial({
          trialId: trial.id,
          workerId,
          status: outcome.status,
          actual: outcome.actual,
          grades: outcome.grades,
          passed: outcome.passed,
          latencyMs: outcome.latencyMs,
          costUsd: outcome.costUsd,
          error: outcome.error,
          completedAt: new Date().toISOString(),
          canonical: {
            engineVersion: "0.2.0",
            planId: compiled?.plan?.planId ?? `run:${run.id}:${trial.caseId}:1`,
            planDigest: compiled?.plan ? compiled.plan.digest ?? sha256Json(compiled.plan as never) : sha256Json({ runId: run.id, trialId: trial.id }),
            suiteHash: compiled?.plan?.suiteHash ?? sha256Json(hostedSuiteForRun(run) as never),
            trialFingerprint,
            score: outcome.score,
            passAtK: null,
            verdict: outcome.status,
            trial: canonical,
          },
          billing: trialBilling,
        });
        await store.putWorkflow(run.workspaceId, "trial_environments", trial.id, {
          trialId: trial.id,
          runId: run.id,
          ...environmentResult.environmentInfo,
          capturedAt: new Date().toISOString(),
        });
        await writeRunEnvironmentInfo(store, run.workspaceId, runEnvironment, environmentResult.environmentInfo);
        await persistEvidenceIfTerminal(completed.run, options);
        return true;
      }
    }
    if (run.targetSnapshot.kind === "codex" || run.targetSnapshot.kind === "opencode") {
      await store.markDispatchAttempted(trial.id, workerId);
      const cliConfig = run.targetSnapshot.config as RuntimeCliTargetConfig;
      const cliProvenance = resolveTargetCostProvenance({
        kind: run.targetSnapshot.kind,
        credentialSource: cliConfig.options?.hostAuthSeed === true ? "host_auth_seed" : "host_runtime_env",
      });
      const { result: cli } = await chargeTrialWithWallet({
        store,
        billing: options.billing ?? null,
        markupBps: options.markupBps ?? spectraMarkupBps(),
        tenantId: billingTenantId,
        workspaceId: run.workspaceId,
        runId: run.id,
        trialId: trial.id,
        targetKind: run.targetSnapshot.kind,
        provenance: cliProvenance,
        runMaxCostUsd,
        currentRunCostUsd: run.costUsd,
        onBilling,
        execute: async () => {
          const value = await executeRuntimeCliTrial({
            run,
            trial,
            config: run.targetSnapshot.config as import("./types.js").RuntimeCliTargetConfig,
            policy,
            ...(managedProvider && trialTask
              ? { task: trialTask as unknown as Record<string, unknown>, rubricJudge: managedProvider }
              : {}),
            ...(judgeOptions ? { judgeOptions } : {}),
          });
          return { result: value, reportedCostUsd: hostedTrialOutcome(value.trial).costUsd };
        },
      });
      const outcome = hostedTrialOutcome(cli.trial);
      const trialFingerprint = canonicalTrialFingerprint(cli.trial);
      const completed = await store.completeTrial({
        trialId: trial.id,
        workerId,
        status: outcome.status,
        actual: outcome.actual,
        grades: outcome.grades,
        passed: outcome.passed,
        latencyMs: outcome.latencyMs,
        costUsd: outcome.costUsd,
        error: outcome.error,
        completedAt: new Date().toISOString(),
        canonical: {
          engineVersion: "0.2.0",
          planId: `run:${run.id}:${trial.caseId}:1`,
          planDigest: sha256Json({ runId: run.id, trialId: trial.id, target: run.targetSnapshot } as never),
          suiteHash: sha256Json(hostedSuiteForRun(run) as never),
          trialFingerprint,
          score: outcome.score,
          passAtK: null,
          verdict: outcome.status,
          trial: cli.trial,
        },
        billing: trialBilling,
      });
      await store.putWorkflow(run.workspaceId, "trial_runtime_targets", trial.id, {
        trialId: trial.id,
        runId: run.id,
        ...cli.runtimeInfo,
        capturedAt: new Date().toISOString(),
      });
      await persistEvidenceIfTerminal(completed.run, options);
      return true;
    }
    if (run.targetSnapshot.kind === "nexus") {
      const config = run.targetSnapshot.config as NexusTargetConfig;
      if (!options.resolveConnection) {
        throw new TargetExecutionError("nexus_connection_resolver_unavailable", "Nexus connection resolution is not configured on this worker");
      }
      if (shouldRecheckNativeRun(run)) {
        const { recheck } = await recheckRunReadiness({
          store,
          secretKey: null,
          workspaceId: run.workspaceId,
          run,
          target: run.targetSnapshot,
          checkedAt: new Date().toISOString(),
          resolveConnection: options.resolveConnection,
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl as typeof fetch } : {}),
          managedGrader: Boolean(options.managedGrader),
        });
        await store.setRunExecutionRecheck(run.workspaceId, run.id, recheck);
        if (recheck.status !== "ready") {
          const code = recheck.status === "changed" ? "readiness_changed" : "readiness_blocked";
          const reasons = recheck.reasons.length > 0
            ? recheck.reasons
            : [{ code: "READINESS_BLOCKED", message: "Readiness changed before execution" }];
          const message = reasons.map((reason) => `${reason.code}: ${reason.message}`).join("; ");
          const completed = await store.completeTrial({
            trialId: trial.id,
            workerId,
            status: "error",
            actual: null,
            grades: [],
            passed: false,
            latencyMs: 0,
            costUsd: 0,
            error: `${code}: ${message}`.slice(0, 400),
            completedAt: new Date().toISOString(),
            errorKind: "setup",
            setupError: {
              code,
              status: recheck.status,
              reasons,
              checkedAt: recheck.checkedAt ?? new Date().toISOString(),
              ...(recheck.deployment ? { deployment: recheck.deployment } : {}),
            },
            billing: trialBilling,
          });
          await persistEvidenceIfTerminal(completed.run, options);
          return true;
        }
      }
      const connection = await options.resolveConnection(run.workspaceId, config.connectionId);
      if (!connection || !connection.baseUrl || !connection.token) {
        throw new TargetExecutionError(
          "nexus_connection_unavailable",
          `Authorized agent-server connection ${config.connectionId} is missing, revoked or has no stored credential`,
        );
      }
      try {
        validateTargetUrl(connection.baseUrl, { allowHttpTargets: policy.allowHttpTargets, allowPrivateTargets: policy.allowPrivateTargets });
        await assertNetworkAllowed(
          new URL(connection.baseUrl),
          { allowPrivateTargets: policy.allowPrivateTargets },
          options.lookupImpl ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true })),
        );
      } catch (error) {
        throw new TargetExecutionError(
          "nexus_destination_blocked",
          error instanceof Error ? error.message : "Nexus connection destination is blocked by outbound policy",
        );
      }
      const nexusSecret = connection.token;
      const baseAdapter = new AgentServerTargetAdapter({
        id: run.targetSnapshot.id,
        title: run.targetSnapshot.name,
        adapter: "agent-server",
        baseUrl: connection.baseUrl,
        apiKey: connection.token,
        agentId: config.agentId,
        deploymentId: config.deploymentId,
        ...(config.model ? { model: config.model } : {}),
        timeoutMs: config.timeoutMs ?? Math.max(120_000, policy.timeoutMs),
        options: {
          sessionTitle: `spectra:trial:${run.id}:${trial.id}`,
          memoryTemporary: true,
          idempotencyKeyPrefix: `spectra:trial:${run.id}:${trial.id}`,
          nexusVersionId: config.versionId,
          nexusConnectionId: config.connectionId,
        },
      });
      let adapterFailure: string | undefined;
      const nativeAdapter: TargetAdapter = {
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
      const planId = `run:${run.id}:${trial.caseId}:1`;
      const { compiled, target: canonicalTarget } = compileNativeTrialPlan({
        suite: run.suiteSnapshot,
        target: run.targetSnapshot,
        planId,
        now: run.startedAt ?? run.createdAt,
        taskId: trial.caseId,
        capabilities: {
          ...NATIVE_AGENT_SERVER_CAPABILITIES,
          ...(options.managedGrader ? { judge: true } : {}),
        },
      });
      if (!compiled.ok || !compiled.plan) {
        throw new TargetExecutionError(
          "worker_error",
          `Plan compilation failed: ${compiled.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; ")}`,
        );
      }
      // Creating a Nexus session/run can trigger real external side effects;
      // mark dispatch before any outbound evaluation request.
      await store.markDispatchAttempted(trial.id, workerId);
      const nexusProvenance = resolveTargetCostProvenance({
        kind: "nexus",
        credentialSource: "agent_server_connection",
      });
      const { result: canonical } = await chargeTrialWithWallet({
        store,
        billing: options.billing ?? null,
        markupBps: options.markupBps ?? spectraMarkupBps(),
        tenantId: billingTenantId,
        workspaceId: run.workspaceId,
        runId: run.id,
        trialId: trial.id,
        targetKind: run.targetSnapshot.kind,
        provenance: nexusProvenance,
        runMaxCostUsd,
        currentRunCostUsd: run.costUsd,
        onBilling,
        execute: async () => {
          const value = await executeCanonicalTrial({
            plan: compiled.plan!,
            runId: run.id,
            target: canonicalTarget,
            targetAdapter: nativeAdapter,
            taskId: trial.caseId,
            trial: 1,
            now: () => new Date().toISOString(),
            extraSecrets: [nexusSecret],
            ...(managedProvider ? { rubricJudge: managedProvider } : {}),
            ...(judgeOptions ? { judgeOptions } : {}),
          });
          return {
            result: value,
            reportedCostUsd: value.execution.metrics.costUsd ?? 0,
            upstreamChargeReference: externalExecutionReference(value.execution),
          };
        },
      });
      const outcome = nativeTrialOutcome(canonical, adapterFailure);
      const trialFingerprint = canonicalTrialFingerprint(canonical);
      const completed = await store.completeTrial({
        trialId: trial.id,
        workerId,
        status: outcome.status,
        actual: outcome.actual,
        grades: outcome.grades,
        passed: outcome.passed,
        latencyMs: outcome.latencyMs,
        costUsd: outcome.costUsd,
        error: outcome.error,
        completedAt: new Date().toISOString(),
        canonical: {
          engineVersion: "0.2.0",
          planId: compiled.plan.planId,
          planDigest: compiled.plan.digest ?? sha256Json(compiled.plan as never),
          suiteHash: compiled.plan.suiteHash,
          trialFingerprint,
          score: outcome.score,
          passAtK: null,
          verdict: outcome.status,
          trial: canonical,
        },
        ...(outcome.errorKind ? { errorKind: outcome.errorKind } : {}),
        billing: trialBilling,
      });
      await persistEvidenceIfTerminal(completed.run, options);
      return true;
    }
    const secret = await resolveTargetSecret(run, options);
    const suite = hostedSuiteForRun(run);
    const planId = `run:${run.id}:${trial.caseId}:1`;
    const compiled = managedProvider
      ? compileCanonicalHostedPlan({
          run,
          targetSnapshot: run.targetSnapshot,
          planId,
          now: run.startedAt ?? run.createdAt,
          managedGrader: true,
        })
      : compileHostedPlan({
          suite,
          target: run.targetSnapshot as any,
          planId,
          now: run.startedAt ?? run.createdAt,
        });
    if (!compiled.ok || !compiled.plan) {
      throw new TargetExecutionError(
        "worker_error",
        `Plan compilation failed: ${compiled.blockers.map((blocker) => `${blocker.code}: ${blocker.message}`).join("; ")}`,
      );
    }
    const secretRef = run.targetSnapshot.kind === "http-json"
      ? (run.targetSnapshot.config as HttpTargetConfig).secretRef
      : undefined;
    const runtime: HostRuntimeOptions = {
      storage: { recordTrial() {} },
      network: {
        policy,
        fetch: options.fetchImpl ?? fetch,
        lookup: options.lookupImpl ?? (async (hostname) => lookup(hostname, { all: true, verbatim: true })),
      },
      credentials: {
        async resolve(reference) {
          if (secretRef && reference === secretRef && secret !== undefined) return secret;
          return null;
        },
      },
      ...(managedProvider ? { rubricJudge: managedProvider } : {}),
      ...(judgeOptions ? { judgeOptions } : {}),
    };
    const extraSecrets = [secret].filter((value): value is string => typeof value === "string" && value.length > 0);
    const httpCredentialSource = run.targetSnapshot.kind === "http-json" && (run.targetSnapshot.config as HttpTargetConfig).secretRef
      ? "workspace_secret_ref"
      : "target_headers";
    const hostedProvenance = resolveTargetCostProvenance({
      kind: run.targetSnapshot.kind,
      credentialSource: httpCredentialSource,
    });
    if (managedProvider && run.targetSnapshot.kind !== "http-json") {
      await store.markDispatchAttempted(trial.id, workerId);
    }
    const { result: canonical } = await chargeTrialWithWallet({
      store,
      billing: options.billing ?? null,
      markupBps: options.markupBps ?? spectraMarkupBps(),
      tenantId: billingTenantId,
      workspaceId: run.workspaceId,
      runId: run.id,
      trialId: trial.id,
      targetKind: run.targetSnapshot.kind,
      provenance: hostedProvenance,
      runMaxCostUsd,
      currentRunCostUsd: run.costUsd,
      onBilling,
      execute: async () => {
        const value = await executeHostedTrial(runtime, {
          plan: compiled.plan!,
          runId: run.id,
          suite,
          target: run.targetSnapshot as any,
          taskId: trial.caseId,
          trial: 1,
          now: () => new Date().toISOString(),
          ...(extraSecrets.length > 0 ? { redaction: { extraSecrets } } : {}),
        });
        return { result: value, reportedCostUsd: hostedTrialOutcome(value).costUsd };
      },
    });
    const outcome = hostedTrialOutcome(canonical);
    const trialFingerprint = canonicalTrialFingerprint(canonical);
    const completed = await store.completeTrial({
      trialId: trial.id,
      workerId,
      status: outcome.status,
      actual: outcome.actual,
      grades: outcome.grades,
      passed: outcome.passed,
      latencyMs: outcome.latencyMs,
      costUsd: outcome.costUsd,
      error: outcome.error,
      completedAt: new Date().toISOString(),
      canonical: {
        engineVersion: "0.2.0",
        planId: compiled.plan.planId,
        planDigest: compiled.plan.digest ?? sha256Json(compiled.plan as never),
        suiteHash: compiled.plan.suiteHash,
        trialFingerprint,
        score: outcome.score,
        passAtK: null,
        verdict: outcome.status,
        trial: canonical,
      },
      billing: trialBilling,
    });
    await persistEvidenceIfTerminal(completed.run, options);
  } catch (error) {
    const known = error instanceof HostTargetExecutionError || error instanceof TargetExecutionError || error instanceof EnvironmentRunnerError;
    const code = known ? error.code : "worker_error";
    const message = known ? error.message : "Trial execution failed";
    const errorKind = classifyWorkerError(error, code);
    try {
      const completed = await store.completeTrial({
        trialId: trial.id,
        workerId,
        status: "error",
        actual: null,
        grades: [],
        passed: false,
        latencyMs: 0,
        costUsd: 0,
        error: `${code}: ${message}`.slice(0, 400),
        completedAt: new Date().toISOString(),
        errorKind,
        ...(errorKind === "setup" ? { setupError: { code, message } } : {}),
        ...(trialBilling.length > 0 ? { billing: trialBilling } : {}),
      });
      await persistEvidenceIfTerminal(completed.run, options);
    } catch {
      // Lease lost or run cancelled while executing; the sweep finalises state.
    }
  } finally {
    clearInterval(heartbeat);
  }
  return true;
}

async function persistEvidenceIfTerminal(run: RunRecord, options: WorkerOptions): Promise<void> {
  if (run.status !== "completed" && run.status !== "failed") return;
  if (options.productTelemetry) {
    const startMs = run.startedAt ? new Date(run.startedAt).getTime() : new Date(run.createdAt).getTime();
    const endMs = run.completedAt ? new Date(run.completedAt).getTime() : Date.now();
    const model =
      run.targetSnapshot.kind === "nexus"
        ? (run.targetSnapshot.config as NexusTargetConfig).model
        : undefined;
    const allPassed = run.status === "completed" && run.passedCases === run.totalCases;
    void options.productTelemetry.emit("eval.run.completed", {
      adapter: run.targetSnapshot.kind,
      ...(model ? { modelFamily: classifyModelFamily(model) } : {}),
      caseCountBucket: bucketCaseCount(run.totalCases),
      trialCountBucket: bucketTrialCount(run.completedCases),
      durationBucket: bucketDurationMs(Math.max(0, endMs - startMs)),
      verdict: run.status === "failed" ? "error" : allPassed ? "passing" : "failing",
      success: allPassed,
      usesAtifV2: run.targetSnapshot.kind === "nexus",
      usesPrivateRunner: run.executionMode === "private",
      ...(Number.isFinite(run.costUsd) && run.costUsd >= 0 ? { costUsd: run.costUsd } : {}),
      ...(run.error
        ? {
            errorCode: "internal",
            errorStage: "adapter",
            ...sanitizeTelemetryError(run.error),
          }
        : {}),
    });
  }
  if (!options.evidenceStore) return;
  try {
    await createRunEvidence(options.store, options.evidenceStore, run.workspaceId, run.id);
  } catch {
    // Evidence export is regenerable through the API; never fail a trial for it.
  }
}

export interface WorkerLoop {
  stop(): Promise<void>;
}

export function startWorkerLoop(options: WorkerLoopOptions): WorkerLoop {
  const capacity = options.capacity ?? DEFAULT_WORKER_CAPACITY;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_WORKER_CAPACITY) {
    throw new Error(`Worker capacity must be an integer between 1 and ${MAX_WORKER_CAPACITY}`);
  }
  const pollIntervalMs = options.pollIntervalMs ?? 250;
  const leaseSweepIntervalMs = options.leaseSweepIntervalMs ?? 5_000;
  const maxAttempts = options.maxAttempts ?? 3;
  const baseWorkerId = options.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const laneWorkerIds = Array.from({ length: capacity }, (_, index) =>
    capacity === 1 ? baseWorkerId : `${baseWorkerId}-lane-${index + 1}`,
  );
  let stopped = false;
  let lastSweep = 0;
  let sweepInFlight: Promise<void> | null = null;
  const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
  const claimingEnabled = () => !options.isClaimingEnabled || options.isClaimingEnabled();

  const maybeSweep = async () => {
    if (sweepInFlight) return sweepInFlight;
    const now = Date.now();
    if (now - lastSweep < leaseSweepIntervalMs) return;
    lastSweep = now;
    sweepInFlight = options.store.expireLeases(new Date(now), maxAttempts)
      .then(() => undefined)
      .catch(() => undefined)
      .finally(() => {
        sweepInFlight = null;
      });
    return sweepInFlight;
  };

  const lane = async (laneWorkerId: string) => {
    while (!stopped) {
      try {
        if (claimingEnabled()) {
          await maybeSweep();
          if (!stopped && claimingEnabled()) {
            const claimed = await runWorkerOnce({ ...options, workerId: laneWorkerId });
            if (claimed) continue;
          }
        }
      } catch {
        // Transient store failures should not kill the worker lane.
      }
      if (stopped) break;
      await wait(pollIntervalMs);
    }
  };

  const current = Promise.all(laneWorkerIds.map((laneWorkerId) => lane(laneWorkerId))).then(() => undefined);
  return {
    async stop() {
      stopped = true;
      await current;
    },
  };
}

export { compareRunToBaseline };
