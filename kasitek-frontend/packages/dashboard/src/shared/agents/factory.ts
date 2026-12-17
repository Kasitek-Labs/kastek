import {
  AGENT_ACTION_KEYS,
  ALL_TEMPLATES,
  CUSTOMER_SUPPORT_PROTOTYPE,
  defaultGrants,
  normalizeGrantLevel,
  templateById,
} from "./templates";
import {
  buildAgentKnowledge,
  inferAgentFromPrompt,
  templateAndGrants,
  type KnowledgeScopeContext,
  type InferPromptResult,
} from "./policy";
import { autonomyFor, DEFAULT_AGENT_AUTONOMY } from "./tools";
import type {
  AgentCreationPath,
  AgentRecord,
  AgentScopeKind,
  AgentTemplate,
  AgentTrigger,
  AgentsState,
} from "./types";

export type AgentFactoryContext = {
  product: "growth" | "agency";
  workspaceId: string;
  clientId?: string;
  workspaceLabel: string;
  timezone: string;
  scopeKind: AgentScopeKind;
  ownerName: string;
  ownerId?: string;
  actorName?: string;
};

const AGENT_TONES = ["amber", "emerald", "slate", "rose", "violet"] as const;

export function agentInitials(name: string) {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "AI";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function agentTone(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return AGENT_TONES[Math.abs(hash) % AGENT_TONES.length];
}

export function newAgentId(existingIds: Set<string>, now = Date.now()) {
  let index = existingIds.size + 1;
  while (existingIds.has(`agent_${now}_${index}`)) index += 1;
  return `agent_${now}_${index}`;
}

export function newTriggerId() {
  return `trigger_${Math.random().toString(36).slice(2, 10)}`;
}

export function defaultLimits() {
  return {
    dailyRunLimit: 20,
    monthlyCostCeilingMinor: 5000,
    stopAfterFailures: 3,
  };
}

function baseTrigger(
  kind: AgentTrigger["kind"],
  label: string,
  timezone: string,
  enabled = true,
): AgentTrigger {
  return {
    id: newTriggerId(),
    kind,
    label,
    enabled,
    schedule:
      kind === "schedule"
        ? {
            cadence: "weekly",
            weekday: 1,
            time: "09:00",
            timezone,
            missedRunPolicy: "skip",
          }
        : undefined,
  };
}

export function blankDraft(
  context: AgentFactoryContext,
  options: {
    id: string;
    now: number;
    name?: string;
    role?: string;
    instructions?: string;
    responsibilities?: string[];
    promptSeed?: string;
    creationPath?: AgentCreationPath;
  },
): AgentRecord {
  const now = options.now;
  return {
    id: options.id,
    schema: 1,
    name: options.name ?? "",
    role: options.role ?? "",
    initials: agentInitials(options.name ?? "AI"),
    tone: agentTone(options.name || options.id),
    ownerName: context.ownerName,
    ownerId: context.ownerId,
    product: context.product,
    workspaceId: context.workspaceId,
    clientId: context.clientId,
    scopeKind: context.scopeKind,
    creationPath: options.creationPath ?? "blank",
    autonomy: DEFAULT_AGENT_AUTONOMY,
    promptSeed: options.promptSeed,
    responsibilities: options.responsibilities ?? [],
    instructions: options.instructions ?? "",
    status: "draft",
    configRevision: 1,
    knowledge: buildAgentKnowledge(
      context as KnowledgeScopeContext,
      undefined,
      options.promptSeed,
    ),
    grants: defaultGrants({
      read_workspace: "auto",
      create_task: "draft",
    }),
    triggers: [baseTrigger("on_request", "On request", context.timezone, true)],
    limits: defaultLimits(),
    createdAt: now,
    updatedAt: now,
  };
}

export function applyTemplateConfig(
  draft: AgentRecord,
  template: AgentTemplate,
  context: AgentFactoryContext,
  options?: { prompt?: string; now?: number },
): AgentRecord {
  const now = options?.now ?? Date.now();
  const defaults = templateAndGrants(template);
  const triggers: AgentTrigger[] = defaults.triggers.map((trigger) => ({
    ...trigger,
    id: newTriggerId(),
    schedule: trigger.schedule
      ? { ...trigger.schedule, timezone: context.timezone }
      : undefined,
  }));
  if (template.id === "customer-support") {
    triggers.push(baseTrigger("event", "Customer question in test channel", context.timezone, false));
  }
  return {
    ...draft,
    templateId: template.id,
    templateRevision: template.revision ?? 1,
    autonomy: DEFAULT_AGENT_AUTONOMY,
    name: draft.name.trim() || template.name,
    role: draft.role.trim() || template.role,
    initials: agentInitials(draft.name.trim() || template.name),
    tone: agentTone(draft.name.trim() || template.name),
    responsibilities: [...template.responsibilities],
    instructions: template.instructions,
    knowledge: buildAgentKnowledge(
      context as KnowledgeScopeContext,
      template,
      options?.prompt,
    ),
    grants: defaults.grants,
    triggers,
    limits: defaultLimits(),
    prototype: template.customerFacing
      ? {
          supportDays: [1, 2, 3, 4, 5],
          supportStart: "09:00",
          supportEnd: "17:00",
          timezone: context.timezone,
          ...(draft.prototype ?? {}),
        }
      : draft.prototype,
    updatedAt: now,
  };
}

export function draftFromTemplate(
  template: AgentTemplate,
  context: AgentFactoryContext,
  options: { id: string; now: number; prompt?: string },
): AgentRecord {
  const base = blankDraft(context, {
    id: options.id,
    now: options.now,
    name: template.name,
    role: template.role,
    creationPath: "template",
  });
  return applyTemplateConfig(base, template, context, options);
}

export type DescribeDraftResult = {
  agent: AgentRecord;
  inference: InferPromptResult;
};

export function draftFromPrompt(
  prompt: string,
  context: AgentFactoryContext,
  options: { id: string; now: number; customTemplates?: AgentTemplate[] },
): DescribeDraftResult {
  const inference = inferAgentFromPrompt(prompt, {
    timezone: context.timezone,
    scopeKind: context.scopeKind,
    customTemplates: options.customTemplates,
  });
  const template = inference.templateId
    ? templateById(inference.templateId, options.customTemplates)
    : undefined;
  if (inference.supported && template) {
    const base = blankDraft(context, {
      id: options.id,
      now: options.now,
      name: inference.name,
      role: inference.role,
      instructions: inference.instructions,
      responsibilities: inference.responsibilities,
      promptSeed: prompt,
      creationPath: "describe",
    });
    const withTemplate = applyTemplateConfig(base, template, context, {
      prompt,
      now: options.now,
    });
    const mergedGrants = defaultGrants({
      ...Object.fromEntries(withTemplate.grants.map((grant) => [grant.action, grant.level])),
      ...inference.grants,
    });
    const inferredTriggers: AgentTrigger[] = inference.triggers.map((trigger, index) => ({
      id: `trigger_${template.id}_inferred_${index}_${options.now}`,
      kind: trigger.kind,
      label: trigger.label,
      enabled: trigger.enabled,
      schedule: trigger.schedule
        ? { ...trigger.schedule, timezone: trigger.schedule.timezone || context.timezone }
        : undefined,
      event: trigger.event,
      condition: trigger.condition,
      conditionConfig: trigger.conditionConfig ? { ...trigger.conditionConfig } : undefined,
    }));
    return {
      inference,
      agent: {
        ...withTemplate,
        responsibilities: inference.responsibilities,
        instructions: inference.instructions,
        promptSeed: prompt,
        creationPath: "describe",
        templateId: template.id,
        grants: mergedGrants,
        triggers: inferredTriggers,
        knowledge: withTemplate.knowledge.map((source) => ({
          ...source,
          enabled: inference.knowledgeKinds.includes(source.kind),
        })),
        updatedAt: options.now,
      },
    };
  }
  return {
    inference,
    agent: blankDraft(context, {
      id: options.id,
      now: options.now,
      name: inference.name,
      role: inference.role,
      responsibilities: inference.responsibilities,
      instructions: inference.instructions || prompt,
      promptSeed: prompt,
      creationPath: "describe",
    }),
  };
}

export function duplicateAgentDraft(
  source: AgentRecord,
  context: AgentFactoryContext,
  options: { id: string; now: number },
): AgentRecord {
  const name = `${source.name || "Untitled agent"} copy`;
  const template = templateById(source.templateId);
  const triggers: AgentTrigger[] = [
    baseTrigger("on_request", "On request", context.timezone, true),
  ];
  if (template?.customerFacing || source.templateId === CUSTOMER_SUPPORT_PROTOTYPE.id) {
    // Customer-facing copies stay in draft and channels stay inactive until tested.
  }
  return {
    ...structuredClone(source),
    id: options.id,
    schema: 1,
    name,
    role: source.role || template?.role || "",
    initials: agentInitials(name),
    tone: agentTone(name),
    ownerName: context.ownerName,
    ownerId: context.ownerId,
    product: context.product,
    workspaceId: context.workspaceId,
    clientId: context.clientId,
    scopeKind: context.scopeKind,
    creationPath: "duplicate",
    autonomy: autonomyFor(source),
    status: "draft",
    configRevision: 1,
    activeRevision: undefined,
    activatedAt: undefined,
    pausedAt: undefined,
    archivedAt: undefined,
    lastActivityAt: undefined,
    lastTestedAt: undefined,
    createdAt: options.now,
    updatedAt: options.now,
    // Duplicates start without prior grants, live connections or activity.
    knowledge: (source.knowledge ?? []).map((item) => ({
      ...item,
      enabled: false,
      state: item.kind === "website" ? "disconnected" : item.state,
    })),
    grants: defaultGrants({
      read_workspace: "auto",
      create_task: "draft",
    }),
    triggers,
    limits: defaultLimits(),
  };
}

export function agentToTemplate(agent: AgentRecord, name: string): AgentTemplate {
  const template = templateById(agent.templateId);
  return {
    id: `custom_${agent.id}_${Date.now().toString(36)}`,
    category: template?.category ?? "operations",
    name,
    role: agent.role,
    summary: agent.responsibilities[0] ?? template?.summary ?? "Reusable workspace agent configuration.",
    responsibilities: [...agent.responsibilities],
    instructions: agent.instructions,
    recommendedKnowledge: agent.knowledge
      .filter((source) => source.enabled)
      .map((source) => source.kind),
    requiredKnowledge: agent.knowledge
      .filter((source) => source.enabled)
      .slice(0, 1)
      .map((source) => source.kind),
    defaultGrants: Object.fromEntries(
      agent.grants.map((grant) => [grant.action, normalizeGrantLevel(grant.action, grant.level)]),
    ),
    defaultTriggers: agent.triggers.map((trigger) => ({
      kind: trigger.kind,
      label: trigger.label,
      enabled: trigger.kind === "on_request",
      schedule: trigger.schedule,
      event: trigger.event,
      condition: trigger.condition,
      conditionConfig: trigger.conditionConfig,
    })),
    approvalDefaults: template?.approvalDefaults ?? ["External actions require approval."],
    exampleTask: template?.exampleTask ?? "Run a test task",
    sampleInput: template?.sampleInput ?? "Summarise this workspace request.",
    sampleResult: template?.sampleResult ?? "An editable internal draft; no external actions.",
    escalation: template?.escalation ?? "Escalate blockers to the workspace owner.",
    custom: true,
    sourceAgentId: agent.id,
    revision: 1,
  };
}

export function customTemplateToAgentDraft(
  template: AgentTemplate,
  context: AgentFactoryContext,
  options: { id: string; now: number },
): AgentRecord {
  const base = blankDraft(context, {
    id: options.id,
    now: options.now,
    name: template.name,
    role: template.role,
    instructions: template.instructions,
    responsibilities: [...template.responsibilities],
    creationPath: "template",
  });
  const grants = defaultGrants(template.defaultGrants);
  const triggers: AgentTrigger[] = template.defaultTriggers.map((item, index) => ({
    id: `trigger_custom_${index}_${options.now}`,
    kind: item.kind,
    label: item.label,
    enabled: item.enabled ?? true,
    schedule: item.schedule
      ? { ...item.schedule, timezone: item.schedule.timezone || context.timezone }
      : undefined,
    event: item.event,
    condition: item.condition,
    conditionConfig: item.conditionConfig ? { ...item.conditionConfig } : undefined,
  }));
  const kinds = [...new Set([...template.requiredKnowledge, ...template.recommendedKnowledge])];
  return {
    ...base,
    templateId: template.id,
    templateRevision: template.revision ?? 1,
    knowledge: buildAgentKnowledge(context as KnowledgeScopeContext, template),
    grants,
    triggers: triggers.length ? triggers : [baseTrigger("on_request", "On request", context.timezone)],
    responsibilities: [...template.responsibilities],
    instructions: template.instructions,
  };
}

export function emptyAgentsState(): AgentsState {
  return {
    schema: 1,
    revision: 0,
    agents: [],
    runs: [],
    activity: [],
    chats: [],
    customTemplates: [],
    processedEvents: {},
  };
}

export function findTemplateForDraft(
  agent: Pick<AgentRecord, "templateId">,
  customTemplates: AgentTemplate[] = [],
) {
  return templateById(agent.templateId, customTemplates);
}

export function allTemplateIds() {
  return ALL_TEMPLATES.map((item) => item.id);
}

export function ensureEveryActionGranted(agent: AgentRecord) {
  const existing = new Set(agent.grants.map((grant) => grant.action));
  const missing = AGENT_ACTION_KEYS.filter((key) => !existing.has(key)).map((action) => ({
    action,
    level: "denied" as const,
  }));
  return missing.length ? [...agent.grants, ...missing] : agent.grants;
}

export function customerSupportDraft(
  context: AgentFactoryContext,
  options: { id: string; now: number },
) {
  return draftFromTemplate(CUSTOMER_SUPPORT_PROTOTYPE, context, options);
}
