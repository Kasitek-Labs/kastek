import test from "node:test";
import assert from "node:assert/strict";
import { createECDH, createHmac } from "node:crypto";
import {
  adapterFor,
  authorizationRequirement,
  blueskyClientMetadata,
  blueskyScopeForRequest,
  buildInstagramAuthorizeUrl,
  buildLinkedinAuthorizeUrl,
  buildMetaAuthorizeUrl,
  buildThreadsAuthorizeUrl,
  buildTiktokAuthorizeUrl,
  buildXAuthorizeUrl,
  ChannelProviderError,
  completeBlueskyAuthorization,
  createBlueskyPost,
  createOpaqueOAuthState,
  createPKCEOAuthState,
  deleteBlueskyPost,
  deletePostFromProvider,
  didDocumentUrl,
  dpopProof,
  exchangeXCodeForTokens,
  fetchProviderMetrics,
  isPublicIp,
  META_GRAPH,
  metaScopesForRequest,
  normalizeHandle,
  permissionSnapshots,
  publishPostToFacebook,
  publishPostToInstagram,
  publishPostToLinkedin,
  publishPostToThreads,
  publishPostToTiktok,
  publishPostToX,
  startBlueskyAuthorization,
  validatePublicHttps,
  validatePublicNetworkUrl,
  verifyThreadsSignedRequest,
} from "../dist/index.js";

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

test("PKCE and opaque OAuth state generators + URL builders", () => {
  const pkce = createPKCEOAuthState();
  assert.ok(pkce.state.length >= 24);
  assert.ok(pkce.verifier.length >= 40);
  assert.ok(pkce.challenge.length >= 30);
  assert.ok(!createOpaqueOAuthState().includes("-"));

  const xUrl = new URL(
    buildXAuthorizeUrl({
      clientId: "x-client",
      redirectUri: "https://api.example.com/oauth/x/callback",
      state: "st-1",
      codeChallenge: pkce.challenge,
      requestedCapabilities: ["SOCIAL_PUBLISH"],
    }),
  );
  assert.equal(xUrl.origin + xUrl.pathname, "https://twitter.com/i/oauth2/authorize");
  assert.equal(xUrl.searchParams.get("client_id"), "x-client");
  assert.ok(xUrl.searchParams.get("scope")?.includes("tweet.write"));
  assert.ok(xUrl.searchParams.get("scope")?.includes("offline.access"));

  const liUrl = new URL(
    buildLinkedinAuthorizeUrl({
      clientId: "li-client",
      redirectUri: "https://api.example.com/oauth/linkedin/callback",
      state: "st-2",
      requestedCapabilities: ["SOCIAL_PUBLISH"],
      organization: true,
    }),
  );
  assert.ok(liUrl.searchParams.get("scope")?.includes("w_organization_social"));

  const thUrl = new URL(
    buildThreadsAuthorizeUrl({
      appId: "th-app",
      redirectUri: "https://api.example.com/oauth/threads/callback",
      state: "st-3",
      requestedCapabilities: ["SOCIAL_ANALYTICS"],
    }),
  );
  assert.equal(thUrl.searchParams.get("scope"), "threads_basic,threads_manage_insights");

  const ttUrl = new URL(
    buildTiktokAuthorizeUrl({
      clientKey: "tt-key",
      redirectUri: "https://api.example.com/oauth/tiktok/callback",
      state: "st-4",
      requestedCapabilities: ["SOCIAL_PUBLISH"],
    }),
  );
  assert.equal(ttUrl.searchParams.get("scope"), "user.info.basic,video.publish");

  const fbUrl = new URL(
    buildMetaAuthorizeUrl({
      appId: "meta-app",
      redirectUri: "https://api.example.com/oauth/meta/callback",
      state: "st-5",
      target: "facebook",
    }),
  );
  assert.equal(fbUrl.searchParams.get("scope"), metaScopesForRequest("facebook", []).join(","));

  const igUrl = new URL(
    buildInstagramAuthorizeUrl({
      appId: "ig-app",
      redirectUri: "https://api.example.com/oauth/instagram/callback",
      state: "st-6",
    }),
  );
  assert.equal(igUrl.searchParams.get("force_reauth"), "true");
});

test("Permissions and adapter resolution", () => {
  assert.equal(adapterFor("INSTAGRAM", "instagram_login"), "InstagramDirect");
  assert.equal(adapterFor("LINKEDIN", null, { accountType: "organization" }), "LinkedInOrganization");
  const snaps = permissionSnapshots("FACEBOOK", {
    permissions: ["pages_manage_posts", "read_insights"],
    permissionsInspected: true,
  });
  const publishSnap = snaps.find((s) => s.definition.key === "SOCIAL_PUBLISH");
  assert.equal(publishSnap?.definition.state, "GRANTED");
  assert.equal(
    authorizationRequirement("FACEBOOK", { permissions: [], permissionsInspected: true }, "SOCIAL_PUBLISH")?.code,
    "authorization_required",
  );
  assert.equal(blueskyScopeForRequest(["MEDIA_PUBLISH"]), "atproto blob:*/*");
});

test("X OAuth exchange and signed Threads webhook verification", async () => {
  const tokens = await exchangeXCodeForTokens(
    {
      clientId: "x-id",
      clientSecret: "x-secret",
      redirectUri: "https://api.example.com/cb",
      code: "code-123",
      codeVerifier: "verifier-123",
    },
    async (url, init) => {
      assert.equal(url, "https://api.x.com/2/oauth2/token");
      assert.ok(String(init?.headers?.Authorization ?? "").startsWith("Basic "));
      return jsonResponse({ access_token: "tok-x", refresh_token: "ref-x", expires_in: 7200 });
    },
  );
  assert.equal(tokens.access_token, "tok-x");

  const payload = Buffer.from(
    JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "th-user-42" }),
    "utf8",
  ).toString("base64url");
  const sig = createHmac("sha256", "threads-secret").update(payload).digest("base64url");
  assert.equal(verifyThreadsSignedRequest(`${sig}.${payload}`, "threads-secret"), "th-user-42");

  const wrongSig = Buffer.alloc(32, 1).toString("base64url");
  assert.throws(
    () => verifyThreadsSignedRequest(`${wrongSig}.${payload}`, "threads-secret"),
    (err) => err instanceof ChannelProviderError && err.status === 401,
  );
});

test("Stateless social publishers: X, Facebook, Threads, Instagram, LinkedIn, TikTok", async () => {
  const [xId, xText] = await publishPostToX(
    "tok-x",
    "Launch day",
    [{ bytes: Buffer.from("img"), mime_type: "image/png", alt_text: "Hero" }],
    {
      fetch: async (url) => {
        if (String(url).includes("/media/upload")) return jsonResponse({ data: { id: "m-1" } });
        return jsonResponse({ data: { id: "tw-99", text: "Launch day" } });
      },
    },
  );
  assert.equal(xId, "tw-99");
  assert.equal(xText, "Launch day");

  const [fbId] = await publishPostToFacebook("tok-fb", "page-1", "Hello FB", null, {
    fetch: async (url) => {
      assert.equal(url, `${META_GRAPH}/page-1/feed`);
      return jsonResponse({ id: "page-1_55" });
    },
  });
  assert.equal(fbId, "page-1_55");

  const [thId] = await publishPostToThreads("tok-th", "th-1", "Hello Threads", null, {
    fetch: async (url) => {
      if (String(url).endsWith("/threads")) return jsonResponse({ id: "cr-1" });
      return jsonResponse({ id: "th-post-1" });
    },
  });
  assert.equal(thId, "th-post-1");

  const [igId] = await publishPostToInstagram(
    "tok-ig",
    "ig-1",
    { authMethod: "instagram_login" },
    "https://cdn.example.com/a.jpg",
    "IG Caption",
    {
      sleep: async () => {},
      fetch: async (url) => {
        const s = String(url);
        if (s.includes("?fields=status_code")) return jsonResponse({ status_code: "FINISHED" });
        if (s.endsWith("/media")) return jsonResponse({ id: "ig-container-1" });
        if (s.endsWith("/media_publish")) return jsonResponse({ id: "ig-media-77" });
        throw new Error(`Unexpected URL ${s}`);
      },
    },
  );
  assert.equal(igId, "ig-media-77");

  const [liId] = await publishPostToLinkedin(
    "tok-li",
    "person-1",
    null,
    "Hello LinkedIn",
    null,
    {
      fetch: async () =>
        new Response("", {
          status: 201,
          headers: { "x-restli-id": "urn:li:share:12345" },
        }),
    },
  );
  assert.equal(liId, "urn:li:share:12345");

  const [ttId] = await publishPostToTiktok(
    "tok-tt",
    {
      tiktokConsent: true,
      tiktokMediaUrl: "https://cdn.example.com/clip.mp4",
      tiktokPrivacyLevel: "PUBLIC_TO_EVERYONE",
    },
    "TikTok clip",
    {
      fetch: async (url) => {
        if (String(url).includes("creator_info")) {
          return jsonResponse({ data: { privacy_level_options: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"] } });
        }
        return jsonResponse({ error: { code: "ok" }, data: { publish_id: "tt-pub-1" } });
      },
    },
  );
  assert.equal(ttId, "tt-pub-1");

  await deletePostFromProvider("X", "tok-x", null, null, "tw-99", {
    fetch: async () => new Response("", { status: 200 }),
  });
});

test("Normalized provider insights", async () => {
  const xReadings = await fetchProviderMetrics("X", "tw-1", "tok-x", null, {
    fetch: async () =>
      jsonResponse({
        data: { public_metrics: { impression_count: 1000, like_count: 42, reply_count: 3, retweet_count: 7 } },
      }),
  });
  assert.equal(xReadings.get("impressions")?.value, 1000n);
  assert.equal(xReadings.get("likes")?.value, 42n);

  const bskyReadings = await fetchProviderMetrics("BLUESKY", "at://did:plc:abc/app.bsky.feed.post/1", null, null, {
    fetch: async () =>
      jsonResponse({ posts: [{ likeCount: 11, replyCount: 2, repostCount: 4 }] }),
  });
  assert.equal(bskyReadings.get("likes")?.value, 11n);
  assert.equal(bskyReadings.get("shares")?.value, 4n);
});

test("Bluesky SSRF guards, DPoP proofs, PAR OAuth, post create and delete", async () => {
  assert.equal(isPublicIp("1.1.1.1"), true);
  assert.equal(isPublicIp("127.0.0.1"), false);
  assert.equal(isPublicIp("10.0.0.5"), false);
  assert.equal(isPublicIp("192.168.1.1"), false);
  assert.equal(isPublicIp("::1"), false);
  assert.equal(normalizeHandle("@alice"), "alice.bsky.social");
  assert.equal(didDocumentUrl("did:web:example.com:users:a"), "https://example.com/users/a/did.json");
  assert.throws(() => validatePublicHttps("http://bsky.social", "PDS"));

  const dh = createECDH("prime256v1");
  dh.generateKeys();
  const privateKey = dh.getPrivateKey().toString("base64url");
  const credentials = {
    clientId: "https://api.example.com/oauth/bluesky/client-metadata",
    redirectUri: "https://api.example.com/oauth/bluesky/callback",
    clientPrivateKey: privateKey,
  };
  const meta = blueskyClientMetadata(credentials);
  assert.equal(meta.client_id, credentials.clientId);

  const transport = {
    lookup: async () => [{ address: "93.184.216.34", family: 4 }],
    fetch: async (url) => {
      const s = String(url);
      if (s === credentials.clientId) return jsonResponse({ client_id: credentials.clientId });
      if (s.includes("resolveHandle")) return jsonResponse({ did: "did:plc:alice123" });
      if (s === "https://plc.directory/did:plc:alice123") {
        return jsonResponse({
          alsoKnownAs: ["at://alice.bsky.social"],
          service: [{ id: "#atproto_pds", serviceEndpoint: "https://pds.example.com" }],
        });
      }
      if (s.endsWith("/oauth-protected-resource")) {
        return jsonResponse({ authorization_servers: ["https://auth.example.com"] });
      }
      if (s.endsWith("/oauth-authorization-server")) {
        return jsonResponse({
          issuer: "https://auth.example.com",
          authorization_endpoint: "https://auth.example.com/authorize",
          token_endpoint: "https://auth.example.com/token",
          pushed_authorization_request_endpoint: "https://auth.example.com/par",
        });
      }
      if (s === "https://auth.example.com/par") {
        return jsonResponse({ request_uri: "urn:req:1" }, 201, { "DPoP-Nonce": "n-1" });
      }
      if (s === "https://auth.example.com/token") {
        return jsonResponse(
          {
            access_token: "bsky-access",
            refresh_token: "bsky-refresh",
            sub: "did:plc:alice123",
            expires_in: 3600,
          },
          200,
          { "DPoP-Nonce": "n-2" },
        );
      }
      if (s.endsWith("createRecord")) {
        return jsonResponse({ uri: "at://did:plc:alice123/app.bsky.feed.post/3k2" }, 200, {
          "DPoP-Nonce": "n-3",
        });
      }
      if (s.endsWith("deleteRecord")) {
        return jsonResponse({}, 200, { "DPoP-Nonce": "n-4" });
      }
      throw new Error(`Unexpected Bluesky fetch: ${s}`);
    },
  };

  await assert.rejects(
    validatePublicNetworkUrl("https://private.example.com", "PDS", {
      fetch: transport.fetch,
      lookup: async () => [{ address: "127.0.0.1", family: 4 }],
    }),
  );

  const started = await startBlueskyAuthorization(credentials, "alice", "st-bsky", [], transport);
  assert.ok(started.authorizeUrl.includes("urn%3Areq%3A1"));
  assert.ok(dpopProof(started.dpopPrivateKey, "POST", "https://pds.example.com", "n-1", null).includes("."));

  const completed = await completeBlueskyAuthorization(
    credentials,
    {
      code: "code-bsky",
      issuer: "https://auth.example.com",
      expectedDid: started.expectedDid,
      pdsUrl: started.pdsUrl,
      authorizationUrl: started.authorizationUrl,
      codeVerifier: started.codeVerifier,
      dpopPrivateKey: started.dpopPrivateKey,
      dpopNonce: started.dpopNonce,
    },
    transport,
  );
  assert.equal(completed.accessToken, "bsky-access");

  const [uri, nextNonce] = await createBlueskyPost(
    started.pdsUrl,
    completed.did,
    "Hello Bluesky",
    [],
    completed.accessToken,
    started.dpopPrivateKey,
    completed.authorizationNonce,
    transport,
  );
  assert.equal(uri, "at://did:plc:alice123/app.bsky.feed.post/3k2");
  assert.equal(nextNonce, "n-3");

  const delNonce = await deleteBlueskyPost(
    started.pdsUrl,
    completed.did,
    uri,
    completed.accessToken,
    started.dpopPrivateKey,
    nextNonce,
    transport,
  );
  assert.equal(delNonce, "n-4");
});
