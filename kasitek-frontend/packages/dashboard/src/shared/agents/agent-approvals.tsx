import * as React from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { Button } from "@kasitek-labs/ui/button";
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import { useMarketingStore } from "@/shared/marketing/marketing-store";
import { AlertTriangle, Check, Clock3, FileText, Send, X } from "@/shared/icons";

import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import { pendingApprovals } from "./selectors";
import { ActionStatusPill, AgentAvatar, AiTeamPill } from "./components";
import { contentStudioPath } from "./routes";
import type { AgentRun, AgentRunAction } from "./types";

function actionAudience(action: AgentRunAction) {
  const payload = action.payload;
  if (!payload) return "No external recipients";
  if (payload.drafts?.length) {
    return `${payload.drafts.length} editable drafts · ${payload.drafts[0].channelLabel}`;
  }
  if (payload.reply?.recipient || payload.reply?.conversationId) {
    return payload.reply.recipient
      ? `Recipient · ${payload.reply.recipient}`
      : "Linked inbox conversation";
  }
  if (payload.task) return `Task owner · ${payload.task.linkedTo ?? "Workspace owner"}`;
  if (payload.publication) {
    return `Publishing queue · ${payload.publication.title ?? "approved content"}`;
  }
  if (payload.lead) return `Contact · ${payload.lead.contactName ?? "lead"}`;
  if (payload.monitor) {
    return `Alert escalation · ${payload.monitor.escalation ?? "Campaign owner"}`;
  }
  if (payload.booking) {
    return `Simulated booking · ${payload.booking.contactName ?? "customer"}`;
  }
  return "Workspace records";
}

function actionCostLabel(action: AgentRunAction) {
  if (action.kind === "publish_content" || action.kind === "schedule_content") return "R0.25 simulated";
  if (action.kind === "send_reply") return "R0.20 simulated";
  if (action.kind === "book_appointment") return "R0.20 simulated";
  return "R0.15 simulated";
}

function actionChanges(action: AgentRunAction) {
  const payload = action.payload;
  if (payload?.drafts?.length) {
    return payload.drafts.map((draft) => `${draft.title} · ${draft.channelLabel} · due ${draft.scheduledDate}`);
  }
  if (payload?.reply?.text) return [`Send exact reply: “${payload.reply.text}”`];
  if (payload?.task) return [`Create task: ${payload.task.title} · due ${payload.task.dueLabel}`];
  if (payload?.publication) {
    return [`Queue ${payload.publication.title ?? "the exact approved version"} once after Content Studio approval`];
  }
  if (payload?.lead) {
    return [`Qualify ${payload.lead.contactName ?? "lead"} as ${payload.lead.stage ?? "Needs follow-up"}`];
  }
  if (payload?.monitor) {
    return [
      `Watch ${payload.monitor.metric ?? "cost per qualified lead"} above R${((payload.monitor.thresholdMinor ?? 5000) / 100).toFixed(2)}`,
    ];
  }
  if (payload?.booking) {
    return [`Hold ${payload.booking.serviceName ?? "booking"} · ${payload.booking.slot ?? "next slot"}`];
  }
  return [action.detail];
}

function expiryLabel(action: AgentRunAction) {
  if (!action.expiresAt) return "No expiry";
  return new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(action.expiresAt);
}

function ApprovalCard({
  run,
  action,
  agentName,
  agentTone,
  clientSafe,
}: {
  run: AgentRun;
  action: AgentRunAction;
  agentName: string;
  agentTone: string;
  clientSafe?: boolean;
}) {
  const store = useAgentsStore();
  const controller = useAgentController();
  const { prompt, confirm } = useConfirmationDialog();
  const canApprove =
    store.scope.canApprove && (!store.scope.isReviewer || Boolean(action.clientVisible));
  const changes = actionChanges(action);

  async function approve() {
    if (
      !(await confirm({
        title: `Approve ${action.label}?`,
        description: `${run.title} · ${changes[0]}${changes.length > 1 ? ` (+${changes.length - 1} more)` : ""} · ${actionAudience(action)}`,
        confirmLabel: "Approve",
      }))
    )
      return;
    const result = controller.approveRunAction(run.id, action.id);
    if (!result.ok) {
      toast.error(result.error ?? "Could not approve the action.");
      return;
    }
    if (result.blocked) {
      toast.warning(result.error ?? "Approved, but execution is blocked.");
    } else {
      toast.success(`Approved · ${action.label}`);
    }
  }

  async function reject(requestChanges: boolean) {
    const feedback = await prompt({
      title: requestChanges ? "Request changes" : "Reject action",
      description: `${run.title} · ${action.label}`,
      label: requestChanges ? "What should change?" : "Feedback",
      multiline: true,
      confirmLabel: requestChanges ? "Request changes" : "Reject",
      placeholder: requestChanges ? "Explain what needs revising…" : "Optional feedback…",
    });
    if (feedback === null) return;
    if (requestChanges && !feedback.trim()) {
      toast.error("Add feedback before requesting changes.");
      return;
    }
    const result = controller.rejectRunAction(run.id, action.id, feedback.trim(), requestChanges);
    if (!result.ok) {
      toast.error(result.error ?? "Could not update the action.");
      return;
    }
    toast.success(requestChanges ? "Changes requested." : "Action rejected.");
  }

  return (
    <article
      className="agent-action-block is-pending"
      data-run-id={run.id}
      data-action-id={action.id}
      aria-label={`Approval · ${action.label}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-2.5">
          <AgentAvatar name={agentName} tone={agentTone} size="sm" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-foreground">{action.label}</h3>
              <AiTeamPill>{agentName}</AiTeamPill>
              {action.clientVisible || clientSafe ? <LabPill tone="info">Client-safe</LabPill> : null}
              <LabPill tone="warning">Needs approval</LabPill>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">{run.title} · {action.detail}</p>
          </div>
        </div>
        <LabPill tone="neutral">{actionCostLabel(action)}</LabPill>
      </div>

      <dl className="grid gap-2 text-xs sm:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-[var(--lab-line)] p-2">
          <dt className="text-[11px] text-muted-foreground">Affected records &amp; exact changes</dt>
          <dd className="mt-1 space-y-1 text-foreground">
            {changes.map((change) => (
              <span className="block" key={change}>
                {change}
              </span>
            ))}
          </dd>
        </div>
        <div className="min-w-0 rounded-lg border border-[var(--lab-line)] p-2">
          <dt className="text-[11px] text-muted-foreground">Recipients &amp; authorization</dt>
          <dd className="mt-1 space-y-1 text-foreground">
            <span className="block">{actionAudience(action)}</span>
            <span className="block text-muted-foreground">
              Requested by {run.requester} · owner {run.owner}
            </span>
            <span className="flex items-center gap-1 text-muted-foreground">
              <Clock3 className="size-3" /> Expires {expiryLabel(action)}
            </span>
          </dd>
        </div>
      </dl>

      {action.kind === "publish_content" || action.kind === "schedule_content" ? (
        <p className="rounded-md border border-[var(--lab-line)] bg-secondary/30 px-2.5 py-2 text-[11px] text-muted-foreground">
          Publishing checks the exact approved version, connected destinations and expiry. It
          queues once and never approves hidden dependent actions.
        </p>
      ) : null}

      {run.sourceRef?.href ? (
        <Link to={run.sourceRef.href} className="text-xs font-medium text-primary hover:underline">
          Open linked {run.sourceRef.kind} →
        </Link>
      ) : null}

      {canApprove ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={() => void approve()}>
            <Check className="size-3.5" />
            Approve
          </Button>
          <Button size="sm" variant="outline" onClick={() => void reject(false)}>
            <X className="size-3.5" />
            Reject
          </Button>
          <Button size="sm" variant="outline" onClick={() => void reject(true)}>
            Request changes
          </Button>
        </div>
      ) : (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <AlertTriangle className="size-3.5" />
          Waiting for an eligible approver. Agents cannot approve themselves.
        </p>
      )}
    </article>
  );
}

export function ApprovalsPanel({ agentId }: { agentId?: string }) {
  const store = useAgentsStore();
  const marketing = useMarketingStore();
  const contentHref = contentStudioPath(store.scope);
  const pending = pendingApprovals(store.runs, store.agents, store.scope).filter(
    (item) => !agentId || item.run.agentId === agentId,
  );
  const sharedContent = marketing.deliverables
    .filter(
      (item) =>
        Boolean(item.sourceAgent) &&
        (!agentId || item.sourceAgent?.agentId === agentId) &&
        ["needs_review", "changes_requested"].includes(item.status),
    )
    .sort((left, right) => Number(right.status === "needs_review") - Number(left.status === "needs_review"));
  const resolved = store.runs
    .flatMap((run) =>
      run.actions
        .filter((action) => action.decidedAt && ["approved", "rejected", "changes_requested", "executed", "blocked"].includes(action.status))
        .map((action) => ({ run, action })),
    )
    .filter(({ run }) => !agentId || run.agentId === agentId)
    .sort((left, right) => (right.action.decidedAt ?? 0) - (left.action.decidedAt ?? 0))
    .slice(0, 8);

  return (
    <div className="lab-section-stack">
      <div className="lab-glass-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground">
            Approvals ({pending.length})
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Review affected records, exact changes and recipients before approving.
          </p>
        </div>
        {store.scope.isReviewer ? <LabPill tone="info">Shared review items only</LabPill> : null}
      </div>

      {pending.length ? (
        <div className="grid gap-3">
          {pending.map(({ run, action, agent }) => (
            <ApprovalCard
              key={action.id}
              run={run}
              action={action}
              agentName={agent?.name ?? run.agentName}
              agentTone={agent?.tone ?? "amber"}
              clientSafe={action.clientVisible}
            />
          ))}
        </div>
      ) : (
        <div className="lab-glass-card text-sm text-muted-foreground">
          No agent actions are waiting for approval.
        </div>
      )}

      {sharedContent.length ? (
        <section className="lab-glass-card space-y-3" aria-label="Content awaiting review">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Content awaiting review ({sharedContent.length})
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Agent drafts are approved in Content Studio against the exact version.
              </p>
            </div>
            <Link
              to={`${contentHref}?view=reviews`}
              className="text-xs font-medium text-primary hover:underline"
            >
              Open review queue →
            </Link>
          </div>
          <div className="divide-y">
            {sharedContent.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="text-foreground">{item.title}</strong>
                    <LabPill tone={item.status === "needs_review" ? "warning" : "danger"}>
                      {item.status === "needs_review" ? "Needs review" : "Changes requested"}
                    </LabPill>
                    {item.sourceAgent ? (
                      <LabPill tone="info">AI · {item.sourceAgent.agentName}</LabPill>
                    ) : null}
                  </span>
                  <span className="mt-0.5 block text-muted-foreground">
                    {item.channelLabel} · v{item.version} · due {item.scheduledDayLabel}
                  </span>
                </span>
                <Button size="sm" variant="outline" asChild>
                  <Link to={`${contentHref}?view=reviews&item=${encodeURIComponent(item.id)}`}>
                    <FileText className="size-3.5" />
                    Review exact version
                  </Link>
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {resolved.length ? (
        <details className="lab-glass-card">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            Recently decided ({resolved.length})
          </summary>
          <div className="mt-3 space-y-2">
            {resolved.map(({ run, action }) => (
              <div
                key={`${run.id}:${action.id}`}
                className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-[var(--lab-line)] p-2.5 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-foreground">{action.label}</strong>
                    <ActionStatusPill status={action.status} />
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {run.agentName} · {action.decidedBy ?? "System"} · {action.feedback || action.resultSummary || action.detail}
                  </p>
                </div>
                <Link
                  to={`${store.scope.product === "agency" && store.scope.clientId ? `/agency/clients/${store.scope.clientId}/agents` : store.scope.product === "agency" ? "/agency/agents" : "/growth/agents"}/${encodeURIComponent(run.agentId)}?tab=activity`}
                  className="text-primary hover:underline"
                >
                  Open run →
                </Link>
              </div>
            ))}
          </div>
        </details>
      ) : null}

      {!pending.length && !sharedContent.length && store.scope.isReviewer ? (
        <p className="lab-glass-card flex items-center gap-2 text-xs text-muted-foreground">
          <Send className="size-3.5" /> Shared review items will appear here when an agent prepares
          client work for approval.
        </p>
      ) : null}
    </div>
  );
}
