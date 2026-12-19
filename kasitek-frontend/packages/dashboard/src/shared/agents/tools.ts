import { AGENT_ACTION_KEYS, grantLevel } from "./templates";
import type {
  AgentActionKey,
  AgentGrant,
  AgentKnowledgeKind,
  AgentKnowledgeSource,
  AgentPermissionLevel,
  AgentRecord,
  AgentTemplate,
} from "./types";

export type AgentToolGroupId = "marketing" | "customers" | "workspace" | "sales";

export type AgentToolId =
  | "campaigns"
  | "content_studio"
  | "templates"
  | "analytics"
  | "inbox"
  | "contacts"
  | "bookings"
  | "tasks"
  | "calendar"
  | "files"
  | "products"
  | "orders";

export type AgentToolDefinition = {
  id: AgentToolId;
  label: string;
  group: AgentToolGroupId;
  actions: AgentActionKey[];
  knowledgeKinds: AgentKnowledgeKind[];
};

export type AgentToolGroup = {
  id: AgentToolGroupId;
  label: string;
  tools: AgentToolDefinition[];
};

export const AGENT_TOOL_GROUPS: readonly AgentToolGroup[] = [
  {
    id: "marketing",
    label: "Marketing",
    tools: [
      {
        id: "campaigns",
        label: "Campaigns",
        group: "marketing",
        actions: ["monitor_campaign", "update_campaign"],
        knowledgeKinds: [],
      },
      {
        id: "content_studio",
        label: "Content Studio",
        group: "marketing",
        actions: ["draft_content", "schedule_content", "publish_content"],
        knowledgeKinds: [],
      },
      {
        id: "templates",
        label: "Templates",
        group: "marketing",
        actions: [],
        knowledgeKinds: ["templates"],
      },
      {
        id: "analytics",
        label: "Analytics",
        group: "marketing",
        actions: ["prepare_report"],
        knowledgeKinds: [],
      },
    ],
  },
  {
    id: "customers",
    label: "Customers",
    tools: [
      {
        id: "inbox",
        label: "Inbox",
        group: "customers",
        actions: ["read_conversations", "draft_reply", "send_reply"],
        knowledgeKinds: [],
      },
      {
        id: "contacts",
        label: "Contacts",
        group: "customers",
        actions: ["qualify_lead", "update_contact"],
        knowledgeKinds: [],
      },
      {
        id: "bookings",
        label: "Bookings",
        group: "customers",
        actions: ["book_appointment", "send_reminder"],
        knowledgeKinds: [],
      },
    ],
  },
  {
    id: "workspace",
    label: "Workspace",
    tools: [
      {
        id: "tasks",
        label: "Tasks",
        group: "workspace",
        actions: ["create_task", "assign_task"],
        knowledgeKinds: [],
      },
      {
        id: "calendar",
        label: "Calendar",
        group: "workspace",
        actions: ["check_availability"],
        knowledgeKinds: [],
      },
      {
        id: "files",
        label: "Files",
        group: "workspace",
        actions: [],
        knowledgeKinds: ["approved_documents"],
      },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    tools: [
      {
        id: "products",
        label: "Products",
        group: "sales",
        actions: [],
        knowledgeKinds: ["products"],
      },
      {
        id: "orders",
        label: "Orders",
        group: "sales",
        actions: [],
        knowledgeKinds: ["orders"],
      },
    ],
  },
];

export const AGENT_TOOLS: readonly AgentToolDefinition[] = AGENT_TOOL_GROUPS.flatMap(
  (group) => group.tools,
);

export function agentToolById(id: AgentToolId): AgentToolDefinition {
  return AGENT_TOOLS.find((tool) => tool.id === id)!;
}

export function toolForAction(action: AgentActionKey): AgentToolDefinition | undefined {
  return AGENT_TOOLS.find((tool) => tool.actions.includes(action));
}

const SAFE_TOOL_ACTION_LEVELS: Record<AgentActionKey, AgentPermissionLevel> = {
  read_workspace: "auto",
  read_client_records: "auto",
  read_conversations: "auto",
  check_availability: "auto",
  draft_content: "draft",
  create_task: "draft",
  draft_reply: "draft",
  prepare_report: "draft",
  monitor_campaign: "draft",
  qualify_lead: "draft",
  schedule_content: "approval",
  publish_content: "approval",
  send_reply: "approval",
  send_reminder: "approval",
  book_appointment: "approval",
  update_contact: "approval",
  assign_task: "approval",
  update_campaign: "approval",
  change_budget: "denied",
  delete_records: "denied",
  manage_permissions: "denied",
};

export function defaultToolActionLevel(
  action: AgentActionKey,
  template: AgentTemplate | undefined,
): AgentPermissionLevel {
  const templateLevel = template?.defaultGrants[action];
  return templateLevel && templateLevel !== "denied"
    ? templateLevel
    : SAFE_TOOL_ACTION_LEVELS[action];
}

export function isToolEnabled(
  tool: AgentToolDefinition,
  agent: Pick<AgentRecord, "grants" | "knowledge">,
): boolean {
  if (tool.actions.length) {
    return tool.actions.some((action) => grantLevel(agent.grants, action) !== "denied");
  }
  if (tool.knowledgeKinds.length) {
    return agent.knowledge.some(
      (source) => source.enabled && tool.knowledgeKinds.includes(source.kind),
    );
  }
  return false;
}

const TOOL_PREVIOUS_LEVEL_NOTE = "tool_previous_level:";

function previousToolLevel(note: string | undefined): AgentPermissionLevel | undefined {
  if (!note?.startsWith(TOOL_PREVIOUS_LEVEL_NOTE)) return undefined;
  const value = note.slice(TOOL_PREVIOUS_LEVEL_NOTE.length);
  return ["denied", "suggest", "draft", "approval", "auto"].includes(value)
    ? (value as AgentPermissionLevel)
    : undefined;
}

export function grantsWithToolToggled(
  grants: AgentGrant[],
  tool: AgentToolDefinition,
  enabled: boolean,
  options: { template?: AgentTemplate },
): AgentGrant[] {
  if (!tool.actions.length) return grants;
  const byAction = new Map<AgentActionKey, AgentGrant>(
    grants.map((grant) => [grant.action, { ...grant }]),
  );
  for (const action of tool.actions) {
    const existing = byAction.get(action);
    if (!enabled) {
      byAction.set(action, {
        action,
        level: "denied",
        note: `${TOOL_PREVIOUS_LEVEL_NOTE}${existing?.level ?? "denied"}`,
      });
      continue;
    }
    if (existing && existing.level !== "denied") continue;
    const remembered = previousToolLevel(existing?.note);
    const level = remembered ?? defaultToolActionLevel(action, options.template);
    byAction.set(action, { action, level });
  }
  return AGENT_ACTION_KEYS.map((action) => byAction.get(action) ?? { action, level: "denied" });
}

export function knowledgeWithToolToggled(
  knowledge: AgentKnowledgeSource[],
  tool: AgentToolDefinition,
  enabled: boolean,
): AgentKnowledgeSource[] {
  if (!tool.knowledgeKinds.length) return knowledge;
  return knowledge.map((source) =>
    tool.knowledgeKinds.includes(source.kind) ? { ...source, enabled } : source,
  );
}

export function enabledToolLabels(agent: Pick<AgentRecord, "grants" | "knowledge">): string[] {
  return AGENT_TOOLS.filter((tool) => isToolEnabled(tool, agent)).map((tool) => tool.label);
}
