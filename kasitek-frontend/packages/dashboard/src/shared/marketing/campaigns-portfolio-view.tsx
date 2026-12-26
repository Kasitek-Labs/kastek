import * as React from "react";
import {
  AlertTriangle,
  BookOpen,
  CalendarRange,
  CheckCircle2,
  ChevronRight,
  Columns3,
  Layers,
  List,
  Plus,
  RefreshCw,
  Sparkles,
} from "@/shared/icons";
import { Link, useNavigate, useSearchParams } from "react-router";

import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
import { CampaignBriefDialog, fieldStyle } from "./campaign-brief";
import "./marketing-layout.css";
import { campaignSummary, planFor } from "./campaign-planning";
import { Input } from "@kasitek-labs/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { toast } from "sonner";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import { BrandIcon, BRAND_LABEL } from "@/shared/components/brand-icon";
import {
  LabDetailSheet,
  LabPage,
  LabPageLayout,
  LabStatCard,
  LabStatGrid,
  LabPill,
} from "@/shared/components/lab-page";
import {
  CAMPAIGN_MODE_LABEL,
  CAMPAIGN_STATUS_META,
  CHANNEL_META,
  STATUS_META,
} from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { ChannelFormatIcon, channelToneClass } from "./shared-composer";
import type {
  CampaignMode,
  CampaignPlaybook,
  CampaignStatus,
  MarketingCampaign,
  MarketingWorkspaceContext,
} from "./marketing-types";

type PortfolioTab = "Overview" | CampaignStatus | "Playbooks";
type StatusTone = "neutral" | "info" | "success" | "warning" | "danger";

const EMPTY_SELECT_VALUE = "__empty__";

function PortfolioPill({
  tone = "neutral",
  children,
}: {
  tone?: StatusTone;
  children: React.ReactNode;
}) {
  const kit = useDesignPilotKit();
  return kit ? (
    <kit.Badge tone={tone}>{children}</kit.Badge>
  ) : (
    <LabPill tone={tone}>{children}</LabPill>
  );
}

function StatusLabel({
  tone,
  children,
}: {
  tone?: StatusTone;
  children: React.ReactNode;
}) {
  const kit = useDesignPilotKit();
  if (kit) return <kit.Badge tone={tone ?? "neutral"}>{children}</kit.Badge>;
  return (
    <span className="lab-status-dot" data-tone={tone}>
      {children}
    </span>
  );
}

function SurfaceCard({
  className = "",
  children,
  ...props
}: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Card {...props} className={className}>
        {children}
      </kit.Card>
    );
  }
  return (
    <div {...props} className={"lab-glass-card " + className}>
      {children}
    </div>
  );
}

const PORTFOLIO_TABS: { key: PortfolioTab; label: string }[] = [
  { key: "Overview", label: "All" },
  { key: "ongoing", label: "Active" },
  { key: "scheduled", label: "Scheduled" },
  { key: "planning", label: "Planning" },
  { key: "paused", label: "Paused" },
  { key: "completed", label: "Completed" },
  { key: "Playbooks", label: "Playbooks" },
];

const BOARD_COLUMNS: { status: CampaignStatus; label: string }[] = [
  { status: "ongoing", label: "Active" },
  { status: "scheduled", label: "Scheduled" },
  { status: "planning", label: "Planning" },
  { status: "paused", label: "Paused" },
  { status: "completed", label: "Completed" },
];

export function CampaignsPortfolioView({ context }: { context: MarketingWorkspaceContext }) {
  const navigate = useNavigate();
  const kit = useDesignPilotKit();
  const { prompt } = useConfirmationDialog();
  const { campaigns, deliverables, gates, schedules, playbooks, setActiveCampaignId, actor, scopeKey } =
    useMarketingStore();

  const [params, setParams] = useSearchParams();
  const tab = PORTFOLIO_TABS.find((t) => t.key === params.get("status"))?.key ?? "Overview";
  function setParam(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }
  const canEdit = actor === "owner" || actor === "editor";
  const [newCampaignOpen, setNewCampaignOpen] = React.useState(
    params.get("new") === "1" || params.has("duplicate"),
  );
  const [selectedPlaybook, setSelectedPlaybook] = React.useState<CampaignPlaybook>();
  const viewsKey = "kasitek-lab:campaign-views:" + scopeKey;
  const [savedViews, setSavedViews] = React.useState<Array<{ name: string; query: string }>>(
    () => {
      try {
        const raw = localStorage.getItem(viewsKey);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed)
          ? parsed.filter((entry) => entry && typeof entry.name === "string" && typeof entry.query === "string")
          : [];
      } catch {
        return [];
      }
    },
  );
  function persistViews(next: Array<{ name: string; query: string }>) {
    setSavedViews(next);
    try {
      localStorage.setItem(viewsKey, JSON.stringify(next));
    } catch {
      // Saved views are best effort when storage is unavailable.
    }
  }
  async function saveView() {
    // Read the committed URL so a tab/filter navigation that has not rendered
    // yet still saves the view the user is looking at.
    const current =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search)
        : new URLSearchParams(params);
    for (const key of ["new", "duplicate", "template", "resume"]) current.delete(key);
    const query = current.toString();
    const name = await prompt({
      title: "Save campaign view",
      label: "View name",
      defaultValue: "My campaign view",
      confirmLabel: "Save view",
    });
    if (!name?.trim()) return;
    const trimmed = name.trim();
    const next = [
      ...savedViews.filter((entry) => entry.name !== trimmed),
      { name: trimmed, query },
    ];
    persistViews(next);
    toast.success("Saved view · " + trimmed);
  }
  const modeFilter = params.get("mode") || "all";
  const owner = params.get("owner");
  const channel = params.get("channel");
  const durationFilter = params.get("duration") || "all";
  const objectiveFilter = params.get("objective") || "";
  const query = params.get("q") ?? "";
  const from = params.get("from");
  const to = params.get("to");
  const returnParams = new URLSearchParams(params);
  for (const key of ["new", "duplicate", "template"]) returnParams.delete(key);
  function closeDialog() {
    setNewCampaignOpen(false);
    setSelectedPlaybook(undefined);
    setParams(returnParams, { replace: true });
  }
  function summary(c: MarketingCampaign) {
    return campaignSummary(
      c,
      deliverables.filter((d) => d.campaignId === c.id),
      gates.filter((g) => g.campaignId === c.id),
    );
  }

  const [viewMode, setViewMode] = React.useState<"list" | "board" | "roadmap">("list");

  const [overlayAlwaysOn, setOverlayAlwaysOn] = React.useState(true);
  const [schedulesOpen, setSchedulesOpen] = React.useState(false);

  const ongoingCampaigns = campaigns.filter((c) => c.status === "ongoing");
  const upcomingCampaigns = campaigns.filter((c) => ["scheduled", "planning"].includes(c.status));
  const totalPendingReviews = deliverables.filter(
    (d) => d.campaignId && ["needs_review", "changes_requested"].includes(d.status),
  ).length;
  const openLaunchGates = gates.filter(
    (g) => g.blocking && !g.done && g.category !== "rollback",
  ).length;
  const activeSchedules = schedules.filter((s) => s.active);
  const dueSoonSchedules = activeSchedules.filter((s) => s.dueSoon);
  const alwaysOnContent = deliverables.filter(
    (d) => d.campaignId === null && d.scheduledDate && d.status === "scheduled",
  );

  const collisionDates = React.useMemo(() => {
    const campDates = new Set(
      deliverables
        .filter((d) => d.campaignId && d.status === "scheduled")
        .map((d) => d.scheduledDate),
    );
    return new Set(
      alwaysOnContent.filter((d) => campDates.has(d.scheduledDate)).map((d) => d.scheduledDate),
    );
  }, [deliverables, alwaysOnContent]);

  const visibleCampaigns = React.useMemo(() => {
    return campaigns.filter((item) => {
      if (tab !== "Overview" && tab !== "Playbooks" && item.status !== tab) return false;
      if (modeFilter !== "all" && item.mode !== modeFilter) return false;
      if (query && !item.name.toLowerCase().includes(query.toLowerCase().trim())) return false;
      if (owner && planFor(item).owner !== owner) return false;
      if (channel && !item.channels.some((f) => f === channel)) return false;
      const dur = item.duration ?? (item.mode === "ongoing" ? "open" : "fixed");
      if (durationFilter !== "all" && dur !== durationFilter) return false;
      if (objectiveFilter && planFor(item).objective !== objectiveFilter) return false;
      if (from || to) {
        const dates = deliverables
          .filter((d) => d.campaignId === item.id && d.scheduledDate)
          .map((d) => d.scheduledDate)
          .sort();
        const start = item.plan?.start || dates[0] || item.plan?.end;
        const end = item.plan?.end || dates.at(-1) || start;
        if (!start || !end || (from && end < from) || (to && start > to)) return false;
      }
      return true;
    });
  }, [campaigns, tab, modeFilter, query, owner, channel, durationFilter, objectiveFilter, from, to, deliverables]);

  function openCampaign(campaign: MarketingCampaign) {
    setActiveCampaignId(campaign.id);
    const query = new URLSearchParams(returnParams);
    if (campaign.setupComplete === false) query.set("resume", "1");
    navigate(
      `${context.campaignsHref}/${campaign.id}${query.size ? "?" + query.toString() : ""}`,
    );
  }

  function getRowSummary(campaign: MarketingCampaign) {
    const itemDeliverables = deliverables.filter((d) => d.campaignId === campaign.id);
    const pendingItems = itemDeliverables.filter((d) =>
      ["needs_review", "changes_requested"].includes(d.status),
    ).length;
    const blockingGatesLeft = gates.filter(
      (g) => g.campaignId === campaign.id && g.blocking && !g.done && g.category !== "rollback",
    ).length;
    return { itemDeliverables, pendingItems, blockingGatesLeft };
  }

  function renderTableRow(campaign: MarketingCampaign) {
    const { pendingItems, blockingGatesLeft } = getRowSummary(campaign);
    const statusMeta = CAMPAIGN_STATUS_META[campaign.status];
    const showModeSublabel = campaign.mode !== "ongoing";

    return (
      <div
        key={campaign.id}
        role="button"
        tabIndex={0}
        onClick={() => openCampaign(campaign)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            openCampaign(campaign);
          }
        }}
        className="group grid cursor-pointer grid-cols-2 @min-[590px]:grid-cols-[minmax(0,1fr)_116px_96px_32px] items-center gap-x-3 gap-y-2 border-b px-[var(--lab-section-x)] py-3.5 last:border-b-0 transition-colors hover:bg-muted/45 focus-visible:bg-muted/45 focus-visible:outline-none @min-[900px]:grid-cols-[minmax(0,1.9fr)_130px_116px_180px_106px_32px]"
      >
        {/* Campaign + 1 crisp next-action line */}
        <div className="col-span-full min-w-0 @min-[590px]:col-auto">
          <div className="truncate text-sm font-semibold text-foreground group-hover:text-primary">
            {campaign.name}
          </div>
          <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
            {summary(campaign).next} · {summary(campaign).progress}
          </div>
        </div>

        {/* Lifecycle status dot + duration sublabel */}
        <div className="flex flex-wrap items-center gap-1.5 @min-[590px]:@max-[900px]:col-start-1 @min-[590px]:@max-[900px]:row-start-2 @min-[900px]:block">
          <StatusLabel tone={campaign.cancelled ? "neutral" : statusMeta.tone}>
            {campaign.cancelled ? "Cancelled" : statusMeta.label}
          </StatusLabel>
          <div className="text-xs text-muted-foreground @min-[900px]:mt-0.5 @min-[900px]:pl-3.5">
            {(campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open"
              ? "Open-ended"
              : "Fixed window"}
            {showModeSublabel ? " · " + CAMPAIGN_MODE_LABEL[campaign.mode] : ""}
          </div>
        </div>

        {/* Channel mix — brand marks with format glyphs for owned channels */}
        <div className="flex flex-wrap items-center justify-end gap-1 @min-[590px]:@max-[900px]:col-start-2 @min-[590px]:@max-[900px]:row-start-2 @min-[900px]:justify-start">
          {(
            campaign.channelMarks ??
            campaign.channels.map((format) => ({ kind: "format" as const, format }))
          )
            .slice(0, 5)
            .map((mark, index) =>
              mark.kind === "brand" ? (
                <span
                  key={`brand-${mark.brand}-${index}`}
                  title={BRAND_LABEL[mark.brand]}
                  className="inline-flex size-5 shrink-0 items-center justify-center"
                >
                  <BrandIcon brand={mark.brand} className="size-4" />
                </span>
              ) : (
                <span
                  key={`format-${mark.format}-${index}`}
                  title={CHANNEL_META[mark.format].label}
                  className={`inline-flex size-5 shrink-0 items-center justify-center rounded-md ${channelToneClass(mark.format)}`}
                >
                  <ChannelFormatIcon format={mark.format} className="size-3.5" />
                </span>
              ),
            )}
        </div>

        {/* Key metric / pacing — tabular-nums right aligned on desktop */}
        <div className="col-span-full tabular-nums @min-[590px]:col-span-2 @min-[590px]:text-right @min-[900px]:col-auto">
          {campaign.liveStats ? (
            <div>
              <div className="text-[13px] font-semibold text-foreground">
                {campaign.liveStats.primaryMetricValue}{" "}
                <span className="font-normal text-muted-foreground">
                  {campaign.liveStats.primaryMetricLabel.replace(" (30d)", "")}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 @min-[590px]:justify-end">
                <span className="text-xs font-medium text-muted-foreground">
                  {campaign.liveStats.pacingPercent}% of {campaign.liveStats.monthlyBudgetCap}
                </span>
                <span className="h-1.5 w-12 overflow-hidden rounded-full bg-muted">
                  <span
                    className="block h-full rounded-full bg-primary"
                    style={{ width: `${campaign.liveStats.pacingPercent}%` }}
                  />
                </span>
              </div>
            </div>
          ) : campaign.results ? (
            <div>
              <div className="text-[13px] font-semibold text-foreground">
                {campaign.results.revenue}
              </div>
              <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                {campaign.results.roas} ROAS · {campaign.results.orders} orders
              </div>
            </div>
          ) : (
            <div>
              <div className="text-[13px] font-semibold text-foreground">
                {campaign.brief.budgetTotal}
              </div>
              <div className="mt-0.5 text-xs font-medium text-muted-foreground">
                {campaign.dateRange}
              </div>
            </div>
          )}
        </div>

        {/* Attention — pills ONLY for genuine alerts */}
        <div className="flex items-center gap-1.5 @min-[590px]:justify-end">
          {pendingItems > 0 ? (
            <PortfolioPill tone="warning">{pendingItems} to review</PortfolioPill>
          ) : blockingGatesLeft > 0 ? (
            <PortfolioPill tone="neutral">{blockingGatesLeft} gates</PortfolioPill>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          )}
        </div>

        {/* Quiet hover action + chevron */}
        <div className="flex items-center justify-end gap-1 @min-[590px]:@max-[900px]:col-start-4 @min-[590px]:@max-[900px]:row-span-2 @min-[590px]:@max-[900px]:row-start-1">
          <ChevronRight className="size-4 text-muted-foreground/70" />{" "}
        </div>
      </div>
    );
  }

  function tabCount(item: (typeof PORTFOLIO_TABS)[number]) {
    return item.key === "Overview"
      ? campaigns.length
      : item.key === "Playbooks"
        ? playbooks.length
        : campaigns.filter((c) => c.status === item.key).length;
  }

  const tabBody = tab === "Playbooks" ? (
          <div className="lab-section-grid md:grid-cols-2">
            {playbooks.map((playbook) => (
              <SurfaceCard key={playbook.id} className="flex flex-col justify-between">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                      <BookOpen className="size-4 text-primary" />
                      {playbook.name}
                    </span>
                    <StatusLabel tone={playbook.mode === "ongoing" ? "success" : "neutral"}>
                      {CAMPAIGN_MODE_LABEL[playbook.mode]}
                    </StatusLabel>
                  </div>
                  <p className="mt-2 text-[13px] leading-5 text-muted-foreground">
                    {playbook.summary}
                  </p>
                  <div className="mt-3 flex items-center gap-2 text-muted-foreground">
                    {playbook.channels.map((ch) => (
                      <span
                        key={ch}
                        title={CHANNEL_META[ch].label}
                        className="inline-flex size-6 items-center justify-center rounded-md bg-muted/70 text-foreground/80"
                      >
                        <ChannelFormatIcon format={ch} className="size-3.5" />
                      </span>
                    ))}
                    <span className="ml-1 text-xs font-medium text-muted-foreground">
                      {playbook.duration}
                    </span>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3.5 text-xs font-medium text-muted-foreground">
                  <span>
                    {playbook.mode === "ongoing"
                      ? "Recurring schedules · Live pacing"
                      : `${playbook.phaseCount} phase${playbook.phaseCount === 1 ? "" : "s"} · ${playbook.gateCount} gates`}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedPlaybook(playbook);

                      setNewCampaignOpen(true);
                    }}
                  >
                    <Sparkles className="size-3.5" />
                    Use playbook
                  </Button>
                </div>
              </SurfaceCard>
            ))}
          </div>
        ) : (
          <>
            {tab === "Overview" ? (
              kit ? (
                <kit.Grid columns={4} minColumnWidth="10rem" gap="sm">
                  {[
                    {
                      label: "Active campaigns",
                      value: ongoingCampaigns.length,
                      hint: `${activeSchedules.length} schedules`,
                    },
                    {
                      label: "Upcoming",
                      value: upcomingCampaigns.length,
                      hint: "Scheduled and planning",
                    },
                    {
                      label: "Needs attention",
                      value: totalPendingReviews + openLaunchGates,
                      hint: `${totalPendingReviews} review · ${openLaunchGates} gates`,
                    },
                    {
                      label: "Completed",
                      value: campaigns.filter((c) => c.status === "completed").length,
                      hint: "View analytics",
                      href: context.analyticsHref,
                    },
                  ].map((stat) => {
                    const content = (
                      <>
                        <kit.Text
                          variant="muted"
                          style={{
                            display: "block",
                            fontSize: "var(--kt-caption)",
                            fontWeight: 550,
                          }}
                        >
                          {stat.label}
                        </kit.Text>
                        <p
                          style={{
                            marginTop: 4,
                            fontSize: "var(--kt-heading-2)",
                            fontWeight: 600,
                            lineHeight: 1.2,
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {stat.value}
                        </p>
                        <kit.Text
                          variant="muted"
                          style={{
                            display: "block",
                            marginTop: 2,
                            fontSize: "var(--kt-caption)",
                          }}
                        >
                          {stat.hint}
                        </kit.Text>
                      </>
                    );
                    return stat.href ? (
                      <Link
                        key={stat.label}
                        to={stat.href}
                        className="kt-card kasitek-pilot-stat-link block text-inherit no-underline"
                      >
                        {content}
                      </Link>
                    ) : (
                      <kit.Card key={stat.label}>{content}</kit.Card>
                    );
                  })}
                </kit.Grid>
              ) : (
                <LabStatGrid>
                  <LabStatCard
                    label="Active campaigns"
                    value={ongoingCampaigns.length}
                    hint={`${activeSchedules.length} schedules`}
                  />
                  <LabStatCard
                    label="Upcoming"
                    value={upcomingCampaigns.length}
                    hint="Scheduled and planning"
                  />
                  <LabStatCard
                    label="Needs attention"
                    value={totalPendingReviews + openLaunchGates}
                    hint={`${totalPendingReviews} review · ${openLaunchGates} gates`}
                  />
                  <LabStatCard
                    label="Completed"
                    value={campaigns.filter((c) => c.status === "completed").length}
                    hint="View analytics"
                    href={context.analyticsHref}
                  />
                </LabStatGrid>
              )
            ) : null}

            {/* Quiet 1-line recurring schedules strip (opens drawer instead of permanent right sidebar) */}
            {activeSchedules.length > 0 ? (
              <div className="lab-section @container flex flex-wrap items-center justify-between gap-2 px-[var(--lab-section-x)] py-3 text-[13px]">
                <div className="flex min-w-0 flex-[1_1_245px] items-center gap-2 text-foreground">
                  <RefreshCw className="size-3.5 shrink-0 text-primary" />
                  <span className="font-medium @min-[540px]:shrink-0">
                    {dueSoonSchedules.length > 0
                      ? `${dueSoonSchedules.length} recurring schedule${dueSoonSchedules.length === 1 ? "" : "s"} due soon`
                      : `${activeSchedules.length} active recurring schedules`}
                  </span>
                  {dueSoonSchedules[0] ? (
                    <span className="hidden truncate text-muted-foreground @min-[540px]:inline">
                      · Next: {dueSoonSchedules[0].title} ({dueSoonSchedules[0].nextRunLabel})
                    </span>
                  ) : null}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setSchedulesOpen(true)}>
                  View schedules ({activeSchedules.length})
                </Button>
              </div>
            ) : null}

            <section className="lab-section @container overflow-hidden" aria-label="Campaigns">
              {kit ? (
                <div className="kasitek-pilot-toolbar kasitek-campaign-toolbar flex flex-wrap items-center gap-2 border-b px-[var(--lab-section-x)] py-3">
                  <div className="kasitek-campaign-toolbar-search min-w-48 flex-1">
                    <kit.SearchField
                      aria-label="Search campaigns"
                      placeholder="Search campaigns"
                      size="sm"
                      value={query}
                      onChange={(value) => setParam("q", value)}
                      onClear={() => setParam("q", "")}
                    />
                  </div>
                  <Select
                    value={owner || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("owner", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      aria-label="Filter by owner"
                      size="sm"
                      className="w-36 max-w-full"
                    >
                      <SelectValue placeholder="All owners" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All owners</SelectItem>
                      {[...new Set(campaigns.map((c) => planFor(c).owner))].map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={channel || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("channel", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      aria-label="Filter by channel"
                      size="sm"
                      className="w-36 max-w-full"
                    >
                      <SelectValue placeholder="All channels" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All channels</SelectItem>
                      {Object.entries(CHANNEL_META).map(([key, info]) => (
                        <SelectItem key={key} value={key}>
                          {info.shortLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={durationFilter}
                    onValueChange={(value) =>
                      setParam("duration", value === "all" ? "" : value)
                    }
                  >
                    <SelectTrigger
                      aria-label="Filter by duration"
                      size="sm"
                      className="w-36 max-w-full"
                    >
                      <SelectValue placeholder="All durations" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All durations</SelectItem>
                      <SelectItem value="open">Open-ended</SelectItem>
                      <SelectItem value="fixed">Fixed window</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={objectiveFilter || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("objective", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      aria-label="Filter by objective"
                      size="sm"
                      className="w-40 max-w-full"
                    >
                      <SelectValue placeholder="All objectives" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All objectives</SelectItem>
                      {[...new Set(campaigns.map((c) => planFor(c).objective))].map((obj) => (
                        <SelectItem key={obj} value={obj}>
                          {obj}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <kit.DateRangePicker
                    aria-label="Filter by date range"
                    placeholder="Date range"
                    clearable
                    className="w-48 max-w-full"
                    value={{
                      start: from ? kit.parseDateInput(from) : null,
                      end: to ? kit.parseDateInput(to) : null,
                    }}
                    onChange={({ start, end }) => {
                      const next = new URLSearchParams(params);
                      if (start) next.set("from", kit.toISODate(start));
                      else next.delete("from");
                      if (end) next.set("to", kit.toISODate(end));
                      else next.delete("to");
                      setParams(next, { replace: true });
                    }}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setParams({}, { replace: true })}
                  >
                    Clear
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => void saveView()}>
                    Save view
                  </Button>
                  {savedViews.length ? (
                    <Select
                      value={EMPTY_SELECT_VALUE}
                      onValueChange={(value) => {
                        if (value === EMPTY_SELECT_VALUE) return;
                        const view = savedViews.find((entry) => entry.name === value);
                        if (view) setParams(new URLSearchParams(view.query), { replace: true });
                      }}
                    >
                      <SelectTrigger
                        aria-label="Saved campaign views"
                        size="sm"
                        className="w-40 max-w-full"
                      >
                        <SelectValue placeholder="Saved views" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_SELECT_VALUE}>Saved views</SelectItem>
                        {savedViews.map((view) => (
                          <SelectItem key={view.name} value={view.name}>
                            {view.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
              ) : (
                <div className="flex flex-wrap items-end gap-2 border-b px-[var(--lab-section-x)] py-3">
                  <Input
                    className="min-w-36 flex-1"
                    aria-label="Search campaigns"
                    placeholder="Search campaigns"
                    type="search"
                    value={query}
                    onChange={(e) => setParam("q", e.target.value)}
                  />
                  <Select
                    value={owner || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("owner", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      className={fieldStyle + " max-w-40"}
                      aria-label="Filter by owner"
                    >
                      <SelectValue placeholder="All owners" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All owners</SelectItem>
                      {[...new Set(campaigns.map((c) => planFor(c).owner))].map((o) => (
                        <SelectItem key={o} value={o}>
                          {o}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={channel || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("channel", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      className={fieldStyle + " max-w-44"}
                      aria-label="Filter by channel"
                    >
                      <SelectValue placeholder="All channels" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All channels</SelectItem>
                      {Object.entries(CHANNEL_META).map(([key, info]) => (
                        <SelectItem key={key} value={key}>
                          {info.shortLabel}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={durationFilter}
                    onValueChange={(value) =>
                      setParam("duration", value === "all" ? "" : value)
                    }
                  >
                    <SelectTrigger
                      className={fieldStyle + " max-w-40"}
                      aria-label="Filter by duration"
                    >
                      <SelectValue placeholder="All durations" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All durations</SelectItem>
                      <SelectItem value="open">Open-ended</SelectItem>
                      <SelectItem value="fixed">Fixed window</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select
                    value={objectiveFilter || EMPTY_SELECT_VALUE}
                    onValueChange={(value) =>
                      setParam("objective", value === EMPTY_SELECT_VALUE ? "" : value)
                    }
                  >
                    <SelectTrigger
                      className={fieldStyle + " max-w-40"}
                      aria-label="Filter by objective"
                    >
                      <SelectValue placeholder="All objectives" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={EMPTY_SELECT_VALUE}>All objectives</SelectItem>
                      {[...new Set(campaigns.map((c) => planFor(c).objective))].map((obj) => (
                        <SelectItem key={obj} value={obj}>
                          {obj}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <label className="text-xs">
                    From
                    <Input
                      type="date"
                      className="w-36"
                      value={from ?? ""}
                      onChange={(e) => setParam("from", e.target.value)}
                    />
                  </label>
                  <label className="text-xs">
                    To
                    <Input
                      type="date"
                      className="w-36"
                      value={to ?? ""}
                      onChange={(e) => setParam("to", e.target.value)}
                    />
                  </label>
                  <Button size="sm" variant="ghost" onClick={() => setParams({}, { replace: true })}>
                    Clear
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => void saveView()}>
                    Save view
                  </Button>
                  {savedViews.length ? (
                    <Select
                      value={EMPTY_SELECT_VALUE}
                      onValueChange={(value) => {
                        if (value === EMPTY_SELECT_VALUE) return;
                        const view = savedViews.find((entry) => entry.name === value);
                        if (view)
                          setParams(new URLSearchParams(view.query), { replace: true });
                      }}
                    >
                      <SelectTrigger
                        aria-label="Saved campaign views"
                        className={fieldStyle + " max-w-44"}
                      >
                        <SelectValue placeholder="Saved views" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={EMPTY_SELECT_VALUE}>Saved views</SelectItem>
                        {savedViews.map((view) => (
                          <SelectItem key={view.name} value={view.name}>
                            {view.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-[var(--lab-section-x)] py-3">
                <div className="flex items-center gap-2">
                  <label className="sr-only" htmlFor="campaign-type-filter">
                    Filter by campaign type
                  </label>
                  <Select
                    value={modeFilter}
                    onValueChange={(value) => setParam("mode", value)}
                  >
                    <SelectTrigger
                      id="campaign-type-filter"
                      aria-label="Filter by campaign type"
                      size="sm"
                      className="w-44 max-w-full"
                    >
                      <SelectValue placeholder="All types" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All types</SelectItem>
                      <SelectItem value="ongoing">Open-ended programme</SelectItem>
                      <SelectItem value="multi_phase">Phased launch</SelectItem>
                      <SelectItem value="quick_send">Quick promotion</SelectItem>
                    </SelectContent>
                  </Select>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {visibleCampaigns.length} campaign{visibleCampaigns.length === 1 ? "" : "s"}
                  </span>
                </div>

                {tab === "Overview" ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {viewMode === "roadmap" ? (
                      <label
                        className={
                          "inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground " +
                          (kit ? "" : "rounded-md border bg-background px-2.5 py-1")
                        }
                      >
                        <Checkbox
                          checked={overlayAlwaysOn}
                          onCheckedChange={(checked) => setOverlayAlwaysOn(checked === true)}
                        />
                        Overlay Content
                      </label>
                    ) : null}
                    {kit ? (
                      <kit.SegmentedControl<"list" | "board" | "roadmap">
                        label="Campaign view"
                        size="sm"
                        value={viewMode}
                        onChange={(value) => setViewMode(value)}
                        options={[
                          {
                            value: "list",
                            label: "List",
                            icon: <List className="size-3.5" />,
                          },
                          {
                            value: "board",
                            label: "Board",
                            icon: <Columns3 className="size-3.5" />,
                          },
                          {
                            value: "roadmap",
                            label: "Roadmap",
                            icon: <CalendarRange className="size-3.5" />,
                          },
                        ]}
                      />
                    ) : (
                      <div className="flex max-w-full flex-wrap items-center gap-0.5 rounded-md border bg-background p-0.5">
                        {(
                          [
                            { key: "list", label: "List", icon: List },
                            { key: "board", label: "Board", icon: Columns3 },
                            { key: "roadmap", label: "Roadmap", icon: CalendarRange },
                          ] as const
                        ).map((opt) => {
                          const Icon = opt.icon;
                          return (
                            <Button
                              key={opt.key}
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setViewMode(opt.key)}
                              className={`h-auto gap-1.5 rounded px-2 py-1.5 text-xs font-medium transition-colors ${
                                viewMode === opt.key
                                  ? "bg-muted text-foreground hover:bg-muted hover:text-foreground"
                                  : "text-muted-foreground hover:bg-transparent hover:text-foreground"
                              }`}
                            >
                              <Icon className="size-3.5" />
                              {opt.label}
                            </Button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>

              {/* OVERVIEW: BOARD VIEW */}
              {tab === "Overview" && viewMode === "board" ? (
                <div className="lab-section-grid p-4 @lg:grid-cols-2 @min-[1060px]:grid-cols-5">
                  {BOARD_COLUMNS.map((col) => {
                    const colItems = visibleCampaigns.filter((c) => c.status === col.status);
                    const columnBody = (
                      <>
                        <div className="flex items-center justify-between pb-2.5">
                          <StatusLabel tone={CAMPAIGN_STATUS_META[col.status].tone}>
                            {col.label}
                          </StatusLabel>
                          <span className="text-xs font-medium text-muted-foreground tabular-nums">
                            {colItems.length}
                          </span>
                        </div>
                        <div className="space-y-2.5">
                          {colItems.map((item) => {
                            const cardContent = (
                              <>
                                <span className="block text-[13px] font-semibold text-foreground">
                                  {item.name}
                                </span>
                                <span className="mt-1 block text-xs leading-4 text-muted-foreground">
                                  {summary(item).next}
                                </span>
                                <span className="mt-3 flex items-center justify-between text-xs font-medium text-muted-foreground tabular-nums">
                                  <span>{item.brief.budgetTotal}</span>
                                  <span>{item.channels.length} ch</span>
                                </span>
                              </>
                            );
                            return kit ? (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => openCampaign(item)}
                                className="kt-card kasitek-pilot-board-card block w-full text-left"
                              >
                                {cardContent}
                              </button>
                            ) : (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => openCampaign(item)}
                                className="w-full rounded-lg border bg-background p-3.5 text-left transition-colors hover:border-primary/45"
                              >
                                {cardContent}
                              </button>
                            );
                          })}
                          {colItems.length === 0 ? (
                            <div className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                              None
                            </div>
                          ) : null}
                        </div>
                      </>
                    );
                    return kit ? (
                      <kit.Card
                        key={col.status}
                        className="flex flex-col"
                        style={{ padding: 12, background: "var(--kt-bg)" }}
                      >
                        {columnBody}
                      </kit.Card>
                    ) : (
                      <div
                        key={col.status}
                        className="flex flex-col rounded-xl border bg-muted/25 p-3"
                      >
                        {columnBody}
                      </div>
                    );
                  })}
                </div>
              ) : tab === "Overview" && viewMode === "roadmap" ? (
                /* OVERVIEW: ROADMAP VIEW */
                <div className="lab-section-stack p-2 sm:p-4">
                  {overlayAlwaysOn && collisionDates.size > 0 ? (
                    kit ? (
                      <kit.Callout
                        tone="warning"
                        className="flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2.5 text-foreground">
                          <AlertTriangle className="size-4 shrink-0" />
                          <span>Content and campaign posts share {collisionDates.size} dates.</span>
                        </div>
                        <Link
                          to={context.contentHref}
                          className="text-xs font-semibold text-foreground underline hover:opacity-80"
                        >
                          Open Content →
                        </Link>
                      </kit.Callout>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-[13px]">
                        <div className="flex items-center gap-2.5 text-foreground">
                          <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                          <span>Content and campaign posts share {collisionDates.size} dates.</span>
                        </div>
                        <Link
                          to={context.contentHref}
                          className="text-xs font-semibold text-foreground underline hover:opacity-80"
                        >
                          Open Content →
                        </Link>
                      </div>
                    )
                  ) : null}

                  <div className="overflow-hidden rounded-xl border">
                    <div className="hidden grid-cols-[minmax(0,1.9fr)_130px_116px_180px_106px_32px] items-center gap-3 border-b bg-muted/35 px-[var(--lab-section-x)] py-2.5 text-xs font-medium text-muted-foreground @min-[900px]:grid">
                      <span>Campaign</span>
                      <span>Status</span>
                      <span>Channels</span>
                      <span className="text-right">Pace / Budget</span>
                      <span className="text-right">Attention</span>
                      <span />
                    </div>
                    {visibleCampaigns.map(renderTableRow)}
                  </div>

                  {overlayAlwaysOn ? (
                    <div className="overflow-hidden rounded-xl border">
                      <div className="flex items-center justify-between border-b bg-muted/35 px-4 py-2.5">
                        <span className="text-xs font-semibold text-foreground">
                          Always-on Content overlay
                        </span>
                        <span className="text-xs font-medium text-muted-foreground tabular-nums">
                          {alwaysOnContent.length} scheduled
                        </span>
                      </div>
                      <div className="divide-y">
                        {alwaysOnContent.map((entry) => {
                          const hasCollision = collisionDates.has(entry.scheduledDate);
                          return (
                            <div
                              key={entry.id}
                              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
                            >
                              <div className="flex flex-wrap items-center gap-2.5">
                                <span className="w-24 shrink-0 font-mono text-xs font-medium text-muted-foreground">
                                  {entry.scheduledDayLabel}
                                </span>
                                <span className="font-medium text-foreground">{entry.title}</span>
                                <span className="text-muted-foreground">
                                  · {entry.channelLabel}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {hasCollision ? (
                                  <PortfolioPill tone="warning">Same day</PortfolioPill>
                                ) : null}
                                <StatusLabel tone={STATUS_META[entry.status].tone}>
                                  {STATUS_META[entry.status].label}
                                </StatusLabel>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : (
                /* LIST VIEW — Clean full-width Linear/Attio/Klaviyo table */
                <div>
                  <div className="hidden grid-cols-[minmax(0,1.9fr)_130px_116px_180px_106px_32px] items-center gap-3 border-b bg-muted/30 px-[var(--lab-section-x)] py-2.5 text-xs font-medium text-muted-foreground @min-[900px]:grid">
                    <span>Campaign</span>
                    <span>Status</span>
                    <span>Channels</span>
                    <span className="text-right">Performance / Budget</span>
                    <span className="text-right">Attention</span>
                    <span />
                  </div>

                  {visibleCampaigns.length > 0 ? (
                    <div>{visibleCampaigns.map(renderTableRow)}</div>
                  ) : kit ? (
                    <kit.EmptyState
                      title="No campaigns match this filter."
                      headingLevel={3}
                    />
                  ) : (
                    <div className="px-6 py-12 text-center text-sm text-muted-foreground">
                      No campaigns match this filter.
                    </div>
                  )}
                </div>
              )}
            </section>
          </>
  );

  return (
    <LabPageLayout>
      <LabPage
        title="Campaigns"
        description={context.product === "agency" ? context.workspaceName : undefined}
        actions={
          <Button id="new-campaign-trigger" disabled={!canEdit} size="sm" onClick={() => setNewCampaignOpen(true)}>
            <Plus className="size-4" />
            New campaign
            </Button>
        }
      >
        {kit ? (
          <kit.Tabs
            label="Campaign organization"
            value={tab}
            onChange={(id) => setParam("status", id)}
            items={PORTFOLIO_TABS.map((item) => ({
              id: item.key,
              label: (
                <span className="inline-flex items-center gap-2">
                  <span>{item.label}</span>
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: "var(--kt-caption)",
                      color: "var(--kt-muted)",
                      fontWeight: 500,
                    }}
                  >
                    {tabCount(item)}
                  </span>
                </span>
              ),
              content: tab === item.key ? tabBody : null,
            }))}
          />
        ) : (
          <>
            {/* Top-level Organization tabs */}
            <nav className="lab-content-nav" aria-label="Campaign organization">
              {PORTFOLIO_TABS.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setParam("status", item.key)}
                  className={tab === item.key ? "is-active" : ""}
                  aria-current={tab === item.key ? "page" : undefined}
                >
                  <span>{item.label}</span>
                  <span className="ml-1.5 tabular-nums text-xs text-muted-foreground">
                    {tabCount(item)}
                  </span>
                </button>
              ))}
            </nav>
            {tabBody}
          </>
        )}
      </LabPage>

      {/* Recurring Schedules Slide-Over Drawer */}
      <LabDetailSheet
        open={schedulesOpen}
        onOpenChange={setSchedulesOpen}
        title="Ongoing schedules"
        description={`${activeSchedules.length} active across live campaigns`}
      >
        <div className="divide-y">
          {activeSchedules.map((sch) => {
            const parent = campaigns.find((c) => c.id === sch.campaignId);
            return (
              <div key={sch.id} className="space-y-1.5 py-3.5 first:pt-0">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[13px] font-semibold text-foreground">{sch.title}</span>
                  {sch.dueSoon ? (
                    <PortfolioPill tone="warning">Due soon</PortfolioPill>
                  ) : null}
                </div>
                <div className="text-xs font-medium text-muted-foreground">
                  {parent?.name} · {sch.cadence}
                </div>
                <div className="flex items-center justify-between pt-1 text-xs">
                  <span className="font-medium text-foreground">{sch.nextRunLabel}</span>
                  <div className="flex items-center gap-3">
                    {parent ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setSchedulesOpen(false);
                          openCampaign(parent);
                        }}
                      >
                        Open
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </LabDetailSheet>

      {newCampaignOpen && canEdit && (
        <CampaignBriefDialog
          playbook={selectedPlaybook}
          duplicateId={params.get("duplicate")}
          templateId={params.get("template")}
          onClose={closeDialog}
          onCreated={(result) => {
            const { campaign: created, partial } = result;
            if (partial) {
              navigate(context.campaignsHref + "/" + created.id + "?resume=1");
              return;
            }
            const query = new URLSearchParams(returnParams);
            const hasDirect = created.channels.some((c) => c === "whatsapp" || c === "email");
            query.set(
              "stage",
              created.mode === "quick_send" ? (hasDirect ? "Audience" : "Content") : "Plan",
            );
            navigate(context.campaignsHref + "/" + created.id + "?" + query);
          }}
        />
      )}
    </LabPageLayout>
  );
}
