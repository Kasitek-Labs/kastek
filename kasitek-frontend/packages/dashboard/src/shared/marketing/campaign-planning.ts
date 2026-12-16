import type {
  CampaignBrief,
  CampaignMode,
  CampaignPhase,
  CampaignPhaseKey,
  ChannelFormat,
  MarketingCampaign,
  MarketingDeliverable,
  OperationalGate,
} from "./marketing-types";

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

export function blankBrief(): CampaignBrief {
  return {
    goal: "",
    intendedAudience: "",
    measurement: "",
    targetRevenue: "",
    windowLabel: "",
    timezone: "Africa/Johannesburg",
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
  const next = campaign.cancelled
    ? "Cancelled"
    : campaign.status === "paused"
      ? "Review held work"
      : campaign.status === "completed"
        ? "View results"
        : blocking
          ? blocking + " open launch checks"
          : reviews
            ? reviews + " awaiting review"
            : !items.length
              ? "Create content"
              : approved < items.length
                ? "Finish drafts"
                : completed === items.length
                  ? "View results"
                  : campaign.status === "ongoing" || campaign.status === "scheduled"
                    ? "Monitor delivery"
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
