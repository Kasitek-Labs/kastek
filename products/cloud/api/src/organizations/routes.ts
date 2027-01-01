import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { CloudConfig } from "../config.js";
import type { CloudStore, WorkspaceOrganizationLink } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import type { FetchLike } from "../hosts/verify.js";
import {
  createCoreOrganizationClient,
  type CoreOrganizationClient,
} from "./core.js";

const linkOrganizationSchema = z
  .object({
    organizationId: z.string().trim().min(1).max(256),
  })
  .strict();

function publicLink(link: WorkspaceOrganizationLink | null) {
  return link
    ? {
        organizationId: link.organizationId,
        organizationName: link.organizationName,
        linkedAt: link.linkedAt,
      }
    : null;
}

export function registerOrganizationRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    fetchImpl: FetchLike;
  },
): void {
  const { config, store, principalFor, fetchImpl } = options;
  const coreClient: CoreOrganizationClient | null = config.core
    ? createCoreOrganizationClient(config.core, fetchImpl)
    : null;

  const identityFor = async (accountId: string): Promise<{ issuer: string; subject: string }> => {
    const identity = await store.getAccountIdentity(accountId);
    if (!identity) {
      throw new CloudHttpError(503, "IDENTITY_UNAVAILABLE", "Account identity is unavailable");
    }
    return identity;
  };

  app.get("/api/v1/workspaces/:workspaceId/organization", async (request) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await requireWorkspace(store, account.id, workspaceId);
    const link = await store.getWorkspaceOrganization(workspaceId);
    if (!coreClient) {
      return {
        mode: "standalone" as const,
        link: publicLink(link),
        organizations: [],
        canSelect: false,
      };
    }
    const organizations = await coreClient.listOrganizations(await identityFor(account.id));
    return {
      mode: "core" as const,
      link: publicLink(link),
      organizations,
      canSelect: workspace.role === "owner" && link === null,
    };
  });

  app.post("/api/v1/workspaces/:workspaceId/organization", async (request) => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await requireWorkspace(store, account.id, workspaceId);
    if (workspace.role !== "owner") {
      throw new CloudHttpError(403, "FORBIDDEN", "Workspace owner role required");
    }
    if (!coreClient) {
      throw new CloudHttpError(
        409,
        "ORGANIZATION_LINKING_UNAVAILABLE",
        "Organization linking is not configured for this deployment",
      );
    }
    const input = linkOrganizationSchema.parse(request.body ?? {});
    const organizations = await coreClient.listOrganizations(await identityFor(account.id));
    const selected = organizations.find((organization) => organization.id === input.organizationId);
    if (!selected) {
      throw new CloudHttpError(403, "ORGANIZATION_FORBIDDEN", "Organization access denied");
    }
    if (!selected.billingOwner || selected.membershipRole !== "OWNER") {
      throw new CloudHttpError(403, "ORGANIZATION_FORBIDDEN", "Organization owner role required");
    }
    const { link, created } = await store.linkWorkspaceOrganization({
      workspaceId,
      organizationId: selected.id,
      organizationName: selected.name,
      linkedByAccountId: account.id,
    });
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: created ? "workspace.organization.linked" : "workspace.organization.link_replayed",
      targetType: "organization",
      targetId: selected.id,
      metadata: { organizationId: selected.id, created },
    });
    return {
      mode: "core" as const,
      link: publicLink(link),
      organizations,
      canSelect: false,
    };
  });
}
