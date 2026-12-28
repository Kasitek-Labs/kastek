import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card, CardContent } from "@kasitek-labs/ui/card";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { EmptyState, Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { apiV1, errorMessage } from "../../api";
import { FALLBACK_MCP_CATALOGUE } from "../../toolBindings";
import { ToolIcon } from "../../ToolIcon";
import { BuiltinToolsSection } from "./BuiltinToolsSection";
import {
  CATALOGUE_SYNC_POLL_INTERVAL_MS,
  catalogueSyncStatusChanged,
  isCatalogueSyncActive,
  requestBackgroundCatalogueRefresh,
  shouldContinueCatalogueSyncPolling,
  subscribeCatalogueSyncStarted,
  type CatalogueSyncOutcome,
} from "./catalogueRefresh";
import {
  buildCatalogueSearchPath,
  catalogueAuthLabel,
  catalogueDestination,
  catalogueListingFromLegacy,
  cataloguePublisher,
  catalogueReadiness,
  connectionAccountLabel,
  dedupeCatalogueListings,
  DEFAULT_CATALOGUE_FILTERS,
  filterLegacyCatalogue,
  formatSyncedAt,
  normalizeCatalogueSearchResponse,
  normalizeCatalogueStatus,
  normalizeLegacyCatalogue,
} from "./helpers";
import type {
  BuiltinTool,
  CatalogueFreshness,
  CatalogueListing,
  CatalogueSearchFilters,
  CatalogueSearchResult,
  CatalogueStatus,
  CatalogueView,
  DiscoveryConnection,
  ToolCapabilities,
} from "./types";

interface CatalogueViewState {
  entries: CatalogueListing[];
  nextCursor: string | null;
  total: number;
  freshness: CatalogueFreshness | null;
  lastSyncedAt: string | null;
  stale: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  queryKey: string;
}

function emptyViewState(): CatalogueViewState {
  return {
    entries: [],
    nextCursor: null,
    total: 0,
    freshness: null,
    lastSyncedAt: null,
    stale: false,
    loading: false,
    loadingMore: false,
    error: null,
    queryKey: "",
  };
}

function emptyViews(): Record<CatalogueView, CatalogueViewState> {
  return { recommended: emptyViewState(), explore: emptyViewState() };
}

interface DiscoverPanelProps {
  runtimeMode: "fixture" | "live";
  epoch: number;
  canManage: boolean;
  canManageWebSearch: boolean;
  navigate: (path: string) => void;
  pushToast: (message: string, tone?: "success" | "info" | "danger") => void;
  capabilities: ToolCapabilities;
  capabilitiesLoading: boolean;
  capabilitiesError: string | null;
  reloadCapabilities: () => void;
  builtins: BuiltinTool[];
  builtinsLoading: boolean;
  builtinsError: string | null;
  builtinsSource: "server" | "fallback" | "fixture";
  reloadBuiltins: () => void;
  connections: DiscoveryConnection[];
  onConnectCatalogue: (listing: CatalogueListing) => void;
  onConnectCustom: () => void;
  onOpenMyTools: () => void;
  onOpenConnected: () => void;
}

export function DiscoverPanel({
  runtimeMode,
  epoch,
  canManage,
  canManageWebSearch,
  navigate,
  pushToast,
  capabilities,
  capabilitiesLoading,
  capabilitiesError,
  reloadCapabilities,
  builtins,
  builtinsLoading,
  builtinsError,
  builtinsSource,
  reloadBuiltins,
  connections,
  onConnectCatalogue,
  onConnectCustom,
  onOpenMyTools,
  onOpenConnected,
}: DiscoverPanelProps) {
  const epochRef = useRef(epoch);
  epochRef.current = epoch;

  const [view, setView] = useState<CatalogueView>("recommended");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  const [verification, setVerification] = useState<"all" | "verified" | "community">("all");
  const [includeDeprecated, setIncludeDeprecated] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [views, setViews] = useState<Record<CatalogueView, CatalogueViewState>>(emptyViews);
  const [status, setStatus] = useState<CatalogueStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [legacyEntries, setLegacyEntries] = useState<CatalogueListing[]>([]);
  const [legacyLoaded, setLegacyLoaded] = useState(false);
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [catalogueDisabled, setCatalogueDisabled] = useState(false);
  const [bootLoading, setBootLoading] = useState(runtimeMode === "live");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncPolling, setSyncPolling] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const abortByViewRef = useRef<Record<CatalogueView, AbortController | null>>({
    recommended: null,
    explore: null,
  });
  const seqByViewRef = useRef<Record<CatalogueView, number>>({ recommended: 0, explore: 0 });
  const syncPollingRef = useRef(false);
  const syncManualRef = useRef(false);
  const syncBaselineRef = useRef<CatalogueStatus | null>(null);
  const statusRef = useRef<CatalogueStatus | null>(status);
  statusRef.current = status;

  // Reset all cached catalogue state when the active server/workspace changes.
  useEffect(() => {
    abortByViewRef.current.recommended?.abort();
    abortByViewRef.current.explore?.abort();
    abortByViewRef.current = { recommended: null, explore: null };
    seqByViewRef.current.recommended += 1;
    seqByViewRef.current.explore += 1;
    setViews(emptyViews());
    setStatus(null);
    setStatusError(null);
    setLegacyEntries([]);
    setLegacyLoaded(false);
    setLegacyError(null);
    setCatalogueDisabled(false);
    setBootLoading(runtimeMode === "live");
    syncPollingRef.current = false;
    syncManualRef.current = false;
    syncBaselineRef.current = null;
    setSyncBusy(false);
    setSyncPolling(false);
    setSyncError(null);
    setView("recommended");
    setSearchInput("");
    setDebouncedQ("");
    setVerification("all");
    setIncludeDeprecated(false);
    setReloadTick(0);
    return () => {
      abortByViewRef.current.recommended?.abort();
      abortByViewRef.current.explore?.abort();
      abortByViewRef.current = { recommended: null, explore: null };
      seqByViewRef.current.recommended += 1;
      seqByViewRef.current.explore += 1;
    };
  }, [epoch, runtimeMode]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(searchInput.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Attach to an app-open background refresh that starts while Discover is mounted.
  useEffect(() => {
    if (runtimeMode !== "live") return;
    return subscribeCatalogueSyncStarted(() => {
      if (syncPollingRef.current) return;
      syncBaselineRef.current = statusRef.current;
      syncManualRef.current = false;
      syncPollingRef.current = true;
      setSyncPolling(true);
    });
  }, [runtimeMode]);

  // Load index health and the legacy curated list (used for fallback and catalogue-disabled detection).
  useEffect(() => {
    if (runtimeMode === "fixture") {
      const entries = FALLBACK_MCP_CATALOGUE.map((entry) => catalogueListingFromLegacy(entry)).filter(
        (entry): entry is CatalogueListing => Boolean(entry),
      );
      setStatus({
        indexId: "official",
        enabled: true,
        freshness: "fresh",
        activeGeneration: null,
        checkpoint: null,
        lastStartedAt: null,
        lastSucceededAt: null,
        lastDurationMs: null,
        lastError: null,
        lastErrorAt: null,
        counts: { total: entries.length, compatible: entries.length, curatedMatched: entries.length },
      });
      setLegacyEntries(entries);
      setLegacyLoaded(true);
      setLegacyError(null);
      setCatalogueDisabled(false);
      setBootLoading(false);
      setViews({
        recommended: {
          entries,
          nextCursor: null,
          total: entries.length,
          freshness: "fresh",
          lastSyncedAt: null,
          stale: false,
          loading: false,
          loadingMore: false,
          error: null,
          queryKey: "fixture",
        },
        explore: emptyViewState(),
      });
      return;
    }

    let active = true;
    const controller = new AbortController();
    setBootLoading(true);
    setStatusError(null);
    setLegacyError(null);
    setSyncError(null);
    void Promise.allSettled([
      apiV1<unknown>("GET", "/v1/mcp/catalogue/status", undefined, { signal: controller.signal }),
      apiV1<unknown>("GET", "/v1/mcp/catalogue", undefined, { signal: controller.signal }),
    ]).then(([statusResult, legacyResult]) => {
      if (!active || controller.signal.aborted) return;
      if (statusResult.status === "fulfilled") {
        const normalized = normalizeCatalogueStatus(statusResult.value);
        setStatus(normalized);
        setStatusError(null);
        if (normalized && isCatalogueSyncActive(normalized) && !syncPollingRef.current) {
          syncBaselineRef.current = normalized;
          syncManualRef.current = false;
          syncPollingRef.current = true;
          setSyncPolling(true);
        }
      } else {
        setStatusError(errorMessage(statusResult.reason));
      }
      if (legacyResult.status === "fulfilled") {
        const entries = normalizeLegacyCatalogue(legacyResult.value);
        setLegacyEntries(entries);
        setLegacyLoaded(true);
        setLegacyError(null);
        setCatalogueDisabled(entries.length === 0);
      } else {
        setLegacyEntries([]);
        setLegacyLoaded(false);
        setLegacyError(errorMessage(legacyResult.reason));
      }
      setBootLoading(false);
    });
    return () => {
      active = false;
      controller.abort();
    };
  }, [runtimeMode, epoch, reloadTick]);

  // Poll status only while a requested background sync is active, with a finite
  // number of attempts. Completion reloads catalogue results; it never re-POSTs.
  useEffect(() => {
    if (runtimeMode !== "live" || !syncPolling) return;
    let active = true;
    let attempt = 0;
    let timer: number | undefined;
    const controller = new AbortController();
    function stopPolling() {
      syncPollingRef.current = false;
      syncManualRef.current = false;
      syncBaselineRef.current = null;
      setSyncPolling(false);
    }
    function schedule() {
      if (!active) return;
      timer = window.setTimeout(() => void poll(), CATALOGUE_SYNC_POLL_INTERVAL_MS);
    }
    async function poll() {
      if (!active) return;
      if (!shouldContinueCatalogueSyncPolling(attempt)) {
        stopPolling();
        return;
      }
      attempt += 1;
      try {
        const payload = await apiV1<unknown>(
          "GET",
          "/v1/mcp/catalogue/status",
          undefined,
          { signal: controller.signal },
        );
        if (!active || controller.signal.aborted || epoch !== epochRef.current) return;
        const normalized = normalizeCatalogueStatus(payload);
        if (!normalized) {
          schedule();
          return;
        }
        setStatus(normalized);
        setStatusError(null);
        const baseline = syncBaselineRef.current;
        const changed = catalogueSyncStatusChanged(baseline, normalized);
        if (
          isCatalogueSyncActive(normalized) ||
          (baseline ? !changed : !normalized.lastStartedAt && !normalized.lastSucceededAt && !normalized.lastErrorAt)
        ) {
          schedule();
          return;
        }
        const manual = syncManualRef.current;
        setSyncPolling(false);
        syncPollingRef.current = false;
        syncManualRef.current = false;
        syncBaselineRef.current = null;
        if (!normalized.lastError) setSyncError(null);
        setReloadTick((value) => value + 1);
        if (manual) {
          const previousSuccess = baseline?.lastSucceededAt ?? null;
          const succeeded =
            normalized.lastSucceededAt !== null && normalized.lastSucceededAt !== previousSuccess;
          if (succeeded && !normalized.lastError) {
            pushToast("Catalogue refreshed.");
          } else if (normalized.lastError) {
            setSyncError(normalized.lastError);
            pushToast(normalized.lastError, "danger");
          }
        }
      } catch (error) {
        if (!active || controller.signal.aborted || epoch !== epochRef.current) return;
        const manual = syncManualRef.current;
        stopPolling();
        if (manual) {
          const message = errorMessage(error);
          setSyncError(message);
          pushToast(message, "danger");
        }
      }
    }
    schedule();
    return () => {
      active = false;
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [runtimeMode, epoch, syncPolling, pushToast]);

  const legacyMode = !capabilities.mcpCatalogueSearch;
  const activeState = views[view];
  const freshness = status?.freshness ?? activeState.freshness;
  const curatedOnly =
    status?.enabled === false ||
    status?.freshness === "disabled" ||
    activeState.freshness === "disabled" ||
    freshness === "disabled";

  useEffect(() => {
    if (curatedOnly && view === "explore") setView("recommended");
  }, [curatedOnly, view]);

  useEffect(() => {
    if (legacyMode && view !== "recommended") setView("recommended");
  }, [legacyMode, view]);

  const filters: CatalogueSearchFilters = useMemo(
    () => ({
      q: debouncedQ,
      verification,
      includeDeprecated: view === "explore" && includeDeprecated,
    }),
    [debouncedQ, verification, includeDeprecated, view],
  );
  const queryKey = JSON.stringify(filters);

  // Server-side search and pagination for the active view; stale responses are discarded.
  useEffect(() => {
    if (runtimeMode === "fixture") return;
    if (capabilitiesLoading || bootLoading) return;
    if (catalogueDisabled) {
      setViews((current) => ({
        ...current,
        [view]: { ...current[view], loading: false, loadingMore: false },
      }));
      return;
    }
    if (view === "explore" && curatedOnly) return;
    if (legacyMode) {
      if (!legacyLoaded && !legacyError) return;
      const filtered = legacyLoaded ? filterLegacyCatalogue(legacyEntries, filters) : [];
      setViews((current) => ({
        ...current,
        recommended: {
          entries: dedupeCatalogueListings(filtered),
          nextCursor: null,
          total: filtered.length,
          freshness: status?.freshness ?? "fresh",
          lastSyncedAt: status?.lastSucceededAt ?? null,
          stale: false,
          loading: false,
          loadingMore: false,
          error: legacyError,
          queryKey,
        },
      }));
      return;
    }

    const requestEpoch = epoch;
    const requestView = view;
    const seq = ++seqByViewRef.current[requestView];
    abortByViewRef.current[requestView]?.abort();
    const controller = new AbortController();
    abortByViewRef.current[requestView] = controller;
    setViews((current) => ({
      ...current,
      [requestView]: { ...current[requestView], loading: true, loadingMore: false, error: null },
    }));
    void apiV1<unknown>(
      "GET",
      buildCatalogueSearchPath(requestView, filters, null),
      undefined,
      { signal: controller.signal },
    )
      .then((payload) => {
        if (
          controller.signal.aborted ||
          requestEpoch !== epochRef.current ||
          seq !== seqByViewRef.current[requestView]
        ) {
          return;
        }
        const result: CatalogueSearchResult = normalizeCatalogueSearchResponse(payload);
        setViews((current) => ({
          ...current,
          [requestView]: {
            entries: dedupeCatalogueListings(result.entries),
            nextCursor: result.nextCursor,
            total: result.total,
            freshness: result.freshness,
            lastSyncedAt: result.lastSyncedAt,
            stale: result.stale,
            loading: false,
            loadingMore: false,
            error: null,
            queryKey,
          },
        }));
      })
      .catch((error) => {
        if (
          controller.signal.aborted ||
          requestEpoch !== epochRef.current ||
          seq !== seqByViewRef.current[requestView]
        ) {
          return;
        }
        setViews((current) => ({
          ...current,
          [requestView]: {
            ...current[requestView],
            loading: false,
            loadingMore: false,
            error: errorMessage(error),
          },
        }));
      });
  }, [
    runtimeMode,
    epoch,
    view,
    filters,
    queryKey,
    capabilitiesLoading,
    legacyMode,
    bootLoading,
    catalogueDisabled,
    legacyLoaded,
    legacyError,
    legacyEntries,
    status,
    curatedOnly,
  ]);

  const loadMore = async () => {
    if (legacyMode || runtimeMode !== "live" || !activeState.nextCursor) return;
    if (activeState.loading || activeState.loadingMore) return;
    const requestView = view;
    const requestEpoch = epoch;
    const cursor = activeState.nextCursor;
    const requestFilters: CatalogueSearchFilters = {
      q: debouncedQ,
      verification,
      includeDeprecated: view === "explore" && includeDeprecated,
    };
    const requestQueryKey = JSON.stringify(requestFilters);
    const seq = ++seqByViewRef.current[requestView];
    abortByViewRef.current[requestView]?.abort();
    const controller = new AbortController();
    abortByViewRef.current[requestView] = controller;
    setViews((current) => ({
      ...current,
      [requestView]: { ...current[requestView], loadingMore: true, error: null },
    }));
    try {
      const payload = await apiV1<unknown>(
        "GET",
        buildCatalogueSearchPath(requestView, requestFilters, cursor),
        undefined,
        { signal: controller.signal },
      );
      if (
        controller.signal.aborted ||
        requestEpoch !== epochRef.current ||
        seq !== seqByViewRef.current[requestView]
      ) {
        return;
      }
      const result = normalizeCatalogueSearchResponse(payload);
      setViews((current) => {
        const previous = current[requestView];
        return {
          ...current,
          [requestView]: {
            ...previous,
            entries: dedupeCatalogueListings([...previous.entries, ...result.entries]),
            nextCursor: result.nextCursor,
            total: result.total,
            freshness: result.freshness,
            lastSyncedAt: result.lastSyncedAt,
            stale: result.stale,
            loadingMore: false,
            error: null,
            queryKey: requestQueryKey,
          },
        };
      });
    } catch (error) {
      if (
        controller.signal.aborted ||
        requestEpoch !== epochRef.current ||
        seq !== seqByViewRef.current[requestView]
      ) {
        return;
      }
      setViews((current) => ({
        ...current,
        [requestView]: {
          ...current[requestView],
          loadingMore: false,
          error: errorMessage(error),
        },
      }));
    }
  };

  const refreshCatalogue = async () => {
    if (syncBusy || syncPolling) return;
    const requestEpoch = epoch;
    const baseline = status;
    setSyncBusy(true);
    setSyncError(null);
    let outcome: CatalogueSyncOutcome;
    try {
      outcome = await requestBackgroundCatalogueRefresh();
    } catch (error) {
      if (requestEpoch !== epochRef.current) return;
      setSyncBusy(false);
      const message = errorMessage(error);
      setSyncError(message);
      pushToast(message, "danger");
      return;
    }
    if (requestEpoch !== epochRef.current) return;
    if (outcome.status) {
      setStatus(outcome.status);
      setStatusError(null);
    }
    if (outcome.kind === "disabled") {
      setSyncBusy(false);
      pushToast("Catalogue sync is disabled on this server.", "info");
      return;
    }
    if (outcome.kind === "failed") {
      setSyncBusy(false);
      setSyncError(outcome.message);
      pushToast(outcome.message, "danger");
      return;
    }
    if (outcome.kind === "completed") {
      setSyncBusy(false);
      setReloadTick((value) => value + 1);
      pushToast("Catalogue refreshed.");
      return;
    }
    // Background trigger accepted or already running: wait for completion by polling status.
    syncBaselineRef.current = baseline ?? outcome.status ?? null;
    syncManualRef.current = true;
    syncPollingRef.current = true;
    setSyncBusy(false);
    setSyncPolling(true);
  };

  const clearFilters = () => {
    setSearchInput("");
    setDebouncedQ("");
    setVerification(DEFAULT_CATALOGUE_FILTERS.verification);
    setIncludeDeprecated(false);
  };

  const retryCatalogue = () => {
    setStatusError(null);
    setLegacyError(null);
    setReloadTick((value) => value + 1);
  };

  const filtersActive =
    debouncedQ.trim() !== "" ||
    verification !== "all" ||
    (view === "explore" && includeDeprecated);
  const stale =
    !curatedOnly &&
    !catalogueDisabled &&
    (activeState.stale || activeState.freshness === "stale" || status?.freshness === "stale");
  const lastSyncedAt = status?.lastSucceededAt ?? activeState.lastSyncedAt;
  const canRefreshCatalogue =
    runtimeMode === "live" &&
    capabilities.mcpCatalogueSearch &&
    !curatedOnly &&
    !catalogueDisabled;
  const refreshingCatalogue = syncBusy || syncPolling;
  const showingStaleResults =
    Boolean(activeState.error) &&
    activeState.entries.length > 0 &&
    activeState.queryKey !== queryKey;

  const renderCatalogueCard = (entry: CatalogueListing) => {
    const matching = connections.filter((connection) => connection.catalogueId === entry.id);
    const installedCount = Math.max(entry.connectionCount, matching.length);
    const accounts = [
      ...new Set(
        matching
          .map((connection) => connectionAccountLabel(connection))
          .filter((value): value is string => Boolean(value)),
      ),
    ];
    const firstConnection = matching[0] ?? entry.connection;
    const firstAccount = firstConnection ? connectionAccountLabel(firstConnection) : null;
    const readiness = catalogueReadiness(entry);
    const incompatible = readiness.state === "incompatible";
    const disabled = !canManage || incompatible;
    const reason = incompatible
      ? readiness.reason ?? "This server is not compatible."
      : !canManage
        ? "Owner or admin access is required to connect a tool."
        : `Connect ${entry.name}`;
    return (
      <button
        key={entry.id}
        type="button"
        className="tool-catalogue-card"
        disabled={disabled}
        title={reason}
        onClick={() => onConnectCatalogue(entry)}
      >
        <span className="tool-catalogue-icon" aria-hidden="true">
          <ToolIcon
            id={entry.id}
            name={entry.name}
            iconData={entry.source === "registry" ? entry.iconUrl : undefined}
            size={24}
          />
        </span>
        <span className="tool-catalogue-main">
          <span className="tool-catalogue-name">
            <span>{entry.name}</span>
            <StatusPill
              status={entry.verification}
              tone={entry.verification === "verified" ? "success" : "neutral"}
              label={entry.verification === "verified" ? "Verified" : "Community"}
            />
            <StatusPill
              status={readiness.state}
              tone={
                readiness.state === "connectable"
                  ? "success"
                  : readiness.state === "setup_required"
                    ? "warning"
                    : "danger"
              }
              label={readiness.label}
            />
            {installedCount > 0 ? (
              <span className="tool-catalogue-installed">
                Connected ×{installedCount}
              </span>
            ) : null}
          </span>
          <span className="cell-sub">
            Publisher: {cataloguePublisher(entry)} · Auth: {catalogueAuthLabel(entry)} ·{" "}
            {catalogueDestination(entry)}
          </span>
          <span className="tool-catalogue-desc">{entry.description}</span>
          {readiness.state !== "connectable" && readiness.reason ? (
            <span className="cell-sub">{readiness.reason}</span>
          ) : null}
          {incompatible && entry.setupSteps && entry.setupSteps.length > 0 ? (
            <span className="cell-sub">{entry.setupSteps.join(" ")}</span>
          ) : null}
          {accounts.length > 0 ? (
            <span className="cell-sub">Accounts: {accounts.join(", ")}</span>
          ) : firstAccount ? (
            <span className="cell-sub">Account: {firstAccount}</span>
          ) : null}
        </span>
        <span className="tool-catalogue-action" aria-hidden="true">
          <Icon name={incompatible ? "CircleX" : "Plus"} size={16} />
        </span>
      </button>
    );
  };

  return (
    <div className="stack" style={{ gap: 18 }}>
      {capabilitiesError ? (
        <Notice tone="warning" role="alert">
          <div className="row-between wrap" style={{ gap: 8 }}>
            <span>Server capabilities could not be loaded; using the legacy catalogue.</span>
            <Button type="button" size="sm" variant="outline" onClick={reloadCapabilities}>
              <Icon name="RefreshCw" size={12} /> Retry
            </Button>
          </div>
        </Notice>
      ) : null}

      <BuiltinToolsSection
        builtins={builtins}
        loading={builtinsLoading}
        error={builtinsError}
        source={builtinsSource}
        includeMetadata={capabilities.builtinMetadata}
        canConfigureWebSearch={canManageWebSearch}
        onReload={reloadBuiltins}
        navigate={navigate}
      />

      <section className="tool-catalogue-section" aria-label="MCP servers">
        <div className="tool-catalogue-section-head">
          <h2 className="card-title">MCP servers</h2>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {canRefreshCatalogue ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void refreshCatalogue()}
                disabled={refreshingCatalogue || bootLoading}
                aria-busy={refreshingCatalogue || undefined}
              >
                <Icon
                  name="RefreshCw"
                  size={12}
                  className={refreshingCatalogue ? "is-spinning" : undefined}
                />{" "}
                {refreshingCatalogue ? "Refreshing…" : "Refresh"}
              </Button>
            ) : null}
            {activeState.entries.length > 0 ? (
              <Button type="button" size="sm" variant="ghost" onClick={onOpenConnected}>
                Manage connections
              </Button>
            ) : null}
          </div>
        </div>

        {statusError ? (
          <Notice tone="warning" role="alert">
            <div className="row-between wrap" style={{ gap: 8 }}>
              <span>Catalogue status unavailable: {statusError}</span>
              <Button type="button" size="sm" variant="outline" onClick={retryCatalogue}>
                <Icon name="RefreshCw" size={12} /> Retry
              </Button>
            </div>
          </Notice>
        ) : null}

        {curatedOnly && !catalogueDisabled ? (
          <Notice tone="info" role="status">
            Registry discovery is disabled. Showing curated servers.
          </Notice>
        ) : null}

        {stale && !catalogueDisabled ? (
          <Notice tone="warning" role="status">
            <span>
              Catalogue may be out of date. Last synced {formatSyncedAt(lastSyncedAt)}.
              {status?.lastError ? ` ${status.lastError}` : ""}
            </span>
          </Notice>
        ) : null}

        {syncError ? (
          <Notice tone="error" role="alert">
            {syncError}
          </Notice>
        ) : null}

        {catalogueDisabled ? (
          <Notice tone="info" role="status">
            MCP catalogue is unavailable on this server. Connect a custom MCP server by URL.
          </Notice>
        ) : (capabilitiesLoading || bootLoading) && activeState.entries.length === 0 ? (
          <Card>
            <CardContent>
              <Loading label="Loading catalogue…" />
            </CardContent>
          </Card>
        ) : (
          <>
            {!legacyMode ? (
              <div
                className="row wrap"
                role="group"
                aria-label="MCP catalogue view"
                style={{ gap: 6 }}
              >
                <Button
                  type="button"
                  size="sm"
                  variant={view === "recommended" ? "default" : "outline"}
                  aria-pressed={view === "recommended"}
                  onClick={() => setView("recommended")}
                >
                  Recommended
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={view === "explore" ? "default" : "outline"}
                  aria-pressed={view === "explore"}
                  disabled={curatedOnly}
                  title={
                    curatedOnly
                      ? "Registry discovery is disabled on this server"
                      : "Explore community MCP servers"
                  }
                  onClick={() => setView("explore")}
                >
                  Explore
                </Button>
              </div>
            ) : (
              <Notice tone="info" role="status">
                Registry search requires a newer Agent Server. Showing curated servers.
              </Notice>
            )}

            <div className="tool-catalogue-toolbar">
              <div className="search-field">
                <Icon name="Search" size={14} aria-hidden="true" />
                <Input
                  type="search"
                  placeholder="Search servers"
                  aria-label="Search servers"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
              </div>
              <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
                <Select
                  value={verification}
                  onValueChange={(value) =>
                    setVerification(value as "all" | "verified" | "community")
                  }
                >
                  <SelectTrigger
                    aria-label="Verification filter"
                    className="w-[150px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All verification</SelectItem>
                    <SelectItem value="verified">Verified</SelectItem>
                    <SelectItem value="community">Community</SelectItem>
                  </SelectContent>
                </Select>
                {view === "explore" && !legacyMode ? (
                  <div className="row" style={{ gap: 6, alignItems: "center" }}>
                    <Checkbox
                      id="catalogue-include-deprecated"
                      checked={includeDeprecated}
                      onCheckedChange={(checked) => setIncludeDeprecated(checked === true)}
                    />
                    <Label htmlFor="catalogue-include-deprecated">Include deprecated</Label>
                  </div>
                ) : null}
                {filtersActive ? (
                  <Button type="button" size="sm" variant="ghost" onClick={clearFilters}>
                    Clear filters
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!canManage}
                  title={!canManage ? "Owner or admin access is required" : undefined}
                  onClick={onConnectCustom}
                >
                  <Icon name="Plus" size={14} /> Custom MCP
                </Button>
              </div>
            </div>

            {activeState.error ? (
              <Notice tone="warning" role="alert">
                <div className="row-between wrap" style={{ gap: 8 }}>
                  <span>
                    {showingStaleResults
                      ? `Could not refresh results; showing previous results. ${activeState.error}`
                      : `Catalogue could not be loaded: ${activeState.error}`}
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={retryCatalogue}>
                    <Icon name="RefreshCw" size={12} /> Retry
                  </Button>
                </div>
              </Notice>
            ) : null}

            {activeState.loading && activeState.entries.length === 0 ? (
              <Card>
                <CardContent>
                  <Loading label="Loading servers…" />
                </CardContent>
              </Card>
            ) : activeState.entries.length === 0 ? (
              !activeState.error ? (
                view === "explore" &&
                (activeState.freshness === "never_synced" ||
                  status?.freshness === "never_synced") ? (
                  <EmptyState
                    title="Registry not synced yet"
                    description="Explore will fill after the registry completes its first sync."
                    actions={
                      <Button type="button" variant="outline" onClick={() => setView("recommended")}>
                        View Recommended
                      </Button>
                    }
                  />
                ) : filtersActive ? (
                  <EmptyState
                    title="No matching servers"
                    actions={
                      <Button type="button" variant="outline" onClick={clearFilters}>
                        Clear filters
                      </Button>
                    }
                  />
                ) : (
                  <EmptyState
                    title="No servers available"
                    description="Connect a custom MCP server by URL."
                    actions={
                      <Button
                        type="button"
                        variant="outline"
                        disabled={!canManage}
                        onClick={onConnectCustom}
                      >
                        Custom MCP
                      </Button>
                    }
                  />
                )
              ) : null
            ) : (
              <>
                <div className="row-between wrap" style={{ gap: 8 }}>
                  <span className="cell-sub">
                    {activeState.entries.length < activeState.total
                      ? `Showing ${activeState.entries.length} of ${activeState.total} servers`
                      : `${activeState.total} server${activeState.total === 1 ? "" : "s"}`}
                  </span>
                  {activeState.lastSyncedAt ? (
                    <span className="cell-sub">
                      Last synced {formatSyncedAt(activeState.lastSyncedAt)}
                    </span>
                  ) : null}
                </div>
                <div className="tool-catalogue-grid">
                  {activeState.entries.map((entry) => renderCatalogueCard(entry))}
                </div>
                {activeState.nextCursor ? (
                  <div className="row" style={{ justifyContent: "center" }}>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void loadMore()}
                      disabled={activeState.loadingMore || activeState.loading}
                    >
                      {activeState.loadingMore ? "Loading…" : "Load more"}
                    </Button>
                  </div>
                ) : null}
              </>
            )}
          </>
        )}

        <div className="tool-catalogue-section-head" style={{ marginTop: 4 }}>
          <h2 className="card-title">Custom connections</h2>
        </div>
        <div className="tool-catalogue-grid">
          <button
            type="button"
            className="tool-catalogue-card"
            disabled={!canManage}
            title={!canManage ? "Owner or admin access is required" : undefined}
            onClick={onConnectCustom}
          >
            <span className="tool-catalogue-icon" aria-hidden="true">
              <ToolIcon id="custom-mcp" name="Custom MCP" size={24} />
            </span>
            <span className="tool-catalogue-main">
              <span className="tool-catalogue-name">Custom MCP</span>
              <span className="tool-catalogue-desc">Connect any remote MCP server by URL.</span>
            </span>
            <span className="tool-catalogue-action" aria-hidden="true">
              <Icon name="Plus" size={16} />
            </span>
          </button>
          <button
            type="button"
            className="tool-catalogue-card"
            onClick={onOpenMyTools}
          >
            <span className="tool-catalogue-icon" aria-hidden="true">
              <ToolIcon id="http" name="HTTP API" size={24} />
            </span>
            <span className="tool-catalogue-main">
              <span className="tool-catalogue-name">HTTP API</span>
              <span className="tool-catalogue-desc">
                Create custom HTTP tools and connections.
              </span>
            </span>
            <span className="tool-catalogue-action" aria-hidden="true">
              <Icon name="ChevronRight" size={16} />
            </span>
          </button>
        </div>
      </section>
    </div>
  );
}
