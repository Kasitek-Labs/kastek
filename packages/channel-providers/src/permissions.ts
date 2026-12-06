import { ChannelProviderError, type Metadata } from "./types.js";

export const PERMISSION_DEFINITIONS = [
  {
    key: "MESSAGING_INBOUND",
    group: "MESSAGING",
    label: "Receive messages",
    description: "Let KasiTek receive messages for this account.",
  },
  {
    key: "MESSAGING_OUTBOUND",
    group: "MESSAGING",
    label: "Reply to messages",
    description: "Let KasiTek send replies from this account.",
  },
  {
    key: "SOCIAL_PUBLISH",
    group: "PUBLISHING",
    label: "Publish content",
    description: "Create and publish content to this account.",
  },
  {
    key: "MEDIA_PUBLISH",
    group: "MEDIA",
    label: "Use media",
    description: "Upload and use images or videos in content.",
  },
  {
    key: "SOCIAL_ANALYTICS",
    group: "ANALYTICS",
    label: "View analytics",
    description: "Read performance and audience metrics.",
  },
  {
    key: "COMMENTS_MANAGE",
    group: "COMMUNITY",
    label: "Manage comments",
    description: "Read and manage supported comments and interactions.",
  },
  {
    key: "SOCIAL_POST_DELETE",
    group: "CONTENT_MANAGEMENT",
    label: "Delete published content",
    description: "Delete content published through this account.",
  },
  {
    key: "EMAIL_INBOUND",
    group: "EMAIL",
    label: "Receive email",
    description: "Sync incoming email into the workspace inbox.",
  },
  {
    key: "EMAIL_READ",
    group: "EMAIL",
    label: "Read email",
    description: "Read message headers and content from this mailbox.",
  },
  {
    key: "EMAIL_OUTBOUND",
    group: "EMAIL",
    label: "Send email",
    description: "Send email from this mailbox.",
  },
  {
    key: "EMAIL_REPLY",
    group: "EMAIL",
    label: "Reply to email",
    description: "Reply within an existing email thread.",
  },
] as const;

export type ProviderAdapter =
  | "MetaFacebook"
  | "MetaInstagram"
  | "InstagramDirect"
  | "WhatsApp"
  | "Telegram"
  | "Threads"
  | "TikTok"
  | "LinkedInMember"
  | "LinkedInOrganization"
  | "X"
  | "Bluesky"
  | "GoogleEmail"
  | "MicrosoftEmail"
  | "Unknown";

export interface CapabilityRule {
  supported: boolean;
  requestable: boolean;
  requiresTargetCheck: boolean;
  providerPermission: string | null;
  grants: string[];
  requestScopes: string[];
}

export interface PermissionDefinition {
  key: string;
  group: string;
  label: string;
  description: string;
  state: string;
  requestable: boolean;
  reasonCode: string | null;
  authMode: string | null;
  verificationSource: string | null;
}

export interface PermissionSnapshot {
  definition: PermissionDefinition;
  providerPermission: string | null;
}

export function adapterFor(
  provider: string,
  mode?: string | null,
  metadata?: Metadata,
): ProviderAdapter {
  switch (provider.toUpperCase()) {
    case "FACEBOOK":
      return "MetaFacebook";
    case "INSTAGRAM":
      return mode === "instagram_login" ? "InstagramDirect" : "MetaInstagram";
    case "WHATSAPP":
      return "WhatsApp";
    case "TELEGRAM":
      return "Telegram";
    case "THREADS":
      return "Threads";
    case "TIKTOK":
      return "TikTok";
    case "LINKEDIN":
      return metadata?.accountType === "organization" ? "LinkedInOrganization" : "LinkedInMember";
    case "X":
      return "X";
    case "BLUESKY":
      return "Bluesky";
    case "GOOGLE":
      return "GoogleEmail";
    case "MICROSOFT":
      return "MicrosoftEmail";
    default:
      return "Unknown";
  }
}

export function authMode(adapter: ProviderAdapter): string {
  return {
    MetaFacebook: "meta_login",
    MetaInstagram: "meta_login",
    InstagramDirect: "instagram_login",
    WhatsApp: "whatsapp_embedded_signup",
    Telegram: "telegram_bot",
    Threads: "threads_oauth",
    TikTok: "tiktok_oauth",
    LinkedInMember: "linkedin_oauth",
    LinkedInOrganization: "linkedin_oauth",
    X: "x_oauth",
    Bluesky: "bluesky_oauth",
    GoogleEmail: "google_email_oauth",
    MicrosoftEmail: "microsoft_email_oauth",
    Unknown: "unknown",
  }[adapter];
}

export function providerName(adapter: ProviderAdapter): string {
  return {
    MetaFacebook: "FACEBOOK",
    MetaInstagram: "INSTAGRAM",
    InstagramDirect: "INSTAGRAM",
    WhatsApp: "WHATSAPP",
    Telegram: "TELEGRAM",
    Threads: "THREADS",
    TikTok: "TIKTOK",
    LinkedInMember: "LINKEDIN",
    LinkedInOrganization: "LINKEDIN",
    X: "X",
    Bluesky: "BLUESKY",
    GoogleEmail: "GOOGLE",
    MicrosoftEmail: "MICROSOFT",
    Unknown: "UNKNOWN",
  }[adapter];
}

const unsupported = (): CapabilityRule => ({
  supported: false,
  requestable: false,
  requiresTargetCheck: false,
  providerPermission: null,
  grants: [],
  requestScopes: [],
});
const unknownSupported = (): CapabilityRule => ({
  supported: true,
  requestable: false,
  requiresTargetCheck: true,
  providerPermission: null,
  grants: [],
  requestScopes: [],
});
const rule = (
  permission: string,
  requestable = true,
  target = false,
  grants = [permission],
  scopes = grants,
): CapabilityRule => ({
  supported: true,
  requestable,
  requiresTargetCheck: target,
  providerPermission: permission || null,
  grants,
  requestScopes: scopes,
});

export function capability(adapter: ProviderAdapter, key: string): CapabilityRule {
  const publishing = ["SOCIAL_PUBLISH", "MEDIA_PUBLISH"];
  switch (adapter) {
    case "MetaFacebook":
      if (["MESSAGING_INBOUND", "MESSAGING_OUTBOUND"].includes(key))
        return rule("pages_messaging", true, false, ["pages_messaging", "MESSAGING"], ["pages_messaging"]);
      if ([...publishing, "SOCIAL_POST_DELETE"].includes(key))
        return rule("pages_manage_posts", true, false, ["pages_manage_posts", "CREATE_CONTENT"], ["pages_manage_posts", "pages_read_engagement"]);
      if (key === "SOCIAL_ANALYTICS")
        return rule("read_insights", true, false, ["read_insights", "VIEW_INSIGHTS"], ["read_insights"]);
      if (key === "COMMENTS_MANAGE")
        return rule("pages_manage_engagement", true, false, ["pages_manage_engagement", "MODERATE", "COMMUNITY"], ["pages_manage_engagement"]);
      break;
    case "MetaInstagram":
      if (["MESSAGING_INBOUND", "MESSAGING_OUTBOUND"].includes(key)) return rule("instagram_manage_messages");
      if (publishing.includes(key)) return rule("instagram_content_publish");
      if (key === "SOCIAL_ANALYTICS") return rule("instagram_manage_insights");
      if (key === "COMMENTS_MANAGE") return rule("instagram_manage_comments");
      if (key === "SOCIAL_POST_DELETE") return rule("instagram_manage_contents");
      break;
    case "InstagramDirect":
      if (["MESSAGING_INBOUND", "MESSAGING_OUTBOUND"].includes(key)) return rule("instagram_business_manage_messages");
      if (publishing.includes(key)) return rule("instagram_business_content_publish");
      if (key === "SOCIAL_ANALYTICS") return rule("instagram_business_manage_insights");
      if (key === "COMMENTS_MANAGE") return rule("instagram_business_manage_comments");
      break;
    case "WhatsApp":
      if (["MESSAGING_INBOUND", "MESSAGING_OUTBOUND"].includes(key)) return rule("whatsapp_business_messaging", true, true);
      if (key === "MEDIA_PUBLISH") return rule("whatsapp_business_management", true, true, ["whatsapp_business_management", "business_management"]);
      if (key === "SOCIAL_ANALYTICS") return unknownSupported();
      break;
    case "Telegram":
      if (["MESSAGING_INBOUND", "MESSAGING_OUTBOUND"].includes(key)) return rule("telegram_bot", false, true);
      break;
    case "Threads":
      if (publishing.includes(key)) return rule("threads_content_publish");
      if (key === "SOCIAL_ANALYTICS") return rule("threads_manage_insights");
      if (key === "COMMENTS_MANAGE") return rule("threads_manage_replies");
      if (key === "SOCIAL_POST_DELETE") return rule("threads_delete");
      break;
    case "TikTok":
      if (key === "SOCIAL_PUBLISH") return rule("video.publish");
      if (key === "MEDIA_PUBLISH") return rule("video.upload");
      if (key === "SOCIAL_ANALYTICS") return rule("user.info.stats");
      break;
    case "LinkedInMember":
      if (publishing.includes(key)) return rule("w_member_social");
      if (key === "SOCIAL_ANALYTICS") return rule("r_member_postAnalytics");
      if (key === "COMMENTS_MANAGE") return rule("r_member_social");
      if (key === "SOCIAL_POST_DELETE") return unknownSupported();
      break;
    case "LinkedInOrganization":
      if (publishing.includes(key)) return rule("w_organization_social", true, true);
      if (key === "SOCIAL_ANALYTICS") return rule("r_organization_admin", true, true);
      if (key === "COMMENTS_MANAGE") return rule("r_organization_social", true, true);
      if (key === "SOCIAL_POST_DELETE") return unknownSupported();
      break;
    case "X":
      if (key === "MESSAGING_INBOUND") return rule("dm.read");
      if (key === "MESSAGING_OUTBOUND") return rule("dm.write");
      if (["SOCIAL_PUBLISH", "SOCIAL_POST_DELETE", "COMMENTS_MANAGE"].includes(key)) return rule("tweet.write");
      if (key === "MEDIA_PUBLISH") return rule("media.write");
      if (key === "SOCIAL_ANALYTICS") return rule("tweet.read");
      break;
    case "Bluesky":
      if (["SOCIAL_PUBLISH", "SOCIAL_POST_DELETE"].includes(key)) return rule("repo:app.bsky.feed.post");
      if (key === "MEDIA_PUBLISH") return rule("blob:*/*");
      break;
    case "GoogleEmail":
      if (["EMAIL_INBOUND", "EMAIL_READ"].includes(key)) return rule("https://www.googleapis.com/auth/gmail.readonly", false);
      if (["EMAIL_OUTBOUND", "EMAIL_REPLY"].includes(key)) return rule("https://www.googleapis.com/auth/gmail.send", false);
      break;
    case "MicrosoftEmail":
      if (["EMAIL_INBOUND", "EMAIL_READ"].includes(key)) return rule("Mail.Read", false);
      if (["EMAIL_OUTBOUND", "EMAIL_REPLY"].includes(key)) return rule("Mail.Send", false);
      break;
  }
  return unsupported();
}

export function requiredScopes(
  adapter: ProviderAdapter,
  requested: string[],
  configured?: string | null,
): string[] {
  const scopes = [...new Set((configured ?? "").split(/[, ]/).map((v) => v.trim()).filter(Boolean))];
  for (const key of requested) {
    for (const scope of capability(adapter, key).requestScopes) {
      if (!scopes.includes(scope)) scopes.push(scope);
    }
  }
  for (const scope of
    adapter === "MetaFacebook"
      ? ["pages_show_list", "pages_manage_metadata", "business_management"]
      : adapter === "MetaInstagram"
        ? ["instagram_basic"]
        : adapter === "InstagramDirect"
          ? ["instagram_business_basic"]
          : []) {
    if (!scopes.includes(scope)) scopes.push(scope);
  }
  return scopes;
}

const allowedCapabilities = new Set<string>(PERMISSION_DEFINITIONS.map((v) => v.key));

export function normalizeRequestedCapabilities(value?: string | null): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((v) => v.trim().toUpperCase())
        .filter((v) => allowedCapabilities.has(v)),
    ),
  ];
}

export function parseRequestedCapabilities(value?: string | null): string[] {
  const supplied = (value ?? "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  if (!supplied.length) {
    throw new ChannelProviderError(400, "bad_request", "At least one access capability is required");
  }
  if (supplied.some((v) => !allowedCapabilities.has(v.toUpperCase()))) {
    throw new ChannelProviderError(
      400,
      "bad_request",
      "The access request contains an unsupported capability",
    );
  }
  return normalizeRequestedCapabilities(value);
}

function metadataValues(metadata: Metadata, key: string): string[] {
  const v = metadata?.[key];
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : typeof v === "string"
      ? v
          .split(/[, ]/)
          .map((x) => x.trim())
          .filter(Boolean)
      : [];
}

function targetCheck(metadata: Metadata, adapter: ProviderAdapter, key: string): boolean | null {
  const checks = metadata?.capabilityChecks;
  const value = checks && typeof checks === "object" ? (checks as Record<string, unknown>)[key] : null;
  if (typeof value === "boolean") return value;
  if (value && typeof value === "object" && typeof (value as Record<string, unknown>).ok === "boolean") {
    return (value as { ok: boolean }).ok;
  }
  if (adapter !== "LinkedInOrganization" || typeof metadata?.role !== "string") return null;
  const role = metadata.role.toUpperCase();
  if (["SOCIAL_PUBLISH", "MEDIA_PUBLISH", "COMMENTS_MANAGE"].includes(key)) {
    return [
      "ADMINISTRATOR",
      "CONTENT_ADMIN",
      "CONTENT_ADMINISTRATOR",
      "DIRECT_SPONSORED_CONTENT_POSTER",
    ].includes(role);
  }
  return key === "SOCIAL_ANALYTICS" ? role === "ADMINISTRATOR" : null;
}

export function permissionSnapshots(provider: string, metadata: Metadata = null): PermissionSnapshot[] {
  const upper = provider.toUpperCase();
  const permissions = metadataValues(metadata, "permissions");
  const scopes = metadataValues(metadata, "scope");
  const tasks = metadataValues(metadata, "tasks");
  const inspected = metadata?.permissionsInspected === true;
  const mode =
    typeof metadata?.authMethod === "string"
      ? metadata.authMethod
      : ["FACEBOOK", "INSTAGRAM"].includes(upper)
        ? "meta_login"
        : null;
  const adapter = adapterFor(upper, mode, metadata);
  const verificationSource = permissions.length
    ? "oauth_permissions"
    : tasks.length
      ? "provider_tasks"
      : scopes.length
        ? "oauth_scope"
        : inspected
          ? "oauth_permission_inspection"
          : null;

  return PERMISSION_DEFINITIONS.map((def) => {
    const ruleValue = capability(adapter, def.key);
    const providerGrant = ruleValue.grants.some(
      (v) => permissions.includes(v) || scopes.includes(v) || tasks.includes(v),
    );
    const target = targetCheck(metadata, adapter, def.key);
    const granted = ruleValue.requiresTargetCheck
      ? providerGrant && target === true
      : providerGrant || target === true;
    const state = !ruleValue.supported
      ? "UNSUPPORTED"
      : granted
        ? "GRANTED"
        : ruleValue.requiresTargetCheck && target === null
          ? "UNKNOWN"
          : metadata?.requiresAppReview === true
            ? "REQUIRES_PROVIDER_APPROVAL"
            : !permissions.length && !scopes.length && !tasks.length && !inspected
              ? "UNKNOWN"
              : ruleValue.requestable
                ? "REQUESTABLE"
                : "NOT_GRANTED";
    const reasonCode = !ruleValue.supported
      ? adapter === "InstagramDirect"
        ? "direct_instagram_login_unsupported"
        : "provider_capability_unsupported"
      : ["REQUESTABLE", "NOT_GRANTED"].includes(state)
        ? "missing_provider_permission"
        : state === "UNKNOWN"
          ? "provider_permission_unavailable"
          : state === "REQUIRES_PROVIDER_APPROVAL"
            ? "provider_approval_required"
            : null;
    return {
      definition: {
        ...def,
        state,
        requestable:
          ruleValue.requestable && !granted && state !== "REQUIRES_PROVIDER_APPROVAL",
        reasonCode,
        authMode: mode,
        verificationSource,
      },
      providerPermission: ruleValue.providerPermission,
    };
  });
}

export function effectiveRequestedCapabilities(
  requested: string[],
  snapshots: PermissionSnapshot[],
): string[] {
  return [
    ...new Set([
      ...requested,
      ...snapshots.filter((v) => v.definition.state === "GRANTED").map((v) => v.definition.key),
    ]),
  ];
}

export function authorizationRequirement(
  provider: string,
  metadata: Metadata,
  key: string,
) {
  const d = permissionSnapshots(provider, metadata).find(
    (v) => v.definition.key === key,
  )?.definition;
  if (!d || d.state === "GRANTED") return null;
  return {
    code: "authorization_required",
    provider: provider.toUpperCase(),
    requiredCapabilities: [key],
    requestable: d.requestable,
    authMode: d.authMode,
    reasonCode: d.reasonCode ?? "missing_provider_permission",
    remediation: "connections_access",
  };
}

export function metaScopesForRequest(target: string, requested: string[]): string[] {
  const instagram = target.toLowerCase() === "instagram";
  return requested.length
    ? requiredScopes(instagram ? "MetaInstagram" : "MetaFacebook", requested)
    : instagram
      ? [
          "instagram_basic",
          "instagram_content_publish",
          "instagram_manage_messages",
          "instagram_manage_comments",
          "instagram_manage_insights",
        ]
      : [
          "pages_show_list",
          "pages_manage_metadata",
          "business_management",
          "pages_read_engagement",
          "pages_manage_posts",
          "pages_messaging",
          "pages_manage_engagement",
          "read_insights",
          "instagram_basic",
        ];
}

export function instagramScopesForRequest(requested: string[]): string[] {
  return requested.length
    ? requiredScopes("InstagramDirect", requested)
    : [
        "instagram_business_basic",
        "instagram_business_content_publish",
        "instagram_business_manage_messages",
        "instagram_business_manage_comments",
        "instagram_business_manage_insights",
      ];
}

export function threadsScopesForRequest(
  requested: string[],
  fallbackScopes?: string | null,
): string[] {
  if (!requested.length) {
    return (fallbackScopes ?? "threads_basic,threads_content_publish")
      .split(/[, ]/)
      .map((v) => v.trim())
      .filter(Boolean);
  }
  const scopes = requiredScopes("Threads", requested);
  if (!scopes.includes("threads_basic")) scopes.unshift("threads_basic");
  return scopes;
}

export function tiktokScopesForRequest(requested: string[]): string[] {
  if (!requested.length) return ["user.info.basic"];
  const scopes = requiredScopes("TikTok", requested);
  if (!scopes.includes("user.info.basic")) scopes.unshift("user.info.basic");
  return scopes;
}

export function blueskyScopeForRequest(requested: string[]): string {
  if (!requested.length) return "atproto repo:app.bsky.feed.post";
  const scopes = requiredScopes("Bluesky", requested);
  if (!scopes.includes("atproto")) scopes.unshift("atproto");
  return scopes.join(" ");
}
