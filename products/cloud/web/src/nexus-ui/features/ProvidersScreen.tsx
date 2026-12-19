import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Star,
  Trash2,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { Badge, Button, EmptyState, Field, Modal, PasswordField } from "../primitives";
import {
  capabilityLabel,
  clearProviderModelCache,
  createProviderConnection,
  deleteProviderConnection,
  endpointHost,
  fetchLegacyProviders,
  fetchProviderCapabilities,
  fetchProviderConnectionDependencies,
  fetchProviderConnections,
  findCataloguePreset,
  formatContextLength,
  providerErrorCode,
  providerErrorMessage,
  providerErrorStatus,
  retestProviderConnection,
  rotateProviderConnectionKey,
  setDefaultProviderBinding,
  setProviderConnectionStatus,
  testProviderConnection,
  updateProviderConnection,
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

export function ProvidersPanel() {
  const { role, pushToast, runtimeMode, isAdmin, navigate } = useAgentsUi();
  const epoch = useTransportEpoch();
  const canManage = runtimeMode === "fixture" ? role !== "member" : isAdmin;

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
  }, [epoch, reloadTick, runtimeMode]);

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
  }, [catalogue, catalogueSearch]);

  const refreshAll = () => setReloadTick((value) => value + 1);

  const openFormForBrand = (brand: ProviderCatalogueBrand) => {
    if (!canManage) {
      pushToast("Only workspace admins can connect model providers.", "info");
      return;
    }
    const primary = brand.primaryPresetId;
    setFormDialog({ kind: "connect", brandId: brand.id, presetId: primary });
  };

  const handleFormSubmit = async (payload: {
    kind: "connect" | "edit";
    connectionId?: string;
    name: string;
    presetId: string;
    baseUrl: string;
    apiKey: string;
    settings: Record<string, string>;
    model?: string;
    idempotencyKey?: string;
  }): Promise<void> => {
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
      const input = {
        name: payload.name,
        presetId: payload.presetId,
        ...(payload.baseUrl.trim() ? { baseUrl: payload.baseUrl.trim() } : {}),
        ...(payload.apiKey.trim() ? { apiKey: payload.apiKey.trim() } : {}),
        ...(Object.keys(payload.settings).length ? { settings: payload.settings } : {}),
        ...(payload.model?.trim()
          ? { model: payload.model.trim(), setDefault: !defaultBinding }
          : {}),
      };
      await createProviderConnection(input, payload.idempotencyKey);
      clearProviderModelCache();
      pushToast(`${payload.name} connected. Agents can now select its models.`);
    } else if (payload.connectionId) {
      const existing = connections.find((entry) => entry.id === payload.connectionId);
      await updateProviderConnection(payload.connectionId, {
        name: payload.name,
        baseUrl: payload.baseUrl,
        ...(payload.apiKey.trim() ? { apiKey: payload.apiKey.trim() } : {}),
        settings: payload.settings,
        ...(existing ? { version: existing.version } : {}),
      });
      clearProviderModelCache(payload.connectionId);
      pushToast(`${payload.name} updated.`);
    }
    setFormDialog(null);
    refreshAll();
  };

  const runCardTest = async (connection: ProviderConnection) => {
    if (!canManage) return;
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
        <WebSearchSection canManage={canManage} runtimeMode={runtimeMode} />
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
            {!canManage ? (
              <div className="callout callout-info" style={{ marginBottom: 14 }}>
                <ShieldCheck size={16} />
                <div>Only workspace admins can add or replace the legacy provider key.</div>
              </div>
            ) : null}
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
                    disabled={!canManage}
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
            <div className="row-between wrap" style={{ alignItems: "flex-start", marginBottom: 14 }}>
              <div>
                <h2 className="card-title">Model providers</h2>
                <p className="card-subtitle">
                  Connect multiple provider accounts or endpoints on this server. Keys stay encrypted server-side;
                  agents select a connection and model without ever seeing a key.
                </p>
              </div>
              {canManage && activeConnections.length > 0 ? (
                <Button size="sm" variant="secondary" onClick={() => setOtherDialog({ kind: "default" })}>
                  <Star size={13} /> Change default
                </Button>
              ) : null}
            </div>

            {!canManage ? (
              <div className="callout callout-info" style={{ marginBottom: 14 }}>
                <ShieldCheck size={16} />
                <div>
                  Your current role can see active connections and their models, and select them in agent drafts. Only
                  workspace admins can connect, edit, rotate or remove credentials.
                </div>
              </div>
            ) : null}

            {defaultBinding ? (
              <div className="provider-default-banner">
                <Star size={15} aria-hidden="true" />
                <div>
                  <strong>Workspace default:</strong>{" "}
                  <span className="mono">{defaultBinding.model}</span> on {defaultBinding.connectionName}. New drafts
                  preselect this pair; published agents keep their own binding.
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
                  No workspace default connection/model is set. New drafts will not preselect a model.{" "}
                  {canManage ? (
                    <button type="button" className="chip-btn" onClick={() => setOtherDialog({ kind: "default" })}>
                      Set default
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {connections.length === 0 ? (
              <EmptyState
                icon={<Server size={20} />}
                title="No model providers connected"
                description={
                  canManage
                    ? "Choose a provider below to connect your first account or endpoint. Credentials never leave the server."
                    : "Ask a workspace admin to connect a model provider. You can then select its models in agent drafts."
                }
              />
            ) : (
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
                    {canManage ? (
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
            )}
          </section>

          <section className="card card-pad">
            <div className="card-head">
              <div>
                <h2 className="card-title">Provider catalogue</h2>
                <p className="card-subtitle">
                  {catalogue?.presets.length ?? 0} presets from this server. Grouped by brand; protocol variants stay
                  selectable, and new server presets appear here automatically.
                </p>
              </div>
            </div>
            {!localEndpointsApproved ? (
              <div className="callout callout-info" style={{ marginBottom: 12 }}>
                <ShieldCheck size={16} />
                <div>
                  Local and private endpoints require the Agent Server operator to enable{" "}
                  <span className="mono">PROVIDER_ALLOW_LOCAL_ENDPOINTS=true</span>. There, localhost means the Agent
                  Server machine, not this browser.
                </div>
              </div>
            ) : null}
            <div className="row wrap" style={{ marginBottom: 14 }}>
              <div className="search-field" style={{ maxWidth: 420 }}>
                <Search size={14} aria-hidden="true" />
                <input
                  className="search-input"
                  type="search"
                  name="provider-catalogue-search"
                  aria-label="Search provider catalogue"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  data-1p-ignore="true"
                  data-lpignore="true"
                  value={catalogueSearch}
                  onChange={(event) => setCatalogueSearch(event.target.value)}
                  placeholder="Search providers, variants or protocols…"
                />
              </div>
              <span className="cell-sub">
                {filteredBrands.length} of {catalogue?.brands.length ?? 0} providers
              </span>
            </div>
            {filteredBrands.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                No providers match “{catalogueSearch}”.
              </p>
            ) : (
              <div className="provider-catalogue-grid">
                {filteredBrands.map((brand) => {
                  const brandPresets = brand.presetIds
                    .map((id) => presetById.get(id))
                    .filter((preset): preset is ProviderCataloguePreset => Boolean(preset));
                  const primary = presetById.get(brand.primaryPresetId) ?? brandPresets[0];
                  if (!primary) return null;
                  const connectedCount = connections.filter((connection) => connection.brandId === brand.id).length;
                  return (
                    <article key={brand.id} className="provider-brand-card">
                      <div className="row" style={{ gap: 10, alignItems: "flex-start", minWidth: 0 }}>
                        <BrandTile brandId={brand.id} name={brand.name} />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div className="row-between" style={{ gap: 8, alignItems: "flex-start" }}>
                            <div className="cell-title">{brand.name}</div>
                            {connectedCount > 0 ? (
                              <Badge tone="success">{connectedCount} connected</Badge>
                            ) : null}
                          </div>
                          <p className="provider-brand-description">{brand.description || primary.description}</p>
                        </div>
                      </div>
                      <div className="provider-capability-row">
                        {brandPresets.map((preset) => (
                          <span key={preset.id} className="provider-variant-chip" title={preset.protocol}>
                            {preset.variantName || preset.protocol}
                          </span>
                        ))}
                        {primary.capabilities.known ? (
                          <>
                            <Badge tone="neutral">Tools: {capabilityLabel(primary.supportsTools)}</Badge>
                            <Badge tone="neutral">
                              Structured: {capabilityLabel(primary.supportsStructuredOutput)}
                            </Badge>
                          </>
                        ) : (
                          <Badge tone="neutral">Capabilities unknown</Badge>
                        )}
                        {primary.capabilities.contextWindow ? (
                          <Badge tone="neutral">{formatContextLength(primary.capabilities.contextWindow)}</Badge>
                        ) : null}
                        {primary.apiKeyOptional ? <Badge tone="info">Key optional</Badge> : null}
                      </div>
                      <div className="row wrap" style={{ marginTop: "auto" }}>
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={!canManage}
                          onClick={() => openFormForBrand(brand)}
                        >
                          <Plus size={13} /> Connect
                        </Button>
                        {brandPresets.length > 1 ? (
                          <span className="cell-sub">{brandPresets.length} protocol variants</span>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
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

      <WebSearchSection canManage={canManage} runtimeMode={runtimeMode} />
    </>
  );
}

// ---------------------------------------------------------------------------
// Connection create/edit dialog
// ---------------------------------------------------------------------------

function uniqueConnectionName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((name) => name.trim().toLowerCase()));
  if (!taken.has(base.trim().toLowerCase())) return base;
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base} ${index}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now().toString(36)}`;
}

function ConnectionFormDialog({
  mode,
  brand,
  presets,
  initialPresetId,
  connection,
  existingNames,
  hasDefaultBinding,
  localEndpointsApproved,
  onClose,
  onSubmit,
}: {
  mode: "connect" | "edit";
  brand?: ProviderCatalogueBrand;
  presets: ProviderCataloguePreset[];
  initialPresetId: string;
  connection: ProviderConnection | null;
  existingNames: string[];
  hasDefaultBinding: boolean;
  localEndpointsApproved: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    kind: "connect" | "edit";
    connectionId?: string;
    name: string;
    presetId: string;
    baseUrl: string;
    apiKey: string;
    settings: Record<string, string>;
    model?: string;
    idempotencyKey?: string;
  }) => Promise<void>;
}) {
  const idPrefix = useId();
  const idempotencyKey = useRef(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `pc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const initialPreset = presets.find((preset) => preset.id === initialPresetId) ?? presets[0];
  const [presetId, setPresetId] = useState(initialPreset?.id ?? initialPresetId);
  const preset = presets.find((entry) => entry.id === presetId) ?? initialPreset;
  const presetDefaultBase = preset?.defaultBaseUrl ?? "";
  const connectionBaseDiffers =
    mode === "edit" && connection ? connection.baseUrl !== presetDefaultBase : false;
  const initialSettings = connection?.settings ?? {};
  const [name, setName] = useState(
    mode === "edit" && connection
      ? connection.name
      : uniqueConnectionName(brand?.name ?? preset?.brandName ?? "Provider", existingNames),
  );
  const [baseUrl, setBaseUrl] = useState(mode === "edit" && connection ? connection.baseUrl : "");
  const [apiKey, setApiKey] = useState("");
  const [settings, setSettings] = useState<Record<string, string>>(initialSettings);
  const [model, setModel] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(preset?.isCustom || connectionBaseDiffers || Object.keys(initialSettings).length > 0),
  );
  const [testState, setTestState] = useState<
    | { status: "idle" }
    | { status: "testing" }
    | { status: "success"; result: ProviderConnectionTestResult }
    | { status: "error"; message: string }
  >({ status: "idle" });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setSetting = (key: string, value: string) => {
    setSettings((current) => {
      const next = { ...current };
      if (value.trim()) next[key] = value;
      else delete next[key];
      return next;
    });
  };

  const changePreset = (nextId: string) => {
    setPresetId(nextId);
    // Changing destination clears typed sensitive input.
    setApiKey("");
    setBaseUrl("");
    setSettings({});
    setTestState({ status: "idle" });
    setFormError(null);
    const nextPreset = presets.find((entry) => entry.id === nextId);
    setAdvancedOpen(Boolean(nextPreset?.isCustom));
  };

  const destinationChanged =
    mode === "edit" &&
    connection !== null &&
    preset !== undefined &&
    (presetId !== connection.presetId ||
      (baseUrl.trim() || presetDefaultBase) !== connection.baseUrl);

  const fields = preset?.configurableFields ?? [];
  const baseUrlField = fields.find((field) => field.key === "baseUrl");
  const apiKeyField = fields.find((field) => field.key === "apiKey");
  const extraFields = fields.filter((field) => field.key !== "baseUrl" && field.key !== "apiKey");
  const primaryExtraFields = extraFields.filter((field) => !field.advanced);
  const advancedExtraFields = extraFields.filter((field) => field.advanced);
  const effectiveBaseUrl = (baseUrl.trim() || presetDefaultBase).replace(/\/+$/, "");
  const isLocalOrCustom =
    Boolean(preset?.apiKeyOptional) ||
    Boolean(preset?.isCustom) ||
    /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(effectiveBaseUrl);

  const validate = (forSave: boolean): string | null => {
    if (forSave && !name.trim()) return "Connection name is required.";
    if (!preset) return "Select a provider.";
    if (baseUrlField?.required && !(baseUrl.trim() || presetDefaultBase)) {
      return "Endpoint URL is required for this provider.";
    }
    try {
      if (effectiveBaseUrl) new URL(effectiveBaseUrl);
    } catch {
      return "Endpoint URL must be a valid URL including http:// or https://.";
    }
    for (const field of extraFields) {
      if (field.required && !settings[field.key]?.trim()) {
        return `${field.label} is required.`;
      }
    }
    if (forSave) {
      const existingKey = mode === "edit" && Boolean(connection?.hasApiKey || connection?.hasSecretReference);
      if (baseUrlField?.required && !baseUrl.trim() && !presetDefaultBase) {
        return "Endpoint URL is required for this provider.";
      }
      if (!preset.apiKeyOptional && !apiKey.trim()) {
        if (!existingKey) return "Paste the provider API key.";
        if (destinationChanged) return "Enter a new API key because the provider or endpoint changed.";
      }
    }
    return null;
  };

  const runTest = async () => {
    const validation = validate(false);
    if (validation) {
      setTestState({ status: "error", message: validation });
      return;
    }
    if (!preset) return;
    setTestState({ status: "testing" });
    setFormError(null);
    const payloadSettings = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value),
    );
    const input = {
      ...(mode === "edit" && connection ? { connectionId: connection.id } : {}),
      presetId,
      ...(effectiveBaseUrl ? { baseUrl: effectiveBaseUrl } : {}),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(Object.keys(payloadSettings).length ? { settings: payloadSettings } : {}),
    };
    try {
      const result = await testProviderConnection(input);
      setTestState({ status: "success", result });
    } catch (error) {
      const code = providerErrorCode(error);
      setTestState({
        status: "error",
        message: `${providerErrorMessage(error)}${code ? ` (${code})` : ""}`,
      });
    }
  };

  const submit = async () => {
    if (saving) return;
    const validation = validate(true);
    if (validation) {
      setFormError(validation);
      return;
    }
    if (!preset) return;
    setSaving(true);
    setFormError(null);
    const payloadSettings = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value),
    );
    try {
      await onSubmit({
        kind: mode,
        ...(mode === "edit" && connection ? { connectionId: connection.id } : {}),
        name: name.trim(),
        presetId,
        baseUrl: effectiveBaseUrl,
        apiKey: apiKey.trim(),
        settings: payloadSettings,
        ...(mode === "connect" && !hasDefaultBinding && model.trim() ? { model: model.trim() } : {}),
        ...(mode === "connect" ? { idempotencyKey: idempotencyKey.current } : {}),
      });
    } catch (error) {
      const code = providerErrorCode(error);
      const status = providerErrorStatus(error);
      setFormError(
        `${providerErrorMessage(error)}${code ? ` (${code})` : ""}${status === 409 ? " Reload the connection before saving again." : ""}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const title = mode === "edit" ? `Edit ${connection?.name ?? "connection"}` : `Connect ${brand?.name ?? preset?.brandName ?? "provider"}`;
  const description =
    mode === "edit"
      ? "Update this connection without affecting other providers. Credentials stay encrypted on the server."
      : "Credentials are encrypted on the server and never returned to the browser.";

  return (
    <Modal
      open
      title={title}
      description={description}
      onClose={() => {
        if (!saving) onClose();
      }}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="secondary" onClick={() => void runTest()} disabled={saving || testState.status === "testing"}>
            {testState.status === "testing" ? "Testing…" : "Test connection"}
          </Button>
          <Button variant="primary" onClick={() => void submit()} disabled={saving}>
            {saving ? "Saving…" : mode === "edit" ? "Save changes" : "Connect provider"}
          </Button>
        </>
      }
    >
      <div className="stack" style={{ gap: 12 }}>
        {mode === "connect" && presets.length > 1 ? (
          <Field label="Protocol variant" hint="Each variant uses the same brand with a different wire protocol or adapter.">
            <select
              className="select-input"
              aria-label="Protocol variant"
              value={presetId}
              onChange={(event) => changePreset(event.target.value)}
              disabled={saving}
            >
              {presets.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.variantName || entry.displayName} — {entry.protocol}
                </option>
              ))}
            </select>
          </Field>
        ) : preset ? (
          <div className="row wrap" style={{ gap: 8 }}>
            <BrandTile brandId={preset.brandId} name={preset.brandName} size="sm" />
            <span className="cell-title">{preset.displayName}</span>
            <Badge tone="neutral">{preset.protocol}</Badge>
            {preset.apiKeyOptional ? <Badge tone="info">Key optional</Badge> : null}
            {preset.isCustom ? <Badge tone="info">Custom</Badge> : null}
          </div>
        ) : null}
        {mode === "connect" && preset ? (
          <div className="provider-capability-row">
            <Badge tone="neutral">Tools: {capabilityLabel(preset.supportsTools)}</Badge>
            <Badge tone="neutral">Structured: {capabilityLabel(preset.supportsStructuredOutput)}</Badge>
            {preset.capabilities.contextWindow ? (
              <Badge tone="neutral">{formatContextLength(preset.capabilities.contextWindow)}</Badge>
            ) : null}
          </div>
        ) : null}

        {isLocalOrCustom ? (
          <div className="callout callout-info">
            <ShieldCheck size={16} />
            <div>
              Local/private endpoints require operator approval (<span className="mono">PROVIDER_ALLOW_LOCAL_ENDPOINTS=true</span>)
              on the Agent Server. Localhost means the Agent Server machine, not your browser. Metadata destinations
              are always denied.
            </div>
          </div>
        ) : null}

        <Field label="Connection name" hint="Shown in agent model pickers to distinguish accounts or endpoints.">
          <input
            className="text-input"
            aria-label="Connection name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={brand?.name ?? "e.g. Production account"}
            autoFocus
            disabled={saving}
          />
        </Field>

        {primaryExtraFields.map((field) => renderExtraField(field, settings[field.key] ?? "", setSetting, `${idPrefix}-${field.key}`, saving, testState.status === "testing"))}

        {apiKeyField ? (
          <PasswordField
            key={`${presetId}-${connection?.id ?? "new"}-${apiKeyField.key}`}
            id={`${idPrefix}-api-key`}
            label={apiKeyField.label || "API key"}
            value={apiKey}
            onChange={(value) => {
              setApiKey(value);
              if (formError) setFormError(null);
            }}
            autoComplete="off"
            optional={preset?.apiKeyOptional}
            placeholder={
              mode === "edit" && connection?.hasApiKey
                ? destinationChanged
                  ? "Destination changed — enter a new key"
                  : "Saved key — leave blank to keep it"
                : mode === "edit" && connection?.hasSecretReference
                  ? "Saved secret reference — enter a new key to replace it"
                  : preset?.apiKeyOptional
                    ? "Optional for this provider"
                    : "Paste the provider API key"
            }
            hint={
              mode === "edit" && destinationChanged
                ? "Provider or endpoint changed. A fresh key or secret reference is required; the previous key stays with the old destination until saved."
                : "Raw keys are never returned to the browser. Leave blank while editing to keep the saved key for the same destination."
            }
          />
        ) : null}

        <div>
          <button
            type="button"
            className="chip-btn"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((value) => !value)}
          >
            {advancedOpen ? "Hide advanced options" : "Show advanced options"}
            {baseUrlField && !baseUrlField.required && !advancedOpen ? " (endpoint override)" : ""}
          </button>
        </div>
        {advancedOpen ? (
          <div className="stack" style={{ gap: 12 }}>
            {baseUrlField ? (
              <Field
                label={baseUrlField.label || "Endpoint URL"}
                optional={!baseUrlField.required && Boolean(preset?.defaultBaseUrl)}
                hint={
                  preset?.defaultBaseUrl
                    ? `Leave blank to use ${preset.defaultBaseUrl}.`
                    : baseUrlField.description
                }
                error={
                  baseUrlField.required && !baseUrl.trim() && !presetDefaultBase
                    ? baseUrlField.description ?? "Endpoint URL is required."
                    : undefined
                }
              >
                <input
                  className="text-input"
                  aria-label={baseUrlField.label || "Endpoint URL"}
                  value={baseUrl}
                  onChange={(event) => {
                    if (event.target.value !== baseUrl && apiKey) setApiKey("");
                    setBaseUrl(event.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={preset?.defaultBaseUrl || "https://gateway.example.com/v1"}
                  disabled={saving}
                />
              </Field>
            ) : null}
            {advancedExtraFields.map((field) =>
              renderExtraField(field, settings[field.key] ?? "", setSetting, `${idPrefix}-${field.key}`, saving, testState.status === "testing"),
            )}
            {preset?.discovery ? (
              <p className="field-hint">
                Model discovery: {preset.discovery.supported ? "available after saving" : "not supported; manual model IDs are accepted"}.
                Manual model IDs are always accepted.
              </p>
            ) : null}
          </div>
        ) : null}

        {mode === "connect" && !hasDefaultBinding ? (
          <Field
            label="Default model"
            optional
            hint="Setting a workspace default lets new agents preselect this connection and model. You can set it later under Change default."
          >
            <input
              className="text-input"
              aria-label="Default model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={preset?.apiKeyOptional ? "e.g. llama3.1:8b" : "e.g. gpt-4.1-mini"}
              disabled={saving}
            />
          </Field>
        ) : null}

        {testState.status === "success" ? (
          <div className="callout callout-info" role="status">
            <CheckCircle2 size={16} />
            <div>
              Connection verified · {testState.result.models} model{testState.result.models === 1 ? "" : "s"}
              {testState.result.truncated ? " (list truncated)" : ""} · {testState.result.latencyMs} ms. No billable
              inference prompt was sent.
            </div>
          </div>
        ) : testState.status === "error" ? (
          <div className="callout callout-warning" role="alert">
            <AlertTriangle size={16} />
            <div>{testState.message}</div>
          </div>
        ) : null}

        {formError ? (
          <div className="callout callout-warning" role="alert">
            <AlertTriangle size={16} />
            <div>{formError}</div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function renderExtraField(
  field: ProviderCatalogueField,
  value: string,
  setSetting: (key: string, value: string) => void,
  id: string,
  saving: boolean,
  testing: boolean,
) {
  return (
    <Field
      key={field.key}
      label={field.label}
      optional={!field.required}
      hint={field.description}
    >
      <input
        id={id}
        className="text-input"
        value={value}
        onChange={(event) => setSetting(field.key, event.target.value)}
        placeholder={field.placeholder}
        disabled={saving || testing}
      />
    </Field>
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
      setError("Select a connection.");
      return;
    }
    if (!value.model.trim()) {
      setError("Select or enter a model for the default binding.");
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
      description="Choose the connection and exact model preselected for new drafts. Published agents keep their own bindings."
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
  const title =
    action === "delete"
      ? `Disconnect ${connection.name}?`
      : action === "disable"
        ? `Disable ${connection.name}?`
        : `Enable ${connection.name}?`;
  const description =
    action === "delete"
      ? "Deleting removes this connection and its encrypted credential. Referenced connections cannot be deleted."
      : action === "disable"
        ? "Disabled connections cannot be used by agents. Explicitly bound agents fail closed until you re-enable the connection or rebind them."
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
              {dependencies.defaultBinding ? (
                <div className="callout callout-warning">
                  <AlertTriangle size={16} />
                  <div>
                    This connection is the workspace default. Set another default connection/model before deleting it.
                  </div>
                </div>
              ) : null}
              <div className="provider-dependency-summary">
                <Badge tone={dependencies.drafts.length ? "warning" : "neutral"}>
                  {dependencies.drafts.length} draft{dependencies.drafts.length === 1 ? "" : "s"}
                </Badge>
                <Badge tone={dependencies.versions.length ? "warning" : "neutral"}>
                  {dependencies.versions.length} published version{dependencies.versions.length === 1 ? "" : "s"}
                </Badge>
                <Badge tone={dependencies.deployments.length ? "warning" : "neutral"}>
                  {dependencies.deployments.length} deployment{dependencies.deployments.length === 1 ? "" : "s"}
                </Badge>
                <Badge tone={dependencies.queuedRuns ? "warning" : "neutral"}>
                  {dependencies.queuedRuns} queued/running
                </Badge>
              </div>
              {dependencies.drafts.length > 0 || dependencies.versions.length > 0 ? (
                <div className="provider-dependency-list">
                  {dependencies.drafts.slice(0, 5).map((draft) => (
                    <div key={draft.id} className="cell-sub">
                      Draft · {draft.agentName}
                    </div>
                  ))}
                  {dependencies.versions.slice(0, 5).map((version) => (
                    <div key={version.id} className="cell-sub">
                      {version.agentName} · v{version.version}
                    </div>
                  ))}
                  {dependencies.drafts.length + dependencies.versions.length > 10 ? (
                    <div className="cell-sub">…and more affected items</div>
                  ) : null}
                </div>
              ) : null}
              {action === "delete" && (dependencies.inUse || dependencies.defaultBinding) ? (
                <div className="callout callout-warning">
                  <AlertTriangle size={16} />
                  <div>
                    Reassign affected drafts and published versions to another connection (and change the default if
                    needed) before disconnecting this connection.
                  </div>
                </div>
              ) : null}
              {action === "disable" && dependencies.inUse ? (
                <div className="callout callout-warning">
                  <AlertTriangle size={16} />
                  <div>
                    Disabling will surface actionable errors for the listed agents and queued work until the connection
                    is re-enabled or those agents are rebound.
                  </div>
                </div>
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
  const { pushToast, isAdmin } = useAgentsUi();
  const [webSearch, setWebSearch] = useState<{
    provider: string;
    enabled: boolean;
    providers: Array<{ id: string; name: string; hasApiKey?: boolean }>;
  } | null>(null);
  const [webProvider, setWebProvider] = useState("tavily");
  const [webEnabled, setWebEnabled] = useState(false);
  const [webApiKey, setWebApiKey] = useState("");
  const [webBusy, setWebBusy] = useState(false);
  const [webStatus, setWebStatus] = useState("");
  const [webError, setWebError] = useState<string | null>(null);

  useEffect(() => {
    if (runtimeMode !== "live" || !isAdmin) return;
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
        setWebError(null);
      })
      .catch((error) => {
        if (!cancelled) setWebError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, runtimeMode]);

  if (runtimeMode !== "live") return null;

  const saveWebSearch = async () => {
    if (webBusy) return;
    setWebBusy(true);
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
        providers: payload.providers ?? webSearch?.providers ?? [],
      });
      setWebApiKey("");
      pushToast("Web search settings saved.");
    } catch (error) {
      setWebError(errorMessage(error));
    } finally {
      setWebBusy(false);
    }
  };

  const testWebSearch = async () => {
    if (webBusy) return;
    setWebBusy(true);
    setWebError(null);
    setWebStatus("Testing web search provider…");
    try {
      const result = await apiV1<{ resultCount?: number }>("POST", "/v1/web-search/test", {
        provider: webProvider,
        ...(webApiKey.trim() ? { apiKey: webApiKey.trim() } : {}),
      });
      setWebStatus(`Connection succeeded · ${Number(result.resultCount ?? 0)} sample results returned.`);
    } catch (error) {
      setWebStatus("");
      setWebError(errorMessage(error));
    } finally {
      setWebBusy(false);
    }
  };

  return (
    <section className="card card-pad">
      <div className="card-head">
        <div>
          <h2 className="card-title">Web search provider</h2>
          <p className="card-subtitle">
            Optional built-in web_search / web_fetch tools. Keys stay server-side; free-text search still follows
            agent governance and approval policies.
          </p>
        </div>
        <ShieldCheck size={18} color="var(--muted)" />
      </div>
      {!canManage ? (
        <div className="callout callout-info">
          <ShieldCheck size={16} />
          <div>Workspace admins manage web search provider credentials.</div>
        </div>
      ) : !webSearch ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          {webError ? `Web search settings unavailable: ${webError}` : "Loading web search settings…"}
        </p>
      ) : (
        <>
          {webError ? (
            <div className="callout callout-danger" role="alert" style={{ marginBottom: 12 }}>
              <AlertTriangle size={16} />
              <div>{webError}</div>
            </div>
          ) : null}
          {webStatus ? (
            <p className="field-hint" role="status" style={{ marginBottom: 10 }}>{webStatus}</p>
          ) : null}
          <div className="section-grid">
            <Field label="Provider">
              <select
                className="select-input"
                style={{ width: "100%" }}
                value={webProvider}
                onChange={(event) => setWebProvider(event.target.value)}
                disabled={webBusy}
              >
                {webSearch.providers.map((provider) => (
                  <option key={provider.id} value={provider.id}>
                    {provider.name}{provider.hasApiKey ? " · key saved" : " · key required"}
                  </option>
                ))}
              </select>
            </Field>
            <div className="field">
              <span className="field-label">Status</span>
              <label className="row" style={{ gap: 8, paddingTop: 8, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={webEnabled}
                  onChange={(event) => setWebEnabled(event.target.checked)}
                  disabled={webBusy}
                />
                Enable web search for agents that select it
              </label>
            </div>
          </div>
          <PasswordField
            key={webProvider}
            id="web-search-api-key"
            label="Provider API key"
            value={webApiKey}
            onChange={(value) => {
              setWebApiKey(value);
              if (webError) setWebError(null);
            }}
            autoComplete="off"
            placeholder={
              webSearch.providers.find((provider) => provider.id === webProvider)?.hasApiKey
                ? "Key saved — enter a new key to replace it"
                : "Paste the web search provider key"
            }
            hint="Leave blank to keep an existing saved key. Raw keys are never returned to the browser."
          />
          <div className="row wrap">
            <Button variant="primary" onClick={() => void saveWebSearch()} disabled={webBusy}>
              {webBusy ? "Working…" : "Save web search"}
            </Button>
            <Button variant="secondary" onClick={() => void testWebSearch()} disabled={webBusy}>
              Test connection
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
