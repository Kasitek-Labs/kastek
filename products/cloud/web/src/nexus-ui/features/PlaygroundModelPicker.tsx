import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Check, ChevronDown, Lock, RefreshCw, RotateCcw, Search } from "lucide-react";
import type { PlaygroundModelSelection } from "../types";
import { ProviderIcon } from "../ProviderIcon";
import { Button } from "../primitives";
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
import { connectionName, providerBrandIdForConnection } from "../providerPicker";
import {
  PLAYGROUND_FIXTURE_CATALOGUE,
  PLAYGROUND_FIXTURE_CONNECTIONS,
  PLAYGROUND_FIXTURE_MODELS,
  PLAYGROUND_MODEL_PAGE_LIMIT,
  buildPlaygroundModelGroups,
  dedupeProviderModels,
  flattenPlaygroundModelOptions,
  modelDisplay,
  modelOptionKey,
  resolveEffectiveModel,
} from "./playgroundModels";

interface ModelListState {
  connectionId: string;
  models: ProviderConnectionModel[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorCode: string | undefined;
  unsupported: boolean;
  nextCursor: string | null;
  total: number | null;
  truncated: boolean;
  loadMoreError: string | null;
  initialized: boolean;
}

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
    total: null,
    truncated: false,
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
        total: models.length,
        initialized: true,
      },
    ]),
  );
}

function useUpwardPopover(
  open: boolean,
  anchorRef: RefObject<HTMLElement | null>,
  maxHeightLimit = 420,
): CSSProperties {
  const [style, setStyle] = useState<CSSProperties>({});
  useLayoutEffect(() => {
    if (!open) {
      setStyle({});
      return;
    }
    const update = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const margin = 8;
      const gap = 6;
      const viewportWidth = window.innerWidth;
      const viewportHeight = window.innerHeight;
      const width = Math.max(200, Math.min(380, viewportWidth - margin * 2));
      const left = Math.min(
        Math.max(margin, rect.right - width),
        Math.max(margin, viewportWidth - margin - width),
      );
      const spaceAbove = rect.top - margin - gap;
      const maxHeight = Math.max(0, Math.min(maxHeightLimit, spaceAbove));
      setStyle({
        position: "fixed",
        left,
        right: "auto",
        width,
        top: "auto",
        bottom: viewportHeight - rect.top + gap,
        maxHeight,
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [anchorRef, maxHeightLimit, open]);
  return style;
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
  onChange: (next: PlaygroundModelSelection | null) => void;
  disabled?: boolean;
}) {
  const epoch = useTransportEpoch();
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const listId = `${baseId}-list`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const controllersRef = useRef(new Map<string, AbortController>());

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const activeIndexRef = useRef(0);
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

  const fallbackBinding =
    mode === "live"
      ? { connectionId: liveModel?.connectionId ?? null, model: liveModel?.model ?? "" }
      : { connectionId: agentModel.connectionId ?? null, model: agentModel.model };
  const allowedConnectionId = mode === "live" ? fallbackBinding.connectionId : null;
  const effective = resolveEffectiveModel(selection, fallbackBinding);
  const defaultLabel = mode === "live" ? "Deployed model" : "Agent model";
  const resetLabel = mode === "live" ? "Reset to deployed model" : "Reset to agent model";

  const selectableConnections = useMemo(() => {
    const active = connections.filter(
      (connection) =>
        connection.status === "active" &&
        (!allowedConnectionId || connection.id === allowedConnectionId),
    );
    return active;
  }, [connections, allowedConnectionId]);

  const liveConnectionReady =
    Boolean(allowedConnectionId) &&
    connections.some((connection) => connection.id === allowedConnectionId && connection.status === "active");
  const readOnly =
    catalogueState === "unsupported" ||
    (mode === "live" &&
      (!allowedConnectionId ||
        (catalogueState === "ready" && !connectionsLoading && !liveConnectionReady)));
  const readOnlyTitle =
    catalogueState === "unsupported"
      ? "Model selection unavailable on this server"
      : "Live model is fixed by this deployment";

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
              total: page.pagination?.total ?? models.length,
              truncated: Boolean(page.truncated),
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

  const modelOptions = useMemo(() => flattenPlaygroundModelOptions(groups), [groups]);
  const optionCount = modelOptions.length + 1;
  const activeOption = activeIndex >= 0 && activeIndex < optionCount ? activeIndex : -1;
  const activeOptionId = activeOption >= 0 ? `${baseId}-option-${activeOption}` : undefined;
  const optionIndexByKey = useMemo(() => {
    const map = new Map<string, number>();
    modelOptions.forEach((option, index) => map.set(option.key, index + 1));
    return map;
  }, [modelOptions]);

  const popoverStyle = useUpwardPopover(open, triggerRef);

  const resetUi = () => {
    setOpen(false);
    setQuery("");
    activeIndexRef.current = 0;
    setActiveIndex(0);
  };

  const closePicker = (focusTrigger = false) => {
    resetUi();
    if (focusTrigger) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  };

  const activeInitializedRef = useRef(false);

  const openPicker = () => {
    if (disabled || readOnly) return;
    setQuery("");
    activeIndexRef.current = 0;
    setActiveIndex(0);
    activeInitializedRef.current = false;
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (disabled && open) closePicker();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [disabled, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Node ? event.target : null;
      if (!target) return;
      if (containerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closePicker();
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || activeInitializedRef.current) return;
    const selectedKey =
      selection && selection.connectionId
        ? modelOptionKey(selection.connectionId, selection.model)
        : null;
    if (!selectedKey) {
      activeIndexRef.current = 0;
      setActiveIndex(0);
      activeInitializedRef.current = true;
      return;
    }
    const targetIndex = optionIndexByKey.get(selectedKey);
    if (targetIndex !== undefined) {
      activeIndexRef.current = targetIndex;
      setActiveIndex(targetIndex);
      activeInitializedRef.current = true;
    }
  }, [open, optionIndexByKey, selection]);

  useEffect(() => {
    if (!open) return;
    const current = activeIndexRef.current;
    if (optionCount === 0) {
      activeIndexRef.current = -1;
      setActiveIndex(-1);
    } else if (current < 0 || current >= optionCount) {
      activeIndexRef.current = 0;
      setActiveIndex(0);
    }
  }, [open, optionCount]);

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    document.getElementById(`${baseId}-option-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, baseId, open]);

  // Search pagination: if the loaded pages have no match, continue loading pages.
  const anyConnectionLoading = selectableConnections.some((connection) => {
    const state = modelStates[connection.id];
    return Boolean(state?.loading || state?.loadingMore);
  });
  const anyConnectionError = selectableConnections.some((connection) => {
    const state = modelStates[connection.id];
    return Boolean(state?.error || state?.loadMoreError || state?.unsupported);
  });
  useEffect(() => {
    if (!open || !query.trim() || catalogueState !== "ready") return;
    if (modelOptions.length > 0 || anyConnectionLoading || anyConnectionError) return;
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
    modelOptions.length,
    modelStates,
    open,
    query,
    selectableConnections,
  ]);

  const setActive = (next: number) => {
    activeIndexRef.current = next;
    setActiveIndex(next);
  };

  const moveActive = (delta: number) => {
    if (optionCount <= 0) return;
    const current = activeIndexRef.current;
    const next =
      current < 0 ? (delta > 0 ? 0 : optionCount - 1) : (current + delta + optionCount) % optionCount;
    setActive(next);
  };

  const chooseReset = () => {
    if (selection !== null) onChange(null);
    closePicker(true);
  };

  const chooseModel = (connectionId: string, modelId: string) => {
    if (selection?.connectionId !== connectionId || selection?.model !== modelId) {
      onChange({ connectionId, model: modelId });
    }
    closePicker(true);
  };

  const chooseActive = () => {
    const index = activeIndexRef.current;
    if (index === 0) {
      chooseReset();
      return;
    }
    const option = modelOptions[index - 1];
    if (option) chooseModel(option.connectionId, option.model.id);
  };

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

  const effectiveConnection =
    connections.find((connection) => connection.id === effective?.connectionId) ?? null;
  const effectiveBrandId = effectiveConnection
    ? providerBrandIdForConnection(effectiveConnection, catalogue)
    : "custom";
  const fallbackConnection =
    connections.find((connection) => connection.id === fallbackBinding.connectionId) ?? null;
  const fallbackBrandId = fallbackConnection
    ? providerBrandIdForConnection(fallbackConnection, catalogue)
    : "custom";
  const loadedCount = selectableConnections.reduce(
    (total, connection) => total + (modelStates[connection.id]?.models.length ?? 0),
    0,
  );
  const refreshing = anyConnectionLoading;
  const emptyMessage =
    selectableConnections.length === 0 && catalogueState === "ready" && !connectionsLoading
      ? "No providers connected"
      : query.trim()
        ? `No models match “${query.trim()}”.`
        : "No models available.";
  const showEmpty =
    catalogueState === "ready" &&
    !connectionsLoading &&
    modelOptions.length === 0 &&
    !anyConnectionLoading &&
    groups.length === 0;

  if (readOnly) {
    return (
      <div className="pg-model-picker" ref={containerRef}>
        <button
          ref={triggerRef}
          type="button"
          className="pg-model-trigger is-readonly"
          disabled
          title={readOnlyTitle}
          aria-label={`Model: ${effective?.model ?? "Not recorded"} (read-only)`}
        >
          <ProviderIcon brandId={effectiveBrandId} name={effectiveConnection?.brandName} size={16} />
          <span className="pg-model-trigger-label mono">{effective?.model || "Not recorded"}</span>
          <Lock size={12} className="pg-model-trigger-lock" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="pg-model-picker" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        className="pg-model-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`Model: ${effective?.model ?? "Select model"}`}
        title={disabled ? "Stop the response before changing models" : "Change model"}
        onClick={() => {
          if (open) closePicker();
          else openPicker();
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            if (open) moveActive(event.key === "ArrowDown" ? 1 : -1);
            else openPicker();
          } else if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            closePicker(true);
          }
        }}
      >
        <ProviderIcon brandId={effectiveBrandId} name={effectiveConnection?.brandName} size={16} />
        <span className="pg-model-trigger-label mono">{effective?.model || "Select model"}</span>
        <ChevronDown size={14} className="pg-model-trigger-chevron" aria-hidden="true" />
      </button>

      {open && !disabled
        ? createPortal(
            <div
              ref={popoverRef}
              className="pg-model-popover"
              style={popoverStyle}
              role="dialog"
              aria-label="Select model"
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  event.stopPropagation();
                  closePicker(true);
                }
              }}
            >
              <div className="search-field pg-model-search">
                <Search size={14} aria-hidden="true" />
                <input
                  ref={searchRef}
                  className="search-input"
                  type="search"
                  name="playground-model-search"
                  role="searchbox"
                  aria-label="Search models"
                  aria-controls={listId}
                  aria-activedescendant={activeOptionId}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={query}
                  placeholder="Search models"
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setActive(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      moveActive(event.key === "ArrowDown" ? 1 : -1);
                    } else if (event.key === "Home") {
                      event.preventDefault();
                      setActive(0);
                    } else if (event.key === "End") {
                      event.preventDefault();
                      setActive(optionCount > 0 ? optionCount - 1 : 0);
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      chooseActive();
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      closePicker(true);
                    }
                  }}
                />
              </div>

              <div className="pg-model-scroll">
                {catalogueState === "loading" || connectionsLoading ? (
                  <div className="pg-model-state" role="status">
                    Loading providers…
                  </div>
                ) : catalogueState === "error" ? (
                  <div className="pg-model-callout" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div className="pg-model-callout-copy">
                      <span>Couldn’t load providers{catalogueError ? `: ${catalogueError}` : ""}</span>
                      <div>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setReloadTick((value) => value + 1)}
                        >
                          <RefreshCw size={13} /> Retry
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div id={listId} role="listbox" aria-label="Models" className="pg-model-list">
                    <button
                      type="button"
                      id={`${baseId}-option-0`}
                      role="option"
                      aria-selected={selection === null}
                      className={`pg-model-option pg-model-default-option${selection === null ? " selected" : ""}${activeIndex === 0 ? " active" : ""}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setActive(0)}
                      onClick={chooseReset}
                    >
                      <span className="pg-model-option-main">
                        {selection ? (
                          <RotateCcw size={15} aria-hidden="true" />
                        ) : (
                          <ProviderIcon
                            brandId={fallbackBrandId}
                            name={fallbackConnection?.brandName}
                            size={16}
                          />
                        )}
                        <span className="pg-model-option-copy">
                          <span className="pg-model-option-title">
                            {selection ? resetLabel : defaultLabel}
                          </span>
                          <span className="pg-model-option-id mono">
                            {fallbackBinding.model || "Not recorded"}
                          </span>
                        </span>
                      </span>
                      <span className="pg-model-option-meta">
                        {selection === null ? <Check size={14} aria-hidden="true" /> : null}
                      </span>
                    </button>

                    {groups.map((group) => (
                      <div
                        key={group.brandId}
                        role="group"
                        aria-label={`${group.brandName} models`}
                        className="pg-model-group"
                      >
                        <div className="pg-model-group-head">
                          <ProviderIcon brandId={group.brandId} name={group.brandName} size={15} />
                          <span className="pg-model-group-name">{group.brandName}</span>
                        </div>
                        {group.accounts.map((account) => {
                          const state = modelStates[account.connection.id];
                          const accountName = connectionName(account.connection);
                          const showAccountHead = group.accounts.length > 1 || accountName !== group.brandName;
                          return (
                            <div key={account.connection.id} className="pg-model-account">
                              {showAccountHead ? (
                                <div className="pg-model-account-head">
                                  <span>{accountName}</span>
                                  {account.connection.isDefault ? (
                                    <span className="pg-model-account-badge">Default</span>
                                  ) : null}
                                </div>
                              ) : null}
                              {state?.loading && !state.models.length ? (
                                <div className="pg-model-account-note" role="status">
                                  Loading models…
                                </div>
                              ) : state?.error ? (
                                <div className="pg-model-account-error" role="alert">
                                  <span>
                                    {state.unsupported
                                      ? "Model list unavailable."
                                      : `Model list unavailable${state.errorCode ? ` (${state.errorCode})` : ""}: ${state.error}`}
                                  </span>
                                  <button
                                    type="button"
                                    className="pg-model-inline-btn"
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => void loadModels(account.connection.id, "refresh")}
                                  >
                                    Retry
                                  </button>
                                </div>
                              ) : state?.unsupported ? (
                                <div className="pg-model-account-note">Model list unavailable.</div>
                              ) : account.models.length === 0 && state?.initialized && !state.loading ? (
                                <div className="pg-model-account-note">No models available.</div>
                              ) : null}
                              {account.models.map((model) => {
                                const key = modelOptionKey(account.connection.id, model.id);
                                const optionIndex = optionIndexByKey.get(key) ?? -1;
                                const display = modelDisplay(model);
                                const isSelected =
                                  selection?.connectionId === account.connection.id &&
                                  selection?.model === model.id;
                                return (
                                  <button
                                    key={model.id}
                                    type="button"
                                    id={`${baseId}-option-${optionIndex}`}
                                    role="option"
                                    aria-selected={isSelected}
                                    className={`pg-model-option${isSelected ? " selected" : ""}${activeIndex === optionIndex ? " active" : ""}`}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => {
                                      if (optionIndex >= 0) setActive(optionIndex);
                                    }}
                                    onClick={() => chooseModel(account.connection.id, model.id)}
                                  >
                                    <span className="pg-model-option-main">
                                      <span className="pg-model-option-check" aria-hidden="true">
                                        {isSelected ? <Check size={14} /> : null}
                                      </span>
                                      <span className="pg-model-option-copy">
                                        <span className="pg-model-option-id mono">{model.id}</span>
                                        {display.secondaryName ? (
                                          <span className="pg-model-option-sub">
                                            {display.secondaryName}
                                          </span>
                                        ) : null}
                                      </span>
                                    </span>
                                    <span className="pg-model-option-meta">
                                      {display.tier === "free" ? (
                                        <span className="pg-model-free">Free</span>
                                      ) : display.tier === "free_credit" ? (
                                        <span className="pg-model-tier pg-model-tier-credit">Starter credit</span>
                                      ) : display.tier === "paid" ? (
                                        <span className="pg-model-tier pg-model-tier-paid">Starter+</span>
                                      ) : null}
                                      {display.priceLabel ? (
                                        <span className="pg-model-context" title="Price per 1M tokens">
                                          {display.priceLabel}
                                        </span>
                                      ) : null}
                                      {display.context ? (
                                        <span className="pg-model-context">{display.context}</span>
                                      ) : null}
                                    </span>
                                  </button>
                                );
                              })}
                              {state?.loadMoreError ? (
                                <div className="pg-model-account-error" role="alert">
                                  <span>{state.loadMoreError}</span>
                                  <button
                                    type="button"
                                    className="pg-model-inline-btn"
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => void loadModels(account.connection.id, "more")}
                                  >
                                    Retry
                                  </button>
                                </div>
                              ) : null}
                              {state?.nextCursor ? (
                                <button
                                  type="button"
                                  className="pg-model-more"
                                  aria-label={`Load more ${accountName} models`}
                                  disabled={state.loadingMore}
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => void loadModels(account.connection.id, "more")}
                                >
                                  {state.loadingMore ? "Loading…" : "Load more"}
                                </button>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ))}

                    {showEmpty || (modelOptions.length === 0 && !anyConnectionLoading && groups.length === 0) ? (
                      <div className="pg-model-state muted">
                        {emptyMessage}
                        {query.trim() && selectableConnections.some((connection) => modelStates[connection.id]?.nextCursor) ? (
                          <div className="pg-model-empty-more">
                            {selectableConnections
                              .filter((connection) => modelStates[connection.id]?.nextCursor)
                              .map((connection) => (
                                <button
                                  key={connection.id}
                                  type="button"
                                  className="pg-model-inline-btn"
                                  onMouseDown={(event) => event.preventDefault()}
                                  onClick={() => void loadModels(connection.id, "more")}
                                >
                                  Load more from {connectionName(connection)}
                                </button>
                              ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                )}
              </div>

              <div className="pg-model-footer">
                <span className="pg-model-footer-count">
                  {loadedCount > 0
                    ? `${modelOptions.length < loadedCount ? `${modelOptions.length} of ` : ""}${loadedCount} model${loadedCount === 1 ? "" : "s"}`
                    : ""}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="pg-model-refresh"
                  aria-label="Refresh models"
                  disabled={catalogueState !== "ready" || connectionsLoading || selectableConnections.length === 0 || refreshing}
                  onClick={refreshAll}
                >
                  <RefreshCw size={12} /> Refresh
                </Button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
