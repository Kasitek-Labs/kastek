import type { FastifyInstance } from "fastify";
import type { TenantContext } from "../context.js";
import { bad, TenantError } from "../error.js";
import { access } from "./read-helpers.js";
import {
  agencyBillingClient,
  ensureAgencyBillingAccount,
} from "../capabilities/billing.js";

const BILLING_ROLES = ["owner", "admin"] as const;

export function registerBillingRoutes(
  app: FastifyInstance,
  context: TenantContext,
): void {
  app.get("/api/billing", async (request) => {
    const session = await access(request, context, BILLING_ROLES);
    const client = agencyBillingClient(context);
    if (!client)
      return {
        configured: false,
        snapshot: null,
        account: null,
        invoices: [],
        spendCaps: [],
      };
    await ensureAgencyBillingAccount(context, session.workspace_id);
    const [account, snapshot, invoices, spendCaps] = await Promise.all([
      client.account(session.workspace_id),
      client.snapshot(session.workspace_id).catch(() => null),
      client.invoices(session.workspace_id),
      client.spendCaps(session.workspace_id).catch(() => []),
    ]);
    return { configured: true, snapshot, account, invoices, spendCaps };
  });

  app.put("/api/billing/spend-caps", async (request) => {
    const session = await access(request, context, BILLING_ROLES);
    const client = agencyBillingClient(context);
    if (!client) throw new TenantError(503, "Customer billing is not configured");
    const body = (request.body ?? {}) as {
      workspaceId?: unknown;
      monthlyLimitMicroUsd?: unknown;
      active?: unknown;
    };
    const rawLimit = body.monthlyLimitMicroUsd;
    if (
      (typeof rawLimit !== "string" && typeof rawLimit !== "number") ||
      !/^\d+$/.test(String(rawLimit).trim())
    ) {
      throw bad("monthlyLimitMicroUsd must be a non-negative integer");
    }
    const workspaceId =
      typeof body.workspaceId === "string" && body.workspaceId.trim()
        ? body.workspaceId.trim()
        : session.workspace_id;
    await ensureAgencyBillingAccount(context, session.workspace_id);
    return client.upsertSpendCap({
      tenantId: session.workspace_id,
      targetProduct: "agency",
      workspaceId,
      monthlyLimitMicroUsd: String(rawLimit).trim(),
      active: typeof body.active === "boolean" ? body.active : true,
    });
  });

  app.delete("/api/billing/spend-caps/:id", async (request) => {
    const session = await access(request, context, BILLING_ROLES);
    const client = agencyBillingClient(context);
    if (!client) throw new TenantError(503, "Customer billing is not configured");
    const { id } = request.params as { id: string };
    if (!id?.trim()) throw bad("Spend cap id is required");
    await ensureAgencyBillingAccount(context, session.workspace_id);
    return client.deleteSpendCap(session.workspace_id, id.trim());
  });
}
