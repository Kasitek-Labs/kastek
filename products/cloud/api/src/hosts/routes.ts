import type { FastifyInstance } from "fastify";
import {
  createExternalHostSchema,
  type CloudHost,
  type CloudHostAgent,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import { decodeSecretKey } from "../config.js";
import type { CloudStore, HostRecord } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import { NotFoundError } from "../store/errors.js";
import { decryptCredential, encryptCredential } from "./credentials.js";
import { fetchHostAgents, normalizeEndpointUrl, verifyHostEndpoint, type FetchLike } from "./verify.js";

export function publicHost(record: HostRecord): CloudHost {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    name: record.name,
    kind: record.kind,
    endpointUrl: record.endpointUrl,
    status: record.status,
    version: record.version,
    capabilities: record.capabilities,
    lastCheckedAt: record.lastCheckedAt,
    hasCredential: record.hasCredential,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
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

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts",
    async (request): Promise<{ hosts: CloudHost[] }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      return { hosts: (await store.listHosts(workspaceId)).map(publicHost) };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId",
    async (request): Promise<{ host: CloudHost }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await store.getHost(workspaceId, hostId);
      if (!host) throw new NotFoundError(`Host ${hostId} was not found`);
      return { host: publicHost(host) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/external",
    async (request, reply): Promise<{ host: CloudHost; verification: { ok: boolean; error?: string } }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const input = createExternalHostSchema.parse(request.body);
      let endpointUrl: string;
      try {
        endpointUrl = normalizeEndpointUrl(input.endpointUrl);
      } catch (error) {
        throw new CloudHttpError(400, "INVALID_HOST_URL", error instanceof Error ? error.message : "Invalid URL");
      }
      const credential = input.credential ?? null;
      const credentialCiphertext = credential ? encryptCredential(credential, key()) : null;
      const verification = await verifyHostEndpoint(endpointUrl, credential, fetchImpl);
      const host = await store.createHost({
        workspaceId,
        name: input.name,
        kind: "external",
        endpointUrl,
        credentialCiphertext,
        status: verification.status,
        version: verification.version,
        capabilities: verification.capabilities,
        lastCheckedAt: verification.checkedAt,
      });
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.connected",
        targetType: "host",
        targetId: host.id,
        metadata: { kind: host.kind, status: host.status },
      });
      reply.code(201);
      return {
        host: publicHost(host),
        verification: { ok: verification.status === "connected", ...(verification.error ? { error: verification.error } : {}) },
      };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/check",
    async (request): Promise<{ host: CloudHost; verification: { ok: boolean; error?: string } }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await store.getHost(workspaceId, hostId);
      if (!host) throw new NotFoundError(`Host ${hostId} was not found`);
      if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
      const credential = host.credentialCiphertext ? decryptCredential(host.credentialCiphertext, key()) : null;
      const verification = await verifyHostEndpoint(host.endpointUrl, credential, fetchImpl);
      const updated = await store.updateHost(workspaceId, hostId, {
        status: verification.status,
        version: verification.version,
        capabilities: verification.capabilities,
        lastCheckedAt: verification.checkedAt,
      });
      if (!updated) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.checked",
        targetType: "host",
        targetId: hostId,
        metadata: { status: updated.status },
      });
      return {
        host: publicHost(updated),
        verification: { ok: verification.status === "connected", ...(verification.error ? { error: verification.error } : {}) },
      };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/hosts/:hostId/agents",
    async (request): Promise<{ agents: CloudHostAgent[] }> => {
      const account = await principalFor(request);
      const { workspaceId, hostId } = request.params as { workspaceId: string; hostId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const host = await store.getHost(workspaceId, hostId);
      if (!host) throw new NotFoundError(`Host ${hostId} was not found`);
      if (!host.endpointUrl) throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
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
      const deleted = await store.deleteHost(workspaceId, hostId);
      if (!deleted) throw new NotFoundError(`Host ${hostId} was not found`);
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "host.deleted",
        targetType: "host",
        targetId: hostId,
      });
      reply.code(200);
      return { ok: true };
    },
  );
}
