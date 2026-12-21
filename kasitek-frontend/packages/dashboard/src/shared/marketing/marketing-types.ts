import type { BrandKey } from "@/shared/components/brand-icon";

export type CampaignDetailStage = "Overview" | "Plan" | "Audience" | "Content" | "Review" | "Launch" | "Results";

export type ContentStage = "Overview" | "Plan" | "Create" | "Review" | "Publish" | "Library";

export type ChannelFormat =
  | "social"
  | "ad"
  | "email"
  | "whatsapp"
  | "blog"
  | "landing_page";

export type DeliverableStatus =
  | "draft"
  | "needs_review"
  | "changes_requested"
  | "approved"
  | "preloaded"
  | "scheduled"
  | "live"
  | "published"
  | "paused";

export type CampaignPhaseKey =
  | `phase_${string}`
  | "warmup"
  | "preload"
  | "vip"
  | "launch"
  | "last_call"
  | "rollback"
  | "rotation";

export type CampaignStatus = "ongoing" | "scheduled" | "planning" | "paused" | "completed";

export type CampaignMode = "ongoing" | "multi_phase" | "quick_send";

export type CampaignSetupStep = "type" | "goal" | "channels" | "details" | "review";

export type CampaignDuration = "fixed" | "open";

export type CampaignReviewCadence = "weekly" | "fortnightly" | "monthly";

export type CampaignReviewDecision = {
  id: string;
  at: number;
  actor: string;
  owner: string;
  decision: string;
  nextAt: number;
  cadence: CampaignReviewCadence;
};

export type CampaignCarryOverPolicy = "reset" | "carry_over";

export type ConnectionHealth = "connected" | "expired" | "disconnected";

export type WorkspaceConnection = {
  id: string;
  provider: string;
  name: string;
  kind: "Social" | "Messaging";
  format: ChannelFormat;
  status: ConnectionHealth;
  selectedAccount: string;
  availableAccounts: string[];
  lastChecked: string;
  reason?: string;
};

export type ClientReportSignOff = {
  id: string;
  period: string;
  signedOffBy: string;
  signedOffAt: number;
  note: string;
  snapshot?: unknown;
};

export type PublicationDestination = {
  id: string;
  provider: string;
  label: string;
  account: string;
  accountId: string;
  health: "connected" | "attention" | "disconnected";
};

export type EditorialSeries = {
  id: string;
  name: string;
  objective: string;
  format: ChannelFormat;
  channelLabel: string;
  account: string;
  owner: string;
  cadenceDays: number;
  nextDate: string;
  scheduledTime: string;
  timezone: string;
  campaignId?: string | null;
  active: boolean;
  createdAt: string;
};

export type AgencyCommitment = {
  id: string;
  period: string;
  unit: string;
  promised: number;
  dueDate: string;
  acceptanceRule: string;
  owner: string;
  reviewer: string;
  campaignId?: string | null;
  carryOver?: number;
  notes?: string;
};

export type RecurringScheduleKind =
  | "creative_refresh"
  | "recurring_send"
  | "pacing_check"
  | "audience_sync";

export type RecurringScheduleItem = {
  deliverableId?: string;
  everyDays?: number;
  nextAt?: number;
  anchorAt?: number;
  endDate?: string;
  timezone?: string;
  history?: { at: number; note: string }[];
  id: string;
  campaignId: string;
  title: string;
  cadence: string;
  nextRunLabel: string;
  channel: string;
  owner: string;
  kind: RecurringScheduleKind;
  active: boolean;
  dueSoon?: boolean;
  lastRunLabel?: string;
};

export type CampaignBrief = {
  goal: string;
  intendedAudience?: string;
  measurement?: string;
  targetRevenue: string;
  windowLabel: string;
  timezone: string;
  offerSummary: string;
  promoCode: string;
  exclusions: string;
  landingUrl: string;
  utmCampaign: string;
  segments: { name: string; count: number; channel: string }[];
  budgetTotal: string;
  budgetSplit: { channel: string; amount: string; share: number }[];
};

export type CampaignPhase = {
  start?: string;
  end?: string;
  id: string;
  key: CampaignPhaseKey;
  title: string;
  window: string;
  leadTimeNote: string;
  objective: string;
};

export type OperationalGate = {
  dependsOn?: string[];
  id: string;
  campaignId: string;
  phaseKey: CampaignPhaseKey;
  title: string;
  detail: string;
  owner: string;
  dueLabel: string;
  category: "qa" | "approval" | "tracking" | "audience" | "rollback";
  done: boolean;
  blocking: boolean;
};

export type ReviewComment = {
  id: string;
  author: string;
  role: string;
  body: string;
  createdAt: string;
};

export type MarketingDeliverable = {
  dependsOn?: string[];
  fixedDate?: boolean;
  editorial?: import("./editorial").EditorialFields;
  id: string;
  campaignId: string | null;
  phaseKey?: CampaignPhaseKey;
  seriesId?: string;
  destinations?: PublicationDestination[];
  title: string;
  format: ChannelFormat;
  channelLabel: string;
  thumbnail?: string;
  status: DeliverableStatus;
  scheduledDate: string; // YYYY-MM-DD
  scheduledDayLabel: string;
  scheduledTime: string;
  sourceAgent?: {
    agentId: string;
    agentName: string;
    runId: string;
    configRevision?: number;
  };
  owner: string;
  version: number;
  headline?: string;
  body: string;
  ctaLabel?: string;
  destinationUrl?: string;
  utmTag?: string;
  recipientSegment?: string;
  recipientCount?: number;
  suppressBuyers?: boolean;
  templateName?: string;
  externalReviewStatus?: "Not submitted" | "In review" | "Approved · Paused" | "Live";
  fatigueAlert?: string;
  deliveryStats?: {
    sent?: number;
    delivered?: number;
    clicks?: number;
    conversions?: number;
    spend?: string;
    roas?: string;
  };
  comments: ReviewComment[];
};

export type CampaignChannelMark =
  | { kind: "brand"; brand: BrandKey }
  | { kind: "format"; format: ChannelFormat };

export type MarketingCampaign = {
  plan?: import("./campaign-planning").CampaignPlan;
  cancelled?: boolean;
  coordinated?: boolean;
  id: string;
  name: string;
  subtitle: string;
  mode: CampaignMode;
  status: CampaignStatus;
  duration?: CampaignDuration;
  setupComplete?: boolean;
  setupStep?: CampaignSetupStep;
  startMonth: string;
  dateRange: string;
  nextActionLabel: string;
  nextReviewAt?: number;
  reviewCadence?: CampaignReviewCadence;
  reviewDecisions?: CampaignReviewDecision[];
  carryOverPolicy?: CampaignCarryOverPolicy;
  closedAt?: number;
  closureNote?: string;
  channels: ChannelFormat[];
  channelMarks?: CampaignChannelMark[];
  brief: CampaignBrief;
  phases: CampaignPhase[];
  suppressRecentBuyers: boolean;
  emergencyPaused: boolean;
  liveStats?: {
    monthlyBudgetCap: string;
    monthlySpendToDate: string;
    pacingPercent: number;
    primaryMetricLabel: string;
    primaryMetricValue: string;
    secondaryMetricLabel: string;
    secondaryMetricValue: string;
    healthNote: string;
    healthTone: "success" | "warning" | "info";
  };
  results?: {
    revenue: string;
    orders: number;
    roas: string;
    whatsappDelivery: string;
    emailOpenRate: string;
    topPerformer: string;
    takeaway: string;
  };
};

export type SharedMediaAsset = {
  id: string;
  name: string;
  kind: "Image" | "Video" | "Ad Kit" | "Banner";
  dimensions: string;
  tone: "stone" | "amber" | "emerald" | "slate" | "rose";
  usedIn: string[];
  updatedAt: string;
};

export type CampaignPlaybook = {
  id: string;
  name: string;
  mode: CampaignMode;
  duration: string;
  summary: string;
  channels: ChannelFormat[];
  phaseCount: number;
  gateCount: number;
  defaultOffer: string;
  defaultCode: string;
};


export type SocialAccount = {
  id: string;
  connectionId: string;
  workspaceId: string;
  clientId?: string;
  clientName?: string;
  provider: "instagram" | "facebook" | "linkedin";
  providerLabel: string;
  externalId: string;
  handle: string;
  displayName: string;
  status: "connected" | "expired" | "disconnected";
  statusReason?: string;
  initials: string;
  reconnectable: boolean;
};

export type ContentMediaMeta = {
  url?: string;
  poster?: string;
  alt?: string;
  tag?: "photo" | "video" | "brand";
  duration?: string;
};

export type ContentItemMeta = {
  updatedAt: number;
  updatedBy: string;
};

export type ResolvedTarget = {
  target: import("./editorial").CreativeTarget;
  account?: SocialAccount;
  format: string;
  crop: string;
  caption: string;
  mediaIds: string[];
  link: string;
  time: string;
  overrides: import("./editorial").TargetOverrideKey[];
  identityChanged: boolean;
  identityChangedLabel?: string;
  blockers: string[];
  approximation: string;
};

export type MarketingWorkspaceContext = {
  product: "growth" | "agency";
  workspaceName: string;
  clientContact?: string;
  campaignsHref: string;
  contentHref: string;
  templatesHref: string;
  analyticsHref: string;
  settingsHref?: string;
  overviewHref?: string;
};
