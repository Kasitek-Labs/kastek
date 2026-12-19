import type { FastifyInstance } from "fastify";
import type { CloudUsageSummary } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";

export function registerUsageRoutes(
  app: FastifyInstance,
  options: { store: CloudStore; principalFor: PrincipalResolver },
): void {
  const { store, principalFor } = options;

  app.get(
    "/api/v1/workspaces/:workspaceId/usage",
    async (request): Promise<{ usage: CloudUsageSummary }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      return { usage: await store.usageSummary(workspaceId) };
    },
  );
}
