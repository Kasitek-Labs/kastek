import type { FastifyRequest } from "fastify";
import type { CloudAccount, CloudWorkspace } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import { CloudHttpError } from "../http/errors.js";
import { NotFoundError } from "../store/errors.js";

export type PrincipalResolver = (request: FastifyRequest) => Promise<CloudAccount>;

function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function createDevelopmentAuth(store: CloudStore): PrincipalResolver {
  return async (request) => {
    const email = (headerValue(request.headers["x-cloud-account-email"]) ?? "owner@kasitek.local").trim().toLowerCase();
    const displayName = (headerValue(request.headers["x-cloud-account-name"]) ?? "Workspace owner").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new CloudHttpError(400, "INVALID_DEV_ACCOUNT", "x-cloud-account-email must be a valid email address");
    }
    if (displayName.length < 1 || displayName.length > 120) {
      throw new CloudHttpError(400, "INVALID_DEV_ACCOUNT", "x-cloud-account-name must be 1-120 characters");
    }
    return store.ensureAccount({ issuer: "development", subject: email, email, displayName });
  };
}

export async function requireWorkspace(
  store: CloudStore,
  accountId: string,
  workspaceId: string,
): Promise<CloudWorkspace> {
  const workspace = await store.getWorkspace(accountId, workspaceId);
  if (!workspace) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
  return workspace;
}
