export type WorkspaceRole = "owner" | "editor" | "runner" | "viewer";

export interface ProductTelemetryStatus {
  enabled: boolean;
  active: boolean;
  reason?: string;
  endpointConfigured: boolean;
  debug: boolean;
  docsUrl: string;
  optOutEnvVars: string[];
}

export interface SpectraAccount {
  id: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface WorkspaceLimits {
  maxCasesPerRun: number;
  maxConcurrentRuns: number;
  maxCostUsd: number;
  maxRunsPerDay: number;
}

export interface SpectraWorkspace {
  id: string;
  name: string;
  slug: string;
  kind: "personal" | "team";
  role: WorkspaceRole;
  limits: WorkspaceLimits;
  createdAt: string;
}

export interface Member {
  accountId: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  createdAt: string;
}

export interface Invitation {
  id: string;
  workspaceId: string;
  email: string;
  role: WorkspaceRole;
  expiresAt: string;
  acceptedAt: string | null;
  acceptedBy: string | null;
  createdAt: string;
}

export interface SecretRecord {
  name: string;
  createdAt: string;
  updatedAt: string;
}

export interface Grader {
  type: "contains" | "equals" | "regex";
  value?: string;
  ignoreCase?: boolean;
}

export type SuiteRequirementKind = "tool" | "knowledge" | "approval_policy" | "evidence_capability";

export interface SuiteRequirement {
  id: string;
  kind: SuiteRequirementKind;
  label: string;
  criteria: JsonObject;
}

export type RequirementReadinessStatus = "ready" | "missing" | "unverified";

export interface RequirementReadiness {
  requirementId: string;
  kind: SuiteRequirementKind | string;
  label: string;
  status: RequirementReadinessStatus;
  reason: string;
  taskIds: string[];
  observed?: JsonObject;
}

export interface ReadinessBlocker {
  code: string;
  message: string;
  taskIds?: string[];
  requirementId?: string;
  kind?: string;
}

export interface TaskReadiness {
  taskId: string;
  title?: string;
  status: "ready" | "blocked";
  requirementIds: string[];
  blockers: ReadinessBlocker[];
}

export interface ReadinessDeployment {
  connectionId?: string;
  agentId?: string;
  versionId?: string;
  deploymentId?: string;
  agentName?: string;
  agentVersion?: number;
  configHash?: string;
}

export interface ReadinessResult {
  suiteId?: string;
  suiteVersion?: number;
  targetId: string;
  deployment?: ReadinessDeployment;
  status: "ready" | "blocked";
  requirements: RequirementReadiness[];
  tasks: TaskReadiness[];
  eligibleTaskIds: string[];
  blockedTaskIds: string[];
  blockers: ReadinessBlocker[];
  warnings: Array<{ code?: string; message: string }>;
  observedAt?: string;
  unverified: ReadinessBlocker[];
  raw: JsonObject;
}

export interface ResourceEntry {
  id?: string;
  name?: string;
  label?: string;
  kind?: string;
  version?: string | number;
  [key: string]: unknown;
}

export interface TargetResources {
  targetId: string;
  kind?: string;
  deployment?: ReadinessDeployment;
  resources: {
    tools: ResourceEntry[];
    knowledge: ResourceEntry[];
    approvalPolicies: ResourceEntry[];
    evidenceCapabilities: ResourceEntry[];
    [key: string]: unknown;
  };
  observedAt?: string;
  warnings: string[];
  unverified: string[];
  raw: JsonObject;
}

export interface SuiteCase {
  id: string;
  title: string;
  input: string;
  expected: string;
  grader?: Grader;
}

export interface Suite {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  version: number;
  cases: SuiteCase[];
  requirements?: SuiteRequirement[];
  tasks?: JsonObject[];
  sample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface FixtureTargetConfig {
  variant: "good" | "broken";
  responses?: Record<string, string>;
}

export interface HttpTargetConfig {
  url: string;
  method?: "POST" | "PUT";
  requestTemplate?: string;
  outputPath?: string;
  headers?: Record<string, string>;
  secretRef?: string;
  authHeader?: string;
  authPrefix?: string;
  timeoutMs?: number;
}

export interface NexusTargetConfig {
  connectionId: string;
  agentId: string;
  versionId: string;
  deploymentId: string;
  model?: string;
  timeoutMs?: number;
  baseUrl?: string;
  agentName?: string;
  agentVersion?: number;
}

export interface RuntimeCliTargetConfig {
  command?: string;
  version?: string;
  model?: string;
  timeoutMs?: number;
  options?: JsonObject;
}

export type TargetKind = "fixture" | "http-json" | "nexus" | "codex" | "opencode";

export type TargetConfig = FixtureTargetConfig | HttpTargetConfig | NexusTargetConfig | RuntimeCliTargetConfig;

export interface Target {
  id: string;
  workspaceId: string;
  name: string;
  kind: TargetKind;
  config: TargetConfig;
  sample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SafeTargetSnapshot {
  id: string;
  name: string;
  kind: TargetKind;
  config: TargetConfig;
}

export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type TrialStatus = "queued" | "running" | "passed" | "failed" | "error" | "cancelled";

export interface SkippedTaskRecord {
  taskId: string;
  title?: string;
  status: "blocked" | "skipped";
  reasons: ReadinessBlocker[];
}

export interface RunCoverage {
  selected: number;
  executed: number;
  skipped: number;
  complete: boolean;
  skippedTaskIds: string[];
}

export interface Run {
  id: string;
  workspaceId: string;
  suiteId: string;
  suiteVersion: number;
  suiteSnapshot: { id: string; name: string; version: number; cases: SuiteCase[] };
  targetId: string;
  targetSnapshot: SafeTargetSnapshot;
  status: RunStatus;
  concurrency: number;
  totalCases: number;
  completedCases: number;
  passedCases: number;
  passRate: number | null;
  costUsd: number;
  reservedCases: number;
  reservedCostUsd: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  error: string | null;
  baselineRunId: string | null;
  executionMode?: "managed" | "private";
  privateRunnerId?: string | null;
  requestedTaskIds?: string[];
  executedTaskIds?: string[];
  skippedTasks?: SkippedTaskRecord[];
  coverage?: RunCoverage;
  admission?: ReadinessResult | null;
  executionRecheck?: JsonObject | null;
  pinnedResources?: JsonObject | null;
}

export interface Grade {
  passed: boolean;
  message: string;
  graderType?: string;
  label?: string;
  weight?: number;
  hardGate?: boolean;
  evidence?: JsonObject;
  blocker?: { code: string; message: string };
}

export interface Trial {
  id: string;
  runId: string;
  caseId: string;
  taskId?: string;
  caseTitle: string;
  position: number;
  input: string;
  expected: string;
  grader: Grader;
  status: TrialStatus;
  attempt: number;
  actual: string | null;
  grades: Grade[];
  passed: boolean | null;
  latencyMs: number | null;
  costUsd: number | null;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  workerId?: string | null;
  errorKind?: string;
  setupError?: string | null;
  canonical?: Record<string, unknown> | null;
  toolEvidence?: { available?: boolean; count?: number | null; reason?: string };
  toolCallsAvailable?: boolean;
  toolCallsCount?: number | null;
}

export interface AgentServerDetail {
  agent: { id: string; name: string; created_at?: string; updated_at?: string };
  versions: Array<{ id: string; version: number; config?: Record<string, unknown>; config_hash?: string; published?: boolean; created_at?: string }>;
  deployments: Array<{ id: string; name?: string; version_id: string; created_at?: string }>;
}

export interface VerifierEvidenceRef {
  kind: string;
  ref: string;
  digest?: string;
}

export interface VerifierAssertionResult {
  schemaVersion?: string;
  assertionId: string;
  assertionIndex: number;
  label: string;
  verifier: {
    id: string;
    version: string;
    type: string;
    graderIndex: number;
    specDigest: string;
  };
  status: "passed" | "failed" | "inconclusive" | "skipped" | "error";
  errorCategory?: string;
  expected: string;
  actual: string;
  message?: string;
  score: number;
  weight: number;
  hardGate: boolean;
  required: boolean;
  dimension?: string;
  evidenceRefs: VerifierEvidenceRef[];
  recordedAt: string;
  evidenceDigest?: string;
  source?: {
    kind?: string;
    id?: string;
    taskId?: string;
    trialId?: string;
    runId?: string;
  };
}

export interface TrialTrajectoryStepAction {
  actionId: string;
  name: string;
  type?: string;
  arguments: Record<string, unknown>;
  output?: unknown;
  status: "ok" | "error";
  denied?: boolean;
  eventIds?: string[];
  startTime?: string;
  endTime?: string;
}

export interface TrialTrajectoryStep {
  stepId: number;
  source: "system" | "user" | "agent" | string;
  timestamp?: string;
  text?: string;
  reasoning?: string;
  modelName?: string;
  eventIds?: string[];
  actions: TrialTrajectoryStepAction[];
  metrics?: Record<string, unknown>;
  extensions?: Record<string, unknown>;
}

export interface TrialTrajectoryResponse {
  available: boolean;
  reason?: string;
  trialId?: string;
  runId?: string;
  caseId?: string;
  sourceFormat?: string;
  sourceKind?: string;
  converterVersion?: string;
  warnings?: string[];
  losses?: string[];
  verifications?: VerifierAssertionResult[];
  verificationSummary?: Record<string, unknown> | null;
  childTrajectoryIds?: string[];
  totalWork?: Record<string, unknown> | null;
  metrics?: Record<string, unknown> | null;
  externalExecution?: Record<string, unknown> | null;
  canonicalFingerprint?: string | null;
  toolEvidence?: { available?: boolean; count?: number | null; reason?: string };
  toolCallsAvailable?: boolean;
  toolCallsCount?: number | null;
  atifV2?: {
    schemaVersion?: string;
    source?: string;
    captureMode?: string | null;
    producer?: string | null;
    capturedAt?: string | null;
    coverage?: Record<string, string>;
    warnings?: string[];
    losses?: string[];
    documents?: Array<{ format?: string; schemaVersion?: string; recordCount?: number }>;
  } | null;
  trajectory?: {
    schema_version?: string;
    session_id?: string;
    trajectory_id?: string;
    agent?: { name?: string; version?: string; model_name?: string };
    steps?: Array<{
      step_id: number;
      source: string;
      timestamp?: string;
      message?: string;
      reasoning_content?: string;
      model_name?: string;
      tool_calls?: Array<{ tool_call_id: string; function_name: string; arguments: Record<string, unknown> }>;
      observation?: { results?: Array<{ source_call_id?: string; content?: unknown; extra?: Record<string, unknown> }> };
      metrics?: Record<string, unknown>;
      extra?: Record<string, unknown>;
    }>;
    final_metrics?: Record<string, unknown>;
    extra?: Record<string, unknown>;
  } | null;
}

export interface Baseline {
  id: string;
  workspaceId: string;
  suiteId: string;
  runId: string;
  label: string;
  active: boolean;
  createdAt: string;
}

export interface RunEvent {
  id: number;
  runId: string;
  seq: number;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface Usage {
  runCount: number;
  trialCount: number;
  costUsd: number;
  reservedCostUsd: number;
  runsToday: number;
  activeRuns: number;
  limits: WorkspaceLimits;
}

export interface CaseComparison {
  caseId: string;
  title: string;
  input: string;
  expected: string;
  baselineStatus: string;
  candidateStatus: string;
  classification: "regressed" | "improved" | "unchanged_pass" | "unchanged_fail" | "added" | "removed" | "incompatible";
  explanation: string;
  baselineActual: string | null;
  candidateActual: string | null;
}

export interface RunComparison {
  runId: string;
  baselineRunId: string | null;
  suiteId: string;
  compatible: boolean;
  reasons: string[];
  summary: {
    total: number;
    passed: number;
    failed: number;
    regressed: number;
    improved: number;
    unchangedPass: number;
    unchangedFail: number;
    added: number;
    removed: number;
  };
  cases: CaseComparison[];
}

export interface Artifact {
  id: string;
  name: string;
  contentType: string;
  sha256: string;
  storageKey: string;
  sizeBytes: number;
  createdAt: string;
}

export interface AuditEvent {
  id: number;
  accountId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface RunDetail {
  run: Run;
  trials: Trial[];
  activeBaseline: Baseline | null;
  environment?: JsonObject;
  trialEnvironments?: Record<string, JsonObject>;
  trialRuntimes?: Record<string, JsonObject>;
}

/* ------------------------------------------------------------------ direct */

export interface DirectCapabilities {
  apiVersion: string;
  serverVersion?: string;
  mode?: string;
  directBrowserAccess?: boolean;
  pairing?: {
    protocolVersion?: string;
    enabled?: boolean;
    required?: boolean;
  };
  capabilities: string[];
}

export interface DirectConnection {
  id: string;
  pairingId: string;
  workspaceId: string;
  name: string;
  baseUrl: string;
  apiVersion: string;
  serverVersion: string;
  workspaceName: string;
  serverId: string;
  serverName: string;
  serverKeyThumbprint: string;
  issuer: string;
  capabilities: string[];
  permissions: string[];
  lastConnectedAt: string;
}

export interface DirectSuiteEntry {
  path: string;
  id: string;
  title: string;
  suiteKind?: string;
  taskCount: number;
  tags?: string[];
  updatedAt?: string | null;
  error?: string;
}

export interface DirectSuiteDetail {
  suite: {
    id: string;
    title: string;
    description?: string;
    tasks?: Array<{
      id: string;
      title?: string;
      description?: string;
      turns?: unknown[];
      graders?: Array<{ type?: string }>;
    }>;
  };
  path: string;
  hash: string;
  updatedAt: string | null;
}

export interface DirectTargetEntry {
  path: string;
  id: string;
  title: string;
  adapter: string;
  internal: boolean;
  example: boolean;
  capabilities?: Record<string, unknown>;
  updatedAt?: string | null;
  error?: string;
}

export interface DirectResultEntry {
  bundle: string;
  summary: {
    runId?: string;
    suiteId?: string;
    suiteTitle?: string;
    targetId?: string;
    status?: string;
    totals?: Record<string, number>;
    passRate?: number;
    startedAt?: string;
    completedAt?: string;
    tasks?: Array<{ taskId: string; title?: string; attempts?: number; passed?: number; passAtK?: number }>;
    [key: string]: unknown;
  };
  suiteTitle?: string;
  targetTitle?: string;
  targetAdapter?: string;
  source?: string;
  tags?: string[];
}

export interface DirectBaseline {
  id?: string;
  scopeKey?: string;
  suiteId?: string;
  runId: string;
  label?: string;
  isActive?: boolean;
  active?: boolean;
  createdAt?: string;
  approvedBy?: string;
  note?: string | null;
}

export interface DirectResultDetail {
  manifest: Record<string, unknown> | null;
  summary: Record<string, unknown> | null;
  suite: Record<string, unknown> | null;
  trials: Array<Record<string, unknown>>;
  files: Array<{ path: string; size: number }>;
}

export interface DirectCompareTransition {
  taskId: string;
  title?: string;
  classification: string;
  baselinePassed: number;
  baselineAttempts: number;
  candidatePassed: number;
  candidateAttempts: number;
  baselineRate: number;
  candidateRate: number;
  deltaPp?: number;
}

export interface DirectCompareOutput {
  ok: boolean;
  data?: {
    report?: {
      baselineRunId?: string;
      candidateRunId?: string;
      comparabilityWarnings?: string[];
      transitions?: DirectCompareTransition[];
      counts?: Record<string, number>;
      controlled?: { controlled?: boolean; blockers?: string[] };
    };
    tasks?: Array<Record<string, unknown>>;
  };
}

/* --------------------------------------------------------------- workflows */

export interface WorkflowBaseline {
  id: string;
  runId: string;
  label: string;
  active: boolean;
  suiteId?: string;
  scopeKey?: string;
  note?: string | null;
  reason?: string;
  previousBaselineId?: string;
  approvedBy?: string;
  createdBy?: string | null;
  createdAt?: string;
  raw: JsonObject;
}

export interface WorkflowBaselineEvent {
  id: string;
  action: string;
  reason?: string;
  actor?: string;
  baselineId?: string;
  createdAt?: string;
  raw: JsonObject;
}

export interface WorkflowBaselineHistory {
  active: WorkflowBaseline | null;
  baselines: WorkflowBaseline[];
  events: WorkflowBaselineEvent[];
  audit: AuditEvent[];
}

export interface BaselineResolution {
  status: string;
  runId?: string;
  suiteId?: string;
  scopeKey?: string;
  reason?: string;
  blockers: string[];
  baseline?: JsonObject;
  baselineRunId?: string;
  suggestions?: Array<Record<string, unknown>>;
  raw: JsonObject;
}

export interface WorkflowTarget {
  id: string;
  name: string;
  kind: string;
  config: JsonObject;
  capabilities?: Record<string, unknown>;
  path?: string;
  sample?: boolean;
  updatedAt?: string | null;
  createdAt?: string;
  raw: JsonObject;
}

export interface WorkflowTargetTestResult {
  ok: boolean;
  mode?: string;
  actual?: string;
  latencyMs?: number;
  error?: string;
  message?: string;
  blockers?: string[];
  capabilities?: Record<string, unknown>;
  raw?: JsonObject;
}

export interface WorkflowSuiteCase {
  id: string;
  title: string;
  turns: string[];
  expected: string;
  grader: Grader;
  /** False when the original task only has non-text graders that the text editor preserves verbatim. */
  primaryGraderEditable?: boolean;
  /** Full canonical primary grader, retained so metadata and complex values survive editing. */
  primaryGraderRaw?: JsonObject;
  /** Canonical per-turn metadata aligned with `turns`; `undefined` entries are plain prompt turns. */
  turnMeta?: Array<JsonObject | undefined>;
  extraGraders?: JsonObject[];
  description?: string;
  tags?: string[];
  polarity?: "positive" | "negative";
  critical?: boolean;
  environment?: JsonObject;
  scoring?: JsonObject;
  limits?: JsonObject;
  datasetRef?: JsonObject;
  graderRefs?: JsonObject[];
  requirementIds?: string[];
  referenceSolution?: JsonObject;
  rawTask?: JsonObject;
}

export interface WorkflowSuite {
  id: string;
  name: string;
  description: string;
  version: number | string;
  hash?: string;
  path?: string;
  suiteKind?: string;
  tags?: string[];
  requirements?: SuiteRequirement[];
  cases: WorkflowSuiteCase[];
  caseCount?: number;
  updatedAt?: string | null;
  createdAt?: string;
  sample?: boolean;
  raw?: JsonObject;
}

export interface WorkflowSuiteRevision {
  id: string;
  version?: number | string;
  action?: string;
  hash?: string;
  name?: string;
  description?: string;
  createdAt?: string;
  lastRunAt?: string;
  runCount?: number;
  restoredFromVersion?: number;
  createdBy?: string | null;
}

export interface SuiteInput {
  id?: string;
  name: string;
  description?: string;
  suiteKind?: string;
  tags?: string[];
  requirements?: SuiteRequirement[];
  raw?: JsonObject;
  cases: WorkflowSuiteCase[];
}

export interface SuitePreviewResult {
  ok: boolean;
  suiteHash?: string;
  digest?: string;
  trialIds: string[];
  blockers: Array<{ code?: string; message: string }>;
  warnings: Array<{ code?: string; message: string }>;
  issues: Array<{ path?: string; message: string }>;
  manifest?: Array<Record<string, unknown>>;
  raw?: JsonObject;
}


export type JsonObject = Record<string, unknown>;

export interface ProfileRevisionRecord {
  revision: number;
  checksum?: string;
  contentHash?: string;
  publishedAt?: string;
  createdAt?: string;
  publishedBy?: string;
  draft?: JsonObject;
  immutable?: boolean;
  title?: string;
}

export interface ProfilePreflight {
  ok: boolean;
  blockers: string[];
  warnings: string[];
  checks: Array<{ name?: string; ok?: boolean; message?: string }>;
  checkedAt?: string;
}

export interface ProfileKnowledgeDocument {
  name: string;
  sha256: string;
  sizeBytes: number;
  mimeType: string;
  artifactKey: string;
}

export interface WorkflowProfile {
  id: string;
  name: string;
  description: string;
  lifecycle: string;
  runtimeKind?: "nexus" | "agno";
  currentRevision: number;
  latestChecksum: string | null;
  hasUnpublishedChanges: boolean;
  linkedSuiteIds: string[];
  linkedSuites: Array<{ id: string; name?: string; version?: number }>;
  draft: JsonObject;
  updatedAt?: string;
  baselineStatus?: string;
  affectedPlans?: string[];
  lastRunId?: string | null;
  raw: JsonObject;
}

export interface WorkflowProfileDetail extends WorkflowProfile {
  revisions: ProfileRevisionRecord[];
  preflight?: ProfilePreflight | null;
}

export interface WorkflowPreset {
  id: string;
  name: string;
  description?: string;
  kind?: string;
  comparisonMode?: string;
  schedule?: string;
  thresholds?: JsonObject;
  trialBudget?: JsonObject;
  baselineMode?: string;
  plan?: JsonObject;
  [key: string]: unknown;
}

export interface WorkflowFreshness {
  stale: boolean;
  changedInputs: string[];
  staleProfiles?: Array<{ profileId: string; plannedRevision: number; latestRevision: number }>;
  staleSuites?: Array<{ suiteId: string; plannedHash?: string; currentHash?: string }>;
}

export interface WorkflowPlan {
  id: string;
  name: string;
  description: string;
  kind: string;
  comparisonMode: string;
  status: string;
  revision: number;
  config: JsonObject;
  freshness: WorkflowFreshness;
  inputFingerprint?: string | null;
  sourcePreset?: string | null;
  updatedAt?: string;
  raw: JsonObject;
}

export interface PlanPreviewResult {
  valid: boolean;
  blockers: string[];
  warnings: string[];
  checks: Array<{ name?: string; ok?: boolean; message?: string }>;
  matrix?: Array<Record<string, unknown>>;
  counts?: Record<string, number>;
  missingSetup?: Array<{ code?: string; message?: string }>;
  staleProfiles?: Array<{ profileId: string; plannedRevision: number; latestRevision: number }>;
  staleSuites?: Array<{ suiteId: string; plannedHash?: string; currentHash?: string }>;
  effectivePlan?: JsonObject | null;
  raw?: JsonObject;
}

export interface WorkflowExecution {
  id: string;
  planId: string;
  planRevision: number;
  planName?: string;
  kind?: string;
  status: string;
  verdict: string;
  blockers: string[];
  runIds: string[];
  runs: Array<{ id: string; suiteId: string; status: string; passedCases?: number; totalCases?: number; passRate?: number | null }>;
  progress?: { totalRuns?: number; completedRuns?: number; regressed?: number; minPassRate?: number | null };
  parentExecutionId?: string | null;
  createdAt?: string;
  completedAt?: string | null;
  error?: string | null;
  raw: JsonObject;
}

export interface WorkflowDataset {
  id: string;
  name: string;
  version: string;
  format: string;
  sha256: string;
  rowCount: number;
  columns: string[];
  sample?: unknown[];
  sizeBytes?: number;
  pinned: boolean;
  createdAt?: string;
  updatedAt?: string;
  raw: JsonObject;
}

export interface DatasetPreview {
  valid: boolean;
  format?: string;
  rowCount: number;
  columns: string[];
  sample: unknown[];
  errors: string[];
  raw: JsonObject;
}

export interface WorkflowGrader {
  id: string;
  name: string;
  description: string;
  grader: { type: string; value?: string; ignoreCase?: boolean; trim?: boolean };
  qualification: {
    status: string;
    method?: string | null;
    calibratedAt?: string | null;
    invalidatedAt?: string | null;
    reason?: string | null;
    sampleCount?: number;
  };
  qualificationSamples: Array<{ actual: string; expected: string; shouldPass: boolean }>;
  history: Array<Record<string, unknown>>;
  updatedAt?: string;
  raw: JsonObject;
}

export interface TrustCheckResult {
  status: string;
  capability?: Record<string, unknown>;
  checks: Array<{ name?: string; ok?: boolean; message?: string }>;
  blockers: string[];
  checkedAt?: string;
}

export interface WorkflowTool {
  id: string;
  name: string;
  kind: string;
  description?: string;
  url?: string;
  inputSchema: JsonObject;
  config: JsonObject;
  requiredGrants?: string[];
  requiresApproval?: boolean;
  timeoutMs?: number;
  credentialNames: string[];
  maskedCredentials: Record<string, string | null>;
  hasCredentials: boolean;
  createdAt?: string;
  updatedAt?: string;
  raw?: JsonObject;
}

export interface WorkflowWebSearchProvider {
  id: string;
  name: string;
  defaultBaseUrl: string;
  hasApiKey: boolean;
  maskedKey: string | null;
  baseUrl: string;
}

export interface WorkflowWebSearchSettings {
  secretsConfigured: boolean;
  providers: WorkflowWebSearchProvider[];
}

export interface WorkflowMcpConnection {
  id: string;
  name: string;
  serverUrl: string;
  transport: string;
  authType: string;
  catalogueId?: string;
  includeTools?: string[];
  risk?: string;
  hasToken: boolean;
  maskedToken: string | null;
  createdAt?: string;
  updatedAt?: string;
  raw?: JsonObject;
}

export interface WorkflowRegression {
  id: string;
  runId?: string;
  baselineRunId?: string;
  suiteId?: string;
  caseId?: string;
  title?: string;
  expected?: string;
  baselineActual?: string | null;
  candidateActual?: string | null;
  explanation?: string;
  status: string;
  ownerId?: string | null;
  notes?: Array<Record<string, unknown>>;
  waiver?: Record<string, unknown> | null;
  resolution?: Record<string, unknown> | null;
  history?: Array<Record<string, unknown>>;
  createdAt?: string;
  updatedAt?: string;
  raw: JsonObject;
}

export interface CapturePreview {
  trialId?: string;
  input: string;
  expected: string;
  actual: string | null;
  error: string | null;
  redactions: Array<{ path: string; rule: string }>;
  provenance: Record<string, unknown>;
}

export interface WorkflowCapture {
  id: string;
  runId: string;
  caseId: string;
  title: string;
  input: string;
  expected: string;
  actual: string | null;
  error: string | null;
  status: string;
  redactions: Array<{ path: string; rule: string }>;
  provenance: Record<string, unknown>;
  destinationSuiteId?: string | null;
  draftCase?: Record<string, unknown> | null;
  publishedCase?: Record<string, unknown> | null;
  lastRerunRunId?: string | null;
  createdAt?: string;
  updatedAt?: string;
  raw: JsonObject;
}

export interface ProviderConnectionRecord {
  id: string;
  name: string;
  preset: string;
  baseUrl: string;
  model?: string;
  authMode?: string;
  secretRef?: string | null;
  hasApiKey?: boolean;
  maskedKey?: string | null;
  status?: string;
  lastTest?: Record<string, unknown> | null;
  lastTestedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  raw: JsonObject;
}

export interface PrivateRunnerRecord {
  id: string;
  name: string;
  status: string;
  tokenExpiresAt?: string | null;
  pairingExpiresAt?: string | null;
  lastSeenAt?: string | null;
  revokedAt?: string | null;
  grantTtlSeconds?: number;
  createdAt?: string;
  raw: JsonObject;
}

export interface ConnectionsOverview {
  spectraServer: {
    id?: string;
    name?: string;
    apiBase?: string;
    authMode?: string;
    rbac?: Record<string, unknown>;
  } | null;
  agentTargets: Array<Record<string, unknown>>;
  agentServers?: Array<Record<string, unknown>>;
  providers: ProviderConnectionRecord[];
  privateRunners: PrivateRunnerRecord[];
  oauth: { supported: boolean; replacement?: string };
}

export interface ProviderCatalogueProvider {
  id: string;
  name: string;
  protocol?: string;
  modelsAvailable: boolean;
  /** Canonical provider identifier written to profile drafts when it differs from the catalogue entry ID. */
  profileProvider?: string;
}

export interface ProviderCatalogueResponseError {
  code?: string;
  message: string;
}

export interface ProviderCatalogue {
  providers: ProviderCatalogueProvider[];
  source?: string;
  updatedAt?: string;
  error?: ProviderCatalogueResponseError;
}

export interface ProviderCatalogueModel {
  id: string;
  name?: string;
  contextLength?: number;
  maxOutputTokens?: number;
  supportsTools?: boolean;
}

export interface ProviderCatalogueModels {
  provider: string;
  models: ProviderCatalogueModel[];
  source?: string;
  updatedAt?: string;
  error?: ProviderCatalogueResponseError;
}

export type ToolCatalogueKind = "builtin" | "integration";

export interface ToolCatalogueConfigurationField {
  name: string;
  label: string;
  required: boolean;
  type: string;
}

export interface ToolCatalogueCredentialSlot {
  name: string;
  label: string;
  required: boolean;
}

export interface ToolCatalogueInstallation {
  runtime: string;
  mapping: string;
}

export interface ToolCatalogueEntry {
  id: string;
  name: string;
  description: string;
  kind: ToolCatalogueKind;
  icon?: string;
  installation: ToolCatalogueInstallation;
  configurationFields?: ToolCatalogueConfigurationField[];
  credentialSlots?: ToolCatalogueCredentialSlot[];
  inputSchema?: JsonObject;
  outputSchema?: JsonObject;
}

export interface ToolCatalogue {
  version: string;
  tools: ToolCatalogueEntry[];
}


/* --------------------------------------------------- evaluation environments */

export type EvaluationEnvironmentLifecycle = "connected" | "ephemeral" | "persistent";
export type EvaluationEnvironmentStatus = "draft" | "published" | "archived";

export interface EvaluationEnvironmentAdapter {
  id: string;
  capabilities?: string[];
}

export interface EvaluationEnvironmentDefinition {
  schemaVersion: "1.0";
  id: string;
  name: string;
  description?: string;
  workspaceId: string;
  lifecycle: EvaluationEnvironmentLifecycle;
  adapter: EvaluationEnvironmentAdapter;
  runtimeRef?: string;
  runtimeDigest?: string;
  connectionRef?: string;
  testOnly?: boolean;
  reset?: { mode: "none" | "fresh" | "verified-reset" };
  policy?: JsonObject;
  resourceLimits?: JsonObject;
  retention?: JsonObject;
  tags?: string[];
  metadata?: JsonObject;
  raw?: JsonObject;
}

export interface EvaluationEnvironmentRecord {
  id: string;
  name: string;
  revision: number;
  status: EvaluationEnvironmentStatus;
  workspaceId: string;
  contentHash: string;
  definition: EvaluationEnvironmentDefinition;
  lifecycle: EvaluationEnvironmentLifecycle;
  adapterId: string;
  description?: string;
  runtimeRef?: string;
  runtimeDigest?: string;
  connectionRef?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
  raw: JsonObject;
}

export interface EvaluationEnvironmentPreview {
  ok: boolean;
  environmentId: string;
  name?: string;
  revision?: number;
  lifecycle?: EvaluationEnvironmentLifecycle;
  status?: string;
  runner: { runnerId: string; placement: string } | null;
  provisioning: false;
  blockers: string[];
  warnings: string[];
  capabilities: Array<Record<string, unknown>>;
  binding?: Record<string, unknown>;
  revisions: number[];
  raw: JsonObject;
}

export interface EnvironmentLeaseRecord {
  id: string;
  workspaceId: string;
  environmentId: string;
  environmentRevision: number;
  lifecycle?: string;
  executionId: string;
  jobId: string;
  arm: string;
  attempt: number;
  phase: string;
  provider: string;
  scopeId: string;
  cleanupStatus: string;
  resetStatus?: string;
  error?: string;
  endpoint?: { baseUrl?: string; hostPort?: number; workdir?: string };
  resources: Array<Record<string, unknown>>;
  acquiredAt: string;
  expiresAt: string;
  updatedAt: string;
  raw: JsonObject;
}

export type PairingPermission = "read" | "run" | "write" | "manage";
export type ServerEnrollmentStatus =
  | "pending"
  | "awaiting_confirmation"
  | "connected"
  | "cancelled"
  | "expired";

export interface ServerEnrollment {
  id: string;
  product: "spectra";
  workspaceId: string;
  accountId: string;
  issuer: string;
  name: string;
  expectedServerUrl: string | null;
  requestedPermissions: PairingPermission[];
  status: ServerEnrollmentStatus;
  claimedServerId: string | null;
  claimedServerName: string | null;
  claimedServerUrl: string | null;
  claimedServerKeyThumbprint: string | null;
  approvedPermissions: PairingPermission[];
  serverVersion: string | null;
  capabilities: string[] | Record<string, unknown> | null;
  claimedAt: string | null;
  pairingId: string | null;
  confirmedAt: string | null;
  cancelledAt: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerEnrollmentCommands {
  env: string;
  cli: string;
  docker: string;
}

export interface CreateServerEnrollmentResponse {
  enrollment: ServerEnrollment;
  token: string;
  expiresAt: string;
  commands: ServerEnrollmentCommands;
  approvalUrl: string;
}

export interface ConfirmServerEnrollmentResponse {
  enrollment: ServerEnrollment;
  pairing: {
    id: string;
    workspaceId: string;
    serverId: string;
    serverUrl: string;
    serverName: string;
    serverKeyThumbprint: string;
    dpopJkt: string;
    localPermissions: PairingPermission[];
    effectivePermissions: PairingPermission[];
    issuer: string;
    status: string;
  };
  pairingToken: string;
  claimUrl: string;
}

export interface DirectServerIdentity {
  protocolVersion?: string;
  enabled?: boolean;
  pairingEnabled?: boolean;
  serverId: string | null;
  serverName?: string;
  serverUrl?: string | null;
  keyThumbprint?: string | null;
  apiVersion?: string;
  serverVersion?: string | null;
  enrollmentSupported?: boolean;
  enrollmentProtocolVersion?: string;
  modes?: string[];
  interactiveApprovalSupported?: boolean;
  permissions?: string[];
  rotationProofs?: Array<{ proof: string; fromThumbprint: string; toThumbprint: string }>;
}

export interface EnvironmentQuarantineRecord {
  id: string;
  workspaceId: string;
  provider: string;
  resourceId: string;
  scopeId?: string;
  leaseId?: string;
  reason: string;
  status: "active" | "released";
  cleanupVerified: boolean;
  createdAt: string;
  updatedAt: string;
  releasedAt?: string;
  raw: JsonObject;
}
