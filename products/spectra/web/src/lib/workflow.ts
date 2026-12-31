import {
  DirectError,
  directApi,
  directDownloadBlob,
  directRequest,
  type DirectRequestOptions,
} from "./direct";
import {
  ApiError,
  managedApi,
  managedDownloadBlob,
} from "./managed";
import type {
  AuditEvent,
  Baseline,
  BaselineResolution,
  CapturePreview,
  ConnectionsOverview,
  DatasetPreview,
  DirectConnection,
  EnvironmentLeaseRecord,
  EnvironmentQuarantineRecord,
  EvaluationEnvironmentPreview,
  EvaluationEnvironmentRecord,
  Grader,
  JsonObject,
  PlanPreviewResult,
  ReadinessBlocker,
  ReadinessResult,
  ResourceEntry,
  RequirementReadiness,
  SuiteRequirement,
  SuiteRequirementKind,
  TargetResources,
  TaskReadiness,
  SuiteCase,
  SuiteInput,
  SuitePreviewResult,
  WorkflowSuite,
  WorkflowSuiteCase,
  WorkflowSuiteRevision,
  PrivateRunnerRecord,
  ProfileKnowledgeDocument,
  ProfilePreflight,
  ProfileRevisionRecord,
  ProviderCatalogue,
  ProviderCatalogueModel,
  ProviderCatalogueModels,
  ProviderConnectionRecord,
  ToolCatalogue,
  ToolCatalogueEntry,
  Run,
  TrustCheckResult,
  WorkflowCapture,
  WorkflowDataset,
  WorkflowExecution,
  WorkflowFreshness,
  WorkflowGrader,
  WorkflowMcpConnection,
  WorkflowPlan,
  WorkflowPreset,
  WorkflowProfile,
  WorkflowProfileDetail,
  WorkflowRegression,
  WorkflowBaseline,
  WorkflowBaselineEvent,
  WorkflowBaselineHistory,
  WorkflowTarget,
  WorkflowTargetTestResult,
  WorkflowTool,
  WorkflowWebSearchProvider,
  WorkflowWebSearchSettings,
} from "./types";
import {
  normalizeEnvironmentLease,
  normalizeEnvironmentPreview,
  normalizeEnvironmentQuarantine,
  normalizeEnvironmentRecord,
} from "./environments";
import {
  connectionAgentRecord,
  normalizeConnectionAgentsResponse,
  normalizeInstallDestinations,
  normalizeInstallPreview,
  normalizeProfileInstallation,
  normalizeProfileInstallations,
  type ConnectionAgentsResponse,
  type InstallDestination,
  type InstallPreview,
  type ProfileInstallation,
} from "./profile-install";

export type WorkflowMode = "managed" | "direct";

export class WorkflowUnsupportedError extends Error {
  code = "UNSUPPORTED";
  replacement?: string;
  constructor(message: string, replacement?: string) {
    super(message);
    this.name = "WorkflowUnsupportedError";
    this.replacement = replacement;
  }
}

export interface WorkflowCapabilities {
  profiles: boolean;
  profileEdit: boolean;
  planEdit: boolean;
  planRunnerAssignment: boolean;
  datasets: boolean;
  datasetPin: boolean;
  graders: boolean;
  targetTrust: boolean;
  targetLiveTest: boolean;
  triage: boolean;
  regressionSync: boolean;
  captures: boolean;
  captureReview: boolean;
  hostedConnections: boolean;
  agentServerConnections: boolean;
  profileInstall: boolean;
  privateRunners: boolean;
  oauth: "managed-replacement" | "direct-agent";
  preflightRequiresConnection: boolean;
  restoreProfileToDraft: boolean;
  suiteEdit: boolean;
  suiteMultiTurn: boolean;
  suiteDelete: boolean;
  suiteRevert: boolean;
  suitePreview: boolean;
}

export interface WorkflowProfileFilters {
  includeArchived?: boolean;
  lifecycle?: string;
  suiteId?: string;
  planId?: string;
  baselineStatus?: string;
  q?: string;
}

export interface ProfileValidationResult {
  ok: boolean;
  draft?: JsonObject;
  issues: Array<{ path: string; message: string }>;
}

export interface WorkflowDatasetRevisionGroup {
  name: string;
  versions: Array<{ id: string; version: string; createdAt?: string; digest?: string; rowCount?: number; pinned?: boolean }>;
}

export interface DirectCapturePreviewInput {
  runId: string;
  caseId?: string;
  taskId?: string;
  trial?: number;
}

export interface DirectCaptureCreateInput extends DirectCapturePreviewInput {
  suitePath: string;
  newTaskId: string;
  title?: string;
  expected?: string;
}

export interface WorkflowClient {
  mode: WorkflowMode;
  sourceKey: string;
  capabilities: WorkflowCapabilities;
  newProfileTemplate(id?: string): JsonObject;
  profileDraftPlaceholder(): string;

  listProfiles(filters?: WorkflowProfileFilters, signal?: AbortSignal): Promise<WorkflowProfile[]>;
  getProfile(id: string, signal?: AbortSignal): Promise<WorkflowProfileDetail>;
  validateProfile(draft: unknown): Promise<ProfileValidationResult>;
  createProfile(input: { draft: JsonObject; id?: string; publish?: boolean }): Promise<{ id: string }>;
  uploadProfileDocument(input: { filename: string; mimeType: string; bytes: ArrayBuffer }): Promise<ProfileKnowledgeDocument>;
  saveProfileDraft(id: string, draft: unknown): Promise<void>;
  discardProfileDraft(id: string): Promise<void>;
  restoreProfileRevision(id: string, revision: number): Promise<void>;
  publishProfile(id: string, note?: string): Promise<void>;
  duplicateProfile(id: string, body: { newId: string; name?: string }): Promise<{ id: string }>;
  archiveProfile(id: string, restore?: boolean): Promise<void>;
  attachProfileSuite(id: string, suiteId: string, action: "attach" | "detach"): Promise<void>;
  preflightProfile(id: string, input?: { connectionId?: string }): Promise<ProfilePreflight>;
  profileInstallDestinations(signal?: AbortSignal): Promise<InstallDestination[]>;
  previewProfileInstall(
    profileId: string,
    revision: number,
    input: { connectionId: string; selections?: Record<string, string>; skippedToolConfigIds?: string[] },
  ): Promise<InstallPreview>;
  installProfile(
    profileId: string,
    input: { revision: number; connectionId: string; selections: Record<string, string>; skippedToolConfigIds: string[]; idempotencyKey: string },
  ): Promise<{ installation: ProfileInstallation; replayed: boolean }>;
  listProfileInstallations(
    filters?: { profileId?: string; connectionId?: string; limit?: number },
    signal?: AbortSignal,
  ): Promise<ProfileInstallation[]>;
  previewProfileInstallationUpgrade(
    installationId: string,
    input: { revision: number; selections?: Record<string, string>; skippedToolConfigIds?: string[] },
  ): Promise<InstallPreview>;
  previewProfileInstallationRebind(
    installationId: string,
    input: { revision?: number; selections?: Record<string, string>; skippedToolConfigIds?: string[] },
  ): Promise<InstallPreview>;
  upgradeProfileInstallation(
    installationId: string,
    input: {
      revision: number;
      selections: Record<string, string>;
      skippedToolConfigIds: string[];
      approvedPermissions: string[];
      idempotencyKey: string;
    },
  ): Promise<{ installation: ProfileInstallation; replayed: boolean }>;
  rebindProfileInstallation(
    installationId: string,
    input: {
      revision?: number;
      selections: Record<string, string>;
      skippedToolConfigIds: string[];
      approvedPermissions?: string[];
      idempotencyKey: string;
    },
  ): Promise<{ installation: ProfileInstallation; replayed: boolean }>;
  startProfileInstallOauth(input: { connectionId: string; mcpConnectionId: string }): Promise<Record<string, unknown>>;
  listEnvironments(includeArchived?: boolean, signal?: AbortSignal): Promise<EvaluationEnvironmentRecord[]>;
  getEnvironment(id: string, revision?: number, signal?: AbortSignal): Promise<{ environment: EvaluationEnvironmentRecord; revisions: EvaluationEnvironmentRecord[] }>;
  previewEnvironment(id: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<EvaluationEnvironmentPreview>;
  createEnvironment(input: Record<string, unknown>): Promise<{ environment: EvaluationEnvironmentRecord; createdRevision: boolean }>;
  updateEnvironment(id: string, input: Record<string, unknown>): Promise<{ environment: EvaluationEnvironmentRecord; createdRevision: boolean }>;
  archiveEnvironment(id: string, reason?: string): Promise<EvaluationEnvironmentRecord>;
  listEnvironmentLeases(filters?: { executionId?: string; environmentId?: string; status?: string; limit?: number }, signal?: AbortSignal): Promise<EnvironmentLeaseRecord[]>;
  listEnvironmentQuarantines(status?: string, signal?: AbortSignal): Promise<EnvironmentQuarantineRecord[]>;
  exportProfile(id: string, fallbackName: string): Promise<{ blob: Blob; name: string }>;
  importProfile(payload: JsonObject, preview: boolean): Promise<Record<string, unknown>>;

  listSuites(signal?: AbortSignal): Promise<WorkflowSuite[]>;
  getSuite(id: string, signal?: AbortSignal): Promise<WorkflowSuite>;
  previewSuite(input: SuiteInput): Promise<SuitePreviewResult>;
  createSuite(input: SuiteInput): Promise<{ id: string }>;
  updateSuite(id: string, input: SuiteInput, expected?: { expectedVersion?: number; expectedHash?: string }): Promise<{ id: string; hash?: string; version?: number | string }>;
  deleteSuite(id: string): Promise<void>;
  revertSuite(id: string, revisionId: string): Promise<{ id: string; version?: number }>;
  suiteRevisions(id: string, signal?: AbortSignal): Promise<WorkflowSuiteRevision[]>;
  targetResources(targetId: string, signal?: AbortSignal): Promise<TargetResources>;
  suiteReadiness(suiteId: string, targetId: string, taskIds?: string[], signal?: AbortSignal): Promise<ReadinessResult>;
  draftSuiteReadiness(input: SuiteInput, targetId: string, taskIds?: string[], signal?: AbortSignal): Promise<ReadinessResult>;

  listPlanPresets(signal?: AbortSignal): Promise<WorkflowPreset[]>;
  listPlans(includeArchived?: boolean, signal?: AbortSignal): Promise<WorkflowPlan[]>;
  getPlan(id: string, signal?: AbortSignal): Promise<WorkflowPlan>;
  previewPlanInput(input: JsonObject): Promise<PlanPreviewResult>;
  validatePlanInput(input: JsonObject): Promise<PlanPreviewResult>;
  previewSavedPlan(id: string): Promise<PlanPreviewResult>;
  createPlanFromPreset(
    presetId: string,
    overrides: {
      id?: string;
      name?: string;
      description?: string;
      profileId?: string;
      profileRevision?: number;
      suiteIds?: string[];
      targetId?: string;
      kind?: string;
      comparisonMode?: string;
      extra?: JsonObject;
    },
  ): Promise<{ id: string }>;
  createPlanFromJson(input: JsonObject): Promise<{ id: string }>;
  savePlan(id: string, config: JsonObject): Promise<{ id: string }>;
  importPlan(payload: JsonObject): Promise<{ id: string }>;
  exportPlan(id: string): Promise<{ filename: string; content: string }>;
  duplicatePlan(id: string, body: { newId: string; name?: string }): Promise<{ id: string }>;
  archivePlan(id: string): Promise<void>;

  listExecutions(filters?: { planId?: string; status?: string; limit?: number }, signal?: AbortSignal): Promise<WorkflowExecution[]>;
  getExecution(id: string, signal?: AbortSignal): Promise<WorkflowExecution>;
  launchExecution(input: { planId: string; runnerId?: string; idempotencyKey?: string }): Promise<WorkflowExecution>;
  cancelExecution(id: string, reason?: string): Promise<WorkflowExecution>;
  resumeExecution(id: string): Promise<WorkflowExecution>;
  rerunExecution(id: string, input?: { runnerId?: string }): Promise<WorkflowExecution>;

  listDatasets(signal?: AbortSignal): Promise<WorkflowDataset[]>;
  datasetRevisions(signal?: AbortSignal): Promise<WorkflowDatasetRevisionGroup[]>;
  previewDataset(input: { format: string; content: string }): Promise<DatasetPreview>;
  createDataset(input: { name: string; version: string; format: string; content: string; pinned?: boolean }): Promise<WorkflowDataset>;
  pinDataset(id: string, pinned: boolean): Promise<void>;
  downloadDataset(id: string, fallbackName: string, signal?: AbortSignal): Promise<{ blob: Blob; name: string }>;

  listGraders(signal?: AbortSignal): Promise<WorkflowGrader[]>;
  createGrader(input: Record<string, unknown>): Promise<WorkflowGrader>;
  updateGrader(id: string, input: Record<string, unknown>): Promise<WorkflowGrader>;
  deleteGrader(id: string): Promise<void>;
  qualifyGrader(id: string, samples?: unknown[]): Promise<WorkflowGrader>;
  invalidateGrader(id: string, reason: string): Promise<WorkflowGrader>;
  recalibrateGrader(id: string, samples?: unknown[]): Promise<WorkflowGrader>;
  trustCheck(targetId: string, options?: { suiteId?: string }): Promise<TrustCheckResult>;
  listTargets(signal?: AbortSignal): Promise<WorkflowTarget[]>;
  targetPolicy(signal?: AbortSignal): Promise<{ allowHttpTargets: boolean; allowPrivateTargets: boolean } | null>;
  getTarget(id: string, signal?: AbortSignal): Promise<WorkflowTarget>;
  createTarget(input: { id?: string; name: string; kind: string; config: JsonObject }): Promise<WorkflowTarget>;
  updateTarget(id: string, input: { name: string; kind: string; config: JsonObject }): Promise<WorkflowTarget>;
  deleteTarget(id: string): Promise<void>;
  testTarget(id: string, input?: { input?: string; suiteId?: string }, signal?: AbortSignal): Promise<WorkflowTargetTestResult>;

  listRegressions(filters?: { status?: string; runId?: string; caseId?: string; ownerId?: string; q?: string }, signal?: AbortSignal): Promise<WorkflowRegression[]>;
  getRegression(id: string, signal?: AbortSignal): Promise<WorkflowRegression>;
  transitionRegression(id: string, input: { action: string; reason?: string; note?: string; assigneeId?: string; ownerId?: string }): Promise<WorkflowRegression>;
  syncRegressions(runId: string): Promise<Record<string, unknown>>;

  baselineHistory(suiteId: string, signal?: AbortSignal): Promise<WorkflowBaselineHistory>;
  resolveBaseline(input: { suiteId: string; runId: string }, signal?: AbortSignal): Promise<BaselineResolution>;
  approveBaseline(input: {
    suiteId: string;
    runId: string;
    label?: string;
    reason: string;
    note?: string;
    expectedActiveId?: string | null;
  }): Promise<{ baseline: WorkflowBaseline; resolution?: BaselineResolution }>;
  rollbackBaseline(input: {
    suiteId: string;
    baselineId: string;
    reason: string;
    expectedActiveId?: string | null;
  }): Promise<{ baseline: WorkflowBaseline; previous?: WorkflowBaseline | null }>;

  listCaptures(status?: string, signal?: AbortSignal): Promise<WorkflowCapture[]>;
  getCapture(id: string, signal?: AbortSignal): Promise<WorkflowCapture>;
  previewCapture(runId: string, caseId: string): Promise<CapturePreview>;
  createCapture(input: Record<string, unknown>): Promise<WorkflowCapture>;
  draftCaptureCase(id: string, input: Record<string, unknown>): Promise<WorkflowCapture>;
  publishCapture(id: string, input: Record<string, unknown>): Promise<WorkflowCapture>;
  rerunCapture(id: string, input?: Record<string, unknown>): Promise<{ run: Run; created?: boolean }>;
  previewDirectCapture(input: DirectCapturePreviewInput, signal?: AbortSignal): Promise<CapturePreview>;
  createDirectCapture(input: DirectCaptureCreateInput): Promise<Record<string, unknown>>;

  connectionsOverview(signal?: AbortSignal): Promise<ConnectionsOverview>;
  profileProviders(signal?: AbortSignal): Promise<ProviderConnectionRecord[]>;
  providerCatalogue(signal?: AbortSignal): Promise<ProviderCatalogue>;
  providerCatalogueModels(providerId: string, signal?: AbortSignal): Promise<ProviderCatalogueModels>;
  toolCatalogue(signal?: AbortSignal): Promise<ToolCatalogue>;
  providerPresets(signal?: AbortSignal): Promise<Array<Record<string, unknown>>>;
  providerModels(id: string, signal?: AbortSignal): Promise<{ provider: string; models: Array<{ id: string; name?: string }> }>;
  listTools(signal?: AbortSignal): Promise<WorkflowTool[]>;
  createTool(input: Record<string, unknown>): Promise<WorkflowTool>;
  updateTool(id: string, input: Record<string, unknown>): Promise<WorkflowTool>;
  deleteTool(id: string): Promise<void>;
  webSearchSettings(signal?: AbortSignal): Promise<WorkflowWebSearchSettings>;
  saveWebSearch(provider: string, input: { apiKey?: string; baseUrl?: string }): Promise<WorkflowWebSearchProvider>;
  deleteWebSearch(provider: string): Promise<void>;
  testWebSearch(provider: string, input?: { apiKey?: string; baseUrl?: string }): Promise<Record<string, unknown>>;
  listMcpConnections(signal?: AbortSignal): Promise<WorkflowMcpConnection[]>;
  createMcpConnection(input: Record<string, unknown>): Promise<WorkflowMcpConnection>;
  updateMcpConnection(id: string, input: Record<string, unknown>): Promise<WorkflowMcpConnection>;
  deleteMcpConnection(id: string): Promise<void>;
  testMcpConnection(id: string): Promise<Record<string, unknown>>;
  startMcpOauth(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  oauthStatus(signal?: AbortSignal): Promise<{ supported: boolean; replacement?: string }>;
  startOauth(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  oauthSession(sessionId: string, signal?: AbortSignal): Promise<Record<string, unknown>>;
  createProvider(input: Record<string, unknown>): Promise<ProviderConnectionRecord>;
  updateProvider(id: string, input: Record<string, unknown>): Promise<ProviderConnectionRecord>;
  deleteProvider(id: string): Promise<void>;
  testConnection(id: string, input?: Record<string, unknown>): Promise<Record<string, unknown>>;
  connectAgentServer(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  removeAgentServer(id: string): Promise<void>;
  connectionHealth(id?: string, signal?: AbortSignal): Promise<Array<Record<string, unknown>>>;
  connectionAgents(id: string, signal?: AbortSignal): Promise<Array<Record<string, unknown>>>;
  connectionAgentsSummary(id: string, signal?: AbortSignal): Promise<ConnectionAgentsResponse>;
  listRunners(signal?: AbortSignal): Promise<{ runners: PrivateRunnerRecord[]; serverId?: string }>;
  createRunner(input: Record<string, unknown>): Promise<Record<string, unknown>>;
  runnerPairingToken(id: string, input?: Record<string, unknown>): Promise<Record<string, unknown>>;
  revokeRunner(id: string, reason?: string): Promise<void>;
  runnerJobs(id: string): Promise<Array<Record<string, unknown>>>;
  assignRunRunner(runId: string, runnerId: string | null): Promise<Run>;
}

/* ------------------------------------------------------------- primitives */

function rec(value: unknown): JsonObject {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
}
function arr(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}
function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : fallback;
}
function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function strList(value: unknown): string[] {
  return arr(value)
    .map((item) => (typeof item === "string" ? item : str(rec(item).message ?? rec(item).code ?? rec(item).reason ?? "")))
    .filter(Boolean);
}
function checksList(value: unknown): Array<{ name?: string; ok?: boolean; message?: string }> {
  return arr(value).map((item) => {
    if (typeof item === "string") return { message: item };
    const entry = rec(item);
    return {
      ...(typeof entry.name === "string" ? { name: entry.name } : {}),
      ...(typeof entry.ok === "boolean" ? { ok: entry.ok } : {}),
      ...(typeof entry.message === "string" ? { message: entry.message } : {}),
    };
  });
}
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* ------------------------------------------------------------ normalizers */

export function normalizeManagedProfile(raw: JsonObject): WorkflowProfile {
  const linkedSuites = arr(raw.linkedSuites).map((item) => {
    const suite = rec(item);
    return { id: str(suite.id), ...(suite.name ? { name: str(suite.name) } : {}), ...(suite.version !== undefined ? { version: num(suite.version) } : {}) };
  });
  const linkedSuiteIds = Array.isArray(raw.linkedSuiteIds) ? raw.linkedSuiteIds.map(String) : linkedSuites.map((suite) => suite.id);
  const draft = rec(raw.draft ?? raw.currentRevisionData ?? {});
  const baseline = rec(raw.baseline);
  const lastRun = rec(raw.lastRun);
  const plans = Array.isArray(raw.plans) ? raw.plans.map((item) => str(rec(item).id)).filter(Boolean) : [];
  const affectedPlans = plans.length > 0 ? plans : arr(raw.affectedPlans).map(String);
  const draftRuntime = str(rec(raw.draft).runtimeKind ?? raw.runtimeKind) || "nexus";
  return {
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    description: str(raw.description),
    lifecycle: str(raw.lifecycle ?? "draft"),
    runtimeKind: draftRuntime === "agno" ? "agno" : "nexus",
    currentRevision: num(raw.currentRevision ?? raw.publishedRevision),
    latestChecksum: str(raw.latestChecksum ?? raw.contentHash) || null,
    hasUnpublishedChanges: Boolean(raw.hasUnpublishedChanges ?? raw.hasDraft),
    linkedSuiteIds,
    linkedSuites,
    draft,
    ...(raw.updatedAt ? { updatedAt: str(raw.updatedAt) } : {}),
    ...(raw.baselineStatus
      ? { baselineStatus: str(raw.baselineStatus) }
      : baseline.status
        ? { baselineStatus: str(baseline.status) }
        : baseline.id
          ? { baselineStatus: baseline.active === false ? "none" : "active" }
          : {}),
    ...(affectedPlans.length > 0 ? { affectedPlans } : {}),
    ...(lastRun.id ? { lastRunId: str(lastRun.id) } : raw.lastRunId ? { lastRunId: str(raw.lastRunId) } : { lastRunId: null }),
    raw,
  };
}

export function normalizeDirectProfileSummary(item: JsonObject): WorkflowProfile {
  const profile = rec(item.profile);
  const lifecycle = rec(item.lifecycle);
  const suites = Array.isArray(item.suites) ? item.suites.map(String) : arr(lifecycle.suites).map(String);
  const id = str(profile.id);
  return {
    id,
    name: str(profile.title ?? profile.name ?? id),
    description: str(profile.description),
    lifecycle: str(lifecycle.status ?? (item.hasDraft ? "draft" : "published")),
    runtimeKind: str(profile.runtimeKind ?? item.runtimeKind) === "agno" ? "agno" : "nexus",
    currentRevision: num(profile.revision ?? lifecycle.publishedRevision),
    latestChecksum: str(profile.contentHash) || null,
    hasUnpublishedChanges: Boolean(item.hasDraft),
    linkedSuiteIds: suites,
    linkedSuites: suites.map((suiteId) => ({ id: suiteId })),
    draft: profile,
    ...(lifecycle.updatedAt ?? profile.updatedAt ? { updatedAt: str(lifecycle.updatedAt ?? profile.updatedAt) } : {}),
    ...(item.baselineStatus ? { baselineStatus: str(item.baselineStatus) } : {}),
    ...(Array.isArray(item.affectedPlans) && item.affectedPlans.length > 0 ? { affectedPlans: item.affectedPlans.map(String) } : {}),
    ...(item.lastRunId ? { lastRunId: str(item.lastRunId) } : { lastRunId: null }),
    raw: item,
  };
}

export function normalizeDirectProfileDetail(detail: JsonObject): WorkflowProfileDetail {
  const profile = rec(detail.profile ?? detail.draft);
  const draft = rec(detail.draft ?? detail.profile ?? {});
  const lifecycle = rec(detail.lifecycle);
  const revisions: ProfileRevisionRecord[] = arr(detail.revisions)
    .map((entry) => {
      const revision = rec(entry);
      return {
        revision: num(revision.revision),
        checksum: str(revision.contentHash),
        contentHash: str(revision.contentHash),
        ...(revision.createdAt ? { createdAt: str(revision.createdAt) } : {}),
        ...(revision.createdAt ? { publishedAt: str(revision.createdAt) } : {}),
        ...(revision.title ? { title: str(revision.title) } : {}),
        draft: revision,
      };
    })
    .sort((a, b) => b.revision - a.revision);
  const latest = revisions[0] ?? null;
  const suites = Array.isArray(lifecycle.suites) ? lifecycle.suites.map(String) : [];
  const affectedPlans = arr(detail.affectedPlans).map((item) => str(rec(item).id)).filter(Boolean);
  const id = str(profile.id ?? lifecycle.profileId);
  return {
    id,
    name: str(profile.title ?? profile.name ?? id),
    description: str(profile.description),
    lifecycle: str(lifecycle.status ?? (detail.draft ? "draft" : "published")),
    runtimeKind: str(profile.runtimeKind ?? draft.runtimeKind ?? lifecycle.runtimeKind) === "agno" ? "agno" : "nexus",
    currentRevision: num(profile.revision ?? lifecycle.publishedRevision),
    latestChecksum: str(profile.contentHash) || latest?.checksum || null,
    hasUnpublishedChanges: Boolean(detail.draft),
    linkedSuiteIds: suites,
    linkedSuites: suites.map((suiteId) => ({ id: suiteId })),
    draft,
    ...(lifecycle.updatedAt ?? profile.updatedAt ? { updatedAt: str(lifecycle.updatedAt ?? profile.updatedAt) } : {}),
    ...(affectedPlans.length > 0 ? { affectedPlans } : {}),
    revisions,
    preflight: null,
    raw: detail,
  };
}

export function normalizePreflight(raw: unknown): ProfilePreflight {
  const source = rec(raw);
  const blockers = strList(source.blockers ?? source.missingSetup);
  const warnings = strList(source.warnings);
  return {
    ok: typeof source.ok === "boolean" ? source.ok : blockers.length === 0,
    blockers,
    warnings,
    checks: checksList(source.checks),
    ...(source.checkedAt ? { checkedAt: str(source.checkedAt) } : {}),
  };
}

export function normalizePreset(raw: JsonObject): WorkflowPreset {
  const plan = rec(raw.plan);
  return {
    ...raw,
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    description: str(raw.description),
    kind: str(raw.kind ?? raw.comparisonMode),
    comparisonMode: str(raw.comparisonMode ?? raw.kind),
    schedule: raw.schedule ? str(raw.schedule) : undefined,
    thresholds: raw.thresholds ? rec(raw.thresholds) : undefined,
    trialBudget: raw.trialBudget ? rec(raw.trialBudget) : undefined,
    baselineMode: raw.baselineMode ? str(raw.baselineMode) : undefined,
    plan: Object.keys(plan).length > 0 ? plan : raw,
  };
}

function freshnessFromManaged(raw: JsonObject): WorkflowFreshness {
  const freshness = rec(raw.freshness);
  const changedInputs = Array.isArray(freshness.changedInputs) ? freshness.changedInputs.map(String) : [];
  return {
    stale: Boolean(freshness.stale ?? changedInputs.length > 0),
    changedInputs,
    ...(Array.isArray(freshness.staleProfiles) ? { staleProfiles: freshness.staleProfiles.map((item) => rec(item)) as never } : {}),
    ...(Array.isArray(freshness.staleSuites) ? { staleSuites: freshness.staleSuites.map((item) => rec(item)) as never } : {}),
  };
}

export function normalizeManagedPlan(raw: JsonObject): WorkflowPlan {
  const source = raw.plan && typeof raw.plan === "object" && !Array.isArray(raw.plan) && !raw.config ? rec(raw.plan) : raw;
  const freshness = freshnessFromManaged(source.raw === raw ? source : raw);
  return {
    id: str(source.id),
    name: str(source.name ?? source.id),
    description: str(source.description),
    kind: str(source.kind ?? "agent-change"),
    comparisonMode: str(source.comparisonMode ?? source.kind ?? "agent-change"),
    status: str(source.status ?? "active"),
    revision: num(source.revision, 1),
    config: rec(source.config),
    freshness: source.freshness ? freshnessFromManaged(source) : freshness,
    inputFingerprint: source.inputFingerprint ? str(source.inputFingerprint) : null,
    sourcePreset: source.sourcePreset ? str(source.sourcePreset) : null,
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

export function normalizeDirectPlan(raw: JsonObject): WorkflowPlan {
  const source = raw.record ? rec(raw.record) : raw;
  const canonical = rec(source.plan ?? raw.plan);
  const freshness = rec(source.freshness ?? raw.freshness);
  const staleProfiles = arr(freshness.staleProfiles).map((item) => rec(item)) as Array<{ profileId: string; plannedRevision: number; latestRevision: number }>;
  const staleSuites = arr(freshness.staleSuites).map((item) => rec(item)) as Array<{ suiteId: string; plannedHash?: string; currentHash?: string }>;
  const changedInputs = [
    ...staleProfiles.map((item) => `profile ${item.profileId} revision ${item.plannedRevision} -> ${item.latestRevision}`),
    ...staleSuites.map((item) => `suite ${item.suiteId} changed since the plan was saved`),
  ];
  return {
    id: str(source.id ?? canonical.id),
    name: str(canonical.name ?? source.name ?? source.id),
    description: str(canonical.description ?? source.description),
    kind: str(canonical.comparisonMode ?? source.kind ?? "agent-change"),
    comparisonMode: str(canonical.comparisonMode ?? source.kind ?? "agent-change"),
    status: str(source.status ?? "published"),
    revision: num(source.revision, 1),
    config: canonical,
    freshness: {
      stale: staleProfiles.length > 0 || staleSuites.length > 0,
      changedInputs,
      staleProfiles,
      staleSuites,
    },
    inputFingerprint: str(source.contentHash ?? source.inputFingerprint) || null,
    sourcePreset: source.sourcePreset ? str(source.sourcePreset) : null,
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

export function normalizePlanPreview(raw: unknown, mode: WorkflowMode): PlanPreviewResult {
  const envelope = rec(raw);
  const preview = rec(envelope.preview ?? envelope);
  const blockers = strList(preview.blockers ?? preview.missingSetup);
  const warnings = strList(preview.warnings);
  const valid = typeof envelope.valid === "boolean" ? envelope.valid : typeof preview.ok === "boolean" ? preview.ok : blockers.length === 0;
  return {
    valid,
    blockers,
    warnings,
    checks: checksList(preview.checks),
    ...(Array.isArray(preview.matrix) ? { matrix: preview.matrix.map((item) => rec(item)) } : {}),
    ...(preview.counts ? { counts: Object.fromEntries(Object.entries(rec(preview.counts)).map(([key, value]) => [key, num(value)])) } : {}),
    ...(Array.isArray(preview.missingSetup)
      ? { missingSetup: preview.missingSetup.map((item) => (typeof item === "string" ? { message: item } : rec(item))) as Array<{ code?: string; message?: string }> }
      : {}),
    ...(Array.isArray(preview.staleProfiles) ? { staleProfiles: preview.staleProfiles.map((item) => rec(item)) as never } : {}),
    ...(Array.isArray(preview.staleSuites) ? { staleSuites: preview.staleSuites.map((item) => rec(item)) as never } : {}),
    effectivePlan: preview.effectivePlan ? rec(preview.effectivePlan) : null,
    raw: { ...preview, mode },
  };
}

export function normalizeExecution(raw: JsonObject, mode: WorkflowMode): WorkflowExecution {
  if (mode === "direct") {
    const source = raw.execution ? rec(raw.execution) : raw;
    const verdictRecord = rec(source.gateVerdict);
    const jobs = arr(source.jobs).map((item) => rec(item));
    const runs = jobs.map((job) => {
      const attempt = rec(arr(job.attempts).at(-1));
      const summary = rec(attempt.summary);
      const jobSpec = rec(job.job);
      const total = num(summary.totalTasks ?? summary.totalCases, 0);
      const passed = num(summary.passedTasks ?? summary.passedCases, 0);
      return {
        id: str(job.runId ?? attempt.runId),
        suiteId: str(jobSpec.suiteId),
        status: str(job.status ?? "queued"),
        passedCases: passed,
        totalCases: total,
        passRate: typeof summary.passAt1 === "number" ? summary.passAt1 : null,
      };
    });
    const status = str(source.status ?? "queued");
    let verdict = typeof source.verdict === "string" ? source.verdict : "";
    if (!verdict) {
      const gateVerdict = str(verdictRecord.verdict);
      if (gateVerdict === "pass") verdict = "passing";
      else if (gateVerdict === "fail") verdict = "failing";
      else if (gateVerdict === "inconclusive") verdict = "inconclusive";
      else if (status === "cancelled") verdict = "cancelled";
      else if (status === "queued" || status === "running") verdict = "pending";
      else verdict = "incomplete";
    }
    const blockers = Array.isArray(source.blockers)
      ? strList(source.blockers)
      : arr(verdictRecord.reasons)
          .map((item) => rec(item))
          .filter((reason) => reason.severity !== "info")
          .map((reason) => str(reason.message ?? reason.code))
          .filter(Boolean);
    if (source.error) blockers.push(str(source.error));
    return {
      id: str(source.id),
      planId: str(source.planId),
      planRevision: num(source.planRevision),
      ...(source.plan && rec(source.plan).name ? { planName: str(rec(source.plan).name) } : {}),
      kind: str(rec(source.plan).comparisonMode ?? source.kind ?? ""),
      status,
      verdict,
      blockers,
      runIds: runs.map((run) => run.id).filter(Boolean),
      runs,
      progress: {
        totalRuns: runs.length,
        completedRuns: runs.filter((run) => ["completed", "failed", "cancelled", "skipped"].includes(run.status)).length,
        regressed: Number(verdictRecord.behavioralFailures ? arr(verdictRecord.behavioralFailures).length : arr(verdictRecord.newFailures).length),
        minPassRate: null,
      },
      parentExecutionId: source.parentExecutionId ? str(source.parentExecutionId) : null,
      ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
      ...(source.completedAt ? { completedAt: str(source.completedAt) } : { completedAt: null }),
      ...(source.error ? { error: str(source.error) } : { error: null }),
      raw: source,
    };
  }
  const source = raw.execution ? rec(raw.execution) : raw;
  const progress = rec(source.progress);
  return {
    id: str(source.id ?? source.executionId),
    planId: str(source.planId),
    planRevision: num(source.planRevision),
    ...(source.planName ? { planName: str(source.planName) } : {}),
    ...(source.kind ? { kind: str(source.kind) } : {}),
    status: str(source.status ?? "queued"),
    verdict: str(source.verdict ?? "pending"),
    blockers: strList(source.blockers),
    runIds: arr(source.runIds).map(String),
    runs: arr(source.runs).map((item) => {
      const run = rec(item);
      return {
        id: str(run.id),
        suiteId: str(run.suiteId),
        status: str(run.status),
        ...(run.passedCases !== undefined ? { passedCases: num(run.passedCases) } : {}),
        ...(run.totalCases !== undefined ? { totalCases: num(run.totalCases) } : {}),
        ...(run.passRate !== undefined ? { passRate: run.passRate === null ? null : num(run.passRate) } : {}),
      };
    }),
    progress: {
      totalRuns: num(progress.totalRuns, arr(source.runIds).length),
      completedRuns: num(progress.completedRuns),
      regressed: num(progress.regressed),
      minPassRate: progress.minPassRate === null || progress.minPassRate === undefined ? null : num(progress.minPassRate),
    },
    parentExecutionId: source.parentExecutionId ? str(source.parentExecutionId) : null,
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    ...(source.completedAt ? { completedAt: str(source.completedAt) } : { completedAt: null }),
    ...(source.error ? { error: str(source.error) } : { error: null }),
    raw: source,
  };
}

export function normalizeDataset(raw: JsonObject): WorkflowDataset {
  const sample = Array.isArray(raw.sample) ? raw.sample : [];
  const columns = Array.isArray(raw.columns)
    ? raw.columns.map(String)
    : sample.length > 0 && sample[0] && typeof sample[0] === "object" && !Array.isArray(sample[0])
      ? Object.keys(sample[0] as JsonObject)
      : [];
  const meta = rec(raw.metadata);
  return {
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    version: str(raw.version ?? "1"),
    format: str(raw.format ?? "jsonl"),
    sha256: str(raw.sha256 ?? raw.digest ?? meta.digest ?? raw.rowsDigest),
    rowCount: num(raw.rowCount ?? arr(raw.rows).length),
    columns,
    sample,
    ...(raw.sizeBytes !== undefined ? { sizeBytes: num(raw.sizeBytes) } : {}),
    pinned: raw.pinned === true,
    ...(raw.createdAt ?? raw.importedAt ? { createdAt: str(raw.createdAt ?? raw.importedAt) } : {}),
    ...(raw.updatedAt ? { updatedAt: str(raw.updatedAt) } : {}),
    raw,
  };
}

export function normalizeDatasetPreview(raw: unknown): DatasetPreview {
  const envelope = rec(raw);
  const preview = rec(envelope.preview ?? envelope);
  const rows = Array.isArray(preview.sample) ? preview.sample : Array.isArray(preview.rows) ? preview.rows.slice(0, 5) : [];
  const columns = Array.isArray(preview.columns)
    ? preview.columns.map(String)
    : rows.length > 0 && rows[0] && typeof rows[0] === "object" && !Array.isArray(rows[0])
      ? Object.keys(rows[0] as JsonObject)
      : [];
  const errors = Array.isArray(preview.errors)
    ? preview.errors.map(String)
    : arr(preview.diagnostics).map((item) => {
        const diagnostic = rec(item);
        return `${diagnostic.row ? `Row ${diagnostic.row}: ` : ""}${str(diagnostic.code ?? "invalid")} ${str(diagnostic.message)}`.trim();
      });
  return {
    valid: Boolean(preview.valid ?? (errors.length === 0 && preview.ok !== false)),
    format: preview.format ? str(preview.format) : undefined,
    rowCount: num(preview.rowCount ?? arr(preview.rows).length),
    columns,
    sample: rows,
    errors,
    raw: preview,
  };
}

export function normalizeGrader(raw: JsonObject): WorkflowGrader {
  const qualification = rec(raw.qualification);
  const definition = rec(raw.grader);
  return {
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    description: str(raw.description),
    grader: {
      type: str(definition.type ?? raw.type ?? "equals"),
      ...(definition.value !== undefined ? { value: str(definition.value) } : {}),
      ...(definition.ignoreCase !== undefined ? { ignoreCase: Boolean(definition.ignoreCase) } : {}),
      ...(definition.trim !== undefined ? { trim: Boolean(definition.trim) } : {}),
    },
    qualification: {
      status: str(qualification.status ?? "unqualified"),
      method: qualification.method ? str(qualification.method) : null,
      calibratedAt: qualification.calibratedAt ? str(qualification.calibratedAt) : null,
      invalidatedAt: qualification.invalidatedAt ? str(qualification.invalidatedAt) : null,
      reason: qualification.reason ? str(qualification.reason) : null,
      sampleCount: num(qualification.sampleCount),
    },
    qualificationSamples: arr(raw.qualificationSamples).map((item) => {
      const sample = rec(item);
      return { actual: str(sample.actual), expected: str(sample.expected), shouldPass: Boolean(sample.shouldPass) };
    }),
    history: arr(raw.history).map((item) => rec(item)),
    ...(raw.updatedAt ? { updatedAt: str(raw.updatedAt) } : {}),
    raw,
  };
}

export function normalizeTrustCheck(raw: unknown): TrustCheckResult {
  const trust = rec(rec(raw).trust ?? raw);
  return {
    status: str(trust.status ?? "unknown"),
    ...(trust.capability ? { capability: rec(trust.capability) } : {}),
    checks: checksList(trust.checks),
    blockers: strList(trust.blockers),
    ...(trust.checkedAt ? { checkedAt: str(trust.checkedAt) } : {}),
  };
}

export function normalizeRegression(raw: JsonObject, mode: WorkflowMode): WorkflowRegression {
  if (mode === "direct") {
    const wrapper = raw.regression ? rec(raw) : { regression: raw };
    const regression = rec(wrapper.regression);
    const triage = rec(wrapper.triage);
    const history = arr(regression.history ?? triage.history).map((item) => rec(item));
    const notes = arr(regression.notes).map((item) => rec(item));
    if (regression.note && notes.length === 0) notes.push({ note: str(regression.note) });
    const status = str(regression.status ?? "open");
    return {
      id: str(regression.id),
      ...(regression.candidateRunId ?? regression.runId ? { runId: str(regression.candidateRunId ?? regression.runId) } : {}),
      ...(regression.baselineRunId ? { baselineRunId: str(regression.baselineRunId) } : {}),
      ...(regression.suiteId ? { suiteId: str(regression.suiteId) } : {}),
      ...(regression.taskId ?? regression.caseId ? { caseId: str(regression.taskId ?? regression.caseId) } : {}),
      title: str(regression.title ?? regression.taskId ?? regression.caseId ?? regression.id),
      ...(regression.expected !== undefined ? { expected: str(regression.expected) } : {}),
      baselineActual: regression.baselineActual !== undefined ? str(regression.baselineActual) : null,
      candidateActual: regression.candidateActual !== undefined ? str(regression.candidateActual) : null,
      explanation: str(
        regression.explanation ??
          (regression.deltaPp !== undefined ? `delta ${num(regression.deltaPp)}pp (${num(regression.baselinePassed)}/${num(regression.baselineAttempts)} -> ${num(regression.candidatePassed)}/${num(regression.candidateAttempts)})` : ""),
      ),
      status,
      ownerId: regression.owner ?? triage.owner ? str(regression.owner ?? triage.owner) : null,
      notes,
      waiver: status === "waived" ? { source: "direct", classification: str(regression.classification), history } : null,
      resolution: status === "resolved" ? { source: "direct", linkedFixRunId: regression.linkedFixRunId ?? null } : null,
      history,
      ...(regression.createdAt ? { createdAt: str(regression.createdAt) } : {}),
      ...(regression.updatedAt ? { updatedAt: str(regression.updatedAt) } : {}),
      raw: wrapper,
    };
  }
  const source = rec(raw.regression ?? raw);
  return {
    id: str(source.id),
    ...(source.runId ? { runId: str(source.runId) } : {}),
    ...(source.baselineRunId ? { baselineRunId: str(source.baselineRunId) } : {}),
    ...(source.suiteId ? { suiteId: str(source.suiteId) } : {}),
    ...(source.caseId ? { caseId: str(source.caseId) } : {}),
    title: str(source.title ?? source.caseId ?? source.id),
    ...(source.expected !== undefined ? { expected: str(source.expected) } : {}),
    baselineActual: source.baselineActual !== undefined ? str(source.baselineActual) : null,
    candidateActual: source.candidateActual !== undefined ? str(source.candidateActual) : null,
    explanation: str(source.explanation),
    status: str(source.status ?? "open"),
    ownerId: source.ownerId ? str(source.ownerId) : null,
    notes: arr(source.notes).map((item) => rec(item)),
    waiver: source.waiver ? rec(source.waiver) : null,
    resolution: source.resolution ? rec(source.resolution) : null,
    history: arr(source.history).map((item) => rec(item)),
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

export function normalizeCapture(raw: JsonObject): WorkflowCapture {
  const source = rec(raw.capture ?? raw);
  return {
    id: str(source.id),
    runId: str(source.runId),
    caseId: str(source.caseId),
    title: str(source.title ?? source.caseId ?? source.id),
    input: str(source.input),
    expected: str(source.expected),
    actual: source.actual === null || source.actual === undefined ? null : str(source.actual),
    error: source.error === null || source.error === undefined ? null : str(source.error),
    status: str(source.status ?? "captured"),
    redactions: arr(source.redactions).map((item) => {
      const entry = rec(item);
      return { path: str(entry.path), rule: str(entry.rule) };
    }),
    provenance: rec(source.provenance),
    destinationSuiteId: source.destinationSuiteId ? str(source.destinationSuiteId) : null,
    draftCase: source.draftCase ? rec(source.draftCase) : null,
    publishedCase: source.publishedCase ? rec(source.publishedCase) : null,
    lastRerunRunId: source.lastRerunRunId ? str(source.lastRerunRunId) : null,
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

export function normalizeCapturePreview(raw: unknown): CapturePreview {
  const preview = rec(rec(raw).preview ?? raw);
  const provenance = rec(preview.provenance);
  const execution = rec(preview.execution);
  const input = preview.input !== undefined ? str(preview.input) : str(execution.input ?? execution.prompt);
  const expected = preview.expected !== undefined ? str(preview.expected) : str(execution.expected);
  const actualValue = preview.actual !== undefined ? preview.actual : preview.output ?? execution.actual ?? execution.output;
  const errorValue = preview.error !== undefined ? preview.error : execution.error;
  return {
    ...(preview.trialId ?? provenance.trialId ? { trialId: str(preview.trialId ?? provenance.trialId) } : {}),
    input,
    expected,
    actual: actualValue === null || actualValue === undefined ? null : str(actualValue),
    error: errorValue === null || errorValue === undefined ? null : str(errorValue),
    redactions: arr(preview.redactions).map((item) => {
      const entry = rec(item);
      return { path: str(entry.path), rule: str(entry.rule ?? entry.reason ?? "redacted") };
    }),
    provenance,
  };
}

export function normalizeConnections(raw: Record<string, unknown>, mode: WorkflowMode): ConnectionsOverview {
  const data = rec(raw);
  if (mode === "direct") {
    const connections = arr(data.connections ?? data.agentServers).map((item) => rec(item));
    const targets = arr(data.agentTargets ?? data.targets).map((item) => ({ ...rec(item), kind: "agent-target" }));
    return {
      spectraServer: rec(data.spectraServer),
      agentTargets: targets,
      providers: [],
      agentServers: connections.map((connection) => ({
        ...connection,
        kind: "agent-server",
        name: str(connection.label ?? connection.name ?? connection.id),
        label: str(connection.label ?? connection.name ?? connection.id),
      })),
      privateRunners: [],
      oauth: {
        supported: true,
        replacement: "Direct servers support agent-server OAuth. Provider keys are stored per agent-server connection.",
      },
    };
  }
  const providers = arr(data.providers).map((item) => normalizeProvider(rec(item)));
  const runners = arr(data.privateRunners).map((item) => normalizeRunner(rec(item)));
  const agentServers = arr(data.agentServers).map((item) => {
    const connection = rec(item);
    const name = str(connection.name ?? connection.label ?? connection.id);
    return { ...connection, kind: "agent-server", name, label: name };
  });
  const oauth = rec(data.oauth);
  return {
    spectraServer: data.spectraServer ? rec(data.spectraServer) : null,
    agentTargets: arr(data.agentTargets).map((item) => rec(item)),
    providers,
    agentServers,
    privateRunners: runners,
    oauth: {
      supported: Boolean(oauth.supported),
      ...(oauth.replacement ? { replacement: str(oauth.replacement) } : {}),
    },
  };
}

function normalizeCatalogueError(value: unknown): { code?: string; message: string } | undefined {
  if (!value || typeof value !== "object") return undefined;
  const error = rec(value);
  const message = str(error.message).trim();
  if (!message) return undefined;
  const code = str(error.code).trim();
  return { ...(code ? { code } : {}), message };
}

export function normalizeProviderCatalogue(raw: Record<string, unknown>): ProviderCatalogue {
  const providers = arr(raw.providers)
    .map((item) => {
      const entry = rec(item);
      const id = str(entry.id).trim();
      if (!id) return null;
      const protocol = str(entry.protocol).trim();
      const profileProvider = str(entry.profileProvider).trim();
      return {
        id,
        name: str(entry.name).trim() || id,
        ...(protocol ? { protocol } : {}),
        modelsAvailable: entry.modelsAvailable !== false,
        ...(profileProvider ? { profileProvider } : {}),
      };
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item));
  const source = str(raw.source).trim();
  const updatedAt = str(raw.updatedAt).trim();
  const error = normalizeCatalogueError(raw.error);
  return {
    providers,
    ...(source ? { source } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(error ? { error } : {}),
  };
}

export function normalizeProviderCatalogueModels(
  raw: Record<string, unknown>,
  fallbackProvider = "",
): ProviderCatalogueModels {
  const models = arr(raw.models)
    .map((item): ProviderCatalogueModel | null => {
      const entry = rec(item);
      const id = str(entry.id).trim();
      if (!id) return null;
      const name = str(entry.name).trim();
      const contextLength = typeof entry.contextLength === "number" && Number.isFinite(entry.contextLength) && entry.contextLength > 0
        ? entry.contextLength
        : undefined;
      const maxOutputTokens = typeof entry.maxOutputTokens === "number" && Number.isFinite(entry.maxOutputTokens) && entry.maxOutputTokens > 0
        ? entry.maxOutputTokens
        : undefined;
      return {
        id,
        ...(name ? { name } : {}),
        ...(contextLength !== undefined ? { contextLength } : {}),
        ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
        ...(typeof entry.supportsTools === "boolean" ? { supportsTools: entry.supportsTools } : {}),
      };
    })
    .filter((item): item is ProviderCatalogueModel => Boolean(item));
  const provider = str(raw.provider).trim() || fallbackProvider;
  const source = str(raw.source).trim();
  const updatedAt = str(raw.updatedAt).trim();
  const error = normalizeCatalogueError(raw.error);
  return {
    provider,
    models,
    ...(source ? { source } : {}),
    ...(updatedAt ? { updatedAt } : {}),
    ...(error ? { error } : {}),
  };
}

export function normalizeToolCatalogue(raw: Record<string, unknown>): ToolCatalogue {
  const version = str(raw.version).trim();
  const seen = new Set<string>();
  const tools: ToolCatalogueEntry[] = [];
  for (const item of arr(raw.tools)) {
    const entry = rec(item);
    const id = str(entry.id).trim();
    if (!id || seen.has(id)) continue;
    const kind: ToolCatalogueEntry["kind"] | null =
      entry.kind === "builtin" || entry.kind === "integration" ? entry.kind : null;
    if (!kind) continue;
    const installation = rec(entry.installation);
    const runtime = str(installation.runtime).trim();
    const mapping = str(installation.mapping).trim();
    if (!runtime || !mapping) continue;
    const name = str(entry.name).trim() || id;
    const description = str(entry.description).trim();
    const icon = str(entry.icon).trim();
    const configurationFields = arr(entry.configurationFields)
      .map((field) => {
        const rawField = rec(field);
        const fieldName = str(rawField.name).trim();
        if (!fieldName) return null;
        return {
          name: fieldName,
          label: str(rawField.label).trim() || fieldName,
          required: rawField.required === true,
          type: str(rawField.type).trim() || "text",
        };
      })
      .filter((field): field is NonNullable<typeof field> => Boolean(field));
    const credentialSlots = arr(entry.credentialSlots)
      .map((slot) => {
        const rawSlot = rec(slot);
        const slotName = str(rawSlot.name).trim();
        if (!slotName) return null;
        return {
          name: slotName,
          label: str(rawSlot.label).trim() || slotName,
          required: rawSlot.required === true,
        };
      })
      .filter((slot): slot is NonNullable<typeof slot> => Boolean(slot));
    const inputSchema = entry.inputSchema && typeof entry.inputSchema === "object" && !Array.isArray(entry.inputSchema)
      ? rec(entry.inputSchema)
      : undefined;
    const outputSchema = entry.outputSchema && typeof entry.outputSchema === "object" && !Array.isArray(entry.outputSchema)
      ? rec(entry.outputSchema)
      : undefined;
    seen.add(id);
    tools.push({
      id,
      name,
      description,
      kind,
      ...(icon ? { icon } : {}),
      installation: { runtime, mapping },
      ...(configurationFields.length > 0 ? { configurationFields } : {}),
      ...(credentialSlots.length > 0 ? { credentialSlots } : {}),
      ...(inputSchema ? { inputSchema } : {}),
      ...(outputSchema ? { outputSchema } : {}),
    });
  }
  return { version, tools };
}

export function normalizeProvider(raw: JsonObject): ProviderConnectionRecord {
  const lastTest = raw.lastTest ? rec(raw.lastTest) : null;
  return {
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    preset: str(raw.preset ?? "openai-compatible"),
    baseUrl: str(raw.baseUrl),
    ...(raw.model ? { model: str(raw.model) } : {}),
    ...(raw.authMode ? { authMode: str(raw.authMode) } : {}),
    secretRef: raw.secretRef ? str(raw.secretRef) : null,
    hasApiKey: Boolean(raw.hasApiKey),
    maskedKey: raw.maskedKey ? str(raw.maskedKey) : null,
    status: str(raw.status ?? "configured"),
    lastTest,
    lastTestedAt: raw.lastTestedAt ? str(raw.lastTestedAt) : null,
    ...(raw.createdAt ? { createdAt: str(raw.createdAt) } : {}),
    ...(raw.updatedAt ? { updatedAt: str(raw.updatedAt) } : {}),
    raw,
  };
}

export function normalizeRunner(raw: JsonObject): PrivateRunnerRecord {
  return {
    id: str(raw.id),
    name: str(raw.name ?? raw.id),
    status: str(raw.status ?? "pending"),
    tokenExpiresAt: raw.tokenExpiresAt ? str(raw.tokenExpiresAt) : null,
    pairingExpiresAt: raw.pairingExpiresAt ? str(raw.pairingExpiresAt) : null,
    lastSeenAt: raw.lastSeenAt ? str(raw.lastSeenAt) : null,
    revokedAt: raw.revokedAt ? str(raw.revokedAt) : null,
    ...(raw.grantTtlSeconds !== undefined ? { grantTtlSeconds: num(raw.grantTtlSeconds) } : {}),
    ...(raw.createdAt ? { createdAt: str(raw.createdAt) } : {}),
    raw,
  };
}

function profileIdFrom(result: Record<string, unknown>): string {
  return str(rec(result.profile).id ?? rec(result.draft).id ?? result.id);
}

/* ------------------------------------------------------------------ suites */

export function normalizeManagedGrader(raw: unknown): Grader {
  const source = rec(raw);
  const type = str(source.type, "equals");
  if (type === "contains" || type === "regex") {
    return {
      type,
      value: str(source.value),
      ...(typeof source.ignoreCase === "boolean" ? { ignoreCase: source.ignoreCase } : {}),
    };
  }
  return { type: "equals", ignoreCase: typeof source.ignoreCase === "boolean" ? source.ignoreCase : true };
}

function cleanManagedGrader(grader: Grader): Grader {
  if (grader.type === "equals") return { type: "equals", ignoreCase: grader.ignoreCase !== false };
  return {
    type: grader.type,
    value: grader.value ?? "",
    ...(grader.ignoreCase === false ? { ignoreCase: false } : grader.ignoreCase === true ? { ignoreCase: true } : {}),
  };
}

export function normalizeSuiteRequirement(raw: unknown, index = 0): SuiteRequirement {
  const source = rec(raw);
  const kindRaw = str(source.kind, "tool");
  const kind: SuiteRequirementKind = ["tool", "knowledge", "approval_policy", "evidence_capability"].includes(kindRaw)
    ? (kindRaw as SuiteRequirementKind)
    : "tool";
  return {
    id: str(source.id, `requirement-${index + 1}`),
    kind,
    label: str(source.label ?? source.name, str(source.id, `Requirement ${index + 1}`)),
    criteria: rec(source.criteria),
  };
}

export function normalizeSuiteRequirements(value: unknown): SuiteRequirement[] {
  return arr(value).map((item, index) => normalizeSuiteRequirement(item, index));
}

export function managedSuiteToWorkflowSuite(raw: JsonObject): WorkflowSuite {
  const id = str(raw.id);
  const requirements = normalizeSuiteRequirements(raw.requirements);
  if (Array.isArray(raw.tasks)) {
    const canonical = canonicalSuiteToWorkflowSuite(
      { ...raw, id: str(raw.id, id), title: str(raw.title ?? raw.name, str(raw.name, id)), tasks: raw.tasks, requirements },
      {
        id,
        title: str(raw.name, id),
        updatedAt: raw.updatedAt ? str(raw.updatedAt) : null,
      },
    );
    return {
      ...canonical,
      version: raw.version !== undefined ? num(raw.version, 1) : canonical.version,
      description: str(raw.description),
      ...(raw.sample === true ? { sample: true } : {}),
      ...(raw.createdAt ? { createdAt: str(raw.createdAt) } : {}),
      ...(raw.requirements !== undefined || requirements.length > 0 ? { requirements } : {}),
      raw,
    };
  }
  const cases: WorkflowSuiteCase[] = arr(raw.cases).map((item, index) => {
    const entry = rec(item);
    const caseId = str(entry.id, `case-${index + 1}`);
    return {
      id: caseId,
      title: str(entry.title, caseId),
      turns: [str(entry.input)],
      expected: str(entry.expected),
      grader: normalizeManagedGrader(entry.grader),
      primaryGraderEditable: true,
      rawTask: entry,
    };
  });
  return {
    id,
    name: str(raw.name, id),
    description: str(raw.description),
    version: num(raw.version, 1),
    cases,
    caseCount: cases.length,
    ...(raw.requirements !== undefined || requirements.length > 0 ? { requirements } : {}),
    ...(raw.sample === true ? { sample: true } : {}),
    ...(raw.createdAt ? { createdAt: str(raw.createdAt) } : {}),
    updatedAt: raw.updatedAt ? str(raw.updatedAt) : null,
    raw,
  };
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sanitizeTurnMeta(raw: unknown): JsonObject | undefined {
  const source = rec(raw);
  const meta: JsonObject = {};
  if (source.action === "send" || source.action === "cancel") meta.action = source.action;
  if (["ask", "auto", "full", "custom"].includes(String(source.approvalPolicy))) {
    meta.approvalPolicy = source.approvalPolicy;
  }
  if (Array.isArray(source.approvals)) {
    meta.approvals = source.approvals
      .map((entry) => rec(entry))
      .filter((entry) => entry.decision === "approve" || entry.decision === "deny")
      .map((entry) => ({
        ...(typeof entry.tool === "string" ? { tool: entry.tool } : {}),
        decision: entry.decision,
        ...(typeof entry.scope === "string" ? { scope: entry.scope } : {}),
      }));
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

function optionalObject(value: unknown): JsonObject | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? cloneJson(rec(value)) : undefined;
}

function canonicalTaskToWorkflowCase(task: JsonObject, index: number): WorkflowSuiteCase {
  const id = str(task.id, `case-${index + 1}`);
  const rawTurns = arr(task.turns);
  const turns = rawTurns.map((turn) => (typeof turn === "string" ? turn : str(rec(turn).content)));
  if (turns.length === 0) turns.push("");
  const turnMeta = rawTurns.map((turn) => (typeof turn === "string" ? undefined : sanitizeTurnMeta(turn)));
  const hasTurnMeta = turnMeta.some((meta) => meta !== undefined);
  const graders = arr(task.graders).map(rec);
  const ref = rec(task.referenceSolution);
  let expected = ref.finalOutput !== undefined ? str(ref.finalOutput) : "";
  let primaryIndex = graders.findIndex(
    (grader) => str(grader.type) === "text" && ["exact", "contains", "regex"].includes(str(grader.op)),
  );
  if (primaryIndex < 0) {
    primaryIndex = graders.findIndex((grader) => ["equals", "contains", "regex"].includes(str(grader.type)));
  }
  let grader: Grader = { type: "equals", ignoreCase: true };
  const primaryRaw = primaryIndex >= 0 ? graders[primaryIndex]! : undefined;
  if (primaryRaw) {
    const rawType = str(primaryRaw.type);
    if (rawType === "text") {
      const op = str(primaryRaw.op);
      if (op === "exact") {
        grader = { type: "equals", ignoreCase: primaryRaw.caseSensitive === false };
        if (!expected && typeof primaryRaw.value === "string") expected = primaryRaw.value;
      } else if (op === "contains") {
        grader = {
          type: "contains",
          value: str(primaryRaw.value),
          ignoreCase: primaryRaw.caseSensitive === undefined ? true : primaryRaw.caseSensitive === false,
        };
        if (!expected && typeof primaryRaw.value === "string") expected = primaryRaw.value;
      } else if (op === "regex") {
        grader = { type: "regex", value: str(primaryRaw.value), ignoreCase: str(primaryRaw.flags).includes("i") };
      }
    } else if (rawType === "equals") {
      grader = { type: "equals", ignoreCase: primaryRaw.ignoreCase !== false };
      if (!expected && typeof primaryRaw.value === "string") expected = primaryRaw.value;
    } else if (rawType === "contains") {
      grader = { type: "contains", value: str(primaryRaw.value), ignoreCase: primaryRaw.ignoreCase !== false };
      if (!expected && typeof primaryRaw.value === "string") expected = primaryRaw.value;
    } else if (rawType === "regex") {
      grader = { type: "regex", value: str(primaryRaw.value), ignoreCase: Boolean(primaryRaw.ignoreCase) };
    }
  }
  const extraGraders = graders.filter((_, position) => position !== primaryIndex);
  return {
    id,
    title: str(task.title, id),
    turns,
    ...(hasTurnMeta ? { turnMeta } : {}),
    expected,
    grader,
    primaryGraderEditable: primaryIndex >= 0,
    ...(primaryRaw ? { primaryGraderRaw: cloneJson(primaryRaw) } : {}),
    ...(extraGraders.length ? { extraGraders: extraGraders.map(cloneJson) } : {}),
    ...(typeof task.description === "string" ? { description: task.description } : {}),
    ...(Array.isArray(task.tags) ? { tags: task.tags.map(String) } : {}),
    ...(task.polarity === "positive" || task.polarity === "negative" ? { polarity: task.polarity } : {}),
    ...(typeof task.critical === "boolean" ? { critical: task.critical } : {}),
    ...(optionalObject(task.environment) ? { environment: optionalObject(task.environment) } : {}),
    ...(optionalObject(task.scoring) ? { scoring: optionalObject(task.scoring) } : {}),
    ...(optionalObject(task.limits) ? { limits: optionalObject(task.limits) } : {}),
    ...(optionalObject(task.datasetRef) ? { datasetRef: optionalObject(task.datasetRef) } : {}),
    ...(Array.isArray(task.graderRefs) ? { graderRefs: cloneJson(task.graderRefs.map(rec)) } : {}),
    ...(Array.isArray(task.requirementIds)
      ? { requirementIds: task.requirementIds.map((entry) => String(entry)) }
      : task.requirementRefs !== undefined
        ? { requirementIds: arr(task.requirementRefs).map((entry) => String(entry)) }
        : {}),
    ...(optionalObject(task.referenceSolution) ? { referenceSolution: optionalObject(task.referenceSolution) } : {}),
    rawTask: cloneJson(task),
  };
}

export function canonicalSuiteToWorkflowSuite(
  rawSuite: JsonObject,
  meta: { id?: string; title?: string; path?: string; hash?: string; updatedAt?: string | null; tags?: string[] } = {},
): WorkflowSuite {
  const raw = rec(rawSuite);
  const id = meta.id ?? str(raw.id);
  const cases = arr(raw.tasks).map((task, index) => canonicalTaskToWorkflowCase(rec(task), index));
  return {
    id,
    name: meta.title ?? str(raw.title, id),
    description: str(raw.description),
    version: str(raw.schemaVersion, "1.0"),
    ...(meta.path ? { path: meta.path } : {}),
    ...(meta.hash ? { hash: meta.hash } : {}),
    suiteKind: str(raw.suiteKind, "capability"),
    ...(meta.tags?.length ? { tags: meta.tags } : Array.isArray(raw.tags) ? { tags: raw.tags.map(String) } : {}),
    ...(raw.requirements !== undefined ? { requirements: normalizeSuiteRequirements(raw.requirements) } : {}),
    cases,
    caseCount: cases.length,
    updatedAt: meta.updatedAt ?? null,
    raw,
  };
}

export function normalizeDirectSuiteEntry(raw: JsonObject): WorkflowSuite {
  const id = str(raw.id);
  return {
    id,
    name: str(raw.title, id),
    description: "",
    version: str(raw.suiteKind ?? "file"),
    ...(raw.path ? { path: str(raw.path) } : {}),
    ...(raw.suiteKind ? { suiteKind: str(raw.suiteKind) } : {}),
    ...(Array.isArray(raw.tags) ? { tags: raw.tags.map(String) } : {}),
    cases: [],
    caseCount: num(raw.taskCount),
    updatedAt: raw.updatedAt ? str(raw.updatedAt) : null,
    raw,
  };
}

function serializePrimaryGrader(entry: WorkflowSuiteCase, previous: JsonObject): JsonObject {
  const raw = rec(entry.primaryGraderRaw);
  const hasRaw = Object.keys(raw).length > 0;
  const rawIsText = str(raw.type) === "text";
  const rawOp = rawIsText ? str(raw.op) : "";
  const rawType = str(raw.type);
  const rawInitialType = rawIsText
    ? rawOp === "exact"
      ? "equals"
      : rawOp === "contains"
        ? "contains"
        : rawOp === "regex"
          ? "regex"
          : ""
    : rawType === "equals" || rawType === "contains" || rawType === "regex"
      ? rawType
      : "";
  const grader = entry.grader;
  if (!hasRaw || rawInitialType !== grader.type) {
    const result: JsonObject = {};
    if (hasRaw) {
      for (const key of ["label", "weight", "hardGate", "required", "dimension", "scope"] as const) {
        if (raw[key] !== undefined) result[key] = raw[key];
      }
    }
    if (grader.type === "equals") {
      return { ...result, type: "text", op: "exact", value: entry.expected, caseSensitive: grader.ignoreCase === false };
    }
    if (grader.type === "contains") {
      return {
        ...result,
        type: "text",
        op: "contains",
        value: grader.value ?? entry.expected,
        caseSensitive: grader.ignoreCase === false,
      };
    }
    const flags = grader.ignoreCase ? "i" : "";
    return {
      ...result,
      type: "text",
      op: "regex",
      value: grader.value ?? "",
      ...(flags ? { flags } : {}),
    };
  }

  const result: JsonObject = {};
  for (const [key, value] of Object.entries(raw)) {
    if (["type", "op", "value", "flags", "caseSensitive", "ignoreCase"].includes(key)) continue;
    result[key] = cloneJson(value);
  }
  const rawCaseSensitive = rawIsText
    ? (raw.caseSensitive as boolean | undefined) ?? (rawOp === "exact")
    : raw.ignoreCase === false;
  const desiredCaseSensitive = grader.ignoreCase === false;

  if (grader.type === "equals") {
    const previousReference = rec(previous.referenceSolution);
    const previousExpected =
      typeof previousReference.finalOutput === "string"
        ? previousReference.finalOutput
        : typeof raw.value === "string"
          ? raw.value
          : "";
    result.type = "text";
    result.op = "exact";
    result.value = entry.expected !== previousExpected ? entry.expected : raw.value !== undefined ? cloneJson(raw.value) : entry.expected;
    if (desiredCaseSensitive !== rawCaseSensitive) {
      result.caseSensitive = desiredCaseSensitive;
    } else if (rawIsText && raw.caseSensitive !== undefined) {
      result.caseSensitive = raw.caseSensitive;
    } else if (!rawIsText) {
      result.caseSensitive = desiredCaseSensitive;
    }
    return result;
  }

  if (grader.type === "contains") {
    const initialValue = typeof raw.value === "string" ? raw.value : "";
    result.type = "text";
    result.op = "contains";
    result.value = (grader.value ?? "") !== initialValue ? (grader.value ?? "") : raw.value !== undefined ? cloneJson(raw.value) : "";
    const rawContainsCaseSensitive = rawIsText ? (raw.caseSensitive as boolean | undefined) ?? false : raw.ignoreCase === false;
    if (desiredCaseSensitive !== rawContainsCaseSensitive) {
      result.caseSensitive = desiredCaseSensitive;
    } else if (rawIsText && raw.caseSensitive !== undefined) {
      result.caseSensitive = raw.caseSensitive;
    } else if (!rawIsText) {
      result.caseSensitive = desiredCaseSensitive;
    }
    return result;
  }

  const initialPattern = str(raw.value);
  result.type = "text";
  result.op = "regex";
  result.value = (grader.value ?? "") !== initialPattern ? (grader.value ?? "") : raw.value !== undefined ? raw.value : "";
  const rawFlags = typeof raw.flags === "string" ? raw.flags : !rawIsText && raw.ignoreCase === true ? "i" : "";
  if (rawIsText && typeof raw.flags === "string") {
    if (raw.flags.includes("i") === grader.ignoreCase) {
      if (raw.flags) result.flags = raw.flags;
    } else {
      const nextFlags = `${raw.flags.replace(/i/g, "")}${grader.ignoreCase ? "i" : ""}`;
      if (nextFlags) result.flags = nextFlags;
    }
    return result;
  }
  const initialIgnoreCase = rawIsText ? rawFlags.includes("i") : Boolean(raw.ignoreCase);
  if (grader.ignoreCase !== initialIgnoreCase) {
    const nextFlags = `${rawFlags.replace(/i/g, "")}${grader.ignoreCase ? "i" : ""}`;
    if (nextFlags) result.flags = nextFlags;
  }
  return result;
}

function canonicalTaskBase(source: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const key of [
    "description",
    "tags",
    "polarity",
    "critical",
    "environment",
    "scoring",
    "limits",
    "datasetRef",
    "graderRefs",
    "requirementIds",
    "requirementRefs",
    "referenceSolution",
  ] as const) {
    if (source[key] !== undefined) out[key] = cloneJson(source[key]);
  }
  return out;
}

export function workflowSuiteToCanonical(suite: WorkflowSuite): JsonObject {
  const raw = rec(suite.raw);
  const previousTasks = arr(raw.tasks).map(rec);
  const byId = new Map(previousTasks.map((task) => [str(task.id), task]));
  const tasks = suite.cases.map((entry, index) => {
    const source = byId.get(entry.id) ?? rec(entry.rawTask);
    const previous = { ...canonicalTaskBase(source), ...canonicalTaskBase(rec(entry.rawTask)) };
    const turns: JsonObject[] = entry.turns.map((content, turnIndex) => {
      const meta =
        entry.turnMeta !== undefined
          ? sanitizeTurnMeta(entry.turnMeta[turnIndex])
          : undefined;
      return { ...(meta ?? {}), content };
    });
    if (turns.length === 0) turns.push({ content: "" });
    const graders: JsonObject[] = [];
    if (entry.primaryGraderEditable !== false) graders.push(serializePrimaryGrader(entry, previous));
    graders.push(...(entry.extraGraders ?? []).map((grader) => cloneJson(grader)));

    const preserved: JsonObject = {};
    const reserved = new Set([
      "id",
      "title",
      "turns",
      "graders",
      "description",
      "tags",
      "polarity",
      "critical",
      "environment",
      "scoring",
      "limits",
      "datasetRef",
      "graderRefs",
      "requirementIds",
      "requirementRefs",
      "referenceSolution",
    ]);
    for (const origin of [source, rec(entry.rawTask)]) {
      for (const [key, value] of Object.entries(origin)) {
        if (!reserved.has(key) && value !== undefined) preserved[key] = cloneJson(value);
      }
    }
    const task: JsonObject = {
      ...preserved,
      id: entry.id.trim() || `case-${index + 1}`,
      title: entry.title.trim() || entry.id.trim() || "case",
      turns,
      graders,
    };
    if (entry.description !== undefined && entry.description.length > 0) {
      task.description = entry.description;
    }
    if (entry.tags !== undefined) task.tags = [...entry.tags];
    if (entry.polarity !== undefined) task.polarity = entry.polarity;
    if (entry.critical !== undefined) task.critical = entry.critical;
    if (entry.environment !== undefined) task.environment = cloneJson(entry.environment);
    if (entry.scoring !== undefined) task.scoring = cloneJson(entry.scoring);
    if (entry.limits !== undefined) task.limits = cloneJson(entry.limits);
    if (entry.datasetRef !== undefined) task.datasetRef = cloneJson(entry.datasetRef);
    if (entry.graderRefs !== undefined) task.graderRefs = cloneJson(entry.graderRefs);
    if (entry.requirementIds !== undefined) task.requirementIds = [...entry.requirementIds];
    if (entry.referenceSolution !== undefined) {
      const nextReference = cloneJson(entry.referenceSolution);
      if (
        typeof nextReference.finalOutput === "string" &&
        entry.expected !== nextReference.finalOutput
      ) {
        nextReference.finalOutput = entry.expected;
      }
      task.referenceSolution = nextReference;
    }
    return task;
  });

  const next: JsonObject = {
    schemaVersion: str(raw.schemaVersion, "1.0"),
    id: suite.id.trim() || "suite",
    title: suite.name.trim() || suite.id.trim() || "suite",
    suiteKind: suite.suiteKind || str(raw.suiteKind, "capability"),
    tasks,
  };
  if (suite.description) next.description = suite.description;
  if (suite.tags !== undefined) next.tags = [...suite.tags];
  const rawRequirements = suite.requirements !== undefined ? suite.requirements : raw.requirements;
  if (rawRequirements !== undefined) {
    next.requirements = normalizeSuiteRequirements(rawRequirements).map((requirement) => ({
      id: requirement.id,
      kind: requirement.kind,
      label: requirement.label,
      criteria: cloneJson(requirement.criteria),
    }));
  }
  return next;
}

export function workflowSuiteToManagedPayload(input: SuiteInput): {
  name: string;
  description: string;
  requirements?: SuiteRequirement[];
  tasks: JsonObject[];
} {
  const canonical = workflowSuiteToCanonical({
    id: input.id?.trim() || suiteSlug(input.name),
    name: input.name.trim(),
    description: (input.description ?? "").trim(),
    version: "1.0",
    ...(input.suiteKind ? { suiteKind: input.suiteKind } : {}),
    ...(input.tags !== undefined ? { tags: input.tags } : {}),
    ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
    ...(input.raw ? { raw: input.raw } : {}),
    cases: input.cases,
  });
  const requirements = canonical.requirements !== undefined ? normalizeSuiteRequirements(canonical.requirements) : undefined;
  return {
    name: input.name.trim(),
    description: (input.description ?? "").trim(),
    ...(requirements !== undefined ? { requirements } : {}),
    tasks: arr(canonical.tasks).map(rec),
  };
}

export function managedInputFromCanonicalSuite(raw: JsonObject): { input: SuiteInput; issues: Array<{ path: string; message: string }> } {
  const source = rec(raw);
  const issues: Array<{ path: string; message: string }> = [];
  const id = str(source.id).trim();
  const name = str(source.title).trim() || id;
  if (!id) issues.push({ path: "id", message: "Suite id is required" });
  if (!name) issues.push({ path: "title", message: "Suite title is required" });
  const workflow = canonicalSuiteToWorkflowSuite(source, {
    ...(id ? { id } : {}),
    ...(name ? { title: name } : {}),
  });
  return {
    input: {
      ...(id ? { id } : {}),
      name,
      description: str(source.description),
      ...(source.suiteKind ? { suiteKind: str(source.suiteKind) } : {}),
      ...(Array.isArray(source.tags) ? { tags: source.tags.map(String) } : {}),
      ...(source.requirements !== undefined ? { requirements: normalizeSuiteRequirements(source.requirements) } : {}),
      raw: source,
      cases: workflow.cases,
    },
    issues,
  };
}

export function suiteSlug(value: string): string {
  const slug = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "suite";
}

export function normalizeSuitePreview(raw: unknown): SuitePreviewResult {
  const envelope = rec(raw);
  const plan = rec(envelope.plan ?? envelope);
  const manifest = arr(plan.manifest ?? envelope.manifest).map(rec);
  const trialIds = Array.isArray(plan.trialIds ?? envelope.trialIds)
    ? arr(plan.trialIds ?? envelope.trialIds).map(String)
    : manifest.map((entry) => str(entry.trialId ?? `${str(entry.taskId)}:${str(entry.trial)}`));
  const mapList = (value: unknown, fallback: string) =>
    arr(value).map((item) => {
      if (typeof item === "string") return { message: item };
      const entry = rec(item);
      return {
        ...(entry.code ? { code: str(entry.code) } : {}),
        message: str(entry.message ?? entry.code, fallback),
      };
    });
  const issues = arr(plan.issues ?? envelope.issues).map((item) => {
    if (typeof item === "string") return { message: item };
    const entry = rec(item);
    return {
      ...(entry.path ? { path: str(entry.path) } : {}),
      message: str(entry.message, "Invalid value"),
    };
  });
  const blockers = mapList(plan.blockers ?? envelope.blockers, "Validation blocker");
  const warnings = mapList(plan.warnings ?? envelope.warnings, "Validation warning");
  const ok = Boolean(plan.ok ?? envelope.ok ?? (blockers.length === 0 && issues.length === 0));
  return {
    ok,
    ...(plan.suiteHash ?? envelope.suiteHash ? { suiteHash: str(plan.suiteHash ?? envelope.suiteHash) } : {}),
    ...(plan.digest ?? envelope.digest ? { digest: str(plan.digest ?? envelope.digest) } : {}),
    trialIds,
    blockers,
    warnings,
    issues,
    ...(manifest.length ? { manifest } : {}),
    raw: envelope,
  };
}

function normalizeReadinessBlockers(value: unknown): ReadinessBlocker[] {
  return arr(value).map((item) => {
    if (typeof item === "string") return { code: "BLOCKED", message: item };
    const entry = rec(item);
    return {
      code: str(entry.code, "BLOCKED"),
      message: str(entry.message ?? entry.reason ?? entry.code, "Blocked"),
      ...(Array.isArray(entry.taskIds) ? { taskIds: entry.taskIds.map(String) } : {}),
      ...(typeof entry.requirementId === "string" ? { requirementId: entry.requirementId } : {}),
      ...(typeof entry.kind === "string" ? { kind: entry.kind } : {}),
    };
  });
}

export function normalizeReadiness(raw: unknown): ReadinessResult {
  const envelope = rec(raw);
  const source = rec(envelope.readiness ?? envelope);
  const requirements: RequirementReadiness[] = arr(source.requirements).map((item, index) => {
    const entry = rec(item);
    const status = entry.status === "ready" || entry.status === "missing" || entry.status === "unverified" ? entry.status : "unverified";
    return {
      requirementId: str(entry.requirementId ?? entry.id, `requirement-${index + 1}`),
      kind: str(entry.kind, "tool"),
      label: str(entry.label, str(entry.requirementId ?? entry.id, `Requirement ${index + 1}`)),
      status,
      reason: str(entry.reason, status === "ready" ? "Ready" : status === "missing" ? "Missing" : "Unverified"),
      taskIds: arr(entry.taskIds).map(String),
      ...(entry.observed && typeof entry.observed === "object" && !Array.isArray(entry.observed) ? { observed: rec(entry.observed) } : {}),
    };
  });
  const tasks: TaskReadiness[] = arr(source.tasks).map((item, index) => {
    const entry = rec(item);
    return {
      taskId: str(entry.taskId ?? entry.id, `task-${index + 1}`),
      ...(typeof entry.title === "string" ? { title: entry.title } : {}),
      status: entry.status === "ready" ? "ready" : "blocked",
      requirementIds: arr(entry.requirementIds).map(String),
      blockers: normalizeReadinessBlockers(entry.blockers),
    };
  });
  const blockers = normalizeReadinessBlockers(source.blockers);
  const unverified = normalizeReadinessBlockers(source.unverified);
  const status = source.status === "ready" && blockers.length === 0 ? "ready" : "blocked";
  const blockedTaskIds = Array.isArray(source.blockedTaskIds)
    ? source.blockedTaskIds.map(String)
    : tasks.filter((task) => task.status === "blocked").map((task) => task.taskId);
  const eligibleTaskIds = Array.isArray(source.eligibleTaskIds)
    ? source.eligibleTaskIds.map(String)
    : tasks.filter((task) => task.status === "ready").map((task) => task.taskId);
  return {
    ...(typeof source.suiteId === "string" ? { suiteId: source.suiteId } : {}),
    ...(typeof source.suiteVersion === "number" ? { suiteVersion: source.suiteVersion } : {}),
    targetId: str(source.targetId, str(envelope.targetId)),
    ...(source.deployment && typeof source.deployment === "object" && !Array.isArray(source.deployment)
      ? { deployment: rec(source.deployment) as ReadinessResult["deployment"] }
      : {}),
    status,
    requirements,
    tasks,
    eligibleTaskIds,
    blockedTaskIds,
    blockers,
    warnings: arr(source.warnings).map((item) => {
      if (typeof item === "string") return { message: item };
      const entry = rec(item);
      return {
        ...(typeof entry.code === "string" ? { code: entry.code } : {}),
        message: str(entry.message ?? entry.code, "Warning"),
      };
    }),
    ...(typeof source.observedAt === "string" ? { observedAt: source.observedAt } : {}),
    unverified,
    raw: source,
  };
}

export function readinessFromError(error: unknown): ReadinessResult | null {
  if (!error || typeof error !== "object") return null;
  const record = error as { payload?: unknown; readiness?: unknown };
  const payload = rec(record.payload);
  const body = rec(payload.error);
  const candidate = body.readiness ?? payload.readiness ?? record.readiness;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) return null;
  return normalizeReadiness(candidate);
}

function normalizeResourceEntries(value: unknown): ResourceEntry[] {
  return arr(value).map((item, index) => {
    if (typeof item === "string") return { id: item, name: item };
    const entry = rec(item);
    return {
      ...entry,
      ...(entry.id !== undefined ? { id: str(entry.id) } : {}),
      ...(entry.name !== undefined ? { name: str(entry.name) } : {}),
      ...(entry.label === undefined && entry.name === undefined && entry.id === undefined
        ? { name: `Resource ${index + 1}` }
        : {}),
    };
  });
}

export function normalizeTargetResources(raw: unknown): TargetResources {
  const source = rec(raw);
  const resources = rec(source.resources);
  return {
    targetId: str(source.targetId),
    ...(typeof source.kind === "string" ? { kind: source.kind } : {}),
    ...(source.deployment && typeof source.deployment === "object" && !Array.isArray(source.deployment)
      ? { deployment: rec(source.deployment) as TargetResources["deployment"] }
      : {}),
    resources: {
      ...resources,
      tools: normalizeResourceEntries(resources.tools),
      knowledge: normalizeResourceEntries(resources.knowledge),
      approvalPolicies: normalizeResourceEntries(resources.approvalPolicies ?? resources.approval_policies),
      evidenceCapabilities: normalizeResourceEntries(resources.evidenceCapabilities ?? resources.evidence_capabilities),
    },
    ...(typeof source.observedAt === "string" ? { observedAt: source.observedAt } : {}),
    warnings: arr(source.warnings).map((item) => (typeof item === "string" ? item : str(rec(item).message ?? rec(item).code, "Warning"))),
    unverified: arr(source.unverified).map((item) => (typeof item === "string" ? item : str(rec(item).message ?? rec(item).code, "Unverified"))),
    raw: source,
  };
}

function unavailableReadiness(targetId: string, message: string): ReadinessResult {
  return normalizeReadiness({
    targetId,
    status: "blocked",
    deployment: {},
    requirements: [],
    tasks: [],
    eligibleTaskIds: [],
    blockedTaskIds: [],
    blockers: [{ code: "READINESS_UNAVAILABLE", message }],
    warnings: [],
    unverified: [{ code: "READINESS_UNAVAILABLE", message }],
  });
}

export function normalizeSuiteRevisions(raw: Record<string, unknown>, mode: WorkflowMode): WorkflowSuiteRevision[] {
  const revisions = arr(raw.revisions).map(rec);
  if (mode === "direct") {
    return revisions
      .map((entry, index) => ({
        id: str(entry.suiteHash, `revision-${index + 1}`),
        action: "run",
        hash: str(entry.suiteHash),
        version: str(entry.suiteHash).slice(0, 12),
        ...(entry.firstRunAt ? { createdAt: str(entry.firstRunAt) } : {}),
        ...(entry.lastRunAt ? { lastRunAt: str(entry.lastRunAt) } : {}),
        ...(entry.runCount !== undefined ? { runCount: num(entry.runCount) } : {}),
      }))
      .reverse();
  }
  return revisions.map((entry, index) => ({
    id: str(entry.id, `revision-${index + 1}`),
    version: entry.version !== undefined ? num(entry.version) : undefined,
    action: str(entry.action, "updated"),
    ...(entry.hash ? { hash: str(entry.hash) } : {}),
    ...(entry.name ? { name: str(entry.name) } : {}),
    ...(entry.description ? { description: str(entry.description) } : {}),
    ...(entry.createdAt ? { createdAt: str(entry.createdAt) } : {}),
    ...(entry.createdBy ? { createdBy: str(entry.createdBy) } : {}),
    ...(entry.restoredFromVersion !== undefined ? { restoredFromVersion: num(entry.restoredFromVersion) } : {}),
  }));
}

export function normalizeManagedTarget(raw: JsonObject): WorkflowTarget {
  const source = rec(raw);
  const id = str(source.id);
  return {
    id,
    name: str(source.name, id),
    kind: str(source.kind ?? "http-json"),
    config: rec(source.config),
    ...(Array.isArray(source.capabilities) ? { capabilities: { declared: source.capabilities } } : {}),
    ...(source.sample === true ? { sample: true } : {}),
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    updatedAt: source.updatedAt ? str(source.updatedAt) : null,
    raw: source,
  };
}

export function normalizeDirectTarget(raw: JsonObject, config?: JsonObject): WorkflowTarget {
  const source = rec(raw);
  const id = str(source.id);
  return {
    id,
    name: str(source.title ?? source.name, id),
    kind: str(source.adapter ?? source.kind ?? "fixture"),
    config: rec(config ?? source.config),
    ...(source.capabilities && typeof source.capabilities === "object" && !Array.isArray(source.capabilities)
      ? { capabilities: rec(source.capabilities) }
      : {}),
    ...(source.path ? { path: str(source.path) } : {}),
    ...(source.internal === true ? { sample: true } : {}),
    updatedAt: source.updatedAt ? str(source.updatedAt) : null,
    raw: source,
  };
}

function directTargetPayload(input: { id?: string; name: string; kind: string; config: JsonObject }): JsonObject {
  const config = rec(input.config);
  delete config.hasApiKey;
  return {
    ...config,
    id: input.id?.trim() || str(config.id) || suiteSlug(input.name),
    title: input.name.trim(),
    adapter: input.kind,
  };
}

function directTargetBlockerList(value: unknown): string[] {
  return arr(value)
    .map((item) => {
      if (typeof item === "string") return item;
      const entry = rec(item);
      return str(entry.message ?? entry.code, "Capability blocker");
    })
    .filter(Boolean);
}

export function normalizeManagedBaseline(raw: JsonObject, activeId?: string): WorkflowBaseline {
  const source = rec(raw);
  const id = str(source.id);
  return {
    id,
    runId: str(source.runId),
    label: str(source.label, source.runId ? `job ${str(source.runId).slice(0, 8)}` : "Baseline"),
    active: source.active === true || source.isActive === true || (activeId !== undefined && id === activeId),
    ...(source.suiteId ? { suiteId: str(source.suiteId) } : {}),
    ...(source.scopeKey ? { scopeKey: str(source.scopeKey) } : {}),
    ...(source.note !== undefined && source.note !== null ? { note: str(source.note) } : { note: null }),
    ...(source.reason ? { reason: str(source.reason) } : {}),
    ...(source.previousBaselineId ? { previousBaselineId: str(source.previousBaselineId) } : {}),
    ...(source.approvedBy ? { approvedBy: str(source.approvedBy) } : {}),
    ...(source.createdBy ? { createdBy: str(source.createdBy) } : {}),
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    raw: source,
  };
}

export function normalizeDirectBaseline(raw: JsonObject, activeId?: string): WorkflowBaseline {
  const source = rec(raw);
  const id = str(source.id, str(source.baselineId));
  return {
    id,
    runId: str(source.runId, source.baselineRunId ? str(source.baselineRunId) : ""),
    label: str(source.label ?? source.note, source.runId ? `job ${str(source.runId).slice(0, 8)}` : id),
    active: source.active === true || source.isActive === true || (activeId !== undefined && id === activeId),
    ...(source.suiteId ? { suiteId: str(source.suiteId) } : {}),
    ...(source.scopeKey ? { scopeKey: str(source.scopeKey) } : {}),
    ...(source.note !== undefined && source.note !== null ? { note: str(source.note) } : { note: null }),
    ...(source.reason ? { reason: str(source.reason) } : {}),
    ...(source.previousBaselineId ? { previousBaselineId: str(source.previousBaselineId) } : {}),
    ...(source.approvedBy ? { approvedBy: str(source.approvedBy) } : {}),
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    raw: source,
  };
}

export function normalizeBaselineResolution(raw: unknown): BaselineResolution {
  const source = rec(rec(raw).resolution ?? raw);
  return {
    status: str(source.status, "unknown"),
    ...(source.runId ? { runId: str(source.runId) } : {}),
    ...(source.suiteId ? { suiteId: str(source.suiteId) } : {}),
    ...(source.scopeKey ? { scopeKey: str(source.scopeKey) } : {}),
    ...(source.reason ? { reason: str(source.reason) } : {}),
    blockers: strList(source.blockers),
    ...(source.baseline && typeof source.baseline === "object" && !Array.isArray(source.baseline) ? { baseline: rec(source.baseline) } : {}),
    ...(source.baselineRunId ? { baselineRunId: str(source.baselineRunId) } : {}),
    ...(Array.isArray(source.suggestions) ? { suggestions: arr(source.suggestions).map(rec) } : {}),
    raw: source,
  };
}

function normalizeBaselineEvents(raw: JsonObject): WorkflowBaselineEvent[] {
  return arr(raw.events ?? raw.audit).map((item, index) => {
    const entry = rec(item);
    const rawEvent = rec(entry.raw);
    return {
      id: str(entry.id ?? entry.eventId, `event-${index + 1}`),
      action: str(entry.action ?? rawEvent.action ?? entry.type, "event"),
      ...(entry.reason ?? rawEvent.reason ? { reason: str(entry.reason ?? rawEvent.reason) } : {}),
      ...(entry.actor ?? rawEvent.actor ?? entry.actorEmail ? { actor: str(entry.actor ?? rawEvent.actor ?? entry.actorEmail) } : {}),
      ...(entry.baselineId ?? rawEvent.baselineId ? { baselineId: str(entry.baselineId ?? rawEvent.baselineId) } : {}),
      ...(entry.createdAt ?? rawEvent.createdAt ? { createdAt: str(entry.createdAt ?? rawEvent.createdAt) } : {}),
      raw: { ...rawEvent, ...entry },
    };
  });
}

export function normalizeTool(raw: JsonObject): WorkflowTool {
  const source = rec(raw);
  const credentialNames = Array.isArray(source.credentialNames) ? source.credentialNames.map(String) : Object.keys(rec(source.maskedCredentials));
  const maskedCredentials: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(rec(source.maskedCredentials))) {
    maskedCredentials[key] = typeof value === "string" ? value : null;
  }
  return {
    id: str(source.id),
    name: str(source.name, str(source.id)),
    kind: str(source.kind, "custom"),
    ...(source.description ? { description: str(source.description) } : {}),
    ...(source.url ? { url: str(source.url) } : {}),
    inputSchema: rec(source.inputSchema),
    config: rec(source.config),
    ...(Array.isArray(source.requiredGrants) ? { requiredGrants: source.requiredGrants.map(String) } : {}),
    ...(source.requiresApproval === true ? { requiresApproval: true } : {}),
    ...(typeof source.timeoutMs === "number" ? { timeoutMs: source.timeoutMs } : {}),
    credentialNames,
    maskedCredentials,
    hasCredentials: Boolean(source.hasCredentials ?? credentialNames.length > 0),
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

export function normalizeWebSearchProvider(raw: JsonObject): WorkflowWebSearchProvider {
  const source = rec(raw);
  return {
    id: str(source.id ?? source.provider),
    name: str(source.name, str(source.id ?? source.provider)),
    defaultBaseUrl: str(source.defaultBaseUrl),
    hasApiKey: Boolean(source.hasApiKey),
    maskedKey: source.maskedKey ? str(source.maskedKey) : null,
    baseUrl: str(source.baseUrl),
  };
}

export function normalizeWebSearchSettings(raw: JsonObject): WorkflowWebSearchSettings {
  return {
    secretsConfigured: Boolean(rec(raw).secretsConfigured),
    providers: arr(rec(raw).providers).map((item) => normalizeWebSearchProvider(rec(item))),
  };
}

export function normalizeMcpConnection(raw: JsonObject): WorkflowMcpConnection {
  const source = rec(raw);
  return {
    id: str(source.id),
    name: str(source.name, str(source.id)),
    serverUrl: str(source.serverUrl),
    transport: str(source.transport, "streamable_http"),
    authType: str(source.authType, "none"),
    ...(source.catalogueId ? { catalogueId: str(source.catalogueId) } : {}),
    ...(Array.isArray(source.includeTools) ? { includeTools: source.includeTools.map(String) } : {}),
    ...(source.risk ? { risk: str(source.risk) } : {}),
    hasToken: Boolean(source.hasToken),
    maskedToken: source.maskedToken ? str(source.maskedToken) : null,
    ...(source.createdAt ? { createdAt: str(source.createdAt) } : {}),
    ...(source.updatedAt ? { updatedAt: str(source.updatedAt) } : {}),
    raw: source,
  };
}

/* ------------------------------------------------------------ managed API *//* ------------------------------------------------------------ managed API *//* ------------------------------------------------------------ managed API *//* ------------------------------------------------------------ managed API */

export function createManagedWorkflowClient(workspaceId: string): WorkflowClient {
  return {
    mode: "managed",
    sourceKey: `managed:${workspaceId}`,
    capabilities: {
      profiles: true,
      profileEdit: true,
      planEdit: true,
      planRunnerAssignment: true,
      datasets: true,
      datasetPin: true,
      graders: true,
      targetTrust: true,
      targetLiveTest: true,
      triage: true,
      regressionSync: true,
      captures: true,
      captureReview: false,
      hostedConnections: true,
      agentServerConnections: false,
      profileInstall: true,
      privateRunners: true,
      oauth: "managed-replacement",
      preflightRequiresConnection: false,
      restoreProfileToDraft: true,
      suiteEdit: true,
      suiteMultiTurn: true,
      suiteDelete: true,
      suiteRevert: true,
      suitePreview: true,
    },
    newProfileTemplate(id = "") {
      return {
        name: id || "support-agent",
        description: "",
        runtimeKind: "nexus",
        instructions: "",
        model: { model: "openrouter/free" },
      };
    },
    profileDraftPlaceholder() {
      return '{\n  "name": "support-agent",\n  "description": "Support replies",\n  "runtimeKind": "nexus",\n  "instructions": "Answer using the workspace policy.",\n  "model": { "model": "openrouter/free" }\n}';
    },
    async listProfiles(filters = {}, signal) {
      const result = await managedApi.profiles(workspaceId, filters, signal);
      return result.profiles.map((item) => normalizeManagedProfile(rec(item)));
    },
    async getProfile(id, signal) {
      const [{ profile }, { revisions }] = await Promise.all([
        managedApi.profile(workspaceId, id, signal),
        managedApi.profileRevisions(workspaceId, id, signal),
      ]);
      const base = normalizeManagedProfile(rec(profile));
      const normalizedRevisions: ProfileRevisionRecord[] = revisions
        .map((entry) => {
          const revision = rec(entry);
          return {
            revision: num(revision.revision),
            checksum: str(revision.checksum ?? revision.contentHash),
            contentHash: str(revision.contentHash ?? revision.checksum),
            ...(revision.publishedAt ? { publishedAt: str(revision.publishedAt) } : {}),
            ...(revision.createdAt ? { createdAt: str(revision.createdAt) } : {}),
            ...(revision.publishedBy ? { publishedBy: str(revision.publishedBy) } : {}),
            ...(revision.immutable !== undefined ? { immutable: Boolean(revision.immutable) } : {}),
            draft: rec(revision.draft),
          };
        })
        .sort((a, b) => b.revision - a.revision);
      return { ...base, revisions: normalizedRevisions, preflight: null };
    },
    async validateProfile(draft) {
      try {
        const result = await managedApi.validateProfile(workspaceId, draft);
        return { ok: true, draft: rec(result.draft), issues: [] };
      } catch (error) {
        if (error instanceof ApiError && error.issues) {
          return { ok: false, issues: error.issues };
        }
        throw error;
      }
    },
    async createProfile(input) {
      const result = await managedApi.createProfile(workspaceId, { draft: input.draft, ...(input.id ? { id: input.id } : {}) });
      const id = profileIdFrom(result);
      if (input.publish) await managedApi.publishProfile(workspaceId, id);
      return { id };
    },
    async uploadProfileDocument(input) {
      const result = await managedApi.uploadProfileDocument(workspaceId, input);
      const document = rec(result.document);
      const name = str(document.name);
      const sha256 = str(document.sha256);
      const mimeType = str(document.mimeType) || "application/octet-stream";
      const artifactKey = str(document.artifactKey);
      const sizeBytes = num(document.sizeBytes, Number.NaN);
      if (!name || !/^[a-f0-9]{64}$/i.test(sha256) || !artifactKey || !Number.isFinite(sizeBytes) || sizeBytes < 0) {
        throw new Error("Profile document upload response is invalid");
      }
      return { name, sha256: sha256.toLowerCase(), sizeBytes, mimeType, artifactKey };
    },
    async saveProfileDraft(id, draft) {
      await managedApi.saveProfileDraft(workspaceId, id, draft);
    },
    async discardProfileDraft(id) {
      await managedApi.discardProfileDraft(workspaceId, id);
    },
    async restoreProfileRevision(id, revision) {
      await managedApi.restoreProfileRevision(workspaceId, id, revision);
    },
    async publishProfile(id, note) {
      await managedApi.publishProfile(workspaceId, id, note);
    },
    async duplicateProfile(id, body) {
      const result = await managedApi.duplicateProfile(workspaceId, id, {
        id: body.newId,
        ...(body.name ? { name: body.name } : {}),
      });
      return { id: profileIdFrom(result) || body.newId };
    },
    async archiveProfile(id, restore = false) {
      if (restore) await managedApi.restoreProfile(workspaceId, id);
      else await managedApi.archiveProfile(workspaceId, id);
    },
    async attachProfileSuite(id, suiteId, action) {
      if (action === "attach") await managedApi.attachProfileSuite(workspaceId, id, suiteId);
      else await managedApi.detachProfileSuite(workspaceId, id, suiteId);
    },
    async preflightProfile(id) {
      const result = await managedApi.preflightProfile(workspaceId, id);
      return normalizePreflight(result.preflight);
    },
    async profileInstallDestinations(signal) {
      const result = await managedApi.profileInstallDestinations(workspaceId, signal);
      return normalizeInstallDestinations(result);
    },
    async previewProfileInstall(profileId, revision, input) {
      const result = await managedApi.previewProfileInstall(workspaceId, profileId, revision, input);
      return normalizeInstallPreview(result);
    },
    async installProfile(profileId, input) {
      const result = await managedApi.createProfileInstallation(workspaceId, profileId, input);
      return { installation: normalizeProfileInstallation(result), replayed: Boolean(result.replayed) };
    },
    async listProfileInstallations(filters = {}, signal) {
      const result = await managedApi.profileInstallations(workspaceId, filters, signal);
      return normalizeProfileInstallations(result);
    },
    async previewProfileInstallationUpgrade(installationId, input) {
      const result = await managedApi.profileInstallationUpgradePreview(workspaceId, installationId, input);
      return normalizeInstallPreview(result);
    },
    async previewProfileInstallationRebind(installationId, input) {
      const result = await managedApi.profileInstallationRebindPreview(workspaceId, installationId, input);
      return normalizeInstallPreview(result);
    },
    async upgradeProfileInstallation(installationId, input) {
      const result = await managedApi.upgradeProfileInstallation(workspaceId, installationId, input);
      return { installation: normalizeProfileInstallation(result), replayed: Boolean(result.replayed) };
    },
    async rebindProfileInstallation(installationId, input) {
      const result = await managedApi.rebindProfileInstallation(workspaceId, installationId, input);
      return { installation: normalizeProfileInstallation(result), replayed: Boolean(result.replayed) };
    },
    async startProfileInstallOauth(input) {
      return await managedApi.startProfileInstallOauth(workspaceId, input);
    },
    async listEnvironments(includeArchived = false, signal) {
      const result = await managedApi.environments(workspaceId, includeArchived, signal);
      return arr(result.environments).map((item) => normalizeEnvironmentRecord(item, workspaceId));
    },
    async getEnvironment(id, revision, signal) {
      const result = await managedApi.environment(workspaceId, id, revision, signal);
      const environment = normalizeEnvironmentRecord(result.environment, workspaceId);
      const revisions = arr(result.revisions).map((item) => normalizeEnvironmentRecord(item, workspaceId));
      return { environment, revisions };
    },
    async previewEnvironment(id, body = {}, signal) {
      const result = await managedApi.previewEnvironment(workspaceId, id, body, signal);
      return normalizeEnvironmentPreview(result.preview, id, workspaceId);
    },
    async createEnvironment(input) {
      const result = await managedApi.createEnvironment(workspaceId, input);
      return { environment: normalizeEnvironmentRecord(result.environment, workspaceId), createdRevision: Boolean(result.createdRevision) };
    },
    async updateEnvironment(id, input) {
      const result = await managedApi.updateEnvironment(workspaceId, id, input);
      return { environment: normalizeEnvironmentRecord(result.environment, workspaceId), createdRevision: Boolean(result.createdRevision) };
    },
    async archiveEnvironment(id, reason) {
      const result = await managedApi.archiveEnvironment(workspaceId, id, reason);
      return normalizeEnvironmentRecord(result.environment, workspaceId);
    },
    async listEnvironmentLeases(filters = {}, signal) {
      const result = await managedApi.environmentLeases(workspaceId, filters, signal);
      return arr(result.leases).map(normalizeEnvironmentLease);
    },
    async listEnvironmentQuarantines(status, signal) {
      const result = await managedApi.environmentQuarantines(workspaceId, status, signal);
      return arr(result.quarantines).map(normalizeEnvironmentQuarantine);
    },
    async exportProfile(id, fallbackName) {
      return await managedDownloadBlob(`/api/workspaces/${workspaceId}/profiles/${encodeURIComponent(id)}/export`, fallbackName);
    },
    async importProfile(payload, preview) {
      return await managedApi.importProfile(workspaceId, { draft: payload, profile: payload }, preview);
    },

    async listSuites(signal) {
      const result = await managedApi.suites(workspaceId, signal);
      return result.suites.map((item) => managedSuiteToWorkflowSuite(rec(item)));
    },
    async getSuite(id, signal) {
      const result = await managedApi.suite(workspaceId, id, signal);
      return managedSuiteToWorkflowSuite(rec(result.suite));
    },
    async previewSuite(input) {
      const result = await managedApi.previewSuite(workspaceId, workflowSuiteToManagedPayload(input));
      return normalizeSuitePreview(result);
    },
    async createSuite(input) {
      const result = await managedApi.createSuite(workspaceId, workflowSuiteToManagedPayload(input));
      return { id: str(result.suite.id) };
    },
    async updateSuite(id, input, expected = {}) {
      const result = await managedApi.updateSuite(workspaceId, id, {
        ...workflowSuiteToManagedPayload(input),
        ...(expected.expectedVersion !== undefined ? { expectedVersion: expected.expectedVersion } : {}),
      });
      return { id: str(result.suite.id) || id, version: num(result.suite.version, 1) };
    },
    async deleteSuite(id) {
      await managedApi.deleteSuite(workspaceId, id);
    },
    async revertSuite(id, revisionId) {
      const result = await managedApi.revertSuite(workspaceId, id, revisionId);
      return { id: str(result.suite.id) || id, version: num(result.suite.version, 1) };
    },
    async suiteRevisions(id, signal) {
      const result = await managedApi.suiteRevisions(workspaceId, id, signal);
      return normalizeSuiteRevisions(result as unknown as Record<string, unknown>, "managed");
    },
    async targetResources(targetId, signal) {
      const result = await managedApi.targetResources(workspaceId, targetId, signal);
      return normalizeTargetResources(result);
    },
    async suiteReadiness(suiteId, targetId, taskIds, signal) {
      const result = await managedApi.suiteReadiness(workspaceId, suiteId, { targetId, ...(taskIds ? { taskIds } : {}) }, signal);
      return normalizeReadiness(result);
    },
    async draftSuiteReadiness(input, targetId, taskIds, signal) {
      const suite = workflowSuiteToManagedPayload(input);
      const result = await managedApi.draftSuiteReadiness(
        workspaceId,
        { targetId, suite: { ...suite, ...(input.id ? { id: input.id } : {}) }, ...(taskIds ? { taskIds } : {}) },
        signal,
      );
      return normalizeReadiness(result);
    },

    async listPlanPresets(signal) {
      const result = await managedApi.planPresets(workspaceId, signal);
      return result.presets.map((item) => normalizePreset(rec(item)));
    },
    async listPlans(includeArchived = false, signal) {
      const result = await managedApi.plans(workspaceId, includeArchived, signal);
      return result.plans.map((item) => normalizeManagedPlan(rec(item)));
    },
    async getPlan(id, signal) {
      const result = await managedApi.plan(workspaceId, id, signal);
      return normalizeManagedPlan(rec(result.plan ?? result.record));
    },
    async previewPlanInput(input) {
      const result = await managedApi.previewPlan(workspaceId, input);
      return normalizePlanPreview(result, "managed");
    },
    async validatePlanInput(input) {
      const result = await managedApi.validatePlan(workspaceId, input);
      return normalizePlanPreview(result, "managed");
    },
    async previewSavedPlan(id) {
      const result = await managedApi.previewSavedPlan(workspaceId, id);
      return normalizePlanPreview(result, "managed");
    },
    async createPlanFromPreset(presetId, overrides) {
      const body: Record<string, unknown> = { preset: presetId };
      if (overrides.id) body.id = overrides.id;
      if (overrides.name) body.name = overrides.name;
      if (overrides.description) body.description = overrides.description;
      if (overrides.profileId) body.profileId = overrides.profileId;
      if (overrides.profileRevision !== undefined) body.profileRevision = overrides.profileRevision;
      if (overrides.suiteIds?.length) body.suiteIds = overrides.suiteIds;
      if (overrides.targetId) body.targetId = overrides.targetId;
      if (overrides.kind) body.kind = overrides.kind;
      if (overrides.extra) Object.assign(body, overrides.extra);
      const result = await managedApi.createPlan(workspaceId, body);
      const plan = rec(result.plan);
      const id = str(plan.id);
      if (!id) throw new Error("Plan creation did not return an id");
      return { id };
    },
    async createPlanFromJson(input) {
      const result = await managedApi.createPlan(workspaceId, input);
      const id = str(rec(result.plan).id);
      if (!id) throw new Error("Plan creation did not return an id");
      return { id };
    },
    async savePlan(id, config) {
      const result = await managedApi.updatePlan(workspaceId, id, config);
      return { id: str(rec(result.plan).id ?? id) };
    },
    async importPlan(payload) {
      const result = await managedApi.importPlan(workspaceId, { export: payload });
      const id = str(rec(result.plan).id);
      if (!id) throw new Error("Plan import did not return an id");
      return { id };
    },
    async exportPlan(id) {
      const result = await managedApi.exportPlan(workspaceId, id);
      return { filename: `${id}.plan.json`, content: JSON.stringify(result, null, 2) };
    },
    async duplicatePlan(id, body) {
      const result = await managedApi.duplicatePlan(workspaceId, id, body);
      return { id: str(rec(result.plan).id ?? body.newId) };
    },
    async archivePlan(id) {
      await managedApi.archivePlan(workspaceId, id);
    },

    async listExecutions(filters = {}, signal) {
      const result = await managedApi.planExecutions(workspaceId, filters, signal);
      return result.executions.map((item) => normalizeExecution(rec(item), "managed"));
    },
    async getExecution(id, signal) {
      const result = await managedApi.planExecution(workspaceId, id, signal);
      return normalizeExecution(rec(result.execution), "managed");
    },
    async launchExecution(input) {
      const result = await managedApi.launchPlanExecution(
        workspaceId,
        { planId: input.planId, ...(input.runnerId ? { runnerId: input.runnerId } : {}) },
        input.idempotencyKey,
      );
      if (result.execution) return normalizeExecution(rec(result.execution), "managed");
      const id = str(result.executionId ?? result.id);
      return await this.getExecution(id);
    },
    async cancelExecution(id, reason) {
      const result = await managedApi.cancelPlanExecution(workspaceId, id, reason);
      return normalizeExecution(rec(result.execution), "managed");
    },
    async resumeExecution(id) {
      const result = await managedApi.resumePlanExecution(workspaceId, id);
      return normalizeExecution(rec(result.execution), "managed");
    },
    async rerunExecution(id, input = {}) {
      const result = await managedApi.rerunPlanExecution(workspaceId, id, input.runnerId ? { runnerId: input.runnerId } : {});
      if (result.execution) return normalizeExecution(rec(result.execution), "managed");
      const nextId = str(result.executionId ?? rec(result.execution).id);
      return await this.getExecution(nextId);
    },

    async listDatasets(signal) {
      const result = await managedApi.datasets(workspaceId, signal);
      return result.datasets.map((item) => normalizeDataset(rec(item)));
    },
    async datasetRevisions(signal) {
      const result = await managedApi.datasetRevisions(workspaceId, signal);
      return result.datasets.map((group) => {
        const entry = rec(group);
        return {
          name: str(entry.name),
          versions: arr(entry.versions).map((item) => {
            const version = rec(item);
            return {
              id: str(version.id),
              version: str(version.version),
              ...(version.createdAt ? { createdAt: str(version.createdAt) } : {}),
              ...(version.digest ? { digest: str(version.digest) } : {}),
              ...(version.rowCount !== undefined ? { rowCount: num(version.rowCount) } : {}),
              ...(version.pinned !== undefined ? { pinned: Boolean(version.pinned) } : {}),
            };
          }),
        };
      });
    },
    async previewDataset(input) {
      const result = await managedApi.previewDataset(workspaceId, input);
      return normalizeDatasetPreview(result);
    },
    async createDataset(input) {
      const result = await managedApi.createDataset(workspaceId, input);
      return normalizeDataset(rec(result.dataset));
    },
    async pinDataset(id, pinned) {
      await managedApi.pinDataset(workspaceId, id, pinned);
    },
    async downloadDataset(id, fallbackName, signal) {
      return await managedDownloadBlob(`/api/workspaces/${workspaceId}/datasets/${encodeURIComponent(id)}/download`, fallbackName, signal);
    },

    async listGraders(signal) {
      const result = await managedApi.graders(workspaceId, signal);
      return result.graders.map((item) => normalizeGrader(rec(item)));
    },
    async createGrader(input) {
      const result = await managedApi.createGrader(workspaceId, input);
      return normalizeGrader(rec(result.grader));
    },
    async updateGrader(id, input) {
      const result = await managedApi.updateGrader(workspaceId, id, input);
      return normalizeGrader(rec(result.grader));
    },
    async deleteGrader(id) {
      await managedApi.deleteGrader(workspaceId, id);
    },
    async qualifyGrader(id, samples) {
      const result = await managedApi.qualifyGrader(workspaceId, id, samples);
      return normalizeGrader(rec(result.grader));
    },
    async invalidateGrader(id, reason) {
      const result = await managedApi.invalidateGrader(workspaceId, id, reason);
      return normalizeGrader(rec(result.grader));
    },
    async recalibrateGrader(id, samples) {
      const result = await managedApi.recalibrateGrader(workspaceId, id, samples);
      return normalizeGrader(rec(result.grader));
    },
    async trustCheck(targetId) {
      const result = await managedApi.trustCheck(workspaceId, targetId);
      return normalizeTrustCheck(result);
    },
    async listTargets(signal) {
      const result = await managedApi.targets(workspaceId, signal);
      return result.targets.map((item) => normalizeManagedTarget(rec(item)));
    },
    async targetPolicy(signal) {
      const result = await managedApi.targets(workspaceId, signal);
      return result.policy;
    },
    async getTarget(id, signal) {
      const result = await managedApi.target(workspaceId, id, signal);
      return normalizeManagedTarget(rec(result.target));
    },
    async createTarget(input) {
      const result = await managedApi.createTarget(workspaceId, {
        name: input.name.trim(),
        kind: input.kind as "fixture" | "http-json",
        config: input.config,
      });
      return normalizeManagedTarget(rec(result.target));
    },
    async updateTarget(id, input) {
      const result = await managedApi.updateTarget(workspaceId, id, {
        name: input.name.trim(),
        kind: input.kind as "fixture" | "http-json",
        config: input.config,
      });
      return normalizeManagedTarget(rec(result.target));
    },
    async deleteTarget(id) {
      await managedApi.deleteTarget(workspaceId, id);
    },
    async testTarget(id, input = {}) {
      const result = await managedApi.testTarget(workspaceId, id, input.input ?? "ping");
      return { ...result, mode: "live_request" };
    },

    async listRegressions(filters = {}, signal) {
      const result = await managedApi.regressions(workspaceId, filters, signal);
      return result.regressions.map((item) => normalizeRegression(rec(item), "managed"));
    },
    async getRegression(id, signal) {
      const result = await managedApi.regression(workspaceId, id, signal);
      return normalizeRegression(rec(result.regression), "managed");
    },
    async transitionRegression(id, input) {
      const result = await managedApi.transitionRegression(workspaceId, id, {
        action: input.action,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        ...(input.note !== undefined ? { note: input.note } : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
      });
      return normalizeRegression(rec(result.regression), "managed");
    },
    async syncRegressions(runId) {
      return await managedApi.syncRegressions(workspaceId, runId);
    },

    async baselineHistory(suiteId, signal) {
      const result = await managedApi.baselineHistory(workspaceId, suiteId, signal);
      const activeId = result.active?.id;
      return {
        active: result.active ? normalizeManagedBaseline(rec(result.active), activeId) : null,
        baselines: arr(result.baselines).map((item) => normalizeManagedBaseline(rec(item), activeId)),
        events: arr(result.audit).map((item, index) => {
          const entry = rec(item);
          return {
            id: str(entry.id, `audit-${index + 1}`),
            action: str(entry.action, "audit"),
            ...(typeof rec(entry.metadata).reason === "string" ? { reason: str(rec(entry.metadata).reason) } : {}),
            ...(entry.accountId ? { actor: str(entry.accountId) } : {}),
            ...(entry.createdAt ? { createdAt: str(entry.createdAt) } : {}),
            raw: entry as JsonObject,
          };
        }),
        audit: arr(result.audit).map((item) => rec(item) as never),
      };
    },
    async resolveBaseline(input, signal) {
      const result = await managedApi.resolveBaseline(workspaceId, input.suiteId, input.runId, signal);
      return normalizeBaselineResolution(result);
    },
    async approveBaseline(input) {
      const result = await managedApi.approveBaseline(workspaceId, input.suiteId, {
        runId: input.runId,
        reason: input.reason,
        ...(input.label ? { label: input.label } : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.expectedActiveId !== undefined ? { expectedActiveId: input.expectedActiveId } : {}),
      });
      const baseline = normalizeManagedBaseline(rec(result.active ?? result.baseline));
      return {
        baseline,
        ...(result.resolution ? { resolution: normalizeBaselineResolution(result.resolution) } : {}),
      };
    },
    async rollbackBaseline(input) {
      const result = await managedApi.rollbackBaseline(workspaceId, input.suiteId, input.baselineId, input.reason);
      return {
        baseline: normalizeManagedBaseline(rec(result.active ?? result.baseline)),
        previous: result.previousActive ? normalizeManagedBaseline(rec(result.previousActive)) : null,
      };
    },

    async listCaptures(status, signal) {
      const result = await managedApi.captures(workspaceId, status, signal);
      return result.captures.map((item) => normalizeCapture(rec(item)));
    },
    async getCapture(id, signal) {
      const result = await managedApi.capture(workspaceId, id, signal);
      return normalizeCapture(rec(result.capture));
    },
    async previewCapture(runId, caseId) {
      const result = await managedApi.previewCapture(workspaceId, runId, caseId);
      return normalizeCapturePreview(result);
    },
    async createCapture(input) {
      const result = await managedApi.createCapture(workspaceId, input);
      return normalizeCapture(rec(result.capture));
    },
    async draftCaptureCase(id, input) {
      const result = await managedApi.draftCaptureCase(workspaceId, id, input);
      return normalizeCapture(rec(result.capture));
    },
    async publishCapture(id, input) {
      const result = await managedApi.publishCapture(workspaceId, id, input);
      return normalizeCapture(rec(result.capture));
    },
    async rerunCapture(id, input = {}) {
      const result = await managedApi.rerunCapture(workspaceId, id, input);
      return { run: result.run, ...(result.created !== undefined ? { created: result.created } : {}) };
    },
    async previewDirectCapture() {
      throw new WorkflowUnsupportedError("Direct trial capture review is not available in a managed workspace.");
    },
    async createDirectCapture() {
      throw new WorkflowUnsupportedError("Direct suite capture is not available in a managed workspace.");
    },

    async connectionsOverview(signal) {
      const result = await managedApi.connections(workspaceId, signal);
      return normalizeConnections(result, "managed");
    },
    async profileProviders(signal) {
      const result = await managedApi.connections(workspaceId, signal);
      return normalizeConnections(result, "managed").providers;
    },
    async providerCatalogue(signal) {
      const result = await managedApi.providerCatalogue(workspaceId, signal);
      return normalizeProviderCatalogue(result);
    },
    async providerCatalogueModels(providerId, signal) {
      const result = await managedApi.providerCatalogueModels(workspaceId, providerId, signal);
      return normalizeProviderCatalogueModels(result, providerId);
    },
    async toolCatalogue(signal) {
      const result = await managedApi.toolCatalogue(workspaceId, signal);
      return normalizeToolCatalogue(rec(result));
    },
    async providerPresets(signal) {
      const result = await managedApi.providerPresets(workspaceId, signal);
      return result.presets.map((item) => rec(item));
    },
    async oauthStatus(signal) {
      return await managedApi.oauthStatus(workspaceId, signal);
    },
    async startOauth(input) {
      return await managedApi.startOauth(workspaceId, input);
    },
    async oauthSession(sessionId, signal) {
      return await managedApi.oauthSession(workspaceId, sessionId, signal);
    },
    async providerModels(id, signal) {
      return await managedApi.providerModels(workspaceId, id, signal);
    },
    async listTools(signal) {
      const result = await managedApi.settingsTools(workspaceId, signal);
      return result.tools.map((item) => normalizeTool(rec(item)));
    },
    async createTool(input) {
      const result = await managedApi.createSettingTool(workspaceId, input);
      return normalizeTool(rec(result.tool));
    },
    async updateTool(id, input) {
      const result = await managedApi.updateSettingTool(workspaceId, id, input);
      return normalizeTool(rec(result.tool));
    },
    async deleteTool(id) {
      await managedApi.deleteSettingTool(workspaceId, id);
    },
    async webSearchSettings(signal) {
      const result = await managedApi.webSearchSettings(workspaceId, signal);
      return normalizeWebSearchSettings(result as unknown as JsonObject);
    },
    async saveWebSearch(provider, input) {
      const result = await managedApi.saveWebSearch(workspaceId, provider, input);
      const credential = rec(result.credential);
      const listed = await managedApi.webSearchSettings(workspaceId);
      const found = arr(listed.providers).map(rec).find((item) => str(item.provider ?? item.id) === provider);
      return normalizeWebSearchProvider({ ...(found ?? {}), ...credential, id: provider });
    },
    async deleteWebSearch(provider) {
      await managedApi.deleteWebSearch(workspaceId, provider);
    },
    async testWebSearch(provider, input = {}) {
      return await managedApi.testWebSearch(workspaceId, provider, input);
    },
    async listMcpConnections(signal) {
      const result = await managedApi.mcpConnections(workspaceId, signal);
      return result.connections.map((item) => normalizeMcpConnection(rec(item)));
    },
    async createMcpConnection(input) {
      const result = await managedApi.createMcpConnection(workspaceId, input);
      return normalizeMcpConnection(rec(result.connection));
    },
    async updateMcpConnection(id, input) {
      const result = await managedApi.updateMcpConnection(workspaceId, id, input);
      return normalizeMcpConnection(rec(result.connection));
    },
    async deleteMcpConnection(id) {
      await managedApi.deleteMcpConnection(workspaceId, id);
    },
    async testMcpConnection(id) {
      return await managedApi.testMcpConnection(workspaceId, id);
    },
    async startMcpOauth(input) {
      return await managedApi.startMcpOauth(workspaceId, input);
    },
    async createProvider(input) {
      const result = await managedApi.createProvider(workspaceId, input);
      return normalizeProvider(rec(result.connection));
    },
    async updateProvider(id, input) {
      const result = await managedApi.updateProvider(workspaceId, id, input);
      return normalizeProvider(rec(result.connection));
    },
    async deleteProvider(id) {
      await managedApi.deleteProvider(workspaceId, id);
    },
    async testConnection(id, input = {}) {
      return await managedApi.testConnection(workspaceId, id, input);
    },
    async connectAgentServer(input) {
      return await managedApi.connectAgentServer(workspaceId, input);
    },
    async removeAgentServer(id) {
      await managedApi.deleteProvider(workspaceId, id);
    },
    async connectionHealth(id, signal) {
      const result = await managedApi.connectionHealth(workspaceId, id, signal);
      return arr(result.connections).map((item) => rec(item));
    },
    async connectionAgentsSummary(id, signal) {
      const result = await managedApi.connectionAgents(workspaceId, id, signal);
      return normalizeConnectionAgentsResponse(result);
    },
    async connectionAgents(id, signal) {
      const result = await managedApi.connectionAgents(workspaceId, id, signal);
      return normalizeConnectionAgentsResponse(result).agents.map(connectionAgentRecord);
    },
    async listRunners(signal) {
      const result = await managedApi.runners(workspaceId, signal);
      return {
        runners: result.runners.map((item) => normalizeRunner(rec(item))),
        ...(result.serverId ? { serverId: result.serverId } : {}),
      };
    },
    async createRunner(input) {
      return await managedApi.createRunner(workspaceId, input);
    },
    async runnerPairingToken(id, input = {}) {
      return await managedApi.runnerPairingToken(workspaceId, id, input);
    },
    async revokeRunner(id, reason) {
      await managedApi.revokeRunner(workspaceId, id, reason);
    },
    async runnerJobs(id) {
      const result = await managedApi.runnerJobs(workspaceId, id);
      return arr(result.jobs).map((item) => rec(item));
    },
    async assignRunRunner(runId, runnerId) {
      const result = await managedApi.assignRunRunner(workspaceId, runId, runnerId);
      return result.run;
    },
  };
}

/* ------------------------------------------------------------- direct API */

export function createDirectWorkflowClient(connection: DirectConnection, token: string): WorkflowClient {
  const directOptions = (signal?: AbortSignal): DirectRequestOptions => ({ signal });
  const unsupported = (message: string, replacement?: string): never => {
    throw new WorkflowUnsupportedError(message, replacement);
  };
  const client: WorkflowClient = {
    mode: "direct",
    sourceKey: `direct:${connection.id}`,
    capabilities: {
      profiles: true,
      profileEdit: true,
      planEdit: true,
      planRunnerAssignment: false,
      datasets: true,
      datasetPin: false,
      graders: false,
      targetTrust: true,
      targetLiveTest: false,
      triage: true,
      regressionSync: false,
      captures: false,
      captureReview: true,
      hostedConnections: false,
      agentServerConnections: true,
      profileInstall: false,
      privateRunners: false,
      oauth: "direct-agent",
      preflightRequiresConnection: true,
      restoreProfileToDraft: false,
      suiteEdit: true,
      suiteMultiTurn: true,
      suiteDelete: false,
      suiteRevert: false,
      suitePreview: true,
    },
    newProfileTemplate(id = "") {
      const profileId = id || "support-agent";
      return {
        id: profileId,
        title: profileId,
        description: "",
        version: "1.0.0",
        source: "local",
        agent: { name: profileId, instructions: "", model: { model: "openrouter/free" } },
      };
    },
    profileDraftPlaceholder() {
      return '{\n  "id": "support-agent",\n  "title": "Support agent",\n  "description": "Support replies",\n  "version": "1.0.0",\n  "source": "local",\n  "agent": {\n    "name": "Support agent",\n    "instructions": "Answer using the workspace policy.",\n    "model": { "model": "openrouter/free" }\n  }\n}';
    },
    async listProfiles(filters = {}, signal) {
      const result = await directApi.profileSummaries(connection, token, Boolean(filters.includeArchived), directOptions(signal));
      let profiles = arr(result.summaries).map((item) => normalizeDirectProfileSummary(rec(item)));
      if (filters.lifecycle) profiles = profiles.filter((profile) => profile.lifecycle === filters.lifecycle);
      if (filters.suiteId) profiles = profiles.filter((profile) => profile.linkedSuiteIds.includes(filters.suiteId!));
      if (filters.planId) profiles = profiles.filter((profile) => (profile.affectedPlans ?? []).includes(filters.planId!));
      if (filters.baselineStatus) profiles = profiles.filter((profile) => (profile.baselineStatus ?? "none") === filters.baselineStatus);
      if (filters.q) {
        const q = filters.q.toLowerCase();
        profiles = profiles.filter((profile) =>
          [profile.id, profile.name, profile.description, profile.baselineStatus ?? "", profile.linkedSuiteIds.join(" ")].some((value) =>
            value.toLowerCase().includes(q),
          ),
        );
      }
      return profiles;
    },
    async getProfile(id, signal) {
      const detail = await directApi.profileDetail(connection, token, id, directOptions(signal));
      return normalizeDirectProfileDetail(detail);
    },
    async validateProfile(draft) {
      try {
        const result = await directApi.validateProfile(connection, token, draft);
        return { ok: true, draft: rec(result.draft), issues: [] };
      } catch (error) {
        if (error instanceof DirectError) {
          return { ok: false, issues: [{ path: "draft", message: error.message }] };
        }
        throw error;
      }
    },
    async createProfile(input) {
      const result = await directApi.createProfile(connection, token, {
        draft: input.draft,
        publish: input.publish !== false,
      });
      return { id: profileIdFrom(result) || str(input.draft.id) };
    },
    async uploadProfileDocument() {
      return unsupported(
        "Profile document attachments are only available in managed Spectra workspaces.",
        "Direct self-hosted servers keep knowledge bases on the server; configure them there.",
      );
    },
    async saveProfileDraft(id, draft) {
      await directApi.saveProfileDraft(connection, token, id, draft);
    },
    async discardProfileDraft(id) {
      await directApi.discardProfileDraft(connection, token, id);
    },
    async restoreProfileRevision(id, revision) {
      await directApi.restoreProfileRevision(connection, token, id, revision);
    },
    async publishProfile(id, note) {
      await directApi.publishProfile(connection, token, id, note);
    },
    async duplicateProfile(id, body) {
      await directApi.duplicateProfile(connection, token, id, { newId: body.newId, ...(body.name ? { title: body.name } : {}) });
      return { id: body.newId };
    },
    async archiveProfile(id, restore = false) {
      await directApi.archiveProfile(connection, token, id, restore);
    },
    async attachProfileSuite(id, suiteId, action) {
      if (action === "attach") await directApi.attachProfileSuite(connection, token, id, suiteId);
      else await directApi.detachProfileSuite(connection, token, id, suiteId);
    },
    async preflightProfile(id, input = {}) {
      const connectionId = input.connectionId?.trim();
      if (!connectionId) throw new Error("A connection ID is required to preflight a profile on a direct server");
      const result = await directApi.preflightProfile(connection, token, id, { connectionId });
      return normalizePreflight(result.preflight ?? result);
    },
    async profileInstallDestinations() {
      return unsupported(
        "Installing published profile revisions on connected agent servers is available in managed Spectra workspaces.",
        "Direct self-hosted profiles live on the paired server and keep its existing deployment workflow.",
      );
    },
    async previewProfileInstall() {
      return unsupported(
        "Installing published profile revisions on connected agent servers is available in managed Spectra workspaces.",
        "Direct self-hosted profiles live on the paired server and keep its existing deployment workflow.",
      );
    },
    async installProfile() {
      return unsupported(
        "Installing published profile revisions on connected agent servers is available in managed Spectra workspaces.",
        "Direct self-hosted profiles live on the paired server and keep its existing deployment workflow.",
      );
    },
    async listProfileInstallations() {
      return unsupported(
        "Profile installation records are available in managed Spectra workspaces.",
        "Direct self-hosted profiles live on the paired server and keep its existing deployment workflow.",
      );
    },
    async previewProfileInstallationUpgrade() {
      return unsupported(
        "Profile installation lifecycle actions are available in managed Spectra workspaces.",
        "Manage deployments on the paired server.",
      );
    },
    async previewProfileInstallationRebind() {
      return unsupported(
        "Profile installation lifecycle actions are available in managed Spectra workspaces.",
        "Manage deployments on the paired server.",
      );
    },
    async upgradeProfileInstallation() {
      return unsupported(
        "Profile installation lifecycle actions are available in managed Spectra workspaces.",
        "Manage deployments on the paired server.",
      );
    },
    async rebindProfileInstallation() {
      return unsupported(
        "Profile installation lifecycle actions are available in managed Spectra workspaces.",
        "Manage deployments on the paired server.",
      );
    },
    async startProfileInstallOauth() {
      return unsupported(
        "Profile installation account setup is available in managed Spectra workspaces.",
        "Connect MCP accounts from the paired server's Connections view.",
      );
    },
    async listEnvironments(includeArchived = false, signal) {
      const result = await directApi.environments(connection, token, includeArchived, directOptions(signal));
      return arr(result.environments).map((item) => normalizeEnvironmentRecord(item, connection.workspaceId));
    },
    async getEnvironment(id, revision, signal) {
      const [{ record }, { revisions }] = await Promise.all([
        directApi.environment(connection, token, id, revision, directOptions(signal)),
        directApi.environmentRevisions(connection, token, id, directOptions(signal)),
      ]);
      return {
        environment: normalizeEnvironmentRecord(record, connection.workspaceId),
        revisions: arr(revisions).map((item) => normalizeEnvironmentRecord(item, connection.workspaceId)),
      };
    },
    async previewEnvironment(id, body = {}, signal) {
      const result = await directApi.previewEnvironment(connection, token, id, body, directOptions(signal));
      return normalizeEnvironmentPreview(result.preview ?? result, id, connection.workspaceId);
    },
    async createEnvironment(input) {
      const result = await directApi.createEnvironment(connection, token, input);
      const raw = rec(result.environment ?? result.record ?? result);
      return { environment: normalizeEnvironmentRecord(raw, connection.workspaceId), createdRevision: Boolean(result.createdRevision ?? true) };
    },
    async updateEnvironment(id, input) {
      const result = await directApi.updateEnvironment(connection, token, id, input);
      const raw = rec(result.environment ?? result.record ?? result);
      return { environment: normalizeEnvironmentRecord(raw, connection.workspaceId), createdRevision: Boolean(result.createdRevision) };
    },
    async archiveEnvironment(id, reason) {
      const result = await directApi.archiveEnvironment(connection, token, id, reason);
      return normalizeEnvironmentRecord(rec(result.environment ?? result.record ?? result), connection.workspaceId);
    },
    async listEnvironmentLeases(filters = {}, signal) {
      const params: Record<string, string> = {};
      if (filters.executionId) params.execution = filters.executionId;
      if (filters.status) params.phase = filters.status;
      if (filters.limit) params.limit = String(filters.limit);
      const result = await directApi.environmentLeases(connection, token, params, directOptions(signal));
      const leases = arr(result.leases).map(normalizeEnvironmentLease);
      return filters.environmentId ? leases.filter((lease) => lease.environmentId === filters.environmentId) : leases;
    },
    async listEnvironmentQuarantines(status, signal) {
      const result = await directApi.environmentQuarantines(connection, token, status, directOptions(signal));
      return arr(result.quarantines).map(normalizeEnvironmentQuarantine);
    },
    async exportProfile(id, fallbackName) {
      return await directDownloadBlob(connection, token, `/api/agent-profiles/${encodeURIComponent(id)}/export`, `${id}.bundle.zip`);
    },
    async importProfile(payload, preview) {
      if (preview) {
        const validation = await client.validateProfile(payload);
        return { preview: true, valid: validation.ok, issues: validation.issues, draft: validation.draft };
      }
      const id = await client.createProfile({ draft: payload, publish: true });
      return { profile: { id }, createdRevision: true };
    },

    async listSuites(signal) {
      const result = await directApi.suites(connection, token, directOptions(signal));
      return arr(result.suites).map((item) => normalizeDirectSuiteEntry(rec(item)));
    },
    async getSuite(id, signal) {
      const detail = await directApi.suite(connection, token, id, directOptions(signal));
      return canonicalSuiteToWorkflowSuite(rec(detail.suite), {
        id: str(rec(detail.suite).id) || id,
        ...(detail.path ? { path: str(detail.path) } : {}),
        ...(detail.hash ? { hash: str(detail.hash) } : {}),
        updatedAt: detail.updatedAt ?? null,
      });
    },
    async previewSuite(input) {
      const suite = workflowSuiteToCanonical({
        id: input.id?.trim() || suiteSlug(input.name),
        name: input.name,
        description: input.description ?? "",
        version: "1.0",
        ...(input.suiteKind ? { suiteKind: input.suiteKind } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
        ...(input.raw ? { raw: input.raw } : {}),
        cases: input.cases,
      });
      try {
        const result = await directApi.planSuite(connection, token, { suite });
        return normalizeSuitePreview(result);
      } catch (error) {
        if (error instanceof DirectError && error.payload && (error.status === 400 || error.status === 409)) {
          const preview = normalizeSuitePreview(error.payload);
          if (preview.issues.length === 0 && !preview.ok) {
            return { ...preview, issues: error.issues?.map((issue) => ({ ...(issue.path ? { path: issue.path } : {}), message: issue.message })) ?? [{ message: error.message }] };
          }
          return preview;
        }
        if (error instanceof DirectError && error.issues) {
          const blockers = error.issues.map((issue) => ({ code: "VALIDATION", message: `${issue.path ? `${issue.path}: ` : ""}${issue.message}` }));
          return { ok: false, trialIds: [], blockers, warnings: [], issues: error.issues };
        }
        throw error;
      }
    },
    async createSuite(input) {
      const id = (input.id?.trim() || suiteSlug(input.name)).trim();
      const suite = workflowSuiteToCanonical({
        id,
        name: input.name,
        description: input.description ?? "",
        version: "1.0",
        ...(input.suiteKind ? { suiteKind: input.suiteKind } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
        ...(input.raw ? { raw: input.raw } : {}),
        cases: input.cases,
      });
      const result = await directApi.createSuite(connection, token, { suite });
      return { id: str(rec(result.suite).id) || id };
    },
    async updateSuite(id, input, expected = {}) {
      const suite = workflowSuiteToCanonical({
        id,
        name: input.name,
        description: input.description ?? "",
        version: "1.0",
        ...(input.suiteKind ? { suiteKind: input.suiteKind } : {}),
        ...(input.tags?.length ? { tags: input.tags } : {}),
        ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
        ...(input.raw ? { raw: input.raw } : {}),
        cases: input.cases,
      });
      const expectedHash = expected.expectedHash?.trim();
      if (!expectedHash) {
        throw new Error("Reload this suite before saving; the direct server requires the current file hash for stale-edit protection.");
      }
      const result = await directApi.updateSuite(connection, token, id, { suite, expectedHash });
      return { id, hash: str(result.hash) };
    },
    async deleteSuite() {
      return unsupported(
        "Direct self-hosted servers do not expose suite deletion through the browser API.",
        "Remove the suite file from the server workspace suites/ directory using server tooling.",
      );
    },
    async revertSuite() {
      return unsupported(
        "Direct server revisions are derived from recorded jobs and do not store suite snapshots.",
        "Import the earlier suite JSON (Export from the desired revision or restore the file) to revert.",
      );
    },
    async suiteRevisions(id, signal) {
      const result = await directApi.suiteRevisions(connection, token, id, directOptions(signal));
      return normalizeSuiteRevisions(result as unknown as Record<string, unknown>, "direct");
    },
    async targetResources(targetId, signal) {
      try {
        const result = await directRequest<Record<string, unknown>>(
          connection,
          token,
          `/api/targets/${encodeURIComponent(targetId)}/resources`,
          directOptions(signal),
        );
        return normalizeTargetResources(result);
      } catch (error) {
        if (error instanceof DirectError && (error.status === 404 || error.status === 405)) {
          return normalizeTargetResources({
            targetId,
            resources: { tools: [], knowledge: [], approvalPolicies: [], evidenceCapabilities: [] },
            unverified: ["Resource inspection is not available on this direct server."],
          });
        }
        throw error;
      }
    },
    async suiteReadiness(suiteId, targetId, taskIds, signal) {
      try {
        const result = await directRequest<Record<string, unknown>>(
          connection,
          token,
          `/api/suites/${encodeURIComponent(suiteId)}/readiness`,
          { ...directOptions(signal), method: "POST", body: { targetId, ...(taskIds ? { taskIds } : {}) } },
        );
        return normalizeReadiness(result);
      } catch (error) {
        if (error instanceof DirectError && (error.status === 404 || error.status === 405)) {
          return unavailableReadiness(targetId, "Readiness checks are not available on this direct server.");
        }
        throw error;
      }
    },
    async draftSuiteReadiness(input, targetId, taskIds, signal) {
      const suite = workflowSuiteToCanonical({
        id: input.id?.trim() || suiteSlug(input.name),
        name: input.name,
        description: input.description ?? "",
        version: "1.0",
        ...(input.suiteKind ? { suiteKind: input.suiteKind } : {}),
        ...(input.tags !== undefined ? { tags: input.tags } : {}),
        ...(input.requirements !== undefined ? { requirements: input.requirements } : {}),
        ...(input.raw ? { raw: input.raw } : {}),
        cases: input.cases,
      });
      try {
        const result = await directRequest<Record<string, unknown>>(
          connection,
          token,
          "/api/suites/readiness",
          { ...directOptions(signal), method: "POST", body: { targetId, suite, ...(taskIds ? { taskIds } : {}) } },
        );
        return normalizeReadiness(result);
      } catch (error) {
        if (error instanceof DirectError && (error.status === 404 || error.status === 405)) {
          return unavailableReadiness(targetId, "Readiness checks are not available on this direct server.");
        }
        throw error;
      }
    },

    async listPlanPresets(signal) {
      const result = await directApi.planPresets(connection, token, directOptions(signal));
      return arr(result.presets).map((item) => normalizePreset(rec(item)));
    },
    async listPlans(includeArchived = false, signal) {
      const result = await directApi.plans(connection, token, includeArchived, directOptions(signal));
      return arr(result.plans).map((item) => normalizeDirectPlan(rec(item)));
    },
    async getPlan(id, signal) {
      const [detail, list] = await Promise.all([
        directApi.plan(connection, token, id, directOptions(signal)),
        directApi.plans(connection, token, true, directOptions(signal)).catch(() => ({ plans: [] })),
      ]);
      const record = rec(detail.record);
      const listed = arr(list.plans).map((item) => rec(item)).find((item) => str(item.id) === id);
      return normalizeDirectPlan({ ...record, ...(listed?.freshness ? { freshness: listed.freshness } : {}) });
    },
    async previewPlanInput(input) {
      const result = await directApi.previewPlan(connection, token, { plan: input });
      return normalizePlanPreview(result, "direct");
    },
    async validatePlanInput(input) {
      const result = await directApi.validatePlan(connection, token, { plan: input });
      return normalizePlanPreview(result, "direct");
    },
    async previewSavedPlan(id) {
      const result = await directApi.previewPlan(connection, token, { id });
      return normalizePlanPreview(result, "direct");
    },
    async createPlanFromPreset(presetId, overrides) {
      const body: Record<string, unknown> = { preset: presetId };
      if (overrides.id) body.id = overrides.id;
      if (overrides.name) body.name = overrides.name;
      if (overrides.description) body.description = overrides.description;
      if (overrides.profileId && overrides.suiteIds?.length) {
        body.profiles = [
          {
            profileId: overrides.profileId,
            ...(overrides.profileRevision !== undefined ? { profileRevision: overrides.profileRevision } : {}),
            suites: overrides.suiteIds,
          },
        ];
      }
      if (overrides.targetId) body.target = { targetId: overrides.targetId };
      if (overrides.extra) Object.assign(body, overrides.extra);
      const result = await directApi.createPlan(connection, token, body);
      const id = str(rec(result.record).id ?? rec(result.plan).id);
      if (!id) throw new Error("Plan creation did not return an id");
      return { id };
    },
    async createPlanFromJson(input) {
      const result = await directApi.createPlan(connection, token, { plan: input });
      const id = str(rec(result.record).id ?? rec(result.plan).id ?? input.id);
      if (!id) throw new Error("Plan creation did not return an id");
      return { id };
    },
    async savePlan(id, config) {
      const result = await directApi.createPlan(connection, token, { plan: { ...config, id } });
      const saved = str(rec(result.record).id ?? rec(result.plan).id ?? id);
      return { id: saved };
    },
    async importPlan(payload) {
      const result = await directApi.importPlan(connection, token, { export: payload });
      const id = str(rec(result.record).id ?? rec(result.plan).id);
      if (!id) throw new Error("Plan import did not return an id");
      return { id };
    },
    async exportPlan(id) {
      const result = await directApi.exportPlan(connection, token, id);
      return { filename: `${id}.plan.json`, content: JSON.stringify(result, null, 2) };
    },
    async duplicatePlan(id, body) {
      const result = await directApi.duplicatePlan(connection, token, id, { newId: body.newId, ...(body.name ? { name: body.name } : {}) });
      return { id: str(rec(result.record).id ?? body.newId) };
    },
    async archivePlan(id) {
      await directApi.archivePlan(connection, token, id);
    },

    async listExecutions(filters = {}, signal) {
      const result = await directApi.planExecutions(
        connection,
        token,
        { plan: filters.planId, status: filters.status, limit: filters.limit },
        directOptions(signal),
      );
      return arr(result.executions).map((item) => normalizeExecution(rec(item), "direct"));
    },
    async getExecution(id, signal) {
      const result = await directApi.planExecution(connection, token, id, directOptions(signal));
      const raw = rec(result.execution);
      if (raw.gateVerdictId && !raw.gateVerdict) {
        try {
          const verdict = await directApi.gateVerdict(connection, token, str(raw.gateVerdictId), directOptions(signal));
          if (verdict.verdict) raw.gateVerdict = verdict.verdict;
        } catch {
          // Verdict can be missing while the execution is still writing.
        }
      }
      return normalizeExecution(raw, "direct");
    },
    async launchExecution(input) {
      if (input.runnerId) {
        unsupported(
          "Private runner assignment is only available on hosted Spectra workspaces.",
          "Run plan jobs locally on the direct server; its targets and credentials stay on that server.",
        );
      }
      const result = await directApi.launchPlanExecution(connection, token, {
        planId: input.planId,
        ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      });
      const id = str(result.executionId ?? result.id ?? rec(result.execution).id);
      try {
        return await client.getExecution(id);
      } catch (error) {
        if (error instanceof DirectError && error.code === "HTTP_404") {
          return normalizeExecution(
            {
              id,
              planId: input.planId,
              status: str(result.status ?? "queued"),
              jobs: [],
              createdAt: new Date().toISOString(),
            },
            "direct",
          );
        }
        throw error;
      }
    },
    async cancelExecution(id, reason) {
      const result = await directApi.cancelPlanExecution(connection, token, id, reason);
      return normalizeExecution(rec(result.execution), "direct");
    },
    async resumeExecution(id) {
      const result = await directApi.resumePlanExecution(connection, token, id);
      return normalizeExecution(rec(result.execution), "direct");
    },
    async rerunExecution(id) {
      const result = await directApi.rerunPlanExecution(connection, token, id, {});
      const nextId = str(result.executionId ?? result.id);
      try {
        return await client.getExecution(nextId);
      } catch (error) {
        if (error instanceof DirectError && error.code === "HTTP_404") {
          return normalizeExecution(
            { id: nextId, planId: "", status: "queued", jobs: [], parentExecutionId: id, createdAt: new Date().toISOString() },
            "direct",
          );
        }
        throw error;
      }
    },

    async listDatasets(signal) {
      const result = await directApi.datasets(connection, token, directOptions(signal));
      return arr(result.datasets).map((item) => normalizeDataset(rec(item)));
    },
    async datasetRevisions(signal) {
      const result = await directApi.datasetRevisions(connection, token, directOptions(signal));
      return arr(result.datasets).map((group) => {
        const entry = rec(group);
        return {
          name: str(entry.name),
          versions: arr(entry.versions).map((item) => {
            const version = rec(item);
            return {
              id: str(version.id),
              version: str(version.version),
              ...(version.createdAt ? { createdAt: str(version.createdAt) } : {}),
              ...(version.digest ? { digest: str(version.digest) } : {}),
            };
          }),
        };
      });
    },
    async previewDataset(input) {
      const result = await directApi.previewDataset(connection, token, input);
      return normalizeDatasetPreview(result);
    },
    async createDataset(input) {
      const result = await directApi.createDataset(connection, token, {
        mode: "versioned",
        name: input.name,
        version: input.version,
        format: input.format,
        content: input.content,
      });
      return normalizeDataset(rec(result.dataset));
    },
    async pinDataset() {
      return unsupported(
        "Direct self-hosted servers do not support pinning dataset revisions.",
        "Pinned revisions are a hosted library feature; dataset revisions remain immutable on direct servers.",
      );
    },
    async downloadDataset(id, fallbackName, signal) {
      void signal;
      return await directDownloadBlob(connection, token, `/api/datasets/${encodeURIComponent(id)}/download`, fallbackName);
    },

    async listGraders() {
      return unsupported(
        "Grader library CRUD and qualification are only available on hosted Spectra workspaces.",
        "On direct servers, deterministic graders are defined per task in suite files. The old direct console's grader creation was local-only and never persisted.",
      );
    },
    async createGrader() {
      return unsupported("Grader creation is only available on hosted Spectra workspaces.");
    },
    async updateGrader() {
      return unsupported("Grader editing is only available on hosted Spectra workspaces.");
    },
    async deleteGrader() {
      return unsupported("Grader deletion is only available on hosted Spectra workspaces.");
    },
    async qualifyGrader() {
      return unsupported("Grader qualification is only available on hosted Spectra workspaces.");
    },
    async invalidateGrader() {
      return unsupported("Grader invalidation is only available on hosted Spectra workspaces.");
    },
    async recalibrateGrader() {
      return unsupported("Grader recalibration is only available on hosted Spectra workspaces.");
    },
    async trustCheck(targetId, options = {}) {
      const result = await this.testTarget(targetId, { suiteId: options.suiteId });
      return {
        status: result.ok ? "verified" : "blocked",
        ...(result.capabilities ? { capability: result.capabilities } : {}),
        checks: [
          {
            name: "Suite capability preview",
            ok: result.ok,
            message: result.message ?? (result.ok ? "Target capabilities satisfy the selected suite" : "Target capabilities have blockers"),
          },
        ],
        blockers: result.blockers ?? (result.ok ? [] : [result.message ?? "Capability blockers"]),
        checkedAt: new Date().toISOString(),
      };
    },
    async listTargets(signal) {
      const result = await directApi.targets(connection, token, directOptions(signal));
      return arr(result.targets).map((item) => normalizeDirectTarget(rec(item)));
    },
    async targetPolicy() {
      return null;
    },
    async getTarget(id, signal) {
      const result = await directApi.target(connection, token, id, directOptions(signal));
      return normalizeDirectTarget(rec(result.target), rec(result.config));
    },
    async createTarget(input) {
      const payload = directTargetPayload(input);
      const result = await directApi.createTarget(connection, token, { target: payload });
      const entry = rec(result.target);
      const createdId = str(entry.id, str(payload.id));
      return normalizeDirectTarget({ ...entry, id: createdId, config: payload }, rec(payload));
    },
    async updateTarget(id, input) {
      const payload = directTargetPayload({ ...input, id });
      const result = await directApi.updateTarget(connection, token, id, { target: payload });
      const entry = rec(result.target);
      return normalizeDirectTarget({ ...entry, id, config: payload }, rec(payload));
    },
    async deleteTarget(id) {
      await directApi.deleteTarget(connection, token, id);
    },
    async testTarget(id, input = {}, signal) {
      const suites = await directApi.suites(connection, token, directOptions(signal));
      const suite = input.suiteId
        ? arr(suites.suites).find((item) => str(rec(item).id) === input.suiteId)
        : arr(suites.suites)[0];
      if (!suite) {
        return { ok: false, mode: "capability", message: "Add a suite before checking target capabilities." };
      }
      const suitePath = str(rec(suite).path);
      try {
        const result = await directApi.previewTarget(
          connection,
          token,
          { suitePath, targetId: id },
          directOptions(signal),
        );
        const blockers = directTargetBlockerList(result.blockers);
        const ok = Boolean(result.ok ?? result.ready) && blockers.length === 0;
        return {
          ok,
          mode: "capability",
          ...(ok
            ? { message: `Capabilities satisfy suite ${str(rec(suite).title, str(rec(suite).id))}.` }
            : { message: blockers.join(" ") || "Target capability blockers found.", blockers }),
          capabilities: rec(result.capabilities),
          raw: result,
        };
      } catch (caught) {
        if (caught instanceof DirectError && caught.payload) {
          const blockers = directTargetBlockerList(caught.payload.blockers ?? caught.payload.toolAssertionBlockers);
          return {
            ok: false,
            mode: "capability",
            message: blockers.join(" ") || caught.message,
            blockers: blockers.length ? blockers : [caught.message],
            raw: caught.payload,
          };
        }
        throw caught;
      }
    },

    async listRegressions(filters = {}, signal) {
      const result = await directApi.triageQueue(connection, token, filters.status, directOptions(signal));
      let items = arr(result.items).map((item) => normalizeRegression(rec(item), "direct"));
      if (filters.runId) items = items.filter((item) => item.runId === filters.runId);
      if (filters.caseId) items = items.filter((item) => item.caseId === filters.caseId);
      if (filters.q) {
        const q = filters.q.toLowerCase();
        items = items.filter((item) => [item.title, item.caseId, item.runId, item.status].some((value) => String(value ?? "").toLowerCase().includes(q)));
      }
      return items;
    },
    async getRegression(id, signal) {
      const result = await directApi.triageDetail(connection, token, id, directOptions(signal));
      return normalizeRegression(rec(result), "direct");
    },
    async transitionRegression(id, input) {
      const action = input.action;
      let body: Record<string, unknown>;
      if (action === "assign") {
        body = { action: "note", owner: input.assigneeId ?? input.ownerId ?? "", note: input.note || `Assigned to ${input.assigneeId ?? input.ownerId ?? ""}` };
      } else if (action === "note") {
        body = { action: "note", note: input.note || input.reason || "" };
      } else if (action === "confirm") {
        body = { action: "confirm", ...(input.note ? { note: input.note } : {}) };
      } else if (action === "resolve") {
        const note = input.reason || input.note || "";
        if (!note.trim()) throw new Error("A reason or note is required to resolve a regression");
        body = { action: "resolve", note, ...(input.assigneeId ? { owner: input.assigneeId } : {}) };
      } else if (action === "waive") {
        const note = input.reason || input.note || "";
        if (!note.trim()) throw new Error("A reason is required to waive a regression");
        body = { action: "waive", note, ...(input.assigneeId ? { owner: input.assigneeId } : {}) };
      } else if (action === "reopen") {
        body = { action: "reopen", ...(input.note || input.reason ? { note: input.note || input.reason } : {}) };
      } else {
        throw new Error(`Unsupported triage action: ${action}`);
      }
      const result = await directApi.updateTriage(connection, token, id, body);
      return normalizeRegression(rec(result), "direct");
    },
    async syncRegressions() {
      return unsupported(
        "Syncing regressions from a job is a hosted workflow endpoint.",
        "Direct self-hosted servers expose regressions created by compare/plan workflows at /api/regressions and triage at /api/regression-triage.",
      );
    },

    async baselineHistory(suiteId, signal) {
      const scopeKey = `suite:${suiteId}`;
      const result = await directApi.baselineHistory(connection, token, scopeKey, directOptions(signal));
      const activeId = result.active ? str(rec(result.active).id) : undefined;
      const baselines = arr(result.baselines ?? result.history).map((item) => normalizeDirectBaseline(rec(item), activeId));
      return {
        active: result.active ? normalizeDirectBaseline(rec(result.active), activeId) : null,
        baselines,
        events: normalizeBaselineEvents(result as unknown as JsonObject),
        audit: [],
      };
    },
    async resolveBaseline(input, signal) {
      const result = await directApi.resolveBaseline(connection, token, { runId: input.runId }, directOptions(signal));
      return normalizeBaselineResolution(result);
    },
    async approveBaseline(input) {
      const result = await directApi.approveBaseline(connection, token, {
        runId: input.runId,
        reason: input.reason,
        actor: "browser",
        ...(input.label ? { label: input.label } : {}),
        ...(input.note ? { note: input.note } : {}),
        ...(input.expectedActiveId !== undefined ? { expectedActiveId: input.expectedActiveId } : {}),
      });
      return { baseline: normalizeDirectBaseline(rec(result.active ?? result.baseline)) };
    },
    async rollbackBaseline(input) {
      const result = await directApi.rollbackBaseline(connection, token, {
        scopeKey: `suite:${input.suiteId}`,
        toBaselineId: input.baselineId,
        reason: input.reason,
        actor: "browser",
        ...(input.expectedActiveId !== undefined ? { expectedActiveId: input.expectedActiveId } : {}),
      });
      return {
        baseline: normalizeDirectBaseline(rec(result.active ?? result.baseline)),
        previous: result.previous ? normalizeDirectBaseline(rec(result.previous)) : null,
      };
    },
    async listCaptures() {
      return unsupported(
        "Hosted capture records and draft/publish task workflow are not stored by direct self-hosted servers.",
        "Use trial capture review below, or the direct captures API (/api/captures/review, /api/captures/trial).",
      );
    },
    async getCapture() {
      return unsupported("Hosted capture records are not stored by direct self-hosted servers.");
    },
    async previewCapture() {
      return unsupported(
        "Hosted capture preview requires a hosted job and task.",
        "Use direct trial capture review with a job ID, task ID, and trial number.",
      );
    },
    async createCapture() {
      return unsupported("Hosted capture records are not stored by direct self-hosted servers.");
    },
    async draftCaptureCase() {
      return unsupported("Hosted capture draft tasks are not supported on direct self-hosted servers.");
    },
    async publishCapture() {
      return unsupported("Hosted capture publish is not supported on direct self-hosted servers.");
    },
    async rerunCapture() {
      return unsupported("Hosted capture rerun is not supported on direct self-hosted servers.");
    },
    async previewDirectCapture(input, signal) {
      const result = await directApi.captureReview(
        connection,
        token,
        { runId: input.runId, taskId: input.taskId ?? input.caseId ?? "", trial: input.trial ?? 1 },
        directOptions(signal),
      );
      const preview = normalizeCapturePreview(result);
      return {
        ...preview,
        provenance: {
          ...preview.provenance,
          source: "direct-capture-review",
          runId: input.runId,
          taskId: input.taskId ?? input.caseId ?? "",
          trial: input.trial ?? 1,
        },
      };
    },
    async createDirectCapture(input) {
      return await directApi.captureFromTrial(connection, token, {
        runId: input.runId,
        taskId: input.taskId ?? input.caseId ?? "",
        trial: input.trial ?? 1,
        newTaskId: input.newTaskId,
        suitePath: input.suitePath,
        ...(input.title ? { title: input.title } : {}),
        ...(input.expected ? { expected: input.expected } : {}),
      });
    },

    async connectionsOverview(signal) {
      const [connectResult, targetResult] = await Promise.all([
        directApi.connections(connection, token, directOptions(signal)),
        directApi.targets(connection, token, directOptions(signal)).catch(() => ({ targets: [] })),
      ]);
      return normalizeConnections(
        {
          connections: arr(connectResult.connections),
          agentTargets: arr(targetResult.targets),
          spectraServer: {
            kind: "spectra-server",
            id: connection.id,
            name: connection.name,
            apiBase: connection.baseUrl,
            authMode: "direct-paired-dpop",
            rbac: { role: "paired-individual", scope: "server pairing with local permission ceiling" },
            workspaceName: connection.workspaceName,
            apiVersion: connection.apiVersion,
          },
        },
        "direct",
      );
    },
    async profileProviders(signal) {
      const result = await directApi.providerConfigs(connection, token, directOptions(signal));
      return arr(result.providers).map((item) => normalizeProvider(rec(item)));
    },
    async providerCatalogue(signal) {
      const result = await directApi.providerConfigs(connection, token, directOptions(signal));
      const providers = arr(result.providers)
        .map((item) => {
          const raw = rec(item);
          const provider = normalizeProvider(raw);
          return {
            id: provider.id,
            name: provider.name,
            protocol: provider.preset,
            modelsAvailable: true,
            profileProvider: provider.preset,
          };
        })
        .filter((provider) => provider.id);
      return { providers, source: "live-provider-settings" };
    },
    async providerCatalogueModels(providerId, signal) {
      const result = await directApi.providerModels(connection, token, providerId, directOptions(signal));
      return normalizeProviderCatalogueModels(result as Record<string, unknown>, providerId);
    },
    async toolCatalogue() {
      return unsupported(
        "The portable tool catalogue is available in managed Spectra workspaces.",
        "Configured tools on the paired server are listed in the profile wizard instead.",
      );
    },
    async providerPresets() {
      return unsupported(
        "The hosted model-provider catalog is not part of direct self-hosted servers.",
        "Configure provider keys per Agents connection or in server settings.",
      );
    },
    async providerModels(id, signal) {
      const result = await directApi.providerModels(connection, token, id, directOptions(signal));
      return {
        provider: str(result.provider),
        models: arr(result.models)
          .map((item) => {
            const row = rec(item);
            const modelId = str(row.id);
            return modelId ? { id: modelId, ...(row.name ? { name: str(row.name) } : {}) } : null;
          })
          .filter((item): item is { id: string; name?: string } => Boolean(item)),
      };
    },
    async listTools(signal) {
      const result = await directApi.settingsTools(connection, token, directOptions(signal));
      return arr(result.tools).map((item) => normalizeTool(rec(item)));
    },
    async createTool(input) {
      const result = await directApi.createSettingTool(connection, token, input);
      return normalizeTool(rec(result.tool));
    },
    async updateTool(id, input) {
      const result = await directApi.updateSettingTool(connection, token, id, input);
      return normalizeTool(rec(result.tool));
    },
    async deleteTool(id) {
      await directApi.deleteSettingTool(connection, token, id);
    },
    async webSearchSettings(signal) {
      const result = await directApi.webSearchSettings(connection, token, directOptions(signal));
      return normalizeWebSearchSettings(result as unknown as JsonObject);
    },
    async saveWebSearch(provider, input) {
      const result = await directApi.saveWebSearch(connection, token, provider, input);
      const credential = rec(result.credential);
      const listed = await directApi.webSearchSettings(connection, token);
      const found = arr(listed.providers).map(rec).find((item) => str(item.provider ?? item.id) === provider);
      return normalizeWebSearchProvider({ ...(found ?? {}), ...credential, id: provider });
    },
    async deleteWebSearch(provider) {
      await directApi.deleteWebSearch(connection, token, provider);
    },
    async testWebSearch(provider, input = {}) {
      return await directApi.testWebSearch(connection, token, provider, input);
    },
    async listMcpConnections(signal) {
      const result = await directApi.mcpConnections(connection, token, directOptions(signal));
      return arr(result.connections).map((item) => normalizeMcpConnection(rec(item)));
    },
    async createMcpConnection(input) {
      const result = await directApi.createMcpConnection(connection, token, input);
      return normalizeMcpConnection(rec(result.connection));
    },
    async updateMcpConnection(id, input) {
      const result = await directApi.updateMcpConnection(connection, token, id, input);
      return normalizeMcpConnection(rec(result.connection));
    },
    async deleteMcpConnection(id) {
      await directApi.deleteMcpConnection(connection, token, id);
    },
    async testMcpConnection(id) {
      return await directApi.testMcpConnection(connection, token, id);
    },
    async startMcpOauth(input) {
      return await directApi.startMcpOauth(connection, token, input);
    },
    async oauthStatus() {
      return {
        supported: true,
        replacement: "Direct servers support agent-server OAuth flows from Connections. Poll the returned session for completion.",
      };
    },
    async startOauth(input) {
      return await directApi.startOauth(connection, token, input);
    },
    async oauthSession(sessionId, signal) {
      return await directApi.oauthStatus(connection, token, sessionId, directOptions(signal));
    },
    async createProvider() {
      return unsupported("Hosted provider records are not available on direct self-hosted servers.", "Use agent-server connections below.");
    },
    async updateProvider() {
      return unsupported("Hosted provider records are not available on direct self-hosted servers.", "Use agent-server connections below.");
    },
    async deleteProvider() {
      return unsupported("Hosted provider records are not available on direct self-hosted servers.", "Use agent-server connections below.");
    },
    async testConnection() {
      return unsupported("Hosted provider tests are not available on direct self-hosted servers.", "Use connection health checks for agent servers below.");
    },
    async connectAgentServer(input) {
      return await directApi.connectAgentServer(connection, token, input);
    },
    async removeAgentServer(id) {
      await directApi.removeAgentConnection(connection, token, id);
    },
    async connectionHealth(id, signal) {
      const result = await directApi.connectionHealth(connection, token, id, directOptions(signal));
      return arr(result.connections).map((item) => rec(item));
    },
    async connectionAgentsSummary(id, signal) {
      const result = await directApi.connectionAgents(connection, token, id, directOptions(signal));
      return normalizeConnectionAgentsResponse(result);
    },
    async connectionAgents(id, signal) {
      const result = await directApi.connectionAgents(connection, token, id, directOptions(signal));
      return normalizeConnectionAgentsResponse(result).agents.map(connectionAgentRecord);
    },
    async listRunners() {
      return unsupported("Private runners are only available on hosted Spectra workspaces.");
    },
    async createRunner() {
      return unsupported("Private runners are only available on hosted Spectra workspaces.");
    },
    async runnerPairingToken() {
      return unsupported("Private runners are only available on hosted Spectra workspaces.");
    },
    async revokeRunner() {
      return unsupported("Private runners are only available on hosted Spectra workspaces.");
    },
    async runnerJobs() {
      return unsupported("Private runner jobs are only available on hosted Spectra workspaces.");
    },
    async assignRunRunner() {
      return unsupported("Private runners are only available on hosted Spectra workspaces.");
    },
  };
  return client;
}

export function isDirtyText(current: string, savedBaseline: string): boolean {
  return current !== savedBaseline;
}

export function isUnsupportedError(error: unknown): error is WorkflowUnsupportedError {
  return error instanceof WorkflowUnsupportedError;
}

export function workflowErrorMessage(error: unknown): string {
  if (error instanceof WorkflowUnsupportedError) return error.message;
  return errorText(error);
}

/* Re-exported for pages that display managed audit/baseline types alongside workflow views. */
export type { AuditEvent, Baseline };
