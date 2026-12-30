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
import type { MessagingRoutingDraft } from "./messagingChannelUtils";
import type { MessagingChannelKind } from "./types";

export function MessagingRoutingFields({
  kind,
  value,
  onChange,
  errors,
  idPrefix,
  disabled = false,
  mode = "all",
}: {
  kind: MessagingChannelKind;
  value: MessagingRoutingDraft;
  onChange: (next: MessagingRoutingDraft, field: keyof MessagingRoutingDraft) => void;
  errors: Record<string, string>;
  idPrefix: string;
  disabled?: boolean;
  mode?: "all" | "required" | "optional";
}) {
  const rootError = mode !== "optional" ? errors.routing ?? errors["routing.kind"] : undefined;
  const fieldError = (field: string) => errors[`routing.${field}`];
  const update = (field: keyof MessagingRoutingDraft, nextValue: string) => {
    onChange({ ...value, [field]: nextValue }, field);
  };
  const showRequired = mode !== "optional";
  const showOptional = mode !== "required";
  const apiVersionField = showOptional ? (
    <Field
      label="Graph API version"
      htmlFor={`${idPrefix}-api-version`}
      hint="Optional. Example v24.0."
      error={fieldError("apiVersion")}
    >
      <Input
        id={`${idPrefix}-api-version`}
        value={value.apiVersion}
        onChange={(event) => update("apiVersion", event.target.value)}
        disabled={disabled}
        placeholder="v24.0"
        spellCheck={false}
      />
    </Field>
  ) : null;

  if (mode === "optional" && kind === "telegram") {
    return (
      <div className="stack" style={{ gap: 12 }}>
        <Field
          label="Bot ID"
          htmlFor={`${idPrefix}-bot-id`}
          hint="Auto-detected from the bot token prefix."
          error={fieldError("botId")}
        >
          <Input
            id={`${idPrefix}-bot-id`}
            value={value.botId}
            onChange={(event) => update("botId", event.target.value)}
            disabled={disabled}
            inputMode="numeric"
            placeholder="123456789"
            spellCheck={false}
          />
        </Field>
      </div>
    );
  }

  if (mode === "required" && kind === "telegram") {
    return rootError ? <Notice tone="error">{rootError}</Notice> : null;
  }

  return (
    <div className="stack" style={{ gap: 12 }}>
      {rootError ? <Notice tone="error">{rootError}</Notice> : null}
      <div className="channel-form-grid">
        {kind === "whatsapp" ? (
          <>
            {showRequired ? (
              <Field
                label="Phone number ID"
                htmlFor={`${idPrefix}-phone-number-id`}
                error={fieldError("phoneNumberId")}
              >
                <Input
                  id={`${idPrefix}-phone-number-id`}
                  value={value.phoneNumberId}
                  onChange={(event) => update("phoneNumberId", event.target.value)}
                  disabled={disabled}
                  inputMode="numeric"
                  placeholder="123456789012345"
                  spellCheck={false}
                />
              </Field>
            ) : null}
            {apiVersionField}
          </>
        ) : null}

        {kind === "facebook" ? (
          <>
            {showRequired ? (
              <Field
                label="Page ID"
                htmlFor={`${idPrefix}-page-id`}
                error={fieldError("pageId")}
              >
                <Input
                  id={`${idPrefix}-page-id`}
                  value={value.pageId}
                  onChange={(event) => update("pageId", event.target.value)}
                  disabled={disabled}
                  placeholder="123456789012345"
                  spellCheck={false}
                />
              </Field>
            ) : null}
            {apiVersionField}
          </>
        ) : null}

        {kind === "instagram" ? (
          <>
            {showRequired ? (
              <>
                <Field label="Login mode" htmlFor={`${idPrefix}-mode`} error={fieldError("mode")}>
                  <Select
                    value={value.mode}
                    onValueChange={(next) =>
                      update("mode", next === "instagram_login" ? "instagram_login" : "meta")
                    }
                    disabled={disabled}
                  >
                    <SelectTrigger id={`${idPrefix}-mode`} className="select-input" aria-label="Login mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="meta">Page-linked</SelectItem>
                      <SelectItem value="instagram_login">Instagram login</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field
                  label="Account ID"
                  htmlFor={`${idPrefix}-account-id`}
                  error={fieldError("accountId")}
                >
                  <Input
                    id={`${idPrefix}-account-id`}
                    value={value.accountId}
                    onChange={(event) => update("accountId", event.target.value)}
                    disabled={disabled}
                    placeholder="17841400000000000"
                    spellCheck={false}
                  />
                </Field>
                {value.mode === "meta" ? (
                  <Field
                    label="Page ID"
                    htmlFor={`${idPrefix}-page-id`}
                    error={fieldError("pageId")}
                  >
                    <Input
                      id={`${idPrefix}-page-id`}
                      value={value.pageId}
                      onChange={(event) => update("pageId", event.target.value)}
                      disabled={disabled}
                      placeholder="123456789012345"
                      spellCheck={false}
                    />
                  </Field>
                ) : null}
              </>
            ) : null}
            {apiVersionField}
          </>
        ) : null}

        {kind === "telegram" && mode === "all" ? (
          <Field
            label="Bot ID"
            htmlFor={`${idPrefix}-bot-id`}
            hint="Must match the bot token prefix."
            error={fieldError("botId")}
          >
            <Input
              id={`${idPrefix}-bot-id`}
              value={value.botId}
              onChange={(event) => update("botId", event.target.value)}
              disabled={disabled}
              inputMode="numeric"
              placeholder="123456789"
              spellCheck={false}
            />
          </Field>
        ) : null}
      </div>
    </div>
  );
}
