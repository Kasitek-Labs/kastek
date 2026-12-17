import * as React from "react";
import { Link } from "react-router";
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
import { LabPill } from "@/shared/components/lab-page";
import { AlertTriangle, Bot, ChevronRight, Sparkles } from "@/shared/icons";

import { useAgentController } from "./agent-controller";
import { useAgentsStore } from "./agents-store";
import { AgentAvatar, AiTeamPill, RunOutputList, RunStatusPill } from "./components";
import { agentDetailPath, agentNewPath } from "./routes";
import type { AgentRun } from "./types";

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-xs text-foreground outline-none focus-visible:border-ring";

export type StartedAgentInfo = {
  agentId: string;
  agentName: string;
  runId: string;
  title: string;
  status: AgentRun["status"];
};

function NoActiveAgents({ onClose }: { onClose: () => void }) {
  const store = useAgentsStore();
  return (
    <div className="space-y-3 rounded-lg border border-[var(--lab-line)] p-3 text-xs text-muted-foreground">
      <p className="flex items-start gap-2">
        <Bot className="mt-0.5 size-4 shrink-0" />
        No active agents in {store.scope.label}. Existing manual work stays available; create and
        activate an agent first to delegate this record.
      </p>
      <div className="flex flex-wrap gap-2">
        {store.scope.canCreate && !store.scope.isReviewer ? (
          <Button size="sm" variant="outline" asChild>
            <Link to={agentNewPath(store.scope)} onClick={onClose}>
              Create agent
            </Link>
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </div>
  );
}

export function ContactAgentDialog({
  open,
  onOpenChange,
  contact,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: { id: string; name: string };
  onStarted?: (info: StartedAgentInfo) => void;
}) {
  const store = useAgentsStore();
  const controller = useAgentController();
  const activeAgents = store.agents.filter((agent) => agent.status === "active");
  const [agentId, setAgentId] = React.useState("");
  const [mode, setMode] = React.useState<"qualify" | "checkin">("qualify");
  const [error, setError] = React.useState("");

  React.useEffect(() => {
    if (!open) return;
    setAgentId((current) =>
      activeAgents.some((agent) => agent.id === current)
        ? current
        : activeAgents[0]?.id ?? "",
    );
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeAgents.length]);

  function submit() {
    const agent = activeAgents.find((item) => item.id === agentId);
    if (!agent) {
      setError("Choose an active agent first.");
      return;
    }
    const instruction =
      mode === "qualify"
        ? `Qualify ${contact.name} as a lead. Create one follow-up task and a qualification note.`
        : `Draft a retention check-in reply for ${contact.name} and create a task.`;
    const result = controller.requestRun(agent.id, {
      instruction,
      trigger: "assignment",
      title: mode === "qualify" ? `Qualify ${contact.name}` : `Check in with ${contact.name}`,
      sourceEventId: `contact:${contact.id}:${mode}:${agent.id}`,
      sourceRef: {
        kind: "contact",
        id: contact.id,
        label: contact.name,
        href: `/growth/contacts?contact=${encodeURIComponent(contact.id)}`,
      },
      context: { contactId: contact.id, workspaceName: store.scope.label },
    });
    if (!result.ok || !result.run) {
      setError(result.error ?? "Could not start the agent request.");
      return;
    }
    if (result.duplicate) {
      toast.info("This contact request was already prepared for that agent.");
    } else {
      toast.success(
        result.run.status === "awaiting_approval"
          ? `${agent.name} prepared work for approval.`
          : `${agent.name} updated this contact request.`,
      );
    }
    onStarted?.({
      agentId: agent.id,
      agentName: agent.name,
      runId: result.run.id,
      title: result.run.title,
      status: result.run.status,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assign agent · {contact.name}</DialogTitle>
          <DialogDescription>
            Qualification and check-in work links back to this contact. No duplicate contact is
            created.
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
                aria-label="Contact agent"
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
                aria-label="Contact agent work"
              >
                <option value="qualify">Qualify lead &amp; prepare follow-up</option>
                <option value="checkin">Draft retention check-in</option>
              </select>
            </label>
            <p className="rounded-lg border border-[var(--lab-line)] bg-secondary/25 p-2.5 text-[11px] text-muted-foreground">
              Repeating the same request for this contact reuses the existing run. Suggested
              messages and record updates remain approval-gated.
            </p>
            {error ? (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <NoActiveAgents onClose={() => onOpenChange(false)} />
        )}
        {activeAgents.length ? (
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Assign agent</Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function BookingAgentDialog({
  open,
  onOpenChange,
  context,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  context: {
    bookingId?: string;
    contactName?: string;
    serviceName?: string;
    eventKey?: string;
  };
  onStarted?: (info: StartedAgentInfo) => void;
}) {
  const store = useAgentsStore();
  const controller = useAgentController();
  const activeAgents = store.agents.filter((agent) => agent.status === "active");
  const [agentId, setAgentId] = React.useState("");
  const [mode, setMode] = React.useState<"availability" | "reminder" | "confirm">("availability");
  const [error, setError] = React.useState("");
  const customer = context.contactName || "the customer";
  const service = context.serviceName || "the requested service";

  React.useEffect(() => {
    if (!open) return;
    setAgentId((current) =>
      activeAgents.some((agent) => agent.id === current)
        ? current
        : activeAgents[0]?.id ?? "",
    );
    setError("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeAgents.length]);

  function submit() {
    const agent = activeAgents.find((item) => item.id === agentId);
    if (!agent) {
      setError("Choose an active agent first.");
      return;
    }
    const instruction =
      mode === "availability"
        ? `Check availability for ${service} for ${customer} and prepare a booking proposal; confirm a slot if available.`
        : mode === "reminder"
          ? `Prepare a reminder for ${customer}'s ${service} booking and create a task.`
          : `Confirm a booking slot for ${service} for ${customer} and create a task.`;
    const recordId =
      context.bookingId ??
      context.eventKey ??
      `${customer}:${service}:${mode}`.toLowerCase().replace(/\s+/g, "-");
    const result = controller.requestRun(agent.id, {
      instruction,
      trigger: "assignment",
      title:
        mode === "availability"
          ? `Check availability · ${customer}`
          : mode === "reminder"
            ? `Reminder · ${customer}`
            : `Confirm booking · ${customer}`,
      sourceEventId: `booking:${recordId}:${mode}:${agent.id}`,
      sourceRef: context.bookingId
        ? {
            kind: "booking",
            id: context.bookingId,
            label: `${customer} · ${service}`,
            href: `/growth/bookings?booking=${encodeURIComponent(context.bookingId)}`,
          }
        : {
            kind: "contact",
            label: `${customer} · ${service}`,
            href: "/growth/bookings",
          },
      context: { workspaceName: store.scope.label },
    });
    if (!result.ok || !result.run) {
      setError(result.error ?? "Could not start the agent request.");
      return;
    }
    if (result.duplicate) {
      toast.info("This booking request was already prepared for that agent.");
    } else if (result.run.status === "awaiting_approval") {
      toast.success(`${agent.name} prepared an approval-gated booking action.`);
    } else if (result.run.status === "blocked") {
      toast.warning(result.run.error ?? "Booking run blocked.");
    } else {
      toast.success(`${agent.name} checked availability.`);
    }
    onStarted?.({
      agentId: agent.id,
      agentName: agent.name,
      runId: result.run.id,
      title: result.run.title,
      status: result.run.status,
    });
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Check with agent · {context.serviceName ?? "Bookings"}</DialogTitle>
          <DialogDescription>
            Availability, reminders and booking confirmations stay linked to the original booking
            record. Confirmations require approval and capacity is rechecked before reserving.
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
                aria-label="Booking agent"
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
                aria-label="Booking agent work"
              >
                <option value="availability">Check availability &amp; propose slot</option>
                <option value="confirm">Prepare confirmation (approval required)</option>
                <option value="reminder">Prepare reminder &amp; task</option>
              </select>
            </label>
            <p className="rounded-lg border border-[var(--lab-line)] bg-secondary/25 p-2.5 text-[11px] text-muted-foreground">
              No duplicate reservation is created. If capacity reaches zero, a competing booking
              action is blocked until capacity reopens.
            </p>
            {error ? (
              <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {error}
              </p>
            ) : null}
          </div>
        ) : (
          <NoActiveAgents onClose={() => onOpenChange(false)} />
        )}
        {activeAgents.length ? (
          <DialogFooter>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Check with agent</Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

export function LinkedAgentRuns({
  sourceKind,
  sourceId,
  emptyLabel = "No linked agent work yet.",
}: {
  sourceKind: NonNullable<AgentRun["sourceRef"]>["kind"];
  sourceId: string;
  emptyLabel?: string;
}) {
  const store = useAgentsStore();
  const runs = store.runs
    .filter(
      (run) => run.sourceRef?.kind === sourceKind && run.sourceRef?.id === sourceId,
    )
    .sort((left, right) => right.createdAt - left.createdAt);
  if (!runs.length) {
    return <p className="text-xs text-muted-foreground">{emptyLabel}</p>;
  }
  return (
    <div className="space-y-2">
      {runs.slice(0, 6).map((run) => {
        const agent = store.agents.find((item) => item.id === run.agentId);
        return (
          <div key={run.id} className="rounded-lg border border-[var(--lab-line)] p-2.5 text-xs">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <AgentAvatar
                  name={agent?.name ?? run.agentName}
                  initials={agent?.initials}
                  tone={agent?.tone ?? "slate"}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <strong className="text-foreground">{run.title}</strong>
                    <AiTeamPill>{agent?.name ?? run.agentName}</AiTeamPill>
                    <RunStatusPill status={run.status} />
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {run.outcome ?? run.summary ?? run.instruction}
                  </p>
                </div>
              </div>
              <Link
                to={`${agentDetailPath(store.scope, run.agentId)}?tab=activity&run=${encodeURIComponent(run.id)}`}
                className="inline-flex shrink-0 items-center gap-1 font-medium text-primary hover:underline"
              >
                Open run
                <ChevronRight className="size-3.5" />
              </Link>
            </div>
            <RunOutputList outputs={run.outputs.slice(0, 3)} />
          </div>
        );
      })}
    </div>
  );
}

export function AgentLinkedBadge() {
  return (
    <LabPill tone="info">
      <Sparkles className="size-3" /> Agent linked
    </LabPill>
  );
}
