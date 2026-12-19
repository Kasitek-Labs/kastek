import type { FastifyInstance } from "fastify";
import type { CloudSessionResponse } from "@kasitek-labs/contracts";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "./session.js";

export function registerAccountRoutes(
  app: FastifyInstance,
  options: { store: CloudStore; principalFor: PrincipalResolver },
): void {
  const { store, principalFor } = options;

  app.get("/api/v1/session", async (request): Promise<CloudSessionResponse> => {
    const account = await principalFor(request);
    await store.ensureDefaultWorkspace(account.id);
    const workspaces = await store.listWorkspaces(account.id);
    return { account, workspaces };
  });
}
