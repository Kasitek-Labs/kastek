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
  mapConnectionsToSocialAccounts,
  mapDeliverableToSocialPostPayload,
  mapInsightsToReconciledSummary,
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
