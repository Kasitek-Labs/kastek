import * as React from "react";

import { useMarketingStore } from "../marketing/marketing-store";
import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import { evaluateCampaignMonitor } from "./monitors";
import { nextScheduleRun } from "./policy";
import { grantLevel } from "./templates";

/**
 * Reconciles recurring schedules and campaign monitor conditions on clock ticks.
 * It only commits when a schedule is due or a monitor state changes.
 */
export function AgentsReconciler() {
  const agents = useAgentsStore();
  const marketing = useMarketingStore();
  const controller = useAgentController();

  React.useEffect(() => {
    if (agents.scope.isReviewer) return;
    if (agents.scope.kind === "agency_portfolio") return;
    if (agents.state.lab?.agentsDisabled) return;
    const scope = agents.scope;
    const now = agents.now;
    const activeAgents = agents.agents.filter((agent) => agent.status === "active");
    for (const agent of activeAgents) {
      for (const trigger of agent.triggers) {
        if (!trigger.enabled) continue;
        if (trigger.kind === "schedule" && trigger.schedule) {
          const base = trigger.lastRunAt ?? agent.activatedAt ?? agent.createdAt;
          const next = nextScheduleRun(trigger.schedule, base, scope.timezone);
          if (next !== null && next <= now) {
            const result = controller.requestRun(agent.id, {
              trigger: "schedule",
              title: `Scheduled run · ${trigger.label}`,
              instruction: `${trigger.label}: ${agent.responsibilities[0] ?? "Complete the scheduled agent work."}`,
              sourceEventId: `${agent.id}:${trigger.id}:${next}`,
              sourceRef: { kind: "manual", label: trigger.label },
            });
            if (result.ok || !result.ok) {
              agents.markTriggerRun(agent.id, trigger.id, next);
            }
            return;
          }
        }
        if (
          trigger.kind === "condition" &&
          trigger.condition === "campaign_cost_per_lead" &&
          trigger.conditionConfig?.campaignId
        ) {
          const grant = grantLevel(agent.grants, "monitor_campaign");
          if (grant === "denied") continue;
          const campaignSource = agent.knowledge.find((source) => source.kind === "campaigns");
          if (
            !campaignSource ||
            !campaignSource.enabled ||
            campaignSource.state !== "connected"
          ) {
            continue;
          }
          const campaignId = trigger.conditionConfig.campaignId;
          const evaluation = evaluateCampaignMonitor(
            marketing.state,
            campaignId,
            trigger.conditionConfig,
            now,
            scope.timezone,
          );
          const unchanged =
            trigger.lastMonitorState === evaluation.status &&
            trigger.lastMonitorPeriod === evaluation.periodKey &&
            (evaluation.status !== "above_threshold" || Boolean(trigger.lastAlertAt));
          if (unchanged) continue;
          const campaignHref =
            scope.product === "agency" && scope.clientId
              ? `/agency/clients/${scope.clientId}/campaigns/${campaignId}`
              : scope.product === "growth"
                ? `/growth/campaigns/${campaignId}`
                : undefined;
          agents.recordMonitorEvaluation(agent.id, trigger.id, evaluation, { campaignHref });
          return;
        }
      }
    }
  }, [agents, marketing.state, marketing.now, controller]);

  return null;
}
