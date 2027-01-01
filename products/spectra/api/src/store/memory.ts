import { randomUUID } from "node:crypto";
import { badRequest, conflict, notFound, quotaExceeded } from "../errors.js";
import { estimateTrialCostUsd } from "../engine.js";
import {
  canonicalTaskTrialFields,
  casesToCanonicalTasks,
} from "../native/requirements.js";
import type {
  ArtifactRecord,
  AuditInput,
  AuditRecord,
  BaselineRecord,
  CanonicalTask,
  CompleteTrialInput,
  CreateRunInput,
  CreateSuiteInput,
  CreateTargetInput,
  EnsureAccountInput,
  ExecutionRecheck,
  InvitationRecord,
  PairingSigningKeyRecord,
  PromoteBaselineInput,
  RunEventRecord,
  RunRecord,
  SecretRecord,
  ServerEnrollmentRecord,
  ServerPairingRecord,
  SpectraAccount,
  SpectraWorkspace,
  SuiteCase,
  SuiteRecord,
  SuiteRequirement,
  TargetConfig,
  TargetKind,
  TargetRecord,
  TrialRecord,
  UsageSummary,
  WorkspaceLimits,
  WorkspaceMember,
  WorkspaceRole,
  WorkflowRecord,
} from "../types.js";
import { DEFAULT_RUN_CONCURRENCY, MAX_RUN_CONCURRENCY, MIN_RUN_CONCURRENCY } from "../types.js";
import type {
  ClaimServerEnrollmentInput,
  ClaimServerEnrollmentResult,
  CoreMembershipInput,
  CreateArtifactInput,
  CreateInvitationInput,
  SpectraStore,
} from "./types.js";

const nowIso = () => new Date().toISOString();

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
  return `${base || "workspace"}-${randomUUID().slice(0, 8)}`;
}

const defaultLimits = (): WorkspaceLimits => ({
  maxCasesPerRun: 100,
  maxConcurrentRuns: 4,
  maxCostUsd: 25,
  maxRunsPerDay: 200,
});

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function runConcurrency(value: number | undefined): number {
  const concurrency = value ?? DEFAULT_RUN_CONCURRENCY;
  if (!Number.isInteger(concurrency) || concurrency < MIN_RUN_CONCURRENCY || concurrency > MAX_RUN_CONCURRENCY) {
    throw badRequest(`Run concurrency must be an integer between ${MIN_RUN_CONCURRENCY} and ${MAX_RUN_CONCURRENCY}`);
  }
  return concurrency;
}

export class MemorySpectraStore implements SpectraStore {
  private readonly accounts = new Map<string, SpectraAccount & { issuer: string; subject: string }>();
  private readonly workspaces = new Map<string, { id: string; name: string; slug: string; kind: "personal" | "team"; personalAccountId: string | null; limits: WorkspaceLimits; createdAt: string }>();
  private readonly members = new Map<string, { workspaceId: string; accountId: string; role: WorkspaceRole; createdAt: string }>();
  private readonly invitations = new Map<string, InvitationRecord & { tokenHash: string; invitedBy: string }>();
  private readonly secrets = new Map<string, { workspaceId: string; name: string; ciphertext: string; createdBy: string | null; createdAt: string; updatedAt: string }>();
  private readonly suites = new Map<string, SuiteRecord>();
  private readonly targets = new Map<string, TargetRecord>();
  private readonly runs = new Map<string, RunRecord>();
  private readonly trials = new Map<string, TrialRecord>();
  private readonly events = new Map<string, RunEventRecord[]>();
  private eventId = 0;
  private readonly baselines = new Map<string, BaselineRecord>();
  private readonly usage = new Map<string, { id: number; workspaceId: string; runId: string | null; trialId: string | null; kind: string; quantity: number; unit: string; costUsd: number; createdAt: string }>();
  private usageId = 0;
  private readonly artifacts = new Map<string, ArtifactRecord>();
  private audit: Array<AuditRecord & { workspaceId: string }> = [];
  private workflows = new Map<string, WorkflowRecord>();
  private serverPairings = new Map<string, ServerPairingRecord>();
  private serverEnrollments = new Map<string, ServerEnrollmentRecord>();
  private pairingReplay = new Map<string, string>();
  private pairingSigningKeys = new Map<string, PairingSigningKeyRecord>();
  private auditId = 0;

  async ensureAccount(input: EnsureAccountInput): Promise<SpectraAccount> {
    const key = `${input.issuer}\u0000${input.subject}`;
    const existing = this.accounts.get(key);
    if (existing) {
      existing.email = input.email;
      existing.displayName = input.displayName;
      return this.publicAccount(existing);
    }
    const account = {
      id: randomUUID(),
      issuer: input.issuer,
      subject: input.subject,
      email: input.email.toLowerCase(),
      displayName: input.displayName,
      createdAt: nowIso(),
    };
    this.accounts.set(key, account);
    return this.publicAccount(account);
  }

  private publicAccount(account: SpectraAccount & { issuer: string; subject: string }): SpectraAccount {
    return { id: account.id, email: account.email, displayName: account.displayName, createdAt: account.createdAt };
  }

  async getAccount(accountId: string): Promise<SpectraAccount | null> {
    for (const account of this.accounts.values()) {
      if (account.id === accountId) return this.publicAccount(account);
    }
    return null;
  }

  async getAccountIdentity(accountId: string): Promise<{ issuer: string; subject: string } | null> {
    for (const account of this.accounts.values()) {
      if (account.id === accountId) return { issuer: account.issuer, subject: account.subject };
    }
    return null;
  }

  private memberKey(workspaceId: string, accountId: string) {
    return `${workspaceId}:${accountId}`;
  }

  private workspaceView(workspace: { id: string; name: string; slug: string; kind: "personal" | "team"; limits: WorkspaceLimits; createdAt: string }, role: WorkspaceRole): SpectraWorkspace {
    return { id: workspace.id, name: workspace.name, slug: workspace.slug, kind: workspace.kind, role, limits: workspace.limits, createdAt: workspace.createdAt };
  }

  async ensurePersonalWorkspace(accountId: string): Promise<SpectraWorkspace> {
    for (const workspace of this.workspaces.values()) {
      if (workspace.personalAccountId !== accountId) continue;
      const role = this.members.get(this.memberKey(workspace.id, accountId))?.role ?? "owner";
      return this.workspaceView(workspace, role);
    }
    const account = await this.getAccount(accountId);
    if (!account) throw notFound("Account");
    const id = randomUUID();
    const workspace = {
      id,
      name: "Personal workspace",
      slug: slugify("personal-workspace"),
      kind: "personal" as const,
      personalAccountId: accountId,
      limits: defaultLimits(),
      createdAt: nowIso(),
    };
    this.workspaces.set(id, workspace);
    this.members.set(this.memberKey(id, accountId), { workspaceId: id, accountId, role: "owner", createdAt: nowIso() });
    return this.workspaceView(workspace, "owner");
  }

  async createWorkspace(accountId: string, name: string): Promise<SpectraWorkspace> {
    const id = randomUUID();
    const workspace = {
      id,
      name,
      slug: slugify(name),
      kind: "team" as const,
      personalAccountId: null,
      limits: defaultLimits(),
      createdAt: nowIso(),
    };
    this.workspaces.set(id, workspace);
    this.members.set(this.memberKey(id, accountId), { workspaceId: id, accountId, role: "owner", createdAt: nowIso() });
    return this.workspaceView(workspace, "owner");
  }

  async listWorkspaces(accountId: string): Promise<SpectraWorkspace[]> {
    const out: SpectraWorkspace[] = [];
    for (const member of this.members.values()) {
      if (member.accountId !== accountId) continue;
      const workspace = this.workspaces.get(member.workspaceId);
      if (workspace) out.push(this.workspaceView(workspace, member.role));
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getBillingTenantId(workspaceId: string): Promise<string> {
    for (const [orgId, mapping] of this.coreOrgs) {
      if (mapping.workspaceId === workspaceId) return orgId;
    }
    return workspaceId;
  }

  async getWorkspace(workspaceId: string): Promise<SpectraWorkspace | null> {
    const workspace = this.workspaces.get(workspaceId);
    if (!workspace) return null;
    return this.workspaceView(workspace, "owner");
  }

  async updateWorkspace(workspaceId: string, patch: { name?: string; limits?: Partial<WorkspaceLimits> }): Promise<SpectraWorkspace | null> {
    const workspace = this.workspaces.get(workspaceId);
    if (!workspace) return null;
    if (patch.name !== undefined) workspace.name = patch.name;
    if (patch.limits) workspace.limits = { ...workspace.limits, ...patch.limits };
    return this.workspaceView(workspace, "owner");
  }

  async getMembership(workspaceId: string, accountId: string): Promise<WorkspaceRole | null> {
    return this.members.get(this.memberKey(workspaceId, accountId))?.role ?? null;
  }

  async listMembers(workspaceId: string): Promise<WorkspaceMember[]> {
    const out: WorkspaceMember[] = [];
    for (const member of this.members.values()) {
      if (member.workspaceId !== workspaceId) continue;
      const account = await this.getAccount(member.accountId);
      if (!account) continue;
      out.push({ accountId: account.id, email: account.email, displayName: account.displayName, role: member.role, createdAt: member.createdAt });
    }
    return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async addMember(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<void> {
    const key = this.memberKey(workspaceId, accountId);
    if (this.members.has(key)) {
      this.members.get(key)!.role = role;
      return;
    }
    this.members.set(key, { workspaceId, accountId, role, createdAt: nowIso() });
  }

  async updateMemberRole(workspaceId: string, accountId: string, role: WorkspaceRole): Promise<boolean> {
    const member = this.members.get(this.memberKey(workspaceId, accountId));
    if (!member) return false;
    member.role = role;
    return true;
  }

  async removeMember(workspaceId: string, accountId: string): Promise<boolean> {
    return this.members.delete(this.memberKey(workspaceId, accountId));
  }

  private readonly coreOrgs = new Map<string, { workspaceId: string }>();
  private readonly coreMemberOrgs = new Map<string, Map<string, string>>();

  async syncCoreMemberships(accountId: string, memberships: CoreMembershipInput[]): Promise<void> {
    const previous = this.coreMemberOrgs.get(accountId) ?? new Map<string, string>();
    const desired = new Map<string, string>();
    for (const membership of memberships) {
      let mapping = this.coreOrgs.get(membership.orgId);
      if (!mapping) {
        const id = randomUUID();
        const workspace = {
          id,
          name: membership.name,
          slug: slugify(`core-${membership.name}`),
          kind: "team" as const,
          personalAccountId: null,
          limits: { ...defaultLimits(), ...(membership.limits ?? {}) },
          createdAt: nowIso(),
        };
        this.workspaces.set(id, workspace);
        mapping = { workspaceId: id };
        this.coreOrgs.set(membership.orgId, mapping);
      }
      const workspace = this.workspaces.get(mapping.workspaceId);
      if (workspace) {
        workspace.name = membership.name.slice(0, 80);
        workspace.limits = { ...defaultLimits(), ...(membership.limits ?? {}) };
      }
      await this.addMember(mapping.workspaceId, accountId, membership.role);
      desired.set(membership.orgId, mapping.workspaceId);
    }
    for (const [orgId, workspaceId] of previous) {
      if (desired.get(orgId) === workspaceId) continue;
      await this.removeMember(workspaceId, accountId);
      await this.cancelRunsByCreator(workspaceId, accountId);
    }
    this.coreMemberOrgs.set(accountId, desired);
  }

  async countOwners(workspaceId: string): Promise<number> {
    let count = 0;
    for (const member of this.members.values()) {
      if (member.workspaceId === workspaceId && member.role === "owner") count += 1;
    }
    return count;
  }

  async createInvitation(input: CreateInvitationInput): Promise<InvitationRecord> {
    const record = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      email: input.email.toLowerCase(),
      role: input.role,
      tokenHash: input.tokenHash,
      invitedBy: input.invitedBy,
      expiresAt: input.expiresAt,
      acceptedAt: null,
      acceptedBy: null,
      createdAt: nowIso(),
    };
    this.invitations.set(record.id, record);
    return this.publicInvitation(record);
  }

  private publicInvitation(record: InvitationRecord & { tokenHash: string; invitedBy: string }): InvitationRecord {
    return {
      id: record.id,
      workspaceId: record.workspaceId,
      email: record.email,
      role: record.role,
      expiresAt: record.expiresAt,
      acceptedAt: record.acceptedAt,
      acceptedBy: record.acceptedBy,
      createdAt: record.createdAt,
    };
  }

  async listInvitations(workspaceId: string): Promise<InvitationRecord[]> {
    return [...this.invitations.values()].filter((item) => item.workspaceId === workspaceId).map((item) => this.publicInvitation(item));
  }

  async getInvitationByTokenHash(tokenHash: string): Promise<InvitationRecord | null> {
    for (const invitation of this.invitations.values()) {
      if (invitation.tokenHash === tokenHash) return this.publicInvitation(invitation);
    }
    return null;
  }

  async acceptInvitation(invitationId: string, accountId: string): Promise<boolean> {
    const invitation = this.invitations.get(invitationId);
    if (!invitation || invitation.acceptedAt || Date.parse(invitation.expiresAt) <= Date.now()) return false;
    invitation.acceptedAt = nowIso();
    invitation.acceptedBy = accountId;
    await this.addMember(invitation.workspaceId, accountId, invitation.role);
    return true;
  }

  async revokeInvitation(workspaceId: string, invitationId: string): Promise<boolean> {
    const invitation = this.invitations.get(invitationId);
    if (!invitation || invitation.workspaceId !== workspaceId || invitation.acceptedAt) return false;
    this.invitations.delete(invitationId);
    return true;
  }

  private secretKey(workspaceId: string, name: string) {
    return `${workspaceId}\u0000${name}`;
  }

  async setSecret(workspaceId: string, name: string, ciphertext: string, createdBy: string | null): Promise<SecretRecord> {
    const key = this.secretKey(workspaceId, name);
    const existing = this.secrets.get(key);
    const timestamp = nowIso();
    const record = { workspaceId, name, ciphertext, createdBy, createdAt: existing?.createdAt ?? timestamp, updatedAt: timestamp };
    this.secrets.set(key, record);
    return { name, createdAt: record.createdAt, updatedAt: record.updatedAt };
  }

  async listSecrets(workspaceId: string): Promise<SecretRecord[]> {
    return [...this.secrets.values()].filter((item) => item.workspaceId === workspaceId).map((item) => ({ name: item.name, createdAt: item.createdAt, updatedAt: item.updatedAt }));
  }

  async getSecretCiphertext(workspaceId: string, name: string): Promise<string | null> {
    return this.secrets.get(this.secretKey(workspaceId, name))?.ciphertext ?? null;
  }

  async deleteSecret(workspaceId: string, name: string): Promise<boolean> {
    return this.secrets.delete(this.secretKey(workspaceId, name));
  }

  async listSuites(workspaceId: string): Promise<SuiteRecord[]> {
    return [...this.suites.values()]
      .filter((item) => item.workspaceId === workspaceId && !item.ephemeral)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getSuite(workspaceId: string, suiteId: string): Promise<SuiteRecord | null> {
    const suite = this.suites.get(suiteId);
    if (!suite || suite.workspaceId !== workspaceId) return null;
    suite.requirements ??= [];
    suite.tasks ??= casesToCanonicalTasks(suite.cases ?? []);
    return suite;
  }

  async createSuite(input: CreateSuiteInput): Promise<SuiteRecord> {
    const timestamp = nowIso();
    const cases = clone(input.cases ?? []);
    const suite: SuiteRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      description: input.description ?? "",
      version: 1,
      cases,
      requirements: clone(input.requirements ?? []),
      tasks: clone(input.tasks && input.tasks.length > 0 ? input.tasks : casesToCanonicalTasks(cases)),
      sample: input.sample ?? false,
      ephemeral: input.ephemeral ?? false,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.suites.set(suite.id, suite);
    return suite;
  }

  async updateSuite(
    workspaceId: string,
    suiteId: string,
    patch: { name?: string; description?: string; cases?: SuiteCase[]; requirements?: SuiteRequirement[]; tasks?: CanonicalTask[] },
  ): Promise<SuiteRecord | null> {
    const suite = await this.getSuite(workspaceId, suiteId);
    if (!suite) return null;
    if (patch.name !== undefined) suite.name = patch.name;
    if (patch.description !== undefined) suite.description = patch.description;
    let changed = false;
    if (patch.cases !== undefined) {
      suite.cases = clone(patch.cases);
      changed = true;
    }
    if (patch.requirements !== undefined) {
      suite.requirements = clone(patch.requirements);
      changed = true;
    }
    if (patch.tasks !== undefined) {
      suite.tasks = clone(patch.tasks);
      changed = true;
    }
    if (changed) suite.version += 1;
    suite.updatedAt = nowIso();
    return suite;
  }

  async deleteSuite(workspaceId: string, suiteId: string): Promise<boolean> {
    const suite = await this.getSuite(workspaceId, suiteId);
    if (!suite) return false;
    if ([...this.runs.values()].some((run) => run.suiteId === suiteId)) throw conflict("SUITE_IN_USE", "Suite has runs and cannot be deleted");
    this.suites.delete(suiteId);
    return true;
  }

  async listTargets(workspaceId: string): Promise<TargetRecord[]> {
    return [...this.targets.values()].filter((item) => item.workspaceId === workspaceId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getTarget(workspaceId: string, targetId: string): Promise<TargetRecord | null> {
    const target = this.targets.get(targetId);
    return target && target.workspaceId === workspaceId ? target : null;
  }

  async createTarget(input: CreateTargetInput): Promise<TargetRecord> {
    const timestamp = nowIso();
    const target: TargetRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      name: input.name,
      kind: input.kind,
      config: clone(input.config),
      sample: input.sample ?? false,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.targets.set(target.id, target);
    return target;
  }

  async updateTarget(workspaceId: string, targetId: string, patch: { name?: string; kind?: TargetKind; config?: TargetConfig }): Promise<TargetRecord | null> {
    const target = await this.getTarget(workspaceId, targetId);
    if (!target) return null;
    if (patch.name !== undefined) target.name = patch.name;
    if (patch.kind !== undefined) target.kind = patch.kind;
    if (patch.config !== undefined) target.config = clone(patch.config);
    target.updatedAt = nowIso();
    return target;
  }

  async deleteTarget(workspaceId: string, targetId: string): Promise<boolean> {
    const target = await this.getTarget(workspaceId, targetId);
    if (!target) return false;
    if ([...this.runs.values()].some((run) => run.targetId === targetId)) throw conflict("TARGET_IN_USE", "Target has runs and cannot be deleted");
    this.targets.delete(targetId);
    return true;
  }

  private async hasActiveRun(workspaceId: string): Promise<boolean> {
    return [...this.runs.values()].some((run) => run.workspaceId === workspaceId && (run.status === "queued" || run.status === "running"));
  }

  private runsToday(workspaceId: string): number {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    return [...this.runs.values()].filter((run) => run.workspaceId === workspaceId && Date.parse(run.createdAt) >= start.getTime()).length;
  }

  async createRun(input: CreateRunInput): Promise<{ run: RunRecord; created: boolean }> {
    if (input.idempotencyKey) {
      for (const run of this.runs.values()) {
        if (run.workspaceId === input.workspaceId && run.idempotencyKey === input.idempotencyKey) return { run, created: false };
      }
    }
    const workspace = this.workspaces.get(input.workspaceId);
    if (!workspace) throw notFound("Workspace");
    const suite = await this.getSuite(input.workspaceId, input.suiteId);
    if (!suite) throw notFound("Suite");
    const target = await this.getTarget(input.workspaceId, input.targetId);
    if (!target) throw notFound("Target");
    if (suite.cases.length > workspace.limits.maxCasesPerRun) {
      throw quotaExceeded(`Suite exceeds the ${workspace.limits.maxCasesPerRun}-case limit per run`);
    }
    if ((await this.hasActiveRun(input.workspaceId)) && this.activeRunCount(input.workspaceId) >= workspace.limits.maxConcurrentRuns) {
      throw quotaExceeded(`Workspace concurrency limit of ${workspace.limits.maxConcurrentRuns} active runs reached`);
    }
    if (this.runsToday(input.workspaceId) >= workspace.limits.maxRunsPerDay) {
      throw quotaExceeded("Workspace daily run limit reached");
    }
    const canonicalTasks = suite.tasks && suite.tasks.length > 0 ? suite.tasks : casesToCanonicalTasks(suite.cases);
    const executedTaskIds = input.executedTaskIds ?? canonicalTasks.map((task) => task.id);
    const executedSet = new Set(executedTaskIds);
    const executedTasks = canonicalTasks.filter((task) => executedSet.has(task.id));
    const requestedTaskIds = input.requestedTaskIds ?? canonicalTasks.map((task) => task.id);
    const skippedTasks = input.skippedTasks ?? [];
    const coverage = input.coverage ?? {
      selected: requestedTaskIds.length,
      executed: executedTasks.length,
      skipped: skippedTasks.length,
      complete: skippedTasks.length === 0 && executedTasks.length === requestedTaskIds.length,
      skippedTaskIds: skippedTasks.map((task) => task.taskId),
    };
    const unitCost = estimateTrialCostUsd(target.kind);
    const reservedCostUsd = Number((unitCost * executedTasks.length).toFixed(6));
    const spentCostUsd = Number([...this.runs.values()].filter((r) => r.workspaceId === input.workspaceId).reduce((sum, r) => sum + r.costUsd, 0).toFixed(6));
    const reservedBefore = [...this.runs.values()].filter((r) => r.workspaceId === input.workspaceId && (r.status === "queued" || r.status === "running")).reduce((sum, r) => sum + r.reservedCostUsd, 0);
    if (spentCostUsd + reservedBefore + reservedCostUsd > workspace.limits.maxCostUsd) {
      throw quotaExceeded(`Workspace cost limit of $${workspace.limits.maxCostUsd} would be exceeded`);
    }
    const activeBaseline = await this.getActiveBaseline(input.workspaceId, suite.id);
    const concurrency = runConcurrency(input.concurrency);
    const timestamp = nowIso();
    const run: RunRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      suiteId: suite.id,
      suiteVersion: suite.version,
      suiteSnapshot: {
        id: suite.id,
        name: suite.name,
        version: suite.version,
        ...(suite.description ? { description: suite.description } : {}),
        cases: clone(suite.cases),
        requirements: clone(suite.requirements ?? []),
        tasks: clone(canonicalTasks),
      },
      targetId: target.id,
      targetSnapshot: { id: target.id, name: target.name, kind: target.kind, config: clone(target.config) },
      status: "queued",
      idempotencyKey: input.idempotencyKey,
      concurrency,
      totalCases: executedTasks.length,
      completedCases: 0,
      passedCases: 0,
      passRate: null,
      costUsd: 0,
      reservedCases: executedTasks.length,
      reservedCostUsd,
      createdBy: input.createdBy,
      createdAt: timestamp,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      error: null,
      baselineRunId: activeBaseline?.runId ?? null,
      executionMode: input.privateRunnerId ? "private" : "managed",
      privateRunnerId: input.privateRunnerId ?? null,
      requestedTaskIds: clone(requestedTaskIds),
      executedTaskIds: clone(executedTaskIds),
      skippedTasks: clone(skippedTasks),
      coverage,
      admission: input.admission ? clone(input.admission) : null,
      executionRecheck: null,
      pinnedResources: input.pinnedResources ? clone(input.pinnedResources) : null,
    };
    this.runs.set(run.id, run);
    executedTasks.forEach((task, index) => {
      const fields = canonicalTaskTrialFields(task);
      const trial: TrialRecord = {
        id: randomUUID(),
        workspaceId: input.workspaceId,
        runId: run.id,
        caseId: fields.caseId,
        taskId: fields.caseId,
        caseTitle: fields.title,
        position: index,
        input: fields.input,
        expected: fields.expected,
        grader: fields.grader,
        status: "queued",
        attempt: 0,
        dispatchAttemptedAt: null,
        workerId: null,
        leaseExpiresAt: null,
        actual: null,
        grades: [],
        passed: null,
        latencyMs: null,
        costUsd: null,
        error: null,
        startedAt: null,
        completedAt: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      this.trials.set(trial.id, trial);
    });
    await this.appendEvent(run.id, "run.queued", { totalCases: run.totalCases });
    return { run, created: true };
  }

  private activeRunCount(workspaceId: string): number {
    return [...this.runs.values()].filter((run) => run.workspaceId === workspaceId && (run.status === "queued" || run.status === "running")).length;
  }

  async getRunByIdempotencyKey(workspaceId: string, idempotencyKey: string): Promise<RunRecord | null> {
    for (const run of this.runs.values()) {
      if (run.workspaceId === workspaceId && run.idempotencyKey === idempotencyKey) return clone(run);
    }
    return null;
  }

  async getRun(workspaceId: string, runId: string): Promise<RunRecord | null> {
    const run = this.runs.get(runId);
    return run && run.workspaceId === workspaceId ? run : null;
  }

  async getRunById(runId: string): Promise<RunRecord | null> {
    return this.runs.get(runId) ?? null;
  }

  async listRuns(workspaceId: string, limit: number): Promise<RunRecord[]> {
    return [...this.runs.values()]
      .filter((run) => run.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  async getTrials(runId: string): Promise<TrialRecord[]> {
    return [...this.trials.values()].filter((trial) => trial.runId === runId).sort((a, b) => a.position - b.position);
  }

  private runningTrialCount(runId: string): number {
    let count = 0;
    for (const trial of this.trials.values()) {
      if (trial.runId === runId && trial.status === "running") count += 1;
    }
    return count;
  }

  async claimNextTrial(workerId: string, leaseMs: number): Promise<TrialRecord | null> {
    const runs = [...this.runs.values()]
      .filter((run) => (run.status === "queued" || run.status === "running") && !run.privateRunnerId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    for (const run of runs) {
      if (this.runningTrialCount(run.id) >= (run.concurrency ?? 1)) continue;
      const candidates = [...this.trials.values()]
        .filter((trial) => trial.runId === run.id && trial.status === "queued")
        .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
      const trial = candidates[0];
      if (!trial) continue;
      const timestamp = nowIso();
      const runWasQueued = run.status === "queued";
      if (runWasQueued) {
        run.status = "running";
        run.startedAt = timestamp;
      }
      trial.status = "running";
      trial.attempt += 1;
      trial.workerId = workerId;
      trial.leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();
      trial.startedAt ??= timestamp;
      trial.updatedAt = timestamp;
      // Mutate before any await so concurrent claims cannot observe the same queued trial.
      if (runWasQueued) await this.appendEvent(run.id, "run.running", {});
      await this.appendEvent(run.id, "trial.claimed", { trialId: trial.id, caseId: trial.caseId, workerId, attempt: trial.attempt });
      return clone(trial);
    }
    return null;
  }

  async claimRunnerTrial(workspaceId: string, runnerId: string, workerId: string, leaseMs: number): Promise<TrialRecord | null> {
    const runs = [...this.runs.values()]
      .filter((run) =>
        run.workspaceId === workspaceId &&
        run.privateRunnerId === runnerId &&
        (run.status === "queued" || run.status === "running"))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
    for (const run of runs) {
      if (this.runningTrialCount(run.id) >= (run.concurrency ?? 1)) continue;
      const candidates = [...this.trials.values()]
        .filter((trial) => trial.runId === run.id && trial.status === "queued")
        .sort((a, b) => a.position - b.position || a.createdAt.localeCompare(b.createdAt));
      const trial = candidates[0];
      if (!trial) continue;
      const timestamp = nowIso();
      const runWasQueued = run.status === "queued";
      if (runWasQueued) {
        run.status = "running";
        run.startedAt = timestamp;
      }
      trial.status = "running";
      trial.attempt += 1;
      trial.workerId = workerId;
      trial.leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();
      trial.startedAt ??= timestamp;
      trial.updatedAt = timestamp;
      // Mutate before any await so concurrent claims cannot observe the same queued trial.
      if (runWasQueued) await this.appendEvent(run.id, "run.running", { executionMode: "private", runnerId });
      await this.appendEvent(run.id, "trial.claimed", { trialId: trial.id, caseId: trial.caseId, workerId, runnerId, attempt: trial.attempt });
      return clone(trial);
    }
    return null;
  }

  async assignRunRunner(workspaceId: string, runId: string, runnerId: string | null): Promise<RunRecord | null> {
    const run = this.runs.get(runId);
    if (!run || run.workspaceId !== workspaceId) return null;
    run.privateRunnerId = runnerId;
    run.executionMode = runnerId ? "private" : "managed";
    await this.appendEvent(runId, runnerId ? "run.runner_assigned" : "run.runner_cleared", { runnerId });
    return clone(run);
  }

  async markDispatchAttempted(trialId: string, workerId: string): Promise<void> {
    const trial = this.trials.get(trialId);
    if (!trial || trial.status !== "running" || trial.workerId !== workerId) throw conflict("LEASE_LOST", "Trial lease is no longer held");
    trial.dispatchAttemptedAt = nowIso();
    trial.updatedAt = nowIso();
  }

  async heartbeatTrial(trialId: string, workerId: string, leaseMs: number): Promise<void> {
    const trial = this.trials.get(trialId);
    if (!trial || trial.status !== "running" || trial.workerId !== workerId) return;
    trial.leaseExpiresAt = new Date(Date.now() + leaseMs).toISOString();
  }

  async completeTrial(input: CompleteTrialInput): Promise<{ trial: TrialRecord; run: RunRecord }> {
    const trial = this.trials.get(input.trialId);
    if (!trial) throw notFound("Trial");
    const run = this.runs.get(trial.runId);
    if (!run) throw notFound("Run");
    if (["passed", "failed", "error", "cancelled"].includes(trial.status)) return { trial: clone(trial), run: clone(run) };
    if (trial.status !== "running" || trial.workerId !== input.workerId) throw conflict("LEASE_LOST", "Trial lease is no longer held");
    trial.status = input.status;
    trial.actual = input.actual;
    trial.grades = clone(input.grades);
    trial.passed = input.passed;
    trial.latencyMs = input.latencyMs;
    trial.costUsd = input.costUsd;
    trial.error = input.error;
    trial.completedAt = input.completedAt;
    trial.updatedAt = input.completedAt;
    trial.leaseExpiresAt = null;
    if (input.errorKind !== undefined) trial.errorKind = input.errorKind;
    if (input.setupError !== undefined) trial.setupError = input.setupError ? clone(input.setupError) : null;
    if (input.canonical) trial.canonical = clone(input.canonical);
    this.recordTrialUsage(run, trial);
    await this.appendEvent(run.id, "trial.completed", {
      trialId: trial.id,
      caseId: trial.caseId,
      status: trial.status,
      passed: trial.passed,
      ...(input.canonical ? { engineVersion: input.canonical.engineVersion, trialFingerprint: input.canonical.trialFingerprint } : {}),
    });
    await this.recomputeRun(run);
    return { trial: clone(trial), run: clone(run) };
  }

  private recordTrialUsage(run: RunRecord, trial: TrialRecord): void {
    for (const event of this.usage.values()) {
      if (event.runId === run.id && event.trialId === trial.id && event.kind === "trial") return;
    }
    this.usageId += 1;
    this.usage.set(String(this.usageId), {
      id: this.usageId,
      workspaceId: run.workspaceId,
      runId: run.id,
      trialId: trial.id,
      kind: "trial",
      quantity: 1,
      unit: "trial",
      costUsd: trial.costUsd ?? 0,
      createdAt: nowIso(),
    });
  }

  private async recomputeRun(run: RunRecord): Promise<void> {
    if (run.status === "cancelled" || run.status === "completed" || run.status === "failed") return;
    const trials = [...this.trials.values()]
      .filter((trial) => trial.runId === run.id)
      .sort((a, b) => a.position - b.position);
    const terminal = trials.filter((trial) => ["passed", "failed", "error", "cancelled"].includes(trial.status));
    const completed = terminal.filter((trial) => trial.status !== "cancelled");
    run.completedCases = completed.length;
    run.passedCases = completed.filter((trial) => trial.status === "passed").length;
    run.passRate = completed.length ? Number((run.passedCases / completed.length).toFixed(4)) : null;
    run.costUsd = Number(trials.reduce((sum, trial) => sum + (trial.costUsd ?? 0), 0).toFixed(6));
    run.reservedCases = Math.max(0, trials.length - completed.length);
    if (completed.length === trials.length && trials.length > 0) {
      run.reservedCostUsd = 0;
      const allErrors = completed.every((trial) => trial.status === "error");
      run.status = allErrors ? "failed" : "completed";
      run.completedAt = nowIso();
      run.error = allErrors ? "All trials failed with execution errors" : null;
      // State is updated before yielding so concurrent completions emit one run.completed event.
      await this.appendEvent(run.id, "run.completed", {
        status: run.status,
        passedCases: run.passedCases,
        completedCases: run.completedCases,
        passRate: run.passRate,
      });
    }
  }

  async setRunExecutionRecheck(workspaceId: string, runId: string, recheck: ExecutionRecheck): Promise<RunRecord | null> {
    const run = await this.getRun(workspaceId, runId);
    if (!run) return null;
    run.executionRecheck = clone(recheck);
    await this.appendEvent(runId, "run.execution_recheck", {
      status: recheck.status,
      reasons: recheck.reasons,
      checkedAt: recheck.checkedAt,
    });
    return clone(run);
  }

  async expireLeases(now: Date, maxAttempts: number): Promise<number> {
    const affectedRuns = new Set<string>();
    let changed = 0;
    for (const trial of this.trials.values()) {
      if (trial.status !== "running" || !trial.leaseExpiresAt) continue;
      if (Date.parse(trial.leaseExpiresAt) > now.getTime()) continue;
      const timestamp = now.toISOString();
      changed += 1;
      if (!trial.dispatchAttemptedAt && trial.attempt < maxAttempts) {
        trial.status = "queued";
        trial.workerId = null;
        trial.leaseExpiresAt = null;
        trial.updatedAt = timestamp;
        await this.appendEvent(trial.runId, "trial.requeued", { trialId: trial.id, attempt: trial.attempt, reason: "lease_expired" });
      } else {
        trial.status = "error";
        trial.passed = false;
        trial.grades = [];
        trial.error = trial.dispatchAttemptedAt ? "Lease expired after dispatch; manual retry required" : "Trial lease expired";
        trial.completedAt = timestamp;
        trial.updatedAt = timestamp;
        trial.workerId = null;
        trial.leaseExpiresAt = null;
        this.recordTrialUsage(this.runs.get(trial.runId)!, trial);
        await this.appendEvent(trial.runId, "trial.failed", { trialId: trial.id, error: trial.error });
        affectedRuns.add(trial.runId);
      }
    }
    for (const runId of affectedRuns) {
      const run = this.runs.get(runId);
      if (run) await this.recomputeRun(run);
    }
    return changed;
  }

  async cancelRun(workspaceId: string, runId: string): Promise<RunRecord | null> {
    const run = await this.getRun(workspaceId, runId);
    if (!run) return null;
    if (["completed", "failed", "cancelled"].includes(run.status)) return run;
    const timestamp = nowIso();
    run.status = "cancelled";
    run.cancelledAt = timestamp;
    run.completedAt = timestamp;
    run.error = "Run cancelled";
    run.reservedCases = 0;
    run.reservedCostUsd = 0;
    for (const trial of this.trials.values()) {
      if (trial.runId !== runId) continue;
      if (trial.status === "queued" || trial.status === "running") {
        trial.status = "cancelled";
        trial.completedAt = timestamp;
        trial.updatedAt = timestamp;
        trial.leaseExpiresAt = null;
      }
    }
    await this.appendEvent(runId, "run.cancelled", {});
    return clone(run);
  }

  async cancelRunsByCreator(workspaceId: string, accountId: string): Promise<number> {
    let cancelled = 0;
    for (const run of this.runs.values()) {
      if (run.workspaceId !== workspaceId || run.createdBy !== accountId) continue;
      if (run.status !== "queued" && run.status !== "running") continue;
      await this.cancelRun(workspaceId, run.id);
      run.error = "Run cancelled because the creator's workspace access was revoked";
      cancelled += 1;
    }
    return cancelled;
  }

  async setRunBaselineRef(runId: string, baselineRunId: string): Promise<void> {
    const run = this.runs.get(runId);
    if (run) run.baselineRunId = baselineRunId;
  }

  async deleteRun(workspaceId: string, runId: string): Promise<{ deleted: boolean; storageKeys: string[] }> {
    const run = this.runs.get(runId);
    if (!run || run.workspaceId !== workspaceId) return { deleted: false, storageKeys: [] };
    if (run.status === "queued" || run.status === "running") {
      throw conflict("RUN_ACTIVE", "Active runs cannot be deleted; cancel the run first");
    }
    for (const baseline of this.baselines.values()) {
      if (baseline.workspaceId === workspaceId && baseline.runId === runId) {
        throw conflict("RUN_BASELINE_REFERENCE", "Runs referenced by baseline history cannot be deleted");
      }
    }
    const storageKeys: string[] = [];
    for (const [artifactId, artifact] of [...this.artifacts.entries()]) {
      if (artifact.workspaceId === workspaceId && artifact.runId === runId) {
        storageKeys.push(artifact.storageKey);
        this.artifacts.delete(artifactId);
      }
    }
    for (const [trialId, trial] of [...this.trials.entries()]) {
      if (trial.runId === runId) this.trials.delete(trialId);
    }
    this.events.delete(runId);
    for (const other of this.runs.values()) {
      if (other.workspaceId === workspaceId && other.baselineRunId === runId) other.baselineRunId = null;
    }
    this.runs.delete(runId);
    return { deleted: true, storageKeys };
  }

  async appendEvent(runId: string, type: string, payload: Record<string, unknown> = {}): Promise<RunEventRecord> {
    const run = this.runs.get(runId);
    if (!run) throw notFound("Run");
    const existing = this.events.get(runId) ?? [];
    this.eventId += 1;
    const event: RunEventRecord = {
      id: this.eventId,
      workspaceId: run.workspaceId,
      runId,
      seq: existing.length + 1,
      type,
      payload: clone(payload),
      createdAt: nowIso(),
    };
    existing.push(event);
    this.events.set(runId, existing);
    return clone(event);
  }

  async listEvents(runId: string, afterSeq: number): Promise<RunEventRecord[]> {
    return (this.events.get(runId) ?? []).filter((event) => event.seq > afterSeq).map((event) => clone(event));
  }

  async promoteBaseline(input: PromoteBaselineInput): Promise<BaselineRecord> {
    const run = await this.getRun(input.workspaceId, input.runId);
    if (!run) throw notFound("Run");
    if (run.status !== "completed") throw conflict("RUN_INCOMPLETE", "Only a completed run can be promoted to baseline");
    if (run.suiteId !== input.suiteId) throw badRequest("Run does not belong to this suite");
    if (input.expectedActiveBaselineId !== undefined) {
      const current = await this.getActiveBaseline(input.workspaceId, input.suiteId);
      if ((current?.id ?? null) !== input.expectedActiveBaselineId) {
        throw conflict(
          "BASELINE_CONFLICT",
          `Active baseline changed while saving (current: ${current?.id ?? "none"}). Reload baselines before retrying.`,
        );
      }
    }
    for (const baseline of this.baselines.values()) {
      if (baseline.workspaceId === input.workspaceId && baseline.suiteId === input.suiteId && baseline.active) baseline.active = false;
    }
    const baseline: BaselineRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      suiteId: input.suiteId,
      runId: run.id,
      label: input.label,
      active: true,
      createdBy: input.createdBy,
      createdAt: nowIso(),
    };
    this.baselines.set(baseline.id, baseline);
    return baseline;
  }

  async getActiveBaseline(workspaceId: string, suiteId: string): Promise<BaselineRecord | null> {
    for (const baseline of this.baselines.values()) {
      if (baseline.workspaceId === workspaceId && baseline.suiteId === suiteId && baseline.active) return clone(baseline);
    }
    return null;
  }

  async rollbackBaseline(workspaceId: string, suiteId: string, baselineId: string): Promise<BaselineRecord | null> {
    const target = this.baselines.get(baselineId);
    if (!target || target.workspaceId !== workspaceId || target.suiteId !== suiteId) return null;
    for (const baseline of this.baselines.values()) {
      if (baseline.workspaceId === workspaceId && baseline.suiteId === suiteId) baseline.active = baseline.id === baselineId;
    }
    return clone(target);
  }

  async getBaseline(workspaceId: string, baselineId: string): Promise<BaselineRecord | null> {
    const baseline = this.baselines.get(baselineId);
    return baseline && baseline.workspaceId === workspaceId ? baseline : null;
  }

  async listBaselines(workspaceId: string, suiteId: string): Promise<BaselineRecord[]> {
    return [...this.baselines.values()]
      .filter((baseline) => baseline.workspaceId === workspaceId && baseline.suiteId === suiteId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async getUsage(workspaceId: string): Promise<UsageSummary> {
    const workspace = this.workspaces.get(workspaceId);
    if (!workspace) throw notFound("Workspace");
    let runCount = 0;
    let activeRuns = 0;
    for (const run of this.runs.values()) {
      if (run.workspaceId !== workspaceId) continue;
      runCount += 1;
      if (run.status === "queued" || run.status === "running") activeRuns += 1;
    }
    let trialCount = 0;
    let costUsd = 0;
    let reservedCostUsd = 0;
    for (const run of this.runs.values()) {
      if (run.workspaceId !== workspaceId) continue;
      if (run.status === "queued" || run.status === "running") reservedCostUsd += run.reservedCostUsd;
    }
    for (const event of this.usage.values()) {
      if (event.workspaceId !== workspaceId || event.kind !== "trial") continue;
      trialCount += event.quantity;
      costUsd += event.costUsd;
    }
    return {
      workspaceId,
      runCount,
      trialCount,
      costUsd: Number(costUsd.toFixed(6)),
      reservedCostUsd: Number(reservedCostUsd.toFixed(6)),
      runsToday: this.runsToday(workspaceId),
      activeRuns,
      limits: workspace.limits,
    };
  }

  async recordAudit(input: AuditInput): Promise<void> {
    this.auditId += 1;
    this.audit.push({
      id: this.auditId,
      workspaceId: input.workspaceId,
      accountId: input.accountId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId ?? null,
      metadata: clone(input.metadata ?? {}),
      createdAt: nowIso(),
    });
  }

  async listAudit(workspaceId: string, limit: number): Promise<AuditRecord[]> {
    return this.audit
      .filter((event) => event.workspaceId === workspaceId)
      .slice(-limit)
      .reverse()
      .map((event) => ({ ...event, workspaceId: undefined } as unknown as AuditRecord));
  }

  async createArtifact(input: CreateArtifactInput): Promise<ArtifactRecord> {
    const artifact: ArtifactRecord = {
      id: randomUUID(),
      workspaceId: input.workspaceId,
      runId: input.runId,
      name: input.name,
      contentType: input.contentType,
      sha256: input.sha256,
      storageKey: input.storageKey,
      sizeBytes: input.sizeBytes,
      createdAt: nowIso(),
    };
    this.artifacts.set(artifact.id, artifact);
    return artifact;
  }

  async getArtifact(workspaceId: string, artifactId: string): Promise<ArtifactRecord | null> {
    const artifact = this.artifacts.get(artifactId);
    return artifact && artifact.workspaceId === workspaceId ? artifact : null;
  }

  async listArtifacts(workspaceId: string, runId?: string | null): Promise<ArtifactRecord[]> {
    return [...this.artifacts.values()].filter((artifact) => artifact.workspaceId === workspaceId && (runId === undefined || runId === null || artifact.runId === runId));
  }

  private workflowKey(workspaceId: string, collection: string, id: string): string {
    return `${workspaceId}:${collection}:${id}`;
  }

  async listWorkflow(workspaceId: string, collection: string): Promise<WorkflowRecord[]> {
    return [...this.workflows.values()]
      .filter((record) => record.workspaceId === workspaceId && record.collection === collection)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((record) => clone(record));
  }

  async getWorkflow(workspaceId: string, collection: string, id: string): Promise<WorkflowRecord | null> {
    const record = this.workflows.get(this.workflowKey(workspaceId, collection, id));
    return record ? clone(record) : null;
  }

  async putWorkflow(workspaceId: string, collection: string, id: string, data: Record<string, unknown>): Promise<WorkflowRecord> {
    const key = this.workflowKey(workspaceId, collection, id);
    const existing = this.workflows.get(key);
    const timestamp = nowIso();
    const record: WorkflowRecord = {
      workspaceId,
      collection,
      id,
      data: clone(data),
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    this.workflows.set(key, record);
    return clone(record);
  }

  async createWorkflowIfAbsent(
    workspaceId: string,
    collection: string,
    id: string,
    data: Record<string, unknown>,
  ): Promise<{ created: boolean; record: WorkflowRecord }> {
    const key = this.workflowKey(workspaceId, collection, id);
    const existing = this.workflows.get(key);
    if (existing) return { created: false, record: clone(existing) };
    const timestamp = nowIso();
    const record: WorkflowRecord = {
      workspaceId,
      collection,
      id,
      data: clone(data),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    this.workflows.set(key, record);
    return { created: true, record: clone(record) };
  }

  async deleteWorkflow(workspaceId: string, collection: string, id: string): Promise<boolean> {
    return this.workflows.delete(this.workflowKey(workspaceId, collection, id));
  }

  async createServerPairing(record: ServerPairingRecord): Promise<ServerPairingRecord> {
    this.serverPairings.set(record.id, clone(record));
    return clone(record);
  }

  async getServerPairing(id: string): Promise<ServerPairingRecord | null> {
    const record = this.serverPairings.get(id);
    return record ? clone(record) : null;
  }

  async listServerPairings(workspaceId: string): Promise<ServerPairingRecord[]> {
    return [...this.serverPairings.values()]
      .filter((record) => record.workspaceId === workspaceId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((record) => clone(record));
  }

  async updateServerPairing(id: string, patch: Partial<ServerPairingRecord>): Promise<ServerPairingRecord | null> {
    const existing = this.serverPairings.get(id);
    if (!existing) return null;
    const next = clone({ ...existing, ...patch, id: existing.id, workspaceId: existing.workspaceId });
    this.serverPairings.set(id, next);
    return clone(next);
  }

  async consumePairingReplay(scope: string, jtiHash: string, expiresAt: string): Promise<boolean> {
    const key = `${scope}\u0000${jtiHash}`;
    if (this.pairingReplay.has(key)) return false;
    this.pairingReplay.set(key, expiresAt);
    return true;
  }

  async prunePairingReplay(now: string): Promise<void> {
    const cutoff = Date.parse(now);
    for (const [key, expiresAt] of this.pairingReplay.entries()) {
      if (Date.parse(expiresAt) <= cutoff) this.pairingReplay.delete(key);
    }
  }

  async listPairingSigningKeys(): Promise<PairingSigningKeyRecord[]> {
    return [...this.pairingSigningKeys.values()]
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((record) => clone(record));
  }

  async savePairingSigningKey(record: PairingSigningKeyRecord): Promise<PairingSigningKeyRecord> {
    this.pairingSigningKeys.set(record.kid, clone(record));
    return clone(record);
  }

  async updatePairingSigningKey(kid: string, patch: Partial<PairingSigningKeyRecord>): Promise<PairingSigningKeyRecord | null> {
    const existing = this.pairingSigningKeys.get(kid);
    if (!existing) return null;
    const next = clone({ ...existing, ...patch, kid: existing.kid });
    this.pairingSigningKeys.set(kid, next);
    return clone(next);
  }

  async createServerEnrollment(record: ServerEnrollmentRecord): Promise<ServerEnrollmentRecord> {
    this.serverEnrollments.set(record.id, clone(record));
    return clone(record);
  }

  async getServerEnrollmentById(id: string): Promise<ServerEnrollmentRecord | null> {
    const record = this.serverEnrollments.get(id);
    return record ? clone(record) : null;
  }

  async getServerEnrollmentByTokenHash(tokenHash: string): Promise<ServerEnrollmentRecord | null> {
    for (const record of this.serverEnrollments.values()) {
      if (record.tokenHash === tokenHash) return clone(record);
    }
    return null;
  }

  async getServerEnrollmentByPairingId(pairingId: string): Promise<ServerEnrollmentRecord | null> {
    for (const record of this.serverEnrollments.values()) {
      if (record.pairingId === pairingId) return clone(record);
    }
    return null;
  }

  async claimServerEnrollment(input: ClaimServerEnrollmentInput): Promise<ClaimServerEnrollmentResult> {
    const existing = this.serverEnrollments.get(input.id);
    if (!existing || existing.product !== "spectra") return { outcome: "not_found" };
    if (existing.status === "cancelled") return { outcome: "cancelled", record: clone(existing) };
    if (existing.status === "connected") return { outcome: "already_completed", record: clone(existing) };
    if (existing.status === "expired" || Date.parse(existing.expiresAt) <= Date.parse(input.claimedAt)) {
      if (existing.status === "pending" || existing.status === "awaiting_confirmation") {
        existing.status = "expired";
        existing.updatedAt = input.updatedAt;
      }
      return { outcome: "expired", record: clone(existing) };
    }
    if (existing.status === "awaiting_confirmation") {
      if (
        existing.claimedServerId === input.claimedServerId
        && existing.claimedServerKeyThumbprint === input.claimedServerKeyThumbprint
        && existing.claimedServerUrl === input.claimedServerUrl
      ) {
        return { outcome: "idempotent", record: clone(existing) };
      }
      return { outcome: "already_claimed", record: clone(existing) };
    }
    const next: ServerEnrollmentRecord = clone({
      ...existing,
      status: "awaiting_confirmation",
      claimedServerId: input.claimedServerId,
      claimedServerName: input.claimedServerName,
      claimedServerUrl: input.claimedServerUrl,
      claimedServerPublicJwk: input.claimedServerPublicJwk,
      claimedServerKeyThumbprint: input.claimedServerKeyThumbprint,
      approvedPermissions: input.approvedPermissions,
      serverVersion: input.serverVersion,
      capabilities: input.capabilities,
      claimedAt: input.claimedAt,
      updatedAt: input.updatedAt,
    });
    this.serverEnrollments.set(existing.id, next);
    return { outcome: "claimed", record: clone(next) };
  }

  async updateServerEnrollment(id: string, patch: Partial<ServerEnrollmentRecord>): Promise<ServerEnrollmentRecord | null> {
    const existing = this.serverEnrollments.get(id);
    if (!existing) return null;
    const next = clone({
      ...existing,
      ...patch,
      id: existing.id,
      product: existing.product,
      workspaceId: existing.workspaceId,
      tokenHash: existing.tokenHash,
    });
    this.serverEnrollments.set(id, next);
    return clone(next);
  }

  async close(): Promise<void> {
    // Nothing to close for the in-memory store.
  }
}
