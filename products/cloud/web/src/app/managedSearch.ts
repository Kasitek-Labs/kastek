import type { CloudInferenceStatus } from "@kasitek-labs/contracts";
import { apiV1 } from "../nexus-ui/api";
import { fetchProviderCapabilities } from "../nexus-ui/providerConnections";
import { cloudApi } from "./api";

export interface WebSearchSettingsView {
  provider?: string;
  enabled?: boolean;
  providers?: Array<{
    id: string;
    name?: string;
    hasApiKey?: boolean;
    managed?: boolean;
  }>;
  managedSearch?: {
    configured?: boolean;
    provider?: string;
    hasApiKey?: boolean;
  };
}

export type ManagedSearchEnsureResult =
  | { provisioned: true; grantId: string }
  | {
      provisioned: false;
      reason:
        | "not_eligible"
        | "not_configured"
        | "not_permitted"
        | "byok_preserved"
        | "already_provisioned";
    };

export function managedSearchGrantLabel(hostId: string): string {
  return `Nexus search · ${hostId}`.slice(0, 80);
}

/**
 * Mirrors managed inference auto-provisioning for a paired Agent Server that
 * opted into KASITEK_SEARCH_URL. Existing BYOK credentials and explicit
 * provider selections are never replaced.
 */
export async function ensureManagedWebSearch(input: {
  workspaceId: string;
  hostId: string;
  status: CloudInferenceStatus | null;
  canManageCloud: boolean;
}): Promise<ManagedSearchEnsureResult> {
  const { workspaceId, hostId, status, canManageCloud } = input;
  if (!status?.billing?.canUseManagedSearch) {
    return { provisioned: false, reason: "not_eligible" };
  }
  if (!status.search?.configured) {
    return { provisioned: false, reason: "not_configured" };
  }
  if (!canManageCloud) {
    return { provisioned: false, reason: "not_permitted" };
  }
  const capabilities = await fetchProviderCapabilities();
  if (
    !capabilities.webSearch?.canManage ||
    !capabilities.webSearch.managedSearch.configured
  ) {
    return { provisioned: false, reason: "not_permitted" };
  }
  const current = await apiV1<WebSearchSettingsView>("GET", "/v1/web-search");
  const providers = current.providers ?? [];
  const anyByokKey = providers.some(
    (provider) => provider.id !== "remote" && provider.hasApiKey === true,
  );
  const remoteHasKey = providers.some(
    (provider) => provider.id === "remote" && provider.hasApiKey === true,
  );
  if (anyByokKey) {
    return { provisioned: false, reason: "byok_preserved" };
  }
  if (remoteHasKey) {
    return { provisioned: false, reason: "already_provisioned" };
  }
  if (current.provider && current.provider !== "remote" && current.provider !== "tavily" && current.provider !== "brave" && current.provider !== "exa") {
    return { provisioned: false, reason: "byok_preserved" };
  }
  const created = await cloudApi.createInferenceGrant(workspaceId, {
    label: managedSearchGrantLabel(hostId),
  });
  try {
    await apiV1<WebSearchSettingsView>("PUT", "/v1/web-search", {
      provider: "remote",
      apiKey: created.token,
      enabled: true,
    });
  } catch (cause) {
    await cloudApi.revokeInferenceGrant(workspaceId, created.grant.id).catch(() => undefined);
    throw cause;
  }
  return { provisioned: true, grantId: created.grant.id };
}
