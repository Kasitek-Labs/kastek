import { useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { SocialBrandIcon } from "@kasitek-labs/ui/brand";
import { Icon } from "@kasitek-labs/ui/icons";
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
} from "./channelsApi";
import { MessagingCredentialFields } from "./MessagingCredentialFields";
import { MessagingRoutingFields } from "./MessagingRoutingFields";
import {
  buildCredentialPayload,
  buildRoutingConfig,
  emptyMessagingRoutingDraft,
  type MessagingRoutingDraft,
} from "./messagingChannelUtils";
import type {
  ChannelCatalogue,
  ChannelCatalogueEntry,
  ChannelCreateInput,
  ChannelCreateResult,
  ChannelKind,
  MessagingChannelKind,
} from "./types";

function originsFromText(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function isMessagingKind(kind: ChannelKind): kind is MessagingChannelKind {
  return kind !== "website";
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
        </button>
      ))}
    </div>
  );
}

export function ChannelCreateDialog({
  agentId,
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
  const [originsText, setOriginsText] = useState("");
  const [routingDraft, setRoutingDraft] = useState<MessagingRoutingDraft>(() => ({
    ...emptyMessagingRoutingDraft,
  }));
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const originErrors = Object.entries(errors)
    .filter(([path]) => path === "allowedOrigins" || path.startsWith("allowedOrigins["))
    .map(([, message]) => message);

  const clearError = (fieldPath: string) => {
    setErrors((current) => {
      if (!(fieldPath in current)) return current;
      const next = { ...current };
      delete next[fieldPath];
      return next;
    });
    setFormError(null);
  };

  const close = () => {
    if (busy) return;
    setCredentialValues({});
    onClose();
  };

  const createChannel = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || busy) return;
    setBusy(true);
    setErrors({});
    setFormError(null);
    const payload: ChannelCreateInput = { kind: entry.kind };
    if (entry.requiresOrigins) payload.allowedOrigins = originsFromText(originsText);
    if (entry.requiresRouting && isMessagingKind(entry.kind)) {
      payload.routing = buildRoutingConfig(entry.kind, routingDraft);
    }
    if (entry.credentialFields.length > 0) {
      const credentials = buildCredentialPayload(entry.credentialFields, credentialValues);
      if (Object.keys(credentials).length > 0) payload.credentials = credentials;
    }
    try {
      const result = await channelsApi.create(agentId, payload);
      setCredentialValues({});
      onCreated(result);
      notify(
        result.webhookVerifyToken
          ? "Channel created. Verify token shown once."
          : "Channel created.",
      );
    } catch (error) {
      setErrors(channelFieldErrorMap(error));
      setFormError(channelErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent className="sm:max-w-2xl">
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
          <form onSubmit={(event) => void createChannel(event)} noValidate className="stack" style={{ gap: 14 }}>
            {showKindPicker ? (
              <fieldset className="channel-kind-picker" disabled={busy}>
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
                  placeholder="https://example.com"
                  rows={3}
                  disabled={busy}
                />
              </Field>
            ) : null}

            {entry.requiresRouting && isMessagingKind(entry.kind) ? (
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
                  disabled={busy}
                />
              </div>
            ) : null}

            {entry.credentialFields.length > 0 ? (
              <div>
                <div className="field-label" style={{ marginBottom: 8 }}>
                  Credentials
                </div>
                <MessagingCredentialFields
                  fields={entry.credentialFields}
                  values={credentialValues}
                  onChange={(key, value) => {
                    setCredentialValues((current) => ({ ...current, [key]: value }));
                    clearError(`credentials.${key}`);
                    clearError("credentials");
                  }}
                  errors={errors}
                  idPrefix={`${idPrefix}-create`}
                  disabled={busy}
                />
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={close} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" loading={busy} loadingLabel="Creating…">
                Create channel
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
