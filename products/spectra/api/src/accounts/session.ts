import type { FastifyRequest } from "fastify";
import type { SpectraStore } from "../store/types.js";
import type { SpectraAccount, SpectraWorkspace, WorkspaceRole } from "../types.js";
import { forbidden, notFound } from "../errors.js";
import { spectraMemberSeatAdmitted } from "./membership-seats.js";

export type PrincipalResolver = (request: FastifyRequest) => Promise<SpectraAccount>;

export function headerValue(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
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
  if (!(await spectraMemberSeatAdmitted(store, workspaceId, account.id))) {
    throw forbidden("Workspace seat admission is pending");
  }
  if (!roleAtLeast(membership, required)) {
    throw forbidden(`This action requires the ${required} role or higher`);
  }
  return { account, workspace: { ...workspace, role: membership }, role: membership };
}
