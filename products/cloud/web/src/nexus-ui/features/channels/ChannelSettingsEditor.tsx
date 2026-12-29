import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { ConfirmDialog } from "@kasitek-labs/ui/confirm-dialog";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import { Switch } from "@kasitek-labs/ui/switch";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
  isChannelRevisionConflict,
} from "./channelsApi";
import { formatLastEvent, limitBoundHint, limitFieldMeta } from "./channelUtils";
import type {
  AgentChannel,
  ChannelCatalogue,
  ChannelStatus,
  ChannelUsageLimits,
} from "./types";

function parseNumericInput(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function ChannelSettingsEditor({
  channel,
  catalogue,
  canEdit,
  onUpdated,
  onDeleted,
  onReload,
  notify,
}: {
  channel: AgentChannel;
  catalogue: ChannelCatalogue;
  canEdit: boolean;
  onUpdated: (channel: AgentChannel) => void;
  onDeleted: (channelId: string) => void;
  onReload: () => Promise<void>;
  notify: (message: string, tone?: "success" | "info" | "danger") => void;
}) {
  const idPrefix = useId();
  const [name, setName] = useState(channel.name);
  const [status, setStatus] = useState<ChannelStatus>(channel.status);
  const [limits, setLimits] = useState<Record<string, number | null>>(() => ({
    ...channel.config.limits,
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const bounds = catalogue.limits.bounds;
  const limitKeys = Object.keys(bounds) as Array<keyof ChannelUsageLimits>;

  useEffect(() => {
    setName(channel.name);
    setStatus(channel.status);
    setLimits({ ...channel.config.limits });
    setErrors({});
    setFormError(null);
    setConflict(false);
  }, [channel]);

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

  const saveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    setConflict(false);
    const limitsPayload = Object.fromEntries(
      limitKeys.map((key) => [key, limits[key] ?? null]),
    ) as unknown as ChannelUsageLimits;
    try {
      const updated = await channelsApi.update(
        channel.id,
        { name: name.trim(), status, limits: limitsPayload },
        channel.revision,
      );
      onUpdated(updated);
      notify("Channel settings saved.");
    } catch (error) {
      setErrors(channelFieldErrorMap(error));
      setFormError(channelErrorMessage(error));
      setConflict(isChannelRevisionConflict(error));
    } finally {
      setSaving(false);
    }
  };

  const reloadChannel = async () => {
    if (saving) return;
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

  const deleteChannel = async () => {
    try {
      await channelsApi.delete(channel.id);
      onDeleted(channel.id);
      notify("Channel deleted.");
    } catch (error) {
      throw new Error(channelErrorMessage(error));
    }
  };

  return (
    <Card className="card card-pad">
      <div className="row-between wrap" style={{ marginBottom: 12 }}>
        <div>
          <h3 className="card-title">Settings</h3>
          <p className="card-subtitle">
            Revision {channel.revision} · Last activity {formatLastEvent(channel.lastEventAt)}
          </p>
        </div>
        {canEdit ? (
          <Button
            type="submit"
            form={`${idPrefix}-settings-form`}
            size="sm"
            loading={saving}
            loadingLabel="Saving…"
          >
            Save settings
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

      <form
        id={`${idPrefix}-settings-form`}
        onSubmit={(event) => void saveSettings(event)}
        noValidate
      >
        <div className="channel-form-grid">
          <Field label="Channel name" htmlFor={`${idPrefix}-name`} error={errors.name}>
            <Input
              id={`${idPrefix}-name`}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                clearError("name");
              }}
              disabled={!canEdit}
            />
          </Field>
          <Field label="Active">
            <div className="row">
              <Switch
                checked={status === "active"}
                onCheckedChange={(checked) => {
                  setStatus(checked ? "active" : "paused");
                  clearError("status");
                }}
                disabled={!canEdit}
                aria-label="Channel active"
              />
              <span className="muted" style={{ fontSize: 12 }}>
                {status === "active" ? "Active" : "Paused"}
              </span>
            </div>
          </Field>
        </div>

        <div className="field-label" style={{ margin: "14px 0 8px" }}>
          Usage limits
        </div>
        <div className="channel-form-grid">
          {limitKeys.map((key) => {
            const bound = bounds[key];
            const meta = limitFieldMeta(key);
            const error = errors[`limits.${key}`];
            return (
              <Field
                key={key}
                label={meta.label}
                htmlFor={`${idPrefix}-limit-${key}`}
                hint={[meta.suffix, limitBoundHint(bound)].filter(Boolean).join(" · ")}
                error={error}
              >
                <Input
                  id={`${idPrefix}-limit-${key}`}
                  type="number"
                  min={bound.min}
                  max={bound.max}
                  value={limits[key] ?? ""}
                  onChange={(event) => {
                    setLimits((current) => ({
                      ...current,
                      [key]: parseNumericInput(event.target.value),
                    }));
                    clearError(`limits.${key}`);
                  }}
                  disabled={!canEdit}
                />
              </Field>
            );
          })}
        </div>
      </form>

      <div
        style={{
          borderTop: "1px solid var(--kt-line)",
          marginTop: 16,
          paddingTop: 14,
          display: "flex",
          justifyContent: "flex-end",
        }}
      >
        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={!canEdit}
          onClick={() => setDeleteOpen(true)}
        >
          Delete channel
        </Button>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Delete ${channel.name}?`}
        description="Deletes the channel and revokes visitor access."
        confirmLabel="Delete channel"
        busyLabel="Deleting…"
        danger
        onConfirm={deleteChannel}
      />
    </Card>
  );
}
