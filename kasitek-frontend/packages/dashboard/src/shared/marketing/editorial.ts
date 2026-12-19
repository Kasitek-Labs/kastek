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

export type ReviewPolicy = "solo" | "internal" | "client";
type Decision = { version: number; actor: string; at: string; reason: string; result: string };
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
> & { mediaIds?: string[] };
export type EditorialFields = {
  ideaId?: string;
  mediaIds?: string[];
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
export function reviewKey(item: Item, campaign?: MarketingCampaign) {
  const { reviewKey, history, decisions, ...fields } = item.editorial ?? {};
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
  if (!item.title.trim()) return "Add an internal title.";
  if (!item.body.trim()) return "Add content before review.";
  if (!item.channelLabel.trim()) return "Select a destination.";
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
  if (item.format === "landing_page" && !item.destinationUrl) return "Enter the landing page URL.";
  if (item.format === "blog" && (!e?.author?.trim() || !e.slug?.match(/^[a-z0-9-]+$/)))
    return "Add an author and a lowercase, hyphenated slug.";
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
