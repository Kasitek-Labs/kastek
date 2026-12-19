import {
  assetUrl,
  defaultTargetCrop,
  defaultTargetFormat,
  resolveTarget,
  reviewKey,
  submissionError,
  targetDestinationId,
  targetOverrides,
  type CreativeTarget,
  type TargetOverrideKey,
} from "../editorial";
import { dayAt } from "../lab-state";
import { localInstantInZone, resolveTimeZone } from "../../lib/timezone";
import type { MarketingDeliverable as Item } from "../marketing-types";
import type {
  PrototypeAccount,
  PrototypeFixtureId,
  PrototypeProduct,
  PrototypeRole,
  PrototypeState,
  ResolvedTarget,
} from "./types";

export const PROTOTYPE_NOW = Date.parse("2026-12-19T09:00:00+02:00");

export const PROTOTYPE_FIXTURES: {
  id: PrototypeFixtureId;
  label: string;
  product: PrototypeProduct;
  detail: string;
}[] = [
  {
    id: "ripple-coffee",
    label: "Ripple · Fieldwork Coffee",
    product: "ripple",
    detail: "Two Instagram accounts, one Facebook Page, one expired account",
  },
  {
    id: "ripple-empty",
    label: "Ripple · Empty workspace",
    product: "ripple",
    detail: "No content or accounts yet",
  },
  {
    id: "vessel-harbor",
    label: "Vessel · Harbor & Co",
    product: "vessel",
    detail: "Client review by Aisha Patel · Africa/Johannesburg",
  },
  {
    id: "vessel-atelier",
    label: "Vessel · Harbor Atelier",
    product: "vessel",
    detail: "Client review by Naledi Mokoena · Europe/London",
  },
];

export function fixtureMeta(id: PrototypeFixtureId) {
  return PROTOTYPE_FIXTURES.find((fixture) => fixture.id === id)!;
}

export function roleToActor(role: PrototypeRole, policy: "internal" | "client") {
  if (role === "owner") return "owner" as const;
  if (role === "editor") return "editor" as const;
  return policy === "client" ? ("client" as const) : ("reviewer" as const);
}

export function canEditRole(role: PrototypeRole) {
  return role === "owner" || role === "editor";
}

export function canReviewRole(state: PrototypeState) {
  const policy = state.prototype.workspace.policy;
  if (policy === "client") return state.prototype.role === "client";
  return state.prototype.role === "owner" || state.prototype.role === "client";
}

export function accountFor(state: PrototypeState, accountId: string) {
  return state.prototype.accounts.find((account) => account.id === accountId);
}

export function accountLabel(account?: PrototypeAccount, fallback?: string) {
  if (account) return account.providerLabel + " · " + account.handle;
  return fallback ?? "Unavailable account";
}

export function accountIdentityChanged(target: CreativeTarget, account?: PrototypeAccount) {
  if (!account) return false;
  return account.externalId !== target.boundExternalId || account.handle !== target.boundHandle;
}

export function syncPrototypeDestinations(state: PrototypeState, item: Item) {
  const targets = item.editorial?.targets ?? [];
  item.destinations = targets.map((target) => {
    const account = accountFor(state, target.accountId);
    const changed = accountIdentityChanged(target, account);
    const health =
      !account || account.status === "disconnected"
        ? "disconnected"
        : account.status === "expired" || changed
          ? "attention"
          : "connected";
    return {
      id: targetDestinationId(target.accountId),
      provider: target.provider,
      label: account?.providerLabel ?? target.provider,
      account: account?.handle ?? target.boundHandle,
      accountId: target.accountId,
      health,
    };
  });
  const labels = [
    ...new Set(
      targets.map((target) => {
        const account = accountFor(state, target.accountId);
        return account?.providerLabel ?? target.provider;
      }),
    ),
  ];
  item.channelLabel = labels.length ? labels.join(" · ") : "No accounts selected";
}

export function targetBlockers(
  resolved: Pick<
    ResolvedTarget,
    "format" | "crop" | "caption" | "mediaIds" | "link" | "time" | "target"
  >,
  thumbnail?: string,
) {
  const list: string[] = [];
  const { target } = resolved;
  if (!resolved.caption.trim()) list.push("Add a caption.");
  if (resolved.time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(resolved.time))
    list.push("Choose a valid time.");
  if (resolved.link && !/^https?:\/\/[^\s/]+/i.test(resolved.link))
    list.push("Use an http or https link.");
  const mediaCount = resolved.mediaIds.length || (thumbnail ? 1 : 0);
  if (target.provider === "instagram") {
    if (!["Feed", "Carousel", "Story", "Reel"].includes(resolved.format))
      list.push("Choose a supported Instagram format.");
    if (!mediaCount) list.push("Attach media for Instagram.");
    if (resolved.format === "Carousel" && mediaCount < 2)
      list.push("Add at least two carousel images.");
    if (mediaCount > 1 && resolved.format !== "Carousel")
      list.push("Select Carousel or keep one attachment.");
    if ((resolved.format === "Story" || resolved.format === "Reel") && resolved.crop !== "9:16")
      list.push("Story and Reel require a 9:16 crop.");
    if (
      (resolved.format === "Feed" || resolved.format === "Carousel") &&
      !["4:5", "1:1"].includes(resolved.crop)
    )
      list.push("Choose a 4:5 or 1:1 crop for Instagram feed.");
  } else if (target.provider === "facebook") {
    if (!["Page post", "Link card"].includes(resolved.format))
      list.push("Choose a supported Facebook format.");
    if (resolved.format === "Link card") {
      if (!resolved.link) list.push("Add a link for the Facebook link card.");
      if (resolved.crop !== "1.91:1") list.push("Use a 1.91:1 crop for a Facebook link card.");
      if (mediaCount > 1) list.push("Use one image for a Facebook link card.");
    } else {
      if (!mediaCount) list.push("Attach media for Facebook.");
      if (mediaCount > 1) list.push("Use one image for a Facebook Page post.");
      if (!["4:5", "1:1", "1.91:1"].includes(resolved.crop))
        list.push("Choose a supported Facebook crop.");
    }
  }
  return list;
}

export function resolvePrototypeTarget(
  state: PrototypeState,
  item: Item,
  target: CreativeTarget,
): ResolvedTarget {
  const account = accountFor(state, target.accountId);
  const resolved = resolveTarget(target, item);
  const changed = accountIdentityChanged(target, account);
  const blockers = targetBlockers({ ...resolved, target }, item.thumbnail);
  if (!account) blockers.unshift("Account unavailable");
  else if (changed)
    blockers.unshift(
      `Account identity changed · confirm ${account.providerLabel} ${account.handle}`,
    );
  else if (account.status === "expired")
    blockers.unshift(account.statusReason ?? "Access expired · reconnect to publish");
  else if (account.status === "disconnected") blockers.unshift("Account disconnected");
  return {
    target,
    account,
    ...resolved,
    overrides: targetOverrides(target),
    identityChanged: changed,
    identityChangedLabel: changed
      ? `${target.boundHandle} → ${account?.handle ?? "unavailable"}`
      : undefined,
    blockers,
    approximation:
      target.provider === "instagram"
        ? "Approximation · Instagram layout and crop vary by device"
        : "Approximation · Facebook card layout varies by device",
  };
}

export function resolvedTargets(state: PrototypeState, item: Item) {
  return (item.editorial?.targets ?? []).map((target) =>
    resolvePrototypeTarget(state, item, target),
  );
}

export function reviewStateLabel(state: PrototypeState, item: Item) {
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  const stale =
    !!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign);
  if (stale && ["approved", "scheduled", "preloaded"].includes(item.status))
    return "Approval expired · resubmit";
  if (item.status === "needs_review") return "Awaiting review";
  if (item.status === "changes_requested") return "Changes requested";
  if (item.status === "approved") return "Approved";
  if (item.status === "scheduled") return "Scheduled";
  if (item.status === "published" || item.status === "live") return "Published";
  return "Draft";
}

export function reviewNeedsRefresh(state: PrototypeState, item: Item) {
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  return !!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign);
}

export function prototypeIssues(state: PrototypeState, item: Item) {
  const base = submissionError(item, state.templates);
  if (base) return [base];
  const targets = item.editorial?.targets ?? [];
  if (!targets.length) return ["Select at least one account."];
  const issues: string[] = [];
  for (const resolved of resolvedTargets(state, item)) {
    const label = accountLabel(resolved.account, resolved.target.boundHandle);
    for (const blocker of resolved.blockers) issues.push(`${label}: ${blocker}`);
  }
  if (reviewNeedsRefresh(state, item)) issues.push("Approval expired · resubmit for review.");
  return issues;
}

export function scheduleBlockers(state: PrototypeState, item: Item) {
  const issues = prototypeIssues(state, item);
  if (!item.scheduledDate) issues.push("Choose a target date.");
  if (!item.scheduledTime) issues.push("Choose a time.");
  if (item.scheduledDate && item.scheduledTime) {
    const due = scheduleInstant(state, item);
    if (!Number.isFinite(due)) issues.push("Choose a valid date and time.");
    else if (due <= state.now) issues.push("Choose a future date and time.");
  }
  if (item.status === "scheduled") issues.push("Already scheduled.");
  else if (item.status === "published" || item.status === "live")
    issues.push("Already published.");
  else if (item.status === "needs_review") issues.push("Awaiting review.");
  else if (item.status === "changes_requested") issues.push("Changes were requested.");
  else if (item.status !== "approved") issues.push("Request review and approval before scheduling.");
  return [...new Set(issues)];
}

export function scheduleInstant(state: PrototypeState, item: Item, target?: CreativeTarget) {
  if (!item.scheduledDate) return NaN;
  const time = target
    ? (target.overrides.time ?? item.scheduledTime)
    : item.scheduledTime;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  return localInstantInZone(
    item.scheduledDate + "T" + time,
    resolveTimeZone(state.prototype.workspace.timezone),
  );
}

export function formatSchedule(state: PrototypeState, item: Item, target?: CreativeTarget) {
  const instant = scheduleInstant(state, item, target);
  const zone = resolveTimeZone(state.prototype.workspace.timezone);
  if (!Number.isFinite(instant))
    return { label: "Not scheduled", timezone: zone, time: target?.overrides.time ?? item.scheduledTime };
  const label = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  }).format(instant);
  return { label, timezone: zone, time: target?.overrides.time ?? item.scheduledTime };
}

export function prototypeMediaUrl(state: PrototypeState, mediaId: string) {
  const meta = state.prototype.mediaMeta[mediaId];
  if (state.library.files[mediaId]) return state.library.files[mediaId];
  if (meta?.url) return meta.url;
  const asset = state.media.find((entry) => entry.id === mediaId);
  return asset ? assetUrl(asset, state.library) : undefined;
}

export function prototypeMediaPoster(state: PrototypeState, mediaId: string) {
  const meta = state.prototype.mediaMeta[mediaId];
  return meta?.poster ?? prototypeMediaUrl(state, mediaId);
}

export function mediaUsage(state: PrototypeState, mediaId: string) {
  const items = state.deliverables.filter((item) => {
    if (item.editorial?.mediaIds?.includes(mediaId)) return true;
    return item.editorial?.targets?.some((target) =>
      target.overrides.mediaIds?.includes(mediaId),
    );
  });
  return {
    total: items.length,
    drafts: items.filter((item) =>
      ["draft", "needs_review", "changes_requested"].includes(item.status),
    ).length,
    scheduled: items.filter((item) => ["approved", "scheduled", "preloaded"].includes(item.status))
      .length,
    published: items.filter((item) => ["published", "live"].includes(item.status)).length,
    items,
  };
}

export function defaultCropFor(provider: CreativeTarget["provider"], format: string) {
  return defaultTargetCrop(provider, format);
}

export function defaultFormatFor(provider: CreativeTarget["provider"], placement?: string) {
  return defaultTargetFormat(provider, placement);
}

export function makeTarget(account: PrototypeAccount): CreativeTarget {
  return {
    accountId: account.id,
    connectionId: account.connectionId,
    provider: account.provider,
    boundExternalId: account.externalId,
    boundHandle: account.handle,
    overrides: {},
  };
}

export function newCreative(state: PrototypeState, context?: { date?: string; seriesId?: string; campaignId?: string }): Item {
  const id = crypto.randomUUID();
  const series = state.series.find((entry) => entry.id === context?.seriesId);
  const campaign = state.campaigns.find((entry) => entry.id === context?.campaignId);
  return {
    id,
    campaignId: campaign?.id ?? series?.campaignId ?? null,
    seriesId: series?.id ?? context?.seriesId,
    phaseKey: campaign?.phases[0]?.key,
    format: "social",
    channelLabel: "No accounts selected",
    title: "",
    body: "",
    status: "draft",
    scheduledDate: context?.date ?? series?.nextDate ?? "",
    scheduledDayLabel: "Unscheduled",
    scheduledTime: series?.scheduledTime ?? "09:00",
    owner: state.prototype.role === "owner" ? "Owner" : state.prototype.role === "editor" ? "Editor" : state.prototype.workspace.reviewerName,
    version: 1,
    comments: [],
    destinations: [],
    editorial: {
      mediaIds: [],
      placement: "Feed",
      targets: [],
      reviewer: state.prototype.workspace.reviewerName,
      due: "",
      ideaId: id,
    },
  };
}

export function describeRole(state: PrototypeState) {
  if (state.prototype.role === "owner") return "Owner";
  if (state.prototype.role === "editor") return "Editor";
  return "Client reviewer · " + state.prototype.workspace.reviewerName;
}

export function fixtureTimeLabel(state: PrototypeState) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: resolveTimeZone(state.prototype.workspace.timezone),
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(state.now);
}

export function fixtureDay(state: PrototypeState) {
  return dayAt(state.now, state.prototype.workspace.timezone);
}

export function overrideLabel(key: TargetOverrideKey) {
  return (
    {
      caption: "Custom caption",
      mediaIds: "Custom media",
      crop: "Custom crop",
      link: "Custom link",
      format: "Custom format",
      time: "Custom time",
    } as const
  )[key];
}
