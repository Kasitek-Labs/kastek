import { handoffError } from "./channel-capabilities";
import type {
  ChannelFormat,
  MarketingDeliverable as Item,
  MarketingCampaign,
  SharedMediaAsset,
} from "./marketing-types";

export const whatsappTemplates = [
  "bfcm_vip_early_access",
  "bfcm_last_call_6h",
  "festive_vip_gift_drop",
  "roastery_restock_alert",
  "booking_offer",
  "product_launch",
];

export type ReviewPolicy = "solo" | "internal" | "client" | "internal_client";
export type ReviewStage = "internal" | "client";
export type TargetApprovalRecord = {
  version: number;
  key: string;
  actor: string;
  at: string;
  reason: string;
  status: "approved" | "reopened";
  stage?: ReviewStage;
};
type Decision = { version: number; actor: string; at: string; reason: string; result: string; stage?: ReviewStage };

export type TargetOverrideKey = "caption" | "mediaIds" | "crop" | "link" | "format" | "time";
export type TargetOverride = {
  caption?: string;
  mediaIds?: string[];
  crop?: string;
  link?: string;
  format?: string;
  time?: string;
};
export type CreativeTarget = {
  accountId: string;
  connectionId: string;
  provider: "instagram" | "facebook" | "linkedin";
  boundExternalId: string;
  boundHandle: string;
  overrides: TargetOverride;
  formatDrafts?: Record<string, Omit<TargetOverride, "format" | "time">>;
};

export const INSTAGRAM_FORMATS = ["Feed", "Carousel", "Story", "Reel"] as const;
export const LINKEDIN_FORMATS = ["Post", "Document"] as const;
export const FACEBOOK_FORMATS = ["Page post", "Link card"] as const;
export const TARGET_CROPS = ["4:5", "1:1", "9:16", "1.91:1"] as const;

export function targetDestinationId(accountId: string) {
  return "acct:" + accountId;
}
export function accountIdFromDestination(destinationId: string) {
  return destinationId.startsWith("acct:") ? destinationId.slice(5) : "";
}
export function defaultTargetFormat(provider: CreativeTarget["provider"], placement?: string) {
  if (provider === "linkedin") return "Post";
  if (provider === "facebook") return "Page post";
  return placement && (INSTAGRAM_FORMATS as readonly string[]).includes(placement) ? placement : "Feed";
}
export function switchTargetFormat(target: CreativeTarget, next: string | undefined, placement?: string) {
  const fallback = defaultTargetFormat(target.provider, placement);
  const { format, time, ...edits } = target.overrides;
  const previous = format ?? fallback;
  const destination = next ?? fallback;
  const drafts = target.formatDrafts ??= {};
  drafts[previous] = edits;
  target.overrides = { ...drafts[destination], format: next, time };
  delete drafts[destination];
}

export function defaultTargetCrop(provider: CreativeTarget["provider"], format: string) {
  if (provider === "facebook") return format === "Link card" ? "1.91:1" : "4:5";
  if (format === "Story" || format === "Reel") return "9:16";
  return "4:5";
}
export function resolveTarget(target: CreativeTarget, item: Item) {
  const format =
    target.overrides.format ?? defaultTargetFormat(target.provider, item.editorial?.placement);
  const crop = target.overrides.crop ?? defaultTargetCrop(target.provider, format);
  const caption = target.overrides.caption ?? item.body;
  const mediaIds = target.overrides.mediaIds ?? item.editorial?.mediaIds ?? [];
  const link = target.overrides.link ?? item.destinationUrl ?? "";
  const time = target.overrides.time ?? item.scheduledTime ?? "";
  return { format, crop, caption, mediaIds, link, time };
}
export function linkedInIssue(resolved: Pick<ReturnType<typeof resolveTarget>, "format" | "mediaIds" | "crop">) {
  if (!(LINKEDIN_FORMATS as readonly string[]).includes(resolved.format))
    return "Choose a supported LinkedIn format.";
  if (resolved.format === "Document" && !resolved.mediaIds.length)
    return "Add image pages for the LinkedIn document.";
  if (resolved.format === "Post" && resolved.mediaIds.length > 1)
    return "Choose Document for multiple LinkedIn pages.";
  if (!["4:5", "1:1"].includes(resolved.crop))
    return "Choose a 4:5 or 1:1 LinkedIn crop.";
}

export function targetOverrides(target: CreativeTarget) {
  const keys: TargetOverrideKey[] = ["caption", "mediaIds", "crop", "link", "format", "time"];
  return keys.filter((key) => target.overrides[key] !== undefined);
}
export function resolvedTargetCaption(item: Item, destinationId: string) {
  const accountId = accountIdFromDestination(destinationId);
  const target = item.editorial?.targets?.find((entry) => entry.accountId === accountId);
  return target ? resolveTarget(target, item).caption : undefined;
}

type Revision = Pick<
  Item,
  | "version"
  | "title"
  | "body"
  | "channelLabel"
  | "scheduledDate"
  | "scheduledTime"
  | "destinationUrl"
  | "headline"
  | "recipientSegment"
  | "ctaLabel"
  | "utmTag"
  | "templateName"
> & { mediaIds?: string[]; targets?: CreativeTarget[] };
export type EditorialFields = {
  directConfig?: import("./delivery-engine").SendConfig;
  ideaId?: string;
  mediaIds?: string[];
  targets?: CreativeTarget[];
  account?: string;
  placement?: string;
  sender?: string;
  replyTo?: string;
  preheader?: string;
  slug?: string;
  author?: string;
  metadata?: string;
  targeting?: string;
  reviewer?: string;
  due?: string;
  reviewKey?: string;
  reviewStages?: ReviewStage[];
  targetApprovals?: Record<string, TargetApprovalRecord>;
  history?: Revision[];
  decisions?: Decision[];
};
export type Library = {
  autosaves?: Record<string, Item>;
  policy: ReviewPolicy;
  brand: Record<string, string>;
  templates: {
    id: string;
    name: string;
    format: ChannelFormat;
    body: string;
    headline?: string;
    mediaIds?: string[];
  }[];
  files: Record<string, string>;
  archived: string[];
  notes: {
    id: string;
    parent?: string;
    itemId: string;
    internal: boolean;
    author: string;
    body: string;
    at: string;
    version: number;
  }[];
};
export const emptyLibrary: Library = {
  policy: "internal",
  brand: {},
  files: {},
  archived: [],
  notes: [],
  templates: [
    {
      id: "news",
      name: "Weekly newsletter",
      format: "email",
      headline: "What’s new this week",
      body: "This week’s highlights\n\nOur top pick\n\nComing up next",
    },
    {
      id: "team",
      name: "Team spotlight",
      format: "social",
      body: "Meet the team behind our latest release.",
    },
    {
      id: "launch",
      name: "Product announcement",
      format: "blog",
      body: "## What’s new\n\n## How to get started",
    },
  ],
};
export function assetUrl(asset: SharedMediaAsset, library: Library) {
  const examples: Record<string, string> = {
    med_1: "roastery-note",
    med_2: "iced-pour-over",
    med_3: "morning-ritual",
    med_4: "sunday-pour",
    med_5: "head-roaster",
    med_6: "morning-ritual",
  };
  return (
    library.files[asset.id] ??
    (examples[asset.id] ? "/media/content/" + examples[asset.id] + ".jpg" : undefined)
  );
}
export function reviewStagesForPolicy(policy: ReviewPolicy): ReviewStage[] {
  if (policy === "internal_client") return ["internal", "client"];
  if (policy === "internal") return ["internal"];
  if (policy === "client") return ["client"];
  return [];
}

export function reviewStagesForItem(policy: ReviewPolicy, item: Item): ReviewStage[] {
  return Array.isArray(item.editorial?.reviewStages)
    ? item.editorial!.reviewStages!
    : reviewStagesForPolicy(policy);
}

export function currentReviewStage(
  policy: ReviewPolicy,
  item: Item,
): ReviewStage | "solo" | null {
  const stages = reviewStagesForItem(policy, item);
  if (!stages.length) return policy === "solo" ? "solo" : null;
  const decisions = item.editorial?.decisions ?? [];
  for (const stage of stages) {
    const approved = decisions.some(
      (decision) =>
        decision.version === item.version &&
        decision.result === "Approved" &&
        (decision.stage === stage ||
          (!decision.stage && stages.length === 1)),
    );
    if (!approved) return stage;
  }
  return null;
}

export function canReviewItem(
  policy: ReviewPolicy,
  actor: "owner" | "editor" | "reviewer" | "client",
  item: Item,
) {
  if (item.status !== "needs_review") return false;
  const stage = currentReviewStage(policy, item);
  if (stage === "internal") return actor === "owner" || actor === "reviewer";
  if (stage === "client") return actor === "client";
  if (stage === "solo") return actor === "owner";
  return false;
}

export function reviewStageLabel(stage: ReviewStage | "solo" | null) {
  if (stage === "internal") return "Internal review";
  if (stage === "client") return "Client review";
  if (stage === "solo") return "Owner approval";
  return "Approved";
}

export function revision(item: Item): Revision {
  const {
    version,
    title,
    body,
    channelLabel,
    scheduledDate,
    scheduledTime,
    destinationUrl,
    headline,
    recipientSegment,
    ctaLabel,
    utmTag,
    templateName,
  } = item;
  return {
    version,
    title,
    body,
    channelLabel,
    scheduledDate,
    scheduledTime,
    destinationUrl,
    headline,
    recipientSegment,
    ctaLabel,
    utmTag,
    templateName,
    mediaIds: item.editorial?.mediaIds,
    targets: item.editorial?.targets,
  };
}
export function editPatch(item: Item) {
  return {
    version: item.version + 1,
    status: "draft" as const,
    editorial: {
      ...item.editorial,
      reviewKey: undefined,
      history: [...(item.editorial?.history ?? []), revision(item)],
    },
  };
}
export function targetReviewKey(
  item: Item,
  target: CreativeTarget,
  campaign?: MarketingCampaign,
) {
  return JSON.stringify([
    item.body,
    item.headline,
    item.destinationUrl,
    target.accountId,
    target.boundExternalId,
    target.overrides,
    item.editorial?.mediaIds,
    campaign?.brief,
  ]);
}
export function reviewKey(item: Item, campaign?: MarketingCampaign) {
  const { reviewKey, history, decisions, targetApprovals, ...fields } = item.editorial ?? {};
  return JSON.stringify([
    revision(item),
    fields,
    item.campaignId,
    item.phaseKey,
    item.suppressBuyers,
    campaign?.brief,
  ]);
}
export function submissionError(
  item: Item,
  templates: readonly { status: string; name: string }[] = [],
): string | undefined {
  const e = item.editorial;
  if (!item.title.trim() && item.format !== "social") return "Add an internal title.";
  if (!item.body.trim()) return "Add content before review.";
  if (!item.channelLabel.trim()) return "Select a destination.";
  const invalidHandoff = handoffError(item);
  if (invalidHandoff) return invalidHandoff;
  if (item.scheduledDate && !/^([01]\d|2[0-3]):[0-5]\d$/.test(item.scheduledTime))
    return "Choose a valid time.";
  if (item.destinationUrl && !/^https?:\/\/[^\s/]+/i.test(item.destinationUrl))
    return "Use an http or https destination.";
  if (
    item.format === "whatsapp" &&
    !whatsappTemplates.includes(item.templateName ?? "") &&
    !templates.some((t) => t.status === "APPROVED" && t.name === item.templateName)
  )
    return "Choose an approved WhatsApp template.";
  if (item.format === "email") {
    if (!item.headline?.trim()) return "Add an email subject.";
    if (!e?.sender?.trim() || !/^\S+@\S+\.\S+$/.test(e.replyTo ?? ""))
      return "Add a sender and valid reply-to email.";
  }
  if (
    item.format === "ad" &&
    (!item.headline?.trim() || !e?.targeting?.trim() || !item.destinationUrl)
  )
    return "Add a headline, audience and destination.";
  if (item.format === "blog" && (!e?.author?.trim() || !e.slug?.match(/^[a-z0-9-]+$/)))
    return "Add an author and a lowercase, hyphenated slug.";
  if (item.format === "social" && Array.isArray(e?.targets)) {
    if (!e.targets.length) return "Select at least one account.";
    for (const target of e.targets) {
      const resolved = resolveTarget(target, item);
      if (!resolved.caption.trim()) return "Add a caption.";
      if (resolved.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(resolved.time))
        return "Choose a valid time.";
      if (resolved.link && !/^https?:\/\/[^\s/]+/i.test(resolved.link))
        return "Use an http or https link.";
      const mediaCount = resolved.mediaIds.length || (item.thumbnail ? 1 : 0);
      if (target.provider === "instagram") {
        if (!(INSTAGRAM_FORMATS as readonly string[]).includes(resolved.format))
          return "Choose a supported Instagram format.";
        if (!mediaCount) return "Attach media for Instagram.";
        if (resolved.format === "Carousel" && mediaCount < 2)
          return "Add at least two carousel images.";
        if (mediaCount > 1 && resolved.format !== "Carousel")
          return "Select Carousel or keep one attachment.";
        if (
          (resolved.format === "Story" || resolved.format === "Reel") &&
          resolved.crop !== "9:16"
        )
          return "Story and Reel require a 9:16 crop.";
        if (
          (resolved.format === "Feed" || resolved.format === "Carousel") &&
          !["4:5", "1:1"].includes(resolved.crop)
        )
          return "Choose a 4:5 or 1:1 crop for Instagram feed.";
      } else if (target.provider === "linkedin") {
        const issue = linkedInIssue(resolved);
        if (issue) return issue;
      } else if (target.provider === "facebook") {
        if (!(FACEBOOK_FORMATS as readonly string[]).includes(resolved.format))
          return "Choose a supported Facebook format.";
        if (resolved.format === "Link card") {
          if (!resolved.link) return "Add a link for the Facebook link card.";
          if (resolved.crop !== "1.91:1") return "Use a 1.91:1 crop for a Facebook link card.";
          if (mediaCount > 1) return "Use one image for a Facebook link card.";
        } else {
          if (!mediaCount) return "Attach media for Facebook.";
          if (mediaCount > 1) return "Use one image for a Facebook Page post.";
          if (!["4:5", "1:1", "1.91:1"].includes(resolved.crop))
            return "Choose a supported Facebook crop.";
        }
      }
    }
    return;
  }
  if (item.format === "social") {
    const count = e?.mediaIds?.length ?? (item.thumbnail ? 1 : 0);
    if (item.channelLabel.includes("Instagram") && !count) return "Attach media for Instagram.";
    if (e?.placement === "Carousel" && count < 2) return "Add at least two carousel images.";
    if (count > 1 && e?.placement !== "Carousel") return "Select Carousel or keep one attachment.";
    if (item.channelLabel === "X" && item.body.length > 280)
      return "Shorten the post to 280 characters.";
  }
}
export function canEdit(item: Item) {
  return ["draft", "needs_review", "changes_requested", "approved"].includes(item.status);
}
export function dayLabel(value: string) {
  return value
    ? new Date(value + "T12:00:00Z").toLocaleDateString("en-GB", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Unscheduled";
}
