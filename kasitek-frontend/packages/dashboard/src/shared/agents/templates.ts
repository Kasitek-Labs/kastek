import type {
  AgentActionKey,
  AgentCategory,
  AgentGrant,
  AgentKnowledgeKind,
  AgentPermissionLevel,
  AgentTemplate,
} from "./types";

export type AgentActionMeta = {
  label: string;
  group: "Read" | "Create" | "Update" | "External" | "Sensitive";
  description: string;
  allowedLevels: AgentPermissionLevel[];
  risk: "low" | "medium" | "high";
  effect: string;
};

export const AGENT_ACTION_META: Record<AgentActionKey, AgentActionMeta> = {
  read_workspace: {
    label: "Read workspace",
    group: "Read",
    description: "Use workspace profile, campaigns, content and records visible to the requester.",
    allowedLevels: ["denied", "auto"],
    risk: "low",
    effect: "Reads records in this scope",
  },
  read_client_records: {
    label: "Read client records",
    group: "Read",
    description: "Use only records belonging to the selected client workspace.",
    allowedLevels: ["denied", "auto"],
    risk: "low",
    effect: "Reads client-scoped records",
  },
  read_conversations: {
    label: "Read conversations",
    group: "Read",
    description: "Read customer conversations, messages and ownership in scope.",
    allowedLevels: ["denied", "auto"],
    risk: "low",
    effect: "Reads inbox conversations in scope",
  },
  check_availability: {
    label: "Check availability",
    group: "Read",
    description: "Check service durations, capacity and open booking slots.",
    allowedLevels: ["denied", "auto"],
    risk: "low",
    effect: "Reads calendar and booking availability",
  },
  draft_content: {
    label: "Draft content",
    group: "Create",
    description: "Create editable content drafts and channel variants in Content Studio.",
    allowedLevels: ["denied", "suggest", "draft"],
    risk: "low",
    effect: "Creates editable drafts only",
  },
  create_task: {
    label: "Create task",
    group: "Create",
    description: "Create internal follow-up tasks linked to the source record.",
    allowedLevels: ["denied", "suggest", "draft"],
    risk: "low",
    effect: "Creates an internal task",
  },
  draft_reply: {
    label: "Draft reply",
    group: "Create",
    description: "Prepare an editable suggested reply for a human to review.",
    allowedLevels: ["denied", "suggest", "draft"],
    risk: "low",
    effect: "Creates an editable suggested reply",
  },
  prepare_report: {
    label: "Prepare report",
    group: "Create",
    description: "Prepare a period summary or analysis as an editable internal document.",
    allowedLevels: ["denied", "suggest", "draft"],
    risk: "low",
    effect: "Creates an editable internal report",
  },
  monitor_campaign: {
    label: "Monitor campaign",
    group: "Create",
    description: "Watch a campaign metric against thresholds and create alerts or tasks.",
    allowedLevels: ["denied", "suggest", "draft"],
    risk: "low",
    effect: "Creates alerts and tasks without changing spend",
  },
  qualify_lead: {
    label: "Qualify lead",
    group: "Update",
    description: "Classify a lead and record qualification notes on the contact.",
    allowedLevels: ["denied", "suggest", "draft", "approval"],
    risk: "medium",
    effect: "Updates contact qualification fields",
  },
  schedule_content: {
    label: "Schedule content",
    group: "External",
    description: "Place approved content into the publishing queue at a chosen time.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "medium",
    effect: "Adds approved content to the simulated publishing queue",
  },
  publish_content: {
    label: "Publish content",
    group: "External",
    description: "Publish approved content to connected destinations.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Queues or publishes simulated content",
  },
  send_reply: {
    label: "Send reply",
    group: "External",
    description: "Send a reply into a customer conversation.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Sends a simulated reply",
  },
  send_reminder: {
    label: "Send reminder",
    group: "External",
    description: "Send an appointment or follow-up reminder to a customer.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Sends a simulated reminder",
  },
  book_appointment: {
    label: "Book appointment",
    group: "External",
    description: "Reserve a slot for a customer after availability checks.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Creates a simulated booking",
  },
  update_contact: {
    label: "Update contact",
    group: "Update",
    description: "Change contact tags, stages or notes.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Updates a contact record",
  },
  assign_task: {
    label: "Assign task",
    group: "Update",
    description: "Assign or reassign an internal task to a person or another agent.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "medium",
    effect: "Reassigns an internal task",
  },
  update_campaign: {
    label: "Update campaign",
    group: "Update",
    description: "Change campaign copy, schedule or settings.",
    allowedLevels: ["denied", "suggest", "approval"],
    risk: "high",
    effect: "Updates a campaign record",
  },
  change_budget: {
    label: "Change budget",
    group: "Sensitive",
    description: "Change campaign budgets or spend limits. Never granted to agents.",
    allowedLevels: ["denied"],
    risk: "high",
    effect: "Unavailable to agents",
  },
  delete_records: {
    label: "Delete records",
    group: "Sensitive",
    description: "Delete contacts, content, campaigns or conversations. Never granted to agents.",
    allowedLevels: ["denied"],
    risk: "high",
    effect: "Unavailable to agents",
  },
  manage_permissions: {
    label: "Manage permissions",
    group: "Sensitive",
    description: "Change agent access, memberships or workspace permissions. Never granted to agents.",
    allowedLevels: ["denied"],
    risk: "high",
    effect: "Unavailable to agents",
  },
};

export const AGENT_ACTION_KEYS = Object.keys(AGENT_ACTION_META) as AgentActionKey[];

export const AGENT_ACTION_GROUPS: AgentActionMeta["group"][] = [
  "Read",
  "Create",
  "Update",
  "External",
  "Sensitive",
];

export const AGENT_LEVEL_LABELS: Record<AgentPermissionLevel, string> = {
  denied: "No access",
  suggest: "Suggest only",
  draft: "Draft only",
  approval: "Needs approval",
  auto: "Automatic",
};

export function levelLabelFor(action: AgentActionKey, level: AgentPermissionLevel) {
  if (level === "auto" && AGENT_ACTION_META[action].group === "Read") return "Allowed";
  if (level === "denied") return "No access";
  return AGENT_LEVEL_LABELS[level];
}

export type AgentKnowledgeMeta = {
  label: string;
  description: string;
  detail: string;
  freshness: string;
  preview: string[];
};

export const AGENT_KNOWLEDGE_META: Record<AgentKnowledgeKind, AgentKnowledgeMeta> = {
  business_profile: {
    label: "Business profile",
    description: "Workspace name, industry, timezone and operating details.",
    detail: "Saved workspace profile",
    freshness: "Updated when workspace settings change",
    preview: ["Workspace name", "Industry", "Timezone and currency"],
  },
  brand_kit: {
    label: "Brand kit",
    description: "Logo, colours, voice and approved visual assets.",
    detail: "Content Studio brand kit and shared media",
    freshness: "Synced from Content Studio",
    preview: ["Brand voice", "Approved colours", "Shared media references"],
  },
  products: {
    label: "Products & catalogue",
    description: "Names, prices, stock and promos in this workspace.",
    detail: "Sales catalogue",
    freshness: "Live local catalogue snapshot",
    preview: ["Product names", "Prices", "Stock and promo codes"],
  },
  services: {
    label: "Services & offers",
    description: "Bookable services, durations and availability rules.",
    detail: "Bookings services and capacity",
    freshness: "Live local booking settings",
    preview: ["Service names", "Durations", "Capacity rules"],
  },
  approved_documents: {
    label: "Approved documents",
    description: "Policies and reference files marked approved for agents.",
    detail: "Approved workspace library",
    freshness: "Reviewed when added",
    preview: ["Approved policy summaries", "Reviewed reference notes"],
  },
  website: {
    label: "Website",
    description: "Public website pages available as reference.",
    detail: "Public website snapshot",
    freshness: "Last saved snapshot · no live fetch",
    preview: ["Public page copy", "Contact details"],
  },
  faqs: {
    label: "FAQs",
    description: "Approved support answers and escalation guidance.",
    detail: "Approved FAQ list",
    freshness: "Reviewed by workspace owner",
    preview: ["Common questions", "Escalation guidance"],
  },
  authorized_records: {
    label: "Authorized records",
    description: "Records the requesting user is allowed to read.",
    detail: "Scoped record access",
    freshness: "Checked on every run",
    preview: ["Records visible to the requester", "Request-bound scope"],
  },
  campaigns: {
    label: "Campaigns",
    description: "Briefs, plans, budgets, rules and results.",
    detail: "Marketing campaigns in scope",
    freshness: "Current workspace data",
    preview: ["Campaign briefs", "Budgets and rules", "Recorded results"],
  },
  content: {
    label: "Content Studio",
    description: "Drafts, editorial series, reviews and publishing status.",
    detail: "Content Studio library",
    freshness: "Current workspace data",
    preview: ["Drafts and variants", "Review decisions", "Publishing queue"],
  },
  contacts: {
    label: "Contacts",
    description: "Consented contact profiles and segments in scope.",
    detail: "Contact records in scope",
    freshness: "Current workspace data",
    preview: ["Contact names and tags", "Consent status", "Segments"],
  },
  analytics: {
    label: "Analytics",
    description: "Confirmed outcomes, spend and reported performance.",
    detail: "Reporting metrics",
    freshness: "Current workspace period",
    preview: ["Confirmed outcomes", "Spend and pacing", "Reported totals"],
  },
  calendar: {
    label: "Calendar & bookings",
    description: "Availability, capacities and confirmed bookings.",
    detail: "Calendar and booking settings",
    freshness: "Current workspace data",
    preview: ["Open slots", "Confirmed bookings", "Capacity"],
  },
  conversations: {
    label: "Inbox conversations",
    description: "Customer conversations in this workspace or client.",
    detail: "Inbox threads in scope",
    freshness: "Current workspace data",
    preview: ["Thread messages", "Owner and status", "Customer details"],
  },
  templates: {
    label: "Templates",
    description: "Approved message and content templates in this workspace.",
    detail: "Workspace templates",
    freshness: "Current workspace templates",
    preview: ["Message templates", "Content templates", "Approved variables"],
  },
  orders: {
    label: "Orders",
    description: "Recorded orders, totals and fulfilment status in scope.",
    detail: "Sales orders in scope",
    freshness: "Current workspace orders",
    preview: ["Order totals", "Paid and refunded status", "Linked contacts"],
  },
};

export const AGENT_KNOWLEDGE_KINDS = Object.keys(
  AGENT_KNOWLEDGE_META,
) as AgentKnowledgeKind[];

export const AGENT_CATEGORY_LABELS: Record<AgentCategory, string> = {
  marketing: "Marketing",
  sales: "Sales",
  customer_experience: "Customer experience",
  operations: "Operations",
  agency: "Agency",
};

const ALL_DENIED = Object.fromEntries(
  AGENT_ACTION_KEYS.map((key) => [key, "denied"]),
) as Record<AgentActionKey, AgentPermissionLevel>;

export function defaultGrants(
  overrides: Partial<Record<AgentActionKey, AgentPermissionLevel>> = {},
): AgentGrant[] {
  const merged = { ...ALL_DENIED, ...overrides };
  return AGENT_ACTION_KEYS.map((action) => ({
    action,
    level: normalizeGrantLevel(action, merged[action]),
  }));
}

export function normalizeGrantLevel(
  action: AgentActionKey,
  level: AgentPermissionLevel | undefined,
): AgentPermissionLevel {
  const allowed = AGENT_ACTION_META[action].allowedLevels;
  if (!level || !allowed.includes(level)) return "denied";
  return level;
}

export function grantsToRecord(grants: AgentGrant[]) {
  const map = Object.fromEntries(
    AGENT_ACTION_KEYS.map((key) => [key, "denied"]),
  ) as Record<AgentActionKey, AgentPermissionLevel>;
  for (const grant of grants) map[grant.action] = grant.level;
  return map;
}

export function grantLevel(grants: AgentGrant[], action: AgentActionKey) {
  return grants.find((grant) => grant.action === action)?.level ?? "denied";
}

const ON_REQUEST = {
  kind: "on_request" as const,
  label: "On request",
  enabled: true,
};

export const AGENT_TEMPLATES: readonly AgentTemplate[] = [
  {
    id: "marketing-manager",
    category: "marketing",
    name: "Marketing Manager",
    role: "Plans and coordinates marketing work",
    summary: "Turns goals into campaign plans, coordinates owners and checks launch readiness.",
    responsibilities: [
      "Draft campaign plans from approved goals and offers",
      "Summarise launch blockers and owners",
      "Coordinate content and approval checkpoints",
    ],
    instructions:
      "Plan marketing work from the workspace brief. Never change budgets, publish, or send messages without explicit human approval.",
    recommendedKnowledge: ["business_profile", "campaigns", "content", "templates", "analytics", "products"],
    requiredKnowledge: ["business_profile", "campaigns"],
    defaultGrants: {
      read_workspace: "auto",
      draft_content: "draft",
      create_task: "draft",
      prepare_report: "draft",
      update_campaign: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "assignment", label: "Assigned campaign work", enabled: true }],
    approvalDefaults: [
      "Campaign changes require owner approval",
      "Publishing requires approval",
      "Budgets are never changed by the agent",
    ],
    exampleTask: "Outline the launch plan for the December promotion",
    sampleInput: "Outline the launch plan for our December promotion and list the open blockers.",
    sampleResult:
      "A phased plan draft with owners, missing assets and a launch checklist linked to the campaign.",
    escalation: "Escalate conflicting owners or launch blockers to the campaign owner.",
  },
  {
    id: "content-creator",
    category: "marketing",
    name: "Content Creator",
    role: "Drafts channel-ready content",
    summary: "Prepares editable captions and channel variants from approved briefs and brand assets.",
    responsibilities: [
      "Draft captions and channel variants from approved briefs",
      "Use the brand kit and approved offers",
      "Keep drafts editable and send them for human review",
    ],
    instructions:
      "Draft content in the workspace voice using only enabled knowledge sources. Leave every draft editable, send it to review, and never publish or message customers yourself.",
    recommendedKnowledge: ["brand_kit", "approved_documents", "products", "content", "templates"],
    requiredKnowledge: ["brand_kit"],
    defaultGrants: {
      read_workspace: "auto",
      draft_content: "draft",
      create_task: "draft",
      publish_content: "approval",
      schedule_content: "approval",
    },
    defaultTriggers: [
      ON_REQUEST,
      {
        kind: "schedule",
        label: "Weekly content batch",
        enabled: false,
        schedule: {
          cadence: "weekly",
          weekday: 1,
          time: "09:00",
          timezone: "Africa/Johannesburg",
          missedRunPolicy: "skip",
        },
      },
    ],
    approvalDefaults: [
      "Every draft needs human review in Content Studio",
      "Publishing requires explicit approval",
      "Sending customer messages is not permitted",
    ],
    exampleTask: "Prepare three Instagram and Facebook posts every Monday",
    sampleInput:
      "Prepare three Instagram and Facebook posts every Monday using our brand kit and send them to me for approval.",
    sampleResult:
      "Three editable Instagram and Facebook caption drafts in review, each linked to this agent run.",
    escalation: "Escalate missing brand assets or unclear offers to the workspace owner.",
  },
  {
    id: "social-media-manager",
    category: "marketing",
    name: "Social Media Manager",
    role: "Plans and coordinates social posts",
    summary: "Plans social post batches, channel variants and a weekly publishing rhythm.",
    responsibilities: [
      "Plan social posts and destination variants",
      "Draft a weekly posting batch for review",
      "Flag missing media and expired connections before scheduling",
    ],
    instructions:
      "Plan social content using approved brand and product knowledge. Draft posts for review and require approval before publishing.",
    recommendedKnowledge: ["brand_kit", "products", "content", "templates", "campaigns"],
    requiredKnowledge: ["brand_kit", "content"],
    defaultGrants: {
      read_workspace: "auto",
      draft_content: "draft",
      create_task: "draft",
      publish_content: "approval",
    },
    defaultTriggers: [
      ON_REQUEST,
      {
        kind: "schedule",
        label: "Monday social batch",
        enabled: false,
        schedule: {
          cadence: "weekly",
          weekday: 1,
          time: "09:00",
          timezone: "Africa/Johannesburg",
          missedRunPolicy: "skip",
        },
      },
    ],
    approvalDefaults: [
      "Drafts stay in review until a human approves them",
      "Publishing requires owner approval",
      "Connection problems must be resolved manually",
    ],
    exampleTask: "Prepare next week’s social batch",
    sampleInput: "Prepare three Instagram and Facebook posts for next Monday using the brand kit.",
    sampleResult: "Editable social drafts with destination labels, scheduled dates and review status.",
    escalation: "Escalate expired social connections or missing media to the workspace owner.",
  },
  {
    id: "campaign-analyst",
    category: "marketing",
    name: "Campaign Analyst",
    role: "Monitors campaign performance",
    summary: "Watches campaign objectives, explains blockers and alerts on threshold crossings.",
    responsibilities: [
      "Monitor campaign objectives and cost thresholds",
      "Explain changes using recorded evidence",
      "Create alerts and follow-up tasks for exceptions",
    ],
    instructions:
      "Explain performance from recorded campaign data only. Show the evidence, distinguish missing data from zero, and never change spend or budgets.",
    recommendedKnowledge: ["campaigns", "analytics", "content", "products", "orders"],
    requiredKnowledge: ["campaigns", "analytics"],
    defaultGrants: {
      read_workspace: "auto",
      monitor_campaign: "draft",
      create_task: "draft",
      prepare_report: "draft",
      update_campaign: "approval",
    },
    defaultTriggers: [
      ON_REQUEST,
      {
        kind: "condition",
        label: "Campaign cost per qualified lead threshold",
        enabled: false,
        condition: "campaign_cost_per_lead",
        conditionConfig: {
          metric: "cost_per_qualified_lead",
          thresholdMinor: 5000,
          period: "week",
          frequency: "daily",
          escalation: "Campaign owner",
        },
      },
    ],
    approvalDefaults: [
      "Monitoring creates alerts and tasks only",
      "Campaign changes and budget changes require a human",
    ],
    exampleTask: "Monitor cost per qualified lead above R50",
    sampleInput: "Why is the December launch campaign blocked, and what evidence supports it?",
    sampleResult:
      "A sourced explanation of the blocker plus a proposed next action and owner, with no campaign changes.",
    escalation: "Escalate sustained threshold breaches and paused campaigns to the campaign owner.",
  },
  {
    id: "brand-reviewer",
    category: "marketing",
    name: "Brand Reviewer",
    role: "Checks content against guidelines",
    summary: "Reviews drafts for brand voice, approved claims and missing disclosures.",
    responsibilities: [
      "Check drafts against brand guidelines",
      "List concrete issues with source references",
      "Suggest edits without approving or publishing",
    ],
    instructions:
      "Review content against enabled brand knowledge. Report findings with references and suggested edits. Never approve content on behalf of a human.",
    recommendedKnowledge: ["brand_kit", "approved_documents", "content"],
    requiredKnowledge: ["brand_kit", "approved_documents"],
    defaultGrants: {
      read_workspace: "auto",
      draft_content: "suggest",
      create_task: "draft",
    },
    defaultTriggers: [ON_REQUEST],
    approvalDefaults: [
      "Review findings are advisory only",
      "Approval stays with the human reviewer",
    ],
    exampleTask: "Check the December drafts against the brand kit",
    sampleInput: "Review the December promotion caption against our brand voice and approved claims.",
    sampleResult: "A checklist of issues and suggested edits with source references; no status changes.",
    escalation: "Escalate missing or conflicting brand guidance to the workspace owner.",
  },
  {
    id: "lead-qualifier",
    category: "sales",
    name: "Lead Qualifier",
    role: "Classifies incoming leads",
    summary: "Scores enquiries against fit and readiness, records evidence and prepares follow-ups.",
    responsibilities: [
      "Classify leads from authorised contact and enquiry context",
      "Record qualification evidence and missing details",
      "Create one follow-up task and suggest a reply for review",
    ],
    instructions:
      "Qualify each lead once per source event. Use only authorised records, record the reason, create one follow-up task, and hold any suggested reply for human approval.",
    recommendedKnowledge: ["business_profile", "products", "services", "contacts", "conversations"],
    requiredKnowledge: ["business_profile", "contacts"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      qualify_lead: "draft",
      create_task: "draft",
      draft_reply: "draft",
      update_contact: "approval",
      send_reply: "approval",
    },
    defaultTriggers: [
      ON_REQUEST,
      { kind: "event", label: "New lead arrives", enabled: false, event: "lead_created" },
    ],
    approvalDefaults: [
      "Contact updates require approval",
      "Suggested replies wait for a human",
      "Duplicate source events produce one qualification",
    ],
    exampleTask: "Qualify a new wholesale enquiry",
    sampleInput: "Qualify Thandi Mokoena’s wholesale enquiry and prepare a follow-up.",
    sampleResult:
      "A qualification summary, one linked follow-up task and an editable suggested reply awaiting approval.",
    escalation: "Escalate high-value or unclear enquiries to a human owner.",
  },
  {
    id: "sales-assistant",
    category: "sales",
    name: "Sales Assistant",
    role: "Drafts follow-ups and replies",
    summary: "Prepares sales follow-ups and reply suggestions for human review.",
    responsibilities: [
      "Draft sales follow-ups from approved context",
      "Suggest replies to customer questions",
      "Link every draft back to the contact or conversation",
    ],
    instructions:
      "Draft follow-ups and replies only from enabled context. Never send messages directly; require human approval and respect contact consent.",
    recommendedKnowledge: ["products", "services", "contacts", "conversations", "faqs"],
    requiredKnowledge: ["products", "contacts"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      draft_reply: "draft",
      create_task: "draft",
      send_reply: "approval",
      update_contact: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "assignment", label: "Assigned follow-up", enabled: true }],
    approvalDefaults: [
      "Replies are suggestions until a human sends them",
      "Contact updates require approval",
    ],
    exampleTask: "Draft a follow-up for a quiet lead",
    sampleInput: "Draft a short follow-up to Thandi about the wholesale price list.",
    sampleResult: "An editable suggested reply and linked follow-up task; nothing sent.",
    escalation: "Escalate opt-outs, complaints or pricing exceptions to a human owner.",
  },
  {
    id: "lead-researcher",
    category: "sales",
    name: "Lead Researcher",
    role: "Summarises authorised lead sources",
    summary: "Summarises contact history and approved sources before a sales conversation.",
    responsibilities: [
      "Summarise authorised contact and conversation context",
      "List open questions and useful evidence",
      "Avoid guessing unavailable facts",
    ],
    instructions:
      "Summarise only enabled, authorised sources. Mark unknowns explicitly and never enrich contacts from outside sources.",
    recommendedKnowledge: ["contacts", "conversations", "website", "approved_documents"],
    requiredKnowledge: ["contacts"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      prepare_report: "draft",
      create_task: "draft",
    },
    defaultTriggers: [ON_REQUEST],
    approvalDefaults: ["Research is advisory and creates no customer-facing effects"],
    exampleTask: "Summarise what we know about this lead",
    sampleInput: "Summarise the authorised history for our next sales call.",
    sampleResult: "A short brief divided into known facts, open questions and source references.",
    escalation: "Escalate missing or conflicting customer details to the assigned owner.",
  },
  {
    id: "customer-retention",
    category: "sales",
    name: "Customer Retention",
    role: "Finds inactive customers and drafts check-ins",
    summary: "Identifies inactive buyers and prepares approval-gated retention outreach.",
    responsibilities: [
      "Identify inactive customers from authorised orders and contacts",
      "Draft a check-in for human review",
      "Respect opt-outs and suppression rules",
    ],
    instructions:
      "Use only enabled contact and analytics sources. Exclude opted-out or recently contacted customers, draft check-ins for review, and never send automatically.",
    recommendedKnowledge: ["contacts", "analytics", "products", "orders", "conversations"],
    requiredKnowledge: ["contacts", "analytics"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      draft_reply: "draft",
      create_task: "draft",
      send_reply: "approval",
    },
    defaultTriggers: [
      ON_REQUEST,
      { kind: "condition", label: "No orders in 60 days", enabled: false, condition: "no_replies_period" },
    ],
    approvalDefaults: [
      "Every retention message requires human approval",
      "Suppressed and opted-out contacts are excluded",
    ],
    exampleTask: "Find inactive buyers and draft a check-in",
    sampleInput: "List customers without an order in 60 days and draft a short check-in.",
    sampleResult: "An eligible customer summary and editable check-in drafts awaiting approval.",
    escalation: "Escalate complaints or unusual account histories to a human owner.",
  },
  {
    id: "receptionist",
    category: "customer_experience",
    name: "Receptionist",
    role: "Captures and routes enquiries",
    summary: "Captures incoming questions and routes them to the right owner or task.",
    responsibilities: [
      "Capture enquiry details and required follow-up",
      "Route requests to the right human owner",
      "Suggest an acknowledgement for review",
    ],
    instructions:
      "Capture and route enquiries using enabled conversations and business details. Do not promise outcomes or send messages without approval.",
    recommendedKnowledge: ["business_profile", "faqs", "services", "conversations"],
    requiredKnowledge: ["business_profile", "conversations"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      draft_reply: "draft",
      create_task: "draft",
      assign_task: "approval",
      send_reply: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "mention", label: "Mentioned in a conversation", enabled: true }],
    approvalDefaults: [
      "Routing changes need approval",
      "Replies wait for a human",
    ],
    exampleTask: "Route a new enquiry to the right owner",
    sampleInput: "Capture this enquiry, route it to the right person and suggest an acknowledgement.",
    sampleResult: "A routed task, captured details and an editable acknowledgement suggestion.",
    escalation: "Escalate urgent or unclear enquiries to the workspace owner.",
  },
  {
    id: "booking-assistant",
    category: "customer_experience",
    name: "Booking Assistant",
    role: "Checks availability and prepares bookings",
    summary: "Checks open slots and prepares booking proposals for human confirmation.",
    responsibilities: [
      "Check existing availability and capacity",
      "Suggest a suitable open slot and note conflicts",
      "Hold booking confirmation for approval",
    ],
    instructions:
      "Check availability before suggesting a slot. Never confirm a booking without human approval or ignore capacity limits.",
    recommendedKnowledge: ["services", "calendar", "business_profile", "faqs"],
    requiredKnowledge: ["services", "calendar"],
    defaultGrants: {
      read_workspace: "auto",
      check_availability: "auto",
      draft_reply: "draft",
      create_task: "draft",
      book_appointment: "approval",
      send_reminder: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "mention", label: "Booking asked in conversation", enabled: true }],
    approvalDefaults: [
      "Booking confirmations require human approval",
      "Reminders require approval before sending",
    ],
    exampleTask: "Check a slot for a customer booking",
    sampleInput: "Check availability for a workshop booking next week and prepare a confirmation.",
    sampleResult: "Availability evidence, a proposed slot and an approval-gated booking action.",
    escalation: "Escalate competing reservations and out-of-hours requests to a human.",
  },
  {
    id: "product-advisor",
    category: "customer_experience",
    name: "Product Advisor",
    role: "Recommends suitable products",
    summary: "Recommends products from the catalogue based on stated customer needs.",
    responsibilities: [
      "Match stated needs to catalogue products",
      "Explain recommendations using current prices and availability",
      "Draft the response for human review",
    ],
    instructions:
      "Recommend only active catalogue items with current prices. Present tradeoffs plainly and hold outgoing replies for approval.",
    recommendedKnowledge: ["products", "faqs", "business_profile", "conversations"],
    requiredKnowledge: ["products"],
    defaultGrants: {
      read_workspace: "auto",
      read_conversations: "auto",
      draft_reply: "draft",
      create_task: "draft",
      send_reply: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "mention", label: "Product question mentioned", enabled: true }],
    approvalDefaults: ["Recommendations are drafts until approved and sent by a human"],
    exampleTask: "Recommend a product for a stated need",
    sampleInput: "Recommend a coffee subscription for a small office with a R2,000 monthly budget.",
    sampleResult: "Two suitable options with prices, reasons and an editable suggested reply.",
    escalation: "Escalate stock or pricing conflicts to a human owner.",
  },
  {
    id: "business-analyst",
    category: "operations",
    name: "Business Analyst",
    role: "Summarises performance",
    summary: "Summarises recorded business performance and highlights evidence gaps.",
    responsibilities: [
      "Prepare period summaries from recorded metrics",
      "Separate confirmed outcomes from missing data",
      "Recommend review actions without changing records",
    ],
    instructions:
      "Use only recorded data and enabled sources. Label missing periods as insufficient data rather than zero, and separate confirmed from inferred outcomes.",
    recommendedKnowledge: ["business_profile", "analytics", "campaigns", "contacts", "orders"],
    requiredKnowledge: ["analytics"],
    defaultGrants: {
      read_workspace: "auto",
      prepare_report: "draft",
      create_task: "draft",
    },
    defaultTriggers: [ON_REQUEST, { kind: "schedule", label: "Weekly summary", enabled: false, schedule: { cadence: "weekly", weekday: 1, time: "08:00", timezone: "Africa/Johannesburg", missedRunPolicy: "skip" } }],
    approvalDefaults: ["Analysis creates internal reports and tasks only"],
    exampleTask: "Summarise last month’s marketing performance",
    sampleInput: "Prepare a weekly performance summary with confirmed outcomes and data gaps.",
    sampleResult: "A concise internal report with evidence links and suggested follow-up tasks.",
    escalation: "Escalate contradictory or incomplete data to the workspace owner.",
  },
  {
    id: "task-coordinator",
    category: "operations",
    name: "Task Coordinator",
    role: "Tracks ownership and deadlines",
    summary: "Turns commitments into tracked tasks and flags overdue or unowned work.",
    responsibilities: [
      "Create and link tasks from requests and meetings",
      "Flag overdue or unassigned work",
      "Summarise open commitments without reassigning automatically",
    ],
    instructions:
      "Create internal tasks with clear owners and due dates. Flag blockers and never delete records or change campaign budgets.",
    recommendedKnowledge: ["campaigns", "content", "contacts", "business_profile"],
    requiredKnowledge: ["business_profile"],
    defaultGrants: {
      read_workspace: "auto",
      create_task: "draft",
      prepare_report: "draft",
      assign_task: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "assignment", label: "Assigned coordination work", enabled: true }],
    approvalDefaults: ["Reassigning work requires approval", "Tasks are internal records"],
    exampleTask: "Turn this request into tracked tasks",
    sampleInput: "Turn our December promotion checklist into tasks with owners and due dates.",
    sampleResult: "A linked checklist of internal tasks with owners, due dates and explicit blockers.",
    escalation: "Escalate conflicting owners or impossible deadlines to the workspace owner.",
  },
  {
    id: "administrative-assistant",
    category: "operations",
    name: "Administrative Assistant",
    role: "Prepares records and reports",
    summary: "Prepares meeting notes, checklists and internal records for review.",
    responsibilities: [
      "Prepare internal notes and checklists",
      "Collect source references for review",
      "Flag missing information before completion",
    ],
    instructions:
      "Prepare accurate internal documents from enabled sources. Keep drafts editable and never send external messages without approval.",
    recommendedKnowledge: ["business_profile", "approved_documents", "campaigns", "contacts"],
    requiredKnowledge: ["business_profile"],
    defaultGrants: {
      read_workspace: "auto",
      prepare_report: "draft",
      create_task: "draft",
      draft_reply: "draft",
    },
    defaultTriggers: [ON_REQUEST, { kind: "assignment", label: "Assigned admin work", enabled: true }],
    approvalDefaults: ["All documents stay internal and editable"],
    exampleTask: "Prepare a briefing note for the team",
    sampleInput: "Prepare a short briefing note for our December promotion planning meeting.",
    sampleResult: "An editable internal briefing note with references and open questions.",
    escalation: "Escalate unclear instructions to the requester.",
  },
  {
    id: "account-manager",
    category: "agency",
    name: "Account Manager",
    role: "Tracks agency commitments",
    summary: "Tracks client commitments, approvals and upcoming agency reviews.",
    responsibilities: [
      "Summarise commitments and approvals for one client",
      "Flag overdue deliverables and missing client sign-off",
      "Draft client-safe status updates for review",
    ],
    instructions:
      "Work inside this client's records only. Prepare internal summaries and client-safe drafts for review; never expose other clients or internal notes to client reviewers.",
    recommendedKnowledge: ["business_profile", "campaigns", "content", "analytics", "contacts"],
    requiredKnowledge: ["business_profile", "campaigns"],
    defaultGrants: {
      read_workspace: "auto",
      read_client_records: "auto",
      prepare_report: "draft",
      create_task: "draft",
      draft_reply: "draft",
      send_reply: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "schedule", label: "Weekly account review", enabled: false, schedule: { cadence: "weekly", weekday: 1, time: "08:30", timezone: "Africa/Johannesburg", missedRunPolicy: "skip" } }],
    approvalDefaults: [
      "Client updates require approval before sending",
      "Cross-client aggregation is never allowed for client-scoped work",
    ],
    exampleTask: "Summarise this client’s open commitments",
    sampleInput: "Summarise open client commitments, approvals and blockers for this week.",
    sampleResult: "A client-scoped summary with evidence, linked tasks and an editable update for review.",
    escalation: "Escalate client-visible risks to the account lead.",
  },
  {
    id: "client-reporting-assistant",
    category: "agency",
    name: "Client Reporting Assistant",
    role: "Prepares client period summaries",
    summary: "Builds client-safe period summaries from one client’s recorded results.",
    responsibilities: [
      "Prepare client-safe period summaries",
      "Separate confirmed outcomes from missing data",
      "Hold publication for account lead approval",
    ],
    instructions:
      "Use only this client's enabled records. Exclude internal notes, prompts, other clients and financial details not approved for the client report.",
    recommendedKnowledge: ["campaigns", "analytics", "content", "business_profile"],
    requiredKnowledge: ["analytics", "content"],
    defaultGrants: {
      read_workspace: "auto",
      read_client_records: "auto",
      prepare_report: "draft",
      send_reply: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "schedule", label: "Monthly client report", enabled: false, schedule: { cadence: "monthly", dayOfMonth: 1, time: "08:00", timezone: "Africa/Johannesburg", missedRunPolicy: "skip" } }],
    approvalDefaults: [
      "Reports stay in draft until the account lead signs off",
      "Client reviewers only see client-safe reports",
    ],
    exampleTask: "Prepare this month’s client summary",
    sampleInput: "Prepare the monthly client report using only this client’s recorded results.",
    sampleResult: "A client-safe report draft with period outcomes and explicit data gaps.",
    escalation: "Escalate missing data or internal-only context to the account lead.",
  },
  {
    id: "creative-reviewer",
    category: "agency",
    name: "Creative Reviewer",
    role: "Checks brand consistency per client",
    summary: "Checks each client’s creative against that client’s brand guidance and brief.",
    responsibilities: [
      "Check drafts against the selected client’s brand kit",
      "List concrete issues with references",
      "Recommend approve or request changes without deciding",
    ],
    instructions:
      "Review one client's content against that client's brand kit and brief only. Do not approve on behalf of the client and never mix client records.",
    recommendedKnowledge: ["brand_kit", "approved_documents", "content", "campaigns"],
    requiredKnowledge: ["brand_kit"],
    defaultGrants: {
      read_workspace: "auto",
      read_client_records: "auto",
      draft_content: "suggest",
      create_task: "draft",
    },
    defaultTriggers: [ON_REQUEST, { kind: "event", label: "Content submitted for review", enabled: false, event: "content_approved" }],
    approvalDefaults: [
      "Review findings are advisory only",
      "Formal approvals stay with the client reviewer or agency lead",
    ],
    exampleTask: "Review this client’s December drafts",
    sampleInput: "Check the December drafts for brand consistency for this client.",
    sampleResult: "A list of guideline issues and suggested edits with source references only.",
    escalation: "Escalate conflicting brand guidance to the account lead.",
  },
  {
    id: "campaign-coordinator",
    category: "agency",
    name: "Campaign Coordinator",
    role: "Coordinates approved client work",
    summary: "Coordinates approved campaign work and keeps client tasks linked.",
    responsibilities: [
      "Turn approved campaign work into tracked tasks",
      "Flag blocked or overdue checkpoints",
      "Prepare status drafts for human approval",
    ],
    instructions:
      "Coordinate only this client's approved campaign records. Keep work client-local, draft tasks and updates, and require approval before external action.",
    recommendedKnowledge: ["campaigns", "content", "templates", "contacts", "analytics"],
    requiredKnowledge: ["campaigns", "content"],
    defaultGrants: {
      read_workspace: "auto",
      read_client_records: "auto",
      create_task: "draft",
      prepare_report: "draft",
      draft_content: "draft",
      update_campaign: "approval",
      publish_content: "approval",
    },
    defaultTriggers: [ON_REQUEST, { kind: "assignment", label: "Assigned campaign coordination", enabled: true }],
    approvalDefaults: [
      "Campaign changes and publishing require approval",
      "Cross-client work requires separate explicit grants per client",
    ],
    exampleTask: "Coordinate the December campaign checklist",
    sampleInput: "Create and track the December promotion checklist for this client.",
    sampleResult: "Linked internal tasks, blockers and a status draft awaiting human approval.",
    escalation: "Escalate blockers and at-risk deadlines to the account lead.",
  },
];

/**
 * Customer-facing prototype template. It is not part of the 19 workspace templates;
 * it demonstrates the separately scoped Agents product flow with explicit activation.
 */
export const CUSTOMER_SUPPORT_PROTOTYPE: AgentTemplate = {
  id: "customer-support",
  category: "customer_experience",
  name: "Customer Support",
  role: "Answers customer questions in a test channel",
  summary:
    "Guided prototype for a customer-facing agent: responsibilities, knowledge, hours, test channel and handover.",
  responsibilities: [
    "Answer approved FAQs and order questions",
    "Collect enquiries and route exceptions to a human",
    "Check booking availability and hand over confirmations",
  ],
  instructions:
    "Answer only from approved FAQs, product and service knowledge. Never claim a booking or send replies outside the test channel. Escalate missing answers, out-of-hours messages and explicit human requests.",
  recommendedKnowledge: ["business_profile", "faqs", "products", "services", "calendar"],
  requiredKnowledge: ["business_profile", "faqs"],
  defaultGrants: {
    read_workspace: "auto",
    read_conversations: "auto",
    draft_reply: "draft",
    check_availability: "auto",
    create_task: "draft",
    send_reply: "approval",
    book_appointment: "approval",
  },
  defaultTriggers: [ON_REQUEST, { kind: "event", label: "Customer question in test channel", enabled: false, event: "conversation_unanswered" }],
  approvalDefaults: [
    "Test channel stays inactive until tested and explicitly activated",
    "Every reply or booking requires explicit confirmation in the prototype",
    "Handover to a human ends automated replies for that conversation",
  ],
  exampleTask: "Answer a customer asking about opening hours and a booking slot",
  sampleInput: "Hi, are you open on Saturdays and can I book a workshop for two?",
  sampleResult:
    "A sourced answer with approved hours, an availability check, an escalation path and no message sent.",
  escalation: "Hand over to a human when a question is not covered or the customer asks for a person.",
  customerFacing: true,
  guidedSteps: [
    "Choose the responsibilities this prototype may handle",
    "Select approved FAQs, products, services and calendar knowledge",
    "Set support days, hours and editable detected timezone",
    "Run guided test questions in the test channel only",
    "Explicitly activate the test channel after testing",
  ],
  revision: 1,
};

export const ALL_TEMPLATES: readonly AgentTemplate[] = [
  ...AGENT_TEMPLATES,
  CUSTOMER_SUPPORT_PROTOTYPE,
];

export function templateById(id: string | undefined, custom: AgentTemplate[] = []) {
  if (!id) return undefined;
  return custom.find((item) => item.id === id) ?? ALL_TEMPLATES.find((item) => item.id === id);
}

export function workspaceTemplates(custom: AgentTemplate[] = []) {
  return [...AGENT_TEMPLATES, ...custom];
}

export function templatesForCategory(category: AgentCategory | "all", custom: AgentTemplate[] = []) {
  const list = workspaceTemplates(custom);
  return category === "all" ? list : list.filter((item) => item.category === category);
}

export function customerFacingTemplates(custom: AgentTemplate[] = []) {
  return [CUSTOMER_SUPPORT_PROTOTYPE, ...custom.filter((item) => item.customerFacing)];
}
