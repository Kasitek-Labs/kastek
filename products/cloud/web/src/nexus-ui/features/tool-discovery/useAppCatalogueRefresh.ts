import { useEffect } from "react";
import { getNexusTransport } from "../../api";
import type { ConnectionState, RuntimeMode } from "../../context";
import { useTransportEpoch } from "../../providerConnections";
import {
  appCatalogueRefreshClaims,
  catalogueRefreshScopeKey,
  notifyCatalogueSyncStarted,
  requestBackgroundCatalogueRefresh,
  shouldRequestAppCatalogueRefresh,
} from "./catalogueRefresh";

/**
 * Requests one background registry refresh per app page lifetime per connected
 * server identity. The module-level claim registry dedupes StrictMode effect
 * replay, remounts and server switches back to an already-seen server.
 */
export function useAppCatalogueRefresh(input: {
  runtimeMode: RuntimeMode;
  connectionState: ConnectionState;
  tenantId: string | null | undefined;
}): void {
  const epoch = useTransportEpoch();
  const { runtimeMode, connectionState, tenantId } = input;

  useEffect(() => {
    if (!shouldRequestAppCatalogueRefresh({ runtimeMode, connectionState, tenantId })) return;
    const transport = getNexusTransport();
    if (!transport) return;
    const scopeKey = catalogueRefreshScopeKey(transport.apiUrl("/v1"), tenantId);
    if (!scopeKey || !appCatalogueRefreshClaims.claim(scopeKey)) return;
    void requestBackgroundCatalogueRefresh()
      .then((outcome) => {
        if (outcome.kind !== "started" && outcome.kind !== "in_progress") return;
        const current = getNexusTransport();
        if (!current) return;
        const currentScope = catalogueRefreshScopeKey(current.apiUrl("/v1"), tenantId);
        if (currentScope === scopeKey) notifyCatalogueSyncStarted();
      })
      .catch(() => undefined);
  }, [runtimeMode, connectionState, tenantId, epoch]);
}
