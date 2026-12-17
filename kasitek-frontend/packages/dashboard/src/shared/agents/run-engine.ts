import { localInstantInZone, resolveTimeZone, zonedDateKey } from "../lib/timezone";
import { AGENT_ACTION_KEYS, AGENT_ACTION_META, grantLevel, normalizeGrantLevel } from "./templates";
import {
  effectiveKnowledgeForScope,
  nextScheduleRun,
  normalizeGrants,
} from "./policy";
import type {
  AgentActionKey,
  AgentActionPayload,
  AgentActivityKind,
  AgentEvidenceRef,
  AgentGrant,
  AgentPermissionLevel,
  AgentRecord,
  AgentRun,
  AgentRunAction,
  AgentRunInput,
  AgentRunOutput,
  AgentRunStatus,
  AgentScopeInfo,
  AgentTriggerCondition,
  AgentTriggerEvent,
  AgentTriggerKind,
  AgentTrigger,
  DraftContentPayload,
} from "./types";

export type RunEngineScope = Pick<
  AgentScopeInfo,
  "key" | "product" | "workspaceId" | "clientId" | "label" | "timezone" | "kind"
> & {
  workspaceLabel?: string;
};

export type PlanRunOptions = {
  now: number;
  timezone: string;
  workspaceLabel: string;
  runId: string;
  requestedBy?: string;
  contextEvidence?: AgentEvidenceRef[];
  unavailable?: boolean;
  unavailableReason?: string;
};

const DAY_NAMES = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function addDaysKey(key: string, days: number) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function weekdayOfKey(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function nextWeekdayKey(now: number, tz: string, weekday: number, includeToday = false) {
  const today = zonedDateKey(now, tz);
  const todayWeekday = weekdayOfKey(today);
  let delta = (weekday - todayWeekday + 7) % 7;
  if (delta === 0 && !includeToday) delta = 7;
  return addDaysKey(today, delta);
}

function dueDateForInstruction(instruction: string, now: number, tz: string) {
  const lower = instruction.toLowerCase();
  for (let i = 0; i < DAY_NAMES.length; i += 1) {
    if (new RegExp(`\\b(?:due\\s+|by\\s+|for\\s+)?${DAY_NAMES[i]}\\b`).test(lower)) {
      return nextWeekdayKey(now, tz, i);
    }
  }
  if (/tomorrow/.test(lower)) return addDaysKey(zonedDateKey(now, tz), 1);
  if (/today/.test(lower)) return zonedDateKey(now, tz);
  return nextWeekdayKey(now, tz, 5);
}

function topicFromInstruction(instruction: string) {
  const stop = new Set([
    "and",
    "for",
    "due",
    "by",
    "on",
    "the",
    "to",
    "a",
    "an",
    "of",
    "in",
    "with",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
    "today",
    "tomorrow",
    "every",
    "each",
  ]);
  const cleaned = instruction
    .replace(/\b(?:prepare|prepares|prepared|preparing|draft|drafts|drafting|create|creates|creating|write|writes|writing|make|makes|making)\b/gi, " ")
    .replace(/\b(?:three|two|four|five|\d+)\b/gi, " ")
    .replace(/\b(?:instagram|facebook|social media|posts?|captions?|variants?)\b/gi, " ")
    .replace(
      /\b(?:every|each)\s+(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|day|weekday)\b/gi,
      " ",
    )
    .replace(/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow)\b/gi, " ")
    .replace(
      /\b(?:using|with)\s+(?:our|the)\s+(?:brand kit|brand voice|approved brief)\b/gi,
      " ",
    )
    .replace(/\b(?:and\s+)?send\s+(?:them\s+)?to\s+me\s+for\s+approval\b/gi, " ")
    .replace(/\b(?:and\s+)?for\s+approval\b/gi, " ")
    .replace(/[.,;:!?()[\]{}"]/g, " ")
    .split(/\s+/)
    .filter((word) => word && !stop.has(word.toLowerCase()))
    .join(" ")
    .trim();
  if (!cleaned || cleaned.length > 55 || cleaned.length < 3) return "December promotion";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function draftThumbnail(seed: string, index: number) {
  const hues = ["#9a5b2c", "#4f6d52", "#7a5d8f", "#a26b54"];
  const hue = hues[index % hues.length];
  const label = seed.replace(/[<>&]/g, "").slice(0, 28);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 480 480"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${hue}"/><stop offset="1" stop-color="#f1e6d6"/></linearGradient></defs><rect width="480" height="480" fill="url(#g)"/><circle cx="360" cy="110" r="90" fill="rgba(255,255,255,.22)"/><rect x="40" y="300" width="260" height="18" rx="9" fill="rgba(255,255,255,.72)"/><rect x="40" y="332" width="180" height="12" rx="6" fill="rgba(255,255,255,.48)"/><text x="40" y="376" font-family="Georgia, serif" font-size="22" fill="#fff">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildDraftContent(
  agent: AgentRecord,
  instruction: string,
  options: { now: number; timezone: string; workspaceLabel: string; count?: number },
): DraftContentPayload[] {
  const lower = instruction.toLowerCase();
  const tz = resolveTimeZone(options.timezone);
  const countMatch = lower.match(/\b(three|two|four|five|\d+)\b/);
  const wordCount: Record<string, number> = { two: 2, three: 3, four: 4, five: 5 };
  const count = Math.max(
    1,
    Math.min(
      6,
      options.count ??
        (countMatch
          ? (wordCount[countMatch[1]] ?? (Number(countMatch[1]) || 3))
          : 3),
    ),
  );
  const channelLabel = /facebook/.test(lower) && /instagram/.test(lower)
    ? "Instagram · Facebook"
    : /facebook/.test(lower)
      ? "Facebook"
      : /instagram/.test(lower)
        ? "Instagram"
        : "Instagram · Facebook";
  const scheduledDate = dueDateForInstruction(instruction, options.now, tz);
  const topic = topicFromInstruction(instruction);
  const account = options.workspaceLabel;
  const variants = [
    `Meet the moment with ${topic.toLowerCase()}. Made for slow mornings and good company.`,
    `${topic} is here. Save this post and share your next coffee moment with someone you like.`,
    `A little ritual, a lot of flavour. Explore ${topic.toLowerCase()} in store this week.`,
    `New this week: ${topic.toLowerCase()}. Come say hello and find your favourite.`,
  ];
  return Array.from({ length: count }, (_, index) => {
    const title = `${topic} · Caption ${index + 1}`;
    return {
      title,
      body: variants[index % variants.length],
      channelLabel,
      format: "social",
      scheduledDate,
      scheduledTime: "09:00",
      thumbnail: draftThumbnail(topic, index),
      ctaLabel: "Shop the range",
      destinationUrl: "https://example.test/promo",
      account,
      reviewer: "Workspace owner",
    };
  });
}

function parseMonitorThreshold(instruction: string) {
  const match = instruction.match(/\bR\s*(\d+(?:[.,]\d{1,2})?)\b/i);
  if (!match) return undefined;
  const value = Number(match[1].replace(",", "."));
  if (!Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value * 100);
}

type DesiredAction = {
  kind: AgentActionKey;
  label: string;
  detail: string;
  payload?: AgentActionPayload;
  risk?: "low" | "medium" | "high";
  clientVisible?: boolean;
  dependsOn?: string[];
};

export type RunIntent =
  | "content"
  | "monitor"
  | "lead"
  | "reply"
  | "report"
  | "tasks"
  | "booking"
  | "publish"
  | "general";

export function detectIntent(_agent: AgentRecord, instruction: string, input: AgentRunInput): RunIntent {
  const lower = instruction.trim().toLowerCase();
  const has = (pattern: RegExp) => pattern.test(lower);
  if (input.context?.deliverableId && has(/\b(?:publish|schedule|queue)\b/)) {
    return "publish";
  }
  if (has(/\b(?:monitor\w*|cost per|thresholds?|pacing|alerts?)\b/)) return "monitor";
  if (has(/\b(?:qualif(?:y|ication)|leads?|prospects?|enquir(?:y|ies)|inquir(?:y|ies))\b/)) {
    return "lead";
  }
  if (has(/\b(?:book(?:ing|ings)?|appointments?|availabilit(?:y|ies)|slots?|reserve)\b/)) {
    return "booking";
  }
  if (has(/\b(?:repl(?:y|ies)|respond|answer|draft a response|inbox|message back|follow[- ]?up)\b/)) {
    return "reply";
  }
  if (has(/\b(?:reports?|summar(?:y|ise|ize|ising|izing)|performance|briefings?|analytics)\b/)) {
    return "report";
  }
  if (has(/\b(?:posts?|captions?|content|social|instagram|facebook|creative|copy|variants?|newsletters?)\b/)) {
    return "content";
  }
  if (has(/\b(?:tasks?|checklists?|coordinate|deadlines?|route|assign)\b/)) {
    return "tasks";
  }
  if (has(/\b(?:publish|schedule|queue approved)\b/)) return "publish";
  return "general";
}

function buildReplyText(agent: AgentRecord, instruction: string, input: AgentRunInput) {
  const recipient = input.sourceRef?.label || "there";
  const subject = /wholesale|price/.test(instruction.toLowerCase())
    ? "the wholesale price list"
    : /booking|slot|appointment/.test(instruction.toLowerCase())
      ? "your booking request"
      : "your message";
  return `Hi ${recipient.split(" ")[0]}, thanks for reaching out about ${subject}. I’ve checked the details on our side and will share the next step shortly. — ${agent.name}`;
}

function plannedEvidence(
  agent: AgentRecord,
  input: AgentRunInput,
  scope: RunEngineScope,
  options: PlanRunOptions,
): AgentEvidenceRef[] {
  const evidence: AgentEvidenceRef[] = [];
  const knowledge = effectiveKnowledgeForScope(agent, {
    key: scope.key,
    product: scope.product,
    workspaceId: scope.workspaceId,
    clientId: scope.clientId,
    label: scope.label,
    timezone: options.timezone,
    kind: scope.kind,
    actor: "owner",
    accountName: "Workspace",
    canCreate: true,
    canManage: true,
    canRun: true,
    canApprove: true,
    isReviewer: false,
    isDemoLab: false,
  });
  for (const source of knowledge.slice(0, 5)) {
    evidence.push({
      id: `ev_${source.id}`,
      label: source.label,
      source: source.detail,
      detail: source.preview[0] ?? source.detail,
      visibility: source.visibility,
    });
  }
  if (input.sourceRef) {
    evidence.unshift({
      id: `ev_source_${input.sourceRef.kind}`,
      label: input.sourceRef.label ?? `Linked ${input.sourceRef.kind}`,
      source: `Source · ${input.sourceRef.kind}`,
      detail: input.instruction.slice(0, 140),
      visibility: scope.kind === "agency_client" ? "client" : scope.kind === "personal" ? "personal" : "workspace",
      recordHref: input.sourceRef.href,
    });
  }
  for (const extra of options.contextEvidence ?? []) {
    if (!evidence.some((item) => item.label === extra.label)) evidence.push(extra);
  }
  return evidence.slice(0, 6);
}

export function planRunForAgent(
  agent: AgentRecord,
  input: AgentRunInput,
  scope: RunEngineScope,
  options: PlanRunOptions,
): { run: AgentRun; desired: DesiredAction[] } {
  const now = options.now;
  const tz = resolveTimeZone(options.timezone || scope.timezone);
  const instruction = input.instruction.trim();
  const lower = instruction.toLowerCase();
  const intent = detectIntent(agent, instruction, input);
  const evidence = plannedEvidence(agent, input, scope, options);
  const desired: DesiredAction[] = [];
  const restrictionNotes: string[] = [];
  const outputs: AgentRunOutput[] = [];

  if (intent === "content") {
    const drafts = buildDraftContent(agent, instruction, {
      now,
      timezone: tz,
      workspaceLabel: options.workspaceLabel,
      count: /three|3/.test(lower) ? 3 : undefined,
    });
    desired.push({
      kind: "draft_content",
      label: `Draft ${drafts.length} content ${drafts.length === 1 ? "variant" : "variants"}`,
      detail: `${drafts.map((item) => item.title).join(", ")} · ${drafts[0].channelLabel} · due ${drafts[0].scheduledDate}`,
      payload: { drafts },
    });
    if (/publish|schedule|queue/.test(lower)) {
      desired.push({
        kind: "publish_content",
        label: "Publish approved content",
        detail: "Queue only after a human approves the exact version in Content Studio.",
        payload: {
          publication: {
            deliverableId: input.context?.deliverableId,
            title: drafts[0].title,
          },
        },
        risk: "high",
      });
    }
  } else if (intent === "publish") {
    desired.push({
      kind: "publish_content",
      label: "Publish approved content",
      detail: "Check the exact approved version and connected destinations before queueing.",
      payload: {
        publication: {
          deliverableId: input.context?.deliverableId,
          title: input.title || input.sourceRef?.label || "Approved content",
        },
      },
      risk: "high",
    });
  } else if (intent === "monitor") {
    const thresholdMinor = parseMonitorThreshold(instruction) ?? 5000;
    const metric = /cost per|qualified lead|cpl/.test(lower)
      ? "cost_per_qualified_lead"
      : /pacing|spend/.test(lower)
        ? "campaign_spend_pacing"
        : "cost_per_qualified_lead";
    const metricLabel = metric === "cost_per_qualified_lead" ? "cost per qualified lead" : "campaign spend pacing";
    desired.push({
      kind: "monitor_campaign",
      label: `Monitor ${metricLabel}`,
      detail: `Threshold R${(thresholdMinor / 100).toFixed(2)} · weekly period · daily check · escalate to campaign owner`,
      payload: {
        monitor: {
          campaignId: input.context?.campaignId,
          metric,
          thresholdMinor,
          period: "week",
          frequency: "daily",
          escalation: "Campaign owner",
        },
      },
    });
    desired.push({
      kind: "create_task",
      label: "Create monitor follow-up",
      detail: `Track ${metricLabel} threshold and escalate exceptions to the campaign owner.`,
      payload: {
        task: {
          title: `Monitor ${metricLabel} above R${(thresholdMinor / 100).toFixed(0)}`,
          dueLabel: "Today",
          priority: "normal",
          linkedTo: input.sourceRef?.label || (input.context?.campaignId ? `Campaign ${input.context.campaignId}` : "Campaign monitor"),
          href: input.sourceRef?.href,
        },
      },
    });
  } else if (intent === "lead") {
    const contactName = input.sourceRef?.label || "Enquiry";
    desired.push({
      kind: "qualify_lead",
      label: `Qualify ${contactName}`,
      detail: "Classify fit from authorised records and add a short qualification note.",
      payload: {
        lead: {
          contactId: input.context?.contactId,
          contactName,
          stage: /wholesale|bulk|group/.test(lower) ? "Qualified · wholesale" : "Needs follow-up",
          note: instruction.slice(0, 180),
        },
      },
      risk: "medium",
    });
    desired.push({
      kind: "create_task",
      label: "Create follow-up task",
      detail: `One follow-up task for ${contactName}; duplicate source events are ignored.`,
      payload: {
        task: {
          title: `Follow up with ${contactName}`,
          dueLabel: "Tomorrow",
          priority: "normal",
          linkedTo: contactName,
          href: input.sourceRef?.href,
        },
      },
    });
    if (input.context?.conversationId || /reply|respond|message/.test(lower)) {
      const text = buildReplyText(agent, instruction, input);
      desired.push({
        kind: "draft_reply",
        label: "Draft suggested reply",
        detail: "Editable reply suggestion for human review.",
        payload: { reply: { conversationId: input.context?.conversationId, recipient: contactName, text } },
      });
      desired.push({
        kind: "send_reply",
        label: "Send suggested reply",
        detail: `Send to ${contactName} only after a human approves the exact text.`,
        payload: { reply: { conversationId: input.context?.conversationId, recipient: contactName, text } },
        risk: "high",
      });
    }
  } else if (intent === "reply") {
    const recipient = input.sourceRef?.label || "Customer";
    const text = buildReplyText(agent, instruction, input);
    desired.push({
      kind: "draft_reply",
      label: "Draft reply",
      detail: `Suggested reply for ${recipient}.`,
      payload: { reply: { conversationId: input.context?.conversationId, recipient, text } },
    });
    if (input.context?.conversationId || /\b(send|reply to|respond to)\b/.test(lower)) {
      desired.push({
        kind: "send_reply",
        label: "Send reply",
        detail: `Send the exact reply to ${recipient} after human approval.`,
        payload: { reply: { conversationId: input.context?.conversationId, recipient, text } },
        risk: "high",
      });
    }
    if (/\btask\b/.test(lower)) {
      desired.push({
        kind: "create_task",
        label: "Create follow-up task",
        detail: `One internal follow-up task for ${recipient}.`,
        payload: {
          task: {
            title: `Follow up with ${recipient}`,
            dueLabel: "Tomorrow",
            priority: "normal",
            linkedTo: recipient,
            href: input.sourceRef?.href,
          },
        },
      });
    }
  } else if (intent === "booking") {
    desired.push({
      kind: "check_availability",
      label: "Check availability",
      detail: "Check service capacity and open slots for the requested period.",
      payload: {
        booking: {
          serviceName: input.sourceRef?.label || "Booking request",
          contactName: input.sourceRef?.label,
        },
      },
    });
    if (/\b(book|reserve|confirm|slot)\b/.test(lower)) {
      desired.push({
        kind: "book_appointment",
        label: "Confirm booking",
        detail: "Hold the slot only after a human confirms availability and customer details.",
        payload: {
          booking: {
            serviceName: input.sourceRef?.label || "Booking request",
            slot: "Next open slot",
            contactName: input.sourceRef?.label,
          },
        },
        risk: "high",
      });
    }
    const text = buildReplyText(agent, instruction, input);
    desired.push({
      kind: "draft_reply",
      label: "Draft booking reply",
      detail: "Editable reply referencing available slots.",
      payload: { reply: { conversationId: input.context?.conversationId, recipient: input.sourceRef?.label, text } },
    });
    if (input.context?.conversationId || /\b(?:send|reply|respond|answer)\b/.test(lower)) {
      desired.push({
        kind: "send_reply",
        label: "Send booking reply",
        detail: `Send the exact reply to ${input.sourceRef?.label ?? "the customer"} only after human approval.`,
        payload: { reply: { conversationId: input.context?.conversationId, recipient: input.sourceRef?.label, text } },
        risk: "high",
      });
    }
    if (/\bremind(?:er)?\b/.test(lower)) {
      desired.push({
        kind: "send_reminder",
        label: "Send booking reminder",
        detail: "Prepare a reminder for the customer after human approval.",
        payload: {
          booking: {
            serviceName: input.sourceRef?.label || "Booking reminder",
            slot: "Scheduled slot",
            contactName: input.sourceRef?.label,
          },
        },
        risk: "high",
      });
    }
    if (/\btask\b/.test(lower)) {
      desired.push({
        kind: "create_task",
        label: "Create booking follow-up task",
        detail: `One internal follow-up task for ${input.sourceRef?.label ?? "the booking"}.`,
        payload: {
          task: {
            title: `Follow up on booking${input.sourceRef?.label ? ` · ${input.sourceRef.label}` : ""}`,
            dueLabel: "Tomorrow",
            priority: "normal",
            linkedTo: input.sourceRef?.label,
            href: input.sourceRef?.href,
          },
        },
      });
    }
  } else if (intent === "report") {
    const title = input.title || "Performance summary";
    desired.push({
      kind: "prepare_report",
      label: `Prepare ${title.toLowerCase()}`,
      detail: "Summarise recorded outcomes, missing periods and suggested follow-ups.",
      payload: {
        report: {
          title,
          body: `Summary for ${options.workspaceLabel}.\n\n• Recorded outcomes: available from enabled analytics sources.\n• Missing periods: labelled insufficient data until recorded.\n• Suggested next step: review exceptions with the ${agent.ownerName || "owner"}.`,
        },
      },
    });
    desired.push({
      kind: "create_task",
      label: "Create review task",
      detail: "Share the report draft with the workspace owner.",
      payload: {
        task: {
          title: `Review ${title}`,
          dueLabel: "This week",
          priority: "normal",
          linkedTo: options.workspaceLabel,
          href: input.sourceRef?.href,
        },
      },
    });
  } else if (intent === "tasks") {
    desired.push({
      kind: "create_task",
      label: "Create tracked task",
      detail: `Create an internal task from the request: ${instruction.slice(0, 80)}`,
      payload: {
        task: {
          title: input.title || instruction.slice(0, 80) || "Follow up on agent request",
          dueLabel: "This week",
          priority: "normal",
          linkedTo: input.sourceRef?.label || options.workspaceLabel,
          href: input.sourceRef?.href,
        },
      },
    });
  } else {
    outputs.push({
      kind: "note",
      label: "Advice",
      detail: evidence.length
        ? `Reviewed ${evidence.length} source${evidence.length === 1 ? "" : "s"} (${evidence
            .slice(0, 3)
            .map((item) => item.label)
            .join(", ")}). No external action proposed.`
        : "No enabled knowledge source supports a grounded answer. Add an approved source or assign a specific task.",
    });
  }

  if (options.unavailable) {
    restrictionNotes.push(
      options.unavailableReason ??
        "Agent functionality is unavailable in this lab condition. Continue with the manual workflow.",
    );
  }
  if (agent.status !== "active") {
    restrictionNotes.push(
      agent.status === "paused"
        ? "Agent is paused. It will not start new work."
        : agent.status === "draft"
          ? "Agent is still a draft. Activate it before running work."
          : "Agent is archived and cannot accept work.",
    );
  }
  if (!evidence.length) {
    restrictionNotes.push("No connected knowledge sources are enabled for this agent.");
  }

  const runId = options.runId;
  const createdAt = now;
  const runGrants = normalizeGrants(agent.grants);

  const actions: AgentRunAction[] = desired.map((item, index) => {
    const grant = runGrants.find((entry) => entry.action === item.kind);
    const level: AgentPermissionLevel = normalizeGrantLevel(
      item.kind,
      grant?.level ?? grantLevel(agent.grants, item.kind),
    );
    const meta = AGENT_ACTION_META[item.kind];
    const requiresApproval = level === "approval";
    let status: AgentRunAction["status"] = "pending";
    let blockReason: string | undefined;
    if (level === "denied") {
      status = "blocked";
      blockReason = "Not permitted by access settings.";
    } else if (level === "suggest") {
      status = "suggested";
    }
    return {
      id: `${runId}:action:${index + 1}`,
      kind: item.kind,
      label: item.label,
      detail: item.detail,
      status,
      requiresApproval,
      grantLevel: level,
      risk: item.risk ?? meta.risk,
      createdAt,
      expiresAt: requiresApproval ? createdAt + 72 * 60 * 60 * 1000 : undefined,
      idempotencyKey: `${input.sourceEventId ?? runId}:${item.kind}:${index + 1}`,
      clientVisible: item.clientVisible ?? (scope.kind === "agency_client" && item.kind === "publish_content"),
      blockReason,
      payload: item.payload,
    };
  });

  const hasPendingApproval = actions.some(
    (action) => action.status === "pending" && action.requiresApproval,
  );
  const hasExecutable = actions.some(
    (action) => action.status === "pending" && !action.requiresApproval,
  );
  const hasBlocked = actions.some((action) => action.status === "blocked");
  const hasSuggestion = actions.some((action) => action.status === "suggested");
  let status: AgentRunStatus = "queued";
  if (options.unavailable || agent.status !== "active") status = "blocked";
  else if (hasPendingApproval) status = "awaiting_approval";
  else if (hasExecutable) status = "queued";
  else if (hasBlocked && !hasSuggestion) status = "blocked";
  else status = "completed";

  const allowedForEstimate = actions.filter(
    (action) => action.grantLevel !== "denied" && action.grantLevel !== "suggest",
  );
  const costMinor = 0; // Actual simulated cost is recorded when work executes.
  const title =
    input.title?.trim() ||
    (intent === "content"
      ? `Draft ${actions[0]?.payload?.drafts?.length ?? 0} content variants`
      : intent === "monitor"
        ? `Monitor campaign · ${instruction.slice(0, 42)}`
        : intent === "lead"
          ? `Qualify ${input.sourceRef?.label ?? "lead"}`
          : intent === "reply"
            ? `Draft reply${input.sourceRef?.label ? ` · ${input.sourceRef.label}` : ""}`
            : intent === "report"
              ? input.title || "Prepare report"
              : intent === "tasks"
                ? input.title || "Coordinated task"
                : intent === "booking"
                  ? `Booking request${input.sourceRef?.label ? ` · ${input.sourceRef.label}` : ""}`
                  : instruction.slice(0, 64) || "Agent request");

  const summary =
    intent === "content"
      ? `Prepared ${actions[0]?.payload?.drafts?.length ?? 0} editable ${actions[0]?.payload?.drafts?.[0]?.channelLabel ?? "social"} drafts for human review.`
      : intent === "monitor"
        ? `Monitoring set up for ${input.sourceRef?.label ?? "the linked campaign"}. Alerts create tasks; no spend is changed.`
        : intent === "lead"
          ? "Prepared qualification, follow-up task and any suggested reply for review."
          : intent === "reply"
            ? "Prepared an editable reply suggestion."
            : intent === "report"
              ? "Prepared an internal report draft with explicit evidence."
              : intent === "booking"
                ? "Checked availability and prepared an approval-gated booking proposal."
                : "Answered from enabled sources without external action.";

  const run: AgentRun = {
    id: runId,
    agentId: agent.id,
    agentName: agent.name,
    agentRole: agent.role,
    agentVersion: agent.activeRevision ?? agent.configRevision,
    scopeKind: scope.kind,
    product: agent.product,
    workspaceId: agent.workspaceId,
    clientId: agent.clientId,
    requester: options.requestedBy ?? agent.ownerName,
    owner: agent.ownerName,
    trigger: input.trigger ?? "on_request",
    sourceEventId: input.sourceEventId,
    sourceRef: input.sourceRef,
    title,
    instruction,
    status,
    createdAt,
    startedAt: status === "queued" ? createdAt : undefined,
    updatedAt: createdAt,
    summary,
    evidence,
    actions,
    outputs: [...outputs],
    costMinor,
    usageUnits: Math.max(1, allowedForEstimate.length),
    restrictionNotes,
    escalation:
      restrictionNotes[0] ??
      "Escalate blockers, missing permissions and unanswered questions to the workspace owner.",
    configRevision: agent.activeRevision ?? agent.configRevision,
  };
  if (status === "blocked" && options.unavailable) {
    run.error = options.unavailableReason ?? "Agents are unavailable in this lab condition.";
  } else if (status === "blocked") {
    run.error =
      restrictionNotes[0] ??
      (actions.find((action) => action.status === "blocked" && action.blockReason)?.blockReason ||
        "No permitted action could run.");
  }
  if (status === "completed") {
    run.finishedAt = createdAt;
    run.outcome = summary;
    run.costMinor = 12;
  }
  return { run, desired };
}

export function findDuplicateRun(
  runs: AgentRun[],
  agentId: string,
  sourceEventId: string | undefined,
) {
  if (!sourceEventId) return undefined;
  return runs.find((run) => run.agentId === agentId && run.sourceEventId === sourceEventId);
}

export function deriveRunStatus(run: AgentRun): AgentRunStatus {
  if (run.status === "cancelled" || run.status === "handed_over") return run.status;
  if (run.error && run.actions.every((action) => action.status === "blocked")) return "blocked";
  const active = run.actions.filter((action) => action.status !== "blocked");
  if (active.some((action) => action.status === "pending" && action.requiresApproval)) {
    return "awaiting_approval";
  }
  if (active.some((action) => action.status === "pending")) return "running";
  if (active.some((action) => action.status === "approved")) return "running";
  if (active.some((action) => action.status === "failed")) return "failed";
  if (
    active.length > 0 &&
    active.every((action) =>
      ["rejected", "changes_requested", "cancelled", "expired"].includes(action.status),
    )
  ) {
    return "blocked";
  }
  if (active.some((action) => action.status === "executed")) return "completed";
  if (active.some((action) => action.status === "suggested")) return "completed";
  if (run.actions.length === 0 || run.outputs.length > 0) return "completed";
  if (run.actions.some((action) => action.status === "blocked")) return "blocked";
  return "completed";
}

export function finalizeRun(run: AgentRun, now: number): AgentRun {
  const status = deriveRunStatus(run);
  const next: AgentRun = {
    ...run,
    status,
    updatedAt: now,
    finishedAt: ["completed", "failed", "blocked", "cancelled", "handed_over"].includes(status)
      ? now
      : undefined,
  };
  if (status === "completed") {
    const parts: string[] = [];
    const executed = next.actions.filter((action) => action.status === "executed");
    const suggested = next.actions.filter((action) => action.status === "suggested");
    if (executed.length) parts.push(`${executed.length} action${executed.length === 1 ? "" : "s"} completed`);
    if (suggested.length) parts.push(`${suggested.length} suggestion${suggested.length === 1 ? "" : "s"} only`);
    if (next.outputs.length) parts.push(`${next.outputs.length} output${next.outputs.length === 1 ? "" : "s"}`);
    next.outcome = parts.length ? parts.join(" · ") : next.summary ?? "Completed";
  } else if (status === "awaiting_approval") {
    const pending = next.actions.filter(
      (action) => action.status === "pending" && action.requiresApproval,
    );
    next.outcome = `${pending.length} action${pending.length === 1 ? "" : "s"} waiting for human approval`;
  } else if (status === "failed") {
    const failed = next.actions.find((action) => action.status === "failed");
    next.error = failed?.resultSummary ?? next.error ?? "The run failed.";
    next.outcome = failed?.resultSummary ?? "Failed";
  } else if (status === "blocked") {
    const blocked = next.actions.find(
      (action) => action.status === "blocked" || action.status === "rejected" || action.status === "expired",
    );
    next.error =
      next.error ??
      blocked?.blockReason ??
      blocked?.feedback ??
      blocked?.resultSummary ??
      "Blocked";
    next.outcome = next.error;
  } else if (status === "handed_over") {
    next.outcome = next.outcome ?? "Handed over to a human";
  }
  next.costMinor =
    next.status === "cancelled"
      ? next.costMinor
      : next.actions.reduce(
          (sum, action) =>
            sum +
            (action.status === "executed"
              ? action.costMinor ?? 15
              : action.status === "pending" || action.status === "approved"
                ? 5
                : 0),
          next.outputs.length ? 5 : 0,
        );
  return next;
}

export function actionIsStale(
  action: AgentRunAction,
  agent: AgentRecord,
  now: number,
): string | undefined {
  if (action.status !== "pending" && action.status !== "approved") return undefined;
  if (action.expiresAt && action.expiresAt <= now) return "Approval expired. Ask the agent to prepare a fresh action.";
  if (agent.status !== "active") return "Agent is not active. Resume or activate it before executing this action.";
  const level = normalizeGrantLevel(action.kind, grantLevel(agent.grants, action.kind));
  if (level === "denied") return "Access was revoked for this action.";
  if (action.requiresApproval && level !== "approval") {
    return "The agent's approval settings changed. Review the latest configuration.";
  }
  if (!action.requiresApproval && level !== "draft" && level !== "auto" && level !== "suggest") {
    return "The agent's access settings changed. Prepare the work again.";
  }
  return undefined;
}

export function approveAction(
  run: AgentRun,
  actionId: string,
  actor: string,
  options: { now: number; feedback?: string },
): { ok: boolean; run: AgentRun; reason?: string } {
  const index = run.actions.findIndex((action) => action.id === actionId);
  if (index < 0) return { ok: false, run, reason: "Action no longer exists." };
  const action = run.actions[index];
  if (action.status !== "pending") {
    return { ok: false, run, reason: "This action was already decided. Refresh to continue." };
  }
  if (!action.requiresApproval) {
    return { ok: false, run, reason: "This action does not need approval." };
  }
  if (action.expiresAt && action.expiresAt <= options.now) {
    const actions = run.actions.map((item, i) =>
      i === index
        ? { ...item, status: "expired" as const, blockReason: "Approval expired" }
        : item,
    );
    return {
      ok: false,
      run: finalizeRun({ ...run, actions }, options.now),
      reason: "Approval expired. Ask the agent to prepare a fresh action.",
    };
  }
  const actions = run.actions.map((item, i) =>
    i === index
      ? {
          ...item,
          status: "approved" as const,
          decidedAt: options.now,
          decidedBy: actor,
          feedback: options.feedback,
        }
      : item,
  );
  return {
    ok: true,
    run: finalizeRun(
      {
        ...run,
        actions,
        configRevision: run.configRevision,
      },
      options.now,
    ),
  };
}

export function rejectAction(
  run: AgentRun,
  actionId: string,
  actor: string,
  options: { now: number; feedback?: string; requestChanges?: boolean },
): { ok: boolean; run: AgentRun; reason?: string } {
  const index = run.actions.findIndex((action) => action.id === actionId);
  if (index < 0) return { ok: false, run, reason: "Action no longer exists." };
  const action = run.actions[index];
  if (action.status !== "pending") {
    return { ok: false, run, reason: "This action was already decided. Refresh to continue." };
  }
  const nextStatus = options.requestChanges ? "changes_requested" : "rejected";
  const actions = run.actions.map((item, i) =>
    i === index
      ? {
          ...item,
          status: nextStatus as AgentRunAction["status"],
          decidedAt: options.now,
          decidedBy: actor,
          feedback: options.feedback?.trim() ?? "",
          changeRequest: options.requestChanges ? options.feedback?.trim() ?? "" : undefined,
        }
      : item,
  );
  const reviewNote = options.requestChanges
    ? `Changes requested by ${actor}${options.feedback?.trim() ? `: ${options.feedback.trim()}` : ""}`
    : `Rejected by ${actor}${options.feedback?.trim() ? `: ${options.feedback.trim()}` : ""}`;
  return {
    ok: true,
    run: finalizeRun({ ...run, actions, reviewNote, error: undefined }, options.now),
  };
}

export function applyActionExecution(
  run: AgentRun,
  actionId: string,
  result: {
    ok: boolean;
    resultSummary: string;
    effectRef?: AgentRunAction["effectRef"];
    effectRefs?: AgentRunAction["effectRefs"];
    outputs?: AgentRunOutput[];
    blockReason?: string;
    costMinor?: number;
  },
  now: number,
): AgentRun {
  const actions = run.actions.map((action) =>
    action.id === actionId
      ? {
          ...action,
          status: result.ok ? ("executed" as const) : result.blockReason ? ("blocked" as const) : ("failed" as const),
          executedAt: now,
          resultSummary: result.resultSummary,
          effectRef: result.effectRef,
          effectRefs: result.effectRefs,
          blockReason: result.blockReason,
          costMinor: result.costMinor ?? action.costMinor,
        }
      : action,
  );
  const outputs = [...run.outputs];
  for (const output of result.outputs ?? []) {
    if (!outputs.some((item) => (item.id && output.id && item.id === output.id) || item.label === output.label)) {
      outputs.push(output);
    }
  }
  return finalizeRun(
    {
      ...run,
      actions,
      outputs,
      error: result.ok ? undefined : result.blockReason ?? run.error,
    },
    now,
  );
}

export function cancelRun(
  run: AgentRun,
  actor: string,
  reason: string,
  now: number,
): AgentRun {
  const actions = run.actions.map((action) =>
    ["pending", "approved"].includes(action.status)
      ? {
          ...action,
          status: "cancelled" as const,
          decidedAt: now,
          decidedBy: actor,
          blockReason: reason,
        }
      : action,
  );
  return {
    ...run,
    status: "cancelled",
    actions,
    updatedAt: now,
    finishedAt: now,
    outcome: reason,
  };
}

export function handoverRun(
  run: AgentRun,
  actor: string,
  reason: string,
  now: number,
): AgentRun {
  const actions = run.actions.map((action) =>
    action.status === "pending" || action.status === "approved"
      ? {
          ...action,
          status: "cancelled" as const,
          decidedAt: now,
          decidedBy: actor,
          blockReason: "Handed over to a human",
        }
      : action,
  );
  return {
    ...run,
    status: "handed_over",
    actions,
    updatedAt: now,
    finishedAt: now,
    reviewNote: reason,
    outcome: "Handed over to a human",
  };
}

export function expireRunApprovals(
  run: AgentRun,
  reason: string,
  now: number,
): AgentRun {
  if (!run.actions.some((action) => action.status === "pending" || action.status === "approved")) {
    return run;
  }
  const actions = run.actions.map((action) =>
    action.status === "pending" || action.status === "approved"
      ? {
          ...action,
          status: "expired" as const,
          blockReason: reason,
        }
      : action,
  );
  return finalizeRun(
    {
      ...run,
      actions,
      error: reason,
    },
    now,
  );
}

export function runActivityTone(status: AgentRunStatus): "neutral" | "info" | "success" | "warning" | "danger" {
  if (status === "completed") return "success";
  if (status === "awaiting_approval") return "warning";
  if (status === "blocked") return "warning";
  if (status === "failed") return "danger";
  if (status === "handed_over") return "info";
  if (status === "cancelled") return "neutral";
  return "info";
}

export function outcomeForRun(run: AgentRun) {
  if (run.outcome) return run.outcome;
  if (run.status === "failed") return run.error ?? "Failed";
  if (run.status === "awaiting_approval") return "Waiting for approval";
  if (run.status === "queued" || run.status === "running") return "In progress";
  if (run.status === "blocked") return run.error ?? "Blocked";
  return "Completed";
}

export function describeTriggerKind(kind: AgentTriggerKind) {
  if (kind === "on_request") return "On request";
  if (kind === "assignment") return "Assignment";
  if (kind === "mention") return "Mention";
  if (kind === "schedule") return "Schedule";
  if (kind === "event") return "Event";
  return "Condition";
}

export const AGENT_EVENT_LABELS: Record<AgentTriggerEvent, string> = {
  lead_created: "New lead created",
  booking_confirmed: "Booking confirmed",
  campaign_paused: "Campaign paused",
  content_approved: "Content approved",
  conversation_unanswered: "Conversation left unanswered",
  purchase_recorded: "Purchase recorded",
};

export const AGENT_CONDITION_LABELS: Record<AgentTriggerCondition, string> = {
  campaign_cost_per_lead: "Campaign cost per qualified lead",
  campaign_spend_pacing: "Campaign spend pacing",
  no_bookings_period: "No bookings in period",
  low_stock_product: "Low stock product",
  no_replies_period: "No replies in period",
};

export function makeRunId(existing: Set<string>, now: number) {
  let n = existing.size + 1;
  while (existing.has(`run_${now}_${n}`)) n += 1;
  return `run_${now}_${n}`;
}

export function activityForRun(run: AgentRun, kind: AgentActivityKind, label: string, detail: string | undefined, tone: AgentRun["status"] extends never ? never : "neutral" | "info" | "success" | "warning" | "danger", at: number, actor?: string): import("./types").AgentActivityEvent {
  return {
    id: `activity_${run.id}_${kind}_${at}`,
    at,
    actor: actor ?? run.agentName,
    actorKind: actor ? "human" : "agent",
    kind,
    label,
    detail,
    agentId: run.agentId,
    agentName: run.agentName,
    runId: run.id,
    href: run.sourceRef?.href,
    tone,
    clientId: run.clientId,
  };
}

export function planPreviewActions(agent: AgentRecord, instruction: string, input: AgentRunInput) {
  const intent = detectIntent(agent, instruction, input);
  if (intent === "content") {
    return [
      { kind: "draft_content" as const, label: "Draft content", detail: "Create editable channel variants in Content Studio." },
      { kind: "create_task" as const, label: "Create follow-up task", detail: "Track human review and approval." },
      ...(/\b(?:publish|schedule|queue|approval)\b/.test(instruction.toLowerCase())
        ? [
            {
              kind: "publish_content" as const,
              label: "Publish approved content",
              detail: "Queue only after a human approves the exact version.",
            },
          ]
        : []),
    ];
  }
  if (intent === "monitor") {
    return [
      { kind: "monitor_campaign" as const, label: "Monitor campaign", detail: "Watch the metric threshold and alert once per crossing." },
      { kind: "create_task" as const, label: "Create monitor follow-up", detail: "Track escalation to the campaign owner." },
    ];
  }
  if (intent === "lead") {
    return [
      { kind: "qualify_lead" as const, label: "Qualify lead", detail: "Classify the lead from authorised records." },
      { kind: "create_task" as const, label: "Create follow-up task", detail: "Create one follow-up task linked to the lead." },
      { kind: "draft_reply" as const, label: "Draft suggested reply", detail: "Prepare an editable reply suggestion." },
    ];
  }
  if (intent === "reply") {
    return [
      { kind: "draft_reply" as const, label: "Draft reply", detail: "Prepare an editable reply suggestion." },
      { kind: "send_reply" as const, label: "Send reply", detail: "Hold any outgoing reply for approval." },
    ];
  }
  if (intent === "booking") {
    return [
      { kind: "check_availability" as const, label: "Check availability", detail: "Check slots and capacity before suggesting a time." },
      { kind: "book_appointment" as const, label: "Book appointment", detail: "Hold confirmation for a human." },
    ];
  }
  if (intent === "report") {
    return [
      { kind: "prepare_report" as const, label: "Prepare report", detail: "Summarise recorded outcomes and data gaps." },
      { kind: "create_task" as const, label: "Create review task", detail: "Share the draft for human review." },
    ];
  }
  if (intent === "tasks") {
    return [{ kind: "create_task" as const, label: "Create task", detail: "Create an internal tracked task." }];
  }
  if (intent === "publish") {
    return [{ kind: "publish_content" as const, label: "Publish content", detail: "Queue the exact approved version once." }];
  }
  return [];
}

export function grantsForTemplateSummary(grants: AgentGrant[]) {
  return AGENT_ACTION_KEYS.map((action) => ({ action, level: grantLevel(grants, action) }));
}

export function activeGrantKinds(grants: AgentGrant[]) {
  return grants.filter((grant) => grant.level !== "denied").map((grant) => grant.action);
}

export function nextTriggerPreview(trigger: AgentTrigger, now: number, timezone: string) {
  if (trigger.kind === "schedule" && trigger.schedule) {
    return nextScheduleRun(trigger.schedule, now, timezone);
  }
  return undefined;
}

export function isoDateInZone(now: number, timezone: string) {
  return zonedDateKey(now, resolveTimeZone(timezone));
}

export function localInstant(day: string, time: string, timezone: string) {
  return localInstantInZone(`${day}T${time}`, resolveTimeZone(timezone));
}

export function localDayRange(day: string, timezone: string) {
  const zone = resolveTimeZone(timezone);
  const start = localInstantInZone(`${day}T00:00`, zone);
  const next = addDaysKey(day, 1);
  const end = localInstantInZone(`${next}T00:00`, zone);
  return { start, end };
}

export function scheduleTriggerFromTemplate(
  trigger: Pick<AgentTrigger, "kind" | "label" | "schedule" | "event" | "condition" | "conditionConfig">,
  templateId: string,
  index: number,
  timezone: string,
): AgentTrigger {
  return {
    id: `trigger_${templateId}_${index}`,
    kind: trigger.kind,
    label: trigger.label,
    enabled: true,
    schedule: trigger.schedule
      ? { ...trigger.schedule, timezone: resolveTimeZone(trigger.schedule.timezone || timezone) }
      : undefined,
    event: trigger.event,
    condition: trigger.condition,
    conditionConfig: trigger.conditionConfig ? { ...trigger.conditionConfig } : undefined,
  };
}
