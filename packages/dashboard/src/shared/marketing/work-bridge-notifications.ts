import type { WorkNotification } from "../data/work";
import { resolveTimeZone } from "../lib/timezone";
import { currentReviewStage } from "./editorial";
import { dayAt, type LabState } from "./lab-state";
import {
  filterAccessibleItems,
  marketingCan,
  type MarketingPermissionScope,
} from "./marketing-permissions";
import { campaignHref, type WorkRouteContext } from "./work-bridge-route";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function relativeTime(at: number, now: number) {
  const diff = now - at;
  if (!Number.isFinite(diff) || diff < MINUTE) return "just now";
  if (diff < HOUR) return `${Math.floor(diff / MINUTE)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / HOUR)}h ago`;
  if (diff < 7 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  try {
    return new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(at);
  } catch {
    return "Earlier";
  }
}

function parseMoney(value: unknown): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const cleaned = value.replace(/[^0-9.,]/g, "").replace(/,/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function budgetPercent(liveStats: NonNullable<LabState["campaigns"][number]["liveStats"]>) {
  const spend = parseMoney(liveStats.monthlySpendToDate);
  const cap = parseMoney(liveStats.monthlyBudgetCap);
  const fromAmounts = spend !== null && cap !== null && cap > 0 ? (spend / cap) * 100 : null;
  const pacing =
    typeof liveStats.pacingPercent === "number" && Number.isFinite(liveStats.pacingPercent)
      ? liveStats.pacingPercent
      : null;
  if (fromAmounts === null) return pacing;
  if (pacing === null) return fromAmounts;
  return Math.max(fromAmounts, pacing);
}

function conversationHref(route: WorkRouteContext, outcomeId: string) {
  if (route.product === "growth") {
    return `/growth/inbox?conversation=reply_${outcomeId}`;
  }
  return route.clientId ? `${route.basePath}/overview` : route.overviewHref;
}

function reviewsHref(route: WorkRouteContext) {
  if (route.product === "growth") return "/growth/content?view=reviews";
  return route.clientId ? `${route.basePath}/content?view=reviews` : route.overviewHref;
}

function publishHref(route: WorkRouteContext) {
  if (route.product === "growth") return "/growth/content?view=publish";
  return route.clientId ? `${route.basePath}/content?view=publish` : route.overviewHref;
}

function followUpHref(route: WorkRouteContext) {
  if (route.product === "growth") return "/growth/work";
  return route.clientId ? `${route.basePath}/work` : route.overviewHref;
}

function campaignsOverviewHref(route: WorkRouteContext) {
  if (route.product === "growth") return "/growth/campaigns";
  return route.clientId ? `${route.basePath}/campaigns` : route.overviewHref;
}

function campaignOverviewHref(route: WorkRouteContext, campaignId: string) {
  return campaignHref(route, campaignId);
}

function campaignResultsHref(route: WorkRouteContext, campaignId: string) {
  return campaignHref(route, campaignId, "Results");
}

function defaultNotificationScope(
  state: LabState,
  route: WorkRouteContext,
): MarketingPermissionScope {
  if (state?.actor === "client") {
    const clientId = route.clientId ?? "client";
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "reviewer",
      assignedClientId: clientId,
      clientId,
      policy: state?.library?.policy,
    };
  }
  if (state?.actor === "editor" || state?.actor === "reviewer") {
    return {
      signedIn: true,
      workspaceKind: "organization",
      role: "member",
      clientId: route.clientId ?? undefined,
    };
  }
  return {
    signedIn: true,
    workspaceKind: route.product === "agency" ? "organization" : "personal",
    role: "owner",
    clientId: route.clientId ?? undefined,
  };
}

export function deriveMarketingNotifications({
  state,
  route,
  workspaceTimeZone,
  permissionScope,
}: {
  state: LabState;
  route: WorkRouteContext;
  workspaceTimeZone?: string;
  permissionScope?: MarketingPermissionScope;
}): WorkNotification[] {
  const scope: MarketingPermissionScope = permissionScope
    ? { ...permissionScope, clientId: permissionScope.clientId ?? route.clientId ?? undefined }
    : defaultNotificationScope(state, route);
  if (!marketingCan(scope, "view")) return [];

  const zone = resolveTimeZone(workspaceTimeZone, "Africa/Johannesburg");
  const now = Number.isFinite(state?.now) ? state.now : Date.now();
  const today = dayAt(now, zone);
  const contacts = new Map(
    (Array.isArray(state?.delivery?.contacts) ? state.delivery.contacts : []).map((contact) => [
      contact.id,
      contact,
    ]),
  );
  const rawDeliverables = Array.isArray(state?.deliverables) ? state.deliverables : [];
  const deliverables = filterAccessibleItems(
    scope,
    rawDeliverables as Array<(typeof rawDeliverables)[number] & { clientId?: string }>,
  );
  const deliverableById = new Map(deliverables.map((item) => [item.id, item]));
  const items: Array<WorkNotification & { at: number }> = [];

  const clientView = state?.actor === "client" || scope.role === "reviewer";

  for (const outcome of clientView ? [] : Array.isArray(state?.outcomes) ? state.outcomes : []) {
    if (outcome.kind !== "reply") continue;
    const contact = contacts.get(outcome.contactId);
    const item = deliverableById.get(outcome.deliverableId);
    items.push({
      id: `market:reply:${outcome.id}`,
      title: `New reply from ${contact?.name ?? "a contact"}`,
      description: [item?.title ?? "Campaign reply", outcome.note?.trim() ?? ""]
        .filter(Boolean)
        .join(" · "),
      time: relativeTime(outcome.at, now),
      href: conversationHref(route, outcome.id),
      tone: "info",
      group: "Conversations",
      read: false,
      source: "marketing",
      at: outcome.at,
    });
  }

  for (const item of deliverables) {
    if (item.status !== "needs_review") continue;
    if (clientView && currentReviewStage(state.library.policy, item) !== "client") continue;
    const due = item.editorial?.due ?? "";
    const isoDue = /^\d{4}-\d{2}-\d{2}$/.test(due);
    const overdue = Boolean(isoDue && due < today);
    const dueAt = isoDue ? Date.parse(`${due}T12:00:00Z`) : now;
    items.push({
      id: `market:review:${item.id}:v${item.version}`,
      title: `${overdue ? "Review overdue" : "Approval needed"} · ${item.title}`,
      description: overdue
        ? `Overdue since ${due} · v${item.version}`
        : `Waiting on review${due ? ` · due ${due}` : ""} · v${item.version}`,
      time: overdue ? "Overdue" : due ? `Due ${due}` : "Awaiting review",
      href: reviewsHref(route),
      tone: overdue ? "danger" : "warning",
      group: "Campaigns",
      read: false,
      source: "marketing",
      at: Number.isFinite(dueAt) ? dueAt : now,
    });
  }

  for (const attempt of !clientView && Array.isArray(state?.delivery?.attempts)
    ? state.delivery.attempts
    : []) {
    if (!["failed", "unknown", "held"].includes(attempt.status)) continue;
    const item = deliverableById.get(attempt.deliverableId);
    const lastHistory = attempt.history?.at(-1);
    const reason = lastHistory?.reason ? ` · ${lastHistory.reason}` : "";
    const at = lastHistory?.at ?? attempt.at ?? attempt.due ?? now;
    items.push({
      id: `market:publish:${attempt.id}:${attempt.status}`,
      title: `Publication ${attempt.status} · ${item?.title ?? "Content"}`,
      description: `${attempt.destination}${reason}`,
      time: relativeTime(at, now),
      href: publishHref(route),
      tone: attempt.status === "held" ? "warning" : "danger",
      group: "Campaigns",
      read: false,
      source: "marketing",
      at,
    });
  }

  for (const followUp of !clientView && Array.isArray(state?.followUps) ? state.followUps : []) {
    if (followUp.status !== "pending" || followUp.dueAt > now) continue;
    const contact = contacts.get(followUp.contactId);
    items.push({
      id: `market:followup:${followUp.id}`,
      title: `Follow-up due · ${contact?.name ?? "a contact"}`,
      description: `${followUp.channel === "whatsapp" ? "WhatsApp" : "Email"} · ${followUp.message}`,
      time: relativeTime(followUp.dueAt, now),
      href: followUpHref(route),
      tone: "warning",
      group: "Requests",
      read: false,
      source: "marketing",
      at: followUp.dueAt,
    });
  }

  if (!clientView && state?.delivery?.soldOut) {
    items.push({
      id: "market:soldout",
      title: "Sold out",
      description: "Campaign sends are blocked until availability changes.",
      time: "Now",
      href: campaignsOverviewHref(route),
      tone: "warning",
      group: "Campaigns",
      read: false,
      source: "marketing",
      at: now,
    });
  }

  for (const campaign of !clientView && Array.isArray(state?.campaigns) ? state.campaigns : []) {
    if (campaign.cancelled || campaign.status === "completed") continue;
    const paused =
      campaign.status === "paused" || Boolean(campaign.emergencyPaused);
    if (!paused) continue;
    items.push({
      id: `market:campaign-paused:${campaign.id}`,
      title: `Campaign paused · ${campaign.name}`,
      description: campaign.nextActionLabel || "Scheduled work is held.",
      time: "Now",
      href: campaignOverviewHref(route, campaign.id),
      tone: "warning",
      group: "Campaigns",
      read: false,
      source: "marketing",
      at: now,
    });
  }

  for (const campaign of !clientView && Array.isArray(state?.campaigns) ? state.campaigns : []) {
    if (campaign.cancelled || campaign.status === "completed" || !campaign.liveStats) continue;
    const percent = budgetPercent(campaign.liveStats);
    if (percent === null) continue;
    const level = percent >= 100 ? "exceeded" : percent >= 90 ? "warning" : null;
    if (!level) continue;
    const rounded = Math.round(percent);
    items.push({
      id: `market:budget:${campaign.id}:${level}`,
      title:
        level === "exceeded"
          ? `Budget exceeded · ${campaign.name}`
          : `Budget at ${rounded}% · ${campaign.name}`,
      description:
        level === "exceeded"
          ? `${campaign.liveStats.monthlySpendToDate} of ${campaign.liveStats.monthlyBudgetCap} spent.`
          : `Over 90% of ${campaign.liveStats.monthlyBudgetCap} spent (${campaign.liveStats.monthlySpendToDate}).`,
      time: "Now",
      href:
        level === "exceeded"
          ? campaignResultsHref(route, campaign.id)
          : campaignOverviewHref(route, campaign.id),
      tone: level === "exceeded" ? "danger" : "warning",
      group: "Campaigns",
      read: false,
      source: "marketing",
      at: now,
    });
  }

  const unique = new Map<string, WorkNotification & { at: number }>();
  for (const item of items) {
    if (!unique.has(item.id)) unique.set(item.id, item);
  }
  return [...unique.values()]
    .sort((a, b) => b.at - a.at)
    .map(({ at: _at, ...notification }) => notification);
}
