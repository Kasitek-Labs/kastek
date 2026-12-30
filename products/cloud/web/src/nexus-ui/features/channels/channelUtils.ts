import type { ChannelReadinessReason, ChannelUsageLimitBound } from "./types";

export const readinessCopy: Record<ChannelReadinessReason, string> = {
  AGENT_NOT_DEPLOYED: "Agent not deployed",
  CHANNEL_PAUSED: "Channel paused",
  MISSING_CREDENTIALS: "Missing credentials",
  MISSING_ORIGINS: "Add an allowed origin",
  PUBLIC_URL_UNSET: "Public URL not configured",
};

export function readinessLabel(reason: ChannelReadinessReason | null | undefined): string {
  if (!reason) return "Ready";
  return readinessCopy[reason] ?? reason;
}

export function readinessTone(
  reason: ChannelReadinessReason | null | undefined,
): "success" | "warning" | "info" {
  if (!reason) return "success";
  if (reason === "CHANNEL_PAUSED") return "info";
  return "warning";
}

export interface LimitFieldMeta {
  label: string;
  suffix?: string;
  hint?: string;
}

const LIMIT_FIELD_META: Record<string, LimitFieldMeta> = {
  requestsPerMinutePerIp: { label: "Requests per minute per IP", suffix: "/ min" },
  requestsPerMinutePerKey: { label: "Requests per minute per key", suffix: "/ min" },
  maxVisitorMessagesPerConversation: {
    label: "Messages per conversation",
    suffix: "messages",
  },
  maxMessageChars: { label: "Message length", suffix: "characters" },
  maxConcurrentRuns: { label: "Concurrent runs", suffix: "runs" },
  monthlySpendCapUsd: { label: "Monthly spend cap", suffix: "USD" },
};

function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (value) => value.toUpperCase());
}

export function limitFieldMeta(key: string): LimitFieldMeta {
  return LIMIT_FIELD_META[key] ?? { label: humanizeKey(key) };
}

export function limitBoundHint(bound: ChannelUsageLimitBound): string {
  const range = `${bound.min}–${bound.max}`;
  return bound.nullable ? `${range} · empty for no cap` : range;
}

export function formatLastEvent(value: string | null | undefined): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

/** Normalize a user-entered domain or URL into an exact HTTP(S) origin. */
export function normalizeOriginInput(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return trimmed;
    return url.origin;
  } catch {
    return candidate;
  }
}

/** Wrap the server-delivered preview script in a minimal isolated iframe document. */
export function buildPreviewDocument(script: string): string {
  const safeScript = script.replace(/<\/script/gi, "<\\/script");
  return [
    "<!doctype html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<style>",
    "html,body{margin:0;min-height:100%;background:#f1f2f5;}",
    "body{background-image:radial-gradient(#cfd2da 0.75px,transparent 0.75px);background-size:18px 18px;}",
    "body{min-height:100vh;}",
    "[data-agents-widget]{width:max-content!important;left:50%!important;top:50%!important;right:auto!important;bottom:auto!important;transform:translate(-50%,-50%);}",
    "</style>",
    "</head>",
    `<body><script>${safeScript}</script></body>`,
    "</html>",
  ].join("");
}
