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

export type HostEnrollmentStatus =
  | "pending"
  | "awaiting_confirmation"
  | "connected"
  | "cancelled"
  | "expired"
  | "failed";

export type HostEnrollmentPreset = "readonly" | "operator" | "full";

export interface HostEnrollmentView {
  id: string;
  workspaceId: string;
  workspaceName: string;
  product: "nexus";
  issuer: string;
  status: HostEnrollmentStatus;
  name: string;
  routingMode: "direct" | "proxy" | null;
  expectedServerUrl: string | null;
  requestedPermissions: string[];
  claimedServerId: string | null;
  claimedServerOrigin: string | null;
  claimedServerKeyThumbprint: string | null;
  claimedServerVersion: string | null;
  claimedCapabilities: string[];
  pairingId: string | null;
  approvedPermissions: string[];
  effectivePermissions: string[];
  hostId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: string;
  claimedAt: string | null;
  confirmedAt: string | null;
  completedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  approvalUrl: string;
}

export interface BrowserApprovalHandoff {
  origin: string;
  url: string;
}

export interface CreateHostEnrollmentResponse {
  enrollment: HostEnrollmentView;
  token: string;
  expiresAt: string;
  commands: {
    docker: string;
    cli: string;
    env: string;
  };
  approvalUrl: string;
  browserApproval: BrowserApprovalHandoff | null;
}

export type ConfirmHostEnrollmentResponse =
  | {
      mode: "proxy";
      enrollment: HostEnrollmentView;
      host: CloudHostView;
    }
  | {
      mode: "direct";
      enrollment: HostEnrollmentView;
      grantToken: string;
      activateUrl: string;
      pairingId: string;
      enrollmentId: string;
    };

export interface FinalizeHostEnrollmentResponse {
  mode: "direct";
  enrollment: HostEnrollmentView;
  host: CloudHostView;
}

export interface DiscoverHostResponse {
  reachable: boolean;
  serverOrigin: string;
  enrollmentSupported: boolean;
  interactiveApprovalSupported: boolean;
  legacyCodeSupported: boolean;
  serverId: string | null;
  keyThumbprint: string | null;
  modes: string[];
  protocolVersion: string | null;
}
