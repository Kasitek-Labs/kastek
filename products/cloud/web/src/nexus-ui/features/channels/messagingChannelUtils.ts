import type {
  MessagingChannelKind,
  MessagingCredentialField,
  MessagingRoutingConfig,
} from "./types";

export type InstagramLoginMode = "meta" | "instagram_login";

export interface MessagingRoutingDraft {
  phoneNumberId: string;
  pageId: string;
  accountId: string;
  mode: InstagramLoginMode;
  apiVersion: string;
  botId: string;
}

export const emptyMessagingRoutingDraft: MessagingRoutingDraft = {
  phoneNumberId: "",
  pageId: "",
  accountId: "",
  mode: "meta",
  apiVersion: "",
  botId: "",
};

/** Extract the numeric bot ID prefix from a Telegram BotFather token. */
export function telegramBotIdFromToken(token: string): string | null {
  const match = /^(\d{1,32}):/.exec(token.trim());
  return match?.[1] ?? null;
}

/**
 * Mirror the server's ChannelMessagingRouting contract into editable form
 * values. Unknown or mismatched stored routing starts empty.
 */
export function routingDraftFromConfig(
  kind: MessagingChannelKind,
  routing: MessagingRoutingConfig | undefined,
): MessagingRoutingDraft {
  const draft = { ...emptyMessagingRoutingDraft };
  if (!routing || routing.kind !== kind) return draft;
  switch (routing.kind) {
    case "whatsapp":
      return {
        ...draft,
        phoneNumberId: routing.phoneNumberId,
        apiVersion: routing.apiVersion ?? "",
      };
    case "facebook":
      return {
        ...draft,
        pageId: routing.pageId,
        apiVersion: routing.apiVersion ?? "",
      };
    case "instagram":
      return {
        ...draft,
        accountId: routing.accountId,
        pageId: routing.pageId ?? "",
        mode: routing.mode ?? "meta",
        apiVersion: routing.apiVersion ?? "",
      };
    case "telegram":
      return { ...draft, botId: routing.botId };
  }
}

/** Build the exact routing payload validated by Agent Server. */
export function buildRoutingConfig(
  kind: MessagingChannelKind,
  draft: MessagingRoutingDraft,
): MessagingRoutingConfig {
  const apiVersion = draft.apiVersion.trim();
  const apiVersionField = apiVersion ? { apiVersion } : {};
  switch (kind) {
    case "whatsapp":
      return {
        kind: "whatsapp",
        phoneNumberId: draft.phoneNumberId.trim(),
        ...apiVersionField,
      };
    case "facebook":
      return {
        kind: "facebook",
        pageId: draft.pageId.trim(),
        mode: "meta",
        ...apiVersionField,
      };
    case "instagram":
      if (draft.mode === "instagram_login") {
        return {
          kind: "instagram",
          accountId: draft.accountId.trim(),
          mode: "instagram_login",
          ...apiVersionField,
        };
      }
      return {
        kind: "instagram",
        accountId: draft.accountId.trim(),
        mode: "meta",
        pageId: draft.pageId.trim(),
        ...apiVersionField,
      };
    case "telegram":
      return {
        kind: "telegram",
        botId: draft.botId.trim(),
      };
  }
}

/** Collect only newly entered write-only credential values for create or patch. */
export function buildCredentialPayload(
  fields: readonly MessagingCredentialField[],
  values: Record<string, string>,
): Record<string, string> {
  const payload: Record<string, string> = {};
  for (const field of fields) {
    const value = values[field.key]?.trim();
    if (value) payload[field.key] = value;
  }
  return payload;
}

/** Masked hints come only from server reads, never from locally entered values. */
export function credentialFieldHint(
  field: MessagingCredentialField,
  hints: Record<string, string> | null | undefined,
): string | undefined {
  if (field.key === "verifyToken" || field.key === "webhookSecret") return undefined;
  const hint = hints?.[field.key];
  return typeof hint === "string" && hint.trim() ? hint : undefined;
}
