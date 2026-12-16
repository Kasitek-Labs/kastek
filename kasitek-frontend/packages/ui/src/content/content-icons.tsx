"use client";

import type { ComponentType } from "react";
import {
  FaBluesky,
  FaFacebook,
  FaInstagram,
  FaLinkedin,
  FaThreads,
  FaTiktok,
  FaXTwitter,
} from "react-icons/fa6";
import {
  PiCalendarBlank,
  PiCheckCircle,
  PiClock,
  PiEnvelope,
  PiFileText,
  PiMegaphone,
  PiNewspaper,
  PiPaperPlaneTilt,
  PiShareNetwork,
  PiSparkle,
  PiWarningCircle,
} from "react-icons/pi";
import {
  getChannelLabel,
  type ChannelPlatform,
  type ContentStatus,
  type ContentType,
  type PublishJobSummary,
} from "@kasitek-labs/contracts/content";

const PLATFORM_ICON_MAP: Record<ChannelPlatform, ComponentType<{ className?: string }>> = {
  facebook: FaFacebook,
  instagram: FaInstagram,
  threads: FaThreads,
  tiktok: FaTiktok,
  bluesky: FaBluesky,
  linkedin: FaLinkedin,
  x: FaXTwitter,
};

const PLATFORM_COLOR_MAP: Record<ChannelPlatform, string> = {
  facebook: "text-[#0866FF]",
  instagram: "text-[#E4405F]",
  threads: "text-foreground",
  tiktok: "text-foreground",
  bluesky: "text-[#1185FE]",
  linkedin: "text-[#0A66C2]",
  x: "text-foreground",
};

const PLATFORM_TONE_MAP: Record<ChannelPlatform, string> = {
  facebook: "border-status-info/30 bg-status-info-soft text-status-info",
  instagram: "border-border bg-secondary text-foreground",
  threads: "border-border bg-secondary text-foreground",
  tiktok: "border-border bg-secondary text-foreground",
  bluesky: "border-status-info/30 bg-status-info-soft text-status-info",
  linkedin: "border-status-info/30 bg-status-info-soft text-status-info",
  x: "border-border bg-secondary text-foreground",
};

export function ChannelPlatformIcon({
  platform,
  className = "size-4",
}: {
  platform: ChannelPlatform;
  className?: string;
}) {
  const Icon = PLATFORM_ICON_MAP[platform] ?? PiShareNetwork;
  return <Icon className={`${PLATFORM_COLOR_MAP[platform]} ${className}`.trim()} aria-hidden="true" />;
}

export function getChannelPlatformTone(platform: ChannelPlatform): string {
  return PLATFORM_TONE_MAP[platform] ?? "border-border bg-secondary text-muted-foreground";
}

export function getContentTypeLabel(type: ContentType): string {
  switch (type) {
    case "social_post":
      return "Social post";
    case "ad_creative":
      return "Ad creative";
    case "email":
      return "Email";
    case "blog_post":
      return "Blog post";
  }
}

export function ContentTypeIcon({
  type,
  className = "size-4",
}: {
  type: ContentType;
  className?: string;
}) {
  switch (type) {
    case "social_post":
      return <PiShareNetwork className={className} aria-hidden="true" />;
    case "ad_creative":
      return <PiMegaphone className={className} aria-hidden="true" />;
    case "email":
      return <PiEnvelope className={className} aria-hidden="true" />;
    case "blog_post":
      return <PiNewspaper className={className} aria-hidden="true" />;
  }
}

export function getContentStatusMeta(status: ContentStatus) {
  switch (status) {
    case "draft":
      return {
        label: "Draft",
        className: "border-border bg-background text-muted-foreground",
        icon: PiFileText,
      };
    case "internal_review":
      return {
        label: "Internal review",
        className: "border-status-info/30 bg-status-info-soft text-status-info",
        icon: PiClock,
      };
    case "changes_requested":
      return {
        label: "Changes requested",
        className: "border-status-attention/30 bg-status-attention-soft text-status-attention",
        icon: PiWarningCircle,
      };
    case "client_review":
      return {
        label: "Awaiting approval",
        className: "border-status-attention/30 bg-status-attention-soft text-status-attention",
        icon: PiClock,
      };
    case "approved":
      return {
        label: "Approved",
        className: "border-status-success/30 bg-status-success-soft text-status-success",
        icon: PiCheckCircle,
      };
    case "scheduled":
      return {
        label: "Scheduled",
        className: "border-primary/30 bg-primary/10 text-primary",
        icon: PiCalendarBlank,
      };
    case "processing":
      return {
        label: "Publishing",
        className: "border-status-info/30 bg-status-info-soft text-status-info",
        icon: PiSparkle,
      };
    case "published":
      return {
        label: "Published",
        className: "border-status-success/30 bg-status-success-soft text-status-success",
        icon: PiPaperPlaneTilt,
      };
    case "failed":
      return {
        label: "Failed",
        className: "border-destructive/30 bg-status-danger-soft text-destructive",
        icon: PiWarningCircle,
      };
    case "archived":
      return {
        label: "Archived",
        className: "border-border bg-muted text-muted-foreground",
        icon: PiFileText,
      };
  }
}

export function getPublishJobMeta(status: PublishJobSummary["status"]) {
  switch (status) {
    case "pending":
      return { label: "Pending", className: "border-border bg-background text-muted-foreground" };
    case "queued":
      return { label: "Queued", className: "border-primary/30 bg-primary/10 text-primary" };
    case "processing":
      return { label: "Processing", className: "border-status-info/30 bg-status-info-soft text-status-info" };
    case "published":
      return { label: "Published", className: "border-status-success/30 bg-status-success-soft text-status-success" };
    case "failed":
      return { label: "Failed", className: "border-destructive/30 bg-status-danger-soft text-destructive" };
    case "canceled":
      return { label: "Canceled", className: "border-border bg-muted text-muted-foreground" };
  }
}

export function formatContentDateTime(value?: string | null): string {
  if (!value) return "Unscheduled";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unscheduled";
  return parsed.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatContentDateInput(value?: string | null): string {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  const hour = String(parsed.getHours()).padStart(2, "0");
  const minute = String(parsed.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hour}:${minute}`;
}

export function summarizeContentExcerpt(item: {
  title?: string | null;
  prompt?: string | null;
  payload:
    | { type: "social_post"; caption: string }
    | { type: "ad_creative"; primaryText: string; headline: string }
    | { type: "email"; subject: string; bodyMarkdown: string }
    | { type: "blog_post"; headline: string; excerpt?: string | null; bodyMarkdown: string };
}): string {
  if (item.payload.type === "social_post") {
    return item.payload.caption.trim() || item.prompt?.trim() || "No copy added yet.";
  }
  if (item.payload.type === "ad_creative") {
    return item.payload.primaryText.trim() || item.payload.headline.trim() || "No ad copy yet.";
  }
  if (item.payload.type === "email") {
    return item.payload.subject.trim() || item.payload.bodyMarkdown.trim() || "No email copy yet.";
  }
  return (
    item.payload.excerpt?.trim() ||
    item.payload.headline.trim() ||
    item.payload.bodyMarkdown.trim() ||
    "No article copy yet."
  );
}

export function getChannelShortName(platform: ChannelPlatform): string {
  return getChannelLabel(platform);
}
