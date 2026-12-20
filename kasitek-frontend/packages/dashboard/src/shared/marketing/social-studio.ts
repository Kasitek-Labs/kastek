import {
  assetUrl,
  canReviewItem,
  currentReviewStage,
  dayLabel,
  defaultTargetCrop,
  defaultTargetFormat,
  resolveTarget,
  linkedInIssue,
  reviewKey,
  submissionError,
  targetDestinationId,
  targetOverrides,
  targetReviewKey,
  type CreativeTarget,
  type TargetApprovalRecord,
  type TargetOverrideKey,
} from "./editorial";
export { reconcileTargetApprovals } from "./review-engine";
import { localInstantInZone, resolveTimeZone } from "../lib/timezone";
import type {
  ContentMediaMeta,
  MarketingDeliverable as Item,
  ResolvedTarget,
  SharedMediaAsset,
  SocialAccount,
} from "./marketing-types";
import type { Actor, LabState } from "./lab-state";

export const DEFAULT_WORKSPACE_TIMEZONE = "Africa/Johannesburg";

export function socialAccountFor(state: Pick<LabState, "socialAccounts">, accountId: string) {
  return state.socialAccounts.find((account) => account.id === accountId);
}

export function socialAccountLabel(account?: SocialAccount, fallback?: string) {
  if (account) return account.providerLabel + " · " + account.handle;
  return fallback ?? "Unavailable account";
}

export function socialAccountIdentityChanged(
  target: CreativeTarget,
  account?: SocialAccount,
) {
  if (!account) return false;
  return account.externalId !== target.boundExternalId || account.handle !== target.boundHandle;
}

export function makeSocialTarget(account: SocialAccount): CreativeTarget {
  return {
    accountId: account.id,
    connectionId: account.connectionId,
    provider: account.provider,
    boundExternalId: account.externalId,
    boundHandle: account.handle,
    overrides: {},
  };
}

/**
 * Derive destinations and the channel label from the explicit target list in one
 * operation. A missing target list is treated as ambiguous legacy data and left
 * untouched; an explicitly empty target list clears the destinations.
 */
export function syncSocialDestinations(state: Pick<LabState, "socialAccounts">, item: Item) {
  if (item.format !== "social") return;
  if (!Array.isArray(item.editorial?.targets)) return;
  const targets = item.editorial!.targets!;
  const channelName = (provider: CreativeTarget["provider"]) =>
    provider === "linkedin" ? "LinkedIn" : provider === "facebook" ? "Facebook" : "Instagram";
  item.destinations = targets.map((target) => {
    const account = socialAccountFor(state, target.accountId);
    const changed = socialAccountIdentityChanged(target, account);
    const health =
      !account || account.status === "disconnected"
        ? "disconnected"
        : account.status === "expired" || changed
          ? "attention"
          : "connected";
    return {
      id: targetDestinationId(target.accountId),
      provider: target.provider,
      label: channelName(target.provider),
      account: account?.handle ?? target.boundHandle,
      accountId: target.accountId,
      health,
    };
  });
  const labels = [...new Set(targets.map((target) => channelName(target.provider)))];
  item.channelLabel = labels.length ? labels.join(" · ") : "No accounts selected";
}

export function syncAllSocialDestinations(state: LabState) {
  for (const item of state.deliverables) syncSocialDestinations(state, item);
}

export function socialTargetBlockers(
  resolved: Pick<
    ResolvedTarget,
    "format" | "crop" | "caption" | "mediaIds" | "link" | "time" | "target"
  >,
  thumbnail?: string,
  state?: Pick<LabState, "media" | "mediaMeta">,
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
    if (state && ["Story", "Reel"].includes(resolved.format)) {
      const id = resolved.mediaIds[0];
      const asset = state.media.find((media) => media.id === id);
      if (resolved.format === "Reel" && asset?.kind !== "Video") list.push("Choose a video for the Reel.");
      if (asset?.kind === "Video") {
        const duration = state.mediaMeta[id]?.duration ?? "";
        if (!/^\d+:[0-5]\d$/.test(duration) || !/[1-9]/.test(duration))
          list.push("Choose a video with a valid duration.");
      }
    }
  } else if (target.provider === "linkedin") {
    const issue = linkedInIssue(resolved);
    if (issue) list.push(issue);
    if (state && resolved.format === "Document" && resolved.mediaIds.some(id =>
      state.media.find(asset => asset.id === id)?.kind !== "Image"))
      list.push("LinkedIn document pages must be images.");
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

export function resolveSocialTarget(
  state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts">,
  item: Item,
  target: CreativeTarget,
): ResolvedTarget {
  const account = socialAccountFor(state, target.accountId);
  const resolved = resolveTarget(target, item);
  const changed = socialAccountIdentityChanged(target, account);
  const blockers = socialTargetBlockers({ ...resolved, target }, item.thumbnail, state);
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
        : target.provider === "linkedin"
          ? "Approximation · LinkedIn layout and page breaks may vary"
          : "Approximation · Facebook card layout varies by device",
  };
}

export function resolvedSocialTargets(state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts">, item: Item) {
  return (item.editorial?.targets ?? []).map((target) =>
    resolveSocialTarget(state, item, target),
  );
}

export function staleTargetApprovals(
  state: Pick<LabState, "campaigns">,
  item: Item,
): Array<{ target: CreativeTarget; record: TargetApprovalRecord; staleReason: string }> {
  const approvals = item.editorial?.targetApprovals;
  const targets = item.editorial?.targets ?? [];
  if (!approvals || !targets.length) return [];
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  const stale: Array<{ target: CreativeTarget; record: TargetApprovalRecord; staleReason: string }> = [];
  for (const target of targets) {
    const record = approvals[target.accountId];
    if (!record) continue;
    if (record.status === "reopened") {
      stale.push({
        target,
        record,
        staleReason: record.reason || "Approval reopened",
      });
    } else if (record.key !== targetReviewKey(item, target, campaign)) {
      stale.push({
        target,
        record,
        staleReason: "Target content changed",
      });
    }
  }
  return stale;
}

export function socialReviewStateLabel(
  state: Pick<LabState, "campaigns">,
  item: Item,
) {
  const stale = socialReviewNeedsRefresh(state, item);
  if (stale && ["approved", "scheduled", "preloaded"].includes(item.status))
    return "Approval expired · resubmit";
  if (item.status === "needs_review") return "Awaiting review";
  if (item.status === "changes_requested") return "Changes requested";
  if (item.status === "approved") return "Approved";
  if (item.status === "scheduled") return "Scheduled";
  if (item.status === "published" || item.status === "live") return "Published";
  return "Draft";
}

export function socialReviewNeedsRefresh(
  state: Pick<LabState, "campaigns">,
  item: Item,
) {
  const campaign = state.campaigns.find((entry) => entry.id === item.campaignId);
  if (!!item.editorial?.reviewKey && item.editorial.reviewKey !== reviewKey(item, campaign)) {
    return true;
  }
  return staleTargetApprovals(state, item).length > 0;
}

export function socialIssues(
  state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts" | "campaigns" | "templates">,
  item: Item,
) {
  const base = submissionError(item, state.templates);
  if (base) return [base];
  const targets = item.editorial?.targets ?? [];
  if (!targets.length) return ["Select at least one account."];
  const issues: string[] = [];
  for (const resolved of resolvedSocialTargets(state, item)) {
    const label = socialAccountLabel(resolved.account, resolved.target.boundHandle);
    for (const blocker of resolved.blockers) issues.push(`${label}: ${blocker}`);
  }
  for (const entry of staleTargetApprovals(state, item)) {
    const account = socialAccountFor(state, entry.target.accountId);
    const label = socialAccountLabel(account, entry.target.boundHandle);
    issues.push(`${label}: ${entry.staleReason} · resubmit for review.`);
  }
  if (
    item.editorial?.reviewKey &&
    item.editorial.reviewKey !==
      reviewKey(
        item,
        state.campaigns.find((entry) => entry.id === item.campaignId),
      )
  ) {
    issues.push("Approval expired · resubmit for review.");
  }
  return issues;
}

export function socialContentBlockers(
  state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts">,
  item: Item,
) {
  const list: string[] = [];
  if (!item.title.trim()) list.push("Add an internal title.");
  if (!item.body.trim()) list.push("Add a caption.");
  const targets = item.editorial?.targets ?? [];
  if (!targets.length) list.push("Select at least one account.");
  for (const target of targets) {
    const resolved = resolveSocialTarget(state, item, target);
    const label = socialAccountLabel(resolved.account, target.boundHandle);
    for (const blocker of socialTargetBlockers(resolved, item.thumbnail, state))
      list.push(`${label}: ${blocker}`);
  }
  return [...new Set(list)];
}

export function socialAccountBlockers(
  state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts">,
  item: Item,
) {
  const list: string[] = [];
  for (const target of item.editorial?.targets ?? []) {
    const resolved = resolveSocialTarget(state, item, target);
    const label = socialAccountLabel(resolved.account, target.boundHandle);
    for (const blocker of resolved.blockers) {
      if (!socialTargetBlockers(resolved, item.thumbnail, state).includes(blocker))
        list.push(`${label}: ${blocker}`);
    }
  }
  return [...new Set(list)];
}

export function socialScheduleInstant(
  state: Pick<LabState, "workspaceMeta">,
  item: Item,
  target?: CreativeTarget,
  fallbackZone = DEFAULT_WORKSPACE_TIMEZONE,
) {
  if (!item.scheduledDate) return NaN;
  const time = target ? (target.overrides.time ?? item.scheduledTime) : item.scheduledTime;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
  const zone = state.workspaceMeta?.timezone ?? fallbackZone;
  return localInstantInZone(
    item.scheduledDate + "T" + time,
    resolveTimeZone(zone, DEFAULT_WORKSPACE_TIMEZONE),
  );
}

export function formatSocialSchedule(
  state: Pick<LabState, "workspaceMeta">,
  item: Item,
  target?: CreativeTarget,
  fallbackZone = DEFAULT_WORKSPACE_TIMEZONE,
) {
  const instant = socialScheduleInstant(state, item, target, fallbackZone);
  const zone = state.workspaceMeta?.timezone ?? fallbackZone;
  if (!Number.isFinite(instant))
    return { label: "Not scheduled", timezone: zone, time: target?.overrides.time ?? item.scheduledTime };
  const label = new Intl.DateTimeFormat("en-GB", {
    timeZone: resolveTimeZone(zone, DEFAULT_WORKSPACE_TIMEZONE),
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

export function socialScheduleBlockers(
  state: Pick<LabState, "media" | "mediaMeta" | "socialAccounts" | "campaigns" | "templates" | "workspaceMeta" | "now">,
  item: Item,
  fallbackZone = DEFAULT_WORKSPACE_TIMEZONE,
) {
  const issues = socialIssues(state, item);
  if (!item.scheduledDate) issues.push("Choose a target date.");
  if (!item.scheduledTime) issues.push("Choose a time.");
  if (item.scheduledDate && item.scheduledTime) {
    const due = socialScheduleInstant(state, item, undefined, fallbackZone);
    if (!Number.isFinite(due)) issues.push("Choose a valid date and time.");
    else if (due <= state.now) issues.push("Choose a future date and time.");
  }
  if (item.status === "scheduled") issues.push("Already scheduled.");
  else if (item.status === "published" || item.status === "live") issues.push("Already published.");
  else if (item.status === "needs_review") issues.push("Awaiting review.");
  else if (item.status === "changes_requested") issues.push("Changes were requested.");
  else if (item.status !== "approved") issues.push("Request review and approval before scheduling.");
  return [...new Set(issues)];
}

export function socialMediaUrl(state: Pick<LabState, "mediaMeta" | "library" | "media">, mediaId: string) {
  const meta = state.mediaMeta[mediaId];
  if (state.library.files[mediaId]) return state.library.files[mediaId];
  if (meta?.url) return meta.url;
  const asset = state.media.find((entry) => entry.id === mediaId);
  return asset ? assetUrl(asset, state.library) : undefined;
}

export function socialMediaPoster(
  state: Pick<LabState, "mediaMeta" | "library" | "media">,
  mediaId: string,
) {
  const meta = state.mediaMeta[mediaId];
  return meta?.poster ?? socialMediaUrl(state, mediaId);
}

export function socialMediaUsage(state: Pick<LabState, "deliverables">, mediaId: string) {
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

export function newSocialCreative(
  state: Pick<LabState, "series" | "campaigns" | "workspaceMeta">,
  actor: Actor,
  context?: { date?: string; seriesId?: string; campaignId?: string },
): Item {
  const id = crypto.randomUUID();
  const series = state.series.find((entry) => entry.id === context?.seriesId);
  const campaign = state.campaigns.find((entry) => entry.id === context?.campaignId);
  const owner =
    actor === "owner"
      ? "Owner"
      : actor === "editor"
        ? "Editor"
        : (state.workspaceMeta?.reviewerName ?? "Reviewer");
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
    scheduledDayLabel: dayLabel(context?.date ?? series?.nextDate ?? ""),
    scheduledTime: series?.scheduledTime ?? "09:00",
    owner,
    version: 1,
    comments: [],
    destinations: [],
    editorial: {
      mediaIds: [],
      placement: "Feed",
      targets: [],
      reviewer: state.workspaceMeta?.reviewerName ?? "",
      due: "",
      ideaId: id,
    },
  };
}

export function socialOverrideLabel(key: TargetOverrideKey) {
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

export function socialRoleLabel(state: Pick<LabState, "workspaceMeta">, actor: Actor) {
  if (actor === "owner") return "Owner";
  if (actor === "editor") return "Editor";
  return "Client reviewer · " + (state.workspaceMeta?.reviewerName ?? "Reviewer");
}

export function socialActorLabel(state: Pick<LabState, "workspaceMeta">, actor: Actor) {
  if (actor === "owner") return "Owner";
  if (actor === "editor") return "Editor";
  return state.workspaceMeta?.reviewerName ?? "Reviewer";
}

export function socialCanReview(
  state: Pick<LabState, "library" | "actor">,
  item?: Item,
) {
  const policy = state.library.policy;
  if (item) return canReviewItem(policy, state.actor, item);
  if (policy === "solo") return state.actor === "owner";
  if (policy === "client") return state.actor === "client";
  if (policy === "internal_client")
    return state.actor === "owner" || state.actor === "reviewer" || state.actor === "client";
  return state.actor === "owner" || state.actor === "reviewer";
}

export function socialCanEdit(actor: Actor) {
  return actor === "owner" || actor === "editor";
}

export function fixtureTimeLabel(
  state: Pick<LabState, "now" | "workspaceMeta">,
  fallbackZone = DEFAULT_WORKSPACE_TIMEZONE,
) {
  const zone = state.workspaceMeta?.timezone ?? fallbackZone;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: resolveTimeZone(zone, DEFAULT_WORKSPACE_TIMEZONE),
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(state.now);
}

export function socialRelativeTime(now: number, at: number) {
  const diff = Math.max(0, now - at);
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.round(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.round(diff / 3_600_000)}h ago`;
  return `${Math.round(diff / 86_400_000)}d ago`;
}

export function mediaMetaForAsset(asset: SharedMediaAsset, state: Pick<LabState, "library">): ContentMediaMeta {
  const url = assetUrl(asset, state.library);
  return {
    url,
    alt: asset.name,
    tag: asset.kind === "Video" ? "video" : "photo",
    duration: asset.kind === "Video" ? "0:15" : undefined,
  };
}

export function defaultCropFor(provider: CreativeTarget["provider"], format: string) {
  return defaultTargetCrop(provider, format);
}

export function defaultFormatFor(provider: CreativeTarget["provider"], placement?: string) {
  return defaultTargetFormat(provider, placement);
}
