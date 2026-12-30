import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { CopyField } from "@kasitek-labs/ui/copy-field";
import { Disclosure } from "@kasitek-labs/ui/disclosure";
import { Notice } from "@kasitek-labs/ui/feedback";
import { useAgentsUi } from "../../context";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
  isChannelRevisionConflict,
} from "./channelsApi";
import { formatLastEvent, readinessLabel } from "./channelUtils";
import { MessagingCredentialFields } from "./MessagingCredentialFields";
import { MessagingRoutingFields } from "./MessagingRoutingFields";
import {
  buildCredentialPayload,
  buildRoutingConfig,
  routingDraftFromConfig,
  type MessagingRoutingDraft,
} from "./messagingChannelUtils";
import type {
  AgentChannel,
  ChannelCatalogueEntry,
  ChannelUpdateInput,
  MessagingChannelKind,
} from "./types";

export function MessagingChannelEditor({
  channel,
  entry,
  canEdit,
  onUpdated,
  onReload,
  onVerifyToken,
  notify,
}: {
  channel: AgentChannel;
  entry: ChannelCatalogueEntry;
  canEdit: boolean;
  onUpdated: (channel: AgentChannel) => void;
  onReload: () => Promise<void>;
  onVerifyToken: (token: string) => void;
  notify: (message: string, tone?: "success" | "info" | "danger") => void;
}) {
  const idPrefix = useId();
  const { navigate } = useAgentsUi();
  const kind = entry.kind as MessagingChannelKind;
  const managedByOAuthApp =
    channel.oauthAppSource === "deployment" || channel.oauthAppSource === "workspace";
  const [manualCredsOpen, setManualCredsOpen] = useState(false);
  const [routingDraft, setRoutingDraft] = useState<MessagingRoutingDraft>(() =>
    routingDraftFromConfig(kind, channel.config.routing),
  );
  const [credentialValues, setCredentialValues] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rotating, setRotating] = useState(false);
  const [rotateOpen, setRotateOpen] = useState(false);

  useEffect(() => {
    setRoutingDraft(routingDraftFromConfig(kind, channel.config.routing));
    setCredentialValues({});
    setErrors({});
    setFormError(null);
    setConflict(false);
  }, [channel, kind]);

  const clearError = (fieldPath: string) => {
    setErrors((current) => {
      if (!(fieldPath in current)) return current;
      const next = { ...current };
      delete next[fieldPath];
      return next;
    });
    setFormError(null);
    setConflict(false);
  };

  const saveConnection = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || saving || rotating) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    setConflict(false);
    const input: ChannelUpdateInput = {
      routing: buildRoutingConfig(kind, routingDraft),
    };
    const credentials = buildCredentialPayload(entry.credentialFields, credentialValues);
    if (Object.keys(credentials).length > 0) input.credentials = credentials;
    try {
      const updated = await channelsApi.update(channel.id, input, channel.revision);
      setCredentialValues({});
      onUpdated(updated);
      notify("Connection saved.");
    } catch (error) {
      setErrors(channelFieldErrorMap(error));
      setFormError(channelErrorMessage(error));
      setConflict(isChannelRevisionConflict(error));
    } finally {
      setSaving(false);
    }
  };

  const reloadChannel = async () => {
    if (saving || rotating) return;
    setSaving(true);
    setFormError(null);
    setConflict(false);
    try {
      await onReload();
      notify("Channel reloaded.");
    } catch (error) {
      setFormError(channelErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const rotateVerifyToken = async () => {
    if (!canEdit || saving || rotating) return;
    setRotating(true);
    setErrors({});
    setFormError(null);
    setConflict(false);
    try {
      const rotated = await channelsApi.rotateWebhookSecret(channel.id, channel.revision);
      onUpdated(rotated.channel);
      onVerifyToken(rotated.webhookVerifyToken);
      notify("Verify token rotated. Copy it now.");
    } catch (error) {
      setErrors(channelFieldErrorMap(error));
      setFormError(channelErrorMessage(error));
      setConflict(isChannelRevisionConflict(error));
      throw new Error(channelErrorMessage(error));
    } finally {
      setRotating(false);
    }
  };

  return (
    <Card className="card card-pad">
      <div className="row-between wrap" style={{ marginBottom: 12 }}>
        <div>
          <h3 className="card-title">Connection</h3>
          <p className="card-subtitle">
            Revision {channel.revision} · Last event {formatLastEvent(channel.lastEventAt)}
          </p>
        </div>
        {canEdit ? (
          <Button
            type="submit"
            form={`${idPrefix}-connection-form`}
            size="sm"
            loading={saving}
            loadingLabel="Saving…"
            disabled={rotating}
          >
            Save connection
          </Button>
        ) : null}
      </div>

      {formError ? (
        <Notice tone={conflict ? "warning" : "error"} style={{ marginBottom: 12 }}>
          <div>{formError}</div>
          {conflict ? (
            <div style={{ marginTop: 8 }}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                loading={saving}
                onClick={() => void reloadChannel()}
              >
                Reload channel
              </Button>
            </div>
          ) : null}
        </Notice>
      ) : null}

      <div className="stack" style={{ gap: 12, marginBottom: 14 }}>
        {managedByOAuthApp ? (
          <Notice tone="info">
            <div className="row-between wrap" style={{ gap: 8 }}>
              <span>
                {channel.oauthAppSource === "deployment"
                  ? "Connected via deployment Meta app."
                  : "Connected via workspace Meta app."}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => navigate("/connections/oauth-apps")}
              >
                Manage Meta app
              </Button>
            </div>
          </Notice>
        ) : null}
        {channel.webhookUrl ? (
          <CopyField value={channel.webhookUrl} label="webhook URL" copyLabel="Copy URL" />
        ) : (
          <Notice tone="warning">
            Webhook URL unavailable
            {channel.readiness.reason ? ` · ${readinessLabel(channel.readiness.reason)}` : ""}
          </Notice>
        )}
        {!managedByOAuthApp ? (
          <div className="row-between wrap" style={{ gap: 10 }}>
            <div className="muted" style={{ fontSize: 12 }}>
              Verify token:{" "}
              {channel.webhookSecretConfigured ? "Configured" : "Not configured"}
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canEdit || saving}
              loading={rotating}
              loadingLabel="Rotating…"
              onClick={() => setRotateOpen(true)}
            >
              Rotate verify token
            </Button>
          </div>
        ) : null}
      </div>

      <form
        id={`${idPrefix}-connection-form`}
        onSubmit={(event) => void saveConnection(event)}
        noValidate
      >
        <div className="field-label" style={{ marginBottom: 8 }}>
          Routing
        </div>
        <MessagingRoutingFields
          kind={kind}
          value={routingDraft}
          onChange={(next, field) => {
            setRoutingDraft(next);
            clearError(`routing.${field}`);
            clearError("routing");
          }}
          errors={errors}
          idPrefix={`${idPrefix}-routing`}
          disabled={!canEdit || saving || rotating}
        />

        {entry.credentialFields.length > 0 ? (
          managedByOAuthApp ? (
            <Disclosure
              summary="Advanced · Manual credentials"
              open={manualCredsOpen}
              onToggle={(event) => setManualCredsOpen(event.currentTarget.open)}
              className="channel-advanced-disclosure"
              style={{ marginTop: 14 }}
            >
              <div style={{ paddingTop: 10 }}>
                <MessagingCredentialFields
                  fields={entry.credentialFields}
                  values={credentialValues}
                  onChange={(key, value) => {
                    setCredentialValues((current) => ({ ...current, [key]: value }));
                    clearError(`credentials.${key}`);
                    clearError("credentials");
                  }}
                  errors={errors}
                  idPrefix={`${idPrefix}-connection`}
                  disabled={!canEdit || saving || rotating}
                  channel={channel}
                />
              </div>
            </Disclosure>
          ) : (
            <>
              <div className="field-label" style={{ margin: "14px 0 8px" }}>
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
                idPrefix={`${idPrefix}-connection`}
                disabled={!canEdit || saving || rotating}
                channel={channel}
              />
            </>
          )
        ) : null}
      </form>

      <ConfirmDialog
        open={rotateOpen}
        onOpenChange={setRotateOpen}
        title="Rotate verify token?"
        description="The previous verify token stops working immediately. Update the provider webhook configuration with the new token."
        confirmLabel="Rotate token"
        busyLabel="Rotating…"
        danger
        onConfirm={rotateVerifyToken}
      />
    </Card>
  );
}
