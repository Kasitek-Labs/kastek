import { useCallback, useEffect, useState } from "react";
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
import { notifyWorkspaceToolCatalogChanged } from "../toolBindings";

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

export function resolveWebSearchModalMode(
  state: WebSearchState,
  requested?: WebSearchModalMode,
): WebSearchModalMode {
  if (requested) return requested;
  const savedProvider = state.providers.find((entry) => entry.id === state.provider);
  return savedProvider?.hasApiKey ? "edit" : "connect";
}

export function initialWebSearchModalDraft(
  state: WebSearchState,
  mode: WebSearchModalMode,
  options?: { defaultEnabled?: boolean },
): WebSearchModalDraft {
  const provider = state.provider || state.providers[0]?.id || "tavily";
  const savedProvider = state.providers.find((entry) => entry.id === provider);
  return {
    provider,
    enabled: mode === "connect" || options?.defaultEnabled ? true : state.enabled,
    apiKey: "",
    replacingKey: mode === "replace" && Boolean(savedProvider?.hasApiKey),
  };
}

const MODAL_TITLES: Record<WebSearchModalMode, string> = {
  connect: "Connect web search",
  edit: "Edit web search",
  replace: "Replace web search API key",
};

export interface WebSearchModalDialogProps {
  open: boolean;
  mode: WebSearchModalMode;
  webSearch: WebSearchState | null;
  loading?: boolean;
  loadError?: string | null;
  draft: WebSearchModalDraft;
  busy: null | "save" | "test";
  error: string | null;
  status: string;
  onRetryLoad?: () => void;
  onClose: () => void;
  onProviderChange: (nextProvider: string) => void;
  onEnabledChange: (enabled: boolean) => void;
  onApiKeyChange: (apiKey: string) => void;
  onStartReplaceKey: () => void;
  onSave: () => void;
  onTest: () => void;
}

export function WebSearchModalDialog({
  open,
  mode,
  webSearch,
  loading = false,
  loadError = null,
  draft,
  busy,
  error,
  status,
  onRetryLoad,
  onClose,
  onProviderChange,
  onEnabledChange,
  onApiKeyChange,
  onStartReplaceKey,
  onSave,
  onTest,
}: WebSearchModalDialogProps) {
  if (!open) return null;

  const selectedProvider = webSearch?.providers.find((provider) => provider.id === draft.provider);
  const selectedHasSavedKey = Boolean(selectedProvider?.hasApiKey);
  const isBusy = busy !== null;
  const needsKey = !selectedHasSavedKey || draft.replacingKey;
  const canSave = Boolean(webSearch) && !loading && !loadError && !isBusy && (!needsKey || draft.apiKey.trim().length > 0);
  const canTest = Boolean(webSearch) && !loading && !loadError && !isBusy && (!needsKey || draft.apiKey.trim().length > 0);

  return (
    <Modal
      open={true}
      title={MODAL_TITLES[mode]}
      description="Choose a provider and enter its API key."
      onClose={() => {
        if (!isBusy) onClose();
      }}
      footer={
        <div className="row wrap" style={{ justifyContent: "flex-end", width: "100%" }}>
          <Button variant="ghost" onClick={onClose} disabled={isBusy}>
            Cancel
          </Button>
          {webSearch && !loading && !loadError ? (
            <>
              <Button variant="secondary" onClick={onTest} disabled={!canTest}>
                <RefreshCw size={13} /> {busy === "test" ? "Testing…" : "Test connection"}
              </Button>
              <Button variant="primary" onClick={onSave} disabled={!canSave}>
                {busy === "save"
                  ? "Saving…"
                  : mode === "connect"
                    ? "Save & connect"
                    : "Save changes"}
              </Button>
            </>
          ) : null}
        </div>
      }
    >
      {loading ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          Loading web search settings…
        </p>
      ) : loadError ? (
        <div className="callout callout-danger" role="alert">
          <AlertTriangle size={16} />
          <div className="row-between wrap" style={{ gap: 8, width: "100%" }}>
            <span>Web search unavailable: {loadError}</span>
            {onRetryLoad ? (
              <Button size="sm" variant="secondary" onClick={onRetryLoad}>
                <RefreshCw size={12} /> Retry
              </Button>
            ) : null}
          </div>
        </div>
      ) : !webSearch ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          Web search settings unavailable.
        </p>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {error ? (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <div>{error}</div>
            </div>
          ) : null}
          {status && status !== "Testing…" ? (
            <div className="callout callout-success" role="status">
              <CheckCircle2 size={16} />
              <div>{status}</div>
            </div>
          ) : null}

          <div className="section-grid">
            <Field label="Provider">
              <select
                className="select-input"
                style={{ width: "100%" }}
                value={draft.provider}
                onChange={(event) => onProviderChange(event.target.value)}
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
                  checked={draft.enabled}
                  onChange={(event) => onEnabledChange(event.target.checked)}
                  disabled={isBusy}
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
                disabled={isBusy}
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
      )}
    </Modal>
  );
}

const EMPTY_DRAFT: WebSearchModalDraft = {
  provider: "tavily",
  enabled: true,
  apiKey: "",
  replacingKey: false,
};

export interface WebSearchConfigModalProps {
  open: boolean;
  mode?: WebSearchModalMode;
  initialState?: WebSearchState | null;
  defaultEnabled?: boolean;
  onClose: () => void;
  onSaved: (next: WebSearchState) => void;
}

export function WebSearchConfigModal({
  open,
  mode,
  initialState = null,
  defaultEnabled = false,
  onClose,
  onSaved,
}: WebSearchConfigModalProps) {
  const { pushToast } = useAgentsUi();
  const [webSearch, setWebSearch] = useState<WebSearchState | null>(null);
  const [resolvedMode, setResolvedMode] = useState<WebSearchModalMode>(mode ?? "connect");
  const [draft, setDraft] = useState<WebSearchModalDraft>(EMPTY_DRAFT);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [busy, setBusy] = useState<null | "save" | "test">(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!open) {
      setBusy(null);
      setError(null);
      setStatus("");
      setLoadError(null);
      setLoading(false);
      setDraft((current) => ({ ...current, apiKey: "", replacingKey: false }));
      return;
    }

    if (initialState) {
      const nextMode = resolveWebSearchModalMode(initialState, mode);
      setWebSearch(initialState);
      setResolvedMode(nextMode);
      setDraft(initialWebSearchModalDraft(initialState, nextMode, { defaultEnabled }));
      setLoading(false);
      setLoadError(null);
      setError(null);
      setStatus("");
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    setError(null);
    setStatus("");
    void apiV1<{
      provider?: string;
      enabled?: boolean;
      providers?: WebSearchProviderInfo[];
    }>("GET", "/v1/web-search")
      .then((payload) => {
        if (cancelled) return;
        const fetched: WebSearchState = {
          provider: payload.provider ?? "tavily",
          enabled: Boolean(payload.enabled),
          providers: payload.providers ?? [],
        };
        const nextMode = resolveWebSearchModalMode(fetched, mode);
        setWebSearch(fetched);
        setResolvedMode(nextMode);
        setDraft(initialWebSearchModalDraft(fetched, nextMode, { defaultEnabled }));
      })
      .catch((cause) => {
        if (!cancelled) setLoadError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, mode, initialState, defaultEnabled, reloadTick]);

  const handleClose = useCallback(() => {
    if (busy !== null) return;
    onClose();
  }, [busy, onClose]);

  const handleSave = async () => {
    if (!webSearch || busy !== null) return;
    const selectedProvider = webSearch.providers.find((provider) => provider.id === draft.provider);
    const needsKey = !selectedProvider?.hasApiKey || draft.replacingKey;
    if (needsKey && !draft.apiKey.trim()) return;

    setBusy("save");
    setError(null);
    setStatus("");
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
      const next: WebSearchState = {
        provider: payload.provider ?? draft.provider,
        enabled: Boolean(payload.enabled),
        providers: payload.providers ?? webSearch.providers,
      };
      setWebSearch(next);
      setDraft((current) => ({ ...current, apiKey: "", replacingKey: false }));
      notifyWorkspaceToolCatalogChanged();
      pushToast(resolvedMode === "connect" ? "Web search connected." : "Web search saved.");
      onSaved(next);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  const handleTest = async () => {
    if (!webSearch || busy !== null) return;
    const selectedProvider = webSearch.providers.find((provider) => provider.id === draft.provider);
    const needsKey = !selectedProvider?.hasApiKey || draft.replacingKey;
    if (needsKey && !draft.apiKey.trim()) return;

    setBusy("test");
    setError(null);
    setStatus("Testing…");
    try {
      const result = await apiV1<{ resultCount?: number }>("POST", "/v1/web-search/test", {
        provider: draft.provider,
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
      });
      const count = Number(result.resultCount ?? 0);
      setStatus(`Connected · ${count} result${count === 1 ? "" : "s"}`);
    } catch (cause) {
      setStatus("");
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  };

  return (
    <WebSearchModalDialog
      open={open}
      mode={resolvedMode}
      webSearch={webSearch}
      loading={loading}
      loadError={loadError}
      draft={draft}
      busy={busy}
      error={error}
      status={status}
      onRetryLoad={() => setReloadTick((value) => value + 1)}
      onClose={handleClose}
      onProviderChange={(nextProvider) => {
        setDraft((current) => ({
          ...current,
          provider: nextProvider,
          apiKey: "",
          replacingKey: false,
        }));
        setStatus("");
        setError(null);
      }}
      onEnabledChange={(enabled) => setDraft((current) => ({ ...current, enabled }))}
      onApiKeyChange={(apiKey) => {
        setDraft((current) => ({ ...current, apiKey }));
        if (error) setError(null);
      }}
      onStartReplaceKey={() => setDraft((current) => ({ ...current, replacingKey: true, apiKey: "" }))}
      onSave={() => void handleSave()}
      onTest={() => void handleTest()}
    />
  );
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
  const hasSavedCredential = Boolean(savedProvider?.hasApiKey);
  const isBusy = cardBusy !== null || modalBusy !== null;
  const hasVisibleStatus = Boolean(cardStatus && cardStatus !== "Testing…");
  const hasBody = !webSearch || Boolean(cardError) || hasVisibleStatus || hasSavedCredential;

  return (
    <section className="card card-pad">
      <div
        className="row-between wrap"
        style={{ alignItems: "center", gap: 10, marginBottom: hasBody ? 14 : 0 }}
      >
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
            <Button
              size="sm"
              variant="primary"
              onClick={() => onOpenModal("connect")}
              disabled={isBusy}
            >
              <Plus size={14} /> Connect web search
            </Button>
          )
        ) : null}
      </div>

      {!webSearch ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          {cardError ? `Web search unavailable: ${cardError}` : "Loading…"}
        </p>
      ) : hasBody ? (
        <div className="stack" style={{ gap: 12 }}>
          {cardError ? (
            <div className="callout callout-danger" role="alert">
              <AlertTriangle size={16} />
              <div>{cardError}</div>
            </div>
          ) : null}
          {hasVisibleStatus ? (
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
          ) : null}
        </div>
      ) : null}

      <WebSearchModalDialog
        open={Boolean(webSearch && modalMode !== null)}
        mode={modalMode ?? "connect"}
        webSearch={webSearch}
        draft={draft}
        busy={modalBusy}
        error={modalError}
        status={modalStatus}
        onClose={onCloseModal}
        onProviderChange={onProviderChange}
        onEnabledChange={onEnabledChange}
        onApiKeyChange={onApiKeyChange}
        onStartReplaceKey={onStartReplaceKey}
        onSave={onSave}
        onTest={onTestModal}
      />
    </section>
  );
}

const NOOP = () => {};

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
    if (!webSearch || cardBusy !== null) return;
    setModalMode(mode);
  };

  const testCard = async () => {
    if (!webSearch || cardBusy !== null || modalMode !== null) return;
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

  const toggleEnabled = async () => {
    if (!webSearch || cardBusy !== null || modalMode !== null) return;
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
      notifyWorkspaceToolCatalogChanged();
      pushToast(payload.enabled ? "Web search enabled." : "Web search disabled.");
    } catch (error) {
      setCardError(errorMessage(error));
    } finally {
      setCardBusy(null);
    }
  };

  return (
    <>
      <WebSearchView
        webSearch={webSearch}
        cardError={cardError}
        cardStatus={cardStatus}
        cardBusy={cardBusy}
        modalMode={null}
        draft={EMPTY_DRAFT}
        modalBusy={null}
        modalError={null}
        modalStatus=""
        onOpenModal={openModal}
        onCloseModal={NOOP}
        onProviderChange={NOOP}
        onEnabledChange={NOOP}
        onApiKeyChange={NOOP}
        onStartReplaceKey={NOOP}
        onSave={NOOP}
        onTestCard={() => void testCard()}
        onTestModal={NOOP}
        onToggleEnabled={() => void toggleEnabled()}
      />
      <WebSearchConfigModal
        open={modalMode !== null}
        mode={modalMode ?? undefined}
        initialState={webSearch}
        onClose={() => setModalMode(null)}
        onSaved={(next) => {
          setWebSearch(next);
          setCardError(null);
          setCardStatus("");
          setModalMode(null);
        }}
      />
    </>
  );
}
