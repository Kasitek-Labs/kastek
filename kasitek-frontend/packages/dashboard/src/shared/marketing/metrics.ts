import type { LabState, Outcome } from "./lab-state";
import type { ChannelFormat, MarketingDeliverable as Item } from "./marketing-types";
import { completed, deliveryEvents } from "./delivery-engine";
import { attribution } from "./outcomes";
import type { Attempt } from "./delivery-engine";

const DAY = 86_400_000;

export type MetricsFilter = {
  campaignId?: string;
  channel?: ChannelFormat | "";
  deliverableId?: string;
  account?: string;
  since?: string;
  until?: string;
  objective?: string;
};

export type PeriodWindow = {
  since: string;
  until: string;
  label: string;
  days: number;
  previousSince: string;
  previousUntil: string;
};

export type OutcomeMatch = "Confirmed" | "Inferred" | "Unattributed";

export type ClassifiedOutcome = Outcome & {
  match: OutcomeMatch;
  refunded: boolean;
  deliverableTitle: string;
  campaignId: string | null;
};

export type MetricDefinition = {
  key: string;
  label: string;
  definition: string;
  denominator: string;
  costLabel: string;
  currency: "ZAR";
};

export type ObjectiveMetric = {
  key: string;
  objective: string;
  metric: string;
  actual: number | null;
  target: number | null;
  progress: number | null;
  unit: string;
  definition: string;
  denominator: string;
  unknownReason: string | null;
  costActual: number | null;
  costLabel: string;
};

export type MarketingSummary = {
  filter: MetricsFilter;
  period: PeriodWindow;
  deliverables: Item[];
  attempts: Attempt[];
  outcomes: ClassifiedOutcome[];
  confirmed: ClassifiedOutcome[];
  inferred: ClassifiedOutcome[];
  unattributed: ClassifiedOutcome[];
  refunded: ClassifiedOutcome[];
  counts: {
    delivered: number;
    failed: number;
    unknown: number;
    held: number;
    queued: number;
    accepted: number;
    skipped: number;
    cancelled: number;
    other: number;
    purchases: number;
    bookings: number;
    leads: number;
    clicks: number;
    replies: number;
    refunds: number;
    uniqueOrderReferences: number;
    uniqueBookingReferences: number;
    returningCustomers: number;
    promoRedemptions: number;
  };
  spendMinor: number;
  revenueMinor: number;
  confirmedRevenueMinor: number;
  refundedMinor: number;
  reach: number | null;
  costPerLeadMinor: number | null;
  costPerBookingMinor: number | null;
  costPerOrderMinor: number | null;
  objective: ObjectiveMetric;
  previous: {
    period: { since: string; until: string };
    delivered: number;
    spendMinor: number;
    revenueMinor: number;
    confirmedRevenueMinor: number;
    purchases: number;
    bookings: number;
    leads: number;
    clicks: number;
    replies: number;
  };
  comparison: {
    metric: string;
    current: number;
    previous: number | null;
    deltaPercent: number | null;
    note: string;
  };
  channels: Array<{
    channel: ChannelFormat;
    attempts: number;
    delivered: number;
    failed: number;
    spendMinor: number;
    purchases: number;
    bookings: number;
    leads: number;
    revenueMinor: number;
  }>;
  accounts: Array<{
    account: string;
    attempts: number;
    delivered: number;
    failed: number;
    spendMinor: number;
    outcomes: number;
    revenueMinor: number;
  }>;
  campaigns: Array<{
    campaignId: string;
    name: string;
    attempts: number;
    delivered: number;
    spendMinor: number;
    confirmedOutcomes: number;
    revenueMinor: number;
  }>;
  variants: Array<{
    ideaId: string;
    deliverables: number;
    attempts: number;
    delivered: number;
    confirmedOutcomes: number;
    revenueMinor: number;
  }>;
  deliverableRows: Array<{
    id: string;
    title: string;
    channel: string;
    campaignId: string | null;
    attempts: number;
    delivered: number;
    failed: number;
    unknown: number;
    held: number;
    spendMinor: number;
    clicks: number;
    replies: number;
    purchases: number;
    bookings: number;
    leads: number;
    confirmedConversions: number;
    inferred: number;
    unattributed: number;
    refunds: number;
    revenueMinor: number;
  }>;
  reconciliation: {
    attemptTotal: number;
    attemptCategories: Record<string, number>;
    outcomeTotal: number;
    outcomeCategories: { confirmed: number; inferred: number; unattributed: number };
    balanced: boolean;
  };
};

const OBJECTIVE_DEFINITIONS: Record<string, MetricDefinition> = {
  Sales: {
    key: "sales",
    label: "Orders",
    definition: "Unique paid purchase references attributed to the selected scope and period.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per order",
    currency: "ZAR",
  },
  Leads: {
    key: "leads",
    label: "Qualified leads",
    definition: "Lead outcomes recorded for contacts marked Qualified in the selected scope.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per qualified lead",
    currency: "ZAR",
  },
  Bookings: {
    key: "bookings",
    label: "Confirmed bookings",
    definition: "Unique confirmed booking references attributed to the selected scope and period.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per booking",
    currency: "ZAR",
  },
  Promotion: {
    key: "promotion",
    label: "Redemptions",
    definition: "Paid purchase references with a promo code recorded in the selected scope.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per redemption",
    currency: "ZAR",
  },
  Retention: {
    key: "retention",
    label: "Returning customers",
    definition: "Contacts with more than one purchase reference in the selected scope and period.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per returning customer",
    currency: "ZAR",
  },
  Announcement: {
    key: "announcement",
    label: "Delivered messages",
    definition: "Completed direct message attempts in the selected scope and period.",
    denominator: "Attempted direct messages in scope",
    costLabel: "Cost per delivered message",
    currency: "ZAR",
  },
  "Audience growth": {
    key: "audience_growth",
    label: "New followers",
    definition: "Follower growth requires a connected platform insights source.",
    denominator: "Not available in local simulation",
    costLabel: "Cost per follower",
    currency: "ZAR",
  },
  Attendance: {
    key: "attendance",
    label: "Registrations",
    definition: "Confirmed service booking references attributed to the selected scope and period.",
    denominator: "Delivered or published recipients/destinations in scope",
    costLabel: "Cost per registration",
    currency: "ZAR",
  },
  Custom: {
    key: "custom",
    label: "Custom",
    definition: "Define a measurable target and data source before this objective can be reported.",
    denominator: "Not defined",
    costLabel: "Cost per outcome",
    currency: "ZAR",
  },
};

function dayOffset(day: string, delta: number) {
  const parsed = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(parsed)) return day;
  return new Date(parsed + delta * DAY).toISOString().slice(0, 10);
}

function daysBetween(since: string, until: string) {
  const a = Date.parse(since + "T00:00:00Z");
  const b = Date.parse(until + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.max(1, Math.round((b - a) / DAY) + 1);
}

function toDay(ms: number, zone: string) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);
}

export function resolvePeriod(
  state: LabState,
  zone: string,
  filter: MetricsFilter = {},
  campaignId?: string,
): PeriodWindow {
  const campaign = state.campaigns.find((item) => item.id === (campaignId ?? filter.campaignId));
  const today = toDay(state.now, zone);
  const until = filter.until || campaign?.plan?.end || today;
  const since = filter.since || campaign?.plan?.start || dayOffset(until, -29);
  const days = daysBetween(since, until);
  return {
    since,
    until,
    label: since === until ? since : `${since} → ${until}`,
    days,
    previousSince: dayOffset(since, -days),
    previousUntil: dayOffset(since, -1),
  };
}

export function deliverableMatchesFilter(
  state: LabState,
  item: Item,
  filter: MetricsFilter,
): boolean {
  if (filter.campaignId) {
    if (filter.campaignId === "standalone") {
      if (item.campaignId) return false;
    } else if (item.campaignId !== filter.campaignId) {
      return false;
    }
  }
  if (filter.channel && item.format !== filter.channel) return false;
  if (filter.deliverableId && item.id !== filter.deliverableId) return false;
  if (filter.account) {
    const accounts = [
      item.editorial?.account ?? "",
      item.channelLabel,
      ...(item.destinations ?? []).flatMap((destination) => [
        destination.account,
        destination.label,
      ]),
    ];
    if (!accounts.some((value) => value.toLowerCase().includes(filter.account!.toLowerCase())))
      return false;
  }
  return true;
}

function inPeriod(ms: number, since: string, until: string, zone: string) {
  const day = toDay(ms, zone);
  return day >= since && day <= until;
}

function uniqueByReference(outcomes: Outcome[]) {
  const seen = new Set<string>();
  const result: Outcome[] = [];
  for (const outcome of outcomes) {
    const key = `${outcome.kind}:${(outcome.reference ?? outcome.id).trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(outcome);
  }
  return result;
}

function buildSnapshot(
  state: LabState,
  zone: string,
  since: string,
  until: string,
  deliverables: Item[],
) {
  const ids = new Set(deliverables.map((item) => item.id));
  const attempts = deliveryEvents(state).filter(
    (attempt) => ids.has(attempt.deliverableId) && inPeriod(attempt.at || attempt.due, since, until, zone),
  );
  const rawOutcomes = state.outcomes.filter(
    (outcome) => ids.has(outcome.deliverableId) && inPeriod(outcome.at, since, until, zone),
  );
  const outcomes: ClassifiedOutcome[] = rawOutcomes.map((outcome) => {
    const item = state.deliverables.find((entry) => entry.id === outcome.deliverableId);
    return {
      ...outcome,
      match: attribution(state, outcome),
      refunded: Boolean(outcome.refundedAt),
      deliverableTitle: item?.title ?? "Content",
      campaignId: item?.campaignId ?? null,
    };
  });
  const categories = {
    delivered: attempts.filter(completed).length,
    failed: attempts.filter((attempt) => attempt.status === "failed").length,
    unknown: attempts.filter((attempt) => attempt.status === "unknown").length,
    held: attempts.filter((attempt) => attempt.status === "held").length,
    queued: attempts.filter((attempt) => attempt.status === "queued").length,
    accepted: attempts.filter((attempt) => attempt.status === "accepted").length,
    skipped: attempts.filter((attempt) => attempt.status === "skipped").length,
    cancelled: attempts.filter((attempt) => attempt.status === "cancelled").length,
  };
  const categorized =
    categories.delivered +
    categories.failed +
    categories.unknown +
    categories.held +
    categories.queued +
    categories.accepted +
    categories.skipped +
    categories.cancelled;
  const otherCount = Math.max(0, attempts.length - categorized);
  const countsBase = { ...categories, other: otherCount };

  const confirmed = outcomes.filter((outcome) => outcome.match === "Confirmed");
  const inferred = outcomes.filter((outcome) => outcome.match === "Inferred");
  const unattributed = outcomes.filter((outcome) => outcome.match === "Unattributed");
  const refunded = outcomes.filter((outcome) => outcome.refunded);
  const paidConfirmed = confirmed.filter(
    (outcome) => !outcome.refunded && ["purchase", "booking"].includes(outcome.kind),
  );
  const uniquePurchases = uniqueByReference(
    paidConfirmed.filter((outcome) => outcome.kind === "purchase"),
  );
  const uniqueBookings = uniqueByReference(
    paidConfirmed.filter((outcome) => outcome.kind === "booking"),
  );
  const leads = confirmed.filter((outcome) => outcome.kind === "lead");
  const confirmedRevenueMinor = paidConfirmed.reduce((sum, outcome) => sum + outcome.amountMinor, 0);
  const refundedMinor = refunded.reduce((sum, outcome) => sum + outcome.amountMinor, 0);
  const spendMinor = attempts.reduce((sum, attempt) => sum + attempt.costMinor, 0);
  const purchases = uniquePurchases.length;
  const bookings = uniqueBookings.length;
  return {
    attempts,
    outcomes,
    confirmed,
    inferred,
    unattributed,
    refunded,
    counts: {
      ...countsBase,
      purchases,
      bookings,
      leads: leads.length,
      clicks: confirmed.filter((outcome) => outcome.kind === "click").length + inferred.filter((outcome) => outcome.kind === "click").length,
      replies: confirmed.filter((outcome) => outcome.kind === "reply").length + inferred.filter((outcome) => outcome.kind === "reply").length,
      refunds: refunded.length,
      uniqueOrderReferences: new Set(uniquePurchases.map((outcome) => outcome.reference)).size,
      uniqueBookingReferences: new Set(uniqueBookings.map((outcome) => outcome.reference)).size,
      returningCustomers: (() => {
        const counts = new Map<string, number>();
        for (const outcome of uniquePurchases) {
          counts.set(outcome.contactId, (counts.get(outcome.contactId) ?? 0) + 1);
        }
        return [...counts.values()].filter((count) => count > 1).length;
      })(),
      promoRedemptions: uniquePurchases.filter((outcome) => Boolean(outcome.promoCode)).length,
    },
    spendMinor,
    confirmedRevenueMinor,
    refundedMinor,
    balanced: categorized + otherCount === attempts.length,
  };
}

function objectiveMetric(
  state: LabState,
  filter: MetricsFilter,
  campaignId: string | undefined,
  counts: MarketingSummary["counts"],
  spendMinor: number,
): ObjectiveMetric {
  const campaign = state.campaigns.find((item) => item.id === (campaignId ?? filter.campaignId));
  const plan = campaign?.plan;
  const objective = filter.objective || plan?.objective || "Sales";
  const definition = OBJECTIVE_DEFINITIONS[objective] ?? OBJECTIVE_DEFINITIONS.Custom;
  const metric = plan?.metric || definition.label;
  const target = plan?.target ?? null;
  let actual: number | null = null;
  let unknownReason: string | null = null;
  switch (objective) {
    case "Sales":
      actual = counts.purchases;
      break;
    case "Leads":
      actual = counts.leads;
      break;
    case "Bookings":
    case "Attendance":
      actual = counts.bookings;
      break;
    case "Promotion":
      actual = counts.promoRedemptions;
      break;
    case "Retention":
      actual = counts.returningCustomers;
      break;
    case "Announcement":
      actual = counts.delivered;
      break;
    case "Audience growth":
      actual = null;
      unknownReason = "No follower insights source is connected for this simulated workspace.";
      break;
    default:
      actual = null;
      unknownReason = "No metric definition is configured for this objective.";
  }
  const costActual =
    actual && actual > 0 && actual !== counts.delivered ? Math.round(spendMinor / actual) : null;
  return {
    key: definition.key,
    objective,
    metric,
    actual,
    target,
    progress: actual != null && target && target > 0 ? Math.min(100, Math.round((actual / target) * 100)) : null,
    unit: definition.label,
    definition: definition.definition,
    denominator: definition.denominator,
    unknownReason,
    costActual,
    costLabel: definition.costLabel,
  };
}

export function buildMarketingSummary(
  state: LabState,
  zone: string,
  filter: MetricsFilter = {},
  options: { campaignId?: string } = {},
): MarketingSummary {
  const effectiveFilter = { ...filter, campaignId: filter.campaignId ?? "" };
  const campaignId = options.campaignId ?? filter.campaignId;
  const period = resolvePeriod(state, zone, effectiveFilter, campaignId);
  const deliverables = state.deliverables.filter(
    (item) =>
      deliverableMatchesFilter(state, item, {
        ...effectiveFilter,
        campaignId: campaignId ?? effectiveFilter.campaignId,
      }) && (!effectiveFilter.deliverableId || item.id === effectiveFilter.deliverableId),
  );
  const current = buildSnapshot(state, zone, period.since, period.until, deliverables);
  const previousSnapshot = buildSnapshot(state, zone, period.previousSince, period.previousUntil, deliverables);
  const objective = objectiveMetric(state, effectiveFilter, campaignId, current.counts, current.spendMinor);

  const channelKeys = [...new Set(deliverables.map((item) => item.format))] as ChannelFormat[];
  const channels = channelKeys.map((channel) => {
    const itemIds = new Set(
      deliverables.filter((item) => item.format === channel).map((item) => item.id),
    );
    const attempts = current.attempts.filter((attempt) => itemIds.has(attempt.deliverableId));
    const outcomes = current.outcomes.filter((outcome) => itemIds.has(outcome.deliverableId));
    const paid = outcomes.filter(
      (outcome) =>
        outcome.match === "Confirmed" &&
        !outcome.refunded &&
        ["purchase", "booking"].includes(outcome.kind),
    );
    return {
      channel,
      attempts: attempts.length,
      delivered: attempts.filter(completed).length,
      failed: attempts.filter((attempt) => attempt.status === "failed").length,
      spendMinor: attempts.reduce((sum, attempt) => sum + attempt.costMinor, 0),
      purchases: uniqueByReference(paid.filter((outcome) => outcome.kind === "purchase")).length,
      bookings: uniqueByReference(paid.filter((outcome) => outcome.kind === "booking")).length,
      leads: outcomes.filter((outcome) => outcome.kind === "lead" && outcome.match === "Confirmed").length,
      revenueMinor: paid.reduce((sum, outcome) => sum + outcome.amountMinor, 0),
    };
  });

  const accountMap = new Map<string, MarketingSummary["accounts"][number]>();
  for (const item of deliverables) {
    const accounts = new Set<string>();
    if (item.editorial?.account) accounts.add(item.editorial.account);
    for (const destination of item.destinations ?? []) accounts.add(destination.account || destination.label);
    if (!accounts.size) accounts.add(item.channelLabel);
    const itemAttempts = current.attempts.filter((attempt) => attempt.deliverableId === item.id);
    const itemOutcomes = current.outcomes.filter((outcome) => outcome.deliverableId === item.id);
    for (const account of accounts) {
      const row =
        accountMap.get(account) ??
        {
          account,
          attempts: 0,
          delivered: 0,
          failed: 0,
          spendMinor: 0,
          outcomes: 0,
          revenueMinor: 0,
        };
      row.attempts += itemAttempts.length;
      row.delivered += itemAttempts.filter(completed).length;
      row.failed += itemAttempts.filter((attempt) => attempt.status === "failed").length;
      row.spendMinor += itemAttempts.reduce((sum, attempt) => sum + attempt.costMinor, 0);
      row.outcomes += itemOutcomes.filter((outcome) => outcome.match !== "Unattributed").length;
      row.revenueMinor += itemOutcomes
        .filter((outcome) => outcome.match === "Confirmed" && !outcome.refunded && ["purchase", "booking"].includes(outcome.kind))
        .reduce((sum, outcome) => sum + outcome.amountMinor, 0);
      accountMap.set(account, row);
    }
  }

  const campaignIds = [...new Set(deliverables.map((item) => item.campaignId ?? "standalone"))];
  const campaigns = campaignIds.map((id) => {
    const itemIds = new Set(
      deliverables.filter((item) => (item.campaignId ?? "standalone") === id).map((item) => item.id),
    );
    const attempts = current.attempts.filter((attempt) => itemIds.has(attempt.deliverableId));
    const outcomes = current.outcomes.filter((outcome) => itemIds.has(outcome.deliverableId));
    const paid = outcomes.filter(
      (outcome) =>
        outcome.match === "Confirmed" &&
        !outcome.refunded &&
        ["purchase", "booking"].includes(outcome.kind),
    );
    return {
      campaignId: id,
      name: state.campaigns.find((campaign) => campaign.id === id)?.name ?? "Standalone content",
      attempts: attempts.length,
      delivered: attempts.filter(completed).length,
      spendMinor: attempts.reduce((sum, attempt) => sum + attempt.costMinor, 0),
      confirmedOutcomes: outcomes.filter(
        (outcome) => outcome.match === "Confirmed" && outcome.kind !== "click" && outcome.kind !== "reply",
      ).length,
      revenueMinor: paid.reduce((sum, outcome) => sum + outcome.amountMinor, 0),
    };
  });

  const variantGroups = new Map<string, Item[]>();
  for (const item of deliverables) {
    const key = item.editorial?.ideaId || item.id;
    variantGroups.set(key, [...(variantGroups.get(key) ?? []), item]);
  }
  const variants = [...variantGroups.entries()].map(([ideaId, items]) => {
    const itemIds = new Set(items.map((item) => item.id));
    const attempts = current.attempts.filter((attempt) => itemIds.has(attempt.deliverableId));
    const outcomes = current.outcomes.filter((outcome) => itemIds.has(outcome.deliverableId));
    const paid = outcomes.filter(
      (outcome) =>
        outcome.match === "Confirmed" &&
        !outcome.refunded &&
        ["purchase", "booking"].includes(outcome.kind),
    );
    return {
      ideaId,
      deliverables: items.length,
      attempts: attempts.length,
      delivered: attempts.filter(completed).length,
      confirmedOutcomes: outcomes.filter(
        (outcome) => outcome.match === "Confirmed" && outcome.kind !== "click" && outcome.kind !== "reply",
      ).length,
      revenueMinor: paid.reduce((sum, outcome) => sum + outcome.amountMinor, 0),
    };
  });

  const deliverableRows = deliverables
    .map((item) => {
      const attempts = current.attempts.filter((attempt) => attempt.deliverableId === item.id);
      const outcomes = current.outcomes.filter((outcome) => outcome.deliverableId === item.id);
      const paid = outcomes.filter(
        (outcome) =>
          outcome.match === "Confirmed" &&
          !outcome.refunded &&
          ["purchase", "booking"].includes(outcome.kind),
      );
      return {
        id: item.id,
        title: item.title,
        channel: item.channelLabel,
        campaignId: item.campaignId,
        attempts: attempts.length,
        delivered: attempts.filter(completed).length,
        failed: attempts.filter((attempt) => attempt.status === "failed").length,
        unknown: attempts.filter((attempt) => attempt.status === "unknown").length,
        held: attempts.filter((attempt) => attempt.status === "held").length,
        spendMinor: attempts.reduce((sum, attempt) => sum + attempt.costMinor, 0),
        clicks: outcomes.filter((outcome) => outcome.kind === "click" && outcome.match !== "Unattributed").length,
        replies: outcomes.filter((outcome) => outcome.kind === "reply" && outcome.match !== "Unattributed").length,
        purchases: uniqueByReference(paid.filter((outcome) => outcome.kind === "purchase")).length,
        bookings: uniqueByReference(paid.filter((outcome) => outcome.kind === "booking")).length,
        leads: outcomes.filter((outcome) => outcome.kind === "lead" && outcome.match === "Confirmed").length,
        confirmedConversions: outcomes.filter(
          (outcome) =>
            outcome.match === "Confirmed" &&
            outcome.kind !== "click" &&
            outcome.kind !== "reply",
        ).length,
        inferred: outcomes.filter((outcome) => outcome.match === "Inferred").length,
        unattributed: outcomes.filter((outcome) => outcome.match === "Unattributed").length,
        refunds: outcomes.filter((outcome) => outcome.refunded).length,
        revenueMinor: paid.reduce((sum, outcome) => sum + outcome.amountMinor, 0),
      };
    })
    .filter((row) => row.attempts > 0 || row.clicks + row.replies + row.purchases + row.bookings + row.leads > 0);

  const previousRevenue = previousSnapshot.confirmed.filter(
    (outcome) => !outcome.refunded,
  ).reduce((sum, outcome) => sum + outcome.amountMinor, 0);
  const currentMetricValue =
    objective.key === "sales"
      ? current.counts.purchases
      : objective.key === "bookings"
        ? current.counts.bookings
        : objective.key === "leads"
          ? current.counts.leads
          : objective.key === "promotion"
            ? current.counts.promoRedemptions
            : objective.key === "retention"
              ? current.counts.returningCustomers
              : objective.key === "announcement"
                ? current.counts.delivered
                : current.confirmedRevenueMinor;
  const previousMetricValue =
    objective.key === "sales"
      ? previousSnapshot.counts.purchases
      : objective.key === "bookings"
        ? previousSnapshot.counts.bookings
        : objective.key === "leads"
          ? previousSnapshot.counts.leads
          : objective.key === "promotion"
            ? previousSnapshot.counts.promoRedemptions
            : objective.key === "retention"
              ? previousSnapshot.counts.returningCustomers
              : objective.key === "announcement"
                ? previousSnapshot.counts.delivered
                : previousRevenue;
  const hasPriorData =
    previousSnapshot.attempts.length > 0 ||
    previousSnapshot.outcomes.length > 0 ||
    previousSnapshot.confirmedRevenueMinor > 0;
  const deltaPercent =
    hasPriorData && previousMetricValue > 0
      ? Math.round(((currentMetricValue - previousMetricValue) / previousMetricValue) * 100)
      : null;

  return {
    filter: effectiveFilter,
    period,
    deliverables,
    attempts: current.attempts,
    outcomes: current.outcomes,
    confirmed: current.confirmed,
    inferred: current.inferred,
    unattributed: current.unattributed,
    refunded: current.refunded,
    counts: current.counts,
    spendMinor: current.spendMinor,
    revenueMinor: current.confirmedRevenueMinor,
    confirmedRevenueMinor: current.confirmedRevenueMinor,
    refundedMinor: current.refundedMinor,
    reach: state.insightsDisconnected ? null : current.counts.delivered * 140,
    costPerLeadMinor:
      current.counts.leads > 0 ? Math.round(current.spendMinor / current.counts.leads) : null,
    costPerBookingMinor:
      current.counts.bookings > 0
        ? Math.round(current.spendMinor / current.counts.bookings)
        : null,
    costPerOrderMinor:
      current.counts.purchases > 0
        ? Math.round(current.spendMinor / current.counts.purchases)
        : null,
    objective,
    previous: {
      period: { since: period.previousSince, until: period.previousUntil },
      delivered: previousSnapshot.counts.delivered,
      spendMinor: previousSnapshot.spendMinor,
      revenueMinor: previousSnapshot.confirmedRevenueMinor,
      confirmedRevenueMinor: previousRevenue,
      purchases: previousSnapshot.counts.purchases,
      bookings: previousSnapshot.counts.bookings,
      leads: previousSnapshot.counts.leads,
      clicks: previousSnapshot.counts.clicks,
      replies: previousSnapshot.counts.replies,
    },
    comparison: {
      metric: objective.metric,
      current: currentMetricValue,
      previous: hasPriorData ? previousMetricValue : null,
      deltaPercent,
      note: hasPriorData
        ? deltaPercent == null
          ? "Prior period had no baseline for this metric"
          : `${deltaPercent >= 0 ? "+" : ""}${deltaPercent}% vs ${period.previousSince} → ${period.previousUntil}`
        : "No prior comparable data",
    },
    channels,
    accounts: [...accountMap.values()],
    campaigns,
    variants,
    deliverableRows,
    reconciliation: {
      attemptTotal: current.attempts.length,
      attemptCategories: {
        delivered: current.counts.delivered,
        failed: current.counts.failed,
        unknown: current.counts.unknown,
        held: current.counts.held,
        queued: current.counts.queued,
        accepted: current.counts.accepted,
        skipped: current.counts.skipped,
        cancelled: current.counts.cancelled,
        other: current.counts.other,
      },
      outcomeTotal: current.outcomes.length,
      outcomeCategories: {
        confirmed: current.confirmed.length,
        inferred: current.inferred.length,
        unattributed: current.unattributed.length,
      },
      balanced:
        current.balanced &&
        current.outcomes.length ===
          current.confirmed.length + current.inferred.length + current.unattributed.length,
    },
  };
}

export function summaryQueryParams(
  filter: MetricsFilter,
  scope?: string,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...filter, scope })) {
    if (value === undefined || value === "") continue;
    params.set(key, String(value));
  }
  return params;
}

export function objectiveCatalog() {
  return Object.entries(OBJECTIVE_DEFINITIONS).map(([objective, definition]) => ({
    objective,
    ...definition,
  }));
}
