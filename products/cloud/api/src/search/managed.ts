import type { CloudAccount, CloudInferenceGrant, CloudWorkspace } from "@kasitek-labs/contracts";
import type { CloudConfig } from "../config.js";
import type { CloudStore, HostRecord } from "../store/types.js";
import type { FetchLike } from "../hosts/verify.js";
import { validateEndpointForRouting } from "../hosts/verify.js";
import { CloudHttpError } from "../http/errors.js";
import type { CloudTokenAuthority } from "../pairing/tokens.js";
import {
  agentServerRequest,
  requireActivePairedHost,
} from "../pairing/delegation.js";
import type { CloudBillingClient } from "../billing/client.js";
import {
  billingHttpError,
  canUseManagedWebSearch,
  loadWorkspaceBilling,
} from "../billing/service.js";
import {
  createWorkspaceInferenceGrant,
  grantStatus,
  publicInferenceGrant,
} from "../inference/grants.js";

export const MANAGED_SEARCH_PROVIDER = "remote" as const;

export function managedSearchGrantLabel(hostId: string): string {
  return `Nexus search · ${hostId}`.slice(0, 80);
}

export interface ManagedSearchProvisionResult {
  provisioned: boolean;
  preserved?: "byok" | "already_provisioned";
  rotated?: boolean;
  grant?: CloudInferenceGrant;
}

interface WebSearchProviderView {
  id: string;
  hasApiKey: boolean;
}

interface WebSearchView {
  provider: string;
  enabled: boolean;
  providers: WebSearchProviderView[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    return null;
  }
}

function agentError(response: Response, payload: unknown, fallbackCode: string): CloudHttpError {
  const record = isRecord(payload) ? payload : null;
  const nested = record && isRecord(record.error) ? record.error : null;
  const code =
    typeof nested?.code === "string"
      ? nested.code
      : typeof record?.code === "string"
        ? record.code
        : fallbackCode;
  const message =
    typeof nested?.message === "string"
      ? nested.message
      : typeof record?.message === "string"
        ? record.message
        : `Agent Server returned HTTP ${response.status}`;
  const status = response.status >= 400 && response.status < 500 ? response.status : 502;
  return new CloudHttpError(status, code, message.slice(0, 300));
}

function parseWebSearchView(payload: unknown): WebSearchView | null {
  if (!isRecord(payload)) return null;
  const provider = typeof payload.provider === "string" ? payload.provider : "";
  const providers = Array.isArray(payload.providers)
    ? payload.providers
        .filter(isRecord)
        .map((entry) => ({
          id: typeof entry.id === "string" ? entry.id : "",
          hasApiKey: entry.hasApiKey === true,
        }))
        .filter((entry) => entry.id.length > 0)
    : [];
  return {
    provider,
    enabled: payload.enabled === true,
    providers,
  };
}

function hostEndpoint(host: HostRecord): string {
  if (!host.endpointUrl) {
    throw new CloudHttpError(409, "HOST_NOT_CONNECTABLE", "Host has no endpoint URL");
  }
  try {
    validateEndpointForRouting(host.endpointUrl, "proxy");
  } catch (error) {
    throw new CloudHttpError(
      409,
      "INVALID_HOST_CONFIG",
      error instanceof Error ? error.message : "Invalid routing configuration",
    );
  }
  return host.endpointUrl.replace(/\/+$/, "");
}

async function agentServerJson(
  fetchImpl: FetchLike,
  tokens: CloudTokenAuthority,
  store: CloudStore,
  input: {
    account: CloudAccount;
    workspaceId: string;
    host: HostRecord;
    method: string;
    url: string;
    body?: string;
    config: CloudConfig;
    billing?: CloudBillingClient | null;
  },
): Promise<{ response: Response; payload: unknown }> {
  const { response } = await agentServerRequest(fetchImpl, tokens, store, {
    account: input.account,
    workspaceId: input.workspaceId,
    host: input.host,
    method: input.method,
    url: input.url,
    headers: {
      accept: "application/json",
      ...(input.body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(input.body !== undefined ? { body: input.body } : {}),
    signal: AbortSignal.timeout(10_000),
    redirect: "error",
    config: input.config,
    ...(input.billing !== undefined ? { billing: input.billing } : {}),
  });
  const payload = await readJson(response);
  return { response, payload };
}

export async function provisionManagedSearchOnHost(input: {
  config: CloudConfig;
  store: CloudStore;
  tokens: CloudTokenAuthority;
  fetchImpl: FetchLike;
  billing?: CloudBillingClient | null;
  account: CloudAccount;
  workspace: CloudWorkspace;
  workspaceId: string;
  host: HostRecord;
  mode: "auto" | "rotate";
}): Promise<ManagedSearchProvisionResult> {
  const { config, store, tokens, fetchImpl, billing, account, workspace, workspaceId, host, mode } = input;
  if (!config.search.enabled || !config.search.provider || !config.search.apiKey) {
    throw new CloudHttpError(
      503,
      "SEARCH_NOT_CONFIGURED",
      "Managed web search is not configured for this gateway",
    );
  }
  if (!billing) {
    throw new CloudHttpError(
      503,
      "BILLING_NOT_CONFIGURED",
      "Managed web search requires the billing service to be configured",
    );
  }
  let snapshot;
  try {
    snapshot = await loadWorkspaceBilling(store, billing, workspaceId, { config });
  } catch (error) {
    throw billingHttpError(error);
  }
  if (!canUseManagedWebSearch(snapshot)) {
    throw new CloudHttpError(
      402,
      "PLAN_REQUIRED",
      "Managed web search requires a Starter plan or higher",
      { details: { feature: "agents.feature.web_search", requiredPlan: "kasitek-starter" } },
    );
  }
  requireActivePairedHost(host);
  if (host.routingMode !== "proxy") {
    throw new CloudHttpError(
      409,
      "HOST_DIRECT_ONLY",
      "Direct connections configure managed search from the browser",
    );
  }
  if (!host.permissionCeiling.includes("web_search:manage")) {
    throw new CloudHttpError(
      409,
      "HOST_PERMISSION_REQUIRED",
      "Paired host permission ceiling does not include web_search:manage",
    );
  }
  const endpoint = hostEndpoint(host);

  // Two concurrent provision/rotate requests for one host must not read the
  // same old state, write different remote credentials and then revoke each
  // other's new grant. Serialize the remote state read, credential write and
  // old-grant cleanup per workspace host, across API processes when backed by
  // Postgres. Eligibility and request validation above stay outside the lock.
  return store.withWorkspaceHostLock(workspaceId, host.id, async () => {
    const capabilities = await agentServerJson(fetchImpl, tokens, store, {
      account,
      workspaceId,
      host,
      method: "GET",
      url: `${endpoint}/v1/capabilities`,
      config,
      billing,
    });
    if (!capabilities.response.ok) {
      throw agentError(capabilities.response, capabilities.payload, "HOST_UNREACHABLE");
    }
    const caps = isRecord(capabilities.payload) ? capabilities.payload : {};
    const webSearchCaps = isRecord(caps.webSearch) ? caps.webSearch : {};
    const managed = isRecord(webSearchCaps.managedSearch) ? webSearchCaps.managedSearch : {};
    if (managed.configured !== true || managed.provider !== MANAGED_SEARCH_PROVIDER) {
      throw new CloudHttpError(
        409,
        "MANAGED_SEARCH_NOT_CONFIGURED",
        "Agent Server has not enabled managed web search: set KASITEK_SEARCH_URL and restart",
      );
    }
    if (webSearchCaps.canManage === false) {
      throw new CloudHttpError(
        403,
        "HOST_PERMISSION_REQUIRED",
        "Agent Server does not permit web search management for this delegated identity",
      );
    }

    const current = await agentServerJson(fetchImpl, tokens, store, {
      account,
      workspaceId,
      host,
      method: "GET",
      url: `${endpoint}/v1/web-search`,
      config,
      billing,
    });
    if (!current.response.ok) {
      throw agentError(current.response, current.payload, "WEB_SEARCH_UNAVAILABLE");
    }
    const view = parseWebSearchView(current.payload);
    if (!view) {
      throw new CloudHttpError(502, "WEB_SEARCH_INVALID", "Agent Server returned invalid web search settings");
    }
    const byId = new Map(view.providers.map((entry) => [entry.id, entry]));
    const remoteHasKey = byId.get(MANAGED_SEARCH_PROVIDER)?.hasApiKey === true;
    const anyByokKey = view.providers.some(
      (entry) => entry.id !== MANAGED_SEARCH_PROVIDER && entry.hasApiKey,
    );
    if (mode === "auto" && (anyByokKey || remoteHasKey)) {
      return {
        provisioned: false,
        preserved: remoteHasKey ? "already_provisioned" : "byok",
      };
    }
    if (view.provider !== MANAGED_SEARCH_PROVIDER && anyByokKey) {
      return { provisioned: false, preserved: "byok" };
    }

    const label = managedSearchGrantLabel(host.id);
    const created = await createWorkspaceInferenceGrant({
      store,
      config,
      workspaceId,
      accountId: account.id,
      label,
    });
    try {
      const update = await agentServerJson(fetchImpl, tokens, store, {
        account,
        workspaceId,
        host,
        method: "PUT",
        url: `${endpoint}/v1/web-search`,
        config,
        billing,
        body: JSON.stringify({
          provider: MANAGED_SEARCH_PROVIDER,
          apiKey: created.token,
          ...(remoteHasKey ? {} : { enabled: true }),
        }),
      });
      if (!update.response.ok) {
        throw agentError(update.response, update.payload, "WEB_SEARCH_PROVISION_FAILED");
      }
      const updatedView = parseWebSearchView(update.payload);
      if (!updatedView || updatedView.provider !== MANAGED_SEARCH_PROVIDER) {
        throw new CloudHttpError(
          502,
          "WEB_SEARCH_PROVISION_FAILED",
          "Agent Server did not accept managed web search settings",
        );
      }
    } catch (error) {
      await store.revokeInferenceGrant(workspaceId, created.grant.id, account.id).catch(() => undefined);
      throw error;
    }

    // Rotate: revoke earlier active managed-search grants for this host after
    // the Agent Server has switched to the new credential.
    const grants = await store.listInferenceGrants(workspaceId);
    for (const grant of grants) {
      if (grant.id === created.grant.id || grant.label !== label) continue;
      if (grantStatus(grant) !== "active") continue;
      await store.revokeInferenceGrant(workspaceId, grant.id, account.id).catch(() => undefined);
    }

    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: "host.managed_search.provisioned",
      targetType: "host",
      targetId: host.id,
      metadata: {
        rotated: remoteHasKey,
        grantId: created.grant.id,
        tokenPrefix: created.grant.tokenPrefix,
        workspaceId: workspace.id,
        mode,
      },
    });
    return {
      provisioned: true,
      rotated: remoteHasKey,
      grant: publicInferenceGrant(created.grant),
    };
  });
}

export async function autoProvisionManagedSearchOnHost(input: {
  config: CloudConfig;
  store: CloudStore;
  tokens: CloudTokenAuthority;
  fetchImpl: FetchLike;
  billing?: CloudBillingClient | null;
  account: CloudAccount;
  workspace: CloudWorkspace;
  workspaceId: string;
  host: HostRecord;
}): Promise<ManagedSearchProvisionResult | null> {
  const { config, billing, host } = input;
  if (
    !config.search.enabled ||
    !billing ||
    host.routingMode !== "proxy" ||
    !host.permissionCeiling.includes("web_search:manage")
  ) {
    return null;
  }
  try {
    return await provisionManagedSearchOnHost({ ...input, mode: "auto" });
  } catch {
    // Pairing must still succeed when billing, eligibility or the optional
    // managed search configuration is unavailable.
    return null;
  }
}

export async function revokeManagedSearchOnHost(input: {
  config: CloudConfig;
  store: CloudStore;
  tokens: CloudTokenAuthority;
  fetchImpl: FetchLike;
  billing?: CloudBillingClient | null;
  account: CloudAccount;
  workspace: CloudWorkspace;
  workspaceId: string;
  host: HostRecord;
}): Promise<{ ok: true; revokedGrants: number; remoteRemoved?: boolean }> {
  const { config, store, tokens, fetchImpl, billing, account, workspace, workspaceId, host } = input;
  return store.withWorkspaceHostLock(workspaceId, host.id, async () => {
    let remoteRemoved: boolean | undefined;
    if (
      host.routingMode === "proxy" &&
      host.pairingStatus === "active" &&
      host.endpointUrl &&
      host.permissionCeiling.includes("web_search:manage")
    ) {
      try {
        const endpoint = hostEndpoint(host);
        const { response } = await agentServerJson(fetchImpl, tokens, store, {
          account,
          workspaceId,
          host,
          method: "DELETE",
          url: `${endpoint}/v1/web-search/credentials/${MANAGED_SEARCH_PROVIDER}`,
          config,
          billing,
        });
        remoteRemoved = response.ok;
      } catch {
        remoteRemoved = false;
      }
    }
    const label = managedSearchGrantLabel(host.id);
    const grants = await store.listInferenceGrants(workspaceId);
    let revokedGrants = 0;
    for (const grant of grants) {
      if (grant.label !== label || grant.revokedAt) continue;
      const revoked = await store.revokeInferenceGrant(workspaceId, grant.id, account.id);
      if (revoked) revokedGrants += 1;
    }
    await store.recordAudit({
      workspaceId,
      accountId: account.id,
      action: "host.managed_search.revoked",
      targetType: "host",
      targetId: host.id,
      metadata: {
        revokedGrants,
        ...(remoteRemoved !== undefined ? { remoteRemoved } : {}),
        workspaceId: workspace.id,
      },
    });
    return {
      ok: true,
      revokedGrants,
      ...(remoteRemoved !== undefined ? { remoteRemoved } : {}),
    };
  });
}
