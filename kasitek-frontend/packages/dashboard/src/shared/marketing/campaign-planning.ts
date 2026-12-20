import type {
  CampaignBrief,
  CampaignMode,
  CampaignPhase,
  CampaignPhaseKey,
  CampaignReviewCadence,
  CampaignSetupStep,
  ChannelFormat,
  MarketingCampaign,
  MarketingDeliverable,
  OperationalGate,
} from "./marketing-types";
import {
  localInstantInZone,
  resolveTimeZone,
  wallTimeInZone,
} from "../lib/timezone";

export const objectives = {
  Sales: "Orders",
  Leads: "Qualified leads",
  Bookings: "Confirmed bookings",
  Promotion: "Redemptions",
  Retention: "Returning customers",
  Announcement: "Delivered messages",
  "Audience growth": "New followers",
  Attendance: "Registrations",
  Custom: "",
};

export type CampaignPlan = {
  objective: keyof typeof objectives;
  metric: string;
  target?: number;
  source: string;
  owner: string;
  product: string;
  priceMinor?: number;
  availability?: number;
  discount?: number;
  bookingUrl: string;
  start: string;
  end: string;
  budgetMinor?: number;
  allocation: Partial<Record<ChannelFormat, number>>;
  revision: number;
  history: { at: number; actor: string; brief: CampaignBrief; revision: number }[];
};

export const REVIEW_CADENCE_OPTIONS: {
  value: CampaignReviewCadence;
  label: string;
  shortLabel: string;
  hint: string;
}[] = [
  { value: "weekly", label: "Weekly", shortLabel: "Weekly", hint: "Fast creative & spend checks" },
  {
    value: "fortnightly",
    label: "Fortnightly",
    shortLabel: "Bi-weekly",
    hint: "Balanced pacing review",
  },
  { value: "monthly", label: "Monthly", shortLabel: "Monthly", hint: "Retainer or loyalty rhythm" },
];

export function normalizeReviewCadence(
  value?: CampaignReviewCadence | string | null,
): CampaignReviewCadence {
  if (value === "weekly" || value === "fortnightly" || value === "monthly") return value;
  const text = String(value ?? "").toLowerCase();
  if (text.includes("month")) return "monthly";
  if (text.includes("fortnight") || text.includes("bi-week") || text.includes("2 week"))
    return "fortnightly";
  return "weekly";
}

export function reviewCadenceFor(campaign: MarketingCampaign): CampaignReviewCadence {
  if (campaign.reviewCadence) return normalizeReviewCadence(campaign.reviewCadence);
  return normalizeReviewCadence(campaign.brief.measurement);
}

export function reviewCadenceLabel(cadence: CampaignReviewCadence) {
  return REVIEW_CADENCE_OPTIONS.find((option) => option.value === cadence)?.label ?? "Weekly";
}

export function reviewCadenceSuffix(cadence: CampaignReviewCadence) {
  return cadence === "weekly" ? "+7d" : cadence === "fortnightly" ? "+14d" : "+1 month";
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

export function advanceReviewDate(
  baseAt: number,
  cadence: CampaignReviewCadence,
  timeZone: string,
) {
  const zone = resolveTimeZone(timeZone, "Africa/Johannesburg");
  const wall = wallTimeInZone(baseAt, zone);
  const [datePart, timePart = "09:00"] = wall.split("T");
  const [year, month, day] = datePart.split("-").map(Number);
  if (!year || !month || !day) throw Error("Choose a valid review date.");
  let nextYear = year;
  let nextMonth = month;
  let nextDay = day;
  if (cadence === "monthly") {
    nextYear = month === 12 ? year + 1 : year;
    nextMonth = month === 12 ? 1 : month + 1;
    const lastDay = new Date(Date.UTC(nextYear, nextMonth, 0)).getUTCDate();
    nextDay = Math.min(day, lastDay);
  } else {
    const days = cadence === "weekly" ? 7 : 14;
    const advanced = new Date(Date.UTC(year, month - 1, day + days));
    nextYear = advanced.getUTCFullYear();
    nextMonth = advanced.getUTCMonth() + 1;
    nextDay = advanced.getUTCDate();
  }
  const nextWall = `${nextYear}-${pad2(nextMonth)}-${pad2(nextDay)}T${timePart}`;
  const instant = localInstantInZone(nextWall, zone);
  if (Number.isFinite(instant)) return instant;
  return baseAt + (cadence === "monthly" ? 30 : cadence === "fortnightly" ? 14 : 7) * 86_400_000;
}

export function nextReviewAtFor(
  campaign: MarketingCampaign,
  baseAt: number,
  timerZone: string,
) {
  return advanceReviewDate(baseAt, reviewCadenceFor(campaign), timerZone);
}

export function monthResetLabel(now: number, timeZone: string) {
  const zone = resolveTimeZone(timeZone, "Africa/Johannesburg");
  const wall = wallTimeInZone(now, zone);
  const [year, month] = wall.slice(0, 10).split("-").map(Number);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${pad2(nextMonth)}-01`;
}

export function blankPlan(): CampaignPlan {
  return {
    objective: "Custom",
    metric: "",
    source: "",
    owner: "You",
    product: "",
    bookingUrl: "",
    start: "",
    end: "",
    allocation: {},
    revision: 1,
    history: [],
  };
}

export function blankBrief(timezone = "UTC"): CampaignBrief {
  return {
    goal: "",
    intendedAudience: "",
    measurement: "",
    targetRevenue: "",
    windowLabel: "",
    timezone,
    offerSummary: "",
    promoCode: "",
    exclusions: "",
    landingUrl: "",
    utmCampaign: "",
    segments: [],
    budgetTotal: "",
    budgetSplit: [],
  };
}

export function planFor(c: MarketingCampaign): CampaignPlan {
  return (
    c.plan ?? {
      ...blankPlan(),
      objective: "Custom",
      metric: c.brief.goal,
      source: "",
      owner: "You",
    }
  );
}

export function money(minor?: number) {
  return minor == null
    ? "No cap"
    : new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(minor / 100);
}

export function dateRange(start?: string, end?: string) {
  return start && end
    ? start === end
      ? humanDate(start)
      : humanDate(start) + " – " + humanDate(end)
    : start
      ? "From " + humanDate(start)
      : end
        ? "Until " + humanDate(end)
        : "Undated";
}

function humanDate(day: string) {
  const date = new Date(day + "T00:00:00Z");
  if (!Number.isFinite(date.getTime())) return day;
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function applyScheduleDates(campaign: MarketingCampaign, day: string, phaseKey?: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const plan = planFor(campaign);
  plan.start = !plan.start || day < plan.start ? day : plan.start;
  plan.end = !plan.end || day > plan.end ? day : plan.end;
  campaign.plan = plan;
  campaign.dateRange = dateRange(plan.start, plan.end);
  campaign.startMonth = plan.start.slice(0, 7);
  const phase = campaign.phases.find((p) => p.key === phaseKey);
  if (phase) {
    if (!phase.start) phase.start = day;
    if (!phase.end) phase.end = day;
    phase.window = dateRange(phase.start, phase.end);
  }
}

export function shiftDate(day: string, days: number) {
  if (!day || !Number.isInteger(days) || !Number.isFinite(Date.parse(day))) return day;
  return new Date(Date.parse(day) + 86400000 * days).toISOString().slice(0, 10);
}

export function buildPhases(mode: CampaignMode, extended = false) {
  const list: [CampaignPhaseKey, string][] =
    mode === "quick_send"
      ? [["launch", "Quick launch"]]
      : mode === "ongoing"
        ? [["rotation", "Active rotation"]]
        : [
            ["warmup", "Preparation"],
            ["preload", "Pre-launch"],
            ["vip", "Early access"],
            ["launch", "Launch"],
            ["last_call", "Last call"],
            ["rollback", "Cleanup"],
          ];
  return list
    .filter(([key]) => extended || !["vip", "last_call"].includes(key))
    .map(([key, title]): CampaignPhase => ({
      key,
      title,
      id: crypto.randomUUID(),
      objective: "",
      window: "Undated",
      leadTimeNote: "",
    }));
}

export function planError(plan: CampaignPlan, brief: CampaignBrief) {
  if (plan.end && plan.start && plan.end < plan.start)
    return "End date must be on or after the start date.";
  if (plan.target != null && (!Number.isFinite(plan.target) || plan.target <= 0))
    return "Enter a positive target.";
  if (plan.availability != null && (!Number.isInteger(plan.availability) || plan.availability < 0))
    return "Enter a whole number of available units.";
  if (plan.discount != null && (plan.discount < 0 || plan.discount > 100))
    return "Discount must be between 0 and 100%.";
  if (
    [plan.budgetMinor, plan.priceMinor, ...Object.values(plan.allocation)].some(
      (n) => n != null && (!Number.isSafeInteger(n) || n < 0),
    )
  )
    return "Enter positive amounts in rand or zero.";
  const allocated = Object.values(plan.allocation).reduce((sum, value) => sum + value, 0);
  if (allocated > (plan.budgetMinor ?? 0)) return "Channel allocations exceed the spend cap.";
  for (const value of [brief.landingUrl, plan.bookingUrl]) {
    if (!value) continue;
    try {
      if (!["http:", "https:"].includes(new URL(value).protocol)) throw Error();
    } catch {
      return "Enter a valid web address including https://.";
    }
  }
  return "";
}

export function applyPlan(
  campaign: MarketingCampaign,
  plan: CampaignPlan,
  brief: CampaignBrief,
): MarketingCampaign {
  const range = dateRange(plan.start, plan.end);
  const split = campaign.channels.flatMap((channel) => {
    const amount = plan.allocation[channel];
    return amount == null
      ? []
      : [
          {
            channel,
            amount: money(amount),
            share: plan.budgetMinor ? Math.round((amount / plan.budgetMinor) * 100) : 0,
          },
        ];
  });
  return {
    ...campaign,
    plan,
    dateRange: range,
    startMonth: plan.start.slice(0, 7),
    brief: {
      ...brief,
      windowLabel: range,
      targetRevenue: plan.target == null ? "" : plan.target + " " + plan.metric,
      budgetTotal: money(plan.budgetMinor),
      budgetSplit: split,
    },
  };
}

export function createsCycle(
  items: { id: string; dependsOn?: string[] }[],
  id: string,
  dependencies: string[],
) {
  const remaining = [...dependencies],
    visited = new Set<string>();
  while (remaining.length) {
    const next = remaining.pop()!;
    if (next === id) return true;
    if (visited.has(next)) continue;
    visited.add(next);
    remaining.push(...(items.find((item) => item.id === next)?.dependsOn ?? []));
  }
  return false;
}

export function campaignSetupComplete(campaign: MarketingCampaign) {
  return campaign.setupComplete !== false;
}

export function campaignReviewableItems(items: MarketingDeliverable[]) {
  return items.filter((item) =>
    ["needs_review", "changes_requested", "approved"].includes(item.status),
  );
}

export function campaignHasLaunchableWork(
  campaign: MarketingCampaign,
  items: MarketingDeliverable[],
  attempts: readonly { campaignId?: string | null; status: string }[] = [],
) {
  if (!campaignSetupComplete(campaign)) return false;
  if (attempts.some((attempt) => attempt.campaignId === campaign.id)) return true;
  if (
    ["scheduled", "ongoing", "paused", "completed"].includes(campaign.status) &&
    items.length > 0
  )
    return true;
  if (!items.length) return false;
  return items.some(
    (item) =>
      ["approved", "scheduled", "preloaded", "live", "published"].includes(item.status) ||
      Boolean(
        item.body.trim() ||
          item.headline?.trim() ||
          item.destinationUrl?.trim() ||
          item.editorial?.targets?.length,
      ),
  );
}

export function campaignStageAvailability(
  campaign: MarketingCampaign,
  items: MarketingDeliverable[],
  attempts: readonly { campaignId?: string | null; status: string }[] = [],
) {
  const setupComplete = campaignSetupComplete(campaign);
  return {
    Overview: true,
    Plan: true,
    Audience: true,
    Content: setupComplete,
    Review: setupComplete && campaignReviewableItems(items).length > 0,
    Launch: campaignHasLaunchableWork(campaign, items, attempts),
    Results: true,
    Rules: true,
  } as const;
}

export function nextIncompleteSetupStep(
  campaign: MarketingCampaign,
  steps: readonly { key: CampaignSetupStep; label: string }[],
  validate: (key: CampaignSetupStep) => string,
): CampaignSetupStep {
  const start = Math.max(
    0,
    steps.findIndex((step) => step.key === campaign.setupStep),
  );
  for (let index = start; index < steps.length; index++) {
    if (validate(steps[index].key)) return steps[index].key;
  }
  return "review";
}

function itemAssetIssue(item: MarketingDeliverable) {
  if (!item.title.trim()) return "Missing title";
  if (!item.body.trim()) return "Missing copy";
  if (["social", "ad"].includes(item.format)) {
    const media = item.editorial?.targets?.some((target) => (target.overrides?.mediaIds?.length ?? 0) > 0)
      ? true
      : (item.editorial?.targets?.some((target) => target.overrides?.mediaIds !== undefined) ?? false)
        ? false
        : Boolean(item.editorial?.mediaIds?.length || item.thumbnail);
    if (!media) return "Missing media";
  }
  if (item.format === "landing_page" && !item.destinationUrl) return "Missing destination URL";
  if (item.format === "ad" && !item.destinationUrl) return "Missing destination URL";
  return "";
}

export function campaignPhaseReadiness(
  campaign: MarketingCampaign,
  items: MarketingDeliverable[],
  gates: OperationalGate[],
) {
  const parentItems = items.filter((item) => item.campaignId === campaign.id);
  return campaign.phases.map((phase, index) => {
    const phaseItems = parentItems.filter(
      (item) => item.phaseKey === phase.key || (!item.phaseKey && index === 0),
    );
    const phaseGates = gates.filter((gate) => gate.campaignId === campaign.id && gate.phaseKey === phase.key);
    const missingAssets = phaseItems
      .map((item) => ({ item, issue: itemAssetIssue(item) }))
      .filter((entry) => !!entry.issue);
    const missingApprovals = phaseItems.filter(
      (item) => !["approved", "scheduled", "preloaded", "live", "published"].includes(item.status),
    );
    const openGates = phaseGates.filter((gate) => !gate.done && gate.blocking && gate.category !== "rollback");
    const waitingDependencies = phaseItems.filter((item) =>
      (item.dependsOn ?? []).some((id) => {
        const dependency = parentItems.find((entry) => entry.id === id);
        return !dependency || !["live", "published", "preloaded"].includes(dependency.status);
      }),
    );
    return {
      phase,
      items: phaseItems,
      missingAssets,
      missingApprovals,
      openGates,
      waitingDependencies,
    };
  });
}

export function campaignSummary(
  campaign: MarketingCampaign,
  items: MarketingDeliverable[],
  gates: OperationalGate[],
) {
  const completed = items.filter((item) => ["live", "published"].includes(item.status)).length;
  const approved = items.filter((item) =>
    ["approved", "scheduled", "preloaded", "published", "live"].includes(item.status),
  ).length;
  const blocking = gates.filter((g) => g.blocking && !g.done && g.category !== "rollback").length;
  const reviews = items.filter((d) =>
    ["needs_review", "changes_requested"].includes(d.status),
  ).length;
  const next = !campaignSetupComplete(campaign)
    ? "Resume setup"
    : campaign.cancelled
      ? "View results"
      : campaign.status === "paused"
        ? "Review held work and resume"
        : campaign.status === "completed"
          ? "View results"
          : campaign.status === "ongoing" || campaign.status === "scheduled"
            ? needsAttention(items, blocking, reviews)
              ? blocking
                ? blocking + " open launch checks"
                : reviews
                  ? reviews + " awaiting review"
                  : "Fix delivery issues"
              : campaign.status === "ongoing"
                ? "Review active programme"
                : "Monitor delivery"
            : blocking
              ? blocking + " open launch checks"
              : reviews
                ? reviews + " awaiting review"
                : !items.length
                  ? "Add existing or create content"
                  : approved < items.length
                    ? "Finish drafts"
                    : completed === items.length
                      ? "View results"
                      : "Review launch";
  return {
    approved,
    completed,
    blocking,
    reviews,
    next,
    progress: approved + "/" + items.length + " ready",
  };
}

function needsAttention(items: MarketingDeliverable[], blocking: number, reviews: number) {
  return blocking > 0 || reviews > 0 || items.some((item) => ["draft", "changes_requested"].includes(item.status));
}
