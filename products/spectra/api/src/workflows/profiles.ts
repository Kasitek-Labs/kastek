import { createHash } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sha256Json } from "@kasitek/evals-host";
import { normalizeAgnoProfileConfig } from "../agno.js";
import { badRequest, conflict, notFound } from "../errors.js";
import {
  type WorkflowDeps,
  arrayOfStrings,
  asRecord,
  bodyOf,
  clone,
  delData,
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

const SECRET_KEY = /^(api[-_]?key|secret|client[-_]?secret|password|access[-_]?token|refresh[-_]?token|bearer|authorization|credential|credentials|private[-_]?key|token)$/i;
const MAX_PROFILE_DOCUMENT_BYTES = 50 * 1024 * 1024;
const DOCUMENT_MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

function profileDocumentFilename(value: unknown): string {
  if (typeof value !== "string") return "";
  const base = value.split(/[\\/]/).pop()?.trim() ?? "";
  if (!base || base.length > 255 || /[\u0000-\u001f\u007f]/.test(base)) return "";
  return base;
}

function profileDocumentMimeType(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) return "application/octet-stream";
  const mimeType = value.trim();
  if (mimeType.length > 200 || !DOCUMENT_MIME_TYPE.test(mimeType)) return "";
  return mimeType;
}

function findSecretKey(value: unknown, path = "draft"): string | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const found = findSecretKey(value[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (SECRET_KEY.test(key)) return `${path}.${key}`;
    const found = findSecretKey(nested, `${path}.${key}`);
    if (found) return found;
  }
  return null;
}

function validateToolBindings(
  value: unknown,
  toolConfigIds: string[] | undefined,
  issues: Array<{ path: string; message: string }>,
): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) {
    issues.push({ path: "toolBindings", message: "toolBindings must be an array of verified destination bindings" });
    return [];
  }
  if (value.length > 128) {
    issues.push({ path: "toolBindings", message: "toolBindings has too many entries" });
    return [];
  }
  if (value.length > 0 && !toolConfigIds) {
    issues.push({ path: "toolConfigIds", message: "toolConfigIds is required when toolBindings are declared" });
  }
  const allowedKeys = new Set([
    "toolConfigId",
    "destinationToolId",
    "destinationFingerprint",
    "state",
    "previousDestinationToolId",
    "previousDestinationFingerprint",
    "switchedRevision",
    "mappedAt",
  ]);
  const out: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  const requiredString = (raw: Record<string, unknown>, key: string, path: string, max = 512): string | undefined => {
    const field = raw[key];
    if (typeof field !== "string" || !field.trim()) {
      issues.push({ path, message: `${key} must be a non-empty string` });
      return undefined;
    }
    const trimmed = field.trim();
    if (trimmed.length > max) {
      issues.push({ path, message: `${key} is too long` });
      return undefined;
    }
    return trimmed;
  };
  value.forEach((entry, index) => {
    const path = `toolBindings[${index}]`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      issues.push({ path, message: "Tool binding must be an object" });
      return;
    }
    const raw = entry as Record<string, unknown>;
    for (const key of Object.keys(raw)) {
      if (!allowedKeys.has(key)) issues.push({ path: `${path}.${key}`, message: `Unknown tool binding field "${key}"` });
    }
    const toolConfigId = requiredString(raw, "toolConfigId", `${path}.toolConfigId`, 200);
    const destinationToolId = requiredString(raw, "destinationToolId", `${path}.destinationToolId`, 512);
    const destinationFingerprint = requiredString(raw, "destinationFingerprint", `${path}.destinationFingerprint`, 4096);
    const state = raw.state;
    if (state !== "verified" && state !== "switched") {
      issues.push({ path: `${path}.state`, message: 'state must be "verified" or "switched"' });
    }
    let previousDestinationToolId: string | undefined;
    if (raw.previousDestinationToolId !== undefined) {
      previousDestinationToolId = requiredString(raw, "previousDestinationToolId", `${path}.previousDestinationToolId`, 512);
    }
    let previousDestinationFingerprint: string | undefined;
    if (raw.previousDestinationFingerprint !== undefined) {
      previousDestinationFingerprint = requiredString(raw, "previousDestinationFingerprint", `${path}.previousDestinationFingerprint`, 4096);
    }
    let switchedRevision: number | undefined;
    if (raw.switchedRevision !== undefined) {
      if (typeof raw.switchedRevision !== "number" || !Number.isInteger(raw.switchedRevision) || raw.switchedRevision < 1) {
        issues.push({ path: `${path}.switchedRevision`, message: "switchedRevision must be a positive integer" });
      } else {
        switchedRevision = raw.switchedRevision;
      }
    }
    let mappedAt: string | undefined;
    if (raw.mappedAt !== undefined) {
      mappedAt = requiredString(raw, "mappedAt", `${path}.mappedAt`, 64);
    }
    if (state === "switched" && (!previousDestinationToolId || !previousDestinationFingerprint)) {
      issues.push({
        path,
        message: "Switched bindings require previousDestinationToolId and previousDestinationFingerprint",
      });
    }
    if (toolConfigId) {
      if (seen.has(toolConfigId)) {
        issues.push({ path: `${path}.toolConfigId`, message: `Duplicate tool binding for ${toolConfigId}` });
      }
      seen.add(toolConfigId);
      if (toolConfigIds && !toolConfigIds.includes(toolConfigId)) {
        issues.push({ path: `${path}.toolConfigId`, message: `toolConfigId ${toolConfigId} must be listed in toolConfigIds` });
      }
    }
    if (toolConfigId && destinationToolId && destinationFingerprint && (state === "verified" || state === "switched")) {
      out.push({
        toolConfigId,
        destinationToolId,
        destinationFingerprint,
        state,
        ...(previousDestinationToolId ? { previousDestinationToolId } : {}),
        ...(previousDestinationFingerprint ? { previousDestinationFingerprint } : {}),
        ...(switchedRevision !== undefined ? { switchedRevision } : {}),
        ...(mappedAt ? { mappedAt } : {}),
      });
    }
  });
  return out;
}

export interface ProfileValidation {
  ok: boolean;
  issues: Array<{ path: string; message: string }>;
  draft: Record<string, unknown>;
}

function validateProfileShape(raw: unknown, workspaceId: string, deps: WorkflowDeps): ProfileValidation {
  const issues: Array<{ path: string; message: string }> = [];
  const input = asRecord(raw);
  const draft: Record<string, unknown> = {};
  const secretPath = findSecretKey(input);
  if (secretPath) {
    issues.push({ path: secretPath, message: "Secrets must not be exported or stored in agent profiles; use workspace secret references instead" });
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (name) draft.name = name.slice(0, 160);
  else issues.push({ path: "name", message: "Profile name is required" });
  if (input.runtimeKind !== undefined) {
    if (input.runtimeKind !== "nexus" && input.runtimeKind !== "agno") {
      issues.push({ path: "runtimeKind", message: "runtimeKind must be nexus or agno" });
    } else draft.runtimeKind = input.runtimeKind;
  } else draft.runtimeKind = "nexus";
  if (input.credentialSlots !== undefined) {
    if (!Array.isArray(input.credentialSlots)) {
      issues.push({ path: "credentialSlots", message: "credentialSlots must be an array of credential slot declarations" });
    } else {
      const slots: Array<Record<string, unknown>> = [];
      const seenSlots = new Set<string>();
      input.credentialSlots.forEach((rawSlot, index) => {
        if (!rawSlot || typeof rawSlot !== "object" || Array.isArray(rawSlot)) {
          issues.push({ path: `credentialSlots[${index}]`, message: "Credential slot must be an object" });
          return;
        }
        const slot = rawSlot as Record<string, unknown>;
        const allowedKeys = new Set(["name", "target", "required", "description"]);
        for (const key of Object.keys(slot)) {
          if (!allowedKeys.has(key)) {
            issues.push({ path: `credentialSlots[${index}].${key}`, message: "Only name, target, required and description are allowed on credential slots" });
          }
        }
        const slotName = typeof slot.name === "string" ? slot.name.trim() : "";
        const target = typeof slot.target === "string" ? slot.target.trim() : "";
        if (!slotName) issues.push({ path: `credentialSlots[${index}].name`, message: "Credential slot name is required" });
        else if (seenSlots.has(slotName)) issues.push({ path: `credentialSlots[${index}].name`, message: `Duplicate credential slot ${slotName}` });
        if (!target) issues.push({ path: `credentialSlots[${index}].target`, message: "Credential slot target path is required" });
        if (slot.required !== undefined && typeof slot.required !== "boolean") {
          issues.push({ path: `credentialSlots[${index}].required`, message: "required must be a boolean" });
        }
        if (slot.description !== undefined && typeof slot.description !== "string") {
          issues.push({ path: `credentialSlots[${index}].description`, message: "description must be a string" });
        }
        if (slotName) seenSlots.add(slotName);
        if (slotName && target) {
          slots.push({
            name: slotName.slice(0, 80),
            target: target.slice(0, 400),
            ...(slot.required === true ? { required: true } : {}),
            ...(typeof slot.description === "string" && slot.description.trim() ? { description: slot.description.trim().slice(0, 400) } : {}),
          });
        }
      });
      draft.credentialSlots = slots;
    }
  }
  if (input.description !== undefined) {
    if (typeof input.description !== "string") issues.push({ path: "description", message: "Description must be a string" });
    else draft.description = input.description.slice(0, 4000);
  }
  if (input.instructions !== undefined || input.systemPrompt !== undefined) {
    const value = input.instructions ?? input.systemPrompt;
    if (typeof value !== "string") issues.push({ path: "instructions", message: "Instructions must be a string" });
    else draft.instructions = value.slice(0, 100_000);
  }
  if (input.model !== undefined && input.model !== null) {
    if (typeof input.model === "string") {
      if (!input.model.trim()) issues.push({ path: "model", message: "Model must not be empty" });
      else draft.model = { model: input.model.trim().slice(0, 200) };
    } else if (typeof input.model === "object" && !Array.isArray(input.model)) {
      const model = input.model as Record<string, unknown>;
      const next: Record<string, unknown> = {};
      if (model.provider !== undefined) {
        if (typeof model.provider !== "string" || !model.provider.trim()) issues.push({ path: "model.provider", message: "Model provider must be a non-empty string" });
        else next.provider = model.provider.trim().slice(0, 120);
      }
      if (model.model !== undefined) {
        if (typeof model.model !== "string" || !model.model.trim()) issues.push({ path: "model.model", message: "Model name must be a non-empty string" });
        else next.model = model.model.trim().slice(0, 200);
      }
      if (model.baseUrl !== undefined) {
        const value = typeof model.baseUrl === "string" ? model.baseUrl.trim() : "";
        let valid = false;
        try {
          const url = new URL(value);
          valid = url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
        } catch {
          valid = false;
        }
        if (!valid) issues.push({ path: "model.baseUrl", message: "Model baseUrl must be an HTTPS URL (loopback HTTP is allowed only for local development)" });
        else next.baseUrl = value;
      }
      if (model.temperature !== undefined) {
        if (typeof model.temperature !== "number" || model.temperature < 0 || model.temperature > 2) {
          issues.push({ path: "model.temperature", message: "Temperature must be a number between 0 and 2" });
        } else next.temperature = model.temperature;
      }
      draft.model = next;
    } else {
      issues.push({ path: "model", message: "Model must be a string or configuration object" });
    }
  }
  if (input.targetId !== undefined && input.targetId !== null && input.targetId !== "") {
    if (typeof input.targetId !== "string") issues.push({ path: "targetId", message: "targetId must be a string" });
    else draft.targetId = input.targetId;
  }
  const runtimeKind = draft.runtimeKind === "agno" ? "agno" : "nexus";
  if (input.toolRefs !== undefined) {
    try {
      const refs = arrayOfStrings(input.toolRefs, "toolRefs", { max: 128 });
      if (refs?.some((ref) => ref.length > 200)) issues.push({ path: "toolRefs", message: "toolRefs contains an entry that is too long" });
      else if (refs) draft.toolRefs = refs;
    } catch (error) {
      issues.push({ path: "toolRefs", message: error instanceof Error ? error.message : "Invalid toolRefs" });
    }
  }
  if (input.toolCatalogueIds !== undefined) {
    try {
      const ids = arrayOfStrings(input.toolCatalogueIds, "toolCatalogueIds", { max: 128 });
      if (ids?.some((id) => id.length > 200)) issues.push({ path: "toolCatalogueIds", message: "toolCatalogueIds contains an entry that is too long" });
      else if (ids) draft.toolCatalogueIds = ids;
    } catch (error) {
      issues.push({ path: "toolCatalogueIds", message: error instanceof Error ? error.message : "Invalid toolCatalogueIds" });
    }
  }
  let declaredToolConfigIds: string[] | undefined;
  if (input.toolConfigIds !== undefined) {
    try {
      const ids = arrayOfStrings(input.toolConfigIds, "toolConfigIds", { max: 128 });
      if (ids?.some((id) => id.length > 200)) issues.push({ path: "toolConfigIds", message: "toolConfigIds contains an entry that is too long" });
      else if (ids) {
        declaredToolConfigIds = ids;
        draft.toolConfigIds = ids;
      }
    } catch (error) {
      issues.push({ path: "toolConfigIds", message: error instanceof Error ? error.message : "Invalid toolConfigIds" });
    }
  }
  if (input.toolBindings !== undefined) {
    const bindings = validateToolBindings(input.toolBindings, declaredToolConfigIds, issues);
    draft.toolBindings = bindings;
  }
  if (input.tools !== undefined) {
    if (runtimeKind === "agno") {
      if (!Array.isArray(input.tools)) issues.push({ path: "tools", message: "Agno tools must be an array of tool definitions" });
      else draft.tools = input.tools;
    } else {
      try {
        draft.tools = arrayOfStrings(input.tools, "tools", { max: 64 });
      } catch (error) {
        issues.push({ path: "tools", message: error instanceof Error ? error.message : "Invalid tools" });
      }
    }
  }
  if (input.builtinTools !== undefined) {
    try {
      draft.builtinTools = arrayOfStrings(input.builtinTools, "builtinTools", { max: 64 });
    } catch (error) {
      issues.push({ path: "builtinTools", message: error instanceof Error ? error.message : "Invalid builtinTools" });
    }
  }
  if (input.knowledgeBases !== undefined) {
    if (!Array.isArray(input.knowledgeBases)) {
      issues.push({ path: "knowledgeBases", message: "knowledgeBases must be an array" });
    } else {
      const bases: Array<Record<string, unknown>> = [];
      const seenNames = new Set<string>();
      input.knowledgeBases.forEach((rawBase, index) => {
        const path = `knowledgeBases[${index}]`;
        if (!rawBase || typeof rawBase !== "object" || Array.isArray(rawBase)) {
          issues.push({ path, message: "Knowledge base must be an object" });
          return;
        }
        const base = rawBase as Record<string, unknown>;
        const baseName = typeof base.name === "string" ? base.name.trim() : "";
        if (!baseName) {
          issues.push({ path: `${path}.name`, message: "Knowledge base name is required" });
          return;
        }
        if (baseName.length > 200) issues.push({ path: `${path}.name`, message: "Knowledge base name is too long" });
        const normalized = baseName.toLowerCase();
        if (seenNames.has(normalized)) issues.push({ path: `${path}.name`, message: `Duplicate knowledge base ${baseName}` });
        else seenNames.add(normalized);
        if (base.description !== undefined && typeof base.description !== "string") {
          issues.push({ path: `${path}.description`, message: "Description must be a string" });
        }
        const baseDescription = typeof base.description === "string" ? base.description.trim() : "";
        const citationMode =
          base.citationMode === "none" ||
          base.citationMode === "document" ||
          base.citationMode === "link" ||
          base.citationMode === "detailed"
            ? base.citationMode
            : undefined;
        if (base.citationMode !== undefined && !citationMode) {
          issues.push({ path: `${path}.citationMode`, message: "citationMode must be none, document, link or detailed" });
        }
        const documents: Array<Record<string, unknown>> = [];
        if (base.documents !== undefined) {
          if (!Array.isArray(base.documents)) {
            issues.push({ path: `${path}.documents`, message: "documents must be an array of stored document references" });
          } else {
            base.documents.forEach((rawDoc, docIndex) => {
              const docPath = `${path}.documents[${docIndex}]`;
              if (!rawDoc || typeof rawDoc !== "object" || Array.isArray(rawDoc)) {
                issues.push({ path: docPath, message: "Document must be a stored document reference" });
                return;
              }
              const doc = rawDoc as Record<string, unknown>;
              const docName = typeof doc.name === "string" ? doc.name : "";
              const sha256 = typeof doc.sha256 === "string" ? doc.sha256 : "";
              const sizeBytes = typeof doc.sizeBytes === "number" ? doc.sizeBytes : Number.NaN;
              const mimeType = typeof doc.mimeType === "string" ? doc.mimeType : "";
              const artifactKey = typeof doc.artifactKey === "string" ? doc.artifactKey : "";
              if (
                !docName ||
                !/^[a-f0-9]{64}$/i.test(sha256) ||
                !Number.isFinite(sizeBytes) ||
                sizeBytes < 0 ||
                !mimeType ||
                !artifactKey
              ) {
                issues.push({ path: docPath, message: "Document is not a valid stored document reference" });
                return;
              }
              documents.push({ name: docName, sha256: sha256.toLowerCase(), sizeBytes, mimeType, artifactKey });
            });
          }
        }
        bases.push({
          name: baseName,
          ...(baseDescription ? { description: baseDescription } : {}),
          ...(citationMode ? { citationMode } : {}),
          documents,
        });
      });
      draft.knowledgeBases = bases;
    }
  }
  for (const key of ["mcpServers", "memory"] as const) {
    if (input[key] !== undefined) draft[key] = input[key];
  }
  if (input.bindings !== undefined) {
    if (!input.bindings || typeof input.bindings !== "object" || Array.isArray(input.bindings)) {
      issues.push({ path: "bindings", message: "Bindings must be an object" });
    } else {
      const bindings: Record<string, string> = {};
      for (const [key, value] of Object.entries(input.bindings as Record<string, unknown>)) {
        if (typeof value !== "string") issues.push({ path: `bindings.${key}`, message: "Binding values must be strings" });
        else bindings[key] = value.slice(0, 500);
      }
      draft.bindings = bindings;
    }
  }
  if (input.metadata !== undefined) {
    if (!input.metadata || typeof input.metadata !== "object" || Array.isArray(input.metadata)) {
      issues.push({ path: "metadata", message: "Metadata must be an object" });
    } else draft.metadata = input.metadata;
  }
  for (const key of ["suiteId", "evalSuite"]) {
    if (typeof input[key] === "string" && input[key]) draft[key] = input[key];
  }
  if (runtimeKind === "agno") {
    try {
      const normalized = normalizeAgnoProfileConfig({ ...input, runtimeKind: "agno" });
      draft.instructions = normalized.instructions;
      draft.model = normalized.model;
      draft.tools = normalized.tools;
      draft.mcpServers = normalized.mcpServers;
      if (normalized.memory) draft.memory = normalized.memory;
      if (normalized.metadata) draft.metadata = normalized.metadata;
      if (normalized.description !== undefined) draft.description = normalized.description;
    } catch (error) {
      issues.push({ path: "agnoProfile", message: error instanceof Error ? error.message : "Invalid Agno profile" });
    }
  }
  void workspaceId;
  void deps;
  return { ok: issues.length === 0, issues, draft };
}

async function validateProfileForWorkspace(raw: unknown, workspaceId: string, deps: WorkflowDeps): Promise<ProfileValidation> {
  const result = validateProfileShape(raw, workspaceId, deps);
  if (typeof result.draft.targetId === "string") {
    const target = await deps.store.getTarget(workspaceId, result.draft.targetId);
    if (!target) result.issues.push({ path: "targetId", message: "Target does not exist in this workspace" });
  }
  const suiteId = (result.draft.suiteId ?? result.draft.evalSuite) as string | undefined;
  if (suiteId) {
    const suite = await deps.store.getSuite(workspaceId, suiteId);
    if (!suite) result.issues.push({ path: "suiteId", message: "Suite does not exist in this workspace" });
  }
  result.ok = result.issues.length === 0;
  return result;
}

async function enrichProfiles(deps: WorkflowDeps, workspaceId: string, profiles: Array<Record<string, unknown>>): Promise<Array<Record<string, unknown>>> {
  const suites = await deps.store.listSuites(workspaceId);
  const plans = await listData(deps, workspaceId, "plans");
  const executions = await listData(deps, workspaceId, "plan_executions");
  const runs = await deps.store.listRuns(workspaceId, 200);
  return Promise.all(
    profiles.map(async (profile) => {
      const linkedSuiteIds = Array.isArray(profile.linkedSuiteIds) ? (profile.linkedSuiteIds as string[]) : [];
      const linkedSuites = suites.filter((suite) => linkedSuiteIds.includes(suite.id)).map((suite) => ({ id: suite.id, name: suite.name, version: suite.version }));
      const activeBaseline = linkedSuiteIds[0] ? await deps.store.getActiveBaseline(workspaceId, linkedSuiteIds[0]) : null;
      const baseline = activeBaseline && activeBaseline.active !== false ? activeBaseline : null;
      const profileExecutions = executions
        .filter((execution) => asRecord(execution.inputs).profileId === profile.id)
        .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
      const runIds = profileExecutions.flatMap((execution) => (Array.isArray(execution.runIds) ? (execution.runIds as string[]) : []));
      const lastRun = runIds.map((id) => runs.find((run) => run.id === id)).find(Boolean) ?? null;
      const profilePlans = plans.filter((plan) => asRecord(plan.config).profileId === profile.id || plan.profileId === profile.id);
      const currentRevision = Number(profile.currentRevision ?? 0);
      let revisionDraft: Record<string, unknown> | null = null;
      if (currentRevision > 0) {
        const revision = await getData(deps, workspaceId, "profile_revisions", `${profile.id}:${currentRevision}`);
        revisionDraft = revision ? asRecord(revision.draft) : null;
      }
      const draftChecksum = sha256Json(asRecord(profile.draft) as never);
      const latestRevisionChecksum = typeof profile.latestChecksum === "string" ? profile.latestChecksum : null;
      return {
        ...profile,
        linkedSuites,
        baseline,
        baselineStatus: baseline ? "active" : "none",
        lastRun,
        plans: profilePlans.map((plan) => ({ id: plan.id, name: plan.name, status: plan.status, revision: plan.revision })),
        currentRevisionData: revisionDraft,
        hasUnpublishedChanges: currentRevision === 0 || draftChecksum !== latestRevisionChecksum,
      };
    }),
  );
}

export function registerProfileRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.post("/api/workspaces/:workspaceId/profile-documents", { bodyLimit: MAX_PROFILE_DOCUMENT_BYTES }, async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const query = getQuery(request);
    const name = profileDocumentFilename(query.filename);
    if (!name) throw badRequest("filename is required");
    const mimeType = profileDocumentMimeType(query.mimeType);
    if (!mimeType) throw badRequest("mimeType is invalid");
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.byteLength === 0) {
      throw badRequest("Document body must be non-empty binary data");
    }
    if (body.byteLength > MAX_PROFILE_DOCUMENT_BYTES) {
      throw badRequest("Document exceeds the 50 MB limit");
    }
    const stored = await deps.evidenceStore.write(workspaceId, body, mimeType);
    const sha256 = createHash("sha256").update(body).digest("hex");
    const document = {
      name,
      sha256,
      sizeBytes: body.byteLength,
      mimeType,
      artifactKey: stored.storageKey,
    };
    await deps.audit(ctx, "profile.document_uploaded", "profile_document", stored.storageKey, {
      name,
      mimeType,
      sizeBytes: body.byteLength,
    });
    return reply.code(201).send({ document });
  });

  app.get("/api/workspaces/:workspaceId/profiles", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    const includeArchived = query.includeArchived === "1" || query.includeArchived === "true";
    const lifecycle = typeof query.lifecycle === "string" ? query.lifecycle : null;
    const suiteId = typeof query.suiteId === "string" ? query.suiteId : null;
    const planId = typeof query.planId === "string" && query.planId ? query.planId : null;
    const baselineStatus = typeof query.baselineStatus === "string" && query.baselineStatus ? query.baselineStatus : null;
    const q = typeof query.q === "string" ? query.q.trim().toLowerCase() : "";
    let profiles = await listData(deps, workspaceId, "profiles");
    if (!includeArchived) profiles = profiles.filter((profile) => profile.lifecycle !== "archived");
    if (lifecycle) profiles = profiles.filter((profile) => profile.lifecycle === lifecycle);
    if (suiteId) profiles = profiles.filter((profile) => Array.isArray(profile.linkedSuiteIds) && (profile.linkedSuiteIds as string[]).includes(suiteId));
    if (q) {
      profiles = profiles.filter((profile) =>
        [profile.name, profile.id, profile.description].some((value) => typeof value === "string" && value.toLowerCase().includes(q)),
      );
    }
    profiles.sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    let enriched = await enrichProfiles(deps, workspaceId, profiles);
    if (planId) enriched = enriched.filter((profile) => (profile.plans as Array<{ id: string }>).some((plan) => plan.id === planId));
    if (baselineStatus) enriched = enriched.filter((profile) => profile.baselineStatus === baselineStatus);
    return { profiles: enriched };
  });

  app.post("/api/workspaces/:workspaceId/profiles/validate", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const body = bodyOf(request);
    const result = await validateProfileForWorkspace(body.draft ?? body, workspaceId, deps);
    if (!result.ok) throw badRequest(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "), "PROFILE_INVALID");
    return { ok: true, draft: result.draft, issues: [] };
  });

  app.post("/api/workspaces/:workspaceId/profiles/import", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const query = getQuery(request);
    const preview = query.preview === "1" || body.preview === true;
    const raw = body.draft ?? body.profile ?? body;
    const result = await validateProfileForWorkspace(raw, workspaceId, deps);
    if (preview) return { preview: true, valid: result.ok, issues: result.issues, draft: result.draft };
    if (!result.ok) throw badRequest(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "), "PROFILE_INVALID");
    const timestamp = nowIso();
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "profiles", id)) throw conflict("PROFILE_EXISTS", `A profile with id ${id} already exists`);
    const profile = {
      workspaceId,
      name: result.draft.name,
      description: result.draft.description ?? "",
      draft: result.draft,
      currentRevision: 0,
      latestChecksum: null,
      lifecycle: "draft",
      linkedSuiteIds: [],
      importedFrom: typeof body.source === "string" ? body.source : "json-import",
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await putData(deps, workspaceId, "profiles", id, profile);
    await deps.audit(ctx, "profile.imported", "profile", id, { name: profile.name });
    return reply.code(201).send({ profile: { ...profile, id } });
  });

  app.post("/api/workspaces/:workspaceId/profiles", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const result = await validateProfileForWorkspace(body.draft ?? body, workspaceId, deps);
    if (!result.ok) throw badRequest(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "), "PROFILE_INVALID");
    const timestamp = nowIso();
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "profiles", id)) throw conflict("PROFILE_EXISTS", `A profile with id ${id} already exists`);
    const draft = result.draft;
    if (typeof body.suiteId === "string" && body.suiteId) {
      const suite = await deps.store.getSuite(workspaceId, body.suiteId);
      if (!suite) throw notFound("Suite");
      draft.suiteId = suite.id;
    }
    const profile = {
      workspaceId,
      name: draft.name,
      description: draft.description ?? "",
      draft,
      currentRevision: 0,
      latestChecksum: null,
      lifecycle: "draft",
      linkedSuiteIds: typeof body.suiteId === "string" && body.suiteId ? [body.suiteId] : [],
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
      archivedAt: null,
    };
    await putData(deps, workspaceId, "profiles", id, profile);
    await deps.audit(ctx, "profile.created", "profile", id, { name: profile.name });
    return reply.code(201).send({ profile: { ...profile, id } });
  });

  app.get("/api/workspaces/:workspaceId/profiles/:profileId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const profile = await getData(deps, workspaceId, "profiles", profileId);
    if (!profile) throw notFound("Profile");
    const [enriched] = await enrichProfiles(deps, workspaceId, [profile]);
    return { profile: enriched };
  });

  app.put("/api/workspaces/:workspaceId/profiles/:profileId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    if (existing.lifecycle === "archived") throw conflict("PROFILE_ARCHIVED", "Restore the profile before editing its draft");
    const body = bodyOf(request);
    const result = await validateProfileForWorkspace(body.draft ?? body, workspaceId, deps);
    if (!result.ok) throw badRequest(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "), "PROFILE_INVALID");
    const updated = {
      ...existing,
      name: result.draft.name,
      description: result.draft.description ?? "",
      draft: result.draft,
      updatedAt: nowIso(),
    };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.draft_saved", "profile", profileId, { name: updated.name });
    const [enriched] = await enrichProfiles(deps, workspaceId, [updated]);
    return { profile: enriched };
  });

  app.delete("/api/workspaces/:workspaceId/profiles/:profileId/draft", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    if (existing.lifecycle === "archived") throw conflict("PROFILE_ARCHIVED", "Restore the profile before discarding its draft");
    const currentRevision = Number(existing.currentRevision ?? 0);
    if (currentRevision < 1) {
      throw conflict("NO_PUBLISHED_REVISION", "No published revision exists to discard back to; archive the draft profile instead");
    }
    const revision = await getData(deps, workspaceId, "profile_revisions", `${profileId}:${currentRevision}`);
    if (!revision) throw notFound("Profile revision");
    const draft = clone(asRecord(revision.draft));
    const updated = {
      ...existing,
      name: draft.name ?? existing.name,
      description: draft.description ?? "",
      draft,
      lifecycle: "published",
      updatedAt: nowIso(),
    };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.draft_discarded", "profile", profileId, { revision: currentRevision });
    const [enriched] = await enrichProfiles(deps, workspaceId, [updated]);
    return { profile: enriched };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/restore-revision", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    if (existing.lifecycle === "archived") throw conflict("PROFILE_ARCHIVED", "Restore the profile before restoring a historical revision");
    const body = bodyOf(request);
    const revisionNumber = Number(body.revision);
    if (!Number.isInteger(revisionNumber) || revisionNumber < 1) throw badRequest("revision must be a positive integer");
    const revision = await getData(deps, workspaceId, "profile_revisions", `${profileId}:${revisionNumber}`);
    if (!revision) throw notFound("Profile revision");
    const draft = clone(asRecord(revision.draft));
    const updated = {
      ...existing,
      name: draft.name ?? existing.name,
      description: draft.description ?? "",
      draft,
      updatedAt: nowIso(),
    };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.revision_restored_to_draft", "profile", profileId, { revision: revisionNumber });
    const [enriched] = await enrichProfiles(deps, workspaceId, [updated]);
    return { profile: enriched };
  });

  app.get("/api/workspaces/:workspaceId/profiles/:profileId/export", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    const revisions = (await listData(deps, workspaceId, "profile_revisions"))
      .filter((record) => record.profileId === profileId)
      .sort((a, b) => Number(a.revision) - Number(b.revision));
    return {
      schemaVersion: "1.0",
      exportedAt: nowIso(),
      profile: { id: profileId, name: existing.name, description: existing.description ?? "", draft: existing.draft, lifecycle: existing.lifecycle },
      revisions: revisions.map((revision) => ({
        revision: revision.revision,
        draft: revision.draft,
        checksum: revision.checksum,
        publishedAt: revision.publishedAt,
        publishedBy: revision.publishedBy,
      })),
    };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/duplicate", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    const body = bodyOf(request);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "profiles", id)) throw conflict("PROFILE_EXISTS", `A profile with id ${id} already exists`);
    const timestamp = nowIso();
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : `${String(existing.name)} (copy)`;
    const draft = { ...asRecord(existing.draft), name };
    const copy = {
      workspaceId,
      name,
      description: existing.description ?? "",
      draft,
      currentRevision: 0,
      latestChecksum: null,
      lifecycle: "draft",
      linkedSuiteIds: Array.isArray(existing.linkedSuiteIds) ? existing.linkedSuiteIds : [],
      duplicatedFrom: profileId,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "profiles", id, copy);
    await deps.audit(ctx, "profile.duplicated", "profile", id, { sourceProfileId: profileId });
    return reply.code(201).send({ profile: { ...copy, id } });
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/publish", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    if (existing.lifecycle === "archived") throw conflict("PROFILE_ARCHIVED", "Restore the profile before publishing");
    const result = await validateProfileForWorkspace(existing.draft, workspaceId, deps);
    if (!result.ok) throw badRequest(result.issues.map((issue) => `${issue.path}: ${issue.message}`).join("; "), "PROFILE_INVALID");
    const revision = Number(existing.currentRevision ?? 0) + 1;
    const draftSnapshot = clone(result.draft);
    const checksum = sha256Json(draftSnapshot as never);
    const timestamp = nowIso();
    const record = {
      profileId,
      revision,
      draft: draftSnapshot,
      checksum,
      immutable: true,
      publishedAt: timestamp,
      publishedBy: ctx.account.id,
    };
    await putData(deps, workspaceId, "profile_revisions", `${profileId}:${revision}`, record);
    const updated = {
      ...existing,
      currentRevision: revision,
      latestChecksum: checksum,
      lifecycle: "published",
      publishedAt: timestamp,
      publishedBy: ctx.account.id,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.published", "profile", profileId, { revision, checksum });
    return reply.code(201).send({ profile: { ...updated, id: profileId }, revision: { ...record, id: `${profileId}:${revision}` }, createdRevision: true });
  });

  app.get("/api/workspaces/:workspaceId/profiles/:profileId/revisions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    if (!(await getData(deps, workspaceId, "profiles", profileId))) throw notFound("Profile");
    const revisions = (await listData(deps, workspaceId, "profile_revisions"))
      .filter((record) => record.profileId === profileId)
      .sort((a, b) => Number(b.revision) - Number(a.revision));
    return { revisions };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/archive", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    if (existing.lifecycle === "archived") return { profile: { ...existing, id: profileId } };
    const updated = { ...existing, previousLifecycle: existing.lifecycle, lifecycle: "archived", archivedAt: nowIso(), updatedAt: nowIso() };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.archived", "profile", profileId);
    return { profile: { ...updated, id: profileId } };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/restore", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    const lifecycle = existing.previousLifecycle === "published" || Number(existing.currentRevision ?? 0) > 0 ? "published" : "draft";
    const updated = { ...existing, lifecycle, archivedAt: null, previousLifecycle: undefined, updatedAt: nowIso() };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, "profile.restored", "profile", profileId);
    return { profile: { ...updated, id: profileId } };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/suites", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    const body = bodyOf(request);
    const suiteId = String(body.suiteId ?? "");
    const action = body.action === "detach" ? "detach" : body.action === "attach" ? "attach" : null;
    if (!action) throw badRequest("action must be attach or detach");
    if (action === "attach") {
      if (!(await deps.store.getSuite(workspaceId, suiteId))) throw notFound("Suite");
    }
    const set = new Set(Array.isArray(existing.linkedSuiteIds) ? (existing.linkedSuiteIds as string[]) : []);
    if (action === "attach") set.add(suiteId);
    else set.delete(suiteId);
    const updated = { ...existing, linkedSuiteIds: [...set], updatedAt: nowIso() };
    await putData(deps, workspaceId, "profiles", profileId, updated);
    await deps.audit(ctx, `profile.suite_${action}ed`, "profile", profileId, { suiteId });
    return { profile: { ...updated, id: profileId } };
  });

  app.post("/api/workspaces/:workspaceId/profiles/:profileId/preflight", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const profileId = String(getParams(request).profileId ?? "");
    const existing = await getData(deps, workspaceId, "profiles", profileId);
    if (!existing) throw notFound("Profile");
    const blockers: string[] = [];
    const warnings: string[] = [];
    const checks: Array<{ name: string; ok: boolean; message: string }> = [];
    if (Number(existing.currentRevision ?? 0) > 0) checks.push({ name: "published_revision", ok: true, message: `Revision ${existing.currentRevision} is published` });
    else {
      blockers.push("Publish a revision before launching a regression plan");
      checks.push({ name: "published_revision", ok: false, message: "No published revision" });
    }
    const targetId = asRecord(existing.draft).targetId;
    if (typeof targetId === "string") {
      const target = await deps.store.getTarget(workspaceId, targetId);
      checks.push({ name: "target", ok: Boolean(target), message: target ? `Target ${target.name} is attached` : "Target not found" });
      if (!target) blockers.push("Attached target no longer exists");
    } else warnings.push("No default target attached; choose a target on the regression plan");
    const linked = Array.isArray(existing.linkedSuiteIds) ? (existing.linkedSuiteIds as string[]) : [];
    if (linked.length === 0) warnings.push("No suites are attached to this profile");
    for (const suiteId of linked) {
      if (!(await deps.store.getSuite(workspaceId, suiteId))) blockers.push(`Attached suite ${suiteId} no longer exists`);
    }
    checks.push({ name: "tools", ok: true, message: "Tool names are declarative; preflight never grants tool permissions" });
    checks.push({ name: "secrets", ok: true, message: "Profile contains no secrets; credentials stay in workspace secret references" });
    const result = { ok: blockers.length === 0, blockers, warnings, checks, checkedAt: nowIso() };
    await putData(deps, workspaceId, "profiles", profileId, { ...existing, preflight: result, updatedAt: String(existing.updatedAt) });
    return { preflight: result };
  });

  void delData;
}
