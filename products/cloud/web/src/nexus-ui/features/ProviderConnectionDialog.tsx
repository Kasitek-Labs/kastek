import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  clearProviderModelCache,
  createProviderConnection,
  providerErrorCode,
  providerErrorStatus,
  providerErrorMessage,
  testProviderConnection,
  updateProviderConnection,
  type ProviderCatalogueBrand,
  type ProviderCatalogueField,
  type ProviderCataloguePreset,
  type ProviderConnection,
  type ProviderConnectionTestResult,
  type ProviderDefaultBinding,
} from "../providerConnections";
import {
  buildConnectionCreateInput,
  buildConnectionUpdateInput,
  type ConnectionFormPayload,
} from "../providerPicker";

export type { ConnectionFormPayload } from "../providerPicker";

export function uniqueConnectionName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((name) => name.trim().toLowerCase()));
  if (!taken.has(base.trim().toLowerCase())) return base;
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base} ${index}`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return `${base} ${Date.now().toString(36)}`;
}

export interface ProviderConnectionSubmitResult {
  connection: ProviderConnection | null;
  default: ProviderDefaultBinding | null;
}

/** Shared live create/update flow used by Providers and the agent model picker. */
export async function submitProviderConnection(
  payload: ConnectionFormPayload,
  context: {
    defaultBinding: ProviderDefaultBinding | null;
    existingConnection?: ProviderConnection | null;
  },
): Promise<ProviderConnectionSubmitResult> {
  if (payload.kind === "connect") {
    const input = buildConnectionCreateInput(payload, context.defaultBinding);
    const result = await createProviderConnection(input, payload.idempotencyKey);
    clearProviderModelCache();
    return {
      connection: result.connection ?? null,
      default: result.default ?? null,
    };
  }
  if (!payload.connectionId) throw new Error("Connection not found");
  const existing = context.existingConnection ?? null;
  const result = await updateProviderConnection(
    payload.connectionId,
    buildConnectionUpdateInput(payload, existing),
  );
  clearProviderModelCache(payload.connectionId);
  return {
    connection: result.connection ?? existing,
    default: null,
  };
}

export function ConnectionFormDialog({
  mode,
  brand,
  presets,
  initialPresetId,
  connection,
  existingNames,
  hasDefaultBinding,
  localEndpointsApproved,
  onClose,
  onSubmit,
  returnFocusRef,
}: {
  mode: "connect" | "edit";
  brand?: ProviderCatalogueBrand;
  presets: ProviderCataloguePreset[];
  initialPresetId: string;
  connection: ProviderConnection | null;
  existingNames: string[];
  hasDefaultBinding: boolean;
  localEndpointsApproved: boolean;
  onClose: () => void;
  onSubmit: (payload: ConnectionFormPayload) => Promise<void>;
  returnFocusRef?: RefObject<HTMLElement | null>;
}) {
  const idPrefix = useId();
  const idempotencyKey = useRef(
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `pc-${Date.now()}-${Math.random().toString(36).slice(2)}`,
  );
  const initialPreset = presets.find((preset) => preset.id === initialPresetId) ?? presets[0];
  const [presetId, setPresetId] = useState(initialPreset?.id ?? initialPresetId);
  const preset = presets.find((entry) => entry.id === presetId) ?? initialPreset;
  const presetDefaultBase = preset?.defaultBaseUrl ?? "";
  const connectionBaseDiffers =
    mode === "edit" && connection ? connection.baseUrl !== presetDefaultBase : false;
  const initialSettings = connection?.settings ?? {};
  const [name, setName] = useState(
    mode === "edit" && connection
      ? connection.name
      : uniqueConnectionName(brand?.name ?? preset?.brandName ?? "Provider", existingNames),
  );
  const [baseUrl, setBaseUrl] = useState(mode === "edit" && connection ? connection.baseUrl : "");
  const [apiKey, setApiKey] = useState("");
  const [settings, setSettings] = useState<Record<string, string>>(initialSettings);
  const [model, setModel] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(
    Boolean(preset?.isCustom || connectionBaseDiffers || Object.keys(initialSettings).length > 0),
  );
  const [testState, setTestState] = useState<
    | { status: "idle" }
    | { status: "testing" }
    | { status: "success"; result: ProviderConnectionTestResult }
    | { status: "error"; message: string }
  >({ status: "idle" });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(
    typeof document !== "undefined" && document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );

  useEffect(() => {
    return () => {
      const previous = previousFocusRef.current;
      if (previous && previous.isConnected) previous.focus();
      else returnFocusRef?.current?.focus();
    };
    // Focus restoration only runs when this dialog instance mounts/unmounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setSetting = (key: string, value: string) => {
    setSettings((current) => {
      const next = { ...current };
      if (value.trim()) next[key] = value;
      else delete next[key];
      return next;
    });
  };

  const changePreset = (nextId: string) => {
    setPresetId(nextId);
    // Changing destination clears typed sensitive input.
    setApiKey("");
    setBaseUrl("");
    setSettings({});
    setTestState({ status: "idle" });
    setFormError(null);
    const nextPreset = presets.find((entry) => entry.id === nextId);
    setAdvancedOpen(Boolean(nextPreset?.isCustom));
  };

  const destinationChanged =
    mode === "edit" &&
    connection !== null &&
    preset !== undefined &&
    (presetId !== connection.presetId ||
      (baseUrl.trim() || presetDefaultBase) !== connection.baseUrl);

  const fields = preset?.configurableFields ?? [];
  const baseUrlField = fields.find((field) => field.key === "baseUrl");
  const apiKeyField = fields.find((field) => field.key === "apiKey");
  const extraFields = fields.filter((field) => field.key !== "baseUrl" && field.key !== "apiKey");
  const primaryExtraFields = extraFields.filter((field) => !field.advanced);
  const advancedExtraFields = extraFields.filter((field) => field.advanced);
  const effectiveBaseUrl = (baseUrl.trim() || presetDefaultBase).replace(/\/+$/, "");
  const isLocalOrCustom =
    Boolean(preset?.apiKeyOptional) ||
    Boolean(preset?.isCustom) ||
    /^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(effectiveBaseUrl);

  const validate = (forSave: boolean): string | null => {
    if (forSave && !name.trim()) return "Connection name is required.";
    if (!preset) return "Select a provider.";
    if (baseUrlField?.required && !(baseUrl.trim() || presetDefaultBase)) {
      return "Endpoint URL is required for this provider.";
    }
    try {
      if (effectiveBaseUrl) new URL(effectiveBaseUrl);
    } catch {
      return "Endpoint URL must be a valid URL including http:// or https://.";
    }
    for (const field of extraFields) {
      if (field.required && !settings[field.key]?.trim()) {
        return `${field.label} is required.`;
      }
    }
    if (forSave) {
      const existingKey = mode === "edit" && Boolean(connection?.hasApiKey || connection?.hasSecretReference);
      if (baseUrlField?.required && !baseUrl.trim() && !presetDefaultBase) {
        return "Endpoint URL is required for this provider.";
      }
      if (!preset.apiKeyOptional && !apiKey.trim()) {
        if (!existingKey) return "Paste the provider API key.";
        if (destinationChanged) return "Enter a new API key because the provider or endpoint changed.";
      }
    }
    return null;
  };

  const runTest = async () => {
    const validation = validate(false);
    if (validation) {
      setTestState({ status: "error", message: validation });
      return;
    }
    if (!preset) return;
    setTestState({ status: "testing" });
    setFormError(null);
    const payloadSettings = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value),
    );
    const input = {
      ...(mode === "edit" && connection ? { connectionId: connection.id } : {}),
      presetId,
      ...(effectiveBaseUrl ? { baseUrl: effectiveBaseUrl } : {}),
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      ...(Object.keys(payloadSettings).length ? { settings: payloadSettings } : {}),
    };
    try {
      const result = await testProviderConnection(input);
      setTestState({ status: "success", result });
    } catch (error) {
      const code = providerErrorCode(error);
      setTestState({
        status: "error",
        message: `${providerErrorMessage(error)}${code ? ` (${code})` : ""}`,
      });
    }
  };

  const submit = async () => {
    if (saving) return;
    const validation = validate(true);
    if (validation) {
      setFormError(validation);
      return;
    }
    if (!preset) return;
    setSaving(true);
    setFormError(null);
    const payloadSettings = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value),
    );
    try {
      await onSubmit({
        kind: mode,
        ...(mode === "edit" && connection ? { connectionId: connection.id } : {}),
        name: name.trim(),
        presetId,
        baseUrl: effectiveBaseUrl,
        apiKey: apiKey.trim(),
        settings: payloadSettings,
        ...(mode === "connect" && !hasDefaultBinding && model.trim() ? { model: model.trim() } : {}),
        ...(mode === "connect" ? { idempotencyKey: idempotencyKey.current } : {}),
      });
    } catch (error) {
      const code = providerErrorCode(error);
      const status = providerErrorStatus(error);
      setFormError(
        `${providerErrorMessage(error)}${code ? ` (${code})` : ""}${status === 409 ? " Reload the connection before saving again." : ""}`,
      );
    } finally {
      setSaving(false);
    }
  };

  const closeSafely = () => {
    if (saving) return;
    setApiKey("");
    onClose();
  };

  const handleBodyKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.nativeEvent.isComposing || event.key !== "Enter") return;
    const target = event.target as HTMLElement | null;
    if (!target || target.tagName !== "INPUT") return;
    const input = target as HTMLInputElement;
    if (input.type === "checkbox" || input.type === "radio" || input.type === "button" || input.type === "submit") return;
    event.preventDefault();
    event.stopPropagation();
    void submit();
  };

  const title = mode === "edit" ? `Edit ${connection?.name ?? "connection"}` : `Connect ${brand?.name ?? preset?.brandName ?? "provider"}`;
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) closeSafely();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="stack" style={{ gap: 12 }} onKeyDown={handleBodyKeyDown}>
          {mode === "connect" && presets.length > 1 ? (
            <Field label="Protocol variant" htmlFor={`${idPrefix}-protocol-variant`}>
              <Select value={presetId} onValueChange={changePreset} disabled={saving}>
                <SelectTrigger
                  id={`${idPrefix}-protocol-variant`}
                  aria-label="Protocol variant"
                  className="w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {presets.map((entry) => (
                    <SelectItem key={entry.id} value={entry.id}>
                      {entry.variantName || entry.displayName} — {entry.protocol}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          ) : null}

          {isLocalOrCustom ? (
            <Notice tone="info">
              <span className="inline-flex items-start gap-2">
                <Icon name="ShieldCheck" size={16} />
                <span>
                  Localhost refers to the Agent Server.
                  {!localEndpointsApproved ? <> Enable <span className="mono">PROVIDER_ALLOW_LOCAL_ENDPOINTS=true</span> for private endpoints.</> : null}
                </span>
              </span>
            </Notice>
          ) : null}

          <TextField
            ref={nameInputRef}
            id={`${idPrefix}-connection-name`}
            label="Connection name"
            aria-label="Connection name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (formError) setFormError(null);
            }}
            placeholder={brand?.name ?? "e.g. Production account"}
            autoFocus
            disabled={saving}
          />

          {primaryExtraFields.map((field) => renderExtraField(field, settings[field.key] ?? "", setSetting, `${idPrefix}-${field.key}`, saving, testState.status === "testing"))}

          {apiKeyField ? (
            <PasswordField
              key={`${presetId}-${connection?.id ?? "new"}-${apiKeyField.key}`}
              id={`${idPrefix}-api-key`}
              label={apiKeyField.label || "API key"}
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                if (formError) setFormError(null);
              }}
              autoComplete="off"
              placeholder={
                mode === "edit" && connection?.hasApiKey
                  ? destinationChanged
                    ? "Destination changed — enter a new key"
                    : "Saved key — leave blank to keep it"
                  : mode === "edit" && connection?.hasSecretReference
                    ? "Saved secret reference — enter a new key to replace it"
                    : preset?.apiKeyOptional
                      ? "Optional for this provider"
                      : "Paste the provider API key"
              }
              hint={
                [
                  mode === "edit" && destinationChanged ? "Enter a new key for this endpoint." : null,
                  preset?.apiKeyOptional ? "Optional" : null,
                ]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
            />
          ) : null}

          <div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((value) => !value)}
            >
              <Icon name={advancedOpen ? "ChevronDown" : "ChevronRight"} size={14} /> Advanced
            </Button>
          </div>
          {advancedOpen ? (
            <div className="stack" style={{ gap: 12 }}>
              {baseUrlField ? (
                <TextField
                  id={`${idPrefix}-base-url`}
                  label={baseUrlField.label || "Endpoint URL"}
                  aria-label={baseUrlField.label || "Endpoint URL"}
                  value={baseUrl}
                  onChange={(event) => {
                    if (event.target.value !== baseUrl && apiKey) setApiKey("");
                    setBaseUrl(event.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder={preset?.defaultBaseUrl || "https://gateway.example.com/v1"}
                  disabled={saving}
                  hint={
                    [
                      preset?.defaultBaseUrl
                        ? `Leave blank to use ${preset.defaultBaseUrl}.`
                        : baseUrlField.description,
                      !baseUrlField.required && Boolean(preset?.defaultBaseUrl) ? "Optional" : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  error={
                    baseUrlField.required && !baseUrl.trim() && !presetDefaultBase
                      ? baseUrlField.description ?? "Endpoint URL is required."
                      : undefined
                  }
                />
              ) : null}
              {advancedExtraFields.map((field) =>
                renderExtraField(field, settings[field.key] ?? "", setSetting, `${idPrefix}-${field.key}`, saving, testState.status === "testing"),
              )}
              {mode === "connect" && !hasDefaultBinding ? (
                <TextField
                  id={`${idPrefix}-default-model`}
                  label="Default model"
                  aria-label="Default model"
                  value={model}
                  onChange={(event) => setModel(event.target.value)}
                  placeholder="Model ID"
                  disabled={saving}
                  hint="Optional"
                />
              ) : null}
            </div>
          ) : null}

          {testState.status === "success" ? (
            <Notice tone="info" role="status">
              <span className="inline-flex items-start gap-2">
                <Icon name="CheckCircle2" size={16} />
                <span>
                  Connection verified · {testState.result.models} model{testState.result.models === 1 ? "" : "s"}
                  {testState.result.truncated ? " (list truncated)" : ""} · {testState.result.latencyMs} ms
                </span>
              </span>
            </Notice>
          ) : testState.status === "error" ? (
            <Notice tone="warning" role="alert">
              <span className="inline-flex items-start gap-2">
                <Icon name="AlertTriangle" size={16} />
                <span>{testState.message}</span>
              </span>
            </Notice>
          ) : null}

          {formError ? (
            <Notice tone="warning" role="alert">
              <span className="inline-flex items-start gap-2">
                <Icon name="AlertTriangle" size={16} />
                <span>{formError}</span>
              </span>
            </Notice>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={closeSafely} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" variant="outline" onClick={() => void runTest()} disabled={saving || testState.status === "testing"}>
            {testState.status === "testing" ? "Testing…" : "Test connection"}
          </Button>
          <Button type="button" variant="default" onClick={() => void submit()} disabled={saving}>
            {saving ? "Saving…" : mode === "edit" ? "Save changes" : "Connect"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function renderExtraField(
  field: ProviderCatalogueField,
  value: string,
  setSetting: (key: string, value: string) => void,
  id: string,
  saving: boolean,
  testing: boolean,
) {
  return (
    <TextField
      key={field.key}
      id={id}
      label={field.label}
      hint={[field.description, !field.required ? "Optional" : null].filter(Boolean).join(" ") || undefined}
      value={value}
      onChange={(event) => setSetting(field.key, event.target.value)}
      placeholder={field.placeholder}
      disabled={saving || testing}
    />
  );
}
