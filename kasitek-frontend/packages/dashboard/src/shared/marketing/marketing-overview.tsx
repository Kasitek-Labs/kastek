import * as React from "react";
import { Link } from "react-router";
import {
  Cable,
  CalendarDays,
  CheckCircle2,
  Clock3,
  FileText,
  MessageCircle,
  Send,
} from "@/shared/icons";
import { Button } from "@kasitek-labs/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import {
  LabPage,
  LabPageLayout,
  LabPill,
} from "../components/lab-page";
import {
  ActivityChart,
  Donut,
  MiniChart,
} from "../components/overview-visuals";
import { useDemoStore } from "../store/demo-store";
import { dayAt } from "./lab-state";
import { money } from "./campaign-planning";
import { lowStockProducts } from "./commerce";
import { CHANNEL_META, CAMPAIGN_STATUS_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { buildMarketingSummary, summaryQueryParams } from "./metrics";
import type { ChannelFormat } from "./marketing-types";

function dayOffset(day: string, delta: number) {
  const parsed = Date.parse(day + "T00:00:00Z");
  if (!Number.isFinite(parsed)) return day;
  return new Date(parsed + delta * 86_400_000).toISOString().slice(0, 10);
}

function formatTime(ms: number, zone: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  }).format(ms);
}

const statusColors: Record<string, string> = {
  Ongoing: "var(--brand)",
  Scheduled: "#8b5cf6",
  Planning: "#14b8a6",
  Completed: "#c2902f",
  Paused: "#94a3b8",
};

export function MarketingOverview() {
  const { activeOrg } = useDemoStore();
  const { state, actor, workspaceTimeZone, insightsDisconnected } = useMarketingStore();
  const [days, setDays] = React.useState("30");
  const [activityKey, setActivityKey] = React.useState("scheduled");
  const [recommendationDismissed, setRecommendationDismissed] = React.useState<string[]>([]);
  const zone = workspaceTimeZone;
  const today = dayAt(state.now, zone);
  const until = today;
  const since = dayOffset(today, -(Number(days) - 1));
  const summary = buildMarketingSummary(state, zone, {
    campaignId: "",
    since,
    until,
  });
  const periodQuery = summaryQueryParams({ since, until }).toString();
  const resultsBase = `/growth/analytics?${periodQuery}`;
  const canEdit = actor === "owner" || actor === "editor";

  const activeCampaigns = state.campaigns.filter(
    (campaign) =>
      !campaign.cancelled &&
      ["ongoing", "scheduled", "planning", "paused"].includes(campaign.status),
  );
  const scheduledToday = state.deliverables
    .filter(
      (item) =>
        item.scheduledDate === today &&
        item.status !== "draft" &&
        item.status !== "published",
    )
    .sort((left, right) => left.scheduledTime.localeCompare(right.scheduledTime));
  const plannedContent = state.deliverables.filter(
    (item) => item.scheduledDate && !["published", "live"].includes(item.status),
  );
  const upcomingDeadlines = React.useMemo(() => {
    const horizon = dayOffset(today, 7);
    const items = state.deliverables
      .filter(
        (item) =>
          item.scheduledDate > today &&
          item.scheduledDate <= horizon &&
          !["published", "live"].includes(item.status),
      )
      .map((item) => ({
        id: `deliv_${item.id}`,
        title: item.title,
        meta: `${item.channelLabel} · ${item.scheduledDate} ${item.scheduledTime}`,
        at: `${item.scheduledDate}T${item.scheduledTime || "00:00"}`,
        href: item.campaignId
          ? `/growth/campaigns/${item.campaignId}?stage=Plan`
          : `/growth/content?edit=${encodeURIComponent(item.id)}`,
      }));
    const gates = state.gates
      .filter((gate) => !gate.done && gate.dueLabel >= today && gate.dueLabel <= horizon)
      .map((gate) => ({
        id: `gate_${gate.id}`,
        title: gate.title,
        meta: `${gate.owner} · due ${gate.dueLabel}${gate.blocking ? " · blocking" : ""}`,
        at: `${gate.dueLabel}T23:59`,
        href: `/growth/campaigns/${gate.campaignId}?stage=Plan`,
      }));
    return [...items, ...gates].sort((left, right) => left.at.localeCompare(right.at)).slice(0, 6);
  }, [state.deliverables, state.gates, today]);
  const pendingApprovals = state.deliverables.filter((item) =>
    ["needs_review", "changes_requested"].includes(item.status),
  );
  const failures = summary.attempts.filter((attempt) =>
    ["failed", "unknown", "held"].includes(attempt.status),
  );
  const replies = state.outcomes
    .filter((outcome) => outcome.kind === "reply")
    .sort((left, right) => right.at - left.at)
    .slice(0, 6);
  const latestOrders = state.orders.slice(0, 5);
  const bookingOutcomes = state.outcomes
    .filter((outcome) => outcome.kind === "booking")
    .sort((left, right) => right.at - left.at)
    .slice(0, 5);
  const lowStock = lowStockProducts(state);
  const expiredConnections = state.connections.filter(
    (connection) => connection.status !== "connected",
  );

  const rangeDays = React.useMemo(
    () => Array.from({ length: Number(days) }, (_, index) => dayOffset(since, index)),
    [days, since],
  );
  const activitySeries: Record<string, number[]> = {
    scheduled: rangeDays.map(
      (day) => state.deliverables.filter((item) => item.scheduledDate === day).length,
    ),
    delivered: rangeDays.map(
      (day) =>
        summary.attempts.filter(
          (attempt) =>
            ["delivered", "published", "completed", "exported", "manual"].includes(
              attempt.status,
            ) && dayAt(attempt.at || attempt.due, zone) === day,
        ).length,
    ),
    outcomes: rangeDays.map(
      (day) => summary.confirmed.filter((outcome) => dayAt(outcome.at, zone) === day).length,
    ),
    replies: rangeDays.map(
      (day) =>
        state.outcomes.filter(
          (outcome) => outcome.kind === "reply" && dayAt(outcome.at, zone) === day,
        ).length,
    ),
  };
  const activityOptions = [
    { key: "scheduled", label: "Scheduled content", series: activitySeries.scheduled },
    { key: "delivered", label: "Delivered", series: activitySeries.delivered },
    { key: "outcomes", label: "Confirmed outcomes", series: activitySeries.outcomes },
    { key: "replies", label: "Replies", series: activitySeries.replies },
  ];
  const selectedActivity =
    activityOptions.find((option) => option.key === activityKey) ?? activityOptions[0]!;

  const statusMix = [
    {
      label: "Ongoing",
      value: state.campaigns.filter((campaign) => campaign.status === "ongoing" && !campaign.cancelled).length,
    },
    {
      label: "Scheduled",
      value: state.campaigns.filter((campaign) => campaign.status === "scheduled" && !campaign.cancelled).length,
    },
    {
      label: "Planning",
      value: state.campaigns.filter((campaign) => campaign.status === "planning" && !campaign.cancelled).length,
    },
    {
      label: "Completed",
      value: state.campaigns.filter((campaign) => campaign.status === "completed" && !campaign.cancelled).length,
    },
    {
      label: "Paused",
      value: state.campaigns.filter(
        (campaign) => campaign.status === "paused" || campaign.cancelled,
      ).length,
    },
  ];
  const channelCounts = Object.entries(
    state.deliverables.reduce<Partial<Record<ChannelFormat, number>>>((counts, item) => {
      counts[item.format] = (counts[item.format] ?? 0) + 1;
      return counts;
    }, {}),
  )
    .map(([channel, value]) => ({
      label: CHANNEL_META[channel as ChannelFormat].shortLabel,
      value: value ?? 0,
    }))
    .sort((left, right) => right.value - left.value)
    .slice(0, 4);
  const channelMax = Math.max(1, ...channelCounts.map((row) => row.value));

  const needsAttention = [
    {
      icon: FileText,
      title: "Pending approvals",
      count: pendingApprovals.length,
      href: "/growth/content?view=reviews",
      action: "Review",
    },
    {
      icon: Send,
      title: "Delivery issues",
      count: failures.length,
      href: "/growth/content?view=publish&status=failed",
      action: "Recover",
    },
    {
      icon: Cable,
      title: "Connection issues",
      count: expiredConnections.length,
      href: "/growth/connections",
      action: "Review",
    },
    {
      icon: MessageCircle,
      title: "Low stock products",
      count: lowStock.length,
      href: "/growth/sales",
      action: "Review",
    },
  ];

  const recommendations = React.useMemo(() => {
    const list: Array<{
      id: string;
      title: string;
      detail: string;
      href: string;
      tone: "warning" | "info" | "success";
    }> = [];
    if (failures.length) {
      list.push({
        id: "recover-failures",
        title: `Recover ${failures.length} delivery ${failures.length === 1 ? "exception" : "exceptions"}`,
        detail: "Retry or reconcile only the affected destinations or recipients.",
        href: `/growth/content?view=publish&status=failed`,
        tone: "warning",
      });
    }
    if (expiredConnections.length) {
      list.push({
        id: "reconnect-accounts",
        title: `Reconnect ${expiredConnections.length} account${expiredConnections.length === 1 ? "" : "s"}`,
        detail: expiredConnections.map((connection) => connection.name).join(", "),
        href: "/growth/connections",
        tone: "warning",
      });
    }
    if (pendingApprovals.length) {
      list.push({
        id: "review-approvals",
        title: `Review ${pendingApprovals.length} item${pendingApprovals.length === 1 ? "" : "s"} awaiting approval`,
        detail: "Exact versions stay pinned to their current revision.",
        href: `/growth/content?view=reviews`,
        tone: "info",
      });
    }
    if (lowStock.length) {
      list.push({
        id: "restock",
        title: `Restock ${lowStock.map((product) => product.name).join(", ")}`,
        detail: "Low stock can hold affected campaign work.",
        href: "/growth/sales",
        tone: "warning",
      });
    }
    if (summary.spendMinor > 0 && summary.counts.purchases + summary.counts.bookings === 0) {
      list.push({
        id: "spend-no-conversion",
        title: "Spend recorded with no confirmed conversions",
        detail: "Check the audience, offer and landing readiness before increasing spend.",
        href: resultsBase,
        tone: "info",
      });
    }
    if (!list.length) {
      list.push({
        id: "on-track",
        title: "No urgent action",
        detail: "Delivery, approvals and stock are clear for the selected period.",
        href: "/growth/campaigns",
        tone: "success",
      });
    }
    return list;
  }, [
    expiredConnections,
    failures.length,
    lowStock,
    pendingApprovals.length,
    resultsBase,
    summary.counts.bookings,
    summary.counts.purchases,
    summary.spendMinor,
  ]);
  const visibleRecommendations = recommendations.filter(
    (item) => !recommendationDismissed.includes(item.id),
  );
  const openItems =
    pendingApprovals.length +
    failures.length +
    expiredConnections.length +
    lowStock.length;
  const statusCounts = {
    ongoing: statusMix[0]!.value,
    scheduled: statusMix[1]!.value,
  };

  const kpis = [
    {
      label: "Active campaigns",
      value: String(activeCampaigns.length),
      delta: `${statusCounts.ongoing} active · ${statusCounts.scheduled} scheduled`,
      kind: "line" as const,
      href: "/growth/campaigns",
    },
    {
      label: "Planned content",
      value: String(plannedContent.length),
      delta: `${scheduledToday.length} today`,
      kind: "dots" as const,
      href: "/growth/content?view=calendar",
    },
    {
      label: "Confirmed revenue",
      value: summary.confirmedRevenueMinor ? money(summary.confirmedRevenueMinor) : "R0",
      delta: `${summary.counts.bookings} bookings · ${summary.counts.purchases} orders`,
      kind: "wave" as const,
      href: resultsBase,
    },
    {
      label: "Needs attention",
      value: String(openItems),
      delta: `${pendingApprovals.length} approvals · ${failures.length} delivery issues`,
      kind: "bars" as const,
      href: "/growth/content?view=reviews",
    },
  ];

  return (
    <LabPageLayout>
      <LabPage
        title="Marketing overview"
        description={`${activeOrg.name} · Marketing · last ${days} days`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select value={days} onValueChange={setDays}>
              <SelectTrigger className="h-9 w-40" aria-label="Overview date range">
                <CalendarDays className="size-4" />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="7">Last 7 days</SelectItem>
                <SelectItem value="30">Last 30 days</SelectItem>
                <SelectItem value="90">Last 90 days</SelectItem>
              </SelectContent>
            </Select>
            <Link
              to={resultsBase}
              className="lab-glass-btn inline-flex h-9 items-center rounded-md px-3 text-xs font-medium text-[var(--brand)]"
            >
              Results
            </Link>
          </div>
        }
      >
        <div className="lab-kpi-grid">
          {kpis.map((kpi) => (
            <Link key={kpi.label} to={kpi.href} className="lab-glass-card">
              <h3>{kpi.label}</h3>
              <span className="kpi-value">{kpi.value}</span>
              <span className="kpi-delta">{kpi.delta}</span>
              <MiniChart kind={kpi.kind} />
            </Link>
          ))}
        </div>

        <div className="lab-overview-cards lab-overview-row-main">
          <section className="lab-glass-card">
            <header className="flex flex-wrap items-center justify-between gap-3">
              <h3>Marketing activity</h3>
              <Select value={activityKey} onValueChange={setActivityKey}>
                <SelectTrigger className="h-8 w-48 text-xs" aria-label="Marketing activity metric">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {activityOptions.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </header>
            <div className="mt-3">
              <ActivityChart
                series={selectedActivity.series}
                format="count"
                ariaLabel="Marketing activity trend"
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  {since} → {until} · {selectedActivity.label}
                </span>
                <Link
                  to={resultsBase}
                  className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                >
                  View results
                </Link>
              </div>
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Needs attention</h3>
            <div>
              {needsAttention.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="flex min-h-[56px] items-center gap-3 border-b border-[var(--lab-line)] py-2.5 last:border-0"
                  >
                    <span className="lab-glass-chip grid size-8 shrink-0 place-items-center rounded-full text-[var(--brand)]">
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0 flex-1 text-[13px] font-medium">
                      {item.title}
                    </span>
                    <span className="text-base font-semibold tabular-nums">{item.count}</span>
                    <Link
                      to={item.href}
                      className="lab-glass-btn inline-flex min-h-7 shrink-0 items-center rounded-md px-2 text-[11px] text-[var(--brand)]"
                    >
                      {item.action}
                    </Link>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        <div className="lab-overview-cards lab-overview-row-three">
          <section className="lab-glass-card">
            <h3>Top channels</h3>
            <div className="mt-3 space-y-2.5">
              {channelCounts.length ? (
                channelCounts.map((row) => (
                  <div key={row.label}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--ink-2)]">{row.label}</span>
                      <span className="font-semibold tabular-nums">{row.value}</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[var(--lab-line)]">
                      <div
                        className="h-full rounded-full bg-[var(--brand)]"
                        style={{
                          width: `${Math.max(4, Math.round((row.value / channelMax) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-muted-foreground">No content yet.</p>
              )}
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Campaign mix</h3>
            <div className="mt-3 flex items-center gap-4">
              <Donut
                segments={statusMix.map((row) => ({
                  value: row.value,
                  color: statusColors[row.label] ?? "var(--brand)",
                }))}
              />
              <div className="space-y-1.5 text-xs">
                {statusMix.map((row) => (
                  <div key={row.label} className="flex items-center gap-2">
                    <span
                      className="size-2 rounded-full"
                      style={{ background: statusColors[row.label] }}
                    />
                    <span className="text-[var(--ink-2)]">{row.label}</span>
                    <strong className="ml-auto tabular-nums">{row.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="lab-glass-card">
            <h3>Workspace</h3>
            <div className="mt-2">
              {[
                {
                  label: "Active campaigns",
                  value: activeCampaigns.length,
                  href: "/growth/campaigns",
                },
                {
                  label: "Library templates",
                  value: state.library.templates.length,
                  href: "/growth/templates",
                },
                {
                  label: "Connected accounts",
                  value: `${state.connections.filter((connection) => connection.status === "connected").length}/${state.connections.length}`,
                  href: "/growth/connections",
                },
                {
                  label: "Contacts",
                  value: state.delivery.contacts.length,
                  href: "/growth/contacts",
                },
              ].map((row) => (
                <Link
                  key={row.label}
                  to={row.href}
                  className="flex min-h-[44px] items-center justify-between gap-4 border-b border-[var(--lab-line)] text-[13px] text-[var(--ink-2)] last:border-0 hover:text-foreground"
                >
                  <span>{row.label}</span>
                  <strong className="text-base font-semibold text-foreground tabular-nums">
                    {row.value}
                  </strong>
                </Link>
              ))}
            </div>
          </section>
        </div>

        <div className="lab-overview-cards lab-overview-row-three">
          <section className="lab-glass-card space-y-2" aria-label="Today's publishing">
            <header className="flex items-center justify-between gap-2">
              <h3>Today’s publishing</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/content?view=publish"
              >
                Queue
              </Link>
            </header>
            <p className="text-[11px] text-muted-foreground">
              {today} · {zone}
            </p>
            {scheduledToday.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing scheduled today.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {scheduledToday.slice(0, 5).map((item) => {
                  const attempts = state.delivery.attempts.filter(
                    (attempt) => attempt.deliverableId === item.id,
                  );
                  const done = attempts.filter((attempt) =>
                    ["delivered", "published", "completed", "exported", "manual"].includes(
                      attempt.status,
                    ),
                  ).length;
                  return (
                    <Link
                      key={item.id}
                      to={
                        item.campaignId
                          ? `/growth/campaigns/${item.campaignId}?stage=Launch&item=${encodeURIComponent(item.id)}`
                          : `/growth/content?view=publish&item=${encodeURIComponent(item.id)}`
                      }
                      className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.title}</span>
                        <span className="block text-muted-foreground">
                          {item.channelLabel} · {item.scheduledTime || "—"}
                        </span>
                      </span>
                      <span className="shrink-0 text-right text-muted-foreground">
                        {done}/{attempts.length || 0}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Upcoming deadlines">
            <header className="flex items-center justify-between gap-2">
              <h3>Upcoming deadlines</h3>
              <Clock3 className="size-4 text-muted-foreground" />
            </header>
            {upcomingDeadlines.length === 0 ? (
              <p className="text-xs text-muted-foreground">No deadlines in the next 7 days.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {upcomingDeadlines.map((item) => (
                  <Link
                    key={item.id}
                    to={item.href}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block truncate text-muted-foreground">{item.meta}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Approvals">
            <header className="flex items-center justify-between gap-2">
              <h3>Approvals</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/content?view=reviews"
              >
                Review queue
              </Link>
            </header>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-muted-foreground">No approvals pending.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {pendingApprovals.slice(0, 5).map((item) => (
                  <Link
                    key={item.id}
                    to={`/growth/content?view=reviews&item=${encodeURIComponent(item.id)}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block text-muted-foreground">
                        v{item.version} · {item.owner}
                      </span>
                    </span>
                    <LabPill tone={item.status === "changes_requested" ? "danger" : "warning"}>
                      {item.status === "changes_requested" ? "Changes" : "Review"}
                    </LabPill>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="lab-overview-cards lab-overview-row-main">
          <section className="lab-glass-card space-y-2" aria-label="Delivery failures">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h3>Failures &amp; held work</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/content?view=publish&status=failed"
              >
                Open queue
              </Link>
            </header>
            {failures.length === 0 ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="size-4 text-[var(--success)]" /> No failed or held attempts
                in this period.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {failures.slice(0, 6).map((attempt) => {
                  const item = state.deliverables.find(
                    (entry) => entry.id === attempt.deliverableId,
                  );
                  return (
                    <Link
                      key={attempt.id}
                      to={
                        item?.campaignId
                          ? `/growth/campaigns/${item.campaignId}?stage=Launch&item=${encodeURIComponent(attempt.deliverableId)}&attempt=${encodeURIComponent(attempt.id)}`
                          : `/growth/content?view=publish&item=${encodeURIComponent(attempt.deliverableId)}&attempt=${encodeURIComponent(attempt.id)}`
                      }
                      className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {item?.title ?? "Content"} · {attempt.destination}
                        </span>
                        <span className="block truncate text-muted-foreground">
                          {attempt.history.at(-1)?.reason ?? attempt.status}
                        </span>
                      </span>
                      <LabPill tone="danger">{attempt.status}</LabPill>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Recommendations">
            <h3>Recommendations</h3>
            {visibleRecommendations.length === 0 ? (
              <p className="text-xs text-muted-foreground">All recommendations dismissed.</p>
            ) : (
              <div className="divide-y">
                {visibleRecommendations.map((item) => (
                  <div key={item.id} className="py-2.5 first:pt-0 last:pb-0">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <strong className="block text-xs font-medium text-foreground">
                          {item.title}
                        </strong>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">{item.detail}</p>
                      </div>
                      <LabPill
                        tone={
                          item.tone === "warning"
                            ? "warning"
                            : item.tone === "success"
                              ? "success"
                              : "info"
                        }
                      >
                        {item.tone === "warning" ? "Action" : item.tone === "success" ? "Clear" : "Review"}
                      </LabPill>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-xs">
                      <Link to={item.href} className="text-[var(--brand)] hover:underline">
                        Open
                      </Link>
                      {canEdit && item.id !== "on-track" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-[11px]"
                          onClick={() =>
                            setRecommendationDismissed((current) => [...current, item.id])
                          }
                        >
                          Dismiss
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="lab-overview-cards lab-overview-row-three">
          <section className="lab-glass-card space-y-2" aria-label="Replies">
            <header className="flex items-center justify-between gap-2">
              <h3>Replies</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/inbox"
              >
                Open inbox
              </Link>
            </header>
            {replies.length === 0 ? (
              <p className="text-xs text-muted-foreground">No replies in this period.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {replies.slice(0, 5).map((reply) => {
                  const contact = state.delivery.contacts.find(
                    (entry) => entry.id === reply.contactId,
                  );
                  const assignment = state.inboxAssignments.find(
                    (entry) => entry.outcomeId === reply.id,
                  );
                  return (
                    <Link
                      key={reply.id}
                      to={`/growth/inbox?conversation=reply_${reply.id}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {contact?.name ?? "Removed contact"}
                        </span>
                        <span className="block truncate text-muted-foreground">
                          {reply.note || reply.reference || "Reply"} ·{" "}
                          {assignment?.assignedTo ?? "Unassigned"}
                        </span>
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {formatTime(reply.at, zone)}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Sales">
            <header className="flex items-center justify-between gap-2">
              <h3>Sales</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/sales"
              >
                All orders
              </Link>
            </header>
            {latestOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground">No orders yet.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {latestOrders.map((order) => (
                  <Link
                    key={order.id}
                    to={`/growth/sales?order=${encodeURIComponent(order.id)}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{order.reference}</span>
                      <span className="block truncate text-muted-foreground">
                        {state.delivery.contacts.find(
                          (contact) => contact.id === order.contactId,
                        )?.name ?? "Removed contact"}
                        {order.promoCode ? ` · ${order.promoCode}` : ""}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium">{money(order.amountMinor)}</span>
                      <span className="text-muted-foreground">
                        {order.status === "refunded" ? "Refunded" : "Paid"}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Bookings">
            <header className="flex items-center justify-between gap-2">
              <h3>Bookings</h3>
              <Link
                className="text-[11px] text-muted-foreground hover:text-foreground"
                to="/growth/bookings"
              >
                All bookings
              </Link>
            </header>
            {bookingOutcomes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No campaign bookings yet.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {bookingOutcomes.slice(0, 5).map((booking) => {
                  const contact = state.delivery.contacts.find(
                    (entry) => entry.id === booking.contactId,
                  );
                  return (
                    <Link
                      key={booking.id}
                      to={`/growth/bookings?outcome=${booking.id}`}
                      className="flex items-center justify-between gap-2 px-2.5 py-2 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {contact?.name ?? "Removed contact"} ·{" "}
                          {booking.reference || "Booking"}
                        </span>
                        <span className="block truncate text-muted-foreground">
                          {state.deliverables.find(
                            (item) => item.id === booking.deliverableId,
                          )?.title ?? "Content"}
                        </span>
                      </span>
                      <LabPill tone="success">Confirmed</LabPill>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="lab-overview-cards">
          <section className="lab-glass-card">
            <header className="flex items-center justify-between gap-2">
              <h3>Active campaigns</h3>
              <Link
                to="/growth/campaigns"
                className="text-[11px] text-muted-foreground hover:text-foreground"
              >
                View all
              </Link>
            </header>
            <div className="lab-data-table-wrap mt-2">
              <table className="lab-data-table min-w-[520px]">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Owner</th>
                    <th>Content</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {state.campaigns.slice(0, 5).map((campaign) => {
                    const items = state.deliverables.filter(
                      (item) => item.campaignId === campaign.id,
                    );
                    const meta = CAMPAIGN_STATUS_META[campaign.status];
                    return (
                      <tr key={campaign.id}>
                        <td>
                          <Link
                            to={`/growth/campaigns/${campaign.id}?stage=Overview`}
                            className="lab-cell-title hover:text-[var(--brand)]"
                          >
                            {campaign.name}
                          </Link>
                        </td>
                        <td className="text-xs text-muted-foreground">
                          {campaign.plan?.owner ?? "You"}
                        </td>
                        <td className="lab-cell-num">{items.length}</td>
                        <td>
                          <LabPill tone={campaign.cancelled ? "neutral" : meta.tone}>
                            {campaign.cancelled ? "Cancelled" : meta.label}
                          </LabPill>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {insightsDisconnected && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                Insights are disconnected; reach is unknown while delivery receipts stay available.
              </p>
            )}
          </section>
        </div>
      </LabPage>
    </LabPageLayout>
  );
}
