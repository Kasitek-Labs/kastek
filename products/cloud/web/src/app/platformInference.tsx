import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { CloudHost, CloudInferenceStatus } from "@kasitek-labs/contracts";
import { CloudApiError, cloudApi } from "./api";
import { useCloud } from "./session";
import { inferenceFailureLabel, PlatformInferenceProvider } from "@/nexus-ui/platformInference";
import {
  clearProviderModelCache,
  createProviderConnection,
  fetchProviderCapabilities,
  fetchProviderConnections,
} from "@/nexus-ui/providerConnections";
import { ensureManagedWebSearch } from "./managedSearch";

export const MANAGED_INFERENCE_PRESET = "kasitek-auto";
export const MANAGED_INFERENCE_MODEL = "openrouter/free";
export const MANAGED_INFERENCE_CONNECTION_NAME = "Nexus Default";

export function platformInferenceError(error: unknown): string {
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  const label = inferenceFailureLabel(typeof code === "string" ? code : null);
  return error instanceof CloudApiError && error.retryAfterSeconds
    ? `${label}. Retry in ${error.retryAfterSeconds}s.`
    : label;
}

export function platformInferenceActionLabel(status: CloudInferenceStatus | null): string {
  if (!status) return "Unavailable";
  if (!status.available) return status.error?.code === "INFERENCE_NOT_CONFIGURED" ? "Not configured" : "Unavailable";
  return "Available";
}

export function PlatformInferenceBridge({
  host,
  children,
}: {
  host: CloudHost;
  children: ReactNode;
}) {
  const { activeWorkspace } = useCloud();
  const workspaceId = activeWorkspace?.id ?? null;
  const canManageCloud = activeWorkspace?.role === "owner" || activeWorkspace?.role === "admin";
  const [status, setStatus] = useState<CloudInferenceStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [serverTick, setServerTick] = useState(0);
  const autoAttemptedKey = useRef<string | null>(null);
  const autoSearchAttemptedKey = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    if (!workspaceId) {
      setStatus(null);
      setLoading(false);
      return;
    }
    try {
      const result = await cloudApi.inferenceStatus(workspaceId);
      setStatus(result.inference);
      setError(null);
    } catch (cause) {
      setError(platformInferenceError(cause));
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    setStatus(null);
    setLoading(true);
    setActionError(null);
    autoAttemptedKey.current = null;
    autoSearchAttemptedKey.current = null;
    void refresh();
  }, [refresh]);

  const enableNexusDefault = useCallback(
    async (options: { makeDefault?: boolean; label?: string } = {}) => {
      if (!workspaceId) throw new Error("No active workspace");
      const current = status;
      if (!current) throw new Error("Platform inference status is not loaded");
      if (!current.available) {
        throw new Error(current.error?.message ?? "Nexus Default is unavailable");
      }
      if (!canManageCloud) {
        throw new Error("Workspace owner or admin role required");
      }
      setBusy(true);
      setActionError(null);
      let grantId: string | null = null;
      try {
        const created = await cloudApi.createInferenceGrant(workspaceId, {
          label: (options.label ?? `Nexus · ${host.name}`).slice(0, 80),
        });
        grantId = created.grant.id;
        const input = {
          name: MANAGED_INFERENCE_CONNECTION_NAME,
          presetId: MANAGED_INFERENCE_PRESET,
          baseUrl: current.endpoint,
          apiKey: created.token,
          model: current.model.id,
        };
        try {
          await createProviderConnection({
            ...input,
            ...(options.makeDefault ? { setDefault: true } : {}),
          });
        } catch (cause) {
          const code =
            cause && typeof cause === "object" && typeof (cause as { code?: unknown }).code === "string"
              ? (cause as { code: string }).code
              : null;
          // Existing agents/defaults/BYOK are never redirected: if the server refused
          // a default change, add Nexus Default as a non-default option instead.
          if (options.makeDefault && code === "DEFAULT_CHANGED") {
            await createProviderConnection(input);
          } else {
            throw cause;
          }
        }
        clearProviderModelCache();
        setServerTick((value) => value + 1);
        await refresh();
      } catch (cause) {
        if (grantId) {
          await cloudApi.revokeInferenceGrant(workspaceId, grantId).catch(() => undefined);
        }
        const message = platformInferenceError(cause);
        setActionError(message);
        await refresh().catch(() => undefined);
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [canManageCloud, host.name, refresh, status, workspaceId],
  );

  const revokeGrant = useCallback(
    async (grantId: string) => {
      if (!workspaceId) return;
      if (!canManageCloud) throw new Error("Workspace owner or admin role required");
      setBusy(true);
      setActionError(null);
      try {
        await cloudApi.revokeInferenceGrant(workspaceId, grantId);
        await refresh();
      } catch (cause) {
        setActionError(platformInferenceError(cause));
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [canManageCloud, refresh, workspaceId],
  );

  const setWorkspaceEnabled = useCallback(
    async (enabled: boolean) => {
      if (!workspaceId) return;
      if (!canManageCloud) throw new Error("Workspace owner or admin role required");
      setBusy(true);
      setActionError(null);
      try {
        await cloudApi.updateInferencePolicy(workspaceId, { enabled });
        await refresh();
      } catch (cause) {
        setActionError(platformInferenceError(cause));
        throw cause;
      } finally {
        setBusy(false);
      }
    },
    [canManageCloud, refresh, workspaceId],
  );

  // New hosted (KasiTek-managed) workspaces default to Nexus Default without BYOK
  // only when no provider connection/default/agent configuration exists yet.
  useEffect(() => {
    if (!workspaceId || loading || !status?.available || host.kind !== "managed" || !canManageCloud) return;
    const key = `${workspaceId}:${host.id}:${status.endpoint}`;
    if (autoAttemptedKey.current === key) return;
    autoAttemptedKey.current = key;
    let cancelled = false;
    void (async () => {
      try {
        const caps = await fetchProviderCapabilities();
        if (cancelled || !caps.supported || !caps.canManage) return;
        const listed = await fetchProviderConnections();
        if (cancelled) return;
        if (listed.connections.length > 0 || listed.default) return;
        await enableNexusDefault({ makeDefault: true, label: `Nexus hosted · ${host.name}` });
      } catch (cause) {
        if (!cancelled) setActionError(platformInferenceError(cause));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [canManageCloud, enableNexusDefault, host.id, host.kind, loading, status?.available, status?.endpoint, workspaceId]);

  // Paired Agent Servers that advertise managed web search get a scoped
  // workspace grant without asking the user for a search provider key.
  // Explicit BYOK credentials and selections are preserved.
  useEffect(() => {
    if (!workspaceId || loading || !status || !canManageCloud) return;
    const key = `${workspaceId}:${host.id}:${status.search?.configured === true}:${status.billing?.canUseManagedSearch === true}`;
    if (autoSearchAttemptedKey.current === key) return;
    autoSearchAttemptedKey.current = key;
    let cancelled = false;
    void ensureManagedWebSearch({
      workspaceId,
      hostId: host.id,
      status,
      canManageCloud,
    })
      .then((result) => {
        if (!cancelled && result.provisioned) setServerTick((tick) => tick + 1);
      })
      .catch(() => {
        // Best effort: inference and BYOK search configuration remain usable.
      });
    return () => {
      cancelled = true;
    };
  }, [canManageCloud, host.id, loading, status, workspaceId]);

  const value = useMemo(
    () => ({
      status,
      loading,
      error,
      busy,
      actionError,
      serverTick,
      canManageCloud,
      hostKind: host.kind,
      refresh,
      enableNexusDefault,
      revokeGrant,
      setWorkspaceEnabled,
      clearActionError: () => setActionError(null),
      notifyServerChanged: () => setServerTick((tick) => tick + 1),
    }),
    [
      actionError,
      busy,
      canManageCloud,
      enableNexusDefault,
      error,
      host.kind,
      loading,
      refresh,
      revokeGrant,
      serverTick,
      setWorkspaceEnabled,
      status,
    ],
  );

  return <PlatformInferenceProvider value={value}>{children}</PlatformInferenceProvider>;
}
