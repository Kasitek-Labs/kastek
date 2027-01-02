import { AgentServerClient, sha256Json } from "@kasitek/evals-core";
import type { PlanSelection, SuiteSpec } from "@kasitek/evals-contracts";
import { decryptSecret } from "../crypto.js";
import type { SpectraStore } from "../store/types.js";
import type {
  AdmissionResult,
  CanonicalTask,
  DeploymentIdentity,
  NexusTargetConfig,
  PinnedResources,
  ReadinessResult,
  RunRecord,
  SuiteCase,
  SuiteRequirement,
  TargetRecord,
} from "../types.js";
import { canonicalSuiteSpec } from "./requirements.js";
import {
  NATIVE_AGENT_SERVER_CAPABILITIES,
  admitSuiteSelection,
  evaluateSuiteReadiness,
  inspectAgentServerDeployment,
  type AgentDeploymentInspection,
} from "./readiness.js";

export interface NativeSuiteInput {
  id: string;
  name: string;
  description?: string;
  requirements?: SuiteRequirement[];
  tasks?: CanonicalTask[];
  cases?: SuiteCase[];
}

export function nativeSuiteSpecFor(suite: NativeSuiteInput): SuiteSpec {
  return canonicalSuiteSpec({
    id: suite.id,
    name: suite.name,
    ...(suite.description ? { description: suite.description } : {}),
    requirements: suite.requirements ?? [],
    ...(suite.tasks && suite.tasks.length > 0 ? { tasks: suite.tasks } : {}),
    cases: suite.cases ?? [],
  }) as unknown as SuiteSpec;
}

function unresolvedInspection(input: {
  connectionId: string;
  agentId: string;
  versionId: string;
  deploymentId: string;
  code: string;
  reason: string;
}): AgentDeploymentInspection {
  const observedAt = new Date().toISOString();
  const deployment: DeploymentIdentity = {
    connectionId: input.connectionId,
    agentId: input.agentId,
    versionId: input.versionId,
    deploymentId: input.deploymentId,
  };
  return {
    deployment,
    resolution: { resolved: false, code: input.code, reason: input.reason },
    tools: [],
    knowledge: [],
    knowledgeBindingsVerified: false,
    approvalPolicies: [],
    approvalPoliciesVerified: false,
    builtinTools: [],
    capabilities: { ...NATIVE_AGENT_SERVER_CAPABILITIES },
    warnings: [{ code: input.code, message: input.reason }],
    unverified: [{ code: input.code, message: input.reason }],
    limitations: [],
    observedAt,
  };
}

async function resolveConnectionCredential(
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

type ConnectionResolver = (
  workspaceId: string,
  connectionId: string,
) => Promise<{ baseUrl: string; token: string } | null>;

/**
 * The shared AgentServerClient uses the global fetch. Keep inspection on the
 * same injectable fetch implementation as the rest of the API so outbound
 * readiness checks obey the configured transport and remain testable.
 */
function agentServerClient(input: {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}): AgentServerClient {
  const client = new AgentServerClient({
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
  });
  if (!input.fetchImpl) return client;
  const fetchImpl = input.fetchImpl;
  const timeoutMs = input.timeoutMs ?? 30_000;
  const baseUrl = client.baseUrl;
  const headers = { authorization: `Bearer ${input.apiKey}` };
  const request = async (path: string, init: RequestInit = {}) => {
    const response = await fetchImpl(new URL(path, baseUrl), {
      ...init,
      headers: {
        ...headers,
        ...(init.body ? { "content-type": "application/json" } : {}),
        ...init.headers,
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let payload: unknown = text;
    try {
      payload = text ? JSON.parse(text) : {};
    } catch {
      // Plain text response.
    }
    if (!response.ok) {
      const object = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
      const error = object.error && typeof object.error === "object" ? (object.error as Record<string, unknown>) : {};
      const message =
        typeof error.message === "string" && error.message.trim()
          ? error.message.trim()
          : `HTTP ${response.status}`;
      throw new Error(`Agent server ${path}: ${message}`);
    }
    return { response, payload };
  };
  (client as unknown as { request: typeof request }).request = request;
  return client;
}

export async function inspectNexusTarget(input: {
  store: SpectraStore;
  secretKey: Buffer | null;
  workspaceId: string;
  target: TargetRecord;
  observedAt?: string;
  resolveConnection?: ConnectionResolver;
  fetchImpl?: typeof fetch;
}): Promise<AgentDeploymentInspection> {
  const config = input.target.config as NexusTargetConfig;
  const connection = input.resolveConnection
    ? await input.resolveConnection(input.workspaceId, config.connectionId)
    : await resolveConnectionCredential(
        input.store,
        input.secretKey,
        input.workspaceId,
        config.connectionId,
      );
  if (!connection || !connection.baseUrl || !connection.token) {
    return unresolvedInspection({
      connectionId: config.connectionId,
      agentId: config.agentId,
      versionId: config.versionId,
      deploymentId: config.deploymentId,
      code: "CONNECTION_UNAVAILABLE",
      reason: `Authorized agent-server connection ${config.connectionId} is missing, revoked or has no stored credential.`,
    });
  }
  return inspectAgentServerDeployment({
    client: agentServerClient({
      baseUrl: connection.baseUrl,
      apiKey: connection.token,
      ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    }),
    connectionId: config.connectionId,
    agentId: config.agentId,
    versionId: config.versionId,
    deploymentId: config.deploymentId,
    capabilities: { ...NATIVE_AGENT_SERVER_CAPABILITIES },
    ...(input.observedAt ? { observedAt: input.observedAt } : {}),
  });
}

export async function inspectTarget(input: {
  store: SpectraStore;
  secretKey: Buffer | null;
  workspaceId: string;
  target: TargetRecord;
  observedAt?: string;
  resolveConnection?: ConnectionResolver;
  fetchImpl?: typeof fetch;
}): Promise<AgentDeploymentInspection> {
  if (input.target.kind !== "nexus") {
    return unresolvedInspection({
      connectionId: "",
      agentId: "",
      versionId: "",
      deploymentId: "",
      code: "TARGET_NOT_NATIVE",
      reason: `Target kind "${input.target.kind}" is not a native Agent Server deployment.`,
    });
  }
  return inspectNexusTarget(input);
}

export function resourcesSnapshotForInspection(inspection: AgentDeploymentInspection): Record<string, unknown> {
  return {
    deployment: inspection.deployment,
    resolution: inspection.resolution,
    tools: inspection.tools,
    knowledge: inspection.knowledge,
    knowledgeBindingsVerified: inspection.knowledgeBindingsVerified,
    approvalPolicies: inspection.approvalPolicies,
    approvalPoliciesVerified: inspection.approvalPoliciesVerified,
    builtinTools: inspection.builtinTools,
    capabilities: inspection.capabilities,
    limitations: inspection.limitations,
    warnings: inspection.warnings,
    unverified: inspection.unverified,
    observedAt: inspection.observedAt,
  };
}

export function pinnedResourcesForInspection(inspection: AgentDeploymentInspection): PinnedResources {
  return {
    deployment: inspection.deployment,
    resources: resourcesSnapshotForInspection(inspection),
    observedAt: inspection.observedAt,
    ...(inspection.limitations.length > 0 ? { limitations: inspection.limitations } : {}),
  };
}

export function resourcesDigestForInspection(inspection: AgentDeploymentInspection): string {
  return sha256Json(resourcesSnapshotForInspection(inspection) as never);
}

export async function evaluateTargetReadiness(input: {
  store: SpectraStore;
  secretKey: Buffer | null;
  workspaceId: string;
  suite: NativeSuiteInput;
  suiteVersion?: number;
  target: TargetRecord;
  selection?: PlanSelection;
  observedAt?: string;
  resolveConnection?: ConnectionResolver;
  fetchImpl?: typeof fetch;
  /** Advertise the managed async rubric judge capability only when configured server-side. */
  managedGrader?: boolean;
}): Promise<{ readiness: ReadinessResult; inspection: AgentDeploymentInspection }> {
  const inspection = await inspectTarget({
    store: input.store,
    secretKey: input.secretKey,
    workspaceId: input.workspaceId,
    target: input.target,
    ...(input.observedAt ? { observedAt: input.observedAt } : {}),
    ...(input.resolveConnection ? { resolveConnection: input.resolveConnection } : {}),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
  });
  const suite = nativeSuiteSpecFor(input.suite);
  const readiness = evaluateSuiteReadiness({
    suite,
    ...(input.suiteVersion !== undefined ? { suiteVersion: input.suiteVersion } : {}),
    targetId: input.target.id,
    inspection,
    ...(input.selection ? { selection: input.selection } : {}),
    capabilities: {
      ...NATIVE_AGENT_SERVER_CAPABILITIES,
      ...(input.managedGrader ? { judge: true } : {}),
    },
    ...(input.observedAt ? { observedAt: input.observedAt } : {}),
  });
  return { readiness, inspection };
}

export function admitReadiness(input: {
  suite: NativeSuiteInput;
  readiness: ReadinessResult;
  selection?: PlanSelection;
  allowPartial?: boolean;
}): AdmissionResult {
  return admitSuiteSelection({
    suite: nativeSuiteSpecFor(input.suite),
    readiness: input.readiness,
    ...(input.selection ? { selection: input.selection } : {}),
    allowPartial: input.allowPartial === true,
  });
}

export function suiteRequiresNativeAdmission(suite: NativeSuiteInput): boolean {
  if ((suite.requirements?.length ?? 0) > 0) return true;
  return (suite.tasks ?? []).some((task) => {
    const refs = Array.isArray(task.requirementIds) ? task.requirementIds : Array.isArray(task.requirementRefs) ? task.requirementRefs : [];
    if (refs.length > 0) return true;
    if ((task.turns?.length ?? 0) > 1) return true;
    if ((task.graders?.length ?? 0) > 1) return true;
    return false;
  });
}

export interface WorkerRecheckResult {
  checkedAt: string;
  status: "ready" | "blocked" | "changed";
  reasons: Array<{ code: string; message: string }>;
  deployment?: DeploymentIdentity;
  resources?: Record<string, unknown>;
}

function stableResourcesSnapshot(snapshot: Record<string, unknown> | undefined): Record<string, unknown> | null {
  if (!snapshot) return null;
  const { observedAt: _observedAt, ...rest } = snapshot;
  return rest;
}

export async function recheckRunReadiness(input: {
  store: SpectraStore;
  secretKey: Buffer | null;
  workspaceId: string;
  run: RunRecord;
  target: Pick<TargetRecord, "id" | "name" | "kind" | "config">;
  checkedAt?: string;
  resolveConnection?: ConnectionResolver;
  fetchImpl?: typeof fetch;
  managedGrader?: boolean;
}): Promise<{ recheck: WorkerRecheckResult; inspection?: AgentDeploymentInspection; readiness?: ReadinessResult }> {
  const checkedAt = input.checkedAt ?? new Date().toISOString();
  const suite = input.run.suiteSnapshot;
  const executionIds = input.run.executedTaskIds ?? (suite.tasks ?? []).map((task) => task.id);
  const selection: PlanSelection = { taskIds: executionIds };
  const { readiness, inspection } = await evaluateTargetReadiness({
    store: input.store,
    secretKey: input.secretKey,
    workspaceId: input.workspaceId,
    suite,
    suiteVersion: input.run.suiteVersion,
    target: input.target as TargetRecord,
    selection,
    observedAt: checkedAt,
    ...(input.resolveConnection ? { resolveConnection: input.resolveConnection } : {}),
    ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
    ...(input.managedGrader ? { managedGrader: true } : {}),
  });
  const reasons: Array<{ code: string; message: string }> = [];
  const pinned = input.run.pinnedResources;
  const pinnedDeployment = pinned?.deployment;
  const currentDeployment = inspection.deployment;
  const currentResources = resourcesSnapshotForInspection(inspection);
  let resourcesChanged = false;
  const pinnedResources = stableResourcesSnapshot(pinned?.resources);
  if (pinnedResources) {
    const currentStable = stableResourcesSnapshot(currentResources);
    if (sha256Json(currentStable as never) !== sha256Json(pinnedResources as never)) {
      resourcesChanged = true;
      reasons.push({
        code: "RESOURCES_CHANGED",
        message: "The deployed agent resources changed after the run was admitted.",
      });
    }
  }
  if (pinnedDeployment) {
    if (
      pinnedDeployment.versionId &&
      currentDeployment.versionId &&
      pinnedDeployment.versionId !== currentDeployment.versionId
    ) {
      reasons.push({
        code: "DEPLOYMENT_VERSION_CHANGED",
        message: `Pinned version ${pinnedDeployment.versionId} no longer matches current version ${currentDeployment.versionId}.`,
      });
    }
    if (
      pinnedDeployment.deploymentId &&
      currentDeployment.deploymentId &&
      pinnedDeployment.deploymentId !== currentDeployment.deploymentId
    ) {
      reasons.push({
        code: "DEPLOYMENT_CHANGED",
        message: `Pinned deployment ${pinnedDeployment.deploymentId} no longer matches current deployment ${currentDeployment.deploymentId}.`,
      });
    }
    if (
      pinnedDeployment.configHash &&
      currentDeployment.configHash &&
      pinnedDeployment.configHash !== currentDeployment.configHash
    ) {
      reasons.push({
        code: "DEPLOYMENT_CONFIG_CHANGED",
        message: "The deployed agent configuration changed after the run was admitted.",
      });
    }
  }
  const blockedTaskIds = readiness.tasks.filter((task) => task.status !== "ready").map((task) => task.taskId);
  if (blockedTaskIds.length > 0 || readiness.status !== "ready") {
    for (const blocker of readiness.blockers) {
      reasons.push({
        code: blocker.code,
        message: blocker.message,
      });
    }
    if (readiness.blockers.length === 0 && blockedTaskIds.length > 0) {
      reasons.push({
        code: "READINESS_BLOCKED",
        message: `Tasks are no longer ready: ${blockedTaskIds.join(", ")}.`,
      });
    }
  }
  if (!inspection.resolution.resolved && reasons.length === 0) {
    reasons.push({
      code: inspection.resolution.code ?? "DEPLOYMENT_UNRESOLVED",
      message: `Deployment could not be resolved: ${inspection.resolution.reason ?? "unknown reason"}.`,
    });
  }
  const deploymentChanged = Boolean(
    pinned &&
      (pinned.deployment.versionId !== currentDeployment.versionId ||
        pinned.deployment.deploymentId !== currentDeployment.deploymentId ||
        pinned.deployment.configHash !== currentDeployment.configHash),
  );
  const status: WorkerRecheckResult["status"] = reasons.length > 0
    ? deploymentChanged || resourcesChanged
      ? "changed"
      : "blocked"
    : "ready";
  return {
    recheck: {
      checkedAt,
      status,
      reasons,
      deployment: currentDeployment,
      resources: currentResources,
    },
    inspection,
    readiness,
  };
}
