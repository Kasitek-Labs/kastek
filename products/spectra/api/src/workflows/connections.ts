import type { FastifyInstance } from "fastify";
import { decryptSecret } from "../crypto.js";
import { SpectraError, badRequest, conflict, notFound } from "../errors.js";
import {
  TargetExecutionError,
  assertNetworkAllowed,
  executeTarget,
  validateTargetUrl,
} from "../engine.js";
import type { HttpTargetConfig } from "../types.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  getData,
  getParams,
  listData,
  newId,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

export const PROVIDER_PRESETS = [
  { id: "openai", name: "OpenAI", baseUrl: "https://api.openai.com/v1", authMode: "secret-ref", defaultModel: "gpt-4.1-mini" },
  { id: "anthropic", name: "Anthropic", baseUrl: "https://api.anthropic.com/v1", authMode: "secret-ref", defaultModel: "claude-sonnet-4-5" },
  { id: "openai-compatible", name: "OpenAI-compatible endpoint", baseUrl: "", authMode: "secret-ref", defaultModel: "" },
  { id: "local", name: "Local development endpoint", baseUrl: "http://localhost:11434/v1", authMode: "none", defaultModel: "" },
] as const;

const PRESETS = new Set<string>(PROVIDER_PRESETS.map((preset) => preset.id));

function validateProviderInput(deps: WorkflowDeps, workspaceId: string, raw: Record<string, unknown>, existing?: Record<string, unknown> | null): Record<string, unknown> {
  const name = raw.name !== undefined ? str(raw.name, "name", { max: 120 })! : String(existing?.name ?? "");
  if (!name) throw badRequest("Provider connection name is required");
  const preset = raw.preset !== undefined ? String(raw.preset) : String(existing?.preset ?? "openai-compatible");
  if (!PRESETS.has(preset)) throw badRequest(`preset must be one of ${[...PRESETS].join(", ")}`);
  const presetInfo = PROVIDER_PRESETS.find((item) => item.id === preset)!;
  const baseUrlRaw = raw.baseUrl !== undefined ? raw.baseUrl : existing?.baseUrl ?? presetInfo.baseUrl;
  const baseUrl = typeof baseUrlRaw === "string" ? baseUrlRaw.trim() : "";
  if (baseUrl) {
    try {
      validateTargetUrl(baseUrl, deps.policy);
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : "Provider baseUrl is not allowed");
    }
  }
  const authMode = raw.authMode !== undefined ? String(raw.authMode) : String(existing?.authMode ?? presetInfo.authMode);
  if (authMode === "oauth") {
    throw new SpectraError(
      501,
      "OAUTH_NOT_CONFIGURED",
      "Provider OAuth is not configured on this hosted deployment. Use Ory sign-in for Spectra and store provider keys as workspace secrets referenced by secretRef.",
    );
  }
  if (!["secret-ref", "none"].includes(authMode)) throw badRequest("authMode must be secret-ref or none");
  if (raw.apiKey !== undefined || raw.secret !== undefined || raw.token !== undefined) {
    throw badRequest("Provider credentials must not be sent inline. Store the key with PUT /api/workspaces/:workspaceId/secrets and reference its name with secretRef.", "SECRET_INLINE_FORBIDDEN");
  }
  const secretRef = raw.secretRef !== undefined ? raw.secretRef : existing?.secretRef ?? null;
  if (authMode === "secret-ref") {
    if (typeof secretRef !== "string" || !secretRef.trim()) throw badRequest("secretRef is required when authMode is secret-ref");
  } else if (secretRef) {
    throw badRequest("secretRef must not be set when authMode is none");
  }
  const model = raw.model !== undefined ? String(raw.model).trim().slice(0, 200) : String(existing?.model ?? presetInfo.defaultModel);
  return { name, preset, baseUrl, model, authMode, secretRef: authMode === "secret-ref" ? String(secretRef).trim() : null };
}

async function assertSecretRef(deps: WorkflowDeps, workspaceId: string, secretRef: string | null): Promise<void> {
  if (!secretRef) return;
  const ciphertext = await deps.store.getSecretCiphertext(workspaceId, secretRef);
  if (!ciphertext) throw badRequest(`Secret reference ${secretRef} does not exist in this workspace`, "SECRET_NOT_FOUND");
}

function publicProvider(record: Record<string, unknown>): Record<string, unknown> {
  return {
    ...record,
    kind: "provider",
    status: record.lastTest && asRecord(record.lastTest).ok === true ? "verified" : "configured",
  };
}

export function registerConnectionRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/capabilities", async () => {
    const features = {
      workspace: true,
      suites: true,
      targets: true,
      runs: true,
      results: true,
      baselines: true,
      compare: true,
      profiles: true,
      revisions: true,
      regressionPlans: true,
      planExecutions: true,
      datasets: true,
      graders: true,
      regressions: true,
      triage: true,
      captures: true,
      evidence: { v1: true, v2: true, migration: true },
      connections: { providers: true, oauth: false, agentTargets: true },
      privateRunners: true,
    };
    return {
      apiVersion: "1.0",
      serverVersion: "0.2.0",
      engineVersion: "0.2.0",
      authMode: deps.config.authMode,
      capabilities: Object.entries(features)
        .filter(([, value]) => value !== false)
        .map(([key]) => key),
      features,
      localOnlyActions: {
        processLaunch: false,
        note: "Managed and hosted workspaces never expose arbitrary local process launch. Use a direct self-hosted server or private runner for local-only targets.",
      },
    };
  });

  app.get("/api/workspaces/:workspaceId/connections/provider-presets", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    return { presets: PROVIDER_PRESETS };
  });

  app.get("/api/workspaces/:workspaceId/connections/oauth/status", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    return {
      supported: false,
      replacement: "Use Ory PKCE sign-in (/api/auth/login) for Spectra identity. Provider API keys are stored as workspace secrets and referenced with secretRef. Agent-server OAuth is available on direct self-hosted servers.",
    };
  });

  app.post("/api/workspaces/:workspaceId/connections/oauth/start", async (request) => {
    await deps.canRead(request, workspaceParam(request));
    throw new SpectraError(
      501,
      "OAUTH_NOT_CONFIGURED",
      "Hosted provider OAuth is not configured on this deployment. Use Ory sign-in for Spectra and workspace secret references for provider keys; use a direct self-hosted connection for agent-server OAuth flows.",
    );
  });

  app.get("/api/workspaces/:workspaceId/connections", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRead(request, workspaceId);
    const [targets, providers, runners] = await Promise.all([
      deps.store.listTargets(workspaceId),
      listData(deps, workspaceId, "connections"),
      listData(deps, workspaceId, "runners"),
    ]);
    return {
      spectraServer: {
        kind: "spectra-server",
        id: ctx.workspace.id,
        name: ctx.workspace.name,
        apiBase: `/api/workspaces/${ctx.workspace.id}`,
        authMode: deps.config.authMode,
        rbac: { role: ctx.role, viewer: "read", runner: "execute/triage", editor: "catalog/evidence/publish", owner: "membership/workspace" },
        privateExecution: ctx.workspace.kind === "team" ? "managed" : "managed",
      },
      agentTargets: targets.map((target) => ({ ...target, kind: "agent-target" })),
      providers: providers.map(publicProvider),
      privateRunners: runners.map((runner) => ({
        id: runner.id,
        name: runner.name,
        kind: "private-runner",
        status: runner.status,
        tokenExpiresAt: runner.tokenExpiresAt,
        lastSeenAt: runner.lastSeenAt ?? null,
        createdAt: runner.createdAt,
        revokedAt: runner.revokedAt ?? null,
      })),
      oauth: {
        supported: false,
        replacement: "Use /api/auth/login (Ory PKCE). Provider secrets use workspace secret references. Direct self-hosted servers retain agent-server OAuth flows.",
      },
    };
  });

  app.post("/api/workspaces/:workspaceId/connections/providers", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const normalized = validateProviderInput(deps, workspaceId, body);
    await assertSecretRef(deps, workspaceId, normalized.secretRef as string | null);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "connections", id)) throw conflict("CONNECTION_EXISTS", `Connection ${id} already exists`);
    const timestamp = nowIso();
    const record: Record<string, unknown> = {
      workspaceId,
      kind: "provider",
      ...normalized,
      lastTest: null,
      lastTestedAt: null,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "connections", id, record);
    await deps.audit(ctx, "connection.created", "connection", id, { kind: "provider", preset: record.preset });
    return reply.code(201).send({ connection: publicProvider({ ...record, id }) });
  });

  app.get("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (provider) return { connection: publicProvider(provider) };
    const target = await deps.store.getTarget(workspaceId, connectionId);
    if (target) return { connection: { ...target, kind: "agent-target" } };
    throw notFound("Connection");
  });

  app.put("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const existing = await getData(deps, workspaceId, "connections", connectionId);
    if (!existing) throw notFound("Connection");
    const body = bodyOf(request);
    const normalized = validateProviderInput(deps, workspaceId, body, existing);
    await assertSecretRef(deps, workspaceId, normalized.secretRef as string | null);
    const updated: Record<string, unknown> = { ...existing, ...normalized, lastTest: null, lastTestedAt: null, updatedAt: nowIso() };
    await putData(deps, workspaceId, "connections", connectionId, updated);
    await deps.audit(ctx, "connection.updated", "connection", connectionId, { kind: "provider", preset: updated.preset });
    return { connection: publicProvider({ ...updated, id: connectionId }) };
  });

  app.delete("/api/workspaces/:workspaceId/connections/:connectionId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const existing = await getData(deps, workspaceId, "connections", connectionId);
    if (!existing) throw notFound("Connection");
    await deps.store.deleteWorkflow(workspaceId, "connections", connectionId);
    await deps.audit(ctx, "connection.forgotten", "connection", connectionId, { kind: "provider" });
    return { ok: true };
  });

  app.post("/api/workspaces/:workspaceId/connections/:connectionId/test", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const connectionId = String(getParams(request).connectionId ?? "");
    const body = bodyOf(request);
    const provider = await getData(deps, workspaceId, "connections", connectionId);
    if (provider) {
      const started = Date.now();
      const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl : "";
      let result: Record<string, unknown>;
      if (!baseUrl) {
        result = { ok: false, mode: "configuration", message: "Provider baseUrl is not configured", latencyMs: 0 };
      } else {
        try {
          validateTargetUrl(baseUrl, deps.policy);
          await assertNetworkAllowed(new URL(baseUrl), deps.policy, deps.lookupImpl);
          let secret: string | undefined;
          if (provider.authMode === "secret-ref" && typeof provider.secretRef === "string") {
            const ciphertext = await deps.store.getSecretCiphertext(workspaceId, provider.secretRef);
            if (!ciphertext) throw new Error(`Secret reference ${provider.secretRef} is missing`);
            if (!deps.secretKey) throw new Error("Workspace secrets are not configured on this deployment");
            secret = decryptSecret(ciphertext, deps.secretKey);
          }
          const fetchImpl = deps.fetchImpl ?? fetch;
          const response = await fetchImpl(`${baseUrl.replace(/\/+$/, "")}/models`, {
            method: "GET",
            headers: { accept: "application/json", ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
            redirect: "error",
            signal: AbortSignal.timeout(deps.policy.timeoutMs),
          });
          result = {
            ok: response.ok,
            mode: "live_request",
            status: response.status,
            message: response.ok ? "Provider endpoint responded successfully" : `Provider endpoint returned HTTP ${response.status}`,
            latencyMs: Date.now() - started,
          };
        } catch (error) {
          result = {
            ok: false,
            mode: "live_request",
            message: error instanceof TargetExecutionError ? `${error.code}: ${error.message}` : error instanceof Error ? error.message : "Provider test failed",
            latencyMs: Date.now() - started,
          };
        }
      }
      const timestamp = nowIso();
      await putData(deps, workspaceId, "connections", connectionId, { ...provider, lastTest: result, lastTestedAt: timestamp, updatedAt: timestamp });
      await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "provider", ok: result.ok });
      return { test: result, connection: publicProvider({ ...provider, lastTest: result, lastTestedAt: timestamp, id: connectionId }) };
    }
    const target = await deps.store.getTarget(workspaceId, connectionId);
    if (!target) throw notFound("Connection");
    const input = typeof body.input === "string" ? body.input.slice(0, 10_000) : "ping";
    try {
      const config = target.config as HttpTargetConfig;
      let secret: string | undefined;
      if (config.secretRef) {
        const ciphertext = await deps.store.getSecretCiphertext(workspaceId, config.secretRef);
        if (!ciphertext) throw new TargetExecutionError("secret_unavailable", `Workspace secret "${config.secretRef}" is missing`);
        if (!deps.secretKey) throw new TargetExecutionError("secret_unavailable", "Workspace secrets are not configured");
        secret = decryptSecret(ciphertext, deps.secretKey);
      }
      const outcome = await executeTarget(
        { id: target.id, name: target.name, kind: target.kind, config: target.config },
        input,
        {
          policy: deps.policy,
          ...(secret ? { secret } : {}),
          ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
          ...(deps.lookupImpl ? { lookupImpl: deps.lookupImpl } : {}),
        },
      );
      await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-target", ok: true });
      return { test: { ok: true, mode: "agent-target", actual: outcome.actual, latencyMs: outcome.latencyMs } };
    } catch (error) {
      if (error instanceof TargetExecutionError) {
        await deps.audit(ctx, "connection.tested", "connection", connectionId, { kind: "agent-target", ok: false, error: error.code });
        return { test: { ok: false, mode: "agent-target", error: error.code, message: error.message } };
      }
      throw error;
    }
  });
}
