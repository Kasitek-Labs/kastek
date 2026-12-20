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
