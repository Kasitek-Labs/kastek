"use client";

import { useState, type Dispatch, type SetStateAction } from "react";
import { Notice } from "@kasitek-labs/ui/feedback";
import { Field, TextField } from "@kasitek-labs/ui/fields";
import { Icon } from "@kasitek-labs/ui/icons";
import {
  AUTH_TYPE_OPTIONS,
  buildConnectionPayload,
  emptyConnectionForm,
  HTTP_CONNECTION_SIGNING_NOTICE,
  stripConnectionFormSecrets,
  validateConnectionForm,
  type ConnectionFormState,
} from "./connectionHelpers";
import { ConnectionAuthFields } from "./HttpConnectionEditor";
import type { HttpAuthType, HttpConnectionPayload } from "./types";

export interface InlineConnectionFormProps {
  form: ConnectionFormState;
  errors: Record<string, string>;
  disabled?: boolean;
  onChange: Dispatch<SetStateAction<ConnectionFormState>>;
}

export function InlineConnectionForm({
  form,
  errors,
  disabled = false,
  onChange,
}: InlineConnectionFormProps) {
  const updateAuthType = (authType: HttpAuthType) =>
    onChange((current) => ({
      ...current,
      authType,
      auth: { ...current.auth, authType },
    }));

  const authErrors: Record<string, string> = {};
  for (const [key, message] of Object.entries(errors)) {
    if (key.startsWith("auth.")) authErrors[key.slice("auth.".length)] = message;
    else if (key === "headers" || key.startsWith("header:")) authErrors[key] = message;
  }

  return (
    <div className="http-tools-inline-connection">
      <div>
        <div className="http-tools-section-title">New named connection</div>
        <div className="http-tools-hint">
          Created atomically with this import. Imported URLs resolve against its base URL and use
          its stored authentication.
        </div>
      </div>
      <div className="http-tools-grid-2">
        <TextField
          label="Connection name"
          value={form.name}
          disabled={disabled}
          placeholder="Billing API"
          autoComplete="off"
          error={errors.name}
          onChange={(event) =>
            onChange((current) => ({ ...current, name: event.target.value }))
          }
        />
        <TextField
          label="Base URL"
          value={form.baseUrl}
          disabled={disabled}
          placeholder="https://api.example.com/v1"
          autoComplete="off"
          hint="https is required except for loopback hosts."
          error={errors.baseUrl}
          onChange={(event) =>
            onChange((current) => ({ ...current, baseUrl: event.target.value }))
          }
        />
      </div>
      <div className="http-tools-grid-2">
        <TextField
          label="Health / test path (optional)"
          value={form.healthPath}
          disabled={disabled}
          placeholder="/status"
          autoComplete="off"
          hint="Optional relative path for reachability checks. Must start with /."
          error={errors.healthPath}
          onChange={(event) =>
            onChange((current) => ({ ...current, healthPath: event.target.value }))
          }
        />
        <Field label="Authentication" className="http-tools-field">
          <select
            className="http-tools-select"
            value={form.authType}
            disabled={disabled}
            aria-label="Inline connection authentication type"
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
      <ConnectionAuthFields
        auth={form.auth}
        errors={authErrors}
        disabled={disabled}
        onChange={(auth) => onChange((current) => ({ ...current, auth }))}
      />
      <Notice tone="info">
        <div className="http-tools-section-title">Request signing</div>
        <div className="http-tools-hint">{HTTP_CONNECTION_SIGNING_NOTICE}</div>
      </Notice>
      <div className="http-tools-secret-note">
        <Icon name="ShieldCheck" size={15} />
        <span>
          Secret values are write-only: they are sent only when committing the import and are
          cleared from this form afterward. They are never stored in browser storage or shown
          again.
        </span>
      </div>
    </div>
  );
}

export function useInlineConnectionForm() {
  const [form, setFormState] = useState<ConnectionFormState>(() => emptyConnectionForm());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const setForm: Dispatch<SetStateAction<ConnectionFormState>> = (updater) => {
    setErrors({});
    setFormState(updater);
  };

  const validate = (): HttpConnectionPayload | null => {
    const validation = validateConnectionForm(form);
    setErrors(validation);
    if (Object.keys(validation).length > 0) return null;
    return buildConnectionPayload(form, { includeAuth: true });
  };

  const clearSecrets = () => {
    setFormState((current) => stripConnectionFormSecrets(current));
  };

  const reset = () => {
    setFormState(emptyConnectionForm());
    setErrors({});
  };

  return { form, errors, setForm, setErrors, validate, clearSecrets, reset };
}
