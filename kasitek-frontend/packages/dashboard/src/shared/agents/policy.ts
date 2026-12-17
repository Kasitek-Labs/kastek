import {
  localInstantInZone,
  resolveTimeZone,
  wallTimeInZone,
  zonedDateKey,
} from "../lib/timezone";
import {
  AGENT_ACTION_KEYS,
  AGENT_ACTION_META,
  AGENT_CATEGORY_LABELS,
  AGENT_KNOWLEDGE_META,
  defaultGrants,
  grantLevel,
  grantsToRecord,
  levelLabelFor,
  normalizeGrantLevel,
  templateById,
  templatesForCategory,
} from "./templates";
import {
  capGrantForAutonomy,
  effectiveGrantLevelForAgent,
} from "./tools";
import type {
  AgentActionKey,
  AgentActorRole,
  AgentAutonomy,
  AgentGrant,
  AgentKnowledgeKind,
  AgentKnowledgeSource,
  AgentPermissionLevel,
  AgentRecord,
  AgentRun,
  AgentScopeInfo,
  AgentScopeKind,
  AgentTemplate,
  AgentTestPreview,
  AgentTrigger,
  AgentTriggerSchedule,
} from "./types";

export type AgentValidationResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
};

export type KnowledgeScopeContext = {
  scopeKind: AgentScopeKind;
  workspaceLabel: string;
  workspaceId: string;
  clientId?: string;
  timezone: string;
};

export function knowledgeVisibility(scopeKind: AgentScopeKind): AgentKnowledgeSource["visibility"] {
  if (scopeKind === "personal") return "personal";
  if (scopeKind === "agency_client" || scopeKind === "agency_portfolio") return "client";
  return "workspace";
}

export function createKnowledgeCatalog(context: KnowledgeScopeContext): AgentKnowledgeSource[] {
  const visibility = knowledgeVisibility(context.scopeKind);
  return (Object.keys(AGENT_KNOWLEDGE_META) as AgentKnowledgeKind[]).map((kind) => {
    const meta = AGENT_KNOWLEDGE_META[kind];
    const isWebsite = kind === "website";
    const isClientScope =
      context.scopeKind === "agency_client" || context.scopeKind === "agency_portfolio";
    let detail = meta.detail;
    if (kind === "business_profile") {
      detail = `${context.workspaceLabel} · ${context.timezone}`;
    } else if (kind === "authorized_records" && isClientScope) {
      detail = `Records visible in ${context.workspaceLabel} only`;
    } else if (kind === "campaigns" && isClientScope) {
      detail = `Campaigns belonging to ${context.workspaceLabel}`;
    } else if (kind === "contacts" && isClientScope) {
      detail = `Contacts in ${context.workspaceLabel}`;
    } else if (kind === "conversations" && isClientScope) {
      detail = `Conversations in ${context.workspaceLabel}`;
    }
    return {
      id: `knowledge_${kind}`,
      kind,
      label: meta.label,
      detail,
      visibility,
      freshness: meta.freshness,
      state: isWebsite ? "disconnected" : "connected",
      enabled: false,
      preview: isWebsite ? [] : meta.preview,
    };
  });
}

export function knowledgeForKinds(
  context: KnowledgeScopeContext,
  kinds: AgentKnowledgeKind[],
  enabledKinds: AgentKnowledgeKind[] = [],
): AgentKnowledgeSource[] {
  const catalog = createKnowledgeCatalog(context);
  const wanted = new Set(kinds);
  return catalog.map((source) => ({
    ...source,
    enabled: wanted.has(source.kind) ? enabledKinds.includes(source.kind) : false,
  }));
}

export function buildAgentKnowledge(
  context: KnowledgeScopeContext,
  template: AgentTemplate | undefined,
  prompt?: string,
): AgentKnowledgeSource[] {
  const kinds = new Set<AgentKnowledgeKind>([
    ...(template?.requiredKnowledge ?? []),
    ...(template?.recommendedKnowledge ?? []),
  ]);
  const lower = (prompt ?? "").toLowerCase();
  if (/brand\s*kit|brand voice|guideline/.test(lower)) kinds.add("brand_kit");
  if (/campaign|promotion|launch/.test(lower)) kinds.add("campaigns");
  if (/product|catalog|stock|price/.test(lower)) kinds.add("products");
  if (/service|booking|appointment|slot/.test(lower)) kinds.add("services");
  if (/contact|lead|customer/.test(lower)) kinds.add("contacts");
  if (/conversation|inbox|reply|message/.test(lower)) kinds.add("conversations");
  if (/report|metric|performance|cost per/.test(lower)) kinds.add("analytics");
  if (/faq|question|support/.test(lower)) kinds.add("faqs");
  if (/template/.test(lower)) kinds.add("templates");
  if (/\border|sale|refund|purchase/.test(lower)) kinds.add("orders");
  const catalog = createKnowledgeCatalog(context);
  return catalog.map((source) => ({
    ...source,
    enabled:
      kinds.has(source.kind) &&
      (source.state === "connected" || template?.requiredKnowledge.includes(source.kind) === true),
  }));
}

export function templateAndGrants(
  template: AgentTemplate,
): { grants: AgentGrant[]; triggers: AgentTrigger[] } {
  const grants = defaultGrants(template.defaultGrants);
  const triggers: AgentTrigger[] = template.defaultTriggers.map((item, index) => ({
    id: `trigger_${template.id}_${index}`,
    kind: item.kind,
    label: item.label,
    enabled: item.enabled ?? true,
    schedule: item.schedule
      ? { ...item.schedule, timezone: item.schedule.timezone || "Africa/Johannesburg" }
      : undefined,
    event: item.event,
    condition: item.condition,
    conditionConfig: item.conditionConfig ? { ...item.conditionConfig } : undefined,
  }));
  return { grants, triggers };
}

export type InferPromptResult = {
  supported: boolean;
  templateId?: string;
  createdAtPath: "describe";
  name: string;
  role: string;
  responsibilities: string[];
  instructions: string;
  knowledgeKinds: AgentKnowledgeKind[];
  grants: Partial<Record<AgentActionKey, AgentPermissionLevel>>;
  triggers: Array<{
    kind: AgentTrigger["kind"];
    label: string;
    enabled: boolean;
    schedule?: AgentTriggerSchedule;
    event?: AgentTrigger["event"];
    condition?: AgentTrigger["condition"];
    conditionConfig?: AgentTrigger["conditionConfig"];
  }>;
  missingInformation: string[];
  notes: string[];
  promptSeed: string;
  escalation?: string;
  promptSupported: boolean;
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function parseWeekday(prompt: string) {
  const lower = prompt.toLowerCase();
  if (/every\s+weekday|weekdays/.test(lower)) return { cadence: "weekdays" as const };
  if (/every\s+day|daily/.test(lower)) return { cadence: "daily" as const };
  if (/every\s+month|monthly/.test(lower)) return { cadence: "monthly" as const, dayOfMonth: 1 };
  for (let i = 0; i < WEEKDAYS.length; i += 1) {
    if (new RegExp(`\\b(?:every|each)\\s+${WEEKDAYS[i]}`).test(lower)) {
      return { cadence: "weekly" as const, weekday: i };
    }
  }
  return null;
}

function parseTime(prompt: string) {
  const match = prompt.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minutes = match[2] ? Number(match[2]) : 0;
  const suffix = match[3]?.toLowerCase();
  if (suffix === "pm" && hour < 12) hour += 12;
  if (suffix === "am" && hour === 12) hour = 0;
  if (hour < 0 || hour > 23 || minutes < 0 || minutes > 59) return null;
  return `${String(hour).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function parseThresholdMinor(prompt: string) {
  const match = prompt.match(/\bR\s*(\d+(?:[.,]\d{1,2})?)\b/i);
  if (!match) return undefined;
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * 100);
}

/**
 * Deterministic fixture for the plain-language creation path.
 * Supported prompts produce an editable configuration; unsupported prompts keep the
 * prompt text and fall back to manual configuration.
 */
export function inferAgentFromPrompt(
  prompt: string,
  options: {
    timezone: string;
    scopeKind: AgentScopeKind;
    customTemplates?: AgentTemplate[];
  },
): InferPromptResult {
  const text = prompt.trim();
  const lower = text.toLowerCase();
  const zone = resolveTimeZone(options.timezone);
  const base = {
    createdAtPath: "describe" as const,
    promptSeed: text,
    missingInformation: [] as string[],
    notes: [] as string[],
  };
  if (!text) {
    return {
      ...base,
      supported: false,
      promptSupported: false,
      name: "",
      role: "",
      responsibilities: [],
      instructions: "",
      knowledgeKinds: [],
      grants: {},
      triggers: [],
      missingInformation: ["Describe the job this agent should do."],
      notes: ["Start with a plain-language description or choose a template."],
    };
  }

  let template: AgentTemplate | undefined;
  if (/\b(?:monitor\w*|cost per|thresholds?|pacing|alerts?|analytics|performance)\b/.test(lower)) {
    template = templateById("campaign-analyst", options.customTemplates);
  } else if (/\b(?:qualif(?:y|ication)|leads?|prospects?|enquir(?:y|ies)|inquir(?:y|ies))\b/.test(lower)) {
    template = templateById("lead-qualifier", options.customTemplates);
  } else if (/\b(?:reports?|summar(?:y|ise|ize|ising|izing)|monthly)\b/.test(lower)) {
    template =
      options.scopeKind === "agency_client" || options.scopeKind === "agency_portfolio"
        ? templateById("client-reporting-assistant", options.customTemplates)
        : templateById("business-analyst", options.customTemplates);
  } else if (/\b(?:book(?:ing|ings)?|appointments?|slots?|availabilit(?:y|ies)|reserve)\b/.test(lower)) {
    template = templateById("booking-assistant", options.customTemplates);
  } else if (/\b(?:tasks?|checklists?|coordinate|deadlines?)\b/.test(lower)) {
    template = templateById("task-coordinator", options.customTemplates);
  } else if (/\b(?:guidelines?|brand\s+(?:review|consistency)|review\s+(?:the|this|content|draft|post)|creative\s+review)\b/.test(lower)) {
    template = templateById("brand-reviewer", options.customTemplates);
  } else if (/\b(?:social|instagram|facebook|captions?|posts?|content|creative|copy|draft|variants?|newsletters?)\b/.test(lower)) {
    template = templateById("content-creator", options.customTemplates);
  } else if (/\b(?:repl(?:y|ies)|inbox|messages?|follow[- ]?up|customers?)\b/.test(lower)) {
    template = templateById("sales-assistant", options.customTemplates);
  } else if (/\b(?:retention|inactive|lapsed)\b/.test(lower)) {
    template = templateById("customer-retention", options.customTemplates);
  } else if (/\b(?:reception|route|enquir(?:y|ies)|inquir(?:y|ies))\b/.test(lower)) {
    template = templateById("receptionist", options.customTemplates);
  } else if (/\b(?:products?|recommend)\b/.test(lower)) {
    template = templateById("product-advisor", options.customTemplates);
  } else if (/\b(?:account|clients?)\b/.test(lower)) {
    template = templateById("account-manager", options.customTemplates);
  } else if (/\b(?:brief|notes?|admin)\b/.test(lower)) {
    template = templateById("administrative-assistant", options.customTemplates);
  } else if (
    templatesForCategory("all", options.customTemplates).some((item) =>
      lower.includes(item.name.toLowerCase()),
    )
  ) {
    template = templatesForCategory("all", options.customTemplates).find((item) =>
      lower.includes(item.name.toLowerCase()),
    );
  }

  if (!template) {
    return {
      ...base,
      supported: false,
      promptSupported: false,
      name: "",
      role: "",
      responsibilities: [],
      instructions: text,
      knowledgeKinds: [],
      grants: {},
      triggers: [
        {
          kind: "on_request",
          label: "On request",
          enabled: true,
        },
      ],
      missingInformation: [
        "No preset matched this description yet. Continue with manual configuration.",
      ],
      notes: [
        "Your description is kept as the agent brief. Choose responsibilities, knowledge and permissions manually.",
      ],
    };
  }

  const templateDefaults = templateAndGrants(template);
  const grants: Partial<Record<AgentActionKey, AgentPermissionLevel>> = {
    ...template.defaultGrants,
  };
  const triggers: InferPromptResult["triggers"] = [
    { kind: "on_request", label: "On request", enabled: true },
  ];
  const responsibilities = [...template.responsibilities];
  const knowledgeKinds = [
    ...new Set([...template.requiredKnowledge, ...template.recommendedKnowledge]),
  ];
  const notes: string[] = [];
  const missingInformation: string[] = [];

  const scheduleSpec = parseWeekday(lower);
  if (scheduleSpec) {
    const explicitTime = parseTime(text);
    const time = explicitTime ?? "09:00";
    const schedule: AgentTriggerSchedule = {
      cadence: scheduleSpec.cadence,
      weekday: "weekday" in scheduleSpec ? scheduleSpec.weekday : undefined,
      dayOfMonth: "dayOfMonth" in scheduleSpec ? scheduleSpec.dayOfMonth : undefined,
      time,
      timezone: zone,
      missedRunPolicy: "skip",
    };
    triggers.push({
      kind: "schedule",
      label:
        scheduleSpec.cadence === "weekly" && scheduleSpec.weekday !== undefined
          ? `Every ${WEEKDAYS[scheduleSpec.weekday].charAt(0).toUpperCase() + WEEKDAYS[scheduleSpec.weekday].slice(1)} · ${time}`
          : `Scheduled · ${scheduleSpec.cadence} ${time}`,
      enabled: true,
      schedule,
    });
    if (!explicitTime) {
      notes.push(`No time was given, so the schedule defaults to ${time} in ${zone}.`);
    }
  }

  const thresholdMinor = parseThresholdMinor(text);
  if (/monitor|cost per|threshold|pacing/.test(lower)) {
    const metric = /cost per|qualified lead|cpl/.test(lower)
      ? "cost_per_qualified_lead"
      : "campaign_spend_pacing";
    triggers.push({
      kind: "condition",
      label:
        metric === "cost_per_qualified_lead"
          ? `Cost per qualified lead above R${((thresholdMinor ?? 5000) / 100).toFixed(0)}`
          : "Campaign pacing threshold",
      enabled: true,
      condition: "campaign_cost_per_lead",
      conditionConfig: {
        metric,
        thresholdMinor: thresholdMinor ?? 5000,
        period: "week",
        frequency: "daily",
        escalation: "Campaign owner",
      },
    });
    if (thresholdMinor === undefined) {
      missingInformation.push("Add the threshold amount for the campaign monitor.");
    }
  }

  for (const trigger of templateDefaults.triggers) {
    if (trigger.kind === "on_request") continue;
    if (trigger.kind === "schedule" && scheduleSpec) continue;
    if (trigger.kind === "condition" && /monitor|cost per|threshold|pacing/.test(lower)) continue;
    if (trigger.enabled) {
      triggers.push({
        kind: trigger.kind,
        label: trigger.label,
        enabled: true,
        event: trigger.event,
        condition: trigger.condition,
        conditionConfig: trigger.conditionConfig,
      });
    }
  }

  if (/approval|approve|review|send.*to me/.test(lower)) {
    if (AGENT_ACTION_META.publish_content.allowedLevels.includes("approval")) {
      grants.publish_content = "approval";
    }
  }
  if (/never\s+(?:send|message|publish)/.test(lower)) {
    grants.send_reply = "denied";
    grants.publish_content = "denied";
  }
  if (/cannot\s+(?:message|contact)|don't\s+message/.test(lower)) {
    grants.send_reply = "denied";
  }
  if (/every\s+monday|weekly/i.test(lower) && (options.scopeKind === "agency_client" || options.scopeKind === "agency_portfolio")) {
    // Client-scoped work remains client-local by default.
    notes.push("This agent is scoped to the selected client. Other clients are never included.");
  }

  const countMatch = lower.match(/\b(three|two|four|five|\d+)\b/);
  if (countMatch && template.id === "content-creator") {
    const label = countMatch[1];
    responsibilities[0] = `Draft ${label} editable content variants from approved briefs`;
  }

  return {
    supported: true,
    promptSupported: true,
    templateId: template.id,
    createdAtPath: "describe",
    name: template.name,
    role: template.role,
    responsibilities,
    instructions: template.instructions,
    knowledgeKinds,
    grants,
    triggers,
    missingInformation,
    notes,
    promptSeed: text,
    escalation: template.escalation,
  };
}

export function validateAgentConfig(
  agent: Pick<
    AgentRecord,
    | "name"
    | "role"
    | "ownerName"
    | "responsibilities"
    | "knowledge"
    | "grants"
    | "triggers"
    | "limits"
    | "templateId"
    | "status"
  >,
  options?: { customTemplates?: AgentTemplate[]; scopeTimezone?: string; currentStatus?: AgentRecord["status"] },
): AgentValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!agent.name.trim()) errors.push("Add an agent name.");
  if (!agent.role.trim()) errors.push("Add a role.");
  if (!agent.ownerName.trim()) errors.push("Choose an owner for this agent.");
  if (!agent.responsibilities.some((item) => item.trim())) {
    errors.push("Add at least one responsibility.");
  }
  const template = templateById(agent.templateId, options?.customTemplates);
  for (const kind of template?.requiredKnowledge ?? []) {
    const source = agent.knowledge.find((item) => item.kind === kind);
    if (!source) {
      errors.push(`Add ${AGENT_KNOWLEDGE_META[kind].label} to knowledge before activation.`);
    } else if (!source.enabled) {
      errors.push(`Enable ${AGENT_KNOWLEDGE_META[kind].label} before activation.`);
    } else if (source.state !== "connected") {
      errors.push(
        `${AGENT_KNOWLEDGE_META[kind].label} is ${source.state}. Reconnect or replace it before activation.`,
      );
    }
  }
  const enabledKnowledge = agent.knowledge.filter((source) => source.enabled);
  if (!enabledKnowledge.length) {
    warnings.push("Add at least one knowledge source so answers can cite evidence.");
  }
  for (const source of enabledKnowledge) {
    if (source.state === "revoked") {
      errors.push(`${source.label} access was revoked. Disable or replace it before activation.`);
    } else if (source.state === "disconnected") {
      warnings.push(`${source.label} is disconnected. The agent cannot use it until it is reconnected.`);
    } else if (source.state === "missing") {
      warnings.push(`${source.label} is missing and will be ignored.`);
    }
  }
  for (const grant of agent.grants) {
    const meta = AGENT_ACTION_META[grant.action];
    if (!meta.allowedLevels.includes(grant.level)) {
      errors.push(`${meta.label} cannot use ${levelLabelFor(grant.action, grant.level)}.`);
    }
  }
  const configuredGrants = grantsToRecord(agent.grants);
  if (configuredGrants.publish_content === "auto" || configuredGrants.send_reply === "auto") {
    errors.push("Automatic external actions are not enabled. Use approval required.");
  }
  if (
    configuredGrants.change_budget !== "denied" ||
    configuredGrants.delete_records !== "denied" ||
    configuredGrants.manage_permissions !== "denied"
  ) {
    errors.push("Budgets, record deletion and permission changes are never granted to agents.");
  }
  const enabledTriggers = agent.triggers.filter((trigger) => trigger.enabled);
  if (!enabledTriggers.length) {
    errors.push("Keep at least one trigger enabled.");
  }
  for (const trigger of enabledTriggers) {
    if (trigger.kind === "schedule") {
      const schedule = trigger.schedule;
      if (!schedule) {
        errors.push("Add schedule details for the scheduled trigger.");
        continue;
      }
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule.time)) {
        errors.push("Choose a valid schedule time.");
      }
      if (
        schedule.cadence === "weekly" &&
        (schedule.weekday === undefined || schedule.weekday < 0 || schedule.weekday > 6)
      ) {
        errors.push("Choose a weekday for the weekly trigger.");
      }
      if (
        schedule.cadence === "monthly" &&
        (schedule.dayOfMonth === undefined ||
          schedule.dayOfMonth < 1 ||
          schedule.dayOfMonth > 31)
      ) {
        errors.push("Choose a day from 1 to 31 for the monthly trigger.");
      }
      if (schedule.endDate && !/^\d{4}-\d{2}-\d{2}$/.test(schedule.endDate)) {
        errors.push("Enter a valid end date.");
      }
      if (!Number.isFinite(localInstantInZone(`${zonedDateKey(Date.now(), schedule.timezone)}T${schedule.time}`, schedule.timezone)) && schedule.timezone) {
        const probe = resolveTimeZone(schedule.timezone, options?.scopeTimezone);
        const valid = localInstantInZone(`${zonedDateKey(Date.now(), probe)}T${schedule.time}`, probe);
        if (!Number.isFinite(valid)) errors.push("The schedule time is not valid in this timezone.");
      }
    }
  }
  if (!Number.isInteger(agent.limits.dailyRunLimit) || agent.limits.dailyRunLimit < 1) {
    errors.push("Daily run limit must be at least 1.");
  }
  if (!Number.isFinite(agent.limits.monthlyCostCeilingMinor) || agent.limits.monthlyCostCeilingMinor < 0) {
    errors.push("Monthly cost ceiling must be zero or more.");
  }
  if (!Number.isInteger(agent.limits.stopAfterFailures) || agent.limits.stopAfterFailures < 0) {
    errors.push("Failure stop threshold must be zero or more.");
  }
  if (!configuredGrants.read_workspace || configuredGrants.read_workspace === "denied") {
    warnings.push("Agent cannot read workspace context, so answers will be limited.");
  }
  if (agent.status === "archived" && options?.currentStatus !== "archived") {
    warnings.push("Archived agents cannot run or receive assignments.");
  }
  return { valid: errors.length === 0, errors, warnings };
}

export function ownerChangeError(
  agent: AgentRecord,
  nextOwner: string,
  runs: AgentRun[],
): string | undefined {
  if (nextOwner.trim() === agent.ownerName.trim()) return undefined;
  if (!nextOwner.trim()) return "Choose an owner for this agent.";
  if (agent.status === "draft" || agent.status === "paused" || agent.status === "archived") return undefined;
  const activeObligations = runs.filter(
    (run) =>
      run.agentId === agent.id &&
      ["queued", "running", "awaiting_approval"].includes(run.status),
  ).length;
  if (activeObligations > 0) {
    return "Reassign active obligations before removing the owner. Complete, pause or cancel pending work first.";
  }
  return undefined;
}

export function summarizeAccess(grants: AgentGrant[], autonomy?: AgentAutonomy) {
  const allowed: string[] = [];
  const suggestionOnly: string[] = [];
  const approvalRequired: string[] = [];
  const denied: string[] = [];
  const levels = AGENT_ACTION_KEYS.map((action) => {
    const stored = grantLevel(grants, action);
    return {
      action,
      level: autonomy ? capGrantForAutonomy(action, stored, autonomy) : stored,
    };
  });
  for (const { action, level } of levels) {
    const meta = AGENT_ACTION_META[action];
    if (level === "denied") denied.push(meta.label);
    else if (level === "suggest") suggestionOnly.push(meta.label);
    else if (level === "draft") allowed.push(`${meta.label} (editable drafts only)`);
    else if (level === "approval") approvalRequired.push(meta.label);
    else allowed.push(`${meta.label} (automatic)`);
  }
  const requiresApproval = levels
    .filter((entry) => entry.level === "approval")
    .map((entry) => AGENT_ACTION_META[entry.action].label);
  return {
    allowed,
    suggestionOnly,
    approvalRequired,
    denied,
    requiresApproval,
    approvalSentence: requiresApproval.length
      ? `${requiresApproval.join(", ")} need approval from an eligible workspace owner or admin.`
      : "No actions require approval yet.",
  };
}

export function scopePermissions(
  role: AgentActorRole,
  scopeKind: AgentScopeKind,
  isCurrentUserOwner: boolean,
): Pick<AgentScopeInfo, "canCreate" | "canManage" | "canRun" | "canApprove" | "isReviewer"> {
  const reviewer = role === "reviewer";
  if (reviewer) {
    return {
      canCreate: false,
      canManage: false,
      canRun: false,
      canApprove: true,
      isReviewer: true,
    };
  }
  if (role === "client") {
    return { canCreate: false, canManage: false, canRun: false, canApprove: false, isReviewer: false };
  }
  const isOwner = role === "owner";
  const canManage = isOwner || role === "editor" && isCurrentUserOwner;
  if (scopeKind === "personal") {
    return { canCreate: isOwner, canManage: isOwner, canRun: isOwner, canApprove: isOwner, isReviewer: false };
  }
  if (scopeKind === "agency_portfolio") {
    return { canCreate: canManage, canManage, canRun: true, canApprove: canManage, isReviewer: false };
  }
  return {
    canCreate: canManage,
    canManage,
    canRun: role === "owner" || role === "editor",
    canApprove: canManage,
    isReviewer: false,
  };
}

export function effectiveKnowledgeForScope(agent: AgentRecord, scope: AgentScopeInfo) {
  if (scope.isReviewer) return [];
  if (scope.kind === "agency_client" || scope.kind === "agency_portfolio") {
    return agent.knowledge.filter(
      (source) => source.enabled && source.visibility === "client" && source.state === "connected",
    );
  }
  if (scope.kind === "personal") {
    return agent.knowledge.filter(
      (source) => source.enabled && source.visibility === "personal" && source.state === "connected",
    );
  }
  return agent.knowledge.filter(
    (source) => source.enabled && source.visibility === "workspace" && source.state === "connected",
  );
}

export function canGrant(action: AgentActionKey, level: AgentPermissionLevel) {
  return AGENT_ACTION_META[action].allowedLevels.includes(level);
}

export function levelOptions(action: AgentActionKey) {
  return AGENT_ACTION_META[action].allowedLevels;
}

export function normalizeGrants(grants: AgentGrant[]): AgentGrant[] {
  const map = grantsToRecord(grants);
  return AGENT_ACTION_KEYS.map((action) => ({
    action,
    level: normalizeGrantLevel(action, map[action]),
  }));
}

export function categoryLabel(category: AgentTemplate["category"]) {
  return AGENT_CATEGORY_LABELS[category];
}

export function resolveScheduleInstant(dayKey: string, schedule: AgentTriggerSchedule) {
  const zone = resolveTimeZone(schedule.timezone);
  let instant = localInstantInZone(`${dayKey}T${schedule.time}`, zone);
  if (Number.isFinite(instant)) return instant;
  // Spring-forward DST gaps: move forward in wall-clock time until the local time exists.
  const nominalUtc = Date.parse(`${dayKey}T${schedule.time}:00Z`);
  for (let attempt = 1; attempt <= 12; attempt += 1) {
    const wall = new Date(nominalUtc + attempt * 15 * 60_000).toISOString().slice(0, 16).replace("T", " ");
    const candidate = localInstantInZone(wall.replace(" ", "T"), zone);
    if (Number.isFinite(candidate)) return candidate;
  }
  return NaN;
}

function dayKeyFromMs(ms: number, zone: string) {
  return zonedDateKey(ms, zone);
}

function addDaysToKey(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

function weekdayOfKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function daysInMonthKey(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Returns the first scheduled instant strictly after `fromMs`, or null if ended.
 * Ambiguous fall-back DST times resolve to an instant; spring-forward gaps shift
 * forward to the next valid local time on the same day.
 */
export function nextScheduleRun(
  schedule: AgentTriggerSchedule,
  fromMs: number,
  timezone?: string,
): number | null {
  const zone = resolveTimeZone(schedule.timezone || timezone);
  const startKey = dayKeyFromMs(fromMs, zone);
  for (let offset = 0; offset < 800; offset += 1) {
    const key = addDaysToKey(startKey, offset);
    if (schedule.endDate && key > schedule.endDate) return null;
    const weekday = weekdayOfKey(key);
    if (schedule.cadence === "weekdays" && (weekday === 0 || weekday === 6)) continue;
    if (schedule.cadence === "weekly" && weekday !== (schedule.weekday ?? 1)) continue;
    if (schedule.cadence === "monthly") {
      const desired = schedule.dayOfMonth ?? 1;
      const clamped = Math.min(desired, daysInMonthKey(key));
      const day = Number(key.slice(-2));
      if (day !== clamped) continue;
    }
    const instant = resolveScheduleInstant(key, { ...schedule, timezone: zone });
    if (Number.isFinite(instant) && instant > fromMs) return instant;
  }
  return null;
}

export function describeTrigger(
  trigger: AgentTrigger,
  timezone?: string,
  fromMs = Date.now(),
) {
  if (trigger.kind === "schedule" && trigger.schedule) {
    const schedule = trigger.schedule;
    const zone = resolveTimeZone(schedule.timezone || timezone);
    const days =
      schedule.cadence === "daily"
        ? "Every day"
        : schedule.cadence === "weekdays"
          ? "Every weekday"
          : schedule.cadence === "weekly"
            ? `Every ${["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][schedule.weekday ?? 1]}`
            : `Monthly on day ${schedule.dayOfMonth ?? 1}`;
    const next = nextScheduleRun(schedule, fromMs, zone);
    const nextLabel = next
      ? new Intl.DateTimeFormat("en-ZA", {
          timeZone: zone,
          weekday: "short",
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        }).format(next)
      : "No future run";
    return `${days} at ${schedule.time} · ${zone} · next ${nextLabel}`;
  }
  if (trigger.kind === "condition" && trigger.condition) {
    const threshold = trigger.conditionConfig?.thresholdMinor;
    const base = trigger.label;
    return threshold ? `${base} · R${(threshold / 100).toFixed(2)}` : base;
  }
  if (trigger.kind === "event") {
    return trigger.label;
  }
  if (trigger.kind === "assignment") return "When work is assigned to this agent";
  if (trigger.kind === "mention") return "When mentioned in a conversation or comment";
  if (trigger.kind === "on_request") return "Whenever someone asks or assigns work";
  return trigger.label;
}

export type PeriodUsage = {
  periodStart: number;
  periodEnd: number;
  dayStart: number;
  runsThisPeriod: number;
  runsToday: number;
  completedRuns: number;
  failedRuns: number;
  pendingApprovals: number;
  costThisPeriodMinor: number;
  unitsThisPeriod: number;
};

export function periodBounds(now: number, timezone: string) {
  const zone = resolveTimeZone(timezone);
  const dayKey = zonedDateKey(now, zone);
  const monthKey = `${dayKey.slice(0, 7)}-01`;
  const dayStart = localInstantInZone(`${dayKey}T00:00`, zone);
  const periodStart = localInstantInZone(`${monthKey}T00:00`, zone);
  const nextMonthKey = addDaysToKey(
    `${new Date(Date.UTC(Number(monthKey.slice(0, 4)), Number(monthKey.slice(5, 7)), 1)).toISOString().slice(0, 10)}`,
    0,
  );
  // Compute next month by rolling the first of the next month.
  const [y, m] = monthKey.split("-").map(Number);
  const nextFirst = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  const periodEnd = localInstantInZone(`${nextFirst}T00:00`, zone);
  return {
    dayStart: Number.isFinite(dayStart) ? dayStart : now - (now % 86_400_000),
    periodStart: Number.isFinite(periodStart) ? periodStart : now - 30 * 86_400_000,
    periodEnd: Number.isFinite(periodEnd) ? periodEnd : now + 30 * 86_400_000,
    monthKey,
    nextMonthKey,
  };
}

export function usageSummary(
  runs: AgentRun[],
  agentId: string,
  now: number,
  timezone: string,
): PeriodUsage {
  const bounds = periodBounds(now, timezone);
  const relevant = runs.filter((run) => run.agentId === agentId);
  const period = relevant.filter(
    (run) => run.createdAt >= bounds.periodStart && run.createdAt < bounds.periodEnd,
  );
  const today = relevant.filter(
    (run) => run.createdAt >= bounds.dayStart && run.createdAt < bounds.dayStart + 86_400_000,
  );
  const pendingApprovals = relevant.reduce(
    (count, run) => count + run.actions.filter((action) => action.status === "pending").length,
    0,
  );
  return {
    periodStart: bounds.periodStart,
    periodEnd: bounds.periodEnd,
    dayStart: bounds.dayStart,
    runsThisPeriod: period.length,
    runsToday: today.filter((run) => !["cancelled"].includes(run.status)).length,
    completedRuns: period.filter((run) => run.status === "completed").length,
    failedRuns: period.filter((run) => run.status === "failed").length,
    pendingApprovals,
    costThisPeriodMinor: period.reduce((sum, run) => sum + (run.costMinor || 0), 0),
    unitsThisPeriod: period.reduce((sum, run) => sum + (run.usageUnits || 0), 0),
  };
}

export function limitCheck(
  agent: AgentRecord,
  runs: AgentRun[],
  now: number,
  timezone: string,
  estimatedCostMinor = 0,
) {
  const usage = usageSummary(runs, agent.id, now, timezone);
  if (agent.status !== "active") {
    return {
      allowed: false,
      reason:
        agent.status === "paused"
          ? "Agent is paused and cannot start new work."
          : agent.status === "draft"
            ? "Activate the agent before running work."
            : "Archived agents cannot start new work.",
      usage,
    };
  }
  if (usage.runsToday >= agent.limits.dailyRunLimit) {
    return {
      allowed: false,
      reason: `Daily run limit reached (${usage.runsToday}/${agent.limits.dailyRunLimit}). Raise the limit or resume tomorrow.`,
      usage,
    };
  }
  if (
    agent.limits.monthlyCostCeilingMinor > 0 &&
    usage.costThisPeriodMinor + estimatedCostMinor > agent.limits.monthlyCostCeilingMinor
  ) {
    return {
      allowed: false,
      reason: `Monthly usage ceiling reached. Increase the ceiling or wait for the next period.`,
      usage,
    };
  }
  const consecutiveFailures = runs
    .filter((run) => run.agentId === agent.id)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, agent.limits.stopAfterFailures || 1);
  if (
    agent.limits.stopAfterFailures > 0 &&
    consecutiveFailures.length >= agent.limits.stopAfterFailures &&
    consecutiveFailures.every((run) => run.status === "failed")
  ) {
    return {
      allowed: false,
      reason: `Stopped after ${agent.limits.stopAfterFailures} failed run(s). Review the failures and resume.`,
      usage,
    };
  }
  return { allowed: true, reason: undefined, usage };
}

export function buildTestPreview(
  agent: AgentRecord,
  input: string,
  evidence: AgentTestPreview["evidence"],
  planned: Array<{ kind: AgentActionKey; label: string; detail: string }>,
  options?: { customTemplates?: AgentTemplate[]; now?: number; timezone?: string },
): AgentTestPreview {
  const validation = validateAgentConfig(agent, {
    customTemplates: options?.customTemplates,
    scopeTimezone: options?.timezone,
  });
  const actions = planned.map((item) => {
    const permission = effectiveGrantLevelForAgent(agent, item.kind);
    const meta = AGENT_ACTION_META[item.kind];
    let effect = meta.effect;
    if (permission === "denied") effect = "Blocked by access settings";
    else if (permission === "suggest") effect = "Suggestion only · no business effect";
    else if (permission === "approval") effect = `Held for human approval · ${meta.effect}`;
    else if (permission === "draft") effect = `Editable internal record · ${meta.effect}`;
    return {
      kind: item.kind,
      label: item.label,
      detail: item.detail,
      permission,
      effect,
    };
  });
  const allowedKinds = actions.filter((item) => item.permission !== "denied");
  const estimatedCostMinor = Math.min(
    agent.limits.monthlyCostCeilingMinor || 10000,
    25 + allowedKinds.length * 15,
  );
  const restrictions = [
    ...actions
      .filter((item) => item.permission === "denied")
      .map((item) => `${item.label}: not permitted by access settings`),
    ...(agent.grants
      .filter((grant) => grant.level === "denied" && AGENT_ACTION_META[grant.action].group === "Sensitive")
      .slice(0, 3)
      .map((grant) => `${AGENT_ACTION_META[grant.action].label}: never allowed for agents`)),
  ];
  return {
    input: input.trim() || "No test input provided.",
    evidence,
    actions,
    restrictions,
    estimatedCostMinor,
    estimatedUnits: Math.max(1, allowedKinds.length),
    escalation: templateById(agent.templateId, options?.customTemplates)?.escalation ??
      "Escalate blockers to the workspace owner.",
    valid: validation.valid && Boolean(input.trim()),
    errors: [
      ...validation.errors,
      ...(!input.trim() ? ["Add a test request to preview the result."] : []),
    ],
    ...(validation.warnings.length ? { restrictions: [...restrictions, ...validation.warnings] } : {}),
  };
}

export function canExecuteInScope(scope: AgentScopeInfo, agent: AgentRecord) {
  if (scope.isReviewer) return false;
  if (scope.kind === "agency_client" && agent.clientId !== scope.clientId) return false;
  if (scope.kind === "organization" && agent.clientId) return false;
  return scope.canRun;
}

export function canManageAgent(scope: AgentScopeInfo) {
  return scope.canManage && !scope.isReviewer;
}
