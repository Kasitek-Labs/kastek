import type {
  CloudAccount,
  CloudWorkspace,
  CloudWorkspaceRole,
} from "@kasitek-labs/contracts";
import type { CloudStore, HostRecord } from "../store/types.js";
import type { CloudConfig } from "../config.js";
import { CloudHttpError } from "../http/errors.js";
import { NotFoundError } from "../store/errors.js";
import type { FetchLike } from "../hosts/verify.js";
import {
  BillingRequestError,
  type CloudBillingClient,
} from "../billing/client.js";
import {
  billingHttpError,
  loadWorkspaceBilling,
} from "../billing/service.js";
import {
  NEXUS_PRODUCT,
  PAIRING_TOKEN_TTL_SECONDS,
  permissionsForRole,
  type CloudTokenAuthority,
} from "./tokens.js";

export async function liveWorkspace(
  store: CloudStore,
  accountId: string,
  workspaceId: string,
): Promise<CloudWorkspace> {
  const workspace = await store.getWorkspace(accountId, workspaceId);
  if (!workspace) throw new NotFoundError(`Workspace ${workspaceId} was not found`);
  return workspace;
}

export async function liveWorkspaceWithRole(
  store: CloudStore,
  accountId: string,
  workspaceId: string,
  roles: readonly CloudWorkspaceRole[],
): Promise<CloudWorkspace> {
  const workspace = await liveWorkspace(store, accountId, workspaceId);
  if (!roles.includes(workspace.role)) {
    throw new CloudHttpError(403, "FORBIDDEN", "Workspace owner or admin role is required");
  }
  return workspace;
}

export function requireActivePairedHost(host: HostRecord): void {
  if (host.pairingStatus !== "active" || !host.pairingId || !host.serverId || !host.serverOrigin) {
    throw new CloudHttpError(
      409,
      "HOST_REPAIR_REQUIRED",
      "This server link requires pairing with a new single-use code",
    );
  }
}

export interface IssuedDelegatedToken {
  token: string;
  expiresAt: string;
  permissions: string[];
}

/**
 * Admits the workspace member's shared organization seat before delegated
 * access is issued. Existing members keep access after a downgrade because
 * Billing admits the same membership reference idempotently; new members are
 * rejected when the current plan's shared seat cap is full.
 */
export async function admitWorkspaceMemberSeat(input: {
  store: CloudStore;
  config: CloudConfig;
  billing: CloudBillingClient;
  account: CloudAccount;
  workspace: CloudWorkspace;
}): Promise<void> {
  const { store, config, billing, account, workspace } = input;
  const identity = await store.getAccountIdentity(account.id);
  const admission = {
    tenantId: workspace.id,
    membershipRef: `nexus:workspace-member:${workspace.id}:${account.id}`,
    identity: {
      ...(identity ? { issuer: identity.issuer, subject: identity.subject } : {}),
      email: account.email,
    },
    status: "active" as const,
    role: workspace.role,
    metadata: {
      product: "agents",
      workspaceId: workspace.id,
      accountId: account.id,
    },
  };
  let result;
  try {
    result = await billing.admitSeat(admission);
  } catch (error) {
    if (error instanceof BillingRequestError && error.status === 404) {
      try {
        await loadWorkspaceBilling(store, billing, workspace.id, { config });
      } catch (linkError) {
        throw billingHttpError(linkError);
      }
      try {
        result = await billing.admitSeat(admission);
      } catch (retryError) {
        throw billingHttpError(retryError);
      }
    } else {
      throw billingHttpError(error);
    }
  }
  if (!result.admitted) {
    throw new CloudHttpError(
      403,
      "BILLING_LIMIT_REACHED",
      `This plan allows up to ${result.limit ?? "0"} organization seats`,
      { details: { used: result.used, limit: result.limit, remaining: result.remaining } },
    );
  }
}

export async function issueDelegatedAccessToken(
  tokens: CloudTokenAuthority,
  input: {
    account: CloudAccount;
    workspace: CloudWorkspace;
    host: HostRecord;
    channel: "direct" | "gateway";
    jkt: string;
    store?: CloudStore;
    config?: CloudConfig;
    billing?: CloudBillingClient | null;
  },
): Promise<IssuedDelegatedToken> {
  const { account, workspace, host, channel, jkt } = input;
  requireActivePairedHost(host);
  const permissions = permissionsForRole(workspace.role, host.permissionCeiling);
  if (permissions.length === 0) {
    throw new CloudHttpError(
      403,
      "NO_PAIRING_PERMISSIONS",
      "This workspace role has no permissions within the server's local ceiling",
    );
  }
  if (input.billing && input.store && input.config) {
    await admitWorkspaceMemberSeat({
      store: input.store,
      config: input.config,
      billing: input.billing,
      account,
      workspace,
    });
  }
  const signed = await tokens.sign(
    {
      type: "nexus-delegated-access",
      token_use: "nexus-delegated-access",
      aud: host.serverId,
      sub: account.id,
      email: account.email,
      name: account.displayName,
      workspace: workspace.id,
      pairing: host.pairingId,
      product: NEXUS_PRODUCT,
      permissions,
      channel,
      cnf: { jkt },
      scope: "nexus:server",
    },
    { expiresInSeconds: PAIRING_TOKEN_TTL_SECONDS },
  );
  return { token: signed.token, expiresAt: signed.expiresAt, permissions };
}

export async function signRevocationToken(
  tokens: CloudTokenAuthority,
  input: {
    account: CloudAccount;
    workspace: CloudWorkspace;
    host: HostRecord;
    jkt: string;
  },
): Promise<{ token: string; expiresAt: string; serverOrigin: string; pairingId: string }> {
  requireActivePairedHost(input.host);
  const signed = await tokens.sign(
    {
      type: "nexus-pairing-revoke",
      token_use: "nexus-pairing-revoke",
      aud: input.host.serverId,
      sub: input.account.id,
      workspace: input.workspace.id,
      pairing: input.host.pairingId,
      product: NEXUS_PRODUCT,
      cnf: { jkt: input.jkt },
    },
    { expiresInSeconds: PAIRING_TOKEN_TTL_SECONDS },
  );
  return {
    token: signed.token,
    expiresAt: signed.expiresAt,
    serverOrigin: input.host.serverOrigin!,
    pairingId: input.host.pairingId!,
  };
}

export async function agentServerRequest(
  fetchImpl: FetchLike,
  tokens: CloudTokenAuthority,
  store: CloudStore,
  input: {
    account: CloudAccount;
    workspaceId: string;
    host: HostRecord;
    method: string;
    url: string;
    headers?: HeadersInit;
    body?: BodyInit;
    signal?: AbortSignal;
    redirect?: RequestRedirect;
    config?: CloudConfig;
    billing?: CloudBillingClient | null;
  },
): Promise<{ response: Response; token: string; expiresAt: string }> {
  // Re-read live membership and role before every delegated token issuance.
  const workspace = await liveWorkspace(store, input.account.id, input.workspaceId);
  requireActivePairedHost(input.host);
  const delegated = await issueDelegatedAccessToken(tokens, {
    account: input.account,
    workspace,
    host: input.host,
    channel: "gateway",
    jkt: tokens.gatewayDpopJkt,
    store,
    ...(input.config ? { config: input.config } : {}),
    ...(input.billing !== undefined ? { billing: input.billing } : {}),
  });
  const headers = new Headers(input.headers);
  const proof = await tokens.createGatewayDpopProof({
    method: input.method,
    url: input.url,
    token: delegated.token,
  });
  headers.set("authorization", `DPoP ${delegated.token}`);
  headers.set("dpop", proof);
  const response = await fetchImpl(input.url, {
    method: input.method,
    headers,
    ...(input.body !== undefined ? { body: input.body } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
    redirect: input.redirect ?? "error",
  });
  return { response, token: delegated.token, expiresAt: delegated.expiresAt };
}

export async function revokeRemotePairing(
  fetchImpl: FetchLike,
  tokens: CloudTokenAuthority,
  input: {
    account: CloudAccount;
    workspace: CloudWorkspace;
    host: HostRecord;
  },
): Promise<boolean> {
  if (input.host.routingMode !== "proxy" || !input.host.endpointUrl) return false;
  try {
    requireActivePairedHost(input.host);
    const signed = await signRevocationToken(tokens, {
      account: input.account,
      workspace: input.workspace,
      host: input.host,
      jkt: tokens.gatewayDpopJkt,
    });
    const url = `${input.host.endpointUrl}/v1/pairing/revoke`;
    const proof = await tokens.createGatewayDpopProof({
      method: "POST",
      url,
      token: signed.token,
    });
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        authorization: `DPoP ${signed.token}`,
        dpop: proof,
      },
      body: "{}",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}
