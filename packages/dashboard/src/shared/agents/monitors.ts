import { localInstantInZone, resolveTimeZone, zonedDateKey } from "../lib/timezone";
import { periodBounds } from "./policy";
import type { AgentTrigger } from "./types";

export type MonitorStatus = "insufficient_data" | "below_threshold" | "above_threshold";

export type MonitorEvaluation = {
  status: MonitorStatus;
  periodKey: string;
  periodStart: number;
  periodEnd: number;
  qualifiedLeads: number;
  spendMinor: number;
  costPerQualifiedLeadMinor?: number;
  thresholdMinor: number;
  metric: string;
  reason: string;
};

type MonitorMarketingState = {
  now: number;
  campaigns: Array<{
    id: string;
    plan?: { budgetMinor?: number | null } | null;
    liveStats?: { monthlyBudgetCap?: string; monthlySpendToDate?: string } | null;
  }>;
  deliverables: Array<{ id: string; campaignId: string | null }>;
  outcomes: Array<{ id: string; kind: string; deliverableId: string; at: number; amountMinor?: number }>;
};

function parseRandMinor(value: string | undefined) {
  if (!value) return 0;
  const match = value.replace(/\s/g, "").match(/R?([\d,.]+)/i);
  if (!match) return 0;
  const amount = Number(match[1].replace(/,/g, ""));
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

function addDaysKey(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekdayOfKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function monitorPeriodWindow(
  period: "day" | "week" | "month",
  now: number,
  timezone: string,
) {
  const zone = resolveTimeZone(timezone);
  const today = zonedDateKey(now, zone);
  if (period === "day") {
    const start = localInstantInZone(`${today}T00:00`, zone);
    const end = localInstantInZone(`${addDaysKey(today, 1)}T00:00`, zone);
    return { key: today, start, end };
  }
  if (period === "week") {
    const weekday = weekdayOfKey(today); // 0 Sun … 6 Sat
    const offset = weekday === 0 ? -6 : 1 - weekday; // Monday start
    const startKey = addDaysKey(today, offset);
    const endKey = addDaysKey(startKey, 7);
    const start = localInstantInZone(`${startKey}T00:00`, zone);
    const end = localInstantInZone(`${endKey}T00:00`, zone);
    return { key: startKey, start, end };
  }
  const bounds = periodBounds(now, zone);
  return { key: bounds.monthKey.slice(0, 7), start: bounds.periodStart, end: bounds.periodEnd };
}

/**
 * Evaluates a campaign cost-per-qualified-lead monitor from recorded local data.
 * Missing spend or leads is reported as insufficient_data, never as zero or infinity.
 */
export function evaluateCampaignMonitor(
  state: MonitorMarketingState,
  campaignId: string,
  config: Pick<
    AgentTrigger["conditionConfig"] & object,
    "metric" | "thresholdMinor" | "period"
  > | undefined,
  now: number,
  timezone: string,
): MonitorEvaluation {
  const period: "day" | "week" | "month" =
    config?.period === "day" || config?.period === "month" ? config.period : "week";
  const thresholdMinor = config?.thresholdMinor ?? 5000;
  const metric = config?.metric ?? "cost_per_qualified_lead";
  const window = monitorPeriodWindow(period, now, timezone);
  const campaign = state.campaigns.find((item) => item.id === campaignId);
  if (!campaign) {
    return {
      status: "insufficient_data",
      periodKey: window.key,
      periodStart: window.start,
      periodEnd: window.end,
      qualifiedLeads: 0,
      spendMinor: 0,
      thresholdMinor,
      metric,
      reason: "Campaign is unavailable in this workspace.",
    };
  }
  const deliverableIds = new Set(
    state.deliverables
      .filter((item) => item.campaignId === campaignId)
      .map((item) => item.id),
  );
  const periodOutcomes = state.outcomes.filter(
    (outcome) =>
      deliverableIds.has(outcome.deliverableId) &&
      outcome.at >= window.start &&
      outcome.at < window.end,
  );
  const qualifiedLeads = periodOutcomes.filter((outcome) => outcome.kind === "lead").length;
  const monthlyBudget =
    campaign.plan?.budgetMinor ??
    parseRandMinor(campaign.liveStats?.monthlyBudgetCap) ??
    0;
  const monthlyBudgetMinor = Number.isFinite(monthlyBudget) ? monthlyBudget : 0;
  const spendMinor =
    period === "day"
      ? Math.round(monthlyBudgetMinor / 30)
      : period === "week"
        ? Math.round(monthlyBudgetMinor / 4)
        : monthlyBudgetMinor;
  const base = {
    periodKey: window.key,
    periodStart: window.start,
    periodEnd: window.end,
    qualifiedLeads,
    spendMinor,
    thresholdMinor,
    metric,
  };
  if (monthlyBudgetMinor <= 0) {
    return {
      ...base,
      status: "insufficient_data",
      reason: "No simulated budget or spend is recorded for this campaign. Insufficient data.",
    };
  }
  if (qualifiedLeads <= 0) {
    return {
      ...base,
      status: "insufficient_data",
      reason:
        "No qualified leads were recorded in this period. Insufficient data — this is not a R0 cost per lead.",
    };
  }
  const costPerQualifiedLeadMinor = Math.round(spendMinor / qualifiedLeads);
  const above = costPerQualifiedLeadMinor > thresholdMinor;
  return {
    ...base,
    status: above ? "above_threshold" : "below_threshold",
    costPerQualifiedLeadMinor,
    reason: above
      ? `Cost per qualified lead R${(costPerQualifiedLeadMinor / 100).toFixed(2)} is above the R${(thresholdMinor / 100).toFixed(2)} threshold (${qualifiedLeads} lead${qualifiedLeads === 1 ? "" : "s"} · R${(spendMinor / 100).toFixed(2)} simulated spend in ${period}).`
      : `Cost per qualified lead R${(costPerQualifiedLeadMinor / 100).toFixed(2)} is within the R${(thresholdMinor / 100).toFixed(2)} threshold (${qualifiedLeads} lead${qualifiedLeads === 1 ? "" : "s"} · R${(spendMinor / 100).toFixed(2)} simulated spend in ${period}).`,
  };
}

export function monitorAlertTransition(
  trigger: Pick<AgentTrigger, "lastMonitorState" | "lastAlertAt">,
  evaluation: MonitorEvaluation,
) {
  if (evaluation.status !== "above_threshold") return false;
  return trigger.lastMonitorState !== "above_threshold" || !trigger.lastAlertAt;
}

export function monitorRecovered(
  trigger: Pick<AgentTrigger, "lastMonitorState">,
  evaluation: MonitorEvaluation,
) {
  return (
    trigger.lastMonitorState === "above_threshold" &&
    evaluation.status === "below_threshold"
  );
}

export function monitorStatusLabel(status: MonitorEvaluation["status"]) {
  if (status === "above_threshold") return "Above threshold";
  if (status === "below_threshold") return "Within threshold";
  return "Insufficient data";
}

export function monitorStatusTone(status: MonitorEvaluation["status"]) {
  if (status === "above_threshold") return "danger" as const;
  if (status === "below_threshold") return "success" as const;
  return "warning" as const;
}
