import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, RefreshCw, Search, Server } from "lucide-react";
import { Badge, Button, Field } from "../primitives";
import {
  brandInitials,
  brandToneClass,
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
import { inferenceFailureLabel, usePlatformInference } from "../platformInference";

const MANAGED_INFERENCE_PRESET = "kasitek-auto";
const MANAGED_INFERENCE_MODEL = "openrouter/free";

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

export function ModelBindingPicker({
  value,
  onChange,
  disabled = false,
  runtimeMode,
  allowUnbound = false,
  onNavigate,
  mode = "full",
}: {
  value: ModelBindingValue;
  onChange: (next: ModelBindingValue) => void;
  disabled?: boolean;
  runtimeMode: "fixture" | "live";
  /** Allow keeping a legacy unbound/deterministic model for existing agents. */
  allowUnbound?: boolean;
  onNavigate?: (path: string) => void;
  mode?: "full" | "compact";
}) {
  const idPrefix = useId();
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

  const [models, setModels] = useState<ProviderConnectionModel[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [modelsErrorCode, setModelsErrorCode] = useState<string | undefined>(undefined);
  const [modelsUnsupported, setModelsUnsupported] = useState(false);
  const [manualEntryAvailable, setManualEntryAvailable] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [totalModels, setTotalModels] = useState<number | null>(null);
  const [truncatedModels, setTruncatedModels] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [modelSearch, setModelSearch] = useState("");
  const [manualMode, setManualMode] = useState(false);
  const autoSelectedFor = useRef<string | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Fixture mode keeps the deterministic prototype selector.
  if (runtimeMode === "fixture") {
    const options = Array.from(new Set([value.model, ...FIXTURE_MODELS].filter(Boolean)));
    return (
      <Field label="Model" hint="Fixture preview model. Live mode lists models from connected providers.">
        <select
          className="select-input"
          aria-label="Model"
          value={value.model}
          onChange={(event) => onChange({ connectionId: value.connectionId ?? null, model: event.target.value })}
          disabled={disabled}
          style={{ width: "100%" }}
        >
          {options.map((model) => (
            <option key={model} value={model}>{model}</option>
          ))}
        </select>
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
        setCatalogueState("ready");
        const listed = await fetchProviderConnections(controller.signal);
        if (!active) return;
        setConnections(listed.connections);
        setDefaultBinding(listed.default);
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
  const selectedConnection = findConnection(connections, connectionId);
  const selectedPreset = findCataloguePreset(catalogue, selectedConnection?.presetId);
  const managedSelected = selectedConnection?.presetId === MANAGED_INFERENCE_PRESET;
  const activeConnections = connections.filter((connection) => connection.status === "active");
  const selectedMissing = Boolean(connectionId) && !connectionsLoading && catalogueState === "ready" && !selectedConnection;

  // Preselect the workspace default for new drafts or unbound deterministic editors.
  useEffect(() => {
    if (catalogueState !== "ready" || disabled || connectionsLoading) return;
    if (connectionId) return;
    if (allowUnbound && (value.model === "deterministic" || value.model === "scripted")) return;
    if (!defaultBinding) return;
    const defaultConnection = connections.find(
      (connection) => connection.id === defaultBinding.connectionId && connection.status === "active",
    );
    if (!defaultConnection) return;
    onChangeRef.current({ connectionId: defaultConnection.id, model: defaultBinding.model });
  }, [allowUnbound, catalogueState, connectionId, connections, connectionsLoading, defaultBinding, disabled, value.model]);

  useEffect(() => {
    if (managedSelected && connectionId && value.model !== MANAGED_INFERENCE_MODEL) {
      onChangeRef.current({ connectionId, model: MANAGED_INFERENCE_MODEL });
    }
  }, [connectionId, managedSelected, value.model]);

  // Load discoverable models for the selected connection.
  useEffect(() => {
    if (catalogueState !== "ready" || !connectionId || managedSelected) {
      setModels([]);
      setModelsError(null);
      setModelsUnsupported(false);
      setModelsLoading(false);
      setNextCursor(null);
      setTotalModels(null);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setModelsLoading(true);
    setModelsError(null);
    setModelsErrorCode(undefined);
    setModelsUnsupported(false);
    setModels([]);
    setNextCursor(null);
    setTotalModels(null);
    void listProviderConnectionModels(connectionId, {
      limit: 200,
      ...(refreshTick > 0 ? { refresh: true } : {}),
      signal: controller.signal,
    })
      .then((page) => {
        if (!active) return;
        setModels(page.models);
        setNextCursor(page.pagination.nextCursor);
        setTotalModels(page.pagination.total);
        setTruncatedModels(page.truncated);
        setManualEntryAvailable(page.manualModelEntry !== false);
        setModelsLoading(false);
        if (
          page.models.length > 0 &&
          !valueRef.current.model &&
          autoSelectedFor.current !== `${connectionId}:${refreshTick}`
        ) {
          autoSelectedFor.current = `${connectionId}:${refreshTick}`;
          onChangeRef.current({ connectionId, model: page.models[0]!.id });
        }
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return;
        setModelsLoading(false);
        if (isUnsupportedModelListing(error)) {
          setModelsUnsupported(true);
          setManualEntryAvailable(true);
          setManualMode(true);
          return;
        }
        setModelsError(providerErrorMessage(error));
        setModelsErrorCode(providerErrorCode(error));
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [catalogueState, connectionId, epoch, refreshTick, managedSelected]);

  // Changing connection clears search and manual mode, and resets the cache on refresh.
  useEffect(() => {
    setModelSearch("");
    setManualMode(false);
    setRefreshTick(0);
    setModelsUnsupported(false);
  }, [connectionId]);

  const filteredModels = useMemo(() => {
    const query = modelSearch.trim().toLowerCase();
    if (!query) return models;
    return models.filter((model) => {
      const haystack = `${model.id} ${model.name ?? ""}`.toLowerCase();
      return haystack.includes(query);
    });
  }, [modelSearch, models]);

  const capabilitySummary = selectedPreset ? (
    <div className="provider-capability-row">
      <Badge tone="neutral">Tools: {capabilityLabel(selectedPreset.supportsTools)}</Badge>
      <Badge tone="neutral">Structured: {capabilityLabel(selectedPreset.supportsStructuredOutput)}</Badge>
      {selectedPreset.capabilities.contextWindow ? (
        <Badge tone="neutral">{formatContextLength(selectedPreset.capabilities.contextWindow)}</Badge>
      ) : null}
      {selectedPreset.apiKeyOptional ? <Badge tone="info">Key optional</Badge> : null}
      {selectedPreset.isCustom ? <Badge tone="info">Custom</Badge> : null}
    </div>
  ) : null;

  if (catalogueState === "loading" || (catalogueState === "ready" && connectionsLoading && connections.length === 0)) {
    return (
      <Field label="Model">
        <p className="muted" role="status" style={{ fontSize: 12.5 }}>
          Loading provider connections and models…
        </p>
      </Field>
    );
  }

  if (catalogueState === "error") {
    return (
      <Field label="Model">
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div className="stack" style={{ gap: 8 }}>
            <div>Provider connections could not be loaded: {connectionsError}</div>
            <div className="row wrap">
              <Button size="sm" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
                <RefreshCw size={13} /> Retry
              </Button>
            </div>
          </div>
        </div>
      </Field>
    );
  }

  if (catalogueState === "unsupported") {
    return (
      <>
        <div className="callout callout-info" style={{ marginBottom: 10 }}>
          <AlertTriangle size={16} />
          <div>
            This Agent Server does not expose provider connections or model discovery. Upgrade it to select connections
            and models here; until then the legacy model field is used.
          </div>
        </div>
        <Field label="Model" hint="Legacy model field for servers without provider-connection support.">
          <input
            className="text-input"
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
      <Field label="Model">
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div className="stack" style={{ gap: 8 }}>
            <div>{connectionsError}</div>
            <div className="row wrap">
              <Button size="sm" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
                <RefreshCw size={13} /> Retry
              </Button>
            </div>
          </div>
        </div>
      </Field>
    );
  }

  if (connections.length === 0) {
    const showLegacyInput =
      allowUnbound && (value.model === "deterministic" || value.model === "scripted" || !value.model);
    return (
      <div className="stack" style={{ gap: 10 }}>
        {platform?.status ? (
          <div className="muted-box stack" style={{ gap: 8 }}>
            <div className="row wrap" style={{ gap: 8 }}>
              <Badge tone={platform.status.available ? "info" : "warning"}>KasiTek Auto (Free)</Badge>
              {platform.status.available ? (
                <Badge tone="success">No BYOK required</Badge>
              ) : (
                <span className="cell-sub">{inferenceFailureLabel(platform.status.error?.code)}</span>
              )}
            </div>
            {platform.status.available ? (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                Requests {platform.status.allowance.requests.used}/{platform.status.allowance.requests.limit} today ·
                Tokens {platform.status.allowance.tokens.used}/{platform.status.allowance.tokens.limit} today ·{" "}
                <span className="mono">{platform.status.model.id}</span>
                {platform.status.lastRequest?.actualModel
                  ? ` · last served ${platform.status.lastRequest.actualModel}`
                  : ""}
              </p>
            ) : (
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                {platform.status.error?.message ?? "Unavailable"}
                {platform.status.error?.code ? ` (${platform.status.error.code})` : ""}
              </p>
            )}
            {platform.actionError || platform.error ? (
              <div className="callout callout-warning" role="alert">
                <AlertTriangle size={15} />
                <div>{platform.actionError ?? platform.error}</div>
              </div>
            ) : null}
            {serverCanManage && onNavigate ? (
              <div className="row wrap">
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => onNavigate("/settings/providers")}
                  disabled={disabled}
                >
                  {platform.status.available ? "Set up KasiTek Auto" : "Review platform inference"}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="muted-box stack" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 8 }}>
            <Server size={16} color="var(--muted)" />
            <div className="cell-title">Connect your own provider</div>
          </div>
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            {serverCanManage
              ? "Use your own provider key in Settings → Model providers, then choose its connection and model here."
              : "Ask a workspace admin to connect a model provider in Settings → Model providers."}
          </p>
          {serverCanManage && onNavigate ? (
            <div>
              <Button
                size="sm"
                variant={platform?.status?.available ? "secondary" : "primary"}
                onClick={() => onNavigate("/settings/providers")}
                disabled={disabled}
              >
                Connect BYOK provider
              </Button>
            </div>
          ) : null}
        </div>
        {showLegacyInput ? (
          <Field label="Legacy model" hint="Unbound compatibility model for existing agents.">
            <input
              className="text-input"
              aria-label="Model"
              value={value.model}
              onChange={(event) => onChange({ connectionId: null, model: event.target.value })}
              disabled={disabled}
              placeholder="deterministic"
            />
          </Field>
        ) : null}
      </div>
    );
  }

  const unboundSelected = allowUnbound && !connectionId;
  const currentModel = value.model;
  const currentModelInList = models.some((model) => model.id === currentModel);
  const manualVisible =
    manualMode ||
    modelsUnsupported ||
    (modelsError !== null && manualEntryAvailable) ||
    (currentModel !== "" && !modelsLoading && !currentModelInList && !modelsUnsupported);
  const disabledNotice = selectedConnection?.status === "disabled";

  return (
    <div className="stack model-binding-picker" style={{ gap: 10 }}>
      <Field
        label="Model connection"
        hint={
          selectedConnection
            ? `${selectedConnection.displayName} · ${
                managedSelected ? "KasiTek Cloud" : endpointHost(selectedConnection.baseUrl)
              }`
            : allowUnbound
              ? "Choose a connection, or keep this agent on the legacy unbound model."
              : "Select where this agent sends model requests."
        }
      >
        <select
          className="select-input"
          aria-label="Model connection"
          value={connectionId}
          disabled={disabled || connectionsLoading}
          onChange={(event) => {
            const nextId = event.target.value;
            if (!nextId) {
              onChange({ connectionId: null, model: value.model || "deterministic" });
              return;
            }
            const nextConnection = connections.find((connection) => connection.id === nextId);
            const preferred =
              defaultBinding && nextConnection?.id === defaultBinding.connectionId
                ? defaultBinding.model
                : nextConnection?.defaultModel ?? "";
            const keepCurrent =
              value.model && value.model !== "deterministic" && value.model !== "scripted" ? value.model : "";
            onChange({
              connectionId: nextId,
              model:
                nextConnection?.presetId === MANAGED_INFERENCE_PRESET
                  ? MANAGED_INFERENCE_MODEL
                  : preferred || keepCurrent,
            });
          }}
          style={{ width: "100%" }}
        >
          {allowUnbound ? (
            <option value="">Legacy unbound / deterministic</option>
          ) : (
            <option value="" disabled>Select a connection…</option>
          )}
          {connections.map((connection) => (
            <option key={connection.id} value={connection.id}>
              {connection.name} — {connection.displayName}
              {connection.status === "disabled" ? " (disabled)" : ""}
              {connection.isDefault ? " · Default" : ""}
            </option>
          ))}
        </select>
      </Field>

      {selectedConnection?.isDefault ? (
        <div className="provider-capability-row">
          <Badge tone="success">Workspace default</Badge>
          {selectedConnection.defaultModel ? (
            <Badge tone="neutral">Default model: {selectedConnection.defaultModel}</Badge>
          ) : null}
        </div>
      ) : null}
      {selectedConnection ? capabilitySummary : null}
      {selectedMissing ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div>
            This agent references a connection that is no longer available in this workspace. Choose another
            connection{serverCanManage && onNavigate ? " (or review Settings → Model providers)" : ""}.
            {serverCanManage && onNavigate ? (
              <>
                {" "}
                <button type="button" className="chip-btn" onClick={() => onNavigate("/settings/providers")}>
                  Open model providers
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {disabledNotice ? (
        <div className="callout callout-warning" role="alert">
          <AlertTriangle size={16} />
          <div>
            Connection “{selectedConnection?.name}” is disabled. Re-enable it in Settings → Model providers or choose
            another connection before publishing.
          </div>
        </div>
      ) : null}
      {selectedConnection?.reviewReason ? (
        <div className="callout callout-warning">
          <AlertTriangle size={16} />
          <div>
            This legacy connection is flagged for review ({selectedConnection.reviewReason}). Confirm its endpoint and
            credential in Settings → Model providers.
          </div>
        </div>
      ) : null}

      {!connectionId ? (
        <>
          {unboundSelected && !allowUnbound ? null : allowUnbound ? (
            <Field
              label="Legacy model"
              hint="This agent has no connection binding yet. It follows the workspace default or environment credential."
            >
              <input
                className="text-input"
                aria-label="Model"
                value={value.model}
                onChange={(event) => onChange({ connectionId: null, model: event.target.value })}
                disabled={disabled}
                placeholder="deterministic"
              />
            </Field>
          ) : null}
        </>
      ) : managedSelected ? (
        <div className="stack" style={{ gap: 10 }}>
          <Field label="Model" hint="Fixed free model. Paid model overrides are rejected.">
            <input
              className="text-input mono"
              aria-label="Model"
              value={MANAGED_INFERENCE_MODEL}
              readOnly
              disabled
            />
          </Field>
          {platform?.status ? (
            <>
              <div className="provider-capability-row">
                <Badge tone={platform.status.available ? "success" : "warning"}>
                  {platform.status.available ? "Free" : inferenceFailureLabel(platform.status.error?.code)}
                </Badge>
                <Badge tone="neutral">
                  Requests {platform.status.allowance.requests.used}/{platform.status.allowance.requests.limit}
                </Badge>
                <Badge tone="neutral">
                  Tokens {platform.status.allowance.tokens.used}/{platform.status.allowance.tokens.limit}
                </Badge>
                {platform.status.lastRequest?.actualModel ? (
                  <Badge tone="info">Served: {platform.status.lastRequest.actualModel}</Badge>
                ) : null}
              </div>
              {platform.status.lastRequest &&
              (platform.status.lastRequest.status !== "completed" || platform.status.lastRequest.errorCode) ? (
                <div className="callout callout-warning" role="alert">
                  <AlertTriangle size={15} />
                  <div>
                    {inferenceFailureLabel(
                      platform.status.lastRequest.errorCode ?? platform.status.lastRequest.status,
                    )}
                    {platform.status.lastRequest.errorCode
                      ? ` (${platform.status.lastRequest.errorCode})`
                      : ""}
                  </div>
                </div>
              ) : null}
              {!platform.status.available && platform.status.error ? (
                <div className="callout callout-warning" role="alert">
                  <AlertTriangle size={15} />
                  <div>
                    {platform.status.error.message}
                    {platform.status.error.code ? ` (${platform.status.error.code})` : ""}
                  </div>
                </div>
              ) : null}
            </>
          ) : null}
          {platform?.error || platform?.actionError ? (
            <div className="callout callout-warning" role="alert">
              <AlertTriangle size={15} />
              <div>{platform.actionError ?? platform.error}</div>
            </div>
          ) : null}
          <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
            Prompts and tool results route through KasiTek Cloud to OpenRouter{" "}
            <span className="mono">{MANAGED_INFERENCE_MODEL}</span>. Other providers and BYOK connections remain
            available.
          </p>
          {serverCanManage && onNavigate ? (
            <div>
              <Button size="sm" variant="secondary" onClick={() => onNavigate("/settings/providers")} disabled={disabled}>
                Model providers
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <>
          {manualVisible ? (
            <>
              {modelsError && !modelsUnsupported ? (
                <div className="callout callout-warning" role="alert">
                  <AlertTriangle size={16} />
                  <div className="stack" style={{ gap: 8 }}>
                    <div>
                      Model list unavailable{modelsErrorCode ? ` (${modelsErrorCode})` : ""}: {modelsError}. You can
                      enter a model ID manually or retry discovery.
                    </div>
                    <div className="row wrap">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setManualMode(false);
                          setRefreshTick((current) => current + 1);
                        }}
                        disabled={disabled}
                      >
                        <RefreshCw size={13} /> Retry discovery
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
              <Field
                label="Model ID"
                hint={
                  modelsUnsupported
                    ? "Model discovery is not available for this connection. Enter the exact model ID."
                    : "Enter the exact model ID supported by this connection."
                }
              >
                <input
                  className="text-input"
                  aria-label="Model"
                  value={value.model}
                  onChange={(event) => onChange({ connectionId, model: event.target.value })}
                  disabled={disabled}
                  placeholder={models[0]?.id ?? "model-id"}
                />
              </Field>
            </>
          ) : null}
          {!modelsUnsupported && !manualVisible ? (
            <Field label="Model" hint="Choose a discovered model or enter one manually.">
              <div className="stack" style={{ gap: 8 }}>
                <div className="row wrap" style={{ gap: 8 }}>
                  <div className="search-field" style={{ maxWidth: "none" }}>
                    <Search size={14} aria-hidden="true" />
                    <input
                      className="search-input"
                      type="search"
                      name="provider-model-search"
                      aria-label="Search models"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      data-1p-ignore="true"
                      data-lpignore="true"
                      value={modelSearch}
                      onChange={(event) => setModelSearch(event.target.value)}
                      placeholder="Search models…"
                      disabled={disabled || modelsLoading}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    aria-label="Refresh models"
                    onClick={() => setRefreshTick((value) => value + 1)}
                    disabled={disabled || modelsLoading}
                  >
                    <RefreshCw size={13} /> {modelsLoading ? "Loading…" : "Refresh"}
                  </Button>
                  {manualEntryAvailable ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setManualMode(true)}
                      disabled={disabled}
                    >
                      Enter model ID manually
                    </Button>
                  ) : null}
                </div>
                {modelsLoading ? (
                  <p className="muted" role="status" style={{ fontSize: 12.5 }}>
                    Loading models from {selectedConnection?.name ?? "connection"}…
                  </p>
                ) : modelsError ? (
                  <div className="callout callout-warning" role="alert">
                    <AlertTriangle size={16} />
                    <div className="stack" style={{ gap: 8 }}>
                      <div>
                        Model list unavailable{modelsErrorCode ? ` (${modelsErrorCode})` : ""}: {modelsError}. You can
                        enter a model ID manually.
                      </div>
                      <div className="row wrap">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setRefreshTick((value) => value + 1)}
                        >
                          Retry
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setManualMode(true)}>
                          Enter manually
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : filteredModels.length === 0 ? (
                  <div className="muted" style={{ fontSize: 12.5 }}>
                    {models.length === 0
                      ? "No models reported by the provider. Enter a model ID manually."
                      : `No models match “${modelSearch}”.`}
                  </div>
                ) : (
                  <div className="provider-model-list" role="listbox" aria-label="Models">
                    {filteredModels.map((model) => (
                      <button
                        key={model.id}
                        type="button"
                        role="option"
                        aria-selected={currentModel === model.id}
                        className={`provider-model-option${currentModel === model.id ? " selected" : ""}`}
                        onClick={() => onChange({ connectionId, model: model.id })}
                        disabled={disabled}
                      >
                        <span className="provider-model-main">
                          {currentModel === model.id ? <Check size={13} aria-hidden="true" /> : null}
                          <span className="mono">{model.id}</span>
                          {model.name && model.name !== model.id ? (
                            <span className="cell-sub">{model.name}</span>
                          ) : null}
                        </span>
                        <span className="provider-model-meta">
                          {model.free ? <Badge tone="success">Free</Badge> : null}
                          {model.contextLength ? (
                            <span className="cell-sub">{formatContextLength(model.contextLength)}</span>
                          ) : null}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {currentModel && !currentModelInList && !modelsLoading ? (
                  <div className="callout callout-info">
                    <Check size={15} />
                    <div>
                      Using manual model ID <span className="mono">{currentModel}</span>. Select a discovered model above
                      or keep this ID.
                    </div>
                  </div>
                ) : null}
                {nextCursor ? (
                  <div>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={disabled || loadingMore}
                      onClick={() => {
                        if (!nextCursor || loadingMore) return;
                        setLoadingMore(true);
                        void listProviderConnectionModels(connectionId, { cursor: nextCursor, limit: 200 })
                          .then((page) => {
                            setModels((current) => [...current, ...page.models]);
                            setNextCursor(page.pagination.nextCursor);
                            setTotalModels(page.pagination.total);
                            setTruncatedModels(page.truncated);
                          })
                          .catch((error) => setModelsError(providerErrorMessage(error)))
                          .finally(() => setLoadingMore(false));
                      }}
                    >
                      {loadingMore ? "Loading…" : "Load more models"}
                    </Button>
                    {totalModels !== null ? (
                      <span className="cell-sub" style={{ marginLeft: 8 }}>
                        Showing {models.length} of {totalModels}
                        {truncatedModels ? " (list truncated)" : ""}
                      </span>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </Field>
          ) : null}
          {manualVisible ? (
            <div className="row wrap">
              {!modelsUnsupported ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setManualMode(false)}
                  disabled={disabled}
                >
                  Back to model list
                </Button>
              ) : null}
              {manualEntryAvailable ? (
                <span className="cell-sub">Manual model IDs are accepted even when discovery is unavailable.</span>
              ) : null}
            </div>
          ) : null}
        </>
      )}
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
      className={`provider-brand-tile ${brandToneClass(brandId)}${size === "sm" ? " provider-brand-sm" : ""}`}
      role="img"
      aria-label={`${name} brand mark`}
    >
      {brandInitials(name)}
    </span>
  );
}
