import * as React from "react";
import { Link } from "react-router";
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  Clock3,
  MessageCircle,
  RefreshCw,
  Send,
  Target,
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
  LabStatCard,
  LabStatGrid,
} from "../components/lab-page";
import { dayAt } from "./lab-state";
import { money } from "./campaign-planning";
import { buildMarketingSummary, summaryQueryParams } from "./metrics";
import { useMarketingStore } from "./marketing-store";
import type { MarketingWorkspaceContext } from "./marketing-types";
import { lowStockProducts } from "./commerce";
import { useDemoStore } from "../store/demo-store";

function OverviewLink({
  href,
  className,
  children,
}: {
  href?: string;
  className?: string;
  children: React.ReactNode;
}) {
  if (!href) return <div className={className}>{children}</div>;
  return (
    <Link to={href} className={className}>
      {children}
    </Link>
  );
}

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

export function MarketingOverview({
  context,
}: {
  context?: MarketingWorkspaceContext;
}) {
  const { activeOrg } = useDemoStore();
  const {
    state,
    actor,
    workspaceTimeZone,
    insightsDisconnected,
    isLiveMode,
    liveInsightsRaw,
    livePartialErrors,
    refreshInsights,
  } = useMarketingStore();
  const [days, setDays] = React.useState("30");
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
  const insightFilter = React.useMemo(
    () => ({ from: since, to: until, timezone: zone }),
    [since, until, zone],
  );
  React.useEffect(() => {
    if (!isLiveMode) return;
    void refreshInsights(insightFilter, { silent: true });
  }, [isLiveMode, insightFilter, refreshInsights]);
  const workspaceName = context?.workspaceName ?? activeOrg.name;
  const isAgency = context?.product === "agency";
  const base = context
    ? context.campaignsHref.replace(/\/campaigns\/?$/, "")
    : "/growth";
  const campaignsHref = context?.campaignsHref ?? "/growth/campaigns";
  const contentHref = context?.contentHref ?? "/growth/content";
  const analyticsHref = context?.analyticsHref ?? "/growth/analytics";
  const settingsHref = context?.settingsHref ?? "/growth/connections";
  const contactsHref = isAgency ? undefined : "/growth/contacts";
  const salesHref = isAgency ? undefined : "/growth/sales";
  const bookingsHref = isAgency ? undefined : "/growth/bookings";
  const inboxHref = isAgency ? undefined : "/growth/inbox";
  const workspaceOverviewHref = isAgency
    ? (context?.overviewHref ?? `${base}/overview`)
    : "/growth/workspace";
  const resultsBase = `${analyticsHref}?${periodQuery}`;

  const activeCampaigns = state.campaigns.filter((campaign) =>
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
          ? `${campaignsHref}/${item.campaignId}?stage=Plan`
          : `${contentHref}?edit=${encodeURIComponent(item.id)}`,
      }));
    const gates = state.gates
      .filter((gate) => !gate.done && gate.dueLabel >= today && gate.dueLabel <= horizon)
      .map((gate) => ({
        id: `gate_${gate.id}`,
        title: gate.title,
        meta: `${gate.owner} · due ${gate.dueLabel}${gate.blocking ? " · blocking" : ""}`,
        at: `${gate.dueLabel}T23:59`,
        href: `${campaignsHref}/${gate.campaignId}?stage=Plan`,
      }));
    return [...items, ...gates].sort((left, right) => left.at.localeCompare(right.at)).slice(0, 6);
  }, [campaignsHref, contentHref, state.deliverables, state.gates, today]);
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
  const expiredConnections = state.connections.filter((connection) => connection.status !== "connected");

  const recommendations = React.useMemo(() => {
    const list: Array<{ id: string; title: string; detail: string; href: string; tone: "warning" | "info" | "success" }> = [];
    if (failures.length) {
      list.push({
        id: "recover-failures",
        title: `Recover ${failures.length} delivery ${failures.length === 1 ? "exception" : "exceptions"}`,
        detail: "Retry or reconcile only the affected destinations or recipients.",
        href: `${contentHref}?view=publish&status=failed`,
        tone: "warning",
      });
    }
    if (expiredConnections.length) {
      list.push({
        id: "reconnect-accounts",
        title: `Reconnect ${expiredConnections.length} account${expiredConnections.length === 1 ? "" : "s"}`,
        detail: expiredConnections.map((connection) => connection.name).join(", "),
        href: settingsHref,
        tone: "warning",
      });
    }
    if (pendingApprovals.length) {
      list.push({
        id: "review-approvals",
        title: `Review ${pendingApprovals.length} item${pendingApprovals.length === 1 ? "" : "s"} awaiting approval`,
        detail: "Exact versions are pinned to their current revision.",
        href: `${contentHref}?view=reviews`,
        tone: "info",
      });
    }
    if (lowStock.length) {
      list.push({
        id: "restock",
        title: `Restock ${lowStock.map((product) => product.name).join(", ")}`,
        detail: "Low stock can hold affected campaign work.",
        href: salesHref ?? analyticsHref,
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
        href: campaignsHref,
        tone: "success",
      });
    }
    return list;
  }, [
    analyticsHref,
    campaignsHref,
    contentHref,
    expiredConnections,
    failures.length,
    lowStock,
    pendingApprovals.length,
    resultsBase,
    salesHref,
    settingsHref,
    summary.counts.bookings,
    summary.counts.purchases,
    summary.spendMinor,
  ]);
  const visibleRecommendations = recommendations.filter(
    (item) => !recommendationDismissed.includes(item.id),
  );

  return (
    <LabPageLayout>
      <LabPage
        title="Marketing overview"
        description={`${workspaceName} · ${days === "7" ? "Last 7 days" : days === "30" ? "Last 30 days" : "Last 90 days"} · ${periodQuery.includes("since") ? `${since} → ${until}` : today}`}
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
            <Button variant="outline" asChild>
              <Link to={resultsBase}>
                <Target className="size-4" />
                Results
              </Link>
            </Button>
            <Button asChild>
              <Link to={`${campaignsHref}?new=1`}>
                <Send className="size-4" />
                New campaign
              </Link>
            </Button>
          </div>
        }
      >
        <LabStatGrid>
          <LabStatCard
            label="Confirmed revenue"
            value={summary.confirmedRevenueMinor ? money(summary.confirmedRevenueMinor) : "—"}
            hint={`${summary.counts.purchases} orders · ${summary.counts.refunds} refunds`}
            href={`${analyticsHref}?${periodQuery}`}
          />
          <LabStatCard
            label="Bookings"
            value={summary.counts.bookings}
            hint={`${summary.counts.leads} qualified leads`}
            href={bookingsHref ?? analyticsHref}
          />
          <LabStatCard
            label="Delivered"
            value={`${summary.counts.delivered} / ${summary.attempts.length}`}
            hint={`${summary.counts.failed} failed · ${summary.counts.unknown} unknown · ${summary.counts.held} held`}
            href={`${analyticsHref}?${periodQuery}`}
          />
          <LabStatCard
            label="Spend"
            value={summary.spendMinor ? money(summary.spendMinor) : "R0.00"}
            hint={
              summary.objective.actual != null
                ? `${summary.objective.metric}: ${summary.objective.actual} / ${summary.objective.target ?? "No target"}`
                : summary.objective.unknownReason ?? "No target"
            }
            href={`${analyticsHref}?${periodQuery}`}
          />
        </LabStatGrid>

        <section
          className="lab-glass-card space-y-3"
          aria-label="Results reconciliation"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">Period reconciliation</h2>
              <p className="text-xs text-muted-foreground">
                {since} → {until} · {zone} · same scope, period and source records as Results and
                Analytics
              </p>
            </div>
            <Link
              className="text-xs font-medium text-primary underline"
              to={resultsBase}
            >
              Open matching Results
            </Link>
          </div>
          <div className="grid gap-2 text-xs sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border p-3">
              <strong>Confirmed</strong>
              <p className="mt-1 text-muted-foreground">
                {summary.confirmed.length} outcomes · {summary.counts.purchases} orders ·{" "}
                {summary.counts.bookings} bookings
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <strong>Inferred</strong>
              <p className="mt-1 text-muted-foreground">
                {summary.inferred.length} engagement outcomes · clicks and replies, never added to
                confirmed totals
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <strong>Unattributed</strong>
              <p className="mt-1 text-muted-foreground">
                {summary.unattributed.length} outcomes outside the 7-day delivery window
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <strong>Unavailable</strong>
              <p className="mt-1 text-muted-foreground">
                {[
                  insightsDisconnected ? "Platform insights disconnected" : "",
                  summary.objective.unknownReason ?? "",
                ]
                  .filter(Boolean)
                  .join(" · ") || "None recorded"}
              </p>
            </div>
          </div>
          {isLiveMode && (
            <div
              className="space-y-2 rounded-lg border bg-secondary/15 p-3 text-xs"
              aria-label="Live insights reconciliation"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>Reconciled delivery &amp; outcomes</strong>
                {liveInsightsRaw ? (
                  <span className="text-muted-foreground">
                    {liveInsightsRaw.availability === "available" ? "Available" : "Unavailable"} ·{" "}
                    {liveInsightsRaw.stale ? "Stale" : "Current"} ·{" "}
                    {liveInsightsRaw.period.from.slice(0, 10)} →{" "}
                    {liveInsightsRaw.period.to.slice(0, 10)} {liveInsightsRaw.period.timezone}
                  </span>
                ) : livePartialErrors.some((entry) => entry.startsWith("Marketing insights")) ? (
                  <span className="text-amber-700 dark:text-amber-300">Unavailable</span>
                ) : (
                  <span className="text-muted-foreground">No data loaded</span>
                )}
              </div>
              {liveInsightsRaw ? (
                <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Accepted</span>
                    <strong>{liveInsightsRaw.totals.accepted}</strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Confirmed delivery</span>
                    <strong>{liveInsightsRaw.totals.confirmedDelivery}</strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Failed · Held · Unknown</span>
                    <strong>
                      {liveInsightsRaw.totals.failed} · {liveInsightsRaw.totals.held} ·{" "}
                      {liveInsightsRaw.totals.unknown}
                    </strong>
                  </div>
                  <div className="rounded-md border bg-background/60 p-2">
                    <span className="block text-muted-foreground">Confirmed revenue</span>
                    <strong>{money(liveInsightsRaw.totals.confirmedRevenueMinor)}</strong>
                    <span className="block text-muted-foreground">
                      Inferred {money(liveInsightsRaw.totals.inferredRevenueMinor)} excluded
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-muted-foreground">
                  {livePartialErrors.find((entry) => entry.startsWith("Marketing insights")) ??
                    "No insights loaded for this period."}
                </p>
              )}
              {liveInsightsRaw?.stale && (
                <p className="text-amber-700 dark:text-amber-300">
                  Some delivery work is held or uncertain; metrics may change after reconciliation.
                </p>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {summary.comparison.metric}: {summary.comparison.current} current ·{" "}
            {summary.comparison.previous == null
              ? "No prior comparable data"
              : summary.comparison.previous + " previous"}{" "}
            · {summary.comparison.note}
          </p>
        </section>

        <div className="grid gap-3 @min-[900px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section className="lab-glass-card space-y-3" aria-label="Active campaigns">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold">Active campaigns</h2>
                <p className="text-xs text-muted-foreground">
                  {activeCampaigns.length} campaign{activeCampaigns.length === 1 ? "" : "s"} in flight
                </p>
              </div>
              <Button variant="link" size="sm" asChild>
                <Link to={campaignsHref}>View all</Link>
              </Button>
            </header>
            {activeCampaigns.length === 0 ? (
              <p className="text-sm text-muted-foreground">No campaigns yet.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {activeCampaigns.slice(0, 5).map((campaign) => {
                  const campaignSummary = buildMarketingSummary(
                    state,
                    zone,
                    { campaignId: campaign.id, since, until },
                    { campaignId: campaign.id },
                  );
                  const statusLabel = campaign.cancelled
                    ? "Cancelled"
                    : campaign.status === "ongoing"
                      ? "Active"
                      : campaign.status;
                  return (
                    <div
                      key={campaign.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`${campaignsHref}/${campaign.id}?stage=Overview`}
                          className="font-medium text-foreground hover:text-[var(--kt-accent)]"
                        >
                          {campaign.name}
                        </Link>
                        <p className="mt-0.5 text-muted-foreground">
                          Owner {campaign.plan?.owner ?? "You"} · {campaignSummary.objective.metric}{" "}
                          {campaignSummary.objective.actual ?? "Unknown"}
                          {campaignSummary.objective.target != null
                            ? ` / ${campaignSummary.objective.target}`
                            : ""}
                          {campaignSummary.period.until
                            ? ` · until ${campaign.plan?.end || campaignSummary.period.until}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <LabPill
                          tone={
                            campaign.status === "paused"
                              ? "warning"
                              : campaign.status === "ongoing"
                                ? "success"
                                : campaign.status === "completed"
                                  ? "neutral"
                                  : "info"
                          }
                        >
                          {statusLabel}
                        </LabPill>
                        <Link
                          className="underline"
                          to={`${analyticsHref}?${summaryQueryParams({ campaignId: campaign.id, since, until }).toString()}`}
                        >
                          Results
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-3" aria-label="Recommendations">
            <h2 className="text-sm font-semibold">Recommendations</h2>
            {visibleRecommendations.length === 0 ? (
              <p className="text-xs text-muted-foreground">All recommendations dismissed.</p>
            ) : (
              <div className="space-y-2">
                {visibleRecommendations.map((item) => (
                  <div key={item.id} className="rounded-lg border p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <strong className="text-foreground">{item.title}</strong>
                        <p className="mt-1 text-muted-foreground">{item.detail}</p>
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
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <Link to={item.href} className="font-medium text-primary underline">
                        Open
                      </Link>
                      {item.id !== "on-track" && (
                        <Button
                          size="sm"
                          variant="ghost"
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

        <div className="grid gap-3 @min-[900px]:grid-cols-3">
          <section className="lab-glass-card space-y-2" aria-label="Today's publishing">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Today’s publishing</h2>
              <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={`${contentHref}?view=publish`}>
                Queue
              </Link>
            </header>
            <p className="text-xs text-muted-foreground">{today} · {zone}</p>
            {scheduledToday.length === 0 ? (
              <p className="text-xs text-muted-foreground">Nothing scheduled today.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {scheduledToday.slice(0, 6).map((item) => {
                  const attempts = state.delivery.attempts.filter(
                    (attempt) => attempt.deliverableId === item.id,
                  );
                  const done = attempts.filter((attempt) =>
                    ["delivered", "published", "completed", "exported", "manual"].includes(attempt.status),
                  ).length;
                  return (
                    <Link
                      key={item.id}
                      to={
                        item.campaignId
                          ? `${campaignsHref}/${item.campaignId}?stage=Launch&item=${encodeURIComponent(item.id)}`
                          : `${contentHref}?view=publish&item=${encodeURIComponent(item.id)}`
                      }
                      className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{item.title}</span>
                        <span className="block text-muted-foreground">
                          {item.channelLabel} · {item.scheduledTime || "—"}
                        </span>
                      </span>
                      <span className="text-right">
                        <span className="block">{item.status.replaceAll("_", " ")}</span>
                        <span className="text-muted-foreground">
                          {done}/{attempts.length || 0} done
                        </span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Upcoming deadlines">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Upcoming deadlines</h2>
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
                    className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block text-muted-foreground">{item.meta}</span>
                    </span>
                    <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                  </Link>
                ))}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Approvals">
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Approvals</h2>
              <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={`${contentHref}?view=reviews`}>
                Review queue
              </Link>
            </header>
            {pendingApprovals.length === 0 ? (
              <p className="text-xs text-muted-foreground">No approvals pending.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {pendingApprovals.slice(0, 6).map((item) => (
                  <Link
                    key={item.id}
                    to={`${contentHref}?view=reviews&item=${encodeURIComponent(item.id)}`}
                    className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{item.title}</span>
                      <span className="block text-muted-foreground">
                        v{item.version} · {item.channelLabel} · {item.owner}
                      </span>
                    </span>
                    <LabPill tone={item.status === "changes_requested" ? "danger" : "warning"}>
                      {item.status === "changes_requested" ? "Changes requested" : "Needs review"}
                    </LabPill>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </div>

        <div className="grid gap-3 @min-[900px]:grid-cols-2">
          <section className="lab-glass-card space-y-2" aria-label="Delivery failures">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Failures & held work</h2>
              <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={`${contentHref}?view=publish&status=failed`}>
                Open queue
              </Link>
            </header>
            {failures.length === 0 ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <CheckCircle2 className="size-4 text-[var(--kt-green)]" /> No failed or held attempts in this period.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {failures.slice(0, 6).map((attempt) => {
                  const item = state.deliverables.find((entry) => entry.id === attempt.deliverableId);
                  return (
                    <Link
                      key={attempt.id}
                      to={
                        item?.campaignId
                          ? `${campaignsHref}/${item.campaignId}?stage=Launch&item=${encodeURIComponent(attempt.deliverableId)}&attempt=${encodeURIComponent(attempt.id)}`
                          : `${contentHref}?view=publish&item=${encodeURIComponent(attempt.deliverableId)}&attempt=${encodeURIComponent(attempt.id)}`
                      }
                      className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {item?.title ?? "Content"} · {attempt.destination}
                        </span>
                        <span className="block text-muted-foreground">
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

          <section className="lab-glass-card space-y-2" aria-label="Replies">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Replies</h2>
              {inboxHref ? (
                <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={inboxHref}>
                  Open inbox
                </Link>
              ) : null}
            </header>
            {replies.length === 0 ? (
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <MessageCircle className="size-4" /> No campaign replies recorded in this period.
              </p>
            ) : (
              <div className="divide-y rounded-lg border">
                {replies.map((reply) => {
                  const contact = state.delivery.contacts.find((entry) => entry.id === reply.contactId);
                  const assignment = state.inboxAssignments.find((entry) => entry.outcomeId === reply.id);
                  return (
                    <OverviewLink
                      key={reply.id}
                      href={inboxHref ? `${inboxHref}?conversation=reply_${reply.id}` : undefined}
                      className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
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
                    </OverviewLink>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <div className="grid gap-3 @min-[900px]:grid-cols-2">
          <section className="lab-glass-card space-y-2" aria-label="Sales">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Sales</h2>
              {salesHref ? (
                <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={salesHref}>
                  All orders
                </Link>
              ) : null}
            </header>
            {latestOrders.length === 0 ? (
              <p className="text-xs text-muted-foreground">No orders yet.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {latestOrders.map((order) => (
                  <OverviewLink
                    key={order.id}
                    href={salesHref ? `${salesHref}?order=${encodeURIComponent(order.id)}` : undefined}
                    className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {order.reference} ·{" "}
                        {state.products.find((product) => product.id === order.productId)?.name ??
                          "Unassigned product"}
                      </span>
                      <span className="block text-muted-foreground">
                        {state.delivery.contacts.find((contact) => contact.id === order.contactId)?.name ??
                          "Removed contact"}
                        {order.promoCode ? ` · ${order.promoCode}` : ""}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-medium">{money(order.amountMinor)}</span>
                      <span className="text-muted-foreground">
                        {order.status === "refunded" ? "Refunded" : "Paid"}
                      </span>
                    </span>
                  </OverviewLink>
                ))}
              </div>
            )}
          </section>

          <section className="lab-glass-card space-y-2" aria-label="Bookings">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Bookings</h2>
              {bookingsHref ? (
                <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={bookingsHref}>
                  All bookings
                </Link>
              ) : null}
            </header>
            {bookingOutcomes.length === 0 ? (
              <p className="text-xs text-muted-foreground">No campaign bookings yet.</p>
            ) : (
              <div className="divide-y rounded-lg border">
                {bookingOutcomes.map((booking) => {
                  const contact = state.delivery.contacts.find((entry) => entry.id === booking.contactId);
                  return (
                    <OverviewLink
                      key={booking.id}
                      href={bookingsHref ? `${bookingsHref}?outcome=${booking.id}` : undefined}
                      className="flex items-center justify-between gap-2 p-2.5 text-xs hover:bg-secondary/40"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {contact?.name ?? "Removed contact"} · {booking.reference || "Booking"}
                        </span>
                        <span className="block text-muted-foreground">
                          {state.deliverables.find((item) => item.id === booking.deliverableId)?.title ??
                            "Content"}
                        </span>
                      </span>
                      <LabPill tone="success">Confirmed</LabPill>
                    </OverviewLink>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <section className="lab-glass-card space-y-2" aria-label="Workspace details">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Workspace</h2>
            <Link className="text-[11px] text-muted-foreground hover:text-foreground" to={resultsBase}>
              Open full results <ChevronRight className="inline size-3.5" />
            </Link>
          </div>
          <div className="grid gap-2 text-xs sm:grid-cols-4">
            <OverviewLink className="rounded-lg border p-3 hover:bg-secondary/40" href={campaignsHref}>
              <span className="block text-muted-foreground">Campaigns</span>
              <strong className="text-lg">{state.campaigns.length}</strong>
            </OverviewLink>
            <OverviewLink className="rounded-lg border p-3 hover:bg-secondary/40" href={contactsHref}>
              <span className="block text-muted-foreground">Contacts</span>
              <strong className="text-lg">{state.delivery.contacts.length}</strong>
            </OverviewLink>
            <OverviewLink className="rounded-lg border p-3 hover:bg-secondary/40" href={salesHref}>
              <span className="block text-muted-foreground">Products</span>
              <strong className="text-lg">{state.products.length}</strong>
            </OverviewLink>
            <OverviewLink className="rounded-lg border p-3 hover:bg-secondary/40" href={settingsHref}>
              <span className="block text-muted-foreground">Connections</span>
              <strong className="text-lg">
                {state.connections.filter((connection) => connection.status === "connected").length}/
                {state.connections.length}
              </strong>
            </OverviewLink>
          </div>
          {actor === "client" || actor === "reviewer" ? (
            <p className="text-xs text-muted-foreground">Review access only.</p>
          ) : null}
          {insightsDisconnected && (
            <p className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300">
              <AlertTriangle className="size-3.5" /> Insights are disconnected; reach is unknown while delivery receipts remain available.
            </p>
          )}
          <p className="text-[11px] text-muted-foreground">
            Overview uses the same observations as Campaign results and export.{" "}
            <Link className="underline" to={workspaceOverviewHref}>
              <RefreshCw className="mr-1 inline size-3" /> Workspace links are grouped above.
            </Link>
          </p>
        </section>
      </LabPage>
    </LabPageLayout>
  );
}
