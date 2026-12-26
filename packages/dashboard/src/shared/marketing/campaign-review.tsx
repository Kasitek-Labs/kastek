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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { LabPill } from "@/shared/components/lab-page";
import {
  advanceReviewDate,
  money,
  normalizeReviewCadence,
  planFor,
  reviewCadenceFor,
  reviewCadenceLabel,
  reviewCadenceSuffix,
  REVIEW_CADENCE_OPTIONS,
} from "./campaign-planning";
import {
  deriveCampaignHealth,
  deriveCampaignPeriod,
} from "./campaign-insights";
import { dayAt } from "./lab-state";
import { localInstant, wallTime } from "./delivery-engine";
import { awaitChange, useMarketingStore } from "./marketing-store";
import type { MarketingCampaign } from "./marketing-types";

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

function formatZoned(at: number, zone: string) {
  return `${wallTime(at, zone).replace("T", " ")} ${zone}`;
}

export function CampaignReviewSection({
  campaign,
  zone,
  canEdit,
  openEnded,
}: {
  campaign: MarketingCampaign;
  zone: string;
  canEdit: boolean;
  openEnded: boolean;
}) {
  const { state, mutate, updateCampaign, now, isLiveMode, actor } = useMarketingStore();
  const cadence = reviewCadenceFor(campaign);
  const locked =
    !canEdit || campaign.cancelled || campaign.status === "completed";
  const [periodDays, setPeriodDays] = React.useState(30);
  const [customSince, setCustomSince] = React.useState("");
  const [customUntil, setCustomUntil] = React.useState("");
  const [decisionOpen, setDecisionOpen] = React.useState(false);
  const [decisionText, setDecisionText] = React.useState("");
  const [decisionOwner, setDecisionOwner] = React.useState(planFor(campaign).owner);
  const [decisionAt, setDecisionAt] = React.useState(() => wallTime(now, zone).slice(0, 16));
  const [decisionError, setDecisionError] = React.useState("");
  const [pendingCadence, setPendingCadence] = React.useState<ReturnType<
    typeof normalizeReviewCadence
  > | null>(null);
  const currentPlan = planFor(campaign);
  const [rollingTarget, setRollingTarget] = React.useState(
    currentPlan.target != null ? String(currentPlan.target) : "",
  );
  React.useEffect(() => {
    setRollingTarget(currentPlan.target != null ? String(currentPlan.target) : "");
  }, [campaign.id, currentPlan.target]);

  const period = React.useMemo(
    () =>
      deriveCampaignPeriod(
        state,
        campaign,
        zone,
        openEnded ? periodDays : 0,
        openEnded ? customSince || undefined : undefined,
        openEnded ? customUntil || undefined : undefined,
      ),
    [state, campaign, zone, openEnded, periodDays, customSince, customUntil],
  );
  const health = React.useMemo(
    () => deriveCampaignHealth(state, campaign, zone, period.summary),
    [state, campaign, zone, period.summary],
  );
  const decisions = (campaign.reviewDecisions ?? []).slice().reverse();
  const decisionInstant = localInstant(decisionAt, zone);
  const computedNextAt = Number.isFinite(decisionInstant)
    ? advanceReviewDate(decisionInstant, cadence, zone)
    : NaN;

  async function changeCadence(next: ReturnType<typeof normalizeReviewCadence>) {
    if (locked) return;
    const result = await awaitChange(
      updateCampaign(campaign.id, {
        reviewCadence: next,
        nextReviewAt: advanceReviewDate(now, next, zone),
      }),
    );
    if (!result.ok) {
      toast.error(result.error ?? "Could not update review cadence.");
      return;
    }
    toast.success(`Review cadence set to ${reviewCadenceLabel(next)}.`);
  }

  async function saveRollingTarget() {
    if (locked) return;
    const trimmed = rollingTarget.trim();
    const value = trimmed === "" ? undefined : Number(trimmed);
    if (value != null && (!Number.isFinite(value) || value <= 0)) {
      setRollingTarget(currentPlan.target != null ? String(currentPlan.target) : "");
      toast.error("Rolling target must be a positive number.");
      return;
    }
    if (value === currentPlan.target) return;
    if (isLiveMode) {
      const plan = planFor(campaign);
      const updatedPlan = {
        ...plan,
        target: value,
        history: [
          ...plan.history,
          { at: now, actor, revision: plan.revision, brief: campaign.brief },
        ],
        revision: plan.revision + 1,
      };
      const result = await awaitChange(
        updateCampaign(campaign.id, {
          plan: updatedPlan,
          brief: {
            ...campaign.brief,
            targetRevenue: value == null ? "" : value + " " + plan.metric,
          },
        }),
      );
      if (!result.ok) {
        toast.error(result.error ?? "Could not update rolling target.");
        return;
      }
      toast.success(
        value == null ? "Rolling target cleared." : `Rolling target set to ${value} ${currentPlan.metric}.`,
      );
      return;
    }
    mutate("Updated rolling target · " + campaign.name, (d) => {
      if (!["owner", "editor"].includes(d.actor)) throw Error("Editing access required.");
      const current = d.campaigns.find((item) => item.id === campaign.id);
      if (!current) throw Error("Campaign unavailable.");
      const plan = planFor(current);
      current.plan = {
        ...plan,
        target: value,
        history: [
          ...plan.history,
          { at: d.now, actor: d.actor, revision: plan.revision, brief: current.brief },
        ],
        revision: plan.revision + 1,
      };
      current.brief.targetRevenue = value == null ? "" : value + " " + plan.metric;
    });
    toast.success(
      value == null ? "Rolling target cleared." : `Rolling target set to ${value} ${currentPlan.metric}.`,
    );
  }

  async function quickLogReview() {
    if (locked) return;
    if (isLiveMode) {
      const activeCadence = reviewCadenceFor(campaign);
      const nextAt = advanceReviewDate(now, activeCadence, zone);
      const decision = {
        id: crypto.randomUUID(),
        at: now,
        actor,
        owner: planFor(campaign).owner,
        decision: "Period reviewed · no changes logged",
        nextAt,
        cadence: activeCadence,
      };
      const result = await awaitChange(
        updateCampaign(campaign.id, {
          reviewCadence: activeCadence,
          nextReviewAt: nextAt,
          settings: {
            ...((campaign as unknown as { settings?: Record<string, unknown> }).settings ?? {}),
            reviewDecisions: [...(campaign.reviewDecisions ?? []), decision],
          },
        }),
      );
      if (!result.ok) {
        toast.error(result.error ?? "Could not log review.");
        return;
      }
      toast.success(`Review logged. Next review ${dayAt(nextAt, zone)}.`);
      return;
    }
    const ok = mutate("Logged review · " + campaign.name, (d) => {
      if (!["owner", "editor"].includes(d.actor))
        throw Error("Editing access required.");
      const current = d.campaigns.find((item) => item.id === campaign.id);
      if (!current) throw Error("Campaign unavailable.");
      const activeCadence = reviewCadenceFor(current);
      const nextAt = advanceReviewDate(d.now, activeCadence, zone);
      current.reviewCadence = activeCadence;
      current.nextReviewAt = nextAt;
      current.reviewDecisions = [
        ...(current.reviewDecisions ?? []),
        {
          id: crypto.randomUUID(),
          at: d.now,
          actor: d.actor,
          owner: planFor(current).owner,
          decision: "Period reviewed · no changes logged",
          nextAt,
          cadence: activeCadence,
        },
      ];
    });
    if (ok) {
      toast.success(
        `Review logged. Next review ${dayAt(advanceReviewDate(now, cadence, zone), zone)}.`,
      );
    }
  }

  async function logDecision() {
    if (locked) return;
    if (!decisionText.trim()) {
      setDecisionError("Enter a decision.");
      return;
    }
    if (!decisionOwner.trim()) {
      setDecisionError("Enter an owner.");
      return;
    }
    if (!Number.isFinite(decisionInstant)) {
      setDecisionError("Choose a valid decision date in the campaign timezone.");
      return;
    }
    if (isLiveMode) {
      const activeCadence = reviewCadenceFor(campaign);
      const nextAt = advanceReviewDate(decisionInstant, activeCadence, zone);
      const decision = {
        id: crypto.randomUUID(),
        at: decisionInstant,
        actor,
        owner: decisionOwner.trim(),
        decision: decisionText.trim(),
        nextAt,
        cadence: activeCadence,
      };
      const result = await awaitChange(
        updateCampaign(campaign.id, {
          reviewCadence: activeCadence,
          nextReviewAt: nextAt,
          settings: {
            ...((campaign as unknown as { settings?: Record<string, unknown> }).settings ?? {}),
            reviewDecisions: [...(campaign.reviewDecisions ?? []), decision],
          },
        }),
      );
      if (!result.ok) {
        setDecisionError(result.error ?? "Could not log decision.");
        return;
      }
      setDecisionOpen(false);
      setDecisionText("");
      setDecisionError("");
      toast.success("Decision logged");
      return;
    }
    const ok = mutate("Logged review decision · " + campaign.name, (d) => {
      if (!["owner", "editor"].includes(d.actor))
        throw Error("Editing access required.");
      const current = d.campaigns.find((item) => item.id === campaign.id);
      if (!current) throw Error("Campaign unavailable.");
      const activeCadence = reviewCadenceFor(current);
      const nextAt = advanceReviewDate(decisionInstant, activeCadence, zone);
      current.reviewCadence = activeCadence;
      current.nextReviewAt = nextAt;
      current.reviewDecisions = [
        ...(current.reviewDecisions ?? []),
        {
          id: crypto.randomUUID(),
          at: decisionInstant,
          actor: d.actor,
          owner: decisionOwner.trim(),
          decision: decisionText.trim(),
          nextAt,
          cadence: activeCadence,
        },
      ];
    });
    if (ok) {
      setDecisionOpen(false);
      setDecisionText("");
      setDecisionError("");
      toast.success("Decision logged");
    }
  }

  const heading = openEnded ? (
    <>
      <h2 className="text-sm font-semibold text-foreground">
        Active programme review &amp; pacing
      </h2>
      <p className="text-xs text-muted-foreground">
        {reviewCadenceLabel(cadence)} review cadence · Compare the selected period with the prior
        comparable period.
      </p>
    </>
  ) : (
    <>
      <h2 className="text-sm font-semibold text-foreground">
        Review cadence &amp; decisions
      </h2>
      <p className="text-xs text-muted-foreground">
        Next review dates follow the campaign timezone.
      </p>
    </>
  );

  return (
    <section
      id="campaign-review"
      className="lab-section space-y-3 p-4"
      aria-label={openEnded ? "Active programme review and pacing" : "Review cadence and decisions"}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>{heading}</div>
        <div className="flex flex-wrap items-center gap-2">
          <LabPill tone="info">
            Next review:{" "}
            {campaign.nextReviewAt
              ? formatZoned(campaign.nextReviewAt, zone)
              : "Not scheduled"}
          </LabPill>
          {!locked && (
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={quickLogReview}
              >
                Log review ({reviewCadenceSuffix(cadence)})
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setDecisionAt(wallTime(now, zone).slice(0, 16));
                  setDecisionOwner(planFor(campaign).owner);
                  setDecisionError("");
                  setDecisionOpen(true);
                }}
              >
                Log decision
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2 text-xs">
        <label className="grid gap-1">
          <span className="font-medium text-muted-foreground">Review cadence</span>
          <Select
            value={cadence}
            disabled={locked}
            onValueChange={(value) =>
              setPendingCadence(value as ReturnType<typeof normalizeReviewCadence>)
            }
          >
            <SelectTrigger
              aria-label="Review cadence"
              className={fieldClass + " w-40"}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {REVIEW_CADENCE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        {openEnded && (
          <>
            <div className="flex flex-wrap gap-1 self-end">
              {[7, 30, 90].map((days) => (
                <Button
                  key={days}
                  size="sm"
                  variant={
                    periodDays === days && !customSince && !customUntil
                      ? "default"
                      : "outline"
                  }
                  onClick={() => {
                    setPeriodDays(days);
                    setCustomSince("");
                    setCustomUntil("");
                  }}
                >
                  {days} days
                </Button>
              ))}
            </div>
            <label className="grid gap-1">
              <span className="font-medium text-muted-foreground">Period from</span>
              <Input
                type="date"
                className="w-36"
                value={customSince}
                onChange={(event) => setCustomSince(event.target.value)}
              />
            </label>
            <label className="grid gap-1">
              <span className="font-medium text-muted-foreground">Period until</span>
              <Input
                type="date"
                className="w-36"
                value={customUntil}
                onChange={(event) => setCustomUntil(event.target.value)}
              />
            </label>
          </>
        )}
        {openEnded && (
          <>
            <label className="grid gap-1">
              <span className="font-medium text-muted-foreground">Rolling target</span>
              <Input
                type="number"
                min={0}
                aria-label="Rolling target"
                className="w-36"
                disabled={locked}
                value={rollingTarget}
                onChange={(event) => setRollingTarget(event.target.value)}
                onBlur={saveRollingTarget}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    saveRollingTarget();
                  }
                }}
              />
            </label>
            <label className="grid gap-1">
              <span className="font-medium text-muted-foreground">Unused budget</span>
              <Select
                value={campaign.carryOverPolicy ?? "reset"}
                disabled={locked}
                onValueChange={async (value) => {
                  const result = await awaitChange(
                    updateCampaign(campaign.id, {
                      carryOverPolicy: value as "reset" | "carry_over",
                    }),
                  );
                  if (!result.ok) {
                    toast.error(result.error ?? "Could not update carry-over policy.");
                  }
                }}
              >
                <SelectTrigger
                  aria-label="Carry-over policy"
                  className={fieldClass + " w-40"}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="reset">Resets monthly</SelectItem>
                  <SelectItem value="carry_over">Carries over</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </>
        )}
      </div>

      {openEnded && (
        <>
          <div className="text-xs text-muted-foreground">
            Reporting period {period.summary.period.since} → {period.summary.period.until}
            {customSince && customUntil ? " · Custom" : ` · Last ${periodDays} days`}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-lg border p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Current period vs target
              </div>
              <div className="mt-1 text-base font-semibold text-foreground">
                {health.hasData
                  ? health.target.actual ?? "—"
                  : "No data yet"}
                {health.target.target != null ? (
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    / {health.target.target} {health.target.metric}
                  </span>
                ) : null}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {health.target.unknownReason ??
                  `Previous comparable: ${
                    health.target.previous == null
                      ? "No prior comparable data"
                      : health.target.previous + " " + health.target.metric
                  }`}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Qualified leads &amp; cost per lead
              </div>
              <div className="mt-1 text-base font-semibold text-foreground">
                {health.leads.qualified} qualified
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {health.leads.costPerLeadMinor != null
                  ? `${money(health.leads.costPerLeadMinor)} per qualified lead`
                  : "No cost per lead yet"}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Monthly pacing
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {health.spend.capMinor != null
                  ? `${money(health.spend.spendMinor)} / ${money(health.spend.capMinor)}`
                  : `${money(health.spend.spendMinor)} · No cap`}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                {health.spend.percent != null
                  ? `${health.spend.percent}% used · resets ${health.spend.resetsOn} (${zone})`
                  : "Add a spend cap in Plan"}
                {health.spend.carryOverPolicy === "carry_over"
                  ? ` · ${money(health.spend.carryOverMinor)} carries over`
                  : " · Unused budget resets"}
              </div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-[11px] font-medium text-muted-foreground">
                Creative fatigue &amp; next refresh
              </div>
              <div className="mt-1 text-sm font-semibold text-foreground">
                {health.fatigue.flagged ? "Refresh needed" : "No fatigue flagged"}
              </div>
              <div className="mt-0.5 text-xs text-muted-foreground">
                Next refresh: {health.fatigue.nextRefreshLabel}
              </div>
              {health.fatigue.reasons[0] && (
                <div className="mt-0.5 break-words text-xs text-muted-foreground">
                  {health.fatigue.reasons[0]}
                </div>
              )}
            </div>
          </div>
          {!health.hasData && (
            <p className="text-xs text-muted-foreground">
              No delivery or outcome events in this reporting period. Comparison shows no prior
              comparable data.
            </p>
          )}
        </>
      )}

      <div className="rounded-lg border">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
          <span className="text-xs font-semibold text-foreground">Decision log</span>
          <span className="text-xs text-muted-foreground">
            {decisions.length} decision{decisions.length === 1 ? "" : "s"}
          </span>
        </div>
        {decisions.length ? (
          <div className="divide-y">
            {decisions.map((decision) => (
              <div key={decision.id} className="space-y-0.5 px-3 py-2 text-xs">
                <div className="break-words font-medium text-foreground">
                  {decision.decision}
                </div>
                <div className="text-muted-foreground">
                  Owner {decision.owner} · Logged {formatZoned(decision.at, zone)} · Next{" "}
                  {formatZoned(decision.nextAt, zone)} ·{" "}
                  {reviewCadenceLabel(decision.cadence)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            No review decisions logged yet.
          </p>
        )}
      </div>

      <Dialog
        open={pendingCadence !== null}
        onOpenChange={(open) => {
          if (!open) setPendingCadence(null);
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Change review cadence?</DialogTitle>
            <DialogDescription>{campaign.name}</DialogDescription>
          </DialogHeader>
          {pendingCadence ? (
            <div className="space-y-3 text-xs">
              <p>
                Next review moves from <strong>{formatZoned(campaign.nextReviewAt ?? now, zone)}</strong>{" "}
                to{" "}
                <strong>
                  {formatZoned(advanceReviewDate(now, pendingCadence, zone), zone)}
                </strong>{" "}
                using the {reviewCadenceLabel(pendingCadence).toLowerCase()} cadence.
              </p>
              <div className="rounded-lg border bg-secondary/15 p-3 text-muted-foreground">
                {decisions.length} prior review decision{decisions.length === 1 ? "" : "s"} and
                completed occurrences stay unchanged. Only future reviews follow the new cadence.
              </div>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingCadence(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                if (pendingCadence) changeCadence(pendingCadence);
                setPendingCadence(null);
              }}
            >
              Change cadence
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={decisionOpen} onOpenChange={setDecisionOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Log review decision</DialogTitle>
            <DialogDescription>{campaign.name}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <label className="grid gap-1.5 text-xs font-medium text-foreground">
              Decision
              <Input
                value={decisionText}
                onChange={(event) => setDecisionText(event.target.value)}
                placeholder="Keep offer, refresh creative next period"
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-foreground">
              Owner
              <Input
                value={decisionOwner}
                onChange={(event) => setDecisionOwner(event.target.value)}
              />
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-foreground">
              Decision date · {zone}
              <Input
                type="datetime-local"
                value={decisionAt}
                onChange={(event) => setDecisionAt(event.target.value)}
              />
            </label>
            <div className="rounded-lg border bg-secondary/15 p-3 text-xs text-muted-foreground">
              Next {reviewCadenceLabel(cadence).toLowerCase()} review:{" "}
              {Number.isFinite(computedNextAt)
                ? formatZoned(computedNextAt, zone)
                : "Choose a valid date"}
            </div>
            {decisionError && (
              <p role="alert" className="text-xs text-destructive">
                {decisionError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecisionOpen(false)}>
              Cancel
            </Button>
            <Button onClick={logDecision}>Save decision</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
