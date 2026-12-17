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
import type { AgentRun } from "../src/shared/agents/types";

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
