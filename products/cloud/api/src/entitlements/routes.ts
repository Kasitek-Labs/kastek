import type { FastifyInstance } from "fastify";
import type { CloudEntitlementSummary } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";

export function registerEntitlementRoutes(
  app: FastifyInstance,
  options: { config: CloudConfig; store: CloudStore; principalFor: PrincipalResolver },
): void {
  const { config, store, principalFor } = options;

  app.get(
    "/api/v1/workspaces/:workspaceId/entitlements",
    async (request): Promise<{ entitlements: CloudEntitlementSummary }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const entitlements = await store.entitlements(workspaceId);
      return {
        entitlements: {
          ...entitlements,
          configured: config.billing.configured,
        },
      };
    },
  );
}
