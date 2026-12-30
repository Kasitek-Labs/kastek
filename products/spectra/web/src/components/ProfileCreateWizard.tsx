import { useEffect, useMemo, useState } from "react";
import { ProviderIcon } from "@kasitek-labs/ui/provider-icon";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { ErrorBanner, Loading, Modal, Notice, errorText } from "./ui";
import { ActionFeedback, useAction } from "./workflow";
import { useQuery } from "../lib/useQuery";
import { useWorkflow } from "../state/workflow";
import { useSpectra } from "../state/session";
import { profileDraftKey, readProfileDraft, saveProfileDraft, clearProfileDraft } from "../lib/profile-create-draft";
import type { ProviderCatalogueModel } from "../lib/types";
import {
  PROFILE_CREATE_STEPS,
  buildCatalogueProviderOptions,
  buildProfileDraft,
  createKnowledgeBaseDraft,
  createProfileCreateState,
  firstInvalidProfileStep,
  formatModelMetadata,
  modelCatalogueHelper,
  profileProviderId,
  providerOptionDescription,
  reconcileCatalogueModel,
  resolveProfileProvider,
  slugifyProfileId,
  validateProfileStep,
  type ProfileCreateState,
  type ProfileCreateStep,
  type ProfileKnowledgeBaseDraft,
} from "../lib/profile-create";
import { SearchableCombobox, type SearchableComboboxOption } from "./SearchableCombobox";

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

  const catalogueQuery = useQuery(
    ["profile-create-provider-catalogue", sourceKey, epoch],
    (signal) => client.providerCatalogue(signal),
    step === "model",
  );
  const toolsQuery = useQuery(
    ["profile-create-tools", sourceKey, epoch],
    (signal) => client.listTools(signal),
    step === "tools" || step === "review",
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

  const tools = toolsQuery.data ?? [];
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

  const toggleTool = (id: string, checked: boolean) => {
    update({
      toolIds: checked ? [...new Set([...state.toolIds, id])] : state.toolIds.filter((item) => item !== id),
    });
  };

  const addKnowledgeBase = () => {
    const draft = createKnowledgeBaseDraft(crypto.randomUUID());
    update({ knowledgeBases: [...state.knowledgeBases, draft] });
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

  const selectedTools = tools.filter((tool) => state.toolIds.includes(tool.id));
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
          <div className="profile-wizard-panel">
            <section className="profile-wizard-section" aria-labelledby="profile-create-tools-heading">
              <div className="profile-wizard-section-head">
                <div>
                  <h3 id="profile-create-tools-heading">Tools</h3>
                  <p className="field-hint">Select configured tools this profile can use. Optional.</p>
                </div>
              </div>
              {toolsQuery.loading && !toolsQuery.data ? <Loading label="Loading tools…" /> : null}
              {toolsQuery.error ? <ErrorBanner error={toolsQuery.error} onRetry={toolsQuery.reload} /> : null}
              {!toolsQuery.loading && !toolsQuery.error && tools.length === 0 ? (
                <Notice tone="info">
                  No tools are configured in this workspace. You can add them later in Tools &amp; search.
                </Notice>
              ) : null}
              {tools.length > 0 ? (
                <div className="profile-wizard-tool-list">
                  {tools.map((tool) => {
                    const checkboxId = `profile-create-tool-${tool.id}`;
                    return (
                      <label key={tool.id} htmlFor={checkboxId} className="profile-wizard-tool-option">
                        <Checkbox
                          id={checkboxId}
                          checked={state.toolIds.includes(tool.id)}
                          onCheckedChange={(checked) => toggleTool(tool.id, checked === true)}
                        />
                        <span className="profile-wizard-tool-copy">
                          <span className="profile-wizard-tool-name">
                            {tool.name}
                            <span className="chip">{tool.kind}</span>
                          </span>
                          {tool.description ? <span className="field-hint">{tool.description}</span> : null}
                        </span>
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </section>

            <section className="profile-wizard-section" aria-labelledby="profile-create-knowledge-heading">
              <div className="profile-wizard-section-head">
                <div>
                  <h3 id="profile-create-knowledge-heading">Knowledge bases (empty)</h3>
                  <p className="field-hint">
                    Optional. Define named knowledge base entries for this profile. They start empty — no documents are
                    uploaded in this wizard. Documents must be supplied separately before the collection can answer questions.
                  </p>
                </div>
                <Button variant="outline" size="sm" type="button" onClick={addKnowledgeBase} disabled={!canEdit}>
                  Add empty knowledge base
                </Button>
              </div>
              {state.knowledgeBases.length === 0 ? (
                <p className="field-hint">No knowledge base entries added.</p>
              ) : null}
              {state.knowledgeBases.length > 0 ? (
                <div className="profile-wizard-kb-list">
                  {state.knowledgeBases.map((entry) => {
                    const nameError = errors[`knowledge.${entry.id}.name`];
                    const nameId = `profile-create-kb-name-${entry.id}`;
                    const descriptionId = `profile-create-kb-description-${entry.id}`;
                    return (
                      <div className="profile-wizard-kb-row" key={entry.id}>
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
                    {selectedTools.length > 0 ? (
                      <div className="chip-row">
                        {selectedTools.map((tool) => (
                          <span className="chip" key={tool.id}>
                            {tool.name}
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
                            <strong>{entry.name.trim()}</strong> <span className="chip">empty · no documents</span>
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
