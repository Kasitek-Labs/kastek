function enc(value: string): string {
  return encodeURIComponent(value);
}

function withQuery(path: string, query?: string | URLSearchParams | null): string {
  if (!query) return path;
  const qs = typeof query === "string" ? query.replace(/^\?/, "") : query.toString();
  return qs ? `${path}?${qs}` : path;
}

export type SocialOAuthProvider =
  | "facebook"
  | "instagram"
  | "threads"
  | "tiktok"
  | "linkedin"
  | "x"
  | "bluesky";

export const growthApiRoutes = {
  auth: {
    me: "/api/auth/me",
    account: "/api/auth/account",
    activity: "/api/auth/activity",
    login: (query?: string | URLSearchParams | null) => withQuery("/api/auth/login", query),
    logout: "/api/auth/logout",
    logoutAll: "/api/auth/logout-all",
  },
  orgs: {
    list: "/api/orgs",
    create: "/api/orgs",
    update: (id: string) => `/api/orgs/${enc(id)}`,
    setActive: "/api/orgs/set-active",
  },
  profile: {
    update: "/api/profile",
  },
  invitations: {
    get: (token: string) => `/api/invitations/${enc(token)}`,
    accept: (token: string) => `/api/invitations/${enc(token)}/accept`,
  },
  connections: {
    list: "/api/connections",
    status: (id: string) => `/api/connections/${enc(id)}/status`,
    access: (id: string) => `/api/connections/${enc(id)}/access`,
    accessRequest: (id: string, capabilities?: string[]) => {
      const base = `/api/connections/${enc(id)}/access/request`;
      if (!capabilities || capabilities.length === 0) return base;
      const params = new URLSearchParams({ capabilities: capabilities.join(",") });
      return `${base}?${params.toString()}`;
    },
  },
  oauth: {
    socialStart: {
      facebook: () => "/api/social/oauth/meta/start?target=facebook",
      instagram: (authMode?: string | null) =>
        authMode === "instagram_login"
          ? "/api/social/oauth/instagram/start"
          : "/api/social/oauth/meta/start?target=instagram",
      threads: () => "/api/social/oauth/threads/start",
      tiktok: () => "/api/social/oauth/tiktok/start",
      linkedin: () => "/api/social/oauth/linkedin/start",
      x: () => "/api/social/oauth/x/start",
      bluesky: (handle: string) => `/api/social/oauth/bluesky/start?handle=${enc(handle)}`,
    },
    emailStart: (provider: "google" | "microsoft", returnTo = "/growth/connections") => {
      const params = new URLSearchParams({ returnTo });
      return `/api/email/oauth/${enc(provider)}/start?${params.toString()}`;
    },
  },
  inbox: {
    conversations: "/api/inbox/conversations",
    messages: (conversationId: string) => `/api/inbox/${enc(conversationId)}/messages`,
    read: (conversationId: string) => `/api/inbox/${enc(conversationId)}/read`,
    retryMessage: (conversationId: string, messageId: string) =>
      `/api/inbox/${enc(conversationId)}/messages/${enc(messageId)}/retry`,
    attachment: (messageId: string, attachmentId: string) =>
      `/api/inbox/messages/${enc(messageId)}/attachments/${enc(attachmentId)}`,
  },
  whatsappInbox: {
    conversation: (conversationId: string) => `/api/whatsapp/inbox/${enc(conversationId)}`,
    mediaMessage: (conversationId: string) =>
      `/api/whatsapp/inbox/${enc(conversationId)}/messages/media`,
    message: (conversationId: string, messageId: string) =>
      `/api/whatsapp/inbox/${enc(conversationId)}/messages/${enc(messageId)}`,
    reaction: (conversationId: string, messageId: string) =>
      `/api/whatsapp/inbox/${enc(conversationId)}/messages/${enc(messageId)}/reaction`,
    attachment: (messageId: string, attachmentId: string) =>
      `/api/whatsapp/inbox/media/${enc(messageId)}/attachments/${enc(attachmentId)}`,
  },
  social: {
    channels: "/api/social/channels",
    channel: (id: string) => `/api/social/channels/${enc(id)}`,
    posts: "/api/social/posts",
    post: (id: string) => `/api/social/posts/${enc(id)}`,
    postActivity: (id: string) => `/api/social/posts/${enc(id)}/activity`,
    postInsights: (id: string, query?: string | URLSearchParams | null) =>
      withQuery(`/api/social/posts/${enc(id)}/insights`, query),
    postInsightsRefresh: (id: string, query?: string | URLSearchParams | null) =>
      withQuery(`/api/social/posts/${enc(id)}/insights/refresh`, query),
    workspaceInsights: (query?: string | URLSearchParams | null) =>
      withQuery("/api/social/posts/insights", query),
    publishBatchPreflight: (postId: string) =>
      `/api/social/posts/${enc(postId)}/publish-batch/preflight`,
    publishBatch: (postId: string) => `/api/social/posts/${enc(postId)}/publish-batch`,
    publishBatchRetry: (batchId: string) =>
      `/api/social/publish-batches/${enc(batchId)}/retry`,
    publishJob: (jobId: string) => `/api/social/publish-jobs/${enc(jobId)}`,
    updatePublished: (postId: string) =>
      `/api/social/posts/${enc(postId)}/update-published`,
  },
  media: {
    upload: "/api/social/media",
    get: (id: string) => `/api/social/media/${enc(id)}`,
    public: (id: string) => `/api/social/media/${enc(id)}/public`,
  },
  whatsappMarketing: {
    templates: (query?: string | URLSearchParams | null) =>
      withQuery("/api/whatsapp/templates", query),
    contacts: (query?: string | URLSearchParams | null) =>
      withQuery("/api/whatsapp/contacts", query),
    campaigns: "/api/whatsapp/campaigns",
    campaign: (id: string) => `/api/whatsapp/campaigns/${enc(id)}`,
    campaignSummary: (id: string) => `/api/whatsapp/campaigns/${enc(id)}/summary`,
    campaignPreflight: "/api/whatsapp/campaigns/preflight",
    campaignLaunch: (id: string) => `/api/whatsapp/campaigns/${enc(id)}/launch`,
  },
  marketing: {
    campaigns: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/campaigns", query),
    campaign: (id: string) => `/api/marketing/campaigns/${enc(id)}`,
    campaignLifecycle: (id: string) => `/api/marketing/campaigns/${enc(id)}/lifecycle`,
    campaignLinks: (id: string) => `/api/marketing/campaigns/${enc(id)}/links`,
    campaignLink: (id: string, postId: string) =>
      `/api/marketing/campaigns/${enc(id)}/links/${enc(postId)}`,
    campaignLinksCopy: (id: string) => `/api/marketing/campaigns/${enc(id)}/links/copy`,
    reviews: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/reviews", query),
    review: (id: string) => `/api/marketing/reviews/${enc(id)}`,
    postReviews: (postId: string) => `/api/marketing/posts/${enc(postId)}/reviews`,
    reviewDecision: (id: string) => `/api/marketing/reviews/${enc(id)}/decision`,
    contacts: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/contacts", query),
    contact: (id: string) => `/api/marketing/contacts/${enc(id)}`,
    audienceSnapshots: "/api/marketing/audience/snapshots",
    audienceSnapshot: (id: string) => `/api/marketing/audience/snapshots/${enc(id)}`,
    audienceSnapshotRecheck: (id: string) =>
      `/api/marketing/audience/snapshots/${enc(id)}/recheck`,
    postPreflight: (postId: string) => `/api/marketing/posts/${enc(postId)}/preflight`,
    postSchedule: (postId: string) => `/api/marketing/posts/${enc(postId)}/schedule`,
    occurrences: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/occurrences", query),
    occurrence: (id: string) => `/api/marketing/occurrences/${enc(id)}`,
    occurrenceAction: (id: string, action: "hold" | "resume" | "cancel") =>
      `/api/marketing/occurrences/${enc(id)}/${enc(action)}`,
    occurrenceDispatch: (id: string) => `/api/marketing/occurrences/${enc(id)}/dispatch`,
    jobs: (query?: string | URLSearchParams | null) => withQuery("/api/marketing/jobs", query),
    jobRetry: (id: string) => `/api/marketing/jobs/${enc(id)}/retry`,
    jobReconcile: (id: string) => `/api/marketing/jobs/${enc(id)}/reconcile`,
    outcomes: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/outcomes", query),
    insights: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/insights", query),
    insightsExport: (query?: string | URLSearchParams | null) =>
      withQuery("/api/marketing/insights/export", query),
  },
  analytics: {
    catalog: "/api/analytics/catalog",
    query: "/api/analytics/query",
  },
  captionAssist: {
    generate: "/api/caption-assist/generate",
    transcribe: "/api/caption-assist/transcribe",
  },
} as const;

export const agencyApiRoutes = {
  tenantBase: "/api/tenant",
  public: {
    tenantContext: "/api/public/tenant-context",
  },
  auth: {
    session: "/api/auth/session",
    continue: "/api/auth/session/continue",
    login: "/api/auth/session/login",
    logout: "/api/auth/session/logout",
    adminInvite: (token: string) => `/api/auth/admin-invite?token=${enc(token)}`,
    acceptAdminInvite: "/api/auth/accept-admin-invite",
  },
  partner: {
    start: (query?: string | URLSearchParams | null) =>
      withQuery("/api/tenant/api/partner/auth/start", query),
    me: "/api/partner/auth/me",
    activity: "/api/partner/auth/activity",
    logout: "/api/partner/auth/logout",
    businesses: "/api/partner/businesses",
    updateBusinessBranding: (id: string) => `/api/partner/businesses/${enc(id)}/branding`,
  },
  clientAuth: {
    invite: (token: string) => `/api/client-auth/invite?token=${enc(token)}`,
    acceptInvite: "/api/client-auth/accept-invite",
    logout: "/api/client-auth/logout",
  },
  clients: {
    list: "/api/clients",
    client: (id: string) => `/api/clients/${enc(id)}`,
  },
  portal: {
    overview: "/api/client/overview",
  },
  marketing: {
    campaigns: "/api/marketing/campaigns",
    campaign: (id: string) => `/api/marketing/campaigns/${enc(id)}`,
    campaignLifecycle: (id: string) => `/api/marketing/campaigns/${enc(id)}/lifecycle`,
    links: (id: string) => `/api/marketing/campaigns/${enc(id)}/links`,
    reviews: "/api/marketing/reviews",
    contacts: "/api/marketing/contacts",
    audienceSnapshots: "/api/marketing/audience/snapshots",
    postPreflight: (postId: string) => `/api/marketing/posts/${enc(postId)}/preflight`,
    postSchedule: (postId: string) => `/api/marketing/posts/${enc(postId)}/schedule`,
    occurrences: "/api/marketing/occurrences",
    jobs: "/api/marketing/jobs",
    outcomes: "/api/marketing/outcomes",
    insights: "/api/marketing/insights",
    insightsExport: "/api/marketing/insights/export",
  },
  analytics: {
    summary: "/api/dashboard/summary",
    catalog: "/api/analytics/catalog",
    query: "/api/analytics/query",
  },
} as const;
