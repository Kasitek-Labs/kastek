import type { CloudHost } from "@kasitek-labs/contracts";
import type { CloudHostPairingStatus, HostRecord } from "../store/types.js";

export interface PublicCloudHost extends CloudHost {
  pairingId: string | null;
  pairingStatus: CloudHostPairingStatus;
  serverId: string | null;
  serverOrigin: string | null;
  permissionCeiling: string[];
  cloudIssuer: string | null;
}

export function publicHost(record: HostRecord): PublicCloudHost {
  return {
    id: record.id,
    workspaceId: record.workspaceId,
    name: record.name,
    kind: record.kind,
    endpointUrl: record.endpointUrl,
    routingMode: record.routingMode,
    deviceId: record.deviceId,
    status: record.status,
    version: record.version,
    capabilities: record.capabilities,
    serverIdentity: record.serverIdentity,
    lastCheck: record.lastCheck,
    lastCheckedAt: record.lastCheckedAt,
    hasCredential: record.hasCredential,
    pairingId: record.pairingId,
    pairingStatus: record.pairingStatus,
    serverId: record.serverId,
    serverOrigin: record.serverOrigin,
    permissionCeiling: record.permissionCeiling,
    cloudIssuer: record.cloudIssuer,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
