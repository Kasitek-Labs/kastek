import test from "node:test";
import assert from "node:assert/strict";

import {
  AGENCY_SLUG_STORAGE_KEY,
  ApiClientError,
  LiveCapabilityUnavailableError,
  agencyApi,
  agencyApiRequest,
  agencyApiRoutes,
  growthApiRequest,
  growthApiRoutes,
  growthApiUpload,
  isLiveApiAllowed,
  marketingApi,
  setLiveApiMode,
} from "../src/shared/api";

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

function withMockWindow(pathname: string, initialStorage: Record<string, string> = {}) {
  const originalWindow = (globalThis as { window?: unknown }).window;
  const store = new Map(Object.entries(initialStorage));
  (globalThis as { window?: unknown }).window = {
    location: { pathname },
    localStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    },
  };
  return {
    store,
    restore: () => {
      if (originalWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    },
  };
}

test("route builders encode dynamic path and query parameters safely", () => {
  const nasty = "a/b?c#d e";
  const encoded = "a%2Fb%3Fc%23d%20e";

  assert.equal(growthApiRoutes.invitations.get(nasty), `/api/invitations/${encoded}`);
  assert.equal(growthApiRoutes.invitations.accept(nasty), `/api/invitations/${encoded}/accept`);
  assert.equal(growthApiRoutes.connections.status(nasty), `/api/connections/${encoded}/status`);
  assert.equal(
    growthApiRoutes.connections.accessRequest(nasty, ["SOCIAL_PUBLISH", "MEDIA"]),
    `/api/connections/${encoded}/access/request?capabilities=SOCIAL_PUBLISH%2CMEDIA`,
  );
  assert.equal(
    growthApiRoutes.oauth.socialStart.bluesky("my handle/1?a#b"),
    "/api/social/oauth/bluesky/start?handle=my%20handle%2F1%3Fa%23b",
  );
  assert.equal(
    growthApiRoutes.inbox.retryMessage("conv/1?a", "msg #2"),
    "/api/inbox/conv%2F1%3Fa/messages/msg%20%232/retry",
  );
  assert.equal(
    growthApiRoutes.whatsappInbox.attachment("msg/1", "att 2#x"),
    "/api/whatsapp/inbox/media/msg%2F1/attachments/att%202%23x",
  );
  assert.equal(
    growthApiRoutes.social.postInsights("post/1?x"),
    "/api/social/posts/post%2F1%3Fx/insights",
  );
  assert.equal(
    growthApiRoutes.social.publishBatchRetry("batch/1 #2"),
    "/api/social/publish-batches/batch%2F1%20%232/retry",
  );
  assert.equal(
    growthApiRoutes.media.get("asset/1?raw=1"),
    "/api/social/media/asset%2F1%3Fraw%3D1",
  );
  assert.equal(
    growthApiRoutes.whatsappMarketing.campaignLaunch("camp/1 #9"),
    "/api/whatsapp/campaigns/camp%2F1%20%239/launch",
  );
  assert.equal(
    agencyApiRoutes.auth.adminInvite("tok/en?x#y"),
    "/api/auth/admin-invite?token=tok%2Fen%3Fx%23y",
  );
  assert.equal(
    agencyApiRoutes.clientAuth.invite("tok/en 2"),
    "/api/client-auth/invite?token=tok%2Fen%202",
  );
  assert.equal(agencyApiRoutes.clients.client("cli/1?a#b"), "/api/clients/cli%2F1%3Fa%23b");
  assert.equal(
    agencyApiRoutes.partner.start("intent=register&provider=google"),
    "/api/tenant/api/partner/auth/start?intent=register&provider=google",
  );
  assert.equal(agencyApiRoutes.partner.start(), "/api/tenant/api/partner/auth/start");
});

test("growthApiRequest propagates If-Match, Idempotency-Key, credentials and X-Requested-With", async () => {
  setLiveApiMode(true);
  const mock = withMockFetch(async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  try {
    const result = await growthApiRequest<{ ok: boolean }>(growthApiRoutes.social.post("post_1"), {
      method: "PATCH",
      body: { content: "Updated" },
      ifMatch: '"rev-42"',
      idempotencyKey: "idem-abc-123",
    });
    assert.deepEqual(result, { ok: true });
    assert.equal(mock.calls.length, 1);
    const call = mock.calls[0]!;
    assert.equal(call.url, "/api/social/posts/post_1");
    assert.equal(call.init.credentials, "include");
    assert.equal(call.init.cache, "no-store");
    const headers = new Headers(call.init.headers);
    assert.equal(headers.get("If-Match"), '"rev-42"');
    assert.equal(headers.get("Idempotency-Key"), "idem-abc-123");
    assert.equal(headers.get("X-Requested-With"), "XMLHttpRequest");
    assert.equal(headers.get("Content-Type"), "application/json");
    assert.equal(call.init.body, JSON.stringify({ content: "Updated" }));
  } finally {
    mock.restore();
  }
});

test("error mapping converts 401, 403, 409, and 500 to safe ApiClientError instances", async () => {
  setLiveApiMode(true);
  const cases = [
    {
      status: 401,
      body: { error: "Session expired" },
      expectedCode: "unauthorized",
      expectedMessage: "Session expired",
      expectedRetryable: false,
    },
    {
      status: 403,
      body: { error: "Forbidden", code: "insufficient_role" },
      expectedCode: "insufficient_role",
      expectedMessage: "Forbidden",
      expectedRetryable: false,
    },
    {
      status: 409,
      body: { error: "Revision conflict", code: "revision_conflict" },
      expectedCode: "revision_conflict",
      expectedMessage: "Revision conflict",
      expectedRetryable: false,
    },
    {
      status: 500,
      body: {
        error: "Error: boom Bearer super-secret-token\n    at Object.handler (/app/server.ts:42:9)",
        details: { requestId: "req_1", accessToken: "secret-should-be-dropped" },
      },
      expectedCode: "server_error",
      expectedMessage: "Server error. Please try again.",
      expectedRetryable: true,
    },
  ];

  for (const testCase of cases) {
    const mock = withMockFetch(async () =>
      new Response(JSON.stringify(testCase.body), {
        status: testCase.status,
        headers: { "Content-Type": "application/json" },
      }),
    );
    try {
      await assert.rejects(
        () => growthApiRequest("/api/social/posts"),
        (err: unknown) => {
          assert.ok(err instanceof ApiClientError);
          assert.equal(err.status, testCase.status);
          assert.equal(err.code, testCase.expectedCode);
          assert.equal(err.message, testCase.expectedMessage);
          assert.equal(err.retryable, testCase.expectedRetryable);
          if (testCase.status === 500) {
            assert.doesNotMatch(err.message, /Bearer|super-secret-token|server\.ts/);
            assert.deepEqual(err.details, { requestId: "req_1" });
          }
          return true;
        },
      );
    } finally {
      mock.restore();
    }
  }
});

test("agencyApiRequest prepends /api/tenant and injects x-kasitek-tenant-slug", async () => {
  setLiveApiMode(true);
  const win = withMockWindow("/portal/acme-agency/clients");
  const mock = withMockFetch(async () =>
    new Response(JSON.stringify({ workspaceId: "ws_1", clients: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
  try {
    await agencyApiRequest(agencyApiRoutes.clients.list, { method: "GET" });
    assert.equal(mock.calls.length, 1);
    assert.equal(mock.calls[0]!.url, "/api/tenant/api/clients");
    assert.equal(
      new Headers(mock.calls[0]!.init.headers).get("x-kasitek-tenant-slug"),
      "acme-agency",
    );
    assert.equal(win.store.get(AGENCY_SLUG_STORAGE_KEY), "acme-agency");

    // Falls back to stored slug outside /portal/:slug paths
    win.restore();
    const win2 = withMockWindow("/agency/analytics", {
      [AGENCY_SLUG_STORAGE_KEY]: "stored-tenant",
    });
    try {
      await agencyApiRequest(agencyApiRoutes.analytics.summary, { method: "GET" });
      assert.equal(mock.calls.length, 2);
      assert.equal(mock.calls[1]!.url, "/api/tenant/api/dashboard/summary");
      assert.equal(
        new Headers(mock.calls[1]!.init.headers).get("x-kasitek-tenant-slug"),
        "stored-tenant",
      );
    } finally {
      win2.restore();
    }
  } finally {
    mock.restore();
    win.restore();
  }
});

test("setLiveApiMode(false) hard-blocks Growth, upload, and Agency calls without calling fetch", async () => {
  const mock = withMockFetch(async () => new Response("{}", { status: 200 }));
  setLiveApiMode(false);
  try {
    assert.equal(isLiveApiAllowed(), false);

    const assertBlocked = (err: unknown) => {
      assert.ok(err instanceof ApiClientError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "demo_mode_blocked");
      assert.equal(err.retryable, false);
      return true;
    };

    await assert.rejects(() => growthApiRequest(growthApiRoutes.connections.list), assertBlocked);
    await assert.rejects(
      () => growthApiUpload(growthApiRoutes.media.upload, new FormData()),
      assertBlocked,
    );
    await assert.rejects(() => agencyApiRequest(agencyApiRoutes.clients.list), assertBlocked);
    assert.equal(mock.calls.length, 0);
  } finally {
    setLiveApiMode(true);
    mock.restore();
  }
});

test("agencyApi throws LiveCapabilityUnavailableError for unsupported marketing operations", async () => {
  setLiveApiMode(true);
  const mock = withMockFetch(async () => new Response("{}", { status: 200 }));
  try {
    const assertUnavailable = (err: unknown) => {
      assert.ok(err instanceof LiveCapabilityUnavailableError);
      assert.ok(err instanceof ApiClientError);
      assert.equal(err.status, 501);
      assert.equal(err.code, "live_capability_unavailable");
      assert.equal(err.retryable, false);
      return true;
    };

    await assert.rejects(() => agencyApi.marketing.listSocialPosts(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.createSocialPost(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.updateSocialPost(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.deleteSocialPost(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.publishSocialPost(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.listCampaigns(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.createCampaign(), assertUnavailable);
    await assert.rejects(() => agencyApi.marketing.launchCampaign(), assertUnavailable);
    assert.equal(mock.calls.length, 0);
  } finally {
    mock.restore();
  }
});

test("marketingApi social post create and update carry per-account and per-format variants", async () => {
  setLiveApiMode(true);
  const mock = withMockFetch(async (_url, init) => {
    const parsed = JSON.parse(String(init.body ?? "{}")) as {
      content?: string;
      variants?: unknown[];
    };
    return new Response(
      JSON.stringify({
        post: {
          id: "post_1",
          content: parsed.content ?? "",
          channels: ["INSTAGRAM", "FACEBOOK"],
          status: "DRAFT",
          variants: parsed.variants ?? [],
          media: [],
          publishJobs: [],
        },
      }),
      {
        status: 201,
        headers: { "Content-Type": "application/json" },
      },
    );
  });
  try {
    const variants = [
      {
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_1",
        format: "REEL",
        content: "Reel copy",
      },
      {
        platform: "FACEBOOK",
        channelConnectionId: "conn_fb_2",
        format: "FEED",
        content: "Feed copy",
      },
    ];

    const created = await marketingApi.social.createPost(
      {
        content: "Base copy",
        channels: ["INSTAGRAM", "FACEBOOK"],
        variants,
      },
      { idempotencyKey: "idem-create-1" },
    );
    assert.equal(created.post.id, "post_1");
    assert.equal(created.post.variants.length, 2);
    assert.equal(mock.calls[0]!.url, "/api/social/posts");
    assert.equal(mock.calls[0]!.init.method, "POST");
    assert.equal(
      new Headers(mock.calls[0]!.init.headers).get("Idempotency-Key"),
      "idem-create-1",
    );
    assert.deepEqual(JSON.parse(String(mock.calls[0]!.init.body)).variants, variants);

    const updatedVariants = [
      {
        platform: "INSTAGRAM",
        channelConnectionId: "conn_ig_1",
        format: "STORY",
        content: "Updated story copy",
      },
    ];
    await marketingApi.social.updatePost(
      "post_1",
      { content: "Updated base", variants: updatedVariants },
      { ifMatch: '"rev-2"' },
    );
    assert.equal(mock.calls[1]!.url, "/api/social/posts/post_1");
    assert.equal(mock.calls[1]!.init.method, "PATCH");
    assert.equal(new Headers(mock.calls[1]!.init.headers).get("If-Match"), '"rev-2"');
    assert.deepEqual(JSON.parse(String(mock.calls[1]!.init.body)).variants, updatedVariants);
  } finally {
    mock.restore();
  }
});
