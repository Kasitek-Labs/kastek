import assert from "node:assert/strict";
import test from "node:test";

import {
  applyTemplateConfig,
  blankDraft,
  draftFromTemplate,
  duplicateAgentDraft,
  type AgentFactoryContext,
} from "../src/shared/agents/factory";
import { buildTestPreview, summarizeAccess, validateAgentConfig } from "../src/shared/agents/policy";
import { planRunForAgent } from "../src/shared/agents/run-engine";
import {
  AGENT_TOOL_GROUPS,
  AGENT_TOOLS,
  agentToolById,
  enabledToolLabels,
  grantsWithToolToggled,
  isToolEnabled,
  knowledgeWithToolToggled,
} from "../src/shared/agents/tools";
import {
  AGENT_ACTION_KEYS,
  defaultGrants,
  grantLevel,
  grantsToRecord,
  templateById,
} from "../src/shared/agents/templates";
import type { AgentRecord, AgentRunInput } from "../src/shared/agents/types";

const NOW = Date.UTC(2026, 11, 16, 10, 0, 0);
const context: AgentFactoryContext = {
  product: "growth",
  workspaceId: "labs",
  workspaceLabel: "Fieldwork Coffee",
  timezone: "Africa/Johannesburg",
  scopeKind: "organization",
  ownerName: "Enoch Chirima",
  ownerId: "user_enoch",
};
const scope = {
  key: "kasitek-lab:agents:v1:growth:labs",
  product: "growth" as const,
  workspaceId: "labs",
  label: "Fieldwork Coffee",
  timezone: "Africa/Johannesburg",
  kind: "organization" as const,
};

function activeAgent(templateId: string, overrides: Partial<AgentRecord> = {}): AgentRecord {
  const draft = draftFromTemplate(templateById(templateId)!, context, {
    id: `agent_${templateId}`,
    now: NOW,
  });
  return { ...draft, status: "active", activeRevision: 1, ...overrides };
}

function planRun(agent: AgentRecord, input: Partial<AgentRunInput> & { instruction: string }) {
  return planRunForAgent(agent, input, scope, {
    now: NOW,
    timezone: context.timezone,
    workspaceLabel: context.workspaceLabel,
    runId: "run_tools_test",
    requestedBy: context.ownerName,
  }).run;
}

test("tool catalogue exposes compact grouped rows mapped to real simulation capabilities", () => {
  assert.deepEqual(
    AGENT_TOOL_GROUPS.map((group) => [group.label, group.tools.map((tool) => tool.label)]),
    [
      ["Marketing", ["Campaigns", "Content Studio", "Templates", "Analytics"]],
      ["Customers", ["Inbox", "Contacts", "Bookings"]],
      ["Workspace", ["Tasks", "Calendar", "Files"]],
      ["Sales", ["Products", "Orders"]],
    ],
  );
  assert.equal(AGENT_TOOLS.length, 12);
  for (const tool of AGENT_TOOLS) {
    assert.ok(
      tool.actions.length > 0 || tool.knowledgeKinds.length > 0,
      `${tool.id} must control real access`,
    );
  }
  for (const action of AGENT_ACTION_KEYS) {
    if (
      action === "read_workspace" ||
      action === "read_client_records" ||
      action === "change_budget" ||
      action === "delete_records" ||
      action === "manage_permissions"
    ) {
      continue;
    }
    const owners = AGENT_TOOLS.filter((tool) => tool.actions.includes(action));
    assert.equal(owners.length, 1, `${action} belongs to one tool`);
  }
  assert.equal(agentToolById("content_studio").actions.includes("draft_content"), true);
  assert.deepEqual(agentToolById("templates").knowledgeKinds, ["templates"]);
  assert.deepEqual(agentToolById("orders").knowledgeKinds, ["orders"]);
});

test("role and template defaults turn on sensible tools without granting sensitive actions", () => {
  const contentCreator = draftFromTemplate(templateById("content-creator")!, context, {
    id: "agent_content",
    now: NOW,
  });
  const contentTools = enabledToolLabels(contentCreator);
  for (const label of ["Content Studio", "Templates", "Files", "Products", "Tasks"]) {
    assert.ok(contentTools.includes(label), `content creator enables ${label}`);
  }
  for (const label of ["Campaigns", "Analytics", "Inbox", "Contacts", "Bookings", "Calendar", "Orders"]) {
    assert.equal(contentTools.includes(label), false, `content creator keeps ${label} off`);
  }

  const leadQualifier = draftFromTemplate(templateById("lead-qualifier")!, context, {
    id: "agent_lead",
    now: NOW,
  });
  const leadTools = enabledToolLabels(leadQualifier);
  for (const label of ["Inbox", "Contacts", "Tasks", "Products"]) {
    assert.ok(leadTools.includes(label), `lead qualifier enables ${label}`);
  }
  assert.equal(leadTools.includes("Content Studio"), false);
  assert.equal(leadTools.includes("Campaigns"), false);

  const blank = blankDraft(context, { id: "agent_blank", now: NOW });
  assert.deepEqual(enabledToolLabels(blank), ["Tasks"]);
  const applied = applyTemplateConfig(blank, templateById("content-creator")!, context, { now: NOW });
  assert.equal(enabledToolLabels(applied).includes("Content Studio"), true);

  for (const template of [
    templateById("content-creator")!,
    templateById("lead-qualifier")!,
    templateById("booking-assistant")!,
  ]) {
    const draft = draftFromTemplate(template, context, { id: `agent_${template.id}`, now: NOW });
    const grants = grantsToRecord(draft.grants);
    assert.equal(grants.change_budget, "denied");
    assert.equal(grants.delete_records, "denied");
    assert.equal(grants.manage_permissions, "denied");
    assert.notEqual(grants.publish_content, "auto");
    assert.notEqual(grants.send_reply, "auto");
  }
});

test("tool toggles persist safe grants and knowledge without widening unrelated access", () => {
  const template = templateById("content-creator")!;
  const agent = activeAgent("content-creator", {
    grants: defaultGrants({
      read_workspace: "auto",
      draft_content: "suggest",
      create_task: "draft",
      publish_content: "suggest",
    }),
  });
  const contentStudio = agentToolById("content_studio");
  const disabled = grantsWithToolToggled(agent.grants, contentStudio, false, { template });
  assert.equal(grantLevel(disabled, "draft_content"), "denied");
  assert.equal(grantLevel(disabled, "schedule_content"), "denied");
  assert.equal(grantLevel(disabled, "publish_content"), "denied");
  assert.equal(grantLevel(disabled, "create_task"), "draft");
  assert.equal(grantLevel(disabled, "read_workspace"), "auto");
  assert.equal(isToolEnabled(contentStudio, { ...agent, grants: disabled }), false);

  // Re-enabling a previously restricted tool restores its old level, never a wider one.
  const restored = grantsWithToolToggled(disabled, contentStudio, true, { template });
  assert.equal(grantLevel(restored, "draft_content"), "suggest");
  assert.equal(grantLevel(restored, "publish_content"), "suggest");
  assert.equal(grantLevel(restored, "schedule_content"), "denied");

  const analytics = agentToolById("analytics");
  const withAnalytics = grantsWithToolToggled(disabled, analytics, true, { template });
  assert.equal(grantLevel(withAnalytics, "prepare_report"), "draft");
  assert.equal(grantLevel(withAnalytics, "draft_content"), "denied");
  assert.equal(grantLevel(withAnalytics, "create_task"), "draft");
  assert.equal(grantLevel(withAnalytics, "publish_content"), "denied");

  // Enabling Inbox uses the normal approval grant for sending replies.
  const inbox = agentToolById("inbox");
  const inboxGrants = grantsWithToolToggled(
    defaultGrants({ read_workspace: "auto" }),
    inbox,
    true,
    { template: undefined },
  );
  assert.equal(grantLevel(inboxGrants, "read_conversations"), "auto");
  assert.equal(grantLevel(inboxGrants, "draft_reply"), "draft");
  assert.equal(grantLevel(inboxGrants, "send_reply"), "approval");

  // Enabling external/update tools stays approval-gated at most.
  const bookings = grantsWithToolToggled(
    defaultGrants({ read_workspace: "auto" }),
    agentToolById("bookings"),
    true,
    { template: undefined },
  );
  assert.equal(grantLevel(bookings, "book_appointment"), "approval");
  assert.equal(grantLevel(bookings, "send_reminder"), "approval");
  for (const action of agentToolById("bookings").actions) {
    assert.notEqual(grantLevel(bookings, action), "auto");
  }
  assert.equal(
    grantLevel(grantsWithToolToggled(bookings, inbox, true, { template }), "send_reply"),
    "approval",
  );

  // Old, restricted grants on unrelated actions are preserved exactly.
  const old = defaultGrants({
    read_workspace: "auto",
    draft_content: "denied",
    create_task: "suggest",
    publish_content: "suggest",
    update_campaign: "denied",
  });
  const toggled = grantsWithToolToggled(old, agentToolById("calendar"), true, { template });
  assert.equal(grantLevel(toggled, "check_availability"), "auto");
  assert.equal(grantLevel(toggled, "draft_content"), "denied");
  assert.equal(grantLevel(toggled, "create_task"), "suggest");
  assert.equal(grantLevel(toggled, "publish_content"), "suggest");
  assert.equal(grantLevel(toggled, "update_campaign"), "denied");
  const before = structuredClone(old);
  grantsWithToolToggled(old, agentToolById("campaigns"), true, { template });
  assert.deepEqual(old, before);
});

test("knowledge-backed tools toggle real scoped sources persistently", () => {
  const draft = draftFromTemplate(templateById("content-creator")!, context, {
    id: "agent_files",
    now: NOW,
  });
  const files = agentToolById("files");
  assert.equal(isToolEnabled(files, draft), true);
  const disabled = knowledgeWithToolToggled(draft.knowledge, files, false);
  assert.equal(isToolEnabled(files, { ...draft, knowledge: disabled }), false);
  assert.equal(
    disabled.find((source) => source.kind === "approved_documents")?.enabled,
    false,
  );
  assert.equal(
    disabled.find((source) => source.kind === "brand_kit")?.enabled,
    draft.knowledge.find((source) => source.kind === "brand_kit")?.enabled,
  );
  const reenabled = knowledgeWithToolToggled(disabled, files, true);
  assert.equal(
    reenabled.find((source) => source.kind === "approved_documents")?.enabled,
    true,
  );
  assert.deepEqual(knowledgeWithToolToggled(draft.knowledge, agentToolById("analytics"), false), draft.knowledge);
});

test("normal approval grants govern planned work and keep hard restrictions", () => {
  const maya = activeAgent("content-creator");

  assert.equal(grantLevel(maya.grants, "publish_content"), "approval");
  assert.equal(grantLevel(maya.grants, "draft_content"), "draft");
  assert.equal(grantLevel(maya.grants, "create_task"), "draft");
  assert.equal(grantLevel(maya.grants, "change_budget"), "denied");
  assert.equal(grantLevel(maya.grants, "delete_records"), "denied");
  assert.equal(grantLevel(maya.grants, "manage_permissions"), "denied");

  const publishRun = planRun(maya, {
    instruction: "Prepare two posts and queue the approved version for publishing.",
  });
  const publishAction = publishRun.actions.find(
    (action) => action.kind === "publish_content",
  )!;
  assert.equal(publishAction.requiresApproval, true);
  assert.equal(publishAction.status, "pending");
  assert.equal(publishRun.status, "awaiting_approval");

  const autoStored = activeAgent("content-creator", {
    grants: maya.grants.map((grant) =>
      grant.action === "publish_content" ? { ...grant, level: "auto" as const } : grant,
    ),
  });
  assert.equal(validateAgentConfig(autoStored).valid, false);

  const summary = summarizeAccess(maya.grants);
  assert.ok(summary.requiresApproval.includes("Publish content"));
  assert.ok(summary.allowed.includes("Draft content (editable drafts only)"));
  assert.ok(summary.denied.includes("Change budget"));
});

test("disabled tools block planned actions and previews without faking execution", () => {
  const template = templateById("content-creator")!;
  const agent = activeAgent("content-creator");
  const disabledGrants = grantsWithToolToggled(
    agent.grants,
    agentToolById("content_studio"),
    false,
    { template },
  );
  const disabledAgent: AgentRecord = {
    ...agent,
    grants: disabledGrants,
    triggers: [
      ...agent.triggers,
      {
        id: "trigger_schedule",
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
  };
  const run = planRun(disabledAgent, {
    instruction: "Prepare two posts and queue the approved version for publishing.",
  });
  const contentAction = run.actions.find((action) => action.kind === "draft_content")!;
  assert.equal(contentAction.status, "blocked");
  assert.match(contentAction.blockReason ?? "", /Not permitted/);
  assert.equal(run.status, "blocked");
  assert.equal(run.actions.some((action) => action.status === "pending"), false);

  const preview = buildTestPreview(
    disabledAgent,
    "Prepare two posts",
    [],
    [{ kind: "draft_content", label: "Draft content", detail: "Draft posts" }],
  );
  assert.equal(preview.actions[0]?.permission, "denied");
  assert.match(preview.actions[0]?.effect ?? "", /Blocked/);
  assert.equal(preview.valid, true);
});

test("duplicates reset grants and do not inherit prior activity or access", () => {
  const source = activeAgent("content-creator");
  const copy = duplicateAgentDraft(source, context, { id: "agent_copy", now: NOW + 1000 });
  assert.equal("autonomy" in copy, false);
  assert.equal(grantLevel(copy.grants, "publish_content"), "denied");
  assert.equal(grantLevel(copy.grants, "read_workspace"), "auto");
  assert.equal(grantLevel(copy.grants, "create_task"), "draft");
});
