"use client";

import * as React from "react";
import {
  PiArrowSquareOut,
  PiBookmarkSimple,
  PiChatCircle,
  PiEnvelope,
  PiGlobe,
  PiHeart,
  PiImage,
  PiPlay,
  PiRepeat,
  PiShareFat,
} from "react-icons/pi";
import {
  getChannelCapabilities,
  getChannelLabel,
  type ChannelConnectionSummary,
  type ChannelPlatform,
  type ContentMediaAttachment,
  type ContentPayload,
} from "@kasitek-labs/contracts/content";
import { Badge } from "../badge.js";
import { Avatar, AvatarFallback, AvatarImage } from "../avatar.js";
import { cn } from "../utils.js";
import { ChannelPlatformIcon } from "./content-icons.js";

export type ChannelPreviewProps = {
  payload: ContentPayload;
  media?: ContentMediaAttachment[];
  platform?: ChannelPlatform;
  connection?: ChannelConnectionSummary | null;
  authorName?: string;
  authorHandle?: string | null;
  resolveMediaUrl?: (assetId: string, attachment?: ContentMediaAttachment) => string | null;
  className?: string;
};

function defaultMediaSrc(
  attachment: ContentMediaAttachment,
  resolveMediaUrl?: (assetId: string, attachment?: ContentMediaAttachment) => string | null,
): string | null {
  if (resolveMediaUrl) {
    const resolved = resolveMediaUrl(attachment.assetId, attachment);
    if (resolved) return resolved;
  }
  return attachment.previewUrl || attachment.url || null;
}

function PreviewMediaFrame({
  media,
  aspectClass = "aspect-[4/3]",
  resolveMediaUrl,
  dark = false,
}: {
  media: ContentMediaAttachment[];
  aspectClass?: string;
  resolveMediaUrl?: (assetId: string, attachment?: ContentMediaAttachment) => string | null;
  dark?: boolean;
}) {
  const first = media[0];
  if (!first) {
    return (
      <div
        className={cn(
          "flex flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed text-xs",
          aspectClass,
          dark
            ? "border-white/20 bg-white/5 text-white/70"
            : "border-border bg-muted/40 text-muted-foreground",
        )}
      >
        <PiImage className="size-6 opacity-70" />
        <span>No media attached</span>
      </div>
    );
  }

  const src = defaultMediaSrc(first, resolveMediaUrl);
  return (
    <div className={cn("relative overflow-hidden rounded-lg border border-border bg-muted", aspectClass)}>
      {src ? (
        first.kind === "video" ? (
          <div className="relative h-full w-full">
            <video src={src} className="h-full w-full object-cover" muted playsInline preload="metadata" />
            <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white">
              <PiPlay className="size-3" />
              Video
            </span>
          </div>
        ) : (
          <img
            src={src}
            alt={first.altText || first.fileName || "Creative preview"}
            className="h-full w-full object-cover"
          />
        )
      ) : (
        <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
          {first.fileName || "Media attached"}
        </div>
      )}
      {media.length > 1 ? (
        <span className="absolute right-2 top-2 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-medium text-white">
          1 / {media.length}
        </span>
      ) : null}
    </div>
  );
}

export function ChannelPreview({
  payload,
  media = [],
  platform,
  connection,
  authorName,
  authorHandle,
  resolveMediaUrl,
  className,
}: ChannelPreviewProps) {
  const displayName = connection?.displayName || authorName || "Your Brand";
  const handle = (connection?.handle || authorHandle || "yourbrand").replace(/^@/, "");
  const initials = displayName.slice(0, 2).toUpperCase();

  if (payload.type === "email") {
    return (
      <article
        data-preview-type="email"
        className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-xs", className)}
      >
        <header className="space-y-1.5 border-b border-border bg-muted/40 px-4 py-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <PiEnvelope className="size-3.5 text-[var(--kt-accent)]" />
              {payload.fromName || displayName}
            </span>
            {payload.audienceSegment ? (
              <Badge variant="outline" className="text-[10px]">
                {payload.audienceSegment}
              </Badge>
            ) : null}
          </div>
          <p className="text-sm font-semibold text-foreground">
            {payload.subject.trim() || "Untitled email subject"}
          </p>
          {payload.previewText ? (
            <p className="line-clamp-1 text-xs text-muted-foreground">{payload.previewText}</p>
          ) : null}
        </header>
        <div className="space-y-4 p-4">
          {media.length > 0 ? (
            <PreviewMediaFrame media={media} aspectClass="aspect-[16/9]" resolveMediaUrl={resolveMediaUrl} />
          ) : null}
          <div className="whitespace-pre-wrap text-sm leading-6 text-foreground">
            {payload.bodyMarkdown.trim() || "Email copy preview will appear here."}
          </div>
          {payload.ctaLabel ? (
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[var(--kt-accent)] px-4 py-2 text-xs font-semibold text-[var(--kt-on-accent)]">
                {payload.ctaLabel}
                <PiArrowSquareOut className="size-3.5" />
              </span>
            </div>
          ) : null}
        </div>
      </article>
    );
  }

  if (payload.type === "blog_post") {
    return (
      <article
        data-preview-type="blog_post"
        className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-xs", className)}
      >
        {media.length > 0 ? (
          <PreviewMediaFrame media={media} aspectClass="aspect-[16/9]" resolveMediaUrl={resolveMediaUrl} />
        ) : null}
        <div className="space-y-3 p-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <PiGlobe className="size-3.5" />
            <span className="truncate">{payload.slug ? `/blog/${payload.slug}` : "/blog/draft-post"}</span>
          </div>
          <h3 className="text-base font-semibold leading-snug text-foreground">
            {payload.headline.trim() || "Untitled article headline"}
          </h3>
          <p className="line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">
            {payload.excerpt?.trim() || payload.bodyMarkdown.trim() || "Article body preview."}
          </p>
          {payload.seoTitle || payload.seoDescription ? (
            <div className="rounded-lg border border-border bg-muted/30 p-3 text-xs">
              <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                Search snippet
              </p>
              <p className="mt-1 truncate font-medium text-[var(--kt-accent)]">
                {payload.seoTitle || payload.headline || "Article title"}
              </p>
              {payload.seoDescription ? (
                <p className="mt-0.5 line-clamp-2 text-muted-foreground">{payload.seoDescription}</p>
              ) : null}
            </div>
          ) : null}
        </div>
      </article>
    );
  }

  if (payload.type === "ad_creative") {
    return (
      <article
        data-preview-type="ad_creative"
        className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-xs", className)}
      >
        <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
          <div className="flex items-center gap-2.5">
            <Avatar className="size-8 border border-border">
              <AvatarFallback className="text-[10px] font-semibold">{initials}</AvatarFallback>
            </Avatar>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-foreground">{displayName}</p>
              <p className="text-[11px] text-muted-foreground">Sponsored · {payload.adPlatform.toUpperCase()}</p>
            </div>
          </div>
          <Badge variant="outline" className="text-[10px]">
            {payload.format.replace("_", " ")}
          </Badge>
        </div>
        <p className="mt-3 whitespace-pre-wrap px-4 text-sm leading-5 text-foreground">
          {payload.primaryText.trim() || "Primary ad copy appears above the creative."}
        </p>
        <div className="mt-3 px-4">
          <PreviewMediaFrame media={media} aspectClass="aspect-square" resolveMediaUrl={resolveMediaUrl} />
        </div>
        <footer className="mt-3 flex items-center justify-between gap-3 border-t border-border bg-muted/40 px-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-[11px] uppercase tracking-wide text-muted-foreground">
              {payload.displayLink || payload.destinationUrl || "example.com"}
            </p>
            <p className="truncate text-sm font-semibold text-foreground">
              {payload.headline.trim() || "Ad headline"}
            </p>
            {payload.description ? (
              <p className="truncate text-xs text-muted-foreground">{payload.description}</p>
            ) : null}
          </div>
          <span className="shrink-0 rounded-md border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground">
            {payload.callToAction || "Learn more"}
          </span>
        </footer>
      </article>
    );
  }

  // social_post preview tailored to selected channel
  const activePlatform: ChannelPlatform = platform || payload.channels[0] || "instagram";
  const capabilities = getChannelCapabilities(activePlatform);
  const variant = payload.variants.find((item) => item.platform === activePlatform);
  const text = (variant?.content?.trim() ? variant.content : payload.caption).trim();
  const overLimit = text.length > capabilities.maxTextLength;

  if (activePlatform === "tiktok") {
    return (
      <article
        data-preview-type="social_post"
        data-preview-platform="tiktok"
        className={cn(
          "relative mx-auto w-full max-w-[300px] overflow-hidden rounded-2xl border border-border bg-zinc-950 text-white shadow-sm",
          className,
        )}
      >
        <div className="relative aspect-[9/16] p-3">
          <PreviewMediaFrame
            media={media}
            aspectClass="h-full w-full"
            resolveMediaUrl={resolveMediaUrl}
            dark
          />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/45 to-transparent p-4">
            <p className="text-xs font-semibold">@{handle}</p>
            <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs leading-relaxed text-white/90">
              {text || "TikTok caption preview..."}
            </p>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article
      data-preview-type="social_post"
      data-preview-platform={activePlatform}
      className={cn("overflow-hidden rounded-xl border border-border bg-card shadow-xs", className)}
    >
      <header className="flex items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar className="size-8 border border-border">
            {connection?.avatarUrl ? <AvatarImage src={connection.avatarUrl} alt="" /> : null}
            <AvatarFallback className="text-[10px] font-semibold">{initials}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-foreground">{displayName}</p>
            <p className="truncate text-[11px] text-muted-foreground">
              {activePlatform === "linkedin" ? "Company update" : `@${handle}`}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
          <ChannelPlatformIcon platform={activePlatform} className="size-3.5" />
          {getChannelLabel(activePlatform)}
        </span>
      </header>

      {/* Text before media for Facebook/LinkedIn/X/Threads/Bluesky; media before caption for Instagram */}
      {activePlatform !== "instagram" ? (
        <div className="px-4 pb-3">
          <p className="whitespace-pre-wrap text-sm leading-5 text-foreground">
            {text || "Caption preview will appear here."}
          </p>
        </div>
      ) : null}

      {media.length > 0 || activePlatform === "instagram" ? (
        <div className={activePlatform === "instagram" ? "px-0" : "px-4 pb-3"}>
          <PreviewMediaFrame
            media={media}
            aspectClass={activePlatform === "instagram" ? "aspect-square rounded-none border-x-0" : "aspect-[16/10]"}
            resolveMediaUrl={resolveMediaUrl}
          />
        </div>
      ) : null}

      {activePlatform === "instagram" ? (
        <div className="space-y-1.5 px-4 pt-3">
          <div className="flex items-center justify-between text-foreground">
            <div className="flex items-center gap-3">
              <PiHeart className="size-4" />
              <PiChatCircle className="size-4" />
              <PiShareFat className="size-4" />
            </div>
            <PiBookmarkSimple className="size-4" />
          </div>
          <p className="whitespace-pre-wrap text-sm leading-5 text-foreground">
            <span className="mr-1.5 font-semibold">{handle}</span>
            {text || "Instagram caption preview..."}
          </p>
        </div>
      ) : null}

      <footer className="mt-2 flex items-center justify-between border-t border-border px-4 py-2.5 text-xs text-muted-foreground">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1">
            <PiHeart className="size-3.5" /> Like
          </span>
          <span className="inline-flex items-center gap-1">
            <PiChatCircle className="size-3.5" /> Comment
          </span>
          <span className="inline-flex items-center gap-1">
            <PiRepeat className="size-3.5" /> Share
          </span>
        </div>
        <span className={overLimit ? "font-semibold text-[var(--kt-red)]" : ""}>
          {text.length} / {capabilities.maxTextLength.toLocaleString()}
        </span>
      </footer>
    </article>
  );
}
