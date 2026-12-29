import { providerBrandIdForConnection } from "../providerPicker";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@kasitek-labs/ui/button";
import { ModelPicker } from "@kasitek-labs/ui/chat";
import { Icon } from "@kasitek-labs/ui/icons";
import type { PlaygroundModelSelection } from "../types";
import {
  fetchProviderCapabilities,
  fetchProviderConnections,
  isUnsupportedModelListing,
  listProviderConnectionModels,
  providerErrorCode,
  providerErrorMessage,
  useTransportEpoch,
  type ProviderCatalogue,
  type ProviderConnection,
  type ProviderConnectionModel,
} from "../providerConnections";
import {
  PLAYGROUND_FIXTURE_CATALOGUE,
  PLAYGROUND_FIXTURE_CONNECTIONS,
  PLAYGROUND_FIXTURE_MODELS,
  PLAYGROUND_MODEL_PAGE_LIMIT,
  buildPlaygroundModelGroups,
  dedupeProviderModels,
} from "./playgroundModels";
import {
  parseModelOptionKey,
  playgroundModelsToPickerProps,
  type PlaygroundModelListStateLike,
} from "./chatAdapters";

interface ModelListState extends PlaygroundModelListStateLike {}

function emptyModelState(connectionId: string): ModelListState {
  return {
    connectionId,
    models: [],
    loading: false,
    loadingMore: false,
    error: null,
    errorCode: undefined,
    unsupported: false,
    nextCursor: null,
    loadMoreError: null,
    initialized: false,
  };
}

function fixtureModelStates(): Record<string, ModelListState> {
  return Object.fromEntries(
    Object.entries(PLAYGROUND_FIXTURE_MODELS).map(([connectionId, models]) => [
      connectionId,
      {
        ...emptyModelState(connectionId),
        models,
        initialized: true,
      },
    ]),
  );
}

export function PlaygroundModelPicker({
  mode,
  runtimeMode,
  agentModel,
  liveModel,
  selection,
  onChange,
  disabled = false,
}: {
  mode: "draft" | "live";
  runtimeMode: "fixture" | "live";
  agentModel: { connectionId?: string | null; model: string };
  liveModel?: { connectionId?: string | null; model?: string | null } | null;
  selection: PlaygroundModelSelection | null;
  onChange: (next: PlaygroundModelSelection | null) => void | Promise<void>;
  disabled?: boolean;
}) {
  const epoch = useTransportEpoch();
  const controllersRef = useRef(new Map<string, AbortController>());

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [reloadTick, setReloadTick] = useState(0);
  const [catalogueState, setCatalogueState] = useState<"loading" | "ready" | "error" | "unsupported">(
    runtimeMode === "fixture" ? "ready" : "loading",
  );
  const [catalogue, setCatalogue] = useState<ProviderCatalogue | null>(
    runtimeMode === "fixture" ? PLAYGROUND_FIXTURE_CATALOGUE : null,
  );
  const [connections, setConnections] = useState<ProviderConnection[]>(
    runtimeMode === "fixture" ? PLAYGROUND_FIXTURE_CONNECTIONS : [],
  );
  const [connectionsLoading, setConnectionsLoading] = useState(runtimeMode !== "fixture");
  const [catalogueError, setCatalogueError] = useState<string | null>(null);
  const [modelStates, setModelStates] = useState<Record<string, ModelListState>>(() =>
    runtimeMode === "fixture" ? fixtureModelStates() : {},
  );
  const modelStatesRef = useRef(modelStates);
  modelStatesRef.current = modelStates;

  const fallbackBinding = useMemo(
    () =>
      mode === "live"
        ? { connectionId: liveModel?.connectionId ?? null, model: liveModel?.model ?? "" }
        : { connectionId: agentModel.connectionId ?? null, model: agentModel.model },
    [agentModel.connectionId, agentModel.model, liveModel?.connectionId, liveModel?.model, mode],
  );
  const allowedConnectionId = mode === "live" ? fallbackBinding.connectionId : null;
  const resetLabel = mode === "live" ? "Reset to deployed model" : "Reset to agent model";

  const selectableConnections = useMemo(
    () =>
      connections.filter(
        (connection) =>
          connection.status === "active" &&
          (!allowedConnectionId || connection.id === allowedConnectionId),
      ),
    [connections, allowedConnectionId],
  );

  const liveConnectionReady =
    Boolean(allowedConnectionId) &&
    connections.some((connection) => connection.id === allowedConnectionId && connection.status === "active");
  const readOnly =
    catalogueState === "unsupported" ||
    (mode === "live" &&
      (!allowedConnectionId ||
        (catalogueState === "ready" && !connectionsLoading && !liveConnectionReady)));

  // Load the versioned provider catalogue and connected accounts.
  useEffect(() => {
    for (const controller of controllersRef.current.values()) controller.abort();
    controllersRef.current.clear();
    if (runtimeMode === "fixture") {
      setCatalogueState("ready");
      setCatalogue(PLAYGROUND_FIXTURE_CATALOGUE);
      setConnections(PLAYGROUND_FIXTURE_CONNECTIONS);
      setConnectionsLoading(false);
      setCatalogueError(null);
      setModelStates(fixtureModelStates());
      return;
    }
    const controller = new AbortController();
    let active = true;
    setCatalogueState("loading");
    setConnectionsLoading(true);
    setCatalogueError(null);
    setModelStates({});
    void fetchProviderCapabilities(controller.signal)
      .then(async (capabilities) => {
        if (!active) return;
        if (!capabilities.supported) {
          setCatalogueState("unsupported");
          setCatalogue(null);
          setConnections([]);
          setConnectionsLoading(false);
          return;
        }
        setCatalogue(capabilities.catalogue);
        const listed = await fetchProviderConnections(controller.signal);
        if (!active) return;
        setConnections(listed.connections);
        setCatalogueState("ready");
        setConnectionsLoading(false);
      })
      .catch((error) => {
        if (!active) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setCatalogueState("error");
        setCatalogueError(providerErrorMessage(error));
        setConnectionsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [epoch, reloadTick, runtimeMode]);

  useEffect(
    () => () => {
      for (const controller of controllersRef.current.values()) controller.abort();
      controllersRef.current.clear();
    },
    [],
  );

  const loadModels = useCallback(
    async (connectionId: string, action: "initial" | "refresh" | "more") => {
      const current = modelStatesRef.current[connectionId];
      if (action === "more" && !current?.nextCursor) return;
      if (action !== "more" && current?.loading) return;
      const controller = new AbortController();
      const previous = controllersRef.current.get(connectionId);
      if (previous && action !== "more") previous.abort();
      controllersRef.current.set(connectionId, controller);
      setModelStates((states) => {
        const existing = states[connectionId] ?? emptyModelState(connectionId);
        return {
          ...states,
          [connectionId]: {
            ...existing,
            loading: action !== "more",
            loadingMore: action === "more",
            error: action === "more" ? existing.error : null,
            errorCode: action === "more" ? existing.errorCode : undefined,
            loadMoreError: null,
            initialized: true,
          },
        };
      });
      try {
        const page = await listProviderConnectionModels(connectionId, {
          ...(action === "refresh" ? { refresh: true } : {}),
          limit: PLAYGROUND_MODEL_PAGE_LIMIT,
          ...(action === "more" && current?.nextCursor ? { cursor: current.nextCursor } : {}),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setModelStates((states) => {
          const existing = states[connectionId] ?? emptyModelState(connectionId);
          const models =
            action === "more"
              ? dedupeProviderModels([...existing.models, ...page.models])
              : dedupeProviderModels(page.models);
          return {
            ...states,
            [connectionId]: {
              ...existing,
              models,
              loading: false,
              loadingMore: false,
              error: null,
              errorCode: undefined,
              unsupported: false,
              nextCursor: page.pagination?.nextCursor ?? null,
              loadMoreError: null,
              initialized: true,
            },
          };
        });
      } catch (error) {
        if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
        const unsupported = isUnsupportedModelListing(error);
        const message = providerErrorMessage(error);
        const code = providerErrorCode(error);
        setModelStates((states) => {
          const existing = states[connectionId] ?? emptyModelState(connectionId);
          return {
            ...states,
            [connectionId]: {
              ...existing,
              loading: false,
              loadingMore: false,
              unsupported,
              ...(action === "more"
                ? { loadMoreError: message }
                : { error: message, errorCode: code }),
              initialized: true,
            },
          };
        });
      }
    },
    [],
  );

  useEffect(() => {
    if (!open || catalogueState !== "ready") return;
    for (const connection of selectableConnections) {
      const state = modelStates[connection.id];
      if (!state?.initialized && !state?.loading) {
        void loadModels(connection.id, "initial");
      }
    }
  }, [catalogueState, loadModels, modelStates, open, selectableConnections]);

  const modelsByConnection = useMemo(() => {
    const result: Record<string, ProviderConnectionModel[]> = {};
    for (const [connectionId, state] of Object.entries(modelStates)) {
      result[connectionId] = state.models;
    }
    return result;
  }, [modelStates]);

  const groups = useMemo(
    () =>
      buildPlaygroundModelGroups({
        connections,
        catalogue,
        modelsByConnection,
        query,
        allowedConnectionId: mode === "live" ? allowedConnectionId : null,
      }),
    [allowedConnectionId, catalogue, connections, mode, modelsByConnection, query],
  );

  const picker = useMemo(
    () =>
      playgroundModelsToPickerProps({
        mode,
        groups,
        selectableConnections,
        selection,
        fallbackBinding,
        modelStates,
        catalogueState,
        catalogueError,
        connectionsLoading,
        readOnly,
      }),
    [
      catalogueError,
      catalogueState,
      connectionsLoading,
      fallbackBinding,
      groups,
      mode,
      modelStates,
      readOnly,
      selectableConnections,
      selection,
    ],
  );

  // Search pagination: if the loaded pages have no match, continue loading pages.
  const anyConnectionLoading = picker.loading || picker.loadingMore;
  const anyConnectionError = selectableConnections.some((connection) => {
    const state = modelStates[connection.id];
    return Boolean(state?.error || state?.loadMoreError || state?.unsupported);
  });
  useEffect(() => {
    if (!open || !query.trim() || catalogueState !== "ready") return;
    if (picker.optionCount > 0 || anyConnectionLoading || anyConnectionError) return;
    const pending = selectableConnections.filter((connection) => {
      const state = modelStates[connection.id];
      return Boolean(state?.initialized && !state.loading && !state.loadingMore && state.nextCursor);
    });
    for (const connection of pending) {
      void loadModels(connection.id, "more");
    }
  }, [
    anyConnectionError,
    anyConnectionLoading,
    catalogueState,
    loadModels,
    modelStates,
    open,
    picker.optionCount,
    query,
    selectableConnections,
  ]);

  const refreshAll = () => {
    let refreshed = false;
    for (const connection of selectableConnections) {
      if (modelStates[connection.id]?.initialized) {
        refreshed = true;
        void loadModels(connection.id, "refresh");
      }
    }
    if (!refreshed) setReloadTick((value) => value + 1);
  };

  const handleLoadMore = () => {
    for (const connection of selectableConnections) {
      const state = modelStates[connection.id];
      if (state?.nextCursor && !state.loadingMore && !state.loading) {
        void loadModels(connection.id, "more");
      }
    }
  };

  const handleRetry = () => {
    if (catalogueState === "error") {
      setReloadTick((value) => value + 1);
      return;
    }
    let retried = false;
    for (const connection of selectableConnections) {
      const state = modelStates[connection.id];
      if (state?.loadMoreError && state.nextCursor) {
        retried = true;
        void loadModels(connection.id, "more");
      } else if (state?.error || state?.unsupported) {
        retried = true;
        void loadModels(connection.id, "refresh");
      }
    }
    if (!retried) refreshAll();
  };

  // Both callbacks can fire for a model change. Keep their shared selection
  // synchronous so a default-effort callback cannot save a second revision.
  const selectedRef = useRef<PlaygroundModelSelection | null>(selection);
  selectedRef.current = selection;
  const [saving, setSaving] = useState(false);
  const saveSelection = (next: PlaygroundModelSelection) => {
    const current = selectedRef.current;
    if (current?.connectionId === next.connectionId && current.model === next.model &&
        current.reasoningEffort === next.reasoningEffort) return;
    selectedRef.current = next;
    setSaving(true);
    void Promise.resolve(onChange(next)).catch(() => { selectedRef.current = selection; }).finally(() => setSaving(false));
  };
  const handleChange = (optionId: string) => {
    const parsed = parseModelOptionKey(optionId);
    if (!parsed) return;
    const option = picker.models.find((model) => model.id === optionId);
    if (option?.unavailable) return;
    const effort = selectedRef.current?.reasoningEffort;
    saveSelection({
      ...parsed,
      ...(effort && option?.efforts?.some((choice) => choice.id === effort)
        ? { reasoningEffort: effort } : {}),
    });
  };
  const handleEffortChange = (effort: string) => {
    const current = selectedRef.current ?? (fallbackBinding.model && fallbackBinding.connectionId
      ? { model: fallbackBinding.model, connectionId: fallbackBinding.connectionId } : null);
    if (!current) return;
    const option = picker.models.find((model) =>
      model.id === `${current.connectionId}:${current.model}`);
    if (!option?.efforts?.some((choice) => choice.id === effort && !choice.disabled)) return;
    const model = { connectionId: current.connectionId, model: current.model };
    saveSelection({ ...model, ...(effort !== "auto" ? { reasoningEffort: effort } : {}) });
  };

  const selectedConnection = connections.find((connection) =>
    connection.id === (selection?.connectionId || fallbackBinding.connectionId));
  const triggerProvider = selectedConnection
    ? providerBrandIdForConnection(selectedConnection, catalogue) : undefined;

  const refreshing = anyConnectionLoading;
  const loadedLabel =
    picker.loadedCount > 0
      ? `${picker.optionCount < picker.loadedCount ? `${picker.optionCount} of ` : ""}${picker.loadedCount} model${picker.loadedCount === 1 ? "" : "s"}`
      : "";

  const footer = (
    <div className="nexus-model-footer">
      <span className="nexus-model-footer-count">{loadedLabel}</span>
      <div className="nexus-model-footer-actions">
        {selection !== null ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled || readOnly}
            onClick={() => onChange(null)}
          >
            {resetLabel}
          </Button>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          aria-label="Refresh models"
          disabled={catalogueState !== "ready" || connectionsLoading || selectableConnections.length === 0 || refreshing}
          onClick={refreshAll}
        >
          <Icon name="RefreshCw" size={12} aria-hidden="true" /> Refresh
        </Button>
      </div>
    </div>
  );

  return (
    <ModelPicker
      models={picker.models}
      value={picker.value}
      onChange={handleChange}
      disabled={disabled}
      saving={saving}
      effort={selection?.reasoningEffort ?? "auto"}
      onEffortChange={handleEffortChange}
      label="Model"
      searchPlaceholder="Search models"
      triggerLabel={picker.triggerLabel}
      triggerProvider={triggerProvider}
      triggerProviderName={selectedConnection?.brandName}
      loading={picker.loading}
      loadingText={catalogueState === "loading" || connectionsLoading ? "Loading providers…" : "Loading models…"}
      loadingMore={picker.loadingMore}
      hasMore={picker.hasMore}
      onLoadMore={handleLoadMore}
      error={picker.error}
      onRetry={handleRetry}
      readOnly={picker.readOnly}
      readOnlyLabel={picker.readOnlyLabel}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
      onSearchChange={setQuery}
      emptyText={(search) =>
        selectableConnections.length === 0 && catalogueState === "ready" && !connectionsLoading
          ? "No providers connected"
          : search
            ? `No models match “${search}”.`
            : "No models available."
      }
      footer={footer}
    />
  );
}
