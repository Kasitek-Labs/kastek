import * as React from "react";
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
import { LabPill } from "@/shared/components/lab-page";
import { CampaignBriefDialog } from "./campaign-brief";
import { ImpactSummary } from "./campaign-attention";
import {
  deriveAudienceRefresh,
  deriveLeadReviewRows,
} from "./campaign-insights";
import {
  dateRange,
  nextReviewAtFor,
  planFor,
  reviewCadenceFor,
  shiftDate,
  type CampaignPlan,
} from "./campaign-planning";
import { dayLabel } from "./editorial";
import { dayAt, defaultDestinations, type LabState } from "./lab-state";
import {
  reviewedAudience,
  rulesFor,
  scopeKey,
} from "./delivery-audience";
import { zoneFor } from "./delivery-engine";
import { awaitChange, useMarketingStore } from "./marketing-store";
import type {
  CampaignMode,
  CampaignReviewCadence,
  MarketingCampaign,
  MarketingDeliverable,
  MarketingWorkspaceContext,
} from "./marketing-types";

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

function isCampaignOpen(campaign: MarketingCampaign) {
  return (campaign.duration ?? (campaign.mode === "ongoing" ? "open" : "fixed")) === "open";
}

function dayDiff(fromDay: string, toDay: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(fromDay) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(toDay)
  )
    return 0;
  return Math.round(
    (Date.parse(toDay + "T00:00:00Z") - Date.parse(fromDay + "T00:00:00Z")) / 86_400_000,
  );
}

function shiftCampaignCopy(
  state: LabState,
  source: MarketingCampaign,
  start: string,
  end: string,
  zone: string,
) {
  const sourcePlan = planFor(source);
  const oldStart = sourcePlan.start || start;
  const offsetDate = (date?: string) => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return undefined;
    return shiftDate(start, dayDiff(oldStart, date));
  };
  const newId = crypto.randomUUID();
  const newPhases = source.phases.map((phase) => {
    const nextStart = offsetDate(phase.start);
    const nextEnd = offsetDate(phase.end);
    return {
      ...structuredClone(phase),
      id: crypto.randomUUID(),
      start: nextStart,
      end: nextEnd,
      window: nextStart || nextEnd ? dateRange(nextStart, nextEnd) : phase.window,
    };
  });
  const range = dateRange(start, end);
  const cadence = reviewCadenceFor(source);
  const newPlan: CampaignPlan = {
    ...structuredClone(sourcePlan),
    start,
    end,
    revision: 1,
    history: [],
  };
  const campaign: MarketingCampaign = {
    id: newId,
    name: source.name + " · Next period",
    subtitle: source.subtitle,
    mode: source.mode,
    status: "planning",
    duration: source.duration,
    startMonth: start.slice(0, 7),
    dateRange: range,
    nextActionLabel: "Plan next period",
    channels: [...source.channels],
    channelMarks: source.channelMarks ? structuredClone(source.channelMarks) : undefined,
    suppressRecentBuyers: source.suppressRecentBuyers,
    emergencyPaused: false,
    plan: newPlan,
    brief: {
      ...structuredClone(source.brief),
      timezone: zone,
      windowLabel: range,
    },
    phases: newPhases,
    reviewCadence: cadence,
    reviewDecisions: [],
    carryOverPolicy: source.carryOverPolicy ?? "reset",
  };
  const sourceDeliverables = state.deliverables.filter(
    (item) => item.campaignId === source.id,
  );
  const deliverableIds = new Map<string, string>(
    sourceDeliverables.map((item): [string, string] => [item.id, crypto.randomUUID()]),
  );
  const copiedDeliverables: MarketingDeliverable[] = sourceDeliverables.map((item) => {
    const scheduledDate = offsetDate(item.scheduledDate) ?? "";
    const copied: MarketingDeliverable = {
      id: deliverableIds.get(item.id)!,
      campaignId: newId,
      phaseKey:
        newPhases.find((phase) => phase.key === item.phaseKey)?.key ??
        newPhases[0]?.key ??
        item.phaseKey,
      title: item.title,
      format: item.format,
      channelLabel: item.channelLabel,
      thumbnail: item.thumbnail,
      status: "draft",
      scheduledDate,
      scheduledDayLabel: scheduledDate ? dayLabel(scheduledDate) : "Unscheduled",
      scheduledTime: item.scheduledTime,
      owner: newPlan.owner,
      version: 1,
      headline: item.headline,
      body: item.body,
      ctaLabel: item.ctaLabel,
      destinationUrl: item.destinationUrl,
      utmTag: item.utmTag,
      recipientSegment: item.recipientSegment,
      recipientCount: item.recipientCount,
      suppressBuyers: item.suppressBuyers,
      templateName: item.templateName,
      editorial: item.editorial
        ? {
            mediaIds: item.editorial.mediaIds,
            placement: item.editorial.placement,
            account: item.editorial.account,
            sender: item.editorial.sender,
            replyTo: item.editorial.replyTo,
            preheader: item.editorial.preheader,
            slug: item.editorial.slug,
            author: item.editorial.author,
            metadata: item.editorial.metadata,
            targeting: item.editorial.targeting,
          }
        : undefined,
      comments: [],
      dependsOn: item.dependsOn
        ?.map((id) => deliverableIds.get(id))
        .filter((id): id is string => !!id),
    };
    if (copied.format !== "whatsapp" && copied.format !== "email")
      copied.destinations = defaultDestinations(
        copied,
        item.editorial?.account || "Workspace",
        state.connections,
      );
    return copied;
  });
  const sourceGates = state.gates.filter((gate) => gate.campaignId === source.id);
  const gateIds = new Map<string, string>(
    sourceGates.map((gate): [string, string] => [gate.id, crypto.randomUUID()]),
  );
  const copiedGates = sourceGates.map((gate) => ({
    ...structuredClone(gate),
    id: gateIds.get(gate.id)!,
    campaignId: newId,
    phaseKey:
      newPhases.find((phase) => phase.key === gate.phaseKey)?.key ?? gate.phaseKey,
    dueLabel:
      /^\d{4}-\d{2}-\d{2}$/.test(gate.dueLabel)
        ? offsetDate(gate.dueLabel) ?? gate.dueLabel
        : gate.dueLabel,
    done: false,
    dependsOn: gate.dependsOn
      ?.map((id) => gateIds.get(id))
      .filter((id): id is string => !!id),
  }));
  return { campaign, deliverables: copiedDeliverables, gates: copiedGates };
}

export function CampaignDailyActions({
  campaign,
  context,
  zone,
  canEdit,
}: {
  campaign: MarketingCampaign;
  context: MarketingWorkspaceContext;
  zone: string;
  canEdit: boolean;
}) {
  const { state, mutate, actor, now, pauseCampaign } = useMarketingStore();
  const [rotateOpen, setRotateOpen] = React.useState(false);
  const [refreshOpen, setRefreshOpen] = React.useState(false);
  const [leadsOpen, setLeadsOpen] = React.useState(false);
  const [planOpen, setPlanOpen] = React.useState(false);
  const [pauseOpen, setPauseOpen] = React.useState(false);
  const [editOfferOpen, setEditOfferOpen] = React.useState(false);
  const open = isCampaignOpen(campaign);
  const plan = planFor(campaign);
  const defaultNextStart = plan.end
    ? shiftDate(plan.end, 1)
    : dayAt(now, zone);
  const defaultNextEnd = open
    ? ""
    : plan.start && plan.end
      ? shiftDate(defaultNextStart, Math.max(0, dayDiff(plan.start, plan.end)))
      : shiftDate(defaultNextStart, 29);
  const [planMode, setPlanMode] = React.useState<"continue" | "duplicate">(
    open ? "continue" : "duplicate",
  );
  const [nextStart, setNextStart] = React.useState(defaultNextStart);
  const [nextEnd, setNextEnd] = React.useState(defaultNextEnd);
  const [planError, setPlanError] = React.useState("");
  const [refreshError, setRefreshError] = React.useState("");

  React.useEffect(() => {
    setPlanMode(open ? "continue" : "duplicate");
    setNextStart(defaultNextStart);
    setNextEnd(defaultNextEnd);
  }, [campaign.id, open, plan.end, plan.start, defaultNextEnd, defaultNextStart]);

  const audienceDiffs = deriveAudienceRefresh(state, campaign);
  const leadRows = deriveLeadReviewRows(state, campaign, zone);
  const attempts = state.delivery.attempts.filter(
    (attempt) => attempt.campaignId === campaign.id,
  );
  const campaignDeliverables = state.deliverables.filter(
    (item) => item.campaignId === campaign.id,
  );
  const totalAdditions = audienceDiffs.reduce(
    (sum, row) => sum + row.additions.length,
    0,
  );
  const totalRemovals = audienceDiffs.reduce(
    (sum, row) => sum + row.removals.length,
    0,
  );

  function queueCreativeRefresh() {
    const ok = mutate("Queued creative refresh · " + campaign.name, (d) => {
      if (!["owner", "editor"].includes(d.actor))
        throw Error("Editing access required.");
      const current = d.campaigns.find((item) => item.id === campaign.id);
      if (!current) throw Error("Campaign unavailable.");
      const today = dayAt(d.now, zone);
      const title = `Rotate creative · ${today}`;
      if (
        d.gates.some(
          (gate) =>
            gate.campaignId === campaign.id && !gate.done && gate.title === title,
        )
      )
        return;
      const phaseKey =
        current.phases.find((phase) => phase.key === "rotation")?.key ??
        current.phases[0]?.key ??
        "rotation";
      d.gates.push({
        id: crypto.randomUUID(),
        campaignId: campaign.id,
        phaseKey,
        title,
        detail: "Replace fatigued creative and keep prior results intact.",
        owner: planFor(current).owner,
        dueLabel: today,
        category: "qa",
        done: false,
        blocking: false,
      });
    });
    if (ok) {
      setRotateOpen(false);
      toast.success("Creative refresh queued");
    }
  }

  function confirmAudienceRefresh() {
    if (actor !== "owner") {
      setRefreshError("Owner access required.");
      return;
    }
    const ok = mutate("Refreshed audience snapshot · " + campaign.name, (d) => {
      if (d.actor !== "owner") throw Error("Owner access required.");
      const rules = rulesFor(d, campaign.id);
      d.delivery.audiences[scopeKey(campaign.id)] = reviewedAudience(
        d,
        campaign.id,
        rules,
      );
    });
    if (ok) {
      setRefreshOpen(false);
      setRefreshError("");
      toast.success("Audience snapshot updated");
    }
  }

  function setLeadStage(contactId: string, contactName: string, stage: string) {
    mutate(
      `Marked lead ${stage.toLowerCase()} · ${contactName}`,
      (d) => {
        if (!["owner", "editor"].includes(d.actor))
          throw Error("Editing access required.");
        const contact = d.delivery.contacts.find((item) => item.id === contactId);
        if (!contact) throw Error("Contact unavailable.");
        contact.stage = stage;
      },
    );
  }

  function confirmNextPeriod() {
    setPlanError("");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextStart)) {
      setPlanError("Choose a next period start date.");
      return;
    }
    if (planMode === "duplicate" && !/^\d{4}-\d{2}-\d{2}$/.test(nextEnd)) {
      setPlanError("Choose a next period end date.");
      return;
    }
    if (planMode === "duplicate" && nextEnd < nextStart) {
      setPlanError("The end date must be on or after the start date.");
      return;
    }
    if (planMode === "duplicate" && !open && !/^\d{4}-\d{2}-\d{2}$/.test(nextEnd)) {
      setPlanError("Choose a next period end date.");
      return;
    }
    const ok = mutate(
      `Planned next period · ${campaign.name} · ${dateRange(nextStart, open && planMode === "continue" ? "" : nextEnd)}`,
      (d) => {
        if (!["owner", "editor"].includes(d.actor))
          throw Error("Editing access required.");
        const current = d.campaigns.find((item) => item.id === campaign.id);
        if (!current) throw Error("Campaign unavailable.");
        const cadence = reviewCadenceFor(current);
        const nextAt = nextReviewAtFor(current, d.now, zone);
        if (planMode === "duplicate") {
          const copy = shiftCampaignCopy(d, current, nextStart, nextEnd, zone);
          d.campaigns.unshift(copy.campaign);
          d.deliverables.unshift(...copy.deliverables);
          d.gates.push(...copy.gates);
          current.reviewDecisions = [
            ...(current.reviewDecisions ?? []),
            {
              id: crypto.randomUUID(),
              at: d.now,
              actor: d.actor,
              owner: planFor(current).owner,
              decision: `Planned next period · ${dateRange(nextStart, nextEnd)}`,
              nextAt,
              cadence,
            },
          ];
          return;
        }
        const previousPlan = planFor(current);
        const range = dateRange(nextStart, open ? undefined : nextEnd);
        const delta = dayDiff(previousPlan.start || nextStart, nextStart);
        current.plan = {
          ...previousPlan,
          start: nextStart,
          end: open ? "" : nextEnd,
          revision: previousPlan.revision + 1,
          history: [
            ...previousPlan.history,
            {
              at: d.now,
              actor: d.actor,
              revision: previousPlan.revision,
              brief: { ...current.brief },
            },
          ],
        };
        current.dateRange = range;
        current.startMonth = nextStart.slice(0, 7);
        current.brief.windowLabel = range;
        if (delta !== 0) {
          for (const phase of current.phases) {
            if (phase.start) phase.start = shiftDate(phase.start, delta);
            if (phase.end) phase.end = shiftDate(phase.end, delta);
            if (phase.start || phase.end)
              phase.window = dateRange(phase.start, phase.end);
          }
          for (const gate of d.gates) {
            if (
              gate.campaignId === current.id &&
              !gate.done &&
              /^\d{4}-\d{2}-\d{2}$/.test(gate.dueLabel)
            )
              gate.dueLabel = shiftDate(gate.dueLabel, delta);
          }
          for (const item of d.deliverables) {
            if (
              item.campaignId === current.id &&
              !["published", "live"].includes(item.status) &&
              /^\d{4}-\d{2}-\d{2}$/.test(item.scheduledDate)
            ) {
              item.scheduledDate = shiftDate(item.scheduledDate, delta);
              item.scheduledDayLabel = dayLabel(item.scheduledDate);
            }
          }
        }
        current.reviewCadence = cadence;
        current.nextReviewAt = nextAt;
        current.reviewDecisions = [
          ...(current.reviewDecisions ?? []),
          {
            id: crypto.randomUUID(),
            at: d.now,
            actor: d.actor,
            owner: planFor(current).owner,
            decision: `Continued next period · ${range}`,
            nextAt,
            cadence,
          },
        ];
      },
    );
    if (ok) {
      setPlanOpen(false);
      toast.success(
        planMode === "duplicate"
          ? "Next period campaign created"
          : "Campaign continued into the next period",
      );
    }
  }

  const showPause = canEdit && ["ongoing", "scheduled"].includes(campaign.status) && !campaign.cancelled;
  const showOffer = canEdit && !campaign.cancelled && campaign.status !== "completed";
  if (!canEdit) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {!campaign.cancelled && campaign.status !== "completed" && (
          <Button size="sm" variant="outline" onClick={() => setRotateOpen(true)}>
            Rotate creative
          </Button>
        )}
        {audienceDiffs.length > 0 && (
          <Button size="sm" variant="outline" onClick={() => setRefreshOpen(true)}>
            Refresh audience
          </Button>
        )}
        <Button size="sm" variant="outline" onClick={() => setLeadsOpen(true)}>
          Review leads
        </Button>
        <Button size="sm" variant="outline" onClick={() => setPlanOpen(true)}>
          Plan next period
        </Button>
        {showOffer && (
          <Button size="sm" variant="outline" onClick={() => setEditOfferOpen(true)}>
            Change offer
          </Button>
        )}
        {showPause && (
          <Button size="sm" variant="ghost" onClick={() => setPauseOpen(true)}>
            Preview pause impact
          </Button>
        )}
      </div>

      <Dialog open={rotateOpen} onOpenChange={setRotateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rotate creative</DialogTitle>
            <DialogDescription>{campaign.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-xs text-muted-foreground">
            <p>
              Queues a refresh task in the active phase. Existing content, receipts, outcomes and
              prior periods stay intact.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRotateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={queueCreativeRefresh}>Queue refresh</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={refreshOpen} onOpenChange={setRefreshOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Refresh audience</DialogTitle>
            <DialogDescription>
              {totalAdditions} added · {totalRemovals} removed before updating the reviewed
              snapshot.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            {audienceDiffs.map((diff) => (
              <div key={diff.channel} className="space-y-2 rounded-lg border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-sm text-foreground">
                    {diff.channel === "whatsapp" ? "WhatsApp" : "Email"}
                  </strong>
                  <div className="flex flex-wrap gap-1.5">
                    <LabPill tone="info">{diff.eligibleCount} eligible</LabPill>
                    <LabPill tone="success">+{diff.additions.length} added</LabPill>
                    <LabPill tone="warning">-{diff.removals.length} removed</LabPill>
                  </div>
                </div>
                <div className="text-muted-foreground">
                  {diff.hasReview
                    ? `Reviewed snapshot · ${diff.approvedCount} recipients`
                    : "No reviewed snapshot yet"}
                </div>
                {diff.additions.length > 0 && (
                  <p className="break-words text-muted-foreground">
                    Add: {diff.additions.slice(0, 10).map((row) => row.name).join(", ")}
                    {diff.additions.length > 10
                      ? ` +${diff.additions.length - 10} more`
                      : ""}
                  </p>
                )}
                {diff.removals.length > 0 && (
                  <p className="break-words text-muted-foreground">
                    Remove: {diff.removals.slice(0, 10).map((row) => row.name).join(", ")}
                    {diff.removals.length > 10
                      ? ` +${diff.removals.length - 10} more`
                      : ""}
                  </p>
                )}
                {!diff.additions.length && !diff.removals.length && (
                  <p className="text-muted-foreground">No changes for this channel.</p>
                )}
              </div>
            ))}
            {refreshError && (
              <p role="alert" className="text-destructive">
                {refreshError}
              </p>
            )}
            {actor !== "owner" && (
              <p className="text-muted-foreground">Owner access required to update the snapshot.</p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRefreshOpen(false)}>
              Cancel
            </Button>
            <Button disabled={actor !== "owner"} onClick={confirmAudienceRefresh}>
              Confirm audience update
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={leadsOpen} onOpenChange={setLeadsOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Review leads</DialogTitle>
            <DialogDescription>
              {leadRows.length} lead outcome{leadRows.length === 1 ? "" : "s"} for {campaign.name}
            </DialogDescription>
          </DialogHeader>
          {leadRows.length ? (
            <div className="divide-y rounded-lg border text-xs">
              {leadRows.map((row) => (
                <div
                  key={row.outcome.id}
                  className="flex flex-wrap items-start justify-between gap-2 p-3"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm text-foreground">{row.contactName}</strong>
                      <LabPill
                        tone={
                          row.stage === "Qualified"
                            ? "success"
                            : row.stage === "Unqualified"
                              ? "warning"
                              : "neutral"
                        }
                      >
                        {row.stage}
                      </LabPill>
                    </div>
                    <div className="text-muted-foreground">
                      {row.deliverableTitle} · {row.atLabel} {zone}
                    </div>
                    {(row.outcome.reference || row.outcome.note) && (
                      <div className="break-words text-muted-foreground">
                        {[row.outcome.reference, row.outcome.note].filter(Boolean).join(" · ")}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={row.stage === "Qualified"}
                      onClick={() =>
                        setLeadStage(row.contactId, row.contactName, "Qualified")
                      }
                    >
                      Mark qualified
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={row.stage === "Unqualified"}
                      onClick={() =>
                        setLeadStage(row.contactId, row.contactName, "Unqualified")
                      }
                    >
                      Mark unqualified
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              No lead outcomes for this campaign yet. Record a lead outcome in Simulation.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setLeadsOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={planOpen} onOpenChange={setPlanOpen}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Plan next period</DialogTitle>
            <DialogDescription>{campaign.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <div className="grid gap-2 sm:grid-cols-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPlanMode("continue")}
                className={
                  "block h-auto w-full whitespace-normal rounded-lg border p-3 text-left transition-colors hover:bg-transparent " +
                  (planMode === "continue"
                    ? "border-primary bg-primary/[0.06]"
                    : "border-border bg-background hover:bg-muted/30")
                }
              >
                <span className="block text-sm font-medium text-foreground">
                  Continue this campaign
                </span>
                <span className="mt-0.5 block text-muted-foreground">
                  New dates, keep results, content and decisions in history.
                </span>
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => setPlanMode("duplicate")}
                className={
                  "block h-auto w-full whitespace-normal rounded-lg border p-3 text-left transition-colors hover:bg-transparent " +
                  (planMode === "duplicate"
                    ? "border-primary bg-primary/[0.06]"
                    : "border-border bg-background hover:bg-muted/30")
                }
              >
                <span className="block text-sm font-medium text-foreground">
                  Create next period campaign
                </span>
                <span className="mt-0.5 block text-muted-foreground">
                  Copy content and tasks as drafts for the new dates.
                </span>
              </Button>
            </div>
            <div className="rounded-lg border bg-secondary/15 p-3 text-muted-foreground">
              Previous period: {dateRange(plan.start, open ? undefined : plan.end)}.{" "}
              {campaignDeliverables.length} content item
              {campaignDeliverables.length === 1 ? "" : "s"} ·{" "}
              {state.gates.filter((gate) => gate.campaignId === campaign.id).length} tasks.
              Independent series stay unchanged.
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5">
                <span className="font-medium text-foreground">Next period start</span>
                <Input
                  type="date"
                  value={nextStart}
                  onChange={(event) => setNextStart(event.target.value)}
                />
              </label>
              <label className="grid gap-1.5">
                <span className="font-medium text-foreground">Next period end</span>
                <Input
                  type="date"
                  value={planMode === "continue" && open ? "" : nextEnd}
                  disabled={planMode === "continue" && open}
                  placeholder={planMode === "continue" && open ? "Open-ended" : ""}
                  onChange={(event) => setNextEnd(event.target.value)}
                />
              </label>
            </div>
            {planError && (
              <p role="alert" className="text-destructive">
                {planError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPlanOpen(false)}>
              Cancel
            </Button>
            <Button onClick={confirmNextPeriod}>
              {planMode === "duplicate" ? "Create next period" : "Continue campaign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={pauseOpen} onOpenChange={setPauseOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Pause impact preview</DialogTitle>
            <DialogDescription>{campaign.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <p className="text-muted-foreground">
              Pausing holds stoppable work. Accepted and complete deliveries cannot be recalled.
              Missed work will be reviewed on resume.
            </p>
            <ImpactSummary action="pause" attempts={attempts} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPauseOpen(false)}>
              Close
            </Button>
            <Button
              onClick={async () => {
                const result = await awaitChange(pauseCampaign(campaign.id));
                if (!result.ok) {
                  toast.error(result.error ?? "Could not pause campaign.");
                  return;
                }
                toast.warning("Campaign paused. Scheduled work is held.");
                setPauseOpen(false);
              }}
            >
              Pause campaign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {editOfferOpen && (
        <CampaignBriefDialog
          campaign={campaign}
          onClose={() => setEditOfferOpen(false)}
        />
      )}
    </>
  );
}
