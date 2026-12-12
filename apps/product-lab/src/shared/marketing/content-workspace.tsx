import * as React from "react";
import {
  AlertTriangle,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  FileText,
  Image as ImageIcon,
  MessageSquare,
  Plus,
  Send,
  Sparkles,
} from "@/shared/icons";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";

import {
  LabPage,
  LabPageLayout,
  LabStatCard,
  LabStatGrid,
  LabPill,
} from "@/shared/components/lab-page";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { ChannelFormatIcon, SharedComposer } from "./shared-composer";
import type {
  ChannelFormat,
  ContentStage,
  MarketingDeliverable,
  MarketingWorkspaceContext,
} from "./marketing-types";

const STAGES: ContentStage[] = ["Overview", "Plan", "Create", "Review", "Publish", "Library"];

function ContentThumb({
  item,
  className = "size-10",
}: {
  item: MarketingDeliverable;
  className?: string;
}) {
  if (item.thumbnail) {
    return (
      <img
        src={item.thumbnail}
        alt=""
        loading="lazy"
        className={`${className} shrink-0 rounded-md object-cover ring-1 ring-black/5 dark:ring-white/10`}
      />
    );
  }
  return (
    <div
      className={`${className} flex shrink-0 items-center justify-center rounded-md bg-muted/70 text-foreground/80`}
    >
      <ChannelFormatIcon format={item.format} className="size-4" />
    </div>
  );
}

const MEDIA_TONE: Record<string, string> = {
  stone: "bg-stone-200/60 dark:bg-stone-800/60",
  amber: "bg-amber-100/60 dark:bg-amber-950/50",
  emerald: "bg-emerald-100/50 dark:bg-emerald-950/50",
  slate: "bg-slate-200/60 dark:bg-slate-800/60",
  rose: "bg-rose-100/50 dark:bg-rose-950/50",
};

const EVERGREEN_TEMPLATES = [
  {
    name: "Weekly Roastery Note",
    detail: "Recurring Thursday newsletter format",
    format: "email" as const,
  },
  {
    name: "Behind the Scenes · Team Spotlight",
    detail: "LinkedIn & Instagram founder/craft story",
    format: "social" as const,
  },
  {
    name: "Brewing Guide (SEO Evergreen)",
    detail: "Step-by-step recipe & ratio article",
    format: "blog" as const,
  },
  {
    name: "Morning Ritual Reel",
    detail: "Short-form 15s vertical video post",
    format: "social" as const,
  },
];

export function ContentWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const {
    campaigns,
    deliverables,
    media,
    updateDeliverable,
    addComment,
    addMediaAsset,
    createDeliverable,
  } = useMarketingStore();

  const [stage, setStage] = React.useState<ContentStage>("Overview");
  const [planView, setPlanView] = React.useState<"agenda" | "week">("agenda");
  const [overlayCampaigns, setOverlayCampaigns] = React.useState(true);
  const [editingItem, setEditingItem] = React.useState<MarketingDeliverable | null>(null);
  const [composerActive, setComposerActive] = React.useState(false);
  const [composerFormat, setComposerFormat] = React.useState<ChannelFormat | null>(null);

  // Plan AI dialog
  const [aiPlanOpen, setAiPlanOpen] = React.useState(false);
  const [aiPlanPrompt, setAiPlanPrompt] = React.useState("");

  // Review state
  const [selectedReviewId, setSelectedReviewId] = React.useState("");
  const [commentText, setCommentText] = React.useState("");

  // Publish filter
  const [publishFilter, setPublishFilter] = React.useState<"All" | "Scheduled" | "Published">(
    "All",
  );

  // Library sub-tab
  const [libraryTab, setLibraryTab] = React.useState<"media" | "templates" | "past">("media");
  const [newAssetName, setNewAssetName] = React.useState("");

  const alwaysOnItems = React.useMemo(
    () => deliverables.filter((item) => item.campaignId === null),
    [deliverables],
  );
  const campaignItems = React.useMemo(
    () => deliverables.filter((item) => item.campaignId !== null),
    [deliverables],
  );

  const campaignDates = React.useMemo(
    () => new Set(campaignItems.map((item) => item.scheduledDate)),
    [campaignItems],
  );

  const visiblePlanItems = React.useMemo(() => {
    const list = overlayCampaigns
      ? [
          ...alwaysOnItems,
          ...campaignItems.filter((d) => ["vip", "launch"].includes(d.phaseKey ?? "")),
        ]
      : alwaysOnItems;
    return list.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
  }, [alwaysOnItems, campaignItems, overlayCampaigns]);

  const reviewItems = alwaysOnItems.filter((item) =>
    ["needs_review", "approved", "changes_requested"].includes(item.status),
  );
  const activeReview =
    reviewItems.find((item) => item.id === selectedReviewId) ?? reviewItems[0] ?? null;

  const pendingReviewCount = alwaysOnItems.filter((item) =>
    ["needs_review", "changes_requested"].includes(item.status),
  ).length;
  const draftItems = alwaysOnItems.filter((item) => item.status === "draft");
  const scheduledItems = alwaysOnItems.filter((item) =>
    ["approved", "scheduled"].includes(item.status),
  );
  const publishedItems = alwaysOnItems.filter((item) => item.status === "published");
  const hasCampaignCollision = alwaysOnItems.some((item) => campaignDates.has(item.scheduledDate));

  function openEdit(item: MarketingDeliverable) {
    setEditingItem(item);
    setComposerFormat(item.format);
    setComposerActive(true);
    setStage("Create");
  }

  function startNew(format: ChannelFormat | null = null) {
    setEditingItem(null);
    setComposerFormat(format);
    setComposerActive(true);
    setStage("Create");
  }

  function handleGenerateAiPlan() {
    const topic = aiPlanPrompt.trim() || "Early summer cold-brew & behind-the-roastery series";
    createDeliverable({
      campaignId: null,
      title: `AI Plan · ${topic.slice(0, 42)}`,
      format: "social",
      channelLabel: "Instagram · Facebook",
      headline: topic,
      body: `Draft generated for ${context.workspaceName}: ${topic}. Ready for your brand polish and visual pairing.`,
      scheduledDate: "2026-12-08",
      scheduledDayLabel: "TUE 08 Dec",
      scheduledTime: "09:30",
      status: "draft",
    });
    setAiPlanPrompt("");
    setAiPlanOpen(false);
  }

  return (
    <LabPageLayout>
      <LabPage
        title="Content"
        description={context.product === "agency" ? context.workspaceName : undefined}
        actions={
          <Button size="sm" onClick={() => startNew()}>
            <Plus className="size-4" />
            Create content
          </Button>
        }
      >
        <nav className="lab-content-nav" aria-label="Content stages">
          {STAGES.map((tab) => {
            const badge = tab === "Review" && pendingReviewCount > 0 ? pendingReviewCount : null;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  setStage(tab);
                  if (tab !== "Create") {
                    setComposerActive(false);
                    setEditingItem(null);
                    setComposerFormat(null);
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

        {/* STAGE 0: OVERVIEW */}
        {stage === "Overview" ? (
          <div className="lab-section-stack">
            <LabStatGrid>
              <LabStatCard label="Scheduled" value={scheduledItems.length} />
              <LabStatCard label="Needs review" value={pendingReviewCount} />
              <LabStatCard label="Drafts" value={draftItems.length} />
              <LabStatCard
                label="Shared media"
                value={media.length}
                hint={`${publishedItems.length} published`}
              />
            </LabStatGrid>

            {hasCampaignCollision ? (
              <div className="lab-section flex flex-wrap items-center justify-between gap-2 px-[var(--lab-section-x)] py-3 text-[13px]">
                <div className="flex items-center gap-2 text-foreground">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong>26 Nov overlap:</strong> <em>The Thursday Pour</em> overlaps with{" "}
                    <em>Black Friday VIP Early Access</em>.
                  </span>
                </div>
                <div className="flex items-center gap-4 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setStage("Plan")}
                    className="text-foreground underline hover:opacity-80"
                  >
                    View calendar
                  </button>
                  <Link
                    to={`${context.campaignsHref}/camp_bfcm_2026`}
                    className="text-foreground underline hover:opacity-80"
                  >
                    Open BFCM →
                  </Link>
                </div>
              </div>
            ) : null}

            <div className="lab-section-grid items-start lg:grid-cols-[minmax(0,1fr)_270px]">
              <section
                className="lab-glass-card @container"
                aria-label="Next 7 days content preview"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
                  <h2 className="text-sm font-semibold text-foreground">Upcoming cadence</h2>
                  <button
                    type="button"
                    onClick={() => setStage("Plan")}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                  >
                    Full calendar
                    <ArrowRight className="size-3.5" />
                  </button>
                </div>

                <div className="divide-y">
                  {alwaysOnItems
                    .slice()
                    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
                    .slice(0, 6)
                    .map((item) => {
                      const hasCollision = campaignDates.has(item.scheduledDate);
                      return (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3.5 transition-colors hover:bg-muted/35"
                        >
                          <div className="flex w-full min-w-0 flex-wrap items-center gap-3 @min-[630px]:w-auto @min-[630px]:flex-1">
                            <div className="flex w-full shrink-0 gap-2 @min-[360px]:block @min-[360px]:w-20">
                              <div className="text-xs font-medium text-foreground">
                                {item.scheduledDayLabel}
                              </div>
                              <div className="text-xs text-muted-foreground tabular-nums">
                                {item.scheduledTime}
                              </div>
                            </div>
                            <ContentThumb item={item} className="size-10" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-foreground">
                                  {item.title}
                                </span>
                                {hasCollision ? (
                                  <LabPill tone="warning">Overlaps BFCM</LabPill>
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-[13px] text-muted-foreground">
                                {CHANNEL_META[item.format].label} · {item.channelLabel}
                              </div>
                            </div>
                          </div>
                          <div className="flex w-full items-center justify-between gap-3 @min-[630px]:ml-auto @min-[630px]:w-auto @min-[630px]:justify-end">
                            <span
                              className="lab-status-dot"
                              data-tone={STATUS_META[item.status].tone}
                            >
                              {STATUS_META[item.status].label}
                            </span>
                            <Button variant="ghost" size="sm" onClick={() => openEdit(item)}>
                              Edit
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </section>

              <aside className="lab-section-stack">
                <div className="lab-glass-card">
                  <h3 className="text-sm font-semibold text-foreground">Quick create</h3>
                  <div className="mt-3 divide-y">
                    {[
                      {
                        format: "social" as const,
                        label: "Social post",
                        sub: "IG · FB · LinkedIn",
                      },
                      { format: "email" as const, label: "Newsletter", sub: "Editorial email" },
                      { format: "blog" as const, label: "Blog article", sub: "Evergreen guide" },
                    ].map((shortcut) => (
                      <button
                        key={shortcut.format}
                        type="button"
                        onClick={() => startNew(shortcut.format)}
                        className="flex w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-muted/45"
                      >
                        <ChannelFormatIcon
                          format={shortcut.format}
                          className="size-4 shrink-0 text-foreground/80"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] font-medium text-foreground">
                            {shortcut.label}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground">
                            {shortcut.sub}
                          </span>
                        </span>
                        <ArrowRight className="size-3.5 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lab-glass-card">
                  <h3 className="text-sm font-semibold text-foreground">Actions</h3>
                  <button
                    type="button"
                    onClick={() => setStage("Review")}
                    className="mt-3 flex w-full items-center gap-3 text-left transition-opacity hover:opacity-80"
                  >
                    <Clock3 className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-foreground">
                        {pendingReviewCount} waiting review
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {reviewItems[0]?.title ?? "Queue clear"}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAiPlanOpen(true)}
                    className="mt-3.5 flex w-full items-center gap-3 text-left transition-opacity hover:opacity-80"
                  >
                    <Sparkles className="size-4 shrink-0 text-primary" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-medium text-foreground">
                        Plan next week with AI
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        Draft from a weekly theme
                      </span>
                    </span>
                  </button>
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {/* STAGE 1: PLAN */}
        {stage === "Plan" ? (
          <div className="lab-section-stack">
            <div className="lab-glass-card flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs text-muted-foreground">Always-on editorial cadence</p>
                <h2 className="mt-1 text-xl font-semibold tracking-tight">Coming up</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background/50 px-3 py-1.5 text-xs">
                  <input
                    type="checkbox"
                    checked={overlayCampaigns}
                    onChange={(event) => setOverlayCampaigns(event.target.checked)}
                  />
                  Overlay campaigns
                </label>
                <div className="flex items-center gap-1 rounded-md border bg-background/50 p-1">
                  <button
                    type="button"
                    onClick={() => setPlanView("agenda")}
                    className={`rounded px-3 py-1 text-xs ${
                      planView === "agenda" ? "bg-muted font-medium" : "text-muted-foreground"
                    }`}
                  >
                    Agenda
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlanView("week")}
                    className={`rounded px-3 py-1 text-xs ${
                      planView === "week" ? "bg-muted font-medium" : "text-muted-foreground"
                    }`}
                  >
                    Grid
                  </button>
                </div>
              </div>
            </div>

            {overlayCampaigns && hasCampaignCollision ? (
              <div className="lab-section flex flex-wrap items-center justify-between gap-2 px-[var(--lab-section-x)] py-3 text-xs">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong className="text-foreground">Schedule collision on 26 Nov:</strong>{" "}
                    <em>The Thursday Pour</em> newsletter overlaps with{" "}
                    <em>Black Friday VIP Early Access</em>.
                  </span>
                </div>
                <Link
                  to={`${context.campaignsHref}/camp_bfcm_2026`}
                  className="font-medium text-foreground underline hover:opacity-80"
                >
                  Inspect in Campaigns →
                </Link>
              </div>
            ) : null}

            <div className="lab-section-grid items-start lg:grid-cols-[minmax(0,1fr)_240px]">
              <section className="min-w-0" aria-label="Content schedule">
                {planView === "agenda" ? (
                  <div className="lab-section @container divide-y overflow-hidden">
                    {visiblePlanItems.map((item) => {
                      const isCampaignItem = item.campaignId !== null;
                      const camp = isCampaignItem
                        ? campaigns.find((c) => c.id === item.campaignId)
                        : null;
                      const hasCollision =
                        !isCampaignItem &&
                        overlayCampaigns &&
                        campaignDates.has(item.scheduledDate);

                      return (
                        <div
                          key={item.id}
                          className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-4 transition-colors ${
                            isCampaignItem ? "bg-muted/25" : "hover:bg-muted/30"
                          }`}
                        >
                          <div className="flex w-full min-w-0 flex-wrap items-center gap-3 @min-[630px]:w-auto @min-[630px]:flex-1">
                            <div className="flex w-full shrink-0 gap-2 @min-[360px]:block @min-[360px]:w-20">
                              <div className="text-xs font-medium text-foreground">
                                {item.scheduledDayLabel}
                              </div>
                              <div className="text-xs text-muted-foreground tabular-nums">
                                {item.scheduledTime}
                              </div>
                            </div>
                            <ContentThumb item={item} className="size-10" />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-foreground">
                                  {item.title}
                                </span>
                                {camp ? (
                                  <LabPill tone="info">
                                    Campaign
                                    <span className="hidden @min-[760px]:inline">
                                      {" "}
                                      · {camp.name}
                                    </span>
                                  </LabPill>
                                ) : null}
                                {hasCollision ? (
                                  <LabPill tone="warning">Overlaps campaign</LabPill>
                                ) : null}
                              </div>
                              <div className="mt-0.5 text-[13px] text-muted-foreground">
                                {CHANNEL_META[item.format].label} · {item.channelLabel}
                              </div>
                            </div>
                          </div>
                          <div className="flex w-full items-center justify-between gap-3 @min-[630px]:ml-auto @min-[630px]:w-auto @min-[630px]:justify-end">
                            <span
                              className="lab-status-dot"
                              data-tone={STATUS_META[item.status].tone}
                            >
                              {STATUS_META[item.status].label}
                            </span>
                            {isCampaignItem ? (
                              <Link
                                to={
                                  camp
                                    ? `${context.campaignsHref}/${camp.id}`
                                    : context.campaignsHref
                                }
                                className="text-xs font-medium text-muted-foreground underline hover:text-foreground"
                              >
                                Open campaign
                              </Link>
                            ) : (
                              <Button variant="ghost" size="sm" onClick={() => openEdit(item)}>
                                Edit
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="lab-section-grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3">
                    {visiblePlanItems.map((item) => {
                      const isCampaignItem = item.campaignId !== null;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            if (!isCampaignItem) openEdit(item);
                          }}
                          className={`lab-glass-card flex min-h-32 flex-col justify-between text-left transition-colors ${
                            isCampaignItem ? "border-dashed" : "hover:bg-muted/40"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span className="font-medium text-foreground/85">
                              {item.scheduledDayLabel}
                            </span>
                            <ChannelFormatIcon format={item.format} className="size-3.5" />
                          </div>
                          <div className="mt-3">
                            <div className="text-[13px] font-semibold text-foreground">
                              {item.title}
                            </div>
                            <div className="mt-1 text-xs text-muted-foreground">
                              {item.channelLabel}
                            </div>
                          </div>
                          <div className="mt-3 flex items-center justify-between">
                            <span
                              className="lab-status-dot"
                              data-tone={STATUS_META[item.status].tone}
                            >
                              {STATUS_META[item.status].label}
                            </span>
                            {isCampaignItem ? (
                              <span className="text-[11px] font-medium text-muted-foreground">
                                Campaign
                              </span>
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <aside className="lab-section-stack">
                <div className="lab-glass-card">
                  <h3 className="text-sm font-semibold text-foreground">Needs attention</h3>
                  <button
                    type="button"
                    onClick={() => setStage("Review")}
                    className="mt-4 flex w-full gap-3 text-left transition-opacity hover:opacity-80"
                  >
                    <span className="mt-0.5 rounded-md bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">
                      <Clock3 className="size-4" />
                    </span>
                    <span>
                      <span className="block text-[13px] font-medium text-foreground">
                        {pendingReviewCount} item{pendingReviewCount === 1 ? "" : "s"} to review
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {reviewItems[0]?.title ?? "All caught up"}
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (draftItems[0]) openEdit(draftItems[0]);
                      else setStage("Create");
                    }}
                    className="mt-4 flex w-full gap-3 text-left transition-opacity hover:opacity-80"
                  >
                    <span className="mt-0.5 rounded-md bg-muted p-2 text-foreground/80">
                      <FileText className="size-4" />
                    </span>
                    <span>
                      <span className="block text-[13px] font-medium text-foreground">
                        {draftItems.length} draft{draftItems.length === 1 ? "" : "s"} to finish
                      </span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        Before next week's cadence
                      </span>
                    </span>
                  </button>
                </div>

                <div className="lab-glass-card">
                  <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                    <Sparkles className="size-4 text-primary" /> Plan with AI
                  </div>
                  <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                    Turn a weekly theme into ready-to-edit drafts.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3"
                    onClick={() => setAiPlanOpen(true)}
                  >
                    Start a plan
                  </Button>
                </div>
              </aside>
            </div>
          </div>
        ) : null}

        {/* STAGE 2: CREATE (Shared Creation Studio) */}
        {stage === "Create" ? (
          <>
            {composerActive ? (
              <SharedComposer
                key={`${editingItem?.id ?? "new"}-${composerFormat ?? "pick"}`}
                brandName={context.workspaceName}
                initialFormat={composerFormat}
                editingDeliverable={editingItem}
                onDone={() => {
                  setComposerActive(false);
                  setEditingItem(null);
                  setComposerFormat(null);
                }}
                onCancel={() => {
                  setComposerActive(false);
                  setEditingItem(null);
                  setComposerFormat(null);
                }}
              />
            ) : (
              <div className="lab-section-stack">
                <SharedComposer brandName={context.workspaceName} onDone={() => setStage("Plan")} />
                {draftItems.length > 0 ? (
                  <div className="lab-glass-card">
                    <h3 className="text-sm font-semibold">Recent standalone drafts</h3>
                    <div className="mt-2 divide-y">
                      {draftItems.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openEdit(item)}
                          className="flex w-full items-center justify-between py-3 text-left text-sm transition-colors hover:bg-muted/30"
                        >
                          <span className="flex items-center gap-2.5">
                            <ChannelFormatIcon
                              format={item.format}
                              className="size-4 text-muted-foreground"
                            />
                            <span>{item.title}</span>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {item.channelLabel} →
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </>
        ) : null}

        {/* STAGE 3: REVIEW */}
        {stage === "Review" ? (
          <div className="lab-section-grid items-start xl:grid-cols-[230px_minmax(0,1fr)_265px]">
            <aside className="lab-glass-card">
              <h2 className="text-sm font-semibold">
                Review queue <span className="text-muted-foreground">{reviewItems.length}</span>
              </h2>
              <div className="mt-4 space-y-1">
                {reviewItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedReviewId(item.id)}
                    className={`w-full rounded-md p-3 text-left transition-colors ${
                      activeReview?.id === item.id ? "bg-muted" : "hover:bg-muted/50"
                    }`}
                  >
                    <span className="block truncate text-sm font-medium">{item.title}</span>
                    <span className="mt-1 block text-xs text-muted-foreground">
                      {CHANNEL_META[item.format].label} · {STATUS_META[item.status].label}
                    </span>
                  </button>
                ))}
              </div>
            </aside>

            {activeReview ? (
              <>
                <section className="lab-glass-card">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span>
                      {CHANNEL_META[activeReview.format].label} · {activeReview.channelLabel}
                    </span>
                    {context.product === "agency" ? (
                      <LabPill tone="info">Client · {context.clientContact}</LabPill>
                    ) : null}
                  </div>
                  <h2 className="mt-2 text-xl font-semibold">{activeReview.title}</h2>
                  <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
                    <LabPill tone={STATUS_META[activeReview.status].tone}>
                      {STATUS_META[activeReview.status].label}
                    </LabPill>
                    <span>Version {activeReview.version}</span>
                    <span>· {activeReview.scheduledDayLabel}</span>
                  </div>

                  <div className="mx-auto mt-7 max-w-md overflow-hidden rounded-xl border bg-background/50">
                    <div className="flex items-center justify-between border-b p-4 text-xs font-medium">
                      <span>{context.workspaceName}</span>
                      <span className="text-muted-foreground">{activeReview.channelLabel}</span>
                    </div>
                    <div className="p-6">
                      <h3 className="text-base font-semibold">
                        {activeReview.headline || activeReview.title}
                      </h3>
                      <p className="mt-3 text-sm leading-6 text-muted-foreground">
                        {activeReview.body}
                      </p>
                    </div>
                  </div>

                  <div className="mt-6 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        updateDeliverable(activeReview.id, { status: "approved" });
                        toast.success(`Approved "${activeReview.title}".`);
                      }}
                    >
                      <Check className="size-4" />
                      Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        updateDeliverable(activeReview.id, { status: "changes_requested" });
                        toast.info(`Requested changes on "${activeReview.title}".`);
                      }}
                    >
                      <MessageSquare className="size-4" />
                      Request changes
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(activeReview)}>
                      Open in editor
                    </Button>
                  </div>
                </section>

                <aside className="lab-glass-card">
                  <h3 className="text-sm font-semibold">Feedback</h3>
                  <div className="mt-4 space-y-3">
                    {activeReview.comments.length ? (
                      activeReview.comments.map((entry) => (
                        <div key={entry.id} className="rounded-lg bg-muted/35 p-3 text-xs">
                          <span className="font-medium">
                            {entry.author} · {entry.role}
                          </span>
                          <p className="mt-1 leading-5 text-muted-foreground">{entry.body}</p>
                        </div>
                      ))
                    ) : (
                      <p className="text-xs text-muted-foreground">No comments yet.</p>
                    )}
                  </div>
                  <textarea
                    value={commentText}
                    onChange={(event) => setCommentText(event.target.value)}
                    className="mt-4 min-h-20 w-full rounded-md border bg-background/70 p-2.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    placeholder="Add a comment..."
                  />
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="outline"
                    disabled={!commentText.trim()}
                    onClick={() => {
                      addComment(activeReview.id, "You", "Team", commentText);
                      setCommentText("");
                    }}
                  >
                    Add comment
                  </Button>
                </aside>
              </>
            ) : (
              <div className="lab-glass-card text-sm text-muted-foreground">
                No always-on content waiting for review.
              </div>
            )}
          </div>
        ) : null}

        {/* STAGE 4: PUBLISH */}
        {stage === "Publish" ? (
          <div className="lab-glass-card">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold">Publishing queue</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Approved, scheduled, and published always-on content.
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => setStage("Plan")}>
                View plan
              </Button>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              {(["All", "Scheduled", "Published"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setPublishFilter(tab)}
                  className={`rounded-md px-3 py-1.5 text-xs ${
                    publishFilter === tab ? "bg-muted font-medium" : "text-muted-foreground"
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="mt-3 divide-y border-t">
              {alwaysOnItems
                .filter((item) => {
                  if (publishFilter === "Scheduled") {
                    return ["approved", "scheduled"].includes(item.status);
                  }
                  if (publishFilter === "Published") {
                    return item.status === "published";
                  }
                  return ["approved", "scheduled", "published"].includes(item.status);
                })
                .map((item) => (
                  <div key={item.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
                    <span className="rounded-lg bg-muted p-2 text-muted-foreground">
                      <ChannelFormatIcon format={item.format} className="size-4" />
                    </span>
                    <span className="min-w-0 flex-[1_1_180px]">
                      <span className="block text-sm font-medium">{item.title}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {CHANNEL_META[item.format].label} · {item.channelLabel}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {item.scheduledDayLabel} · {item.scheduledTime}
                    </span>
                    <LabPill tone={STATUS_META[item.status].tone}>
                      {STATUS_META[item.status].label}
                    </LabPill>
                    {item.status !== "published" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          updateDeliverable(item.id, { status: "published" });
                          toast.success(`Published "${item.title}".`);
                        }}
                      >
                        <Send className="size-3.5" />
                        Publish now
                      </Button>
                    ) : null}
                  </div>
                ))}
            </div>
          </div>
        ) : null}

        {/* STAGE 5: LIBRARY */}
        {stage === "Library" ? (
          <div className="lab-section-stack">
            <div className="lab-section flex flex-wrap items-center justify-between gap-3 px-[var(--lab-section-x)] py-3">
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    { key: "media", label: `Shared media (${media.length})` },
                    { key: "templates", label: "Evergreen templates" },
                    { key: "past", label: "Past content" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setLibraryTab(tab.key)}
                    className={`rounded-md px-2 py-1.5 text-xs transition-colors ${
                      libraryTab === tab.key
                        ? "bg-muted font-medium text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                Media uploads sync across Content &amp;{" "}
                <Link to={context.campaignsHref} className="underline hover:text-foreground">
                  Campaigns
                </Link>
              </span>
            </div>

            {libraryTab === "media" ? (
              <div className="lab-section-stack">
                <div className="lab-section flex flex-wrap items-center gap-2 px-[var(--lab-section-x)] py-3">
                  <input
                    className="h-9 min-w-0 flex-[1_1_230px] rounded-md border bg-background/70 px-3 text-xs outline-none sm:max-w-xs"
                    value={newAssetName}
                    onChange={(event) => setNewAssetName(event.target.value)}
                    placeholder="Upload demo photo or video..."
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={!newAssetName.trim()}
                    onClick={() => {
                      addMediaAsset(newAssetName, "Image", "Always-on Content");
                      setNewAssetName("");
                    }}
                  >
                    <Plus className="size-3.5" />
                    Add to shared media
                  </Button>
                </div>

                <div className="lab-section-grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
                  {media.map((asset) => (
                    <div key={asset.id} className="lab-section overflow-hidden">
                      <div
                        className={`flex aspect-[4/3] items-center justify-center ${
                          MEDIA_TONE[asset.tone] ?? MEDIA_TONE.stone
                        }`}
                      >
                        <ImageIcon className="size-7 text-muted-foreground/50" />
                      </div>
                      <div className="p-3">
                        <div className="truncate text-xs font-medium">{asset.name}</div>
                        <div className="mt-1 text-[11px] text-muted-foreground">
                          {asset.kind} · {asset.dimensions}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : libraryTab === "templates" ? (
              <div className="lab-section-grid sm:grid-cols-2">
                {EVERGREEN_TEMPLATES.map((tpl) => (
                  <div
                    key={tpl.name}
                    className="lab-glass-card flex items-start justify-between gap-3"
                  >
                    <div>
                      <ChannelFormatIcon
                        format={tpl.format}
                        className="size-4 text-muted-foreground"
                      />
                      <div className="mt-3 text-sm font-medium">{tpl.name}</div>
                      <div className="mt-1 text-xs text-muted-foreground">{tpl.detail}</div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => startNew(tpl.format)}>
                      Use
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="lab-glass-card divide-y">
                {alwaysOnItems
                  .filter((item) => item.status === "published")
                  .map((item) => (
                    <div key={item.id} className="flex items-center justify-between py-4 text-sm">
                      <div>
                        <div className="font-medium">{item.title}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {item.channelLabel}
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        {item.scheduledDayLabel}
                      </span>
                    </div>
                  ))}
              </div>
            )}
          </div>
        ) : null}
      </LabPage>

      {/* AI Plan modal */}
      {aiPlanOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setAiPlanOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Start an always-on content plan"
            className="w-full max-w-md rounded-xl border bg-background p-6 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <CalendarDays className="size-4" /> Marketing · Content
            </div>
            <h2 className="mt-3 text-lg font-semibold">Plan with AI</h2>
            <p className="mt-1.5 text-sm text-muted-foreground">
              What weekly theme or always-on content would you like to draft?
            </p>
            <textarea
              className="mt-4 min-h-24 w-full rounded-md border bg-transparent p-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              value={aiPlanPrompt}
              onChange={(event) => setAiPlanPrompt(event.target.value)}
              placeholder="e.g. Behind the roast + iced coffee recipes for early December"
            />
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAiPlanOpen(false)}>
                Close
              </Button>
              <Button onClick={handleGenerateAiPlan}>Add draft to plan</Button>
            </div>
          </div>
        </div>
      ) : null}
    </LabPageLayout>
  );
}
