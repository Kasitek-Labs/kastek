import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type {
  CloudBillingOverview,
  BillingInvoiceSummary,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudBillingClient } from "./client.js";
import { billingHttpError, loadWorkspaceBilling } from "./service.js";

const creditPackCheckoutSchema = z
  .object({
    idempotencyKey: z.string().trim().min(1).max(128),
    returnUrl: z.string().trim().url().max(2048).optional(),
    packKey: z.string().trim().min(1).max(120),
  })
  .strict();

function requireWorkspaceManager(role: string): void {
  if (role !== "owner" && role !== "admin") {
    throw new CloudHttpError(403, "FORBIDDEN", "Workspace owner or admin role required");
  }
}

function checkoutReturnUrl(config: CloudConfig, override?: string): string {
  if (override) return override;
  const base = (config.frontendUrl ?? config.publicUrl).replace(/\/+$/, "");
  return `${base}/usage`;
}

function disabledOverview(tenantId: string): CloudBillingOverview {
  return {
    configured: false,
    linked: false,
    organization: null,
    organizationLinkRequired: false,
    accountId: null,
    tenantId,
    access: null,
    revision: null,
    plan: null,
    subscription: null,
    features: {},
    limits: {},
    meters: {},
    credits: null,
    usage: null,
    plans: [],
    creditPacks: [],
    invoices: [],
    grants: [],
    ledger: [],
  };
}

export async function buildBillingOverview(
  config: CloudConfig,
  store: CloudStore,
  billing: CloudBillingClient | null,
  workspaceId: string,
): Promise<CloudBillingOverview> {
  if (!billing) return disabledOverview(workspaceId);
  const link = config.core ? await store.getWorkspaceOrganization(workspaceId) : null;
  if (config.core && !link) {
    return {
      ...disabledOverview(workspaceId),
      configured: true,
      organizationLinkRequired: true,
    };
  }
  const snapshot = await loadWorkspaceBilling(store, billing, workspaceId, { config });
  const [creditsResult, usageResult, packsResult, invoicesResult] =
    await Promise.allSettled([
      billing.credits(workspaceId),
      billing.usageSummary(workspaceId),
      billing.creditPacks(),
      billing.invoices(workspaceId),
    ]);
  const creditView =
    creditsResult.status === "fulfilled"
      ? creditsResult.value
      : { credits: snapshot.credits, grants: [], ledger: [] };
  return {
    configured: true,
    linked: true,
    organization: link
      ? { id: link.organizationId, name: link.organizationName }
      : null,
    organizationLinkRequired: false,
    accountId: snapshot.accountId,
    tenantId: workspaceId,
    access: snapshot.access,
    revision: snapshot.revision,
    plan: snapshot.plan,
    subscription: snapshot.subscription,
    features: snapshot.features,
    limits: snapshot.limits,
    meters: snapshot.meters,
    credits: creditView.credits,
    usage: usageResult.status === "fulfilled" ? usageResult.value : null,
    plans: [],
    creditPacks: packsResult.status === "fulfilled" ? packsResult.value : [],
    invoices: invoicesResult.status === "fulfilled" ? invoicesResult.value : [],
    grants: creditView.grants,
    ledger: creditView.ledger,
  };
}

export function registerBillingRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, billing } = options;
  const requireBilling = (): CloudBillingClient => {
    if (!billing)
      throw new CloudHttpError(
        503,
        "BILLING_NOT_CONFIGURED",
        "Billing service is not configured",
      );
    return billing;
  };

  app.get(
    "/api/v1/workspaces/:workspaceId/billing/overview",
    async (request): Promise<{ billing: CloudBillingOverview }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      return {
        billing: await buildBillingOverview(config, store, billing ?? null, workspaceId),
      };
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/billing/ledger",
    async (request) => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const client = requireBilling();
      await loadWorkspaceBilling(store, client, workspaceId, { config });
      try {
        return await client.credits(workspaceId);
      } catch (error) {
        throw billingHttpError(error);
      }
    },
  );

  app.get(
    "/api/v1/workspaces/:workspaceId/billing/invoices",
    async (request): Promise<{ invoices: BillingInvoiceSummary[] }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      const client = requireBilling();
      await loadWorkspaceBilling(store, client, workspaceId, { config });
      try {
        return { invoices: await client.invoices(workspaceId) };
      } catch (error) {
        throw billingHttpError(error);
      }
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/billing/checkout/credit-pack",
    async (request) => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const client = requireBilling();
      const input = creditPackCheckoutSchema.parse(request.body ?? {});
      if (config.core) await loadWorkspaceBilling(store, client, workspaceId, { config });
      const contact = await store.getWorkspaceBillingContact(workspaceId);
      const email = contact?.billingEmail ?? account.email;
      let checkout;
      try {
        checkout = await client.checkoutCreditPack({
          tenantId: workspaceId,
          packKey: input.packKey,
          email,
          idempotencyKey: input.idempotencyKey,
          returnUrl: checkoutReturnUrl(config, input.returnUrl),
        });
      } catch (error) {
        throw billingHttpError(error);
      }
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "billing.checkout.credit_pack",
        targetType: "billing_checkout",
        targetId: checkout.reference,
        metadata: { packKey: checkout.packKey, reused: checkout.reused },
      });
      return { checkout };
    },
  );

  app.post(
    "/api/v1/workspaces/:workspaceId/billing/checkout/:reference/verify",
    async (request) => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string; reference: string };
      const workspace = await requireWorkspace(store, account.id, workspaceId);
      requireWorkspaceManager(workspace.role);
      const client = requireBilling();
      if (config.core) await loadWorkspaceBilling(store, client, workspaceId, { config });
      const reference = z
        .string()
        .trim()
        .min(1)
        .max(256)
        .parse((request.params as { reference: string }).reference);
      let verification;
      try {
        verification = await client.verifyCheckout(workspaceId, reference);
      } catch (error) {
        throw billingHttpError(error);
      }
      await store.recordAudit({
        workspaceId,
        accountId: account.id,
        action: "billing.checkout.verify",
        targetType: "billing_checkout",
        targetId: reference,
        metadata: {
          status: verification.status,
          kind: verification.kind ?? "subscription",
        },
      });
      return { verification };
    },
  );
}
