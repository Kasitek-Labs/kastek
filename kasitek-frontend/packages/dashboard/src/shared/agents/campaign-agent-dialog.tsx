import * as React from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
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
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { AlertTriangle, Bot, ShieldCheck } from "@/shared/icons";

import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import {
  evaluateCampaignMonitor,
  monitorStatusLabel,
  monitorStatusTone,
} from "./monitors";
import { agentDetailPath, agentNewPath } from "./routes";
import { effectiveGrantLevelForAgent } from "./tools";

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring";

export function AssignAgentDialog({
  open,
  onOpenChange,
  campaign,
  campaignHref,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaign: { id: string; name: string };
  campaignHref?: string;
}) {
  const store = useAgentsStore();
  const controller = useAgentController();
  const activeAgents = store.agents.filter((agent) => agent.status === "active");
  const [agentId, setAgentId] = React.useState("");
  const [mode, setMode] = React.useState<"monitor" | "blockers" | "content" | "report">("monitor");
  const [metric, setMetric] = React.useState("cost_per_qualified_lead");
  const [threshold, setThreshold] = React.useState("50.00");
  const [period, setPeriod] = React.useState<"day" | "week" | "month">("week");
  const [frequency, setFrequency] = React.useState<"hourly" | "daily" | "weekly">("daily");
  const [escalation, setEscalation] = React.useState("");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setAgentId((current) =>
      activeAgents.some((agent) => agent.id === current)
        ? current
        : activeAgents[0]?.id ?? "",
    );
    setEscalation((current) => current || store.scope.accountName);
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeAgents.length, store.scope.accountName]);

  async function submit() {
    const agent = activeAgents.find((item) => item.id === agentId);
    if (!agent) {
      setError("Choose an active agent first.");
      return;
    }
    const selectedMode = mode;
    let instruction = "";
    let sourceRef: { kind: "campaign"; id: string; label: string; href?: string } = {
      kind: "campaign",
      id: campaign.id,
      label: campaign.name,
      href: campaignHref,
    };
    let sourceEventId = "";
    if (selectedMode === "monitor") {
      const thresholdValue = Number(threshold);
      if (!Number.isFinite(thresholdValue) || thresholdValue <= 0) {
        setError("Enter a threshold above R0.");
        return;
      }
      const thresholdMinor = Math.round(thresholdValue * 100);
      const metricLabel =
        metric === "cost_per_qualified_lead" ? "cost per qualified lead" : "campaign spend pacing";
      const existing = agent.triggers.find(
        (trigger) =>
          trigger.kind === "condition" &&
          trigger.condition === "campaign_cost_per_lead" &&
          trigger.conditionConfig?.campaignId === campaign.id,
      );
      const trigger = {
        id: existing?.id ?? `trigger_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: "condition" as const,
        label: `Monitor ${metricLabel} on ${campaign.name}`,
        enabled: true,
        condition: "campaign_cost_per_lead" as const,
        conditionConfig: {
          metric,
          thresholdMinor,
          period,
          frequency,
          escalation: escalation.trim() || store.scope.accountName,
          campaignId: campaign.id,
        },
      };
      const nextTriggers = existing
        ? agent.triggers.map((item) => (item.id === existing.id ? { ...trigger, lastMonitorState: undefined, lastAlertAt: undefined, lastAlertPeriod: undefined } : item))
        : [...agent.triggers, trigger];
      const update = store.updateAgent(
        agent.id,
        { triggers: nextTriggers },
        { activityLabel: `Assigned campaign monitor · ${campaign.name}` },
      );
      if (!update.ok) {
        setError(update.error ?? "Could not update the agent trigger.");
        return;
      }
      instruction = `Monitor ${metricLabel} above R${thresholdValue.toFixed(2)} for campaign ${campaign.name} (${period} period, ${frequency} checks, escalate to ${escalation.trim() || store.scope.accountName}).`;
      sourceEventId = `${campaign.id}:monitor:${agent.id}:${metric}:${thresholdMinor}:${period}:${frequency}`;
    } else if (selectedMode === "blockers") {
      instruction = `Explain why campaign ${campaign.name} is blocked and what evidence supports it.`;
      sourceEventId = `${campaign.id}:blockers:${agent.id}:${Math.floor(store.now / 60_000)}`;
    } else if (selectedMode === "content") {
      instruction = `Prepare campaign content for ${campaign.name} using the campaign brief and brand kit. Send drafts to review.`;
      sourceEventId = `${campaign.id}:content:${agent.id}:${Math.floor(store.now / 60_000)}`;
    } else {
      instruction = `Prepare a campaign summary for ${campaign.name}.`;
      sourceEventId = `${campaign.id}:report:${agent.id}:${Math.floor(store.now / 60_000)}`;
    }
    const result = controller.requestRun(agent.id, {
      instruction,
      trigger: selectedMode === "monitor" ? "condition" : "assignment",
      sourceEventId,
      sourceRef,
      context: { campaignId: campaign.id, workspaceName: store.scope.label },
    });
    if (!result.ok) {
      setError(result.error ?? "Could not assign the agent.");
      return;
    }
    if (result.duplicate) {
      toast.info("This campaign request was already assigned to that agent.");
    } else if (selectedMode === "monitor") {
      toast.success("Monitor assigned. Alerts notify once per threshold crossing; budgets are never changed.");
    } else if (selectedMode === "content") {
      toast.success("Agent assigned. Drafts will appear in Content Studio for review.");
    } else {
      toast.success(`Assigned to ${agent.name}.`);
    }
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Assign agent · {campaign.name}</DialogTitle>
          <DialogDescription>
            Give one AI teammate a scoped campaign task. Its permissions and approvals still apply.
          </DialogDescription>
        </DialogHeader>
        {activeAgents.length ? (
          <div className="space-y-3">
            <label className="agent-field">
              Agent
              <select
                className={fieldClass}
                value={agentId}
                onChange={(event) => setAgentId(event.target.value)}
                aria-label="Assign to agent"
              >
                {activeAgents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} · {agent.role}
                  </option>
                ))}
              </select>
            </label>
            <label className="agent-field">
              Work
              <select
                className={fieldClass}
                value={mode}
                onChange={(event) => setMode(event.target.value as typeof mode)}
                aria-label="Campaign work type"
              >
                <option value="monitor">Monitor a campaign threshold</option>
                <option value="blockers">Explain blockers</option>
                <option value="content">Draft campaign content</option>
                <option value="report">Prepare campaign summary</option>
              </select>
            </label>
            {mode === "monitor" ? (
              <>
                <div className="agent-form-grid">
                  <label className="agent-field">
                    Metric
                    <select
                      className={fieldClass}
                      value={metric}
                      onChange={(event) => setMetric(event.target.value)}
                    >
                      <option value="cost_per_qualified_lead">Cost per qualified lead</option>
                      <option value="campaign_spend_pacing">Campaign spend pacing</option>
                    </select>
                  </label>
                  <label className="agent-field">
                    Threshold (R)
                    <Input
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={threshold}
                      onChange={(event) => setThreshold(event.target.value)}
                      aria-label="Monitor threshold (rand)"
                    />
                  </label>
                  <label className="agent-field">
                    Period
                    <select
                      className={fieldClass}
                      value={period}
                      onChange={(event) => setPeriod(event.target.value as typeof period)}
                    >
                      <option value="day">Daily</option>
                      <option value="week">Weekly</option>
                      <option value="month">Monthly</option>
                    </select>
                  </label>
                  <label className="agent-field">
                    Check frequency
                    <select
                      className={fieldClass}
                      value={frequency}
                      onChange={(event) => setFrequency(event.target.value as typeof frequency)}
                    >
                      <option value="hourly">Hourly</option>
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                    </select>
                  </label>
                  <label className="agent-field sm:col-span-2">
                    Escalate to
                    <Input
                      value={escalation}
                      onChange={(event) => setEscalation(event.target.value)}
                      placeholder={store.scope.accountName}
                    />
                  </label>
                </div>
                <p className="rounded-lg border border-[var(--lab-line)] bg-secondary/25 p-2.5 text-[11px] text-muted-foreground">
                  No-data periods show insufficient data instead of R0. Threshold crossings notify
                  once per crossing, create only alerts/tasks, and never change budgets. Pause the
                  agent or revoke the monitor trigger directly on the campaign.
                </p>
              </>
            ) : null}
            {error ? (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="space-y-3 rounded-lg border border-[var(--lab-line)] p-3 text-xs text-muted-foreground">
            <p className="flex items-start gap-2">
              <Bot className="mt-0.5 size-4 shrink-0" />
              No active agents in {store.scope.label}. Create and activate an agent first; campaign
              work can also stay fully manual.
            </p>
            {store.scope.canCreate ? (
              <Button size="sm" variant="outline" asChild>
                <Link to={agentNewPath(store.scope)}>Create agent</Link>
              </Button>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {activeAgents.length ? <Button onClick={() => void submit()}>Assign agent</Button> : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CampaignMonitorBanner({
  campaignId,
  campaignHref,
}: {
  campaignId: string;
  campaignHref?: string;
}) {
  const store = useAgentsStore();
  const marketing = useMarketingStore();
  const { confirm } = useConfirmationDialog();
  const monitors = store.agents.flatMap((agent) =>
    agent.triggers
      .filter(
        (trigger) =>
          trigger.kind === "condition" &&
          trigger.condition === "campaign_cost_per_lead" &&
          trigger.conditionConfig?.campaignId === campaignId,
      )
      .map((trigger) => ({ agent, trigger })),
  );
  if (!monitors.length) return null;

  async function pauseAgent(agentName: string, agentId: string) {
    const confirmed = await confirm({
      title: `Pause ${agentName}?`,
      description:
        "No further monitor evaluations, alerts or tasks will run until the agent is resumed.",
      confirmLabel: "Pause agent",
    });
    if (!confirmed) return;
    const result = store.pauseAgent(agentId);
    if (!result.ok) toast.error(result.error ?? "Could not pause the agent.");
    else toast.success(`${agentName} paused.`);
  }

  async function revokeTrigger(agentName: string, triggerLabel: string, agentId: string, triggerId: string) {
    const confirmed = await confirm({
      title: "Revoke monitor trigger?",
      description: `${triggerLabel} for ${agentName} stops immediately. Existing alerts and history are retained.`,
      confirmLabel: "Revoke trigger",
      variant: "destructive",
    });
    if (!confirmed) return;
    const result = store.updateTrigger(agentId, triggerId, { enabled: false });
    if (!result.ok) toast.error(result.error ?? "Could not revoke the trigger.");
    else toast.success("Monitor trigger revoked.");
  }

  return (
    <section className="lab-glass-card space-y-3" aria-label="Campaign agent monitors">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <ShieldCheck className="size-3.5" /> Agent monitors
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Monitors watch thresholds and create alerts or tasks only; budgets never change.
          </p>
        </div>
        <LabPill tone="neutral">
          {monitors.filter(({ trigger }) => trigger.enabled).length} active
        </LabPill>
      </div>
      <div className="grid gap-2">
        {monitors.map(({ agent, trigger }) => {
          const config = trigger.conditionConfig;
          const evaluation = evaluateCampaignMonitor(
            marketing.state,
            campaignId,
            config,
            store.now,
            store.scope.timezone,
          );
          const campaignKnowledge = agent.knowledge.find((source) => source.kind === "campaigns");
          const monitorLevel = effectiveGrantLevelForAgent(agent, "monitor_campaign");
          const accessRevoked =
            monitorLevel === "denied" ||
            monitorLevel === "suggest" ||
            !campaignKnowledge?.enabled ||
            campaignKnowledge?.state !== "connected";
          const statusLabel = !trigger.enabled
            ? "Paused · trigger revoked"
            : agent.status !== "active"
              ? `Paused · ${agent.status}`
              : accessRevoked
                ? "Blocked · access revoked"
                : monitorStatusLabel(evaluation.status);
          const tone = !trigger.enabled || agent.status !== "active" || accessRevoked
            ? "neutral"
            : monitorStatusTone(evaluation.status);
          return (
            <div
              key={`${agent.id}:${trigger.id}`}
              className="rounded-lg border border-[var(--lab-line)] p-3 text-xs"
              data-monitor-agent={agent.id}
              data-monitor-status={evaluation.status}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-foreground">{agent.name}</strong>
                    <LabPill tone={tone}>{statusLabel}</LabPill>
                    {trigger.lastAlertAt ? (
                      <LabPill tone="warning">Alerted once · {new Date(trigger.lastAlertAt).toLocaleString("en-ZA")}</LabPill>
                    ) : null}
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {config?.metric === "campaign_spend_pacing"
                      ? "Campaign spend pacing"
                      : "Cost per qualified lead"}{" "}
                    above R{((config?.thresholdMinor ?? 5000) / 100).toFixed(2)} ·{" "}
                    {config?.period ?? "week"} period · {config?.frequency ?? "daily"} checks ·
                    escalate to {config?.escalation ?? "Campaign owner"}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {accessRevoked
                      ? "Access or campaign knowledge was revoked, so no alerts or tasks will run."
                      : agent.status !== "active"
                        ? "Agent is paused, so no alerts or tasks will run."
                        : trigger.enabled
                          ? evaluation.reason
                          : "Monitor trigger was revoked; history is retained."}
                  </p>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {evaluation.qualifiedLeads} qualified lead{evaluation.qualifiedLeads === 1 ? "" : "s"} ·
                    R{(evaluation.spendMinor / 100).toFixed(2)} simulated spend this period
                    {evaluation.costPerQualifiedLeadMinor != null
                      ? ` · R${(evaluation.costPerQualifiedLeadMinor / 100).toFixed(2)} per lead`
                      : " · insufficient data"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button size="sm" variant="outline" asChild>
                    <Link to={`${agentDetailPath(store.scope, agent.id)}?tab=overview`}>
                      Open agent
                    </Link>
                  </Button>
                  {store.scope.canManage && agent.status === "active" ? (
                    <Button size="sm" variant="outline" onClick={() => void pauseAgent(agent.name, agent.id)}>
                      Pause
                    </Button>
                  ) : null}
                  {store.scope.canManage && trigger.enabled ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void revokeTrigger(agent.name, trigger.label, agent.id, trigger.id)}
                    >
                      Revoke monitor
                    </Button>
                  ) : null}
                </div>
              </div>
              {campaignHref ? (
                <Link to={campaignHref} className="mt-2 inline-block text-[11px] font-medium text-primary hover:underline">
                  Open campaign record →
                </Link>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
