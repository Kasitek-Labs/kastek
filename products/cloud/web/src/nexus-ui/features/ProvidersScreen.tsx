import { useEffect, useMemo, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@kasitek-labs/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import {
  DescriptionList,
  DescriptionListItem,
} from "@kasitek-labs/ui/description-list";
import { Loading, Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
} from "@kasitek-labs/ui/page-header";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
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
import { ProviderPickerDialog, type ProviderPickerSelection } from "./ProviderPickerDialog";
import { PlatformInferenceCard } from "./PlatformInferenceCard";
import { WebSearchSection } from "./WebSearchSection";
import { usePlatformInference } from "../platformInference";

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
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Providers</PageHeaderTitle>
        </PageHeaderContent>
      </PageHeader>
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
    setPickerOpen(false);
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

  const refreshAll = () => setReloadTick((value) => value + 1);

  const handlePickerSelect = ({ brand, presetId }: ProviderPickerSelection) => {
    if (!canManageProviders) {
      pushToast("You need provider management access to connect model providers.", "info");
      return;
    }
    setPickerOpen(false);
    setFormDialog({ kind: "connect", brandId: brand.id, presetId });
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
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2}>Model providers</CardTitle>
        </CardHeader>
        <CardContent>
          <Loading label="Loading provider catalogue and connections…" />
        </CardContent>
      </Card>
    );
  }

  if (loadError) {
    return (
      <>
        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2}>Model providers</CardTitle>
            <CardDescription>Provider connections could not be loaded.</CardDescription>
          </CardHeader>
          <CardContent>
            <Notice tone="warning" role="alert">
              {loadError}
            </Notice>
            <div style={{ marginTop: 12 }}>
              <Button type="button" variant="outline" onClick={refreshAll}>
                <Icon name="RefreshCw" size={14} /> Retry
              </Button>
            </div>
          </CardContent>
        </Card>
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
          <Card>
            <CardHeader>
              <CardTitle role="heading" aria-level={2}>Model providers</CardTitle>
              <CardDescription>
                Legacy default-only provider view. Keys stay server-side; agents only see model identifiers.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Notice tone="info">
                This Agent Server does not expose the versioned provider-connection API. Only one default provider can
                be configured here, and model discovery/connection testing are limited. Upgrade the Agent Server to
                connect multiple providers and choose connections/models per agent.
              </Notice>
              {legacyError ? (
                <Notice tone="warning" role="alert">
                  {legacyError}
                </Notice>
              ) : null}
              {legacyLoading ? (
                <Loading label="Loading legacy provider settings…" />
              ) : (
                <div className="muted-box stack" style={{ gap: 10 }}>
                  <div className="row-between wrap">
                    <div className="row" style={{ gap: 10 }}>
                      <Icon name="Server" size={18} style={{ color: "var(--kt-muted)" }} />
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
                    <StatusPill
                      status={legacy?.provider ? "connected" : "not-connected"}
                      tone={legacy?.provider ? "success" : "warning"}
                      label={legacy?.provider ? "Connected" : "Not connected"}
                    />
                  </div>
                  <div className="row wrap">
                    <Button
                      type="button"
                      size="sm"
                      variant={legacy?.provider ? "outline" : "default"}
                      disabled={!canManageProviders}
                      onClick={() => setLegacyDialogOpen(true)}
                    >
                      {legacy?.provider ? <Icon name="KeyRound" size={13} /> : <Icon name="Plus" size={13} />}
                      {legacy?.provider ? "Replace provider" : "Connect provider"}
                    </Button>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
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
          <Card>
            <CardHeader>
              <div className="row-between wrap" style={{ gap: 10 }}>
                <CardTitle role="heading" aria-level={2}>Model providers</CardTitle>
                {canManageProviders ? (
                  <div className="row wrap">
                    {activeConnections.length > 0 && (
                      <Button type="button" size="sm" variant="outline" onClick={() => setOtherDialog({ kind: "default" })}>
                        <Icon name="CircleCheck" size={13} /> Change default
                      </Button>
                    )}
                    <Button type="button" size="sm" variant="default" onClick={() => setPickerOpen(true)}>
                      <Icon name="Plus" size={15} /> Connect provider
                    </Button>
                  </div>
                ) : null}
              </div>
            </CardHeader>
            <CardContent>
              {connections.length > 0 && <>
                {defaultBinding ? (
                  <div className="provider-default-banner">
                    <Icon name="CircleCheck" size={15} aria-hidden="true" />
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
                  <Notice tone="warning">
                    <div>
                      No default model.{" "}
                      {canManageProviders ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setOtherDialog({ kind: "default" })}
                        >
                          Set default
                        </Button>
                      ) : null}
                    </div>
                  </Notice>
                ) : null}

                <div className="provider-connection-grid">
                  {connections.map((connection) => (
                    <Card key={connection.id} className="provider-connection-card">
                      <CardContent>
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
                            <StatusPill
                              status={connection.status}
                              tone={connection.status === "active" ? "success" : "warning"}
                              label={connection.status === "active" ? "Active" : "Disabled"}
                            />
                            {connection.isDefault ? <StatusPill status="default" tone="accent" label="Default" /> : null}
                            {connection.legacyManaged ? <StatusPill status="legacy" tone="neutral" label="Legacy" /> : null}
                          </div>
                        </div>
                        <DescriptionList className="provider-connection-meta">
                          <DescriptionListItem term="Default model">
                            <span className="mono">{connection.defaultModel ?? "—"}</span>
                          </DescriptionListItem>
                          <DescriptionListItem term="Credential">
                            {connection.hasSecretReference
                              ? `Secret reference · v${connection.credentialVersion}`
                              : connection.hasApiKey
                                ? `Encrypted key stored · v${connection.credentialVersion}`
                                : `Keyless · v${connection.credentialVersion}`}
                          </DescriptionListItem>
                          {Object.keys(connection.settings).length > 0 ? (
                            <DescriptionListItem term="Settings">
                              {Object.entries(connection.settings)
                                .map(([key, value]) => `${key}: ${value}`)
                                .join(" · ")}
                            </DescriptionListItem>
                          ) : null}
                        </DescriptionList>
                        {connection.reviewReason ? (
                          <Notice tone="warning">
                            Flagged for review ({connection.reviewReason}). Confirm the endpoint and rotate the credential
                            if needed.
                          </Notice>
                        ) : null}
                        {cardStatus[connection.id] ? (
                          <Notice
                            tone={cardStatus[connection.id]!.tone === "success" ? "info" : "warning"}
                            role="status"
                          >
                            {cardStatus[connection.id]!.message}
                          </Notice>
                        ) : null}
                        {canManageProviders ? (
                          <div className="row wrap provider-connection-actions">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => void runCardTest(connection)}
                              disabled={testingId === connection.id}
                            >
                              <Icon name="RefreshCw" size={13} /> {testingId === connection.id ? "Testing…" : "Test"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setFormDialog({ kind: "edit", connectionId: connection.id })}
                            >
                              <Icon name="Pencil" size={13} /> Edit
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setOtherDialog({ kind: "rotate", connectionId: connection.id })}
                            >
                              <Icon name="KeyRound" size={13} /> Rotate key
                            </Button>
                            {!connection.isDefault && connection.status === "active" ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                onClick={() => setOtherDialog({ kind: "default" })}
                              >
                                <Icon name="CircleCheck" size={13} /> Set default
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => openActionDialog(connection.status === "active" ? "disable" : "enable", connection)}
                            >
                              <Icon name={connection.status === "active" ? "CircleX" : "CircleCheck"} size={13} /> {connection.status === "active" ? "Disable" : "Enable"}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              onClick={() => openActionDialog("delete", connection)}
                            >
                              <Icon name="Trash2" size={13} /> Disconnect
                            </Button>
                          </div>
                        ) : null}
                      </CardContent>
                    </Card>
                  ))}
                </div>
              </>}
            </CardContent>
          </Card>
          {runtimeMode === "live" ? (
            <PlatformInferenceCard
              connections={connections}
              canManageServer={isAdmin}
              onChanged={refreshAll}
            />
          ) : null}
        </>
      )}

      <ProviderPickerDialog
        open={pickerOpen && canManageProviders}
        catalogue={catalogue}
        canManage={canManageProviders}
        onClose={() => setPickerOpen(false)}
        onSelectBrand={handlePickerSelect}
      />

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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          setApiKey("");
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{`Rotate API key — ${connection.name}`}</DialogTitle>
          <DialogDescription>
            The new key is encrypted server-side and replaces the old credential without republishing agents.
          </DialogDescription>
        </DialogHeader>
        <PasswordField
          key={connection.id}
          id="provider-rotate-key"
          label="New API key"
          value={apiKey}
          onChange={(event) => {
            setApiKey(event.target.value);
            if (error) setError(null);
          }}
          autoComplete="off"
          placeholder="Paste the new provider API key"
          hint="The current key stays active until you save this rotation."
        />
        {error ? (
          <Notice tone="warning" role="alert">
            {error}
          </Notice>
        ) : null}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setApiKey("");
              onClose();
            }}
            disabled={busy}
          >
            Cancel
          </Button>
          <Button type="button" variant="default" onClick={() => void submit()} disabled={busy}>
            {busy ? "Rotating…" : "Rotate key"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Change workspace default</DialogTitle>
          <DialogDescription>
            Preselected for new drafts. Published agents keep their own bindings.
          </DialogDescription>
        </DialogHeader>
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
          <Notice tone="warning" role="alert">
            {error}
          </Notice>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="button" variant="default" onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save default"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {action !== "enable" ? (
          <div className="stack" style={{ gap: 10 }}>
            {dependenciesLoading ? (
              <Loading label="Checking affected drafts, versions, deployments and queued work…" />
            ) : dependenciesError ? (
              <Notice tone="warning" role="alert">
                Dependencies could not be inspected: {dependenciesError}. The server still protects in-use connections.
              </Notice>
            ) : dependencies ? (
              <>
                {action === "delete" && (dependencies.defaultBinding || hasAffectedWork) ? (
                  <Notice tone="warning">
                    {dependencies.defaultBinding && hasAffectedWork
                      ? "This is the workspace default and is used by the items below. Choose another default and reassign them before disconnecting."
                      : dependencies.defaultBinding
                        ? "This is the workspace default. Choose another default before disconnecting."
                        : "Reassign the affected items below before disconnecting."}
                  </Notice>
                ) : null}
                {action === "disable" && hasAffectedWork ? (
                  <Notice tone="warning">
                    Disabling blocks the items below until this connection is re-enabled or they are rebound.
                  </Notice>
                ) : null}
                {hasAffectedWork ? (
                  <>
                    <div className="provider-dependency-summary">
                      {dependencies.drafts.length > 0 ? (
                        <StatusPill
                          status="drafts"
                          tone="warning"
                          label={`${dependencies.drafts.length} draft${dependencies.drafts.length === 1 ? "" : "s"}`}
                        />
                      ) : null}
                      {dependencies.versions.length > 0 ? (
                        <StatusPill
                          status="versions"
                          tone="warning"
                          label={`${dependencies.versions.length} published version${dependencies.versions.length === 1 ? "" : "s"}`}
                        />
                      ) : null}
                      {dependencies.deployments.length > 0 ? (
                        <StatusPill
                          status="deployments"
                          tone="warning"
                          label={`${dependencies.deployments.length} deployment${dependencies.deployments.length === 1 ? "" : "s"}`}
                        />
                      ) : null}
                      {dependencies.queuedRuns > 0 ? (
                        <StatusPill
                          status="queued"
                          tone="warning"
                          label={`${dependencies.queuedRuns} queued/running`}
                        />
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
              <Notice tone="warning" role="alert">
                {error}
              </Notice>
            ) : null}
          </div>
        ) : (
          <p className="muted" style={{ fontSize: 12.5 }}>
            This restores {connection.name} ({connection.displayName}) with its stored credential and endpoint.
          </p>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          {action !== "enable" ? (
            <Button
              type="button"
              variant={action === "delete" ? "destructive" : "default"}
              onClick={onConfirm}
              disabled={busy || dependenciesLoading || blockedDelete}
            >
              {busy ? "Working…" : action === "delete" ? "Disconnect" : "Disable connection"}
            </Button>
          ) : (
            <Button type="button" variant="default" onClick={onConfirm} disabled={busy}>
              {busy ? "Working…" : "Enable connection"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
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
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !busy) {
          setApiKey("");
          onClose();
        }
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {currentProvider ? "Replace legacy provider" : "Connect legacy provider"}
          </DialogTitle>
          <DialogDescription>
            This server supports one default provider through the legacy API. Raw keys are never returned to the browser.
          </DialogDescription>
        </DialogHeader>
        <div className="stack" style={{ gap: 12 }}>
          <Field label="Provider" htmlFor="legacy-provider-select">
            <Select
              value={providerId}
              onValueChange={(next) => {
                setProviderId(next);
                setApiKey("");
                setBaseUrl("");
                setError(null);
              }}
              disabled={Boolean(busy)}
            >
              <SelectTrigger id="legacy-provider-select" aria-label="Provider" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {presets.map((entry) => (
                  <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <PasswordField
            key={providerId}
            id="legacy-provider-api-key"
            label="API key"
            value={apiKey}
            onChange={(event) => {
              setApiKey(event.target.value);
              if (error) setError(null);
            }}
            autoComplete="off"
            placeholder={currentProvider ? "Enter a new key to replace the saved one" : "Paste the provider API key"}
            hint="An omitted key is only reused for the same provider and endpoint."
          />
          <TextField
            id="legacy-provider-base-url"
            label="Base URL"
            aria-label="Base URL"
            hint="Only needed for a self-hosted or compatible endpoint. Optional."
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={preset?.defaultBaseUrl || "https://api.openai.com/v1"}
            disabled={Boolean(busy)}
          />
          <TextField
            id="legacy-provider-default-model"
            label="Default model"
            aria-label="Default model"
            hint="Preserved when omitted. Optional."
            value={model}
            onChange={(event) => setModel(event.target.value)}
            placeholder="e.g. gpt-4.1-mini"
            disabled={Boolean(busy)}
          />
          {status ? <p className="field-hint" role="status">{status}</p> : null}
          {error ? (
            <Notice tone="warning" role="alert">
              {error}
            </Notice>
          ) : null}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setApiKey("");
              onClose();
            }}
            disabled={Boolean(busy)}
          >
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={() => void runTest()} disabled={Boolean(busy)}>
            {busy === "test" ? "Testing…" : "Test connection"}
          </Button>
          <Button type="button" variant="default" onClick={() => void save()} disabled={Boolean(busy)}>
            {busy === "save" ? "Saving…" : "Save provider"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

