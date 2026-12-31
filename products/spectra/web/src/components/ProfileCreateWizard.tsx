import { useEffect, useMemo, useRef, useState } from "react";
import { ProviderIcon } from "@kasitek-labs/ui/provider-icon";
import { Button } from "@kasitek-labs/ui/button";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { ErrorBanner, Loading, Modal, Notice, errorText } from "./ui";
import { ActionFeedback, useAction } from "./workflow";
import { useQuery } from "../lib/useQuery";
import { useWorkflow } from "../state/workflow";
import { useSpectra } from "../state/session";
import { profileDraftKey, readProfileDraft, saveProfileDraft, clearProfileDraft } from "../lib/profile-create-draft";
import type { ProfileKnowledgeDocument, ProviderCatalogueModel, ToolCatalogueEntry, WorkflowTool } from "../lib/types";
import {
  PROFILE_CREATE_STEPS,
  buildCatalogueProviderOptions,
  buildProfileDraft,
  createKnowledgeBaseDraft,
  createProfileCreateState,
  firstInvalidProfileStep,
  formatModelMetadata,
  groupToolCatalogueEntries,
  modelCatalogueHelper,
  profileProviderId,
  providerOptionDescription,
  reconcileCatalogueModel,
  resolveProfileProvider,
  slugifyProfileId,
  supportedToolCatalogueEntries,
  validateProfileStep,
  type ProfileCreateState,
  type ProfileCreateStep,
  type ProfileKnowledgeBaseDraft,
} from "../lib/profile-create";
import { SearchableCombobox, type SearchableComboboxOption } from "./SearchableCombobox";
import {
  ToolPicker,
  ToolSelectedRow,
  type ToolPickerOption,
  type ToolPickerSection,
} from "./ToolPicker";

const MAX_PROFILE_DOCUMENT_BYTES = 50 * 1024 * 1024;
const PROFILE_DOCUMENT_ACCEPT = ".pdf,.docx,.pptx,.txt,.md,.markdown,.html,.csv,.json,.xml,.eml,.png,.jpg,.jpeg,.tif,.tiff,.webp";
const DOCUMENT_MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  html: "text/html",
  csv: "text/csv",
  json: "application/json",
  xml: "application/xml",
  eml: "message/rfc822",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  tif: "image/tiff",
  tiff: "image/tiff",
  webp: "image/webp",
};

function profileDocumentMimeType(file: File): string {
  if (file.type) return file.type;
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  return DOCUMENT_MIME_BY_EXTENSION[extension] ?? "application/octet-stream";
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${Math.round((bytes / (1024 * 1024)) * 10) / 10} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function StepIndicator({ step }: { step: ProfileCreateStep }) {
  const currentIndex = PROFILE_CREATE_STEPS.findIndex((item) => item.id === step);
  return (
    <ol className="profile-wizard-steps" aria-label="Profile creation steps">
      {PROFILE_CREATE_STEPS.map((item, index) => {
        const status = item.id === step ? "current" : index < currentIndex ? "complete" : "upcoming";
        return (
          <li
            key={item.id}
            className={`profile-wizard-step profile-wizard-step-${status}`}
            aria-current={item.id === step ? "step" : undefined}
          >
            <span className="profile-wizard-step-index" aria-hidden="true">
              {index < currentIndex ? "✓" : index + 1}
            </span>
            <span className="profile-wizard-step-label">{item.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function catalogueToolOption(entry: ToolCatalogueEntry): ToolPickerOption {
  return {
    id: entry.id,
    name: entry.name,
    kind: entry.kind,
    ...(entry.icon ? { icon: entry.icon } : {}),
  };
}

function configuredToolOption(tool: WorkflowTool): ToolPickerOption {
  return {
    id: tool.id,
    name: tool.name || tool.id,
    kind: "configured",
  };
}

function fallbackCatalogueToolOption(id: string): ToolPickerOption {
  return {
    id,
    name: id,
    kind: id.startsWith("builtin:") ? "builtin" : "integration",
  };
}

function legacyToolConfigOption(id: string): ToolPickerOption {
  return {
    id,
    name: id,
    kind: "legacy",
  };
}

function ProfileCreateWizardForm({
  onClose,
  onCreated,
  draftKey,
}: {
  draftKey: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const { client, mode, sourceKey, epoch, canEdit } = useWorkflow();
  const [restored] = useState(() => readProfileDraft(draftKey));
  const [state, setState] = useState<ProfileCreateState>(() => restored?.state ?? createProfileCreateState());
  const [step, setStep] = useState<ProfileCreateStep>(() => restored?.step ?? "basics");
  const [storageFailed, setStorageFailed] = useState(false);
  useEffect(() => {
    setStorageFailed(!saveProfileDraft(draftKey, { state, step }));
  }, [draftKey, state, step]);
  const [attempted, setAttempted] = useState(false);
  const [modelReload, setModelReload] = useState(0);
  const [toolPickerOpen, setToolPickerOpen] = useState(false);
  const [documentUpload, setDocumentUpload] = useState<{ kbId: string; busy: boolean; error: unknown }>({ kbId: "", busy: false, error: null });
  const documentInputs = useRef<Record<string, HTMLInputElement | null>>({});
  const [modelCatalogue, setModelCatalogue] = useState<{
    providerId: string;
    loading: boolean;
    error: unknown;
    models: ProviderCatalogueModel[];
    staleError?: string;
  }>({ providerId: "", loading: false, error: null, models: [] });
  const action = useAction();

  const update = (patch: Partial<ProfileCreateState>) => {
    setState((current) => ({ ...current, ...patch }));
  };

  const managed = mode === "managed";
  const catalogueQuery = useQuery(
    ["profile-create-provider-catalogue", sourceKey, epoch],
    (signal) => client.providerCatalogue(signal),
    step === "model",
  );
  const toolCatalogueQuery = useQuery(
    ["profile-create-tool-catalogue", sourceKey, epoch],
    (signal) => client.toolCatalogue(signal),
    managed && (step === "tools" || step === "review"),
  );
  const directToolsQuery = useQuery(
    ["profile-create-tools", sourceKey, epoch],
    (signal) => client.listTools(signal),
    !managed && (step === "tools" || step === "review"),
  );

  const providers = useMemo(
    () => buildCatalogueProviderOptions(mode, catalogueQuery.data?.providers ?? []),
    [mode, catalogueQuery.data],
  );
  const selectedProvider = providers.find((provider) => provider.key === state.providerKey) ?? null;
  const catalogueReady = Boolean(catalogueQuery.data) && !catalogueQuery.loading && !catalogueQuery.error && !catalogueQuery.data?.error;

  useEffect(() => {
    if (step !== "model" || !catalogueReady) return;
    setState((current) => {
      const resolved = resolveProfileProvider(current, providers);
      if (!resolved) {
        if (!current.providerKey && !current.providerPreset && !current.providerName && !current.model) {
          return current;
        }
        return { ...current, providerKey: "", providerPreset: "", providerName: "", model: "" };
      }
      if (
        current.providerKey === resolved.key &&
        current.providerPreset === resolved.profileProvider &&
        current.providerName === resolved.name
      ) {
        return current;
      }
      return {
        ...current,
        providerKey: resolved.key,
        providerPreset: resolved.profileProvider,
        providerName: resolved.name,
      };
    });
  }, [step, catalogueReady, providers]);

  const selectedProviderId = selectedProvider?.providerId ?? "";
  const selectedModelsAvailable = selectedProvider?.modelsAvailable ?? false;

  useEffect(() => {
    if (step !== "model" || !selectedProvider || !selectedProvider.modelsAvailable) {
      setModelCatalogue({ providerId: selectedProviderId, loading: false, error: null, models: [] });
      return;
    }
    const controller = new AbortController();
    const providerId = selectedProvider.providerId;
    setModelCatalogue({ providerId, loading: true, error: null, models: [] });
    client
      .providerCatalogueModels(providerId, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setModelCatalogue((current) =>
          current.providerId === providerId
            ? {
                providerId,
                loading: false,
                error: null,
                models: result.models,
                ...(result.error?.message ? { staleError: result.error.message } : {}),
              }
            : current,
        );
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        if (controller.signal.aborted) return;
        setModelCatalogue((current) =>
          current.providerId === providerId
            ? { providerId, loading: false, error, models: [] }
            : current,
        );
      });
    return () => controller.abort();
  }, [step, selectedProviderId, selectedModelsAvailable, client, modelReload]);

  const modelMatchesProvider = Boolean(
    selectedProvider && modelCatalogue.providerId === selectedProvider.providerId,
  );
  const modelLoading = Boolean(
    selectedProvider &&
      selectedProvider.modelsAvailable &&
      (modelCatalogue.providerId !== selectedProvider.providerId || modelCatalogue.loading),
  );
  const modelError =
    selectedProvider && selectedProvider.modelsAvailable && modelMatchesProvider && !modelCatalogue.loading
      ? modelCatalogue.error
      : null;
  const models = selectedProvider && selectedProvider.modelsAvailable && modelMatchesProvider
    ? modelCatalogue.models
    : [];
  const modelStaleError = selectedProvider && selectedProvider.modelsAvailable && modelMatchesProvider
    ? modelCatalogue.staleError ?? null
    : null;

  useEffect(() => {
    if (step !== "model" || !selectedProvider) return;
    if (!selectedProvider.modelsAvailable) {
      if (!catalogueQuery.data?.error && state.model) update({ model: "" });
      return;
    }
    if (!modelMatchesProvider || modelCatalogue.loading || modelCatalogue.error || modelCatalogue.staleError) return;
    const nextModel = reconcileCatalogueModel(state.model, modelCatalogue.models);
    if (nextModel !== state.model) update({ model: nextModel });
  }, [
    step,
    selectedProvider?.key,
    selectedProvider?.providerId,
    selectedProvider?.modelsAvailable,
    modelMatchesProvider,
    modelCatalogue.loading,
    modelCatalogue.error,
    modelCatalogue.models,
    modelCatalogue.staleError,
    catalogueQuery.data?.error,
    state.model,
  ]);

  const providerOptions = useMemo<SearchableComboboxOption[]>(
    () => providers.map((provider) => ({
      value: provider.key,
      label: provider.name,
      icon: <ProviderIcon brandId={provider.profileProvider} name={provider.name} size={18} />,
      description: providerOptionDescription(provider),
      keywords: [provider.providerId, provider.profileProvider, provider.protocol ?? ""].join(" "),
    })),
    [providers],
  );
  const modelOptions = useMemo<SearchableComboboxOption[]>(
    () => models.map((model) => {
      const descriptionParts: string[] = [];
      if (model.name && model.name !== model.id) descriptionParts.push(model.name);
      const metadata = formatModelMetadata(model);
      if (metadata) descriptionParts.push(metadata);
      return {
        value: model.id,
        label: model.id,
        description: descriptionParts.join(" · "),
        keywords: [model.name ?? "", metadata].join(" "),
      };
    }),
    [models],
  );

  const catalogueEntries = useMemo(
    () => supportedToolCatalogueEntries(toolCatalogueQuery.data?.tools ?? []),
    [toolCatalogueQuery.data],
  );
  const catalogueGroups = useMemo(() => groupToolCatalogueEntries(catalogueEntries), [catalogueEntries]);
  const catalogueById = useMemo(
    () => new Map(catalogueEntries.map((entry) => [entry.id, entry])),
    [catalogueEntries],
  );
  const directTools = useMemo(() => directToolsQuery.data ?? [], [directToolsQuery.data]);
  const directToolsById = useMemo(
    () => new Map(directTools.map((tool) => [tool.id, tool])),
    [directTools],
  );
  const catalogueLoaded = Boolean(toolCatalogueQuery.data) && !toolCatalogueQuery.loading && !toolCatalogueQuery.error;
  const directToolsLoaded = Boolean(directToolsQuery.data) && !directToolsQuery.loading && !directToolsQuery.error;
  const pickerSections = useMemo<ToolPickerSection[]>(() => {
    if (managed) {
      return [
        { id: "builtins", label: "Built-ins", options: catalogueGroups.builtins.map(catalogueToolOption) },
        { id: "integrations", label: "Integrations", options: catalogueGroups.integrations.map(catalogueToolOption) },
      ].filter((section) => section.options.length > 0);
    }
    return directTools.length > 0
      ? [{ id: "configured", label: "Configured tools", options: directTools.map(configuredToolOption) }]
      : [];
  }, [managed, catalogueGroups, directTools]);
  const selectedCatalogueRows = useMemo(
    () =>
      state.toolCatalogueIds.map((id) => {
        const entry = catalogueById.get(id);
        return {
          id,
          option: entry ? catalogueToolOption(entry) : fallbackCatalogueToolOption(id),
          unavailable: catalogueLoaded && !entry,
        };
      }),
    [state.toolCatalogueIds, catalogueById, catalogueLoaded],
  );
  const legacyToolRows = useMemo(
    () => state.toolIds.map((id) => ({ id, option: legacyToolConfigOption(id) })),
    [state.toolIds],
  );
  const selectedDirectRows = useMemo(
    () =>
      state.toolIds.map((id) => {
        const tool = directToolsById.get(id);
        return {
          id,
          option: tool
            ? configuredToolOption(tool)
            : { id, name: id, kind: "configured" as const },
          unavailable: directToolsLoaded && !tool,
        };
      }),
    [state.toolIds, directToolsById, directToolsLoaded],
  );
  const toolsLoading = managed
    ? toolCatalogueQuery.loading && catalogueEntries.length === 0
    : directToolsQuery.loading && directTools.length === 0;
  const toolsError = managed ? toolCatalogueQuery.error : directToolsQuery.error;
  const reloadTools = managed ? toolCatalogueQuery.reload : directToolsQuery.reload;
  const selectedToolIds = managed ? state.toolCatalogueIds : state.toolIds;
  const errors = attempted ? validateProfileStep(step, state) : {};
  const providerCatalogueLoading = catalogueQuery.loading && providers.length === 0;

  const selectProvider = (key: string) => {
    const provider = providers.find((item) => item.key === key);
    if (!provider) return;
    update({
      providerKey: provider.key,
      providerPreset: provider.profileProvider,
      providerName: provider.name,
      model: "",
    });
    setModelCatalogue({
      providerId: provider.providerId,
      loading: provider.modelsAvailable,
      error: null,
      models: [],
    });
  };

  const toggleSelectedTool = (id: string) => {
    if (managed) {
      update({
        toolCatalogueIds: state.toolCatalogueIds.includes(id)
          ? state.toolCatalogueIds.filter((item) => item !== id)
          : [...new Set([...state.toolCatalogueIds, id])],
      });
      return;
    }
    update({
      toolIds: state.toolIds.includes(id)
        ? state.toolIds.filter((item) => item !== id)
        : [...new Set([...state.toolIds, id])],
    });
  };

  const removeCatalogueTool = (id: string) => {
    update({ toolCatalogueIds: state.toolCatalogueIds.filter((item) => item !== id) });
  };

  const removeDirectTool = (id: string) => {
    update({ toolIds: state.toolIds.filter((item) => item !== id) });
  };

  const updateKnowledgeBase = (
    id: string,
    field: keyof Pick<ProfileKnowledgeBaseDraft, "name" | "description">,
    value: string,
  ) => {
    update({
      knowledgeBases: state.knowledgeBases.map((entry) => (entry.id === id ? { ...entry, [field]: value } : entry)),
    });
  };

  const removeKnowledgeBase = (id: string) => {
    update({ knowledgeBases: state.knowledgeBases.filter((entry) => entry.id !== id) });
  };

  const addKnowledgeBase = () => {
    const id = `kb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    update({ knowledgeBases: [...state.knowledgeBases, createKnowledgeBaseDraft(id)] });
  };

  const removeKnowledgeDocument = (kbId: string, artifactKey: string) => {
    update({
      knowledgeBases: state.knowledgeBases.map((entry) =>
        entry.id === kbId
          ? { ...entry, documents: entry.documents.filter((document) => document.artifactKey !== artifactKey) }
          : entry,
      ),
    });
  };

  const uploadKnowledgeDocuments = async (kbId: string, files: File[]) => {
    if (files.length === 0) return;
    for (const file of files) {
      if (file.size <= 0) {
        setDocumentUpload({ kbId, busy: false, error: new Error(`${file.name} is empty.`) });
        return;
      }
      if (file.size > MAX_PROFILE_DOCUMENT_BYTES) {
        setDocumentUpload({ kbId, busy: false, error: new Error(`${file.name} exceeds the 50 MB limit.`) });
        return;
      }
    }
    setDocumentUpload({ kbId, busy: true, error: null });
    try {
      const uploaded: ProfileKnowledgeDocument[] = [];
      for (const file of files) {
        uploaded.push(
          await client.uploadProfileDocument({
            filename: file.name,
            mimeType: profileDocumentMimeType(file),
            bytes: await file.arrayBuffer(),
          }),
        );
      }
      setState((current) => ({
        ...current,
        knowledgeBases: current.knowledgeBases.map((entry) =>
          entry.id === kbId ? { ...entry, documents: [...entry.documents, ...uploaded] } : entry,
        ),
      }));
      setDocumentUpload({ kbId: "", busy: false, error: null });
    } catch (error) {
      setDocumentUpload({ kbId, busy: false, error });
    }
  };

  const close = () => {
    if (!action.busy) onClose();
  };

  const nextStep = () => {
    const stepErrors = validateProfileStep(step, state);
    if (Object.keys(stepErrors).length > 0) {
      setAttempted(true);
      return;
    }
    const index = PROFILE_CREATE_STEPS.findIndex((item) => item.id === step);
    const next = PROFILE_CREATE_STEPS[index + 1];
    if (!next) return;
    action.clear();
    setAttempted(false);
    setStep(next.id);
  };

  const previousStep = () => {
    const index = PROFILE_CREATE_STEPS.findIndex((item) => item.id === step);
    const previous = PROFILE_CREATE_STEPS[index - 1];
    if (!previous) return;
    action.clear();
    setAttempted(false);
    setStep(previous.id);
  };

  const submit = async () => {
    const invalid = firstInvalidProfileStep(state);
    if (invalid) {
      action.clear();
      setStep(invalid.step);
      setAttempted(true);
      return;
    }
    const draft = buildProfileDraft(mode, state);
    const result = await action.run(
      () => client.createProfile({ draft, publish: false }),
      "Profile draft created.",
    );
    if (result?.id) {
      clearProfileDraft(draftKey);
      onCreated(result.id);
    }
  };

  const namedKnowledgeBases = state.knowledgeBases.filter((entry) => entry.name.trim());
  const directProfileId = slugifyProfileId(state.name);

  return (
    <Modal title="New agent profile" onClose={close} wide>
      <form
        className="profile-wizard"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (step === "review") void submit();
          else nextStep();
        }}
      >
        <StepIndicator step={step} />
        {storageFailed ? <Notice tone="warning">Browser draft could not be saved. Keep this window open to preserve your progress.</Notice> : <span className="field-hint">Draft saved in this browser</span>}

        {step === "basics" ? (
          <div className="profile-wizard-panel">
            <div className="field">
              <Label htmlFor="profile-create-name">Name</Label>
              <Input
                id="profile-create-name"
                value={state.name}
                onChange={(event) => update({ name: event.target.value })}
                placeholder="Support agent"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "profile-create-name-error" : "profile-create-name-hint"}
                autoFocus
              />
              {errors.name ? (
                <span id="profile-create-name-error" className="field-error" role="alert">
                  {errors.name}
                </span>
              ) : (
                <span id="profile-create-name-hint" className="field-hint">
                  Shown in the profile catalog and on agent runs.
                </span>
              )}
            </div>
            <div className="field">
              <Label htmlFor="profile-create-description">
                Description <span className="muted">(optional)</span>
              </Label>
              <Input
                id="profile-create-description"
                value={state.description}
                onChange={(event) => update({ description: event.target.value })}
                placeholder="What this profile is for"
              />
            </div>
            <div className="field">
              <Label htmlFor="profile-create-instructions">Instructions</Label>
              <Textarea
                id="profile-create-instructions"
                rows={8}
                value={state.instructions}
                onChange={(event) => update({ instructions: event.target.value })}
                placeholder="Describe how this agent should behave…"
                aria-invalid={Boolean(errors.instructions)}
                aria-describedby={errors.instructions ? "profile-create-instructions-error" : "profile-create-instructions-hint"}
              />
              {errors.instructions ? (
                <span id="profile-create-instructions-error" className="field-error" role="alert">
                  {errors.instructions}
                </span>
              ) : (
                <span id="profile-create-instructions-hint" className="field-hint">
                  The system instructions sent to the model for every run.
                </span>
              )}
            </div>
          </div>
        ) : null}

        {step === "model" ? (
          <div className="profile-wizard-panel">
            {providerCatalogueLoading ? <Loading label="Loading providers…" /> : null}
            {catalogueQuery.error ? <ErrorBanner error={catalogueQuery.error} onRetry={catalogueQuery.reload} /> : null}
            {catalogueQuery.data?.error?.message ? (
              <Notice tone="warning">Provider catalogue refresh failed: {catalogueQuery.data.error.message}</Notice>
            ) : null}
            {!catalogueQuery.loading && !catalogueQuery.error && providers.length === 0 ? (
              <Notice tone="info">
                {mode === "direct"
                  ? "No providers are configured on this server."
                  : "No providers are published in the provider catalogue."}
              </Notice>
            ) : null}
            <div className="field">
              <Label htmlFor="profile-create-provider">Provider</Label>
              <SearchableCombobox
                id="profile-create-provider"
                value={state.providerKey}
                options={providerOptions}
                onChange={selectProvider}
                placeholder="Select a provider…"
                searchLabel="Search providers"
                searchPlaceholder="Search providers"
                listboxLabel="Providers"
                popoverLabel="Select provider"
                emptyMessage="No providers available."
                noMatchMessage="No matching providers."
                loading={providerCatalogueLoading}
                loadingMessage="Loading providers…"
                disabled={!canEdit || providers.length === 0}
                invalid={Boolean(errors.provider)}
                describedBy={errors.provider ? "profile-create-provider-error" : undefined}
              />
              {errors.provider ? (
                <span id="profile-create-provider-error" className="field-error" role="alert">
                  {errors.provider}
                </span>
              ) : null}
            </div>

            <div className="field">
              <Label htmlFor="profile-create-model">Model</Label>
              <SearchableCombobox
                id="profile-create-model"
                value={state.model}
                options={modelOptions}
                onChange={(value) => update({ model: value })}
                placeholder={
                  !selectedProvider
                    ? "Select a provider first"
                    : !selectedProvider.modelsAvailable
                      ? "No published models"
                      : modelLoading
                        ? "Loading models…"
                        : "Select a model…"
                }
                searchLabel="Search models"
                searchPlaceholder="Search models"
                listboxLabel="Models"
                popoverLabel="Select model"
                emptyMessage="No published models for this provider."
                noMatchMessage="No matching models."
                loading={modelLoading}
                loadingMessage="Loading models…"
                disabled={
                  !canEdit ||
                  !selectedProvider ||
                  !selectedProvider.modelsAvailable ||
                  modelLoading ||
                  modelOptions.length === 0
                }
                invalid={Boolean(errors.model)}
                describedBy={errors.model ? "profile-create-model-error" : undefined}
              />
              {errors.model ? (
                <span id="profile-create-model-error" className="field-error" role="alert">
                  {errors.model}
                </span>
              ) : null}
              <span className="field-hint">{modelCatalogueHelper(mode)}</span>
            </div>

            {modelLoading ? <Loading label="Loading models…" /> : null}
            {modelStaleError ? (
              <Notice tone="warning">Model catalogue refresh failed: {modelStaleError}</Notice>
            ) : null}
            {modelError ? (
              <div className="profile-wizard-inline-status">
                <Notice tone="warning">Models could not be loaded: {errorText(modelError)}</Notice>
                <div>
                  <Button variant="outline" size="sm" type="button" onClick={() => setModelReload((value) => value + 1)}>
                    Retry models
                  </Button>
                </div>
              </div>
            ) : null}
            {selectedProvider && !modelLoading && !modelError && models.length === 0 ? (
              <Notice tone="info">
                {selectedProvider.modelsAvailable ? "No published models for this provider." : "No published catalog for this provider."}
              </Notice>
            ) : null}
          </div>
        ) : null}

        {step === "tools" ? (
          <div className="profile-wizard-panel profile-wizard-resources">
            <section className="profile-wizard-section" aria-labelledby="profile-create-tools-heading">
              <div className="profile-wizard-section-head">
                <div>
                  <h3 id="profile-create-tools-heading">Tools</h3>
                </div>
                <ToolPicker
                  id="profile-create-add-tools"
                  open={toolPickerOpen}
                  onOpenChange={setToolPickerOpen}
                  sections={pickerSections}
                  selectedIds={selectedToolIds}
                  onToggle={toggleSelectedTool}
                  loading={toolsLoading}
                  loadingMessage="Loading tools…"
                  emptyMessage={managed ? "No tools available." : "No tools configured."}
                  disabled={!canEdit}
                />
              </div>
              {toolsError ? <ErrorBanner error={toolsError} onRetry={reloadTools} /> : null}
              <div className="profile-wizard-tool-selected" aria-label="Selected tools">
                {managed ? (
                  selectedCatalogueRows.length === 0 && legacyToolRows.length === 0 ? (
                    <p className="field-hint">No tools selected.</p>
                  ) : (
                    <div className="profile-wizard-tool-selected-list">
                      {selectedCatalogueRows.map((row) => (
                        <ToolSelectedRow
                          key={row.id}
                          option={row.option}
                          unavailable={row.unavailable}
                          disabled={!canEdit}
                          onRemove={() => removeCatalogueTool(row.id)}
                        />
                      ))}
                      {legacyToolRows.map((row) => (
                        <ToolSelectedRow
                          key={`legacy:${row.id}`}
                          option={row.option}
                          disabled={!canEdit}
                          onRemove={() => removeDirectTool(row.id)}
                        />
                      ))}
                    </div>
                  )
                ) : selectedDirectRows.length === 0 ? (
                  <p className="field-hint">No tools selected.</p>
                ) : (
                  <div className="profile-wizard-tool-selected-list">
                    {selectedDirectRows.map((row) => (
                      <ToolSelectedRow
                        key={row.id}
                        option={row.option}
                        unavailable={row.unavailable}
                        disabled={!canEdit}
                        onRemove={() => removeDirectTool(row.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
              {managed ? <p className="field-hint">Connections are resolved when installed.</p> : null}
            </section>

            <section className="profile-wizard-section" aria-labelledby="profile-create-knowledge-heading">
              <div className="profile-wizard-section-head">
                <div>
                  <h3 id="profile-create-knowledge-heading">Knowledge</h3>
                </div>
                {managed ? (
                  <Button variant="outline" size="sm" type="button" disabled={!canEdit} onClick={addKnowledgeBase}>
                    <Icon name="Plus" size={14} aria-hidden="true" />
                    Add knowledge
                  </Button>
                ) : null}
              </div>
              {!managed ? <p className="field-hint">Document attachments aren’t available here yet.</p> : null}
              {managed && state.knowledgeBases.length > 0 ? (
                <div className="profile-wizard-kb-list">
                  {state.knowledgeBases.map((entry) => {
                    const nameError = errors[`knowledge.${entry.id}.name`];
                    const nameId = `profile-create-kb-name-${entry.id}`;
                    const descriptionId = `profile-create-kb-description-${entry.id}`;
                    const uploading = documentUpload.busy && documentUpload.kbId === entry.id;
                    const uploadError = documentUpload.kbId === entry.id ? documentUpload.error : null;
                    return (
                      <div className="profile-wizard-kb-card" key={entry.id}>
                        <div className="profile-wizard-kb-row">
                          <div className="field">
                            <Label htmlFor={nameId}>Name</Label>
                            <Input
                              id={nameId}
                              value={entry.name}
                              onChange={(event) => updateKnowledgeBase(entry.id, "name", event.target.value)}
                              placeholder="Product docs"
                              maxLength={200}
                              aria-invalid={Boolean(nameError)}
                            />
                            {nameError ? (
                              <span className="field-error" role="alert">
                                {nameError}
                              </span>
                            ) : null}
                          </div>
                          <div className="field">
                            <Label htmlFor={descriptionId}>
                              Description <span className="muted">(optional)</span>
                            </Label>
                            <Input
                              id={descriptionId}
                              value={entry.description}
                              onChange={(event) => updateKnowledgeBase(entry.id, "description", event.target.value)}
                              placeholder="What this knowledge base covers"
                              maxLength={2000}
                            />
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            type="button"
                            onClick={() => removeKnowledgeBase(entry.id)}
                            aria-label={`Remove knowledge base ${entry.name.trim() || "(unnamed)"}`}
                          >
                            Remove
                          </Button>
                        </div>
                        <div className="profile-wizard-kb-documents">
                          <div className="profile-wizard-kb-documents-head">
                            <span className="profile-wizard-kb-documents-label">Documents</span>
                            <Button
                              variant="outline"
                              size="sm"
                              type="button"
                              loading={uploading}
                              loadingLabel="Uploading…"
                              disabled={!canEdit || uploading}
                              onClick={() => documentInputs.current[entry.id]?.click()}
                            >
                              Add documents
                            </Button>
                            <input
                              ref={(node) => {
                                documentInputs.current[entry.id] = node;
                              }}
                              type="file"
                              multiple
                              accept={PROFILE_DOCUMENT_ACCEPT}
                              hidden
                              onChange={(event) => {
                                const files = Array.from(event.currentTarget.files ?? []);
                                event.currentTarget.value = "";
                                void uploadKnowledgeDocuments(entry.id, files);
                              }}
                            />
                          </div>
                          {uploadError ? (
                            <span className="field-error" role="alert">
                              {errorText(uploadError)}
                            </span>
                          ) : null}
                          {entry.documents.length > 0 ? (
                            <ul className="profile-wizard-kb-document-list">
                              {entry.documents.map((document) => (
                                <li key={document.artifactKey} className="profile-wizard-kb-document">
                                  <Icon name="FileText" size={14} aria-hidden="true" />
                                  <span className="profile-wizard-kb-document-name" title={document.name}>
                                    {document.name}
                                  </span>
                                  <span className="profile-wizard-kb-document-size">{formatFileSize(document.sizeBytes)}</span>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => removeKnowledgeDocument(entry.id, document.artifactKey)}
                                    aria-label={`Remove ${document.name}`}
                                  >
                                    Remove
                                  </Button>
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </section>
          </div>
        ) : null}

        {step === "review" ? (
          <div className="profile-wizard-panel">
            <section className="profile-wizard-review-section" aria-labelledby="profile-review-basics-heading">
              <h3 id="profile-review-basics-heading">Basics</h3>
              <dl className="profile-wizard-summary">
                <div className="profile-wizard-summary-row">
                  <dt>Name</dt>
                  <dd>{state.name.trim()}</dd>
                </div>
                <div className="profile-wizard-summary-row">
                  <dt>Description</dt>
                  <dd>{state.description.trim() || <span className="muted">None</span>}</dd>
                </div>
                <div className="profile-wizard-summary-row">
                  <dt>Instructions</dt>
                  <dd>
                    <pre className="profile-wizard-instructions">{state.instructions.trim()}</pre>
                  </dd>
                </div>
              </dl>
            </section>
            <section className="profile-wizard-review-section" aria-labelledby="profile-review-model-heading">
              <h3 id="profile-review-model-heading">Model</h3>
              <dl className="profile-wizard-summary">
                <div className="profile-wizard-summary-row">
                  <dt>Provider</dt>
                  <dd>
                    {state.providerName || profileProviderId(state)}{" "}
                    <span className="chip">{profileProviderId(state)}</span>
                  </dd>
                </div>
                <div className="profile-wizard-summary-row">
                  <dt>Model</dt>
                  <dd>
                    <code>{state.model}</code>
                  </dd>
                </div>
              </dl>
            </section>
            <section className="profile-wizard-review-section" aria-labelledby="profile-review-tools-heading">
              <h3 id="profile-review-tools-heading">Tools &amp; knowledge</h3>
              <dl className="profile-wizard-summary">
                <div className="profile-wizard-summary-row">
                  <dt>Tools</dt>
                  <dd>
                    {managed ? (
                      selectedCatalogueRows.length > 0 || legacyToolRows.length > 0 ? (
                        <div className="chip-row">
                          {selectedCatalogueRows.map((row) => (
                            <span className="chip" key={row.id} title={row.id}>
                              {row.option.name}
                              {row.unavailable ? " · unavailable" : ""}
                            </span>
                          ))}
                          {legacyToolRows.map((row) => (
                            <span className="chip" key={`legacy:${row.id}`} title={row.id}>
                              {row.option.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">None</span>
                      )
                    ) : selectedDirectRows.length > 0 ? (
                      <div className="chip-row">
                        {selectedDirectRows.map((row) => (
                          <span className="chip" key={row.id} title={row.id}>
                            {row.option.name}
                            {row.unavailable ? " · unavailable" : ""}
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </dd>
                </div>
                <div className="profile-wizard-summary-row">
                  <dt>Knowledge bases</dt>
                  <dd>
                    {namedKnowledgeBases.length > 0 ? (
                      <ul className="profile-wizard-review-list">
                        {namedKnowledgeBases.map((entry) => (
                          <li key={entry.id}>
                            <strong>{entry.name.trim()}</strong>{" "}
                            <span className="chip">
                              {entry.documents.length > 0
                                ? `${entry.documents.length} document${entry.documents.length === 1 ? "" : "s"}`
                                : "No documents"}
                            </span>
                            {entry.description.trim() ? ` — ${entry.description.trim()}` : ""}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </dd>
                </div>
              </dl>
            </section>
            <Notice tone="info">
              Creates a draft {mode === "managed" ? "in this workspace" : "on this self-hosted server"}. Review, publish,
              and install it from the profile page.
            </Notice>
            {mode === "direct" ? (
              <p className="field-hint">
                Profile ID: <code>{directProfileId}</code> (generated from the name)
              </p>
            ) : null}
          </div>
        ) : null}

        <ActionFeedback error={action.error} notice={action.notice} />
        <div className="profile-wizard-actions">
          <Button variant="outline" type="button" onClick={close} disabled={action.busy}>
            Close
          </Button>
          <Button variant="ghost" type="button" disabled={action.busy} onClick={() => {
            clearProfileDraft(draftKey);
            onClose();
          }}>Discard draft</Button>
          <span className="profile-wizard-actions-spacer" />
          {step !== "basics" ? (
            <Button variant="outline" type="button" onClick={previousStep} disabled={action.busy}>
              Back
            </Button>
          ) : null}
          {step === "review" ? (
            <Button variant="default" type="submit" disabled={action.busy || !canEdit}>
              {action.busy ? "Creating…" : "Create profile"}
            </Button>
          ) : (
            <Button variant="default" type="submit" disabled={action.busy || !canEdit}>
              Continue
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function ProfileCreateWizard(props: { onClose: () => void; onCreated: (id: string) => void }) {
  const { sourceKey } = useWorkflow();
  const { account } = useSpectra();
  const key = profileDraftKey(account?.id ?? "direct", sourceKey);
  return <ProfileCreateWizardForm key={key} {...props} draftKey={key} />;
}
