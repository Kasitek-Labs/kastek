import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  EvaluationEnvironmentError,
  archiveEvaluationEnvironment,
  evaluationEnvironmentContentHash,
  listEvaluationEnvironmentRevisions,
  loadHostBindings,
  loadHostCapabilities,
  normalizeEvaluationEnvironmentDefinition,
  saveEvaluationEnvironment,
} from "@kasitek/evals-core";
import type {
  EvaluationEnvironmentDefinition,
  EvaluationEnvironmentHostBinding,
  EvaluationEnvironmentRecord,
  EvaluationHostCapability,
} from "@kasitek/evals-contracts";
import { badRequest, conflict, notFound, SpectraError } from "../errors.js";
import { SpectraEvalStoreView } from "../environment-store.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  getParams,
  getQuery,
  workspaceParam,
} from "./util.js";

function mapEnvironmentError(error: unknown): never {
  if (error instanceof EvaluationEnvironmentError) {
    if (error.code === "ENVIRONMENT_NOT_FOUND") throw notFound("Evaluation environment");
    if (error.code === "ENVIRONMENT_REVISION_CONFLICT") throw conflict(error.code, error.message);
    if (error.code === "ENVIRONMENT_WORKSPACE_MISMATCH") throw notFound("Evaluation environment");
    throw badRequest(error.message, error.code);
  }
  throw error;
}

function envStore(deps: WorkflowDeps, workspaceId: string): SpectraEvalStoreView {
  return new SpectraEvalStoreView(deps.store, workspaceId);
}

function environmentIdFromName(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
  return `${slug || "environment"}-${randomUUID().slice(0, 8)}`;
}

function rawDefinition(body: Record<string, unknown>, id: string): Record<string, unknown> {
  if (body.definition && typeof body.definition === "object" && !Array.isArray(body.definition)) {
    return { ...(body.definition as Record<string, unknown>), id };
  }
  const {
    expectedRevision: _expectedRevision,
    note: _note,
    status: _status,
    id: _id,
    definition: _definition,
    ...rest
  } = body;
  return { ...rest, id };
}

function capabilityFor(
  capabilities: EvaluationHostCapability[],
  definition: EvaluationEnvironmentDefinition,
  runnerId?: string,
): { capability?: EvaluationHostCapability; blockers: string[]; warnings: string[] } {
  const blockers: string[] = [];
  const warnings: string[] = [];
  const compatible = capabilities.filter(
    (capability) =>
      capability.available &&
      capability.lifecycles.includes(definition.lifecycle) &&
      capability.adapters.includes(definition.adapter.id),
  );
  let capability: EvaluationHostCapability | undefined;
  if (runnerId) {
    capability = capabilities.find((entry) => entry.runnerId === runnerId);
    if (!capability) blockers.push(`runner_not_found: runner ${runnerId} is not declared for this workspace`);
  } else if (compatible.length === 1) {
    capability = compatible[0];
  } else if (compatible.length === 0) {
    blockers.push(`runner_not_found: no available runner supports lifecycle ${definition.lifecycle} and adapter ${definition.adapter.id}`);
  } else {
    blockers.push("runner_ambiguous: multiple compatible runners are declared; pin environment.runnerId or a host binding");
  }
  if (capability) {
    if (!capability.available) blockers.push(`runner_unavailable: runner ${capability.runnerId} is unavailable`);
    if (!capability.lifecycles.includes(definition.lifecycle)) {
      blockers.push(`lifecycle_unsupported: runner ${capability.runnerId} does not support ${definition.lifecycle}`);
    }
    if (!capability.adapters.includes(definition.adapter.id)) {
      blockers.push(`adapter_incompatible: runner ${capability.runnerId} does not support adapter ${definition.adapter.id}`);
    }
    if (definition.lifecycle === "persistent" && !(capability.resetModes ?? []).includes("verified-reset")) {
      blockers.push("reset_unsupported: persistent environments require verified-reset support");
    }
    if (definition.runtimeDigest && capability.approvedImages?.length && !capability.approvedImages.includes(definition.runtimeDigest)) {
      blockers.push(`runtime_digest_unapproved: runtime digest ${definition.runtimeDigest} is not approved on runner ${capability.runnerId}`);
    }
    if (definition.runtimeRef && capability.approvedRuntimeRefs?.length && !capability.approvedRuntimeRefs.includes(definition.runtimeRef)) {
      blockers.push(`runtime_ref_unapproved: runtime reference ${definition.runtimeRef} is not approved on runner ${capability.runnerId}`);
    }
    if (definition.lifecycle !== "connected" && capability.placement === "managed") {
      warnings.push("managed placement requires an approved runtime image pin and isolated lease for every trial");
    }
  }
  return { ...(capability ? { capability } : {}), blockers, warnings };
}

async function preflightEnvironment(
  deps: WorkflowDeps,
  workspaceId: string,
  record: EvaluationEnvironmentRecord,
): Promise<Record<string, unknown>> {
  let definition: EvaluationEnvironmentDefinition;
  try {
    definition = normalizeEvaluationEnvironmentDefinition(record.definition, { workspaceId });
  } catch (error) {
    mapEnvironmentError(error);
  }
  const blockers: string[] = [];
  const warnings: string[] = [];
  if (record.workspaceId !== workspaceId) blockers.push("environment_workspace_mismatch: environment belongs to another workspace");
  if (record.status === "archived") blockers.push("environment_archived: archived environments cannot be launched");
  if (record.status === "draft") blockers.push("environment_not_published: publish a revision before launch");
  const expectedHash = evaluationEnvironmentContentHash(definition);
  if (expectedHash !== record.contentHash) {
    warnings.push("environment_content_hash_mismatch: saved content hash does not match normalized definition");
  }
  const [capabilities, bindings] = await Promise.all([
    loadHostCapabilities().catch(() => [] as EvaluationHostCapability[]),
    loadHostBindings().catch(() => [] as EvaluationEnvironmentHostBinding[]),
  ]);
  const scopedCapabilities = capabilities
    .filter((capability) => !capability.workspaceId || capability.workspaceId === workspaceId)
    .sort((a, b) => a.runnerId.localeCompare(b.runnerId));
  const bindingsForEnv = bindings.filter(
    (binding) =>
      binding.environmentId === record.id &&
      (binding.environmentRevision === undefined || binding.environmentRevision === record.revision),
  );
  if (bindingsForEnv.length > 1) blockers.push("host_binding_ambiguous: multiple host bindings match this environment revision");
  const binding = bindingsForEnv[0];
  if (binding?.approved === false) blockers.push("host_binding_unapproved: host binding is not approved");
  const compatibility = capabilityFor(scopedCapabilities, definition, binding?.runnerId);
  blockers.push(...compatibility.blockers);
  warnings.push(...compatibility.warnings);
  if (definition.lifecycle === "connected" && definition.connectionRef) {
    const connection = await envStore(deps, workspaceId).getWorkspaceConnection(definition.connectionRef);
    if (!connection) {
      blockers.push(`connection_not_found: workspace connection ${definition.connectionRef} does not exist`);
    } else {
      if (connection.status !== "active") blockers.push(`connection_unavailable: connection ${connection.id} is ${connection.status}`);
      if (connection.kind !== "agent-server") blockers.push(`connection_kind_mismatch: connection ${connection.id} is ${connection.kind}, expected agent-server`);
      if (connection.health.status !== "ok") blockers.push(`connection_unhealthy: connection ${connection.id} has not passed a health check`);
    }
  }
  return {
    ok: blockers.length === 0,
    environment: record,
    definition,
    runner: compatibility.capability
      ? { runnerId: compatibility.capability.runnerId, placement: compatibility.capability.placement }
      : null,
    capabilities: scopedCapabilities,
    ...(binding ? { binding } : {}),
    revisions: await listEvaluationEnvironmentRevisions(envStore(deps, workspaceId) as any, record.id),
    blockers,
    warnings,
    provisioning: false,
  };
}

export function registerEnvironmentRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/workspaces/:workspaceId/environments", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const includeArchived = query.includeArchived === "1" || query.includeArchived === "true";
    const view = envStore(deps, workspaceId);
    const environments = await view.listEvaluationEnvironments({
      workspaceId,
      includeArchived,
      ...(typeof query.status === "string" && ["draft", "published", "archived"].includes(query.status)
        ? { status: query.status as EvaluationEnvironmentRecord["status"] }
        : {}),
    });
    return { environments };
  });

  app.post("/api/workspaces/:workspaceId/environments", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const raw = body.definition && typeof body.definition === "object" && !Array.isArray(body.definition)
      ? (body.definition as Record<string, unknown>)
      : body;
    const name = typeof raw.name === "string" ? raw.name : "";
    const id = typeof body.id === "string" && body.id.trim()
      ? body.id.trim()
      : typeof raw.id === "string" && raw.id.trim()
        ? raw.id.trim()
        : environmentIdFromName(name);
    const source = rawDefinition(body, id);
    const existing = await deps.store.getWorkflow(workspaceId, "environments", id);
    if (existing) throw conflict("ENVIRONMENT_EXISTS", `Evaluation environment ${id} already exists; update it to create a new revision`);
    let result: Awaited<ReturnType<typeof saveEvaluationEnvironment>>;
    try {
      result = await saveEvaluationEnvironment(envStore(deps, workspaceId) as any, source, {
        workspaceId,
        actor: ctx.account.id,
        ...(typeof body.note === "string" ? { note: body.note } : {}),
        ...(body.status === "draft" || body.status === "published" ? { status: body.status } : {}),
      });
    } catch (error) {
      mapEnvironmentError(error);
    }
    await deps.audit(ctx, "environment.created", "environment", result.record.id, {
      revision: result.record.revision,
      lifecycle: result.record.definition.lifecycle,
      adapter: result.record.definition.adapter.id,
    });
    return reply.code(201).send({ environment: result.record, createdRevision: result.createdRevision });
  });

  app.get("/api/workspaces/:workspaceId/environments/:environmentId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const environmentId = String(getParams(request).environmentId ?? "");
    const view = envStore(deps, workspaceId);
    const raw = request.query && typeof request.query === "object" ? (request.query as Record<string, unknown>) : {};
    const revision = raw.revision !== undefined ? Number(raw.revision) : undefined;
    if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) throw badRequest("revision must be a positive integer");
    const environment = await view.getEvaluationEnvironment(environmentId, revision);
    if (!environment) throw notFound("Evaluation environment");
    const revisions = await view.listEvaluationEnvironmentRevisions(environmentId);
    return { environment, revisions };
  });

  app.put("/api/workspaces/:workspaceId/environments/:environmentId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const environmentId = String(getParams(request).environmentId ?? "");
    const body = bodyOf(request);
    const view = envStore(deps, workspaceId);
    const existing = await view.getEvaluationEnvironment(environmentId);
    if (!existing) throw notFound("Evaluation environment");
    if (existing.workspaceId !== workspaceId) throw notFound("Evaluation environment");
    if (existing.status === "archived") throw conflict("ENVIRONMENT_ARCHIVED", "Evaluation environments are archived and cannot be revived; create a new environment id");
    const source = rawDefinition(body, environmentId);
    const expectedRevision = body.expectedRevision !== undefined ? Number(body.expectedRevision) : undefined;
    if (expectedRevision !== undefined && (!Number.isInteger(expectedRevision) || expectedRevision < 1)) {
      throw badRequest("expectedRevision must be a positive integer");
    }
    let result: Awaited<ReturnType<typeof saveEvaluationEnvironment>>;
    try {
      result = await saveEvaluationEnvironment(view as any, source, {
        workspaceId,
        actor: ctx.account.id,
        ...(typeof body.note === "string" ? { note: body.note } : {}),
        ...(body.status === "draft" || body.status === "published" ? { status: body.status } : {}),
        ...(expectedRevision !== undefined ? { expectedRevision } : {}),
      });
    } catch (error) {
      mapEnvironmentError(error);
    }
    if (result.createdRevision) {
      await deps.audit(ctx, "environment.updated", "environment", environmentId, {
        revision: result.record.revision,
        lifecycle: result.record.definition.lifecycle,
        adapter: result.record.definition.adapter.id,
      });
    }
    return { environment: result.record, createdRevision: result.createdRevision };
  });

  app.get("/api/workspaces/:workspaceId/environments/:environmentId/revisions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const environmentId = String(getParams(request).environmentId ?? "");
    const view = envStore(deps, workspaceId);
    const revisions = await view.listEvaluationEnvironmentRevisions(environmentId);
    if (revisions.length === 0) throw notFound("Evaluation environment");
    return { revisions };
  });

  app.post("/api/workspaces/:workspaceId/environments/:environmentId/archive", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const environmentId = String(getParams(request).environmentId ?? "");
    const view = envStore(deps, workspaceId);
    const existing = await view.getEvaluationEnvironment(environmentId);
    if (!existing) throw notFound("Evaluation environment");
    if (existing.workspaceId !== workspaceId) throw notFound("Evaluation environment");
    const body = bodyOf(request);
    let archived: EvaluationEnvironmentRecord;
    try {
      archived = await archiveEvaluationEnvironment(view as any, environmentId, {
        workspaceId,
        actor: ctx.account.id,
        ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
      });
    } catch (error) {
      mapEnvironmentError(error);
    }
    await deps.audit(ctx, "environment.archived", "environment", environmentId, { revision: archived.revision });
    return { environment: archived };
  });

  const previewHandler = async (request: FastifyRequest) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const environmentId = String(getParams(request).environmentId ?? "");
    const view = envStore(deps, workspaceId);
    const body = request.method === "POST" ? bodyOf(request) : {};
    const query = getQuery(request);
    const revision = body.revision !== undefined ? Number(body.revision) : query.revision !== undefined ? Number(query.revision) : undefined;
    if (revision !== undefined && (!Number.isInteger(revision) || revision < 1)) throw badRequest("revision must be a positive integer");
    const record = await view.getEvaluationEnvironment(environmentId, revision);
    if (!record) throw notFound("Evaluation environment");
    return { preview: await preflightEnvironment(deps, workspaceId, record) };
  };
  app.get("/api/workspaces/:workspaceId/environments/:environmentId/preview", previewHandler);
  app.post("/api/workspaces/:workspaceId/environments/:environmentId/preview", previewHandler);
  app.get("/api/workspaces/:workspaceId/environments/:environmentId/preflight", previewHandler);
  app.post("/api/workspaces/:workspaceId/environments/:environmentId/preflight", previewHandler);

  app.get("/api/workspaces/:workspaceId/environment-leases", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const leases = await envStore(deps, workspaceId).listEnvironmentLeases({
      workspaceId,
      ...(typeof query.executionId === "string" ? { executionId: query.executionId } : {}),
      ...(typeof query.environmentId === "string" ? {} : {}),
      ...(typeof query.status === "string" && ["reserved", "preparing", "ready", "invoking", "evidence", "releasing", "released", "failed"].includes(query.status)
        ? { phase: query.status as any }
        : {}),
      ...(typeof query.limit === "string" ? { limit: Math.max(1, Math.min(200, Number(query.limit) || 50)) } : { limit: 100 }),
    });
    const filtered = typeof query.environmentId === "string" ? leases.filter((lease) => lease.environmentId === query.environmentId) : leases;
    return { leases: filtered };
  });

  app.get("/api/workspaces/:workspaceId/environment-leases/:leaseId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const leaseId = String(getParams(request).leaseId ?? "");
    const lease = await envStore(deps, workspaceId).getEnvironmentLease(leaseId);
    if (!lease) throw notFound("Environment lease");
    return { lease };
  });

  app.get("/api/workspaces/:workspaceId/environment-quarantines", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const quarantines = await envStore(deps, workspaceId).listEnvironmentQuarantines({
      workspaceId,
      ...(typeof query.status === "string" && (query.status === "active" || query.status === "released") ? { status: query.status } : {}),
      limit: 100,
    });
    return { quarantines };
  });
}
