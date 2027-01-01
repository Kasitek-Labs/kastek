import type { FastifyInstance } from "fastify";
import type {
  BillingEntitlementSnapshot,
  CloudEntitlementSummary,
} from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore } from "../store/types.js";
import type { PrincipalResolver } from "../accounts/session.js";
import { requireWorkspace } from "../accounts/session.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudBillingClient } from "../billing/client.js";
import {
  billingHttpError,
  loadWorkspaceBillingSigned,
} from "../billing/service.js";

function numericLimit(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function entitlementSummaryFromSnapshot(
  snapshot: BillingEntitlementSnapshot,
  token: string | null,
): CloudEntitlementSummary {
  return {
    configured: true,
    linked: true,
    organizationLinkRequired: false,
    planKey: snapshot.plan?.key ?? null,
    planName: snapshot.plan?.name ?? null,
    features: Object.entries(snapshot.features)
      .filter(([, enabled]) => enabled === true)
      .map(([key]) => key)
      .sort(),
    limits: Object.fromEntries(
      Object.entries(snapshot.limits).map(([key, value]) => [
        key,
        numericLimit(value),
      ]),
    ),
    access: snapshot.access,
    revision: snapshot.revision,
    plan: snapshot.plan,
    featureFlags: { ...snapshot.features },
    meters: snapshot.meters,
    issuedAt: snapshot.issuedAt,
    expiresAt: snapshot.expiresAt,
    snapshot,
    token,
  };
}

export function disabledEntitlementSummary(): CloudEntitlementSummary {
  return {
    configured: false,
    linked: false,
    planKey: null,
    planName: null,
    features: [],
    limits: {},
    access: null,
    revision: null,
    plan: null,
    featureFlags: {},
    meters: {},
    issuedAt: null,
    expiresAt: null,
    snapshot: null,
    token: null,
  };
}

export function registerEntitlementRoutes(
  app: FastifyInstance,
  options: {
    config: CloudConfig;
    store: CloudStore;
    principalFor: PrincipalResolver;
    billing?: CloudBillingClient | null;
  },
): void {
  const { config, store, principalFor, billing } = options;

  app.get(
    "/api/v1/workspaces/:workspaceId/entitlements",
    async (request): Promise<{ entitlements: CloudEntitlementSummary }> => {
      const account = await principalFor(request);
      const { workspaceId } = request.params as { workspaceId: string };
      await requireWorkspace(store, account.id, workspaceId);
      if (!billing) {
        return { entitlements: disabledEntitlementSummary() };
      }
      if (config.core && !(await store.getWorkspaceOrganization(workspaceId))) {
        return {
          entitlements: {
            ...disabledEntitlementSummary(),
            configured: true,
            organizationLinkRequired: true,
          },
        };
      }
      try {
        const { snapshot, token } = await loadWorkspaceBillingSigned(
          store,
          billing,
          workspaceId,
          { config, forceFresh: true },
        );
        return { entitlements: entitlementSummaryFromSnapshot(snapshot, token) };
      } catch (error) {
        if (
          error instanceof CloudHttpError &&
          error.code === "ORGANIZATION_LINK_REQUIRED"
        ) {
          return {
            entitlements: {
              ...disabledEntitlementSummary(),
              configured: true,
              organizationLinkRequired: true,
            },
          };
        }
        throw billingHttpError(error);
      }
    },
  );
}
