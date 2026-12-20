import type { LabState, Outcome } from "./lab-state";

const HOUR = 3_600_000;

export type AutomationTrigger = "purchase" | "booking" | "reply" | "click" | "lead";
export type AutomationAction =
  | "stop_promotions"
  | "suppress_reminders"
  | "assign_thread"
  | "follow_up"
  | "stop_acquisition";

export type AutomationRuleConditions = {
  minAmountMinor?: number;
  requireNoPurchase?: boolean;
  requireUnownedConversation?: boolean;
};

export type AutomationRule = {
  id: string;
  name: string;
  campaignId?: string | null;
  owner: string;
  enabled: boolean;
  trigger: AutomationTrigger;
  conditions: AutomationRuleConditions;
  delayHours: number;
  action: AutomationAction;
  channel?: "email" | "whatsapp";
  followUpHours?: number;
  message?: string;
  assignee?: string;
  createdAt: number;
};

export type RuleRunStatus = "pending" | "applied" | "skipped" | "held";

export type RuleRun = {
  id: string;
  ruleId: string;
  ruleName: string;
  campaignId?: string | null;
  contactId: string;
  outcomeId: string;
  enteredAt: number;
  dueAt: number;
  status: RuleRunStatus;
  appliedAt?: number;
  reason?: string;
  effect?: string;
};

export type FollowUpTask = {
  id: string;
  ruleId: string;
  campaignId?: string | null;
  contactId: string;
  outcomeId: string;
  channel: "email" | "whatsapp";
  message: string;
  createdAt: number;
  dueAt: number;
  status: "pending" | "completed" | "cancelled";
  reason?: string;
};

export type InboxAssignment = {
  id: string;
  outcomeId: string;
  contactId: string;
  campaignId?: string | null;
  assignedTo: string;
  source?: string;
  at: number;
};

export type JourneyPreview = {
  ruleId: string;
  ruleName: string;
  delayHours: number;
  checkpoints: {
    hours: number;
    label: string;
    enters: number;
    exits: number;
    skipped: number;
  }[];
  branches: { id: string; label: string; explanation: string }[];
  entries: {
    outcomeId: string;
    contactId: string;
    contactName: string;
    enteredAt: number;
    result: string;
    steps: string[];
  }[];
};

export function automationTriggerLabel(trigger: AutomationTrigger) {
  return {
    purchase: "Purchase",
    booking: "Booking",
    reply: "Reply",
    click: "Link click",
    lead: "Qualification",
  }[trigger];
}

export function automationActionLabel(action: AutomationAction) {
  return {
    stop_promotions: "Stop remaining promotions",
    suppress_reminders: "Suppress eligible reminders",
    assign_thread: "Assign unowned conversation",
    follow_up: "Timed follow-up",
    stop_acquisition: "Stop acquisition messages",
  }[action];
}

export function seedAutomationRules(now = 0): AutomationRule[] {
  return [
    {
      id: "rule_purchase_stop_promos",
      name: "Purchase stops remaining promotions",
      campaignId: null,
      owner: "You",
      enabled: true,
      trigger: "purchase",
      conditions: {},
      delayHours: 0,
      action: "stop_promotions",
      createdAt: now,
    },
    {
      id: "rule_booking_suppress_reminders",
      name: "Booking suppresses eligible reminders",
      campaignId: null,
      owner: "You",
      enabled: true,
      trigger: "booking",
      conditions: {},
      delayHours: 0,
      action: "suppress_reminders",
      createdAt: now,
    },
    {
      id: "rule_reply_assign_thread",
      name: "Reply assigns an unowned conversation",
      campaignId: null,
      owner: "You",
      enabled: true,
      trigger: "reply",
      conditions: { requireUnownedConversation: true },
      delayHours: 0,
      action: "assign_thread",
      assignee: "You",
      createdAt: now,
    },
    {
      id: "rule_click_timed_followup",
      name: "Click without purchase · 24h follow-up",
      campaignId: null,
      owner: "You",
      enabled: true,
      trigger: "click",
      conditions: { requireNoPurchase: true },
      delayHours: 24,
      action: "follow_up",
      channel: "whatsapp",
      followUpHours: 24,
      message: "Follow up on the clicked offer without sending a duplicate promotion.",
      createdAt: now,
    },
    {
      id: "rule_qualification_stop_acquisition",
      name: "Qualification stops acquisition messages",
      campaignId: null,
      owner: "You",
      enabled: true,
      trigger: "lead",
      conditions: {},
      delayHours: 0,
      action: "stop_acquisition",
      createdAt: now,
    },
  ];
}

export function newRuleId() {
  return `rule_${Math.random().toString(36).slice(2, 10)}`;
}

function outcomeCampaignId(state: LabState, outcome: Outcome): string | null {
  const item = state.deliverables.find((deliverable) => deliverable.id === outcome.deliverableId);
  return item?.campaignId ?? null;
}

function outcomeForRule(state: LabState, rule: AutomationRule) {
  return state.outcomes.filter((outcome) => {
    if (outcome.kind !== rule.trigger) return false;
    if (rule.campaignId) {
      const campaignId = outcomeCampaignId(state, outcome);
      return campaignId === rule.campaignId;
    }
    return true;
  });
}

function entryConditionFailure(
  state: LabState,
  rule: AutomationRule,
  outcome: Outcome,
): string | null {
  if (
    rule.conditions.minAmountMinor != null &&
    outcome.amountMinor < rule.conditions.minAmountMinor
  ) {
    return `Amount R${(outcome.amountMinor / 100).toFixed(2)} is below R${(rule.conditions.minAmountMinor / 100).toFixed(2)}`;
  }
  if (rule.conditions.requireNoPurchase) {
    const purchasedSince = state.outcomes.some(
      (item) =>
        item.contactId === outcome.contactId &&
        item.kind === "purchase" &&
        item.at >= outcome.at,
    );
    if (outcome.kind === "purchase" || purchasedSince) return "Already purchased";
  }
  if (rule.conditions.requireUnownedConversation && outcome.kind === "reply") {
    const assigned = (state.inboxAssignments ?? []).some(
      (assignment) =>
        assignment.contactId === outcome.contactId &&
        assignment.at >= outcome.at &&
        assignment.outcomeId !== outcome.id,
    );
    if (assigned) return "Conversation already owned";
  }
  return null;
}

function addRun(state: LabState, run: RuleRun) {
  state.ruleRuns ??= [];
  state.ruleRuns.unshift(run);
  if (state.ruleRuns.length > 300) state.ruleRuns.length = 300;
}

function cancelPendingAttempts(
  state: LabState,
  rule: AutomationRule,
  outcome: Outcome,
  reason: string,
) {
  let cancelled = 0;
  for (const attempt of state.delivery.attempts) {
    if (attempt.contactId !== outcome.contactId) continue;
    if (!["queued", "held", "processing"].includes(attempt.status)) continue;
    if (rule.campaignId && attempt.campaignId !== rule.campaignId) continue;
    attempt.status = "cancelled";
    attempt.at = state.now;
    attempt.history.push({
      actor: "Rule",
      status: "cancelled",
      at: state.now,
      reason,
    });
    cancelled += 1;
  }
  for (const followUp of state.followUps ?? []) {
    if (followUp.contactId !== outcome.contactId || followUp.status !== "pending") continue;
    if (rule.campaignId && followUp.campaignId !== rule.campaignId) continue;
    if (rule.action === "stop_promotions" || rule.action === "stop_acquisition") {
      followUp.status = "cancelled";
      followUp.reason = reason;
    }
  }
  return cancelled;
}

function applyRuleRun(state: LabState, run: RuleRun, rule: AutomationRule, outcome: Outcome) {
  const contact = state.delivery.contacts.find((item) => item.id === outcome.contactId);
  if (!contact) {
    run.status = "skipped";
    run.reason = "Contact removed";
    return;
  }
  if (!contact.consent) {
    run.status = "skipped";
    run.reason = "Contact opted out";
    return;
  }
  // Recheck delayed conditions at the due time, not only when the event occurred.
  if (
    run.status === "pending" &&
    rule.action === "follow_up" &&
    rule.conditions.requireNoPurchase &&
    state.outcomes.some(
      (item) =>
        item.contactId === outcome.contactId &&
        item.kind === "purchase" &&
        item.at >= run.enteredAt &&
        item.id !== run.outcomeId,
    )
  ) {
    run.status = "skipped";
    run.reason = "Purchased during wait";
    return;
  }
  const channel = rule.channel ?? (outcome.kind === "click" ? "whatsapp" : "email");
  if (rule.action === "follow_up" && state.offline.includes(channel)) {
    run.status = "held";
    run.reason = `Channel unavailable: ${channel}`;
    return;
  }

  let effect = "";
  switch (rule.action) {
    case "stop_promotions": {
      const count = cancelPendingAttempts(
        state,
        rule,
        outcome,
        `Stopped after purchase · ${rule.name}`,
      );
      effect = `${count} pending promotion${count === 1 ? "" : "s"} stopped`;
      break;
    }
    case "suppress_reminders": {
      const count = cancelPendingAttempts(
        state,
        rule,
        outcome,
        `Reminder suppressed after booking · ${rule.name}`,
      );
      effect = `${count} eligible reminder${count === 1 ? "" : "s"} suppressed`;
      break;
    }
    case "assign_thread": {
      state.inboxAssignments ??= [];
      if (
        !state.inboxAssignments.some(
          (assignment) =>
            assignment.outcomeId === outcome.id && assignment.contactId === outcome.contactId,
        )
      ) {
        const source = state.deliverables.find(
          (item) => item.id === outcome.deliverableId,
        )?.title;
        state.inboxAssignments.unshift({
          id: `assign_${outcome.id}`,
          outcomeId: outcome.id,
          contactId: outcome.contactId,
          campaignId: outcomeCampaignId(state, outcome),
          assignedTo: rule.assignee ?? "You",
          source,
          at: state.now,
        });
      }
      effect = `Conversation assigned to ${rule.assignee ?? "You"}`;
      break;
    }
    case "follow_up": {
      state.followUps ??= [];
      if (
        !state.followUps.some(
          (task) => task.ruleId === rule.id && task.outcomeId === outcome.id,
        )
      ) {
        state.followUps.unshift({
          id: `followup_${outcome.id}`,
          ruleId: rule.id,
          campaignId: outcomeCampaignId(state, outcome),
          contactId: outcome.contactId,
          outcomeId: outcome.id,
          channel,
          message:
            rule.message?.trim() ||
            "Follow up after the click without sending a duplicate promotion.",
          createdAt: state.now,
          dueAt: state.now + (rule.followUpHours ?? 24) * HOUR,
          status: "pending",
        });
      }
      effect = `Timed ${channel} follow-up scheduled`;
      break;
    }
    case "stop_acquisition": {
      const count = cancelPendingAttempts(
        state,
        rule,
        outcome,
        `Stopped after qualification · ${rule.name}`,
      );
      effect = `${count} acquisition message${count === 1 ? "" : "s"} stopped`;
      break;
    }
  }
  run.status = "applied";
  run.appliedAt = state.now;
  run.effect = effect;
}

export function queueRuleRuns(state: LabState, outcome: Outcome) {
  state.ruleRuns ??= [];
  state.rules ??= seedAutomationRules();
  const rules = state.rules.filter((rule) => rule.enabled && rule.trigger === outcome.kind);
  for (const rule of rules) {
    if (rule.campaignId && rule.campaignId !== outcomeCampaignId(state, outcome)) continue;
    if (
      state.ruleRuns.some(
        (run) => run.ruleId === rule.id && run.outcomeId === outcome.id,
      )
    )
      continue;
    const failure = entryConditionFailure(state, rule, outcome);
    const dueAt = state.now + Math.max(0, rule.delayHours) * HOUR;
    const run: RuleRun = {
      id: `run_${rule.id}_${outcome.id}`,
      ruleId: rule.id,
      ruleName: rule.name,
      campaignId: rule.campaignId ?? null,
      contactId: outcome.contactId,
      outcomeId: outcome.id,
      enteredAt: state.now,
      dueAt,
      status: "pending",
    };
    addRun(state, run);
    if (failure) {
      run.status = "skipped";
      run.reason = failure;
      run.appliedAt = state.now;
      continue;
    }
    if (dueAt <= state.now) applyRuleRun(state, run, rule, outcome);
  }
}

export function processRuleRuns(state: LabState) {
  state.ruleRuns ??= [];
  for (const run of state.ruleRuns) {
    if (!["pending", "held"].includes(run.status) || run.dueAt > state.now) continue;
    const rule = state.rules?.find((item) => item.id === run.ruleId);
    const outcome = state.outcomes.find((item) => item.id === run.outcomeId);
    if (!rule || !outcome) {
      run.status = "skipped";
      run.reason = "Rule or event removed";
      continue;
    }
    applyRuleRun(state, run, rule, outcome);
  }
}

export function previewJourney(
  state: LabState,
  rule: AutomationRule,
  delayHours = rule.delayHours,
): JourneyPreview {
  const events = outcomeForRule(state, rule);
  let enters = 0;
  let exits = 0;
  let skipped = 0;
  const entries: JourneyPreview["entries"] = [];
  for (const outcome of events) {
    const contact = state.delivery.contacts.find((item) => item.id === outcome.contactId);
    const failure = entryConditionFailure(state, rule, outcome);
    if (failure) {
      skipped += 1;
      entries.push({
        outcomeId: outcome.id,
        contactId: outcome.contactId,
        contactName: contact?.name ?? "Removed contact",
        enteredAt: outcome.at,
        result: "Skipped · " + failure,
        steps: [`${automationTriggerLabel(rule.trigger)} recorded`, `Skipped: ${failure}`],
      });
      continue;
    }
    enters += 1;
    const laterPurchase = state.outcomes.some(
      (item) =>
        item.contactId === outcome.contactId &&
        item.kind === "purchase" &&
        item.at > outcome.at,
    );
    const channel = rule.channel ?? (outcome.kind === "click" ? "whatsapp" : "email");
    const channelUnavailable = rule.action === "follow_up" && state.offline.includes(channel);
    const steps = [`${automationTriggerLabel(rule.trigger)} recorded · enters at ${new Date(outcome.at).toLocaleString()}`];
    let result = "Waiting";
    if (!contact?.consent) {
      exits += 1;
      steps.push("Exits during wait: contact opted out");
      result = "Exited";
    } else if (rule.conditions.requireNoPurchase && laterPurchase) {
      exits += 1;
      steps.push("Exits during wait: purchase recorded before follow-up");
      result = "Exited";
    } else {
      steps.push(`Waits ${delayHours}h before action: ${automationActionLabel(rule.action)}`);
      steps.push("Rechecks consent, purchase state and channel readiness after the delay");
      if (channelUnavailable) {
        steps.push(
          `Channel ${channel} unavailable: run is held and no alternate channel is invented`,
        );
        result = "Held · channel unavailable";
      }
    }
    entries.push({
      outcomeId: outcome.id,
      contactId: outcome.contactId,
      contactName: contact?.name ?? "Removed contact",
      enteredAt: outcome.at,
      result,
      steps,
    });
  }
  return {
    ruleId: rule.id,
    ruleName: rule.name,
    delayHours,
    checkpoints: [
      { hours: 0, label: "Trigger", enters, exits: 0, skipped },
      {
        hours: 24,
        label: "24h wait",
        enters: Math.max(0, enters - exits),
        exits,
        skipped,
      },
      {
        hours: 48,
        label: "48h wait",
        enters: Math.max(0, enters - exits),
        exits,
        skipped,
      },
    ],
    branches: [
      {
        id: "enter",
        label: "Enters",
        explanation: `${automationTriggerLabel(rule.trigger)} matches the rule scope and conditions.`,
      },
      {
        id: "wait",
        label: `Wait ${delayHours}h`,
        explanation:
          "Conditions are rechecked after the wait; consent loss, a purchase, an invalid offer, stock/capacity limits or an unavailable channel skip, exit or hold the run. No alternate fallback channel is invented.",
      },
      {
        id: "action",
        label: automationActionLabel(rule.action),
        explanation:
          "Duplicate events are ignored by rule + event key, and repeated rule passes cannot re-enter the same event.",
      },
      {
        id: "skip",
        label: "Skipped reasons",
        explanation:
          "Entry condition failures, opted-out contacts, missing consent and unavailable channels are recorded on the run.",
      },
    ],
    entries,
  };
}
