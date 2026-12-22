export type CaptionAssistPlatform =
  | "INSTAGRAM"
  | "FACEBOOK"
  | "LINKEDIN"
  | "X"
  | "THREADS"
  | "BLUESKY"
  | "TIKTOK";

export type CaptionAssistMedia = {
  assetId: string;
  name: string;
  kind?: "Image" | "Video" | string;
  altText?: string;
  mimeType?: string;
  duration?: string;
};

export type CaptionAssistAccount = {
  accountId: string;
  handle: string;
  platform: string;
  format: string;
  captionLimit?: number | null;
  hasCustomCaption?: boolean;
};

export type CaptionAssistCampaign = {
  name?: string;
  offer?: string;
  goal?: string;
  audience?: string;
};

export type CaptionAssistRequest = {
  mode: "base" | "tailor";
  baseCaption?: string;
  direction?: string;
  media?: CaptionAssistMedia[];
  accounts?: CaptionAssistAccount[];
  link?: string;
  campaign?: CaptionAssistCampaign;
  targetAccountId?: string;
  attempt?: number;
};

export type CaptionAssistDraft = {
  accountId?: string;
  handle?: string;
  platform?: string;
  format?: string;
  caption: string;
  limit?: number | null;
};

export const CAPTION_LIMITS: Record<string, number> = {
  X: 280,
  THREADS: 500,
  BLUESKY: 300,
  LINKEDIN: 3000,
  TIKTOK: 2200,
  INSTAGRAM: 2200,
  FACEBOOK: 63206,
};

export function captionCharacterCount(value: string): number {
  return Array.from(value).length;
}

export function captionLimitFor(platform: string, format?: string): number | null {
  const normalized = platform.toUpperCase();
  if (normalized === "TIKTOK" && /photo/i.test(format ?? "")) return 4000;
  return CAPTION_LIMITS[normalized] ?? null;
}

export function captionLimitLabel(platform: string, format?: string): string | null {
  const limit = captionLimitFor(platform, format);
  if (limit === null) return null;
  return `${limit} character limit`;
}

export function captionContextSummary(request: CaptionAssistRequest): string {
  const parts = [
    request.media?.length
      ? `${request.media.length} ${request.media.length === 1 ? "media item" : "media items"}`
      : "",
    request.accounts?.length
      ? [...new Set(request.accounts.map((account) => account.platform))]
          .map(platformLabel)
          .join(", ")
      : "",
    request.campaign?.name ? request.campaign.name : "",
  ].filter(Boolean);
  return parts.length ? `Using ${parts.join(" · ")}` : "Using the current post context";
}

function platformLabel(platform: string): string {
  const normalized = platform.toUpperCase();
  return (
    {
      INSTAGRAM: "Instagram",
      FACEBOOK: "Facebook",
      LINKEDIN: "LinkedIn",
      X: "X",
      THREADS: "Threads",
      BLUESKY: "Bluesky",
      TIKTOK: "TikTok",
    } as Record<string, string>
  )[normalized] ?? platform;
}

function clean(value: string | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function sentence(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed[0]!.toUpperCase() + trimmed.slice(1);
}

function words(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 3)
    .filter(
      (word) =>
        ![
          "with",
          "from",
          "this",
          "that",
          "your",
          "have",
          "will",
          "just",
          "make",
          "write",
          "caption",
          "post",
          "friendly",
          "mention",
        ].includes(word),
    );
}

function hashtags(value: string): string {
  return [...new Set(words(value))].slice(0, 3).map((word) => `#${word}`).join(" ");
}

function trimToLimit(value: string, limit: number | null): string {
  if (limit === null) return value.trim();
  const characters = Array.from(value.trim());
  if (characters.length <= limit) return value.trim();
  return characters.slice(0, limit).join("").replace(/\s+\S*$/, "").trimEnd();
}

function subjectFor(request: CaptionAssistRequest): string {
  const direction = clean(request.direction);
  const base = clean(request.baseCaption);
  const campaign = clean(request.campaign?.offer) || clean(request.campaign?.name);
  const media = clean(request.media?.[0]?.altText) || clean(request.media?.[0]?.name);
  return direction || base || campaign || media || "our latest update";
}

function detailFor(request: CaptionAssistRequest, subject: string): string {
  if (clean(request.direction) && clean(request.baseCaption)) return clean(request.baseCaption);
  const campaign = clean(request.campaign?.offer) || clean(request.campaign?.goal);
  const media = clean(request.media?.[0]?.altText) || clean(request.media?.[0]?.name);
  return campaign || media || subject;
}

function platformCaption(
  request: CaptionAssistRequest,
  account: CaptionAssistAccount | undefined,
  attempt: number,
): CaptionAssistDraft {
  const platform = (account?.platform ?? request.accounts?.[0]?.platform ?? "INSTAGRAM").toUpperCase();
  const format = account?.format ?? "Feed";
  const limit = captionLimitFor(platform, format);
  const subject = subjectFor(request);
  const detail = detailFor(request, subject);
  const guide = clean(request.direction);
  const campaignName = clean(request.campaign?.name);
  const tags = hashtags(`${subject} ${campaignName}`);
  const opener = ["", "Fresh from the studio: ", "A little something new: "][attempt % 3]!;
  const cta = [
    "Save this for later.",
    "Tell us what you think.",
    "Tap through to learn more.",
  ][attempt % 3]!;
  const hook = sentence(`${opener}${subject}`);
  const link = clean(request.link);

  let caption: string;
  if (platform === "LINKEDIN") {
    caption = `${hook}\n\n${sentence(detail)}\n\n${cta}`;
  } else if (platform === "FACEBOOK") {
    caption = `${hook} ${sentence(detail)} ${cta}`;
  } else if (platform === "X" || platform === "THREADS" || platform === "BLUESKY") {
    caption = `${hook} ${cta}${tags ? ` ${tags}` : ""}`;
  } else if (platform === "TIKTOK") {
    caption = `${hook} ${cta}${tags ? ` ${tags}` : ""} #fyp`;
  } else if (/story|reel/i.test(format)) {
    caption = `${hook} ${cta}`;
  } else if (/carousel/i.test(format)) {
    caption = `${hook}\n\nSwipe for more.\n\n${cta}${tags ? `\n\n${tags}` : ""}`;
  } else {
    caption = `${hook}\n\n${sentence(detail)}\n\n${cta}${tags ? `\n\n${tags}` : ""}`;
  }

  if (guide && !caption.toLowerCase().includes(guide.toLowerCase())) {
    caption = `${caption}\n\n${sentence(guide)}`;
  }
  if (link) caption = `${caption}\n\n${link}`;

  return {
    accountId: account?.accountId,
    handle: account?.handle,
    platform,
    format,
    caption: trimToLimit(caption, limit),
    limit,
  };
}

/** Local, deterministic fallback used by the demo surface and when no model is configured. */
export function generateLocalCaptionDrafts(request: CaptionAssistRequest): CaptionAssistDraft[] {
  const attempt = Math.max(0, Math.trunc(request.attempt ?? 0));
  if (request.mode === "tailor") {
    const accounts = request.targetAccountId
      ? (request.accounts ?? []).filter((account) => account.accountId === request.targetAccountId)
      : (request.accounts ?? []);
    return accounts.map((account) => platformCaption(request, account, attempt));
  }
  const shared = platformCaption(request, request.accounts?.[0], attempt);
  return [{ ...shared, accountId: undefined, handle: undefined }];
}
