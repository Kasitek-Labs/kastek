import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
  isChannelRevisionConflict,
} from "./channelsApi";
import { normalizeOriginInput } from "./channelUtils";
import type { AgentChannel, ChannelCatalogue } from "./types";

export function WebsiteDomainsEditor({
  channel,
  catalogue,
  canEdit,
  onUpdated,
  onReload,
  notify,
}: {
  channel: AgentChannel;
  catalogue: ChannelCatalogue;
  canEdit: boolean;
  onUpdated: (channel: AgentChannel) => void;
  onReload: () => Promise<void>;
  notify: (message: string, tone?: "success" | "info" | "danger") => void;
}) {
  const idPrefix = useId();
  const [origins, setOrigins] = useState<string[]>(() => [...channel.config.allowedOrigins]);
  const [pendingOrigin, setPendingOrigin] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setOrigins([...channel.config.allowedOrigins]);
    setPendingOrigin("");
    setErrors({});
    setFormError(null);
    setConflict(false);
  }, [channel]);

  const maxOrigins = catalogue.allowedOrigins.max;
  const atLimit = origins.length >= maxOrigins;

  const addOrigin = (event?: FormEvent) => {
    event?.preventDefault();
    if (!canEdit || atLimit) return;
    const value = normalizeOriginInput(pendingOrigin);
    if (!value) return;
    setOrigins((current) => [...current, value]);
    setPendingOrigin("");
    setErrors({});
    setFormError(null);
    setConflict(false);
  };

  const removeOrigin = (index: number) => {
    if (!canEdit) return;
    setOrigins((current) => current.filter((_, position) => position !== index));
    setErrors({});
    setFormError(null);
    setConflict(false);
  };

  const saveOrigins = async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    setConflict(false);
    try {
      const updated = await channelsApi.update(
        channel.id,
        { allowedOrigins: origins },
        channel.revision,
      );
      onUpdated(updated);
      notify("Allowed origins saved.");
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

  const generalOriginError = errors.allowedOrigins;

  return (
    <Card className="card card-pad">
      <div className="row-between wrap" style={{ marginBottom: 12 }}>
        <div>
          <h3 className="card-title">Allowed origins</h3>
          <p className="card-subtitle">Revision {channel.revision}</p>
        </div>
        {canEdit ? (
          <Button
            type="button"
            size="sm"
            loading={saving}
            loadingLabel="Saving…"
            onClick={() => void saveOrigins()}
          >
            Save domains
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

      {generalOriginError ? (
        <Notice tone="error" style={{ marginBottom: 12 }}>
          {generalOriginError}
        </Notice>
      ) : null}

      <form className="row wrap" onSubmit={addOrigin} style={{ marginBottom: 12 }}>
        <Input
          id={`${idPrefix}-origin`}
          aria-label="Origin"
          value={pendingOrigin}
          onChange={(event) => setPendingOrigin(event.target.value)}
          placeholder="example.com"
          disabled={!canEdit || atLimit}
          style={{ flex: "1 1 260px", minWidth: 0 }}
        />
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={!canEdit || atLimit || !pendingOrigin.trim()}
        >
          Add origin
        </Button>
      </form>
      <p className="field-hint" style={{ marginBottom: 12 }}>
        {`Exact origins. Up to ${maxOrigins}.`}
      </p>

      {origins.length === 0 ? (
        <p className="muted" style={{ fontSize: 12.5 }}>
          No allowed origins.
        </p>
      ) : (
        <ul className="plain-list">
          {origins.map((origin, index) => {
            const error = errors[`allowedOrigins[${index}]`];
            return (
              <li key={`${index}-${origin}`} className="channel-origin-row">
                <div className="row-between" style={{ gap: 10 }}>
                  <code style={{ overflowWrap: "anywhere", fontSize: 12 }}>{origin}</code>
                  {canEdit ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${origin}`}
                      disabled={saving}
                      onClick={() => removeOrigin(index)}
                    >
                      <Icon name="X" size={14} />
                    </Button>
                  ) : null}
                </div>
                {error ? (
                  <span role="alert" className="field-hint" style={{ color: "var(--kt-red)" }}>
                    {error}
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
