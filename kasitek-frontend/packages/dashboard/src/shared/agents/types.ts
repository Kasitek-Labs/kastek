export type AgentCategory =
  | "marketing"
  | "sales"
  | "customer_experience"
  | "operations"
  | "agency";

export type AgentStatus = "draft" | "active" | "paused" | "archived";

export type AgentCreationPath = "template" | "describe" | "blank" | "duplicate";

export type AgentAutonomy = "assistant" | "supervised" | "autonomous";

export type AgentActorRole = "owner" | "editor" | "reviewer" | "client";

export type AgentScopeKind = "personal" | "organization" | "agency_client" | "agency_portfolio";

export type AgentPermissionLevel = "denied" | "suggest" | "draft" | "approval" | "auto";

export type AgentActionKey =
  | "read_workspace"
  | "read_client_records"
  | "read_conversations"
  | "check_availability"
  | "draft_content"
  | "create_task"
  | "draft_reply"
  | "prepare_report"
  | "monitor_campaign"
  | "qualify_lead"
  | "schedule_content"
  | "publish_content"
  | "send_reply"
  | "send_reminder"
  | "book_appointment"
  | "update_contact"
  | "assign_task"
  | "update_campaign"
  | "change_budget"
  | "delete_records"
  | "manage_permissions";

export type AgentKnowledgeKind =
  | "business_profile"
  | "brand_kit"
  | "products"
  | "services"
  | "approved_documents"
  | "website"
  | "faqs"
  | "authorized_records"
  | "campaigns"
  | "content"
  | "contacts"
  | "analytics"
  | "calendar"
  | "conversations"
  | "templates"
  | "orders";

export type AgentKnowledgeState = "connected" | "disconnected" | "revoked" | "missing";

export type AgentKnowledgeSource = {
  id: string;
  kind: AgentKnowledgeKind;
  label: string;
  detail: string;
  visibility: "workspace" | "client" | "personal";
  freshness: string;
  state: AgentKnowledgeState;
  enabled: boolean;
  /** Example facts visible in this source, safe for previews. */
  preview: string[];
};

export type AgentGrant = {
  action: AgentActionKey;
  level: AgentPermissionLevel;
  note?: string;
};

export type AgentTriggerKind =
  | "on_request"
  | "assignment"
  | "mention"
  | "schedule"
  | "event"
  | "condition";

export type AgentTriggerSchedule = {
  cadence: "daily" | "weekdays" | "weekly" | "monthly";
  weekday?: number; // 0 = Sunday
  dayOfMonth?: number;
  time: string; // HH:MM in timezone
  timezone: string;
  endDate?: string; // YYYY-MM-DD
  missedRunPolicy: "skip" | "run_once";
};

export type AgentTriggerCondition =
  | "campaign_cost_per_lead"
  | "campaign_spend_pacing"
  | "no_bookings_period"
  | "low_stock_product"
  | "no_replies_period";

export type AgentTriggerEvent =
  | "lead_created"
  | "booking_confirmed"
  | "campaign_paused"
  | "content_approved"
  | "conversation_unanswered"
  | "purchase_recorded";

export type AgentTrigger = {
  id: string;
  kind: AgentTriggerKind;
  label: string;
  enabled: boolean;
  schedule?: AgentTriggerSchedule;
  event?: AgentTriggerEvent;
  condition?: AgentTriggerCondition;
  conditionConfig?: {
    metric?: string;
    thresholdMinor?: number;
    period?: "day" | "week" | "month";
    frequency?: "hourly" | "daily" | "weekly";
    escalation?: string;
    campaignId?: string;
  };
  nextRunAt?: number;
  lastRunAt?: number;
  lastRunPeriod?: string;
  dedupeKey?: string;
  lastMonitorState?: "insufficient_data" | "below_threshold" | "above_threshold";
  lastMonitorAt?: number;
  lastMonitorPeriod?: string;
  lastAlertAt?: number;
  lastAlertPeriod?: string;
};

export type AgentLimits = {
  dailyRunLimit: number;
  monthlyCostCeilingMinor: number;
  stopAfterFailures: number;
};

export type AgentRecord = {
  id: string;
  schema: 1;
  name: string;
  role: string;
  initials: string;
  tone: string;
  ownerName: string;
  ownerId?: string;
  product: "growth" | "agency";
  workspaceId: string;
  clientId?: string;
  scopeKind: AgentScopeKind;
  templateId?: string;
  templateRevision?: number;
  creationPath: AgentCreationPath;
  autonomy?: AgentAutonomy;
  promptSeed?: string;
  responsibilities: string[];
  instructions: string;
  status: AgentStatus;
  configRevision: number;
  activeRevision?: number;
  knowledge: AgentKnowledgeSource[];
  grants: AgentGrant[];
  triggers: AgentTrigger[];
  limits: AgentLimits;
  createdAt: number;
  updatedAt: number;
  activatedAt?: number;
  pausedAt?: number;
  archivedAt?: number;
  lastActivityAt?: number;
  lastTestedAt?: number;
  savedTemplateName?: string;
  prototype?: {
    supportDays: number[];
    supportStart: string;
    supportEnd: string;
    timezone: string;
    channelTestedAt?: number;
    channelActiveAt?: number;
    handedOverAt?: number;
  };
};

export type AgentRunStatus =
  | "queued"
  | "running"
  | "awaiting_approval"
  | "blocked"
  | "completed"
  | "failed"
  | "cancelled"
  | "handed_over";

export type AgentActionStatus =
  | "pending"
  | "suggested"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "executed"
  | "failed"
  | "blocked"
  | "cancelled"
  | "expired";

export type AgentEffectRef = {
  type: "deliverable" | "task" | "reply" | "report" | "contact" | "campaign" | "booking" | "notification" | "none";
  id?: string;
  label?: string;
  href?: string;
};

export type DraftContentPayload = {
  title: string;
  body: string;
  channelLabel: string;
  format: "social" | "email" | "whatsapp" | "ad" | "blog" | "landing_page";
  scheduledDate: string;
  scheduledTime: string;
  thumbnail?: string;
  headline?: string;
  ctaLabel?: string;
  destinationUrl?: string;
  account?: string;
  reviewer?: string;
};

export type AgentActionPayload = {
  drafts?: DraftContentPayload[];
  task?: {
    title: string;
    dueLabel: string;
    priority: "high" | "normal" | "low";
    linkedTo?: string;
    href?: string;
  };
  reply?: {
    conversationId?: string;
    recipient?: string;
    text: string;
  };
  publication?: {
    deliverableId?: string;
    title?: string;
    scheduleAt?: number;
  };
  lead?: {
    contactId?: string;
    contactName?: string;
    stage?: string;
    note?: string;
  };
  monitor?: {
    campaignId?: string;
    metric?: string;
    thresholdMinor?: number;
    period?: string;
    frequency?: string;
    escalation?: string;
  };
  report?: {
    title: string;
    body: string;
  };
  contact?: {
    contactId?: string;
    contactName?: string;
    tags?: string[];
    note?: string;
  };
  booking?: {
    serviceName?: string;
    slot?: string;
    contactName?: string;
  };
};

export type AgentRunAction = {
  id: string;
  kind: AgentActionKey;
  label: string;
  detail: string;
  status: AgentActionStatus;
  requiresApproval: boolean;
  grantLevel: AgentPermissionLevel;
  risk: "low" | "medium" | "high";
  createdAt: number;
  decidedAt?: number;
  decidedBy?: string;
  feedback?: string;
  changeRequest?: string;
  executedAt?: number;
  resultSummary?: string;
  blockReason?: string;
  expiresAt?: number;
  idempotencyKey: string;
  clientVisible?: boolean;
  effectRef?: AgentEffectRef;
  effectRefs?: AgentEffectRef[];
  costMinor?: number;
  payload?: AgentActionPayload;
};

export type AgentEvidenceRef = {
  id: string;
  label: string;
  source: string;
  detail: string;
  visibility: "workspace" | "client" | "personal";
  recordHref?: string;
};

export type AgentRunOutput = {
  kind: "deliverable" | "task" | "reply" | "report" | "note" | "alert" | "booking";
  id?: string;
  label: string;
  detail: string;
  href?: string;
};

export type AgentRunSourceRef = {
  kind:
    | "campaign"
    | "task"
    | "conversation"
    | "contact"
    | "booking"
    | "content"
    | "template"
    | "manual"
    | "webhook";
  id?: string;
  label?: string;
  href?: string;
};

export type AgentRunInput = {
  instruction: string;
  trigger?: AgentTriggerKind;
  sourceEventId?: string;
  sourceRef?: AgentRunSourceRef;
  title?: string;
  requestedBy?: string;
  context?: {
    campaignId?: string;
    contactId?: string;
    conversationId?: string;
    deliverableId?: string;
    taskId?: string;
    clientId?: string;
    workspaceName?: string;
    timezone?: string;
  };
};

export type AgentRun = {
  id: string;
  agentId: string;
  agentName: string;
  agentRole: string;
  agentVersion: number;
  scopeKind: AgentScopeKind;
  product: "growth" | "agency";
  workspaceId: string;
  clientId?: string;
  requester: string;
  owner: string;
  trigger: AgentTriggerKind;
  sourceEventId?: string;
  sourceRef?: AgentRunSourceRef;
  title: string;
  instruction: string;
  status: AgentRunStatus;
  createdAt: number;
  startedAt?: number;
  updatedAt: number;
  finishedAt?: number;
  outcome?: string;
  summary?: string;
  evidence: AgentEvidenceRef[];
  actions: AgentRunAction[];
  outputs: AgentRunOutput[];
  costMinor: number;
  usageUnits: number;
  error?: string;
  restrictionNotes: string[];
  escalation?: string;
  reviewNote?: string;
  scheduleTriggerId?: string;
  configRevision: number;
};

export type AgentActivityKind =
  | "created"
  | "updated"
  | "tested"
  | "activated"
  | "paused"
  | "resumed"
  | "archived"
  | "duplicated"
  | "template_saved"
  | "run_started"
  | "run_completed"
  | "run_failed"
  | "run_blocked"
  | "approval_requested"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "executed"
  | "handoff"
  | "usage"
  | "reset"
  | "monitor_alert"
  | "monitor_recovered"
  | "scheduled_run";

export type AgentActivityEvent = {
  id: string;
  at: number;
  actor: string;
  actorKind: "human" | "agent" | "system";
  kind: AgentActivityKind;
  label: string;
  detail?: string;
  agentId?: string;
  agentName?: string;
  runId?: string;
  href?: string;
  tone: "neutral" | "info" | "success" | "warning" | "danger";
  clientId?: string;
  costMinor?: number;
};

export type AgentChatMessage = {
  id: string;
  agentId: string;
  role: "user" | "agent" | "system";
  text: string;
  at: number;
  runId?: string;
  evidence?: string[];
  outputRefs?: AgentRunOutput[];
  status?: "sent" | "awaiting_approval" | "blocked" | "completed";
};

export type AgentTemplate = {
  id: string;
  category: AgentCategory;
  name: string;
  role: string;
  summary: string;
  responsibilities: string[];
  instructions: string;
  recommendedKnowledge: AgentKnowledgeKind[];
  requiredKnowledge: AgentKnowledgeKind[];
  defaultGrants: Partial<Record<AgentActionKey, AgentPermissionLevel>>;
  defaultTriggers: Array<
    Pick<AgentTrigger, "kind" | "label" | "schedule" | "event" | "condition" | "conditionConfig"> & {
      enabled?: boolean;
    }
  >;
  approvalDefaults: string[];
  exampleTask: string;
  sampleInput: string;
  sampleResult: string;
  escalation: string;
  customerFacing?: boolean;
  guidedSteps?: string[];
  custom?: boolean;
  sourceAgentId?: string;
  revision?: number;
};

export type AgentsState = {
  schema: 1;
  revision: number;
  agents: AgentRecord[];
  runs: AgentRun[];
  activity: AgentActivityEvent[];
  chats: AgentChatMessage[];
  customTemplates: AgentTemplate[];
  processedEvents?: Record<string, number>;
  lab?: {
    agentsDisabled?: boolean;
    failNextRun?: boolean;
    revokeNextGrant?: boolean;
  };
};

export type AgentTestPreview = {
  input: string;
  evidence: AgentEvidenceRef[];
  actions: Array<{
    kind: AgentActionKey;
    label: string;
    detail: string;
    permission: AgentPermissionLevel;
    effect: string;
  }>;
  restrictions: string[];
  estimatedCostMinor: number;
  estimatedUnits: number;
  escalation: string;
  valid: boolean;
  errors: string[];
};

export type AgentScopeInfo = {
  key: string;
  product: "growth" | "agency";
  workspaceId: string;
  clientId?: string;
  label: string;
  timezone: string;
  kind: AgentScopeKind;
  actor: AgentActorRole;
  accountId?: string;
  accountName: string;
  canCreate: boolean;
  canManage: boolean;
  canRun: boolean;
  canApprove: boolean;
  isReviewer: boolean;
  isDemoLab: boolean;
};
