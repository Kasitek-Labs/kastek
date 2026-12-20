import * as React from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { Input } from "@kasitek-labs/ui/input";

import {
  LabPage,
  LabPageLayout,
  LabPill,
  LabStatCard,
  LabStatGrid,
} from "@/shared/components/lab-page";

import {
  campaignSetupComplete,
  campaignStageAvailability,
  campaignSummary,
  dateRange,
  money,
  planFor,
} from "./campaign-planning";
import { CampaignBriefDialog } from "./campaign-brief";
import { AssignAgentDialog, CampaignMonitorBanner } from "../agents/campaign-agent-dialog";
import { useAgentsStore } from "../agents/agents-store";
import { useAssistant } from "../agents/contextual-assistant";
import { Bot, Sparkles } from "../icons";
import { CampaignsPlanView } from "./campaigns-plan-view";
import { CampaignRules } from "./campaign-rules";
import { CampaignReviewSection } from "./campaign-review";
import { CampaignDailyActions } from "./campaign-daily-actions";
import { CampaignAttentionList, ImpactSummary } from "./campaign-attention";
import {
  campaignHref,
  deriveCampaignAttention,
  deriveCampaignHealth,
  deriveCampaignPeriod,
  deriveQuickSendProgress,
} from "./campaign-insights";
import { Audience, Launch } from "./delivery";
import { localInstant, wallTime, zoneFor } from "./delivery-engine";
import { ContentList } from "./content-workspace";
import { ReviewQueue } from "./editorial-reviews";
import { dayAt } from "./lab-state";
import {
  CAMPAIGN_MODE_LABEL,
  CAMPAIGN_STATUS_META,
  CHANNEL_META,
  STATUS_META,
} from "./marketing-fixtures";
import { awaitChange, useMarketingStore } from "./marketing-store";
import type { CampaignDetailStage, MarketingWorkspaceContext } from "./marketing-types";
import { Results } from "./results";

type WorkspaceStage = CampaignDetailStage | "Rules";

const ALL_STAGES: WorkspaceStage[] = [
  "Overview",
  "Plan",
  "Audience",
  "Content",
  "Review",
  "Launch",
  "Results",
  "Rules",
];

export function CampaignsWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const { campaignId } = useParams();
  const [params, setParams] = useSearchParams();
  const assistant = useAssistant();
  const agentsStore = useAgentsStore();
  const canUseAgents = !agentsStore.scope.isReviewer && agentsStore.scope.actor !== "client";
  const {
    campaigns,
    deliverables,
    gates,
    schedules,
    series,
    state,
    actor,
    now,
    pauseCampaign,
    resumeCampaign,
    closeCampaign,
    toggleGate,
  } = useMarketingStore();

  const [resumeOpen, setResumeOpen] = React.useState(false);
  const [pauseOpen, setPauseOpen] = React.useState(false);
  const [closeOpen, setCloseOpen] = React.useState(false);
  const [pauseRevision, setPauseRevision] = React.useState<number | null>(null);
  const [resumeRevision, setResumeRevision] = React.useState<number | null>(null);
  const [closeRevision, setCloseRevision] = React.useState<number | null>(null);
  const [assignAgentOpen, setAssignAgentOpen] = React.useState(false);
  const [closureNote, setClosureNote] = React.useState("");
  const [missedChoices, setMissedChoices] = React.useState<
    Record<string, { action: "skip" | "reschedule"; when: string }>
  >({});
  const [missedScheduleChoices, setMissedScheduleChoices] = React.useState<
    Record<string, { action: "skip" | "reschedule"; when: string }>
  >({});
  const [briefOpen, setBriefOpen] = React.useState(() => params.get("resume") === "1");
  const dismissedBrief = React.useRef(false);

  const campaign = campaigns.find((c) => c.id === campaignId);
  React.useEffect(() => {
    if (campaign && campaign.setupComplete === false && !dismissedBrief.current)
      setBriefOpen(true);
  }, [campaign?.id, campaign?.setupComplete]);
  const backParams = new URLSearchParams(params);
  backParams.delete("stage");
  const back = context.campaignsHref + (backParams.size ? "?" + backParams : "");
  if (!campaign)
    return (
      <LabPageLayout>
        <LabPage title="Campaign unavailable" backHref={back} backLabel="Campaigns" />
      </LabPageLayout>
    );

  const canEdit = actor === "owner" || actor === "editor";
  const items = deliverables.filter((item) => item.campaignId === campaign.id);
  const hasDirect = campaign.channels.length
    ? campaign.channels.some((c) => c === "whatsapp" || c === "email")
    : items.some((i) => i.format === "whatsapp" || i.format === "email");
  const attempts = state.delivery.attempts.filter((a) => a.campaignId === campaign.id);
  const setupComplete = campaignSetupComplete(campaign);
  const availability = campaignStageAvailability(campaign, items, attempts);
  const stages = ALL_STAGES.filter((s) => {
    if (s === "Audience") return hasDirect;
    if (s === "Review") return availability.Review;
    if (s === "Launch") return availability.Launch;
    if (s === "Content") return availability.Content;
    return true;
  });

  const requestedStage = ALL_STAGES.find(
    (s) => s.toLowerCase() === params.get("stage")?.toLowerCase(),
  );
  const fallbackStage: WorkspaceStage =
    !setupComplete || campaign.status === "planning" ? "Plan" : "Overview";
  const requestedAllowed =
    requestedStage === "Audience"
      ? true
      : requestedStage
        ? availability[requestedStage as keyof typeof availability]
        : false;
  const stage: WorkspaceStage =
    requestedStage && requestedAllowed
      ? requestedStage
      : requestedStage
        ? fallbackStage
        : campaign.status === "planning"
          ? "Plan"
          : "Overview";


  const setStage = (next: WorkspaceStage) => {
    const query = new URLSearchParams(params);
    query.set("stage", next);
    query.delete("item");
    query.delete("attempt");
    query.delete("gate");
    query.delete("fix");
    setParams(query);
  };

  const plan = planFor(campaign);
  const quick = campaign.mode === "quick_send";
  const isOpenEnded =
    (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
  const tasks = gates.filter((g) => g.campaignId === campaign.id);
  const rollbackGates = tasks.filter((g) => g.category === "rollback");
  const openRollbackGates = rollbackGates.filter((g) => !g.done);
  const summary = campaignSummary(campaign, items, tasks);
  const needsHelp = attempts.filter((a) => ["held", "failed", "unknown"].includes(a.status));
  const missedAttempts = attempts.filter(
    (a) =>
      ["held", "queued", "processing"].includes(a.status) && (a.status === "held" || a.due <= now),
  );
  const campaignSchedules = schedules.filter((s) => s.campaignId === campaign.id);
  const missedSchedules = campaignSchedules.filter(
    (schedule) => schedule.active && schedule.nextAt != null && schedule.nextAt <= now,
  );
  const linkedSeries = series.filter((s) => s.campaignId === campaign.id);
  const status = CAMPAIGN_STATUS_META[campaign.status];
  const upcoming = items
    .filter((i) => i.scheduledDate && !["published", "live"].includes(i.status))
    .sort((a, b) =>
      (a.scheduledDate + a.scheduledTime).localeCompare(b.scheduledDate + b.scheduledTime),
    );
  const flowStages: WorkspaceStage[] = ["Overview", "Plan", "Audience", "Content", "Review", "Launch"];
  const nextFlow = flowStages.filter((candidate) => stages.includes(candidate));
  const currentFlowIndex = nextFlow.indexOf(stage);
  const next: WorkspaceStage | undefined =
    stage === "Launch" && stages.includes("Results")
      ? "Results"
      : currentFlowIndex >= 0
        ? nextFlow[currentFlowIndex + 1]
        : undefined;
  const stageName = (s: WorkspaceStage) =>
    quick && s === "Content" && hasDirect && !campaign.channels.includes("social")
      ? "Message"
      : quick && s === "Plan"
        ? "Details"
        : s;
  const stageNotice =
    requestedStage && !requestedAllowed
      ? !setupComplete
        ? "Finish campaign setup before opening " + stageName(requestedStage) + "."
        : "No reviewable or launch-ready content yet. Add or finish content before opening " +
          stageName(requestedStage) +
          "."
      : "";

  const zone = zoneFor(campaign);
  const defaultRescheduleWall = wallTime(now + 86400000, zone).slice(0, 16);
  const today = dayAt(now, zone);

  const linkParams = new URLSearchParams(params);
  for (const key of ["stage", "item", "attempt", "gate", "fix", "review", "section"])
    linkParams.delete(key);
  const attention = deriveCampaignAttention({
    state,
    campaign,
    context,
    zone,
    returnParams: linkParams,
  });
  const quickProgress = quick ? deriveQuickSendProgress(state, campaign) : null;
  const healthPeriod = deriveCampaignPeriod(
    state,
    campaign,
    zone,
    isOpenEnded ? 30 : 0,
  );
  const health = deriveCampaignHealth(
    state,
    campaign,
    zone,
    healthPeriod.summary,
  );
  const stateKey = campaign.cancelled ? "cancelled" : campaign.status;
  const waitingGates = tasks.filter(
    (gate) =>
      !gate.done &&
      (gate.dependsOn ?? []).some(
        (id) => !tasks.find((item) => item.id === id)?.done,
      ),
  );
  const audienceReviewed = Boolean(state.delivery.audiences[campaign.id]?.review);

  const todayWork: { key: string; label: string; detail: string; href: string }[] = [];
  if (stateKey === "planning") {
    if (!items.length)
      todayWork.push({
        key: "draft",
        label: "Draft campaign content",
        detail: "Add the first message or creative.",
        href: campaignHref(context, campaign.id, "Content", {}, linkParams),
      });
    if (summary.reviews > 0)
      todayWork.push({
        key: "review",
        label: `${summary.reviews} content item${summary.reviews === 1 ? "" : "s"} awaiting review`,
        detail: "Approve or resolve requested changes.",
        href: campaignHref(context, campaign.id, "Review", {}, linkParams),
      });
    if (summary.blocking > 0)
      todayWork.push({
        key: "tasks",
        label: `${summary.blocking} launch task${summary.blocking === 1 ? "" : "s"} need attention`,
        detail: "Clear blocking tasks and dependencies.",
        href: campaignHref(context, campaign.id, "Plan", {}, linkParams),
      });
    if (hasDirect && !audienceReviewed)
      todayWork.push({
        key: "audience",
        label: "Confirm campaign audience",
        detail: "Review eligibility before launch.",
        href: campaignHref(context, campaign.id, "Audience", {}, linkParams),
      });
  } else if (stateKey === "scheduled" || stateKey === "ongoing") {
    for (const gate of tasks) {
      if (gate.done || !gate.dueLabel || !/^\d{4}-\d{2}-\d{2}$/.test(gate.dueLabel))
        continue;
      if (gate.dueLabel > today) continue;
      todayWork.push({
        key: `gate:${gate.id}`,
        label: gate.title,
        detail: `${gate.owner} · ${gate.dueLabel < today ? "Overdue" : "Due today"}`,
        href:
          campaignHref(context, campaign.id, "Plan", { gate: gate.id }, linkParams) +
          `#gate-${gate.id}`,
      });
    }
    for (const item of items) {
      if (
        !item.scheduledDate ||
        item.scheduledDate > today ||
        ["published", "live"].includes(item.status)
      )
        continue;
      todayWork.push({
        key: `content:${item.id}`,
        label: item.title,
        detail: `${item.scheduledDate} ${item.scheduledTime} · ${STATUS_META[item.status].label}`,
        href: campaignHref(
          context,
          campaign.id,
          ["needs_review", "changes_requested"].includes(item.status)
            ? "Review"
            : "Content",
          { item: item.id },
          linkParams,
        ),
      });
    }
    for (const attempt of attempts) {
      if (!["queued", "processing"].includes(attempt.status)) continue;
      const dueDay = wallTime(attempt.due, zone).slice(0, 10);
      if (dueDay > today) continue;
      const item = items.find((entry) => entry.id === attempt.deliverableId);
      todayWork.push({
        key: `attempt:${attempt.id}`,
        label: `Send · ${item?.title ?? "Content"}`,
        detail: `${attempt.destination} · ${dueDay < today ? "Overdue" : "Due today"}`,
        href: campaignHref(
          context,
          campaign.id,
          "Launch",
          { item: attempt.deliverableId, attempt: attempt.id },
          linkParams,
        ),
      });
    }
  } else if (stateKey === "completed" && openRollbackGates.length) {
    for (const gate of openRollbackGates) {
      todayWork.push({
        key: `rollback:${gate.id}`,
        label: gate.title,
        detail: `${gate.owner} · Cleanup task`,
        href:
          campaignHref(context, campaign.id, "Plan", { gate: gate.id }, linkParams) +
          `#gate-${gate.id}`,
      });
    }
  }

  const stateDescription =
    stateKey === "planning"
      ? "Finish setup, review content and clear blocking tasks before launch."
      : stateKey === "scheduled"
        ? "Work is queued for the campaign window. Check readiness and dependencies."
        : stateKey === "ongoing"
          ? "Monitor delivery, pacing and target progress against the review cadence."
          : stateKey === "paused"
            ? "Scheduled work is held. Review missed work before resuming."
            : stateKey === "completed"
              ? "Results and receipts are retained. Independent series continue."
              : "Pending dispatches are stopped. Accepted work and results are retained.";

  function openResumeModal() {
    const init: Record<string, { action: "skip" | "reschedule"; when: string }> = {};
    for (const a of missedAttempts) {
      init[a.id] = { action: "skip", when: defaultRescheduleWall };
    }
    const scheduleInit: Record<string, { action: "skip" | "reschedule"; when: string }> = {};
    for (const schedule of missedSchedules) {
      scheduleInit[schedule.id] = { action: "skip", when: defaultRescheduleWall };
    }
    setMissedChoices(init);
    setMissedScheduleChoices(scheduleInit);
    setResumeRevision(state.revision);
    setResumeOpen(true);
  }

  async function confirmResume() {
    const reschedules: Record<string, number> = {};
    for (const a of missedAttempts) {
      const choice = missedChoices[a.id];
      if (choice?.action === "reschedule") {
        const instant = localInstant(choice.when, zone);
        if (!Number.isFinite(instant) || instant <= now) {
          toast.error("Choose a valid future date and time for rescheduled items.");
          return;
        }
        reschedules[a.id] = instant;
      }
    }
    const scheduleReschedules: Record<string, number> = {};
    for (const schedule of missedSchedules) {
      const choice = missedScheduleChoices[schedule.id];
      if (choice?.action === "reschedule") {
        const instant = localInstant(choice.when, zone);
        if (!Number.isFinite(instant) || instant <= now) {
          toast.error("Choose a valid future date and time for rescheduled occurrences.");
          return;
        }
        scheduleReschedules[schedule.id] = instant;
      }
    }
    if (!campaign) return;
    const result = await awaitChange(
      resumeCampaign(
        campaign.id,
        true,
        reschedules,
        scheduleReschedules,
        resumeRevision ?? undefined,
      ),
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not resume campaign.");
      return;
    }
    toast.success(
      missedAttempts.length || missedSchedules.length
        ? "Campaign resumed. Missed work handled explicitly."
        : "Campaign resumed.",
    );
    setResumeOpen(false);
  }

  async function confirmPause() {
    if (!campaign) return;
    const result = await awaitChange(
      pauseCampaign(campaign.id, pauseRevision ?? undefined),
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not pause campaign.");
      return;
    }
    toast.warning("Campaign paused. Scheduled work is held.");
    setPauseOpen(false);
  }

  async function confirmClosure() {
    if (!campaign) return;
    const note = closureNote.trim() || "Operational closure completed";
    const result = await awaitChange(
      closeCampaign(campaign.id, note, closeRevision ?? undefined),
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not close campaign.");
      return;
    }
    toast.success("Campaign closed. Pending dispatches stopped.");
    setCloseOpen(false);
    setClosureNote("");
  }

  const phaseTimeline = campaign.phases.map((phase) => {
    const start = phase.start || "";
    const end = phase.end || "";
    const active =
      !!start && !!end && start <= today && today <= end;
    const past = !!end && end < today;
    return { phase, active, past };
  });

  return (
    <LabPageLayout>
      <LabPage
        title={campaign.name}
        backHref={back}
        backLabel="Campaigns"
        description={[
          CAMPAIGN_MODE_LABEL[campaign.mode],
          isOpenEnded ? "Open-ended" : "Fixed window",
          plan.objective,
          plan.owner,
          campaign.dateRange,
        ].join(" · ")}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="lab-status-dot" data-tone={campaign.cancelled ? "neutral" : status.tone}>
              {campaign.cancelled ? "Cancelled" : status.label}
            </span>
            {canEdit &&
              !campaign.cancelled &&
              (campaign.status === "ongoing" || campaign.status === "scheduled") && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPauseRevision(state.revision);
                    setPauseOpen(true);
                  }}
                >
                  Pause campaign
                </Button>
              )}
            {canEdit && campaign.status === "paused" && !campaign.cancelled && (
              <Button variant="outline" size="sm" onClick={openResumeModal}>
                Resume campaign
              </Button>
            )}
            {canEdit && campaign.status !== "completed" && !campaign.cancelled && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCloseRevision(state.revision);
                  setCloseOpen(true);
                }}
              >
                Close campaign
              </Button>
            )}
            {canEdit && (
              <Button variant="outline" size="sm" asChild>
                <Link to={context.campaignsHref + "?duplicate=" + campaign.id}>Duplicate</Link>
              </Button>
            )}
            {canUseAgents && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAssignAgentOpen(true)}
                >
                  <Bot className="size-3.5" />
                  Assign agent
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    assistant.openAssistant({
                      campaignId: campaign.id,
                      prompt: `Why is campaign ${campaign.name} blocked and what evidence supports it?`,
                    })
                  }
                >
                  <Sparkles className="size-3.5" />
                  Ask AI
                </Button>
              </>
            )}
            {!setupComplete && canEdit ? (
              <Button size="sm" onClick={() => setBriefOpen(true)}>
                Resume setup
              </Button>
            ) : next ? (
              <Button size="sm" onClick={() => setStage(next)}>
                {stage === "Overview" ? "View plan" : "Next · " + stageName(next)}
              </Button>
            ) : null}
          </div>
        }
      >
        <nav className="lab-content-nav" aria-label="Campaign workspace stages">
          {stages.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStage(s)}
              aria-current={stage === s ? "page" : undefined}
              className={s === stage ? "is-active" : ""}
            >
              {stageName(s)}
              {s === "Review" && summary.reviews > 0 ? " (" + summary.reviews + ")" : ""}
            </button>
          ))}
        </nav>

        {stageNotice ? (
          <div className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs" role="alert">
            {stageNotice}
          </div>
        ) : null}

        {stage === "Overview" && (
          <>
            <CampaignMonitorBanner
              campaignId={campaign.id}
              campaignHref={`${context.campaignsHref}/${campaign.id}`}
            />
            {campaign.status === "paused" && !campaign.cancelled && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs">
                <div>
                  <strong className="font-semibold text-foreground">Campaign is paused.</strong>{" "}
                  <span className="text-muted-foreground">
                    Scheduled dispatches and recurring sends are held. Resuming requires reviewing
                    any missed items before restarting.
                  </span>
                </div>
                {canEdit && (
                  <Button size="sm" variant="outline" onClick={openResumeModal}>
                    Review missed work &amp; resume
                  </Button>
                )}
              </div>
            )}

            {campaign.cancelled && (
              <div className="mb-4 rounded-lg border border-status-danger/35 bg-status-danger/10 px-4 py-3 text-xs">
                <strong className="font-semibold text-foreground">Campaign cancelled.</strong>{" "}
                <span className="text-muted-foreground">
                  Pending dispatches are stopped. Accepted work, receipts and results are retained.
                </span>
              </div>
            )}

            {campaign.status === "completed" && campaign.closureNote && (
              <div className="mb-4 rounded-lg border bg-secondary/20 px-4 py-3 text-xs">
                <strong className="font-semibold text-foreground">Operational closure</strong>
                <span className="ml-2 text-muted-foreground">
                  {campaign.closureNote}
                  {campaign.closedAt ? ` · Closed ${dayAt(campaign.closedAt, zone)}` : ""}
                </span>
              </div>
            )}

            <section className="lab-glass-card space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-foreground">{summary.next}</span>
                    <LabPill tone="info">{health.executionLabel}</LabPill>
                    <LabPill tone={health.tone}>{health.label}</LabPill>
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {stateDescription}
                  </div>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (!setupComplete) {
                      setBriefOpen(true);
                      return;
                    }
                    setStage(
                      campaign.cancelled
                        ? "Results"
                        : campaign.status === "completed"
                          ? "Results"
                          : needsHelp.length
                            ? "Launch"
                            : summary.blocking
                              ? "Plan"
                              : summary.reviews
                                ? "Review"
                                : availability.Launch && summary.approved >= items.length && items.length
                                  ? "Launch"
                                  : "Content",
                    );
                  }}
                >
                  {!setupComplete
                    ? "Resume setup"
                    : campaign.cancelled
                      ? "View results"
                      : campaign.status === "completed"
                        ? "View results"
                        : needsHelp.length
                          ? "Resolve issues"
                          : summary.blocking
                            ? "Check tasks"
                            : summary.reviews
                              ? "Review content"
                              : availability.Launch && summary.approved >= items.length && items.length
                                ? "View launch"
                                : "Manage content"}
                </Button>
              </div>

              <dl className="grid gap-3 border-t pt-3 text-xs sm:grid-cols-2 lg:grid-cols-5">
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Owner</dt>
                  <dd className="mt-0.5 break-words font-medium text-foreground">{plan.owner}</dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Target</dt>
                  <dd className="mt-0.5 break-words font-medium text-foreground">
                    {plan.target != null
                      ? `${plan.target} ${plan.metric || "target"}`
                      : campaign.brief.targetRevenue || plan.metric || "No target"}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Progress</dt>
                  <dd className="mt-0.5 break-words font-medium text-foreground">
                    {health.hasData
                      ? `${health.target.actual ?? "—"} / ${health.target.target ?? "—"} ${health.target.metric}`
                      : "No data yet"}
                    {health.target.progress != null ? ` · ${health.target.progress}%` : ""}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Deadline</dt>
                  <dd className="mt-0.5 break-words font-medium text-foreground">
                    {isOpenEnded
                      ? "No end date"
                      : plan.end
                        ? `${dayAt(campaign.nextReviewAt ?? Date.parse(plan.end + "T12:00:00Z"), zone) && plan.end}`
                        : campaign.dateRange}
                  </dd>
                </div>
                <div className="min-w-0">
                  <dt className="text-muted-foreground">Business health</dt>
                  <dd className="mt-0.5 break-words font-medium text-foreground">
                    {health.reasons[0] ?? health.label}
                  </dd>
                </div>
              </dl>

              <div className="border-t pt-3">
                <CampaignDailyActions
                  campaign={campaign}
                  context={context}
                  zone={zone}
                  canEdit={canEdit}
                />
              </div>
            </section>

            <section className="lab-section space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">Needs attention</h2>
                  <p className="text-xs text-muted-foreground">
                    {attention.length
                      ? `${attention.length} open item${attention.length === 1 ? "" : "s"} · clears when the underlying issue is resolved.`
                      : "Nothing needs attention right now."}
                  </p>
                </div>
                <Link
                  to={context.contentHref + "?view=publish"}
                  className="text-xs font-medium text-foreground underline hover:opacity-80"
                >
                  Publish queue
                </Link>
              </div>
              <CampaignAttentionList
                items={attention}
                emptyText="No failures, missing setup, blocked tasks or overdue reviews."
              />
            </section>

            <section className="lab-section space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Today&apos;s work</h2>
                <span className="text-xs text-muted-foreground">{today} · {zone}</span>
              </div>
              {todayWork.length ? (
                <div className="divide-y rounded-lg border">
                  {todayWork.slice(0, 10).map((work) => (
                    <Link
                      key={work.key}
                      to={work.href}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs hover:bg-muted/40"
                    >
                      <span className="min-w-0 break-words font-medium text-foreground">
                        {work.label}
                      </span>
                      <span className="text-muted-foreground">{work.detail}</span>
                    </Link>
                  ))}
                  {todayWork.length > 10 && (
                    <p className="px-3 py-2 text-xs text-muted-foreground">
                      +{todayWork.length - 10} more items
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {stateKey === "paused"
                    ? "Paused. Review missed work before resuming."
                    : stateKey === "cancelled"
                      ? "Campaign cancelled. No daily work scheduled."
                      : stateKey === "completed"
                        ? "Campaign completed. Review results and recorded decisions."
                        : "Nothing due today."}
                </p>
              )}
            </section>

            <LabStatGrid>
              <LabStatCard
                label="Target progress"
                value={
                  health.hasData
                    ? health.target.actual != null
                      ? `${health.target.actual}${health.target.target != null ? ` / ${health.target.target}` : ""}`
                      : "—"
                    : "No data yet"
                }
                hint={
                  health.target.unknownReason ??
                  (health.target.previous == null
                    ? "No prior comparable data"
                    : `${health.target.note}`)
                }
              />
              <LabStatCard
                label="Delivery health"
                value={`${health.delivery.failed + health.delivery.unknown} issues`}
                hint={`${health.delivery.accepted} accepted · ${health.delivery.held} held · ${health.delivery.queued} queued`}
              />
              <LabStatCard
                label="Spend pacing"
                value={
                  health.spend.percent != null
                    ? `${health.spend.percent}%`
                    : health.spend.capMinor != null
                      ? money(health.spend.spendMinor)
                      : "No cap"
                }
                hint={
                  health.spend.capMinor != null
                    ? `${money(health.spend.spendMinor)} of ${money(health.spend.capMinor)}${health.spend.resetsOn ? ` · resets ${health.spend.resetsOn}` : ""}`
                    : "Add a spend cap in Plan"
                }
              />
              <LabStatCard
                label="Creative health"
                value={health.fatigue.flagged ? "Refresh due" : "OK"}
                hint={`Next refresh: ${health.fatigue.nextRefreshLabel}`}
              />
            </LabStatGrid>

            {quick && quickProgress && (
              <section className="lab-section space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Quick send status</h2>
                    <p className="text-xs text-muted-foreground">
                      Eligibility, test and batch progress from recorded attempts.
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setStage("Launch")}>
                    Open launch
                  </Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3 text-xs">
                    <div className="font-medium text-muted-foreground">Eligibility</div>
                    <div className="mt-1 text-sm font-semibold text-foreground">
                      {Object.keys(quickProgress.eligibleByChannel).length
                        ? Object.entries(quickProgress.eligibleByChannel)
                            .map(
                              ([channel, count]) =>
                                `${channel === "whatsapp" ? "WhatsApp" : "Email"} ${count}`,
                            )
                            .join(" · ")
                        : "Public channels"}
                    </div>
                    <div className="mt-0.5 text-muted-foreground">
                      {audienceReviewed ? "Audience reviewed" : "Audience not reviewed"}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3 text-xs">
                    <div className="font-medium text-muted-foreground">Test</div>
                    <div className="mt-1 text-sm font-semibold text-foreground">
                      {quickProgress.lastTest ? "Test recorded" : "No test recorded"}
                    </div>
                    <div className="mt-0.5 text-muted-foreground">
                      {quickProgress.lastTest
                        ? `${quickProgress.lastTest.destination} · ${wallTime(quickProgress.lastTest.at, zone).replace("T", " ")}`
                        : "Send a test from launch before sending."}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3 text-xs">
                    <div className="font-medium text-muted-foreground">Batch progress</div>
                    <div className="mt-1 text-sm font-semibold text-foreground">
                      {quickProgress.sent} sent · {quickProgress.remaining} remaining ·{" "}
                      {quickProgress.failed} failed
                    </div>
                    <div className="mt-0.5 text-muted-foreground">
                      {quickProgress.total || attempts.length} planned recipients
                      {quickProgress.inFlight ? ` · ${quickProgress.inFlight} in flight` : ""}
                    </div>
                  </div>
                </div>
                {quickProgress.failedRecipients.length > 0 && (
                  <div className="rounded-lg border border-red-500/30 bg-red-500/[0.04] p-3 text-xs">
                    <div className="font-medium text-foreground">Failed recipients</div>
                    <div className="mt-1.5 grid gap-1.5">
                      {quickProgress.failedRecipients.slice(0, 8).map((row) => (
                        <Link
                          key={row.id}
                          to={campaignHref(
                            context,
                            campaign.id,
                            "Launch",
                            { item: row.deliverableId, attempt: row.id },
                            linkParams,
                          )}
                          className="flex flex-wrap items-center justify-between gap-2 hover:underline"
                        >
                          <span className="break-words text-foreground">{row.destination}</span>
                          <span className="text-muted-foreground">
                            {row.status}
                            {row.reason ? ` · ${row.reason}` : ""}
                          </span>
                        </Link>
                      ))}
                      {quickProgress.failedRecipients.length > 8 && (
                        <p className="text-muted-foreground">
                          +{quickProgress.failedRecipients.length - 8} more failed recipients
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {campaign.mode === "multi_phase" && (
              <section className="lab-section space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">Launch plan</h2>
                    <p className="text-xs text-muted-foreground">
                      Phase timeline, dependencies, offer, budget and cleanup.
                    </p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => setStage("Plan")}>
                    Open plan
                  </Button>
                </div>
                <div className="grid gap-3 lg:grid-cols-2">
                  <div className="rounded-lg border p-3 text-xs">
                    <div className="font-medium text-muted-foreground">Phase timeline</div>
                    <div className="mt-2 space-y-1.5">
                      {phaseTimeline.map(({ phase, active, past }) => (
                        <div
                          key={phase.id}
                          className="flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="min-w-0 break-words font-medium text-foreground">
                            {phase.title}
                          </span>
                          <span className="text-muted-foreground">
                            {phase.window || dateRange(phase.start, phase.end)}
                            {active ? " · Current" : past ? " · Past" : " · Upcoming"}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-3">
                    <div className="rounded-lg border p-3 text-xs">
                      <div className="font-medium text-muted-foreground">Offer &amp; budget</div>
                      <div className="mt-1 break-words text-foreground">
                        {[campaign.brief.offerSummary, campaign.brief.promoCode && `Code ${campaign.brief.promoCode}`]
                          .filter(Boolean)
                          .join(" · ") || "No offer set"}
                      </div>
                      <div className="mt-0.5 text-muted-foreground">
                        Budget: {campaign.brief.budgetTotal || money(plan.budgetMinor)}
                      </div>
                    </div>
                    <div className="rounded-lg border p-3 text-xs">
                      <div className="font-medium text-muted-foreground">Dependencies &amp; cleanup</div>
                      <div className="mt-1 break-words text-foreground">
                        {waitingGates.length
                          ? `Waiting on: ${waitingGates.map((gate) => gate.title).join(", ")}`
                          : "No task dependencies waiting"}
                      </div>
                      <div className="mt-0.5 text-muted-foreground">
                        Cleanup {rollbackGates.length - openRollbackGates.length} /{" "}
                        {rollbackGates.length} done
                        {openRollbackGates.length
                          ? ` · Open: ${openRollbackGates.map((gate) => gate.title).join(", ")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            )}

            <CampaignReviewSection
              campaign={campaign}
              zone={zone}
              canEdit={canEdit}
              openEnded={isOpenEnded}
            />

            <section className="lab-section divide-y">
              <h2 className="p-4 text-sm font-semibold">Upcoming content</h2>
              {upcoming.length ? (
                upcoming.map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    className="flex w-full flex-wrap items-center justify-between gap-3 p-4 text-left text-sm hover:bg-muted/40"
                    onClick={() => setStage("Content")}
                  >
                    <span>{i.title}</span>
                    <span className="text-xs text-muted-foreground">
                      {i.scheduledDate} · {i.scheduledTime} · {zone}
                    </span>
                    <LabPill tone={STATUS_META[i.status].tone}>
                      {STATUS_META[i.status].label}
                    </LabPill>
                  </button>
                ))
              ) : (
                <p className="p-4 text-sm text-muted-foreground">Nothing scheduled</p>
              )}
            </section>
            {campaign.status === "completed" && <Results campaignId={campaign.id} />}
          </>
        )}

        {stage === "Plan" && (
          <CampaignsPlanView
            key={campaign.id}
            campaign={campaign}
            onJumpToStage={setStage}
            context={context}
          />
        )}

        {stage === "Audience" &&
          (hasDirect ? (
            <Audience campaignId={campaign.id} />
          ) : (
            <section className="lab-section space-y-3 p-5">
              <h2 className="text-sm font-semibold text-foreground">
                No direct outreach channels selected
              </h2>
              <p className="text-xs leading-5 text-muted-foreground">
                This campaign runs on public channels (
                {campaign.channels.map((c) => CHANNEL_META[c].shortLabel).join(", ") || "none yet"}
                ). Audience lists and contacts are only required if you add WhatsApp or Email in the
                campaign brief.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => setStage("Content")}>
                  Go to Content
                </Button>
                <Button size="sm" variant="outline" onClick={() => setStage("Plan")}>
                  Edit channels in Plan
                </Button>
              </div>
            </section>
          ))}

        {stage === "Content" && availability.Content && (
          <ContentList
            campaignId={campaign.id}
            onQuickDone={quick ? () => setStage("Review") : undefined}
          />
        )}
        {stage === "Review" && availability.Review && (
          <ReviewQueue campaignId={campaign.id} />
        )}
        {stage === "Launch" && availability.Launch && <Launch campaignId={campaign.id} />}
        {stage === "Results" && <Results campaignId={campaign.id} />}
        {stage === "Rules" && (
          <CampaignRules campaign={campaign} zone={zone} canEdit={canEdit} />
        )}
      </LabPage>

      {/* Pause impact preview */}
      <Dialog open={pauseOpen} onOpenChange={setPauseOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Pause campaign?</DialogTitle>
            <DialogDescription>
              Eligible future work is held while paused. Accepted attempts, receipts and results
              stay recorded and cannot be recalled.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <ImpactSummary action="pause" attempts={attempts} />
            <p className="text-muted-foreground">
              Recurring schedules pause with the campaign. Any missed occurrences will be shown for
              an explicit skip or reschedule when you resume.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setPauseOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmPause}>Pause and hold work</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Missed-Work Review Dialog on Resume */}
      <Dialog open={resumeOpen} onOpenChange={setResumeOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Resume campaign &amp; review missed work</DialogTitle>
            <DialogDescription>
              Missed occurrences while paused are never replayed automatically. Choose whether to
              skip or reschedule each held item.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <ImpactSummary action="resume" attempts={attempts} />
            {missedAttempts.length ? (
              missedAttempts.map((a) => {
                const item = deliverables.find((d) => d.id === a.deliverableId);
                const choice = missedChoices[a.id] ?? {
                  action: "skip" as const,
                  when: defaultRescheduleWall,
                };
                return (
                  <div key={a.id} className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {item?.title ?? "Deliverable"} · {a.destination}
                      </span>
                      <LabPill tone="warning">{a.status}</LabPill>
                    </div>
                    <div className="text-muted-foreground">
                      Original due: {wallTime(a.due, zone).replace("T", " ")} ({zone})
                    </div>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={"missed_" + a.id}
                          checked={choice.action === "skip"}
                          onChange={() =>
                            setMissedChoices((prev) => ({
                              ...prev,
                              [a.id]: { ...choice, action: "skip" },
                            }))
                          }
                        />
                        Skip missed item
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          name={"missed_" + a.id}
                          checked={choice.action === "reschedule"}
                          onChange={() =>
                            setMissedChoices((prev) => ({
                              ...prev,
                              [a.id]: { ...choice, action: "reschedule" },
                            }))
                          }
                        />
                        Reschedule
                      </label>
                      {choice.action === "reschedule" && (
                        <Input
                          type="datetime-local"
                          className="h-8 w-48 text-xs"
                          value={choice.when}
                          onChange={(e) =>
                            setMissedChoices((prev) => ({
                              ...prev,
                              [a.id]: { ...choice, when: e.target.value },
                            }))
                          }
                        />
                      )}
                    </div>
                  </div>
                );
              })
            ) : !missedSchedules.length ? (
              <div className="rounded-lg border bg-secondary/20 p-3 text-muted-foreground">
                No held or missed dispatches need manual action. Recurring schedules will wait for
                their next valid future occurrence.
              </div>
            ) : null}
            {missedSchedules.length ? (
              <div className="space-y-2">
                <div className="font-semibold text-foreground">
                  Missed recurring occurrences ({missedSchedules.length})
                </div>
                <p className="text-muted-foreground">
                  Missed occurrences are never replayed automatically. Skip or reschedule each
                  one explicitly.
                </p>
                {missedSchedules.map((schedule) => {
                  const choice = missedScheduleChoices[schedule.id] ?? {
                    action: "skip" as const,
                    when: defaultRescheduleWall,
                  };
                  return (
                    <div key={schedule.id} className="space-y-2 rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-foreground">
                          {schedule.title} · {schedule.cadence}
                        </span>
                        <LabPill tone="warning">Missed</LabPill>
                      </div>
                      <div className="text-muted-foreground">
                        Original next run:{" "}
                        {schedule.nextAt
                          ? wallTime(schedule.nextAt, schedule.timezone || zone).replace("T", " ")
                          : "Unknown"}{" "}
                        ({schedule.timezone || zone})
                      </div>
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <label className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={"missed_schedule_" + schedule.id}
                            checked={choice.action === "skip"}
                            onChange={() =>
                              setMissedScheduleChoices((prev) => ({
                                ...prev,
                                [schedule.id]: { ...choice, action: "skip" },
                              }))
                            }
                          />
                          Skip missed occurrence
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input
                            type="radio"
                            name={"missed_schedule_" + schedule.id}
                            checked={choice.action === "reschedule"}
                            onChange={() =>
                              setMissedScheduleChoices((prev) => ({
                                ...prev,
                                [schedule.id]: { ...choice, action: "reschedule" },
                              }))
                            }
                          />
                          Reschedule next run
                        </label>
                        {choice.action === "reschedule" && (
                          <Input
                            type="datetime-local"
                            className="h-8 w-48 text-xs"
                            value={choice.when}
                            onChange={(e) =>
                              setMissedScheduleChoices((prev) => ({
                                ...prev,
                                [schedule.id]: { ...choice, when: e.target.value },
                              }))
                            }
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setResumeOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmResume}>Confirm &amp; resume</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Operational Closure Dialog */}
      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Operational closure · {campaign.name}</DialogTitle>
            <DialogDescription>
              Closing stops all pending or held dispatches and marks the campaign completed.
              Independent editorial series stay active.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-xs">
            <ImpactSummary action="close" attempts={attempts} />
            {rollbackGates.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-foreground">
                  Cleanup &amp; rollback checkpoints ({rollbackGates.length - openRollbackGates.length}/
                  {rollbackGates.length} done)
                </div>
                {rollbackGates.map((g) => (
                  <label
                    key={g.id}
                    className="flex items-start gap-2 rounded-lg border p-2.5 text-foreground"
                  >
                    <input
                      type="checkbox"
                      checked={g.done}
                      onChange={() => toggleGate(g.id)}
                      className="mt-0.5"
                    />
                    <span>
                      <span className="font-medium">{g.title}</span>
                      {g.detail ? (
                        <span className="block text-muted-foreground">{g.detail}</span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <label className="grid gap-1.5 font-medium text-muted-foreground">
              Closure note
              <Input
                placeholder="e.g. Promo codes expired, banners removed, final receipts logged"
                value={closureNote}
                onChange={(e) => setClosureNote(e.target.value)}
              />
            </label>
            {linkedSeries.length > 0 && (
              <div className="rounded-lg border bg-secondary/20 p-3 text-muted-foreground">
                Linked series ({linkedSeries.map((s) => s.name).join(", ")}) will remain active
                independently after this campaign closes.
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCloseOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmClosure}>
              {openRollbackGates.length ? "Close with open cleanup items" : "Close campaign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {briefOpen && !campaign.cancelled && campaign.status !== "completed" && canEdit ? (
        <CampaignBriefDialog
          campaign={campaign}
          initialStep={
            campaign.setupStep && campaign.setupStep !== "type"
              ? campaign.setupStep
              : undefined
          }
          onClose={() => {
            dismissedBrief.current = true;
            setBriefOpen(false);
            if (params.has("resume")) {
              const next = new URLSearchParams(params);
              next.delete("resume");
              setParams(next, { replace: true });
            }
          }}
        />
      ) : null}
      <AssignAgentDialog
        open={assignAgentOpen}
        onOpenChange={setAssignAgentOpen}
        campaign={{ id: campaign.id, name: campaign.name }}
        campaignHref={`${context.campaignsHref}/${campaign.id}`}
      />
    </LabPageLayout>
  );
}
