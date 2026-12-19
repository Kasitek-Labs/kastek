import type { FastifyInstance } from "fastify";
import { createWorkspaceSchema, type CloudWorkspace } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  options: { store: CloudStore; principalFor: PrincipalResolver },
): void {
  const { store, principalFor } = options;

  app.get("/api/v1/workspaces", async (request): Promise<{ workspaces: CloudWorkspace[] }> => {
    const account = await principalFor(request);
    return { workspaces: await store.listWorkspaces(account.id) };
  });

  app.post("/api/v1/workspaces", async (request, reply): Promise<{ workspace: CloudWorkspace }> => {
    const account = await principalFor(request);
    const input = createWorkspaceSchema.parse(request.body);
    const workspace = await store.createWorkspace(account.id, input.name);
    await store.recordAudit({
      workspaceId: workspace.id,
      accountId: account.id,
      action: "workspace.created",
      targetType: "workspace",
      targetId: workspace.id,
      metadata: { name: workspace.name },
    });
    reply.code(201);
    return { workspace };
  });

  app.get("/api/v1/workspaces/:workspaceId", async (request): Promise<{ workspace: CloudWorkspace }> => {
    const account = await principalFor(request);
    const { workspaceId } = request.params as { workspaceId: string };
    const workspace = await requireWorkspace(store, account.id, workspaceId);
    return { workspace };
  });
}
