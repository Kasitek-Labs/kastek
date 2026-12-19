export type WorkspaceRole = "owner" | "editor" | "runner" | "viewer";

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

export type TargetKind = "fixture" | "http-json";

export interface Target {
  id: string;
  workspaceId: string;
  name: string;
  kind: TargetKind;
  config: FixtureTargetConfig | HttpTargetConfig;
  sample: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SafeTargetSnapshot {
  id: string;
  name: string;
  kind: TargetKind;
  config: FixtureTargetConfig | HttpTargetConfig;
}

export type RunStatus = "queued" | "running" | "completed" | "failed" | "cancelled";
export type TrialStatus = "queued" | "running" | "passed" | "failed" | "error" | "cancelled";

export interface Run {
  id: string;
  workspaceId: string;
  suiteId: string;
  suiteVersion: number;
  suiteSnapshot: { id: string; name: string; version: number; cases: SuiteCase[] };
  targetId: string;
  targetSnapshot: SafeTargetSnapshot;
  status: RunStatus;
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
}

export interface Grade {
  passed: boolean;
  message: string;
}

export interface Trial {
  id: string;
  runId: string;
  caseId: string;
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
}

/* ------------------------------------------------------------------ direct */

export interface DirectCapabilities {
  apiVersion: string;
  serverVersion?: string;
  mode?: string;
  directBrowserAccess?: boolean;
  capabilities: string[];
}

export interface DirectConnection {
  id: string;
  name: string;
  baseUrl: string;
  apiVersion: string;
  serverVersion: string;
  workspaceName: string;
  capabilities: string[];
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
