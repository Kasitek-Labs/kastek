import * as React from "react";
import { toast } from "sonner";

import { localInstantInZone } from "../lib/timezone";
import { useMarketingStore } from "../marketing/marketing-store";
import { batchPreview, enqueue } from "../marketing/delivery-engine";
import { dayLabel } from "../marketing/editorial";
import type { MarketingDeliverable } from "../marketing/marketing-types";
import { useWorkStore } from "../store/work-store";
import { useDemoStore } from "../store/demo-store";
import { useAgentsStore } from "./agents-store";
import {
  actionIsStale,
  applyActionExecution,
  approveAction,
  expireRunApprovals,
  handoverRun,
  rejectAction,
} from "./run-engine";
import { contentStudioPath, agentDetailPath } from "./routes";
import type {
  AgentActivityEvent,
  AgentEvidenceRef,
  AgentRecord,
  AgentRun,
  AgentRunAction,
  AgentRunInput,
  AgentRunOutput,
} from "./types";

function stableId(prefix: string, key: string) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${prefix}_${(hash >>> 0).toString(36)}`;
}

function dueKeyFor(label: string | undefined) {
  if (!label) return "week" as const;
  const lower = label.toLowerCase();
  if (lower.includes("today")) return "today" as const;
  if (lower.includes("tomorrow")) return "tomorrow" as const;
  if (lower.includes("week")) return "week" as const;
  return "later" as const;
}

type EffectResult = {
  ok: boolean;
  resultSummary: string;
  blockReason?: string;
  effectRef?: AgentRunAction["effectRef"];
  effectRefs?: AgentRunAction["effectRefs"];
  outputs?: AgentRunOutput[];
  costMinor?: number;
};

type RunRequestResult = {
  ok: boolean;
  run?: AgentRun;
  duplicate?: boolean;
  error?: string;
};

export type AgentController = {
  requestRun: (
    agentId: string,
    input: AgentRunInput,
    options?: { contextEvidence?: AgentEvidenceRef[] },
  ) => RunRequestResult;
  chatWithAgent: (
    agentId: string,
    text: string,
    context?: AgentRunInput["context"],
    sourceRef?: AgentRunInput["sourceRef"],
    options?: { sessionId?: string },
  ) => RunRequestResult;
  approveRunAction: (
    runId: string,
    actionId: string,
  ) => { ok: boolean; run?: AgentRun; error?: string; blocked?: boolean };
  rejectRunAction: (
    runId: string,
    actionId: string,
    feedback: string,
    requestChanges?: boolean,
  ) => { ok: boolean; run?: AgentRun; error?: string };
  handoverRunById: (runId: string, reason: string) => { ok: boolean; error?: string };
  retryRunAction: (runId: string, actionId: string) => { ok: boolean; run?: AgentRun; error?: string };
};

export function useAgentController(): AgentController {
  const agents = useAgentsStore();
  const marketing = useMarketingStore();
  const work = useWorkStore();
  const demo = useDemoStore();
  const now = marketing.now;

  const activity = React.useCallback(
    (
      event: Omit<AgentActivityEvent, "id"> & { id?: string },
    ): Omit<AgentActivityEvent, "id"> & { id?: string } => ({
      ...event,
      clientId: event.clientId ?? agents.scope.clientId,
    }),
    [agents.scope.clientId],
  );

  const contentHref = contentStudioPath(agents.scope);

  const createContentEffect = React.useCallback(
    (run: AgentRun, action: AgentRunAction, agent: AgentRecord): EffectResult => {
      const drafts = action.payload?.drafts ?? [];
      if (!drafts.length) {
        return { ok: false, resultSummary: "No content drafts were proposed." };
      }
      const created: MarketingDeliverable[] = [];
      for (let index = 0; index < drafts.length; index += 1) {
        const draft = drafts[index];
        const id = stableId("agdel", `${action.id}:${index}`);
        const item = marketing.createDeliverable({
          id,
          campaignId: null,
          title: draft.title,
          format: draft.format,
          channelLabel: draft.channelLabel,
          thumbnail: draft.thumbnail,
          status: "needs_review",
          owner: marketing.actor,
          scheduledDate: draft.scheduledDate,
          scheduledDayLabel: dayLabel(draft.scheduledDate),
          scheduledTime: draft.scheduledTime,
          headline: draft.headline,
          body: draft.body,
          ctaLabel: draft.ctaLabel,
          destinationUrl: draft.destinationUrl,
          editorial: {
            placement: "Feed",
            account: draft.account || agents.scope.label,
            reviewer: draft.reviewer || "Workspace owner",
            due: draft.scheduledDate,
          },
          sourceAgent: {
            agentId: agent.id,
            agentName: agent.name,
            runId: run.id,
            configRevision: run.configRevision,
          },
        });
        if (!item) {
          return {
            ok: false,
            resultSummary: "Could not save content drafts. Reload the workspace and try again.",
          };
        }
        created.push(item);
      }
      if (run.sourceRef?.kind === "task" && run.sourceRef.id) {
        work.updateTask(run.sourceRef.id, {
          agentRunId: run.id,
          progress: 75,
          deliverableHref: `${contentHref}?view=reviews`,
          reviewStatus: "needs_review",
        });
      }
      const outputs: AgentRunOutput[] = created.map((item) => ({
        kind: "deliverable",
        id: item.id,
        label: item.title,
        detail: `${item.channelLabel} · v${item.version} · needs review`,
        href: `${contentHref}?view=reviews&item=${encodeURIComponent(item.id)}`,
      }));
      return {
        ok: true,
        resultSummary: `Created ${created.length} editable draft${created.length === 1 ? "" : "s"} in Content Studio for review.`,
        outputs,
        effectRef: {
          type: "deliverable",
          id: created[0]?.id,
          label: created[0]?.title,
          href: outputs[0]?.href,
        },
        effectRefs: created.map((item) => ({
          type: "deliverable" as const,
          id: item.id,
          label: item.title,
          href: `${contentHref}?view=reviews&item=${encodeURIComponent(item.id)}`,
        })),
        costMinor: 15 + created.length * 2,
      };
    },
    [agents.scope.label, contentHref, marketing, work],
  );

  const executeActionEffect = React.useCallback(
    (run: AgentRun, action: AgentRunAction, agent: AgentRecord): EffectResult => {
      switch (action.kind) {
        case "draft_content":
          return createContentEffect(run, action, agent);
        case "create_task": {
          const payload = action.payload?.task;
          if (!payload) {
            return { ok: false, resultSummary: "No task details were proposed." };
          }
          const id = stableId("agtask", action.id);
          const dueKey = dueKeyFor(payload.dueLabel);
          const created = work.addTask({
            id,
            title: payload.title,
            dueKey,
            dueLabel: payload.dueLabel,
            priority: payload.priority,
            linkedTo: payload.linkedTo,
            href: payload.href,
            assignee: agents.scope.accountName,
            assigneeType: "human",
            requester: run.agentName,
            agentId: agent.id,
            agentRunId: run.id,
            createdBy: "agent",
          });
          const href =
            agents.scope.product === "growth"
              ? "/growth/tasks"
              : agentDetailPath(agents.scope, agent.id) + "?tab=tasks";
          return {
            ok: true,
            resultSummary: `Created follow-up task · ${created.title}`,
            effectRef: { type: "task", id: created.id, label: created.title, href },
            outputs: [
              {
                kind: "task",
                id: created.id,
                label: created.title,
                detail: `Assigned to ${created.assignee ?? agents.scope.accountName} · ${created.due}`,
                href,
              },
            ],
            costMinor: 10,
          };
        }
        case "draft_reply": {
          const reply = action.payload?.reply;
          if (!reply?.text) {
            return { ok: false, resultSummary: "No reply draft was proposed." };
          }
          return {
            ok: true,
            resultSummary: "Prepared an editable reply suggestion for human review.",
            outputs: [
              {
                kind: "reply",
                label: `Suggested reply${reply.recipient ? ` · ${reply.recipient}` : ""}`,
                detail: reply.text,
                href: agents.scope.product === "growth" ? "/growth/inbox" : undefined,
              },
            ],
            effectRef: {
              type: "reply",
              id: reply.conversationId,
              label: reply.recipient,
              href: agents.scope.product === "growth" ? "/growth/inbox" : undefined,
            },
            costMinor: 10,
          };
        }
        case "send_reply": {
          const reply = action.payload?.reply;
          if (!reply?.text) {
            return { ok: false, resultSummary: "No reply text is attached to this action." };
          }
          if (!reply.conversationId) {
            return {
              ok: false,
              resultSummary: "Link this reply to an inbox conversation before sending.",
              blockReason: "No conversation is linked to this action.",
            };
          }
          const conversation = demo.state.conversations.find(
            (item) => item.id === reply.conversationId,
          );
          if (!conversation) {
            return {
              ok: false,
              resultSummary: "The linked conversation no longer exists.",
              blockReason: "Conversation unavailable.",
            };
          }
          const messageId = stableId("agmsg", action.id);
          const alreadyExists = demo.state.messages.some((message) => message.id === messageId);
          if (!alreadyExists) {
            demo.dispatch({
              type: "addMessage",
              message: {
                id: messageId,
                conversationId: reply.conversationId,
                sender: "agent",
                content: reply.text,
                timestamp: new Date(now).toISOString(),
                status: "delivered",
              },
              unreadDelta: 0,
            });
            if (conversation.status === "closed") {
              demo.dispatch({
                type: "setConversationStatus",
                id: reply.conversationId,
                status: "open",
              });
            }
            demo.dispatch({ type: "markConversationRead", id: reply.conversationId });
          }
          return {
            ok: true,
            resultSummary: `Sent simulated reply to ${reply.recipient || conversation.customerName} once.`,
            effectRef: {
              type: "reply",
              id: reply.conversationId,
              label: conversation.customerName,
              href: agents.scope.product === "growth" ? "/growth/inbox" : undefined,
            },
            outputs: [
              {
                kind: "reply",
                label: `Reply sent to ${reply.recipient || conversation.customerName}`,
                detail: reply.text,
                href: agents.scope.product === "growth" ? "/growth/inbox" : undefined,
              },
            ],
            costMinor: 20,
          };
        }
        case "prepare_report": {
          const report = action.payload?.report;
          if (!report) return { ok: false, resultSummary: "No report content was prepared." };
          return {
            ok: true,
            resultSummary: `Prepared internal report draft · ${report.title}`,
            outputs: [
              {
                kind: "report",
                label: report.title,
                detail: report.body,
              },
            ],
            costMinor: 15,
          };
        }
        case "monitor_campaign": {
          const monitor = action.payload?.monitor;
          const threshold = monitor?.thresholdMinor ?? 5000;
          const metric =
            monitor?.metric === "campaign_spend_pacing"
              ? "spend pacing"
              : "cost per qualified lead";
          return {
            ok: true,
            resultSummary: `Monitoring ${metric} against R${(threshold / 100).toFixed(2)} · alerts create tasks only.`,
            outputs: [
              {
                kind: "alert",
                label: "Campaign monitor active",
                detail: `${metric} · threshold R${(threshold / 100).toFixed(2)} · period ${monitor?.period ?? "week"} · check ${monitor?.frequency ?? "daily"} · escalate to ${monitor?.escalation ?? "Campaign owner"}`,
                href: run.sourceRef?.href,
              },
            ],
            costMinor: 12,
          };
        }
        case "qualify_lead": {
          const lead = action.payload?.lead;
          if (!lead) return { ok: false, resultSummary: "No qualification details were proposed." };
          if (action.grantLevel === "approval" && lead.contactId) {
            let updated = false;
            const ok = marketing.mutate("Recorded agent lead qualification", (draft) => {
              const contact = draft.contacts.find((item) => item.id === lead.contactId);
              if (!contact) return;
              contact.tags = [...new Set([...contact.tags, "qualified"])];
              contact.notes = `${contact.notes ? `${contact.notes}\n` : ""}[${run.agentName}] ${lead.stage ?? "Qualified"}${lead.note ? ` · ${lead.note}` : ""}`;
              updated = true;
            });
            if (!ok) {
              return {
                ok: false,
                resultSummary: "Could not save the contact qualification.",
                blockReason: "Workspace storage changed.",
              };
            }
            return {
              ok: true,
              resultSummary: updated
                ? `Updated contact qualification for ${lead.contactName ?? "lead"} · ${lead.stage ?? "Qualified"}.`
                : `Qualification noted for ${lead.contactName ?? "lead"} · contact record unavailable.`,
              outputs: [
                {
                  kind: "note",
                  label: `Qualified · ${lead.contactName ?? "Lead"}`,
                  detail: `${lead.stage ?? "Needs follow-up"}${lead.note ? ` · ${lead.note}` : ""}`,
                },
              ],
              costMinor: 15,
            };
          }
          return {
            ok: true,
            resultSummary: `Drafted qualification for ${lead.contactName ?? "lead"} · ${lead.stage ?? "Needs follow-up"} (editable internal note).`,
            outputs: [
              {
                kind: "note",
                label: `Qualification draft · ${lead.contactName ?? "Lead"}`,
                detail: `${lead.stage ?? "Needs follow-up"}${lead.note ? ` · ${lead.note}` : ""}`,
              },
            ],
            costMinor: 10,
          };
        }
        case "check_availability": {
          const capacity = marketing.state.capacity;
          return {
            ok: true,
            resultSummary: `Checked local availability · ${capacity} open slot${capacity === 1 ? "" : "s"}.`,
            outputs: [
              {
                kind: "note",
                label: "Availability check",
                detail: `${capacity} open slot${capacity === 1 ? "" : "s"} in the current simulated capacity. No reservation made.`,
              },
            ],
            costMinor: 5,
          };
        }
        case "publish_content":
        case "schedule_content": {
          const deliverableId = action.payload?.publication?.deliverableId;
          const candidates = marketing.state.deliverables;
          const item =
            (deliverableId ? candidates.find((delivery) => delivery.id === deliverableId) : undefined) ??
            candidates.find(
              (delivery) =>
                delivery.sourceAgent?.agentId === agent.id &&
                delivery.sourceAgent?.runId === run.id &&
                delivery.status === "approved",
            ) ??
            candidates.find(
              (delivery) => delivery.sourceAgent?.agentId === agent.id && delivery.status === "approved",
            );
          if (!item) {
            return {
              ok: false,
              resultSummary: "Approve a content draft in Content Studio before publishing.",
              blockReason: "No approved content version is available yet.",
            };
          }
          if (item.status === "published" || item.status === "live") {
            return {
              ok: false,
              resultSummary: "This version is already published.",
              blockReason: "Already published.",
            };
          }
          if (item.status === "scheduled" || marketing.state.delivery.attempts.some((attempt) => attempt.deliverableId === item.id && !["cancelled", "skipped"].includes(attempt.status))) {
            return {
              ok: false,
              resultSummary: "This version is already in the publishing queue.",
              blockReason: "Already queued once.",
            };
          }
          if (item.status !== "approved") {
            return {
              ok: false,
              resultSummary: "Approve the exact version in Content Studio before publishing.",
              blockReason: "Approval required in Content Studio.",
            };
          }
          if (marketing.actor !== "owner") {
            return {
              ok: false,
              resultSummary: "Only the account owner can queue approved content.",
              blockReason: "Owner approval required to queue publication.",
            };
          }
          const zone = marketing.workspaceTimeZone;
          const scheduled = localInstantInZone(
            `${item.scheduledDate}T${item.scheduledTime || "09:00"}`,
            zone,
          );
          const at = Number.isFinite(scheduled) && scheduled > marketing.now
            ? scheduled
            : marketing.now + 60_000;
          const preview = batchPreview(marketing.state, item, at, 1, "once");
          if (preview.issues.length) {
            return {
              ok: false,
              resultSummary: preview.issues.join(" · "),
              blockReason: preview.issues.join(" · "),
            };
          }
          const queued = marketing.mutate("Queued agent-approved content", (draft) => {
            if (draft.actor !== "owner") throw new Error("Owner permission required.");
            const target = draft.deliverables.find((delivery) => delivery.id === item.id);
            if (!target || target.version !== item.version || target.status !== "approved") {
              throw new Error("Approval changed. Review the latest version.");
            }
            enqueue(draft, target, at, Math.max(1, preview.total), "once");
          });
          if (!queued) {
            return {
              ok: false,
              resultSummary: "Could not queue the content. Review the latest version and connections.",
              blockReason: "Publishing queue unavailable or content changed.",
            };
          }
          return {
            ok: true,
            resultSummary: `Queued ${item.title} v${item.version} once for simulated publication · authorized by ${action.decidedBy ?? agents.scope.accountName}.`,
            effectRef: {
              type: "deliverable",
              id: item.id,
              label: item.title,
              href: `${contentHref}?view=publish&item=${encodeURIComponent(item.id)}`,
            },
            outputs: [
              {
                kind: "deliverable",
                id: item.id,
                label: `Queued · ${item.title}`,
                detail: `${item.channelLabel} · v${item.version} · authorized by ${action.decidedBy ?? agents.scope.accountName}`,
                href: `${contentHref}?view=publish&item=${encodeURIComponent(item.id)}`,
              },
            ],
            costMinor: 25,
          };
        }
        case "book_appointment": {
          const booking = action.payload?.booking;
          if (marketing.state.capacity <= 0) {
            return {
              ok: false,
              resultSummary: "No capacity remains for this slot.",
              blockReason: "No capacity remaining. Choose another slot.",
            };
          }
          let reserved = false;
          const ok = marketing.mutate("Reserved simulated booking slot", (draft) => {
            if (draft.capacity <= 0) throw new Error("No capacity remaining.");
            draft.capacity -= 1;
            reserved = true;
          });
          if (!ok || !reserved) {
            return {
              ok: false,
              resultSummary: "Could not reserve the simulated slot.",
              blockReason: "Booking capacity changed.",
            };
          }
          return {
            ok: true,
            resultSummary: `Held simulated booking for ${booking?.contactName ?? "customer"} · no external reservation.`,
            outputs: [
              {
                kind: "booking",
                label: `Booking held · ${booking?.serviceName ?? "Request"}`,
                detail: `${booking?.slot ?? "Next open slot"} · simulated only · confirm with the customer before committing`,
              },
            ],
            costMinor: 20,
          };
        }
        case "send_reminder": {
          return {
            ok: true,
            resultSummary: "Prepared a simulated reminder for final confirmation; no external message sent.",
            outputs: [
              {
                kind: "note",
                label: "Reminder prepared",
                detail: "Simulated reminder draft only. No channel was activated.",
              },
            ],
            costMinor: 10,
          };
        }
        default: {
          return {
            ok: false,
            resultSummary: `${action.label} cannot be executed in this simulation.`,
            blockReason: "Action is not available in the simulated runtime.",
          };
        }
      }
    },
    [agents.scope, contentHref, createContentEffect, demo, marketing, now, work],
  );

  const executeActionOnRun = React.useCallback(
    (
      run: AgentRun,
      actionId: string,
      agent: AgentRecord,
      events: Array<Omit<AgentActivityEvent, "id"> & { id?: string }>,
    ) => {
      const action = run.actions.find((item) => item.id === actionId);
      if (!action) return { run, effect: { ok: false, resultSummary: "Action no longer exists." } as EffectResult };
      const stale = actionIsStale(action, agent, now);
      if (stale) {
        const result: EffectResult = {
          ok: false,
          resultSummary: stale,
          blockReason: stale,
        };
        const nextRun = applyActionExecution(run, actionId, result, now);
        events.push(
          activity({
            at: now,
            actor: agents.scope.accountName,
            actorKind: "human",
            kind: "run_blocked",
            label: `Blocked ${action.label}`,
            detail: stale,
            agentId: agent.id,
            agentName: agent.name,
            runId: run.id,
            tone: "warning",
          }),
        );
        return { run: nextRun, effect: result };
      }
      const effect = executeActionEffect(run, action, agent);
      const nextRun = applyActionExecution(run, actionId, effect, now);
      events.push(
        activity({
          at: now,
          actor: agents.scope.accountName,
          actorKind: effect.ok ? "human" : "system",
          kind: effect.ok ? "executed" : effect.blockReason ? "run_blocked" : "run_failed",
          label: effect.ok ? `Executed · ${action.label}` : `Blocked · ${action.label}`,
          detail: effect.ok ? effect.resultSummary : effect.blockReason ?? effect.resultSummary,
          agentId: agent.id,
          agentName: agent.name,
          runId: run.id,
          tone: effect.ok ? "success" : "warning",
          costMinor: effect.costMinor,
        }),
      );
      return { run: nextRun, effect };
    },
    [activity, agents.scope.accountName, executeActionEffect, now],
  );

  const runAutoActions = React.useCallback(
    (startingRun: AgentRun): AgentRun => {
      const agent = agents.agents.find((item) => item.id === startingRun.agentId);
      if (!agent) return startingRun;
      let run = startingRun;
      const events: Array<Omit<AgentActivityEvent, "id"> & { id?: string }> = [];
      let failInjected = Boolean(agents.state.lab?.failNextRun);
      const autoActions = run.actions.filter(
        (action) => action.status === "pending" && !action.requiresApproval,
      );
      for (const action of autoActions) {
        if (failInjected) {
          failInjected = false;
          agents.setLabControls({ failNextRun: false });
          const failure: EffectResult = {
            ok: false,
            resultSummary: "Injected lab failure · agent action did not complete.",
          };
          run = applyActionExecution(run, action.id, failure, now);
          events.push(
            activity({
              at: now,
              actor: "Simulated failure",
              actorKind: "system",
              kind: "run_failed",
              label: `Failed · ${action.label}`,
              detail: failure.resultSummary,
              agentId: agent.id,
              agentName: agent.name,
              runId: run.id,
              tone: "danger",
            }),
          );
          continue;
        }
        const currentAction = run.actions.find((item) => item.id === action.id);
        if (!currentAction || currentAction.status !== "pending") continue;
        const outcome = executeActionOnRun(run, action.id, agent, events);
        run = outcome.run;
      }
      if (events.length || run !== startingRun) {
        if (run.status === "completed" || run.status === "failed" || run.status === "blocked") {
          events.push(
            activity({
              at: now,
              actor: agent.name,
              actorKind: "agent",
              kind:
                run.status === "completed"
                  ? "run_completed"
                  : run.status === "failed"
                    ? "run_failed"
                    : "run_blocked",
              label: `${agent.name} ${run.status} · ${run.title}`,
              detail: run.outcome ?? run.error,
              agentId: agent.id,
              agentName: agent.name,
              runId: run.id,
              tone: run.status === "completed" ? "success" : run.status === "failed" ? "danger" : "warning",
              costMinor: run.costMinor,
            }),
          );
        }
        const saved = agents.replaceRun(run, { activity: events });
        if (!saved.ok) {
          toast.error(saved.error ?? "Could not save the agent run.");
        }
      }
      return run;
    },
    [activity, agents, executeActionOnRun, now],
  );

  const requestRun = React.useCallback<AgentController["requestRun"]>(
    (agentId, input, options) => {
      const result = agents.createRun(agentId, input, options);
      if (!result.ok || !result.run) return { ok: false, error: result.error };
      if (result.duplicate) {
        return { ok: true, run: result.run, duplicate: true };
      }
      const finalRun = runAutoActions(result.run);
      const latest = agents.runs.find((item) => item.id === finalRun.id) ?? finalRun;
      return { ok: true, run: { ...latest, ...finalRun }, duplicate: false };
    },
    [agents, runAutoActions],
  );

  const executeApprovedAction = React.useCallback(
    (approvedRun: AgentRun, actionId: string) => {
      const agent = agents.agents.find((item) => item.id === approvedRun.agentId);
      const action = approvedRun.actions.find((item) => item.id === actionId);
      if (!agent || !action) {
        return {
          ok: false,
          run: approvedRun,
          error: "Agent or action no longer exists.",
        } as const;
      }
      const events: Array<Omit<AgentActivityEvent, "id"> & { id?: string }> = [];
      const outcome = executeActionOnRun(approvedRun, actionId, agent, events);
      if (
        outcome.run.status === "completed" ||
        outcome.run.status === "failed" ||
        outcome.run.status === "blocked"
      ) {
        events.push(
          activity({
            at: now,
            actor: agent.name,
            actorKind: "agent",
            kind:
              outcome.run.status === "completed"
                ? "run_completed"
                : outcome.run.status === "failed"
                  ? "run_failed"
                  : "run_blocked",
            label: `${agent.name} ${outcome.run.status} · ${outcome.run.title}`,
            detail: outcome.run.outcome ?? outcome.run.error,
            agentId: agent.id,
            agentName: agent.name,
            runId: outcome.run.id,
            tone:
              outcome.run.status === "completed"
                ? "success"
                : outcome.run.status === "failed"
                  ? "danger"
                  : "warning",
            costMinor: outcome.run.costMinor,
          }),
        );
      }
      const saved = agents.replaceRun(outcome.run, { activity: events });
      if (!saved.ok) {
        return { ok: false, error: saved.error ?? "Could not save the action result." };
      }
      return {
        ok: true,
        run: outcome.run,
        blocked: !outcome.effect.ok,
        error: outcome.effect.ok ? undefined : outcome.effect.blockReason ?? outcome.effect.resultSummary,
      };
    },
    [activity, agents, executeActionOnRun, now],
  );

  const approveRunAction = React.useCallback<AgentController["approveRunAction"]>(
    (runId, actionId) => {
      const run = agents.runs.find((item) => item.id === runId);
      if (!run) return { ok: false, error: "Run no longer exists." };
      const action = run.actions.find((item) => item.id === actionId);
      if (!action) return { ok: false, error: "Action no longer exists." };
      if (agents.scope.isReviewer && !action.clientVisible) {
        return { ok: false, error: "Client reviewers only see shared client-safe review items." };
      }
      if (!agents.scope.canApprove) {
        return { ok: false, error: "You are not an eligible approver for this action." };
      }
      const agent = agents.agents.find((item) => item.id === run.agentId);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const stale = actionIsStale(action, agent, now);
      if (stale) {
        if (!stale.includes("not active")) {
          const expired = expireRunApprovals(run, stale, now);
          agents.replaceRun(expired, {
            activity: [
              activity({
                at: now,
                actor: agents.scope.accountName,
                actorKind: "human",
                kind: "run_blocked",
                label: "Expired stale approval",
                detail: stale,
                agentId: agent.id,
                agentName: agent.name,
                runId: run.id,
                tone: "warning",
              }),
            ],
          });
        }
        return { ok: false, error: stale };
      }
      const decision = approveAction(run, actionId, agents.scope.accountName, { now });
      if (!decision.ok) {
        if (decision.run !== run) agents.replaceRun(decision.run);
        return { ok: false, error: decision.reason, run: decision.run };
      }
      const approvedEvents: Array<Omit<AgentActivityEvent, "id"> & { id?: string }> = [
        activity({
          at: now,
          actor: agents.scope.accountName,
          actorKind: "human",
          kind: "approved",
          label: `Approved · ${action.label}`,
          detail: `${run.title} · ${action.detail}`,
          agentId: agent.id,
          agentName: agent.name,
          runId: run.id,
          tone: "success",
        }),
      ];
      const saved = agents.replaceRun(decision.run, { activity: approvedEvents });
      if (!saved.ok) return { ok: false, error: saved.error };
      return executeApprovedAction(decision.run, actionId);
    },
    [activity, agents, executeApprovedAction, now],
  );

  const rejectRunAction = React.useCallback<AgentController["rejectRunAction"]>(
    (runId, actionId, feedback, requestChanges = false) => {
      const run = agents.runs.find((item) => item.id === runId);
      if (!run) return { ok: false, error: "Run no longer exists." };
      const action = run.actions.find((item) => item.id === actionId);
      if (!action) return { ok: false, error: "Action no longer exists." };
      if (agents.scope.isReviewer && !action.clientVisible) {
        return { ok: false, error: "Client reviewers only see shared client-safe review items." };
      }
      if (!agents.scope.canApprove) {
        return { ok: false, error: "You are not an eligible approver for this action." };
      }
      const agent = agents.agents.find((item) => item.id === run.agentId);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      const decision = rejectAction(run, actionId, agents.scope.accountName, {
        now,
        feedback,
        requestChanges,
      });
      if (!decision.ok) {
        if (decision.run !== run) agents.replaceRun(decision.run);
        return { ok: false, error: decision.reason, run: decision.run };
      }
      const saved = agents.replaceRun(decision.run, {
        activity: [
          activity({
            at: now,
            actor: agents.scope.accountName,
            actorKind: "human",
            kind: requestChanges ? "changes_requested" : "rejected",
            label: `${requestChanges ? "Requested changes" : "Rejected"} · ${action.label}`,
            detail: feedback.trim() || run.title,
            agentId: agent.id,
            agentName: agent.name,
            runId: run.id,
            tone: requestChanges ? "warning" : "danger",
          }),
        ],
      });
      if (!saved.ok) return { ok: false, error: saved.error };
      return { ok: true, run: decision.run };
    },
    [activity, agents, now],
  );

  const handoverRunById = React.useCallback<AgentController["handoverRunById"]>(
    (runId, reason) => {
      const run = agents.runs.find((item) => item.id === runId);
      if (!run) return { ok: false, error: "Run no longer exists." };
      const agent = agents.agents.find((item) => item.id === run.agentId);
      const handed = handoverRun(run, agents.scope.accountName, reason, now);
      const saved = agents.replaceRun(handed, {
        activity: [
          activity({
            at: now,
            actor: agents.scope.accountName,
            actorKind: "human",
            kind: "handoff",
            label: `Took over · ${run.title}`,
            detail: reason,
            agentId: run.agentId,
            agentName: run.agentName ?? agent?.name,
            runId: run.id,
            tone: "info",
          }),
        ],
      });
      return saved.ok ? { ok: true } : { ok: false, error: saved.error };
    },
    [activity, agents, now],
  );

  const retryRunAction = React.useCallback<AgentController["retryRunAction"]>(
    (runId, actionId) => {
      const run = agents.runs.find((item) => item.id === runId);
      if (!run) return { ok: false, error: "Run no longer exists." };
      const action = run.actions.find((item) => item.id === actionId);
      if (!action) return { ok: false, error: "Action no longer exists." };
      if (action.status !== "failed") {
        return { ok: false, error: "Only failed actions can be retried." };
      }
      const agent = agents.agents.find((item) => item.id === run.agentId);
      if (!agent) return { ok: false, error: "Agent no longer exists." };
      if (agent.status !== "active") return { ok: false, error: "Agent must be active to retry." };
      const reset: AgentRun = {
        ...run,
        actions: run.actions.map((item) =>
          item.id === actionId ? { ...item, status: "pending" as const, blockReason: undefined, resultSummary: undefined } : item,
        ),
        error: undefined,
      };
      return executeApprovedAction(reset, actionId);
    },
    [agents, executeApprovedAction],
  );

  return React.useMemo(
    () => ({
      requestRun,
      chatWithAgent: (agentId, text, context, sourceRef, options) => {
        const sessionId = options?.sessionId ?? `session_${agentId}_default`;
        const input: AgentRunInput = {
          instruction: text.trim(),
          trigger: "on_request",
          sourceRef,
          context,
          sourceEventId: undefined,
        };
        if (!input.instruction) return { ok: false, error: "Add a request first." };
        const userMessage = {
          id: `chat_${now}_${Math.random().toString(36).slice(2, 8)}`,
          agentId,
          sessionId,
          role: "user" as const,
          text: input.instruction,
          at: now,
        };
        const result = requestRun(agentId, input);
        if (!result.ok || !result.run) {
          return { ok: false, error: result.error ?? "Could not run the agent." };
        }
        agents.addChatMessage({ ...userMessage, runId: result.run.id });
        const replyText =
          result.run.status === "awaiting_approval"
            ? `${result.run.summary ?? "I prepared this work."} ${result.run.actions.filter((item) => item.requiresApproval && item.status === "pending").length} action${result.run.actions.filter((item) => item.requiresApproval && item.status === "pending").length === 1 ? "" : "s"} need your approval.`
            : result.run.status === "blocked"
              ? result.run.error ?? result.run.outcome ?? "I could not complete this request."
              : result.run.status === "failed"
                ? result.run.error ?? "The run failed. Review the action outcome."
                : result.run.summary ?? result.run.outcome ?? "Done.";
        agents.addChatMessage({
          id: `chat_${now}_${Math.random().toString(36).slice(2, 8)}`,
          agentId,
          sessionId,
          role: "agent",
          text: replyText,
          at: now,
          runId: result.run.id,
          evidence: result.run.evidence.map((item) => item.label),
          outputRefs: result.run.outputs,
          status:
            result.run.status === "awaiting_approval"
              ? "awaiting_approval"
              : result.run.status === "blocked" || result.run.status === "failed"
                ? "blocked"
                : "completed",
        });
        return result;
      },
      approveRunAction,
      rejectRunAction,
      handoverRunById,
      retryRunAction,
    }),
    [
      agents,
      approveRunAction,
      handoverRunById,
      now,
      rejectRunAction,
      requestRun,
      retryRunAction,
    ],
  );
}

export function agentDraftRefForAction(actionId: string, index: number) {
  return stableId("agdel", `${actionId}:${index}`);
}

export function evidenceForScope(
  agent: AgentRecord,
  context: { campaignId?: string; contactId?: string; conversationId?: string; taskId?: string },
): AgentEvidenceRef[] {
  const refs: AgentEvidenceRef[] = [];
  if (context.campaignId) {
    refs.push({
      id: `ev_campaign_${context.campaignId}`,
      label: `Campaign ${context.campaignId}`,
      source: "Linked campaign",
      detail: "Campaign brief, plan and recorded results",
      visibility: agent.scopeKind === "agency_client" ? "client" : "workspace",
    });
  }
  if (context.contactId) {
    refs.push({
      id: `ev_contact_${context.contactId}`,
      label: "Linked contact",
      source: "Contact record",
      detail: "Authorised contact profile and history",
      visibility: agent.scopeKind === "agency_client" ? "client" : "workspace",
    });
  }
  if (context.conversationId) {
    refs.push({
      id: `ev_conversation_${context.conversationId}`,
      label: "Linked conversation",
      source: "Inbox thread",
      detail: "Authorised conversation messages and owner",
      visibility: agent.scopeKind === "agency_client" ? "client" : "workspace",
    });
  }
  return refs;
}
