import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Popover } from "@kasitek-labs/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useAgentsUi } from "../context";
import {
  capabilityLabel,
  endpointHost,
  fetchProviderCapabilities,
  fetchProviderConnections,
  findCataloguePreset,
  findConnection,
  formatContextLength,
  isUnsupportedModelListing,
  listProviderConnectionModels,
  providerErrorCode,
  providerErrorMessage,
  useTransportEpoch,
  type ProviderCatalogue,
  type ProviderConnection,
  type ProviderConnectionModel,
  type ProviderDefaultBinding,
} from "../providerConnections";
import {
  connectionName,
  connectionOptionSubtitle,
  connectablePresetsForBrand,
  filterProviderPicker,
  isBrandConnectable,
  MANAGED_INFERENCE_MODEL,
  MANAGED_INFERENCE_PRESET,
  matchesSearchTerms,
  modelSecondaryName,
  preferredModelForConnection,
  primaryConnectPreset,
  providerBrandIdForConnection,
  searchTerms,
  type ConnectionFormPayload,
} from "../providerPicker";
import { inferenceFailureLabel, usePlatformInference } from "../platformInference";
import { ProviderIcon } from "../ProviderIcon";
import { ConnectionFormDialog, submitProviderConnection } from "./ProviderConnectionDialog";
import { ProviderPickerDialog, type ProviderPickerSelection } from "./ProviderPickerDialog";

const MODEL_PAGE_LIMIT = 200;

export interface ModelBindingValue {
  connectionId?: string | null;
  model: string;
}

const FIXTURE_MODELS = [
  "openai/gpt-4.1-mini",
  "openai/gpt-4.1",
  "anthropic/claude-sonnet",
  "deterministic",
];

interface ModelListState {
  connectionId: string;
  models: ProviderConnectionModel[];
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  errorCode: string | undefined;
  unsupported: boolean;
  manualEntryAvailable: boolean;
  nextCursor: string | null;
  total: number | null;
  truncated: boolean;
  loadMoreError: string | null;
}

const EMPTY_MODEL_LIST: ModelListState = {
  connectionId: "",
  models: [],
  loading: false,
  loadingMore: false,
  error: null,
  errorCode: undefined,
  unsupported: false,
  manualEntryAvailable: true,
  nextCursor: null,
  total: null,
  truncated: false,
  loadMoreError: null,
};

function matchesModelSearch(model: ProviderConnectionModel, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const haystack = `${model.id} ${model.name ?? ""}`.toLowerCase();
  return terms.every((term) => haystack.includes(term));
}

function dedupeModels(models: ProviderConnectionModel[]): ProviderConnectionModel[] {
  const seen = new Set<string>();
  const result: ProviderConnectionModel[] = [];
  for (const model of models) {
    if (!model.id || seen.has(model.id)) continue;
    seen.add(model.id);
    result.push(model);
  }
  return result;
}

export function ModelBindingPicker({
  value,
  onChange,
  disabled = false,
  runtimeMode,
  allowUnbound = false,
}: {
  value: ModelBindingValue;
  onChange: (next: ModelBindingValue) => void;
  disabled?: boolean;
  runtimeMode: "fixture" | "live";
  /** Allow keeping a legacy unbound/deterministic model for existing agents. */
  allowUnbound?: boolean;
  mode?: "full" | "compact";
}) {
  const { pushToast } = useAgentsUi();
  const idPrefix = useId().replace(/:/g, "");
  const epoch = useTransportEpoch();
  const platform = usePlatformInference();
  const platformTick = platform?.serverTick ?? 0;
  const [reloadKey, setReloadKey] = useState(0);
  const [catalogueState, setCatalogueState] = useState<"loading" | "ready" | "unsupported" | "error">("loading");
  const [catalogue, setCatalogue] = useState<ProviderCatalogue | null>(null);
  const [serverCanManage, setServerCanManage] = useState(false);
  const [connections, setConnections] = useState<ProviderConnection[]>([]);
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsError, setConnectionsError] = useState<string | null>(null);
  const [defaultBinding, setDefaultBinding] = useState<ProviderDefaultBinding | null>(null);
  const [localEndpointsApproved, setLocalEndpointsApproved] = useState(false);

  const [modelList, setModelList] = useState<ModelListState>(EMPTY_MODEL_LIST);
  const [refreshKey, setRefreshKey] = useState<{ connectionId: string; tick: number } | null>(null);
  const [modelSearch, setModelSearch] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const [selectorOpen, setSelectorOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [providerSelectorOpen, setProviderSelectorOpen] = useState(false);
  const [providerSearch, setProviderSearch] = useState("");
  const [providerActiveIndex, setProviderActiveIndex] = useState(-1);
  const [providerPickerOpen, setProviderPickerOpen] = useState(false);
  const [connectDialog, setConnectDialog] = useState<{ brandId: string; presetId: string } | null>(null);

  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const connectionsRef = useRef(connections);
  connectionsRef.current = connections;
  const defaultBindingRef = useRef(defaultBinding);
  defaultBindingRef.current = defaultBinding;
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const providerContainerRef = useRef<HTMLDivElement>(null);
  const providerTriggerRef = useRef<HTMLButtonElement>(null);
  const providerSearchRef = useRef<HTMLInputElement>(null);
  const loadMoreRequestRef = useRef<{ connectionId: string; controller: AbortController } | null>(null);
  const previousConnectionRef = useRef<string>("");

  // Fixture mode keeps the deterministic prototype selector.
  if (runtimeMode === "fixture") {
    const options = Array.from(new Set([value.model, ...FIXTURE_MODELS].filter(Boolean)));
    return (
      <Field label="Model" hint="Fixture preview model. Live mode lists models from connected providers." htmlFor={`${idPrefix}-fixture-model`}>
        <Select
          value={value.model}
          onValueChange={(model) => onChange({ connectionId: value.connectionId ?? null, model })}
          disabled={disabled}
        >
          <SelectTrigger id={`${idPrefix}-fixture-model`} aria-label="Model" className="w-full">
            <SelectValue placeholder="Select model" />
          </SelectTrigger>
          <SelectContent>
            {options.map((model) => (
              <SelectItem key={model} value={model}>{model}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    );
  }

  // Live mode: load versioned provider capabilities and connections.
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setCatalogueState("loading");
    setConnectionsError(null);
    setConnectionsLoading(true);
    void fetchProviderCapabilities(controller.signal)
      .then(async (caps) => {
        if (!active) return;
        if (!caps.supported) {
          setCatalogueState("unsupported");
          setConnectionsLoading(false);
          return;
        }
        setCatalogue(caps.catalogue);
        setServerCanManage(caps.canManage);
        setLocalEndpointsApproved(caps.localEndpointsApproved);
        setCatalogueState("ready");
        const listed = await fetchProviderConnections(controller.signal);
        if (!active) return;
        setConnections(listed.connections);
        setDefaultBinding(listed.default);
        setServerCanManage(caps.canManage || listed.canManage);
        setConnectionsLoading(false);
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return;
        setCatalogueState("error");
        setConnectionsError(providerErrorMessage(error));
        setConnectionsLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [epoch, reloadKey, platformTick]);

  const connectionId = typeof value.connectionId === "string" ? value.connectionId.trim() : "";
  const connectionIdRef = useRef(connectionId);
  connectionIdRef.current = connectionId;
  const selectedConnection = findConnection(connections, connectionId);
  const selectedPreset = findCataloguePreset(catalogue, selectedConnection?.presetId);
  const managedSelected = selectedConnection?.presetId === MANAGED_INFERENCE_PRESET;
  const selectedMissing = Boolean(connectionId) && !connectionsLoading && catalogueState === "ready" && !selectedConnection;
  const refreshTick = refreshKey?.connectionId === connectionId ? refreshKey.tick : 0;

  // Reset transient model selector UI whenever the selected provider changes.
  useEffect(() => {
    if (previousConnectionRef.current === connectionId) return;
    previousConnectionRef.current = connectionId;
    setSelectorOpen(false);
    setModelSearch("");
    setActiveIndex(-1);
    setManualMode(false);
  }, [connectionId]);

  // Abort any in-flight pagination request when switching providers or unmounting.
  useEffect(() => {
    return () => {
      loadMoreRequestRef.current?.controller.abort();
      loadMoreRequestRef.current = null;
    };
  }, [connectionId]);

  // Preselect the workspace default provider for new drafts or unbound deterministic editors.
  useEffect(() => {
    if (catalogueState !== "ready" || disabled || connectionsLoading) return;
    if (connectionId) return;
    if (allowUnbound && (value.model === "deterministic" || value.model === "scripted")) return;
    if (!defaultBinding) return;
    const defaultConnection = connections.find(
      (connection) => connection.id === defaultBinding.connectionId && connection.status === "active",
    );
    if (!defaultConnection) return;
    onChangeRef.current({
      connectionId: defaultConnection.id,
      model: preferredModelForConnection(defaultConnection, defaultBinding),
    });
  }, [allowUnbound, catalogueState, connectionId, connections, connectionsLoading, defaultBinding, disabled, value.model]);

  // Fill an explicitly provided provider with its own default model when no model is set yet.
  const selectedPreferredModel = selectedConnection
    ? preferredModelForConnection(selectedConnection, defaultBinding)
    : "";
  useEffect(() => {
    if (
      catalogueState !== "ready" ||
      disabled ||
      connectionsLoading ||
      !connectionId ||
      value.model ||
      !selectedPreferredModel
    ) {
      return;
    }
    onChangeRef.current({ connectionId, model: selectedPreferredModel });
  }, [
    catalogueState,
    connectionId,
    connectionsLoading,
    disabled,
    selectedPreferredModel,
    value.model,
  ]);

  // Load discoverable models for the selected provider only.
  useEffect(() => {
    if (catalogueState !== "ready" || !connectionId) return;
    const requestedConnection = connectionId;
    const controller = new AbortController();
    setModelList({
      ...EMPTY_MODEL_LIST,
      connectionId: requestedConnection,
      loading: true,
    });
    void listProviderConnectionModels(requestedConnection, {
      limit: MODEL_PAGE_LIMIT,
      ...(refreshTick > 0 ? { refresh: true } : {}),
      signal: controller.signal,
    })
      .then((page) => {
        if (controller.signal.aborted || connectionIdRef.current !== requestedConnection) return;
        const listedModels = dedupeModels(page.models);
        setModelList({
          connectionId: requestedConnection,
          models: listedModels,
          loading: false,
          loadingMore: false,
          error: null,
          errorCode: undefined,
          unsupported: false,
          manualEntryAvailable: page.manualModelEntry !== false,
          nextCursor: page.pagination.nextCursor,
          total: page.pagination.total,
          truncated: page.truncated,
          loadMoreError: null,
        });
        if (
          !valueRef.current.model &&
          (valueRef.current.connectionId ?? "").trim() === requestedConnection
        ) {
          const connection = connectionsRef.current.find((item) => item.id === requestedConnection);
          const preferred = connection
            ? preferredModelForConnection(connection, defaultBindingRef.current)
            : "";
          const nextModel = preferred || listedModels[0]?.id;
          if (nextModel) {
            onChangeRef.current({ connectionId: requestedConnection, model: nextModel });
          }
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || connectionIdRef.current !== requestedConnection) return;
        if (isUnsupportedModelListing(error)) {
          setModelList({
            ...EMPTY_MODEL_LIST,
            connectionId: requestedConnection,
            manualEntryAvailable: true,
            unsupported: true,
          });
          setManualMode(true);
          setSelectorOpen(false);
          return;
        }
        setModelList({
          ...EMPTY_MODEL_LIST,
          connectionId: requestedConnection,
          error: providerErrorMessage(error),
          errorCode: providerErrorCode(error),
        });
      });
    return () => {
      controller.abort();
    };
  }, [catalogueState, connectionId, epoch, refreshTick]);

  const modelListMatches = modelList.connectionId === connectionId;
  const models = modelListMatches ? modelList.models : [];
  const modelsError = modelListMatches ? modelList.error : null;
  const modelsErrorCode = modelListMatches ? modelList.errorCode : undefined;
  const modelsUnsupported = modelListMatches ? modelList.unsupported : false;
  const manualEntryAvailable = modelListMatches ? modelList.manualEntryAvailable : true;
  const nextCursor = modelListMatches ? modelList.nextCursor : null;
  const totalModels = modelListMatches ? modelList.total : null;
  const truncatedModels = modelListMatches ? modelList.truncated : false;
  const loadingMore = modelListMatches ? modelList.loadingMore : false;
  const loadMoreError = modelListMatches ? modelList.loadMoreError : null;
  const modelsLoading =
    Boolean(connectionId) && catalogueState === "ready" && (!modelListMatches || modelList.loading);

  const filteredModels = useMemo(
    () => models.filter((model) => matchesModelSearch(model, modelSearch)),
    [modelSearch, models],
  );

  const pickerSections = useMemo(
    () => filterProviderPicker({ catalogue, connections, query: providerSearch }),
    [catalogue, connections, providerSearch],
  );
  const providerSearchMatches = useMemo(() => searchTerms(providerSearch), [providerSearch]);
  const showUnboundOption = allowUnbound && matchesSearchTerms("legacy unbound deterministic", providerSearchMatches);
  const providerSelectableOptions = useMemo(() => {
    const options: Array<{ kind: "unbound" } | { kind: "account"; connection: ProviderConnection }> = [];
    if (showUnboundOption) options.push({ kind: "unbound" });
    for (const group of pickerSections.groups) {
      for (const connection of group.accounts) options.push({ kind: "account", connection });
    }
    return options;
  }, [pickerSections.groups, showUnboundOption]);
  const providerOptionIndexByConnection = useMemo(() => {
    const map = new Map<string, number>();
    providerSelectableOptions.forEach((option, index) => {
      if (option.kind === "account") map.set(option.connection.id, index);
    });
    return map;
  }, [providerSelectableOptions]);
  const providerActiveOption =
    providerActiveIndex >= 0 && providerActiveIndex < providerSelectableOptions.length
      ? providerSelectableOptions[providerActiveIndex]
      : undefined;

  const resetModelSelectorUi = () => {
    loadMoreRequestRef.current?.controller.abort();
    loadMoreRequestRef.current = null;
    setSelectorOpen(false);
    setModelSearch("");
    setActiveIndex(-1);
    setManualMode(false);
    setRefreshKey(null);
  };

  const closeProviderSelector = (restoreFocus = false) => {
    setProviderSelectorOpen(false);
    setProviderSearch("");
    setProviderActiveIndex(-1);
    if (restoreFocus) providerTriggerRef.current?.focus();
  };

  const openProviderSelector = () => {
    if (disabled) return;
    setProviderSelectorOpen(true);
    setProviderSearch("");
    const selectedIndex = providerSelectableOptions.findIndex(
      (option) => option.kind === "account" && option.connection.id === connectionId,
    );
    setProviderActiveIndex(
      selectedIndex >= 0 ? selectedIndex : providerSelectableOptions.length > 0 ? 0 : -1,
    );
  };

  const moveProviderActive = (delta: number) => {
    if (providerSelectableOptions.length === 0) return;
    setProviderActiveIndex((current) => {
      if (current < 0) return delta > 0 ? 0 : providerSelectableOptions.length - 1;
      return (current + delta + providerSelectableOptions.length) % providerSelectableOptions.length;
    });
  };

  const handleProviderChange = (
    nextId: string,
    connectionOverride?: ProviderConnection,
    defaultOverride?: ProviderDefaultBinding | null,
  ) => {
    closeProviderSelector();
    resetModelSelectorUi();
    setModelList((current) => (current.connectionId === nextId ? current : EMPTY_MODEL_LIST));
    if (!nextId) {
      onChange({
        connectionId: null,
        model: value.model === "scripted" ? "scripted" : "deterministic",
      });
      return;
    }
    const nextConnection =
      connectionOverride ?? connections.find((connection) => connection.id === nextId);
    onChange({
      connectionId: nextId,
      model: nextConnection
        ? preferredModelForConnection(nextConnection, defaultOverride ?? defaultBinding)
        : "",
    });
  };

  const selectProviderOption = (
    option: { kind: "unbound" } | { kind: "account"; connection: ProviderConnection } | undefined,
  ) => {
    if (!option || disabled) return;
    if (option.kind === "unbound") handleProviderChange("");
    else handleProviderChange(option.connection.id);
  };

  const openConnectForBrand = (brandId: string) => {
    if (!serverCanManage || disabled || !catalogue) return;
    const brand = catalogue.brands.find((entry) => entry.id === brandId);
    if (!brand || !isBrandConnectable(brand, catalogue)) return;
    const presets = connectablePresetsForBrand(catalogue, brand);
    const primary = primaryConnectPreset(brand, presets);
    if (!primary) return;
    closeProviderSelector();
    setConnectDialog({ brandId: brand.id, presetId: primary.id });
  };

  const openConnectPicker = () => {
    if (!serverCanManage || disabled || !catalogue) return;
    closeProviderSelector();
    setProviderPickerOpen(true);
  };

  const handleConnectPickerSelect = ({ brand, presetId }: ProviderPickerSelection) => {
    setProviderPickerOpen(false);
    setConnectDialog({ brandId: brand.id, presetId });
  };

  const handleConnectSubmit = async (payload: ConnectionFormPayload): Promise<void> => {
    const result = await submitProviderConnection(payload, { defaultBinding });
    let nextConnections = connections;
    let nextDefault = result.default ?? defaultBinding;
    try {
      const listed = await fetchProviderConnections();
      nextConnections = listed.connections;
      nextDefault = listed.default;
      setServerCanManage((current) => current || listed.canManage);
    } catch {
      const createdConnection = result.connection;
      if (createdConnection) {
        nextConnections = [
          ...connections.filter((entry) => entry.id !== createdConnection.id),
          createdConnection,
        ];
      }
    }
    setConnections(nextConnections);
    setDefaultBinding(nextDefault);
    setConnectionsError(null);
    const createdConnection = result.connection
      ? nextConnections.find((entry) => entry.id === result.connection?.id) ?? result.connection
      : nextConnections.find(
          (entry) => entry.name === payload.name && entry.presetId === payload.presetId,
        ) ?? nextConnections[nextConnections.length - 1];
    setConnectDialog(null);
    if (createdConnection) {
      handleProviderChange(createdConnection.id, createdConnection, nextDefault);
    }
    pushToast(`${payload.name} connected. Agents can now select its models.`);
  };

  const refreshModels = () => {
    if (!connectionId) return;
    loadMoreRequestRef.current?.controller.abort();
    loadMoreRequestRef.current = null;
    setManualMode(false);
    setModelList({
      ...EMPTY_MODEL_LIST,
      connectionId,
      loading: true,
    });
    setRefreshKey({ connectionId, tick: refreshTick + 1 });
  };

  const loadMoreModels = () => {
    if (!connectionId) return;
    if (!modelListMatches || !modelList.nextCursor || modelList.loading || modelList.loadingMore) return;
    const requestedConnection = connectionId;
    const cursor = modelList.nextCursor;
    const controller = new AbortController();
    loadMoreRequestRef.current?.controller.abort();
    loadMoreRequestRef.current = { connectionId: requestedConnection, controller };
    setModelList((current) =>
      current.connectionId === requestedConnection
        ? { ...current, loadingMore: true, loadMoreError: null }
        : current,
    );
    void listProviderConnectionModels(requestedConnection, {
      cursor,
      limit: MODEL_PAGE_LIMIT,
      signal: controller.signal,
    })
      .then((page) => {
        if (controller.signal.aborted || connectionIdRef.current !== requestedConnection) return;
        if (loadMoreRequestRef.current?.controller !== controller) return;
        setModelList((current) => {
          if (current.connectionId !== requestedConnection) return current;
          const existingIds = new Set(current.models.map((model) => model.id));
          const appended = page.models.filter((model) => model.id && !existingIds.has(model.id));
          return {
            ...current,
            models: [...current.models, ...appended],
            loadingMore: false,
            nextCursor: page.pagination.nextCursor,
            total: page.pagination.total,
            truncated: page.truncated,
            loadMoreError: null,
          };
        });
      })
      .catch((error) => {
        if (controller.signal.aborted || connectionIdRef.current !== requestedConnection) return;
        if (loadMoreRequestRef.current?.controller !== controller) return;
        setModelList((current) =>
          current.connectionId === requestedConnection
            ? { ...current, loadingMore: false, loadMoreError: providerErrorMessage(error) }
            : current,
        );
      })
      .finally(() => {
        if (loadMoreRequestRef.current?.controller === controller) {
          loadMoreRequestRef.current = null;
        }
      });
  };

  const closeSelector = (restoreFocus = false) => {
    setSelectorOpen(false);
    setModelSearch("");
    setActiveIndex(-1);
    if (restoreFocus) triggerRef.current?.focus();
  };

  const disabledNotice = selectedConnection?.status === "disabled";
  const currentModel = value.model;
  const selectedModel = models.find((model) => model.id === currentModel);
  const selectedModelSecondary = selectedModel
    ? modelSecondaryName(selectedModel.id, selectedModel.name)
    : null;
  const unboundSelected = allowUnbound && !connectionId;
  const manualView =
    Boolean(connectionId) &&
    !managedSelected &&
    (manualMode ||
      modelsUnsupported ||
      (modelsError !== null && manualEntryAvailable) ||
      (!modelsLoading && modelsError === null && !modelsUnsupported && models.length === 0 &&
        nextCursor === null && manualEntryAvailable));

  useEffect(() => {
    if (!selectorOpen) return;
    setActiveIndex((current) => {
      if (filteredModels.length === 0) return -1;
      if (current < 0 || current >= filteredModels.length) return 0;
      return current;
    });
  }, [filteredModels.length, selectorOpen]);

  useEffect(() => {
    if (!selectorOpen || activeIndex < 0) return;
    document
      .getElementById(`${idPrefix}-model-option-${activeIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, idPrefix, selectorOpen]);

  useEffect(() => {
    if (!providerSelectorOpen) return;
    setProviderActiveIndex((current) => {
      if (providerSelectableOptions.length === 0) return -1;
      if (current < 0 || current >= providerSelectableOptions.length) return 0;
      return current;
    });
  }, [providerSelectableOptions.length, providerSelectorOpen]);

  useEffect(() => {
    if (!providerSelectorOpen || providerActiveIndex < 0) return;
    document
      .getElementById(`${idPrefix}-provider-option-${providerActiveIndex}`)
      ?.scrollIntoView({ block: "nearest" });
  }, [idPrefix, providerActiveIndex, providerSelectorOpen]);

  useEffect(() => {
    if (disabled && providerSelectorOpen) closeProviderSelector();
  }, [disabled, providerSelectorOpen]);

  useEffect(() => {
    if (disabled && providerPickerOpen) setProviderPickerOpen(false);
  }, [disabled, providerPickerOpen]);

  // Keep paging through search results when the current query has no match on loaded pages.
  useEffect(() => {
    if (!selectorOpen || manualView) return;
    if (!modelSearch.trim() || modelsLoading || loadingMore || loadMoreError) return;
    if (filteredModels.length > 0 || !nextCursor) return;
    loadMoreModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredModels.length, modelSearch, selectorOpen, manualView, modelsLoading, loadingMore, loadMoreError, nextCursor]);

  const openSelector = () => {
    if (disabled) return;
    const list = models;
    const selectedIndex = list.findIndex((model) => model.id === currentModel);
    setSelectorOpen(true);
    setModelSearch("");
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : list.length > 0 ? 0 : -1);
  };

  const moveActive = (delta: number) => {
    if (filteredModels.length === 0) return;
    setActiveIndex((current) => {
      if (current < 0) return delta > 0 ? 0 : filteredModels.length - 1;
      return (current + delta + filteredModels.length) % filteredModels.length;
    });
  };

  const selectModel = (modelId: string) => {
    if (!connectionId || disabled) return;
    onChange({ connectionId, model: modelId });
    closeSelector(true);
  };

  const capabilitySummary = selectedPreset ? (
    <div className="provider-capability-row">
      <StatusPill status="tools" tone="neutral" label={`Tools: ${capabilityLabel(selectedPreset.supportsTools)}`} />
      <StatusPill status="structured" tone="neutral" label={`Structured: ${capabilityLabel(selectedPreset.supportsStructuredOutput)}`} />
      {selectedPreset.capabilities.contextWindow ? (
        <StatusPill status="context" tone="neutral" label={formatContextLength(selectedPreset.capabilities.contextWindow)} />
      ) : null}
      {selectedPreset.apiKeyOptional ? <StatusPill status="key-optional" tone="info" label="Key optional" /> : null}
      {selectedPreset.isCustom ? <StatusPill status="custom" tone="info" label="Custom" /> : null}
    </div>
  ) : null;

  if (catalogueState === "loading" || (catalogueState === "ready" && connectionsLoading && connections.length === 0)) {
    return (
      <Field label="Provider">
        <Loading label="Loading providers…" />
      </Field>
    );
  }

  if (catalogueState === "error") {
    return (
      <Field label="Provider">
        <Notice tone="warning" role="alert">
          <div className="stack" style={{ gap: 8 }}>
            <div>Couldn’t load providers: {connectionsError}</div>
            <div className="row wrap">
              <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                <Icon name="RefreshCw" size={13} /> Retry
              </Button>
            </div>
          </div>
        </Notice>
      </Field>
    );
  }

  if (catalogueState === "unsupported") {
    return (
      <>
        <Notice tone="info">
          This server does not expose provider connections. The legacy model field is used.
        </Notice>
        <Field label="Model" hint="Legacy model field." htmlFor={`${idPrefix}-legacy-model`}>
          <Input
            id={`${idPrefix}-legacy-model`}
            className="mono"
            aria-label="Model"
            list={`${idPrefix}-legacy-models`}
            value={value.model}
            onChange={(event) => onChange({ connectionId: null, model: event.target.value })}
            disabled={disabled}
            placeholder="e.g. openai/gpt-4.1-mini"
          />
          <datalist id={`${idPrefix}-legacy-models`}>
            {FIXTURE_MODELS.map((model) => (
              <option key={model} value={model} />
            ))}
          </datalist>
        </Field>
      </>
    );
  }

  if (connectionsError) {
    return (
      <Field label="Provider">
        <Notice tone="warning" role="alert">
          <div className="stack" style={{ gap: 8 }}>
            <div>{connectionsError}</div>
            <div className="row wrap">
              <Button type="button" size="sm" variant="outline" onClick={() => setReloadKey((value) => value + 1)}>
                <Icon name="RefreshCw" size={13} /> Retry
              </Button>
            </div>
          </div>
        </Notice>
      </Field>
    );
  }

  const modelListId = `${idPrefix}-model-list`;
  const modelLabelId = `${idPrefix}-model-label`;
  const activeOptionId =
    selectorOpen && activeIndex >= 0 && filteredModels[activeIndex]
      ? `${idPrefix}-model-option-${activeIndex}`
      : undefined;
  const providerListId = `${idPrefix}-provider-list`;
  const providerActiveOptionId =
    providerSelectorOpen && providerActiveOption
      ? `${idPrefix}-provider-option-${providerActiveIndex}`
      : undefined;
  const selectedBrandId = selectedConnection
    ? providerBrandIdForConnection(selectedConnection, catalogue)
    : "";
  const providerHint = selectedConnection
    ? managedSelected
      ? "Nexus Default"
      : endpointHost(selectedConnection.baseUrl)
    : unboundSelected
      ? "Legacy unbound model"
      : connections.length === 0
        ? serverCanManage
          ? "No providers connected."
          : "Ask an admin to connect a provider."
        : undefined;
  const hasProviderResults =
    providerSelectableOptions.length > 0 || pickerSections.unconnected.length > 0;
  const canConnectBrand = (brandId: string) => {
    if (!serverCanManage || disabled || !catalogue) return false;
    const brand = catalogue.brands.find((entry) => entry.id === brandId);
    return Boolean(brand && isBrandConnectable(brand, catalogue));
  };
  const connectBrand =
    connectDialog && catalogue
      ? catalogue.brands.find((entry) => entry.id === connectDialog.brandId)
      : undefined;
  const connectPresets =
    connectBrand && catalogue ? connectablePresetsForBrand(catalogue, connectBrand) : [];

  return (
    <div className="stack model-binding-picker" style={{ gap: 10 }}>
      <div className="field provider-field">
        <span className="field-label">Provider</span>
        <div className="model-select provider-select" ref={providerContainerRef}>
          <Popover
            open={providerSelectorOpen && !disabled}
            onOpenChange={(next) => {
              if (!next) closeProviderSelector();
            }}
            placement="bottom-start"
            offset={4}
            role="dialog"
            label="Select provider"
            className="model-select-popover provider-select-popover"
            style={{ width: "min(360px, calc(100vw - 16px))", maxHeight: "min(400px, calc(100dvh - 2rem))" }}
            initialFocusRef={providerSearchRef}
            anchorStyle={{ display: "flex" }}
            trigger={
              <Button
                ref={providerTriggerRef}
                type="button"
                variant="ghost"
                className="model-select-trigger provider-select-trigger"
                role="combobox"
                aria-label="Provider"
                aria-haspopup="listbox"
                aria-expanded={providerSelectorOpen}
                aria-controls={providerSelectorOpen ? providerListId : undefined}
                aria-activedescendant={providerSelectorOpen ? providerActiveOptionId : undefined}
                disabled={disabled || connectionsLoading}
                onClick={() => {
                  if (providerSelectorOpen) closeProviderSelector();
                  else openProviderSelector();
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                    event.preventDefault();
                    if (providerSelectorOpen) {
                      moveProviderActive(event.key === "ArrowDown" ? 1 : -1);
                    } else {
                      openProviderSelector();
                    }
                  } else if (event.key === "Escape" && providerSelectorOpen) {
                    event.preventDefault();
                    event.stopPropagation();
                    closeProviderSelector(true);
                  }
                }}
              >
                <span
                  className={`model-select-value${selectedConnection || unboundSelected ? "" : " placeholder"}`}
                >
                  {selectedConnection ? (
                    <>
                      <ProviderIcon
                        brandId={selectedBrandId}
                        name={selectedConnection.brandName}
                        size={18}
                      />
                      <span className="provider-select-trigger-name">
                        {connectionName(selectedConnection)}
                      </span>
                      {selectedConnection.isDefault ? (
                        <span className="cell-sub">Default</span>
                      ) : null}
                      {selectedConnection.status === "disabled" ? (
                        <StatusPill status="disabled" tone="warning" label="Disabled" />
                      ) : null}
                    </>
                  ) : unboundSelected ? (
                    <>
                      <Icon name="Plug" size={16} aria-hidden="true" />
                      <span>Legacy unbound</span>
                    </>
                  ) : (
                    <span>Select provider…</span>
                  )}
                </span>
                <Icon name="ChevronDown" size={14} aria-hidden="true" />
              </Button>
            }
          >
              <div className="search-field model-select-search">
                <Icon name="Search" size={14} aria-hidden="true" />
                <Input
                  ref={providerSearchRef}
                  type="search"
                  name="provider-account-search"
                  role="searchbox"
                  aria-label="Search providers"
                  aria-controls={providerListId}
                  aria-activedescendant={providerActiveOptionId}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={providerSearch}
                  onChange={(event) => {
                    setProviderSearch(event.target.value);
                    setProviderActiveIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      moveProviderActive(event.key === "ArrowDown" ? 1 : -1);
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      selectProviderOption(providerActiveOption);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      event.stopPropagation();
                      closeProviderSelector(true);
                    }
                  }}
                  placeholder="Search providers"
                  disabled={disabled}
                />
              </div>
              <div className="provider-select-scroll">
                <div
                  id={providerListId}
                  role="listbox"
                  aria-label="Connected providers"
                  className="provider-account-list"
                >
                  {showUnboundOption ? (
                    <Button
                      type="button"
                      variant="ghost"
                      id={`${idPrefix}-provider-option-0`}
                      role="option"
                      aria-selected={!connectionId}
                      aria-disabled={disabled}
                      className={`provider-account-option${!connectionId ? " selected" : ""}${providerActiveIndex === 0 ? " active" : ""}`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => setProviderActiveIndex(0)}
                      onClick={() => {
                        if (!disabled) handleProviderChange("");
                      }}
                    >
                      <span className="provider-account-main">
                        <Icon name="Plug" size={16} aria-hidden="true" />
                        <span className="provider-account-copy">
                          <span className="provider-account-name">Legacy unbound</span>
                          <span className="cell-sub provider-account-sub">
                            deterministic · scripted
                          </span>
                        </span>
                      </span>
                      <span className="provider-account-meta">
                        {!connectionId ? <Icon name="Check" size={14} aria-hidden="true" /> : null}
                      </span>
                    </Button>
                  ) : null}
                  {pickerSections.groups.map((group) => (
                    <div
                      key={group.brandId}
                      role="group"
                      aria-label={`${group.brandName} accounts`}
                      className="provider-account-group"
                    >
                      <div className="provider-account-group-head">
                        <ProviderIcon brandId={group.brandId} name={group.brandName} size={15} />
                        <span className="provider-account-group-name">{group.brandName}</span>
                        {canConnectBrand(group.brandId) ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="provider-inline-link"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => openConnectForBrand(group.brandId)}
                            aria-label={`Connect another ${group.brandName} account`}
                          >
                            <Icon name="Plus" size={12} aria-hidden="true" /> Connect
                          </Button>
                        ) : null}
                      </div>
                      {group.accounts.map((connection) => {
                        const optionIndex = providerOptionIndexByConnection.get(connection.id) ?? -1;
                        const isSelected = connectionId === connection.id;
                        const subtitle = connectionOptionSubtitle(connection);
                        return (
                          <Button
                            key={connection.id}
                            type="button"
                            variant="ghost"
                            id={`${idPrefix}-provider-option-${optionIndex}`}
                            role="option"
                            aria-selected={isSelected}
                            aria-disabled={disabled}
                            className={`provider-account-option${isSelected ? " selected" : ""}${optionIndex === providerActiveIndex ? " active" : ""}`}
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setProviderActiveIndex(optionIndex)}
                            onClick={() => {
                              if (!disabled) handleProviderChange(connection.id);
                            }}
                          >
                            <span className="provider-account-main">
                              <ProviderIcon
                                brandId={providerBrandIdForConnection(connection, catalogue)}
                                name={connection.brandName}
                                size={18}
                              />
                              <span className="provider-account-copy">
                                <span className="provider-account-name">
                                  {connectionName(connection)}
                                </span>
                                {subtitle ? (
                                  <span className="cell-sub provider-account-sub">{subtitle}</span>
                                ) : null}
                              </span>
                            </span>
                            <span className="provider-account-meta">
                              {connection.isDefault ? <StatusPill status="default" tone="accent" label="Default" /> : null}
                              {connection.status === "disabled" ? (
                                <StatusPill status="disabled" tone="warning" label="Disabled" />
                              ) : null}
                              {isSelected ? <Icon name="Check" size={14} aria-hidden="true" /> : null}
                            </span>
                          </Button>
                        );
                      })}
                    </div>
                  ))}
                </div>

                {pickerSections.unconnected.length > 0 ? (
                  <div className="provider-select-section provider-connect-section">
                    <div className="provider-select-section-label">Available providers</div>
                    <div className="provider-connect-list">
                      {pickerSections.unconnected.map((brand) => (
                        <div key={brand.id} className="provider-connect-row">
                          <ProviderIcon brandId={brand.id} name={brand.name} size={18} />
                          <div className="provider-connect-copy">
                            <span className="provider-connect-name">{brand.name}</span>
                            {brand.description ? (
                              <span className="cell-sub provider-connect-desc">
                                {brand.description}
                              </span>
                            ) : null}
                          </div>
                          {serverCanManage ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="provider-connect-btn"
                              aria-label={`Connect ${brand.name}`}
                              onClick={() => openConnectForBrand(brand.id)}
                              disabled={disabled || connectionsLoading}
                            >
                              <Icon name="Plus" size={12} aria-hidden="true" /> Connect
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {!hasProviderResults ? (
                  <div className="model-select-empty muted">No matching providers</div>
                ) : null}
                {!serverCanManage && pickerSections.unconnected.length > 0 ? (
                  <div className="provider-select-note cell-sub">
                    Admin access is required to connect providers.
                  </div>
                ) : null}
              </div>
              {serverCanManage && catalogue ? (
                <div className="provider-select-footer">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={openConnectPicker}
                    disabled={disabled || connectionsLoading}
                  >
                    <Icon name="Plus" size={12} aria-hidden="true" /> Connect provider
                  </Button>
                </div>
              ) : null}
          </Popover>
        </div>
        {providerHint ? (
          <div className="row wrap provider-field-hint" style={{ gap: 8, alignItems: "center" }}>
            <span className="field-hint">{providerHint}</span>
            {serverCanManage && catalogueState === "ready" && connections.length === 0 && !disabled ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={openConnectPicker}
                disabled={connectionsLoading}
              >
                <Icon name="Plus" size={12} aria-hidden="true" /> Connect provider
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {selectedConnection && capabilitySummary ? (
        <Disclosure summary="Provider details" summaryClassName="muted">
          {capabilitySummary}
        </Disclosure>
      ) : null}
      {selectedMissing ? (
        <Notice tone="warning" role="alert">
          <div>
            This agent references a provider that is no longer available. Choose another provider
            {serverCanManage && catalogue ? " or connect one." : "."}
            {serverCanManage && catalogue ? (
              <>
                {" "}
                <Button type="button" size="sm" variant="ghost" onClick={openConnectPicker} disabled={disabled}>
                  Connect provider
                </Button>
              </>
            ) : null}
          </div>
        </Notice>
      ) : null}
      {disabledNotice ? (
        <Notice tone="warning" role="alert">
          <div>
            Provider “{connectionName(selectedConnection!)}” is disabled. Re-enable it in Providers or choose another
            provider.
            {serverCanManage && catalogue ? (
              <>
                {" "}
                <Button type="button" size="sm" variant="ghost" onClick={openConnectPicker} disabled={disabled}>
                  Connect another provider
                </Button>
              </>
            ) : null}
          </div>
        </Notice>
      ) : null}
      {selectedConnection?.reviewReason ? (
        <Notice tone="warning">
          This legacy provider is flagged for review ({selectedConnection.reviewReason}). Confirm its endpoint and
          credential in Providers.
        </Notice>
      ) : null}

      {!connectionId ? (
        allowUnbound ? (
          <TextField
            id={`${idPrefix}-legacy-model`}
            label="Legacy model"
            aria-label="Model"
            hint="Unbound legacy model."
            value={value.model}
            onChange={(event) => onChange({ connectionId: null, model: event.target.value })}
            disabled={disabled}
            placeholder="deterministic"
          />
        ) : null
      ) : manualView ? (
        <div className="stack" style={{ gap: 8 }}>
          {modelsError && !modelsUnsupported ? (
            <Notice tone="warning" role="alert">
              <div className="stack" style={{ gap: 8 }}>
                <div>
                  Model list unavailable{modelsErrorCode ? ` (${modelsErrorCode})` : ""}: {modelsError}
                </div>
                <div className="row wrap">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={refreshModels}
                    disabled={disabled || modelsLoading}
                  >
                    <Icon name="RefreshCw" size={13} /> Retry discovery
                  </Button>
                </div>
              </div>
            </Notice>
          ) : null}
          <TextField
            id={`${idPrefix}-manual-model`}
            label="Model ID"
            aria-label="Model"
            hint={
              modelsUnsupported
                ? "Discovery unavailable. Enter the exact model ID."
                : "Exact model ID."
            }
            className="mono"
            value={currentModel}
            onChange={(event) => onChange({ connectionId, model: event.target.value })}
            disabled={disabled}
            placeholder={models[0]?.id ?? "model-id"}
          />
          {!modelsUnsupported && models.length > 0 ? (
            <div className="row wrap">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setManualMode(false)}
                disabled={disabled}
              >
                Choose from list
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="field">
          <span className="field-label" id={modelLabelId}>Model</span>
          <div className="model-select" ref={containerRef}>
            <Popover
              open={selectorOpen && !disabled}
              onOpenChange={(next) => {
                if (!next) closeSelector();
              }}
              placement="bottom-start"
              offset={4}
              role="dialog"
              label="Select model"
              className="model-select-popover"
              style={{ width: "min(360px, calc(100vw - 16px))", maxHeight: "min(360px, calc(100dvh - 2rem))" }}
              initialFocusRef={searchRef}
              anchorStyle={{ display: "flex" }}
              trigger={
                <Button
                  ref={triggerRef}
                  type="button"
                  variant="ghost"
                  className="model-select-trigger"
                  role="combobox"
                  aria-label="Model"
                  aria-haspopup="listbox"
                  aria-expanded={selectorOpen}
                  aria-controls={selectorOpen ? modelListId : undefined}
                  aria-activedescendant={selectorOpen ? activeOptionId : undefined}
                  disabled={disabled}
                  onClick={() => {
                    if (selectorOpen) closeSelector();
                    else openSelector();
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      if (selectorOpen) {
                        moveActive(event.key === "ArrowDown" ? 1 : -1);
                      } else {
                        openSelector();
                      }
                    } else if (event.key === "Escape" && selectorOpen) {
                      event.preventDefault();
                      closeSelector();
                    }
                  }}
                >
                  <span className={`model-select-value${currentModel ? "" : " placeholder"}`}>
                    {currentModel ? (
                      <>
                        <span className="mono">{currentModel}</span>
                        {selectedModelSecondary ? (
                          <span className="cell-sub">{selectedModelSecondary}</span>
                        ) : null}
                      </>
                    ) : modelsLoading ? (
                      "Loading models…"
                    ) : (
                      "Select model"
                    )}
                  </span>
                  <Icon name="ChevronDown" size={14} aria-hidden="true" />
                </Button>
              }
            >
                <div className="search-field model-select-search">
                  <Icon name="Search" size={14} aria-hidden="true" />
                  <Input
                    ref={searchRef}
                    type="search"
                    name="provider-model-search"
                    role="searchbox"
                    aria-label="Search models"
                    aria-controls={modelListId}
                    aria-activedescendant={activeOptionId}
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    data-1p-ignore="true"
                    data-lpignore="true"
                    value={modelSearch}
                    onChange={(event) => {
                      setModelSearch(event.target.value);
                      setActiveIndex(0);
                    }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                        event.preventDefault();
                        moveActive(event.key === "ArrowDown" ? 1 : -1);
                      } else if (event.key === "Enter") {
                        event.preventDefault();
                        const activeModel = activeIndex >= 0 ? filteredModels[activeIndex] : undefined;
                        if (activeModel) selectModel(activeModel.id);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        event.stopPropagation();
                        closeSelector(true);
                      }
                    }}
                    placeholder="Search models"
                    disabled={disabled}
                  />
                </div>

                {modelsLoading ? (
                  <Loading
                    label={`Loading models from ${selectedConnection ? connectionName(selectedConnection) : "provider"}…`}
                  />
                ) : modelsError ? (
                  <Notice tone="warning" role="alert">
                    <div className="stack" style={{ gap: 8 }}>
                      <div>
                        Model list unavailable{modelsErrorCode ? ` (${modelsErrorCode})` : ""}: {modelsError}
                      </div>
                      <Button type="button" size="sm" variant="outline" onClick={refreshModels} disabled={disabled}>
                        <Icon name="RefreshCw" size={13} /> Retry
                      </Button>
                    </div>
                  </Notice>
                ) : filteredModels.length === 0 ? (
                  <div className="model-select-empty muted">
                    {models.length === 0
                      ? "No models available."
                      : `No models match “${modelSearch.trim()}”.`}
                  </div>
                ) : (
                  <div
                    id={modelListId}
                    role="listbox"
                    aria-label="Models"
                    className="provider-model-list model-select-list"
                    onScroll={(event) => {
                      const element = event.currentTarget;
                      if (
                        element.scrollTop + element.clientHeight >= element.scrollHeight - 24 &&
                        nextCursor &&
                        !loadingMore &&
                        !modelsLoading
                      ) {
                        loadMoreModels();
                      }
                    }}
                  >
                    {filteredModels.map((model, index) => {
                      const isSelected = currentModel === model.id;
                      const secondaryName = modelSecondaryName(model.id, model.name);
                      return (
                        <Button
                          key={model.id}
                          type="button"
                          variant="ghost"
                          id={`${idPrefix}-model-option-${index}`}
                          role="option"
                          aria-selected={isSelected}
                          className={`provider-model-option${isSelected ? " selected" : ""}${index === activeIndex ? " active" : ""}`}
                          onMouseDown={(event) => event.preventDefault()}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => selectModel(model.id)}
                          aria-disabled={disabled}
                        >
                          <span className="provider-model-main">
                            {isSelected ? <Icon name="Check" size={13} aria-hidden="true" /> : null}
                            <span className="mono">{model.id}</span>
                            {secondaryName ? (
                              <span className="cell-sub">{secondaryName}</span>
                            ) : null}
                          </span>
                          <span className="provider-model-meta">
                            {managedSelected && model.id === MANAGED_INFERENCE_MODEL ? (
                              <StatusPill status="default" tone="accent" label="Default" />
                            ) : null}
                            {model.tier === "free" || (!model.tier && model.free) ? (
                              <StatusPill status="free" tone="success" label="Free" />
                            ) : model.tier === "free_credit" ? (
                              <StatusPill status="free-credit" tone="info" label="Starter credit" />
                            ) : model.tier === "paid" ? (
                              <StatusPill status="paid" tone="accent" label="Starter+" />
                            ) : null}
                            {model.contextLength ? (
                              <span className="cell-sub">{formatContextLength(model.contextLength)}</span>
                            ) : null}
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                )}

                {loadMoreError ? (
                  <div className="model-select-load-error" role="alert">
                    <span className="cell-sub">{loadMoreError}</span>
                    <Button type="button" size="sm" variant="ghost" onClick={loadMoreModels} disabled={disabled || loadingMore}>
                      Retry
                    </Button>
                  </div>
                ) : null}

                <div className="model-select-footer">
                  <span className="cell-sub">
                    {models.length > 0
                      ? `${models.length}${totalModels !== null && totalModels !== models.length ? ` of ${totalModels}` : ""}${truncatedModels ? " · truncated" : ""}`
                      : ""}
                  </span>
                  <div className="model-select-footer-actions">
                    {nextCursor ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={loadMoreModels}
                        disabled={disabled || loadingMore || modelsLoading}
                      >
                        {loadingMore ? "Loading…" : "Load more"}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label="Refresh models"
                      onClick={refreshModels}
                      disabled={disabled || modelsLoading}
                    >
                      <Icon name="RefreshCw" size={12} /> Refresh
                    </Button>
                    {manualEntryAvailable && !managedSelected ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setSelectorOpen(false);
                          setModelSearch("");
                          setActiveIndex(-1);
                          setManualMode(true);
                        }}
                        disabled={disabled}
                      >
                        Enter model ID
                      </Button>
                    ) : null}
                  </div>
                </div>
            </Popover>
          </div>
        </div>
      )}
      {managedSelected ? (
        <div className="stack" style={{ gap: 10 }}>
          {platform?.status ? (
            <>
              <div className="provider-capability-row">
                <StatusPill
                  status={platform.status.available ? "free" : "unavailable"}
                  tone={platform.status.available ? "success" : "warning"}
                  label={platform.status.available ? "Free" : inferenceFailureLabel(platform.status.error?.code)}
                />
                <StatusPill
                  status="requests"
                  tone="neutral"
                  label={`Requests ${platform.status.allowance.requests.used}/${platform.status.allowance.requests.limit}`}
                />
                <StatusPill
                  status="tokens"
                  tone="neutral"
                  label={`Tokens ${platform.status.allowance.tokens.used}/${platform.status.allowance.tokens.limit}`}
                />
                {platform.status.lastRequest?.actualModel ? (
                  <StatusPill
                    status="served"
                    tone="info"
                    label={`Served: ${platform.status.lastRequest.actualModel}`}
                  />
                ) : null}
              </div>
              {platform.status.available && platform.status.lastRequest &&
              (platform.status.lastRequest.status !== "completed" || platform.status.lastRequest.errorCode) ? (
                <Notice tone="warning" role="alert">
                  {inferenceFailureLabel(
                    platform.status.lastRequest.errorCode ?? platform.status.lastRequest.status,
                  )}
                </Notice>
              ) : null}
            </>
          ) : null}
          {platform?.error || platform?.actionError ? (
            <Notice tone="warning" role="alert">
              {platform.actionError ?? platform.error}
            </Notice>
          ) : null}
          {serverCanManage && catalogue ? (
            <div>
              <Button type="button" size="sm" variant="outline" onClick={openConnectPicker} disabled={disabled}>
                <Icon name="Plus" size={12} aria-hidden="true" /> Connect provider
              </Button>
            </div>
          ) : null}
        </div>
      ) : null}
      <ProviderPickerDialog
        open={providerPickerOpen}
        catalogue={catalogue}
        canManage={serverCanManage}
        onClose={() => setProviderPickerOpen(false)}
        onSelectBrand={handleConnectPickerSelect}
        returnFocusRef={providerTriggerRef}
      />
      {connectDialog && connectBrand && connectPresets.length > 0 ? (
        <ConnectionFormDialog
          key={`${connectDialog.brandId}:${connectDialog.presetId}`}
          mode="connect"
          brand={connectBrand}
          presets={connectPresets}
          initialPresetId={connectDialog.presetId}
          connection={null}
          existingNames={connections.map((connection) => connection.name)}
          hasDefaultBinding={Boolean(defaultBinding)}
          localEndpointsApproved={localEndpointsApproved}
          onClose={() => setConnectDialog(null)}
          onSubmit={handleConnectSubmit}
          returnFocusRef={providerTriggerRef}
        />
      ) : null}
    </div>
  );
}

export function ModelBindingSummary({
  connectionId,
  model,
  names,
  fallback = "Unassigned",
}: {
  connectionId?: string | null;
  model?: string | null;
  names: Record<string, string>;
  fallback?: string;
}) {
  if (!model) return <span className="muted">{fallback}</span>;
  const connectionName = connectionId ? names[connectionId] ?? `${connectionId.slice(0, 10)}…` : null;
  return (
    <span className="mono">
      {model}
      {connectionName ? <span className="muted"> · {connectionName}</span> : null}
    </span>
  );
}

export function BrandTile({
  brandId,
  name,
  size = "md",
}: {
  brandId: string;
  name: string;
  size?: "sm" | "md";
}) {
  return (
    <span
      className={`provider-brand-tile${size === "sm" ? " provider-brand-sm" : ""}`}
      role="img"
      aria-label={`${name} logo`}
    >
      <ProviderIcon brandId={brandId} name={name} size={size === "sm" ? 16 : 22} />
    </span>
  );
}
