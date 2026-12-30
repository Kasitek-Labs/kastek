import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { SocialBrandIcon } from "@kasitek-labs/ui/brand";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Notice, StatusPill } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";
import { useAgentsUi } from "../../context";
import { openBlankOAuthPopup } from "../tool-discovery/helpers";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
} from "./channelsApi";
import { normalizeOriginInput } from "./channelUtils";
import { MessagingCredentialFields } from "./MessagingCredentialFields";
import { MessagingRoutingFields } from "./MessagingRoutingFields";
import { launchWhatsappEmbeddedSignup } from "./metaEmbeddedSignup";
import {
  buildCredentialPayload,
  buildRoutingConfig,
  emptyMessagingRoutingDraft,
  telegramBotIdFromToken,
  type MessagingRoutingDraft,
} from "./messagingChannelUtils";
import type {
  ChannelCatalogue,
  ChannelCatalogueEntry,
  ChannelCreateInput,
  ChannelCreateResult,
  ChannelKind,
  MessagingChannelKind,
  MetaChannelOAuthSession,
} from "./types";

function originsFromText(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((entry) => normalizeOriginInput(entry))
    .filter(Boolean);
}

function isMessagingKind(kind: ChannelKind): kind is MessagingChannelKind {
  return kind !== "website";
}

function isMetaKind(kind: ChannelKind): kind is "whatsapp" | "facebook" | "instagram" {
  return kind === "whatsapp" || kind === "facebook" || kind === "instagram";
}

function FacebookMark({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
    </svg>
  );
}

function ChannelKindLogo({ kind }: { kind: ChannelKind }) {
  return (
    <span className="channel-kind-logo" data-kind={kind} aria-hidden="true">
      {kind === "website" ? (
        <Icon name="Globe" size={18} />
      ) : (
        <SocialBrandIcon brand={kind === "facebook" ? "messenger" : kind} size={18} />
      )}
    </span>
  );
}

export function ChannelKindLauncher({
  entries,
  canEdit,
  onSelect,
}: {
  entries: readonly ChannelCatalogueEntry[];
  canEdit: boolean;
  onSelect: (kind: ChannelKind) => void;
}) {
  return (
    <div className="channel-kind-grid">
      {entries.map((item) => (
        <button
          key={item.kind}
          type="button"
          className="channel-kind-card"
          disabled={!canEdit}
          title={item.description}
          onClick={() => onSelect(item.kind)}
        >
          <ChannelKindLogo kind={item.kind} />
          <span className="channel-kind-label">{item.label}</span>
          <span className="channel-kind-action" aria-hidden="true">
            <Icon name="Plus" size={15} />
          </span>
        </button>
      ))}
    </div>
  );
}

export function ChannelCreateDialog({
  agentId,
  agents,
  entry,
  entries,
  catalogue,
  canEdit,
  showKindPicker,
  onKindChange,
  onCreated,
  onClose,
  notify,
}: {
  agentId: string;
  agents?: Array<{ id: string; name: string }>;
  entry: ChannelCatalogueEntry;
  entries: readonly ChannelCatalogueEntry[];
  catalogue: ChannelCatalogue;
  canEdit: boolean;
  showKindPicker: boolean;
  onKindChange: (kind: ChannelKind) => void;
  onCreated: (result: ChannelCreateResult) => void;
  onClose: () => void;
  notify: (message: string, tone?: "success" | "info" | "danger") => void;
}) {
  const idPrefix = useId();
  const { navigate, isAdmin, permissions } = useAgentsUi();
  const canManageOAuthApps = isAdmin || permissions.manageProviders;

  const [selectedAgentId, setSelectedAgentId] = useState(
    agentId || agents?.[0]?.id || "",
  );
  const [originsText, setOriginsText] = useState("");
  const [routingDraft, setRoutingDraft] = useState<MessagingRoutingDraft>(() => ({
    ...emptyMessagingRoutingDraft,
  }));
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [signupBusy, setSignupBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [oauthSession, setOauthSession] = useState<MetaChannelOAuthSession | null>(null);
  const [selectedAssetId, setSelectedAssetId] = useState("");
  const pollTimerRef = useRef<number | null>(null);
  const popupRef = useRef<Window | null>(null);
  const lastDerivedBotIdRef = useRef<string | null>(null);

  const metaOAuth = catalogue.oauthApps?.meta;
  const isWhatsapp = entry.kind === "whatsapp";
  const isFacebookOrInstagram = entry.kind === "facebook" || entry.kind === "instagram";
  const isMetaChannel = isMetaKind(entry.kind);
  const isTelegram = entry.kind === "telegram";
  const oneClickReady = isWhatsapp
    ? Boolean(
        metaOAuth?.embeddedSignupReady &&
          metaOAuth.appId &&
          metaOAuth.embeddedSignupConfigId,
      )
    : isFacebookOrInstagram
      ? Boolean(metaOAuth?.oauthReady)
      : false;

  const requiredCredentialFields = entry.credentialFields.filter((field) => field.required);
  const optionalCredentialFields = entry.credentialFields.filter((field) => !field.required);
  const hasOptionalRouting = entry.requiresRouting;
  const hasAdvancedFields = hasOptionalRouting || optionalCredentialFields.length > 0;

  const originErrors = Object.entries(errors)
    .filter(([path]) => path === "allowedOrigins" || path.startsWith("allowedOrigins["))
    .map(([, message]) => message);

  const stopPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, []);

  useEffect(() => {
    if (!oauthSession || oauthSession.status !== "pending") {
      stopPolling();
      return;
    }
    const controller = new AbortController();
    const state = oauthSession.state;
    const poll = async () => {
      try {
        const next = await channelsApi.getMetaOAuthSession(state, controller.signal);
        if (controller.signal.aborted) return;
        setOauthSession(next);
        if (next.status === "ready") {
          stopPolling();
          const firstAvailable = next.assets.find((asset) => !asset.alreadyConnected) ?? next.assets[0];
          setSelectedAssetId(firstAvailable ? firstAvailable.assetId : "");
          setSignupBusy(false);
        } else if (next.status === "failed" || next.status === "completed") {
          stopPolling();
          setSignupBusy(false);
          if (next.status === "failed" && next.errorMessage) {
            setFormError(next.errorMessage);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        stopPolling();
        setSignupBusy(false);
        setFormError(channelErrorMessage(error));
      }
    };
    pollTimerRef.current = window.setInterval(() => {
      void poll();
    }, 1500);
    return () => {
      controller.abort();
      stopPolling();
    };
  }, [oauthSession?.state, oauthSession?.status]);

  const clearError = (fieldPath: string) => {
    setErrors((current) => {
      if (!(fieldPath in current)) return current;
      const next = { ...current };
      delete next[fieldPath];
      return next;
    });
    setFormError(null);
  };

  const resetOAuthFlow = () => {
    stopPolling();
    setOauthSession(null);
    setSelectedAssetId("");
    setSignupBusy(false);
    setFormError(null);
  };

  const close = () => {
    if (busy) return;
    stopPolling();
    setCredentialValues({});
    onClose();
  };

  const handleCredentialChange = (key: string, value: string) => {
    setCredentialValues((current) => ({ ...current, [key]: value }));
    clearError(`credentials.${key}`);
    clearError("credentials");
    if (isTelegram && key === "botToken") {
      const derived = telegramBotIdFromToken(value);
      setRoutingDraft((current) => {
        if (
          !current.botId.trim() ||
          current.botId === lastDerivedBotIdRef.current
        ) {
          lastDerivedBotIdRef.current = derived;
          return { ...current, botId: derived ?? "" };
        }
        return current;
      });
      clearError("routing.botId");
    }
  };

  const connectWithFacebook = async () => {
    if (!canEdit || busy || signupBusy || !oneClickReady) return;
    if (!selectedAgentId) {
      setFormError("Select an agent first.");
      return;
    }
    setFormError(null);
    setErrors({});

    if (isWhatsapp) {
      if (!metaOAuth?.appId || !metaOAuth.embeddedSignupConfigId) return;
      setSignupBusy(true);
      try {
        const signup = await launchWhatsappEmbeddedSignup({
          appId: metaOAuth.appId,
          configId: metaOAuth.embeddedSignupConfigId,
        });
        const result = await channelsApi.completeWhatsappEmbeddedSignup(selectedAgentId, signup);
        onCreated(result);
        notify("WhatsApp connected.");
      } catch (error) {
        setFormError(channelErrorMessage(error));
      } finally {
        setSignupBusy(false);
      }
      return;
    }

    if (entry.kind !== "facebook" && entry.kind !== "instagram") return;
    const popup = openBlankOAuthPopup();
    if (!popup) {
      setFormError("Popup was blocked. Allow popups for this site and try again.");
      return;
    }
    popupRef.current = popup;
    setSignupBusy(true);
    try {
      const started = await channelsApi.startMetaOAuth(selectedAgentId, entry.kind);
      if (!popup.closed) {
        popup.location.href = started.authorizationUrl;
      }
      setOauthSession({
        state: started.state,
        kind: started.kind,
        agentId: selectedAgentId,
        status: "pending",
        assets: [],
        errorMessage: null,
        expiresAt: started.expiresAt,
      });
    } catch (error) {
      if (!popup.closed) popup.close();
      setSignupBusy(false);
      setFormError(channelErrorMessage(error));
    }
  };

  const connectSelectedAsset = async () => {
    if (!oauthSession || oauthSession.status !== "ready" || !selectedAssetId || busy) return;
    setBusy(true);
    setFormError(null);
    try {
      const result = await channelsApi.selectMetaOAuthAsset(oauthSession.state, {
        assetId: selectedAssetId,
      });
      if (popupRef.current && !popupRef.current.closed) {
        popupRef.current.close();
      }
      onCreated(result);
      notify(`${entry.label} connected.`);
    } catch (error) {
      setFormError(channelErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const createChannel = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || busy || signupBusy) return;
    if (!selectedAgentId) {
      setFormError("Select an agent first.");
      return;
    }
    setBusy(true);
    setErrors({});
    setFormError(null);
    const payload: ChannelCreateInput = { kind: entry.kind };
    if (entry.requiresOrigins) payload.allowedOrigins = originsFromText(originsText);
    if (entry.requiresRouting && isMessagingKind(entry.kind)) {
      const nextRoutingDraft =
        isTelegram && !routingDraft.botId.trim()
          ? { ...routingDraft, botId: telegramBotIdFromToken(credentialValues.botToken ?? "") ?? "" }
          : routingDraft;
      payload.routing = buildRoutingConfig(entry.kind, nextRoutingDraft);
    }
    if (entry.credentialFields.length > 0) {
      const credentials = buildCredentialPayload(entry.credentialFields, credentialValues);
      if (Object.keys(credentials).length > 0) payload.credentials = credentials;
    }
    try {
      const result = await channelsApi.create(selectedAgentId, payload);
      setCredentialValues({});
      onCreated(result);
      notify(
        result.webhookVerifyToken
          ? "Channel created. Verify token shown once."
          : "Channel created.",
      );
    } catch (error) {
      const nextErrors = channelFieldErrorMap(error);
      setErrors(nextErrors);
      setFormError(channelErrorMessage(error));
      if (oneClickReady) setManualOpen(true);
      if (
        nextErrors["routing.apiVersion"] ||
        nextErrors["routing.botId"] ||
        nextErrors["credentials.verifyToken"]
      ) {
        setAdvancedOpen(true);
      }
    } finally {
      setBusy(false);
    }
  };

  const anyBusy = busy || signupBusy;

  const manualFields = (
    <>
      {entry.requiresOrigins ? (
        <Field
          label="Allowed origins"
          htmlFor={`${idPrefix}-create-origins`}
          hint={`One per line. Up to ${catalogue.allowedOrigins.max}.`}
          error={originErrors.length > 0 ? originErrors.join(" ") : undefined}
        >
          <Textarea
            id={`${idPrefix}-create-origins`}
            value={originsText}
            onChange={(event) => {
              setOriginsText(event.target.value);
              setErrors({});
              setFormError(null);
            }}
            placeholder="example.com"
            rows={3}
            disabled={anyBusy}
          />
        </Field>
      ) : null}

      {entry.requiresRouting && isMessagingKind(entry.kind) && (!isTelegram || oneClickReady) ? (
        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Routing
          </div>
          <MessagingRoutingFields
            kind={entry.kind}
            value={routingDraft}
            onChange={(next, field) => {
              setRoutingDraft(next);
              clearError(`routing.${field}`);
              clearError("routing");
            }}
            errors={errors}
            idPrefix={`${idPrefix}-routing`}
            disabled={anyBusy}
            mode={oneClickReady ? "all" : "required"}
          />
        </div>
      ) : null}

      {requiredCredentialFields.length > 0 || (oneClickReady && entry.credentialFields.length > 0) ? (
        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Credentials
          </div>
          <MessagingCredentialFields
            fields={oneClickReady ? entry.credentialFields : requiredCredentialFields}
            values={credentialValues}
            onChange={handleCredentialChange}
            errors={errors}
            idPrefix={`${idPrefix}-create`}
            disabled={anyBusy}
          />
        </div>
      ) : null}

      {!oneClickReady && hasAdvancedFields && isMessagingKind(entry.kind) ? (
        <Disclosure
          summary="Advanced"
          open={advancedOpen}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          className="channel-advanced-disclosure"
        >
          <div className="stack" style={{ gap: 12, paddingTop: 10 }}>
            {hasOptionalRouting ? (
              <MessagingRoutingFields
                kind={entry.kind}
                value={routingDraft}
                onChange={(next, field) => {
                  setRoutingDraft(next);
                  clearError(`routing.${field}`);
                  clearError("routing");
                }}
                errors={errors}
                idPrefix={`${idPrefix}-routing-adv`}
                disabled={anyBusy}
                mode="optional"
              />
            ) : null}
            {optionalCredentialFields.length > 0 ? (
              <MessagingCredentialFields
                fields={optionalCredentialFields}
                values={credentialValues}
                onChange={handleCredentialChange}
                errors={errors}
                idPrefix={`${idPrefix}-create-adv`}
                disabled={anyBusy}
              />
            ) : null}
          </div>
        </Disclosure>
      ) : null}
    </>
  );

  const selectedAsset = oauthSession?.assets.find((asset) => asset.assetId === selectedAssetId) ?? null;

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="row" style={{ gap: 8, alignItems: "center" }}>
            <ChannelKindLogo kind={entry.kind} />
            {showKindPicker ? "Add channel" : entry.label}
          </DialogTitle>
        </DialogHeader>

        {formError ? (
          <Notice tone="error" role="alert">
            {formError}
          </Notice>
        ) : null}

        {!canEdit ? (
          <Notice tone="info">Author access is required to create channels.</Notice>
        ) : (
          <div className="stack" style={{ gap: 14 }}>
            {showKindPicker ? (
              <fieldset className="channel-kind-picker" disabled={anyBusy}>
                <legend className="field-label">Channel type</legend>
                <div className="channel-kind-grid">
                  {entries.map((item) => (
                    <label
                      key={item.kind}
                      className="channel-kind-card"
                      data-selected={item.kind === entry.kind}
                      title={item.description}
                    >
                      <input
                        type="radio"
                        name={`${idPrefix}-kind`}
                        value={item.kind}
                        checked={item.kind === entry.kind}
                        onChange={() => onKindChange(item.kind)}
                      />
                      <ChannelKindLogo kind={item.kind} />
                      <span className="channel-kind-label">{item.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}

            {agents && agents.length > 0 ? (
              <Field label="Agent" htmlFor={`${idPrefix}-agent`}>
                <Select
                  value={selectedAgentId}
                  onValueChange={setSelectedAgentId}
                  disabled={anyBusy}
                >
                  <SelectTrigger id={`${idPrefix}-agent`} className="select-input">
                    <SelectValue placeholder="Select an agent" />
                  </SelectTrigger>
                  <SelectContent>
                    {agents.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}

            {oneClickReady ? (
              <>
                {oauthSession?.status === "ready" ? (
                  <div className="channel-fb-signup-box">
                    <div className="field-label">
                      {entry.kind === "facebook"
                        ? "Select a Facebook Page"
                        : "Select an Instagram account"}
                    </div>
                    {oauthSession.assets.length === 0 ? (
                      <Notice tone="warning">
                        {entry.kind === "facebook"
                          ? "No eligible Facebook Pages found for this login."
                          : "No linked Instagram Business accounts found for this login."}
                      </Notice>
                    ) : (
                      <div className="channel-asset-list">
                        {oauthSession.assets.map((asset) => (
                          <label
                            key={asset.assetId}
                            className="channel-asset-card"
                            data-selected={asset.assetId === selectedAssetId && !asset.alreadyConnected}
                            data-disabled={asset.alreadyConnected}
                          >
                            <input
                              type="radio"
                              name={`${idPrefix}-meta-asset`}
                              value={asset.assetId}
                              checked={asset.assetId === selectedAssetId}
                              disabled={asset.alreadyConnected || busy}
                              onChange={() => setSelectedAssetId(asset.assetId)}
                            />
                            <div style={{ minWidth: 0 }}>
                              <div className="oauth-app-name truncate">{asset.name}</div>
                              {asset.subtitle ? (
                                <div className="cell-sub truncate">Page · {asset.subtitle}</div>
                              ) : null}
                            </div>
                            {asset.alreadyConnected ? (
                              <StatusPill status="connected" tone="neutral" label="Connected" />
                            ) : null}
                          </label>
                        ))}
                      </div>
                    )}
                    <div className="row-between wrap" style={{ gap: 8, marginTop: 4 }}>
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={resetOAuthFlow}>
                        Try again
                      </Button>
                      {oauthSession.assets.length > 0 ? (
                        <Button
                          type="button"
                          size="sm"
                          loading={busy}
                          loadingLabel="Connecting…"
                          disabled={!selectedAsset || selectedAsset.alreadyConnected || busy}
                          onClick={() => void connectSelectedAsset()}
                        >
                          Connect
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <div className="channel-fb-signup-box">
                    <Button
                      type="button"
                      className="channel-fb-button"
                      loading={signupBusy}
                      loadingLabel={
                        oauthSession?.status === "pending" ? "Waiting for Facebook…" : "Connecting…"
                      }
                      disabled={anyBusy || !selectedAgentId}
                      onClick={() => void connectWithFacebook()}
                    >
                      <FacebookMark size={16} />
                      Continue with Facebook
                    </Button>
                    <div className="row-between wrap" style={{ gap: 8 }}>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {oauthSession?.status === "pending"
                          ? "Finish sign-in in the popup window."
                          : metaOAuth?.source === "deployment"
                            ? "Uses deployment Meta app"
                            : "Uses workspace Meta app"}
                      </span>
                      {oauthSession?.status === "pending" ? (
                        <button
                          type="button"
                          className="channel-inline-link"
                          onClick={resetOAuthFlow}
                        >
                          Cancel
                        </button>
                      ) : canManageOAuthApps ? (
                        <button
                          type="button"
                          className="channel-inline-link"
                          onClick={() => {
                            close();
                            navigate("/connections");
                          }}
                        >
                          Manage
                        </button>
                      ) : null}
                    </div>
                  </div>
                )}

                <Disclosure
                  summary="Advanced · Manual setup"
                  open={manualOpen}
                  onToggle={(event) => setManualOpen(event.currentTarget.open)}
                  className="channel-advanced-disclosure"
                >
                  <form
                    onSubmit={(event) => void createChannel(event)}
                    noValidate
                    className="stack"
                    style={{ gap: 12, paddingTop: 12 }}
                  >
                    {manualFields}
                    <div className="row" style={{ justifyContent: "flex-end", gap: 8 }}>
                      <Button type="submit" variant="outline" loading={busy} loadingLabel="Creating…">
                        Create manually
                      </Button>
                    </div>
                  </form>
                </Disclosure>

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={close} disabled={busy}>
                    Cancel
                  </Button>
                </DialogFooter>
              </>
            ) : (
              <form
                onSubmit={(event) => void createChannel(event)}
                noValidate
                className="stack"
                style={{ gap: 14 }}
              >
                {isMetaChannel && canManageOAuthApps ? (
                  <Notice tone="info">
                    <div className="row-between wrap" style={{ gap: 8 }}>
                      <span>
                        {isWhatsapp && metaOAuth?.configured && !metaOAuth.embeddedSignupConfigId
                          ? "Add an Embedded Signup Config ID in Connections → OAuth apps to enable 1-click WhatsApp setup."
                          : "Enable 1-click Facebook login in Connections → OAuth apps."}
                      </span>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          close();
                          navigate("/connections");
                        }}
                      >
                        Configure Meta app
                      </Button>
                    </div>
                  </Notice>
                ) : null}

                {manualFields}

                <DialogFooter>
                  <Button type="button" variant="outline" onClick={close} disabled={anyBusy}>
                    Cancel
                  </Button>
                  <Button type="submit" loading={busy} loadingLabel="Creating…">
                    Create channel
                  </Button>
                </DialogFooter>
              </form>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
