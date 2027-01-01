import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import {
  createSpectraEvidenceV1,
  evidenceChecksum,
  migrateSpectraEvidenceV1ToV2,
  trajectoryViewForTrial,
} from "@kasitek/evals-host";
import { OtlpIngestError, compilePlan, sha256Json } from "@kasitek/evals-core";
import { NATIVE_AGENT_SERVER_CAPABILITIES } from "./native/readiness.js";
import { createSpectraOtlpIngestor } from "./otlp.js";
import type { SpectraConfig } from "./config.js";
import { decryptSecret, encryptSecret, hashToken, randomToken, sha256Hex } from "./crypto.js";
import {
  TargetExecutionError,
  compareRunToBaseline,
  executeTarget,
  previewHostedSuite,
  validateSuiteCases,
  validateTargetConfig,
  validateTargetUrl,
  type FetchLike,
  type LookupLike,
} from "./engine.js";
import { SpectraError, badRequest, conflict, forbidden, notFound } from "./errors.js";
import type { EvidenceStore } from "./evidence.js";
import type { SpectraStore } from "./store/types.js";
import type {
  CanonicalTask,
  HttpTargetConfig,
  NexusTargetConfig,
  RunCoverage,
  RunRecord,
  SuiteCase,
  SuiteRecord,
  SuiteRequirement,
  TargetKind,
  SpectraWorkspace,
  SpectraWorkspaceResponse,
  WorkspaceLimits,
  WorkspaceRole,
} from "./types.js";
import {
  canonicalSuiteSpec,
  canonicalTasksToCases,
  casesToCanonicalTasks,
  validateCanonicalSuite,
  validateSuiteRequirements,
  type SuiteValidationIssue,
} from "./native/requirements.js";
import {
  admitReadiness,
  evaluateTargetReadiness,
  inspectTarget,
  nativeSuiteSpecFor,
  pinnedResourcesForInspection,
  resourcesDigestForInspection,
  resourcesSnapshotForInspection,
  suiteRequiresNativeAdmission,
} from "./native/service.js";
import { headerValue, requireWorkspace, type PrincipalResolver, type WorkspaceContext } from "./accounts/session.js";
import {
  cancelSpectraSeatAdmission,
  compensateSpectraSeatAdmission,
  enqueueSpectraInvitationAdmission,
  enqueueSpectraInvitationRelease,
  enqueueSpectraMemberRelease,
  ensureSpectraOwnerSeat,
  filterSpectraAdmittedWorkspaces,
  processSpectraSeatOutbox,
  reconcileSpectraSeats,
  rollbackSpectraAcceptedInvitation,
  settleSpectraSeatAdmission,
  spectraInvitationRef,
  spectraMembershipBillingClient,
  spectraMembershipRef,
  spectraSeatFailure,
} from "./accounts/membership-seats.js";
import { createRunEvidence } from "./worker.js";
import {
  sanitizeExecutionEvidence,
  sanitizeTrialEvidence,
  toolCallEvidenceForExecution,
  toolCallEvidenceForTrial,
} from "./run-evidence.js";
import { computeWorkspaceMetrics } from "./metrics.js";
import { pruneExpiredRuns } from "./retention.js";
import { registerProfileRoutes } from "./workflows/profiles.js";
import { registerPlanRoutes } from "./workflows/plans.js";
import { registerLibraryRoutes } from "./workflows/library.js";
import { registerQualityRoutes } from "./workflows/quality.js";
import { registerConnectionRoutes, resolveNexusTargetBinding } from "./workflows/connections.js";
import { registerProviderCatalogueRoutes } from "./workflows/provider-catalogue.js";
import { registerToolCatalogueRoutes } from "./workflows/tool-catalogue.js";
import { registerRunnerRoutes } from "./workflows/runners.js";
import { registerIntegrationRoutes } from "./workflows/integrations.js";
import { registerEnvironmentRoutes } from "./workflows/environments.js";
import { registerProfileInstallationRoutes } from "./workflows/installations.js";
import { registerChatRoutes } from "./workflows/chat.js";
import {
  type InstallationRunSnapshot,
  installationSnapshotMatchesTarget,
  resolveInstallationRunLink,
} from "./workflows/installation-links.js";
import type { WorkflowDeps } from "./workflows/util.js";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROLES = z.enum(["owner", "editor", "runner", "viewer"]);

function idParam(value: unknown, what: string): string {
  if (typeof value !== "string" || !UUID.test(value)) throw notFound(what);
  return value;
}

function parseLimit(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.floor(parsed), 1), max);
}

const suiteInput = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(2000).optional(),
  cases: z.array(z.unknown()).max(500).optional(),
  requirements: z.array(z.unknown()).max(200).optional(),
  tasks: z.array(z.unknown()).max(500).optional(),
});

function throwValidationIssues(issues: SuiteValidationIssue[]): never {
  if (issues.length > 0) {
    throw Object.assign(new Error(issues[0]!.message), { statusCode: 400, issues });
  }
  throw Object.assign(new Error("Suite is invalid"), { statusCode: 400 });
}

const targetInput = z.object({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(["fixture", "http-json", "nexus", "codex", "opencode"]),
  config: z.unknown(),
});

export interface SpectraAppOptions {
  config: SpectraConfig;
  store: SpectraStore;
  evidenceStore: EvidenceStore;
  secretKey: Buffer | null;
  principalFor: PrincipalResolver;
  fetchImpl?: FetchLike;
  lookupImpl?: LookupLike;
  timeoutMs?: number;
}

function sendTrajectoryUnavailable(reply: FastifyReply, trial: { id: string; caseId: string; status: string; error?: string | null }) {
  return reply.header("cache-control", "no-store").send({
    available: false,
    trialId: trial.id,
    caseId: trial.caseId,
    status: trial.status,
    toolCallsAvailable: false,
    toolCallsCount: null,
    reason: trial.error
      ? `No trajectory evidence captured: ${trial.error}`
      : "No trajectory evidence captured for this trial yet (the trial may still be queued, or the target returned only a final answer).",
  });
}

export function registerSpectraRoutes(app: FastifyInstance, options: SpectraAppOptions): void {
  const { config, store, evidenceStore, secretKey, principalFor } = options;
  const policy = {
    allowHttpTargets: config.allowHttpTargets,
    allowPrivateTargets: config.allowPrivateTargets,
    timeoutMs: options.timeoutMs ?? 20_000,
  };

  const audit = (ctx: WorkspaceContext, action: string, targetType: string, targetId?: string | null, metadata?: Record<string, unknown>) =>
    store.recordAudit({
      workspaceId: ctx.workspace.id,
      accountId: ctx.account.id,
      action,
      targetType,
      targetId: targetId ?? null,
      ...(metadata ? { metadata } : {}),
    });

  const suiteRevisionId = () => randomUUID();
  const suiteRevisionHash = (suite: { name: string; description: string; cases: unknown; requirements?: unknown; tasks?: unknown }) =>
    sha256Hex(JSON.stringify({
      name: suite.name,
      description: suite.description,
      cases: suite.cases,
      requirements: suite.requirements ?? [],
      tasks: suite.tasks ?? [],
    }));
  const recordSuiteRevision = async (
    workspaceId: string,
    suite: { id: string; version: number; name: string; description: string; cases: unknown; requirements?: unknown; tasks?: unknown },
    action: string,
    accountId: string | null,
    metadata: Record<string, unknown> = {},
  ) => {
    const snapshot = {
      suiteId: suite.id,
      version: suite.version,
      name: suite.name,
      description: suite.description,
      cases: suite.cases,
      requirements: suite.requirements ?? [],
      tasks: suite.tasks ?? [],
      hash: suiteRevisionHash(suite),
      action,
      createdBy: accountId,
      createdAt: new Date().toISOString(),
      ...metadata,
    };
    await store.putWorkflow(workspaceId, "suite_revisions", suiteRevisionId(), snapshot);
    return snapshot;
  };
  const ensureSuiteRevision = async (
    workspaceId: string,
    suite: { id: string; version: number; name: string; description: string; cases: unknown; requirements?: unknown; tasks?: unknown },
    accountId: string | null,
  ) => {
    const existing = (await store.listWorkflow(workspaceId, "suite_revisions"))
      .map((record) => record.data)
      .filter((entry) => entry.suiteId === suite.id && entry.version === suite.version);
    if (existing.length === 0) await recordSuiteRevision(workspaceId, suite, "snapshot", accountId);
  };

  const prepareSuiteWrite = (
    body: {
      name?: string;
      description?: string;
      cases?: unknown[];
      requirements?: unknown[];
      tasks?: unknown[];
    },
    existing?: { id: string; name: string; description: string; cases: SuiteCase[]; requirements?: SuiteRequirement[]; tasks?: CanonicalTask[] },
  ): { cases?: SuiteCase[]; requirements?: SuiteRequirement[]; tasks?: CanonicalTask[] } => {
    const name = body.name ?? existing?.name ?? "Suite";
    const description = body.description ?? existing?.description ?? "";
    const normalizeTasks = (raw: unknown[]): CanonicalTask[] =>
      raw.map((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return entry as CanonicalTask;
        const task = { ...(entry as Record<string, unknown>) };
        if (task.requirementRefs !== undefined && task.requirementIds === undefined) {
          task.requirementIds = task.requirementRefs;
        }
        delete task.requirementRefs;
        return task as CanonicalTask;
      });

    if (body.tasks !== undefined) {
      const tasks = normalizeTasks(body.tasks);
      const requirements = (body.requirements !== undefined ? body.requirements : existing?.requirements ?? []) as SuiteRequirement[];
      const issues = validateSuiteRequirements({ requirements, tasks });
      if (issues.length > 0) throwValidationIssues(issues);
      if (tasks.length > 0) {
        const canonicalIssues = validateCanonicalSuite({
          id: existing?.id ?? "suite-draft",
          name,
          description,
          requirements,
          tasks,
        });
        if (canonicalIssues.length > 0) throwValidationIssues(canonicalIssues);
      }
      const cases = body.cases !== undefined
        ? (body.cases.length > 0 ? validateSuiteCases(body.cases) : [])
        : canonicalTasksToCases(tasks);
      return { cases, requirements, tasks };
    }
    if (body.cases !== undefined) {
      const cases = body.cases.length > 0 ? validateSuiteCases(body.cases) : [];
      const tasks = casesToCanonicalTasks(cases);
      const requirements = (body.requirements !== undefined ? body.requirements : existing?.requirements ?? []) as SuiteRequirement[];
      const issues = validateSuiteRequirements({ requirements, tasks });
      if (issues.length > 0) throwValidationIssues(issues);
      return { cases, requirements, tasks };
    }
    if (body.requirements !== undefined) {
      const requirements = body.requirements as SuiteRequirement[];
      const tasks = existing?.tasks ?? casesToCanonicalTasks(existing?.cases ?? []);
      const issues = validateSuiteRequirements({ requirements, tasks });
      if (issues.length > 0) throwValidationIssues(issues);
      return { requirements, tasks };
    }
    return {};
  };

  const readinessConflict = (
    code: string,
    message: string,
    readiness: Awaited<ReturnType<typeof evaluateTargetReadiness>>["readiness"],
    blockers?: unknown[],
  ): SpectraError => new SpectraError(409, code, message, { readiness, ...(blockers ? { blockers } : {}) });

  const otlpIngestor = createSpectraOtlpIngestor(config, secretKey);

  const canRead = (request: FastifyRequest, workspaceId: string) => requireWorkspace(store, request, principalFor, workspaceId, "viewer");
  const canRun = (request: FastifyRequest, workspaceId: string) => requireWorkspace(store, request, principalFor, workspaceId, "runner");
  const canEdit = (request: FastifyRequest, workspaceId: string) => requireWorkspace(store, request, principalFor, workspaceId, "editor");
  const isOwner = (request: FastifyRequest, workspaceId: string) => requireWorkspace(store, request, principalFor, workspaceId, "owner");

  const workflowDeps: WorkflowDeps = {
    config,
    store,
    evidenceStore,
    secretKey,
    policy,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
    audit,
    canRead,
    canRun,
    canEdit,
    isOwner,
  };

  const assertValidTarget = async (workspaceId: string, kind: TargetKind, rawConfig: unknown) => {
    const parsed = validateTargetConfig(kind, rawConfig);
    if (kind === "http-json") validateTargetUrl((parsed as HttpTargetConfig).url, policy);
    if (kind === "nexus") {
      const binding = await resolveNexusTargetBinding(workflowDeps, workspaceId, parsed as NexusTargetConfig);
      return binding;
    }
    return parsed;
  };

  const secretResolver = async (workspaceId: string, name: string): Promise<string | null> => {
    const ciphertext = await store.getSecretCiphertext(workspaceId, name);
    if (!ciphertext) return null;
    if (!secretKey) throw new TargetExecutionError("secret_unavailable", "Workspace secrets are not configured");
    return decryptSecret(ciphertext, secretKey);
  };

  const workspaceWithBilling = async (
    workspace: SpectraWorkspace,
  ): Promise<SpectraWorkspaceResponse> => {
    const billingTenantId = await store.getBillingTenantId(workspace.id);
    return {
      ...workspace,
      billingTenantId,
      billingOrganizationId: billingTenantId === workspace.id ? null : billingTenantId,
    };
  };
  const workspacesWithBilling = (
    workspaces: SpectraWorkspace[],
  ): Promise<SpectraWorkspaceResponse[]> =>
    Promise.all(workspaces.map(workspaceWithBilling));

  // ------------------------------------------------------------------ session
  const ensurePersonalSeat = async (account: Awaited<ReturnType<PrincipalResolver>>) => {
    const workspace = await store.ensurePersonalWorkspace(account.id);
    const outcome = await ensureSpectraOwnerSeat(store, workspace.id, account, "owner");
    if (outcome.state !== "admitted" && outcome.state !== "noop")
      spectraSeatFailure(outcome);
    if (spectraMembershipBillingClient())
      await reconcileSpectraSeats(store).catch(() => undefined);
    return workspace;
  };
  app.get("/api/session", async (request) => {
    const account = await principalFor(request);
    await ensurePersonalSeat(account);
    const workspaces = await filterSpectraAdmittedWorkspaces(
      store,
      account.id,
      await store.listWorkspaces(account.id),
    );
    return { account, workspaces: await workspacesWithBilling(workspaces), authMode: "ory" };
  });

  // --------------------------------------------------------------- workspaces
  app.get("/api/workspaces", async (request) => {
    const account = await principalFor(request);
    await ensurePersonalSeat(account);
    const workspaces = await filterSpectraAdmittedWorkspaces(
      store,
      account.id,
      await store.listWorkspaces(account.id),
    );
    return { workspaces: await workspacesWithBilling(workspaces) };
  });

  app.post("/api/workspaces", async (request, reply) => {
    const account = await principalFor(request);
    const body = z.object({ name: z.string().trim().min(1).max(80) }).parse(request.body ?? {});
    const workspace = await store.createWorkspace(account.id, body.name);
    const outcome = await ensureSpectraOwnerSeat(store, workspace.id, account, "owner");
    if (outcome.state !== "admitted" && outcome.state !== "noop") {
      const tenantId = await store.getBillingTenantId(workspace.id);
      const ref = spectraMembershipRef(workspace.id, account.id);
      await store.deleteWorkspace(workspace.id).catch(() => undefined);
      if (outcome.state === "limit_exceeded")
        await cancelSpectraSeatAdmission(store, tenantId, ref, "admission_rejected").catch(() => undefined);
      else await compensateSpectraSeatAdmission(store, tenantId, ref, "admission_failed").catch(() => undefined);
      spectraSeatFailure(outcome);
    }
    await store.recordAudit({ workspaceId: workspace.id, accountId: account.id, action: "workspace.created", targetType: "workspace", targetId: workspace.id });
    return reply.code(201).send({ workspace: await workspaceWithBilling(workspace) });
  });

  app.get("/api/workspaces/:workspaceId", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await canRead(request, workspaceId);
    return { workspace: await workspaceWithBilling(ctx.workspace), usage: await store.getUsage(workspaceId) };
  });

  app.patch("/api/workspaces/:workspaceId", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await isOwner(request, workspaceId);
    const body = z
      .object({
        name: z.string().trim().min(1).max(80).optional(),
        limits: z
          .object({
            maxCasesPerRun: z.number().int().min(1).max(1000).optional(),
            maxConcurrentRuns: z.number().int().min(1).max(100).optional(),
            maxCostUsd: z.number().min(0).max(100_000).optional(),
            maxRunsPerDay: z.number().int().min(1).max(100_000).optional(),
          })
          .optional(),
      })
      .parse(request.body ?? {});
    const updated = await store.updateWorkspace(workspaceId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.limits ? { limits: body.limits as Partial<WorkspaceLimits> } : {}),
    });
    if (!updated) throw notFound("Workspace");
    await audit(ctx, "workspace.updated", "workspace", workspaceId, { name: body.name, limits: body.limits });
    return { workspace: { ...(await workspaceWithBilling(updated)), role: ctx.role } };
  });

  // ------------------------------------------------- members + invitations
  app.get("/api/workspaces/:workspaceId/members", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    return { members: await store.listMembers(workspaceId) };
  });

  app.post("/api/workspaces/:workspaceId/invitations", async (request, reply) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await isOwner(request, workspaceId);
    const body = z.object({ email: z.email(), role: ROLES }).parse(request.body ?? {});
    const token = randomToken(32);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const invitation = await store.createInvitation({
      workspaceId,
      email: body.email.toLowerCase(),
      role: body.role,
      tokenHash: hashToken(token),
      invitedBy: ctx.account.id,
      expiresAt,
    });
    if (spectraMembershipBillingClient()) {
      const tenantId = await store.getBillingTenantId(workspaceId);
      const ref = spectraInvitationRef(invitation.id);
      await enqueueSpectraInvitationAdmission(store, { workspaceId, invitationId: invitation.id, role: invitation.role });
      const outcome = await settleSpectraSeatAdmission(store, tenantId, ref);
      if (outcome.state !== "admitted" && outcome.state !== "noop") {
        await store.revokeInvitation(workspaceId, invitation.id).catch(() => false);
        if (outcome.state === "limit_exceeded")
          await cancelSpectraSeatAdmission(store, tenantId, ref, "admission_rejected").catch(() => undefined);
        else await compensateSpectraSeatAdmission(store, tenantId, ref, "admission_failed").catch(() => undefined);
        spectraSeatFailure(outcome);
      }
    }
    await audit(ctx, "invitation.created", "invitation", invitation.id, { email: body.email.toLowerCase(), role: body.role });
    return reply.code(201).send({ invitation, token });
  });

  app.get("/api/workspaces/:workspaceId/invitations", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canEdit(request, workspaceId);
    return { invitations: await store.listInvitations(workspaceId) };
  });

  app.delete("/api/workspaces/:workspaceId/invitations/:invitationId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const invitationId = idParam(params.invitationId, "Invitation");
    const ctx = await isOwner(request, workspaceId);
    const managed = spectraMembershipBillingClient() !== null;
    const ref = spectraInvitationRef(invitationId);
    if (managed) await enqueueSpectraInvitationRelease(store, workspaceId, invitationId, "invitation_revoked");
    const removed = await store.revokeInvitation(workspaceId, invitationId);
    if (managed)
      await processSpectraSeatOutbox(store, { membershipRef: ref }).catch(() => undefined);
    if (!removed) {
      throw notFound("Invitation");
    }
    await audit(ctx, "invitation.revoked", "invitation", invitationId);
    return { ok: true };
  });

  app.post("/api/invitations/accept", async (request) => {
    const account = await principalFor(request);
    const body = z.object({ token: z.string().min(10).max(256) }).parse(request.body ?? {});
    const invitation = await store.getInvitationByTokenHash(hashToken(body.token));
    if (!invitation || invitation.acceptedAt || Date.parse(invitation.expiresAt) <= Date.now()) {
      throw notFound("Invitation");
    }
    if (invitation.email.toLowerCase() !== account.email.toLowerCase()) {
      throw forbidden("This invitation was issued for a different email address");
    }
    const managed = spectraMembershipBillingClient() !== null;
    const tenantId = managed ? await store.getBillingTenantId(invitation.workspaceId) : invitation.workspaceId;
    const memberRef = spectraMembershipRef(invitation.workspaceId, account.id);
    let accepted: { accepted: boolean; priorRole: WorkspaceRole | null };
    if (managed) {
      accepted = await store.acceptInvitationWithSeat({
        invitationId: invitation.id,
        accountId: account.id,
        workspaceId: invitation.workspaceId,
        tenantId,
        membershipRef: memberRef,
        role: invitation.role,
        metadata: { invitationId: invitation.id },
      });
    } else {
      const priorRole = await store.getMembership(invitation.workspaceId, account.id);
      accepted = {
        accepted: await store.acceptInvitation(invitation.id, account.id),
        priorRole,
      };
    }
    if (!accepted.accepted) throw conflict("INVITATION_NOT_ACCEPTABLE", "Invitation has expired or was already accepted");
    if (managed && !accepted.priorRole) {
      const outcome = await settleSpectraSeatAdmission(store, tenantId, memberRef);
      if (outcome.state !== "admitted" && outcome.state !== "noop") {
        await rollbackSpectraAcceptedInvitation(store, {
          invitationId: invitation.id,
          accountId: account.id,
          workspaceId: invitation.workspaceId,
          tenantId,
          membershipRef: memberRef,
          reason:
            outcome.state === "limit_exceeded"
              ? "admission_rejected"
              : "admission_failed",
        }).catch(() => undefined);
        spectraSeatFailure(outcome);
      }
    }
    if (managed) {
      await enqueueSpectraInvitationRelease(store, invitation.workspaceId, invitation.id, "invitation_accepted");
      await processSpectraSeatOutbox(store, { membershipRef: spectraInvitationRef(invitation.id) }).catch(() => undefined);
    }
    await store.recordAudit({
      workspaceId: invitation.workspaceId,
      accountId: account.id,
      action: "invitation.accepted",
      targetType: "invitation",
      targetId: invitation.id,
    });
    return { workspaceId: invitation.workspaceId };
  });

  app.patch("/api/workspaces/:workspaceId/members/:accountId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const accountId = idParam(params.accountId, "Member");
    const ctx = await isOwner(request, workspaceId);
    const body = z.object({ role: ROLES }).parse(request.body ?? {});
    if (body.role !== "owner") {
      const target = await store.getMembership(workspaceId, accountId);
      if (target === "owner" && (await store.countOwners(workspaceId)) <= 1) {
        throw conflict("LAST_OWNER", "A workspace must keep at least one owner");
      }
    }
    const updated = await store.updateMemberRole(workspaceId, accountId, body.role);
    if (!updated) throw notFound("Member");
    await audit(ctx, "member.role_updated", "member", accountId, { role: body.role });
    return { ok: true };
  });

  app.delete("/api/workspaces/:workspaceId/members/:accountId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const accountId = idParam(params.accountId, "Member");
    const ctx = await isOwner(request, workspaceId);
    const membership = await store.getMembership(workspaceId, accountId);
    if (!membership) throw notFound("Member");
    if (membership === "owner" && (await store.countOwners(workspaceId)) <= 1) {
      throw conflict("LAST_OWNER", "A workspace must keep at least one owner");
    }
    const managed = spectraMembershipBillingClient() !== null;
    const memberRef = spectraMembershipRef(workspaceId, accountId);
    if (managed) await enqueueSpectraMemberRelease(store, workspaceId, accountId, "member_removed");
    const removedMember = await store.removeMember(workspaceId, accountId);
    if (managed)
      await processSpectraSeatOutbox(store, { membershipRef: memberRef }).catch(() => undefined);
    if (!removedMember) {
      throw notFound("Member");
    }
    const cancelled = await store.cancelRunsByCreator(workspaceId, accountId);
    await audit(ctx, "member.removed", "member", accountId, { cancelledRuns: cancelled });
    return { ok: true, cancelledRuns: cancelled };
  });

  // ------------------------------------------------------------------ secrets
  app.get("/api/workspaces/:workspaceId/secrets", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canEdit(request, workspaceId);
    return { secrets: await store.listSecrets(workspaceId) };
  });

  app.put("/api/workspaces/:workspaceId/secrets", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await canEdit(request, workspaceId);
    if (!secretKey) throw new SpectraError(503, "SECRETS_NOT_CONFIGURED", "Workspace secrets are not configured on this deployment");
    const body = z
      .object({
        name: z.string().trim().regex(/^[a-zA-Z0-9_.-]{1,80}$/, "Secret name may contain letters, digits, dot, dash and underscore"),
        value: z.string().min(1).max(4096),
      })
      .parse(request.body ?? {});
    const record = await store.setSecret(workspaceId, body.name, encryptSecret(body.value, secretKey), ctx.account.id);
    await audit(ctx, "secret.set", "secret", body.name);
    return { secret: record };
  });

  app.delete("/api/workspaces/:workspaceId/secrets/:name", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const ctx = await canEdit(request, workspaceId);
    const name = String(params.name ?? "");
    const removed = await store.deleteSecret(workspaceId, name);
    if (!removed) throw notFound("Secret");
    await audit(ctx, "secret.deleted", "secret", name);
    return { ok: true };
  });

  // ------------------------------------------------------------------- suites
  app.get("/api/workspaces/:workspaceId/suites", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    return { suites: await store.listSuites(workspaceId) };
  });

  app.post("/api/workspaces/:workspaceId/suites", async (request, reply) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await canEdit(request, workspaceId);
    const body = suiteInput.parse(request.body ?? {});
    const prepared = prepareSuiteWrite(body);
    const cases = prepared.cases ?? [];
    const requirements = prepared.requirements ?? [];
    const tasks = prepared.tasks ?? [];
    const suite = await store.createSuite({
      workspaceId,
      name: body.name,
      description: body.description ?? "",
      cases,
      requirements,
      tasks,
      createdBy: ctx.account.id,
    });
    await recordSuiteRevision(workspaceId, suite, "created", ctx.account.id);
    await audit(ctx, "suite.created", "suite", suite.id, {
      name: suite.name,
      cases: suite.cases.length,
      requirements: suite.requirements.length,
      tasks: suite.tasks.length,
    });
    return reply.code(201).send({ suite });
  });

  app.post("/api/workspaces/:workspaceId/suites/preview", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    const body = z
      .object({
        name: z.string().max(120).optional(),
        description: z.string().max(2000).optional(),
        cases: z.array(z.unknown()).max(500).optional(),
        requirements: z.array(z.unknown()).max(200).optional(),
        tasks: z.array(z.unknown()).max(500).optional(),
      })
      .parse(request.body ?? {});
    if (body.tasks !== undefined || body.requirements !== undefined) {
      const prepared = prepareSuiteWrite({
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
        ...(body.cases !== undefined ? { cases: body.cases } : {}),
        ...(body.requirements !== undefined ? { requirements: body.requirements } : {}),
        ...(body.tasks !== undefined ? { tasks: body.tasks } : {}),
      });
      const spec = nativeSuiteSpecFor({
        id: "suite-preview",
        name: body.name?.trim() || "Suite preview",
        ...(body.description ? { description: body.description } : {}),
        requirements: prepared.requirements ?? [],
        tasks: prepared.tasks ?? [],
        cases: prepared.cases ?? [],
      });
      const compiled = compilePlan(
        { suite: spec, suiteHash: sha256Json(spec as never) },
        { ...NATIVE_AGENT_SERVER_CAPABILITIES },
        { planId: "suite-preview", now: "1970-01-01T00:00:00.000Z", targetId: "preview-target" },
      );
      const manifest = (compiled.plan?.manifest ?? []) as unknown as Array<Record<string, unknown>>;
      return {
        ok: compiled.ok,
        suiteHash: sha256Json(spec as never),
        ...(compiled.plan ? { digest: compiled.plan.digest } : {}),
        trialIds: manifest.map((entry) => String(entry.trialId ?? `${String(entry.taskId)}:${String(entry.trial)}`)),
        manifest,
        blockers: (compiled.blockers ?? []) as Array<{ code?: string; message?: string }>,
        warnings: (compiled.warnings ?? []) as Array<{ code?: string; message?: string }>,
        issues: [],
      };
    }
    const preview = previewHostedSuite({
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      cases: body.cases ?? [],
    });
    return preview;
  });

  app.get("/api/workspaces/:workspaceId/suites/:suiteId/revisions", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    await canRead(request, workspaceId);
    const suite = await store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    const records: Array<Record<string, unknown>> = (await store.listWorkflow(workspaceId, "suite_revisions"))
      .map((record) => ({ ...record.data, id: record.id }) as Record<string, unknown>)
      .filter((entry) => entry.suiteId === suiteId);
    const revisions: Array<Record<string, unknown>> = records
      .filter((entry) => typeof entry.version === "number")
      .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")) || Number(b.version) - Number(a.version));
    if (revisions.length === 0) {
      revisions.push({
        id: "current",
        suiteId,
        version: suite.version,
        name: suite.name,
        description: suite.description,
        cases: suite.cases,
        requirements: suite.requirements ?? [],
        tasks: suite.tasks ?? casesToCanonicalTasks(suite.cases),
        hash: suiteRevisionHash(suite),
        action: "current",
        createdAt: suite.updatedAt,
      });
    }
    return { suiteId, currentVersion: suite.version, revisions };
  });

  app.post("/api/workspaces/:workspaceId/suites/:suiteId/revert", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    const ctx = await canEdit(request, workspaceId);
    const body = z.object({ revisionId: z.string().min(1).max(120) }).parse(request.body ?? {});
    const suite = await store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    const records: Array<Record<string, unknown>> = (await store.listWorkflow(workspaceId, "suite_revisions"))
      .map((record) => ({ ...record.data, id: record.id }) as Record<string, unknown>)
      .filter((entry) => entry.suiteId === suiteId);
    const target = records.find((entry) => entry.id === body.revisionId);
    if (!target) throw notFound("Suite revision");
    const restored = prepareSuiteWrite(
      {
        ...(typeof target.name === "string" ? { name: target.name } : {}),
        ...(typeof target.description === "string" ? { description: target.description } : {}),
        ...(Array.isArray(target.cases) ? { cases: target.cases } : {}),
        ...(Array.isArray(target.requirements) ? { requirements: target.requirements } : {}),
        ...(Array.isArray(target.tasks) ? { tasks: target.tasks } : {}),
      },
      suite,
    );
    const cases = restored.cases ?? [];
    await ensureSuiteRevision(workspaceId, suite, ctx.account.id);
    const updated = await store.updateSuite(workspaceId, suiteId, {
      name: typeof target.name === "string" ? target.name : suite.name,
      description: typeof target.description === "string" ? target.description : suite.description,
      cases,
      requirements: restored.requirements ?? suite.requirements ?? [],
      tasks: restored.tasks ?? casesToCanonicalTasks(cases),
    });
    if (!updated) throw notFound("Suite");
    await recordSuiteRevision(workspaceId, updated, "reverted", ctx.account.id, {
      restoredFromVersion: target.version,
      restoredFromRevisionId: target.id,
    });
    await audit(ctx, "suite.reverted", "suite", suiteId, { version: updated.version, restoredFromVersion: target.version });
    return { suite: updated };
  });

  app.post("/api/workspaces/:workspaceId/suites/readiness", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    const body = z
      .object({
        targetId: z.uuid(),
        suite: z.object({
          id: z.string().max(120).optional(),
          name: z.string().max(200).optional(),
          description: z.string().max(5000).optional(),
          requirements: z.array(z.unknown()).max(200).optional(),
          tasks: z.array(z.unknown()).max(500).optional(),
          cases: z.array(z.unknown()).max(500).optional(),
        }),
        taskIds: z.array(z.string().min(1).max(120)).max(500).optional(),
      })
      .parse(request.body ?? {});
    const target = await store.getTarget(workspaceId, body.targetId);
    if (!target) throw notFound("Target");
    const suiteInput = {
      id: body.suite.id?.trim() || "suite-draft",
      name: body.suite.name?.trim() || "Suite draft",
      ...(body.suite.description !== undefined ? { description: body.suite.description } : {}),
      requirements: (body.suite.requirements ?? []) as SuiteRequirement[],
      ...(body.suite.tasks !== undefined ? { tasks: body.suite.tasks as CanonicalTask[] } : {}),
      ...(body.suite.cases !== undefined ? { cases: body.suite.cases as SuiteCase[] } : {}),
    };
    const { readiness } = await evaluateTargetReadiness({
      store,
      secretKey,
      workspaceId,
      suite: suiteInput,
      target,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      managedGrader: Boolean(config.managedGrader),
      ...(body.taskIds ? { selection: { taskIds: body.taskIds } } : {}),
    });
    return { readiness };
  });

  app.post("/api/workspaces/:workspaceId/suites/:suiteId/readiness", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    await canRead(request, workspaceId);
    const body = z
      .object({
        targetId: z.uuid(),
        taskIds: z.array(z.string().min(1).max(120)).max(500).optional(),
      })
      .parse(request.body ?? {});
    const suite = await store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    const target = await store.getTarget(workspaceId, body.targetId);
    if (!target) throw notFound("Target");
    const { readiness } = await evaluateTargetReadiness({
      store,
      secretKey,
      workspaceId,
      suite,
      suiteVersion: suite.version,
      target,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      managedGrader: Boolean(config.managedGrader),
      ...(body.taskIds ? { selection: { taskIds: body.taskIds } } : {}),
    });
    return { readiness };
  });

  app.get("/api/workspaces/:workspaceId/suites/:suiteId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    await canRead(request, workspaceId);
    const suite = await store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    return { suite, baselines: await store.listBaselines(workspaceId, suiteId) };
  });

  app.put("/api/workspaces/:workspaceId/suites/:suiteId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    const ctx = await canEdit(request, workspaceId);
    const body = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        description: z.string().max(2000).optional(),
        cases: z.array(z.unknown()).max(500).optional(),
        requirements: z.array(z.unknown()).max(200).optional(),
        tasks: z.array(z.unknown()).max(500).optional(),
        expectedVersion: z.number().int().positive().optional(),
      })
      .parse(request.body ?? {});
    const existing = await store.getSuite(workspaceId, suiteId);
    if (!existing) throw notFound("Suite");
    if (body.expectedVersion !== undefined && existing.version !== body.expectedVersion) {
      throw conflict("SUITE_STALE", "Suite changed since it was loaded. Reload the latest revision and try again.");
    }
    const prepared = prepareSuiteWrite(body, existing);
    await ensureSuiteRevision(workspaceId, existing, ctx.account.id);
    const updated = await store.updateSuite(workspaceId, suiteId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      ...(body.description !== undefined ? { description: body.description } : {}),
      ...(prepared.cases !== undefined ? { cases: prepared.cases } : {}),
      ...(prepared.requirements !== undefined ? { requirements: prepared.requirements } : {}),
      ...(prepared.tasks !== undefined ? { tasks: prepared.tasks } : {}),
    });
    if (!updated) throw notFound("Suite");
    await recordSuiteRevision(workspaceId, updated, "updated", ctx.account.id);
    await audit(ctx, "suite.updated", "suite", suiteId, { version: updated.version });
    return { suite: updated };
  });

  app.delete("/api/workspaces/:workspaceId/suites/:suiteId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    const ctx = await canEdit(request, workspaceId);
    const removed = await store.deleteSuite(workspaceId, suiteId);
    if (!removed) throw notFound("Suite");
    await audit(ctx, "suite.deleted", "suite", suiteId);
    return { ok: true };
  });

  // ------------------------------------------------------------------ targets
  app.get("/api/workspaces/:workspaceId/targets", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    return { targets: await store.listTargets(workspaceId), policy: { allowHttpTargets: config.allowHttpTargets, allowPrivateTargets: config.allowPrivateTargets } };
  });

  app.post("/api/workspaces/:workspaceId/targets", async (request, reply) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await canEdit(request, workspaceId);
    const body = targetInput.parse(request.body ?? {});
    const configParsed = await assertValidTarget(workspaceId, body.kind, body.config);
    if (body.kind === "http-json" && (configParsed as HttpTargetConfig).secretRef) {
      const secret = await store.getSecretCiphertext(workspaceId, (configParsed as HttpTargetConfig).secretRef!);
      if (!secret) throw badRequest("Secret reference does not exist in this workspace", "SECRET_NOT_FOUND");
    }
    const target = await store.createTarget({
      workspaceId,
      name: body.name,
      kind: body.kind,
      config: configParsed,
      createdBy: ctx.account.id,
    });
    await audit(ctx, "target.created", "target", target.id, { kind: target.kind, name: target.name });
    return reply.code(201).send({ target });
  });

  app.get("/api/workspaces/:workspaceId/targets/:targetId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const targetId = idParam(params.targetId, "Target");
    await canRead(request, workspaceId);
    const target = await store.getTarget(workspaceId, targetId);
    if (!target) throw notFound("Target");
    return { target };
  });

  app.get("/api/workspaces/:workspaceId/targets/:targetId/resources", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const targetId = idParam(params.targetId, "Target");
    await canRead(request, workspaceId);
    const target = await store.getTarget(workspaceId, targetId);
    if (!target) throw notFound("Target");
    const inspection = await inspectTarget({
      store,
      secretKey,
      workspaceId,
      target,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    });
    const capabilityIds: Record<string, string> = {
      transcript: "transcript",
      toolCalls: "tool_calls",
      approvals: "approval_events",
      multiTurn: "multi_turn",
      mcpEndpoint: "mcp_endpoint",
      cost: "cost",
      outcomeState: "outcome_state",
      judge: "judge",
    };
    const evidenceCapabilities = Object.entries(inspection.capabilities)
      .filter(([, enabled]) => enabled === true)
      .map(([capability]) => {
        const id = capabilityIds[capability] ?? capability;
        return { id, name: id };
      });
    return {
      targetId: target.id,
      kind: target.kind,
      deployment: inspection.deployment,
      resolution: inspection.resolution,
      resources: {
        tools: inspection.tools,
        knowledge: inspection.knowledge,
        knowledgeBindingsVerified: inspection.knowledgeBindingsVerified,
        approvalPolicies: inspection.approvalPolicies,
        approvalPoliciesVerified: inspection.approvalPoliciesVerified,
        builtinTools: inspection.builtinTools,
        evidenceCapabilities,
        limitations: inspection.limitations,
      },
      observedAt: inspection.observedAt,
      warnings: inspection.warnings,
      unverified: inspection.unverified,
      limitations: inspection.limitations,
    };
  });

  app.put("/api/workspaces/:workspaceId/targets/:targetId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const targetId = idParam(params.targetId, "Target");
    const ctx = await canEdit(request, workspaceId);
    const existing = await store.getTarget(workspaceId, targetId);
    if (!existing) throw notFound("Target");
    const body = z
      .object({
        name: z.string().trim().min(1).max(120).optional(),
        kind: z.enum(["fixture", "http-json", "nexus", "codex", "opencode"]).optional(),
        config: z.unknown().optional(),
      })
      .parse(request.body ?? {});
    const kind = body.kind ?? existing.kind;
    const configParsed = body.config !== undefined || body.kind !== undefined ? await assertValidTarget(workspaceId, kind, body.config !== undefined ? body.config : existing.config) : existing.config;
    if (kind === "http-json" && body.config !== undefined) {
      const parsed = configParsed as HttpTargetConfig;
      if (parsed.secretRef) {
        const secret = await store.getSecretCiphertext(workspaceId, parsed.secretRef);
        if (!secret) throw badRequest("Secret reference does not exist in this workspace", "SECRET_NOT_FOUND");
      }
    }
    const updated = await store.updateTarget(workspaceId, targetId, {
      ...(body.name !== undefined ? { name: body.name } : {}),
      kind,
      config: configParsed,
    });
    if (!updated) throw notFound("Target");
    await audit(ctx, "target.updated", "target", targetId, { kind });
    return { target: updated };
  });

  app.delete("/api/workspaces/:workspaceId/targets/:targetId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const targetId = idParam(params.targetId, "Target");
    const ctx = await canEdit(request, workspaceId);
    const removed = await store.deleteTarget(workspaceId, targetId);
    if (!removed) throw notFound("Target");
    await audit(ctx, "target.deleted", "target", targetId);
    return { ok: true };
  });

  app.post("/api/workspaces/:workspaceId/targets/:targetId/test", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const targetId = idParam(params.targetId, "Target");
    await canEdit(request, workspaceId);
    const target = await store.getTarget(workspaceId, targetId);
    if (!target) throw notFound("Target");
    const body = z.object({ input: z.string().max(10_000).optional() }).parse(request.body ?? {});
    if (target.kind === "nexus") {
      const binding = await resolveNexusTargetBinding(workflowDeps, workspaceId, target.config as NexusTargetConfig);
      return {
        ok: true,
        actual: `Nexus agent ${binding.agentName ?? binding.agentId} revision ${binding.agentVersion ?? binding.versionId} is deployed and reachable`,
        latencyMs: 0,
      };
    }
    try {
      const secret = await secretResolver(workspaceId, (target.config as HttpTargetConfig).secretRef ?? "");
      const result = await executeTarget(
        { id: target.id, name: target.name, kind: target.kind, config: target.config },
        body.input ?? "ping",
        {
          policy,
          ...(secret ? { secret } : {}),
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          ...(options.lookupImpl ? { lookupImpl: options.lookupImpl } : {}),
        },
      );
      return { ok: true, actual: result.actual, latencyMs: result.latencyMs };
    } catch (error) {
      if (error instanceof TargetExecutionError) {
        return { ok: false, error: error.code, message: error.message };
      }
      throw error;
    }
  });

  // --------------------------------------------------------------------- runs
  app.post("/api/workspaces/:workspaceId/runs", async (request, reply) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await canRun(request, workspaceId);
    const body = z
      .object({
        suiteId: z.uuid().optional(),
        suite: z
          .object({
            name: z.string().trim().min(1).max(120),
            description: z.string().max(2000).optional(),
            cases: z.array(z.unknown()).max(500).optional(),
            requirements: z.array(z.unknown()).max(200).optional(),
            tasks: z.array(z.unknown()).max(500).optional(),
          })
          .optional(),
        targetId: z.uuid(),
        idempotencyKey: z.string().trim().min(1).max(120).optional(),
        concurrency: z.number().int().min(1).max(50).optional(),
        runnerId: z.string().trim().min(1).max(64).optional(),
        environmentId: z.string().trim().min(1).max(120).optional(),
        environmentRevision: z.number().int().positive().optional(),
        profileId: z.string().trim().min(1).max(120).optional(),
        profileRevision: z.number().int().positive().optional(),
        providerConnectionId: z.string().trim().min(1).max(120).optional(),
        allowPartial: z.boolean().optional(),
        installation: z
          .object({
            id: z.string().trim().min(1).max(200),
            profileRevision: z.number().int().positive().optional(),
          })
          .optional(),
      })
      .parse(request.body ?? {});
    const headerKey = headerValue(request.headers["idempotency-key"]);
    const idempotencyKey = (headerKey ?? body.idempotencyKey ?? null)?.trim().slice(0, 120) || null;
    let privateRunnerId: string | null = null;
    if (body.runnerId) {
      const runner = await store.getWorkflow(workspaceId, "runners", body.runnerId);
      if (!runner) throw notFound("Runner");
      const data = runner.data as Record<string, unknown>;
      if (data.revokedAt || data.status === "revoked") throw conflict("RUNNER_REVOKED", "Runner has been revoked");
      privateRunnerId = body.runnerId;
    }
    let environmentLifecycle = "";
    let environmentConnectionRef = "";
    let environmentAdapterId = "";
    if (body.environmentId) {
      const environmentRecord = await store.getWorkflow(workspaceId, "environments", body.environmentId);
      if (!environmentRecord) throw notFound("Evaluation environment");
      const environmentData = environmentRecord.data as Record<string, unknown>;
      const lifecycle = environmentData.status;
      if (lifecycle === "archived") throw conflict("ENVIRONMENT_ARCHIVED", "Archived environments cannot be launched");
      if (lifecycle === "draft") throw conflict("ENVIRONMENT_NOT_PUBLISHED", "Publish the environment before launch");
      const definition = environmentData.definition as Record<string, unknown> | undefined;
      environmentLifecycle = typeof definition?.lifecycle === "string" ? definition.lifecycle : "";
      environmentConnectionRef = typeof definition?.connectionRef === "string" ? definition.connectionRef : "";
      environmentAdapterId = typeof (definition?.adapter as Record<string, unknown> | undefined)?.id === "string"
        ? String((definition?.adapter as Record<string, unknown>).id)
        : "";
    }
    let profileId = body.profileId;
    let profileRevision = body.profileRevision;
    let installationSnapshot: InstallationRunSnapshot | undefined;
    if (body.installation) {
      const target = await store.getTarget(workspaceId, body.targetId);
      if (!target) throw notFound("Target");
      const resolvedInstallation = await resolveInstallationRunLink(workflowDeps, workspaceId, body.installation, {
        ...(body.profileId ? { profileId: body.profileId } : {}),
        profileRevision: body.profileRevision ?? body.installation.profileRevision,
        target,
        environment: body.environmentId
          ? {
              id: body.environmentId,
              lifecycle: environmentLifecycle,
              connectionRef: environmentConnectionRef,
            }
          : null,
        privateRunnerId,
      });
      const snapshot = resolvedInstallation.snapshot;
      if (!snapshot || resolvedInstallation.blockers.length > 0) {
        throw badRequest(
          resolvedInstallation.blockers.join("; ") || "Installation run linkage is invalid",
          "INSTALLATION_RUN_BLOCKED",
        );
      }
      installationSnapshot = snapshot;
      profileId = snapshot.profileId;
      profileRevision = snapshot.profileRevision;
    }
    if (body.environmentId) {
      const isCliAdapter = environmentAdapterId === "codex" || environmentAdapterId === "opencode";
      if (environmentLifecycle !== "connected" && !isCliAdapter && !profileId) {
        throw badRequest("Ephemeral and persistent environments require a pinned profileId", "ENVIRONMENT_PROFILE_REQUIRED");
      }
    }
    let admissionPayload: {
      requestedTaskIds?: string[];
      executedTaskIds?: string[];
      skippedTasks?: RunRecord["skippedTasks"];
      coverage?: RunCoverage;
      admission?: RunRecord["admission"];
      pinnedResources?: RunRecord["pinnedResources"];
    } = {};
    const targetForAdmission = await store.getTarget(workspaceId, body.targetId);
    if (!targetForAdmission) throw notFound("Target");
    const existingIdempotentRun = idempotencyKey
      ? await store.getRunByIdempotencyKey(workspaceId, idempotencyKey)
      : null;
    if (existingIdempotentRun) {
      return reply.code(200).send({ run: existingIdempotentRun, created: false });
    }
    let ephemeralSuiteId: string | null = null;
    let suiteForAdmission: SuiteRecord | null = null;
    if (body.suite) {
      if (body.suiteId) throw badRequest("Provide either suiteId or suite, not both", "SUITE_AMBIGUOUS");
      const prepared = prepareSuiteWrite(body.suite);
      suiteForAdmission = await store.createSuite({
        workspaceId,
        name: body.suite.name,
        description: body.suite.description ?? "",
        cases: prepared.cases ?? [],
        requirements: prepared.requirements ?? [],
        tasks: prepared.tasks ?? [],
        ephemeral: true,
        createdBy: ctx.account.id,
      });
      ephemeralSuiteId = suiteForAdmission.id;
    } else {
      if (!body.suiteId) throw badRequest("suiteId or suite is required", "SUITE_REQUIRED");
      suiteForAdmission = await store.getSuite(workspaceId, body.suiteId);
      if (!suiteForAdmission) throw notFound("Suite");
    }
    const discardEphemeralSuite = async () => {
      if (!ephemeralSuiteId) return;
      await store.deleteSuite(workspaceId, ephemeralSuiteId).catch(() => undefined);
    };
    try {
      if (targetForAdmission.kind === "nexus" || suiteRequiresNativeAdmission(suiteForAdmission)) {
        const { readiness, inspection } = await evaluateTargetReadiness({
          store,
          secretKey,
          workspaceId,
          suite: suiteForAdmission,
          suiteVersion: suiteForAdmission.version,
          target: targetForAdmission,
          ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
          managedGrader: Boolean(config.managedGrader),
        });
        const admission = admitReadiness({
          suite: suiteForAdmission,
          readiness,
          allowPartial: body.allowPartial === true,
        });
        if (!admission.admitted) {
          const code = admission.errorCode ?? "READINESS_BLOCKED";
          const message =
            code === "NO_ELIGIBLE_TASKS"
              ? "No eligible tasks are ready for this target"
              : code === "EMPTY_SELECTION"
                ? "Suite has no tasks to run"
                : code === "INVALID_SELECTION"
                  ? "Task selection is invalid"
                  : "Suite is not ready for this target";
          throw readinessConflict(code, message, readiness, admission.blockers);
        }
        admissionPayload = {
          requestedTaskIds: admission.originalTaskIds,
          executedTaskIds: admission.executedTaskIds,
          skippedTasks: admission.skippedTasks,
          coverage: {
            selected: admission.originalTaskIds.length,
            executed: admission.executedTaskIds.length,
            skipped: admission.skippedTasks.length,
            complete:
              admission.skippedTasks.length === 0 &&
              admission.executedTaskIds.length === admission.originalTaskIds.length,
            skippedTaskIds: admission.skippedTasks.map((task) => task.taskId),
          },
          admission,
          pinnedResources: pinnedResourcesForInspection(inspection),
        };
      }
    } catch (error) {
      await discardEphemeralSuite();
      throw error;
    }
    let result: Awaited<ReturnType<SpectraStore["createRun"]>>;
    try {
      result = await store.createRun({
        workspaceId,
        suiteId: suiteForAdmission.id,
        targetId: body.targetId,
        idempotencyKey,
        ...(body.concurrency !== undefined ? { concurrency: body.concurrency } : {}),
        createdBy: ctx.account.id,
        createdByEmail: ctx.account.email,
        createdByName: ctx.account.displayName,
        privateRunnerId,
        ...admissionPayload,
      });
    } catch (error) {
      await discardEphemeralSuite();
      throw error;
    }
    if (installationSnapshot) {
      const blockers = installationSnapshotMatchesTarget(installationSnapshot, {
        id: result.run.targetSnapshot.id,
        name: result.run.targetSnapshot.name,
        kind: result.run.targetSnapshot.kind,
        config: result.run.targetSnapshot.config,
      });
      if (blockers.length > 0) {
        await store.cancelRun(workspaceId, result.run.id).catch(() => undefined);
        throw badRequest(blockers.join("; "), "INSTALLATION_TARGET_MISMATCH");
      }
    }
    if (body.environmentId || installationSnapshot) {
      await store.putWorkflow(workspaceId, "run_environments", result.run.id, {
        runId: result.run.id,
        workspaceId,
        ...(body.environmentId ? {
          environmentId: body.environmentId,
          ...(body.environmentRevision !== undefined ? { environmentRevision: body.environmentRevision } : {}),
          ...(environmentLifecycle ? { environmentLifecycle } : {}),
        } : {}),
        ...(profileId ? { profileId } : {}),
        ...(profileRevision !== undefined ? { profileRevision } : {}),
        ...(installationSnapshot ? {
          installationId: installationSnapshot.id,
          installation: installationSnapshot,
          connectionId: installationSnapshot.connectionId,
          ...(installationSnapshot.destinationId ? { destinationId: installationSnapshot.destinationId } : {}),
          ...(installationSnapshot.tenantId ? { tenantId: installationSnapshot.tenantId } : {}),
          agentId: installationSnapshot.agentId,
          ...(installationSnapshot.versionId ? { versionId: installationSnapshot.versionId } : {}),
          ...(installationSnapshot.version !== undefined ? { version: installationSnapshot.version } : {}),
          ...(installationSnapshot.deploymentId ? { deploymentId: installationSnapshot.deploymentId } : {}),
        } : {}),
        ...(body.providerConnectionId ? { providerConnectionId: body.providerConnectionId } : {}),
        executionId: result.run.id,
        suiteId: result.run.suiteId,
        createdAt: new Date().toISOString(),
      });
    }
    if (result.created) {
      await audit(ctx, "run.submitted", "run", result.run.id, {
        suiteId: result.run.suiteId,
        targetId: result.run.targetId,
        totalCases: result.run.totalCases,
        concurrency: result.run.concurrency,
        ...(body.environmentId ? { environmentId: body.environmentId } : {}),
        ...(installationSnapshot ? { installationId: installationSnapshot.id } : {}),
        ...(privateRunnerId ? { executionMode: "private", runnerId: privateRunnerId } : {}),
      });
    }
    return reply.code(result.created ? 201 : 200).send({ run: result.run, created: result.created });
  });

  app.get("/api/workspaces/:workspaceId/runs", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    const query = request.query as Record<string, unknown>;
    const limit = parseLimit(query.limit, 50, 200);
    return { runs: await store.listRuns(workspaceId, limit), limit };
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const trials = await store.getTrials(runId);
    const activeBaseline = await store.getActiveBaseline(workspaceId, run.suiteId);
    const runEnvironment = await store.getWorkflow(workspaceId, "run_environments", runId);
    const trialEnvironmentRecords = await store.listWorkflow(workspaceId, "trial_environments");
    const trialEnvironments = Object.fromEntries(
      trialEnvironmentRecords
        .filter((record) => (record.data as Record<string, unknown>).runId === runId)
        .map((record) => [String((record.data as Record<string, unknown>).trialId ?? record.id), record.data]),
    );
    const runtimeRecords = await store.listWorkflow(workspaceId, "trial_runtime_targets");
    const trialRuntimes = Object.fromEntries(
      runtimeRecords
        .filter((record) => (record.data as Record<string, unknown>).runId === runId)
        .map((record) => [String((record.data as Record<string, unknown>).trialId ?? record.id), record.data]),
    );
    const otlpRecords = await store.listWorkflow(workspaceId, "trial_otlp");
    const otlpByTrial = new Map<string, Record<string, unknown>>();
    for (const record of otlpRecords) {
      const data = record.data as Record<string, unknown>;
      const scope = data.scope && typeof data.scope === "object" ? (data.scope as Record<string, unknown>) : {};
      if (String(data.runId ?? scope.runId ?? "") !== runId || typeof data.evidence !== "object" || !data.evidence) continue;
      const key = String(data.trialKey ?? scope.trialKey ?? data.taskId ?? scope.taskId ?? "");
      if (key) otlpByTrial.set(key, data);
    }
    const mergedTrials = trials.map((trial) => {
      const otlp = otlpByTrial.get(trial.id) ?? otlpByTrial.get(trial.caseId);
      if (!otlp || !otlp.evidence) return trial;
      const canonical = trial.canonical && typeof trial.canonical === "object"
        ? structuredClone(trial.canonical) as unknown as Record<string, unknown>
        : null;
      const canonicalTrial = canonical && canonical.trial && typeof canonical.trial === "object"
        ? canonical.trial as Record<string, unknown>
        : null;
      const execution = canonicalTrial && canonicalTrial.execution && typeof canonicalTrial.execution === "object"
        ? canonicalTrial.execution as Record<string, unknown>
        : null;
      if (execution) {
        execution.atifV2 = otlp.evidence;
        execution.otlpEvidence = {
          source: "otlp",
          spanCount: otlp.spanCount,
          acceptedSpans: otlp.acceptedSpans,
          traceIds: otlp.traceIds,
          mappingVersion: otlp.mappingVersion,
        };
      }
      return {
        ...trial,
        ...(canonical ? { canonical } : {}),
        otlpEvidence: otlp.evidence,
      };
    }).map((trial) => {
      const sanitized = sanitizeTrialEvidence(trial);
      const toolEvidence = toolCallEvidenceForTrial(sanitized);
      return {
        ...sanitized,
        toolEvidence,
        toolCallsAvailable: toolEvidence.available,
        toolCallsCount: toolEvidence.count,
      };
    });
    return {
      run,
      trials: mergedTrials,
      activeBaseline,
      ...(runEnvironment ? { environment: { ...runEnvironment.data, id: runEnvironment.id } } : {}),
      ...(Object.keys(trialEnvironments).length > 0 ? { trialEnvironments } : {}),
      ...(Object.keys(trialRuntimes).length > 0 ? { trialRuntimes } : {}),
    };
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/trials/:trialId/trajectory", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    const trialId = idParam(params.trialId, "Trial");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const trials = await store.getTrials(runId);
    const trial = trials.find((entry) => entry.id === trialId);
    if (!trial) throw notFound("Trial");
    const canonical = trial.canonical && typeof trial.canonical === "object" ? trial.canonical : null;
    const canonicalTrial = canonical && typeof canonical.trial === "object" && canonical.trial ? (canonical.trial as Record<string, unknown>) : null;
    let execution = canonicalTrial && typeof canonicalTrial.execution === "object" && canonicalTrial.execution ? (canonicalTrial.execution as Record<string, unknown>) : null;
    if (!execution) {
      return sendTrajectoryUnavailable(reply, trial);
    }
    const otlpRecords = await store.listWorkflow(workspaceId, "trial_otlp");
    for (const record of otlpRecords) {
      const data = record.data as Record<string, unknown>;
      if (String(data.runId ?? "") !== runId || typeof data.evidence !== "object" || !data.evidence) continue;
      const key = String(data.trialKey ?? data.taskId ?? "");
      if (key !== trial.id && key !== trial.caseId && String(data.taskId ?? "") !== trial.caseId) continue;
      execution = {
        ...execution,
        atifV2: data.evidence,
        otlpEvidence: {
          source: "otlp",
          spanCount: data.spanCount,
          acceptedSpans: data.acceptedSpans,
          traceIds: data.traceIds,
          mappingVersion: data.mappingVersion,
        },
      };
      break;
    }
    const sanitizedExecution = sanitizeExecutionEvidence(execution) ?? execution;
    execution = sanitizedExecution;
    const toolEvidence = toolCallEvidenceForExecution(sanitizedExecution);
    const query = request.query as Record<string, unknown>;
    const format = typeof query.format === "string" ? query.format : "";
    if (format === "atif-v2" || format === "atif-v2-events") {
      const wanted = format === "atif-v2" ? "trajectories" : "events";
      const atif = execution.atifV2 && typeof execution.atifV2 === "object" && !Array.isArray(execution.atifV2) ? (execution.atifV2 as Record<string, unknown>) : null;
      const runs = atif && Array.isArray(atif.runs) ? (atif.runs as Array<Record<string, unknown>>) : [];
      const ndjson = runs
        .flatMap((entry) => (Array.isArray(entry.documents) ? (entry.documents as Array<Record<string, unknown>>) : []))
        .find((document) => document.format === wanted && typeof document.ndjson === "string")?.ndjson;
      if (typeof ndjson !== "string") {
        throw notFound("ATIF v2 document");
      }
      return reply
        .header("content-type", "application/x-ndjson; charset=utf-8")
        .header("x-atif-schema-version", "ATIF-v2.0")
        .header("cache-control", "no-store")
        .send(ndjson);
    }
    const view = trajectoryViewForTrial({
      execution: execution as never,
      targetId: run.targetId,
      runId: run.id,
      taskId: trial.caseId,
      trial: Number(trial.attempt || 1),
    });

    const atif = execution.atifV2 && typeof execution.atifV2 === "object" && !Array.isArray(execution.atifV2) ? (execution.atifV2 as Record<string, unknown>) : null;
    const documents = atif && Array.isArray(atif.runs)
      ? (atif.runs as Array<Record<string, unknown>>).flatMap((entry) =>
          (Array.isArray(entry.documents) ? (entry.documents as Array<Record<string, unknown>>) : []).map((document) => ({
            format: document.format,
            schemaVersion: document.schemaVersion,
            recordCount: document.recordCount,
          })),
        )
      : [];
    return reply.header("cache-control", "no-store").send({
      available: true,
      trialId: trial.id,
      runId: run.id,
      caseId: trial.caseId,
      sourceFormat: view.sourceFormat,
      sourceKind: view.sourceKind,
      ...(view.converterVersion ? { converterVersion: view.converterVersion } : {}),
      warnings: view.warnings,
      losses: view.losses,
      trajectoryId: view.trajectoryId ?? null,
      childTrajectoryIds: view.childTrajectoryIds,
      totalWork: view.totalWork ?? null,
      trajectory: view.trajectory,
      metrics: execution.metrics ?? null,
      externalExecution: execution.externalExecution ?? null,
      toolEvidence,
      toolCallsAvailable: toolEvidence.available,
      toolCallsCount: toolEvidence.count,
      verifications: canonicalTrial && Array.isArray(canonicalTrial.verifications) ? canonicalTrial.verifications : [],
      verificationSummary: canonicalTrial?.verificationSummary ?? null,
      atifV2: atif
        ? {
            schemaVersion: atif.schemaVersion ?? "ATIF-v2.0",
            source: atif.source ?? "unavailable",
            captureMode: atif.captureMode ?? null,
            producer: atif.producer ?? null,
            capturedAt: atif.capturedAt ?? null,
            coverage: atif.coverage ?? {},
            warnings: Array.isArray(atif.warnings) ? atif.warnings : [],
            losses: Array.isArray(atif.losses) ? atif.losses : [],
            documents,
          }
        : null,
      canonicalFingerprint: canonical?.trialFingerprint ?? null,
    });
  });

  app.post("/api/workspaces/:workspaceId/runs/:runId/cancel", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    const ctx = await canRun(request, workspaceId);
    const run = await store.cancelRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    await audit(ctx, "run.cancelled", "run", runId);
    return { run, trials: await store.getTrials(runId) };
  });

  app.delete("/api/workspaces/:workspaceId/runs/:runId", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    const ctx = await canEdit(request, workspaceId);
    const result = await store.deleteRun(workspaceId, runId);
    if (!result.deleted) throw notFound("Run");
    let artifactCleanupFailures = 0;
    for (const storageKey of result.storageKeys) {
      try {
        await evidenceStore.remove(storageKey);
      } catch {
        artifactCleanupFailures += 1;
      }
    }
    const artifactsDeleted = result.storageKeys.length - artifactCleanupFailures;
    await audit(ctx, "run.deleted", "run", runId, { artifactsDeleted, artifactCleanupFailures });
    return { ok: true, deleted: true, runId, artifactsDeleted, artifactCleanupFailures };
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/events", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const query = request.query as Record<string, unknown>;
    const after = Math.max(0, Number(query.after ?? 0) || 0);
    return { events: await store.listEvents(runId, after), runStatus: run.status };
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/stream", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const query = request.query as Record<string, unknown>;
    let lastSeq = Math.max(0, Number(query.after ?? 0) || 0);
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    let closed = false;
    request.raw.on("close", () => {
      closed = true;
    });
    const deadline = Date.now() + 5 * 60_000;
    try {
      while (!closed && Date.now() < deadline) {
        const events = await store.listEvents(runId, lastSeq);
        for (const event of events) {
          lastSeq = event.seq;
          raw.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
        }
        const current = await store.getRun(workspaceId, runId);
        if (!current) break;
        if (["completed", "failed", "cancelled"].includes(current.status) && events.length === 0) {
          raw.write(`event: stream.end\ndata: ${JSON.stringify({ status: current.status })}\n\n`);
          break;
        }
        if (events.length === 0) await new Promise((resolve) => setTimeout(resolve, 250));
      }
    } catch {
      // Stream closed or transient failure; the client resumes with ?after=.
    }
    if (!closed) raw.end();
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/compare", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const query = request.query as Record<string, unknown>;
    let baselineRun: RunRecord | null = null;
    const requestedBaseline = typeof query.baselineRunId === "string" ? query.baselineRunId : null;
    if (requestedBaseline) {
      if (!UUID.test(requestedBaseline)) throw notFound("Baseline run");
      baselineRun = await store.getRun(workspaceId, requestedBaseline);
      if (!baselineRun) throw notFound("Baseline run");
    } else if (run.baselineRunId) {
      baselineRun = await store.getRun(workspaceId, run.baselineRunId);
    }
    if (!baselineRun) {
      const active = await store.getActiveBaseline(workspaceId, run.suiteId);
      if (active && active.runId !== run.id) baselineRun = await store.getRun(workspaceId, active.runId);
    }
    const candidateTrials = await store.getTrials(runId);
    const baselineTrials = baselineRun ? await store.getTrials(baselineRun.id) : [];
    return { comparison: compareRunToBaseline(run, candidateTrials, baselineRun, baselineTrials) };
  });

  // ---------------------------------------------------------------- baselines
  app.get("/api/workspaces/:workspaceId/suites/:suiteId/baselines", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    await canRead(request, workspaceId);
    if (!(await store.getSuite(workspaceId, suiteId))) throw notFound("Suite");
    return {
      active: await store.getActiveBaseline(workspaceId, suiteId),
      baselines: await store.listBaselines(workspaceId, suiteId),
    };
  });

  app.get("/api/workspaces/:workspaceId/suites/:suiteId/baselines/active", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    await canRead(request, workspaceId);
    return { active: await store.getActiveBaseline(workspaceId, suiteId) };
  });

  app.post("/api/workspaces/:workspaceId/suites/:suiteId/baselines", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const suiteId = idParam(params.suiteId, "Suite");
    const ctx = await canEdit(request, workspaceId);
    const body = z
      .object({
        runId: z.uuid(),
        label: z.string().trim().max(200).optional(),
        expectedActiveId: z.uuid().nullable().optional(),
      })
      .parse(request.body ?? {});
    const baseline = await store.promoteBaseline({
      workspaceId,
      suiteId,
      runId: body.runId,
      label: body.label ?? "",
      createdBy: ctx.account.id,
      ...(body.expectedActiveId !== undefined ? { expectedActiveBaselineId: body.expectedActiveId } : {}),
    });
    await audit(ctx, "baseline.promoted", "baseline", baseline.id, { suiteId, runId: body.runId, label: baseline.label });
    return reply.code(201).send({ baseline });
  });

  app.post("/api/workspaces/:workspaceId/runs/:runId/baseline", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    const ctx = await canEdit(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const body = z
      .object({ label: z.string().trim().max(200).optional(), expectedActiveId: z.uuid().nullable().optional() })
      .parse(request.body ?? {});
    const baseline = await store.promoteBaseline({
      workspaceId,
      suiteId: run.suiteId,
      runId,
      label: body.label ?? "",
      createdBy: ctx.account.id,
      ...(body.expectedActiveId !== undefined ? { expectedActiveBaselineId: body.expectedActiveId } : {}),
    });
    await audit(ctx, "baseline.promoted", "baseline", baseline.id, { suiteId: run.suiteId, runId, label: baseline.label });
    return reply.code(201).send({ baseline });
  });

  // ------------------------------------------------------- evidence/artifacts
  app.get("/api/workspaces/:workspaceId/runs/:runId/artifacts", async (request) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    if (!(await store.getRun(workspaceId, runId))) throw notFound("Run");
    return { artifacts: await store.listArtifacts(workspaceId, runId) };
  });

  app.post("/api/workspaces/:workspaceId/runs/:runId/evidence", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const artifact = await createRunEvidence(store, evidenceStore, workspaceId, runId);
    return reply.code(201).send({ artifact });
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/evidence", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const runId = idParam(params.runId, "Run");
    await canRead(request, workspaceId);
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const trials = await store.getTrials(runId);
    const events = await store.listEvents(runId, 0);
    let comparison = null;
    if (run.baselineRunId) {
      const baselineRun = await store.getRun(workspaceId, run.baselineRunId);
      if (baselineRun) comparison = compareRunToBaseline(run, trials, baselineRun, await store.getTrials(baselineRun.id));
    }
    const document = createSpectraEvidenceV1({
      exportedAt: new Date().toISOString(),
      run,
      trials,
      events,
      comparison,
    });
    const raw = JSON.stringify(document, null, 2);
    const query = request.query as Record<string, unknown>;
    const wantV2 = query.format === "v2" || query.version === "2";
    if (!wantV2) {
      return reply
        .header("content-type", "application/json; charset=utf-8")
        .header("content-disposition", `attachment; filename="run-${runId}-evidence.json"`)
        .send(raw);
    }
    const migrated = migrateSpectraEvidenceV1ToV2(raw, {
      sourceChecksum: evidenceChecksum(raw),
      migratedAt: new Date().toISOString(),
    });
    return reply
      .header("content-type", "application/json; charset=utf-8")
      .header("content-disposition", `attachment; filename="run-${runId}-evidence-v2.json"`)
      .send(JSON.stringify(migrated, null, 2));
  });

  app.get("/api/workspaces/:workspaceId/artifacts/:artifactId/download", async (request, reply) => {
    const params = request.params as Record<string, unknown>;
    const workspaceId = idParam(params.workspaceId, "Workspace");
    const artifactId = idParam(params.artifactId, "Artifact");
    await canRead(request, workspaceId);
    const artifact = await store.getArtifact(workspaceId, artifactId);
    if (!artifact) throw notFound("Artifact");
    const content = await evidenceStore.read(artifact.storageKey);
    return reply
      .header("content-type", artifact.contentType)
      .header("content-disposition", `attachment; filename="${artifact.name.replace(/[^a-zA-Z0-9._-]/g, "_")}"`)
      .send(content);
  });

  // --------------------------------------------------------------- usage/audit
  app.get("/api/workspaces/:workspaceId/usage", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    return { usage: await store.getUsage(workspaceId) };
  });

  app.get("/api/workspaces/:workspaceId/metrics", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRead(request, workspaceId);
    return { metrics: await computeWorkspaceMetrics(store, workspaceId) };
  });

  app.post("/api/workspaces/:workspaceId/retention/prune", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    const ctx = await isOwner(request, workspaceId);
    const body = z
      .object({
        olderThanDays: z.number().int().min(0).max(3650),
        dryRun: z.boolean().optional(),
      })
      .parse(request.body ?? {});
    const result = await pruneExpiredRuns({
      store,
      evidenceStore,
      workspaceId,
      olderThanDays: body.olderThanDays,
      dryRun: body.dryRun ?? false,
    });
    if (!result.dryRun) {
      await audit(ctx, "retention.pruned", "retention", workspaceId, {
        cutoff: result.cutoff,
        deletedRunIds: result.deletedRunIds,
        deletedTrialCount: result.deletedTrialCount,
        artifactsDeleted: result.artifactsDeleted,
        artifactCleanupFailures: result.artifactCleanupFailures,
        skippedRunIds: result.skippedRunIds,
      });
    }
    return result;
  });

  app.get("/api/workspaces/:workspaceId/audit", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canEdit(request, workspaceId);
    const query = request.query as Record<string, unknown>;
    return { events: await store.listAudit(workspaceId, parseLimit(query.limit, 50, 200)) };
  });

  registerProfileRoutes(app, workflowDeps);
  registerPlanRoutes(app, workflowDeps);
  registerLibraryRoutes(app, workflowDeps);
  registerQualityRoutes(app, workflowDeps);
  registerConnectionRoutes(app, workflowDeps);
  registerProviderCatalogueRoutes(app, workflowDeps);
  registerToolCatalogueRoutes(app, workflowDeps);
  registerRunnerRoutes(app, workflowDeps);
  registerIntegrationRoutes(app, workflowDeps);
  registerEnvironmentRoutes(app, workflowDeps);
  registerProfileInstallationRoutes(app, workflowDeps);
  registerChatRoutes(app, workflowDeps);

  app.post("/api/workspaces/:workspaceId/runs/:runId/trials/:trialId/otlp-token", async (request) => {
    const workspaceId = idParam((request.params as Record<string, unknown>).workspaceId, "Workspace");
    await canRun(request, workspaceId);
    const runId = idParam((request.params as Record<string, unknown>).runId, "Run");
    const trialId = idParam((request.params as Record<string, unknown>).trialId, "Trial");
    const run = await store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const trials = await store.getTrials(runId);
    const trial = trials.find((entry) => entry.id === trialId);
    if (!trial) throw notFound("Trial");
    const environmentRecord = await store.getWorkflow(workspaceId, "run_environments", runId);
    const profileId = environmentRecord && typeof (environmentRecord.data as Record<string, unknown>).profileId === "string"
      ? String((environmentRecord.data as Record<string, unknown>).profileId)
      : undefined;
    const issued = otlpIngestor.issueScopeToken({
      workspaceId,
      runId,
      trialKey: trial.id,
      taskId: trial.caseId,
      trial: 1,
      suiteId: run.suiteId,
      ...(profileId ? { profileId } : {}),
    });
    return {
      token: issued.token,
      authorizationHeader: issued.authorizationHeader,
      endpoint: issued.endpoint,
      issuedAt: issued.issuedAt,
      expiresAt: issued.expiresAt,
      traceparent: `00-${randomUUID().replace(/-/g, "")}-${randomUUID().replace(/-/g, "").slice(0, 16)}-01`,
    };
  });

  app.post("/api/otlp/v1/traces", async (request, reply) => {
    const authorization = typeof request.headers.authorization === "string" ? request.headers.authorization : undefined;
    try {
      const result = otlpIngestor.ingest({ ...(authorization ? { authorization } : {}), payload: request.body });
      const scope = result.scope;
      if (result.accepted && result.evidence && scope.workspaceId && scope.runId) {
        const recordId = `${scope.workspaceId}:${scope.runId}:${scope.trialKey ?? scope.taskId ?? "trial"}`;
        await store.putWorkflow(scope.workspaceId, "trial_otlp", recordId, {
          workspaceId: scope.workspaceId,
          runId: scope.runId,
          trialKey: scope.trialKey ?? null,
          taskId: scope.taskId ?? null,
          trial: scope.trial ?? 1,
          ...(scope.suiteId ? { suiteId: scope.suiteId } : {}),
          ...(scope.profileId ? { profileId: scope.profileId } : {}),
          accepted: result.accepted,
          mappingVersion: result.mappingVersion,
          spanCount: result.spanCount,
          acceptedSpans: result.acceptedSpans,
          duplicateSpans: result.duplicateSpans,
          traceIds: result.traceIds,
          warnings: result.warnings,
          losses: result.losses,
          coverage: result.coverage,
          metrics: result.metrics,
          evidence: result.evidence,
          ingestedAt: new Date().toISOString(),
        });
      }
      return reply.code(200).send({
        accepted: result.accepted,
        duplicateBatch: result.duplicateBatch,
        mappingVersion: result.mappingVersion,
        spanCount: result.spanCount,
        acceptedSpans: result.acceptedSpans,
        duplicateSpans: result.duplicateSpans,
        rejectedSpans: result.rejectedSpans,
        traceIds: result.traceIds,
        warnings: result.warnings,
        losses: result.losses,
        coverage: result.coverage,
        metrics: result.metrics,
      });
    } catch (error) {
      if (error instanceof OtlpIngestError) {
        return reply.code(error.statusCode ?? 400).send({
          error: { code: error.code, message: error.message },
        });
      }
      throw error;
    }
  });
}

export { ZodError, SpectraError, badRequest, forbidden };
