import type { FastifyRequest } from "fastify";
import type { SpectraStore } from "../store/types.js";
import type { SpectraAccount, SpectraWorkspace, WorkspaceRole } from "../types.js";
import { SpectraError, forbidden, notFound } from "../errors.js";

export type PrincipalResolver = (request: FastifyRequest) => Promise<SpectraAccount>;

export function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

export function createDevelopmentAuth(store: SpectraStore): PrincipalResolver {
  return async (request) => {
    const email = (headerValue(request.headers["x-spectra-account-email"]) ?? "owner@kasitek.local").trim().toLowerCase();
    const displayName = (headerValue(request.headers["x-spectra-account-name"]) ?? "Workspace owner").trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new SpectraError(400, "INVALID_DEV_ACCOUNT", "x-spectra-account-email must be a valid email address");
    }
    if (displayName.length < 1 || displayName.length > 120) {
      throw new SpectraError(400, "INVALID_DEV_ACCOUNT", "x-spectra-account-name must be 1-120 characters");
    }
    return store.ensureAccount({ issuer: "development", subject: email, email, displayName });
  };
}

const ROLE_RANK: Record<WorkspaceRole, number> = { viewer: 1, runner: 2, editor: 3, owner: 4 };

export function roleAtLeast(role: WorkspaceRole, required: WorkspaceRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[required];
}

export interface WorkspaceContext {
  account: SpectraAccount;
  workspace: SpectraWorkspace;
  role: WorkspaceRole;
}

/**
 * Resolve current access on every request. There is no cached membership: a
 * revoked member or downgraded role loses access on their next request, and
 * removing a member cancels their queued/running runs.
 */
export async function requireWorkspace(
  store: SpectraStore,
  request: FastifyRequest,
  principalFor: PrincipalResolver,
  workspaceId: string,
  required: WorkspaceRole,
): Promise<WorkspaceContext> {
  const account = await principalFor(request);
  const membership = await store.getMembership(workspaceId, account.id);
  const workspace = await store.getWorkspace(workspaceId);
  if (!membership || !workspace) throw notFound("Workspace");
  if (!roleAtLeast(membership, required)) {
    throw forbidden(`This action requires the ${required} role or higher`);
  }
  return { account, workspace: { ...workspace, role: membership }, role: membership };
}
