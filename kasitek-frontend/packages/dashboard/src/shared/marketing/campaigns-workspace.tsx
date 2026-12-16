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

import { campaignSummary, planFor } from "./campaign-planning";
import { CampaignsPlanView } from "./campaigns-plan-view";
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
import { useMarketingStore } from "./marketing-store";
import type { CampaignDetailStage, MarketingWorkspaceContext } from "./marketing-types";
import { Results } from "./results";

const ALL_STAGES: CampaignDetailStage[] = [
  "Overview",
  "Plan",
  "Audience",
  "Content",
  "Review",
  "Launch",
  "Results",
];

export function CampaignsWorkspace({ context }: { context: MarketingWorkspaceContext }) {
  const { campaignId } = useParams();
  const [params, setParams] = useSearchParams();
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
    updateCampaign,
  } = useMarketingStore();

  const [resumeOpen, setResumeOpen] = React.useState(false);
  const [closeOpen, setCloseOpen] = React.useState(false);
  const [closureNote, setClosureNote] = React.useState("");
  const [missedChoices, setMissedChoices] = React.useState<
    Record<string, { action: "skip" | "reschedule"; when: string }>
  >({});

  const campaign = campaigns.find((c) => c.id === campaignId);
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
  const hasDirect =
    campaign.channels.some((c) => c === "whatsapp" || c === "email") ||
    items.some((i) => i.format === "whatsapp" || i.format === "email");
  const stages = hasDirect ? ALL_STAGES : ALL_STAGES.filter((s) => s !== "Audience");

  const requestedStage = ALL_STAGES.find(
    (s) => s.toLowerCase() === params.get("stage")?.toLowerCase(),
  );
  const stage: CampaignDetailStage =
    requestedStage ?? (campaign.status === "planning" ? "Plan" : "Overview");

  const setStage = (next: CampaignDetailStage) => {
    const query = new URLSearchParams(params);
    query.set("stage", next);
    setParams(query);
  };

  const plan = planFor(campaign);
  const quick = campaign.mode === "quick_send";
  const isOpenEnded = (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
  const tasks = gates.filter((g) => g.campaignId === campaign.id);
  const rollbackGates = tasks.filter((g) => g.category === "rollback");
  const openRollbackGates = rollbackGates.filter((g) => !g.done);
  const summary = campaignSummary(campaign, items, tasks);
  const attempts = state.delivery.attempts.filter((a) => a.campaignId === campaign.id);
  const needsHelp = attempts.filter((a) => ["held", "failed", "unknown"].includes(a.status));
  const missedAttempts = attempts.filter(
    (a) =>
      ["held", "queued", "processing"].includes(a.status) && (a.status === "held" || a.due <= now),
  );
  const campaignSchedules = schedules.filter((s) => s.campaignId === campaign.id);
  const linkedSeries = series.filter((s) => s.campaignId === campaign.id);
  const status = CAMPAIGN_STATUS_META[campaign.status];
  const upcoming = items
    .filter((i) => i.scheduledDate && !["published", "live"].includes(i.status))
    .sort((a, b) =>
      (a.scheduledDate + a.scheduledTime).localeCompare(b.scheduledDate + b.scheduledTime),
    );
  const currentIndex = stages.indexOf(stage);
  const next = currentIndex >= 0 ? stages[currentIndex + 1] : undefined;
  const stageName = (s: CampaignDetailStage) =>
    quick && s === "Content" && hasDirect && !campaign.channels.includes("social")
      ? "Message"
      : quick && s === "Plan"
        ? "Details"
        : s;

  const zone = zoneFor(campaign);
  const defaultRescheduleWall = wallTime(now + 86400000, zone).slice(0, 16);

  function openResumeModal() {
    const init: Record<string, { action: "skip" | "reschedule"; when: string }> = {};
    for (const a of missedAttempts) {
      init[a.id] = { action: "skip", when: defaultRescheduleWall };
    }
    setMissedChoices(init);
    setResumeOpen(true);
  }

  function confirmResume() {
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
    if (campaign && resumeCampaign(campaign.id, true, reschedules)) {
      toast.success(
        missedAttempts.length
          ? "Campaign resumed. Missed work handled explicitly."
          : "Campaign resumed.",
      );
      setResumeOpen(false);
    }
  }

  function confirmClosure() {
    const note = closureNote.trim() || "Operational closure completed";
    if (campaign && closeCampaign(campaign.id, note)) {
      toast.success("Campaign closed. Pending dispatches stopped.");
      setCloseOpen(false);
      setClosureNote("");
    }
  }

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
            {canEdit && (campaign.status === "ongoing" || campaign.status === "scheduled") && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  if (pauseCampaign(campaign.id)) {
                    toast.warning("Campaign paused. Scheduled work is held.");
                  }
                }}
              >
                Pause campaign
              </Button>
            )}
            {canEdit && campaign.status === "paused" && (
              <Button variant="outline" size="sm" onClick={openResumeModal}>
                Resume campaign
              </Button>
            )}
            {canEdit && campaign.status !== "completed" && !campaign.cancelled && (
              <Button variant="outline" size="sm" onClick={() => setCloseOpen(true)}>
                Close campaign
              </Button>
            )}
            {canEdit && (
              <Button variant="outline" size="sm" asChild>
                <Link to={context.campaignsHref + "?duplicate=" + campaign.id}>Duplicate</Link>
              </Button>
            )}
            {next && (
              <Button size="sm" onClick={() => setStage(next)}>
                {stage === "Overview" ? "View plan" : "Next · " + stageName(next)}
              </Button>
            )}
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

        {stage === "Overview" && (
          <>
            {campaign.status === "paused" && (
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
                    Review missed work & resume
                  </Button>
                )}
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

            <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-sm font-semibold">{summary.next}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {campaign.brief.goal || plan.metric} {plan.target ?? ""} ·{" "}
                  {campaign.channels.map((f) => CHANNEL_META[f].shortLabel).join(" · ")}
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setStage(
                    campaign.status === "completed"
                      ? "Results"
                      : needsHelp.length
                        ? "Launch"
                        : summary.blocking
                          ? "Plan"
                          : summary.reviews
                            ? "Review"
                            : summary.approved < items.length || !items.length
                              ? "Content"
                              : "Launch",
                  )
                }
              >
                {campaign.status === "completed"
                  ? "View results"
                  : needsHelp.length
                    ? "Resolve issues"
                    : summary.blocking
                      ? "Check tasks"
                      : summary.reviews
                        ? "Review content"
                        : summary.approved < items.length || !items.length
                          ? "Manage content"
                          : "View launch"}
              </Button>
            </div>

            <LabStatGrid>
              <LabStatCard
                label="Content ready"
                value={summary.approved + " / " + items.length}
                hint={summary.completed + " live or published"}
              />
              <LabStatCard
                label="Open checks"
                value={summary.blocking}
                hint={tasks.filter((g) => !g.done).length + " outstanding tasks"}
              />
              <LabStatCard
                label="Delivery issues"
                value={needsHelp.length}
                hint={attempts.length + " attempts"}
              />
              <LabStatCard
                label="Spend cap"
                value={campaign.brief.budgetTotal}
                hint={campaign.brief.targetRevenue || campaign.brief.measurement || "No target"}
              />
            </LabStatGrid>

            {isOpenEnded && (
              <section className="lab-section space-y-3 p-4" aria-label="Active programme cadence">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Active programme review & pacing
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Current 30-day period vs previous comparable period · Review cadence
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <LabPill tone="info">
                      Next review:{" "}
                      {campaign.nextReviewAt ? dayAt(campaign.nextReviewAt, zone) : "Set date"}
                    </LabPill>
                    {canEdit && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (
                            updateCampaign(campaign.id, {
                              nextReviewAt: now + 7 * 86400000,
                            })
                          ) {
                            toast.success("Review logged. Next review scheduled in 7 days.");
                          }
                        }}
                      >
                        Log review (+7d)
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border p-3">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Current period vs target
                    </div>
                    <div className="mt-1 text-base font-semibold text-foreground">
                      {campaign.liveStats?.primaryMetricValue ?? "In progress"}
                      {plan.target ? (
                        <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                          / {plan.target} {plan.metric}
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      Previous 30d comparable: {campaign.liveStats ? "312 leads (+23%)" : "Baseline period"}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Next creative refresh
                    </div>
                    <div className="mt-1 text-sm font-semibold text-foreground">
                      {campaignSchedules[0]?.title ?? linkedSeries[0]?.name ?? "Not scheduled"}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {campaignSchedules[0]?.nextRunLabel ??
                        (linkedSeries[0] ? `Next edition ${linkedSeries[0].nextDate}` : "Add schedule in Plan")}
                    </div>
                  </div>
                  <div className="rounded-lg border p-3">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Monthly pacing
                    </div>
                    <div className="mt-1 text-sm font-semibold text-foreground">
                      {campaign.liveStats
                        ? `${campaign.liveStats.monthlySpendToDate} / ${campaign.liveStats.monthlyBudgetCap}`
                        : campaign.brief.budgetTotal}
                    </div>
                    <div className="mt-0.5 text-xs text-muted-foreground">
                      {campaign.liveStats?.healthNote ?? "Review budget cap in Plan"}
                    </div>
                  </div>
                </div>
              </section>
            )}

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

        {stage === "Content" && (
          <ContentList
            campaignId={campaign.id}
            onQuickDone={quick ? () => setStage("Review") : undefined}
          />
        )}
        {stage === "Review" && <ReviewQueue campaignId={campaign.id} />}
        {stage === "Launch" && <Launch campaignId={campaign.id} />}
        {stage === "Results" && <Results campaignId={campaign.id} />}
      </LabPage>

      {/* Missed-Work Review Dialog on Resume */}
      <Dialog open={resumeOpen} onOpenChange={setResumeOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Resume campaign & review missed work</DialogTitle>
            <DialogDescription>
              Missed occurrences while paused are never replayed automatically. Choose whether to
              skip or reschedule each held item.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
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
            ) : (
              <div className="rounded-lg border bg-secondary/20 p-3 text-muted-foreground">
                No held or missed dispatches need manual action. Recurring schedules will wait for
                their next valid future occurrence.
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setResumeOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmResume}>Confirm & resume</Button>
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
            {rollbackGates.length > 0 && (
              <div className="space-y-2">
                <div className="font-semibold text-foreground">
                  Cleanup & rollback checkpoints ({rollbackGates.length - openRollbackGates.length}/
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
    </LabPageLayout>
  );
}
