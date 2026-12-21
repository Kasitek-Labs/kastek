import test from "node:test";
import assert from "node:assert/strict";

import {
  ApiClientError,
  LiveCapabilityUnavailableError,
  setLiveApiMode,
  type ConnectionDto,
  type SocialChannelDto,
  type SocialPostDto,
  type SocialPublishJobDto,
} from "../src/shared/api";
import {
  createAgencyLiveMarketingAdapter,
  createGrowthLiveMarketingAdapter,
  emptyLiveLabState,
  mapCampaignDtoToDomain,
  mapCampaignPatchToApi,
  mapConnectionsToSocialAccounts,
  mapDeliverableToSocialPostPayload,
  mapInsightsToReconciledSummary,
  mapMarketingContactToRecipient,
  mapMarketingInsightsToSummaries,
  mapMarketingJobsToAttempts,
  mapMarketingOutcomeToDomain,
  mapPublishJobsToAttempts,
  mapSocialPostToDeliverable,
  type MarketingBackendAdapter,
  type ReconciledInsightSummary,
} from "../src/shared/marketing/live-adapter";
import type { MarketingDeliverable, SocialAccount } from "../src/shared/marketing/marketing-types";

type RecordedCall = {
  url: string;
  init: RequestInit;
};

function withMockFetch(
  handler: (url: string, init: RequestInit) => Response | Promise<Response>,
) {
  const originalFetch = globalThis.fetch;
  const calls: RecordedCall[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const resolvedInit = init ?? {};
    calls.push({ url, init: resolvedInit });
    return handler(url, resolvedInit);
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = originalFetch;
    },
  };
}

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function sampleSocialAccounts(): SocialAccount[] {
  return [
    {
      id: "conn_ig_a",
      connectionId: "conn_ig_a",
      workspaceId: "org_live",
      provider: "instagram",
      providerLabel: "Instagram",
      externalId: "ig_17841400101",
      handle: "@studio.alpha",
      displayName: "Studio Alpha",
      status: "connected",
      initials: "SA",
      reconnectable: true,
    },
    {
      id: "conn_ig_b",
      connectionId: "conn_ig_b",
      workspaceId: "org_live",
      provider: "instagram",
      providerLabel: "Instagram",
      externalId: "ig_17841400102",
      handle: "@studio.beta",
      displayName: "Studio Beta",
      status: "connected",
      initials: "SB",
      reconnectable: true,
    },
    {
      id: "conn_fb_1",
      connectionId: "conn_fb_1",
      workspaceId: "org_live",
      provider: "facebook",
      providerLabel: "Facebook Page",
      externalId: "fb_10240000101",
      handle: "Studio Alpha Page",
      displayName: "Studio Alpha Page",
      status: "connected",
      initials: "SP",
      reconnectable: true,
    },
  ];
}

function sampleDraft(overrides: Partial<MarketingDeliverable> = {}): MarketingDeliverable {
  return {
    id: "draft_local_1",
    campaignId: null,
    title: "Autumn launch",
    format: "social",
    channelLabel: "",
    status: "draft",
    scheduledDate: "",
    scheduledDayLabel: "Unscheduled",
    scheduledTime: "",
    owner: "Owner",
    version: 1,
    body: "Original private draft copy",
    comments: [],
    editorial: {
      targets: [],
      mediaIds: [],
    },
    ...overrides,
  };
}

test("mapConnectionsToSocialAccounts maps CONNECTED, NEEDS_REAUTH, and DISCONNECTED and preserves identity", () => {
  const channels: SocialChannelDto[] = [
    {
      id: "ch_ig_ok",
      platform: "INSTAGRAM",
      status: "CONNECTED",
      displayName: "Studio North",
      handle: "@studio.north",
      externalAccountId: "ig_9001",
    },
    {
      id: "ch_fb_reauth",
      platform: "FACEBOOK",
      status: "NEEDS_REAUTH",
      displayName: "Studio North Page",
      handle: "studio-north-page",
      externalAccountId: "fb_9002",
    },
    {
      id: "ch_li_off",
      platform: "LINKEDIN",
      status: "DISCONNECTED",
      displayName: "Studio North Co",
      handle: "studio-north-co",
      externalAccountId: "li_9003",
    },
  ];
  const connections: ConnectionDto[] = [
    {
      id: "ch_ig_ok",
      provider: "INSTAGRAM",
      status: "CONNECTED",
      displayName: "Studio North",
      handle: "@studio.north",
      externalAccountId: "ig_9001",
    },
    {
      id: "ch_fb_reauth",
      provider: "FACEBOOK",
      status: "NEEDS_REAUTH",
      displayName: "Studio North Page",
      handle: "studio-north-page",
      externalAccountId: "fb_9002",
      lastError: "Token expired",
    },
    {
      id: "ch_li_off",
      provider: "LINKEDIN",
      status: "DISCONNECTED",
      displayName: "Studio North Co",
      handle: "studio-north-co",
      externalAccountId: "li_9003",
    },
  ];

  const mapped = mapConnectionsToSocialAccounts(channels, connections);
  assert.equal(mapped.length, 3);

  const ig = mapped.find((a) => a.externalId === "ig_9001");
  const fb = mapped.find((a) => a.externalId === "fb_9002");
  const li = mapped.find((a) => a.externalId === "li_9003");
  assert.ok(ig, "instagram account missing");
  assert.ok(fb, "facebook account missing");
  assert.ok(li, "linkedin account missing");

  assert.equal(ig.status, "connected");
  assert.equal(ig.provider, "instagram");
  assert.equal(ig.handle, "@studio.north");
  assert.equal(ig.connectionId, "ch_ig_ok");

  assert.equal(fb.status, "expired");
  assert.equal(fb.provider, "facebook");
  assert.equal(fb.handle, "studio-north-page");
  assert.equal(fb.connectionId, "ch_fb_reauth");

  assert.equal(li.status, "disconnected");
  assert.equal(li.provider, "linkedin");
  assert.equal(li.handle, "studio-north-co");
  assert.equal(li.connectionId, "ch_li_off");

  // Also works when called without the optional connections list
  const channelsOnly = mapConnectionsToSocialAccounts(channels);
  assert.equal(channelsOnly.length, 3);
  assert.equal(channelsOnly.find((a) => a.externalId === "ig_9001")?.status, "connected");
  assert.equal(channelsOnly.find((a) => a.externalId === "fb_9002")?.status, "expired");
  assert.equal(channelsOnly.find((a) => a.externalId === "li_9003")?.status, "disconnected");
});

test("LI02: two same-network Instagram accounts and Feed+Story formats round-trip, and empty drafts stay empty", () => {
  const accounts = sampleSocialAccounts();
  const post: SocialPostDto = {
    id: "post_li02",
    title: "Multi-account IG drop",
    content: "Shared caption",
    channels: ["INSTAGRAM"],
    status: "DRAFT",
    updatedAt: "2026-12-20T10:00:00.000Z",
    variants: [
      {
        id: "var_a_feed",
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_a",
        format: "Feed",
        content: "Alpha feed caption",
      },
      {
        id: "var_a_story",
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_a",
        format: "Story",
        content: "Alpha story caption",
      },
      {
        id: "var_b_feed",
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_b",
        format: "Feed",
        content: "Beta feed caption",
      },
    ],
    media: [],
    publishJobs: [],
  };

  const deliverable = mapSocialPostToDeliverable(post, accounts);
  const targets = deliverable.editorial?.targets ?? [];
  assert.ok(targets.length >= 2, "expected distinct targets for both Instagram accounts");

  const accountConnectionIds = new Set(targets.map((t) => t.connectionId));
  assert.ok(accountConnectionIds.has("conn_ig_a"));
  assert.ok(accountConnectionIds.has("conn_ig_b"));

  const payload = mapDeliverableToSocialPostPayload(deliverable);
  const variants = payload.variants ?? [];
  assert.ok(
    variants.some(
      (v) =>
        v.channelConnectionId === "conn_ig_a" &&
        String(v.format ?? "").toLowerCase() === "feed",
    ),
    "expected conn_ig_a Feed variant after round-trip",
  );
  assert.ok(
    variants.some(
      (v) =>
        v.channelConnectionId === "conn_ig_a" &&
        String(v.format ?? "").toLowerCase() === "story",
    ),
    "expected conn_ig_a Story variant after round-trip",
  );
  assert.ok(
    variants.some(
      (v) =>
        v.channelConnectionId === "conn_ig_b" &&
        String(v.format ?? "").toLowerCase() === "feed",
    ),
    "expected conn_ig_b Feed variant after round-trip",
  );

  // Empty channels: [] draft preserves targets: [] without fabricating accounts or jobs
  const emptyPost: SocialPostDto = {
    id: "post_empty",
    title: "Private scratchpad",
    content: "Unassigned copy",
    channels: [],
    status: "DRAFT",
    updatedAt: "2026-12-20T10:05:00.000Z",
    variants: [],
    media: [],
    publishJobs: [],
  };
  const emptyDeliverable = mapSocialPostToDeliverable(emptyPost, accounts);
  assert.deepEqual(emptyDeliverable.editorial?.targets ?? [], []);
  assert.deepEqual(emptyDeliverable.destinations ?? [], []);

  const emptyPayload = mapDeliverableToSocialPostPayload(emptyDeliverable);
  assert.deepEqual(emptyPayload.channels, []);
  assert.deepEqual(emptyPayload.variants ?? [], []);
});

test("LI04: savePostDraft propagates Idempotency-Key on POST, If-Match on PATCH, returns revision, and rejects 409 without losing draft copy", async () => {
  setLiveApiMode(true);
  const adapter: MarketingBackendAdapter = createGrowthLiveMarketingAdapter();
  const rev1 = "2026-12-20T10:00:00.000Z";
  const rev2 = "2026-12-20T10:05:00.000Z";

  const mock = withMockFetch(async (url, init) => {
    const method = (init.method ?? "GET").toUpperCase();
    if (url === "/api/social/posts" && method === "POST") {
      return jsonResponse(201, {
        post: {
          id: "post_saved_1",
          title: "Autumn launch",
          content: "Original private draft copy",
          channels: [],
          status: "DRAFT",
          updatedAt: rev1,
          variants: [],
          media: [],
          publishJobs: [],
        },
      });
    }
    if (url === "/api/social/posts/post_saved_1" && method === "PATCH") {
      const headers = new Headers(init.headers);
      if (headers.get("If-Match") === `"${rev1}"` || headers.get("If-Match") === rev1) {
        return jsonResponse(200, {
          post: {
            id: "post_saved_1",
            title: "Autumn launch",
            content: "Updated copy v2",
            channels: [],
            status: "DRAFT",
            updatedAt: rev2,
            variants: [],
            media: [],
            publishJobs: [],
          },
        });
      }
      return jsonResponse(409, {
        error: "Revision conflict: another session updated this post.",
        code: "revision_conflict",
      });
    }
    return jsonResponse(404, { error: `Unexpected ${method} ${url}` });
  });

  try {
    const draft = sampleDraft();
    const created = (await adapter.savePostDraft(draft, {
      idempotencyKey: "idem-create-li04",
    })) as { post?: SocialPostDto; deliverable?: MarketingDeliverable; revision?: string | null };

    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0]!.url, "/api/social/posts");
    assert.equal(mock.calls[0]!.init.method, "POST");
    assert.equal(
      new Headers(mock.calls[0]!.init.headers).get("Idempotency-Key"),
      "idem-create-li04",
    );
    assert.equal(created.revision, rev1);

    const updatedDraft = sampleDraft({
      id: "post_saved_1",
      body: "Updated copy v2",
    });
    const updated = (await adapter.savePostDraft(updatedDraft, {
      ifMatch: `"${rev1}"`,
    })) as { post?: SocialPostDto; deliverable?: MarketingDeliverable; revision?: string | null };

    assert.equal(mock.calls.length, 2);
    assert.equal(mock.calls[1]!.url, "/api/social/posts/post_saved_1");
    assert.equal(mock.calls[1]!.init.method, "PATCH");
    assert.equal(new Headers(mock.calls[1]!.init.headers).get("If-Match"), `"${rev1}"`);
    assert.equal(updated.revision, rev2);

    const conflictingDraft = sampleDraft({
      id: "post_saved_1",
      body: "Local unsaved edit that must not be lost",
    });
    await assert.rejects(
      () => adapter.savePostDraft(conflictingDraft, { ifMatch: '"stale-rev"' }),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.status, 409);
        assert.equal(err.code, "revision_conflict");
        return true;
      },
    );
    // Caller's draft copy remains untouched on conflict
    assert.equal(conflictingDraft.body, "Local unsaved edit that must not be lost");
  } finally {
    mock.restore();
  }
});

test("LI03: loadWorkspaceSnapshot rejects with ApiClientError on 500 and emptyLiveLabState has zero fixtures", async () => {
  setLiveApiMode(true);
  const empty = emptyLiveLabState("growth:live", "UTC", "owner");
  assert.deepEqual(empty.campaigns, []);
  assert.deepEqual(empty.deliverables, []);
  assert.deepEqual(empty.socialAccounts, []);
  assert.deepEqual(empty.connections, []);
  assert.deepEqual(empty.contacts, []);
  assert.deepEqual(empty.media, []);
  assert.deepEqual(empty.delivery.attempts, []);
  assert.doesNotMatch(JSON.stringify(empty), /Fieldwork Coffee|camp_bfcm_2026|Harbor/i);

  const adapter = createGrowthLiveMarketingAdapter();
  const mock = withMockFetch(async (url) => {
    if (url.startsWith("/api/social/posts")) {
      return jsonResponse(500, { error: "Database unavailable" });
    }
    if (url.startsWith("/api/social/channels")) {
      return jsonResponse(200, { channels: [] });
    }
    if (url.startsWith("/api/connections")) {
      return jsonResponse(200, { connections: [] });
    }
    return jsonResponse(200, {});
  });

  try {
    await assert.rejects(
      () => adapter.loadWorkspaceSnapshot("growth:live", "UTC", "owner"),
      (err: unknown) => {
        assert.ok(err instanceof ApiClientError);
        assert.equal(err.status, 500);
        assert.equal(err.retryable, true);
        assert.doesNotMatch(err.message, /Fieldwork Coffee|camp_bfcm_2026|Harbor/i);
        return true;
      },
    );
  } finally {
    mock.restore();
  }
});

test("LI06: preflightWhatsAppCampaign fails closed with ApiClientError on 400, 503, or missing connection", async () => {
  setLiveApiMode(true);
  const adapter = createGrowthLiveMarketingAdapter();
  const failureCases = [
    {
      status: 400,
      body: { error: "Approved WhatsApp template required", code: "invalid_template" },
      expectedCode: "invalid_template",
    },
    {
      status: 503,
      body: { error: "WhatsApp transport unavailable", code: "service_unavailable" },
      expectedCode: "service_unavailable",
    },
    {
      status: 400,
      body: { error: "No WhatsApp connection configured", code: "connection_missing" },
      expectedCode: "connection_missing",
    },
  ];

  for (const testCase of failureCases) {
    const mock = withMockFetch(async (url) => {
      assert.equal(url, "/api/whatsapp/campaigns/preflight");
      return jsonResponse(testCase.status, testCase.body);
    });
    try {
      await assert.rejects(
        () => adapter.preflightWhatsAppCampaign({ templateName: "promo_drop" }),
        (err: unknown) => {
          assert.ok(err instanceof ApiClientError);
          assert.equal(err.status, testCase.status);
          assert.equal(err.code, testCase.expectedCode);
          return true;
        },
      );
      assert.equal(mock.calls.length, 1);
    } finally {
      mock.restore();
    }
  }
});

test("LI07/LI08: mapPublishJobsToAttempts and mapInsightsToReconciledSummary keep outcomes distinct without fabricating zeros", () => {
  const post: SocialPostDto = {
    id: "post_outcomes",
    title: "Outcome matrix",
    content: "Testing statuses",
    channels: ["INSTAGRAM", "FACEBOOK"],
    status: "PUBLISHED",
    variants: [],
    media: [],
    publishJobs: [],
  };

  const jobs: SocialPublishJobDto[] = [
    {
      id: "job_published",
      postId: "post_outcomes",
      channelConnectionId: "conn_ig_a",
      platform: "INSTAGRAM",
      status: "PUBLISHED",
      externalPostId: "ig_ext_100",
      publishedAt: "2026-12-20T09:00:00.000Z",
    },
    {
      id: "job_unknown_flag",
      postId: "post_outcomes",
      channelConnectionId: "conn_ig_b",
      platform: "INSTAGRAM",
      status: "PUBLISHED",
      externalPostId: "ig_ext_101",
      metadata: { _kasitek_outcome: "UNKNOWN" },
    },
    {
      id: "job_missing_ext_id",
      postId: "post_outcomes",
      channelConnectionId: "conn_fb_1",
      platform: "FACEBOOK",
      status: "PUBLISHED",
      externalPostId: null,
    },
    {
      id: "job_failed",
      postId: "post_outcomes",
      channelConnectionId: "conn_fb_1",
      platform: "FACEBOOK",
      status: "FAILED",
      errorMessage: "Provider rejected media dimensions",
    },
  ];

  const attempts = mapPublishJobsToAttempts(jobs, post);
  assert.equal(attempts.length, 4);
  assert.equal(attempts.find((a) => a.id === "job_published")?.status, "published");
  assert.equal(attempts.find((a) => a.id === "job_published")?.providerRef, "ig_ext_100");
  assert.equal(attempts.find((a) => a.id === "job_unknown_flag")?.status, "unknown");
  assert.equal(attempts.find((a) => a.id === "job_missing_ext_id")?.status, "unknown");
  assert.equal(attempts.find((a) => a.id === "job_failed")?.status, "failed");

  const confirmed: ReconciledInsightSummary = mapInsightsToReconciledSummary(
    "post_outcomes",
    {
      status: "confirmed",
      stale: false,
      metrics: {
        reach: { value: 1240, availability: "available", observedAt: "2026-12-20T11:00:00.000Z" },
        likes: { value: 87, availability: "available", observedAt: "2026-12-20T11:00:00.000Z" },
      },
    },
    { ...post, publishJobs: [jobs[0]!] },
  );
  assert.equal(confirmed.postId, "post_outcomes");
  assert.equal(confirmed.status, "confirmed");
  assert.equal(confirmed.metrics.reach?.value, 1240);
  assert.equal(confirmed.stale, false);

  const accepted: ReconciledInsightSummary = mapInsightsToReconciledSummary(
    "post_outcomes",
    {
      metrics: {},
    },
    { ...post, publishJobs: [jobs[0]!] },
  );
  assert.equal(accepted.status, "accepted");
  for (const metric of Object.values(accepted.metrics)) {
    assert.notEqual(metric.value, 0, "accepted insights must not fabricate zero metrics");
  }

  const unknown: ReconciledInsightSummary = mapInsightsToReconciledSummary(
    "post_outcomes",
    {
      status: "unknown",
      metrics: {},
    },
    { ...post, publishJobs: [jobs[1]!] },
  );
  assert.equal(unknown.status, "unknown");
  for (const metric of Object.values(unknown.metrics)) {
    assert.equal(metric.value, null);
  }

  const unavailable: ReconciledInsightSummary = mapInsightsToReconciledSummary(
    "post_outcomes",
    {
      available: false,
      availability: "unavailable",
      note: "Insights permission not granted",
      metrics: {
        reach: { value: null, availability: "unavailable", observedAt: null },
      },
    },
    { ...post, publishJobs: [jobs[0]!] },
  );
  assert.equal(unavailable.status, "unavailable");
  assert.equal(unavailable.metrics.reach?.value, null);
});

test("Phase 5 review status mapping keeps social draft edits in DRAFT and preserves server review metadata", () => {
  const accounts = sampleSocialAccounts();
  const basePost = {
    id: "post_review_1",
    title: "Review status",
    content: "Caption",
    channels: ["INSTAGRAM"],
    status: "DRAFT",
    updatedAt: "2026-12-20T10:00:00.000Z",
    variants: [
      {
        id: "var_review_1",
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_a",
        format: "Feed",
        content: "Caption",
        status: "DRAFT",
        metadata: { boundHandle: "@studio.alpha", boundExternalId: "ig_17841400101" },
      },
    ],
    media: [],
    publishJobs: [],
  } as SocialPostDto;

  const approvedDraft = mapSocialPostToDeliverable(
    {
      ...basePost,
      metadata: { version: 2, _marketingReviewStatus: "APPROVED" },
    },
    accounts,
  );
  assert.equal(approvedDraft.status, "approved");
  const approvedPayload = mapDeliverableToSocialPostPayload(approvedDraft);
  // Editing approved content saves a DRAFT social record; review status lives in MarketingReview.
  assert.equal(approvedPayload.status, "DRAFT");
  assert.equal(
    (approvedPayload.metadata as Record<string, unknown> | undefined)?._marketingReviewStatus,
    undefined,
  );

  const needsReview = mapSocialPostToDeliverable(
    {
      ...basePost,
      metadata: { _marketingReviewStatus: "NEEDS_REVIEW" },
    },
    accounts,
  );
  assert.equal(needsReview.status, "needs_review");

  const changesRequested = mapSocialPostToDeliverable(
    {
      ...basePost,
      metadata: { _marketingReviewStatus: "CHANGES_REQUESTED" },
    },
    accounts,
  );
  assert.equal(changesRequested.status, "changes_requested");

  const staleApproval = mapSocialPostToDeliverable(
    {
      ...basePost,
      metadata: { _marketingReviewStatus: "STALE" },
    },
    accounts,
  );
  assert.equal(staleApproval.status, "draft");
  const stalePayload = mapDeliverableToSocialPostPayload(staleApproval);
  assert.equal(stalePayload.status, "DRAFT");
  assert.equal(
    (stalePayload.metadata as Record<string, unknown> | undefined)?._marketingReviewStatus,
    undefined,
  );

  const scheduledApproved = mapSocialPostToDeliverable(
    {
      ...basePost,
      status: "SCHEDULED",
      metadata: { _marketingReviewStatus: "APPROVED" },
    },
    accounts,
  );
  assert.equal(scheduledApproved.status, "scheduled");
  assert.equal(mapDeliverableToSocialPostPayload(scheduledApproved).status, "SCHEDULED");

  const published = mapSocialPostToDeliverable(
    {
      ...basePost,
      status: "PUBLISHED",
      metadata: { _marketingReviewStatus: "APPROVED" },
    },
    accounts,
  );
  assert.equal(published.status, "published");
  assert.equal(mapDeliverableToSocialPostPayload(published).status, "PUBLISHED");
});

test("createAgencyLiveMarketingAdapter throws LiveCapabilityUnavailableError without calling fetch", async () => {
  setLiveApiMode(true);
  const adapter = createAgencyLiveMarketingAdapter();
  assert.equal(adapter.product, "agency");

  const mock = withMockFetch(async () => jsonResponse(200, {}));
  try {
    const assertUnavailable = (err: unknown) => {
      assert.ok(err instanceof LiveCapabilityUnavailableError);
      assert.ok(err instanceof ApiClientError);
      assert.equal(err.status, 501);
      assert.equal(err.code, "live_capability_unavailable");
      assert.equal(err.retryable, false);
      return true;
    };

    await assert.rejects(
      () => adapter.loadWorkspaceSnapshot("agency:live", "UTC", "owner"),
      assertUnavailable,
    );
    await assert.rejects(() => adapter.savePostDraft(sampleDraft()), assertUnavailable);
    await assert.rejects(() => adapter.uploadMedia(new FormData()), assertUnavailable);
    await assert.rejects(() => adapter.preflightPublish("post_1"), assertUnavailable);
    await assert.rejects(() => adapter.submitPublishBatch("post_1"), assertUnavailable);
    await assert.rejects(() => adapter.retryPublishBatch("batch_1"), assertUnavailable);
    await assert.rejects(() => adapter.publishJobAction("job_1", "retry"), assertUnavailable);
    await assert.rejects(() => adapter.loadPostInsights("post_1"), assertUnavailable);
    await assert.rejects(() => adapter.loadWorkspaceInsights(), assertUnavailable);
    await assert.rejects(() => adapter.preflightWhatsAppCampaign({}), assertUnavailable);
    await assert.rejects(() => adapter.createWhatsAppCampaign({}), assertUnavailable);
    await assert.rejects(() => adapter.launchWhatsAppCampaign("camp_1"), assertUnavailable);
    await assert.rejects(() => adapter.updateWhatsAppCampaign("camp_1", {}), assertUnavailable);

    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }

  const analyticsMock = withMockFetch(async () =>
    jsonResponse(200, { rows: [{ metric: "active_clients", value: 12 }] }),
  );
  try {
    const result = await adapter.queryAnalytics({ metric: "active_clients" });
    assert.equal(analyticsMock.calls.length, 1);
    assert.equal(analyticsMock.calls[0]?.url, "/api/tenant/api/analytics/query");
    assert.equal(analyticsMock.calls[0]?.init?.method, "POST");
    assert.deepEqual(result, { rows: [{ metric: "active_clients", value: 12 }] });
  } finally {
    analyticsMock.restore();
  }
});

test("setLiveApiMode(false) blocks Growth live marketing adapter calls with demo_mode_blocked without calling fetch", async () => {
  const adapter = createGrowthLiveMarketingAdapter();
  const mock = withMockFetch(async () => jsonResponse(200, {}));
  setLiveApiMode(false);
  try {
    const assertBlocked = (err: unknown) => {
      assert.ok(err instanceof ApiClientError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "demo_mode_blocked");
      assert.equal(err.retryable, false);
      return true;
    };

    await assert.rejects(
      () => adapter.loadWorkspaceSnapshot("growth:live", "UTC", "owner"),
      assertBlocked,
    );
    await assert.rejects(() => adapter.savePostDraft(sampleDraft()), assertBlocked);
    await assert.rejects(() => adapter.uploadMedia(new FormData()), assertBlocked);
    await assert.rejects(() => adapter.preflightPublish("post_1"), assertBlocked);
    await assert.rejects(() => adapter.submitPublishBatch("post_1"), assertBlocked);
    await assert.rejects(() => adapter.retryPublishBatch("batch_1"), assertBlocked);
    await assert.rejects(() => adapter.publishJobAction("job_1", "retry"), assertBlocked);
    await assert.rejects(() => adapter.loadPostInsights("post_1"), assertBlocked);
    await assert.rejects(() => adapter.loadWorkspaceInsights(), assertBlocked);
    await assert.rejects(() => adapter.preflightWhatsAppCampaign({}), assertBlocked);
    await assert.rejects(() => adapter.createWhatsAppCampaign({}), assertBlocked);
    await assert.rejects(() => adapter.launchWhatsAppCampaign("camp_1"), assertBlocked);
    await assert.rejects(() => adapter.updateWhatsAppCampaign("camp_1", {}), assertBlocked);
    await assert.rejects(() => adapter.queryAnalytics({}), assertBlocked);

    assert.equal(mock.calls.length, 0);
  } finally {
    setLiveApiMode(true);
    mock.restore();
  }
});

test("Phase 5 mappers: campaign, brief, phases, insights, contacts, outcomes and delivery jobs map without fabricated values", () => {
  const campaign = mapCampaignDtoToDomain(
    {
      id: "camp_1",
      name: "Cold brew launch",
      mode: "multi_phase",
      status: "scheduled",
      duration: "fixed",
      setupComplete: true,
      setupStep: "review",
      nextActionLabel: "Launch",
      startMonth: "2026-12",
      dateRange: "Dec 2026",
      nextReviewAt: "2026-12-24T09:00:00.000Z",
      reviewCadence: "weekly",
      carryOverPolicy: "carry_over",
      emergencyPaused: true,
      channels: ["social", "unknown_channel"],
      brief: {
        goal: "Pre-orders",
        offerSummary: "15% off",
        timezone: "Africa/Johannesburg",
        segments: [{ name: "VIP", count: 12, channel: "email" }],
        budgetSplit: [{ channel: "social", amount: "500", share: 50 }],
        targetRevenue: "R10 000",
      },
      phases: [
        { id: "p1", key: "launch", title: "Launch", window: "Week 1", objective: "Drive pre-orders" },
      ],
      settings: {
        reviewDecisions: [
          { id: "dec_1", decision: "approve", actor: "Owner", reason: "Looks good", at: 1 },
        ],
      },
      revision: 3,
    },
    "UTC",
  );
  assert.equal(campaign.id, "camp_1");
  assert.equal(campaign.status, "scheduled");
  assert.equal(campaign.mode, "multi_phase");
  assert.equal(campaign.setupComplete, true);
  assert.equal(campaign.setupStep, "review");
  assert.equal(campaign.emergencyPaused, true);
  assert.deepEqual(campaign.channels, ["social"]);
  assert.equal(campaign.brief.goal, "Pre-orders");
  assert.equal(campaign.brief.offerSummary, "15% off");
  assert.equal(campaign.brief.timezone, "Africa/Johannesburg");
  assert.deepEqual(campaign.brief.segments, [{ name: "VIP", count: 12, channel: "email" }]);
  assert.equal(campaign.brief.budgetSplit[0]?.amount, "500");
  assert.equal(campaign.phases?.[0]?.key, "launch");
  assert.equal(campaign.reviewDecisions?.[0]?.id, "dec_1");

  const patch = mapCampaignPatchToApi({
    name: "Renamed",
    nextReviewAt: Date.parse("2026-12-24T09:00:00.000Z"),
    closedAt: null,
    unknownKey: "drop-me",
  });
  assert.equal(patch.name, "Renamed");
  assert.equal(patch.nextReviewAt, "2026-12-24T09:00:00.000Z");
  assert.equal(patch.closedAt, null);
  assert.equal("unknownKey" in patch, false);

  const summaries = mapMarketingInsightsToSummaries({
    period: { from: "2026-12-01", to: "2026-12-20", timezone: "UTC" },
    scope: { campaignId: null, postId: null },
    availability: "available",
    stale: false,
    totals: {
      postsWithData: 3,
      accepted: 1,
      confirmedDelivery: 1,
      failed: 1,
      held: 0,
      unknown: 1,
      netRevenueMinor: 1000,
      inferredRevenueMinor: 0,
      confirmedRevenueMinor: 1000,
    },
    byPostId: {
      post_confirmed: {
        postId: "post_confirmed",
        availability: "available",
        stale: false,
        accepted: 1,
        confirmedDelivery: 1,
        published: 1,
        netRevenueMinor: 1000,
        lastObservedAt: "2026-12-20T10:00:00.000Z",
      },
      post_unknown: {
        postId: "post_unknown",
        availability: "available",
        stale: true,
        accepted: 1,
        unknown: 1,
      },
      post_unavailable: {
        postId: "post_unavailable",
        availability: "unavailable",
        stale: false,
        note: "Insights permission not granted",
      },
    },
    outcomes: [],
  });
  assert.equal(summaries.post_confirmed?.status, "confirmed");
  assert.equal(summaries.post_confirmed?.metrics.netRevenueMinor?.value, 1000);
  assert.equal(summaries.post_unknown?.status, "unknown");
  assert.equal(summaries.post_unknown?.stale, true);
  assert.equal(summaries.post_unavailable?.status, "unavailable");
  assert.equal(summaries.post_unavailable?.metrics.accepted?.value, null);
  assert.equal(summaries.post_unavailable?.note, "Insights permission not granted");

  const recipient = mapMarketingContactToRecipient({
    id: "contact_1",
    email: "person@example.test",
    phone: "+27820000000",
    fullName: "Person One",
    lists: ["vip", "launch"],
    consentStatus: "OPTED_IN",
    excluded: true,
    revision: 1,
  });
  assert.equal(recipient.name, "Person One");
  assert.equal(recipient.consent, true);
  assert.deepEqual(recipient.tags, ["vip", "launch"]);
  assert.equal(recipient.excluded, true);
  const optedOut = mapMarketingContactToRecipient({
    id: "contact_2",
    phone: "+27821111111",
    consentStatus: "OPTED_OUT",
    excluded: false,
    revision: 1,
  });
  assert.equal(optedOut.name, "+27821111111");
  assert.equal(optedOut.consent, false);

  const purchase = mapMarketingOutcomeToDomain({
    id: "out_1",
    dedupeKey: "order-1",
    type: "order",
    status: "CONFIRMED",
    postId: "post_1",
    amountMinor: 15000,
    currency: "ZAR",
    occurredAt: "2026-12-20T09:00:00.000Z",
    metadata: { contactId: "contact_1", productId: "prod_1", promoCode: "LAUNCH" },
  });
  assert.equal(purchase.kind, "purchase");
  assert.equal(purchase.reference, "order-1");
  assert.equal(purchase.amountMinor, 15000);
  assert.equal(purchase.productId, "prod_1");
  assert.equal(purchase.refundedAt, undefined);

  const inferredRefund = mapMarketingOutcomeToDomain({
    id: "out_2",
    dedupeKey: "refund-1",
    type: "refund",
    status: "INFERRED",
    amountMinor: 5000,
    currency: "ZAR",
    metadata: { refunded: true },
  });
  assert.equal(inferredRefund.reference, undefined);
  assert.ok(typeof inferredRefund.refundedAt === "number");

  const jobs = mapMarketingJobsToAttempts(
    [
      {
        id: "job_1",
        occurrenceId: "occ_1",
        postId: "post_1",
        platform: "INSTAGRAM",
        targetAccountId: "acct_ig_1",
        status: "FAILED",
        operationKey: "op_1",
        attemptCount: 2,
        errorCode: "PROVIDER_REJECTED",
        errorMessage: "Caption rejected",
      },
      {
        id: "job_2",
        occurrenceId: "occ_1",
        postId: "post_1",
        platform: "FACEBOOK",
        status: "HELD",
        operationKey: "op_2",
        attemptCount: 1,
        errorCode: "UNCERTAIN_ACK",
      },
    ],
    [
      {
        id: "post_1",
        campaignId: "camp_1",
        title: "Post",
        format: "social",
        channelLabel: "",
        status: "draft",
        scheduledDate: "",
        scheduledDayLabel: "",
        scheduledTime: "",
        owner: "Owner",
        version: 4,
        body: "Caption",
        comments: [],
      },
    ],
  );
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0]?.status, "failed");
  assert.equal(jobs[0]?.campaignId, "camp_1");
  assert.equal(jobs[0]?.occurrenceId, "occ_1");
  assert.equal(jobs[0]?.version, 4);
  assert.equal(jobs[0]?.history[0]?.reason, "Caption rejected");
  assert.equal(jobs[1]?.status, "unknown");
  assert.equal(jobs[1]?.destinationId, undefined);
  assert.match(jobs[1]?.history[0]?.reason ?? "", /reconcile before retrying/i);
});

const campaignDto = {
  id: "camp_1",
  name: "Cold brew launch",
  mode: "multi_phase",
  status: "planning",
  revision: 2,
  brief: { goal: "Pre-orders" },
  channels: ["social"],
};
const occurrenceDto = {
  id: "occ_1",
  postId: "post_1",
  campaignId: "camp_1",
  creativeVersion: 2,
  scheduledFor: "2026-12-21T09:00:00.000Z",
  timezone: "UTC",
  status: "SCHEDULED",
  operationKey: "op_occ_1",
  revision: 1,
};
const jobDto = {
  id: "job_1",
  occurrenceId: "occ_1",
  postId: "post_1",
  campaignId: "camp_1",
  targetAccountId: "acct_ig_1",
  platform: "INSTAGRAM",
  status: "FAILED",
  operationKey: "op_job_1",
  attemptCount: 1,
  errorCode: "FAILED",
  errorMessage: "Provider failure",
};
const contactDto = {
  id: "contact_1",
  email: "person@example.test",
  fullName: "Person One",
  lists: ["vip"],
  consentStatus: "OPTED_IN",
  excluded: false,
  revision: 1,
};
const outcomeDto = {
  id: "out_1",
  dedupeKey: "order-1",
  type: "purchase",
  status: "CONFIRMED",
  postId: "post_1",
  amountMinor: 15000,
  currency: "ZAR",
  occurredAt: "2026-12-20T09:00:00.000Z",
};
const insightsDto = {
  period: { from: "2026-12-01", to: "2026-12-20", timezone: "UTC" },
  scope: { campaignId: null, postId: null },
  availability: "available",
  stale: false,
  totals: {
    postsWithData: 1,
    accepted: 1,
    confirmedDelivery: 1,
    failed: 0,
    held: 0,
    unknown: 0,
    netRevenueMinor: 15000,
    inferredRevenueMinor: 0,
    confirmedRevenueMinor: 15000,
  },
  byPostId: {
    post_1: {
      postId: "post_1",
      availability: "available",
      stale: false,
      accepted: 1,
      confirmedDelivery: 1,
      published: 1,
      netRevenueMinor: 15000,
    },
  },
  outcomes: [outcomeDto],
};

function phase5Response(url: string, init: RequestInit): Response {
  const method = (init.method ?? "GET").toUpperCase();
  const parsed = new URL(url, "http://localhost");
  const path = parsed.pathname;
  if (path === "/api/marketing/campaigns" && method === "GET") {
    return jsonResponse(200, { campaigns: [campaignDto] });
  }
  if (path === "/api/marketing/campaigns" && method === "POST") {
    return jsonResponse(201, { campaign: campaignDto });
  }
  if (path === "/api/marketing/campaigns/camp_1" && method === "GET") {
    return jsonResponse(200, {
      campaign: campaignDto,
      links: [{ id: "link_1", campaignId: "camp_1", postId: "post_1", phaseKey: "launch" }],
      transitions: [{ id: "tr_1", campaignId: "camp_1", action: "pause", actorId: "owner", revisionBefore: 1, revisionAfter: 2 }],
    });
  }
  if (path === "/api/marketing/campaigns/camp_1" && method === "PATCH") {
    return jsonResponse(200, { campaign: { ...campaignDto, revision: 3 } });
  }
  if (path === "/api/marketing/campaigns/camp_1" && method === "DELETE") {
    return jsonResponse(200, { success: true, id: "camp_1" });
  }
  if (path === "/api/marketing/campaigns/camp_1/lifecycle" && method === "POST") {
    return jsonResponse(200, {
      campaign: { ...campaignDto, status: "paused", revision: 3 },
      transition: { id: "tr_2", campaignId: "camp_1", action: "pause", actorId: "owner", revisionBefore: 2, revisionAfter: 3 },
      impact: { held: 1 },
    });
  }
  if (path === "/api/marketing/campaigns/camp_1/links" && method === "POST") {
    return jsonResponse(201, {
      campaign: { ...campaignDto, revision: 3 },
      link: { id: "link_1", campaignId: "camp_1", postId: "post_1", phaseKey: "launch" },
    });
  }
  if (path === "/api/marketing/campaigns/camp_1/links/post_1" && method === "DELETE") {
    return jsonResponse(200, { success: true, postId: "post_1", campaign: { ...campaignDto, revision: 4 } });
  }
  if (path === "/api/marketing/campaigns/camp_1/links/copy" && method === "POST") {
    return jsonResponse(201, {
      postId: "post_copy",
      sourcePostId: "post_1",
      link: { id: "link_copy", campaignId: "camp_1", postId: "post_copy" },
      campaign: { ...campaignDto, revision: 5 },
      post: { id: "post_copy" },
    });
  }
  if (path === "/api/marketing/reviews" && method === "GET") {
    return jsonResponse(200, { reviews: [{ id: "rev_1", postId: "post_1", status: "NEEDS_REVIEW", revision: 1 }] });
  }
  if (path === "/api/marketing/posts/post_1/reviews" && method === "POST") {
    return jsonResponse(201, { review: { id: "rev_1", postId: "post_1", status: "NEEDS_REVIEW", revision: 1 } });
  }
  if (path === "/api/marketing/reviews/rev_1/decision" && method === "POST") {
    return jsonResponse(200, { review: { id: "rev_1", postId: "post_1", status: "APPROVED", revision: 2 } });
  }
  if (path === "/api/marketing/contacts" && method === "GET") {
    return jsonResponse(200, { contacts: [contactDto] });
  }
  if (path === "/api/marketing/contacts" && method === "POST") {
    return jsonResponse(201, { contact: contactDto });
  }
  if (path === "/api/marketing/contacts/contact_1" && method === "PATCH") {
    return jsonResponse(200, { contact: { ...contactDto, revision: 2 } });
  }
  if (path === "/api/marketing/audience/snapshots" && method === "POST") {
    return jsonResponse(201, {
      snapshot: { id: "snap_1", channel: "EMAIL", mode: "dynamic", revision: 1, members: [] },
      summary: { eligible: 1 },
    });
  }
  if (path === "/api/marketing/audience/snapshots/snap_1" && method === "GET") {
    return jsonResponse(200, {
      snapshot: { id: "snap_1", channel: "EMAIL", mode: "dynamic", revision: 1, members: [] },
      summary: { eligible: 1 },
    });
  }
  if (path === "/api/marketing/audience/snapshots/snap_1/recheck" && method === "POST") {
    return jsonResponse(200, {
      snapshot: { id: "snap_1", channel: "EMAIL", mode: "dynamic", revision: 2, members: [] },
      changed: [],
      outsideSnapshot: [],
      added: 1,
      requiresConfirmation: true,
    });
  }
  if (path === "/api/marketing/posts/post_1/preflight" && method === "POST") {
    return jsonResponse(200, {
      ok: true,
      blockers: [],
      targets: [],
      reviewId: "rev_1",
      snapshotHash: "hash",
      creativeVersion: 2,
      scheduledFor: "2026-12-21T09:00:00.000Z",
      audienceSnapshotId: null,
      postStatus: "DRAFT",
    });
  }
  if (path === "/api/marketing/posts/post_1/schedule" && method === "POST") {
    return jsonResponse(201, { occurrence: occurrenceDto });
  }
  if (path === "/api/marketing/occurrences" && method === "GET") {
    return jsonResponse(200, { occurrences: [occurrenceDto] });
  }
  if (path === "/api/marketing/occurrences/occ_1/hold" && method === "POST") {
    return jsonResponse(200, { occurrence: { ...occurrenceDto, status: "HELD", revision: 2 } });
  }
  if (path === "/api/marketing/occurrences/occ_1/dispatch" && method === "POST") {
    return jsonResponse(200, {
      occurrence: { ...occurrenceDto, status: "COMPLETED", revision: 3 },
      providerCalls: [{ provider: "fake" }],
    });
  }
  if (path === "/api/marketing/jobs" && method === "GET") {
    return jsonResponse(200, { jobs: [jobDto] });
  }
  if (path === "/api/marketing/jobs/job_1/retry" && method === "POST") {
    return jsonResponse(200, { job: { ...jobDto, status: "QUEUED", attemptCount: 2 } });
  }
  if (path === "/api/marketing/jobs/job_1/reconcile" && method === "POST") {
    return jsonResponse(200, { job: { ...jobDto, status: "PUBLISHED", externalPostId: "ext_1" }, receipt: { externalId: "ext_1" } });
  }
  if (path === "/api/marketing/outcomes" && method === "GET") {
    return jsonResponse(200, { outcomes: [outcomeDto] });
  }
  if (path === "/api/marketing/outcomes" && method === "POST") {
    return jsonResponse(201, { outcome: outcomeDto });
  }
  if (path === "/api/marketing/insights" && method === "GET") {
    return jsonResponse(200, insightsDto);
  }
  if (path === "/api/marketing/insights/export" && method === "GET") {
    return new Response("post_id,confirmed_delivery,net_revenue_minor\npost_1,1,15000\n", {
      status: 200,
      headers: { "Content-Type": "text/csv" },
    });
  }
  return jsonResponse(404, { error: `Unexpected ${method} ${url}` });
}

test("Phase 5 Growth adapter forwards marketing headers, bodies and maps responses", async () => {
  setLiveApiMode(true);
  const adapter = createGrowthLiveMarketingAdapter();
  const mock = withMockFetch(async (url, init) => phase5Response(url, init));
  try {
    const campaigns = await adapter.listCampaigns({ clientId: "client_1", status: "planning" });
    assert.equal(campaigns[0]?.id, "camp_1");
    assert.equal(campaigns[0]?.revision, undefined);
    assert.equal(mock.calls[0]?.url, "/api/marketing/campaigns?clientId=client_1&status=planning");

    const detail = await adapter.getCampaign("camp_1");
    assert.equal(detail.revision, 2);
    assert.equal(detail.links.length, 1);
    assert.equal(detail.transitions.length, 1);

    const created = await adapter.createCampaign({ name: "Cold brew launch" }, { idempotencyKey: "idem-create" });
    assert.equal(created.revision, 2);
    assert.equal(new Headers(mock.calls[2]?.init.headers).get("Idempotency-Key"), "idem-create");

    const updated = await adapter.updateCampaign("camp_1", { name: "Updated" }, { ifMatch: 2, idempotencyKey: "idem-update" });
    assert.equal(updated.revision, 3);
    const updateHeaders = new Headers(mock.calls[3]?.init.headers);
    assert.equal(updateHeaders.get("If-Match"), "2");
    assert.equal(updateHeaders.get("Idempotency-Key"), "idem-update");
    assert.deepEqual(JSON.parse(String(mock.calls[3]?.init.body)), { name: "Updated" });

    const deleted = await adapter.deleteCampaign("camp_1", { ifMatch: 3 });
    assert.deepEqual(deleted, { ok: true });
    assert.equal(new Headers(mock.calls[4]?.init.headers).get("If-Match"), "3");

    const lifecycle = await adapter.campaignLifecycle(
      "camp_1",
      { action: "pause", expectedRevision: 2, reason: "Stock delay" },
      { idempotencyKey: "idem-pause" },
    );
    assert.equal(lifecycle.revision, 3);
    assert.deepEqual(lifecycle.impact, { held: 1 });
    assert.equal(new Headers(mock.calls[5]?.init.headers).get("Idempotency-Key"), "idem-pause");
    assert.deepEqual(JSON.parse(String(mock.calls[5]?.init.body)), {
      action: "pause",
      expectedRevision: 2,
      reason: "Stock delay",
    });

    const linked = await adapter.linkContent(
      "camp_1",
      { postId: "post_1", phaseKey: "launch", expectedRevision: 2 },
      { idempotencyKey: "idem-link" },
    );
    assert.equal(linked.revision, 3);
    assert.equal(linked.link.postId, "post_1");
    assert.equal(new Headers(mock.calls[6]?.init.headers).get("Idempotency-Key"), "idem-link");

    const unlinked = await adapter.unlinkContent("camp_1", "post_1", { ifMatch: 3 });
    assert.equal(unlinked.revision, 4);
    assert.equal(new Headers(mock.calls[7]?.init.headers).get("If-Match"), "3");

    const copied = await adapter.copyContentToCampaign("camp_1", { postId: "post_1", expectedRevision: 4 });
    assert.equal(copied.postId, "post_copy");
    assert.equal(copied.sourcePostId, "post_1");

    const reviews = await adapter.listReviews({ postId: "post_1", status: "NEEDS_REVIEW", clientId: "client_1" });
    assert.equal(reviews[0]?.id, "rev_1");
    assert.equal(mock.calls[9]?.url, "/api/marketing/reviews?postId=post_1&status=NEEDS_REVIEW&clientId=client_1");

    const submitted = await adapter.submitReview("post_1", { note: "Ready" });
    assert.equal(submitted.status, "NEEDS_REVIEW");
    assert.deepEqual(JSON.parse(String(mock.calls[10]?.init.body)), { note: "Ready" });

    const decided = await adapter.decideReview("rev_1", { decision: "approve", expectedRevision: 1, reason: "Good" });
    assert.equal(decided.status, "APPROVED");
    assert.deepEqual(JSON.parse(String(mock.calls[11]?.init.body)), {
      decision: "approve",
      expectedRevision: 1,
      reason: "Good",
    });

    const contacts = await adapter.listContacts({ clientId: "client_1", list: "vip" });
    assert.equal(contacts[0]?.id, "contact_1");
    assert.equal(mock.calls[12]?.url, "/api/marketing/contacts?clientId=client_1&list=vip");

    const contact = await adapter.createContact({ email: "person@example.test" });
    assert.equal(contact.id, "contact_1");
    const updatedContact = await adapter.updateContact("contact_1", { consentStatus: "OPTED_OUT" }, { ifMatch: 1 });
    assert.equal(updatedContact.revision, 2);
    assert.equal(new Headers(mock.calls[14]?.init.headers).get("If-Match"), "1");

    const snapshot = await adapter.createAudienceSnapshot({ channel: "EMAIL", criteria: { lists: ["vip"] } });
    assert.equal(snapshot.snapshot.id, "snap_1");
    const loadedSnapshot = await adapter.getAudienceSnapshot("snap_1");
    assert.equal(loadedSnapshot.summary.eligible, 1);
    const recheck = await adapter.recheckAudienceSnapshot("snap_1", { confirmDynamic: true });
    assert.equal(recheck.requiresConfirmation, true);
    assert.equal(recheck.added, 1);
    assert.deepEqual(JSON.parse(String(mock.calls[17]?.init.body)), { confirmDynamic: true });

    const preflight = await adapter.preflightPost("post_1", { requireSchedule: true });
    assert.equal(preflight.ok, true);
    assert.deepEqual(JSON.parse(String(mock.calls[18]?.init.body)), { requireSchedule: true });

    const scheduled = await adapter.schedulePost(
      "post_1",
      { scheduledFor: "2026-12-21T09:00:00.000Z", timezone: "UTC" },
      { idempotencyKey: "idem-schedule" },
    );
    assert.equal(scheduled.occurrence.id, "occ_1");
    assert.equal(new Headers(mock.calls[19]?.init.headers).get("Idempotency-Key"), "idem-schedule");

    const occurrences = await adapter.listOccurrences({ campaignId: "camp_1", postId: "post_1", status: "SCHEDULED" });
    assert.equal(occurrences[0]?.id, "occ_1");
    assert.equal(mock.calls[20]?.url, "/api/marketing/occurrences?campaignId=camp_1&postId=post_1&status=SCHEDULED");

    const held = await adapter.occurrenceAction("occ_1", "hold");
    assert.equal(held.occurrence.status, "HELD");
    assert.equal(mock.calls[21]?.url, "/api/marketing/occurrences/occ_1/hold");

    const dispatched = await adapter.dispatchOccurrence("occ_1");
    assert.equal(dispatched.occurrence.status, "COMPLETED");
    assert.equal(dispatched.providerCalls?.length, 1);

    const jobs = await adapter.listJobs({ campaignId: "camp_1", postId: "post_1", status: "FAILED" });
    assert.equal(jobs[0]?.id, "job_1");
    assert.equal(mock.calls[23]?.url, "/api/marketing/jobs?campaignId=camp_1&postId=post_1&status=FAILED");

    const retried = await adapter.retryJob("job_1");
    assert.equal(retried.job.attemptCount, 2);
    const reconciled = await adapter.reconcileJob("job_1", { outcome: "confirmed", externalId: "ext_1" });
    assert.equal(reconciled.job.status, "PUBLISHED");
    assert.deepEqual(JSON.parse(String(mock.calls[25]?.init.body)), { outcome: "confirmed", externalId: "ext_1" });

    const outcomes = await adapter.listOutcomes({ campaignId: "camp_1", postId: "post_1", from: "2026-12-01", to: "2026-12-20" });
    assert.equal(outcomes[0]?.id, "out_1");
    assert.equal(
      mock.calls[26]?.url,
      "/api/marketing/outcomes?campaignId=camp_1&postId=post_1&from=2026-12-01&to=2026-12-20",
    );
    const createdOutcome = await adapter.createOutcome({ type: "purchase", amountMinor: 15000 });
    assert.equal(createdOutcome.outcome.id, "out_1");

    const insights = await adapter.getInsights({ campaignId: "camp_1", timezone: "UTC" });
    assert.equal(insights.totals.confirmedDelivery, 1);
    assert.equal(mock.calls[28]?.url, "/api/marketing/insights?campaignId=camp_1&timezone=UTC");
    const csv = await adapter.exportInsights({ campaignId: "camp_1" });
    assert.match(csv, /post_1,1,15000/);
    assert.equal(mock.calls[29]?.url, "/api/marketing/insights/export?campaignId=camp_1");
    const loaded = await adapter.loadMarketingInsights({ postId: "post_1" });
    assert.equal(loaded.byPostId.post_1?.confirmedDelivery, 1);
  } finally {
    mock.restore();
  }
});

test("Phase 5 snapshot loader maps marketing campaigns, occurrences, contacts, outcomes and insights into live state", async () => {
  setLiveApiMode(true);
  const adapter = createGrowthLiveMarketingAdapter();
  const post = {
    id: "post_1",
    title: "Launch post",
    content: "Caption",
    channels: ["INSTAGRAM"],
    status: "DRAFT",
    updatedAt: "2026-12-20T10:00:00.000Z",
    variants: [],
    media: [],
    publishJobs: [],
  };
  const mock = withMockFetch(async (url) => {
    const path = new URL(url, "http://localhost").pathname;
    if (path === "/api/social/channels") return jsonResponse(200, { channels: [] });
    if (path === "/api/connections") return jsonResponse(200, { connections: [] });
    if (path === "/api/social/posts") return jsonResponse(200, { posts: [post] });
    if (path === "/api/social/posts/insights") return jsonResponse(200, { posts: [], metrics: {} });
    if (path === "/api/whatsapp/templates") return jsonResponse(200, { templates: [] });
    if (path === "/api/whatsapp/campaigns") return jsonResponse(200, { campaigns: [] });
    if (path === "/api/marketing/campaigns") return jsonResponse(200, { campaigns: [campaignDto] });
    if (path === "/api/marketing/jobs") return jsonResponse(200, { jobs: [jobDto] });
    if (path === "/api/marketing/insights") return jsonResponse(200, insightsDto);
    if (path === "/api/marketing/occurrences") return jsonResponse(200, { occurrences: [occurrenceDto] });
    if (path === "/api/marketing/contacts") return jsonResponse(200, { contacts: [contactDto] });
    if (path === "/api/marketing/outcomes") return jsonResponse(200, { outcomes: [outcomeDto] });
    return jsonResponse(404, { error: `Unexpected ${url}` });
  });
  try {
    const snapshot = await adapter.loadWorkspaceSnapshot();
    assert.equal(snapshot.partialErrors.length, 0, snapshot.partialErrors.join("; "));
    assert.equal(snapshot.campaigns.length, 1);
    assert.equal(snapshot.campaigns[0]?.id, "camp_1");
    assert.equal(snapshot.campaignRevisions.camp_1, 2);
    assert.equal(snapshot.contacts[0]?.id, "contact_1");
    assert.equal(snapshot.occurrences[0]?.id, "occ_1");
    assert.equal(snapshot.outcomes.length, 1);
    assert.equal(snapshot.outcomes[0]?.id, "out_1");
    assert.equal(snapshot.insights.post_1?.status, "confirmed");
    assert.equal(snapshot.insights.post_1?.metrics.netRevenueMinor?.value, 15000);
    const attempt = snapshot.attempts.find((entry) => entry.id === "job_1");
    assert.ok(attempt, "expected marketing delivery job attempt");
    assert.equal(attempt?.occurrenceId, "occ_1");
    assert.equal(attempt?.deliverableId, "post_1");
    assert.equal(attempt?.campaignId, "camp_1");
    assert.equal(attempt?.status, "failed");
    assert.deepEqual(snapshot.whatsappCampaigns, []);
    assert.doesNotMatch(JSON.stringify(snapshot), /Fieldwork Coffee|camp_bfcm_2026|Harbor/i);
  } finally {
    mock.restore();
  }
});

test("Phase 5 Agency live adapter rejects every marketing method with zero fetch calls", async () => {
  setLiveApiMode(true);
  const adapter = createAgencyLiveMarketingAdapter();
  const mock = withMockFetch(async () => jsonResponse(200, {}));
  try {
    const operations: Array<() => Promise<unknown>> = [
      () => adapter.listCampaigns(),
      () => adapter.getCampaign("camp_1"),
      () => adapter.createCampaign({}),
      () => adapter.updateCampaign("camp_1", {}),
      () => adapter.deleteCampaign("camp_1"),
      () => adapter.campaignLifecycle("camp_1", { action: "pause" }),
      () => adapter.linkContent("camp_1", { postId: "post_1" }),
      () => adapter.unlinkContent("camp_1", "post_1"),
      () => adapter.copyContentToCampaign("camp_1", { postId: "post_1" }),
      () => adapter.listReviews(),
      () => adapter.submitReview("post_1"),
      () => adapter.decideReview("rev_1", { decision: "approve" }),
      () => adapter.listContacts(),
      () => adapter.createContact({}),
      () => adapter.updateContact("contact_1", {}),
      () => adapter.createAudienceSnapshot({}),
      () => adapter.getAudienceSnapshot("snap_1"),
      () => adapter.recheckAudienceSnapshot("snap_1"),
      () => adapter.preflightPost("post_1"),
      () => adapter.schedulePost("post_1", {}),
      () => adapter.listOccurrences(),
      () => adapter.occurrenceAction("occ_1", "hold"),
      () => adapter.dispatchOccurrence("occ_1"),
      () => adapter.listJobs(),
      () => adapter.retryJob("job_1"),
      () => adapter.reconcileJob("job_1", { outcome: "confirmed" }),
      () => adapter.listOutcomes(),
      () => adapter.createOutcome({}),
      () => adapter.getInsights(),
      () => adapter.exportInsights(),
      () => adapter.loadMarketingInsights(),
    ];
    for (const operation of operations) {
      await assert.rejects(operation, (error: unknown) => {
        assert.ok(error instanceof LiveCapabilityUnavailableError);
        assert.equal(error.status, 501);
        assert.equal(error.code, "live_capability_unavailable");
        assert.equal(error.retryable, false);
        return true;
      });
    }
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});
