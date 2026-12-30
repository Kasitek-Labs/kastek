import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Card } from "@kasitek-labs/ui/card";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Switch } from "@kasitek-labs/ui/switch";
import { Textarea } from "@kasitek-labs/ui/textarea";
import {
  channelErrorMessage,
  channelFieldErrorMap,
  channelsApi,
  isChannelRevisionConflict,
} from "./channelsApi";
import { WebsiteAppearancePreview } from "./WebsiteAppearancePreview";
import type { AgentChannel, ChannelCatalogue, WebsiteAppearance } from "./types";

type NumericAppearanceKey =
  | "launcherSize"
  | "windowWidth"
  | "windowHeight"
  | "borderRadius"
  | "launcherOffset";

type AppearanceDraft = Omit<WebsiteAppearance, NumericAppearanceKey> & {
  [K in NumericAppearanceKey]: number | null;
};

const numericAppearanceKeys: NumericAppearanceKey[] = [
  "launcherSize",
  "windowWidth",
  "windowHeight",
  "borderRadius",
  "launcherOffset",
];

function storedAppearance(channel: AgentChannel, catalogue: ChannelCatalogue): WebsiteAppearance {
  return channel.config.appearance ?? catalogue.defaultWebsiteAppearance ?? catalogue.defaultAppearance;
}

function draftFromAppearance(appearance: WebsiteAppearance): AppearanceDraft {
  return { ...appearance };
}

function parseNumericInput(value: string): number | null {
  if (value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function previewAppearanceFrom(
  draft: AppearanceDraft,
  quickReplies: string[],
): Partial<WebsiteAppearance> {
  const next: Record<string, unknown> = { ...draft, quickReplies };
  for (const key of numericAppearanceKeys) {
    if (next[key] === null) delete next[key];
  }
  return next as Partial<WebsiteAppearance>;
}

export function WebsiteAppearanceEditor({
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
  const initialAppearance = storedAppearance(channel, catalogue);
  const [draft, setDraft] = useState<AppearanceDraft>(() => draftFromAppearance(initialAppearance));
  const [quickRepliesText, setQuickRepliesText] = useState(() =>
    initialAppearance.quickReplies.join("\n"),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sizeSettingsOpen, setSizeSettingsOpen] = useState(false);

  useEffect(() => {
    const next = storedAppearance(channel, catalogue);
    setDraft(draftFromAppearance(next));
    setQuickRepliesText(next.quickReplies.join("\n"));
    setErrors({});
    setFormError(null);
    setConflict(false);
  }, [channel, catalogue]);

  const quickReplies = useMemo(
    () =>
      quickRepliesText
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean),
    [quickRepliesText],
  );
  const previewAppearance = useMemo(
    () => previewAppearanceFrom(draft, quickReplies),
    [draft, quickReplies],
  );

  const updateField = <K extends keyof AppearanceDraft>(key: K, value: AppearanceDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      const next = { ...current };
      delete next[`appearance.${String(key)}`];
      delete next.appearance;
      return next;
    });
    setFormError(null);
    setConflict(false);
  };

  const updateQuickReplies = (value: string) => {
    setQuickRepliesText(value);
    setErrors((current) => {
      const next = { ...current };
      delete next["appearance.quickReplies"];
      delete next.appearance;
      return next;
    });
    setFormError(null);
    setConflict(false);
  };

  const fieldError = (key: keyof AppearanceDraft | "quickReplies") =>
    errors[`appearance.${String(key)}`];

  const saveAppearance = async (event: FormEvent) => {
    event.preventDefault();
    if (!canEdit || saving) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    setConflict(false);
    const appearance = { ...draft, quickReplies } as WebsiteAppearance;
    try {
      const updated = await channelsApi.update(
        channel.id,
        { appearance },
        channel.revision,
      );
      onUpdated(updated);
      notify("Widget appearance saved.");
    } catch (error) {
      const nextErrors = channelFieldErrorMap(error);
      setErrors(nextErrors);
      if (numericAppearanceKeys.some((key) => nextErrors[`appearance.${key}`])) {
        setSizeSettingsOpen(true);
      }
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

  const accentValue = /^#[0-9a-fA-F]{6}$/.test(draft.accent) ? draft.accent : "#000000";

  return (
    <div className="channel-appearance-grid">
      <form onSubmit={(event) => void saveAppearance(event)} noValidate>
        <Card className="card card-pad channel-appearance-controls">
          <div className="row-between wrap channel-appearance-heading">
            <div>
              <h3 className="card-title">Appearance</h3>
            </div>
            {canEdit ? (
              <Button type="submit" size="sm" loading={saving} loadingLabel="Saving…">
                Save changes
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

          <section className="channel-appearance-section" aria-labelledby={`${idPrefix}-identity-heading`}>
            <h4 id={`${idPrefix}-identity-heading`}>Identity</h4>
            <div className="channel-form-grid">
              <Field label="Title" htmlFor={`${idPrefix}-title`} error={fieldError("title")}>
                <Input
                  id={`${idPrefix}-title`}
                  value={draft.title}
                  onChange={(event) => updateField("title", event.target.value)}
                  disabled={!canEdit}
                />
              </Field>
              <Field label="Subtitle" htmlFor={`${idPrefix}-subtitle`} error={fieldError("subtitle")}>
                <Input
                  id={`${idPrefix}-subtitle`}
                  value={draft.subtitle}
                  onChange={(event) => updateField("subtitle", event.target.value)}
                  disabled={!canEdit}
                />
              </Field>

              <div className="channel-field-span">
                <Field label="Greeting" htmlFor={`${idPrefix}-greeting`} error={fieldError("greeting")}>
                  <Textarea
                    id={`${idPrefix}-greeting`}
                    value={draft.greeting}
                    onChange={(event) => updateField("greeting", event.target.value)}
                    disabled={!canEdit}
                    rows={3}
                  />
                </Field>
              </div>

              <div className="channel-field-span">
                <Field label="Avatar URL" htmlFor={`${idPrefix}-avatar`} error={fieldError("avatarUrl")}>
                  <Input
                    id={`${idPrefix}-avatar`}
                    value={draft.avatarUrl}
                    onChange={(event) => updateField("avatarUrl", event.target.value)}
                    disabled={!canEdit}
                    inputMode="url"
                    placeholder="https://example.com/avatar.png"
                  />
                </Field>
              </div>

              <div className="channel-field-span">
                <Field
                  label="Quick replies"
                  htmlFor={`${idPrefix}-quick-replies`}
                  hint="One per line. Up to five."
                  error={fieldError("quickReplies")}
                >
                  <Textarea
                    id={`${idPrefix}-quick-replies`}
                    value={quickRepliesText}
                    onChange={(event) => updateQuickReplies(event.target.value)}
                    disabled={!canEdit}
                    rows={3}
                  />
                </Field>
              </div>
            </div>
          </section>

          <section className="channel-appearance-section" aria-labelledby={`${idPrefix}-style-heading`}>
            <h4 id={`${idPrefix}-style-heading`}>Style</h4>
            <fieldset className="channel-theme-picker" disabled={!canEdit}>
              <legend>Theme</legend>
              <div className="channel-theme-options">
                {(["light", "dark"] as const).map((theme) => (
                  <label key={theme} className="channel-theme-option" data-selected={draft.theme === theme}>
                    <input
                      type="radio"
                      name={`${idPrefix}-theme`}
                      value={theme}
                      checked={draft.theme === theme}
                      onChange={() => updateField("theme", theme)}
                    />
                    <span className="channel-theme-sample" data-theme={theme} aria-hidden="true">
                      <span /><span /><span />
                    </span>
                    <span>{theme === "light" ? "Light" : "Dark"}</span>
                  </label>
                ))}
              </div>
              {fieldError("theme") ? <span className="kt-field-note kt-error" role="alert">{fieldError("theme")}</span> : null}
            </fieldset>
            <Field label="Accent color" htmlFor={`${idPrefix}-accent`} error={fieldError("accent")}>
              <div className="channel-color-row">
                <Input
                  type="color"
                  className="channel-color-picker"
                  style={{ width: 40, minWidth: 40, flex: "0 0 40px" }}
                  aria-label="Accent color picker"
                  value={accentValue}
                  onChange={(event) => updateField("accent", event.target.value)}
                  disabled={!canEdit}
                />
                <Input
                  id={`${idPrefix}-accent`}
                  className="channel-color-value"
                  style={{ minWidth: 0, width: 0, flex: 1 }}
                  value={draft.accent}
                  onChange={(event) => updateField("accent", event.target.value)}
                  disabled={!canEdit}
                  spellCheck={false}
                />
              </div>
            </Field>
            <div className="channel-accent-presets" role="group" aria-label="Accent presets">
              {[
                ["Indigo", "#4338ca"], ["Violet", "#7c3aed"], ["Blue", "#2563eb"],
                ["Emerald", "#047857"], ["Rose", "#be185d"], ["Slate", "#334155"],
              ].map(([name, color]) => (
                <button
                  key={color}
                  type="button"
                  className="channel-accent-swatch"
                  style={{ backgroundColor: color }}
                  aria-label={`${name} accent`}
                  aria-pressed={draft.accent.toLowerCase() === color}
                  disabled={!canEdit}
                  onClick={() => updateField("accent", color)}
                />
              ))}
            </div>
          </section>

          <section className="channel-appearance-section" aria-labelledby={`${idPrefix}-launcher-heading`}>
            <h4 id={`${idPrefix}-launcher-heading`}>Launcher</h4>
            <div className="channel-form-grid">
              <Field label="Position" htmlFor={`${idPrefix}-position`} error={fieldError("position")}>
                <Select
                  value={draft.position}
                  onValueChange={(value) =>
                    updateField("position", value as WebsiteAppearance["position"])
                  }
                  disabled={!canEdit}
                >
                  <SelectTrigger
                    id={`${idPrefix}-position`}
                    className="select-input"
                    aria-label="Position"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="bottom-right">Bottom right</SelectItem>
                    <SelectItem value="bottom-left">Bottom left</SelectItem>
                  </SelectContent>
                </Select>
              </Field>

              <Field
                label="Launcher label"
                htmlFor={`${idPrefix}-launcher-label`}
                error={fieldError("launcherLabel")}
              >
                <Input
                  id={`${idPrefix}-launcher-label`}
                  value={draft.launcherLabel}
                  onChange={(event) => updateField("launcherLabel", event.target.value)}
                  disabled={!canEdit}
                />
              </Field>
              <div className="channel-field-span channel-branding-row">
                <label htmlFor={`${idPrefix}-branding`}>KasiTek branding</label>
                <Switch
                  id={`${idPrefix}-branding`}
                  checked={draft.showBranding}
                  onCheckedChange={(checked) => updateField("showBranding", checked)}
                  disabled={!canEdit}
                  aria-label="Show KasiTek branding"
                />
              </div>
            </div>
          </section>

          <details
            className="channel-appearance-section channel-size-settings"
            open={sizeSettingsOpen}
            onToggle={(event) => setSizeSettingsOpen(event.currentTarget.open)}
          >
            <summary>Size and spacing <span className="muted">px</span></summary>
            <div className="channel-form-grid">
              <Field
                label="Launcher size"
                htmlFor={`${idPrefix}-launcher-size`}
                error={fieldError("launcherSize")}
              >
                <Input
                  id={`${idPrefix}-launcher-size`}
                  type="number"
                  value={draft.launcherSize ?? ""}
                  onChange={(event) =>
                    updateField("launcherSize", parseNumericInput(event.target.value))
                  }
                  disabled={!canEdit}
                />
              </Field>
              <Field
                label="Screen offset"
                htmlFor={`${idPrefix}-launcher-offset`}
                error={fieldError("launcherOffset")}
              >
                <Input
                  id={`${idPrefix}-launcher-offset`}
                  type="number"
                  value={draft.launcherOffset ?? ""}
                  onChange={(event) =>
                    updateField("launcherOffset", parseNumericInput(event.target.value))
                  }
                  disabled={!canEdit}
                />
              </Field>
              <Field
                label="Window width"
                htmlFor={`${idPrefix}-window-width`}
                error={fieldError("windowWidth")}
              >
                <Input
                  id={`${idPrefix}-window-width`}
                  type="number"
                  value={draft.windowWidth ?? ""}
                  onChange={(event) =>
                    updateField("windowWidth", parseNumericInput(event.target.value))
                  }
                  disabled={!canEdit}
                />
              </Field>
              <Field
                label="Window height"
                htmlFor={`${idPrefix}-window-height`}
                error={fieldError("windowHeight")}
              >
                <Input
                  id={`${idPrefix}-window-height`}
                  type="number"
                  value={draft.windowHeight ?? ""}
                  onChange={(event) =>
                    updateField("windowHeight", parseNumericInput(event.target.value))
                  }
                  disabled={!canEdit}
                />
              </Field>
              <Field
                label="Corner radius"
                htmlFor={`${idPrefix}-radius`}
                error={fieldError("borderRadius")}
              >
                <Input
                  id={`${idPrefix}-radius`}
                  type="number"
                  value={draft.borderRadius ?? ""}
                  onChange={(event) =>
                    updateField("borderRadius", parseNumericInput(event.target.value))
                  }
                  disabled={!canEdit}
                />
              </Field>
            </div>
          </details>
        </Card>
      </form>

      <Card className="card card-pad channel-appearance-preview-card">
        <WebsiteAppearancePreview
          appearance={previewAppearance}
          dimensionsLabel={`${draft.windowWidth ?? "—"} × ${draft.windowHeight ?? "—"}`}
        />
      </Card>
    </div>
  );
}
