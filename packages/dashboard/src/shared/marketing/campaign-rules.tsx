import * as React from "react";
import { toast } from "sonner";
import { Button } from "@kasitek-labs/ui/button";
import { Checkbox } from "@kasitek-labs/ui/checkbox";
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
import { useConfirmationDialog } from "@kasitek-labs/ui/confirmation-provider";
import { LabPill } from "@/shared/components/lab-page";
import {
  automationActionLabel,
  automationTriggerLabel,
  newRuleId,
  seedAutomationRules,
  type AutomationAction,
  type AutomationRule,
  type AutomationTrigger,
} from "./automation";
import { JourneyPreview } from "./campaign-journey";
import { wallTime } from "./delivery-engine";
import { useMarketingStore } from "./marketing-store";
import type { MarketingCampaign } from "./marketing-types";

const TRIGGERS: AutomationTrigger[] = ["purchase", "booking", "reply", "click", "lead"];
const ACTIONS: AutomationAction[] = [
  "stop_promotions",
  "suppress_reminders",
  "assign_thread",
  "follow_up",
  "stop_acquisition",
];

const PRESETS = seedAutomationRules(0);

const fieldClass =
  "h-9 min-w-0 w-full rounded-md border bg-background px-2.5 text-sm font-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40";

const EMPTY_SELECT_VALUE = "__empty__";

function fieldLabel(text: string) {
  return <span className="text-xs font-medium text-foreground">{text}</span>;
}

function conditionSummary(rule: AutomationRule) {
  const parts: string[] = [];
  if (rule.conditions.minAmountMinor != null)
    parts.push("Minimum R" + (rule.conditions.minAmountMinor / 100).toFixed(2));
  if (rule.conditions.requireNoPurchase) parts.push("No purchase since event");
  if (rule.conditions.requireUnownedConversation) parts.push("Unowned conversation");
  return parts.length ? parts.join(" · ") : "No extra conditions";
}

function blankRule(owner = "You"): AutomationRule {
  return {
    id: newRuleId(),
    name: "",
    campaignId: null,
    owner,
    enabled: true,
    trigger: "purchase",
    conditions: {},
    delayHours: 0,
    action: "stop_promotions",
    createdAt: 0,
  };
}

function timeLabel(at: number, zone: string) {
  return wallTime(at, zone).replace("T", " ");
}

export function CampaignRules({
  campaign,
  zone,
  canEdit,
}: {
  campaign: MarketingCampaign;
  zone: string;
  canEdit: boolean;
}) {
  const { confirm } = useConfirmationDialog();
  const { state, mutate, now } = useMarketingStore();
  const [draft, setDraft] = React.useState<AutomationRule>();
  const [error, setError] = React.useState("");
  const [expandedRuleId, setExpandedRuleId] = React.useState<string>();

  const rules = state.rules.filter(
    (rule) => !rule.campaignId || rule.campaignId === campaign.id,
  );
  const ruleIds = new Set(rules.map((rule) => rule.id));
  const campaignOutcomeIds = new Set(
    state.outcomes
      .filter(
        (outcome) =>
          state.deliverables.find((item) => item.id === outcome.deliverableId)?.campaignId ===
          campaign.id,
      )
      .map((outcome) => outcome.id),
  );
  const runs = state.ruleRuns
    .filter(
      (run) =>
        ruleIds.has(run.ruleId) &&
        (run.campaignId === campaign.id || campaignOutcomeIds.has(run.outcomeId)),
    )
    .slice()
    .sort((a, b) => b.enteredAt - a.enteredAt);
  const runCounts = {
    applied: runs.filter((run) => run.status === "applied").length,
    skipped: runs.filter((run) => run.status === "skipped").length,
    held: runs.filter((run) => run.status === "held").length,
    pending: runs.filter((run) => run.status === "pending").length,
  };
  const followUps = state.followUps.filter(
    (followUp) =>
      followUp.campaignId === campaign.id ||
      (ruleIds.has(followUp.ruleId) && campaignOutcomeIds.has(followUp.outcomeId)),
  );
  const assignments = state.inboxAssignments.filter(
    (assignment) =>
      assignment.campaignId === campaign.id || campaignOutcomeIds.has(assignment.outcomeId),
  );

  function openEditor(rule: AutomationRule) {
    setDraft(structuredClone(rule));
    setError("");
  }

  function openPreset(preset: AutomationRule) {
    openEditor({
      ...structuredClone(preset),
      id: newRuleId(),
      campaignId: null,
      createdAt: 0,
    });
  }

  function patch(fields: Partial<AutomationRule>) {
    setDraft((current) => (current ? { ...current, ...fields } : current));
    setError("");
  }

  function patchCondition(fields: Partial<AutomationRule["conditions"]>) {
    setDraft((current) =>
      current
        ? { ...current, conditions: { ...current.conditions, ...fields } }
        : current,
    );
    setError("");
  }

  function save() {
    if (!draft) return;
    if (!draft.name.trim()) return setError("Enter a rule name.");
    if (!draft.owner.trim()) return setError("Enter an owner.");
    if (!Number.isInteger(draft.delayHours) || draft.delayHours < 0)
      return setError("Enter whole delay hours of 0 or more.");
    if (
      draft.conditions.minAmountMinor != null &&
      (!Number.isFinite(draft.conditions.minAmountMinor) ||
        draft.conditions.minAmountMinor < 0)
    )
      return setError("Enter a minimum amount of zero or more.");
    if (
      draft.action === "follow_up" &&
      (!Number.isInteger(draft.followUpHours ?? 24) || (draft.followUpHours ?? 24) < 1)
    )
      return setError("Enter follow-up hours of 1 or more.");
    const ok = mutate(
      state.rules.some((rule) => rule.id === draft.id)
        ? "Updated rule · " + draft.name.trim()
        : "Created rule · " + draft.name.trim(),
      (d) => {
        if (!["owner", "editor"].includes(d.actor))
          throw Error("Editing access required.");
        const existingIndex = d.rules.findIndex((rule) => rule.id === draft.id);
        const cleaned: AutomationRule = {
          ...draft,
          name: draft.name.trim(),
          owner: draft.owner.trim(),
          campaignId: draft.campaignId || null,
          conditions: {
            ...(draft.conditions.minAmountMinor != null
              ? { minAmountMinor: draft.conditions.minAmountMinor }
              : {}),
            ...(draft.conditions.requireNoPurchase ? { requireNoPurchase: true } : {}),
            ...(draft.conditions.requireUnownedConversation
              ? { requireUnownedConversation: true }
              : {}),
          },
          followUpHours:
            draft.action === "follow_up" ? draft.followUpHours ?? 24 : draft.followUpHours,
          channel:
            draft.action === "follow_up" ? draft.channel ?? "whatsapp" : draft.channel,
          createdAt:
            existingIndex >= 0 ? d.rules[existingIndex].createdAt : d.now,
        };
        if (existingIndex >= 0) d.rules[existingIndex] = cleaned;
        else d.rules.unshift(cleaned);
      },
    );
    if (ok) {
      setDraft(undefined);
      toast.success("Rule saved");
    }
  }

  function toggleRule(rule: AutomationRule) {
    mutate(
      (rule.enabled ? "Paused rule · " : "Resumed rule · ") + rule.name,
      (d) => {
        if (!["owner", "editor"].includes(d.actor))
          throw Error("Editing access required.");
        const row = d.rules.find((item) => item.id === rule.id);
        if (!row) throw Error("Rule unavailable.");
        row.enabled = !row.enabled;
      },
    );
  }

  async function removeRule(rule: AutomationRule) {
    if (
      !(await confirm({
        title: "Delete rule?",
        description: `${rule.name} · Existing run history stays in the log.`,
        confirmLabel: "Delete",
        variant: "destructive",
      }))
    )
      return;
    if (
      mutate("Deleted rule · " + rule.name, (d) => {
        if (!["owner", "editor"].includes(d.actor))
          throw Error("Editing access required.");
        d.rules = d.rules.filter((item) => item.id !== rule.id);
      })
    )
      toast.success("Rule deleted");
  }

  return (
    <div className="lab-section-stack">
      <section className="lab-glass-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-foreground">Rules</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Respond to customer events across the workspace or this campaign.
            </p>
          </div>
          {canEdit && (
            <Button size="sm" onClick={() => openEditor(blankRule())}>
              New rule
            </Button>
          )}
        </div>
        {canEdit && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">Start from preset</div>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <Button
                  key={preset.id}
                  size="sm"
                  variant="outline"
                  onClick={() => openPreset(preset)}
                >
                  {preset.name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="lab-section divide-y">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 className="text-sm font-semibold">Campaign and workspace rules</h2>
          <span className="text-xs text-muted-foreground">
            {rules.length} rule{rules.length === 1 ? "" : "s"}
          </span>
        </div>
        {rules.length ? (
          rules.map((rule) => {
            const expanded = expandedRuleId === rule.id;
            return (
              <div key={rule.id} className="space-y-3 p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="break-words text-foreground">{rule.name}</strong>
                      <LabPill tone={rule.enabled ? "success" : "neutral"}>
                        {rule.enabled ? "Enabled" : "Paused"}
                      </LabPill>
                      <LabPill tone="info">
                        {rule.campaignId === campaign.id ? "This campaign" : "Workspace"}
                      </LabPill>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {automationTriggerLabel(rule.trigger)} → {automationActionLabel(rule.action)}
                      {rule.delayHours ? ` · wait ${rule.delayHours}h` : " · immediate"} ·{" "}
                      {conditionSummary(rule)} · Owner {rule.owner}
                    </p>
                    {rule.action === "follow_up" ? (
                      <p className="text-xs text-muted-foreground">
                        {rule.channel ?? "whatsapp"} follow-up due after{" "}
                        {rule.followUpHours ?? 24}h
                        {rule.message ? ` · ${rule.message}` : ""}
                      </p>
                    ) : null}
                    {rule.action === "assign_thread" ? (
                      <p className="text-xs text-muted-foreground">
                        Assign to {rule.assignee ?? "You"}
                      </p>
                    ) : null}
                  </div>
                  {canEdit && (
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setExpandedRuleId(expanded ? undefined : rule.id)}
                      >
                        {expanded ? "Hide preview" : "Preview"}
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => openEditor(rule)}>
                        Edit
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => toggleRule(rule)}>
                        {rule.enabled ? "Pause" : "Resume"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive"
                        onClick={() => void removeRule(rule)}
                      >
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
                {expanded ? (
                  <div className="rounded-lg border bg-secondary/15 p-3">
                    <JourneyPreview rule={rule} zone={zone} />
                  </div>
                ) : null}
              </div>
            );
          })
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            No rules yet. Start from a preset or create a rule.
          </p>
        )}
      </section>

      <section className="lab-section divide-y">
        <div className="space-y-2 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Rule run history</h2>
            <div className="flex flex-wrap gap-1.5">
              <LabPill tone="success">{runCounts.applied} applied</LabPill>
              <LabPill tone="warning">{runCounts.skipped} skipped</LabPill>
              <LabPill tone="danger">{runCounts.held} held</LabPill>
              <LabPill tone="info">{runCounts.pending} pending</LabPill>
            </div>
          </div>
          <p className="text-xs text-muted-foreground">
            Events are recorded in Simulation. Delayed runs are rechecked when their wait ends.
          </p>
        </div>
        {runs.length ? (
          <div className="divide-y">
            {runs.map((run) => {
              const contact = state.delivery.contacts.find(
                (item) => item.id === run.contactId,
              );
              const outcome = state.outcomes.find((item) => item.id === run.outcomeId);
              return (
                <div key={run.id} className="space-y-1 p-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong className="break-words text-sm text-foreground">
                      {run.ruleName} · {contact?.name ?? "Removed contact"}
                    </strong>
                    <LabPill
                      tone={
                        run.status === "applied"
                          ? "success"
                          : run.status === "skipped"
                            ? "warning"
                            : run.status === "held"
                              ? "danger"
                              : "info"
                      }
                    >
                      {run.status}
                    </LabPill>
                  </div>
                  <div className="text-muted-foreground">
                    Entered {timeLabel(run.enteredAt, zone)} · Due {timeLabel(run.dueAt, zone)}
                    {run.appliedAt ? ` · Applied ${timeLabel(run.appliedAt, zone)}` : ""}
                    {outcome ? ` · ${outcome.kind}` : ""}
                    {run.reason ? ` · ${run.reason}` : ""}
                    {run.effect ? ` · ${run.effect}` : ""}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">
            No runs for this campaign yet.
          </p>
        )}
      </section>

      <section className="lab-section divide-y">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 className="text-sm font-semibold">Follow-ups and conversation handoffs</h2>
          <span className="text-xs text-muted-foreground">
            {followUps.length} follow-up{followUps.length === 1 ? "" : "s"} ·{" "}
            {assignments.length} assignment{assignments.length === 1 ? "" : "s"}
          </span>
        </div>
        {followUps.map((followUp) => {
          const contact = state.delivery.contacts.find(
            (item) => item.id === followUp.contactId,
          );
          const rule = state.rules.find((item) => item.id === followUp.ruleId);
          return (
            <div key={followUp.id} className="space-y-1 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-foreground">
                  Follow-up · {contact?.name ?? "Removed contact"}
                </strong>
                <LabPill
                  tone={
                    followUp.status === "completed"
                      ? "success"
                      : followUp.status === "cancelled"
                        ? "neutral"
                        : "info"
                  }
                >
                  {followUp.status}
                </LabPill>
              </div>
              <div className="text-muted-foreground">
                {rule?.name ?? "Rule"} · {followUp.channel} · due{" "}
                {timeLabel(followUp.dueAt, zone)}
                {followUp.reason ? ` · ${followUp.reason}` : ""}
              </div>
              <p className="break-words text-muted-foreground">{followUp.message}</p>
            </div>
          );
        })}
        {assignments.map((assignment) => {
          const contact = state.delivery.contacts.find(
            (item) => item.id === assignment.contactId,
          );
          return (
            <div key={assignment.id} className="space-y-1 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm text-foreground">
                  Conversation · {contact?.name ?? "Removed contact"}
                </strong>
                <LabPill tone="info">Assigned to {assignment.assignedTo}</LabPill>
              </div>
              <div className="text-muted-foreground">
                {assignment.source ? `${assignment.source} · ` : ""}
                {timeLabel(assignment.at, zone)}
              </div>
            </div>
          );
        })}
        {!followUps.length && !assignments.length ? (
          <p className="p-4 text-sm text-muted-foreground">
            No follow-ups or handoffs yet.
          </p>
        ) : null}
      </section>

      {draft && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setDraft(undefined);
          }}
        >
          <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>
                {state.rules.some((rule) => rule.id === draft.id) ? "Edit rule" : "New rule"}
              </DialogTitle>
              <DialogDescription>{campaign.name}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1.5 sm:col-span-2">
                {fieldLabel("Name")}
                <Input
                  value={draft.name}
                  onChange={(event) => patch({ name: event.target.value })}
                />
              </label>
              <label className="grid gap-1.5">
                {fieldLabel("Scope")}
                <Select
                  value={draft.campaignId ?? EMPTY_SELECT_VALUE}
                  onValueChange={(value) =>
                    patch({ campaignId: value === EMPTY_SELECT_VALUE ? null : value })
                  }
                >
                  <SelectTrigger aria-label="Scope" className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={EMPTY_SELECT_VALUE}>Workspace</SelectItem>
                    <SelectItem value={campaign.id}>
                      This campaign · {campaign.name}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1.5">
                {fieldLabel("Owner")}
                <Input
                  value={draft.owner}
                  onChange={(event) => patch({ owner: event.target.value })}
                />
              </label>
              <label className="grid gap-1.5">
                {fieldLabel("Trigger")}
                <Select
                  value={draft.trigger}
                  onValueChange={(value) =>
                    patch({ trigger: value as AutomationTrigger })
                  }
                >
                  <SelectTrigger aria-label="Trigger" className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TRIGGERS.map((trigger) => (
                      <SelectItem key={trigger} value={trigger}>
                        {automationTriggerLabel(trigger)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1.5">
                {fieldLabel("Action")}
                <Select
                  value={draft.action}
                  onValueChange={(value) => patch({ action: value as AutomationAction })}
                >
                  <SelectTrigger aria-label="Action" className={fieldClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ACTIONS.map((action) => (
                      <SelectItem key={action} value={action}>
                        {automationActionLabel(action)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="grid gap-1.5">
                {fieldLabel("Delay hours")}
                <Input
                  type="number"
                  min={0}
                  step={1}
                  value={draft.delayHours}
                  onChange={(event) =>
                    patch({ delayHours: event.target.valueAsNumber || 0 })
                  }
                />
              </label>
              <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-foreground">
                <Checkbox
                  checked={draft.enabled}
                  onCheckedChange={(checked) => patch({ enabled: checked === true })}
                />
                Enabled
              </label>

              <fieldset className="grid gap-2 rounded-lg border p-3 sm:col-span-2">
                <legend className="px-1 text-xs font-semibold text-foreground">Conditions</legend>
                <label className="grid gap-1.5 sm:max-w-xs">
                  {fieldLabel("Minimum purchase amount (ZAR)")}
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="No minimum"
                    value={
                      draft.conditions.minAmountMinor != null
                        ? draft.conditions.minAmountMinor / 100
                        : ""
                    }
                    onChange={(event) =>
                      patchCondition({
                        minAmountMinor:
                          event.target.value === ""
                            ? undefined
                            : Math.round((event.target.valueAsNumber || 0) * 100),
                      })
                    }
                  />
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <Checkbox
                    checked={!!draft.conditions.requireNoPurchase}
                    onCheckedChange={(checked) =>
                      patchCondition({ requireNoPurchase: checked === true })
                    }
                  />
                  Require no purchase since the event
                </label>
                <label className="flex items-center gap-2 text-xs text-foreground">
                  <Checkbox
                    checked={!!draft.conditions.requireUnownedConversation}
                    onCheckedChange={(checked) =>
                      patchCondition({
                        requireUnownedConversation: checked === true,
                      })
                    }
                  />
                  Only assign unowned conversations
                </label>
              </fieldset>

              {draft.action === "follow_up" && (
                <fieldset className="grid gap-3 rounded-lg border p-3 sm:col-span-2 sm:grid-cols-2">
                  <legend className="px-1 text-xs font-semibold text-foreground">
                    Follow-up
                  </legend>
                  <label className="grid gap-1.5">
                    {fieldLabel("Channel")}
                    <Select
                      value={draft.channel ?? "whatsapp"}
                      onValueChange={(value) =>
                        patch({ channel: value as "email" | "whatsapp" })
                      }
                    >
                      <SelectTrigger aria-label="Channel" className={fieldClass}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="whatsapp">WhatsApp</SelectItem>
                        <SelectItem value="email">Email</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  <label className="grid gap-1.5">
                    {fieldLabel("Follow-up due after hours")}
                    <Input
                      type="number"
                      min={1}
                      step={1}
                      value={draft.followUpHours ?? 24}
                      onChange={(event) =>
                        patch({ followUpHours: event.target.valueAsNumber || 24 })
                      }
                    />
                  </label>
                  <label className="grid gap-1.5 sm:col-span-2">
                    {fieldLabel("Message")}
                    <Input
                      value={draft.message ?? ""}
                      onChange={(event) => patch({ message: event.target.value })}
                    />
                  </label>
                </fieldset>
              )}

              {draft.action === "assign_thread" && (
                <label className="grid gap-1.5 sm:col-span-2">
                  {fieldLabel("Assignee")}
                  <Input
                    value={draft.assignee ?? "You"}
                    onChange={(event) => patch({ assignee: event.target.value })}
                  />
                </label>
              )}

              <div className="rounded-lg border bg-secondary/15 p-3 sm:col-span-2">
                <div className="mb-2 text-xs font-semibold text-foreground">
                  Journey preview
                </div>
                <JourneyPreview rule={draft} zone={zone} />
              </div>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setDraft(undefined)}>
                Cancel
              </Button>
              <Button onClick={save}>Save rule</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
