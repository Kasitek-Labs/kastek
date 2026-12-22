import {
  AgentServerClient,
  EnvironmentHostManager,
  PersistentServerManager,
  containerRuntimeEnvFromProcess,
  createBuiltInEnvironmentHostManager,
  createNexusPersistentServers,
  deployStoredProfile,
  deriveEnvironmentScope,
  loadHostBindings,
  loadHostCapabilities,
  loadNexusPersistentServerConfigs,
  normalizeEvaluationEnvironmentDefinition,
} from "@kasitek/evals-core";
import type {
  EnvironmentDerivedScope,
  EnvironmentLeaseRecord,
  EvaluationEnvironmentRecord,
  TrialResult,
} from "@kasitek/evals-contracts";
import type { HostExecutionAdapter } from "@kasitek/evals-host";
import { AgnoAgentOSTargetAdapter, AgentServerTargetAdapter } from "@kasitek/evals-targets";
import type { HttpTargetConfig, NexusTargetConfig, RunRecord, SafeTargetSnapshot, TrialRecord } from "./types.js";
import type { SpectraStore } from "./store/types.js";
import { SpectraEvalStoreView } from "./environment-store.js";
import type { FetchLike, LookupLike } from "./engine.js";
import {
  AgnoAgentOSInstaller,
  agnoProfileDigest,
  agnoTrialOtlpEnv,
  requireAgnoProfileConfig,
  toAgnoAgentOSConfig,
  type AgnoAgentProfileConfig,
} from "./agno.js";

export interface RunEnvironmentContext {
  runId: string;
  workspaceId: string;
  environmentId: string;
  environmentRevision?: number;
  profileId?: string;
  profileRevision?: number;
  executionId?: string;
  planId?: string;
  suiteId?: string;
  providerConnectionId?: string;
  environmentInfo?: Record<string, unknown>;
}

export interface EnvironmentTrialOptions {
  store: SpectraStore;
  workspaceId: string;
  run: RunRecord;
  trial: TrialRecord;
  context: RunEnvironmentContext;
  owner: string;
  resolveSecret?: (workspaceId: string, name: string) => Promise<string | null>;
  resolveConnection?: (workspaceId: string, connectionId: string) => Promise<{ baseUrl: string; token: string } | null>;
  issueOtlpToken?: (input: {
    workspaceId: string;
    runId: string;
    trialId: string;
    caseId: string;
    suiteId: string;
    profileId?: string;
  }) => Promise<{ token: string; authorizationHeader: string; endpoint: string } | null>
    | { token: string; authorizationHeader: string; endpoint: string }
    | null;
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  timeoutMs?: number;
}

export interface EnvironmentTrialRunInput {
  targetSnapshot: SafeTargetSnapshot;
  executionAdapter: HostExecutionAdapter;
  extraSecrets: string[];
}

export class EnvironmentRunnerError extends Error {
  constructor(message: string, readonly code: string) {
    super(message);
    this.name = "EnvironmentRunnerError";
  }
}

async function environmentRecord(
  store: SpectraStore,
  workspaceId: string,
  context: RunEnvironmentContext,
): Promise<EvaluationEnvironmentRecord> {
  const latestRecord = await store.getWorkflow(workspaceId, "environments", context.environmentId);
  if (!latestRecord) {
    throw new EnvironmentRunnerError(`evaluation environment ${context.environmentId} not found`, "ENVIRONMENT_NOT_FOUND");
  }
  const latest = { ...latestRecord.data, id: context.environmentId } as unknown as EvaluationEnvironmentRecord;
  if (latest.workspaceId !== workspaceId) {
    throw new EnvironmentRunnerError(`evaluation environment ${context.environmentId} belongs to another workspace`, "ENVIRONMENT_WORKSPACE_MISMATCH");
  }
  const revision = context.environmentRevision ?? latest.revision;
  const revisionRecord = await store.getWorkflow(workspaceId, "environment_revisions", `${context.environmentId}:${revision}`);
  const record = revisionRecord
    ? ({ ...revisionRecord.data, id: context.environmentId } as unknown as EvaluationEnvironmentRecord)
    : latest;
  if (latest.status === "archived") {
    throw new EnvironmentRunnerError(`evaluation environment ${context.environmentId} is archived`, "ENVIRONMENT_ARCHIVED");
  }
  if (latest.status === "draft" || record.status === "draft") {
    throw new EnvironmentRunnerError(`evaluation environment ${context.environmentId} is still a draft`, "ENVIRONMENT_NOT_PUBLISHED");
  }
  return {
    ...record,
    revision: Number(record.revision ?? revision),
    definition: normalizeEvaluationEnvironmentDefinition(record.definition, { workspaceId }),
    workspaceId,
  };
}

function selectCapability(
  capabilities: Awaited<ReturnType<typeof loadHostCapabilities>>,
  environment: EvaluationEnvironmentRecord,
  runnerId: string | undefined,
  workspaceId: string,
  adapterId: string,
) {
  const definition = environment.definition;
  const scoped = capabilities.filter((capability) => !capability.workspaceId || capability.workspaceId === workspaceId);
  if (runnerId) {
    const match = scoped.find((capability) => capability.runnerId === runnerId);
    if (!match) throw new EnvironmentRunnerError(`runner ${runnerId} is not declared for this workspace`, "ENV_RUNNER_NOT_FOUND");
    if (!match.available) throw new EnvironmentRunnerError(`runner ${runnerId} is unavailable`, "ENV_RUNNER_UNAVAILABLE");
    if (!match.lifecycles.includes(definition.lifecycle)) {
      throw new EnvironmentRunnerError(`runner ${runnerId} does not support lifecycle ${definition.lifecycle}`, "ENV_RUNNER_LIFECYCLE_UNSUPPORTED");
    }
    if (!match.adapters.includes(adapterId)) {
      throw new EnvironmentRunnerError(`runner ${runnerId} does not support adapter ${adapterId}`, "ENV_RUNNER_ADAPTER_UNSUPPORTED");
    }
    return match;
  }
  const compatible = scoped.filter(
    (capability) => capability.available && capability.lifecycles.includes(definition.lifecycle) && capability.adapters.includes(adapterId),
  );
  if (compatible.length === 1) return compatible[0]!;
  if (compatible.length === 0) {
    throw new EnvironmentRunnerError(`no available approved runner supports ${definition.lifecycle} / ${adapterId}`, "ENV_RUNNER_NOT_FOUND");
  }
  throw new EnvironmentRunnerError("multiple compatible runners are declared; pin environment.runnerId or a host binding", "ENV_RUNNER_AMBIGUOUS");
}

function syntheticNexusTarget(input: {
  environment: EvaluationEnvironmentRecord;
  leaseId: string;
  baseUrl: string;
  agentId: string;
  versionId: string;
  deploymentId: string;
  agentName: string;
  agentVersion?: number;
  model?: string;
  timeoutMs: number;
}): SafeTargetSnapshot {
  const config: NexusTargetConfig = {
    connectionId: input.leaseId,
    agentId: input.agentId,
    versionId: input.versionId,
    deploymentId: input.deploymentId,
    baseUrl: input.baseUrl,
    agentName: input.agentName,
    ...(input.agentVersion !== undefined ? { agentVersion: input.agentVersion } : {}),
    ...(input.model ? { model: input.model } : {}),
    timeoutMs: input.timeoutMs,
  };
  return {
    id: `environment:${input.environment.id}`,
    name: `${input.environment.definition.lifecycle} Nexus · ${input.agentName}`,
    kind: "nexus",
    config,
  };
}

function nexusExecutionAdapter(target: SafeTargetSnapshot, apiKey: string, runId: string, trialId: string): HostExecutionAdapter {
  const config = target.config as NexusTargetConfig;
  const baseAdapter = new AgentServerTargetAdapter({
    id: target.id,
    title: target.name,
    adapter: "agent-server",
    baseUrl: config.baseUrl ?? "",
    apiKey,
    agentId: config.agentId,
    deploymentId: config.deploymentId,
    ...(config.model ? { model: config.model } : {}),
    timeoutMs: config.timeoutMs ?? 120_000,
    options: {
      sessionTitle: `spectra:env:${runId}:${trialId}`,
      memoryTemporary: true,
      idempotencyKeyPrefix: `spectra:env:${runId}:${trialId}`,
      nexusVersionId: config.versionId,
      nexusConnectionId: config.connectionId,
    },
  });
  return {
    createTargetAdapter() {
      return {
        id: baseAdapter.id,
        capabilities: baseAdapter.capabilities,
        healthCheck: () => baseAdapter.healthCheck(),
        runTrial: (task: Parameters<typeof baseAdapter.runTrial>[0], context: Parameters<typeof baseAdapter.runTrial>[1]) => baseAdapter.runTrial(task, context),
      };
    },
  };
}

async function loadAgnoProfile(input: {
  store: SpectraStore;
  workspaceId: string;
  profileId: string;
  revision?: number;
}): Promise<{ profile: AgnoAgentProfileConfig; revision: number; checksum: string }> {
  const profileRecord = await input.store.getWorkflow(input.workspaceId, "profiles", input.profileId);
  if (!profileRecord) {
    throw new EnvironmentRunnerError(`agent profile ${input.profileId} was not found`, "ENV_PROFILE_NOT_FOUND");
  }
  const profileData = profileRecord.data && typeof profileRecord.data === "object"
    ? (profileRecord.data as Record<string, unknown>)
    : {};
  const latest = Number(profileData.currentRevision ?? 0);
  const revision = input.revision ?? latest;
  if (!Number.isInteger(revision) || revision < 1) {
    throw new EnvironmentRunnerError(`agent profile ${input.profileId} has no published revision`, "ENV_PROFILE_NOT_PUBLISHED");
  }
  const revisionRecord = await input.store.getWorkflow(input.workspaceId, "profile_revisions", `${input.profileId}:${revision}`);
  if (!revisionRecord) {
    throw new EnvironmentRunnerError(`agent profile ${input.profileId} revision ${revision} was not found`, "ENV_PROFILE_REVISION_NOT_FOUND");
  }
  const revisionData = revisionRecord.data && typeof revisionRecord.data === "object"
    ? (revisionRecord.data as Record<string, unknown>)
    : {};
  const draft = revisionData.draft && typeof revisionData.draft === "object" && !Array.isArray(revisionData.draft)
    ? (revisionData.draft as Record<string, unknown>)
    : {};
  if (draft.runtimeKind !== "agno") {
    throw new EnvironmentRunnerError(
      `agent profile ${input.profileId} revision ${revision} is runtimeKind ${String(draft.runtimeKind ?? "nexus")}, not agno`,
      "ENV_PROFILE_RUNTIME_MISMATCH",
    );
  }
  try {
    return {
      profile: requireAgnoProfileConfig({ ...draft, runtimeKind: "agno" }),
      revision,
      checksum: String(revisionData.checksum ?? revisionData.contentHash ?? ""),
    };
  } catch (error) {
    throw new EnvironmentRunnerError(
      `Agno profile ${input.profileId} revision ${revision} is invalid: ${error instanceof Error ? error.message : String(error)}`,
      "ENV_PROFILE_INVALID",
    );
  }
}

async function resolveAgnoProviderRuntimeEnv(input: {
  providerConnectionId?: string;
  storeView: SpectraEvalStoreView;
  resolveSecret?: (workspaceId: string, name: string) => Promise<string | null>;
  workspaceId: string;
}): Promise<{ env: Record<string, string>; secrets: string[] }> {
  if (!input.providerConnectionId) return { env: {}, secrets: [] };
  const connection = await input.storeView.getWorkspaceConnection(input.providerConnectionId);
  if (!connection) {
    throw new EnvironmentRunnerError(`provider connection ${input.providerConnectionId} not found`, "ENV_PROVIDER_CONNECTION_MISSING");
  }
  if (connection.kind !== "model-provider") {
    throw new EnvironmentRunnerError(`connection ${connection.id} is ${connection.kind}, not a model-provider`, "ENV_PROVIDER_CONNECTION_KIND");
  }
  const secretRef = connection.secretRef;
  const apiKey = secretRef && input.resolveSecret ? await input.resolveSecret(input.workspaceId, secretRef) : undefined;
  if (connection.authType !== "none" && !apiKey) {
    throw new EnvironmentRunnerError(`provider connection ${connection.id} secret ${secretRef ?? "(missing)"} could not be resolved`, "ENV_PROVIDER_SECRET_MISSING");
  }
  const env: Record<string, string> = {};
  if (apiKey) {
    env.AGNO_MODEL_API_KEY = apiKey;
    env.OPENAI_API_KEY = apiKey;
    if (connection.service === "openrouter") env.OPENROUTER_API_KEY = apiKey;
  }
  if (connection.destination) {
    env.AGNO_MODEL_BASE_URL = connection.destination;
    env.OPENAI_BASE_URL = connection.destination;
  }
  if (connection.service) env.AGNO_MODEL_PROVIDER = connection.service;
  return { env, secrets: apiKey ? [apiKey] : [] };
}

function syntheticAgnoTarget(input: {
  environment: EvaluationEnvironmentRecord;
  baseUrl: string;
  agentId: string;
  timeoutMs: number;
}): SafeTargetSnapshot {
  const config: HttpTargetConfig = {
    url: `${input.baseUrl.replace(/\/+$/, "")}/agents/${encodeURIComponent(input.agentId)}/runs`,
    method: "POST",
    requestTemplate: '{"message":"{{input}}","stream":false}',
    outputPath: "content",
    timeoutMs: input.timeoutMs,
  };
  return {
    id: `environment:${input.environment.id}`,
    name: `${input.environment.definition.lifecycle} Agno AgentOS · ${input.agentId}`,
    kind: "http-json",
    config,
  };
}

function agnoExecutionAdapter(input: {
  targetSnapshot: SafeTargetSnapshot;
  baseUrl: string;
  apiKey: string;
  agentId: string;
  runId: string;
  trialId: string;
  timeoutMs: number;
  fetchImpl?: FetchLike;
}): HostExecutionAdapter {
  return {
    createTargetAdapter() {
      return new AgnoAgentOSTargetAdapter({
        id: input.targetSnapshot.id,
        baseUrl: input.baseUrl,
        apiKey: input.apiKey,
        agentId: input.agentId,
        timeoutMs: input.timeoutMs,
        sessionIdPrefix: `spectra:env:${input.runId}:${input.trialId}`,
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl as typeof fetch } : {}),
      });
    },
  };
}

async function configureProviderForEnvironment(input: {
  client: AgentServerClient;
  providerConnectionId?: string;
  storeView: SpectraEvalStoreView;
  resolveSecret?: (workspaceId: string, name: string) => Promise<string | null>;
  workspaceId: string;
}): Promise<void> {
  if (!input.providerConnectionId) return;
  const connection = await input.storeView.getWorkspaceConnection(input.providerConnectionId);
  if (!connection) {
    throw new EnvironmentRunnerError(`provider connection ${input.providerConnectionId} not found`, "ENV_PROVIDER_CONNECTION_MISSING");
  }
  if (connection.kind !== "model-provider") {
    throw new EnvironmentRunnerError(`connection ${connection.id} is ${connection.kind}, not a model-provider`, "ENV_PROVIDER_CONNECTION_KIND");
  }
  const metadata = connection.metadata ?? {};
  const secretRef = connection.secretRef;
  const apiKey = secretRef && input.resolveSecret ? await input.resolveSecret(input.workspaceId, secretRef) : undefined;
  if (connection.authType !== "none" && !apiKey) {
    throw new EnvironmentRunnerError(`provider connection ${connection.id} secret ${secretRef ?? "(missing)"} could not be resolved`, "ENV_PROVIDER_SECRET_MISSING");
  }
  await input.client.saveProviderConfig({
    provider: connection.service,
    ...(connection.destination ? { baseUrl: connection.destination } : {}),
    ...(typeof metadata.model === "string" && metadata.model ? { model: metadata.model } : {}),
    ...(apiKey ? { apiKey } : {}),
  });
}

async function assertLeaseReady(lease: EnvironmentLeaseRecord): Promise<void> {
  if (lease.phase !== "ready" || !lease.endpoint?.baseUrl) {
    throw new EnvironmentRunnerError(`environment lease ${lease.id} did not become ready`, "ENV_LEASE_NOT_READY");
  }
}

export async function executeEnvironmentTrial(
  options: EnvironmentTrialOptions,
  runTrial: (input: EnvironmentTrialRunInput) => Promise<TrialResult>,
): Promise<{ trial: TrialResult; environmentInfo: Record<string, unknown> }> {
  const { store, workspaceId, run, trial, context } = options;
  const environment = await environmentRecord(store, workspaceId, context);
  const definition = environment.definition;
  if (definition.lifecycle === "connected") {
    throw new EnvironmentRunnerError("connected environments run through the configured target adapter", "ENV_CONNECTED_USE_TARGET");
  }
  const storeView = new SpectraEvalStoreView(store, workspaceId);
  const [capabilities, bindings] = await Promise.all([loadHostCapabilities().catch(() => []), loadHostBindings().catch(() => [])]);
  const bindingsForEnv = bindings.filter(
    (binding) => binding.environmentId === environment.id && (binding.environmentRevision === undefined || binding.environmentRevision === environment.revision),
  );
  if (bindingsForEnv.length > 1) {
    throw new EnvironmentRunnerError(`multiple host bindings match environment ${environment.id} revision ${environment.revision}`, "ENV_HOST_BINDING_AMBIGUOUS");
  }
  const binding = bindingsForEnv[0];
  if (binding?.approved === false) {
    throw new EnvironmentRunnerError(`host binding for environment ${environment.id} is not approved`, "ENV_HOST_BINDING_UNAPPROVED");
  }
  const requestedRunner = definition.lifecycle === "persistent" ? binding?.runnerId : binding?.runnerId;
  const adapterId = definition.adapter.id;
  const capability = selectCapability(capabilities, environment, requestedRunner, workspaceId, adapterId);
  if (definition.lifecycle === "persistent" && !(capability.resetModes ?? []).includes("verified-reset")) {
    throw new EnvironmentRunnerError(`runner ${capability.runnerId} cannot verify reset for persistent environments`, "ENV_RESET_UNSUPPORTED");
  }
  const scope: EnvironmentDerivedScope = deriveEnvironmentScope({
    workspaceId,
    environmentId: environment.id,
    environmentRevision: environment.revision,
    executionId: context.executionId ?? run.id,
    arm: "single",
    profileId: context.profileId ?? `target:${run.targetId}`,
    suiteId: run.suiteId,
    caseId: trial.caseId,
    repetition: 1,
  });
  const owner = options.owner;
  const timeoutMs = definition.resourceLimits?.timeoutSeconds ? definition.resourceLimits.timeoutSeconds * 1000 : (options.timeoutMs ?? 300_000);

  if (definition.lifecycle === "ephemeral") {
    const isAgno = adapterId === "agno";
    const isNexus = adapterId === "nexus-agent-server";
    if (!isAgno && !isNexus) {
      throw new EnvironmentRunnerError(
        `ephemeral adapter ${adapterId} is not supported by the hosted environment runner yet`,
        "ENV_ADAPTER_UNSUPPORTED",
      );
    }
    if (!context.profileId) {
      throw new EnvironmentRunnerError(
        `ephemeral ${isAgno ? "Agno" : "Nexus"} environments require a pinned Agent Profile revision`,
        "ENV_PROFILE_REQUIRED",
      );
    }
    const containerCommand = process.env.EVALS_CONTAINER_COMMAND?.trim() || undefined;
    let runtimeEnv: Record<string, string> | undefined;
    try {
      runtimeEnv = containerRuntimeEnvFromProcess();
    } catch (error) {
      throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "ENV_RUNTIME_ENV_INVALID");
    }
    let agnoProfile: Awaited<ReturnType<typeof loadAgnoProfile>> | undefined;
    let agnoRuntimeEnv: Record<string, string> = {};
    let agnoSecrets: string[] = [];
    let otlpToken: string | undefined;
    if (isAgno) {
      agnoProfile = await loadAgnoProfile({
        store,
        workspaceId,
        profileId: context.profileId,
        ...(context.profileRevision !== undefined ? { revision: context.profileRevision } : {}),
      });
      const provider = await resolveAgnoProviderRuntimeEnv({
        providerConnectionId: context.providerConnectionId,
        storeView,
        resolveSecret: options.resolveSecret,
        workspaceId,
      });
      agnoRuntimeEnv = {
        ...provider.env,
        AGNO_MODEL_ID: agnoProfile.profile.model.model,
        ...(provider.env.AGNO_MODEL_PROVIDER || !agnoProfile.profile.model.provider
          ? {}
          : { AGNO_MODEL_PROVIDER: agnoProfile.profile.model.provider }),
      };
      agnoSecrets = provider.secrets;
      if (options.issueOtlpToken) {
        const issued = await options.issueOtlpToken({
          workspaceId,
          runId: run.id,
          trialId: trial.id,
          caseId: trial.caseId,
          suiteId: run.suiteId,
          profileId: context.profileId,
        });
        if (issued) {
          otlpToken = issued.token;
          agnoRuntimeEnv = {
            ...agnoRuntimeEnv,
            ...agnoTrialOtlpEnv({ endpoint: issued.endpoint, token: issued.token }),
          };
        }
      }
    }
    const host = createBuiltInEnvironmentHostManager({
      store: storeView as any,
      workspaceId,
      actor: owner,
      capabilities: [capability],
      bindings: bindingsForEnv,
      runnerId: capability.runnerId,
      ...(containerCommand ? { containerCommand } : {}),
      ...(process.env.EVALS_ALLOW_UNAPPROVED_LOCAL_BUILD === "true" ? { allowUnapprovedLocalBuild: true } : {}),
      ...(runtimeEnv ? { runtimeEnv } : {}),
    });
    const lease = await host.reserve({
      environment,
      scope,
      executionId: context.executionId ?? run.id,
      jobId: trial.id,
      arm: "single",
      attempt: 1,
      owner,
    });
    let prepared: EnvironmentLeaseRecord;
    try {
      prepared = await host.prepare({
        leaseId: lease.id,
        owner,
        epoch: lease.leaseEpoch,
        environment,
        scope,
        expectedBuildDigest: definition.runtimeDigest,
        ...(isAgno && Object.keys(agnoRuntimeEnv).length > 0 ? { runtimeEnv: agnoRuntimeEnv } : {}),
      });
    } catch (error) {
      throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "ENV_PREPARE_FAILED");
    }
    try {
      await assertLeaseReady(prepared);
    } catch (error) {
      await host.cancelLease({ leaseId: prepared.id, epoch: prepared.leaseEpoch, reason: "lease endpoint not ready" }).catch(() => undefined);
      throw error;
    }
    const credentials = await host.resolveLeaseCredentials({ leaseId: prepared.id, owner, epoch: prepared.leaseEpoch }).catch(() => ({} as Record<string, string>));
    const apiKey = credentials.apiKey;
    if (!apiKey) {
      await host.cancelLease({ leaseId: prepared.id, epoch: prepared.leaseEpoch, reason: "lease credentials unavailable" }).catch(() => undefined);
      throw new EnvironmentRunnerError(
        `ephemeral ${isAgno ? "Agno" : "Nexus"} runtime did not expose scoped credentials`,
        "ENV_LEASE_CREDENTIALS_MISSING",
      );
    }
    const baseUrl = prepared.endpoint?.baseUrl;
    if (!baseUrl) {
      await host.cancelLease({ leaseId: prepared.id, epoch: prepared.leaseEpoch, reason: "ephemeral runtime endpoint missing" }).catch(() => undefined);
      throw new EnvironmentRunnerError(`ephemeral ${isAgno ? "Agno" : "Nexus"} runtime has no endpoint URL`, "ENV_ENDPOINT_MISSING");
    }
    let environmentInfo: Record<string, unknown> = {
      environmentId: environment.id,
      environmentRevision: environment.revision,
      lifecycle: definition.lifecycle,
      runtimeRef: definition.runtimeRef,
      runtimeDigest: prepared.identity?.buildDigest ?? definition.runtimeDigest,
      adapterId,
      runnerId: capability.runnerId,
      provider: prepared.provider,
      leaseId: prepared.id,
      endpoint: baseUrl,
      cleanupStatus: prepared.cleanupStatus,
      resetStatus: prepared.resetStatus,
      ...(isAgno && agnoProfile
        ? {
            profileId: context.profileId,
            profileRevision: agnoProfile.revision,
            profileChecksum: agnoProfile.checksum,
            profileDigest: agnoProfileDigest(agnoProfile.profile),
            otlpTraceInjected: Boolean(otlpToken),
          }
        : {}),
    };
    let primaryError: unknown;
    try {
      const deployed = await host.invoke({
        leaseId: prepared.id,
        owner,
        epoch: prepared.leaseEpoch,
        invoke: async () => {
          if (isAgno && agnoProfile) {
            const installer = new AgnoAgentOSInstaller({
              baseUrl,
              apiKey,
              timeoutMs: Math.min(timeoutMs, 30_000),
              ...(options.fetchImpl ? { fetchImpl: options.fetchImpl as typeof fetch } : {}),
            });
            const deployment = await installer.deploy(agnoProfile.profile).catch((error) => {
              throw new EnvironmentRunnerError(
                `Agno profile deployment failed: ${error instanceof Error ? error.message : String(error)}`,
                "ENV_PROFILE_DEPLOY_FAILED",
              );
            });
            const targetSnapshot = syntheticAgnoTarget({
              environment,
              baseUrl,
              agentId: deployment.agentId,
              timeoutMs,
            });
            const executionAdapter = agnoExecutionAdapter({
              targetSnapshot,
              baseUrl,
              apiKey,
              agentId: deployment.agentId,
              runId: run.id,
              trialId: trial.id,
              timeoutMs,
              ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
            });
            environmentInfo = {
              ...environmentInfo,
              profileId: context.profileId,
              profileRevision: agnoProfile.revision,
              profileChecksum: agnoProfile.checksum,
              profileDigest: agnoProfileDigest(agnoProfile.profile),
              deployedAgentId: deployment.agentId,
              ...(deployment.version !== undefined ? { deployedVersion: deployment.version } : {}),
              ...(deployment.changed !== undefined ? { deployedChanged: deployment.changed } : {}),
              deploymentProtocol: deployment.protocol,
            };
            const extraSecrets = [apiKey, ...agnoSecrets, ...(otlpToken ? [otlpToken] : [])];
            return await runTrial({ targetSnapshot, executionAdapter, extraSecrets });
          }
          const client = new AgentServerClient({ baseUrl, apiKey, timeoutMs: Math.min(timeoutMs, 30_000) });
          await configureProviderForEnvironment({
            client,
            providerConnectionId: context.providerConnectionId,
            storeView,
            resolveSecret: options.resolveSecret,
            workspaceId,
          });
          const artifactStub = { get: async () => Buffer.alloc(0) } as any;
          const deployment = await deployStoredProfile(storeView as any, artifactStub, context.profileId!, {
            revision: context.profileRevision,
            connectionId: prepared.id,
            connection: {
              id: prepared.id,
              label: `ephemeral:${prepared.id.slice(0, 8)}`,
              baseUrl,
              apiKey,
              authType: "apiKey",
              createdAt: prepared.acquiredAt,
              updatedAt: prepared.updatedAt,
            },
          });
          const targetSnapshot = syntheticNexusTarget({
            environment,
            leaseId: prepared.id,
            baseUrl,
            agentId: deployment.deployment.agentId,
            versionId: deployment.deployment.versionId ?? "",
            deploymentId: deployment.deployment.deploymentId ?? "",
            agentName: deployment.deployment.agentId,
            ...(deployment.deployment.version !== undefined ? { agentVersion: deployment.deployment.version } : {}),
            timeoutMs,
          });
          const executionAdapter = nexusExecutionAdapter(targetSnapshot, apiKey, run.id, trial.id);
          environmentInfo = {
            ...environmentInfo,
            profileId: context.profileId,
            profileRevision: deployment.deployment.revision,
            profileChecksum: deployment.deployment.contentHash,
            deployedAgentId: deployment.deployment.agentId,
            deployedVersionId: deployment.deployment.versionId,
            deployedDeploymentId: deployment.deployment.deploymentId,
            deployedVersion: deployment.deployment.version,
          };
          return await runTrial({ targetSnapshot, executionAdapter, extraSecrets: [apiKey] });
        },
      });
      let released: EnvironmentLeaseRecord;
      try {
        const result = await host.release({
          leaseId: prepared.id,
          owner,
          epoch: prepared.leaseEpoch,
          details: { profileId: context.profileId, suiteId: run.suiteId, trialId: trial.id },
        });
        released = result.lease;
      } catch (error) {
        throw new EnvironmentRunnerError(
          error instanceof Error ? error.message : String(error),
          "ENV_CLEANUP_FAILED",
        );
      }
      environmentInfo = {
        ...environmentInfo,
        cleanupStatus: released.cleanupStatus,
        resetStatus: released.resetStatus,
      };
      return { trial: deployed, environmentInfo };
    } catch (error) {
      primaryError = error;
      throw error;
    } finally {
      const latest = await storeView.getEnvironmentLease(prepared.id).catch(() => undefined);
      if (latest && latest.phase !== "released" && latest.phase !== "failed") {
        try {
          await host.release({ leaseId: prepared.id, owner, epoch: latest.leaseEpoch, details: { profileId: context.profileId, suiteId: run.suiteId } });
        } catch (releaseError) {
          if (!primaryError) throw releaseError;
          // Preserve the invocation failure while recording the cleanup failure in the lease/quarantine.
        }
      }
    }
  }

  // ---------------------------------------------------------- persistent
  if (adapterId !== "nexus-agent-server") {
    throw new EnvironmentRunnerError(`persistent adapter ${adapterId} is not supported by the Nexus environment runner`, "ENV_ADAPTER_UNSUPPORTED");
  }
  if (!context.profileId) {
    throw new EnvironmentRunnerError("persistent Nexus environments require a pinned Agent Profile revision", "ENV_PROFILE_REQUIRED");
  }
  const configs = await loadNexusPersistentServerConfigs().catch((error) => {
    throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "PERSISTENT_CONFIG_INVALID");
  });
  const matching = configs.find((config) =>
    (binding?.persistentServerId && config.serverId === binding.persistentServerId) ||
    (definition.connectionRef && config.connectionRef === definition.connectionRef) ||
    (definition.runtimeRef && config.runtimeRef === definition.runtimeRef) ||
    config.serverId === environment.id ||
    config.serverId === binding?.runnerId,
  );
  if (!matching) {
    throw new EnvironmentRunnerError(
      `persistent environment ${environment.id} has no matching registered test-only server in EVALS_PERSISTENT_SERVERS_FILE`,
      "PERSISTENT_SERVER_NOT_FOUND",
    );
  }
  if (definition.runtimeDigest && matching.runtimeDigest && definition.runtimeDigest !== matching.runtimeDigest) {
    throw new EnvironmentRunnerError(`persistent server ${matching.serverId} runtime digest does not match environment pin`, "PERSISTENT_BUILD_MISMATCH");
  }
  const entries = createNexusPersistentServers({
    configs: [matching],
    resolveSecret: async (ref) => {
      if (ref.startsWith("env:")) return process.env[ref.slice(4)];
      if (ref.startsWith("connection:")) {
        const resolved = await options.resolveConnection?.(workspaceId, ref.slice("connection:".length));
        return resolved?.token;
      }
      return undefined;
    },
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
  });
  const entry = entries[0];
  if (!entry) throw new EnvironmentRunnerError("persistent server configuration did not produce a driver", "PERSISTENT_CONFIG_INVALID");
  const manager = new PersistentServerManager({ store: storeView as any, workspaceId });
  try {
    await manager.register(entry.registration, entry.driver);
  } catch (error) {
    throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "PERSISTENT_REGISTER_FAILED");
  }
  let lease: EnvironmentLeaseRecord;
  try {
    lease = await manager.acquireLease({
      serverId: matching.serverId,
      scope,
      executionId: context.executionId ?? run.id,
      jobId: trial.id,
      arm: "single",
      attempt: 1,
      owner,
    });
  } catch (error) {
    throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "PERSISTENT_ACQUIRE_FAILED");
  }
  let prepared: EnvironmentLeaseRecord;
  try {
    prepared = await manager.prepareTrial({ leaseId: lease.id, owner, epoch: lease.leaseEpoch, driver: entry.driver, ...(entry.seed ? { seed: entry.seed } : {}) });
  } catch (error) {
    throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "PERSISTENT_PREPARE_FAILED");
  }
  const resolvedTarget = await entry.driver.resolveTarget?.({ serverId: matching.serverId, scopeId: lease.scopeId, namespace: lease.scopeId });
  if (!resolvedTarget?.baseUrl || !resolvedTarget.apiKey) {
    await manager.releaseLease({ leaseId: prepared.id, owner, epoch: prepared.leaseEpoch }).catch(() => undefined);
    throw new EnvironmentRunnerError("persistent Nexus server credentials could not be resolved", "PERSISTENT_CREDENTIAL_MISSING");
  }
  const baseUrl = resolvedTarget.baseUrl.replace(/\/+$/, "");
  const apiKey = resolvedTarget.apiKey;
  let environmentInfo: Record<string, unknown> = {
    environmentId: environment.id,
    environmentRevision: environment.revision,
    lifecycle: definition.lifecycle,
    runtimeRef: matching.runtimeRef ?? definition.runtimeRef,
    runtimeDigest: matching.runtimeDigest ?? definition.runtimeDigest,
    adapterId,
    runnerId: capability.runnerId,
    provider: `persistent:${matching.serverId}`,
    leaseId: prepared.id,
    endpoint: baseUrl,
    cleanupStatus: prepared.cleanupStatus,
    resetStatus: prepared.resetStatus,
  };
  let primaryError: unknown;
  try {
    const client = new AgentServerClient({ baseUrl, apiKey, timeoutMs: Math.min(timeoutMs, 30_000) });
    await configureProviderForEnvironment({
      client,
      providerConnectionId: context.providerConnectionId,
      storeView,
      resolveSecret: options.resolveSecret,
      workspaceId,
    });
    const artifactStub = { get: async () => Buffer.alloc(0) } as any;
    const deployment = await deployStoredProfile(storeView as any, artifactStub, context.profileId, {
      revision: context.profileRevision,
      connectionId: prepared.id,
      connection: {
        id: prepared.id,
        label: `persistent:${prepared.id.slice(0, 8)}`,
        baseUrl,
        apiKey,
        authType: "apiKey",
        createdAt: prepared.acquiredAt,
        updatedAt: prepared.updatedAt,
      },
    }).catch((error) => {
      throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "ENV_PROFILE_DEPLOY_FAILED");
    });
    const targetSnapshot = syntheticNexusTarget({
      environment,
      leaseId: prepared.id,
      baseUrl,
      agentId: deployment.deployment.agentId,
      versionId: deployment.deployment.versionId ?? "",
      deploymentId: deployment.deployment.deploymentId ?? "",
      agentName: deployment.deployment.agentId,
      ...(deployment.deployment.version !== undefined ? { agentVersion: deployment.deployment.version } : {}),
      timeoutMs,
    });
    environmentInfo = {
      ...environmentInfo,
      profileId: context.profileId,
      profileRevision: deployment.deployment.revision,
      profileChecksum: deployment.deployment.contentHash,
      deployedAgentId: deployment.deployment.agentId,
      deployedVersionId: deployment.deployment.versionId,
      deployedDeploymentId: deployment.deployment.deploymentId,
      deployedVersion: deployment.deployment.version,
    };
    const executionAdapter = nexusExecutionAdapter(targetSnapshot, apiKey, run.id, trial.id);
    const result = await runTrial({ targetSnapshot, executionAdapter, extraSecrets: [apiKey] });
    try {
      const finished = await manager.finishTrial({ leaseId: prepared.id, owner, epoch: prepared.leaseEpoch, driver: entry.driver });
      environmentInfo = { ...environmentInfo, cleanupStatus: finished.cleanupStatus, resetStatus: finished.resetStatus };
    } catch (error) {
      throw new EnvironmentRunnerError(error instanceof Error ? error.message : String(error), "ENV_RESET_FAILED");
    }
    return { trial: result, environmentInfo };
  } catch (error) {
    primaryError = error;
    throw error;
  } finally {
    if (primaryError && prepared.resetStatus !== "failed") {
      const latest = await storeView.getEnvironmentLease(prepared.id).catch(() => undefined);
      if (latest && latest.phase !== "released" && latest.phase !== "failed") {
        await manager.finishTrial({ leaseId: prepared.id, owner, epoch: latest.leaseEpoch, driver: entry.driver }).catch(() => undefined);
      }
    }
  }
}

export async function readRunEnvironmentContext(store: SpectraStore, workspaceId: string, runId: string): Promise<RunEnvironmentContext | null> {
  const record = await store.getWorkflow(workspaceId, "run_environments", runId);
  if (!record) return null;
  const data = record.data && typeof record.data === "object" ? (record.data as Record<string, unknown>) : {};
  if (typeof data.environmentId !== "string" || !data.environmentId) return null;
  return {
    runId,
    workspaceId,
    environmentId: data.environmentId,
    ...(typeof data.environmentRevision === "number" ? { environmentRevision: data.environmentRevision } : {}),
    ...(typeof data.profileId === "string" ? { profileId: data.profileId } : {}),
    ...(typeof data.profileRevision === "number" ? { profileRevision: data.profileRevision } : {}),
    ...(typeof data.executionId === "string" ? { executionId: data.executionId } : {}),
    ...(typeof data.planId === "string" ? { planId: data.planId } : {}),
    ...(typeof data.suiteId === "string" ? { suiteId: data.suiteId } : {}),
    ...(typeof data.providerConnectionId === "string" ? { providerConnectionId: data.providerConnectionId } : {}),
    ...(data.environmentInfo && typeof data.environmentInfo === "object" ? { environmentInfo: data.environmentInfo as Record<string, unknown> } : {}),
  };
}

export async function writeRunEnvironmentInfo(
  store: SpectraStore,
  workspaceId: string,
  context: RunEnvironmentContext,
  environmentInfo: Record<string, unknown>,
): Promise<void> {
  await store.putWorkflow(workspaceId, "run_environments", context.runId, {
    ...context,
    environmentInfo,
    updatedAt: new Date().toISOString(),
  });
}
