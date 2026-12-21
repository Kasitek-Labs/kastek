import type { ChannelFormat, MarketingDeliverable as Item } from "./marketing-types";

type Capability = {
  account: string;
  formats: string;
  requirements: string;
  media: string;
  preview: string;
  outcome: string;
};

export const capabilities = {
  instagram: {
    account: "Instagram profile",
    formats: "Feed, Carousel, Reel, Story",
    requirements: "Connected account and caption",
    media: "Placement-specific media",
    preview: "Crop and cover",
    outcome: "Post per account",
  },
  facebook: {
    account: "Facebook Page",
    formats: "Page post, Link card",
    requirements: "Connected Page and copy",
    media: "Optional image or link",
    preview: "Page and card",
    outcome: "Post per Page",
  },
  linkedin: {
    account: "LinkedIn account",
    formats: "Post, Document",
    requirements: "Connected account and copy",
    media: "Ordered pages for documents",
    preview: "Text and pages",
    outcome: "Post per account",
  },
  email: {
    account: "Email sender",
    formats: "Broadcast",
    requirements: "Sender, reply address, subject and eligible recipients",
    media: "Optional images",
    preview: "Mobile and desktop",
    outcome: "Delivery per recipient",
  },
  whatsapp: {
    account: "WhatsApp Business",
    formats: "Template",
    requirements: "Approved template and eligible recipients",
    media: "Template fields",
    preview: "Recipient and buttons",
    outcome: "Delivery per recipient",
  },
  blog: {
    account: "Blog",
    formats: "Article",
    requirements: "Author, slug and article",
    media: "Optional article images",
    preview: "Article and search result",
    outcome: "Article publication",
  },
  landing_page: {
    account: "Landing page",
    formats: "Handoff",
    requirements: "Valid destination and manual verification",
    media: "Optional cover",
    preview: "Destination checklist",
    outcome: "Manual completion",
  },
  ad: {
    account: "Ad account",
    formats: "Creative",
    requirements: "Placement, headline, audience and link",
    media: "Optional variations",
    preview: "Placement comparison",
    outcome: "Paused export only",
  },
} satisfies Record<
  Exclude<ChannelFormat, "social"> | "instagram" | "facebook" | "linkedin",
  Capability
>;

export type PreviewFidelity = "exact" | "approximate" | "checklist" | "simulation";

export type ChannelCapabilityEntry = {
  key: string;
  provider: string;
  accountType: string;
  format: string;
  channelFormat: ChannelFormat;
  supported: boolean;
  requiredFields: readonly string[];
  mediaRules: string;
  requiredPermissions: readonly string[];
  previewFidelity: PreviewFidelity;
  timingRules: string;
  outcomeSignals: string;
  supportedActions: readonly string[];
  unsupportedReason?: string;
  safeDraftNote: string;
};

export type CapabilityEvaluation = {
  supported: boolean;
  reason?: string;
  safeDraftNote: string;
  capability?: ChannelCapabilityEntry;
  missingPermissions?: readonly string[];
};

const SAFE_DRAFT_DEFAULT = "Draft remains saveable. Adjust account, format, or permissions before scheduling.";

function capKey(provider: string, accountType: string, format: string) {
  return `${provider.trim().toLowerCase()}:${accountType.trim().toLowerCase()}:${format.trim().toLowerCase()}`;
}

function entry(spec: Omit<ChannelCapabilityEntry, "key">): ChannelCapabilityEntry {
  return { ...spec, key: capKey(spec.provider, spec.accountType, spec.format) };
}

const IG_ACCOUNT_TYPES = ["business", "creator"] as const;
const IG_FORMATS: {
  format: string;
  mediaRules: string;
  timingRules: string;
}[] = [
  {
    format: "Feed",
    mediaRules: "1 image or video · 4:5 or 1:1 crop",
    timingRules: "Scheduled in workspace timezone",
  },
  {
    format: "Carousel",
    mediaRules: "2–10 ordered slides · 4:5 or 1:1 crop",
    timingRules: "Scheduled in workspace timezone",
  },
  {
    format: "Reel",
    mediaRules: "1 video or cover · 9:16 crop",
    timingRules: "Scheduled in workspace timezone",
  },
  {
    format: "Story",
    mediaRules: "1 vertical asset · 9:16 safe zone",
    timingRules: "Scheduled in workspace timezone · 24h expiry",
  },
];

const LI_ACCOUNT_TYPES = ["company_page", "member"] as const;

export const CHANNEL_CAPABILITY_MATRIX: readonly ChannelCapabilityEntry[] = [
  ...IG_ACCOUNT_TYPES.flatMap((accountType) =>
    IG_FORMATS.map(({ format, mediaRules, timingRules }) =>
      entry({
        provider: "instagram",
        accountType,
        format,
        channelFormat: "social",
        supported: true,
        requiredFields: ["title", "body", "mediaIds"],
        mediaRules,
        requiredPermissions:
          accountType === "business"
            ? ["instagram_basic", "instagram_content_publish", "pages_show_list"]
            : ["instagram_basic", "instagram_content_publish"],
        previewFidelity: "approximate",
        timingRules,
        outcomeSignals: "Post per account",
        supportedActions: ["draft", "review", "schedule", "publish"],
        safeDraftNote: SAFE_DRAFT_DEFAULT,
      }),
    ),
  ),
  entry({
    provider: "instagram",
    accountType: "personal",
    format: "Feed",
    channelFormat: "social",
    supported: false,
    requiredFields: ["title", "body", "mediaIds"],
    mediaRules: "Not available for personal profiles",
    requiredPermissions: ["instagram_content_publish"],
    previewFidelity: "approximate",
    timingRules: "Manual publish only",
    outcomeSignals: "Unavailable",
    supportedActions: ["draft"],
    unsupportedReason: "Personal Instagram profiles do not support direct API publishing. Switch to a Business or Creator account.",
    safeDraftNote: "Draft saved safely. Convert to an Instagram Business or Creator account before scheduling.",
  }),
  entry({
    provider: "facebook",
    accountType: "page",
    format: "Post",
    channelFormat: "social",
    supported: true,
    requiredFields: ["title", "body", "mediaIds"],
    mediaRules: "1 image or video · 4:5, 1:1, or 1.91:1 crop",
    requiredPermissions: ["pages_show_list", "pages_manage_posts"],
    previewFidelity: "approximate",
    timingRules: "Scheduled in workspace timezone",
    outcomeSignals: "Post per Page",
    supportedActions: ["draft", "review", "schedule", "publish"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  entry({
    provider: "facebook",
    accountType: "page",
    format: "Link card",
    channelFormat: "social",
    supported: true,
    requiredFields: ["title", "body", "destinationUrl"],
    mediaRules: "Optional 1 image · 1.91:1 crop",
    requiredPermissions: ["pages_show_list", "pages_manage_posts"],
    previewFidelity: "approximate",
    timingRules: "Scheduled in workspace timezone",
    outcomeSignals: "Post per Page",
    supportedActions: ["draft", "review", "schedule", "publish"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  ...LI_ACCOUNT_TYPES.flatMap((accountType) => [
    entry({
      provider: "linkedin",
      accountType,
      format: "Post",
      channelFormat: "social",
      supported: true,
      requiredFields: ["title", "body"],
      mediaRules: "Optional 1 image · 4:5 or 1:1 crop",
      requiredPermissions:
        accountType === "company_page" ? ["w_organization_social", "r_organization_social"] : ["w_member_social"],
      previewFidelity: "approximate",
      timingRules: "Scheduled in workspace timezone",
      outcomeSignals: "Post per account",
      supportedActions: ["draft", "review", "schedule", "publish"],
      safeDraftNote: SAFE_DRAFT_DEFAULT,
    }),
    entry({
      provider: "linkedin",
      accountType,
      format: "Document",
      channelFormat: "social",
      supported: true,
      requiredFields: ["title", "body", "mediaIds"],
      mediaRules: "Ordered document pages · 4:5 or 1:1 crop",
      requiredPermissions:
        accountType === "company_page" ? ["w_organization_social", "r_organization_social"] : ["w_member_social"],
      previewFidelity: "approximate",
      timingRules: "Scheduled in workspace timezone",
      outcomeSignals: "Post per account",
      supportedActions: ["draft", "review", "schedule", "publish"],
      safeDraftNote: SAFE_DRAFT_DEFAULT,
    }),
  ]),
  entry({
    provider: "email",
    accountType: "verified_sender",
    format: "Broadcast",
    channelFormat: "email",
    supported: true,
    requiredFields: ["title", "headline", "body", "sender", "replyTo"],
    mediaRules: "Optional inline images",
    requiredPermissions: ["email_sender_verified", "audience_read"],
    previewFidelity: "approximate",
    timingRules: "Scheduled batch in campaign timezone · consent checked at send",
    outcomeSignals: "Delivery per recipient",
    supportedActions: ["draft", "review", "test_preview", "schedule", "send"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  entry({
    provider: "whatsapp",
    accountType: "business_account",
    format: "Template",
    channelFormat: "whatsapp",
    supported: true,
    requiredFields: ["title", "templateName", "language", "body"],
    mediaRules: "Template variables only · no ad-hoc attachments",
    requiredPermissions: ["whatsapp_business_messaging", "whatsapp_business_management"],
    previewFidelity: "simulation",
    timingRules: "Scheduled batch in campaign timezone · approved template required at send",
    outcomeSignals: "Delivery per recipient",
    supportedActions: ["draft", "review", "test_preview", "confirm_batch", "schedule", "send"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  entry({
    provider: "blog",
    accountType: "cms",
    format: "Article",
    channelFormat: "blog",
    supported: true,
    requiredFields: ["title", "body", "author", "slug"],
    mediaRules: "Optional article images",
    requiredPermissions: ["cms_publish"],
    previewFidelity: "exact",
    timingRules: "Scheduled publish date in workspace timezone",
    outcomeSignals: "Article publication",
    supportedActions: ["draft", "review", "schedule", "publish"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  entry({
    provider: "landing_page",
    accountType: "handoff",
    format: "Handoff",
    channelFormat: "landing_page",
    supported: true,
    requiredFields: ["title", "body", "destinationUrl"],
    mediaRules: "Optional cover image",
    requiredPermissions: ["handoff_verify"],
    previewFidelity: "checklist",
    timingRules: "Target date only · manual owner verification required",
    outcomeSignals: "Manual completion",
    supportedActions: ["draft", "review", "verify_handoff"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
  entry({
    provider: "ad",
    accountType: "ad_account",
    format: "Creative",
    channelFormat: "ad",
    supported: true,
    requiredFields: ["title", "headline", "body", "placement", "targeting", "destinationUrl"],
    mediaRules: "Optional creative variations",
    requiredPermissions: ["ads_management"],
    previewFidelity: "approximate",
    timingRules: "Paused export only · no live spend scheduled",
    outcomeSignals: "Paused export only",
    supportedActions: ["draft", "review", "export_paused"],
    safeDraftNote: SAFE_DRAFT_DEFAULT,
  }),
];

export const CHANNEL_CAPABILITY_INDEX: Readonly<Record<string, ChannelCapabilityEntry>> =
  Object.fromEntries(CHANNEL_CAPABILITY_MATRIX.map((row) => [row.key, row]));

export function evaluateChannelCapability(
  provider: string,
  accountType: string,
  format: string,
  grantedPermissions?: readonly string[],
): CapabilityEvaluation {
  const match = CHANNEL_CAPABILITY_INDEX[capKey(provider, accountType, format)];
  if (!match) {
    return {
      supported: false,
      reason: `Unsupported destination: ${provider} (${accountType}) · ${format}.`,
      safeDraftNote: SAFE_DRAFT_DEFAULT,
    };
  }
  if (!match.supported) {
    return {
      supported: false,
      reason: match.unsupportedReason ?? `Unsupported account type or format: ${provider} (${accountType}) · ${format}.`,
      safeDraftNote: match.safeDraftNote,
      capability: match,
    };
  }
  if (grantedPermissions) {
    const granted = new Set(grantedPermissions.map((perm) => perm.trim().toLowerCase()));
    const missingPermissions = match.requiredPermissions.filter(
      (perm) => !granted.has(perm.toLowerCase()),
    );
    if (missingPermissions.length > 0) {
      return {
        supported: false,
        reason: `Missing required permission${missingPermissions.length > 1 ? "s" : ""}: ${missingPermissions.join(", ")}.`,
        safeDraftNote: match.safeDraftNote,
        capability: match,
        missingPermissions,
      };
    }
  }
  return {
    supported: true,
    safeDraftNote: match.safeDraftNote,
    capability: match,
  };
}

export function capabilityTargetForItem(item: Pick<Item, "format" | "channelLabel" | "editorial">) {
  if (item.format === "email") {
    return { provider: "email", accountType: "verified_sender", format: "Broadcast" };
  }
  if (item.format === "whatsapp") {
    return { provider: "whatsapp", accountType: "business_account", format: "Template" };
  }
  if (item.format === "blog") {
    return { provider: "blog", accountType: "cms", format: "Article" };
  }
  if (item.format === "landing_page") {
    return { provider: "landing_page", accountType: "handoff", format: "Handoff" };
  }
  if (item.format === "ad") {
    return { provider: "ad", accountType: "ad_account", format: "Creative" };
  }
  const label = item.channelLabel.toLowerCase();
  if (label.includes("facebook")) {
    return {
      provider: "facebook",
      accountType: "page",
      format: item.editorial?.placement === "Link card" ? "Link card" : "Post",
    };
  }
  if (label.includes("linkedin")) {
    return {
      provider: "linkedin",
      accountType: "company_page",
      format: item.editorial?.placement === "Document" ? "Document" : "Post",
    };
  }
  return {
    provider: "instagram",
    accountType: "business",
    format: item.editorial?.placement || "Feed",
  };
}

export function destinationReady(value?: string) {
  if (!value || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

export function handoffError(item: Item) {
  if (item.format !== "landing_page" && item.format !== "ad") return;
  if (!destinationReady(item.destinationUrl)) return "Enter a valid destination URL.";
  if (item.format === "ad" && !item.editorial?.placement?.trim()) return "Choose an ad placement.";
}

// Copy only creative values. The destination editor owns identity and delivery settings.
export const reuseFields = ["Copy", "Headline", "Call to action", "Link", "Media"] as const;
export type ReuseField = (typeof reuseFields)[number];
export function sourceFields(source: Item, selected: readonly ReuseField[], format: ChannelFormat) {
  return {
    body: selected.includes("Copy") ? source.body : "",
    headline: selected.includes("Headline") ? source.headline : undefined,
    ctaLabel: selected.includes("Call to action") ? source.ctaLabel : undefined,
    destinationUrl: selected.includes("Link") ? source.destinationUrl : undefined,
    mediaIds:
      format !== "whatsapp" && selected.includes("Media")
        ? [...(source.editorial?.mediaIds ?? [])]
        : [],
  };
}
