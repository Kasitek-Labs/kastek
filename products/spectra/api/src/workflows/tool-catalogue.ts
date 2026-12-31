import type { FastifyInstance } from "fastify";
import { toolCatalogue } from "../tool-catalogue.js";
import { type WorkflowDeps, workspaceParam } from "./util.js";

export function registerToolCatalogueRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  app.get("/api/workspaces/:workspaceId/tool-catalogue", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    return toolCatalogue();
  });
}
