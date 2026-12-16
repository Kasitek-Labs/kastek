import type { Campaign, CampaignStatus } from "@/shared/data/types";

export const DEMO_NOW = new Date("2026-12-07T10:45:00+02:00");
const DEMO_TODAY = "2026-12-07";
const DEMO_YESTERDAY = "2026-12-06";

const dateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
  timeZoneName: "short",
});

const timeFormatter = new Intl.DateTimeFormat("en-ZA", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

const shortDateFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  timeZone: "Africa/Johannesburg",
});

const shortDateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

const weekdayDateTimeFormatter = new Intl.DateTimeFormat("en-ZA", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Johannesburg",
});

export function formatDate(value: string | null) {
  if (!value || !Number.isFinite(new Date(value).getTime())) return "—";
  return dateTimeFormatter.format(new Date(value)).replace(/^0(\d)/, "$1");
}

export function formatDayLabel(value: string) {
  const day = value.slice(0, 10);
  if (day === DEMO_TODAY) return "Today";
  if (day === DEMO_YESTERDAY) return "Yesterday";
  return shortDateFormatter.format(new Date(value)).replace(/^0(\d)/, "$1");
}

export function formatTime(value: string) {
  return timeFormatter.format(new Date(value));
}

export function formatConversationTime(value: string) {
  const date = new Date(value);
  const day = value.slice(0, 10);
  if (day === DEMO_TODAY) return formatTime(value);
  if (day === DEMO_YESTERDAY) return "Yesterday";
  return shortDateFormatter.format(date).replace(/^0(\d)/, "$1");
}

export function formatShortDateTime(value: string) {
  return shortDateTimeFormatter.format(new Date(value)).replace(/^0(\d)/, "$1");
}

export function formatWeekdayDateTime(value: string) {
  return weekdayDateTimeFormatter
    .format(new Date(value))
    .replace(/^0(\d)/, "$1")
    .replace(/, 0(\d)/, ", $1");
}

export function formatDuration(seconds: number | null) {
  if (seconds === null) return "—";
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${minutes}m ${remainder}s`;
}

export function formatNumber(value: number) {
  return value.toLocaleString("en-US");
}

export function campaignStatusLabel(status: CampaignStatus) {
  return status.charAt(0) + status.slice(1).toLowerCase();
}

export function processedCampaign(campaign: Campaign) {
  return (
    campaign.sentCount +
    campaign.failedCount +
    campaign.blockedCount +
    campaign.unsubscribedCount
  );
}

export function remainingCampaign(campaign: Campaign) {
  return Math.max(campaign.totalRecipients - processedCampaign(campaign), 0);
}

export function getInitials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "KT"
  );
}

export function relativeDemoTime(value: string) {
  const minutes = Math.max(
    0,
    Math.round((DEMO_NOW.getTime() - new Date(value).getTime()) / 60000),
  );
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}
