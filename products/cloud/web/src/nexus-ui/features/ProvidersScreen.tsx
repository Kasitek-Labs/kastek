import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Server,
  Star,
  Trash2,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { Badge, Button, Field, Modal, PasswordField } from "../primitives";
import {
  clearProviderModelCache,
  deleteProviderConnection,
  endpointHost,
  fetchLegacyProviders,
  fetchProviderCapabilities,
  fetchProviderConnectionDependencies,
  fetchProviderConnections,
  findCataloguePreset,
  providerErrorCode,
  providerErrorMessage,
  providerErrorStatus,
  retestProviderConnection,
  rotateProviderConnectionKey,
  setDefaultProviderBinding,
  setProviderConnectionStatus,
  testProviderConnection,
  useTransportEpoch,
  type LegacyProviderSummary,
  type ProviderCatalogue,
  type ProviderCatalogueBrand,
  type ProviderCatalogueField,
  type ProviderCataloguePreset,
  type ProviderConnection,
  type ProviderConnectionDependencies,
  type ProviderConnectionTestResult,
  type ProviderDefaultBinding,
} from "../providerConnections";
import { BrandTile, ModelBindingPicker } from "./ModelBindingPicker";
import { ConnectionFormDialog, submitProviderConnection, type ConnectionFormPayload } from "./ProviderConnectionDialog";
import { PlatformInferenceCard } from "./PlatformInferenceCard";
import { usePlatformInference } from "../platformInference";
import { ProviderIcon } from "../ProviderIcon";

// ---------------------------------------------------------------------------
// Fixture catalogue for the prototype fixture mode only. Live mode always
// renders the versioned catalogue returned by the Agent Server.
// ---------------------------------------------------------------------------

const FIXTURE_PRESETS: ProviderCataloguePreset[] = [
  ["openai", "openai", "OpenAI", "Chat Completions", "openai-chat", "https://api.openai.com/v1", "GPT models for planning, drafting and tool use.", null, null],
  ["openai-responses", "openai", "OpenAI", "Responses API", "openai-responses", "https://api.openai.com/v1", "GPT models through the Responses API.", null, null],
  ["anthropic", "anthropic", "Anthropic", "Messages API", "anthropic-messages", "https://api.anthropic.com", "Claude models for reasoning, writing and tool use.", true, null],
  ["google", "google", "Google Gemini", "Gemini API", "google-gemini", "https://generativelanguage.googleapis.com/v1beta", "Gemini models with very large context windows.", true, true],
  ["openrouter", "openrouter", "OpenRouter", "", "openai-chat", "https://openrouter.ai/api/v1", "Route requests across compatible hosted models with one key.", null, null],
  ["ollama", "ollama", "Ollama", "Local", "openai-chat", "http://127.0.0.1:11434/v1", "Local Ollama server on the Agent Server machine or network.", null, null],
  ["custom", "custom", "Custom OpenAI-compatible", "", "openai-chat", "", "Connect any OpenAI-compatible endpoint, including self-hosted gateways and custom URLs.", null, null],
].map(([id, brandId, brandName, variantName, protocol, defaultBaseUrl, description, supportsTools, supportsStructuredOutput]) => ({
  id: id as string,
  brandId: brandId as string,
  brandName: brandName as string,
  variantName: variantName as string,
  displayName: variantName ? `${brandName} (${variantName})` : (brandName as string),
  description: description as string,
  protocol: protocol as string,
  defaultBaseUrl: defaultBaseUrl as string,
  apiKeyOptional: id === "ollama" || id === "custom",
  credentialRequirement: id === "ollama" || id === "custom" ? ("optional" as const) : ("required" as const),
  isCustom: id === "custom",
  hiddenVariant: id === "openai-responses",
  auth: { header: "authorization", scheme: "Bearer" },
  configurableFields: [
    {
      key: "baseUrl",
      label: id === "custom" ? "Endpoint URL" : "Endpoint override",
      type: "url" as const,
      required: id === "custom",
      advanced: id !== "custom",
      ...(id !== "custom" ? { default: defaultBaseUrl as string, placeholder: defaultBaseUrl as string } : {}),
    },
    {
      key: "apiKey",
      label: "API key",
      type: "secret" as const,
      required: id !== "ollama" && id !== "custom",
      advanced: false,
    },
  ],
  discovery: { supported: true, method: "openai-models", manualModelEntry: true },
  capabilities: {
    known: supportsTools !== null || supportsStructuredOutput !== null,
    contextWindow: id === "google" ? 1_048_576 : id === "openai" || id === "openai-responses" ? 128_000 : null,
    maxOutputTokens: id === "openai" ? 16_384 : null,
    supportsTools: supportsTools as boolean | null,
    supportsStructuredOutput: supportsStructuredOutput as boolean | null,
    supportsPromptCaching: null,
  },
  streaming: true,
  supportsTools: supportsTools as boolean | null,
  supportsStructuredOutput: supportsStructuredOutput as boolean | null,
  pricing: null,
}));

const FIXTURE_CATALOGUE: ProviderCatalogue = {
  version: 1,
  presets: FIXTURE_PRESETS,
  brands: [
    { id: "openai", name: "OpenAI", description: "GPT models for planning, drafting and tool use.", primaryPresetId: "openai", presetIds: ["openai", "openai-responses"] },
    { id: "anthropic", name: "Anthropic", description: "Claude models for reasoning, writing and tool use.", primaryPresetId: "anthropic", presetIds: ["anthropic"] },
    { id: "google", name: "Google Gemini", description: "Gemini models with very large context windows.", primaryPresetId: "google", presetIds: ["google"] },
    { id: "openrouter", name: "OpenRouter", description: "Route requests across compatible hosted models with one key.", primaryPresetId: "openrouter", presetIds: ["openrouter"] },
    { id: "ollama", name: "Ollama", description: "Local Ollama server on the Agent Server machine or network.", primaryPresetId: "ollama", presetIds: ["ollama"] },
    { id: "custom", name: "Custom OpenAI-compatible", description: "Connect any OpenAI-compatible endpoint.", primaryPresetId: "custom", presetIds: ["custom"] },
  ],
};

function fixtureConnection(
  overrides: Partial<ProviderConnection> & { id: string; name: string; presetId: string },
): ProviderConnection {
  const { id, name, presetId, ...rest } = overrides;
  const preset = FIXTURE_PRESETS.find((entry) => entry.id === presetId) ?? FIXTURE_PRESETS[0]!;
  return {
    id,
    name,
    presetId: preset.id,
    brandId: preset.brandId,
    brandName: preset.brandName,
    variantName: preset.variantName,
    displayName: preset.displayName,
    protocol: preset.protocol,
    baseUrl: preset.defaultBaseUrl || "https://gateway.example.com/v1",
    settings: {},
    status: "active",
    hasApiKey: true,
    hasSecretReference: false,
    credentialVersion: 1,
    version: 1,
    legacyManaged: false,
    isDefault: false,
    defaultModel: null,
    isCustom: preset.isCustom,
    reviewReason: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...rest,
  };
}

const FIXTURE_CONNECTIONS: ProviderConnection[] = [
  fixtureConnection({
    id: "pc_fixture_openai",
    name: "OpenAI",
    presetId: "openai",
    isDefault: true,
    defaultModel: "gpt-4.1-mini",
  }),
];

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

export function ProvidersScreen() {
  return (
    <>
      <div className="page-head">
        <div className="page-title-block">
          <h1 className="page-title">Providers</h1>
        </div>
      </div>
      <div className="stack">
        <ProvidersPanel />
      </div>
    </>
  );
}

export function ProvidersPanel() {
  const { role, pushToast, runtimeMode, permissions, isAdmin, navigate } = useAgentsUi();
  const epoch = useTransportEpoch();
  const platform = usePlatformInference();
  const platformTick = platform?.serverTick ?? 0;
  // Cloud owners/admins can hold explicit provider or web-search grants without
  // the local admin role, so gate on the effective capability rather than role.
  const canManageProviders = runtimeMode === "fixture" ? role !== "member" : permissions.manageProviders;
  const canManageWebSearch = runtimeMode === "fixture" ? role !== "member" : permissions.manageWebSearch;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [supported, setSupported] = useState<boolean | null>(runtimeMode === "fixture" ? true : null);
  const [catalogue, setCatalogue] = useState<ProviderCatalogue | null>(
    runtimeMode === "fixture" ? FIXTURE_CATALOGUE : null,
  );
  const [connections, setConnections] = useState<ProviderConnection[]>(
    runtimeMode === "fixture" ? FIXTURE_CONNECTIONS : [],
  );
  const [defaultBinding, setDefaultBinding] = useState<ProviderDefaultBinding | null>(
    runtimeMode === "fixture"
      ? {
          connectionId: "pc_fixture_openai",
          connectionName: "OpenAI",
          presetId: "openai",
          model: "gpt-4.1-mini",
          updatedAt: new Date().toISOString(),
        }
      : null,
  );
  const [localEndpointsApproved, setLocalEndpointsApproved] = useState(runtimeMode === "fixture");
  const [legacy, setLegacy] = useState<LegacyProviderSummary | null>(null);
  const [legacyLoading, setLegacyLoading] = useState(false);
  const [legacyError, setLegacyError] = useState<string | null>(null);
  const [legacyDialogOpen, setLegacyDialogOpen] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [pickerOpen, setPickerOpen] = useState(false);
  const providerListId = useId();
  const pickerInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (pickerOpen) pickerInput.current?.focus();
  }, [pickerOpen]);
  const [highlight, setHighlight] = useState(0);
  const closePicker = () => {
    setPickerOpen(false);
    setCatalogueSearch("");
    setHighlight(0);
  };
  const [catalogueSearch, setCatalogueSearch] = useState("");
  const [cardStatus, setCardStatus] = useState<Record<string, { tone: "success" | "danger"; message: string }>>({});
  const [testingId, setTestingId] = useState<string | null>(null);

  type FormDialogState =
    | { kind: "connect"; brandId: string; presetId: string }
    | { kind: "edit"; connectionId: string }
    | null;
  type OtherDialogState =
    | { kind: "rotate"; connectionId: string }
    | { kind: "default" }
    | { kind: "action"; action: "disable" | "enable" | "delete"; connectionId: string }
    | null;

  const [formDialog, setFormDialog] = useState<FormDialogState>(null);
  const [otherDialog, setOtherDialog] = useState<OtherDialogState>(null);
  const [actionDependencies, setActionDependencies] = useState<ProviderConnectionDependencies | null>(null);
  const [actionDependenciesLoading, setActionDependenciesLoading] = useState(false);
  const [actionDependenciesError, setActionDependenciesError] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (runtimeMode === "fixture") {
      setLoading(false);
      setSupported(true);
      setLoadError(null);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setLoadError(null);
    setLegacyError(null);
    void fetchProviderCapabilities(controller.signal)
      .then(async (caps) => {
        if (!active) return;
        setCatalogue(caps.catalogue);
        setLocalEndpointsApproved(caps.localEndpointsApproved);
        setSupported(caps.supported);
        if (caps.supported) {
          const listed = await fetchProviderConnections(controller.signal);
          if (!active) return;
          setConnections(listed.connections);
          setDefaultBinding(listed.default);
        } else {
          setLegacyLoading(true);
          const summary = await fetchLegacyProviders(controller.signal);
          if (!active) return;
          setLegacy(summary);
          setLegacyLoading(false);
        }
        setLoading(false);
      })
      .catch((error) => {
        if (!active || controller.signal.aborted) return;
        setLoadError(providerErrorMessage(error));
        setLoading(false);
        setLegacyLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [epoch, reloadTick, runtimeMode, platformTick]);

  // Close dialogs and clear action state when the connection/server changes.
  useEffect(() => {
    setFormDialog(null);
    setOtherDialog(null);
    setLegacyDialogOpen(false);
    setActionDependencies(null);
    setActionError(null);
    setCardStatus({});
  }, [epoch]);

  const presetById = useMemo(() => {
    const map = new Map<string, ProviderCataloguePreset>();
    if (catalogue) for (const preset of catalogue.presets) map.set(preset.id, preset);
    return map;
  }, [catalogue]);
  const brandsById = useMemo(() => {
    const map = new Map<string, ProviderCatalogueBrand>();
    if (catalogue) for (const brand of catalogue.brands) map.set(brand.id, brand);
    return map;
  }, [catalogue]);

  const filteredBrands = useMemo(() => {
    if (!catalogue) return [];
    const query = catalogueSearch.trim().toLowerCase();
    return catalogue.brands.filter((brand) => {
      if (!brand.presetIds.some(id => presetById.has(id))) return false;
      if (brand.id === "kasitek" || brand.id === "nexus" || brand.presetIds.some((id) => presetById.get(id)?.managedInference)) return false;
      if (!query) return true;
      const presets = brand.presetIds
        .map((id) => catalogue.presets.find((preset) => preset.id === id))
        .filter((preset): preset is ProviderCataloguePreset => Boolean(preset));
      const haystack = [
        brand.name,
        brand.description,
        ...presets.flatMap((preset) => [preset.id, preset.displayName, preset.variantName, preset.protocol, preset.description]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [catalogue, catalogueSearch, presetById]);

  const activeIndex = Math.min(highlight, filteredBrands.length - 1);
  useEffect(() => {
    if (pickerOpen) document.getElementById(providerListId + activeIndex)?.scrollIntoView({ block: "nearest" });
  }, [pickerOpen, activeIndex, providerListId, catalogueSearch]);

  const refreshAll = () => setReloadTick((value) => value + 1);

  const openFormForBrand = (brand: ProviderCatalogueBrand) => {
    if (!canManageProviders) {
      pushToast("You need provider management access to connect model providers.", "info");
      return;
    }
    closePicker();
    const primary = presetById.has(brand.primaryPresetId)
      ? brand.primaryPresetId
      : brand.presetIds.find(id => presetById.has(id));
    if (!primary) return;
    setFormDialog({ kind: "connect", brandId: brand.id, presetId: primary });
  };

  const handleFormSubmit = async (payload: ConnectionFormPayload): Promise<void> => {
    const preset = presetById.get(payload.presetId);
    if (!preset) throw new Error("Unknown provider preset");
    if (runtimeMode === "fixture") {
      if (payload.kind === "connect") {
        const id = `pc_fixture_${Date.now().toString(36)}`;
        const shouldDefault = !defaultBinding && Boolean(payload.model?.trim());
        const nextConnection = fixtureConnection({
          id,
          name: payload.name,
          presetId: payload.presetId,
          baseUrl: payload.baseUrl || preset.defaultBaseUrl,
          settings: payload.settings,
          hasApiKey: Boolean(payload.apiKey) || !preset.apiKeyOptional,
          isCustom: preset.isCustom,
          isDefault: shouldDefault,
          defaultModel: shouldDefault ? payload.model!.trim() : null,
        });
        setConnections((current) => [...current, nextConnection]);
        if (shouldDefault) {
          setDefaultBinding({
            connectionId: id,
            connectionName: payload.name,
            presetId: payload.presetId,
            model: payload.model!.trim(),
            updatedAt: new Date().toISOString(),
          });
        }
        pushToast(`${payload.name} connected. Agents can now select its models.`);
      } else {
        const existing = connections.find((entry) => entry.id === payload.connectionId);
        if (!existing) throw new Error("Connection not found");
        setConnections((current) =>
          current.map((entry) =>
            entry.id === payload.connectionId
              ? {
                  ...entry,
                  name: payload.name,
                  baseUrl: payload.baseUrl || entry.baseUrl,
                  settings: payload.settings,
                  hasApiKey: entry.hasApiKey || Boolean(payload.apiKey),
                  credentialVersion: entry.credentialVersion + (payload.apiKey ? 1 : 0),
                  version: entry.version + 1,
                  updatedAt: new Date().toISOString(),
                }
              : entry,
          ),
        );
        setDefaultBinding((current) =>
          current && current.connectionId === payload.connectionId && current.model
            ? { ...current, connectionName: payload.name }
            : current,
        );
        pushToast(`${payload.name} updated.`);
      }
      setFormDialog(null);
      return;
    }
    if (payload.kind === "connect") {
      await submitProviderConnection(payload, { defaultBinding });
      pushToast(`${payload.name} connected. Agents can now select its models.`);
    } else if (payload.connectionId) {
      const existing = connections.find((entry) => entry.id === payload.connectionId);
      await submitProviderConnection(payload, { defaultBinding, existingConnection: existing });
      pushToast(`${payload.name} updated.`);
    }
    setFormDialog(null);
    refreshAll();
  };

  const runCardTest = async (connection: ProviderConnection) => {
    if (!canManageProviders) return;
    setTestingId(connection.id);
    setCardStatus((current) => {
      const next = { ...current };
      delete next[connection.id];
      return next;
    });
    if (runtimeMode === "fixture") {
      setCardStatus((current) => ({
        ...current,
        [connection.id]: { tone: "success", message: "Connection verified · fixture preview · no inference prompt sent." },
      }));
      setTestingId(null);
      return;
    }
    try {
      clearProviderModelCache(connection.id);
      const result = await retestProviderConnection(connection.id);
      setCardStatus((current) => ({
        ...current,
        [connection.id]: {
          tone: "success",
          message: `Connection verified · ${result.models} model${result.models === 1 ? "" : "s"} · ${result.latencyMs} ms. No billable inference prompt was sent.`,
        },
      }));
    } catch (error) {
      const code = providerErrorCode(error);
      setCardStatus((current) => ({
        ...current,
        [connection.id]: {
          tone: "danger",
          message: `${providerErrorMessage(error)}${code ? ` (${code})` : ""}`,
        },
      }));
    } finally {
      setTestingId(null);
    }
  };

  const openActionDialog = (action: "disable" | "enable" | "delete", connection: ProviderConnection) => {
    setActionDependencies(null);
    setActionDependenciesError(null);
    setActionError(null);
    setOtherDialog({ kind: "action", action, connectionId: connection.id });
    if (runtimeMode === "fixture" || action === "enable") return;
    setActionDependenciesLoading(true);
    void fetchProviderConnectionDependencies(connection.id)
      .then((dependencies) => setActionDependencies(dependencies))
      .catch((error) => setActionDependenciesError(providerErrorMessage(error)))
      .finally(() => setActionDependenciesLoading(false));
  };

  const confirmAction = async (action: "disable" | "enable" | "delete", connection: ProviderConnection) => {
    setActionBusy(true);
    setActionError(null);
    try {
      if (runtimeMode === "fixture") {
        if (action === "delete") {
          setConnections((current) => current.filter((entry) => entry.id !== connection.id));
          setDefaultBinding((current) => (current?.connectionId === connection.id ? null : current));
          pushToast(`${connection.name} disconnected.`);
        } else {
          setConnections((current) =>
            current.map((entry) =>
              entry.id === connection.id
                ? { ...entry, status: action === "disable" ? "disabled" : "active", version: entry.version + 1, updatedAt: new Date().toISOString() }
                : entry,
            ),
          );
          pushToast(`${connection.name} ${action === "disable" ? "disabled" : "enabled"}.`);
        }
        setOtherDialog(null);
        return;
      }
      if (action === "delete") {
        await deleteProviderConnection(connection.id);
        clearProviderModelCache(connection.id);
        pushToast(`${connection.name} disconnected.`);
      } else {
        await setProviderConnectionStatus(connection.id, action, connection.version);
        clearProviderModelCache(connection.id);
        pushToast(`${connection.name} ${action === "disable" ? "disabled" : "enabled"}.`);
      }
      setOtherDialog(null);
      refreshAll();
    } catch (error) {
      setActionError(
        `${providerErrorMessage(error)}${providerErrorCode(error) ? ` (${providerErrorCode(error)})` : ""}`,
      );
      if (action !== "delete") refreshAll();
    } finally {
      setActionBusy(false);
    }
  };

  const rotateConnectionKey = async (connection: ProviderConnection, apiKey: string): Promise<void> => {
    if (runtimeMode === "fixture") {
      setConnections((current) =>
        current.map((entry) =>
          entry.id === connection.id
            ? {
                ...entry,
                hasApiKey: true,
                credentialVersion: entry.credentialVersion + 1,
                version: entry.version + 1,
                updatedAt: new Date().toISOString(),
              }
            : entry,
        ),
      );
      pushToast(`${connection.name} key rotated. Agents do not need republishing.`);
      setOtherDialog(null);
      return;
    }
    await rotateProviderConnectionKey(connection.id, { apiKey, version: connection.version });
    refreshAll();
    pushToast(`${connection.name} key rotated. Agents do not need republishing.`);
    setOtherDialog(null);
  };

  const saveDefaultBinding = async (connectionId: string, model: string): Promise<void> => {
    if (runtimeMode === "fixture") {
      const target = connections.find((entry) => entry.id === connectionId);
      if (!target) throw new Error("Connection not found");
      setConnections((current) =>
        current.map((entry) => ({
          ...entry,
          isDefault: entry.id === connectionId,
          defaultModel: entry.id === connectionId ? model : null,
        })),
      );
      setDefaultBinding({
        connectionId,
        connectionName: target.name,
        presetId: target.presetId,
        model,
        updatedAt: new Date().toISOString(),
      });
      pushToast(`Default model set to ${model} on ${target.name}.`);
      setOtherDialog(null);
      return;
    }
    const result = await setDefaultProviderBinding(connectionId, model);
    setDefaultBinding(result.default);
    pushToast(`Default connection/model saved: ${result.default.connectionName} · ${result.default.model}. Published agents keep their own bindings.`);
    setOtherDialog(null);
    refreshAll();
  };

  const activeConnections = connections.filter((connection) => connection.status === "active");
  const initialDefaultConnectionId =
    defaultBinding?.connectionId ?? activeConnections[0]?.id ?? "";
  const initialDefaultModel =
    defaultBinding && defaultBinding.connectionId === initialDefaultConnectionId
      ? defaultBinding.model
      : "";
  const defaultConnectionActive = defaultBinding
    ? connections.some(
        (connection) => connection.id === defaultBinding.connectionId && connection.status === "active",
      )
    : false;

  if (loading) {
    return (
      <section className="card card-pad">
        <h2 className="card-title">Model providers</h2>
        <p className="muted" role="status" style={{ fontSize: 12.5 }}>
          Loading provider catalogue and connections…
        </p>
      </section>
    );
  }

  if (loadError) {
    return (
      <>
        <section className="card card-pad">
          <div className="card-head">
            <div>
              <h2 className="card-title">Model providers</h2>
              <p className="card-subtitle">Provider connections could not be loaded.</p>
            </div>
          </div>
          <div className="callout callout-warning" role="alert" style={{ marginBottom: 12 }}>
            <AlertTriangle size={16} />
            <div>{loadError}</div>
          </div>
          <Button variant="secondary" onClick={refreshAll}>
            <RefreshCw size={14} /> Retry
          </Button>
        </section>
        <WebSearchSection canManage={canManageWebSearch} runtimeMode={runtimeMode} />
      </>
    );
  }

  const formConnection =
    formDialog?.kind === "edit"
      ? connections.find((connection) => connection.id === formDialog.connectionId)
      : undefined;
  const actionConnection =
    otherDialog && otherDialog.kind !== "default"
      ? connections.find((connection) => connection.id === otherDialog.connectionId)
      : undefined;
  const rotateConnection =
    otherDialog?.kind === "rotate"
      ? connections.find((connection) => connection.id === otherDialog.connectionId)
      : undefined;

  return (
    <>
      {supported === false ? (
        <>
          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Model providers</h2>
                <p className="card-subtitle">
                  Legacy default-only provider view. Keys stay server-side; agents only see model identifiers.
                </p>
              </div>
            </div>
            <div className="callout callout-info" style={{ marginBottom: 14 }}>
              <Server size={16} />
              <div>
                This Agent Server does not expose the versioned provider-connection API. Only one default provider can
                be configured here, and model discovery/connection testing are limited. Upgrade the Agent Server to
                connect multiple providers and choose connections/models per agent.
              </div>
            </div>
            {legacyError ? (
              <div className="callout callout-warning" role="alert" style={{ marginBottom: 12 }}>
                <AlertTriangle size={16} />
                <div>{legacyError}</div>
              </div>
            ) : null}
            {legacyLoading ? (
              <p className="muted" style={{ fontSize: 12.5 }}>Loading legacy provider settings…</p>
            ) : (
              <div className="muted-box stack" style={{ gap: 10 }}>
                <div className="row-between wrap">
                  <div className="row" style={{ gap: 10 }}>
                    <Server size={18} color="var(--muted)" />
                    <div>
                      <div className="cell-title">
                        {legacy?.provider ? (legacy.provider.name || legacy.provider.provider) : "No provider connected"}
                      </div>
                      <div className="cell-sub">
                        {legacy?.provider
                          ? `${legacy.provider.provider}${legacy.provider.model ? ` · ${legacy.provider.model}` : ""}${legacy.provider.baseUrl ? ` · ${endpointHost(legacy.provider.baseUrl)}` : ""}`
                          : "Connect a provider before selecting models for an agent."}
                      </div>
                    </div>
                  </div>
                  <Badge tone={legacy?.provider ? "success" : "warning"}>
                    {legacy?.provider ? "Connected" : "Not connected"}
                  </Badge>
                </div>
                <div className="row wrap">
                  <Button
                    size="sm"
                    variant={legacy?.provider ? "secondary" : "primary"}
                    disabled={!canManageProviders}
                    onClick={() => setLegacyDialogOpen(true)}
                  >
                    {legacy?.provider ? <KeyRound size={13} /> : <Plus size={13} />}
                    {legacy?.provider ? "Replace provider" : "Connect provider"}
                  </Button>
                </div>
              </div>
            )}
          </section>
          {legacyDialogOpen ? (
            <LegacyProviderDialog
              presets={legacy?.presets ?? []}
              currentProvider={legacy?.provider?.provider ?? null}
              currentBaseUrl={legacy?.provider?.baseUrl ?? ""}
              currentModel={legacy?.provider?.model ?? ""}
              onClose={() => setLegacyDialogOpen(false)}
              onSaved={async () => {
                setLegacyDialogOpen(false);
                if (runtimeMode === "live") {
                  try {
                    const summary = await fetchLegacyProviders();
                    setLegacy(summary);
                  } catch (error) {
                    setLegacyError(providerErrorMessage(error));
                  }
                }
                pushToast("Provider saved. Agents can now reference its model.");
              }}
            />
          ) : null}
        </>
      ) : (
        <>
          <section className="card card-pad">
            <div className="row-between wrap" style={{ gap: 10, marginBottom: connections.length ? 14 : 0 }}>
              <h2 className="card-title">Model providers</h2>
              {canManageProviders ? (
                <div className="row wrap">
                  {activeConnections.length > 0 && (
                    <Button size="sm" variant="secondary" onClick={() => setOtherDialog({ kind: "default" })}>
                      <Star size={13} /> Change default
                    </Button>
                  )}
                  <Button size="sm" variant="primary" onClick={() => setPickerOpen(true)}>
                    <Plus size={15} /> Connect provider
                  </Button>
                </div>
              ) : null}
            </div>
            {connections.length > 0 && <>
              {defaultBinding ? (
                <div className="provider-default-banner">
                  <Star size={15} aria-hidden="true" />
                  <div>
                    <strong>Workspace default:</strong>{" "}
                    <span className="mono">{defaultBinding.model}</span> on {defaultBinding.connectionName}.
                    {!defaultConnectionActive ? (
                      <div style={{ marginTop: 4 }}>
                        <strong>This default connection is disabled.</strong> Re-enable it or choose another default
                        before creating new drafts.
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : connections.length > 0 ? (
                <div className="callout callout-warning" style={{ marginBottom: 14 }}>
                  <AlertTriangle size={16} />
                  <div>
                    No default model.{" "}
                    {canManageProviders ? (
                      <button type="button" className="chip-btn" onClick={() => setOtherDialog({ kind: "default" })}>
                        Set default
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : null}

              <div className="provider-connection-grid">
                {connections.map((connection) => (
                  <article key={connection.id} className="provider-connection-card">
                    <div className="provider-connection-head">
                      <div className="row" style={{ gap: 10, minWidth: 0 }}>
                        <BrandTile brandId={connection.brandId} name={connection.brandName} />
                        <div style={{ minWidth: 0 }}>
                          <div className="cell-title">{connection.name}</div>
                          <div className="cell-sub">
                            {connection.displayName} · {endpointHost(connection.baseUrl)}
                          </div>
                        </div>
                      </div>
                      <div className="provider-badge-row">
                        <Badge tone={connection.status === "active" ? "success" : "warning"}>
                          {connection.status === "active" ? "Active" : "Disabled"}
                        </Badge>
                        {connection.isDefault ? <Badge tone="accent">Default</Badge> : null}
                        {connection.legacyManaged ? <Badge tone="neutral">Legacy</Badge> : null}
                      </div>
                    </div>
                    <div className="kv-list provider-connection-meta">
                      <div className="kv-row">
                        <span className="kv-key">Default model</span>
                        <span className="kv-val mono">{connection.defaultModel ?? "—"}</span>
                      </div>
                      <div className="kv-row">
                        <span className="kv-key">Credential</span>
                        <span className="kv-val">
                          {connection.hasSecretReference
                            ? `Secret reference · v${connection.credentialVersion}`
                            : connection.hasApiKey
                              ? `Encrypted key stored · v${connection.credentialVersion}`
                              : `Keyless · v${connection.credentialVersion}`}
                        </span>
                      </div>
                      {Object.keys(connection.settings).length > 0 ? (
                        <div className="kv-row">
                          <span className="kv-key">Settings</span>
                          <span className="kv-val">
                            {Object.entries(connection.settings)
                              .map(([key, value]) => `${key}: ${value}`)
                              .join(" · ")}
                          </span>
                        </div>
                      ) : null}
                    </div>
                    {connection.reviewReason ? (
                      <div className="callout callout-warning" style={{ marginTop: 10 }}>
                        <AlertTriangle size={15} />
                        <div>
                          Flagged for review ({connection.reviewReason}). Confirm the endpoint and rotate the credential
                          if needed.
                        </div>
                      </div>
                    ) : null}
                    {cardStatus[connection.id] ? (
                      <div
                        className={`callout ${cardStatus[connection.id]!.tone === "success" ? "callout-info" : "callout-warning"}`}
                        role="status"
                        style={{ marginTop: 10 }}
                      >
                        {cardStatus[connection.id]!.tone === "success" ? <CheckCircle2 size={15} /> : <AlertTriangle size={15} />}
                        <div>{cardStatus[connection.id]!.message}</div>
                      </div>
                    ) : null}
                    {canManageProviders ? (
                      <div className="row wrap provider-connection-actions">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void runCardTest(connection)}
                          disabled={testingId === connection.id}
                        >
                          <RefreshCw size={13} /> {testingId === connection.id ? "Testing…" : "Test"}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setFormDialog({ kind: "edit", connectionId: connection.id })}
                        >
                          <Pencil size={13} /> Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => setOtherDialog({ kind: "rotate", connectionId: connection.id })}
                        >
                          <KeyRound size={13} /> Rotate key
                        </Button>
                        {!connection.isDefault && connection.status === "active" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setOtherDialog({ kind: "default" })}
                          >
                            <Star size={13} /> Set default
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openActionDialog(connection.status === "active" ? "disable" : "enable", connection)}
                        >
                          <Power size={13} /> {connection.status === "active" ? "Disable" : "Enable"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openActionDialog("delete", connection)}
                        >
                          <Trash2 size={13} /> Disconnect
                        </Button>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            </>}
          </section>
          {runtimeMode === "live" ? (
            <PlatformInferenceCard
              connections={connections}
              canManageServer={isAdmin}
              onChanged={refreshAll}
            />
          ) : null}
          <Modal open={pickerOpen && canManageProviders} title="Connect provider" onClose={closePicker} size="lg">
            <div className="provider-picker">
              <div className="search-field">
                <Search aria-hidden="true" />
                <input
                  className="search-input"
                  role="combobox"
                  aria-label="Search provider catalogue"
                  aria-expanded={pickerOpen}
                  aria-controls={pickerOpen ? providerListId : undefined}
                  aria-autocomplete="list"
                  aria-activedescendant={pickerOpen && activeIndex >= 0 ? providerListId + activeIndex : undefined}
                  name="provider-catalogue-search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  type="search"
                  placeholder="Search providers"
                  value={catalogueSearch}
                  ref={pickerInput}
                  onChange={(event) => {
                    const value = event.currentTarget.value;
                    setCatalogueSearch(/^\s*https?:\/\//i.test(value) ? "" : value);
                    setHighlight(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) return;
                    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                      event.preventDefault();
                      const count = filteredBrands.length;
                      const down = event.key === "ArrowDown";
                      if (count) setHighlight((activeIndex + (down ? 1 : -1) + count) % count);
                    }
                    if (event.key === "Enter" && pickerOpen) {
                      event.preventDefault();
                      if (canManageProviders && filteredBrands[activeIndex]) openFormForBrand(filteredBrands[activeIndex]);
                    }
                  }}
                />
              </div>
              <div id={providerListId} role="listbox" aria-label="Providers" className="provider-picker-grid">
                {filteredBrands.length === 0 ? (
                  <div role="status" className="provider-picker-empty muted">No matching providers</div>
                ) : null}
                {filteredBrands.map((brand, index) => (
                  <div
                    key={brand.id}
                    id={providerListId + index}
                    role="option"
                    aria-selected={index === activeIndex}
                    aria-disabled={!canManageProviders}
                    className="provider-pick-card"
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setHighlight(index)}
                    onClick={() => canManageProviders && openFormForBrand(brand)}
                  >
                    <ProviderIcon brandId={brand.id} name={brand.name} size={24} />
                    <span className="provider-pick-name">{brand.name}</span>
                  </div>
                ))}
              </div>
            </div>
          </Modal>
        </>
      )}

      {formDialog ? (
        <ConnectionFormDialog
          key={formDialog.kind === "edit" ? `edit:${formDialog.connectionId}` : `connect:${formDialog.brandId}:${formDialog.presetId}`}
          mode={formDialog.kind}
          brand={brandsById.get(formDialog.kind === "connect" ? formDialog.brandId : formConnection?.brandId ?? "")}
          presets={
            formDialog.kind === "connect"
              ? (brandsById
                  .get(formDialog.brandId)
                  ?.presetIds.map((id) => presetById.get(id))
                  .filter((preset): preset is ProviderCataloguePreset => Boolean(preset)) ?? [])
              : formConnection
                ? [presetById.get(formConnection.presetId)].filter(
                    (preset): preset is ProviderCataloguePreset => Boolean(preset),
                  )
                : []
          }
          initialPresetId={formDialog.kind === "connect" ? formDialog.presetId : formConnection?.presetId ?? ""}
          connection={formConnection ?? null}
          existingNames={connections.map((connection) => connection.name)}
          hasDefaultBinding={Boolean(defaultBinding)}
          localEndpointsApproved={localEndpointsApproved}
          onClose={() => setFormDialog(null)}
          onSubmit={handleFormSubmit}
        />
      ) : null}

      {rotateConnection ? (
        <RotateKeyDialog
          connection={rotateConnection}
          onClose={() => setOtherDialog(null)}
          onSubmit={(apiKey) => rotateConnectionKey(rotateConnection, apiKey)}
        />
      ) : null}

      {otherDialog?.kind === "default" ? (
        <SetDefaultDialog
          runtimeMode={runtimeMode}
          initialConnectionId={initialDefaultConnectionId}
          initialModel={initialDefaultModel}
          defaultBinding={defaultBinding}
          onClose={() => setOtherDialog(null)}
          onSubmit={saveDefaultBinding}
        />
      ) : null}

      {otherDialog?.kind === "action" && actionConnection ? (
        <ConnectionActionDialog
          action={otherDialog.action}
          connection={actionConnection}
          dependencies={actionDependencies}
          dependenciesLoading={actionDependenciesLoading}
          dependenciesError={actionDependenciesError}
          busy={actionBusy}
          error={actionError}
          onClose={() => {
            if (actionBusy) return;
            setOtherDialog(null);
          }}
          onConfirm={() => void confirmAction(otherDialog.action, actionConnection)}
        />
      ) : null}

      <WebSearchSection canManage={canManageWebSearch} runtimeMode={runtimeMode} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Rotate, default, and lifecycle dialogs
// ---------------------------------------------------------------------------

function RotateKeyDialog({
  connection,
  onClose,
  onSubmit,
}: {
  connection: ProviderConnection;
  onClose: () => void;
  onSubmit: (apiKey: string) => Promise<void>;
}) {
  const [apiKey, setApiKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    if (!apiKey.trim()) {
      setError("Enter the new API key.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(apiKey.trim());
      setApiKey("");
    } catch (err) {
      const code = providerErrorCode(err);
      setError(`${providerErrorMessage(err)}${code ? ` (${code})` : ""}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title={`Rotate API key — ${connection.name}`}
      description="The new key is encrypted server-side and replaces the old credential without republishing agents."
      onClose={() => {
        if (!busy) {
          setApiKey("");
          onClose();
        }
      }}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setApiKey("");
              onClose();
            }}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy}>
            {busy ? "Rotating…" : "Rotate key"}
          </Button>
        </>
      }
    >
      <PasswordField
        key={connection.id}
        id="provider-rotate-key"
        label="New API key"
        value={apiKey}
        onChange={(value) => {
          setApiKey(value);
          if (error) setError(null);
        }}
        autoComplete="off"
        placeholder="Paste the new provider API key"
        hint="The current key stays active until you save this rotation."
      />
      {error ? (
        <div className="callout callout-warning" role="alert" style={{ marginTop: 10 }}>
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}
    </Modal>
  );
}

function SetDefaultDialog({
  runtimeMode,
  initialConnectionId,
  initialModel,
  defaultBinding,
  onClose,
  onSubmit,
}: {
  runtimeMode: "fixture" | "live";
  initialConnectionId: string;
  initialModel: string;
  defaultBinding: ProviderDefaultBinding | null;
  onClose: () => void;
  onSubmit: (connectionId: string, model: string) => Promise<void>;
}) {
  const [value, setValue] = useState<{ connectionId?: string | null; model: string }>({
    connectionId: initialConnectionId,
    model: initialModel,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    if (busy) return;
    if (!value.connectionId) {
      setError("Select a provider.");
      return;
    }
    if (!value.model.trim()) {
      setError("Select or enter a model.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(value.connectionId, value.model.trim());
    } catch (err) {
      const code = providerErrorCode(err);
      setError(`${providerErrorMessage(err)}${code ? ` (${code})` : ""}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      title="Change workspace default"
      description="Preselected for new drafts. Published agents keep their own bindings."
      onClose={() => {
        if (!busy) onClose();
      }}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save default"}
          </Button>
        </>
      }
    >
      {defaultBinding ? (
        <p className="field-hint" style={{ marginBottom: 10 }}>
          Current default: <span className="mono">{defaultBinding.model}</span> on {defaultBinding.connectionName}.
        </p>
      ) : null}
      <ModelBindingPicker
        value={value}
        onChange={(next) => {
          setValue(next);
          if (error) setError(null);
        }}
        runtimeMode={runtimeMode}
        disabled={busy}
      />
      {error ? (
        <div className="callout callout-warning" role="alert" style={{ marginTop: 12 }}>
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      ) : null}
    </Modal>
  );
}

function ConnectionActionDialog({
  action,
  connection,
  dependencies,
  dependenciesLoading,
  dependenciesError,
  busy,
  error,
  onClose,
  onConfirm,
}: {
  action: "disable" | "enable" | "delete";
  connection: ProviderConnection;
  dependencies: ProviderConnectionDependencies | null;
  dependenciesLoading: boolean;
  dependenciesError: string | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const blockedDelete = action === "delete" && Boolean(
    dependencies && (dependencies.inUse || dependencies.defaultBinding),
  );
  const hasAffectedWork = Boolean(
    dependencies &&
      (dependencies.drafts.length > 0 ||
        dependencies.versions.length > 0 ||
        dependencies.deployments.length > 0 ||
        dependencies.queuedRuns > 0),
  );
  const draftGroups = new Map<string, number>();
  for (const draft of dependencies?.drafts ?? []) {
    draftGroups.set(draft.agentName, (draftGroups.get(draft.agentName) ?? 0) + 1);
  }
  const versionGroups = new Map<string, { count: number; latest: number }>();
  for (const version of dependencies?.versions ?? []) {
    const existing = versionGroups.get(version.agentName);
    versionGroups.set(version.agentName, {
      count: (existing?.count ?? 0) + 1,
      latest: Math.max(existing?.latest ?? 0, version.version),
    });
  }
  const affectedRows = [
    ...[...draftGroups.entries()].map(([agentName, count]) => ({
      key: `draft:${agentName}`,
      label: `Draft · ${agentName}${count > 1 ? ` ×${count}` : ""}`,
    })),
    ...[...versionGroups.entries()].map(([agentName, group]) => ({
      key: `version:${agentName}`,
      label: `${agentName} · ${group.count > 1 ? `${group.count} published versions` : `v${group.latest}`}`,
    })),
  ].slice(0, 8);
  const title =
    action === "delete"
      ? `Disconnect ${connection.name}?`
      : action === "disable"
        ? `Disable ${connection.name}?`
        : `Enable ${connection.name}?`;
  const description =
    action === "delete"
      ? "This removes the connection and its encrypted credential."
      : action === "disable"
        ? "Disabled connections cannot be used by agents until re-enabled or rebound."
        : "Re-enabling restores this connection for exactly the agents bound to it.";
  return (
    <Modal
      open
      title={title}
      description={description}
      onClose={onClose}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {action !== "enable" ? (
            <Button
              variant={action === "delete" ? "danger" : "primary"}
              onClick={onConfirm}
              disabled={busy || dependenciesLoading || blockedDelete}
            >
              {busy ? "Working…" : action === "delete" ? "Disconnect" : "Disable connection"}
            </Button>
          ) : (
            <Button variant="primary" onClick={onConfirm} disabled={busy}>
              {busy ? "Working…" : "Enable connection"}
            </Button>
          )}
        </>
      }
    >
      {action !== "enable" ? (
        <div className="stack" style={{ gap: 10 }}>
          {dependenciesLoading ? (
            <p className="muted" role="status" style={{ fontSize: 12.5 }}>
              Checking affected drafts, versions, deployments and queued work…
            </p>
          ) : dependenciesError ? (
            <div className="callout callout-warning" role="alert">
              <AlertTriangle size={16} />
              <div>Dependencies could not be inspected: {dependenciesError}. The server still protects in-use connections.</div>
            </div>
          ) : dependencies ? (
            <>
              {action === "delete" && (dependencies.defaultBinding || hasAffectedWork) ? (
                <div className="callout callout-warning">
                  <AlertTriangle size={16} />
                  <div>
                    {dependencies.defaultBinding && hasAffectedWork
                      ? "This is the workspace default and is used by the items below. Choose another default and reassign them before disconnecting."
                      : dependencies.defaultBinding
                        ? "This is the workspace default. Choose another default before disconnecting."
                        : "Reassign the affected items below before disconnecting."}
                  </div>
                </div>
              ) : null}
              {action === "disable" && hasAffectedWork ? (
                <div className="callout callout-warning">
                  <AlertTriangle size={16} />
                  <div>
                    Disabling blocks the items below until this connection is re-enabled or they are rebound.
                  </div>
                </div>
              ) : null}
              {hasAffectedWork ? (
                <>
                  <div className="provider-dependency-summary">
                    {dependencies.drafts.length > 0 ? (
                      <Badge tone="warning">
                        {dependencies.drafts.length} draft{dependencies.drafts.length === 1 ? "" : "s"}
                      </Badge>
                    ) : null}
                    {dependencies.versions.length > 0 ? (
                      <Badge tone="warning">
                        {dependencies.versions.length} published version{dependencies.versions.length === 1 ? "" : "s"}
                      </Badge>
                    ) : null}
                    {dependencies.deployments.length > 0 ? (
                      <Badge tone="warning">
                        {dependencies.deployments.length} deployment{dependencies.deployments.length === 1 ? "" : "s"}
                      </Badge>
                    ) : null}
                    {dependencies.queuedRuns > 0 ? (
                      <Badge tone="warning">{dependencies.queuedRuns} queued/running</Badge>
                    ) : null}
                  </div>
                  {affectedRows.length > 0 ? (
                    <div className="provider-dependency-list">
                      {affectedRows.map((row) => (
                        <div key={row.key} className="cell-sub">
                          {row.label}
                        </div>
                      ))}
                      {draftGroups.size + versionGroups.size > affectedRows.length ? (
                        <div className="cell-sub">…and more</div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}
          {error ? (
            <div className="callout callout-warning" role="alert">
              <AlertTriangle size={16} />
              <div>{error}</div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="muted" style={{ fontSize: 12.5 }}>
          This restores {connection.name} ({connection.displayName}) with its stored credential and endpoint.
        </p>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Legacy default-only provider dialog (old Agent Server compatibility)
// ---------------------------------------------------------------------------

function LegacyProviderDialog({
  presets,
  currentProvider,
  currentBaseUrl,
  currentModel,
  onClose,
  onSaved,
}: {
  presets: LegacyProviderSummary["presets"];
  currentProvider: string | null;
  currentBaseUrl: string;
  currentModel: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [providerId, setProviderId] = useState(currentProvider ?? presets[0]?.id ?? "openai");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(currentProvider ? currentBaseUrl : "");
  const [model, setModel] = useState(currentModel);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState<"test" | "save" | null>(null);
  const preset = presets.find((entry) => entry.id === providerId);
  const effectiveBaseUrl = baseUrl.trim() || preset?.defaultBaseUrl || "";
  const runTest = async () => {
    if (busy) return;
    setBusy("test");
    setError(null);
    setStatus("Testing connection…");
    try {
      const result = await apiV1<{ ok?: boolean; models?: number; latencyMs?: number }>(
        "POST",
        "/v1/providers/test",
        {
          provider: providerId,
          ...(effectiveBaseUrl ? { baseUrl: effectiveBaseUrl } : {}),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        },
      );
      setStatus(`Connection verified · ${Number(result.models ?? 0)} models.`);
    } catch (err) {
      setStatus(null);
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const save = async () => {
    if (busy) return;
    if (!providerId) {
      setError("Select a provider.");
      return;
    }
    if (!preset?.apiKeyOptional && !apiKey.trim()) {
      setError("Paste the provider API key.");
      return;
    }
    setBusy("save");
    setError(null);
    try {
      await apiV1("PUT", "/v1/providers", {
        provider: providerId,
        ...(effectiveBaseUrl ? { baseUrl: effectiveBaseUrl } : {}),
        ...(model.trim() ? { model: model.trim() } : {}),
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setApiKey("");
      await onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal
      open
      title={currentProvider ? "Replace legacy provider" : "Connect legacy provider"}
      description="This server supports one default provider through the legacy API. Raw keys are never returned to the browser."
      onClose={() => {
        if (!busy) {
          setApiKey("");
          onClose();
        }
      }}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setApiKey("");
              onClose();
            }}
            disabled={Boolean(busy)}
          >
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => void runTest()} disabled={Boolean(busy)}>
            {busy === "test" ? "Testing…" : "Test connection"}
          </Button>
          <Button variant="primary" onClick={() => void save()} disabled={Boolean(busy)}>
            {busy === "save" ? "Saving…" : "Save provider"}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        <Field label="Provider">
          <select
            className="select-input"
            aria-label="Provider"
            value={providerId}
            onChange={(event) => {
              setProviderId(event.target.value);
              setApiKey("");
              setBaseUrl("");
              setError(null);
            }}
            disabled={Boolean(busy)}
          >
            {presets.map((entry) => (
              <option key={entry.id} value={entry.id}>{entry.name}</option>
            ))}
          </select>
        </Field>
        <PasswordField
          key={providerId}
          id="legacy-provider-api-key"
          label="API key"
          value={apiKey}
          onChange={(value) => {
            setApiKey(value);
            if (error) setError(null);
          }}
          autoComplete="off"
          placeholder={currentProvider ? "Enter a new key to replace the saved one" : "Paste the provider API key"}
          hint="An omitted key is only reused for the same provider and endpoint."
        />
        <Field label="Base URL" optional hint="Only needed for a self-hosted or compatible endpoint.">
          <input
            className="text-input"
            aria-label="Base URL"
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={preset?.defaultBaseUrl || "https://api.openai.com/v1"}
            disabled={Boolean(busy)}
          />
        </Field>
        <Field label="Default model" optional hint="Preserved when omitted.">
          <input
            className="text-input"
            aria-label="Default model"
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="e.g. gpt-4.1-mini"
            disabled={Boolean(busy)}
          />
        </Field>
        {status ? <p className="field-hint" role="status">{status}</p> : null}
        {error ? (
          <div className="callout callout-warning" role="alert">
            <AlertTriangle size={16} />
            <div>{error}</div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Web search provider (kept on the Providers tab)
// ---------------------------------------------------------------------------

function WebSearchSection({ canManage, runtimeMode }: { canManage: boolean; runtimeMode: "fixture" | "live" }) {
  const { pushToast } = useAgentsUi();
  const [webSearch, setWebSearch] = useState<{
    provider: string;
    enabled: boolean;
    providers: Array<{ id: string; name: string; hasApiKey?: boolean }>;
  } | null>(null);
  const [webProvider, setWebProvider] = useState("tavily");
  const [webEnabled, setWebEnabled] = useState(false);
  const [webApiKey, setWebApiKey] = useState("");
  const [webEditing, setWebEditing] = useState(false);
  const [webReplacingKey, setWebReplacingKey] = useState(false);
  const [webBusy, setWebBusy] = useState<null | "save" | "test" | "toggle">(null);
  const [webStatus, setWebStatus] = useState("");
  const [webError, setWebError] = useState<string | null>(null);

  useEffect(() => {
    if (runtimeMode !== "live" || !canManage) return;
    let cancelled = false;
    void apiV1<{
      provider?: string;
      enabled?: boolean;
      providers?: Array<{ id: string; name: string; hasApiKey?: boolean }>;
    }>("GET", "/v1/web-search")
      .then((payload) => {
        if (cancelled) return;
        setWebSearch({
          provider: payload.provider ?? "tavily",
          enabled: Boolean(payload.enabled),
          providers: payload.providers ?? [],
        });
        setWebProvider(payload.provider ?? "tavily");
        setWebEnabled(Boolean(payload.enabled));
        setWebEditing(false);
        setWebReplacingKey(false);
        setWebError(null);
      })
      .catch((error) => {
        if (!cancelled) setWebError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, runtimeMode]);

  if (runtimeMode !== "live") return null;

  const savedProvider = webSearch?.providers.find((provider) => provider.id === webSearch.provider);
  const selectedProvider = webSearch?.providers.find((provider) => provider.id === webProvider);
  const hasSavedCredential = Boolean(savedProvider?.hasApiKey);
  const selectedHasSavedKey = Boolean(selectedProvider?.hasApiKey);
  const isBusy = webBusy !== null;
  const showSummary = Boolean(webSearch && hasSavedCredential && !webEditing);
  const needsKey = !selectedHasSavedKey || webReplacingKey;
  const canSave = !isBusy && (!needsKey || webApiKey.trim().length > 0);
  const canTest = !isBusy && (!needsKey || webApiKey.trim().length > 0);

  const startEditing = (replaceKey = false) => {
    if (!webSearch) return;
    setWebProvider(webSearch.provider);
    setWebEnabled(webSearch.enabled);
    setWebApiKey("");
    setWebReplacingKey(replaceKey && Boolean(savedProvider?.hasApiKey));
    setWebEditing(true);
    setWebStatus("");
    setWebError(null);
  };

  const cancelEditing = () => {
    if (!webSearch) return;
    setWebProvider(webSearch.provider);
    setWebEnabled(webSearch.enabled);
    setWebApiKey("");
    setWebReplacingKey(false);
    setWebEditing(false);
    setWebStatus("");
    setWebError(null);
  };

  const handleProviderChange = (nextProvider: string) => {
    setWebProvider(nextProvider);
    setWebApiKey("");
    setWebReplacingKey(false);
    setWebStatus("");
    if (webError) setWebError(null);
  };

  const saveWebSearch = async () => {
    if (!webSearch || isBusy || !canSave) return;
    setWebBusy("save");
    setWebError(null);
    setWebStatus("");
    try {
      const payload = await apiV1<{
        provider?: string;
        enabled?: boolean;
        providers?: Array<{ id: string; name: string; hasApiKey?: boolean }>;
      }>("PUT", "/v1/web-search", {
        provider: webProvider,
        enabled: webEnabled,
        ...(webApiKey.trim() ? { apiKey: webApiKey.trim() } : {}),
      });
      setWebSearch({
        provider: payload.provider ?? webProvider,
        enabled: Boolean(payload.enabled),
        providers: payload.providers ?? webSearch.providers,
      });
      setWebProvider(payload.provider ?? webProvider);
      setWebEnabled(Boolean(payload.enabled));
      setWebApiKey("");
      setWebReplacingKey(false);
      setWebEditing(false);
      pushToast("Web search saved.");
    } catch (error) {
      setWebError(errorMessage(error));
    } finally {
      setWebBusy(null);
    }
  };

  const testWebSearch = async (provider = webProvider, apiKey = webApiKey) => {
    if (isBusy) return;
    setWebBusy("test");
    setWebError(null);
    setWebStatus("Testing…");
    try {
      const result = await apiV1<{ resultCount?: number }>("POST", "/v1/web-search/test", {
        provider,
        ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      const count = Number(result.resultCount ?? 0);
      setWebStatus(`Connected · ${count} result${count === 1 ? "" : "s"}`);
    } catch (error) {
      setWebStatus("");
      setWebError(errorMessage(error));
    } finally {
      setWebBusy(null);
    }
  };

  const toggleWebSearch = async () => {
    if (!webSearch || isBusy || !hasSavedCredential) return;
    setWebBusy("toggle");
    setWebError(null);
    setWebStatus("");
    try {
      const payload = await apiV1<{
        provider?: string;
        enabled?: boolean;
        providers?: Array<{ id: string; name: string; hasApiKey?: boolean }>;
      }>("PUT", "/v1/web-search", {
        provider: webSearch.provider,
        enabled: !webSearch.enabled,
      });
      setWebSearch({
        provider: payload.provider ?? webSearch.provider,
        enabled: Boolean(payload.enabled),
        providers: payload.providers ?? webSearch.providers,
      });
      setWebEnabled(Boolean(payload.enabled));
      pushToast(payload.enabled ? "Web search enabled." : "Web search disabled.");
    } catch (error) {
      setWebError(errorMessage(error));
    } finally {
      setWebBusy(null);
    }
  };

  if (!canManage) return null;
  return (
    <section className="card card-pad">
      <div className="card-head" style={{ alignItems: "flex-start" }}>
        <div>
          <h2 className="card-title">Web search</h2>
          <div className="card-subtitle">Give agents live web results and page fetch.</div>
        </div>
        {webSearch ? (
          hasSavedCredential ? (
            <Badge tone={webSearch.enabled ? "success" : "warning"}>
              {webSearch.enabled ? "Connected" : "Disabled"}
            </Badge>
          ) : (
            <Badge tone="neutral">Not connected</Badge>
          )
        ) : null}
      </div>
      {!webSearch ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          {webError ? `Web search unavailable: ${webError}` : "Loading…"}
        </p>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {webError ? (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <div>{webError}</div>
            </div>
          ) : null}
          {webStatus && webStatus !== "Testing…" ? (
            <div className="callout callout-success" role="status">
              <CheckCircle2 size={16} />
              <div>{webStatus}</div>
            </div>
          ) : null}
          {showSummary ? (
            <div className="provider-connection-card">
              <div className="provider-connection-head">
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <span className="web-search-provider-icon" aria-hidden="true">
                    <Search size={18} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="cell-title">{savedProvider?.name ?? webSearch.provider}</div>
                    <div className="cell-sub">Web search provider</div>
                  </div>
                </div>
                <div className="provider-badge-row">
                  <Badge tone={webSearch.enabled ? "success" : "warning"}>
                    {webSearch.enabled ? "Enabled" : "Disabled"}
                  </Badge>
                  <Badge tone="success">
                    <CheckCircle2 size={11} /> API key saved
                  </Badge>
                </div>
              </div>
              <div className="kv-list provider-connection-meta">
                <div className="kv-row">
                  <span className="kv-key">API key</span>
                  <span className="kv-val">
                    <span className="mono" aria-label="Saved API key">••••••••••••••••</span>
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Available to agents</span>
                  <span className="kv-val">{webSearch.enabled ? "Yes" : "No"}</span>
                </div>
              </div>
              <div className="row wrap provider-connection-actions">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void testWebSearch(webSearch.provider, "")}
                  disabled={isBusy}
                >
                  <RefreshCw size={13} /> {webBusy === "test" ? "Testing…" : "Test connection"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => startEditing(true)}
                  disabled={isBusy}
                >
                  <Pencil size={13} /> Replace key
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void toggleWebSearch()}
                  disabled={isBusy}
                >
                  <Power size={13} />{" "}
                  {webBusy === "toggle" ? "Updating…" : webSearch.enabled ? "Disable" : "Enable"}
                </Button>
              </div>
            </div>
          ) : (
            <>
              <div className="section-grid">
                <Field label="Provider">
                  <select
                    className="select-input"
                    style={{ width: "100%" }}
                    value={webProvider}
                    onChange={(event) => handleProviderChange(event.target.value)}
                    disabled={isBusy}
                  >
                    {webSearch.providers.map((provider) => (
                      <option key={provider.id} value={provider.id}>
                        {provider.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="field">
                  <span className="field-label">Status</span>
                  <label className="row" style={{ gap: 8, paddingTop: 8, fontSize: 13, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={webEnabled}
                      onChange={(event) => setWebEnabled(event.target.checked)}
                      disabled={isBusy}
                    />
                    Enabled
                  </label>
                </div>
              </div>
              {selectedHasSavedKey && !webReplacingKey ? (
                <div className="muted-box row-between wrap" style={{ gap: 10 }}>
                  <div className="row" style={{ gap: 8, minWidth: 0 }}>
                    <KeyRound size={15} />
                    <div>
                      <div className="cell-title">API key saved</div>
                      <div className="cell-sub">
                        You can save other changes without replacing it.
                      </div>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setWebReplacingKey(true)}
                    disabled={isBusy}
                  >
                    <Pencil size={13} /> Replace key
                  </Button>
                </div>
              ) : (
                <PasswordField
                  key={`web-search-${webProvider}-${webReplacingKey ? "replace" : "new"}`}
                  id="web-search-api-key"
                  label="API key"
                  value={webApiKey}
                  onChange={(value) => {
                    setWebApiKey(value);
                    if (webError) setWebError(null);
                  }}
                  autoComplete="off"
                  placeholder={
                    selectedHasSavedKey
                      ? "Enter a new key to replace the saved key"
                      : `Paste ${selectedProvider?.name ?? "provider"} API key`
                  }
                />
              )}
              <div className="row wrap">
                <Button variant="primary" onClick={() => void saveWebSearch()} disabled={!canSave}>
                  {webBusy === "save" ? "Saving…" : webEditing ? "Save changes" : "Save & connect"}
                </Button>
                <Button variant="secondary" onClick={() => void testWebSearch()} disabled={!canTest}>
                  <RefreshCw size={13} /> {webBusy === "test" ? "Testing…" : "Test connection"}
                </Button>
                {webEditing ? (
                  <Button variant="ghost" onClick={cancelEditing} disabled={isBusy}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
