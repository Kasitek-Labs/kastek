import type { FastifyInstance } from "fastify";
import { sha256Json } from "@kasitek/evals-host";
import {
  EvaluationEnvironmentError,
  normalizeEvaluationEnvironmentDefinition,
  normalizeRegressionPlanEnvironmentRef,
} from "@kasitek/evals-core";
import type { EvaluationEnvironmentDefinition, RegressionPlanEnvironmentRef } from "@kasitek/evals-contracts";
import { badRequest, conflict, notFound } from "../errors.js";
import {
  type InstallationRunSnapshot,
  installationSnapshotMatchesTarget,
  resolveInstallationRunLink,
} from "./installation-links.js";
import { compareRunToBaseline } from "../engine.js";
import type { RunRecord, TrialRecord } from "../types.js";
import {
  type WorkflowDeps,
  arrayOfStrings,
  asRecord,
  bodyOf,
  clone,
  getData,
  getParams,
  getQuery,
  listData,
  newId,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

export const PLAN_PRESETS = [
  {
    id: "quick-smoke",
    name: "Quick smoke",
    description: "Small regression check over one suite with a tight trial budget.",
    kind: "agent-change",
    thresholds: { maxRegressed: 0, requiredPassRate: 1 },
    trialBudget: { maxTrials: 25, maxCostUsd: 5 },
    baselineMode: "active",
  },
  {
    id: "nightly-regression",
    name: "Nightly regression",
    description: "Full active suites compared with the current baseline.",
    kind: "agent-change",
    thresholds: { maxRegressed: 0, requiredPassRate: 1 },
    trialBudget: { maxTrials: 250, maxCostUsd: 25 },
    baselineMode: "active",
  },
  {
    id: "platform-release",
    name: "Platform release",
    description: "Holds the published profile revision fixed while the platform changes.",
    kind: "platform-release",
    thresholds: { maxRegressed: 0, requiredPassRate: 1 },
    trialBudget: { maxTrials: 500, maxCostUsd: 50 },
    baselineMode: "active",
  },
] as const;

interface PlanPins {
  profileId: string;
  profileRevision: number;
  profileChecksum: string;
  suites: Record<string, number>;
  datasets: Record<string, string>;
  targetId: string;
  targetConfigHash: string;
  targetUpdatedAt: string;
  graders: string[];
  thresholds: { maxRegressed: number; requiredPassRate: number };
  trialBudget: { maxTrials: number | null; maxCostUsd: number | null };
  baselineMode: "active" | "none";
  environment?: RegressionPlanEnvironmentRef | null;
  installation?: InstallationRunSnapshot;
}

interface NormalizedPlan {
  name: string;
  description: string;
  kind: "agent-change" | "platform-release";
  config: {
    profileId: string;
    profileRevision: number;
    suiteIds: string[];
    datasetIds: string[];
    targetId: string;
    graderIds: string[];
    thresholds: { maxRegressed: number; requiredPassRate: number };
    trialBudget: { maxTrials: number | null; maxCostUsd: number | null };
    baselineMode: "active" | "none";
    environment?: RegressionPlanEnvironmentRef;
    installation?: InstallationRunSnapshot;
  };
  pins: PlanPins;
  inputFingerprint: string;
}

interface PlanValidationResult {
  ok: boolean;
  blockers: string[];
  warnings: string[];
  checks: Array<{ name: string; ok: boolean; message: string }>;
  plan: NormalizedPlan | null;
  effectivePlan: Record<string, unknown> | null;
}

function definitionAdapterMatchesTarget(
  definition: EvaluationEnvironmentDefinition,
  target: { kind: string; config: unknown } | null,
): boolean {
  if (!definition.connectionRef || !target) return false;
  if (target.kind !== "nexus") return false;
  return String(asRecord(target.config).connectionId ?? "") === definition.connectionRef;
}

function nullableInt(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) throw badRequest(`${field} must be a non-negative integer`);
  return value;
}

async function normalizePlan(
  deps: WorkflowDeps,
  workspaceId: string,
  raw: Record<string, unknown>,
  opts: { kindLocked?: "agent-change" | "platform-release"; existing?: Record<string, unknown> | null; privateRunnerId?: string | null } = {},
): Promise<PlanValidationResult> {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const checks: Array<{ name: string; ok: boolean; message: string }> = [];
  const source = raw.plan && typeof raw.plan === "object" ? asRecord(raw.plan) : raw;
  const kindRaw = opts.kindLocked ?? source.kind ?? (source.profileRevision !== undefined ? "agent-change" : "platform-release");
  const kind = kindRaw === "agent-change" || kindRaw === "platform-release" ? kindRaw : null;
  if (!kind) {
    blockers.push("kind must be agent-change or platform-release");
    return { ok: false, blockers, warnings, checks, plan: null, effectivePlan: null };
  }
  const nameRaw = typeof source.name === "string" && source.name.trim() ? source.name.trim().slice(0, 160) : opts.existing?.name;
  const name = typeof nameRaw === "string" ? nameRaw : "";
  if (!name) blockers.push("Plan name is required");
  const description = typeof source.description === "string" ? source.description.slice(0, 4000) : typeof opts.existing?.description === "string" ? opts.existing.description : "";
  const existingConfig = opts.existing ? asRecord(opts.existing.config) : {};
  const profileIdRaw = typeof source.profileId === "string" && source.profileId ? source.profileId : (existingConfig.profileId ?? "");
  let profileId = typeof profileIdRaw === "string" ? profileIdRaw : "";
  const installationInput = source.installation !== undefined ? source.installation : existingConfig.installation;
  const installationObject = asRecord(installationInput);
  const installationId = typeof installationObject.id === "string" ? installationObject.id.trim() : "";
  let installationRecordForPlan: Record<string, unknown> | null = null;
  if (installationId) {
    const installRecord = await deps.store.getWorkflow(workspaceId, "profile_installations", installationId);
    if (installRecord) {
      installationRecordForPlan = { ...asRecord(installRecord.data), id: installationId };
      const installRefs = asRecord(installationRecordForPlan.references);
      if (!profileId) {
        profileId = String(installationRecordForPlan.profileId ?? installRefs.profileId ?? "").trim();
      }
    }
  }
  const suiteIdsRaw = source.suiteIds ?? (opts.existing ? existingConfig.suiteIds : undefined);
  const datasetIdsRaw = source.datasetIds ?? (opts.existing ? asRecord(opts.existing.config).datasetIds : []);
  const targetIdRaw = source.targetId ?? (opts.existing ? asRecord(opts.existing.config).targetId : "");
  const graderIdsRaw = source.graderIds ?? (opts.existing ? asRecord(opts.existing.config).graderIds : []);
  const thresholdsRaw = asRecord(source.thresholds ?? (opts.existing ? asRecord(opts.existing.config).thresholds : {}));
  const budgetRaw = asRecord(source.trialBudget ?? (opts.existing ? asRecord(opts.existing.config).trialBudget : {}));
  const baselineModeRaw = source.baselineMode ?? (opts.existing ? asRecord(opts.existing.config).baselineMode : "active");
  const baselineMode: "active" | "none" = baselineModeRaw === "none" ? "none" : "active";
  let suiteIds: string[] = [];
  let datasetIds: string[] = [];
  let graderIds: string[] = [];
  try {
    suiteIds = arrayOfStrings(suiteIdsRaw, "suiteIds", { max: 50 }) ?? [];
    datasetIds = arrayOfStrings(datasetIdsRaw, "datasetIds", { optional: true, max: 50 }) ?? [];
    graderIds = arrayOfStrings(graderIdsRaw, "graderIds", { optional: true, max: 50 }) ?? [];
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Invalid plan inputs");
  }
  if (suiteIds.length === 0) blockers.push("Select at least one suite");
  const targetId = typeof targetIdRaw === "string" ? targetIdRaw : "";
  if (!targetId) blockers.push("Select a target");
  if (!profileId) blockers.push("Select a profile");
  let maxRegressed = 0;
  let requiredPassRate = 1;
  try {
    maxRegressed = nullableInt(thresholdsRaw.maxRegressed, "thresholds.maxRegressed") ?? 0;
    if (thresholdsRaw.requiredPassRate !== undefined && thresholdsRaw.requiredPassRate !== null) {
      if (typeof thresholdsRaw.requiredPassRate !== "number" || thresholdsRaw.requiredPassRate < 0 || thresholdsRaw.requiredPassRate > 1) {
        blockers.push("thresholds.requiredPassRate must be between 0 and 1");
      } else requiredPassRate = thresholdsRaw.requiredPassRate;
    }
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Invalid thresholds");
  }
  let maxTrials: number | null = null;
  let maxCostUsd: number | null = null;
  try {
    maxTrials = nullableInt(budgetRaw.maxTrials, "trialBudget.maxTrials");
    if (budgetRaw.maxCostUsd !== undefined && budgetRaw.maxCostUsd !== null) {
      if (typeof budgetRaw.maxCostUsd !== "number" || !Number.isFinite(budgetRaw.maxCostUsd) || budgetRaw.maxCostUsd < 0) {
        blockers.push("trialBudget.maxCostUsd must be a non-negative number");
      } else maxCostUsd = budgetRaw.maxCostUsd;
    }
  } catch (error) {
    blockers.push(error instanceof Error ? error.message : "Invalid trial budget");
  }

  const profile = profileId ? await getData(deps, workspaceId, "profiles", profileId) : null;
  if (profileId && !profile) blockers.push("Profile does not exist in this workspace");
  if (profile && profile.lifecycle === "archived") blockers.push("Profile is archived");
  let profileRevision = 0;
  if (profile) {
    const latest = Number(profile.currentRevision ?? 0);
    const installedRevision = installationRecordForPlan
      ? Number(
          installationRecordForPlan.profileRevision ??
            asRecord(installationRecordForPlan.references).profileRevision ??
            0,
        )
      : 0;
    if (installationInput !== undefined && installationInput !== null) {
      const requested =
        source.profileRevision ??
        installationObject.profileRevision ??
        existingConfig.profileRevision ??
        (!opts.existing && Number.isInteger(installedRevision) && installedRevision > 0 ? installedRevision : undefined);
      if (requested === undefined || requested === null) {
        blockers.push("Plans pinned to an installation must explicitly select the installed profile revision");
      } else if (!Number.isInteger(Number(requested)) || Number(requested) < 1) {
        blockers.push("profileRevision must be a positive integer");
      } else if (Number(requested) > latest) {
        blockers.push(`Profile revision ${requested} has not been published (latest is ${latest})`);
      } else if (installationRecordForPlan && Number.isInteger(installedRevision) && installedRevision > 0 && Number(requested) !== installedRevision) {
        const deploymentHistoryMatches = await deps.store.listWorkflow(workspaceId, "profile_deployments");
        const installReferences = asRecord(installationRecordForPlan.references);
        const installConnectionId = String(installationRecordForPlan.connectionId ?? installReferences.connectionId ?? "");
        const installDestinationId = String(installationRecordForPlan.destinationId ?? installReferences.destinationId ?? "");
        const installAgentId = String(installationRecordForPlan.agentId ?? installReferences.agentId ?? "");
        const hasSnapshot = deploymentHistoryMatches.some((entry) => {
          const deployment = asRecord(entry.data);
          const deploymentConnectionId = String(deployment.connectionId ?? "");
          return (
            String(deployment.status ?? "") === "deployed" &&
            String(deployment.profileId ?? "") === String(profileId) &&
            (deploymentConnectionId === installConnectionId || (Boolean(installDestinationId) && deploymentConnectionId === installDestinationId)) &&
            String(deployment.agentId ?? "") === installAgentId &&
            Number(deployment.revision ?? 0) === Number(requested)
          );
        });
        if (!hasSnapshot) {
          blockers.push(
            `Installation ${installationId} is at revision r${installedRevision}; pinned revision r${requested} has no executable deployment snapshot.`,
          );
        }
        profileRevision = Number(requested);
      } else {
        profileRevision = Number(requested);
      }
    } else if (kind === "agent-change") {
      const requested = source.profileRevision ?? (opts.existing ? asRecord(opts.existing.config).profileRevision : undefined);
      if (requested === undefined || requested === null) {
        blockers.push("Agent-change plans must explicitly select a candidate profile revision");
      } else if (!Number.isInteger(requested) || Number(requested) < 1) {
        blockers.push("profileRevision must be a positive integer");
      } else if (Number(requested) > latest) {
        blockers.push(`Profile revision ${requested} has not been published (latest is ${latest})`);
      } else profileRevision = Number(requested);
    } else {
      if (latest < 1) blockers.push("Platform-release plans require a published profile revision");
      else profileRevision = latest;
      const requested = source.profileRevision;
      if (requested !== undefined && requested !== null && Number(requested) !== latest) {
        blockers.push(`Platform-release holds the profile fixed at the latest published revision (${latest})`);
      }
    }
    checks.push({ name: "profile_revision", ok: profileRevision > 0, message: profileRevision > 0 ? `Pins ${kind} profile revision ${profileRevision}` : "No published revision" });
  }
  const revisionRecord = profile && profileRevision > 0 ? await getData(deps, workspaceId, "profile_revisions", `${profile.id}:${profileRevision}`) : null;
  if (profileRevision > 0 && !revisionRecord) blockers.push("Pinned profile revision is missing");

  const suitePins: Record<string, number> = {};
  let totalCases = 0;
  for (const suiteId of suiteIds) {
    const suite = await deps.store.getSuite(workspaceId, suiteId);
    if (!suite) blockers.push(`Suite ${suiteId} does not exist`);
    else {
      suitePins[suiteId] = suite.version;
      totalCases += suite.cases.length;
    }
  }
  const datasetPins: Record<string, string> = {};
  for (const datasetId of datasetIds) {
    const dataset = await getData(deps, workspaceId, "datasets", datasetId);
    if (!dataset) blockers.push(`Dataset ${datasetId} does not exist`);
    else datasetPins[datasetId] = String(dataset.sha256 ?? "");
  }
  for (const graderId of graderIds) {
    if (!(await getData(deps, workspaceId, "graders", graderId))) blockers.push(`Grader ${graderId} does not exist`);
  }
  const target = targetId ? await deps.store.getTarget(workspaceId, targetId) : null;
  if (targetId && !target) blockers.push("Target does not exist in this workspace");

  const environmentRaw = source.environment ?? (opts.existing ? asRecord(opts.existing.config).environment : undefined);
  let environmentRef: RegressionPlanEnvironmentRef | undefined;
  let environmentRecord: Record<string, unknown> | null = null;
  let environmentDefinition: EvaluationEnvironmentDefinition | undefined;
  if (environmentRaw !== undefined && environmentRaw !== null) {
    try {
      environmentRef = normalizeRegressionPlanEnvironmentRef(environmentRaw);
    } catch (error) {
      if (error instanceof EvaluationEnvironmentError) blockers.push(`environment: ${error.message}`);
      else throw error;
    }
    if (environmentRef) {
      const latest = await getData(deps, workspaceId, "environments", environmentRef.id);
      const pinned = environmentRef.revision !== undefined
        ? await getData(deps, workspaceId, "environment_revisions", `${environmentRef.id}:${environmentRef.revision}`)
        : null;
      environmentRecord = environmentRef.revision !== undefined ? pinned : latest;
      if (!environmentRecord) {
        blockers.push(
          environmentRef.revision !== undefined
            ? `Environment ${environmentRef.id} revision ${environmentRef.revision} does not exist`
            : `Environment ${environmentRef.id} does not exist in this workspace`,
        );
      } else {
        const latestStatus = String(latest?.status ?? environmentRecord.status ?? "published");
        if (latestStatus === "archived") blockers.push(`Environment ${environmentRef.id} is archived`);
        if (latestStatus === "draft") blockers.push(`Environment ${environmentRef.id} is still a draft`);
        try {
          environmentDefinition = normalizeEvaluationEnvironmentDefinition(environmentRecord.definition, { workspaceId });
          const lifecycle = environmentDefinition.lifecycle;
          if (lifecycle === "connected") {
            if (!definitionAdapterMatchesTarget(environmentDefinition, target)) {
              blockers.push(
                `Environment ${environmentRef.id} is connected via ${environmentDefinition.connectionRef ?? "(missing connectionRef)"} and cannot be paired with target ${target ? `${target.name} (${target.kind})` : "(missing)"}; select a Nexus target bound to the environment connection or change the environment lifecycle`,
              );
            }
          } else if (target?.kind === "nexus" && asRecord(target.config).connectionId) {
            blockers.push(
              `Environment ${environmentRef.id} is ${lifecycle} and conflicts with connected Nexus target ${target.name}; ephemeral/persistent environments allocate their own runtime instead of reusing a connected server target`,
            );
          }
        } catch (error) {
          blockers.push(`Environment ${environmentRef.id} definition is invalid: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
  }
  let installationSnapshot: InstallationRunSnapshot | undefined;
  if (installationInput !== undefined && installationInput !== null) {
    const resolvedInstallation = await resolveInstallationRunLink(deps, workspaceId, installationInput, {
      profileId,
      profileRevision: profileRevision > 0 ? profileRevision : undefined,
      target,
      environment: environmentRef
        ? {
            id: environmentRef.id,
            ...(environmentDefinition?.lifecycle ? { lifecycle: environmentDefinition.lifecycle } : {}),
            ...(environmentDefinition?.connectionRef ? { connectionRef: environmentDefinition.connectionRef } : {}),
          }
        : null,
      privateRunnerId: opts.privateRunnerId,
    });
    for (const blocker of resolvedInstallation.blockers) blockers.push(blocker);
    for (const warning of resolvedInstallation.warnings ?? []) warnings.push(warning);
    if (resolvedInstallation.snapshot) installationSnapshot = resolvedInstallation.snapshot;
    checks.push({
      name: "installation",
      ok: Boolean(resolvedInstallation.snapshot) && resolvedInstallation.blockers.length === 0,
      message: resolvedInstallation.snapshot
        ? `${resolvedInstallation.snapshot.id} · r${resolvedInstallation.snapshot.profileRevision} · agent ${resolvedInstallation.snapshot.agentId} · deployment ${resolvedInstallation.snapshot.deploymentId ?? "missing"}`
        : resolvedInstallation.blockers[0] ?? `Installation ${installationId || "(missing)"} unresolved`,
    });
  }
  if (maxTrials !== null && totalCases > maxTrials) blockers.push(`Trial budget ${maxTrials} is smaller than the ${totalCases} cases selected`);
  if (maxCostUsd !== null && target && suiteIds.length > 0) {
    const estimated = totalCases * (target.kind === "fixture" ? 0.001 : 0.003);
    if (estimated > maxCostUsd) blockers.push(`Trial budget $${maxCostUsd} is below the estimated $${estimated.toFixed(3)} for ${totalCases} cases`);
  }
  const workspace = await deps.store.getWorkspace(workspaceId);
  if (workspace && maxTrials !== null && maxTrials > workspace.limits.maxCasesPerRun * Math.max(1, suiteIds.length)) {
    warnings.push("Trial budget exceeds the per-run workspace limits; quota checks still apply to every run");
  }
  if (baselineMode === "active" && suiteIds.length > 0) {
    for (const suiteId of suiteIds) {
      if (!(await deps.store.getActiveBaseline(workspaceId, suiteId))) warnings.push(`No active baseline for suite ${suiteId}; execution will be flagged missing_baseline`);
    }
  }
  checks.push({ name: "suites", ok: suiteIds.length > 0 && suiteIds.every((id) => suitePins[id] !== undefined), message: `${suiteIds.length} suite(s), ${totalCases} case(s)` });
  checks.push({ name: "target", ok: Boolean(target), message: target ? `${target.name} (${target.kind})` : "Target missing" });
  if (environmentRef) {
    checks.push({
      name: "environment",
      ok: Boolean(environmentRecord) && Boolean(environmentDefinition),
      message: environmentRecord
        ? `${String(environmentRecord.name ?? environmentRef.id)} r${String(environmentRecord.revision ?? environmentRef.revision ?? "?")} · ${environmentDefinition?.lifecycle ?? "unknown"}`
        : `Environment ${environmentRef.id} missing`,
    });
  }
  checks.push({ name: "trial_budget", ok: maxTrials === null || totalCases <= maxTrials, message: maxTrials === null ? "No explicit trial cap" : `${totalCases}/${maxTrials} trials` });

  if (
    blockers.length > 0 ||
    suiteIds.some((id) => suitePins[id] === undefined) ||
    !target ||
    !profile ||
    !revisionRecord ||
    !name ||
    (installationInput !== undefined && installationInput !== null && !installationSnapshot)
  ) {
    return { ok: false, blockers, warnings, checks, plan: null, effectivePlan: null };
  }
  const resolvedEnvironmentRef: RegressionPlanEnvironmentRef | undefined = environmentRef && environmentRecord
    ? { ...environmentRef, revision: environmentRef.revision ?? Number(environmentRecord.revision ?? 1) }
    : environmentRef;
  const pins: PlanPins = {
    profileId,
    profileRevision,
    profileChecksum: String(revisionRecord.checksum ?? ""),
    suites: suitePins,
    datasets: datasetPins,
    targetId,
    targetConfigHash: sha256Json(target.config as never),
    targetUpdatedAt: target.updatedAt,
    graders: graderIds,
    thresholds: { maxRegressed, requiredPassRate },
    trialBudget: { maxTrials, maxCostUsd },
    baselineMode,
    ...(resolvedEnvironmentRef ? { environment: resolvedEnvironmentRef } : {}),
    ...(installationSnapshot ? { installation: installationSnapshot } : {}),
  };
  const inputFingerprint = sha256Json(pins as never);
  const config = {
    profileId,
    profileRevision,
    suiteIds,
    datasetIds,
    targetId,
    graderIds,
    thresholds: { maxRegressed, requiredPassRate },
    trialBudget: { maxTrials, maxCostUsd },
    baselineMode,
    ...(environmentRef ? { environment: environmentRef } : {}),
    ...(installationSnapshot ? { installation: installationSnapshot } : {}),
  };
  const plan: NormalizedPlan = { name, description, kind, config, pins, inputFingerprint };
  return {
    ok: true,
    blockers,
    warnings,
    checks,
    plan,
    effectivePlan: {
      name,
      description,
      kind,
      revision: opts.existing ? Number(opts.existing.revision ?? 0) + 1 : 1,
      config,
      pins,
      inputFingerprint,
      profile: { id: profile.id, name: profile.name, revision: profileRevision, checksum: pins.profileChecksum },
      suites: suiteIds.map((id) => ({ id, version: suitePins[id] })),
      target: { id: target.id, name: target.name, kind: target.kind },
      ...(installationSnapshot ? { installation: installationSnapshot } : {}),
      ...(environmentRef ? {
        environment: {
          id: environmentRef.id,
          ...(environmentRef.revision !== undefined ? { revision: environmentRef.revision } : {}),
          ...(environmentRef.runnerId ? { runnerId: environmentRef.runnerId } : {}),
          ...(resolvedEnvironmentRef ? { revision: resolvedEnvironmentRef.revision } : {}),
          ...(environmentRecord ? {
            name: String(environmentRecord.name ?? environmentRef.id),
            status: String(environmentRecord.status ?? "published"),
            lifecycle: environmentDefinition?.lifecycle,
            adapter: environmentDefinition?.adapter.id,
          } : {}),
        },
      } : {}),
      datasets: datasetIds.map((id) => ({ id, sha256: datasetPins[id] })),
      graders: graderIds,
    },
  };
}

function diffPins(previous: PlanPins | undefined | null, current: PlanPins | null): string[] {
  if (!current) return [];
  if (!previous) return [];
  const changed: string[] = [];
  if (previous.profileRevision !== current.profileRevision) changed.push(`profile revision ${previous.profileRevision} -> ${current.profileRevision}`);
  if (previous.profileChecksum !== current.profileChecksum) changed.push("profile revision content checksum changed");
  const suiteKeys = new Set([...Object.keys(previous.suites ?? {}), ...Object.keys(current.suites ?? {})]);
  for (const key of suiteKeys) {
    if (previous.suites?.[key] !== current.suites?.[key]) changed.push(`suite ${key} revision ${previous.suites?.[key] ?? "missing"} -> ${current.suites?.[key] ?? "missing"}`);
  }
  const datasetKeys = new Set([...Object.keys(previous.datasets ?? {}), ...Object.keys(current.datasets ?? {})]);
  for (const key of datasetKeys) {
    if (previous.datasets?.[key] !== current.datasets?.[key]) changed.push(`dataset ${key} digest changed`);
  }
  if (previous.targetConfigHash !== current.targetConfigHash || previous.targetUpdatedAt !== current.targetUpdatedAt) changed.push(`target ${current.targetId} configuration changed`);
  if (JSON.stringify(previous.graders) !== JSON.stringify(current.graders)) changed.push("grader bindings changed");
  if (JSON.stringify(previous.thresholds) !== JSON.stringify(current.thresholds)) changed.push("thresholds changed");
  if (JSON.stringify(previous.trialBudget) !== JSON.stringify(current.trialBudget)) changed.push("trial budget changed");
  if (previous.baselineMode !== current.baselineMode) changed.push("baseline mode changed");
  if (JSON.stringify(previous.environment ?? null) !== JSON.stringify(current.environment ?? null)) changed.push("environment selection changed");
  if (JSON.stringify(previous.installation ?? null) !== JSON.stringify(current.installation ?? null)) changed.push("installation snapshot changed");
  return changed;
}

async function currentPinsFor(deps: WorkflowDeps, workspaceId: string, plan: Record<string, unknown>): Promise<{ pins: PlanPins | null; changedInputs: string[] }> {
  const validation = await normalizePlan(deps, workspaceId, asRecord(plan.config), {
    kindLocked: plan.kind as "agent-change" | "platform-release",
    existing: plan,
  });
  const stored = plan.pins as PlanPins | undefined;
  if (!validation.plan) return { pins: null, changedInputs: validation.blockers };
  return { pins: validation.plan.pins, changedInputs: diffPins(stored, validation.plan.pins) };
}

async function enrichPlan(deps: WorkflowDeps, workspaceId: string, plan: Record<string, unknown>): Promise<Record<string, unknown>> {
  const executions = (await listData(deps, workspaceId, "plan_executions"))
    .filter((execution) => execution.planId === plan.id)
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  const currentPins = await currentPinsFor(deps, workspaceId, plan);
  const latest = executions[0] ?? null;
  const lastExecution = latest ? await enrichExecution(deps, workspaceId, latest, executions) : null;
  return {
    ...plan,
    freshness: {
      stale: currentPins.changedInputs.length > 0 || !currentPins.pins,
      changedInputs: currentPins.changedInputs,
      currentFingerprint: currentPins.pins ? sha256Json(currentPins.pins as never) : null,
    },
    lastExecution,
    executionCount: executions.length,
  };
}

async function enrichExecution(
  deps: WorkflowDeps,
  workspaceId: string,
  execution: Record<string, unknown>,
  siblings?: Array<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const runIds = Array.isArray(execution.runIds) ? (execution.runIds as string[]) : [];
  const runs: RunRecord[] = [];
  for (const runId of runIds) {
    const run = await deps.store.getRun(workspaceId, runId);
    if (run) runs.push(run);
  }
  let status: string;
  if (execution.status === "cancelled") status = "cancelled";
  else if (runs.length < runIds.length) status = "failed";
  else if (runs.every((run) => run.status === "cancelled")) status = "cancelled";
  else if (runs.some((run) => run.status === "running" || (run.status === "completed" && runIds.length > 1))) {
    status = runs.every((run) => run.status === "completed" || run.status === "failed" || run.status === "cancelled") ? "completed" : "running";
  } else if (runs.some((run) => run.status === "failed")) status = "failed";
  else if (runs.some((run) => run.status === "queued")) status = "queued";
  else if (runs.every((run) => run.status === "completed")) status = "completed";
  else if (runs.some((run) => run.status === "cancelled")) status = "cancelled";
  else status = "queued";

  const inputs = asRecord(execution.inputs);
  const thresholds = asRecord(inputs.thresholds);
  const maxRegressed = Number(thresholds.maxRegressed ?? 0);
  const requiredPassRate = Number(thresholds.requiredPassRate ?? 1);
  const comparisons: Array<Record<string, unknown>> = [];
  const blockers: string[] = [];
  let regressedTotal = 0;
  let passRateMin: number | null = null;

  for (const run of runs) {
    const candidateTrials = await deps.store.getTrials(run.id);
    let baselineRun: RunRecord | null = null;
    if (run.baselineRunId) baselineRun = await deps.store.getRun(workspaceId, run.baselineRunId);
    const active = await deps.store.getActiveBaseline(workspaceId, run.suiteId);
    if (run.status === "cancelled") blockers.push(`Run ${run.id} was cancelled`);
    if (run.status !== "completed") {
      if (run.status !== "cancelled") blockers.push(`Run ${run.id} is ${run.status}`);
      continue;
    }
    if (!baselineRun) {
      blockers.push(`Run ${run.id} has no baseline`);
      comparisons.push({ runId: run.id, suiteId: run.suiteId, baselineRunId: null, compatible: false, classification: "missing_baseline", summary: null });
      continue;
    }
    if (active && active.runId !== run.baselineRunId) blockers.push(`Baseline changed after run ${run.id} was submitted; rerun to compare against ${active.id}`);
    const baselineTrials: TrialRecord[] = await deps.store.getTrials(baselineRun.id);
    const comparison = compareRunToBaseline(run, candidateTrials, baselineRun, baselineTrials);
    comparisons.push({ runId: run.id, suiteId: run.suiteId, baselineRunId: baselineRun.id, compatible: comparison.compatible, reasons: comparison.reasons, summary: comparison.summary });
    if (!comparison.compatible) blockers.push(`Run ${run.id} comparison is incompatible: ${comparison.reasons.join("; ")}`);
    regressedTotal += comparison.summary.regressed;
    if (run.passRate !== null) passRateMin = passRateMin === null ? run.passRate : Math.min(passRateMin, run.passRate);
  }
  const allCompleted = runs.length === runIds.length && runIds.length > 0 && runs.every((run) => run.status === "completed");
  let verdict: string;
  if (status === "cancelled" || runs.some((run) => run.status === "cancelled")) verdict = "cancelled";
  else if (!allCompleted || status === "queued" || status === "running" || status === "failed") verdict = "incomplete";
  else if (blockers.some((item) => item.includes("has no baseline"))) verdict = "missing_baseline";
  else if (blockers.some((item) => item.includes("incompatible"))) verdict = "incompatible";
  else if (blockers.some((item) => item.includes("Baseline changed"))) verdict = "stale";
  else if (regressedTotal > maxRegressed || (passRateMin !== null && passRateMin < requiredPassRate)) verdict = "failing";
  else if (blockers.length > 0) verdict = "incomplete";
  else verdict = "passing";

  let changedInputs: string[] = [];
  if (execution.parentExecutionId) {
    const parent = await getData(deps, workspaceId, "plan_executions", String(execution.parentExecutionId));
    if (parent) changedInputs = diffPins(asRecord(parent.inputs).pins as PlanPins, asRecord(inputs).pins as PlanPins);
  }
  void siblings;
  return {
    ...execution,
    id: execution.id,
    executionId: execution.id,
    status,
    verdict,
    blockers,
    runIds,
    runs: runs.map((run) => ({ id: run.id, suiteId: run.suiteId, status: run.status, passedCases: run.passedCases, totalCases: run.totalCases, passRate: run.passRate })),
    comparisons,
    progress: {
      totalRuns: runIds.length,
      completedRuns: runs.filter((run) => ["completed", "failed", "cancelled"].includes(run.status)).length,
      regressed: regressedTotal,
      minPassRate: passRateMin,
    },
    changedInputs,
  };
}

export function registerPlanRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/workspaces/:workspaceId/regression-plans/presets", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    return { presets: PLAN_PRESETS };
  });

  app.get("/api/workspaces/:workspaceId/regression-plans", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const includeArchived = query.includeArchived === "1" || query.includeArchived === "true";
    let plans = await listData(deps, workspaceId, "plans");
    if (!includeArchived) plans = plans.filter((plan) => plan.status !== "archived");
    const profileId = typeof query.profileId === "string" ? query.profileId : null;
    if (profileId) plans = plans.filter((plan) => asRecord(plan.config).profileId === profileId);
    plans.sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    return { plans: await Promise.all(plans.map((plan) => enrichPlan(deps, workspaceId, plan))) };
  });

  app.post("/api/workspaces/:workspaceId/regression-plans/validate", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const validation = await normalizePlan(deps, workspaceId, bodyOf(request));
    return { valid: validation.ok, blockers: validation.blockers, warnings: validation.warnings, checks: validation.checks, effectivePlan: validation.effectivePlan };
  });

  app.post("/api/workspaces/:workspaceId/regression-plans/preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const validation = await normalizePlan(deps, workspaceId, bodyOf(request));
    return {
      valid: validation.ok,
      preview: { ok: validation.ok, blockers: validation.blockers, warnings: validation.warnings, checks: validation.checks, effectivePlan: validation.effectivePlan },
    };
  });

  app.post("/api/workspaces/:workspaceId/regression-plans", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    let source: Record<string, unknown> = body;
    let preset: string | undefined;
    if (typeof body.preset === "string") {
      preset = body.preset;
      const found = PLAN_PRESETS.find((item) => item.id === preset);
      if (!found) throw badRequest(`Unknown regression plan preset: ${preset}`);
      source = {
        ...found,
        ...(body.name ? { name: body.name } : {}),
        ...(body.description ? { description: body.description } : {}),
        ...(body.kind ? { kind: body.kind } : {}),
        ...(body.profileId ? { profileId: body.profileId } : {}),
        ...(body.profileRevision !== undefined ? { profileRevision: body.profileRevision } : {}),
        ...(body.suiteIds ? { suiteIds: body.suiteIds } : {}),
        ...(body.datasetIds ? { datasetIds: body.datasetIds } : {}),
        ...(body.targetId ? { targetId: body.targetId } : {}),
        ...(body.graderIds ? { graderIds: body.graderIds } : {}),
        ...(body.thresholds ? { thresholds: body.thresholds } : {}),
        ...(body.trialBudget ? { trialBudget: body.trialBudget } : {}),
        ...(body.baselineMode ? { baselineMode: body.baselineMode } : {}),
        ...(body.environment ? { environment: body.environment } : {}),
        ...(body.installation !== undefined ? { installation: body.installation } : {}),
      };
    }
    const validation = await normalizePlan(deps, workspaceId, source);
    if (!validation.ok || !validation.plan) {
      throw badRequest(validation.blockers.join("; ") || "Plan configuration is invalid", "PLAN_INVALID");
    }
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "plans", id)) throw conflict("PLAN_EXISTS", `A regression plan with id ${id} already exists`);
    const timestamp = nowIso();
    const plan = {
      workspaceId,
      name: validation.plan.name,
      description: validation.plan.description,
      kind: validation.plan.kind,
      status: "active",
      revision: 1,
      config: validation.plan.config,
      pins: validation.plan.pins,
      inputFingerprint: validation.plan.inputFingerprint,
      sourcePreset: preset ?? null,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await putData(deps, workspaceId, "plans", id, plan);
    await putData(deps, workspaceId, "plan_revisions", `${id}:1`, {
      planId: id,
      revision: 1,
      kind: plan.kind,
      config: clone(plan.config),
      pins: clone(plan.pins),
      inputFingerprint: plan.inputFingerprint,
      note: typeof body.note === "string" ? body.note : undefined,
      actor: ctx.account.id,
      immutable: true,
      createdAt: timestamp,
    });
    await deps.audit(ctx, "plan.created", "plan", id, { name: plan.name, kind: plan.kind, revision: 1 });
    return reply.code(201).send({ plan: { ...plan, id }, record: { ...plan, id }, createdRevision: true });
  });

  app.post("/api/workspaces/:workspaceId/regression-plans/import", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const source = asRecord(body.export ?? body);
    const planInput = asRecord(source.plan ?? source);
    const validation = await normalizePlan(deps, workspaceId, { ...planInput, kind: planInput.kind ?? source.kind });
    if (!validation.ok || !validation.plan) throw badRequest(validation.blockers.join("; ") || "Imported plan is invalid", "PLAN_INVALID");
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : typeof planInput.id === "string" && planInput.id.trim() ? planInput.id.trim() : newId();
    if (await getData(deps, workspaceId, "plans", id)) throw conflict("PLAN_EXISTS", `A regression plan with id ${id} already exists`);
    const timestamp = nowIso();
    const plan = {
      workspaceId,
      name: validation.plan.name,
      description: validation.plan.description,
      kind: validation.plan.kind,
      status: "active",
      revision: 1,
      config: validation.plan.config,
      pins: validation.plan.pins,
      inputFingerprint: validation.plan.inputFingerprint,
      sourcePreset: typeof source.sourcePreset === "string" ? source.sourcePreset : null,
      note: typeof source.note === "string" ? source.note : undefined,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await putData(deps, workspaceId, "plans", id, plan);
    await putData(deps, workspaceId, "plan_revisions", `${id}:1`, {
      planId: id,
      revision: 1,
      kind: plan.kind,
      config: clone(plan.config),
      pins: clone(plan.pins),
      inputFingerprint: plan.inputFingerprint,
      actor: ctx.account.id,
      immutable: true,
      createdAt: timestamp,
    });
    await deps.audit(ctx, "plan.imported", "plan", id, { name: plan.name });
    return reply.code(201).send({ plan: { ...plan, id }, record: { ...plan, id }, createdRevision: true });
  });

  app.get("/api/workspaces/:workspaceId/regression-plans/:planId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const planId = String(getParams(request).planId ?? "");
    const query = getQuery(request);
    if (query.revision !== undefined) {
      const revision = Number(query.revision);
      if (!Number.isInteger(revision) || revision < 1) throw badRequest("revision must be a positive integer");
      const record = await getData(deps, workspaceId, "plan_revisions", `${planId}:${revision}`);
      if (!record) throw notFound("Plan revision");
      return { record };
    }
    const plan = await getData(deps, workspaceId, "plans", planId);
    if (!plan) throw notFound("Regression plan");
    return { plan: await enrichPlan(deps, workspaceId, plan), record: plan };
  });

  app.get("/api/workspaces/:workspaceId/regression-plans/:planId/preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const plan = await getData(deps, workspaceId, "plans", String(getParams(request).planId ?? ""));
    if (!plan) throw notFound("Regression plan");
    const validation = await normalizePlan(deps, workspaceId, asRecord(plan.config), {
      kindLocked: plan.kind as "agent-change" | "platform-release",
      existing: plan,
    });
    return { preview: { ok: validation.ok, blockers: validation.blockers, warnings: validation.warnings, checks: validation.checks, effectivePlan: validation.effectivePlan } };
  });

  app.get("/api/workspaces/:workspaceId/regression-plans/:planId/export", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const planId = String(getParams(request).planId ?? "");
    const plan = await getData(deps, workspaceId, "plans", planId);
    if (!plan) throw notFound("Regression plan");
    return {
      schemaVersion: "1.0",
      exportedAt: nowIso(),
      kind: plan.kind,
      plan: { id: plan.id, name: plan.name, description: plan.description, kind: plan.kind, config: plan.config },
      ...(plan.sourcePreset ? { sourcePreset: plan.sourcePreset } : {}),
    };
  });

  app.put("/api/workspaces/:workspaceId/regression-plans/:planId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const planId = String(getParams(request).planId ?? "");
    const existing = await getData(deps, workspaceId, "plans", planId);
    if (!existing) throw notFound("Regression plan");
    if (existing.status === "archived") throw conflict("PLAN_ARCHIVED", "Restore or duplicate the plan before editing");
    const body = bodyOf(request);
    const validation = await normalizePlan(deps, workspaceId, body, {
      kindLocked: existing.kind as "agent-change" | "platform-release",
      existing,
    });
    if (!validation.ok || !validation.plan) throw badRequest(validation.blockers.join("; ") || "Plan configuration is invalid", "PLAN_INVALID");
    const revision = Number(existing.revision ?? 0) + 1;
    const timestamp = nowIso();
    const updated = {
      ...existing,
      name: validation.plan.name,
      description: validation.plan.description,
      kind: validation.plan.kind,
      revision,
      config: validation.plan.config,
      pins: validation.plan.pins,
      inputFingerprint: validation.plan.inputFingerprint,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "plans", planId, updated);
    await putData(deps, workspaceId, "plan_revisions", `${planId}:${revision}`, {
      planId,
      revision,
      kind: updated.kind,
      config: clone(updated.config),
      pins: clone(updated.pins),
      inputFingerprint: updated.inputFingerprint,
      note: typeof body.note === "string" ? body.note : undefined,
      actor: ctx.account.id,
      immutable: true,
      createdAt: timestamp,
    });
    await deps.audit(ctx, "plan.updated", "plan", planId, { revision, inputFingerprint: updated.inputFingerprint });
    return { plan: await enrichPlan(deps, workspaceId, updated), record: updated, createdRevision: true };
  });

  app.post("/api/workspaces/:workspaceId/regression-plans/:planId/duplicate", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const planId = String(getParams(request).planId ?? "");
    const existing = await getData(deps, workspaceId, "plans", planId);
    if (!existing) throw notFound("Regression plan");
    const body = bodyOf(request);
    const id = typeof body.newId === "string" && body.newId.trim() ? body.newId.trim() : typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "plans", id)) throw conflict("PLAN_EXISTS", `A regression plan with id ${id} already exists`);
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : `${String(existing.name)} (copy)`;
    const timestamp = nowIso();
    const config = clone(asRecord(existing.config));
    const validation = await normalizePlan(deps, workspaceId, { ...config, name, kind: existing.kind });
    if (!validation.ok || !validation.plan) throw badRequest(validation.blockers.join("; ") || "Plan configuration is invalid", "PLAN_INVALID");
    const copy = {
      ...existing,
      name,
      revision: 1,
      config: validation.plan.config,
      pins: validation.plan.pins,
      inputFingerprint: validation.plan.inputFingerprint,
      status: "active",
      duplicatedFrom: planId,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await putData(deps, workspaceId, "plans", id, copy);
    await putData(deps, workspaceId, "plan_revisions", `${id}:1`, {
      planId: id,
      revision: 1,
      kind: existing.kind,
      config: clone(copy.config),
      pins: clone(copy.pins),
      inputFingerprint: copy.inputFingerprint,
      actor: ctx.account.id,
      immutable: true,
      createdAt: timestamp,
    });
    await deps.audit(ctx, "plan.duplicated", "plan", id, { sourcePlanId: planId });
    return reply.code(201).send({ plan: { ...copy, id }, record: { ...copy, id }, createdRevision: true });
  });

  app.post("/api/workspaces/:workspaceId/regression-plans/:planId/archive", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const planId = String(getParams(request).planId ?? "");
    const existing = await getData(deps, workspaceId, "plans", planId);
    if (!existing) throw notFound("Regression plan");
    const updated = { ...existing, status: "archived", archivedAt: nowIso(), updatedAt: nowIso() };
    await putData(deps, workspaceId, "plans", planId, updated);
    await deps.audit(ctx, "plan.archived", "plan", planId);
    return { plan: { ...updated, id: planId }, record: { ...updated, id: planId } };
  });

  // ------------------------------------------------------------ executions
  const launchExecution = async (
    request: Parameters<typeof deps.canRun>[0],
    workspaceId: string,
    ctx: Awaited<ReturnType<typeof deps.canRun>>,
    body: Record<string, unknown>,
    opts: { parentExecutionId?: string | null } = {},
  ): Promise<{ code: number; payload: Record<string, unknown> }> => {
    const planId = String(body.planId ?? body.plan ?? "").trim();
    if (!planId) throw badRequest("planId is required");
    const plan = await getData(deps, workspaceId, "plans", planId);
    if (!plan) throw notFound("Regression plan");
    if (plan.status === "archived") throw conflict("PLAN_ARCHIVED", "Archived plans cannot be executed; restore or duplicate the plan");
    const headerKey = request.headers["idempotency-key"];
    const idempotencyKey = (typeof headerKey === "string" && headerKey ? headerKey : typeof body.idempotencyKey === "string" ? body.idempotencyKey : null)?.slice(0, 160) || null;
    if (idempotencyKey) {
      const existing = (await listData(deps, workspaceId, "plan_executions")).find(
        (execution) => execution.idempotencyKey === idempotencyKey && execution.planId === planId && Number(execution.planRevision) === Number(plan.revision),
      );
      if (existing) return { code: 200, payload: { execution: await enrichExecution(deps, workspaceId, existing), executionId: existing.id, id: existing.id, existing: true } };
    }
    let privateRunnerId: string | null = null;
    if (typeof body.runnerId === "string" && body.runnerId.trim()) {
      const runner = await getData(deps, workspaceId, "runners", body.runnerId.trim());
      if (!runner) throw notFound("Runner");
      if (runner.revokedAt || runner.status === "revoked") throw conflict("RUNNER_REVOKED", "Runner has been revoked");
      privateRunnerId = body.runnerId.trim();
    }
    const validation = await normalizePlan(deps, workspaceId, asRecord(plan.config), {
      kindLocked: plan.kind as "agent-change" | "platform-release",
      existing: plan,
      privateRunnerId,
    });
    if (!validation.ok || !validation.plan) throw badRequest(`Plan has blockers: ${validation.blockers.join("; ")}`, "PLAN_BLOCKED");
    const config = validation.plan.config;
    if (!config.targetId) throw badRequest("Plan target is missing");
    const executionId = typeof body.executionId === "string" && body.executionId.trim() ? body.executionId.trim() : newId();
    if (await getData(deps, workspaceId, "plan_executions", executionId)) throw conflict("EXECUTION_EXISTS", `Execution ${executionId} already exists`);
    const createdRuns: string[] = [];
    const environmentRef = validation.plan.pins.environment;
    const installationRef = validation.plan.pins.installation;
    const providerConnectionId = typeof body.providerConnectionId === "string" && body.providerConnectionId.trim() ? body.providerConnectionId.trim() : undefined;
    try {
      for (const suiteId of config.suiteIds) {
        const result = await deps.store.createRun({
          workspaceId,
          suiteId,
          targetId: config.targetId,
          idempotencyKey: `${executionId}:${suiteId}`,
          createdBy: ctx.account.id,
          createdByEmail: ctx.account.email,
          createdByName: ctx.account.displayName,
          privateRunnerId,
        });
        if (installationRef) {
          const targetBlockers = installationSnapshotMatchesTarget(installationRef, {
            id: result.run.targetSnapshot.id,
            name: result.run.targetSnapshot.name,
            kind: result.run.targetSnapshot.kind,
            config: result.run.targetSnapshot.config,
          });
          if (targetBlockers.length > 0) throw badRequest(targetBlockers.join("; "), "INSTALLATION_TARGET_MISMATCH");
        }
        createdRuns.push(result.run.id);
        if (environmentRef || installationRef) {
          const latest = environmentRef
            ? await deps.store.getWorkflow(workspaceId, "environments", environmentRef.id)
            : null;
          const latestData = latest && typeof latest.data === "object" ? (latest.data as Record<string, unknown>) : {};
          const environmentLifecycle = asRecord(asRecord(latestData.definition).lifecycle ? latestData.definition : {}).lifecycle;
          await putData(deps, workspaceId, "run_environments", result.run.id, {
            runId: result.run.id,
            workspaceId,
            ...(environmentRef ? {
              environmentId: environmentRef.id,
              ...(environmentRef.revision !== undefined ? { environmentRevision: environmentRef.revision } : {}),
            } : {}),
            profileId: config.profileId,
            profileRevision: config.profileRevision,
            ...(installationRef ? {
              installationId: installationRef.id,
              installation: clone(installationRef),
              connectionId: installationRef.connectionId,
              ...(installationRef.destinationId ? { destinationId: installationRef.destinationId } : {}),
              ...(installationRef.tenantId ? { tenantId: installationRef.tenantId } : {}),
              agentId: installationRef.agentId,
              ...(installationRef.versionId ? { versionId: installationRef.versionId } : {}),
              ...(installationRef.version !== undefined ? { version: installationRef.version } : {}),
              ...(installationRef.deploymentId ? { deploymentId: installationRef.deploymentId } : {}),
            } : {}),
            executionId,
            planId,
            suiteId,
            ...(providerConnectionId ? { providerConnectionId } : {}),
            ...(typeof environmentLifecycle === "string" ? { environmentLifecycle } : {}),
            createdAt: nowIso(),
          });
        }
      }
    } catch (error) {
      for (const runId of createdRuns) await deps.store.cancelRun(workspaceId, runId).catch(() => undefined);
      throw error;
    }
    const timestamp = nowIso();
    const execution = {
      workspaceId,
      planId,
      planRevision: Number(plan.revision),
      planName: plan.name,
      kind: plan.kind,
      status: "queued",
      runIds: createdRuns,
      runnerId: privateRunnerId,
      executionMode: privateRunnerId ? "private" : "managed",
      parentExecutionId: opts.parentExecutionId ?? null,
      rerunOf: opts.parentExecutionId ?? null,
      idempotencyKey,
      inputs: {
        profileId: config.profileId,
        profileRevision: config.profileRevision,
        suiteIds: config.suiteIds,
        targetId: config.targetId,
        datasetIds: config.datasetIds,
        graderIds: config.graderIds,
        thresholds: config.thresholds,
        trialBudget: config.trialBudget,
        baselineMode: config.baselineMode,
        ...(validation.plan.pins.environment ? { environment: validation.plan.pins.environment } : {}),
        ...(installationRef ? { installation: clone(installationRef) } : {}),
        pins: validation.plan.pins,
        inputFingerprint: validation.plan.inputFingerprint,
      },
      verdict: "pending",
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      cancelledAt: null,
      resumedAt: null,
    };
    await putData(deps, workspaceId, "plan_executions", executionId, execution);
    await deps.audit(ctx, "plan_execution.launched", "plan_execution", executionId, {
      planId,
      planRevision: plan.revision,
      parentExecutionId: opts.parentExecutionId ?? null,
      runIds: createdRuns,
      inputFingerprint: validation.plan.inputFingerprint,
      ...(installationRef ? { installationId: installationRef.id } : {}),
    });
    const enriched = await enrichExecution(deps, workspaceId, { ...execution, id: executionId });
    return { code: 202, payload: { execution: enriched, executionId, id: executionId, status: "queued" } };
  };

  app.post("/api/workspaces/:workspaceId/plan-executions", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const result = await launchExecution(request, workspaceId, ctx, bodyOf(request));
    return reply.code(result.code).send(result.payload);
  });

  app.get("/api/workspaces/:workspaceId/plan-executions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    let executions = await listData(deps, workspaceId, "plan_executions");
    if (typeof query.plan === "string") executions = executions.filter((execution) => execution.planId === query.plan);
    const limit = Math.max(1, Math.min(200, Number(query.limit ?? 50) || 50));
    executions.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    const enriched = await Promise.all(executions.slice(0, limit).map((execution) => enrichExecution(deps, workspaceId, execution)));
    if (typeof query.status === "string") return { executions: enriched.filter((execution) => execution.status === query.status) };
    return { executions: enriched };
  });

  app.get("/api/workspaces/:workspaceId/plan-executions/:executionId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const executionId = String(getParams(request).executionId ?? "");
    const execution = await getData(deps, workspaceId, "plan_executions", executionId);
    if (!execution) throw notFound("Plan execution");
    return { execution: await enrichExecution(deps, workspaceId, execution) };
  });

  app.post("/api/workspaces/:workspaceId/plan-executions/:executionId/cancel", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const executionId = String(getParams(request).executionId ?? "");
    const existing = await getData(deps, workspaceId, "plan_executions", executionId);
    if (!existing) throw notFound("Plan execution");
    const live = await enrichExecution(deps, workspaceId, existing);
    if (live.status === "completed") throw conflict("EXECUTION_COMPLETED", "Completed executions cannot be cancelled");
    const runIds = Array.isArray(existing.runIds) ? (existing.runIds as string[]) : [];
    for (const runId of runIds) {
      const run = await deps.store.getRun(workspaceId, runId);
      if (run && (run.status === "queued" || run.status === "running")) await deps.store.cancelRun(workspaceId, runId);
    }
    const timestamp = nowIso();
    const updated = { ...existing, status: "cancelled", cancelledAt: existing.cancelledAt ?? timestamp, updatedAt: timestamp };
    await putData(deps, workspaceId, "plan_executions", executionId, updated);
    await deps.audit(ctx, "plan_execution.cancelled", "plan_execution", executionId, { reason: typeof bodyOf(request).reason === "string" ? bodyOf(request).reason : undefined });
    return { execution: await enrichExecution(deps, workspaceId, updated) };
  });

  app.post("/api/workspaces/:workspaceId/plan-executions/:executionId/resume", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const executionId = String(getParams(request).executionId ?? "");
    const existing = await getData(deps, workspaceId, "plan_executions", executionId);
    if (!existing) throw notFound("Plan execution");
    const live = await enrichExecution(deps, workspaceId, existing);
    if (live.status === "completed") throw conflict("EXECUTION_COMPLETED", "Execution is already completed");
    if (live.status === "cancelled") throw conflict("EXECUTION_CANCELLED", "Cancelled executions cannot be resumed; create a new linked rerun instead");
    if (live.status === "failed") throw conflict("EXECUTION_FAILED", "Failed executions require a new linked rerun so uncertain writes are not repeated");
    const timestamp = nowIso();
    const updated = { ...existing, status: "queued", resumedAt: timestamp, updatedAt: timestamp };
    await putData(deps, workspaceId, "plan_executions", executionId, updated);
    await deps.audit(ctx, "plan_execution.resumed", "plan_execution", executionId, { existingRunIds: existing.runIds });
    return { execution: await enrichExecution(deps, workspaceId, updated), resumed: true };
  });

  app.post("/api/workspaces/:workspaceId/plan-executions/:executionId/rerun", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const executionId = String(getParams(request).executionId ?? "");
    const existing = await getData(deps, workspaceId, "plan_executions", executionId);
    if (!existing) throw notFound("Plan execution");
    const body = bodyOf(request);
    const result = await launchExecution(request, workspaceId, ctx, { ...body, planId: body.planId ?? existing.planId }, { parentExecutionId: executionId });
    const payload = result.payload;
    const newExecution = payload.execution as Record<string, unknown> | undefined;
    if (newExecution && typeof newExecution.id === "string" && newExecution.id !== executionId) {
      await deps.audit(ctx, "plan_execution.rerun_created", "plan_execution", newExecution.id, { parentExecutionId: executionId });
    }
    return reply.code(result.code).send({ ...payload, parentExecutionId: executionId });
  });
}
