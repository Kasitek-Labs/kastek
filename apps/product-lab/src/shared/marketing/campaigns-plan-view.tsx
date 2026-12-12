import * as React from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Layers,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
} from "@/shared/icons";

import { Button } from "@kasitek-labs/ui/button";

import { LabDetailSheet, LabPill } from "@/shared/components/lab-page";
import { CHANNEL_META, STATUS_META } from "./marketing-fixtures";
import { useMarketingStore } from "./marketing-store";
import { ChannelFormatIcon } from "./shared-composer";
import type {
  CampaignPhaseKey,
  MarketingCampaign,
  MarketingDeliverable,
  RecurringScheduleKind,
} from "./marketing-types";

type CampaignsPlanViewProps = {
  campaign: MarketingCampaign;
  onEditDeliverable: (deliverable: MarketingDeliverable) => void;
  onAddDeliverableInPhase: (phaseKey: CampaignPhaseKey) => void;
  onJumpToStage: (stage: "Overview" | "Create" | "Review" | "Publish") => void;
};

const inputClass =
  "mt-1.5 w-full rounded-md border bg-background/70 px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

export function CampaignsPlanView({
  campaign,
  onEditDeliverable,
  onAddDeliverableInPhase,
  onJumpToStage,
}: CampaignsPlanViewProps) {
  const {
    deliverables,
    gates,
    schedules,
    toggleGate,
    addGate,
    toggleScheduleActive,
    runScheduleNow,
    addRecurringSchedule,
    updateCampaignBrief,
  } = useMarketingStore();

  const [activePhaseKey, setActivePhaseKey] = React.useState<CampaignPhaseKey | "all">("all");
  const [briefSheetOpen, setBriefSheetOpen] = React.useState(false);

  // Add operational gate state
  const [newGatePhase, setNewGatePhase] = React.useState<CampaignPhaseKey | null>(null);
  const [gateTitle, setGateTitle] = React.useState("");
  const [gateOwner, setGateOwner] = React.useState("You");
  const [gateDue, setGateDue] = React.useState("24 Nov");

  // Add recurring schedule state (for ongoing campaigns)
  const [newScheduleOpen, setNewScheduleOpen] = React.useState(false);
  const [scheduleTitle, setScheduleTitle] = React.useState("");
  const [scheduleCadence, setScheduleCadence] = React.useState("Every 2 weeks · Mondays");
  const [scheduleChannel, setScheduleChannel] = React.useState("Meta Ads");
  const [scheduleKind, setScheduleKind] = React.useState<RecurringScheduleKind>("creative_refresh");

  // Brief edit draft state
  const [offerDraft, setOfferDraft] = React.useState(campaign.brief.offerSummary);
  const [codeDraft, setCodeDraft] = React.useState(campaign.brief.promoCode);
  const [windowDraft, setWindowDraft] = React.useState(campaign.brief.windowLabel);
  const [urlDraft, setUrlDraft] = React.useState(campaign.brief.landingUrl);
  const [exclusionsDraft, setExclusionsDraft] = React.useState(campaign.brief.exclusions);

  React.useEffect(() => {
    setOfferDraft(campaign.brief.offerSummary);
    setCodeDraft(campaign.brief.promoCode);
    setWindowDraft(campaign.brief.windowLabel);
    setUrlDraft(campaign.brief.landingUrl);
    setExclusionsDraft(campaign.brief.exclusions);
    setActivePhaseKey("all");
  }, [campaign]);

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

  const completedGates = campaignGates.filter((g) => g.done).length;
  const approvedOrLiveCount = campaignDeliverables.filter((d) =>
    ["approved", "preloaded", "scheduled", "live", "published"].includes(d.status),
  ).length;

  function saveBrief(event: React.FormEvent) {
    event.preventDefault();
    updateCampaignBrief(campaign.id, {
      offerSummary: offerDraft.trim() || campaign.brief.offerSummary,
      promoCode: codeDraft.trim() || campaign.brief.promoCode,
      windowLabel: windowDraft.trim() || campaign.brief.windowLabel,
      landingUrl: urlDraft.trim() || campaign.brief.landingUrl,
      exclusions: exclusionsDraft.trim() || campaign.brief.exclusions,
    });
    setBriefSheetOpen(false);
  }

  function handleAddGate(event: React.FormEvent) {
    event.preventDefault();
    if (!newGatePhase || !gateTitle.trim()) return;
    addGate({
      campaignId: campaign.id,
      phaseKey: newGatePhase,
      title: gateTitle.trim(),
      detail: "Operational checkpoint added from Campaign Plan.",
      owner: gateOwner.trim() || "You",
      dueLabel: gateDue.trim() || "Before launch",
      category: newGatePhase === "rollback" ? "rollback" : "qa",
      blocking: true,
    });
    setGateTitle("");
    setNewGatePhase(null);
  }

  function handleAddSchedule(event: React.FormEvent) {
    event.preventDefault();
    if (!scheduleTitle.trim()) return;
    addRecurringSchedule({
      campaignId: campaign.id,
      title: scheduleTitle.trim(),
      cadence: scheduleCadence.trim() || "Weekly",
      nextRunLabel: "Next Monday · 09:00",
      channel: scheduleChannel.trim() || "All channels",
      owner: "You",
      kind: scheduleKind,
    });
    setScheduleTitle("");
    setNewScheduleOpen(false);
  }

  const isOngoing = campaign.mode === "ongoing";

  return (
    <div className="lab-section-stack">
      {/* Compact 1-row Source of Truth summary bar */}
      <div className="lab-section flex flex-wrap items-center justify-between gap-3 px-[var(--lab-section-x)] py-3 text-[13px]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
            <ShieldCheck className="size-4 shrink-0 text-primary" />
            Brief
          </span>
          <span className="truncate font-medium text-foreground">
            {campaign.brief.offerSummary}
          </span>
          <span className="font-mono text-xs font-semibold text-primary">
            {campaign.brief.promoCode}
          </span>
          <span className="text-muted-foreground">{campaign.brief.windowLabel}</span>
          <span className="font-medium text-foreground tabular-nums">
            {campaign.brief.budgetTotal}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOngoing ? (
            <Button variant="outline" size="sm" onClick={() => setNewScheduleOpen((v) => !v)}>
              <RefreshCw className="size-3.5" />
              Add schedule
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={() => setBriefSheetOpen(true)}>
            <Pencil className="size-3.5" />
            Edit brief
          </Button>
        </div>
      </div>

      <div className="lab-section-grid items-start xl:grid-cols-[minmax(0,1fr)_270px]">
        <div className="lab-section-stack">
          {/* ONGOING: Recurring Schedules section */}
          {isOngoing ? (
            <section className="lab-section overflow-hidden">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <RefreshCw className="size-4 text-primary" />
                  <h3 className="text-sm font-semibold text-foreground">Recurring schedules</h3>
                  <span className="lab-status-dot" data-tone="success">
                    {campaignSchedules.filter((s) => s.active).length} active
                  </span>
                </div>
                <Button variant="outline" size="sm" onClick={() => setNewScheduleOpen((v) => !v)}>
                  <Plus className="size-3.5" />
                  Schedule
                </Button>
              </header>

              {newScheduleOpen ? (
                <form onSubmit={handleAddSchedule} className="space-y-3 border-b px-4 py-3.5">
                  <div className="text-xs font-medium">New recurring schedule</div>
                  <div className="grid gap-2 sm:grid-cols-2 [&>input]:min-w-0">
                    <input
                      className="rounded-md border bg-background px-2.5 py-1.5 text-xs sm:col-span-2"
                      value={scheduleTitle}
                      onChange={(e) => setScheduleTitle(e.target.value)}
                      placeholder="e.g. Refresh Google Search sitelinks & promo extensions"
                    />
                    <input
                      className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
                      value={scheduleCadence}
                      onChange={(e) => setScheduleCadence(e.target.value)}
                      placeholder="Cadence (e.g. Every 3 weeks)"
                    />
                    <input
                      className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
                      value={scheduleChannel}
                      onChange={(e) => setScheduleChannel(e.target.value)}
                      placeholder="Channel"
                    />
                    <select
                      className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
                      value={scheduleKind}
                      onChange={(e) => setScheduleKind(e.target.value as RecurringScheduleKind)}
                    >
                      <option value="creative_refresh">Creative refresh</option>
                      <option value="recurring_send">Recurring send</option>
                      <option value="pacing_check">Pacing & CPL check</option>
                      <option value="audience_sync">Audience exclusion sync</option>
                    </select>
                    <div className="flex justify-end gap-1.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setNewScheduleOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" size="sm">
                        Save schedule
                      </Button>
                    </div>
                  </div>
                </form>
              ) : null}

              <div className="divide-y">
                {campaignSchedules.map((sch) => (
                  <div
                    key={sch.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="min-w-0 flex-[1_1_210px]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-medium ${
                            sch.active ? "text-foreground" : "text-muted-foreground line-through"
                          }`}
                        >
                          {sch.title}
                        </span>
                        {sch.dueSoon && sch.active ? (
                          <LabPill tone="warning">Due soon</LabPill>
                        ) : null}
                        {!sch.active ? <LabPill tone="neutral">Paused</LabPill> : null}
                      </div>
                      <div className="mt-0.5 text-xs text-muted-foreground">
                        {sch.cadence} · {sch.channel} · Owner: {sch.owner}
                        {sch.lastRunLabel ? ` · Last run: ${sch.lastRunLabel}` : ""}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{sch.nextRunLabel}</span>
                      {sch.active && sch.dueSoon ? (
                        <Button size="sm" variant="outline" onClick={() => runScheduleNow(sch.id)}>
                          Mark done
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => toggleScheduleActive(sch.id)}
                      >
                        {sch.active ? (
                          <Pause className="size-3.5" />
                        ) : (
                          <Play className="size-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {/* Phase filter pills (multi-phase campaigns) */}
          {campaign.phases.length > 1 ? (
            <div className="lab-section flex flex-wrap items-center gap-1.5 px-[var(--lab-section-x)] py-3">
              <button
                type="button"
                onClick={() => setActivePhaseKey("all")}
                className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                  activePhaseKey === "all"
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                All phases ({campaign.phases.length})
              </button>
              {campaign.phases.map((phase) => (
                <button
                  key={phase.id}
                  type="button"
                  onClick={() => setActivePhaseKey(phase.key)}
                  className={`rounded-md px-2.5 py-1 text-xs transition-colors ${
                    activePhaseKey === phase.key
                      ? "bg-muted font-medium text-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {phase.window}
                </button>
              ))}
            </div>
          ) : null}

          {/* Phases / Rotation cards */}
          {campaign.phases
            .filter((phase) => activePhaseKey === "all" || phase.key === activePhaseKey)
            .map((phase) => {
              const phaseDeliverables = campaignDeliverables.filter(
                (item) => item.phaseKey === phase.key,
              );
              const phaseGates = campaignGates.filter((item) => item.phaseKey === phase.key);
              const phaseDoneGates = phaseGates.filter((g) => g.done).length;

              return (
                <section key={phase.id} className="lab-section overflow-hidden">
                  <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold">{phase.title}</h3>
                        <LabPill tone="neutral">{phase.window}</LabPill>
                        <span className="text-[11px] text-muted-foreground">
                          {phase.leadTimeNote}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{phase.objective}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onAddDeliverableInPhase(phase.key)}
                      >
                        <Plus className="size-3.5" />
                        {isOngoing ? "Rotation asset" : "Deliverable"}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setNewGatePhase((current) => (current === phase.key ? null : phase.key))
                        }
                      >
                        + Gate
                      </Button>
                    </div>
                  </header>

                  <div className="divide-y">
                    {phaseDeliverables.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onEditDeliverable(item)}
                        className="flex w-full flex-wrap items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40"
                      >
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                          <ChannelFormatIcon format={item.format} className="size-4" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="truncate text-sm font-medium">{item.title}</span>
                            {item.fatigueAlert ? <LabPill tone="warning">Fatiguing</LabPill> : null}
                            {item.suppressBuyers ? (
                              <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-700 dark:text-emerald-400">
                                Suppress buyers
                              </span>
                            ) : null}
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {CHANNEL_META[item.format].label} · {item.channelLabel}
                            {item.fatigueAlert ? (
                              <span className="ml-1.5 inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <AlertTriangle className="size-3" /> {item.fatigueAlert}
                              </span>
                            ) : item.recipientCount ? (
                              ` · ${item.recipientCount.toLocaleString()} recipients`
                            ) : null}
                          </div>
                        </div>
                        <div className="hidden text-right text-xs text-muted-foreground sm:block">
                          <div>{item.scheduledDayLabel}</div>
                          <div className="text-[11px]">{item.scheduledTime}</div>
                        </div>
                        <LabPill tone={STATUS_META[item.status].tone}>
                          {STATUS_META[item.status].label}
                        </LabPill>
                      </button>
                    ))}

                    {phaseGates.length > 0 ? (
                      <div className="bg-muted/15 px-4 py-3">
                        <div className="mb-2 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                          <span>
                            Operational checkpoints ({phaseDoneGates}/{phaseGates.length})
                          </span>
                          <span>Due · Owner</span>
                        </div>
                        <div className="space-y-2">
                          {phaseGates.map((gate) => (
                            <button
                              key={gate.id}
                              type="button"
                              onClick={() => toggleGate(gate.id)}
                              className="grid w-full grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1 rounded-lg border bg-background/60 px-3 py-2 text-left transition-colors hover:bg-muted/40 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
                            >
                              {gate.done ? (
                                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                              ) : (
                                <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={`text-xs font-medium ${
                                      gate.done
                                        ? "text-muted-foreground line-through"
                                        : "text-foreground"
                                    }`}
                                  >
                                    {gate.title}
                                  </span>
                                  {gate.blocking && !gate.done ? (
                                    <LabPill tone="warning">Launch gate</LabPill>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 text-[11px] text-muted-foreground [overflow-wrap:anywhere]">
                                  {gate.detail}
                                </p>
                              </div>
                              <div className="col-start-2 flex flex-wrap gap-x-2 text-[11px] text-muted-foreground sm:col-auto sm:block sm:text-right">
                                <div>{gate.dueLabel}</div>
                                <div>{gate.owner}</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}

                    {newGatePhase === phase.key ? (
                      <form onSubmit={handleAddGate} className="space-y-3 bg-muted/25 px-4 py-3.5">
                        <div className="text-xs font-medium">Add operational checkpoint</div>
                        <div className="grid gap-2 md:grid-cols-3 [&>input]:min-w-0">
                          <input
                            className="rounded-md border bg-background px-2.5 py-1.5 text-xs md:col-span-3"
                            value={gateTitle}
                            onChange={(e) => setGateTitle(e.target.value)}
                            placeholder="e.g. Verify Meta pixel Purchase event on staging checkout"
                          />
                          <input
                            className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
                            value={gateOwner}
                            onChange={(e) => setGateOwner(e.target.value)}
                            placeholder="Owner"
                          />
                          <input
                            className="rounded-md border bg-background px-2.5 py-1.5 text-xs"
                            value={gateDue}
                            onChange={(e) => setGateDue(e.target.value)}
                            placeholder="Due date"
                          />
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setNewGatePhase(null)}
                            >
                              Cancel
                            </Button>
                            <Button type="submit" size="sm">
                              Add gate
                            </Button>
                          </div>
                        </div>
                      </form>
                    ) : null}
                  </div>
                </section>
              );
            })}
        </div>

        {/* Right Readiness & Channel Mix Rail */}
        <aside className="lab-section-stack">
          <div className="lab-glass-card">
            <h3 className="text-sm font-semibold">
              {isOngoing ? "Rotation health" : "Launch readiness"}
            </h3>
            <div className="mt-3 space-y-2.5 text-xs">
              <div className="rounded-lg border bg-background/50 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">Deliverables ready</span>
                  <span className="font-semibold">
                    {approvedOrLiveCount}/{campaignDeliverables.length}
                  </span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${
                        campaignDeliverables.length
                          ? Math.round((approvedOrLiveCount / campaignDeliverables.length) * 100)
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>

              {campaignGates.length > 0 ? (
                <div className="rounded-lg border bg-background/50 p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">Operational gates</span>
                    <span className="font-semibold">
                      {completedGates}/{campaignGates.length}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all"
                      style={{
                        width: `${Math.round((completedGates / campaignGates.length) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="lab-glass-card">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Layers className="size-4 text-muted-foreground" /> Channel mix
            </h3>
            <div className="mt-3 space-y-2">
              {campaign.channels.map((ch) => {
                const count = campaignDeliverables.filter((d) => d.format === ch).length;
                return (
                  <div key={ch} className="flex items-center justify-between text-xs">
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <ChannelFormatIcon format={ch} className="size-3.5" />
                      {CHANNEL_META[ch].label}
                    </span>
                    <span className="font-medium">{count}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lab-glass-card">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <Target className="size-4 text-primary" /> Jump to stage
            </h3>
            <div className="mt-3 space-y-2">
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => onJumpToStage("Overview")}
              >
                Campaign overview
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => onJumpToStage("Review")}
              >
                Review pending assets
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="w-full justify-start"
                onClick={() => onJumpToStage("Publish")}
              >
                {isOngoing ? "Live rotation controls" : "Pre-load & rollback queue"}
              </Button>
            </div>
          </div>

          <div className="lab-glass-card text-xs">
            <div className="flex items-center gap-1.5 font-medium">
              <Sparkles className="size-3.5 text-primary" />{" "}
              {isOngoing ? "Ongoing best practice" : "Real-world lead times"}
            </div>
            <p className="mt-1.5 leading-5 text-muted-foreground">
              {isOngoing
                ? "Queue fresh creative hooks in Review before live CTR drops so you can swap them in without pausing your campaign."
                : "Upload paid ads 5–7 days early to clear Meta/Google review queues, lock the landing URL first, and schedule rollback."}
            </p>
          </div>
        </aside>
      </div>

      {/* Edit Source of Truth sheet */}
      <LabDetailSheet
        open={briefSheetOpen}
        onOpenChange={setBriefSheetOpen}
        title="Campaign Source of Truth"
        description="Update offer terms once — every linked ad, email, WhatsApp broadcast, and post sees the same rules."
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBriefSheetOpen(false)}>
              Cancel
            </Button>
            <Button onClick={saveBrief}>Save brief</Button>
          </div>
        }
      >
        <form onSubmit={saveBrief} className="space-y-4">
          <label className="block text-xs font-medium">
            Core offer summary
            <textarea
              className={`${inputClass} min-h-20`}
              value={offerDraft}
              onChange={(e) => setOfferDraft(e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Promo code
            <input
              className={`${inputClass} font-mono`}
              value={codeDraft}
              onChange={(e) => setCodeDraft(e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Active window
            <input
              className={inputClass}
              value={windowDraft}
              onChange={(e) => setWindowDraft(e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Landing page URL
            <input
              className={inputClass}
              value={urlDraft}
              onChange={(e) => setUrlDraft(e.target.value)}
            />
          </label>
          <label className="block text-xs font-medium">
            Exclusions
            <input
              className={inputClass}
              value={exclusionsDraft}
              onChange={(e) => setExclusionsDraft(e.target.value)}
            />
          </label>
        </form>
      </LabDetailSheet>
    </div>
  );
}
