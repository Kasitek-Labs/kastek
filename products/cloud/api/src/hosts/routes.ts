import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  clientHostVerificationSchema,
  createExternalHostSchema,
  hostSelectionSchema,
  testExternalHostSchema,
  updateExternalHostSchema,
  type ClientHostVerification,
  type CloudHost,
  type CloudHostAgent,
  type CloudHostCheckResult,
  type CloudHostRoutingMode,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import { decodeSecretKey } from "../config.js";
import type { CloudStore, HostRecord } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { DuplicateResourceError, NotFoundError } from "../store/errors.js";
import { decryptCredential, encryptCredential } from "./credentials.js";
import {
  defaultRoutingMode,
  fetchHostAgents,
  isLoopbackEndpoint,
  normalizeEndpointUrl,
  validateEndpointForRouting,
  verifyHostEndpoint,
  type FetchLike,
  type HostVerification,
} from "./verify.js";

export function publicHost(record: HostRecord): CloudHost {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    name: record.name,
    kind: record.kind,
    endpointUrl: record.endpointUrl,
    routingMode: record.routingMode,
    deviceId: record.deviceId,
    status: record.status,
    version: record.version,
    capabilities: record.capabilities,
    serverIdentity: record.serverIdentity,
    lastCheck: record.lastCheck,
    lastCheckedAt: record.lastCheckedAt,
    hasCredential: record.hasCredential,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

function headerValue(request: FastifyRequest, name: string): string | null {
  const value = request.headers[name];
  if (Array.isArray(value)) return value[0] ?? null;
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function requestDeviceId(request: FastifyRequest): string | null {
  const header = headerValue(request, "x-cloud-device-id");
  if (header && header.length <= 128) return header;
  const query = request.query as { deviceId?: unknown } | undefined;
  if (typeof query?.deviceId === "string" && query.deviceId.trim()) return query.deviceId.trim().slice(0, 128);
  return null;
}

export function hostVisibleTo(host: HostRecord, accountId: string, deviceId: string | null): boolean {
  if (host.ownerAccountId && host.ownerAccountId !== accountId) return false;
  if (
    host.routingMode === "direct" &&
    host.endpointUrl &&
    isLoopbackEndpoint(host.endpointUrl) &&
    host.deviceId &&
    host.deviceId !== deviceId
  ) {
    return false;
  }
  return true;
}

function verificationFromClient(
  client: ClientHostVerification,
  checkedAtFallback: string,
): HostVerification {
  const checkedAt = client.checkedAt ?? checkedAtFallback;
  const message = client.message ?? null;
  return {
    ok: client.ok,
    status: client.ok ? "connected" : "unreachable",
    category: client.category,
    version: client.version ?? null,
    capabilities: client.capabilities ?? [],
    serverIdentity: client.serverIdentity
      ? {
          tenantId: client.serverIdentity.tenantId,
          principalId: client.serverIdentity.principalId,
          role: client.serverIdentity.role,
          serverVersion: client.serverIdentity.serverVersion ?? null,
        }
      : null,
    checkedAt,
    message,
    ...(message && !client.ok ? { error: message } : {}),
  };
}

function lastCheckFromVerification(verification: HostVerification): CloudHostCheckResult {
  return {
    ok: verification.ok,
    category: verification.category,
    message: verification.message,
    checkedAt: verification.checkedAt,
  };
}

function publicVerification(verification: HostVerification): {
  ok: boolean;
  category: HostVerification["category"];
  error?: string;
  message?: string;
} {
  return {
    ok: verification.ok,
    category: verification.category,
    ...(verification.message ? { error: verification.message, message: verification.message } : {}),
  };
}

function verificationFailure(
  category: HostVerification["category"],
  message: string,
): HostVerification {
  const checkedAt = new Date().toISOString();
  return {
    ok: false,
    status: "unreachable",
    category,
    version: null,
    capabilities: [],
    serverIdentity: null,
    checkedAt,
    message,
    error: message,
  };
}

export function registerHostRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    fetchImpl: FetchLike;
  },
): void {
  const { config, store, principalFor, fetchImpl } = options;
  const key = () => {
    if (!config.secretKey) {
      throw new CloudHttpError(503, "CREDENTIAL_KEY_MISSING", "CLOUD_SECRET_KEY is required to store host credentials");
    }
    return decodeSecretKey(config.secretKey);
  };

  const resolveRoutingMode = (endpointUrl: string, requested?: CloudHostRoutingMode): CloudHostRoutingMode => {
    return requested ?? defaultRoutingMode(endpointUrl);
  };

  const normalizedOrThrow = (raw: string): string => {
    try {
      return normalizeEndpointUrl(raw);
    } catch (error) {
      throw new CloudHttpError(400, "INVALID_HOST_URL", error instanceof Error ? error.message : "Invalid URL");
    }
  };

  const assertRoutable = (endpointUrl: string, routingMode: CloudHostRoutingMode): void => {
    try {
      validateEndpointForRouting(endpointUrl, routingMode);
    } catch (error) {
      throw new CloudHttpError(400, "INVALID_HOST_CONFIG", error instanceof Error ? error.message : "Invalid routing configuration");
    }
  };

  const visibleHost = async (
    workspaceId: string,
    hostId: string,
    accountId: string,
    deviceId: string | null,
  ): Promise<HostRecord> => {
    const host = await store.getHost(workspaceId, hostId);
    if (!host || !hostVisibleTo(host, accountId, deviceId)) {
      throw new NotFoundError(`Host ${hostId} was not found`);
    }
    return host;
  };

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts",
    async (request): Promise<{ hosts: CloudHost[] }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const deviceId = requestDeviceId(request);
      const hosts = (await store.listHosts(workspaceId)).filter((host) => hostVisibleTo(host, account.id, deviceId));
      return { hosts: hosts.map(publicHost) };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId",
    async (request): Promise<{ host: CloudHost }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      return { host: publicHost(host) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/test",
    async (request): Promise<{ verification: ReturnType<typeof publicVerification>; routingMode: CloudHostRoutingMode }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const input = testExternalHostSchema.parse(request.body);
      const endpointUrl = normalizedOrThrow(input.endpointUrl);
      const routingMode = resolveRoutingMode(endpointUrl, input.routingMode);
      let verification: HostVerification;
      try {
        validateEndpointForRouting(endpointUrl, routingMode);
      } catch (error) {
        verification = verificationFailure(
          "invalid_config",
          error instanceof Error ? error.message : "Invalid routing configuration",
        );
        return { verification: publicVerification(verification), routingMode };
      }
      if (routingMode === "direct") {
        if (input.clientVerification) {
          verification = verificationFromClient(input.clientVerification, new Date().toISOString());
        } else {
          verification = verificationFailure(
            "invalid_config",
            "Direct connections are tested from the browser, not the hosted service",
          );
        }
      } else {
        const credential = input.credential ?? null;
        verification = await verifyHostEndpoint(endpointUrl, credential, fetchImpl);
      }
      return { verification: publicVerification(verification), routingMode };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/external",
    async (request, reply): Promise<{ host: CloudHost; verification: ReturnType<typeof publicVerification> }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const input = createExternalHostSchema.parse(request.body);
      const endpointUrl = normalizedOrThrow(input.endpointUrl);
      const routingMode = resolveRoutingMode(endpointUrl, input.routingMode);
      assertRoutable(endpointUrl, routingMode);
      const deviceId = input.deviceId ?? requestDeviceId(request) ?? "default";

      let verification: HostVerification;
      let credentialCiphertext: string | null = null;
      if (routingMode === "direct") {
        if (!input.clientVerification) {
          throw new CloudHttpError(
            422,
            "HOST_VERIFICATION_REQUIRED",
            "Test the connection from this browser before saving it",
          );
        }
        verification = verificationFromClient(input.clientVerification, new Date().toISOString());
        if (!verification.ok) {
          throw new CloudHttpError(
            422,
            "HOST_VERIFICATION_FAILED",
            verification.message ?? "Connection test did not succeed",
          );
        }
        // Direct credentials stay in browser memory and are never sent to the control plane.
        credentialCiphertext = null;
      } else {
        const credential = input.credential ?? null;
        verification = await verifyHostEndpoint(endpointUrl, credential, fetchImpl);
        if (!verification.ok) {
          throw new CloudHttpError(
            422,
            "HOST_VERIFICATION_FAILED",
            verification.message ?? "Connection test did not succeed",
          );
        }
        credentialCiphertext = credential ? encryptCredential(credential, key()) : null;
      }

      const existing = await store.findHostByEndpoint(workspaceId, account.id, endpointUrl);
      let host: HostRecord;
      let created = false;
      if (existing) {
        const updated = await store.updateHost(workspaceId, existing.id, {
          name: input.name,
          routingMode,
          deviceId,
          ownerAccountId: account.id,
          status: verification.status,
          version: verification.version,
          capabilities: verification.capabilities,
          serverIdentity: verification.serverIdentity,
          lastCheck: lastCheckFromVerification(verification),
          lastCheckedAt: verification.checkedAt,
          credentialCiphertext: routingMode === "proxy" ? (credentialCiphertext ?? existing.credentialCiphertext) : null,
        });
        if (!updated) throw new NotFoundError(`Host ${existing.id} was not found`);
        host = updated;
      } else {
        try {
          host = await store.createHost({
            workspaceId,
            name: input.name,
            kind: "external",
            endpointUrl,
            routingMode,
            deviceId,
            ownerAccountId: account.id,
            credentialCiphertext,
            status: verification.status,
            version: verification.version,
            capabilities: verification.capabilities,
            serverIdentity: verification.serverIdentity,
            lastCheck: lastCheckFromVerification(verification),
            lastCheckedAt: verification.checkedAt,
          });
          created = true;
        } catch (error) {
          if (error instanceof DuplicateResourceError) {
            throw new CloudHttpError(409, "DUPLICATE_RESOURCE", `Host "${input.name}" already exists`);
          }
          throw error;
        }
      }
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: created ? "host.connected" : "host.reconnected",
        targetType: "host",
        targetId: host.id,
        metadata: {
          kind: host.kind,
          status: host.status,
          routingMode: host.routingMode,
          checkCategory: verification.category,
        },
      });
      reply.code(created ? 201 : 200);
      return {
        host: publicHost(host),
        verification: publicVerification(verification),
      };
    },
  );

  app.patch(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId",
    async (request): Promise<{ host: CloudHost; verification?: ReturnType<typeof publicVerification> }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      const input = updateExternalHostSchema.parse(request.body);
      const patch: Parameters<CloudStore["updateHost"]>[2] = {};
      if (input.name !== undefined) patch.name = input.name;
      let verification: HostVerification | undefined;
      if (input.credential !== undefined) {
        if (host.routingMode !== "proxy") {
          throw new CloudHttpError(409, "HOST_DIRECT_ONLY", "Direct connection credentials stay in browser memory");
        }
        if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
        verification = await verifyHostEndpoint(host.endpointUrl, input.credential, fetchImpl);
        if (!verification.ok) {
          throw new CloudHttpError(
            422,
            "HOST_VERIFICATION_FAILED",
            verification.message ?? "Connection test did not succeed",
          );
        }
        patch.credentialCiphertext = encryptCredential(input.credential, key());
        patch.status = verification.status;
        patch.version = verification.version;
        patch.capabilities = verification.capabilities;
        patch.serverIdentity = verification.serverIdentity;
        patch.lastCheck = lastCheckFromVerification(verification);
        patch.lastCheckedAt = verification.checkedAt;
      } else if (input.clientVerification) {
        verification = verificationFromClient(input.clientVerification, new Date().toISOString());
        patch.status = verification.status;
        patch.version = verification.version;
        patch.capabilities = verification.capabilities;
        patch.serverIdentity = verification.serverIdentity;
        patch.lastCheck = lastCheckFromVerification(verification);
        patch.lastCheckedAt = verification.checkedAt;
      }
      let updated: HostRecord | null;
      try {
        updated = await store.updateHost(workspaceId, hostId, patch);
      } catch (error) {
        if (error instanceof DuplicateResourceError) {
          throw new CloudHttpError(409, "DUPLICATE_RESOURCE", `Host "${input.name ?? host.name}" already exists`);
        }
        throw error;
      }
      if (!updated) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.updated",
        targetType: "host",
        targetId: hostId,
        metadata: {
          routingMode: updated.routingMode,
          status: updated.status,
          checkCategory: verification?.category ?? updated.lastCheck?.category ?? null,
        },
      });
      return {
        host: publicHost(updated),
        ...(verification ? { verification: publicVerification(verification) } : {}),
      };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/check",
    async (request): Promise<{ host: CloudHost; verification: ReturnType<typeof publicVerification> }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
      let verification: HostVerification;
      if (host.routingMode === "direct") {
        // Direct-only records never trigger backend outbound requests.
        const body = (request.body ?? {}) as { clientVerification?: unknown };
        const parsedClient = clientHostVerificationSchema.safeParse(body.clientVerification);
        if (parsedClient.success) {
          verification = verificationFromClient(parsedClient.data, new Date().toISOString());
        } else {
          const lastCheck = host.lastCheck;
          verification = {
            ok: lastCheck?.ok ?? host.status === "connected",
            status: host.status,
            category: lastCheck?.category ?? (host.status === "connected" ? "ok" : "unavailable"),
            version: host.version,
            capabilities: host.capabilities,
            serverIdentity: host.serverIdentity,
            checkedAt: lastCheck?.checkedAt ?? new Date().toISOString(),
            message: lastCheck?.message ?? null,
          };
        }
      } else {
        const credential = host.credentialCiphertext ? decryptCredential(host.credentialCiphertext, key()) : null;
        try {
          validateEndpointForRouting(host.endpointUrl, "proxy");
        } catch (error) {
          throw new CloudHttpError(
            409,
            "INVALID_HOST_CONFIG",
            error instanceof Error ? error.message : "Invalid routing configuration",
          );
        }
        verification = await verifyHostEndpoint(host.endpointUrl, credential, fetchImpl);
      }
      const updated = await store.updateHost(workspaceId, hostId, {
        status: verification.status,
        version: verification.version,
        capabilities: verification.capabilities,
        serverIdentity: verification.serverIdentity,
        lastCheck: lastCheckFromVerification(verification),
        lastCheckedAt: verification.checkedAt,
      });
      if (!updated) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.checked",
        targetType: "host",
        targetId: hostId,
        metadata: {
          status: updated.status,
          routingMode: updated.routingMode,
          checkCategory: verification.category,
        },
      });
      return {
        host: publicHost(updated),
        verification: publicVerification(verification),
      };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/agents",
    async (request): Promise<{ agents: CloudHostAgent[] }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
      if (host.routingMode !== "proxy") {
        throw new CloudHttpError(409, "HOST_DIRECT_ONLY", "Direct connections are queried from the browser");
      }
      try {
        validateEndpointForRouting(host.endpointUrl, "proxy");
      } catch (error) {
        throw new CloudHttpError(
          409,
          "INVALID_HOST_CONFIG",
          error instanceof Error ? error.message : "Invalid routing configuration",
        );
      }
      const credential = host.credentialCiphertext ? decryptCredential(host.credentialCiphertext, key()) : null;
      try {
        return { agents: await fetchHostAgents(host.endpointUrl, credential, fetchImpl) };
      } catch (error) {
        throw new CloudHttpError(
          502,
          "HOST_UNREACHABLE",
          error instanceof Error ? error.message : "Could not load agents from host",
        );
      }
    },
  );

  app.delete(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId",
    async (request, reply): Promise<{ ok: true }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      const deleted = await store.deleteHost(workspaceId, hostId);
      if (!deleted) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.deleted",
        targetType: "host",
        targetId: hostId,
        metadata: { kind: host.kind, routingMode: host.routingMode },
      });
      reply.code(200);
      return { ok: true };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/connections/selection",
    async (request): Promise<{ hostId: string | null; deviceId: string }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const deviceId = requestDeviceId(request) ?? "default";
      const hostId = await store.getHostSelection(account.id, workspaceId, deviceId);
      if (!hostId) return { hostId: null, deviceId };
      const host = await store.getHost(workspaceId, hostId);
      if (!host || !hostVisibleTo(host, account.id, deviceId)) {
        await store.setHostSelection(account.id, workspaceId, deviceId, null);
        return { hostId: null, deviceId };
      }
      return { hostId, deviceId };
    },
  );

  app.put(
    "/api/v1/workspaces/:workspaceId/connections/selection",
    async (request): Promise<{ hostId: string | null; deviceId: string }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const input = hostSelectionSchema.parse(request.body);
      const deviceId = input.deviceId ?? requestDeviceId(request) ?? "default";
      if (input.hostId) {
        await visibleHost(workspaceId, input.hostId, account.id, deviceId);
      }
      await store.setHostSelection(account.id, workspaceId, deviceId, input.hostId);
      return { hostId: input.hostId, deviceId };
    },
  );
}
