import type { CloudHost } from "@kasitek-labs/contracts";

export type CloudHostPairingStatus = "unpaired" | "active" | "revoked";

export interface CloudHostView extends CloudHost {
  pairingId?: string | null;
  pairingStatus?: CloudHostPairingStatus;
  serverId?: string | null;
  serverOrigin?: string | null;
  permissionCeiling?: string[];
  cloudIssuer?: string | null;
}

export interface HostPairingDetails {
  pairingId: string;
  serverId: string;
  serverOrigin: string;
  cloudIssuer: string;
  cloudWorkspaceId: string;
  permissionCeiling: string[];
  permissions: string[];
  serverVersion: string | null;
}

export interface StartHostPairingResponse {
  mode: "direct" | "proxy";
  host?: CloudHostView;
  pendingId?: string;
  grantToken?: string;
  expiresAt?: string;
  pairing: HostPairingDetails;
}

export interface FinalizeHostPairingResponse {
  mode: "direct";
  host: CloudHostView;
}

export interface HostRevokeTokenResponse {
  token: string;
  tokenType: "DPoP";
  expiresAt: string;
  serverOrigin: string;
  pairingId: string;
}
