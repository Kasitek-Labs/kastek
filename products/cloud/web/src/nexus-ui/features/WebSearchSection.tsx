import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
} from "lucide-react";
import { useAgentsUi } from "../context";
import { apiV1, errorMessage } from "../api";
import { Badge, Button, Field, Modal, PasswordField } from "../primitives";

export interface WebSearchProviderInfo {
  id: string;
  name: string;
  hasApiKey?: boolean;
}

export interface WebSearchState {
  provider: string;
  enabled: boolean;
  providers: WebSearchProviderInfo[];
}

export type WebSearchModalMode = "connect" | "edit" | "replace";

export interface WebSearchModalDraft {
  provider: string;
  enabled: boolean;
  apiKey: string;
  replacingKey: boolean;
}

export function initialWebSearchModalDraft(
  state: WebSearchState,
  mode: WebSearchModalMode,
): WebSearchModalDraft {
  const provider = state.provider || state.providers[0]?.id || "tavily";
  const savedProvider = state.providers.find((entry) => entry.id === provider);
  return {
    provider,
    enabled: mode === "connect" ? true : state.enabled,
    apiKey: "",
    replacingKey: mode === "replace" && Boolean(savedProvider?.hasApiKey),
  };
}

export interface WebSearchViewProps {
  webSearch: WebSearchState | null;
  cardError: string | null;
  cardStatus: string;
  cardBusy: null | "test" | "toggle";
  modalMode: WebSearchModalMode | null;
  draft: WebSearchModalDraft;
  modalBusy: null | "save" | "test";
  modalError: string | null;
  modalStatus: string;
  onOpenModal: (mode: WebSearchModalMode) => void;
  onCloseModal: () => void;
  onProviderChange: (nextProvider: string) => void;
  onEnabledChange: (enabled: boolean) => void;
  onApiKeyChange: (apiKey: string) => void;
  onStartReplaceKey: () => void;
  onSave: () => void;
  onTestCard: () => void;
  onTestModal: () => void;
  onToggleEnabled: () => void;
}

const MODAL_TITLES: Record<WebSearchModalMode, string> = {
  connect: "Connect web search",
  edit: "Edit web search",
  replace: "Replace web search API key",
};

export function WebSearchView({
  webSearch,
  cardError,
  cardStatus,
  cardBusy,
  modalMode,
  draft,
  modalBusy,
  modalError,
  modalStatus,
  onOpenModal,
  onCloseModal,
  onProviderChange,
  onEnabledChange,
  onApiKeyChange,
  onStartReplaceKey,
  onSave,
  onTestCard,
  onTestModal,
  onToggleEnabled,
}: WebSearchViewProps) {
  const savedProvider = webSearch?.providers.find((provider) => provider.id === webSearch.provider);
  const selectedProvider = webSearch?.providers.find((provider) => provider.id === draft.provider);
  const hasSavedCredential = Boolean(savedProvider?.hasApiKey);
  const selectedHasSavedKey = Boolean(selectedProvider?.hasApiKey);
  const isCardBusy = cardBusy !== null;
  const isModalBusy = modalBusy !== null;
  const isBusy = isCardBusy || isModalBusy;
  const needsKey = !selectedHasSavedKey || draft.replacingKey;
  const canSave = !isModalBusy && (!needsKey || draft.apiKey.trim().length > 0);
  const canTestModal = !isModalBusy && (!needsKey || draft.apiKey.trim().length > 0);
  const providerNames = webSearch?.providers.map((provider) => provider.name).join(", ") ?? "";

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
          {cardError ? `Web search unavailable: ${cardError}` : "Loading…"}
        </p>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {cardError ? (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <div>{cardError}</div>
            </div>
          ) : null}
          {cardStatus && cardStatus !== "Testing…" ? (
            <div className="callout callout-success" role="status">
              <CheckCircle2 size={16} />
              <div>{cardStatus}</div>
            </div>
          ) : null}

          {hasSavedCredential ? (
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
                  onClick={onTestCard}
                  disabled={isBusy}
                >
                  <RefreshCw size={13} /> {cardBusy === "test" ? "Testing…" : "Test connection"}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenModal("edit")}
                  disabled={isBusy}
                >
                  <Pencil size={13} /> Edit
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onOpenModal("replace")}
                  disabled={isBusy}
                >
                  <KeyRound size={13} /> Replace key
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={onToggleEnabled}
                  disabled={isBusy}
                >
                  <Power size={13} />{" "}
                  {cardBusy === "toggle" ? "Updating…" : webSearch.enabled ? "Disable" : "Enable"}
                </Button>
              </div>
            </div>
          ) : (
            <div className="muted-box row-between wrap" style={{ gap: 12 }}>
              <div className="row" style={{ gap: 10, minWidth: 0 }}>
                <span className="web-search-provider-icon" aria-hidden="true">
                  <Search size={18} />
                </span>
                <div style={{ minWidth: 0 }}>
                  <div className="cell-title">No web search provider connected</div>
                  <div className="cell-sub">
                    {providerNames
                      ? `Connect a search provider (${providerNames}) to enable web search and page fetch for agents.`
                      : "Connect a search provider to enable web search and page fetch for agents."}
                  </div>
                </div>
              </div>
              <Button
                size="sm"
                variant="primary"
                onClick={() => onOpenModal("connect")}
                disabled={isBusy}
              >
                <Plus size={14} /> Connect web search
              </Button>
            </div>
          )}
        </div>
      )}

      {webSearch && modalMode !== null ? (
        <Modal
          open={true}
          title={MODAL_TITLES[modalMode]}
          description="Select a search provider and provide its API key so agents can run live web searches and fetch pages."
          onClose={() => {
            if (!isModalBusy) onCloseModal();
          }}
          footer={
            <div className="row wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
              <Button variant="ghost" onClick={onCloseModal} disabled={isModalBusy}>
                Cancel
              </Button>
              <Button variant="secondary" onClick={onTestModal} disabled={!canTestModal}>
                <RefreshCw size={13} /> {modalBusy === "test" ? "Testing…" : "Test connection"}
              </Button>
              <Button variant="primary" onClick={onSave} disabled={!canSave}>
                {modalBusy === "save"
                  ? "Saving…"
                  : modalMode === "connect"
                    ? "Save & connect"
                    : "Save changes"}
              </Button>
            </div>
          }
        >
          <div className="stack" style={{ gap: 12 }}>
            {modalError ? (
              <div className="callout callout-danger" role="alert">
                <AlertTriangle size={16} />
                <div>{modalError}</div>
              </div>
            ) : null}
            {modalStatus && modalStatus !== "Testing…" ? (
              <div className="callout callout-success" role="status">
                <CheckCircle2 size={16} />
                <div>{modalStatus}</div>
              </div>
            ) : null}

            <div className="section-grid">
              <Field label="Provider">
                <select
                  className="select-input"
                  style={{ width: "100%" }}
                  value={draft.provider}
                  onChange={(event) => onProviderChange(event.target.value)}
                  disabled={isModalBusy}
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
                    checked={draft.enabled}
                    onChange={(event) => onEnabledChange(event.target.checked)}
                    disabled={isModalBusy}
                  />
                  Enabled
                </label>
              </div>
            </div>

            {selectedHasSavedKey && !draft.replacingKey ? (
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
                  onClick={onStartReplaceKey}
                  disabled={isModalBusy}
                >
                  <KeyRound size={13} /> Replace key
                </Button>
              </div>
            ) : (
              <PasswordField
                key={`web-search-${draft.provider}-${draft.replacingKey ? "replace" : "new"}`}
                id="web-search-api-key"
                label="API key"
                value={draft.apiKey}
                onChange={onApiKeyChange}
                autoComplete="off"
                placeholder={
                  selectedHasSavedKey
                    ? "Enter a new key to replace the saved key"
                    : `Paste ${selectedProvider?.name ?? "provider"} API key`
                }
              />
            )}
          </div>
        </Modal>
      ) : null}
    </section>
  );
}

const EMPTY_DRAFT: WebSearchModalDraft = {
  provider: "tavily",
  enabled: true,
  apiKey: "",
  replacingKey: false,
};

export function WebSearchSection({
  canManage,
  runtimeMode,
}: {
  canManage: boolean;
  runtimeMode: "fixture" | "live";
}) {
  const { pushToast } = useAgentsUi();
  const [webSearch, setWebSearch] = useState<WebSearchState | null>(null);
  const [cardBusy, setCardBusy] = useState<null | "test" | "toggle">(null);
  const [cardStatus, setCardStatus] = useState("");
  const [cardError, setCardError] = useState<string | null>(null);
  const [modalMode, setModalMode] = useState<WebSearchModalMode | null>(null);
  const [draft, setDraft] = useState<WebSearchModalDraft>(EMPTY_DRAFT);
  const [modalBusy, setModalBusy] = useState<null | "save" | "test">(null);
  const [modalStatus, setModalStatus] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);

  useEffect(() => {
    if (runtimeMode !== "live" || !canManage) return;
    let cancelled = false;
    void apiV1<{
      provider?: string;
      enabled?: boolean;
      providers?: WebSearchProviderInfo[];
    }>("GET", "/v1/web-search")
      .then((payload) => {
        if (cancelled) return;
        setWebSearch({
          provider: payload.provider ?? "tavily",
          enabled: Boolean(payload.enabled),
          providers: payload.providers ?? [],
        });
        setCardError(null);
      })
      .catch((error) => {
        if (!cancelled) setCardError(errorMessage(error));
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, runtimeMode]);

  if (runtimeMode !== "live" || !canManage) return null;

  const openModal = (mode: WebSearchModalMode) => {
    if (!webSearch || cardBusy !== null || modalBusy !== null) return;
    setDraft(initialWebSearchModalDraft(webSearch, mode));
    setModalStatus("");
    setModalError(null);
    setModalMode(mode);
  };

  const closeModal = () => {
    if (modalBusy !== null) return;
    setModalMode(null);
    setModalStatus("");
    setModalError(null);
    setDraft((current) => ({ ...current, apiKey: "", replacingKey: false }));
  };

  const handleProviderChange = (nextProvider: string) => {
    setDraft((current) => ({
      ...current,
      provider: nextProvider,
      apiKey: "",
      replacingKey: false,
    }));
    setModalStatus("");
    setModalError(null);
  };

  const saveWebSearch = async () => {
    if (!webSearch || modalMode === null || modalBusy !== null) return;
    const selectedProvider = webSearch.providers.find((provider) => provider.id === draft.provider);
    const needsKey = !selectedProvider?.hasApiKey || draft.replacingKey;
    if (needsKey && !draft.apiKey.trim()) return;

    setModalBusy("save");
    setModalError(null);
    setModalStatus("");
    try {
      const payload = await apiV1<{
        provider?: string;
        enabled?: boolean;
        providers?: WebSearchProviderInfo[];
      }>("PUT", "/v1/web-search", {
        provider: draft.provider,
        enabled: draft.enabled,
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
      });
      setWebSearch({
        provider: payload.provider ?? draft.provider,
        enabled: Boolean(payload.enabled),
        providers: payload.providers ?? webSearch.providers,
      });
      setCardError(null);
      setCardStatus("");
      const toast = modalMode === "connect" ? "Web search connected." : "Web search saved.";
      setModalMode(null);
      setModalStatus("");
      setDraft((current) => ({ ...current, apiKey: "", replacingKey: false }));
      pushToast(toast);
    } catch (error) {
      setModalError(errorMessage(error));
    } finally {
      setModalBusy(null);
    }
  };

  const testCard = async () => {
    if (!webSearch || cardBusy !== null || modalBusy !== null) return;
    setCardBusy("test");
    setCardError(null);
    setCardStatus("Testing…");
    try {
      const result = await apiV1<{ resultCount?: number }>("POST", "/v1/web-search/test", {
        provider: webSearch.provider,
      });
      const count = Number(result.resultCount ?? 0);
      setCardStatus(`Connected · ${count} result${count === 1 ? "" : "s"}`);
    } catch (error) {
      setCardStatus("");
      setCardError(errorMessage(error));
    } finally {
      setCardBusy(null);
    }
  };

  const testModal = async () => {
    if (!webSearch || modalBusy !== null) return;
    const selectedProvider = webSearch.providers.find((provider) => provider.id === draft.provider);
    const needsKey = !selectedProvider?.hasApiKey || draft.replacingKey;
    if (needsKey && !draft.apiKey.trim()) return;

    setModalBusy("test");
    setModalError(null);
    setModalStatus("Testing…");
    try {
      const result = await apiV1<{ resultCount?: number }>("POST", "/v1/web-search/test", {
        provider: draft.provider,
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
      });
      const count = Number(result.resultCount ?? 0);
      setModalStatus(`Connected · ${count} result${count === 1 ? "" : "s"}`);
    } catch (error) {
      setModalStatus("");
      setModalError(errorMessage(error));
    } finally {
      setModalBusy(null);
    }
  };

  const toggleEnabled = async () => {
    if (!webSearch || cardBusy !== null || modalBusy !== null) return;
    const savedProvider = webSearch.providers.find((provider) => provider.id === webSearch.provider);
    if (!savedProvider?.hasApiKey) return;

    setCardBusy("toggle");
    setCardError(null);
    setCardStatus("");
    try {
      const payload = await apiV1<{
        provider?: string;
        enabled?: boolean;
        providers?: WebSearchProviderInfo[];
      }>("PUT", "/v1/web-search", {
        provider: webSearch.provider,
        enabled: !webSearch.enabled,
      });
      setWebSearch({
        provider: payload.provider ?? webSearch.provider,
        enabled: Boolean(payload.enabled),
        providers: payload.providers ?? webSearch.providers,
      });
      pushToast(payload.enabled ? "Web search enabled." : "Web search disabled.");
    } catch (error) {
      setCardError(errorMessage(error));
    } finally {
      setCardBusy(null);
    }
  };

  return (
    <WebSearchView
      webSearch={webSearch}
      cardError={cardError}
      cardStatus={cardStatus}
      cardBusy={cardBusy}
      modalMode={modalMode}
      draft={draft}
      modalBusy={modalBusy}
      modalError={modalError}
      modalStatus={modalStatus}
      onOpenModal={openModal}
      onCloseModal={closeModal}
      onProviderChange={handleProviderChange}
      onEnabledChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
      onApiKeyChange={(apiKey) => {
        setDraft((current) => ({ ...current, apiKey }));
        if (modalError) setModalError(null);
      }}
      onStartReplaceKey={() => setDraft((current) => ({ ...current, replacingKey: true, apiKey: "" }))}
      onSave={() => void saveWebSearch()}
      onTestCard={() => void testCard()}
      onTestModal={() => void testModal()}
      onToggleEnabled={() => void toggleEnabled()}
    />
  );
}
