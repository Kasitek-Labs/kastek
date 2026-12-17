import * as React from "react";

import { useMarketingStore } from "../marketing/marketing-store";
import { useDemoStore } from "../store/demo-store";
import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import { collectAgentEvents } from "./events";
import { eventTriggersFor } from "./mentions";
import { evaluateCampaignMonitor } from "./monitors";
import { nextScheduleRun } from "./policy";
import { effectiveGrantLevelForAgent } from "./tools";

/**
 * Reconciles recurring schedules and campaign monitor conditions on clock ticks.
 * It only commits when a schedule is due or a monitor state changes.
 */
export function AgentsReconciler() {
  const agents = useAgentsStore();
  const marketing = useMarketingStore();
  const demo = useDemoStore();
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
            controller.requestRun(agent.id, {
              trigger: "schedule",
              title: `Scheduled run · ${trigger.label}`,
              instruction: `${trigger.label}: ${agent.responsibilities[0] ?? "Complete the scheduled agent work."}`,
              sourceEventId: `${agent.id}:${trigger.id}:${next}`,
              sourceRef: { kind: "manual", label: trigger.label },
            });
            agents.markTriggerRun(agent.id, trigger.id, next);
            return;
          }
        }
        if (
          trigger.kind === "condition" &&
          trigger.condition === "campaign_cost_per_lead" &&
          trigger.conditionConfig?.campaignId
        ) {
          const monitorLevel = effectiveGrantLevelForAgent(agent, "monitor_campaign");
          if (monitorLevel === "denied" || monitorLevel === "suggest") continue;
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

    // Event triggers: deterministic local candidates with stable event IDs.
    const events = collectAgentEvents({
      marketing: {
        now,
        campaigns: marketing.campaigns,
        deliverables: marketing.deliverables,
        outcomes: marketing.state.outcomes,
        contacts: marketing.state.contacts.map((contact) => ({
          id: contact.id,
          name: contact.name,
        })),
      },
      conversations: demo.state.conversations.map((conversation) => ({
        id: conversation.id,
        customerName: conversation.customerName,
        unreadCount: conversation.unreadCount,
        lastMessageAt: conversation.lastMessageAt,
        channel: conversation.channel,
      })),
      isAgency: scope.product === "agency",
    });
    for (const event of events) {
      for (const agent of activeAgents) {
        const triggers = eventTriggersFor(agent, event.event);
        if (!triggers.length) continue;
        const hasConnectedSource = agent.knowledge.some(
          (source) => source.enabled && source.state === "connected",
        );
        if (!hasConnectedSource) continue;
        for (const trigger of triggers) {
          const key = `${agent.id}:${trigger.id}:${event.id}`;
          if (agents.state.processedEvents?.[key]) continue;
          const result = controller.requestRun(agent.id, {
            instruction: event.instruction,
            trigger: "event",
            title: event.label,
            sourceEventId: `event:${event.id}:${agent.id}`,
            sourceRef: event.sourceRef,
            context: { ...event.context, workspaceName: scope.label },
          });
          if (result.ok || result.duplicate) {
            agents.markTriggerEvent(agent.id, trigger.id, event.id, now);
            if (!result.duplicate) return;
          }
        }
      }
    }
  }, [agents, marketing.state, marketing.now, demo.state, controller]);

  return null;
}
