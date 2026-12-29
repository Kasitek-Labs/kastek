import { finishToolConnection } from "./finishConnection";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { apiV1, errorMessage, getNexusTransport } from "../../api";
import { useTransportEpoch } from "../../providerConnections";
import { notifyWorkspaceToolCatalogChanged } from "../../toolBindings";
import {
  asRecord,
  browserSessionStorage,
  buildCreateConnectionBody,
  clearPendingOAuth,
  errorResult,
  fallbackBuiltinTools,
  LEGACY_TOOL_CAPABILITIES,
  normalizeBuiltinTools,
  normalizeCapabilities,
  normalizeConnectionList,
  normalizeDiscoveryConnection,
  normalizeDiscoveryState,
  oauthErrorWithCallback,
  okResult,
  okVoid,
  readPendingOAuth,
  toolDiscoveryScopeKey,
  writePendingOAuth,
} from "./helpers";
import type {
  BuiltinTool,
  CreateMcpConnectionInput,
  DiscoveryActionResult,
  DiscoveryConnection,
  DiscoveryReviewState,
  McpDiscoveryState,
  PendingOAuthSetup,
  ToolCapabilities,
} from "./types";

export interface UseToolDiscoveryOptions {
  runtimeMode: "fixture" | "live";
  canManage: boolean;
  tenantId?: string | null;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
}

export interface ToolDiscoveryController {
  epoch: number;
  scopeKey: string;
  capabilities: ToolCapabilities;
  capabilitiesLoading: boolean;
  capabilitiesError: string | null;
  reloadCapabilities: () => void;
  connections: DiscoveryConnection[];
  connectionsLoading: boolean;
  connectionsError: string | null;
  reloadConnections: () => Promise<DiscoveryConnection[] | null>;
  builtins: BuiltinTool[];
  builtinsLoading: boolean;
  builtinsError: string | null;
  builtinsSource: "server" | "fallback" | "fixture";
  reloadBuiltins: () => void;
  pendingOAuth: PendingOAuthSetup | null;
  oauthNotice: string | null;
  setOauthNotice: (message: string | null) => void;
  review: DiscoveryReviewState | null;
  reviewBusy: "accept" | "reject" | null;
  createConnection: (
    input: CreateMcpConnectionInput,
  ) => Promise<DiscoveryActionResult<{ connection: DiscoveryConnection }>>;
  startOAuth: (
    connection: Pick<DiscoveryConnection, "id" | "name" | "catalogueId">,
    options?: { popup?: Window | null },
  ) => Promise<DiscoveryActionResult<{ authorizationUrl?: string; status: string }>>;
  disconnectOAuth: (connectionId: string) => Promise<DiscoveryActionResult>;
  removeConnection: (
    connectionId: string,
  ) => Promise<DiscoveryActionResult<{ deleted: boolean; disabled: boolean; references: number }>>;
  finishConnection: (connection: DiscoveryConnection) => Promise<void>;
  openDiscoveryReview: (
    connection: DiscoveryConnection,
    options?: { discover?: boolean },
  ) => Promise<void>;
  refreshDiscoveryReview: () => Promise<void>;
  acceptDiscoveryReview: (names: string[]) => Promise<DiscoveryActionResult>;
  rejectDiscoveryReview: () => Promise<DiscoveryActionResult>;
  closeDiscoveryReview: () => void;
}

const DENIED_ERROR = {
  message: "Owner or admin access is required.",
  code: "FORBIDDEN",
  status: 403,
} as const;

export function useToolDiscovery({
  runtimeMode,
  canManage,
  tenantId,
  pushToast,
}: UseToolDiscoveryOptions): ToolDiscoveryController {
  const epoch = useTransportEpoch();
  const apiBase = getNexusTransport()?.apiUrl("/v1") ?? "/v1";
  const scopeKey = useMemo(() => toolDiscoveryScopeKey(apiBase, tenantId), [apiBase, tenantId]);

  const [capabilities, setCapabilities] = useState<ToolCapabilities>(
    runtimeMode === "fixture"
      ? {
          known: true,
          serverVersion: null,
          httpConnections: true,
          httpActionBuilder: true,
          httpImporters: ["openapi", "curl"],
          mcpCatalogueSearch: true,
          builtinMetadata: true,
        }
      : LEGACY_TOOL_CAPABILITIES,
  );
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(runtimeMode === "live");
  const [capabilitiesError, setCapabilitiesError] = useState<string | null>(null);
  const [capabilitiesReloadTick, setCapabilitiesReloadTick] = useState(0);

  const [connections, setConnections] = useState<DiscoveryConnection[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(runtimeMode === "live");
  const [connectionsError, setConnectionsError] = useState<string | null>(null);

  const [builtins, setBuiltins] = useState<BuiltinTool[]>(() =>
    runtimeMode === "fixture" ? fallbackBuiltinTools(true, true) : [],
  );
  const [builtinsLoading, setBuiltinsLoading] = useState(runtimeMode === "live");
  const [builtinsError, setBuiltinsError] = useState<string | null>(null);
  const [builtinsSource, setBuiltinsSource] = useState<"server" | "fallback" | "fixture">(
    runtimeMode === "fixture" ? "fixture" : "fallback",
  );
  const [builtinsReloadTick, setBuiltinsReloadTick] = useState(0);

  const [pendingOAuth, setPendingOAuth] = useState<PendingOAuthSetup | null>(null);
  const [oauthNotice, setOauthNotice] = useState<string | null>(null);

  const [review, setReview] = useState<DiscoveryReviewState | null>(null);
  const [reviewBusy, setReviewBusy] = useState<"accept" | "reject" | null>(null);

  const epochRef = useRef(epoch);
  epochRef.current = epoch;
  const scopeRef = useRef(scopeKey);
  scopeRef.current = scopeKey;
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const pendingOAuthRef = useRef(pendingOAuth);
  pendingOAuthRef.current = pendingOAuth;
  const reviewRef = useRef(review);
  reviewRef.current = review;
  const connectionsRequestRef = useRef(0);
  const awaitingOAuthRef = useRef(false);
  const oauthPopupRef = useRef<Window | null>(null);

  const isCurrent = (requestEpoch: number, requestScope: string) =>
    epochRef.current === requestEpoch && scopeRef.current === requestScope;

  const loadConnections = useCallback(
    async (options: { signal?: AbortSignal; silent?: boolean } = {}): Promise<DiscoveryConnection[] | null> => {
      if (runtimeMode !== "live") {
        setConnectionsLoading(false);
        return [];
      }
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      const requestId = ++connectionsRequestRef.current;
      if (!options.silent) setConnectionsLoading(true);
      try {
        const payload = await apiV1<unknown>(
          "GET",
          "/v1/mcp/connections",
          undefined,
          options.signal ? { signal: options.signal } : {},
        );
        if (
          requestId !== connectionsRequestRef.current ||
          !isCurrent(requestEpoch, requestScope)
        ) {
          return null;
        }
        const rows = normalizeConnectionList(payload);
        connectionsRef.current = rows;
        setConnections(rows);
        setConnectionsError(null);
        setConnectionsLoading(false);
        return rows;
      } catch (error) {
        if (options.signal?.aborted) return null;
        if (
          requestId !== connectionsRequestRef.current ||
          !isCurrent(requestEpoch, requestScope)
        ) {
          return null;
        }
        setConnectionsError(errorMessage(error));
        setConnectionsLoading(false);
        return null;
      }
    },
    // isCurrent reads refs; epoch/scopeKey are the scope identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, epoch, scopeKey],
  );

  const reloadConnections = useCallback(() => loadConnections({}), [loadConnections]);
  const reloadCapabilities = useCallback(() => setCapabilitiesReloadTick((value) => value + 1), []);
  const reloadBuiltins = useCallback(() => setBuiltinsReloadTick((value) => value + 1), []);

  // Reset state and load capabilities + connections whenever the active server/workspace changes.
  useEffect(() => {
    if (runtimeMode === "fixture") {
      setCapabilities({
        known: true,
        serverVersion: null,
        httpConnections: true,
        httpActionBuilder: true,
        httpImporters: ["openapi", "curl"],
        mcpCatalogueSearch: true,
        builtinMetadata: true,
      });
      setCapabilitiesLoading(false);
      setCapabilitiesError(null);
      setConnections([]);
      connectionsRef.current = [];
      setConnectionsLoading(false);
      setConnectionsError(null);
      setBuiltins(fallbackBuiltinTools(true, true));
      setBuiltinsSource("fixture");
      setBuiltinsLoading(false);
      setBuiltinsError(null);
      setPendingOAuth(null);
      setOauthNotice(null);
      setReview(null);
      setReviewBusy(null);
      return;
    }

    let active = true;
    const controller = new AbortController();
    connectionsRequestRef.current += 1;
    setCapabilities(LEGACY_TOOL_CAPABILITIES);
    setCapabilitiesLoading(true);
    setCapabilitiesError(null);
    setConnections([]);
    connectionsRef.current = [];
    setConnectionsLoading(true);
    setConnectionsError(null);
    setBuiltins([]);
    setBuiltinsLoading(true);
    setBuiltinsError(null);
    setBuiltinsSource("fallback");
    setReview(null);
    setReviewBusy(null);
    setOauthNotice(null);
    awaitingOAuthRef.current = false;
    oauthPopupRef.current = null;
    setPendingOAuth(readPendingOAuth(browserSessionStorage(), scopeKey));

    void loadConnections({ signal: controller.signal });

    void apiV1<unknown>("GET", "/v1/capabilities", undefined, { signal: controller.signal })
      .then((payload) => {
        if (!active) return;
        setCapabilities(normalizeCapabilities(payload));
      })
      .catch((error) => {
        if (controller.signal.aborted || !active) return;
        setCapabilities(LEGACY_TOOL_CAPABILITIES);
        setCapabilitiesError(errorMessage(error));
      })
      .finally(() => {
        if (active) setCapabilitiesLoading(false);
      });

    return () => {
      active = false;
      controller.abort();
      connectionsRequestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtimeMode, epoch, scopeKey, capabilitiesReloadTick, loadConnections]);

  // Built-in availability is read from the server after capabilities resolve.
  useEffect(() => {
    if (runtimeMode !== "live" || capabilitiesLoading) return;
    let active = true;
    const controller = new AbortController();
    const includeMetadata = capabilities.builtinMetadata;
    setBuiltinsLoading(true);
    setBuiltinsError(null);
    void apiV1<unknown>("GET", "/v1/tools/builtin", undefined, { signal: controller.signal })
      .then((payload) => {
        if (!active) return;
        const normalized = normalizeBuiltinTools(payload, includeMetadata);
        if (normalized.length > 0) {
          setBuiltins(normalized);
          setBuiltinsSource("server");
        } else {
          setBuiltins(fallbackBuiltinTools(includeMetadata));
          setBuiltinsSource("fallback");
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || !active) return;
        setBuiltinsError(errorMessage(error));
        setBuiltins(fallbackBuiltinTools(includeMetadata));
        setBuiltinsSource("fallback");
      })
      .finally(() => {
        if (active) setBuiltinsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [runtimeMode, epoch, scopeKey, capabilities.builtinMetadata, capabilitiesLoading, builtinsReloadTick]);

  const createConnection = useCallback(
    async (
      input: CreateMcpConnectionInput,
    ): Promise<DiscoveryActionResult<{ connection: DiscoveryConnection }>> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Connections are available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        const payload = await apiV1<unknown>(
          "POST",
          "/v1/mcp/connections",
          buildCreateConnectionBody(input),
        );
        const root = asRecord(payload);
        const connection = normalizeDiscoveryConnection(root.connection ?? root);
        if (isCurrent(requestEpoch, requestScope)) {
          notifyWorkspaceToolCatalogChanged();
          await loadConnections({ silent: true });
        }
        return okResult({ connection });
      } catch (error) {
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const startOAuth = useCallback(
    async (
      connection: Pick<DiscoveryConnection, "id" | "name" | "catalogueId">,
      options: { popup?: Window | null } = {},
    ): Promise<DiscoveryActionResult<{ authorizationUrl?: string; status: string }>> => {
      if (runtimeMode !== "live") {
        try {
          options.popup?.close();
        } catch {
          // Ignore popup close failures.
        }
        return { ok: false, error: { message: "OAuth is available on a live Agent Server." } };
      }
      if (!canManage) {
        try {
          options.popup?.close();
        } catch {
          // Ignore popup close failures.
        }
        return { ok: false, error: DENIED_ERROR };
      }
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        const payload = await apiV1<unknown>(
          "POST",
          `/v1/mcp/connections/${encodeURIComponent(connection.id)}/oauth/start`,
          {},
        );
        if (!isCurrent(requestEpoch, requestScope)) {
          try {
            options.popup?.close();
          } catch {
            // Ignore popup close failures.
          }
          return okResult({ status: "stale" });
        }
        const record = asRecord(payload);
        const authorizationUrl =
          typeof record.authorizationUrl === "string" && record.authorizationUrl
            ? record.authorizationUrl
            : undefined;
        const status =
          typeof record.status === "string"
            ? record.status
            : authorizationUrl
              ? "authorization_required"
              : "connected";
        if (authorizationUrl) {
          const pending: PendingOAuthSetup = {
            connectionId: connection.id,
            name: connection.name,
            startedAt: new Date().toISOString(),
            catalogueId: connection.catalogueId ?? null,
          };
          writePendingOAuth(browserSessionStorage(), requestScope, pending);
          pendingOAuthRef.current = pending;
          setPendingOAuth(pending);
          awaitingOAuthRef.current = true;
          const popup = options.popup ?? null;
          oauthPopupRef.current = popup;
          setOauthNotice(null);
          if (popup && !popup.closed) {
            popup.opener = null;
            popup.location.href = authorizationUrl;
          } else {
            window.location.href = authorizationUrl;
          }
          pushToast(`OAuth opened for “${connection.name}”.`);
          void loadConnections({ silent: true });
          return okResult({ authorizationUrl, status });
        }
        try {
          options.popup?.close();
        } catch {
          // Ignore popup close failures.
        }
        clearPendingOAuth(browserSessionStorage(), requestScope, connection.id);
        if (pendingOAuthRef.current?.connectionId === connection.id) {
          pendingOAuthRef.current = null;
          setPendingOAuth(null);
        }
        awaitingOAuthRef.current = false;
        oauthPopupRef.current = null;
        setOauthNotice(null);
        await loadConnections({ silent: true });
        pushToast(`“${connection.name}” connected.`);
        return okResult({ status });
      } catch (error) {
        try {
          options.popup?.close();
        } catch {
          // Ignore popup close failures.
        }
        const result = errorResult(error);
        if (isCurrent(requestEpoch, requestScope) && !result.ok) {
          setOauthNotice(oauthErrorWithCallback(result.error));
          void loadConnections({ silent: true });
        }
        return result as DiscoveryActionResult<{ authorizationUrl?: string; status: string }>;
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections, pushToast],
  );

  const disconnectOAuth = useCallback(
    async (connectionId: string): Promise<DiscoveryActionResult> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Connections are available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        await apiV1(
          "POST",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}/oauth/disconnect`,
          {},
        );
        if (isCurrent(requestEpoch, requestScope)) {
          clearPendingOAuth(browserSessionStorage(), requestScope, connectionId);
          if (pendingOAuthRef.current?.connectionId === connectionId) {
            pendingOAuthRef.current = null;
            setPendingOAuth(null);
          }
          setReview((current) =>
            current && current.connection.id === connectionId ? null : current,
          );
          notifyWorkspaceToolCatalogChanged();
          await loadConnections({ silent: true });
        }
        return okVoid();
      } catch (error) {
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const loadDiscovery = useCallback(
    async (
      connectionId: string,
      options: { signal?: AbortSignal } = {},
    ): Promise<DiscoveryActionResult<{ state: McpDiscoveryState }>> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Discovery is available on a live Agent Server." } };
      }
      try {
        const payload = await apiV1<unknown>(
          "GET",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery`,
          undefined,
          options.signal ? { signal: options.signal } : {},
        );
        return okResult({ state: normalizeDiscoveryState(payload) });
      } catch (error) {
        return errorResult(error);
      }
    },
    [runtimeMode],
  );

  const discoverConnection = useCallback(
    async (
      connectionId: string,
    ): Promise<
      DiscoveryActionResult<{ state: McpDiscoveryState; connection: DiscoveryConnection | null }>
    > => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Discovery is available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        const payload = await apiV1<unknown>(
          "POST",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discover`,
          {},
        );
        const record = asRecord(payload);
        const connection = record.connection
          ? normalizeDiscoveryConnection(record.connection)
          : null;
        let state = record.discovery ? normalizeDiscoveryState(record.discovery) : null;
        if (!state) {
          const discoveryPayload = await apiV1<unknown>(
            "GET",
            `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery`,
          );
          state = normalizeDiscoveryState(discoveryPayload);
        }
        if (isCurrent(requestEpoch, requestScope)) {
          if (connection) {
            setConnections((current) => {
              const next = current.some((entry) => entry.id === connection.id)
                ? current.map((entry) => (entry.id === connection.id ? connection : entry))
                : [...current, connection].sort((a, b) => a.name.localeCompare(b.name));
              connectionsRef.current = next;
              return next;
            });
          }
          notifyWorkspaceToolCatalogChanged();
          await loadConnections({ silent: true });
        }
        return okResult({ state, connection });
      } catch (error) {
        if (isCurrent(requestEpoch, requestScope)) {
          void loadConnections({ silent: true });
        }
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const acceptDiscovery = useCallback(
    async (
      connectionId: string,
      snapshotId: string,
      names: readonly string[],
    ): Promise<DiscoveryActionResult<{ state: McpDiscoveryState | null }>> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Discovery is available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        await apiV1(
          "POST",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery/accept`,
          { snapshotId, names: [...names] },
        );
        let state: McpDiscoveryState | null = null;
        try {
          const payload = await apiV1<unknown>(
            "GET",
            `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery`,
          );
          state = normalizeDiscoveryState(payload);
        } catch {
          state = null;
        }
        if (isCurrent(requestEpoch, requestScope)) {
          notifyWorkspaceToolCatalogChanged();
          await loadConnections({ silent: true });
        }
        return okResult({ state });
      } catch (error) {
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const finishConnection = useCallback(async (connection: DiscoveryConnection) => {
    const requestEpoch = epoch;
    const requestScope = scopeKey;
    const current = () => isCurrent(requestEpoch, requestScope);
    if (!current() || !canManage) return;
    setOauthNotice(`Connecting tools for ${connection.name}…`);
    try {
      const count = await finishToolConnection(
        async () => {
          const result = await discoverConnection(connection.id);
          if (!result.ok) throw new Error(result.error.message);
          return result.value.state;
        },
        async (snapshotId, names) => {
          const result = await acceptDiscovery(connection.id, snapshotId, names);
          if (!result.ok) throw new Error(result.error.message);
        },
        current,
      );
      if (count === null || !current()) return;
      setOauthNotice(null);
      pushToast(`${connection.name} connected · ${count} tool${count === 1 ? "" : "s"} available.`, "success");
    } catch (cause) {
      if (!current()) return;
      setOauthNotice(`${connection.name} authorized, but tools could not be connected: ${cause instanceof Error ? cause.message : "Try reconnecting."}`);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [epoch, scopeKey, canManage, discoverConnection, acceptDiscovery, pushToast]);

  const rejectDiscovery = useCallback(
    async (
      connectionId: string,
      snapshotId: string,
    ): Promise<DiscoveryActionResult<{ state: McpDiscoveryState | null }>> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Discovery is available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        await apiV1(
          "POST",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery/reject`,
          { snapshotId },
        );
        let state: McpDiscoveryState | null = null;
        try {
          const payload = await apiV1<unknown>(
            "GET",
            `/v1/mcp/connections/${encodeURIComponent(connectionId)}/discovery`,
          );
          state = normalizeDiscoveryState(payload);
        } catch {
          state = null;
        }
        if (isCurrent(requestEpoch, requestScope)) {
          await loadConnections({ silent: true });
        }
        return okResult({ state });
      } catch (error) {
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const removeConnection = useCallback(
    async (
      connectionId: string,
    ): Promise<DiscoveryActionResult<{ deleted: boolean; disabled: boolean; references: number }>> => {
      if (runtimeMode !== "live") {
        return { ok: false, error: { message: "Connections are available on a live Agent Server." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      try {
        const payload = await apiV1<unknown>(
          "DELETE",
          `/v1/mcp/connections/${encodeURIComponent(connectionId)}`,
        );
        const record = asRecord(payload);
        const result = {
          deleted: record.deleted === true,
          disabled: record.disabled === true,
          references: typeof record.references === "number" ? record.references : 0,
        };
        if (isCurrent(requestEpoch, requestScope)) {
          clearPendingOAuth(browserSessionStorage(), requestScope, connectionId);
          if (pendingOAuthRef.current?.connectionId === connectionId) {
            pendingOAuthRef.current = null;
            setPendingOAuth(null);
          }
          setReview((current) =>
            current && current.connection.id === connectionId ? null : current,
          );
          notifyWorkspaceToolCatalogChanged();
          await loadConnections({ silent: true });
        }
        return okResult(result);
      } catch (error) {
        return errorResult(error);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, canManage, epoch, scopeKey, loadConnections],
  );

  const closeDiscoveryReview = useCallback(() => {
    setReview(null);
    setReviewBusy(null);
  }, []);

  const openDiscoveryReview = useCallback(
    async (connection: DiscoveryConnection, options: { discover?: boolean } = {}): Promise<void> => {
      if (runtimeMode !== "live") return;
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      const connectionId = connection.id;
      setReview({
        connection,
        state: null,
        loading: true,
        refreshing: false,
        error: null,
      });
      setReviewBusy(null);

      if (options.discover) {
        const discovered = await discoverConnection(connectionId);
        if (!isCurrent(requestEpoch, requestScope)) return;
        if (!discovered.ok) {
          setReview((current) =>
            current && current.connection.id === connectionId
              ? { ...current, loading: false, error: discovered.error.message }
              : current,
          );
          return;
        }
        setReview((current) =>
          current && current.connection.id === connectionId
            ? {
                ...current,
                connection: discovered.value.connection ?? current.connection,
                state: discovered.value.state,
                loading: false,
                error: null,
              }
            : current,
        );
        return;
      }

      const loaded = await loadDiscovery(connectionId);
      if (!isCurrent(requestEpoch, requestScope)) return;
      if (!loaded.ok) {
        setReview((current) =>
          current && current.connection.id === connectionId
            ? { ...current, loading: false, error: loaded.error.message }
            : current,
        );
        return;
      }
      const state = loaded.value.state;
      if (state.pending || (state.accepted && state.accepted.tools.length > 0)) {
        setReview((current) =>
          current && current.connection.id === connectionId
            ? { ...current, state, loading: false, error: null }
            : current,
        );
        return;
      }
      if (!canManage) {
        setReview((current) =>
          current && current.connection.id === connectionId
            ? { ...current, state, loading: false, error: null }
            : current,
        );
        return;
      }
      const discovered = await discoverConnection(connectionId);
      if (!isCurrent(requestEpoch, requestScope)) return;
      if (!discovered.ok) {
        setReview((current) =>
          current && current.connection.id === connectionId
            ? { ...current, loading: false, error: discovered.error.message }
            : current,
        );
        return;
      }
      setReview((current) =>
        current && current.connection.id === connectionId
          ? {
              ...current,
              connection: discovered.value.connection ?? current.connection,
              state: discovered.value.state,
              loading: false,
              error: null,
            }
          : current,
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [runtimeMode, epoch, scopeKey, canManage, discoverConnection, loadDiscovery],
  );

  const refreshDiscoveryReview = useCallback(async (): Promise<void> => {
    const current = reviewRef.current;
    if (!current || runtimeMode !== "live") return;
    if (!canManage) {
      setReview((entry) =>
        entry ? { ...entry, error: "Owner or admin access is required." } : entry,
      );
      return;
    }
    const requestEpoch = epoch;
    const requestScope = scopeKey;
    const connectionId = current.connection.id;
    setReview((entry) => (entry ? { ...entry, refreshing: true, error: null } : entry));
    const discovered = await discoverConnection(connectionId);
    if (!isCurrent(requestEpoch, requestScope)) return;
    if (!discovered.ok) {
      // Keep the staged snapshot and the reviewer's selections intact.
      setReview((entry) =>
        entry ? { ...entry, refreshing: false, error: discovered.error.message } : entry,
      );
      return;
    }
    setReview((entry) =>
      entry
        ? {
            ...entry,
            connection: discovered.value.connection ?? entry.connection,
            state: discovered.value.state,
            refreshing: false,
            error: null,
          }
        : entry,
    );
  }, [runtimeMode, canManage, epoch, scopeKey, discoverConnection]);

  const acceptDiscoveryReview = useCallback(
    async (names: string[]): Promise<DiscoveryActionResult> => {
      const current = reviewRef.current;
      const pending = current?.state?.pending;
      if (!current || !pending) {
        return { ok: false, error: { message: "No pending discovery snapshot." } };
      }
      if (!canManage) return { ok: false, error: DENIED_ERROR };
      const requestEpoch = epoch;
      const requestScope = scopeKey;
      setReviewBusy("accept");
      setReview((entry) => (entry ? { ...entry, error: null } : entry));
      const result = await acceptDiscovery(current.connection.id, pending.id, names);
      if (!isCurrent(requestEpoch, requestScope)) {
        setReviewBusy(null);
        return okVoid();
      }
      setReviewBusy(null);
      if (!result.ok) {
        setReview((entry) => (entry ? { ...entry, error: result.error.message } : entry));
        return result;
      }
      setReview(null);
      pushToast(`Tools accepted for “${current.connection.name}”.`);
      return okVoid();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canManage, epoch, scopeKey, acceptDiscovery, pushToast],
  );

  const rejectDiscoveryReview = useCallback(async (): Promise<DiscoveryActionResult> => {
    const current = reviewRef.current;
    const pending = current?.state?.pending;
    if (!current || !pending) {
      return { ok: false, error: { message: "No pending discovery snapshot." } };
    }
    if (!canManage) return { ok: false, error: DENIED_ERROR };
    const requestEpoch = epoch;
    const requestScope = scopeKey;
    setReviewBusy("reject");
    setReview((entry) => (entry ? { ...entry, error: null } : entry));
    const result = await rejectDiscovery(current.connection.id, pending.id);
    if (!isCurrent(requestEpoch, requestScope)) {
      setReviewBusy(null);
      return okVoid();
    }
    setReviewBusy(null);
    if (!result.ok) {
      setReview((entry) => (entry ? { ...entry, error: result.error.message } : entry));
      return result;
    }
    setReview(null);
    pushToast("Pending discovery changes rejected.");
    return okVoid();
  }, [canManage, epoch, scopeKey, rejectDiscovery, pushToast]);

  // Reconcile pending OAuth state when the connection list changes (redirect return or same-tab resume).
  useEffect(() => {
    if (runtimeMode !== "live" || !pendingOAuth || connectionsLoading || connectionsError) return;
    const connection = connections.find((entry) => entry.id === pendingOAuth.connectionId);
    if (!connection) {
      clearPendingOAuth(browserSessionStorage(), scopeKey, pendingOAuth.connectionId);
      pendingOAuthRef.current = null;
      setPendingOAuth(null);
      return;
    }
    if (connection.status === "pending") return;
    if (connection.status === "connected") {
      clearPendingOAuth(browserSessionStorage(), scopeKey, connection.id);
      pendingOAuthRef.current = null;
      setPendingOAuth(null);
      awaitingOAuthRef.current = false;
      oauthPopupRef.current = null;
      setOauthNotice(null);
      if (canManage) {
        void finishConnection(connection);
      } else {
        pushToast(`${connection.name} connected · ${connection.toolCount} tools available.`);
      }
      return;
    }
    clearPendingOAuth(browserSessionStorage(), scopeKey, connection.id);
    pendingOAuthRef.current = null;
    setPendingOAuth(null);
    awaitingOAuthRef.current = false;
    oauthPopupRef.current = null;
    setOauthNotice(
      connection.lastError
        ? `${connection.name}: ${connection.lastError}`
        : `Authorization did not complete for “${connection.name}”.`,
    );
  }, [
    pendingOAuth,
    connections,
    connectionsLoading,
    connectionsError,
    runtimeMode,
    canManage,
    scopeKey,
    finishConnection,
    pushToast,
  ]);

  // Refresh on tab return after OAuth redirect; distinguish a closed popup from a successful callback.
  useEffect(() => {
    if (runtimeMode !== "live") return;
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      const popup = oauthPopupRef.current;
      const popupClosed = Boolean(popup && popup.closed);
      if (popupClosed) oauthPopupRef.current = null;
      if (!awaitingOAuthRef.current && !pendingOAuthRef.current) return;
      awaitingOAuthRef.current = false;
      void (async () => {
        const rows = await loadConnections({ silent: true });
        if (!rows) return;
        const pending = pendingOAuthRef.current;
        if (!pending || !popupClosed) return;
        const match = rows.find((entry) => entry.id === pending.connectionId);
        if (!match || match.status === "pending") {
          setOauthNotice("Authorization was cancelled. Resume or remove the pending connection.");
        }
      })();
    };
    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [runtimeMode, loadConnections]);

  return {
    epoch,
    scopeKey,
    capabilities,
    capabilitiesLoading,
    capabilitiesError,
    reloadCapabilities,
    connections,
    connectionsLoading,
    connectionsError,
    reloadConnections,
    builtins,
    builtinsLoading,
    builtinsError,
    builtinsSource,
    reloadBuiltins,
    pendingOAuth,
    oauthNotice,
    setOauthNotice,
    review,
    reviewBusy,
    createConnection,
    startOAuth,
    disconnectOAuth,
    removeConnection,
    finishConnection,
    openDiscoveryReview,
    refreshDiscoveryReview,
    acceptDiscoveryReview,
    rejectDiscoveryReview,
    closeDiscoveryReview,
  };
}
