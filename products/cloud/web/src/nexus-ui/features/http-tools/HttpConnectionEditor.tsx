"use client";

import { useMemo, useState } from "react";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field, PasswordField, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import { Input } from "@kasitek-labs/ui/input";
import {
  AUTH_TYPE_OPTIONS,
  buildConnectionPayload,
  buildRotateRequest,
  connectionAuthSummary,
  connectionFormFromView,
  emptyAuthHeaderRow,
  emptyConnectionForm,
  HTTP_CONNECTION_SIGNING_NOTICE,
  stripConnectionFormSecrets,
  validateAuthForm,
  validateConnectionForm,
  type AuthFormState,
  type AuthHeaderRow,
  type ConnectionFormState,
} from "./connectionHelpers";
import type {
  HttpAuthType,
  HttpConnectionAuthInput,
  HttpConnectionPayload,
  HttpConnectionView,
} from "./types";

export interface ConnectionEditorSubmit {
  payload?: HttpConnectionPayload;
  rotateAuth?: HttpConnectionAuthInput;
  rotateTestPath?: string;
}

export interface HttpConnectionEditorProps {
  mode: "create" | "edit" | "rotate";
  connection?: HttpConnectionView | null;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSubmit: (submit: ConnectionEditorSubmit) => boolean | Promise<boolean>;
}

export function ConnectionAuthFields({
  auth,
  errors,
  disabled,
  rotate,
  onChange,
}: {
  auth: AuthFormState;
  errors: Record<string, string>;
  disabled: boolean;
  rotate?: boolean;
  onChange: (next: AuthFormState) => void;
}) {
  const update = (patch: Partial<AuthFormState>) => onChange({ ...auth, ...patch });
  const secretModeField = (
    <Field label="Credential source" className="http-tools-field">
      <select
        className="http-tools-select"
        value={auth.secretMode}
        disabled={disabled}
        onChange={(event) =>
          update({ secretMode: event.target.value as AuthFormState["secretMode"] })
        }
      >
        <option value="inline">Enter secret now (write-only)</option>
        <option value="secret_ref">Use existing secret reference</option>
      </select>
    </Field>
  );
  const secretRefField = errors.secretRefId ? (
    <TextField
      label="Secret reference"
      value={auth.secretRefId}
      disabled={disabled}
      placeholder="vault://…"
      error={errors.secretRefId}
      onChange={(event) => update({ secretRefId: event.target.value })}
    />
  ) : (
    <TextField
      label="Secret reference"
      value={auth.secretRefId}
      disabled={disabled}
      placeholder="vault://…"
      onChange={(event) => update({ secretRefId: event.target.value })}
    />
  );

  if (auth.authType === "none") {
    return (
      <Notice tone="info">
        This connection sends unauthenticated requests. Add authentication when the API requires
        credentials.
      </Notice>
    );
  }

  if (auth.authType === "bearer") {
    return (
      <div className="http-tools-auth-fields">
        <div className="http-tools-grid-2">
          {secretModeField}
          {auth.secretMode === "secret_ref" ? (
            secretRefField
          ) : (
            <PasswordField
              label="Token"
              value={auth.secret}
              disabled={disabled}
              autoComplete="new-password"
              placeholder={rotate ? "Enter the replacement token" : "Enter bearer token"}
              hint="Write-only. Cleared after saving and never persisted in the browser."
              error={errors.secret}
              onChange={(event) => update({ secret: event.target.value })}
            />
          )}
        </div>
        <div className="http-tools-grid-2">
          <TextField
            label="Header name (optional)"
            value={auth.headerName}
            disabled={disabled}
            placeholder="Authorization"
            error={errors.headerName}
            onChange={(event) => update({ headerName: event.target.value })}
          />
          <TextField
            label="Value prefix (optional)"
            value={auth.prefix}
            disabled={disabled}
            placeholder="Bearer"
            error={errors.prefix}
            onChange={(event) => update({ prefix: event.target.value })}
          />
        </div>
      </div>
    );
  }

  if (auth.authType === "api_key") {
    return (
      <div className="http-tools-auth-fields">
        <div className="http-tools-grid-2">
          <Field label="Send API key in" className="http-tools-field">
            <select
              className="http-tools-select"
              value={auth.location}
              disabled={disabled}
              onChange={(event) =>
                update({ location: event.target.value as AuthFormState["location"] })
              }
            >
              <option value="header">Header</option>
              <option value="query">Query parameter</option>
            </select>
          </Field>
          {auth.location === "header" ? (
            <TextField
              label="Header name"
              value={auth.headerName}
              disabled={disabled}
              placeholder="X-API-Key"
              error={errors.headerName}
              onChange={(event) => update({ headerName: event.target.value })}
            />
          ) : (
            <TextField
              label="Query parameter name"
              value={auth.paramName}
              disabled={disabled}
              placeholder="api_key"
              error={errors.paramName}
              onChange={(event) => update({ paramName: event.target.value })}
            />
          )}
        </div>
        <div className="http-tools-grid-2">
          {secretModeField}
          {auth.secretMode === "secret_ref" ? (
            secretRefField
          ) : (
            <PasswordField
              label="API key"
              value={auth.secret}
              disabled={disabled}
              autoComplete="new-password"
              placeholder={rotate ? "Enter the replacement API key" : "Enter API key"}
              hint="Write-only. Cleared after saving and never persisted in the browser."
              error={errors.secret}
              onChange={(event) => update({ secret: event.target.value })}
            />
          )}
        </div>
      </div>
    );
  }

  if (auth.authType === "basic") {
    return (
      <div className="http-tools-auth-fields">
        <div className="http-tools-grid-2">
          <TextField
            label="Username"
            value={auth.username}
            disabled={disabled}
            autoComplete="off"
            error={errors.username}
            onChange={(event) => update({ username: event.target.value })}
          />
          {auth.secretMode === "secret_ref" ? (
            secretRefField
          ) : (
            <PasswordField
              label="Password"
              value={auth.password}
              disabled={disabled}
              autoComplete="new-password"
              placeholder={rotate ? "Enter the replacement password" : "Enter password"}
              hint="Write-only. Cleared after saving and never persisted in the browser."
              error={errors.password}
              onChange={(event) => update({ password: event.target.value })}
            />
          )}
        </div>
        {auth.secretMode === "inline" ? (
          <div className="http-tools-inline-note">
            Secrets are write-only; choose “Use existing secret reference” to point at a stored
            secret instead.
          </div>
        ) : null}
        {secretModeField}
      </div>
    );
  }

  // custom_headers
  const rows = auth.headers;
  const updateRow = (id: string, patch: Partial<AuthHeaderRow>) => {
    update({ headers: rows.map((row) => (row.id === id ? { ...row, ...patch } : row)) });
  };
  const addRow = () => update({ headers: [...rows, emptyAuthHeaderRow()] });
  const removeRow = (id: string) =>
    update({ headers: rows.filter((row) => row.id !== id) });

  return (
    <div className="http-tools-auth-fields">
      <div className="http-tools-section-head">
        <div>
          <div className="http-tools-section-title">Custom headers</div>
          <div className="http-tools-hint">
            Header values are write-only. Protected transport headers are rejected by the server.
          </div>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={addRow}>
          <Icon name="Plus" size={14} /> Add header
        </Button>
      </div>
      {errors.headers ? (
        <div role="alert" className="http-tools-field-error">
          {errors.headers}
        </div>
      ) : null}
      <div className="http-tools-row-list">
        {rows.map((row) => (
          <div className="http-tools-row-card" key={row.id}>
            <div className="http-tools-mapping-grid http-tools-mapping-grid-headers">
              <Field label="Header name" className="http-tools-field">
                <Input
                  aria-label="Header name"
                  value={row.name}
                  disabled={disabled}
                  placeholder="X-Custom-Header"
                  onChange={(event) => updateRow(row.id, { name: event.target.value })}
                />
              </Field>
              <Field label="Credential source" className="http-tools-field">
                <select
                  className="http-tools-select"
                  aria-label="Header credential source"
                  value={row.mode}
                  disabled={disabled}
                  onChange={(event) =>
                    updateRow(row.id, { mode: event.target.value as AuthHeaderRow["mode"] })
                  }
                >
                  <option value="inline">Enter value now</option>
                  <option value="secret_ref">Secret reference</option>
                </select>
              </Field>
              {row.mode === "secret_ref" ? (
                <Field label="Secret reference" className="http-tools-field">
                  <Input
                    aria-label="Header secret reference"
                    value={row.secretRefId}
                    disabled={disabled}
                    placeholder="vault://…"
                    onChange={(event) => updateRow(row.id, { secretRefId: event.target.value })}
                  />
                </Field>
              ) : (
                <Field label="Header value (write-only)" className="http-tools-field">
                  <Input
                    aria-label="Header value"
                    type="password"
                    autoComplete="new-password"
                    value={row.value}
                    disabled={disabled}
                    placeholder={rotate ? "Enter replacement value" : "Enter header value"}
                    onChange={(event) => updateRow(row.id, { value: event.target.value })}
                  />
                </Field>
              )}
            </div>
            {(errors[`header:${row.id}:name`] || errors[`header:${row.id}:secret`]) ? (
              <div role="alert" className="http-tools-field-error">
                {[errors[`header:${row.id}:name`], errors[`header:${row.id}:secret`]]
                  .filter(Boolean)
                  .join(" ")}
              </div>
            ) : null}
            <div className="http-tools-row-actions">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled || rows.length <= 1}
                onClick={() => removeRow(row.id)}
              >
                <Icon name="Trash2" size={14} /> Remove
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HttpConnectionEditor({
  mode,
  connection,
  busy = false,
  error,
  onCancel,
  onSubmit,
}: HttpConnectionEditorProps) {
  const [form, setForm] = useState<ConnectionFormState>(() => {
    if (mode === "create" || !connection) return emptyConnectionForm();
    return connectionFormFromView(connection);
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [testPath, setTestPath] = useState(() =>
    mode === "rotate" ? connection?.healthPath ?? "" : "",
  );
  const pending = busy || submitting;

  const existingAuthSummary = useMemo(
    () => (connection ? connectionAuthSummary(connection) : ""),
    [connection],
  );

  const updateAuthType = (authType: HttpAuthType) => {
    setForm((current) => ({
      ...current,
      authType,
      auth: { ...current.auth, authType },
    }));
  };

  const handleSubmit = async () => {
    const keepAuth = mode === "edit" && form.keepExistingAuth;
    const validation =
      mode === "rotate"
        ? form.auth.authType === "none"
          ? { authType: "Choose an authentication type before rotating credentials." }
          : validateAuthForm(form.auth)
        : validateConnectionForm(form, { editing: mode === "edit", keepExistingAuth: keepAuth });
    setErrors(validation);
    if (Object.keys(validation).length > 0) return;

    setSubmitting(true);
    try {
      let ok = false;
      if (mode === "rotate") {
        const rotate = buildRotateRequest(form.auth, testPath);
        ok = await onSubmit({
          rotateAuth: rotate.auth,
          ...(rotate.testPath ? { rotateTestPath: rotate.testPath } : {}),
        });
      } else {
        const payload = buildConnectionPayload(form, {
          includeAuth: !keepAuth,
        });
        ok = await onSubmit({ payload });
      }
      if (ok) {
        // Write-only credentials are never retained in component state.
        setForm((current) => stripConnectionFormSecrets(current));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = () => {
    setForm((current) => stripConnectionFormSecrets(current));
    onCancel();
  };

  const authErrors: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors)) {
    if (key.startsWith("auth.")) authErrors[key.slice("auth.".length)] = message;
    else authErrors[key] = message;
  }

  return (
    <form
      className="http-tools-editor card card-pad"
      onSubmit={(event) => {
        event.preventDefault();
        void handleSubmit();
      }}
    >
      <div className="http-tools-editor-head">
        <div>
          <div className="http-tools-editor-title">
            {mode === "create"
              ? "New HTTP connection"
              : mode === "rotate"
                ? `Rotate credentials · ${connection?.name ?? ""}`
                : `Edit connection · ${connection?.name ?? ""}`}
          </div>
          <div className="http-tools-hint">
            {mode === "rotate"
              ? "Replace write-only credentials for this named connection. Dependent tools keep using the same connection."
              : "Named connections hold the base URL and authentication for HTTP tools. Secrets are encrypted server-side."}
          </div>
        </div>
        <div className="http-tools-row">
          <Button type="button" variant="ghost" onClick={handleCancel} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="default" disabled={pending}>
            {pending
              ? mode === "rotate"
                ? "Rotating…"
                : "Saving…"
              : mode === "rotate"
                ? "Rotate credentials"
                : mode === "edit"
                  ? "Save changes"
                  : "Create connection"}
          </Button>
        </div>
      </div>

      {error ? (
        <Notice tone="error" role="alert">
          {error}
        </Notice>
      ) : null}

      {mode === "rotate" && connection ? (
        <Notice tone="info">
          Rotating credentials for <strong>{connection.name}</strong> ({connection.baseUrl}).
          The connection revision is <span className="mono">{connection.revision}</span>; it must
          match or the rotation is rejected to avoid clobbering concurrent edits.
        </Notice>
      ) : null}

      {mode !== "rotate" ? (
        <div className="http-tools-grid-2">
          <TextField
            label="Connection name"
            value={form.name}
            disabled={pending}
            placeholder="Billing API"
            autoComplete="off"
            error={errors.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
          />
          <TextField
            label="Base URL"
            value={form.baseUrl}
            disabled={pending}
            placeholder="https://api.example.com/v1"
            autoComplete="off"
            hint="https is required except for loopback hosts."
            error={errors.baseUrl}
            onChange={(event) =>
              setForm((current) => ({ ...current, baseUrl: event.target.value }))
            }
          />
        </div>
      ) : null}

      {mode !== "rotate" ? (
        <div className="http-tools-grid-2">
          <TextField
            label="Health / test path (optional)"
            value={form.healthPath}
            disabled={pending}
            placeholder="/health"
            autoComplete="off"
            hint="Relative path used by connection reachability checks. Must start with /."
            error={errors.healthPath}
            onChange={(event) =>
              setForm((current) => ({ ...current, healthPath: event.target.value }))
            }
          />
          <Field label="Authentication" className="http-tools-field">
            <select
              className="http-tools-select"
              value={form.authType}
              disabled={pending}
              aria-label="Authentication type"
              onChange={(event) => updateAuthType(event.target.value as HttpAuthType)}
            >
              {AUTH_TYPE_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ) : null}

      {mode === "edit" && connection ? (
        <div className="http-tools-auth-block">
          <div className="http-tools-checkbox-row">
            <Checkbox
              id="http-tools-keep-existing-auth"
              checked={form.keepExistingAuth}
              disabled={pending}
              onCheckedChange={(checked) =>
                setForm((current) => ({
                  ...current,
                  keepExistingAuth: checked === true,
                  auth: checked === true ? current.auth : { ...current.auth, authType: connection.authType },
                  authType: checked === true ? current.authType : connection.authType,
                }))
              }
            />
            <label htmlFor="http-tools-keep-existing-auth">
              Keep existing credentials ({existingAuthSummary})
            </label>
          </div>
          {!form.keepExistingAuth ? (
            <div className="http-tools-auth-fields">
              <Field label="Authentication type" className="http-tools-field">
                <select
                  className="http-tools-select"
                  value={form.auth.authType}
                  disabled={pending}
                  aria-label="Authentication type"
                  onChange={(event) => updateAuthType(event.target.value as HttpAuthType)}
                >
                  {AUTH_TYPE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
              <ConnectionAuthFields
                auth={form.auth}
                errors={authErrors}
                disabled={pending}
                onChange={(auth) => setForm((current) => ({ ...current, auth }))}
              />
            </div>
          ) : (
            <Notice tone="info">
              Existing credentials stay encrypted on the server. Uncheck to replace them with new
              write-only values.
            </Notice>
          )}
        </div>
      ) : (
        <div className="http-tools-auth-block">
          {mode === "rotate" && connection ? (
            <Field
              label="Authentication type"
              className="http-tools-field"
              error={errors.authType}
            >
              <select
                className="http-tools-select"
                value={form.auth.authType}
                disabled={pending}
                aria-label="Authentication type"
                onChange={(event) => updateAuthType(event.target.value as HttpAuthType)}
              >
                {AUTH_TYPE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
          <ConnectionAuthFields
            auth={form.auth}
            errors={authErrors}
            disabled={pending}
            rotate={mode === "rotate"}
            onChange={(auth) => setForm((current) => ({ ...current, auth }))}
          />
          {mode === "rotate" ? (
            <TextField
              label="Verification path (optional)"
              value={testPath}
              disabled={pending}
              placeholder="/health"
              autoComplete="off"
              hint="Path probed after rotation. Leave blank to use the connection health path."
              error={errors.testPath}
              onChange={(event) => setTestPath(event.target.value)}
            />
          ) : null}
        </div>
      )}

      <Notice tone="info">
        <div className="http-tools-section-title">Request signing</div>
        <div className="http-tools-hint">{HTTP_CONNECTION_SIGNING_NOTICE}</div>
      </Notice>

      <div className="http-tools-secret-note">
        <Icon name="ShieldCheck" size={15} />
        <span>
          Secret values are write-only: they are sent only when saving or rotating and are cleared
          from this form afterward. They are never stored in browser storage or shown again.
        </span>
      </div>
    </form>
  );
}


