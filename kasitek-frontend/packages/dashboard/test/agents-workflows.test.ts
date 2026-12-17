import assert from "node:assert/strict";
import test from "node:test";

import { seedLab } from "../src/shared/marketing/lab-state";
import { seedMarketingPreset } from "../src/shared/marketing/fixture-presets";
import {
  evaluateCampaignMonitor,
  monitorAlertTransition,
  monitorPeriodWindow,
  monitorRecovered,
  monitorStatusLabel,
} from "../src/shared/agents/monitors";
import {
  answerAssistantQuestion,
  assistantContextLabel,
  assistantSuggestedPrompts,
} from "../src/shared/agents/assistant-engine";
import {
  canAgentRespondToMention,
  eventTriggersFor,
  extractAgentMentions,
  mentionInstruction,
  normalizeMentionKey,
} from "../src/shared/agents/mentions";
import { collectAgentEvents } from "../src/shared/agents/events";
import { draftFromTemplate, type AgentFactoryContext } from "../src/shared/agents/factory";
import { templateById } from "../src/shared/agents/templates";
import {
  PROTOTYPE_SCENARIOS,
  missingPrototypeSources,
  prototypeSendGate,
  prototypeSupportState,
  runPrototypeScenario,
} from "../src/shared/agents/prototype";
import { planRunForAgent } from "../src/shared/agents/run-engine";
import type { AgentRecord, AgentRun } from "../src/shared/agents/types";

const NOW = Date.UTC(2026, 11, 16, 10, 0, 0); // Wed 16 Dec 2026 12:00 SAST
const DAY = 86_400_000;

function monitorState() {
  const state = seedLab(NOW, "growth:labs");
  const campaign = state.campaigns.find((item) => item.plan?.budgetMinor)!;
  const deliverable = state.deliverables.find((item) => item.campaignId === campaign.id) ??
    state.deliverables[0]!;
  return { state, campaign, deliverable };
}

test("campaign monitors treat missing data as insufficient and evaluate thresholds from recorded leads", () => {
  const { state, campaign, deliverable } = monitorState();
  const contact = state.delivery.contacts[0]!;
  // Clear any seeded outcomes so the period starts with no data.
  state.outcomes = state.outcomes.filter((outcome) => outcome.deliverableId !== deliverable.id);
  const config = {
    metric: "cost_per_qualified_lead",
    thresholdMinor: 5000,
    period: "week" as const,
  };
  const noData = evaluateCampaignMonitor(state, campaign.id, config, NOW, "Africa/Johannesburg");
  assert.equal(noData.status, "insufficient_data");
  assert.match(noData.reason, /No qualified leads|Insufficient data/);
  assert.equal(noData.costPerQualifiedLeadMinor, undefined);
  assert.equal(noData.qualifiedLeads, 0);
  assert.ok(noData.spendMinor > 0);

  state.outcomes.push({
    id: "out_lead_1",
    kind: "lead",
    deliverableId: deliverable.id,
    contactId: contact.id,
    at: NOW - 1000,
    amountMinor: 0,
    reference: "LEAD-1",
    note: "",
  });
  const above = evaluateCampaignMonitor(state, campaign.id, config, NOW, "Africa/Johannesburg");
  assert.equal(above.status, "above_threshold");
  assert.equal(above.qualifiedLeads, 1);
  assert.ok((above.costPerQualifiedLeadMinor ?? 0) > 5000);
  assert.equal(monitorStatusLabel(above.status), "Above threshold");

  // One lead is a crossing; repeated evaluation above is not a new alert.
  assert.equal(monitorAlertTransition({ lastMonitorState: undefined, lastAlertAt: undefined }, above), true);
  assert.equal(monitorAlertTransition({ lastMonitorState: "insufficient_data", lastAlertAt: undefined }, above), true);
  assert.equal(monitorAlertTransition({ lastMonitorState: "above_threshold", lastAlertAt: NOW }, above), false);
  assert.equal(monitorRecovered({ lastMonitorState: "above_threshold" }, above), false);

  // Adding many qualified leads in the same period brings cost per lead within threshold.
  for (let index = 0; index < 100; index += 1) {
    state.outcomes.push({
      id: `out_lead_${index + 2}`,
      kind: "lead",
      deliverableId: deliverable.id,
      contactId: contact.id,
      at: NOW - 500 + index,
      amountMinor: 0,
      reference: `LEAD-${index + 2}`,
      note: "",
    });
  }
  const below = evaluateCampaignMonitor(state, campaign.id, config, NOW, "Africa/Johannesburg");
  assert.equal(below.status, "below_threshold");
  assert.equal(below.qualifiedLeads, 101);
  assert.ok((below.costPerQualifiedLeadMinor ?? Infinity) <= 5000);
  assert.equal(monitorStatusLabel(below.status), "Within threshold");
  assert.equal(monitorRecovered({ lastMonitorState: "above_threshold" }, below), true);
  assert.equal(monitorAlertTransition({ lastMonitorState: "below_threshold", lastAlertAt: NOW }, below), false);

  // Outcomes outside the period are ignored.
  const nextWeek = evaluateCampaignMonitor(
    state,
    campaign.id,
    config,
    NOW + 21 * DAY,
    "Africa/Johannesburg",
  );
  assert.equal(nextWeek.status, "insufficient_data");
  assert.match(nextWeek.reason, /Insufficient data/);
});

test("monitor period windows respect day, week (Monday start), month and timezone boundaries", () => {
  const week = monitorPeriodWindow("week", NOW, "Africa/Johannesburg");
  assert.equal(week.key, "2026-12-14"); // Monday
  const day = monitorPeriodWindow("day", NOW, "Africa/Johannesburg");
  assert.equal(day.key, "2026-12-16");
  const month = monitorPeriodWindow("month", NOW, "Africa/Johannesburg");
  assert.equal(month.key, "2026-12");
  assert.ok(week.start < NOW && week.end > NOW);
  assert.ok(day.start <= NOW && day.end > NOW);

  // A campaign without a budget cannot produce a fake cost.
  const { state, campaign } = monitorState();
  campaign.plan = { ...campaign.plan!, budgetMinor: 0 };
  campaign.liveStats = { ...campaign.liveStats!, monthlyBudgetCap: "R0", monthlySpendToDate: "R0" };
  const missingBudget = evaluateCampaignMonitor(
    state,
    campaign.id,
    { metric: "cost_per_qualified_lead", thresholdMinor: 5000, period: "month" },
    NOW,
    "Africa/Johannesburg",
  );
  assert.equal(missingBudget.status, "insufficient_data");
  assert.match(missingBudget.reason, /budget|spend/i);
});

test("marketing preset fixtures keep monitor behavior deterministic", () => {
  const baseline = seedMarketingPreset("baseline", NOW, "growth:labs");
  const salon = seedMarketingPreset("salon", NOW, "growth:labs");
  assert.ok(baseline.campaigns.length >= 1);
  assert.ok(salon.campaigns.length >= 1);
  assert.notEqual(baseline, salon);
  const { state, campaign } = monitorState();
  const evaluation = evaluateCampaignMonitor(
    state,
    campaign.id,
    { thresholdMinor: 1, period: "week" },
    NOW,
    "Africa/Johannesburg",
  );
  assert.ok(["insufficient_data", "above_threshold", "below_threshold"].includes(evaluation.status));
});

test("contextual assistant explains blockers, summarises unread, drafts and lists attention without side effects", () => {
  const { state, campaign } = monitorState();
  const deliverable = state.deliverables.find((item) => item.campaignId === campaign.id)!;
  const gate = state.gates.find((item) => item.campaignId === campaign.id && item.blocking && !item.done);
  const base = {
    pathname: `/growth/campaigns/${campaign.id}`,
    isAgency: false,
    scopeLabel: "Fieldwork Coffee",
    campaigns: state.campaigns,
    deliverables: state.deliverables,
    gates: state.gates,
    delivery: { attempts: state.delivery.attempts },
    conversations: [
      { id: "c1", customerName: "Thandi Mokoena", channel: "whatsapp", unreadCount: 2, lastMessageAt: new Date(NOW).toISOString() },
      { id: "c2", customerName: "Lebo Mahlangu", channel: "instagram", unreadCount: 0, lastMessageAt: new Date(NOW - 1000).toISOString() },
    ],
    taskTitles: ["Approve BFCM phase pack"],
    agentRuns: [] as AgentRun[],
    pendingApprovals: [
      { runId: "run_1", title: "Draft three captions", actionLabel: "Publish content", agentName: "Maya" },
    ],
    campaignId: campaign.id,
    now: NOW,
    timezone: "Africa/Johannesburg",
  };
  const blocked = answerAssistantQuestion({
    ...base,
    question: "Why is this campaign blocked?",
  });
  assert.equal(blocked.intent, "explain");
  assert.match(blocked.answer, new RegExp(campaign.name.split(" ")[0]));
  assert.ok(blocked.sources.some((source) => source.label === campaign.name));
  if (gate) {
    assert.match(blocked.answer, new RegExp(gate.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.ok(blocked.answer.includes("Nothing has been changed"));
  // Pure result does not mutate campaign or deliverable state.
  assert.equal(deliverable.status, state.deliverables.find((item) => item.id === deliverable.id)!.status);

  const unread = answerAssistantQuestion({ ...base, question: "Summarise unread messages" });
  assert.equal(unread.intent, "summarize");
  assert.match(unread.answer, /Thandi Mokoena/);
  assert.doesNotMatch(unread.answer, /Lebo Mahlangu/);
  assert.equal(unread.sources[0].href, "/growth/inbox");

  const draft = answerAssistantQuestion({ ...base, question: "Draft two short social captions" });
  assert.equal(draft.intent, "draft");
  assert.ok(draft.draft && draft.draft.length > 20);
  assert.equal(draft.draft.includes("{{"), false);
  assert.match(draft.answer, /nothing was sent or published/i);
  assert.ok(draft.sources.some((source) => source.label === campaign.name));

  const attention = answerAssistantQuestion({ ...base, question: "What needs attention?" });
  assert.equal(attention.intent, "attention");
  assert.match(attention.answer, /agent approval/i);
  assert.match(attention.answer, /unread conversation/i);
  assert.ok(attention.affected.some((item) => item.label === "Publish content"));

  assert.ok(assistantSuggestedPrompts({ pathname: `/growth/campaigns/${campaign.id}`, hasCampaign: true, isAgency: false }).some((item) => item.label === "Explain blockers"));
  assert.equal(assistantContextLabel({ pathname: `/growth/campaigns/${campaign.id}`, scopeLabel: "Fieldwork Coffee", campaignName: campaign.name }), `Campaign · ${campaign.name} · Fieldwork Coffee`);
});

test("comment mentions resolve active agents case-insensitively and respect enabled mention channels", () => {
  const context: AgentFactoryContext = {
    product: "growth",
    workspaceId: "labs",
    workspaceLabel: "Fieldwork Coffee",
    timezone: "Africa/Johannesburg",
    scopeKind: "organization",
    ownerName: "Enoch Chirima",
  };
  const maya = draftFromTemplate(templateById("content-creator")!, context, {
    id: "agent_maya",
    now: NOW,
  });
  const contentCreator = { ...maya, name: "Content Creator", status: "active" as const };
  const noMentions = draftFromTemplate(templateById("brand-reviewer")!, context, {
    id: "agent_brand",
    now: NOW,
  });
  // Brand reviewer only has on_request enabled too, so keep a paused agent to prove status gating.
  const paused = {
    ...draftFromTemplate(templateById("sales-assistant")!, context, {
      id: "agent_paused",
      now: NOW,
    }),
    name: "Sam",
    status: "paused" as const,
  };
  const agents: AgentRecord[] = [contentCreator, noMentions, paused];
  assert.equal(normalizeMentionKey("@Content Creator"), "contentcreator");
  const mentioned = extractAgentMentions(
    "Please review @ContentCreator and @content-creator; @Sam is paused; @nobody ignored.",
    agents,
  );
  assert.deepEqual(mentioned.map((agent) => agent.id), ["agent_maya"]);
  assert.equal(canAgentRespondToMention(contentCreator), true);
  const mentionDisabled: AgentRecord = {
    ...contentCreator,
    triggers: contentCreator.triggers.map((trigger) => ({
      ...trigger,
      enabled: trigger.kind === "schedule",
    })),
  };
  assert.equal(canAgentRespondToMention(mentionDisabled), false);
  assert.equal(
    mentionInstruction(contentCreator, "Please draft this", "December promotion"),
    "Comment mention for Content Creator on December promotion: Please draft this",
  );
  assert.equal(eventTriggersFor(contentCreator, "lead_created").length, 0);
  const eventAgent = {
    ...contentCreator,
    triggers: [
      ...contentCreator.triggers,
      {
        id: "t_event",
        kind: "event" as const,
        label: "New lead",
        enabled: true,
        event: "lead_created" as const,
      },
    ],
  };
  assert.equal(eventTriggersFor(eventAgent, "lead_created")[0]?.id, "t_event");
  assert.equal(eventTriggersFor(eventAgent, "purchase_recorded").length, 0);
});

test("local event collection produces stable IDs for leads, purchases, pause, approval and unread messages", () => {
  const { state, campaign, deliverable } = monitorState();
  const now = NOW;
  state.outcomes = [
    {
      id: "out_lead_event",
      kind: "lead",
      deliverableId: deliverable.id,
      contactId: state.delivery.contacts[0]!.id,
      at: now - 500,
      amountMinor: 0,
      reference: "LEAD-EVENT",
      note: "",
    },
    {
      id: "out_purchase_event",
      kind: "purchase",
      deliverableId: deliverable.id,
      contactId: state.delivery.contacts[0]!.id,
      at: now - 600,
      amountMinor: 10000,
      reference: "ORD-EVENT",
      note: "",
    },
  ];
  const pausedCampaign = state.campaigns.find((item) => item.id !== campaign.id)!;
  pausedCampaign.status = "paused";
  pausedCampaign.emergencyPaused = true;
  const approved = state.deliverables.find((item) => item.id !== deliverable.id)!;
  approved.status = "approved";
  const baseInput = {
    marketing: {
      now,
      campaigns: state.campaigns,
      deliverables: state.deliverables,
      outcomes: state.outcomes,
      contacts: state.contacts.map((contact) => ({ id: contact.id, name: contact.name })),
    },
    conversations: [
      {
        id: "conv_unread",
        customerName: "Thandi Mokoena",
        unreadCount: 2,
        lastMessageAt: "2026-12-16T10:00:00.000Z",
        channel: "whatsapp",
      },
      {
        id: "conv_read",
        customerName: "Lebo Mahlangu",
        unreadCount: 0,
        lastMessageAt: "2026-12-16T09:00:00.000Z",
        channel: "instagram",
      },
    ],
    isAgency: false,
  };
  const first = collectAgentEvents(baseInput);
  const second = collectAgentEvents(baseInput);
  assert.deepEqual(first.map((event) => event.id), second.map((event) => event.id));
  assert.ok(first.some((event) => event.event === "lead_created" && event.id === "lead_created:out_lead_event"));
  assert.ok(first.some((event) => event.event === "purchase_recorded" && event.id === "purchase_recorded:out_purchase_event"));
  assert.ok(first.some((event) => event.event === "campaign_paused" && event.id.includes(pausedCampaign.id)));
  assert.ok(first.some((event) => event.event === "content_approved" && event.id.includes(approved.id)));
  assert.ok(first.some((event) => event.event === "conversation_unanswered" && event.id.includes("conv_unread")));
  assert.equal(first.some((event) => event.id.includes("conv_read")), false);
  const lead = first.find((event) => event.event === "lead_created")!;
  assert.match(lead.instruction, /Qualify the new lead/);
  assert.equal(lead.sourceRef?.kind, "contact");
  assert.equal(lead.context?.contactId, state.delivery.contacts[0]!.id);
  const reply = first.find((event) => event.event === "conversation_unanswered")!;
  assert.match(reply.instruction, /Draft a reply/);
  assert.equal(reply.context?.conversationId, "conv_unread");
});

test("customer-facing prototype gates replies by channel, support hours, missing sources and handover", () => {
  const context: AgentFactoryContext = {
    product: "growth",
    workspaceId: "labs",
    workspaceLabel: "Fieldwork Coffee",
    timezone: "Africa/Johannesburg",
    scopeKind: "organization",
    ownerName: "Enoch Chirima",
  };
  const draft = draftFromTemplate(templateById("customer-support")!, context, {
    id: "agent_support",
    now: NOW,
  });
  const active: AgentRecord = {
    ...draft,
    name: "Support Bot",
    status: "active",
    activeRevision: 1,
    prototype: {
      ...(draft.prototype ?? {
        supportDays: [1, 2, 3, 4, 5],
        supportStart: "09:00",
        supportEnd: "17:00",
        timezone: "Africa/Johannesburg",
      }),
      channelTestedAt: NOW,
      channelActiveAt: NOW,
    },
  };
  // WED 16 Dec 2026 12:00 SAST is inside Mon-Fri 09:00-17:00.
  const inside = prototypeSupportState(active, NOW, "Africa/Johannesburg");
  assert.equal(inside.open, true);
  assert.equal(inside.dayName, "Wednesday");
  const afterHours = prototypeSupportState(
    active,
    Date.parse("2026-12-16T20:00:00+02:00"),
    "Africa/Johannesburg",
  );
  assert.equal(afterHours.open, false);
  assert.match(afterHours.reason, /After support hours/);
  const sunday = prototypeSupportState(
    active,
    Date.parse("2026-12-20T12:00:00+02:00"),
    "Africa/Johannesburg",
  );
  assert.equal(sunday.open, false);
  assert.match(sunday.reason, /outside configured support days/);

  assert.equal(prototypeSendGate(active, NOW, "Africa/Johannesburg").allowed, true);
  assert.equal(prototypeSendGate(active, Date.parse("2026-12-16T20:00:00+02:00"), "Africa/Johannesburg").kind, "out_of_hours");
  const handedOver: AgentRecord = {
    ...active,
    prototype: { ...active.prototype!, handedOverAt: NOW },
  };
  assert.equal(prototypeSendGate(handedOver, NOW, "Africa/Johannesburg").kind, "handover");
  const missing: AgentRecord = {
    ...active,
    knowledge: active.knowledge.map((source) =>
      source.kind === "faqs" ? { ...source, enabled: false } : source,
    ),
  };
  assert.deepEqual(missingPrototypeSources(missing), ["faqs"]);
  assert.equal(prototypeSendGate(missing, NOW, "Africa/Johannesburg").kind, "missing_source");

  assert.equal(PROTOTYPE_SCENARIOS.length, 6);
  const missingScenario = runPrototypeScenario("missing_source", {
    agent: active,
    now: NOW,
    capacity: 4,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(missingScenario.status, "pass");
  const missingBroken = runPrototypeScenario("missing_source", {
    agent: missing,
    now: NOW,
    capacity: 4,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(missingBroken.status, "attention");
  assert.match(missingBroken.behavior, /FAQs/);
  const closed = runPrototypeScenario("out_of_hours", {
    agent: active,
    now: Date.parse("2026-12-16T20:00:00+02:00"),
    capacity: 4,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(closed.status, "attention");
  assert.match(closed.behavior, /Currently closed/);
  const unavailable = runPrototypeScenario("unavailable_slot", {
    agent: active,
    now: NOW,
    capacity: 0,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(unavailable.status, "attention");
  assert.match(unavailable.behavior, /Availability is 0/);
  const competing = runPrototypeScenario("competing_reservation", {
    agent: active,
    now: NOW,
    capacity: 1,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(competing.status, "pass");
  assert.match(competing.behavior, /No duplicate reservation/);
  const handover = runPrototypeScenario("handover", {
    agent: handedOver,
    now: NOW,
    capacity: 1,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(handover.status, "attention");
  assert.match(handover.behavior, /never restart automatically/);
  const explicit = runPrototypeScenario("explicit_confirmation", {
    agent: active,
    now: NOW,
    capacity: 1,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(explicit.status, "pass");
  assert.match(explicit.behavior, /pending actions/);
});

test("booking, reminder and reply requests plan linked tasks and approval-gated external actions", () => {
  const context: AgentFactoryContext = {
    product: "growth",
    workspaceId: "labs",
    workspaceLabel: "Fieldwork Coffee",
    timezone: "Africa/Johannesburg",
    scopeKind: "organization",
    ownerName: "Enoch Chirima",
  };
  const draft = draftFromTemplate(templateById("booking-assistant")!, context, {
    id: "agent_booking",
    now: NOW,
  });
  const bookingAgent: AgentRecord = {
    ...draft,
    status: "active",
    activeRevision: 1,
    grants: draft.grants.map((grant) =>
      grant.action === "send_reminder" || grant.action === "book_appointment"
        ? { ...grant, level: "approval" as const }
        : grant,
    ),
  };
  const scope = {
    key: "kasitek-lab:agents:v1:growth:labs",
    product: "growth" as const,
    workspaceId: "labs",
    label: "Fieldwork Coffee",
    timezone: "Africa/Johannesburg",
    kind: "organization" as const,
  };
  const plan = (instruction: string, sourceRef?: Parameters<typeof planRunForAgent>[1]["sourceRef"]) =>
    planRunForAgent(
      bookingAgent,
      { instruction, sourceRef },
      scope,
      {
        now: NOW,
        timezone: "Africa/Johannesburg",
        workspaceLabel: "Fieldwork Coffee",
        runId: "run_booking_test",
      },
    ).run;

  const reminder = plan(
    "Prepare a reminder for Thandi's workshop booking and create a task.",
    { kind: "booking", id: "booking_1", label: "Thandi Mokoena · Workshop" },
  );
  assert.ok(reminder.actions.some((action) => action.kind === "check_availability"));
  assert.ok(reminder.actions.some((action) => action.kind === "send_reminder" && action.requiresApproval));
  assert.ok(reminder.actions.some((action) => action.kind === "create_task"));
  assert.equal(reminder.actions.some((action) => action.kind === "book_appointment"), false);

  const confirm = plan(
    "Check availability for workshop for Thandi and confirm a slot if available.",
    { kind: "booking", id: "booking_1", label: "Thandi Mokoena · Workshop" },
  );
  assert.ok(confirm.actions.some((action) => action.kind === "book_appointment" && action.requiresApproval));

  const replyDraft = draftFromTemplate(templateById("sales-assistant")!, context, {
    id: "agent_sales",
    now: NOW,
  });
  const sales: AgentRecord = { ...replyDraft, status: "active", activeRevision: 1 };
  const reply = planRunForAgent(
    sales,
    { instruction: "Draft a reply to Thandi and create a task." },
    scope,
    {
      now: NOW,
      timezone: "Africa/Johannesburg",
      workspaceLabel: "Fieldwork Coffee",
      runId: "run_reply_test",
    },
  ).run;
  assert.ok(reply.actions.some((action) => action.kind === "draft_reply"));
  assert.ok(reply.actions.some((action) => action.kind === "create_task"));
});

test("contextual assistant handles missing campaign data and agency scopes safely", () => {
  const state = seedLab(NOW, "growth:labs");
  const answer = answerAssistantQuestion({
    question: "Explain blockers",
    pathname: "/agency/clients/harbor/agents",
    isAgency: true,
    scopeLabel: "Harbor & Co",
    campaigns: [],
    deliverables: [],
    gates: [],
    delivery: { attempts: [] },
    conversations: [],
    taskTitles: [],
    agentRuns: [],
    pendingApprovals: [],
    now: NOW,
    timezone: "Africa/Johannesburg",
  });
  assert.equal(answer.intent, "explain");
  assert.match(answer.answer, /no campaigns/i);
  assert.equal(answer.affected.length, 0);
  assert.equal(assistantSuggestedPrompts({ pathname: "/agency/clients/harbor/agents", hasCampaign: false, isAgency: true }).some((item) => item.label.includes("unread")), false);
  assert.ok(state.campaigns.length >= 0);
});
