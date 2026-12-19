import type { FastifyInstance } from "fastify";
import { createDeploymentSchema, type CloudDeployment } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";

export function registerDeploymentRoutes(
  app: FastifyInstance,
  options: { store: CloudStore; principalFor: PrincipalResolver },
): void {
  const { store, principalFor } = options;

  app.get(
    "/api/v1/workspaces/:workspaceId/deployments",
    async (request): Promise<{ deployments: CloudDeployment[] }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      return { deployments: await store.listDeployments(workspaceId) };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/deployments",
    async (request, reply): Promise<{ deployment: CloudDeployment }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const input = createDeploymentSchema.parse(request.body);
      const deployment = await store.createDeployment({
        workspaceId,
        hostId: null,
        name: input.name,
        status: "provisioning",
        region: input.region ?? null,
      });
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "deployment.requested",
        targetType: "deployment",
        targetId: deployment.id,
        metadata: { name: deployment.name, region: deployment.region },
      });
      reply.code(201);
      return { deployment };
    },
  );
}
