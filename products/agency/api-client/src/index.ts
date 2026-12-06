import { useMutation, useQuery } from "@tanstack/react-query";

const placeholder = <T,>(data: T) => data;
const DEFAULT_TENANT_API_BASE_URL = "/api/tenant";
const ACTIVE_WORKSPACE_KEY = "kasitek.agency.selected-workspace-slug";

function getTenantApiBaseUrl() {
  return DEFAULT_TENANT_API_BASE_URL;
}

function tenantApiUrl(path: string) {
  return `${getTenantApiBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

async function fetchTenantJson<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Content-Type", "application/json");
  if (typeof window !== "undefined") {
    const routeSlug = window.location.pathname.match(/^\/portal\/([^/]+)/)?.[1];
    const selectedSlug = routeSlug
      ? decodeURIComponent(routeSlug)
      : window.localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    if (selectedSlug) headers.set("x-kasitek-tenant-slug", selectedSlug);
  }
  const response = await fetch(tenantApiUrl(path), {
    credentials: "include",
    ...init,
    headers,
  });

  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(payload.error || `Request failed with status ${response.status}`);
  }

  return payload;
}

export const getListReportingDashboardsQueryKey = () => ["tenant", "reporting", "dashboards"];
export const getListTenantClientsQueryKey = () => ["tenant", "clients"];
export const getListTenantClientUsersQueryKey = (tenantClientId: string) => [
  "tenant",
  "clients",
  tenantClientId,
  "users",
];
export const getClientOverviewQueryKey = () => ["tenant", "client", "overview"];
export const getClientConversationsQueryKey = () => ["tenant", "client", "conversations"];
export const getClientLeadsQueryKey = () => ["tenant", "client", "leads"];
export const getClientLeadStatsQueryKey = () => ["tenant", "client", "leads", "stats"];
export const getClientConversationQueryKey = (conversationId: string) => [
  "tenant",
  "client",
  "conversations",
  conversationId,
];
export const getClientConversationMessagesQueryKey = (conversationId: string) => [
  "tenant",
  "client",
  "conversations",
  conversationId,
  "messages",
];
export const getListNurturingSequencesQueryKey = () => ["tenant", "nurturing", "sequences"];
export const getGetNurturingStatsQueryKey = () => ["tenant", "nurturing", "stats"];
export const getListAeoContentQueryKey = () => ["tenant", "aeo", "content"];
export const getGetAeoCitationsQueryKey = () => ["tenant", "aeo", "citations"];
export const getListLeadsQueryKey = () => ["tenant", "leads"];
export const getGetLeadsStatsQueryKey = () => ["tenant", "leads", "stats"];
export const getListReviewCampaignsQueryKey = () => ["tenant", "reviews", "campaigns"];
export const getGetReviewStatsQueryKey = () => ["tenant", "reviews", "stats"];
export const getListVoiceAgentsQueryKey = () => ["tenant", "voice", "agents"];
export const getListVoiceCallsQueryKey = () => ["tenant", "voice", "calls"];

export function useGetDashboardSummary(..._args: any[]) {
  return useQuery({
    queryKey: ["tenant", "dashboard", "summary"],
    queryFn: async () =>
      fetchTenantJson<{
        summary: {
          workspaceId: string;
          workspaceSlug: string;
          totalClients: number;
          activeAgents: number;
          totalConversations: number;
          totalLeads: number;
          requestsThisMonth: number;
        };
      }>("/api/dashboard/summary").then((payload) => payload.summary),
  });
}

export function useGetDashboardActivity(..._args: any[]) {
  return useQuery<any>({
    queryKey: ["tenant", "dashboard", "activity"],
    queryFn: async () =>
      fetchTenantJson<{
        activity: Array<{
          id: string;
          title: string;
          description: string;
          timestamp: string;
        }>;
      }>("/api/dashboard/activity").then((payload) => payload.activity),
  });
}

export function useListServices(..._args: any[]) {
  return useQuery<any>({
    queryKey: ["tenant", "services"],
    queryFn: async () =>
      fetchTenantJson<{
        services: Array<{ id: string; name: string; isActive: boolean }>;
      }>("/api/dashboard/services").then((payload) => payload.services),
  });
}

export function useListLeads(..._args: any[]) {
  return useQuery({
    queryKey: getListLeadsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        leads: Array<{
          id: string;
          tenant_client_id: string;
          tenant_client_name: string;
          name: string;
          email: string;
          phone?: string | null;
          company?: string | null;
          source: string;
          status: string;
          score: number;
          notes?: string | null;
          created_at: string;
          updated_at: string;
        }>;
      }>("/api/leads").then((payload) => payload),
  });
}

export function useListTenantClients(..._args: any[]) {
  return useQuery({
    queryKey: getListTenantClientsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        clients: Array<{
          id: string;
          name: string;
          slug: string;
          status: string;
          user_count: number;
          external_ref?: string | null;
          metadata?: Record<string, unknown>;
          created_at: string;
          updated_at: string;
        }>;
      }>("/api/clients").then((payload) => payload.clients),
  });
}

export function useCreateTenantClient(..._args: any[]) {
  return useMutation({
    mutationFn: async (input: {
      name: string;
      slug?: string;
      external_ref?: string;
      admin_email: string;
    }) =>
      fetchTenantJson<{
        client: {
          id: string;
          workspaceId: string;
          name: string;
          slug: string;
          externalRef?: string | null;
          status: string;
        };
        adminInvite: {
          email: string;
          emailSent: boolean;
          activationUrl?: string | null;
          portalUrl?: string | null;
          expiresAt: string;
        };
      }>("/api/clients", {
        method: "POST",
        body: JSON.stringify({
          name: input.name,
          slug: input.slug,
          external_ref: input.external_ref,
          adminEmail: input.admin_email,
        }),
      }),
  });
}

export function useListTenantClientUsers(tenantClientId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getListTenantClientUsersQueryKey(tenantClientId),
    enabled: options?.enabled ?? !!tenantClientId,
    queryFn: async () =>
      fetchTenantJson<{
        users: Array<{
          id: string;
          tenant_client_id: string;
          email: string;
          name?: string | null;
          status: string;
          created_at: string;
          updated_at: string;
        }>;
      }>(`/api/clients/${tenantClientId}/users`).then((payload) => payload.users),
  });
}

export function useInviteTenantClientUser(..._args: any[]) {
  return useMutation({
    mutationFn: async (input: {
      tenantClientId: string;
      email: string;
      name?: string;
      role?: string;
    }) =>
      fetchTenantJson<{
        invite: {
          id: string;
          tenantClientId: string;
        tenantClientUserId: string;
        email: string;
        role: string;
        expiresAt: string;
        token: string;
        activationUrl?: string | null;
        emailSent: boolean;
      };
      }>(`/api/clients/${input.tenantClientId}/invites`, {
        method: "POST",
        body: JSON.stringify({
          email: input.email,
          name: input.name,
          role: input.role,
        }),
      }).then((payload) => payload.invite),
  });
}

export function useGetClientOverview(..._args: any[]) {
  return useQuery({
    queryKey: getClientOverviewQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        overview: {
          workspaceId: string;
          workspaceSlug: string;
          tenantClientId: string;
          tenantClientName: string;
          totalUsers: number;
          totalConversations: number;
          openConversations: number;
          totalMessages: number;
        };
      }>("/api/client/overview").then((payload) => payload.overview),
  });
}

export function useListClientWork(..._args: any[]) {
  return useQuery({
    queryKey: ["tenant", "client", "work"],
    queryFn: async () =>
      fetchTenantJson<{
        work: Array<{
          id: string;
          campaignName: string | null;
          title: string;
          type: string;
          channel: string | null;
          content: Record<string, unknown>;
          externalUrl: string | null;
          updatedAt: string;
        }>;
      }>("/api/client/work").then((payload) => payload.work),
  });
}

export function useListClientReports(..._args: any[]) {
  return useQuery({
    queryKey: ["tenant", "client", "reports"],
    queryFn: async () =>
      fetchTenantJson<{
        campaigns: Array<{
          id: string;
          name: string;
          objective: string;
          status: string;
          metricCount: number;
          latestPeriod: string | null;
          latestMetrics: Record<string, unknown>;
        }>;
      }>("/api/client/reports").then((payload) => payload.campaigns),
  });
}

export function useListClientConversations(..._args: any[]) {
  return useQuery({
    queryKey: getClientConversationsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        conversations: Array<{
          id: string;
          external_id?: string | null;
          channel: string;
          customer_identifier: string;
          customer_name?: string | null;
          status: string;
          metadata: Record<string, unknown>;
          last_message_at: string;
          created_at: string;
          updated_at: string;
        }>;
      }>("/api/client/conversations").then((payload) => payload.conversations),
  });
}

export function useGetClientConversation(conversationId: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getClientConversationQueryKey(conversationId),
    enabled: options?.enabled ?? !!conversationId,
    queryFn: async () =>
      fetchTenantJson<{
        conversation: {
          id: string;
          external_id?: string | null;
          channel: string;
          customer_identifier: string;
          customer_name?: string | null;
          status: string;
          metadata: Record<string, unknown>;
          last_message_at: string;
          created_at: string;
          updated_at: string;
        };
      }>(`/api/client/conversations/${conversationId}`).then((payload) => payload.conversation),
  });
}

export function useListClientConversationMessages(
  conversationId: string,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: getClientConversationMessagesQueryKey(conversationId),
    enabled: options?.enabled ?? !!conversationId,
    queryFn: async () =>
      fetchTenantJson<{
        messages: Array<{
          id: string;
          sender_role: string;
          content: string;
          metadata: Record<string, unknown>;
          created_at: string;
        }>;
      }>(`/api/client/conversations/${conversationId}/messages`).then((payload) => payload.messages),
  });
}

export function useGetLeadsStats(..._args: any[]) {
  return useQuery({
    queryKey: getGetLeadsStatsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        stats: {
          total: number;
          qualified: number;
          converted: number;
          weeklyTrend: Array<{ date: string; count: number }>;
          byStatus: Array<{ status: string; count: number }>;
        };
      }>("/api/leads/stats").then((payload) => payload.stats),
  });
}

export function useCreateLead(..._args: any[]) {
  return useMutation({
    mutationFn: async (input: {
      tenantClientId: string;
      name: string;
      email: string;
      phone?: string;
      company?: string;
      source: string;
      notes?: string;
    }) =>
      fetchTenantJson<{
        lead: {
          id: string;
          tenantClientId: string;
          tenantClientName: string;
          name: string;
          email: string;
          phone?: string | null;
          company?: string | null;
          source: string;
          status: string;
          score: number;
          notes?: string | null;
        };
      }>("/api/leads", {
        method: "POST",
        body: JSON.stringify(input),
      }).then((payload) => payload.lead),
  });
}

export function useListClientLeads(..._args: any[]) {
  return useQuery({
    queryKey: getClientLeadsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        leads: Array<{
          id: string;
          tenant_client_id: string;
          tenant_client_name: string;
          name: string;
          email: string;
          phone?: string | null;
          company?: string | null;
          source: string;
          status: string;
          score: number;
          notes?: string | null;
          created_at: string;
          updated_at: string;
        }>;
      }>("/api/client/leads").then((payload) => payload.leads),
  });
}

export function useGetClientLeadStats(..._args: any[]) {
  return useQuery({
    queryKey: getClientLeadStatsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        stats: {
          total: number;
          qualified: number;
          converted: number;
          byStatus: Array<{ status: string; count: number }>;
        };
      }>("/api/client/leads/stats").then((payload) => payload.stats),
  });
}

export function useListReportingDashboards(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListReportingDashboardsQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

export function useCreateReportingDashboard(..._args: any[]) {
  return useMutation<any, any, any>({
    mutationFn: async (input: unknown) => placeholder(input),
  });
}

export function useGetDashboardMetrics(..._args: any[]) {
  return useQuery<any>({
    queryKey: ["tenant", "reporting", "metrics"],
    queryFn: async () =>
      placeholder({
        sessions: 0,
        leads: 0,
        conversions: 0,
        revenue: 0,
        monthlyTrend: [],
      }),
  });
}

export function useListNurturingSequences(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListNurturingSequencesQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

export function useCreateNurturingSequence(..._args: any[]) {
  return useMutation<any, any, any>({
    mutationFn: async (input: unknown) => placeholder(input),
  });
}

export function useGetNurturingStats(..._args: any[]) {
  return useQuery<any>({
    queryKey: getGetNurturingStatsQueryKey(),
    queryFn: async () =>
      placeholder({
        total: 0,
        active: 0,
        conversions: 0,
        totalEnrolled: 0,
        activeSequences: 0,
        avgOpenRate: 0,
        avgResponseRate: 0,
        conversionsThisMonth: 0,
      }),
  });
}

export function useListAeoContent(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListAeoContentQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

export function useCreateAeoContent(..._args: any[]) {
  return useMutation<any, any, any>({
    mutationFn: async (input: unknown) => placeholder(input),
  });
}

export function useGetAeoCitations(..._args: any[]) {
  return useQuery<any>({
    queryKey: getGetAeoCitationsQueryKey(),
    queryFn: async () =>
      placeholder({
        totalCitations: 0,
        citationsThisMonth: 0,
        topPlatforms: [],
        recentCitations: [],
      }),
  });
}

export function useListReviewCampaigns(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListReviewCampaignsQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

export function useCreateReviewCampaign(..._args: any[]) {
  return useMutation<any, any, any>({
    mutationFn: async (input: unknown) => placeholder(input),
  });
}

export function useGetReviewStats(..._args: any[]) {
  return useQuery<any>({
    queryKey: getGetReviewStatsQueryKey(),
    queryFn: async () =>
      placeholder({
        total: 0,
        sent: 0,
        reviews: 0,
        avgRating: 0,
        totalReviews: 0,
        positiveRate: 0,
        googleReviews: 0,
        negativesCaptured: 0,
        ratingDistribution: [],
      }),
  });
}

export function useListVoiceAgents(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListVoiceAgentsQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

export function useCreateVoiceAgent(..._args: any[]) {
  return useMutation<any, any, any>({
    mutationFn: async (input: unknown) => placeholder(input),
  });
}

export function useListVoiceCalls(..._args: any[]) {
  return useQuery<any>({
    queryKey: getListVoiceCallsQueryKey(),
    queryFn: async () => placeholder([]),
  });
}

// Engagement workflow hooks. These are backed by the Agency engagement API.
export type WorkspaceBrief = {
  workspaceId: string | null;
  businessSummary: string;
  audience: string;
  offers: string[];
  channels: string[];
  goals: string[];
  brandVoice: string;
  website: string | null;
  updatedAt: string | null;
  updatedByName: string | null;
};

export type EngagementCampaign = {
  id: string;
  workspaceId: string;
  name: string;
  objective: string;
  brief: string;
  status: "draft" | "active" | "paused" | "completed" | "archived";
  startDate: string | null;
  endDate: string | null;
  budgetMinor: string | null;
  currency: string;
  channels: string[];
  kpi: Record<string, unknown>;
  deliverableCount: number;
  pendingApprovalCount: number;
  completedCount: number;
  createdAt: string;
  updatedAt: string;
};

export type DeliverableAsset = {
  id: string;
  kind: string;
  filename: string;
  displayName: string | null;
  contentType: string;
  byteSize: number;
  position: number;
  altText: string | null;
  url: string;
};

export type DeliverableStatus =
  | "draft"
  | "internal_review"
  | "changes_requested"
  | "client_review"
  | "approved"
  | "scheduled"
  | "processing"
  | "published"
  | "failed"
  | "archived";

export type EngagementDeliverable = {
  id: string;
  workspaceId: string;
  campaignId: string | null;
  campaignName: string | null;
  title: string;
  type: string;
  channel: string | null;
  channelFormat: string | null;
  contentGroupId: string | null;
  status: DeliverableStatus;
  assignee: { id: string; name: string | null; email: string | null } | null;
  dueAt: string | null;
  publishAt: string | null;
  publishedAt: string | null;
  timezone: string;
  content: Record<string, unknown>;
  metadata: Record<string, unknown>;
  externalUrl: string | null;
  assets: DeliverableAsset[];
  createdAt: string;
  updatedAt: string;
};

export type WorkspaceAsset = {
  id: string;
  workspaceId: string;
  campaignId: string | null;
  deliverableId: string | null;
  kind: string;
  filename: string;
  displayName: string | null;
  defaultAltText: string | null;
  tags: string[];
  contentType: string;
  byteSize: number;
  archivedAt: string | null;
  createdAt: string;
  url: string;
};

async function fetchTenantForm<T>(path: string, form: FormData): Promise<T> {
  const headers = new Headers();
  if (typeof window !== "undefined") {
    const routeSlug = window.location.pathname.match(/^\/portal\/([^/]+)/)?.[1];
    const selectedSlug = routeSlug
      ? decodeURIComponent(routeSlug)
      : window.localStorage.getItem(ACTIVE_WORKSPACE_KEY);
    if (selectedSlug) headers.set("x-kasitek-tenant-slug", selectedSlug);
  }
  const response = await fetch(tenantApiUrl(path), {
    method: "POST",
    credentials: "include",
    headers,
    body: form,
  });
  const payload = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) throw new Error(payload.error || `Request failed with status ${response.status}`);
  return payload;
}

export type EngagementComment = {
  id: string;
  body: string;
  author: { type: string; id: string; name: string | null; email: string | null };
  resolvedAt: string | null;
  createdAt: string;
};

export type EngagementDeliverableDetail = {
  deliverable: EngagementDeliverable;
  versions: Array<{
    id: string;
    version: number;
    content: Record<string, unknown>;
    note: string | null;
    author: { id: string | null; name: string | null; email: string | null };
    createdAt: string;
  }>;
  comments: EngagementComment[];
  approvals: Array<{
    id: string;
    actor_type: string;
    actor_id: string;
    decision: string;
    note: string | null;
    created_at: string;
  }>;
};

export type EngagementNotification = {
  id: string;
  kind: string;
  entityType: string;
  entityId: string;
  title: string;
  body: string;
  readAt: string | null;
  createdAt: string;
};

export type WorkspaceEngagementSummary = {
  activeCampaigns: number;
  pendingApprovals: number;
  changesRequested: number;
  dueSoon: number;
  completed: number;
};

export type AgencyOverviewClient = {
  id: string;
  slug: string;
  displayName: string;
  status: string;
  activeCampaigns: number;
  pendingApprovals: number;
  dueSoon: number;
  lastActivityAt: string | null;
};

export type AgencyOverview = {
  overview: {
    clients: number;
    activeCampaigns: number;
    pendingApprovals: number;
    completed: number;
    dueSoon: number;
    totalCampaigns: number;
    totalDeliverables: number;
  };
  clients: AgencyOverviewClient[];
  recentActivity: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    workspaceId: string;
    clientName: string | null;
    createdAt: string;
  }>;
};

export type AgencyClientSummary = {
  client: {
    id: string;
    slug: string;
    displayName: string;
    status: string;
    primaryContact: { id: string; name: string | null; email: string | null } | null;
    invite: { state: string; expiresAt: string | null } | null;
  };
  brief: {
    businessSummary: string;
    audience: string;
    offers: string[];
    channels: string[];
    goals: string[];
    brandVoice: string;
    website: string | null;
    updatedAt: string | null;
    complete: boolean;
  };
  summary: WorkspaceEngagementSummary & {
    completedCampaigns?: number;
  };
  campaigns: EngagementCampaign[];
  approvals: AgencyApproval[];
  activity: AgencyOverview["recentActivity"];
};

export type AgencyApproval = {
  id: string;
  workspaceId: string;
  clientId: string;
  clientName: string;
  clientSlug: string;
  campaignId: string | null;
  campaignName: string | null;
  title: string;
  type: string;
  channel: string | null;
  status: string;
  dueAt: string | null;
  updatedAt: string;
};

export type ClientContentItem = {
  id: string;
  workspaceId: string;
  campaignId: string | null;
  campaignName: string | null;
  title: string;
  type: string;
  channel: string | null;
  channelFormat: string | null;
  contentGroupId: string | null;
  status: DeliverableStatus;
  dueAt: string | null;
  publishAt: string | null;
  publishedAt: string | null;
  timezone: string;
  content: Record<string, unknown>;
  metadata: Record<string, unknown>;
  externalUrl: string | null;
  assets: DeliverableAsset[];
  createdAt: string;
  updatedAt: string;
};

export type ClientDeliverableDetail = {
  deliverable: ClientContentItem;
  comments: EngagementComment[];
  approvals: Array<{
    id: string;
    actor_type: string;
    actor_id: string;
    decision: string;
    note: string | null;
    created_at: string;
  }>;
};

export type WorkspaceAssetFilters = {
  campaignId?: string;
  deliverableId?: string;
  search?: string;
  kind?: string;
  archived?: boolean | "true" | "false" | "all";
};

export type WorkspaceDeliverableFilters = {
  campaignId?: string;
  status?: string;
  assigneeId?: string;
  type?: string;
  channel?: string;
  from?: string;
  to?: string;
  search?: string;
  contentGroupId?: string;
};

export type AssetAttachmentInput = string | { assetId: string; altText?: string | null };

export type CreateWorkspaceDeliverableInput = {
  campaignId?: string | null;
  title: string;
  type?: string;
  channel?: string | null;
  channelFormat?: string | null;
  contentGroupId?: string | null;
  status?: DeliverableStatus;
  assigneeId?: string | null;
  dueAt?: string | null;
  publishAt?: string | null;
  timezone?: string;
  content?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  externalUrl?: string | null;
  assetIds?: AssetAttachmentInput[];
};

export type UpdateWorkspaceDeliverableInput = Partial<Omit<EngagementDeliverable, "assets">> & {
  id: string;
  assigneeId?: string | null;
  assetIds?: AssetAttachmentInput[];
};

export function getWorkspaceStaffQueryKey() {
  return ["tenant", "engagement", "staff"];
}
export function useListWorkspaceStaff() {
  return useQuery({
    queryKey: getWorkspaceStaffQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        staff: Array<{
          id: string;
          email: string;
          name: string | null;
          status: string;
          roles: string[];
          createdAt: string;
          lastLoginAt: string | null;
        }>;
      }>("/api/workspace/staff").then((payload) => payload.staff),
  });
}

export function getWorkspaceAssetsQueryKey(filters?: WorkspaceAssetFilters) {
  return ["tenant", "engagement", "assets", filters ?? {}];
}

export async function listWorkspaceAssets(filters?: WorkspaceAssetFilters): Promise<WorkspaceAsset[]> {
  const params = new URLSearchParams();
  if (filters?.campaignId) params.set("campaignId", filters.campaignId);
  if (filters?.deliverableId) params.set("deliverableId", filters.deliverableId);
  if (filters?.search) params.set("search", filters.search);
  if (filters?.kind) params.set("kind", filters.kind);
  if (filters?.archived !== undefined) {
    params.set("archived", String(filters.archived));
  }
  const query = params.toString();
  return fetchTenantJson<{ assets: WorkspaceAsset[] }>(
    `/api/workspace/assets${query ? `?${query}` : ""}`,
  ).then((payload) => payload.assets);
}

export async function uploadWorkspaceAsset(input: {
  file: File;
  campaignId?: string;
  deliverableId?: string;
  displayName?: string;
  defaultAltText?: string;
}): Promise<WorkspaceAsset> {
  const params = new URLSearchParams();
  if (input.campaignId) params.set("campaignId", input.campaignId);
  if (input.deliverableId) params.set("deliverableId", input.deliverableId);
  if (input.displayName) params.set("displayName", input.displayName);
  if (input.defaultAltText) params.set("defaultAltText", input.defaultAltText);
  const form = new FormData();
  form.append("file", input.file);
  return fetchTenantForm<{ asset: WorkspaceAsset }>(
    `/api/workspace/assets${params.toString() ? `?${params.toString()}` : ""}`,
    form,
  ).then((payload) => payload.asset);
}

export async function updateWorkspaceAsset(input: {
  id: string;
  displayName?: string | null;
  defaultAltText?: string | null;
  tags?: string[];
  archived?: boolean;
}): Promise<WorkspaceAsset> {
  const { id, ...patch } = input;
  return fetchTenantJson<{ asset: WorkspaceAsset }>(`/api/workspace/assets/${id}`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  }).then((payload) => payload.asset);
}

export async function deleteWorkspaceAsset(id: string) {
  return fetchTenantJson<{ removed: boolean }>(`/api/workspace/assets/${id}`, {
    method: "DELETE",
    body: JSON.stringify({}),
  });
}

export function useListWorkspaceAssets(filters?: WorkspaceAssetFilters) {
  return useQuery({
    queryKey: getWorkspaceAssetsQueryKey(filters),
    queryFn: async () => listWorkspaceAssets(filters),
  });
}

export function useUploadWorkspaceAsset() {
  return useMutation({
    mutationFn: uploadWorkspaceAsset,
  });
}

export function useUpdateWorkspaceAsset() {
  return useMutation({
    mutationFn: updateWorkspaceAsset,
  });
}

export function useDeleteWorkspaceAsset() {
  return useMutation({
    mutationFn: deleteWorkspaceAsset,
  });
}

export function getWorkspaceBriefQueryKey() {
  return ["tenant", "engagement", "brief"];
}
export function getWorkspaceEngagementSummaryQueryKey() {
  return ["tenant", "engagement", "summary"];
}
export function getWorkspaceCampaignsQueryKey(status?: string) {
  return ["tenant", "engagement", "campaigns", status ?? "all"];
}
export function getWorkspaceCampaignQueryKey(id: string) {
  return ["tenant", "engagement", "campaign", id];
}
export function getWorkspaceDeliverablesQueryKey(filters?: WorkspaceDeliverableFilters) {
  return ["tenant", "engagement", "deliverables", filters ?? {}];
}
export function getWorkspaceDeliverableQueryKey(id: string) {
  return ["tenant", "engagement", "deliverable", id];
}
export function getClientContentQueryKey() {
  return ["tenant", "client", "content"];
}
export function getClientDeliverableQueryKey(id: string) {
  return ["tenant", "client", "deliverable", id];
}
export function getWorkspaceNotificationsQueryKey() {
  return ["tenant", "engagement", "notifications"];
}
export function getWorkspaceReportsQueryKey() {
  return ["tenant", "engagement", "reports"];
}
export function getWorkspaceReportQueryKey(id: string) {
  return ["tenant", "engagement", "report", id];
}
export function getAgencyOverviewQueryKey() {
  return ["agency", "engagement", "overview"];
}
export function getAgencyClientSummaryQueryKey(id: string) {
  return ["agency", "engagement", "client", id];
}
export function getAgencyApprovalsQueryKey() {
  return ["agency", "engagement", "approvals"];
}
export function getAgencyAssignmentsQueryKey(id: string) {
  return ["agency", "engagement", "assignments", id];
}

export function useGetWorkspaceBrief() {
  return useQuery({
    queryKey: getWorkspaceBriefQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{ brief: WorkspaceBrief }>("/api/workspace/brief").then((payload) => payload.brief),
  });
}

export function useSaveWorkspaceBrief() {
  return useMutation({
    mutationFn: async (input: Partial<WorkspaceBrief>) =>
      fetchTenantJson<{ brief: WorkspaceBrief }>("/api/workspace/brief", {
        method: "PUT",
        body: JSON.stringify(input),
      }).then((payload) => payload.brief),
  });
}

export function useGetWorkspaceEngagementSummary() {
  return useQuery({
    queryKey: getWorkspaceEngagementSummaryQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{ summary: WorkspaceEngagementSummary }>("/api/workspace/engagement/summary").then(
        (payload) => payload.summary,
      ),
  });
}

export function useListWorkspaceCampaigns(status?: string) {
  return useQuery({
    queryKey: getWorkspaceCampaignsQueryKey(status),
    queryFn: async () => {
      const query = status ? `?status=${encodeURIComponent(status)}` : "";
      return fetchTenantJson<{ campaigns: EngagementCampaign[] }>(`/api/workspace/campaigns${query}`).then(
        (payload) => payload.campaigns,
      );
    },
  });
}

export function useGetWorkspaceCampaign(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getWorkspaceCampaignQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () =>
      fetchTenantJson<{ campaign: EngagementCampaign; deliverables: EngagementDeliverable[] }>(
        `/api/workspace/campaigns/${id}`,
      ),
  });
}

export function useCreateWorkspaceCampaign() {
  return useMutation({
    mutationFn: async (input: {
      name: string;
      objective?: string;
      brief?: string;
      status?: string;
      startDate?: string | null;
      endDate?: string | null;
      budgetMinor?: string | number | null;
      currency?: string;
      channels?: string[];
      kpi?: Record<string, unknown>;
    }) =>
      fetchTenantJson<{ campaign: EngagementCampaign }>("/api/workspace/campaigns", {
        method: "POST",
        body: JSON.stringify(input),
      }).then((payload) => payload.campaign),
  });
}

export function useUpdateWorkspaceCampaign() {
  return useMutation({
    mutationFn: async (input: Partial<EngagementCampaign> & { id: string }) =>
      fetchTenantJson<{ campaign: EngagementCampaign }>(`/api/workspace/campaigns/${input.id}`, {
        method: "PATCH",
        body: JSON.stringify(input),
      }).then((payload) => payload.campaign),
  });
}

export function useArchiveWorkspaceCampaign() {
  return useMutation({
    mutationFn: async (id: string) =>
      fetchTenantJson<{ archived: boolean }>(`/api/workspace/campaigns/${id}`, {
        method: "DELETE",
        body: JSON.stringify({}),
      }),
  });
}

export async function listWorkspaceDeliverables(
  filters?: WorkspaceDeliverableFilters,
): Promise<EngagementDeliverable[]> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters ?? {})) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return fetchTenantJson<{ deliverables: EngagementDeliverable[] }>(
    `/api/workspace/deliverables${query ? `?${query}` : ""}`,
  ).then((payload) => payload.deliverables);
}

export async function getWorkspaceDeliverable(id: string): Promise<EngagementDeliverableDetail> {
  return fetchTenantJson<EngagementDeliverableDetail>(`/api/workspace/deliverables/${id}`);
}

export async function createWorkspaceDeliverable(
  input: CreateWorkspaceDeliverableInput,
): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>("/api/workspace/deliverables", {
    method: "POST",
    body: JSON.stringify(input),
  }).then((payload) => payload.deliverable);
}

export async function updateWorkspaceDeliverable(
  input: UpdateWorkspaceDeliverableInput,
): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${input.id}`,
    { method: "PATCH", body: JSON.stringify(input) },
  ).then((payload) => payload.deliverable);
}

export async function deleteWorkspaceDeliverable(id: string): Promise<{ archived: boolean }> {
  return fetchTenantJson<{ archived: boolean }>(`/api/workspace/deliverables/${id}`, {
    method: "DELETE",
    body: JSON.stringify({}),
  });
}

export async function rescheduleWorkspaceDeliverable(input: {
  id: string;
  publishAt: string | null;
  timezone?: string;
}): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${input.id}/reschedule`,
    {
      method: "POST",
      body: JSON.stringify({ publishAt: input.publishAt, timezone: input.timezone }),
    },
  ).then((payload) => payload.deliverable);
}

export async function duplicateWorkspaceDeliverable(id: string): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${id}/duplicate`,
    { method: "POST", body: JSON.stringify({}) },
  ).then((payload) => payload.deliverable);
}

export async function submitWorkspaceDeliverable(input: {
  id: string;
  note?: string;
}): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${input.id}/submit`,
    { method: "POST", body: JSON.stringify({ note: input.note }) },
  ).then((payload) => payload.deliverable);
}

export async function approveWorkspaceDeliverable(input: {
  id: string;
  note?: string;
}): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${input.id}/approve`,
    { method: "POST", body: JSON.stringify({ note: input.note }) },
  ).then((payload) => payload.deliverable);
}

export async function requestWorkspaceDeliverableChanges(input: {
  id: string;
  note: string;
}): Promise<EngagementDeliverable> {
  return fetchTenantJson<{ deliverable: EngagementDeliverable }>(
    `/api/workspace/deliverables/${input.id}/request-changes`,
    { method: "POST", body: JSON.stringify({ note: input.note }) },
  ).then((payload) => payload.deliverable);
}

export async function listClientContent(): Promise<ClientContentItem[]> {
  return fetchTenantJson<{ items: ClientContentItem[] }>("/api/client/content").then(
    (payload) => payload.items,
  );
}

export async function getClientDeliverable(id: string): Promise<ClientDeliverableDetail> {
  return fetchTenantJson<ClientDeliverableDetail>(`/api/client/deliverables/${id}`);
}

export async function decideClientDeliverable(input: {
  id: string;
  decision: "approved" | "changes_requested";
  note?: string;
}) {
  return fetchTenantJson<{ deliverable: { id: string; status: DeliverableStatus; updatedAt: string } }>(
    `/api/client/deliverables/${input.id}/decision`,
    {
      method: "POST",
      body: JSON.stringify({ decision: input.decision, note: input.note }),
    },
  );
}

export async function commentClientDeliverable(input: { id: string; body: string }) {
  return fetchTenantJson<{ comment: EngagementComment }>(
    `/api/client/deliverables/${input.id}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body: input.body }),
    },
  ).then((payload) => payload.comment);
}

export function useListWorkspaceDeliverables(filters?: WorkspaceDeliverableFilters) {
  return useQuery({
    queryKey: getWorkspaceDeliverablesQueryKey(filters),
    queryFn: async () => listWorkspaceDeliverables(filters),
  });
}

export function useGetWorkspaceDeliverable(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getWorkspaceDeliverableQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () => getWorkspaceDeliverable(id),
  });
}

export function useCreateWorkspaceDeliverable() {
  return useMutation({
    mutationFn: createWorkspaceDeliverable,
  });
}

export function useUpdateWorkspaceDeliverable() {
  return useMutation({
    mutationFn: updateWorkspaceDeliverable,
  });
}

export function useDeleteWorkspaceDeliverable() {
  return useMutation({
    mutationFn: deleteWorkspaceDeliverable,
  });
}

export function useRescheduleWorkspaceDeliverable() {
  return useMutation({
    mutationFn: rescheduleWorkspaceDeliverable,
  });
}

export function useDuplicateWorkspaceDeliverable() {
  return useMutation({
    mutationFn: duplicateWorkspaceDeliverable,
  });
}

export function useSubmitWorkspaceDeliverable() {
  return useMutation({
    mutationFn: submitWorkspaceDeliverable,
  });
}

export function useApproveWorkspaceDeliverable() {
  return useMutation({
    mutationFn: approveWorkspaceDeliverable,
  });
}

export function useRequestWorkspaceDeliverableChanges() {
  return useMutation({
    mutationFn: requestWorkspaceDeliverableChanges,
  });
}

export function useListClientContent() {
  return useQuery({
    queryKey: getClientContentQueryKey(),
    queryFn: listClientContent,
  });
}

export function useGetClientDeliverable(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getClientDeliverableQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () => getClientDeliverable(id),
  });
}

export function useDecideClientDeliverable() {
  return useMutation({
    mutationFn: decideClientDeliverable,
  });
}

export function useCommentClientDeliverable() {
  return useMutation({
    mutationFn: commentClientDeliverable,
  });
}

export function useCreateWorkspaceDeliverableComment() {
  return useMutation({
    mutationFn: async (input: { id: string; body: string }) =>
      fetchTenantJson<{ comment: EngagementComment }>(
        `/api/workspace/deliverables/${input.id}/comments`,
        { method: "POST", body: JSON.stringify({ body: input.body }) },
      ).then((payload) => payload.comment),
  });
}

export function useResolveWorkspaceDeliverableComment() {
  return useMutation({
    mutationFn: async (input: { id: string; commentId: string; resolved: boolean }) =>
      fetchTenantJson<{ comment: EngagementComment }>(
        `/api/workspace/deliverables/${input.id}/comments/${input.commentId}/resolve`,
        { method: "POST", body: JSON.stringify({ resolved: input.resolved }) },
      ).then((payload) => payload.comment),
  });
}

export function useWorkspaceNotifications() {
  return useQuery({
    queryKey: getWorkspaceNotificationsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{ notifications: EngagementNotification[] }>(
        "/api/workspace/notifications",
      ).then((payload) => payload.notifications),
  });
}

export function useReadWorkspaceNotification() {
  return useMutation({
    mutationFn: async (id: string) =>
      fetchTenantJson<{ read: boolean }>(`/api/workspace/notifications/${id}/read`, {
        method: "POST",
        body: JSON.stringify({}),
      }),
  });
}

export function useListWorkspaceReports() {
  return useQuery({
    queryKey: getWorkspaceReportsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{
        campaigns: Array<EngagementCampaign & { metricCount: number }>;
      }>("/api/workspace/reports").then((payload) => payload.campaigns),
  });
}

export function useGetWorkspaceReport(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getWorkspaceReportQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () =>
      fetchTenantJson<{
        campaign: EngagementCampaign;
        metrics: Array<{
          id: string;
          periodStart: string;
          periodEnd: string;
          source: string;
          metrics: Record<string, unknown>;
          createdAt: string;
          updatedAt: string;
        }>;
      }>(`/api/workspace/reports/${id}`),
  });
}

export function useCreateWorkspaceCampaignMetric() {
  return useMutation({
    mutationFn: async (input: {
      id: string;
      periodStart: string;
      periodEnd: string;
      metrics: Record<string, unknown>;
    }) =>
      fetchTenantJson(
        `/api/workspace/reports/${input.id}/metrics`,
        {
          method: "POST",
          body: JSON.stringify({
            periodStart: input.periodStart,
            periodEnd: input.periodEnd,
            metrics: input.metrics,
          }),
        },
      ),
  });
}

export function useGetAgencyOverview() {
  return useQuery({
    queryKey: getAgencyOverviewQueryKey(),
    queryFn: async () => fetchTenantJson<AgencyOverview>("/api/agency/overview"),
  });
}

export function useGetAgencyClientSummary(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getAgencyClientSummaryQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () =>
      fetchTenantJson<AgencyClientSummary>(`/api/agency/businesses/${id}/summary`),
  });
}

export function useGetAgencyApprovals() {
  return useQuery({
    queryKey: getAgencyApprovalsQueryKey(),
    queryFn: async () =>
      fetchTenantJson<{ approvals: AgencyApproval[] }>("/api/agency/approvals").then(
        (payload) => payload.approvals,
      ),
  });
}

export function useGetAgencyAssignments(id: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: getAgencyAssignmentsQueryKey(id),
    enabled: options?.enabled ?? !!id,
    queryFn: async () =>
      fetchTenantJson<{
        assignments: Array<{
          identityId: string;
          role: string;
          displayName: string | null;
          email: string;
          createdAt: string;
        }>;
        members: Array<{
          id: string;
          displayName: string | null;
          email: string;
          role: string;
        }>;
      }>(`/api/agency/businesses/${id}/assignments`),
  });
}

export function useSaveAgencyAssignment() {
  return useMutation({
    mutationFn: async (input: { id: string; identityId: string; role: string }) =>
      fetchTenantJson<{ assigned: boolean }>(
        `/api/agency/businesses/${input.id}/assignments`,
        {
          method: "POST",
          body: JSON.stringify({ identityId: input.identityId, role: input.role }),
        },
      ),
  });
}

export function useRemoveAgencyAssignment() {
  return useMutation({
    mutationFn: async (input: { id: string; identityId: string }) =>
      fetchTenantJson<{ removed: boolean }>(
        `/api/agency/businesses/${input.id}/assignments/${input.identityId}`,
        { method: "DELETE", body: JSON.stringify({}) },
      ),
  });
}
