import { useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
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

export function ChannelCreateForm({
  agentId,
  entry,
  entries,
  catalogue,
  canEdit,
  onKindChange,
  onCreated,
  onCancel,
  notify,
}: {
  agentId: string;
  entry: ChannelCatalogueEntry;
  entries: readonly ChannelCatalogueEntry[];
  catalogue: ChannelCatalogue;
  canEdit: boolean;
  onKindChange: (kind: ChannelKind) => void;
  onCreated: (result: ChannelCreateResult) => void;
  onCancel?: () => void;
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
    <Card className="card card-pad">
      <h3 className="card-title">{entry.label}</h3>
      <p className="card-subtitle" style={{ marginBottom: 14 }}>
        {entry.description}
      </p>

      {formError ? (
        <Notice tone="error" style={{ marginBottom: 12 }}>
          {formError}
        </Notice>
      ) : null}

      {!canEdit ? (
        <Notice tone="info">Author access is required to create channels.</Notice>
      ) : (
        <form onSubmit={(event) => void createChannel(event)} noValidate>
          <fieldset className="channel-kind-picker" disabled={busy}>
            <legend className="field-label">Channel type</legend>
            <div className="channel-kind-grid">
              {entries.map((item) => (
                <label
                  key={item.kind}
                  className="channel-kind-card"
                  data-selected={item.kind === entry.kind}
                >
                  <input
                    type="radio"
                    name={`${idPrefix}-kind`}
                    value={item.kind}
                    checked={item.kind === entry.kind}
                    onChange={() => onKindChange(item.kind)}
                  />
                  <span className="channel-kind-logo" data-kind={item.kind}>
                    {item.kind === "website" ? (
                      <Icon name="Globe" size={26} />
                    ) : (
                      <SocialBrandIcon
                        brand={item.kind === "facebook" ? "messenger" : item.kind}
                        size={26}
                      />
                    )}
                  </span>
                  <span className="channel-kind-label">{item.label}</span>
                  <span className="channel-kind-description">{item.description}</span>
                </label>
              ))}
            </div>
          </fieldset>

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
            <div style={{ marginTop: entry.requiresOrigins ? 14 : 0 }}>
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
            <div style={{ marginTop: 14 }}>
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

          <div className="row wrap" style={{ gap: 8, marginTop: 14 }}>
            {onCancel ? (
              <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
                Cancel
              </Button>
            ) : null}
            <Button type="submit" loading={busy} loadingLabel="Creating…">
              Create channel
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
