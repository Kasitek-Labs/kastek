import type { FastifyRequest } from "fastify";
import type { CloudAccount, CloudWorkspace } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import { NotFoundError } from "../store/errors.js";

export type PrincipalResolver = (request: FastifyRequest) => Promise<CloudAccount>;

export async function requireWorkspace(
  store: CloudStore,
  accountId: string,
  workspaceId: string,
): Promise<CloudWorkspace> {
  const workspace = await store.getWorkspace(accountId, workspaceId);
  if (!workspace) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
  return workspace;
}
