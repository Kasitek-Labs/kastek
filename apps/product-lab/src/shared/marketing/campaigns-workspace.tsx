import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Circle,
  MessageSquare,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from "@/shared/icons";
import { Link, useParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabPage,
  LabPageLayout,
  LabStatCard,
  LabStatGrid,
  LabPill,
} from "@/shared/components/lab-page";
import { CampaignsPlanView } from "./campaigns-plan-view";
import {
  CAMPAIGN_MODE_LABEL,
  CAMPAIGN_STATUS_META,
  CHANNEL_META,
  STATUS_META,
} from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { ChannelFormatIcon, SharedComposer } from "./shared-composer";
import type {
  CampaignDetailStage,
  CampaignPhaseKey,
  ChannelFormat,
  MarketingDeliverable,
  MarketingWorkspaceContext,
} from "./marketing-types";

const STAGES: CampaignDetailStage[] = ["Overview", "Plan", "Create", "Review", "Publish"];

export function CampaignsWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const { campaignId } = useParams();
  const {
    campaigns,
    deliverables,
    gates,
    schedules,
    activeCampaignId,
    setActiveCampaignId,
    setCampaignStatus,
    toggleCampaignSafeguard,
    toggleGate,
    toggleScheduleActive,
    runScheduleNow,
    updateDeliverable,
    approvePhasePack,
    addComment,
  } = useMarketingStore();

  const resolvedCampaign =
    campaigns.find((item) => item.id === campaignId) ??
    campaigns.find((item) => item.id === activeCampaignId) ??
    campaigns[0];

  const defaultStageFor = React.useCallback((status: string): CampaignDetailStage => {
    return status === "planning" || status === "scheduled" ? "Plan" : "Overview";
  }, []);

  const [stage, setStage] = React.useState<CampaignDetailStage>(() =>
    defaultStageFor(resolvedCampaign.status),
  );
  const [channelFilter, setChannelFilter] = React.useState<ChannelFormat | "all">("all");
  const [composerOpen, setComposerOpen] = React.useState(false);
  const [composerPhase, setComposerPhase] = React.useState<CampaignPhaseKey | undefined>(undefined);
  const [editingDeliverable, setEditingDeliverable] = React.useState<MarketingDeliverable | null>(
    null,
  );

  // Review state
  const [selectedReviewPhase, setSelectedReviewPhase] = React.useState<CampaignPhaseKey>(
    resolvedCampaign.phases[0]?.key ?? "launch",
  );
  const [selectedReviewItemId, setSelectedReviewItemId] = React.useState<string>("");
  const [commentText, setCommentText] = React.useState("");

  const campaign = resolvedCampaign;
  const isOngoing = campaign.mode === "ongoing";

  const campaignDeliverables = React.useMemo(
    () => deliverables.filter((item) => item.campaignId === campaign.id),
    [deliverables, campaign.id],
  );
  const campaignGates = React.useMemo(
    () => gates.filter((item) => item.campaignId === campaign.id),
    [gates, campaign.id],
  );
  const campaignSchedules = React.useMemo(
    () => schedules.filter((item) => item.campaignId === campaign.id),
    [schedules, campaign.id],
  );

  const pendingReviewCount = campaignDeliverables.filter((item) =>
    ["needs_review", "changes_requested"].includes(item.status),
  ).length;
  const openBlockingGates = campaignGates.filter(
    (gate) => gate.blocking && !gate.done && gate.category !== "rollback",
  ).length;
  const approvedOrLiveCount = campaignDeliverables.filter((d) =>
    ["approved", "preloaded", "scheduled", "live", "published"].includes(d.status),
  ).length;

  React.useEffect(() => {
    setActiveCampaignId(campaign.id);
    setStage(defaultStageFor(campaign.status));
    const firstPendingPhase =
      campaign.phases.find((phase) =>
        campaignDeliverables.some(
          (item) =>
            item.phaseKey === phase.key &&
            ["needs_review", "changes_requested"].includes(item.status),
        ),
      )?.key ??
      campaign.phases[0]?.key ??
      "launch";
    setSelectedReviewPhase(firstPendingPhase);
    setComposerOpen(false);
    setEditingDeliverable(null);
  }, [campaign.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function openComposerForDeliverable(item: MarketingDeliverable) {
    setEditingDeliverable(item);
    setComposerPhase(item.phaseKey);
    setComposerOpen(true);
    setStage("Create");
  }

  function openNewDeliverable(phaseKey?: CampaignPhaseKey) {
    setEditingDeliverable(null);
    setComposerPhase(phaseKey ?? campaign.phases[0]?.key ?? "launch");
    setComposerOpen(true);
    setStage("Create");
  }

  // Review helpers
  const reviewPackDeliverables = campaignDeliverables.filter(
    (item) => item.phaseKey === selectedReviewPhase,
  );
  const activeReviewItem =
    reviewPackDeliverables.find((item) => item.id === selectedReviewItemId) ??
    reviewPackDeliverables[0] ??
    null;

  // Publish helpers
  const preLaunchGates = campaignGates.filter((g) => g.category !== "rollback");
  const rollbackGates = campaignGates.filter((g) => g.category === "rollback");

  return (
    <LabPageLayout>
      <LabPage
        title={campaign.name}
        description={`${CAMPAIGN_MODE_LABEL[campaign.mode]} · ${campaign.brief.budgetTotal} · Code ${campaign.brief.promoCode}`}
        backHref={context.campaignsHref}
        backLabel="Campaigns"
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className="lab-status-dot mr-1"
              data-tone={CAMPAIGN_STATUS_META[campaign.status].tone}
            >
              {CAMPAIGN_STATUS_META[campaign.status].label}
            </span>
            {campaign.status === "ongoing" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCampaignStatus(campaign.id, "paused")}
              >
                <Pause className="size-3.5" />
                Pause
              </Button>
            ) : campaign.status === "paused" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCampaignStatus(campaign.id, "ongoing")}
              >
                <Play className="size-3.5" />
                Resume
              </Button>
            ) : campaign.status === "scheduled" || campaign.status === "planning" ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCampaignStatus(campaign.id, isOngoing ? "ongoing" : "scheduled")}
              >
                <Play className="size-3.5" />
                {isOngoing ? "Go live" : "Mark scheduled"}
              </Button>
            ) : null}
            <Button size="sm" onClick={() => openNewDeliverable()}>
              <Plus className="size-4" />
              {isOngoing ? "Add creative" : "Add deliverable"}
            </Button>
          </div>
        }
      >
        {/* Per-campaign lifecycle tabs */}
        <nav className="lab-content-nav" aria-label="Campaign workspace stages">
          {STAGES.map((tab) => {
            const badge =
              tab === "Review" && pendingReviewCount + openBlockingGates > 0
                ? pendingReviewCount + openBlockingGates
                : null;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setStage(tab);
                  if (tab !== "Create") {
                    setComposerOpen(false);
                    setEditingDeliverable(null);
                  }
                }}
                className={stage === tab ? "is-active" : ""}
                aria-current={stage === tab ? "page" : undefined}
              >
                <span>{tab}</span>
                {badge !== null ? (
                  <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500/15 px-1 text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                    {badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* STAGE 0: CAMPAIGN OVERVIEW */}
        {stage === "Overview" ? (
          <>
            {campaign.results ? (
              <div className="lab-section-stack">
                <LabStatGrid>
                  <LabStatCard
                    label="Revenue"
                    value={campaign.results.revenue}
                    hint={`${campaign.results.orders} orders`}
                  />
                  <LabStatCard
                    label="Blended ROAS"
                    value={campaign.results.roas}
                    hint={campaign.brief.budgetTotal}
                  />
                  <LabStatCard
                    label="WhatsApp delivery"
                    value={campaign.results.whatsappDelivery}
                  />
                  <LabStatCard label="Email open rate" value={campaign.results.emailOpenRate} />
                </LabStatGrid>

                <div className="lab-glass-card">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                    Takeaway
                  </div>
                  <p className="mt-2 text-[13px] font-medium text-foreground">
                    Top performer: {campaign.results.topPerformer}
                  </p>
                  <p className="mt-1 text-[13px] leading-5 text-muted-foreground">
                    {campaign.results.takeaway}
                  </p>
                </div>
              </div>
            ) : campaign.liveStats ? (
              <div className="lab-section-stack">
                <LabStatGrid>
                  <LabStatCard
                    label="Monthly spend"
                    value={`${campaign.liveStats.pacingPercent}%`}
                    hint={`${campaign.liveStats.monthlySpendToDate} / ${campaign.liveStats.monthlyBudgetCap}`}
                  />
                  <LabStatCard
                    label={campaign.liveStats.primaryMetricLabel}
                    value={campaign.liveStats.primaryMetricValue}
                  />
                  <LabStatCard
                    label={campaign.liveStats.secondaryMetricLabel}
                    value={campaign.liveStats.secondaryMetricValue}
                  />
                  <LabStatCard
                    label="Active schedules"
                    value={campaignSchedules.filter((s) => s.active).length}
                    hint={`${campaignSchedules.filter((s) => s.dueSoon && s.active).length} due soon`}
                  />
                </LabStatGrid>

                {/* Single quiet action bar only if items await review (no duplicate fatigue banner) */}
                {pendingReviewCount > 0 ? (
                  <div className="lab-section flex flex-wrap items-center justify-between gap-2 px-[var(--lab-section-x)] py-3 text-[13px]">
                    <span className="font-medium text-foreground">
                      {pendingReviewCount} refresh asset{pendingReviewCount === 1 ? "" : "s"}{" "}
                      waiting for review
                    </span>
                    <button
                      type="button"
                      onClick={() => setStage("Review")}
                      className="text-xs font-semibold text-primary hover:underline"
                    >
                      Open Review →
                    </button>
                  </div>
                ) : null}

                <div className="lab-section-grid xl:grid-cols-[minmax(0,1fr)_310px]">
                  <section className="lab-glass-card">
                    <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                      <h2 className="text-sm font-semibold text-foreground">
                        Active creatives &amp; rotation
                      </h2>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => openNewDeliverable("rotation")}
                      >
                        <Plus className="size-3.5" />
                        Add creative
                      </Button>
                    </header>
                    <div className="divide-y">
                      {campaignDeliverables.map((item) => (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 py-3.5"
                        >
                          <div className="flex min-w-0 flex-1 items-start gap-3">
                            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted/70 text-foreground/80">
                              <ChannelFormatIcon format={item.format} className="size-4" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <span className="text-sm font-semibold text-foreground">
                                  {item.title}
                                </span>
                                <span
                                  className="lab-status-dot"
                                  data-tone={STATUS_META[item.status].tone}
                                >
                                  {STATUS_META[item.status].label}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[13px] text-muted-foreground tabular-nums">
                                {item.channelLabel}
                                {item.deliveryStats?.roas
                                  ? ` · ${item.deliveryStats.roas} ROAS · ${item.deliveryStats.conversions} conv.`
                                  : item.recipientCount
                                    ? ` · ${item.recipientCount.toLocaleString()} recipients`
                                    : ""}
                              </div>
                              {item.fatigueAlert ? (
                                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                                  <AlertTriangle className="size-3.5 shrink-0" />
                                  <span>{item.fatigueAlert}</span>
                                </div>
                              ) : null}
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => openComposerForDeliverable(item)}
                          >
                            Edit
                          </Button>
                        </div>
                      ))}
                    </div>
                  </section>

                  <section className="lab-glass-card">
                    <header className="flex items-center justify-between border-b pb-3">
                      <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <RefreshCw className="size-3.5 text-primary" />
                        Recurring schedules
                      </h2>
                      <button
                        type="button"
                        onClick={() => setStage("Plan")}
                        className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
                      >
                        Manage
                      </button>
                    </header>
                    <div className="divide-y">
                      {campaignSchedules.map((sch) => (
                        <div key={sch.id} className="space-y-1.5 py-3.5 text-[13px]">
                          <div className="flex items-start justify-between gap-2">
                            <span
                              className={`font-medium ${
                                sch.active
                                  ? "text-foreground"
                                  : "text-muted-foreground line-through"
                              }`}
                            >
                              {sch.title}
                            </span>
                            {sch.dueSoon && sch.active ? (
                              <LabPill tone="warning">Due soon</LabPill>
                            ) : null}
                          </div>
                          <div className="text-xs font-medium text-muted-foreground">
                            {sch.cadence} · {sch.nextRunLabel}
                          </div>
                          <div className="flex items-center gap-3 pt-1 text-xs">
                            {sch.active && sch.dueSoon ? (
                              <button
                                type="button"
                                onClick={() => runScheduleNow(sch.id)}
                                className="font-semibold text-primary hover:underline"
                              >
                                Log done
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => toggleScheduleActive(sch.id)}
                              className="font-medium text-muted-foreground hover:text-foreground"
                            >
                              {sch.active ? "Pause" : "Resume"}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>
              </div>
            ) : (
              /* Time-bound / Quick campaign Overview */
              <div className="lab-section-stack">
                <LabStatGrid>
                  <LabStatCard
                    label="Assets ready"
                    value={`${approvedOrLiveCount}/${campaignDeliverables.length}`}
                    hint={`${pendingReviewCount} review`}
                  />
                  <LabStatCard
                    label="Blocking gates"
                    value={openBlockingGates}
                    hint={`${campaignGates.filter((g) => g.done).length}/${campaignGates.length} done`}
                  />
                  <LabStatCard label="Target revenue" value={campaign.brief.targetRevenue} />
                  <LabStatCard
                    label="Promo code"
                    value={
                      <span className="break-all font-mono text-lg">
                        {campaign.brief.promoCode}
                      </span>
                    }
                  />
                </LabStatGrid>

                <div className="lab-section-grid md:grid-cols-2">
                  <div className="lab-glass-card break-words">
                    <div className="flex items-center gap-2 border-b pb-3 text-sm font-semibold text-foreground">
                      <ShieldCheck className="size-4 text-primary" />
                      Brief summary
                    </div>
                    <p className="mt-3 text-[13px] font-medium text-foreground">
                      {campaign.brief.offerSummary}
                    </p>
                    <p className="mt-1 text-[13px] text-muted-foreground">
                      {campaign.brief.exclusions} · {campaign.brief.landingUrl}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Button size="sm" onClick={() => setStage("Plan")}>
                        Open Plan <ArrowRight className="size-3.5" />
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setStage("Review")}>
                        Review ({pendingReviewCount})
                      </Button>
                    </div>
                  </div>

                  <div className="lab-glass-card">
                    <h3 className="border-b pb-3 text-sm font-semibold text-foreground">
                      Upcoming drops
                    </h3>
                    <div className="divide-y">
                      {campaignDeliverables.slice(0, 4).map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 py-2.5 text-[13px]"
                        >
                          <span className="truncate font-medium text-foreground">{item.title}</span>
                          <span className="shrink-0 font-mono text-xs font-medium text-muted-foreground">
                            {item.scheduledDayLabel}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : null}

        {/* STAGE 1: PLAN */}
        {stage === "Plan" ? (
          <CampaignsPlanView
            campaign={campaign}
            onEditDeliverable={openComposerForDeliverable}
            onAddDeliverableInPhase={(phaseKey) => openNewDeliverable(phaseKey)}
            onJumpToStage={(nextStage) => setStage(nextStage)}
          />
        ) : null}

        {/* STAGE 2: CREATE */}
        {stage === "Create" ? (
          <>
            {composerOpen ? (
              <SharedComposer
                brandName={context.workspaceName}
                campaign={campaign}
                initialPhaseKey={composerPhase}
                editingDeliverable={editingDeliverable}
                onDone={() => {
                  setComposerOpen(false);
                  setEditingDeliverable(null);
                }}
                onCancel={() => {
                  setComposerOpen(false);
                  setEditingDeliverable(null);
                }}
              />
            ) : (
              <div className="lab-section-stack">
                <div className="lab-section flex flex-wrap items-center justify-between gap-3 px-[var(--lab-section-x)] py-3 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <ShieldCheck className="size-4 text-primary" />
                    <span className="font-semibold">{campaign.name}</span>
                    <span className="text-muted-foreground">·</span>
                    <span>{campaign.brief.offerSummary}</span>
                    <LabPill tone="info">Code: {campaign.brief.promoCode}</LabPill>
                  </div>
                  <Button size="sm" onClick={() => openNewDeliverable()}>
                    <Plus className="size-3.5" />
                    Create deliverable
                  </Button>
                </div>

                <div className="lab-section flex flex-wrap items-center justify-between gap-3 px-[var(--lab-section-x)] py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setChannelFilter("all")}
                      className={`rounded-md px-3 py-1.5 text-xs ${
                        channelFilter === "all"
                          ? "bg-muted font-medium text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      All channels ({campaignDeliverables.length})
                    </button>
                    {(
                      [
                        "social",
                        "ad",
                        "email",
                        "whatsapp",
                        "blog",
                        "landing_page",
                      ] as ChannelFormat[]
                    ).map((fmt) => {
                      const count = campaignDeliverables.filter((d) => d.format === fmt).length;
                      if (count === 0) return null;
                      return (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setChannelFilter(fmt)}
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs ${
                            channelFilter === fmt
                              ? "bg-muted font-medium text-foreground"
                              : "text-muted-foreground hover:text-foreground"
                          }`}
                        >
                          <ChannelFormatIcon format={fmt} className="size-3.5" />
                          {CHANNEL_META[fmt].shortLabel} ({count})
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Shared creation tools · same editors as{" "}
                    <Link to={context.contentHref} className="underline hover:text-foreground">
                      Content
                    </Link>
                  </span>
                </div>

                <div className="lab-section-stack">
                  {campaign.phases.map((phase) => {
                    const list = campaignDeliverables.filter(
                      (item) =>
                        item.phaseKey === phase.key &&
                        (channelFilter === "all" || item.format === channelFilter),
                    );
                    if (list.length === 0) return null;
                    return (
                      <div key={phase.id} className="lab-section overflow-hidden">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5">
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            <span>{phase.title}</span>
                            <span className="font-normal text-muted-foreground">
                              {phase.window}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => openNewDeliverable(phase.key)}
                            className="text-xs text-muted-foreground hover:text-foreground"
                          >
                            + Add to {isOngoing ? "rotation" : "phase"}
                          </button>
                        </div>
                        <div className="divide-y">
                          {list.map((item) => (
                            <div
                              key={item.id}
                              className="flex flex-wrap items-center gap-3 px-4 py-3.5"
                            >
                              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                                <ChannelFormatIcon format={item.format} className="size-4" />
                              </span>
                              <div className="min-w-0 flex-[1_1_190px]">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-medium">{item.title}</span>
                                  <LabPill tone={STATUS_META[item.status].tone}>
                                    {STATUS_META[item.status].label}
                                  </LabPill>
                                  <span className="text-[11px] text-muted-foreground">
                                    v{item.version}
                                  </span>
                                </div>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                  {item.channelLabel} · {item.headline || item.body}
                                </p>
                              </div>
                              <div className="ml-auto flex flex-wrap items-center gap-2">
                                <span className="hidden text-xs text-muted-foreground sm:inline">
                                  {item.scheduledDayLabel} · {item.scheduledTime}
                                </span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onClick={() => openComposerForDeliverable(item)}
                                >
                                  Open in editor
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        ) : null}

        {/* STAGE 3: REVIEW */}
        {stage === "Review" ? (
          <div className="lab-section-grid items-start xl:grid-cols-[230px_minmax(0,1fr)_265px]">
            <aside className="lab-glass-card">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">
                  {isOngoing ? "Rotation packs" : "Phase packs"}
                </h2>
                <LabPill tone={pendingReviewCount ? "warning" : "success"}>
                  {pendingReviewCount} pending
                </LabPill>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Review channels side by side so dates, codes & exclusions never contradict.
              </p>

              <div className="mt-4 space-y-1.5">
                {campaign.phases.map((phase) => {
                  const packItems = campaignDeliverables.filter((d) => d.phaseKey === phase.key);
                  const pendingInPack = packItems.filter((d) =>
                    ["needs_review", "changes_requested"].includes(d.status),
                  ).length;
                  const active = selectedReviewPhase === phase.key;
                  return (
                    <button
                      key={phase.id}
                      type="button"
                      onClick={() => {
                        setSelectedReviewPhase(phase.key);
                        setSelectedReviewItemId("");
                      }}
                      className={`w-full rounded-lg p-3 text-left transition-colors ${
                        active ? "bg-muted" : "hover:bg-muted/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold">{phase.title}</span>
                        {pendingInPack > 0 ? (
                          <span className="rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                            {pendingInPack}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {phase.window} · {packItems.length} deliverable
                        {packItems.length === 1 ? "" : "s"}
                      </div>
                    </button>
                  );
                })}
              </div>
            </aside>

            <section className="lab-glass-card @container">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span>Cross-channel consistency check</span>
                    {context.product === "agency" ? (
                      <LabPill tone="info">Client sign-off · {context.clientContact}</LabPill>
                    ) : null}
                  </div>
                  <h2 className="mt-1 text-lg font-semibold">
                    {campaign.phases.find((p) => p.key === selectedReviewPhase)?.title ??
                      "Phase Pack"}
                  </h2>
                </div>
                <Button
                  size="sm"
                  onClick={() => approvePhasePack(campaign.id, selectedReviewPhase)}
                  disabled={reviewPackDeliverables.length === 0}
                >
                  <Check className="size-4" />
                  Approve pack
                </Button>
              </div>

              <div className="mt-4 rounded-lg border bg-muted/35 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="font-semibold text-foreground">
                    Expected across every asset:
                  </span>
                  <span>Offer: {campaign.brief.offerSummary}</span>
                  <span className="font-mono font-medium text-foreground">
                    Code: {campaign.brief.promoCode}
                  </span>
                </div>
              </div>

              {reviewPackDeliverables.length === 0 ? (
                <div className="mt-8 rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
                  No deliverables assigned to this pack yet.
                </div>
              ) : (
                <div className="lab-section-grid mt-4 @min-[640px]:grid-cols-2">
                  {reviewPackDeliverables.map((item) => {
                    const hasCode = item.body.includes(campaign.brief.promoCode);
                    const isFocused = activeReviewItem?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        onClick={() => setSelectedReviewItemId(item.id)}
                        className={`cursor-pointer rounded-xl border p-4 transition-colors ${
                          isFocused
                            ? "border-primary/50 bg-background/80"
                            : "bg-background/40 hover:bg-muted/30"
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-[1_1_170px] items-center gap-2">
                            <span className="rounded-md bg-muted p-1.5 text-muted-foreground">
                              <ChannelFormatIcon format={item.format} className="size-3.5" />
                            </span>
                            <div>
                              <div className="text-sm font-medium">{item.title}</div>
                              <div className="text-[11px] text-muted-foreground">
                                {item.channelLabel} · v{item.version} · {item.scheduledDayLabel}
                              </div>
                            </div>
                          </div>
                          <LabPill tone={STATUS_META[item.status].tone}>
                            {STATUS_META[item.status].label}
                          </LabPill>
                        </div>

                        <div className="mt-3 rounded-lg bg-muted/35 p-3 text-xs leading-5 text-muted-foreground">
                          {item.headline ? (
                            <div className="mb-1 font-medium text-foreground">{item.headline}</div>
                          ) : null}
                          <p>{item.body}</p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                          <span className="flex items-center gap-1.5">
                            {hasCode ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="size-3.5" /> Code{" "}
                                {campaign.brief.promoCode} verified
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="size-3.5" /> Code not in copy
                              </span>
                            )}
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={(event) => {
                                event.stopPropagation();
                                updateDeliverable(item.id, { status: "changes_requested" });
                                toast.info(`Requested changes on "${item.title}".`);
                              }}
                            >
                              Request changes
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              onClick={(event) => {
                                event.stopPropagation();
                                updateDeliverable(item.id, { status: "approved" });
                                toast.success(`Approved "${item.title}".`);
                              }}
                            >
                              <Check className="size-3.5" />
                              Approve
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <aside className="lab-section-stack">
              <div className="lab-glass-card">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Readiness gates</h3>
                  <span className="text-xs text-muted-foreground">
                    {preLaunchGates.filter((g) => g.done).length}/{preLaunchGates.length}
                  </span>
                </div>
                <div className="mt-3 space-y-2">
                  {preLaunchGates.length ? (
                    preLaunchGates.map((gate) => (
                      <button
                        key={gate.id}
                        type="button"
                        onClick={() => toggleGate(gate.id)}
                        className="flex w-full items-start gap-2 rounded-lg border bg-background/50 p-2.5 text-left text-xs transition-colors hover:bg-muted/40"
                      >
                        {gate.done ? (
                          <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Circle className="mt-0.5 size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                        )}
                        <span
                          className={`leading-4 ${
                            gate.done ? "text-muted-foreground line-through" : "text-foreground"
                          }`}
                        >
                          {gate.title}
                        </span>
                      </button>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">No open launch gates.</p>
                  )}
                </div>
              </div>

              <div className="lab-glass-card">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <MessageSquare className="size-4 text-muted-foreground" />
                  Feedback
                </h3>
                <div className="mt-3 space-y-3">
                  {activeReviewItem?.comments.length ? (
                    activeReviewItem.comments.map((entry) => (
                      <div key={entry.id} className="rounded-lg bg-muted/35 p-3 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium">
                            {entry.author} · {entry.role}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {entry.createdAt}
                          </span>
                        </div>
                        <p className="mt-1 leading-5 text-muted-foreground">{entry.body}</p>
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      No review notes on this asset yet.
                    </p>
                  )}
                </div>

                {activeReviewItem ? (
                  <div className="mt-3 space-y-2">
                    <textarea
                      className="min-h-20 w-full rounded-md border bg-background/70 p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      value={commentText}
                      onChange={(e) => setCommentText(e.target.value)}
                      placeholder="Add review feedback or sign-off note..."
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!commentText.trim()}
                      onClick={() => {
                        addComment(
                          activeReviewItem.id,
                          context.product === "agency" ? "Agency Lead" : "You",
                          context.product === "agency" ? "Agency" : "Team",
                          commentText,
                        );
                        setCommentText("");
                      }}
                    >
                      Add comment
                    </Button>
                  </div>
                ) : null}
              </div>
            </aside>
          </div>
        ) : null}

        {/* STAGE 4: PUBLISH & LIVE CONTROL */}
        {stage === "Publish" ? (
          <div className="lab-section-stack">
            <div className="lab-section-grid md:grid-cols-2">
              <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3 [&>div]:min-w-0 [&>div]:flex-[1_1_180px]">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldCheck className="size-4 text-emerald-600 dark:text-emerald-400" />
                    Buyer suppression
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Automatically exclude recent buyers from follow-up promo blasts and retargeting.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={campaign.suppressRecentBuyers ? "default" : "outline"}
                  onClick={() => toggleCampaignSafeguard(campaign.id, "suppressRecentBuyers")}
                >
                  {campaign.suppressRecentBuyers ? "Active" : "Enable"}
                </Button>
              </div>

              <div
                className={`lab-glass-card flex flex-wrap items-center justify-between gap-3 [&>div]:min-w-0 [&>div]:flex-[1_1_180px] ${
                  campaign.emergencyPaused ? "ring-1 ring-rose-500/40" : ""
                }`}
              >
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <ShieldAlert className="size-4 text-amber-600 dark:text-amber-400" />
                    {isOngoing ? "Pause live campaign" : "Live stock / emergency hold"}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {isOngoing
                      ? "Temporarily halt live ads and recurring sends (e.g. during Black Friday)."
                      : "Pause remaining scheduled sends and ad launches instantly if top SKUs sell out."}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant={campaign.emergencyPaused ? "destructive" : "outline"}
                  onClick={() => toggleCampaignSafeguard(campaign.id, "emergencyPaused")}
                >
                  {campaign.emergencyPaused ? (
                    <>
                      <Play className="size-3.5" /> Resume
                    </>
                  ) : (
                    <>
                      <Pause className="size-3.5" /> Hold all
                    </>
                  )}
                </Button>
              </div>
            </div>

            <section className="lab-section overflow-hidden">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5">
                <div>
                  <h2 className="text-sm font-semibold">
                    {isOngoing
                      ? "Live channels & rotation controls"
                      : "Coordinated launch & live queue"}
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {isOngoing
                      ? "Rotate approved creatives into live sets or pause fatigued variants."
                      : "All channels arranged chronologically — pre-loaded ads, WhatsApp & email drops, and posts."}
                  </p>
                </div>
                <Link
                  to={context.analyticsHref}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                >
                  <TrendingUp className="size-3.5" />
                  View analytics
                </Link>
              </header>

              <div className="divide-y">
                {campaignDeliverables.map((item) => {
                  const isAd = item.format === "ad";
                  const canGoLive = ["approved", "preloaded", "scheduled", "paused"].includes(
                    item.status,
                  );
                  return (
                    <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                        <ChannelFormatIcon format={item.format} className="size-4" />
                      </span>
                      <div className="min-w-0 flex-[1_1_190px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-medium">{item.title}</span>
                          <LabPill tone={STATUS_META[item.status].tone}>
                            {campaign.emergencyPaused && item.status === "scheduled"
                              ? "Held (Paused)"
                              : STATUS_META[item.status].label}
                          </LabPill>
                          {item.fatigueAlert ? <LabPill tone="warning">Fatiguing</LabPill> : null}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          <span>{item.channelLabel}</span>
                          <span>
                            {item.scheduledDayLabel} · {item.scheduledTime}
                          </span>
                          {item.recipientCount ? (
                            <span>
                              {item.recipientCount.toLocaleString()} recipients
                              {item.suppressBuyers && campaign.suppressRecentBuyers
                                ? " · buyers suppressed"
                                : ""}
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="ml-auto flex items-center gap-2">
                        {isAd && item.status === "preloaded" ? (
                          <Button
                            size="sm"
                            disabled={campaign.emergencyPaused}
                            onClick={() => {
                              updateDeliverable(item.id, {
                                status: "live",
                                externalReviewStatus: "Live",
                              });
                              toast.success(`Unpaused "${item.title}" — now live.`);
                            }}
                          >
                            <Play className="size-3.5" />
                            Unpause ad set
                          </Button>
                        ) : item.status === "live" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              updateDeliverable(item.id, {
                                status: "paused",
                                externalReviewStatus: "Approved · Paused",
                              });
                              toast.info(`Paused "${item.title}".`);
                            }}
                          >
                            <Pause className="size-3.5" />
                            Pause
                          </Button>
                        ) : canGoLive ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={campaign.emergencyPaused}
                            onClick={() => {
                              updateDeliverable(item.id, {
                                status: isOngoing
                                  ? "live"
                                  : item.status === "approved"
                                    ? "scheduled"
                                    : "published",
                              });
                              toast.success(
                                isOngoing
                                  ? `Rotated "${item.title}" live.`
                                  : item.status === "approved"
                                    ? `Scheduled "${item.title}".`
                                    : `Published "${item.title}".`,
                              );
                            }}
                          >
                            <Send className="size-3.5" />
                            {isOngoing
                              ? "Rotate live"
                              : item.status === "approved"
                                ? "Schedule"
                                : "Launch now"}
                          </Button>
                        ) : item.status === "published" ? (
                          <span className="text-xs text-emerald-700 dark:text-emerald-400">
                            Completed
                          </span>
                        ) : (
                          <Button size="sm" variant="ghost" onClick={() => setStage("Review")}>
                            Needs approval
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {rollbackGates.length > 0 ? (
              <section className="lab-section overflow-hidden">
                <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3.5">
                  <div className="flex items-center gap-2">
                    <RotateCcw className="size-4 text-muted-foreground" />
                    <div>
                      <h2 className="text-sm font-semibold">Post-campaign rollback & cleanup</h2>
                      <p className="text-xs text-muted-foreground">
                        Ensure expired promos, banners, and ads come down cleanly when the sale
                        ends.
                      </p>
                    </div>
                  </div>
                  <LabPill tone="neutral">
                    {rollbackGates.filter((g) => g.done).length}/{rollbackGates.length} complete
                  </LabPill>
                </header>
                <div className="divide-y">
                  {rollbackGates.map((gate) => (
                    <button
                      key={gate.id}
                      type="button"
                      onClick={() => toggleGate(gate.id)}
                      className="flex w-full items-start gap-3 px-4 py-3.5 text-left transition-colors hover:bg-muted/35"
                    >
                      {gate.done ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div
                          className={`text-sm font-medium ${
                            gate.done ? "text-muted-foreground line-through" : "text-foreground"
                          }`}
                        >
                          {gate.title}
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">{gate.detail}</p>
                      </div>
                      <div className="text-right text-xs text-muted-foreground">
                        <div>{gate.dueLabel}</div>
                        <div className="text-[11px]">{gate.owner}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </div>
        ) : null}
      </LabPage>
    </LabPageLayout>
  );
}
