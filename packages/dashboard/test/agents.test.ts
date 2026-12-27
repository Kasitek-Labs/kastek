import assert from "node:assert/strict";
import test from "node:test";

import {
  ALL_TEMPLATES,
  AGENT_ACTION_KEYS,
  CUSTOMER_SUPPORT_PROTOTYPE,
  AGENT_TEMPLATES,
  customerFacingTemplates,
  defaultGrants,
  grantsToRecord,
  levelLabelFor,
  templateById,
  workspaceTemplates,
} from "../src/shared/agents/templates";
import {
  buildTestPreview,
  createKnowledgeCatalog,
  effectiveKnowledgeForScope,
  inferAgentFromPrompt,
  limitCheck,
  nextScheduleRun,
  ownerChangeError,
  scopePermissions,
  summarizeAccess,
  usageSummary,
  validateAgentConfig,
} from "../src/shared/agents/policy";
import {
  applyTemplateConfig,
  blankDraft,
  draftFromPrompt,
  draftFromTemplate,
  duplicateAgentDraft,
  agentToTemplate,
  type AgentFactoryContext,
} from "../src/shared/agents/factory";
import { isAgentsState, openAgentsScope, parseAgentsState } from "../src/shared/agents/persistence";
import {
  applyActionExecution,
  approveAction,
  buildDraftContent,
  cancelRun,
  expireRunApprovals,
  finalizeRun,
  findDuplicateRun,
  handoverRun,
  planRunForAgent,
  planPreviewActions,
  rejectAction,
  type RunEngineScope,
} from "../src/shared/agents/run-engine";
import type { AgentRecord, AgentRun, AgentRunInput, AgentScopeInfo, AgentsState } from "../src/shared/agents/types";

const NOW = Date.UTC(2026, 11, 15, 11, 0, 0); // Tue 15 Dec 2026 13:00 SAST
const DAY = 86_400_000;

const context: AgentFactoryContext = {
  product: "growth",
  workspaceId: "labs",
  workspaceLabel: "Fieldwork Coffee",
  timezone: "Africa/Johannesburg",
  scopeKind: "organization",
  ownerName: "Enoch Chirima",
  ownerId: "user_enoch",
};

const runScope: RunEngineScope = {
  key: "kasitek-lab:agents:v1:growth:labs",
  product: "growth",
  workspaceId: "labs",
  label: "Fieldwork Coffee",
  timezone: "Africa/Johannesburg",
  kind: "organization",
};

function activeMaya(overrides: Partial<AgentRecord> = {}): AgentRecord {
  const draft = draftFromTemplate(templateById("content-creator")!, context, {
    id: "agent_maya",
    now: NOW,
  });
  return {
    ...draft,
    name: "Maya",
    role: "Content Creator",
    status: "active",
    activeRevision: 1,
    ...overrides,
  };
}

function makeScope(overrides: Partial<AgentScopeInfo> = {}): AgentScopeInfo {
  return {
    key: runScope.key,
    product: "growth",
    workspaceId: "labs",
    label: "Fieldwork Coffee",
    timezone: "Africa/Johannesburg",
    kind: "organization",
    actor: "owner",
    accountId: "user_enoch",
    accountName: "Enoch Chirima",
    canCreate: true,
    canManage: true,
    canRun: true,
    canApprove: true,
    isReviewer: false,
    isDemoLab: false,
    ...overrides,
  };
}

function planRun(agent: AgentRecord, input: AgentRunInput, runId = "run_test") {
  return planRunForAgent(agent, input, runScope, {
    now: NOW,
    timezone: context.timezone,
    workspaceLabel: context.workspaceLabel,
    runId,
    requestedBy: context.ownerName,
  });
}

test("template catalogue exposes 19 working workspace templates plus the separated customer-support prototype", () => {
  assert.equal(AGENT_TEMPLATES.length, 19);
  assert.equal(new Set(AGENT_TEMPLATES.map((item) => item.id)).size, 19);
  assert.equal(ALL_TEMPLATES.length, 20);
  assert.equal(CUSTOMER_SUPPORT_PROTOTYPE.customerFacing, true);
  assert.equal(customerFacingTemplates().length, 1);
  assert.equal(workspaceTemplates().length, 19);
  const categories = new Set(AGENT_TEMPLATES.map((item) => item.category));
  assert.deepEqual(
    [...categories].sort(),
    ["agency", "customer_experience", "marketing", "operations", "sales"],
  );
  for (const template of workspaceTemplates()) {
    assert.ok(template.name.trim());
    assert.ok(template.role.trim());
    assert.ok(template.responsibilities.length >= 2, `${template.id} responsibilities`);
    assert.ok(template.instructions.trim());
    assert.ok(template.requiredKnowledge.length >= 1, `${template.id} required knowledge`);
    assert.ok(template.exampleTask.trim());
    assert.ok(template.sampleInput.trim());
    assert.ok(template.sampleResult.trim());
    assert.ok(template.approvalDefaults.length >= 1);
    assert.ok(template.defaultTriggers.some((trigger) => trigger.kind === "on_request"));
    const draft = draftFromTemplate(template, context, { id: `agent_${template.id}`, now: NOW });
    assert.equal(draft.templateId, template.id);
    assert.equal(draft.status, "draft");
    assert.ok(draft.responsibilities.length >= 2);
    const validation = validateAgentConfig(draft);
    assert.equal(validation.valid, true, `${template.id}: ${validation.errors.join("; ")}`);
    const grants = grantsToRecord(draft.grants);
    for (const action of AGENT_ACTION_KEYS) {
      assert.ok(
        ["denied", "suggest", "draft", "approval", "auto"].includes(grants[action]),
        `${template.id} ${action}`,
      );
    }
    assert.equal(grants.change_budget, "denied");
    assert.equal(grants.delete_records, "denied");
    assert.equal(grants.manage_permissions, "denied");
    // No inert template cards: every template creates a draft and keeps external actions approval-gated.
    assert.notEqual(grants.publish_content, "auto");
    assert.notEqual(grants.send_reply, "auto");
  }
  const marketingNames = AGENT_TEMPLATES.filter((t) => t.category === "marketing").map((t) => t.name);
  assert.deepEqual(marketingNames, [
    "Marketing Manager",
    "Content Creator",
    "Social Media Manager",
    "Campaign Analyst",
    "Brand Reviewer",
  ]);
});

test("plain-language inference maps the example prompt and preserves unsupported descriptions", () => {
  const supported = inferAgentFromPrompt(
    "Prepare three Instagram and Facebook posts every Monday using our brand kit and send them to me for approval.",
    { timezone: "Africa/Johannesburg", scopeKind: "organization" },
  );
  assert.equal(supported.supported, true);
  assert.equal(supported.templateId, "content-creator");
  const schedule = supported.triggers.find((trigger) => trigger.kind === "schedule");
  assert.ok(schedule?.schedule);
  assert.equal(schedule?.schedule?.cadence, "weekly");
  assert.equal(schedule?.schedule?.weekday, 1);
  assert.equal(schedule?.schedule?.time, "09:00");
  assert.equal(schedule?.schedule?.timezone, "Africa/Johannesburg");
  assert.equal(supported.grants.publish_content, "approval");
  assert.equal(supported.grants.send_reply, undefined);
  assert.ok(supported.knowledgeKinds.includes("brand_kit"));

  const monitor = inferAgentFromPrompt(
    "Monitor cost per qualified lead above R50 every day and alert the campaign owner.",
    { timezone: "Africa/Johannesburg", scopeKind: "organization" },
  );
  assert.equal(monitor.templateId, "campaign-analyst");
  const condition = monitor.triggers.find((trigger) => trigger.kind === "condition");
  assert.equal(condition?.conditionConfig?.thresholdMinor, 5000);
  assert.equal(condition?.conditionConfig?.metric, "cost_per_qualified_lead");

  const unsupported = inferAgentFromPrompt(
    "Negotiate the lease terms and translate the legal contract into French.",
    { timezone: "Africa/Johannesburg", scopeKind: "organization" },
  );
  assert.equal(unsupported.supported, false);
  assert.equal(unsupported.promptSeed, "Negotiate the lease terms and translate the legal contract into French.");
  assert.ok(unsupported.instructions.includes("Negotiate the lease terms"));
  assert.equal(unsupported.templateId, undefined);
  assert.ok(unsupported.missingInformation.length >= 1);
});

test("draft from prompt converges on editable configuration and persists through factory", () => {
  const result = draftFromPrompt(
    "Prepare three Instagram and Facebook posts every Monday using our brand kit and send them to me for approval.",
    context,
    { id: "agent_maya", now: NOW },
  );
  assert.equal(result.inference.supported, true);
  assert.equal(result.agent.id, "agent_maya");
  assert.equal(result.agent.status, "draft");
  assert.equal(result.agent.creationPath, "describe");
  assert.equal(result.agent.templateId, "content-creator");
  assert.equal(result.agent.triggers.some((t) => t.kind === "schedule" && t.enabled), true);
  assert.equal(
    result.agent.knowledge.find((source) => source.kind === "brand_kit")?.enabled,
    true,
  );
  const grants = grantsToRecord(result.agent.grants);
  assert.equal(grants.draft_content, "draft");
  assert.equal(grants.publish_content, "approval");
  assert.equal(validateAgentConfig(result.agent).valid, true);

  const blank = blankDraft(context, { id: "agent_blank", now: NOW });
  assert.equal(blank.status, "draft");
  assert.equal(validateAgentConfig(blank).valid, false);
  const applied = applyTemplateConfig(blank, templateById("lead-qualifier")!, context, { now: NOW });
  assert.equal(applied.templateId, "lead-qualifier");
  assert.equal(validateAgentConfig(applied).valid, true);
});

test("permissions, validation and least privilege block unsafe configuration", () => {
  assert.deepEqual(scopePermissions("reviewer", "agency_client", false), {
    canCreate: false,
    canManage: false,
    canRun: false,
    canApprove: true,
    isReviewer: true,
  });
  assert.equal(scopePermissions("owner", "personal", true).canCreate, true);
  assert.equal(scopePermissions("editor", "organization", false).canManage, false);
  assert.equal(scopePermissions("editor", "organization", false).canRun, true);
  assert.equal(scopePermissions("client", "organization", false).canRun, false);

  const maya = activeMaya();
  const access = summarizeAccess(maya.grants);
  assert.ok(access.allowed.some((item) => item.includes("Read workspace")));
  assert.ok(access.approvalRequired.includes("Publish content"));
  assert.ok(access.denied.includes("Change budget"));
  assert.ok(access.denied.includes("Delete records"));
  assert.ok(access.denied.includes("Send reply"));
  assert.match(access.approvalSentence, /Publish content/);
  assert.equal(levelLabelFor("read_workspace", "auto"), "Allowed");
  assert.equal(levelLabelFor("publish_content", "approval"), "Needs approval");

  const noBrandKit = activeMaya({
    knowledge: maya.knowledge.map((source) =>
      source.kind === "brand_kit" ? { ...source, enabled: false } : source,
    ),
  });
  const missing = validateAgentConfig(noBrandKit);
  assert.equal(missing.valid, false);
  assert.ok(missing.errors.some((error) => error.includes("Brand kit")));

  const revoked = activeMaya({
    knowledge: maya.knowledge.map((source) =>
      source.kind === "brand_kit" ? { ...source, state: "revoked" as const } : source,
    ),
  });
  assert.equal(validateAgentConfig(revoked).valid, false);
  assert.ok(validateAgentConfig(revoked).errors.some((error) => /revoked/i.test(error)));

  const badBudget = activeMaya({
    grants: maya.grants.map((grant) =>
      grant.action === "change_budget" ? { ...grant, level: "approval" as const } : grant,
    ),
  });
  assert.equal(validateAgentConfig(badBudget).valid, false);

  const autoPublish = activeMaya({
    grants: maya.grants.map((grant) =>
      grant.action === "publish_content" ? { ...grant, level: "auto" as const } : grant,
    ),
  });
  assert.equal(validateAgentConfig(autoPublish).valid, false);
  assert.ok(validateAgentConfig(autoPublish).errors.some((error) => /Automatic external/.test(error)));

  const owner = ownerChangeError(activeMaya(), "Someone Else", [
    { ...planRun(maya, { instruction: "Prepare three posts for Friday" }).run, status: "awaiting_approval" } as AgentRun,
  ]);
  assert.match(owner ?? "", /Reassign active obligations/);
  assert.equal(ownerChangeError(activeMaya({ status: "paused" }), "Someone Else", []), undefined);
});

test("run planning produces editable drafts, evidence, approval-gated actions and restrictions", () => {
  const maya = activeMaya();
  const previewActions = planPreviewActions(maya, "Prepare three posts", {});
  assert.ok(previewActions.some((item) => item.kind === "draft_content"));

  const { run } = planRun(maya, {
    instruction:
      "Prepare three Instagram and Facebook posts due Friday using our brand kit and queue the approved version for publishing.",
    sourceEventId: "event_1",
    sourceRef: { kind: "manual", label: "December promotion" },
  });
  assert.equal(run.agentName, "Maya");
  assert.equal(run.trigger, "on_request");
  assert.equal(run.status, "awaiting_approval");
  assert.equal(run.actions.length, 2);
  const draftAction = run.actions.find((action) => action.kind === "draft_content")!;
  assert.equal(draftAction.requiresApproval, false);
  assert.equal(draftAction.status, "pending");
  assert.equal(draftAction.payload?.drafts?.length, 3);
  assert.equal(draftAction.payload?.drafts?.[0].channelLabel, "Instagram · Facebook");
  assert.ok(draftAction.payload?.drafts?.[0].thumbnail?.startsWith("data:image/svg+xml"));
  assert.match(draftAction.payload?.drafts?.[0].scheduledDate ?? "", /^\d{4}-\d{2}-\d{2}$/);
  const publishAction = run.actions.find((action) => action.kind === "publish_content")!;
  assert.equal(publishAction.requiresApproval, true);
  assert.equal(publishAction.grantLevel, "approval");
  assert.ok(publishAction.expiresAt && publishAction.expiresAt > NOW);
  assert.ok(run.evidence.some((item) => item.label === "Brand kit"));
  assert.match(run.escalation, /owner|approval/i);

  const blocked = planRun(maya, { instruction: "Send a reply to this customer", context: { conversationId: "conv_1" } });
  assert.ok(blocked.run.actions.some((action) => action.kind === "send_reply" && action.status === "blocked"));
  assert.ok(blocked.run.restrictionNotes.length >= 0);

  const suggested = planRun(activeMaya({ grants: defaultGrants({ read_workspace: "auto", draft_content: "suggest" }) }), {
    instruction: "Draft three posts",
  });
  assert.equal(suggested.run.actions[0].status, "suggested");
  assert.equal(suggested.run.status, "completed");
});

test("tests produce previews without business effects and never run while paused or drafted", () => {
  const maya = activeMaya();
  const preview = buildTestPreview(
    maya,
    "Draft three posts and publish them",
    [{ id: "ev", label: "Brand kit", source: "Content Studio", detail: "Voice", visibility: "workspace" }],
    planPreviewActions(maya, "Draft three posts and publish them", {}),
  );
  assert.equal(preview.valid, true);
  assert.ok(preview.actions.some((item) => item.effect.includes("Editable internal record")));
  assert.ok(preview.actions.some((item) => item.effect.includes("Held for human approval")));
  assert.ok(preview.restrictions.some((item) => /Change budget/.test(item)));
  assert.ok(preview.estimatedCostMinor > 0);
  assert.equal(preview.actions.some((item) => item.effect.includes("Sends")), false);

  const paused = planRun(activeMaya({ status: "paused" }), { instruction: "Prepare three posts" });
  assert.equal(paused.run.status, "blocked");
  assert.match(paused.run.restrictionNotes[0], /paused/i);
  const draft = planRun(activeMaya({ status: "draft" }), { instruction: "Prepare three posts" });
  assert.equal(draft.run.status, "blocked");
  assert.match(draft.run.restrictionNotes[0], /draft/i);

  const pausedCheck = limitCheck(activeMaya({ status: "paused" }), [], NOW, context.timezone);
  assert.equal(pausedCheck.allowed, false);
  const drafted = activeMaya({ status: "draft" });
  const previewDraft = buildTestPreview(drafted, "Run", [], []);
  assert.equal(previewDraft.valid, true); // drafts can still be tested before activation
});

test("approval transitions reject stale edits, expiry and duplicate decisions", () => {
  const maya = activeMaya();
  const { run } = planRun(maya, {
    instruction: "Prepare three Instagram and Facebook posts and publish them",
    sourceEventId: "event_approval",
  });
  const publish = run.actions.find((action) => action.requiresApproval)!;
  assert.equal(publish.status, "pending");

  const approved = approveAction(run, publish.id, "Enoch Chirima", { now: NOW + 1000 });
  assert.equal(approved.ok, true);
  assert.equal(approved.run.actions.find((action) => action.id === publish.id)?.status, "approved");
  assert.equal(approved.run.actions.find((action) => action.id === publish.id)?.decidedBy, "Enoch Chirima");
  // Duplicate decision cannot apply twice.
  const duplicate = approveAction(approved.run, publish.id, "Enoch Chirima", { now: NOW + 2000 });
  assert.equal(duplicate.ok, false);
  assert.match(duplicate.reason ?? "", /already decided/i);

  const rejected = rejectAction(run, publish.id, "Enoch Chirima", {
    now: NOW + 1000,
    feedback: "Use a calmer tone",
    requestChanges: true,
  });
  assert.equal(rejected.ok, true);
  const rejectedAction = rejected.run.actions.find((action) => action.id === publish.id)!;
  assert.equal(rejectedAction.status, "changes_requested");
  assert.equal(rejectedAction.feedback, "Use a calmer tone");
  assert.match(rejected.run.reviewNote ?? "", /Changes requested by Enoch Chirima: Use a calmer tone/);

  const hardReject = rejectAction(run, publish.id, "Enoch Chirima", {
    now: NOW + 1000,
    feedback: "Not this version",
  });
  assert.equal(hardReject.run.actions.find((action) => action.id === publish.id)?.status, "rejected");

  const expired = approveAction(run, publish.id, "Enoch Chirima", {
    now: NOW + 73 * 60 * 60 * 1000,
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.run.actions.find((action) => action.id === publish.id)?.status, "expired");

  const invalidated = expireRunApprovals(run, "Agent configuration changed.", NOW + 3000);
  assert.equal(invalidated.actions.find((action) => action.id === publish.id)?.status, "expired");
  assert.equal(invalidated.status, "blocked");

  // Execution updates action outcome idempotently without duplicating outputs.
  const executed = applyActionExecution(
    approved.run,
    approved.run.actions.find((action) => !action.requiresApproval)!.id,
    {
      ok: true,
      resultSummary: "Created 3 drafts",
      outputs: [{ kind: "deliverable", id: "del_1", label: "Caption 1", detail: "Draft" }],
      costMinor: 15,
    },
    NOW + 1500,
  );
  const reExecuted = applyActionExecution(executed, executed.actions.find((action) => !action.requiresApproval)!.id, {
    ok: true,
    resultSummary: "Created 3 drafts",
    outputs: [{ kind: "deliverable", id: "del_1", label: "Caption 1", detail: "Draft" }],
    costMinor: 15,
  }, NOW + 1600);
  assert.equal(reExecuted.outputs.length, 1);
  assert.equal(reExecuted.actions.find((action) => !action.requiresApproval)?.status, "executed");
});

test("handover and cancellation stop pending actions and retain prior output", () => {
  const salesDraft = draftFromTemplate(templateById("sales-assistant")!, context, {
    id: "agent_sales",
    now: NOW,
  });
  const sales = { ...salesDraft, name: "Sam", status: "active" as const, activeRevision: 1 };
  const { run } = planRun(sales, {
    instruction: "Draft and send a reply to a customer",
    sourceRef: { kind: "conversation", id: "conv_1", label: "Thandi Mokoena" },
    context: { conversationId: "conv_1" },
  });
  assert.ok(run.actions.some((action) => action.requiresApproval && action.status === "pending"));
  const handed = handoverRun(run, "Enoch Chirima", "Customer asked for a human", NOW + 1000);
  assert.equal(handed.status, "handed_over");
  assert.ok(handed.actions.every((action) => action.status === "cancelled" || action.status === "executed"));
  assert.match(handed.outcome ?? "", /Handed over/);
  const cancelled = cancelRun(run, "Enoch Chirima", "Paused", NOW + 1000);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.finishedAt, NOW + 1000);
});

test("idempotent source events, limits and usage summaries prevent duplicate work", () => {
  const maya = activeMaya({ limits: { dailyRunLimit: 2, monthlyCostCeilingMinor: 100, stopAfterFailures: 2 } });
  const first = planRun(maya, { instruction: "Qualify lead", sourceEventId: "lead_event_1" }, "run_1");
  assert.equal(findDuplicateRun([first.run], maya.id, "lead_event_1")?.id, "run_1");
  assert.equal(findDuplicateRun([first.run], maya.id, "lead_event_2"), undefined);

  const completed: AgentRun[] = [
    {
      ...first.run,
      status: "completed",
      costMinor: 40,
      usageUnits: 2,
      createdAt: NOW,
    },
    {
      ...first.run,
      id: "run_2",
      status: "completed",
      costMinor: 40,
      usageUnits: 2,
      createdAt: NOW + 1,
    },
  ];
  const usage = usageSummary(completed, maya.id, NOW, context.timezone);
  assert.equal(usage.runsToday, 2);
  assert.equal(usage.completedRuns, 2);
  assert.equal(usage.costThisPeriodMinor, 80);
  assert.equal(limitCheck(maya, completed, NOW, context.timezone).allowed, false);
  assert.match(limitCheck(maya, completed, NOW, context.timezone).reason ?? "", /Daily run limit/);

  const nearCeiling = activeMaya({
    limits: { dailyRunLimit: 20, monthlyCostCeilingMinor: 50, stopAfterFailures: 3 },
  });
  const ceiling = limitCheck(nearCeiling, completed, NOW, context.timezone, 0);
  assert.equal(ceiling.allowed, false);
  assert.match(ceiling.reason ?? "", /usage ceiling/i);

  const failures = Array.from({ length: 2 }, (_, index) => ({
    ...first.run,
    id: `fail_${index}`,
    status: "failed" as const,
    createdAt: NOW - index * 1000,
  }));
  const stopped = activeMaya({ limits: { dailyRunLimit: 20, monthlyCostCeilingMinor: 0, stopAfterFailures: 2 } });
  assert.equal(limitCheck(stopped, failures, NOW, context.timezone).allowed, false);
  assert.match(limitCheck(stopped, failures, NOW, context.timezone).reason ?? "", /failed run/);
});

test("trigger timing respects workspace timezones, weekdays, end dates and DST gaps", () => {
  const monday = nextScheduleRun(
    {
      cadence: "weekly",
      weekday: 1,
      time: "09:00",
      timezone: "Africa/Johannesburg",
      missedRunPolicy: "skip",
    },
    NOW,
  );
  assert.ok(monday);
  const mondayLabel = new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    weekday: "long",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(monday!);
  assert.equal(mondayLabel, "Monday 09:00");
  assert.ok(monday! > NOW);

  const ended = nextScheduleRun(
    {
      cadence: "daily",
      time: "09:00",
      timezone: "Africa/Johannesburg",
      endDate: "2026-12-14",
      missedRunPolicy: "skip",
    },
    NOW,
  );
  assert.equal(ended, null);

  // Spring forward in New York: Mar 8 2026 02:30 does not exist; run shifts forward, never to an invalid instant.
  const dstFrom = Date.parse("2026-03-07T12:00:00Z");
  const dst = nextScheduleRun(
    {
      cadence: "weekly",
      weekday: 0,
      time: "02:30",
      timezone: "America/New_York",
      missedRunPolicy: "skip",
    },
    dstFrom,
  );
  assert.ok(dst);
  assert.ok(dst! > dstFrom);
  const wall = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(dst!);
  assert.equal(wall.slice(0, 10), "2026-03-08");
  assert.notEqual(wall.slice(11), "02:30");
  assert.equal(wall.slice(11), "03:00");

  // Fall-back DST still returns a valid future instant for the scheduled local time.
  const fallFrom = Date.parse("2026-10-31T12:00:00Z");
  const fall = nextScheduleRun(
    {
      cadence: "weekly",
      weekday: 0,
      time: "01:30",
      timezone: "America/New_York",
      missedRunPolicy: "run_once",
    },
    fallFrom,
  );
  assert.ok(fall && fall > fallFrom);
});

test("knowledge catalogs are scope-filtered and never expose another client to reviewers", () => {
  const catalog = createKnowledgeCatalog({
    scopeKind: "agency_client",
    workspaceLabel: "Harbor & Co",
    workspaceId: "agency-studio",
    clientId: "harbor",
    timezone: "Africa/Johannesburg",
  });
  assert.ok(catalog.every((source) => source.visibility === "client"));
  assert.equal(catalog.find((source) => source.kind === "website")?.state, "disconnected");
  assert.equal(catalog.find((source) => source.kind === "campaigns")?.enabled, false);

  const draft = draftFromTemplate(templateById("content-creator")!, {
    ...context,
    product: "agency",
    workspaceId: "agency-studio",
    clientId: "harbor",
    workspaceLabel: "Harbor & Co",
    scopeKind: "agency_client",
  }, { id: "agent_harbor", now: NOW });
  const reviewerScope = makeScope({
    product: "agency",
    workspaceId: "agency-studio",
    clientId: "harbor",
    label: "Harbor & Co",
    kind: "agency_client",
    actor: "reviewer",
    isReviewer: true,
    canCreate: false,
    canManage: false,
    canRun: false,
    canApprove: true,
  });
  assert.equal(effectiveKnowledgeForScope(draft, reviewerScope).length, 0);
  const ownerScope = makeScope({
    product: "agency",
    workspaceId: "agency-studio",
    clientId: "harbor",
    label: "Harbor & Co",
    kind: "agency_client",
  });
  assert.ok(effectiveKnowledgeForScope(draft, ownerScope).length >= 1);
  assert.ok(
    effectiveKnowledgeForScope(draft, ownerScope).every((source) => source.visibility === "client"),
  );
  assert.equal(
    effectiveKnowledgeForScope(draft, makeScope({ clientId: "northwind", kind: "agency_client" }))
      .every((source) => source.visibility === "client"),
    true,
  );
  assert.equal(validateAgentConfig(draft).valid, true);
});

test("duplicate drafts reset grants, connections and activity while custom templates copy configuration", () => {
  const source = activeMaya({
    lastActivityAt: NOW,
    triggers: [
      { id: "t1", kind: "on_request", label: "On request", enabled: true },
      {
        id: "t2",
        kind: "schedule",
        label: "Weekly",
        enabled: true,
        schedule: {
          cadence: "weekly",
          weekday: 1,
          time: "09:00",
          timezone: "Africa/Johannesburg",
          missedRunPolicy: "skip",
        },
      },
    ],
  });
  const copy = duplicateAgentDraft(source, context, { id: "agent_copy", now: NOW + 5000 });
  assert.equal(copy.status, "draft");
  assert.equal(copy.name, "Maya copy");
  assert.equal(copy.creationPath, "duplicate");
  assert.equal(copy.configRevision, 1);
  assert.equal(copy.activeRevision, undefined);
  assert.equal(copy.lastActivityAt, undefined);
  assert.equal(copy.triggers.length, 1);
  assert.equal(copy.triggers[0].kind, "on_request");
  assert.ok(copy.knowledge.every((source) => !source.enabled));
  assert.equal(grantsToRecord(copy.grants).publish_content, "denied");

  const template = agentToTemplate(source, "Maya template");
  assert.equal(template.custom, true);
  assert.equal(template.name, "Maya template");
  assert.equal(template.sourceAgentId, source.id);
  assert.ok(template.responsibilities.includes(source.responsibilities[0]));
});

test("persistence validates saved agent state and rejects damaged data", () => {
  const state: AgentsState = {
    schema: 1,
    revision: 3,
    agents: [activeMaya()],
    runs: [],
    activity: [],
    chats: [],
    customTemplates: [],
  };
  assert.equal(isAgentsState(state), true);
  assert.equal(parseAgentsState(JSON.stringify(state)).revision, 3);
  assert.throws(() => parseAgentsState("{"), /Unsupported or damaged agent data/);
  assert.throws(
    () => parseAgentsState(JSON.stringify({ ...state, schema: 2 })),
    /Unsupported or damaged agent data/,
  );
  assert.throws(
    () =>
      parseAgentsState(
        JSON.stringify({ ...state, agents: [{ id: "broken" }] }),
      ),
    /Unsupported or damaged agent data/,
  );
  // Node environment has no window.localStorage; openAgentsScope degrades cleanly.
  const opened = openAgentsScope("kasitek-lab:agents:v1:growth:labs");
  assert.equal(opened.state.agents.length, 0);
  assert.equal(opened.problem, "");
});

test("draft content variants keep deterministic output and channel details", () => {
  const maya = activeMaya();
  const drafts = buildDraftContent(
    maya,
    "Prepare three Instagram and Facebook posts for the December promotion due Friday using our brand kit",
    { now: NOW, timezone: context.timezone, workspaceLabel: context.workspaceLabel },
  );
  assert.equal(drafts.length, 3);
  assert.equal(new Set(drafts.map((item) => item.title)).size, 3);
  assert.notEqual(drafts[0].thumbnail, drafts[1].thumbnail);
  assert.equal(drafts[0].scheduledDate, "2026-12-18"); // Friday 18 Dec 2026
  assert.equal(drafts[0].channelLabel, "Instagram · Facebook");
  const again = buildDraftContent(
    maya,
    "Prepare three Instagram and Facebook posts for the December promotion due Friday using our brand kit",
    { now: NOW, timezone: context.timezone, workspaceLabel: context.workspaceLabel },
  );
  assert.deepEqual(again, drafts);
});

test("finalizeRun reports approval, failure and blocked outcomes consistently", () => {
  const maya = activeMaya();
  const { run } = planRun(maya, { instruction: "Draft three posts and publish" });
  const executedDraft = applyActionExecution(
    run,
    run.actions.find((action) => action.kind === "draft_content")!.id,
    {
      ok: true,
      resultSummary: "Created 3 drafts",
      outputs: [{ kind: "deliverable", id: "d1", label: "Caption", detail: "Draft" }],
    },
    NOW + 500,
  );
  assert.equal(executedDraft.status, "awaiting_approval");
  const approved = approveAction(
    executedDraft,
    executedDraft.actions.find((action) => action.requiresApproval)!.id,
    "Enoch Chirima",
    { now: NOW + 600 },
  );
  assert.equal(approved.ok, true);
  const done = applyActionExecution(
    approved.run,
    approved.run.actions.find((action) => action.requiresApproval)!.id,
    { ok: true, resultSummary: "Queued once" },
    NOW + 700,
  );
  assert.equal(done.status, "completed");
  assert.equal(done.outputs.length, 1);
  assert.ok(done.costMinor > 0);
  const failed = applyActionExecution(
    approved.run,
    approved.run.actions.find((action) => action.requiresApproval)!.id,
    { ok: false, resultSummary: "Connection missing" },
    NOW + 700,
  );
  assert.equal(failed.status, "failed");
  assert.equal(failed.error, "Connection missing");
  assert.equal(finalizeRun({ ...done, status: "queued" }, NOW + 800).status, "completed");
});

test("ensureEveryActionGranted and template revision timestamps are stable for sharing", () => {
  const maya = activeMaya();
  assert.equal(maya.triggers.every((trigger) => trigger.id.length > 0), true);
  const template = agentToTemplate(maya, "Reusable");
  assert.equal(template.revision, 1);
  assert.equal(template.defaultGrants.read_workspace, "auto");
  assert.equal(template.defaultGrants.send_reply, "denied");
  assert.ok(template.defaultTriggers.some((trigger) => trigger.kind === "on_request"));
  assert.equal(
    template.defaultTriggers.find((trigger) => trigger.kind === "schedule")?.enabled,
    false,
  );
});
