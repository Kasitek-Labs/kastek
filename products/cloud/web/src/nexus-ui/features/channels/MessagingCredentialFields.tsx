import { Notice } from "@kasitek-labs/ui/feedback";
import { Field } from "@kasitek-labs/ui/fields";
import { Input } from "@kasitek-labs/ui/input";
import { credentialFieldHint } from "./messagingChannelUtils";
import type { AgentChannel, MessagingCredentialField } from "./types";

function fieldHint(
  field: MessagingCredentialField,
  channel?: Pick<AgentChannel, "credentialHints" | "webhookSecretConfigured">,
): string | undefined {
  if (field.key === "verifyToken") {
    if (!channel) return "Leave blank to generate";
    return channel.webhookSecretConfigured
      ? "Configured · leave blank to keep"
      : "Not configured · leave blank to keep";
  }
  const storedHint = credentialFieldHint(field, channel?.credentialHints);
  if (!storedHint) return undefined;
  return `Saved ${storedHint}`;
}

export function MessagingCredentialFields({
  fields,
  values,
  onChange,
  errors,
  idPrefix,
  disabled = false,
  channel,
}: {
  fields: readonly MessagingCredentialField[];
  values: Record<string, string>;
  onChange: (key: string, value: string) => void;
  errors: Record<string, string>;
  idPrefix: string;
  disabled?: boolean;
  channel?: Pick<AgentChannel, "credentialHints" | "webhookSecretConfigured">;
}) {
  const generalError = errors.credentials;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {generalError ? <Notice tone="error">{generalError}</Notice> : null}
      <div className="channel-form-grid">
        {fields.map((field) => (
          <Field
            key={field.key}
            label={field.label}
            htmlFor={`${idPrefix}-credential-${field.key}`}
            hint={fieldHint(field, channel)}
            error={errors[`credentials.${field.key}`]}
          >
            <Input
              id={`${idPrefix}-credential-${field.key}`}
              type="password"
              value={values[field.key] ?? ""}
              onChange={(event) => onChange(field.key, event.target.value)}
              disabled={disabled}
              placeholder={channel ? "Enter to replace" : field.required ? "Required" : "Optional"}
              autoComplete="new-password"
              spellCheck={false}
            />
          </Field>
        ))}
      </div>
    </div>
  );
}
