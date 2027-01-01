import type { FastifyInstance, FastifyRequest } from "fastify";
import {
  clientHostVerificationSchema,
  hostSelectionSchema,
  updateExternalHostSchema,
  type CloudHostAgent,
  type CloudHostCheckResult,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore, HostRecord } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { DuplicateResourceError, NotFoundError } from "../store/errors.js";
import {
  isLoopbackEndpoint,
  normalizeEndpointUrl,
  validateEndpointForRouting,
  type FetchLike,
  type HostVerification,
} from "./verify.js";
import { publicHost, type PublicCloudHost } from "./public.js";
import type { CloudTokenAuthority } from "../pairing/tokens.js";
import { agentServerRequest, liveWorkspace, liveWorkspaceWithRole, requireActivePairedHost, revokeRemotePairing } from "../pairing/delegation.js";
import type { CloudBillingClient } from "../billing/client.js";
import {
  provisionManagedSearchOnHost,
  revokeManagedSearchOnHost,
} from "../search/managed.js";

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
  // Paired connections belong to the workspace: every live workspace member
  // gets their own delegated identity and permission ceiling. Legacy unpaired
  // links keep the original owner scoping until they are re-paired.
  if (host.pairingStatus !== "active" && host.ownerAccountId && host.ownerAccountId !== accountId) return false;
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
    tokens: CloudTokenAuthority;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, fetchImpl, tokens, billing } = options;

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
    async (request): Promise<{ hosts: PublicCloudHost[] }> => {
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
    async (request): Promise<{ host: PublicCloudHost }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      return { host: publicHost(host) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/test",
    async (request): Promise<never> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      throw new CloudHttpError(
        410,
        "PAIRING_REQUIRED",
        "Static Agent Server credentials are no longer accepted. Pair the server with a single-use pairing code.",
      );
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/external",
    async (request): Promise<never> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      throw new CloudHttpError(
        410,
        "PAIRING_REQUIRED",
        "Static Agent Server credentials are no longer accepted. Pair the server with a single-use pairing code.",
      );
    },
  );

  app.patch(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId",
    async (request): Promise<{ host: PublicCloudHost }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      const input = updateExternalHostSchema.parse(request.body);
      if (input.credential !== undefined) {
        throw new CloudHttpError(
          410,
          "PAIRING_REQUIRED",
          "Stored Agent Server credentials are no longer accepted. Disconnect and re-pair the server.",
        );
      }
      const patch: Parameters<CloudStore["updateHost"]>[2] = {};
      if (input.name !== undefined) patch.name = input.name;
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
        metadata: { name: updated.name, routingMode: updated.routingMode, status: updated.status },
      });
      return { host: publicHost(updated) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/check",
    async (request): Promise<{ host: PublicCloudHost; verification: ReturnType<typeof publicVerification> }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      const workspace = await liveWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      requireActivePairedHost(host);
      if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
      const checkedAt = new Date().toISOString();
      let verification: HostVerification;
      if (host.routingMode === "direct") {
        // Never trust client-supplied identity, keys or capabilities. The
        // paired identity is fixed by the signed pairing receipt; a browser
        // liveness check may only update reachability metadata.
        const body = (request.body ?? {}) as { clientVerification?: unknown };
        const parsedClient = clientHostVerificationSchema.safeParse(body.clientVerification);
        const ok = parsedClient.success && parsedClient.data.ok;
        const category = parsedClient.success ? parsedClient.data.category : "ok";
        const message = parsedClient.success ? (parsedClient.data.message ?? null) : null;
        verification = {
          ok,
          status: ok ? "connected" : "unreachable",
          category,
          version: host.version,
          capabilities: host.capabilities,
          serverIdentity: host.serverIdentity,
          checkedAt,
          message,
        };
      } else {
        try {
          validateEndpointForRouting(host.endpointUrl, "proxy");
        } catch (error) {
          throw new CloudHttpError(
            409,
            "INVALID_HOST_CONFIG",
            error instanceof Error ? error.message : "Invalid routing configuration",
          );
        }
        try {
          const { response } = await agentServerRequest(fetchImpl, tokens, store, {
            account,
            workspaceId: workspace.id,
            host,
            method: "GET",
            url: `${host.endpointUrl}/v1/capabilities`,
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(8_000),
            config,
            billing,
          });
          if (response.status === 401) {
            verification = { ...verificationFailure("unauthorized", "Server rejected the delegated token"), checkedAt };
          } else if (response.status === 403) {
            verification = { ...verificationFailure("forbidden", "Delegated identity is not permitted"), checkedAt };
          } else if (response.status === 404 || response.status === 405) {
            verification = { ...verificationFailure("wrong_service", "Endpoint is not a compatible Nexus Agent Server"), checkedAt };
          } else if (response.status >= 500) {
            verification = { ...verificationFailure("unavailable", `Server returned HTTP ${response.status}`), checkedAt };
          } else if (!response.ok) {
            verification = { ...verificationFailure("unavailable", `Server returned HTTP ${response.status}`), checkedAt };
          } else {
            verification = {
              ok: true,
              status: "connected",
              category: "ok",
              version: host.version,
              capabilities: host.capabilities,
              serverIdentity: host.serverIdentity,
              checkedAt,
              message: null,
            };
          }
        } catch (error) {
          verification = verificationFailure(
            "unavailable",
            error instanceof Error ? error.message : "Could not reach Agent Server",
          );
        }
      }
      const updated = await store.updateHost(workspaceId, hostId, {
        status: verification.status,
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
      const workspace = await liveWorkspace(store, account.id, workspaceId);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      requireActivePairedHost(host);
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
      try {
        const { response } = await agentServerRequest(fetchImpl, tokens, store, {
          account,
          workspaceId: workspace.id,
          host,
          method: "GET",
          url: `${host.endpointUrl}/v1/workspace/agents?limit=250`,
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
          config,
          billing,
        });
        if (!response.ok) {
          throw new Error(`Agent Server returned HTTP ${response.status}`);
        }
        const payload = (await response.json()) as unknown;
        const entries = Array.isArray(payload)
          ? payload
          : payload && typeof payload === "object" && Array.isArray((payload as { agents?: unknown }).agents)
            ? (payload as { agents: unknown[] }).agents
            : [];
        const agents: CloudHostAgent[] = entries
          .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === "object")
          .map((entry) => ({
            id: typeof entry.id === "string" ? entry.id : "",
            name: typeof entry.name === "string" ? entry.name : "Unnamed agent",
            state: typeof entry.state === "string" ? entry.state : null,
            latestVersion: typeof entry.latestVersion === "number" ? entry.latestVersion : null,
          }))
          .filter((entry) => entry.id.length > 0)
          .slice(0, 250);
        return { agents };
      } catch (error) {
        if (error instanceof CloudHttpError) throw error;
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
    async (request, reply): Promise<{ ok: true; remoteRevoked?: boolean }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      let remoteRevoked: boolean | undefined;
      if (host.pairingStatus === "active") {
        if (host.routingMode === "proxy") {
          remoteRevoked = await revokeRemotePairing(fetchImpl, tokens, { account, workspace, host });
        } else {
          remoteRevoked = false;
        }
      }
      const deleted = await store.deleteHost(workspaceId, hostId);
      if (!deleted) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: host.pairingStatus === "active" ? "host.disconnected" : "host.deleted",
        targetType: "host",
        targetId: hostId,
        metadata: {
          kind: host.kind,
          routingMode: host.routingMode,
          pairingId: host.pairingId,
          ...(remoteRevoked !== undefined ? { remoteRevoked } : {}),
        },
      });
      reply.code(200);
      return { ok: true, ...(remoteRevoked !== undefined ? { remoteRevoked } : {}) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/managed-search",
    async (request) => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      return await provisionManagedSearchOnHost({
        config,
        store,
        tokens,
        fetchImpl,
        billing,
        account,
        workspace,
        workspaceId,
        host,
        mode: "rotate",
      });
    },
  );

  app.delete(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/managed-search",
    async (request) => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      const workspace = await liveWorkspaceWithRole(store, account.id, workspaceId, ["owner", "admin"]);
      const host = await visibleHost(workspaceId, hostId, account.id, requestDeviceId(request));
      return await revokeManagedSearchOnHost({
        config,
        store,
        tokens,
        fetchImpl,
        billing,
        account,
        workspace,
        workspaceId,
        host,
      });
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
