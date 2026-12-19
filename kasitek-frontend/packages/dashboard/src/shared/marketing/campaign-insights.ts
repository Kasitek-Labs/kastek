import type { LabState } from "./lab-state";
import { dayAt } from "./lab-state";
import type {
  CampaignReviewCadence,
  MarketingCampaign,
  MarketingDeliverable,
  MarketingWorkspaceContext,
} from "./marketing-types";
import {
  assessAudience,
  isDirect,
  recipientKey,
  rulesFor,
  type DirectChannel,
} from "./delivery-audience";
import {
  batchPreview,
  completed,
  defaultConfig,
  variables,
  mapping,
  wallTime,
  zoneFor,
  type Attempt,
} from "./delivery-engine";
import {
  money,
  monthResetLabel,
  reviewCadenceFor,
  reviewCadenceLabel,
} from "./campaign-planning";
import { buildMarketingSummary, type MarketingSummary } from "./metrics";
import { lowStockProducts, promoCodeByValue } from "./commerce";
import { localInstantInZone, resolveTimeZone } from "../lib/timezone";

const DAY = 86_400_000;

export type AttentionItem = {
  id: string;
  kind:
    | "delivery"
    | "personalisation"
    | "connection"
    | "gate"
    | "review"
    | "inventory"
    | "capacity"
    | "budget"
    | "offer";
  tone: "danger" | "warning" | "info";
  title: string;
  detail: string;
  href: string;
  actionLabel: string;
};

export function marketingBaseHref(context: MarketingWorkspaceContext) {
  return context.campaignsHref.replace(/\/campaigns\/?$/, "");
}

export function campaignHref(
  context: MarketingWorkspaceContext,
  campaignId: string,
  stage: string,
  extra: Record<string, string | undefined> = {},
  returnParams?: URLSearchParams,
) {
  const query = new URLSearchParams(returnParams?.toString() ?? "");
  for (const [key, value] of Object.entries(extra)) {
    if (value) query.set(key, value);
    else query.delete(key);
  }
  query.set("stage", stage);
  return `${context.campaignsHref}/${campaignId}?${query.toString()}`;
}

export function campaignSpend(state: LabState, campaign: MarketingCampaign, zone: string) {
  const attempts = state.delivery.attempts.filter((attempt) => attempt.campaignId === campaign.id);
  const open =
    (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
  const month = wallTime(state.now, zone).slice(0, 7);
  const monthSpendMinor = attempts
    .filter((attempt) => wallTime(attempt.at || attempt.due, zone).slice(0, 7) === month)
    .reduce((sum, attempt) => sum + attempt.costMinor, 0);
  const totalSpendMinor = attempts.reduce((sum, attempt) => sum + attempt.costMinor, 0);
  const spendMinor = open ? monthSpendMinor : totalSpendMinor;
  const capMinor = campaign.plan?.budgetMinor ?? null;
  const percent =
    capMinor && capMinor > 0 ? Math.round((spendMinor / capMinor) * 100) : null;
  const carryOverPolicy = campaign.carryOverPolicy ?? "reset";
  const carryOverMinor =
    carryOverPolicy === "carry_over" && capMinor != null
      ? Math.max(0, capMinor - spendMinor)
      : 0;
  return {
    open,
    spendMinor,
    monthSpendMinor,
    totalSpendMinor,
    capMinor,
    percent,
    resetsOn: open ? monthResetLabel(state.now, zone) : null,
    carryOverPolicy,
    carryOverMinor,
  };
}

export function deriveCampaignAttention({
  state,
  campaign,
  context,
  zone,
  returnParams,
}: {
  state: LabState;
  campaign: MarketingCampaign;
  context: MarketingWorkspaceContext;
  zone: string;
  returnParams?: URLSearchParams;
}): AttentionItem[] {
  const items: AttentionItem[] = [];
  const base = marketingBaseHref(context);
  const deliverables = state.deliverables.filter((item) => item.campaignId === campaign.id);
  const attempts = state.delivery.attempts.filter((attempt) => attempt.campaignId === campaign.id);
  const today = dayAt(state.now, zone);
  const settingsHref =
    context.settingsHref ?? (context.product === "growth" ? `${base}/connections` : `${base}/settings`);
  const paused = campaign.status === "paused" || campaign.emergencyPaused;

  for (const attempt of attempts) {
    const item = deliverables.find((entry) => entry.id === attempt.deliverableId);
    const reason = attempt.history.at(-1)?.reason ?? "";
    if (attempt.status === "failed" || attempt.status === "unknown") {
      items.push({
        id: `attempt:${attempt.id}`,
        kind: "delivery",
        tone: "danger",
        title:
          (attempt.status === "unknown" ? "Receipt unknown · " : "Delivery failed · ") +
          (item?.title ?? "Content"),
        detail: `${attempt.destination} · ${
          attempt.status === "unknown"
            ? "Reconcile the receipt before retrying."
            : reason || "Retry this destination."
        }`,
        href: campaignHref(
          context,
          campaign.id,
          "Launch",
          { item: attempt.deliverableId, attempt: attempt.id },
          returnParams,
        ),
        actionLabel: attempt.status === "unknown" ? "Reconcile receipt" : "Retry destination",
      });
    } else if (attempt.status === "held" && !paused) {
      items.push({
        id: `attempt:${attempt.id}`,
        kind: "delivery",
        tone: "warning",
        title: `Work held · ${item?.title ?? "Content"}`,
        detail: `${attempt.destination} · ${reason || "Waiting for a prerequisite."}`,
        href: campaignHref(
          context,
          campaign.id,
          "Launch",
          { item: attempt.deliverableId, attempt: attempt.id },
          returnParams,
        ),
        actionLabel: "Review held work",
      });
    }
  }

  for (const item of deliverables) {
    if (!isDirect(item.format) || ["published", "live"].includes(item.status)) continue;
    const config = state.delivery.config[item.id] ?? defaultConfig();
    const missing = variables(item).filter((key) => {
      const mapped = mapping(config, key);
      return mapped.field === "literal" && !mapped.fallback.trim();
    });
    const previewIssues = batchPreview(state, item).issues.filter((issue) =>
      issue.startsWith("Missing personalisation"),
    );
    if (missing.length || previewIssues.length) {
      items.push({
        id: `personalisation:${item.id}`,
        kind: "personalisation",
        tone: "warning",
        title: `Missing personalisation · ${item.title}`,
        detail: missing.length
          ? `Map ${missing.join(", ")} or add fallback values in Message setup.`
          : previewIssues[0],
        href: campaignHref(
          context,
          campaign.id,
          "Launch",
          { item: item.id, fix: "personalisation" },
          returnParams,
        ),
        actionLabel: "Fix message",
      });
    }
  }

  const flaggedProviders = new Set<string>();
  for (const item of deliverables) {
    for (const destination of item.destinations ?? []) {
      if (destination.health === "connected") continue;
      flaggedProviders.add(destination.provider);
      items.push({
        id: `destination:${item.id}:${destination.id}`,
        kind: "connection",
        tone: destination.health === "attention" ? "warning" : "danger",
        title: `${destination.health === "attention" ? "Expired access" : "Disconnected account"} · ${destination.label}`,
        detail: `${destination.account} · ${item.title}`,
        href: `${settingsHref}${settingsHref.includes("?") ? "&" : "?"}provider=${encodeURIComponent(destination.provider)}`,
        actionLabel: "Reconnect",
      });
    }
  }
  const flaggedFormats = new Set<string>();
  for (const connection of state.connections) {
    const used =
      campaign.channels.includes(connection.format) ||
      deliverables.some((item) => item.format === connection.format);
    if (!used || flaggedProviders.has(connection.provider)) continue;
    if (connection.status === "connected") continue;
    flaggedFormats.add(connection.format);
    items.push({
      id: `connection:${connection.id}`,
      kind: "connection",
      tone: connection.status === "expired" ? "warning" : "danger",
      title: `${connection.status === "expired" ? "Expired access" : "Disconnected account"} · ${connection.name}`,
      detail: `${connection.selectedAccount} · ${connection.reason ?? "Reconnect to restore delivery."}`,
      href: `${settingsHref}${settingsHref.includes("?") ? "&" : "?"}provider=${encodeURIComponent(connection.provider)}`,
      actionLabel: "Open connections",
    });
  }
  for (const format of state.offline) {
    const used =
      campaign.channels.includes(format) ||
      deliverables.some((item) => item.format === format);
    if (!used || flaggedFormats.has(format) || flaggedProviders.has(format)) continue;
    items.push({
      id: `offline:${format}`,
      kind: "connection",
      tone: "danger",
      title: `Channel unavailable · ${format}`,
      detail: "Restore the connection before launching or retrying work.",
      href: settingsHref,
      actionLabel: "Open connections",
    });
  }

  for (const gate of state.gates) {
    if (gate.campaignId !== campaign.id || gate.done) continue;
    const blockedBy = (gate.dependsOn ?? [])
      .map((id) => state.gates.find((item) => item.id === id))
      .filter((item): item is NonNullable<typeof item> => !!item && !item.done);
    const rollbackActive =
      gate.category === "rollback" &&
      (campaign.status === "completed" ||
        (!!gate.dueLabel && /^\d{4}-\d{2}-\d{2}$/.test(gate.dueLabel) && gate.dueLabel <= today));
    if (!gate.blocking && !blockedBy.length && !rollbackActive) continue;
    const overdue =
      !!gate.dueLabel &&
      /^\d{4}-\d{2}-\d{2}$/.test(gate.dueLabel) &&
      gate.dueLabel < today;
    items.push({
      id: `gate:${gate.id}`,
      kind: "gate",
      tone: overdue ? "danger" : "warning",
      title:
        (blockedBy.length
          ? "Task waiting · "
          : gate.category === "rollback"
            ? "Cleanup task · "
            : "Blocked task · ") + gate.title,
      detail: `${gate.owner} · ${gate.dueLabel ? "Due " + gate.dueLabel : "No deadline"}${
        blockedBy.length
          ? " · Waiting for " + blockedBy.map((item) => item.title).join(", ")
          : ""
      }`,
      href:
        campaignHref(
          context,
          campaign.id,
          "Plan",
          { gate: gate.id },
          returnParams,
        ) + `#gate-${gate.id}`,
      actionLabel: "Open task",
    });
  }

  for (const item of deliverables) {
    if (!["needs_review", "changes_requested"].includes(item.status)) continue;
    const due = item.editorial?.due;
    const overdue = !!due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < today;
    items.push({
      id: `review:${item.id}`,
      kind: "review",
      tone: overdue || item.status === "changes_requested" ? "danger" : "warning",
      title:
        (item.status === "changes_requested"
          ? "Changes requested · "
          : overdue
            ? "Overdue review · "
            : "Review pending · ") + item.title,
      detail: `${item.channelLabel} · ${item.owner}${due ? " · Due " + due : ""}`,
      href: campaignHref(
        context,
        campaign.id,
        "Review",
        { item: item.id },
        returnParams,
      ),
      actionLabel: "Open review",
    });
  }
  if (campaign.nextReviewAt != null && campaign.nextReviewAt <= state.now) {
    items.push({
      id: "review-cadence",
      kind: "review",
      tone: "warning",
      title: `Review overdue · ${campaign.name}`,
      detail: `Scheduled ${dayAt(campaign.nextReviewAt, zone)} · ${reviewCadenceLabel(reviewCadenceFor(campaign))} cadence`,
      href:
        campaignHref(context, campaign.id, "Overview", {}, returnParams) +
        "#campaign-review",
      actionLabel: "Log review",
    });
  }

  const objective = campaign.plan?.objective ?? "";
  const productTarget = campaign.plan?.product?.trim().toLowerCase() ?? "";
  const lowStock = lowStockProducts(state);
  for (const product of lowStock) {
    const targetMatches =
      productTarget &&
      (product.id.toLowerCase() === productTarget ||
        product.name.toLowerCase().includes(productTarget) ||
        productTarget.includes(product.name.toLowerCase()));
    const commercial = ["Sales", "Promotion", "Retention"].includes(objective);
    if (productTarget && !targetMatches) continue;
    if (!targetMatches && !commercial) continue;
    const depleted = product.stock <= 0;
    items.push({
      id: `inventory:${product.id}`,
      kind: "inventory",
      tone: depleted ? "danger" : "warning",
      title:
        (depleted ? "Out of stock · " : "Low stock · ") +
        product.name,
      detail: `${product.stock} remaining${product.sku ? " · " + product.sku : ""}`,
      href:
        context.product === "growth"
          ? `${base}/sales?product=${encodeURIComponent(product.id)}`
          : campaignHref(context, campaign.id, "Plan", {}, returnParams),
      actionLabel: context.product === "growth" ? "Open sales" : "Open campaign",
    });
  }

  if (state.delivery.soldOut) {
    items.push({
      id: "capacity:soldout",
      kind: "capacity",
      tone: "danger",
      title: "Sold out · affected work held",
      detail: "Queued sends are held until stock is restored.",
      href: campaignHref(context, campaign.id, "Launch", {}, returnParams),
      actionLabel: "Review launch",
    });
  }
  if (
    ["Bookings", "Attendance"].includes(objective) &&
    state.capacity <= 0
  ) {
    items.push({
      id: "capacity:fully-booked",
      kind: "capacity",
      tone: "danger",
      title: "Fully booked · no open capacity",
      detail: "New bookings and sends that need capacity are held.",
      href:
        context.product === "growth"
          ? `${base}/bookings`
          : campaignHref(context, campaign.id, "Overview", {}, returnParams),
      actionLabel: context.product === "growth" ? "Open bookings" : "Review campaign",
    });
  }
  if (campaign.plan?.availability != null) {
    const conversionKind = objective === "Bookings" || objective === "Attendance" ? "booking" : "purchase";
    const conversions = state.outcomes.filter(
      (outcome) =>
        outcome.kind === conversionKind &&
        !outcome.refundedAt &&
        deliverables.some((item) => item.id === outcome.deliverableId),
    ).length;
    if (conversions >= campaign.plan.availability) {
      items.push({
        id: "capacity:availability",
        kind: "capacity",
        tone: "danger",
        title: `No capacity remaining · ${conversions} / ${campaign.plan.availability} used`,
        detail: "Update the capacity limit or close the campaign.",
        href: campaignHref(context, campaign.id, "Plan", {}, returnParams),
        actionLabel: "Review capacity",
      });
    }
  }

  const spend = campaignSpend(state, campaign, zone);
  if (spend.percent != null && spend.percent >= 90) {
    items.push({
      id: "budget:threshold",
      kind: "budget",
      tone: spend.percent >= 100 ? "danger" : "warning",
      title: `Budget threshold reached · ${spend.percent}% of cap`,
      detail: `${money(spend.spendMinor)} of ${money(spend.capMinor ?? undefined)} used ${spend.open ? "this month" : "in total"}.`,
      href:
        campaignHref(context, campaign.id, "Overview", {}, returnParams) +
        "#campaign-health",
      actionLabel: "Review pacing",
    });
  }

  if (campaign.brief.promoCode) {
    if (state.delivery.brokenCode) {
      items.push({
        id: "offer:broken-code",
        kind: "offer",
        tone: "danger",
        title: `Promo code unavailable · ${campaign.brief.promoCode}`,
        detail: "Affected sends are held until the code is restored or corrected.",
        href: campaignHref(context, campaign.id, "Launch", {}, returnParams),
        actionLabel: "Review launch",
      });
    }
    const promo = promoCodeByValue(state, campaign.brief.promoCode);
    if (
      promo &&
      (!promo.active || (promo.expiresAt != null && promo.expiresAt <= state.now))
    ) {
      items.push({
        id: "offer:expired-code",
        kind: "offer",
        tone: "warning",
        title: `Promo code expired · ${promo.code}`,
        detail: promo.expiresAt
          ? `Expired ${dayAt(promo.expiresAt, zone)}. Update the offer before continuing.`
          : "The code is inactive.",
        href: campaignHref(context, campaign.id, "Plan", {}, returnParams),
        actionLabel: "Update offer",
      });
    }
  }

  const order = { danger: 0, warning: 1, info: 2 };
  return items.sort((a, b) => order[a.tone] - order[b.tone]);
}

export type CampaignHealth = {
  executionLabel: string;
  label: string;
  tone: "success" | "warning" | "danger" | "info" | "neutral";
  reasons: string[];
  hasData: boolean;
  delivery: {
    total: number;
    accepted: number;
    delivered: number;
    failed: number;
    unknown: number;
    held: number;
    queued: number;
    skipped: number;
    cancelled: number;
  };
  spend: ReturnType<typeof campaignSpend>;
  target: {
    actual: number | null;
    target: number | null;
    progress: number | null;
    metric: string;
    note: string;
    previous: number | null;
    unknownReason: string | null;
  };
  leads: {
    qualified: number;
    costPerLeadMinor: number | null;
  };
  fatigue: {
    flagged: boolean;
    reasons: string[];
    nextRefreshAt?: number;
    nextRefreshLabel: string;
  };
};

function nextRefreshInfo(state: LabState, campaign: MarketingCampaign, zone: string) {
  const candidates: { at: number; label: string }[] = [];
  for (const schedule of state.schedules) {
    if (schedule.campaignId !== campaign.id || !schedule.active) continue;
    if (schedule.kind !== "creative_refresh") continue;
    if (schedule.nextAt != null && Number.isFinite(schedule.nextAt))
      candidates.push({
        at: schedule.nextAt,
        label: `${schedule.title} · ${wallTime(schedule.nextAt, zone).replace("T", " ")}`,
      });
  }
  for (const series of state.series) {
    if (series.campaignId !== campaign.id || !series.active) continue;
    const seriesZone = resolveTimeZone(series.timezone, zone);
    const at = localInstantInZone(
      `${series.nextDate}T${series.scheduledTime || "09:00"}`,
      seriesZone,
    );
    if (Number.isFinite(at))
      candidates.push({
        at,
        label: `${series.name} · ${series.nextDate} ${series.scheduledTime}`,
      });
  }
  if (!candidates.length) {
    for (const schedule of state.schedules) {
      if (schedule.campaignId !== campaign.id || !schedule.active) continue;
      if (schedule.nextAt != null && Number.isFinite(schedule.nextAt))
        candidates.push({
          at: schedule.nextAt,
          label: `${schedule.title} · ${wallTime(schedule.nextAt, zone).replace("T", " ")}`,
        });
    }
  }
  candidates.sort((a, b) => a.at - b.at);
  return candidates[0];
}

export function deriveCampaignHealth(
  state: LabState,
  campaign: MarketingCampaign,
  zone: string,
  summary: MarketingSummary,
): CampaignHealth {
  const deliverables = state.deliverables.filter((item) => item.campaignId === campaign.id);
  const attempts = state.delivery.attempts.filter((attempt) => attempt.campaignId === campaign.id);
  const counts = {
    total: attempts.length,
    accepted: attempts.filter((attempt) =>
      ["delivered", "published", "completed", "exported", "accepted"].includes(attempt.status),
    ).length,
    delivered: attempts.filter(completed).length,
    failed: attempts.filter((attempt) => attempt.status === "failed").length,
    unknown: attempts.filter((attempt) => attempt.status === "unknown").length,
    held: attempts.filter((attempt) => attempt.status === "held").length,
    queued: attempts.filter((attempt) =>
      ["queued", "processing"].includes(attempt.status),
    ).length,
    skipped: attempts.filter((attempt) => attempt.status === "skipped").length,
    cancelled: attempts.filter((attempt) => attempt.status === "cancelled").length,
  };
  const spend = campaignSpend(state, campaign, zone);
  const hasData = summary.attempts.length > 0 || summary.outcomes.length > 0;

  const fatigueReasons = deliverables
    .filter((item) => !!item.fatigueAlert)
    .map((item) => `${item.title}: ${item.fatigueAlert}`);
  const recentWindow = dayAt(state.now - 7 * DAY, zone);
  const recentByContact = new Map<string, number>();
  for (const attempt of attempts) {
    if (!completed(attempt) || !attempt.contactId) continue;
    const day = wallTime(attempt.at || attempt.due, zone).slice(0, 10);
    if (day < recentWindow) continue;
    recentByContact.set(attempt.contactId, (recentByContact.get(attempt.contactId) ?? 0) + 1);
  }
  for (const [contactId, count] of recentByContact) {
    if (count < 3) continue;
    const contact = state.delivery.contacts.find((item) => item.id === contactId);
    fatigueReasons.push(
      `${contact?.name ?? "Contact"} received ${count} messages in 7 days`,
    );
  }
  const nextRefresh = nextRefreshInfo(state, campaign, zone);
  const nextRefreshLabel = nextRefresh
    ? nextRefresh.label
    : fatigueReasons.length
      ? "Due now"
      : "Not scheduled";

  const objective = summary.objective;
  let label = "No performance data yet";
  let tone: CampaignHealth["tone"] = "info";
  const reasons: string[] = [];
  if (campaign.cancelled) {
    label = "Cancelled";
    tone = "neutral";
    reasons.push("Campaign cancelled. Pending work is stopped.");
  } else if (campaign.status === "completed") {
    const met = objective.progress != null && objective.progress >= 100;
    label = met ? "Target met" : "Completed";
    tone = met ? "success" : "neutral";
    reasons.push(
      met
        ? "Target reached before closure."
        : objective.target != null
          ? `Final target progress ${objective.progress ?? 0}%.`
          : "Completed without a target baseline.",
    );
  } else {
    const risk: string[] = [];
    const warnings: string[] = [];
    const issues = counts.failed + counts.unknown;
    if (issues > 0)
      risk.push(
        `${issues} delivery issue${issues === 1 ? "" : "s"} need${issues === 1 ? "s" : ""} recovery`,
      );
    if (counts.held > 0) warnings.push(`${counts.held} held item${counts.held === 1 ? "" : "s"}`);
    if (spend.percent != null) {
      if (spend.percent >= 100) risk.push(`Spend at ${spend.percent}% of cap`);
      else if (spend.percent >= 90) warnings.push(`Spend at ${spend.percent}% of cap`);
    }
    if (fatigueReasons.length)
      warnings.push(`Creative fatigue · ${fatigueReasons[0]}`);
    if (state.delivery.soldOut) risk.push("Sold out");
    if (
      ["Bookings", "Attendance"].includes(objective.objective) &&
      state.capacity <= 0
    )
      risk.push("Fully booked");
    if (objective.unknownReason) warnings.push(objective.unknownReason);

    if (risk.length) {
      label = "At risk";
      tone = "danger";
      reasons.push(...risk, ...warnings);
    } else if (warnings.length) {
      label = "Needs attention";
      tone = "warning";
      reasons.push(...warnings);
    } else if (!hasData) {
      label = "No performance data yet";
      tone = "info";
      reasons.push("No delivery or outcome events recorded yet.");
    } else {
      let behind = false;
      if (
        objective.progress != null &&
        objective.progress < 100 &&
        campaign.plan?.start &&
        campaign.plan?.end
      ) {
        const start = Date.parse(campaign.plan.start + "T00:00:00Z");
        const end = Date.parse(campaign.plan.end + "T00:00:00Z");
        const today = dayAt(state.now, zone);
        const now = Date.parse(today + "T00:00:00Z");
        if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
          const elapsed = Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100));
          if (objective.progress + 15 < elapsed) behind = true;
        }
      }
      if (behind) {
        label = "Needs attention";
        tone = "warning";
        reasons.push(`Target progress ${objective.progress}% is behind schedule.`);
      } else {
        label = "On track";
        tone = "success";
        reasons.push(
          objective.progress != null
            ? `Target progress ${objective.progress}%.`
            : "No delivery or spend issues detected.",
        );
      }
    }
  }

  return {
    executionLabel: campaign.cancelled
      ? "Cancelled"
      : campaign.status === "ongoing"
        ? "Active"
        : campaign.status === "scheduled"
          ? "Scheduled"
          : campaign.status === "planning"
            ? "Planning"
            : campaign.status === "paused"
              ? "Paused"
              : "Completed",
    label,
    tone,
    reasons,
    hasData,
    delivery: counts,
    spend,
    target: {
      actual: objective.actual,
      target: objective.target,
      progress: objective.progress,
      metric: objective.metric,
      note: summary.comparison.note,
      previous: summary.comparison.previous,
      unknownReason: objective.unknownReason,
    },
    leads: {
      qualified: summary.counts.leads,
      costPerLeadMinor: summary.costPerLeadMinor,
    },
    fatigue: {
      flagged: fatigueReasons.length > 0,
      reasons: fatigueReasons,
      nextRefreshAt: nextRefresh?.at,
      nextRefreshLabel,
    },
  };
}

export function deriveQuickSendProgress(state: LabState, campaign: MarketingCampaign) {
  const items = state.deliverables.filter((item) => item.campaignId === campaign.id);
  const attempts = state.delivery.attempts.filter((attempt) => attempt.campaignId === campaign.id);
  const sent = attempts.filter(completed).length;
  const failed = attempts.filter((attempt) =>
    ["failed", "unknown"].includes(attempt.status),
  ).length;
  const inFlight = attempts.filter((attempt) =>
    ["queued", "processing", "held", "accepted"].includes(attempt.status),
  ).length;
  const itemIds = new Set(items.map((item) => item.id));
  let remainingToQueue = 0;
  for (const item of items) {
    const preview = batchPreview(state, item);
    remainingToQueue += preview.total;
  }
  const total = attempts.length + remainingToQueue;
  const remaining = Math.max(0, total - sent - failed);
  const eligibleByChannel: Partial<Record<DirectChannel, number>> = {};
  for (const item of items) {
    if (!isDirect(item.format)) continue;
    const eligible = assessAudience(
      state,
      campaign.id,
      item.format,
      rulesFor(state, campaign.id),
      item,
    ).filter((row) => !row.reason).length;
    eligibleByChannel[item.format] = Math.max(
      eligibleByChannel[item.format] ?? 0,
      eligible,
    );
  }
  const tests = state.delivery.tests.filter((test) => itemIds.has(test.deliverableId));
  const lastTest = tests.sort((a, b) => b.at - a.at)[0];
  const failedRecipients = attempts
    .filter((attempt) => ["failed", "unknown"].includes(attempt.status))
    .map((attempt) => ({
      id: attempt.id,
      deliverableId: attempt.deliverableId,
      title: items.find((item) => item.id === attempt.deliverableId)?.title ?? "Content",
      destination: attempt.destination,
      status: attempt.status,
      reason: attempt.history.at(-1)?.reason ?? "",
    }));
  return {
    total,
    sent,
    remaining,
    failed,
    inFlight,
    failedRecipients,
    eligibleByChannel,
    lastTest,
  };
}

export function deriveAudienceRefresh(state: LabState, campaign: MarketingCampaign) {
  const rules = rulesFor(state, campaign.id);
  const channels = [
    ...new Set([
      ...campaign.channels.filter(isDirect),
      ...state.deliverables
        .filter((item) => item.campaignId === campaign.id && isDirect(item.format))
        .map((item) => item.format),
    ]),
  ] as DirectChannel[];
  return channels.map((channel) => {
    const approved = rules.review?.[channel] ?? [];
    const eligibleRows = assessAudience(
      state,
      campaign.id,
      channel,
      rules,
      state.deliverables.find(
        (item) => item.campaignId === campaign.id && item.format === channel,
      ),
    ).filter((row) => !row.reason);
    const eligibleKeys = new Set(
      eligibleRows.map((row) => recipientKey(row.contact, channel)),
    );
    const approvedSet = new Set(approved);
    const additions = eligibleRows.filter(
      (row) => !approvedSet.has(recipientKey(row.contact, channel)),
    );
    const removals = approved
      .filter((key) => !eligibleKeys.has(key))
      .map((key) => {
        const contactId = key.split("|")[0];
        return {
          contactId,
          name:
            state.delivery.contacts.find((contact) => contact.id === contactId)?.name ??
            "Removed contact",
        };
      });
    return {
      channel,
      hasReview: !!rules.review,
      reviewedAt: rules.review?.at,
      approvedCount: approved.length,
      eligibleCount: eligibleRows.length,
      additions: additions.map((row) => ({
        contactId: row.contact.id,
        name: row.contact.name,
        destination: row.destination,
      })),
      removals,
    };
  });
}

export function deriveLeadReviewRows(
  state: LabState,
  campaign: MarketingCampaign,
  zone: string,
) {
  const deliverables = state.deliverables.filter((item) => item.campaignId === campaign.id);
  const deliverableById = new Map(deliverables.map((item) => [item.id, item]));
  return state.outcomes
    .filter((outcome) => outcome.kind === "lead" && deliverableById.has(outcome.deliverableId))
    .slice()
    .sort((a, b) => b.at - a.at)
    .map((outcome) => {
      const contact = state.delivery.contacts.find((item) => item.id === outcome.contactId);
      return {
        outcome,
        contactId: outcome.contactId,
        contactName: contact?.name ?? "Removed contact",
        stage: contact?.stage ?? "Lead",
        deliverableTitle:
          deliverableById.get(outcome.deliverableId)?.title ?? "Content",
        atLabel: wallTime(outcome.at, zone).replace("T", " "),
      };
    });
}

export function deriveCampaignPeriod(
  state: LabState,
  campaign: MarketingCampaign,
  zone: string,
  periodDays: number,
  customSince?: string,
  customUntil?: string,
) {
  const today = dayAt(state.now, zone);
  let since: string | undefined;
  let until: string | undefined;
  if (customSince && customUntil) {
    since = customSince;
    until = customUntil;
  } else if (periodDays > 0) {
    until = today;
    since = dayAt(state.now - (periodDays - 1) * DAY, zone);
  }
  return {
    since,
    until,
    summary: buildMarketingSummary(
      state,
      zone,
      { campaignId: campaign.id, since, until },
      { campaignId: campaign.id },
    ),
  };
}

export function describeCadence(cadence: CampaignReviewCadence) {
  return reviewCadenceLabel(cadence);
}

export function campaignAttemptsForCampaign(state: LabState, campaignId: string): Attempt[] {
  return state.delivery.attempts.filter((attempt) => attempt.campaignId === campaignId);
}

export function deliverablesForCampaign(
  state: LabState,
  campaignId: string,
): MarketingDeliverable[] {
  return state.deliverables.filter((item) => item.campaignId === campaignId);
}

export function zoneForCampaign(campaign?: MarketingCampaign) {
  return zoneFor(campaign);
}
