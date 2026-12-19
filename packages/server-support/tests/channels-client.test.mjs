import test from "node:test";
import assert from "node:assert/strict";
import {
  CHANNELS_AUTHORITY_HEADER,
  createChannelsAuthority,
  createChannelWebhookSignature,
  verifyChannelsAuthority,
  verifyChannelWebhookSignature,
} from "../dist/channels-authority.js";
import { ChannelsClient, ChannelsRequestError } from "../dist/channels-client.js";

const SECRET = "test-channels-authority-secret-32-bytes";

test("channels authority signs, verifies, and rejects replay/tampering", async () => {
  const token = createChannelsAuthority({
    secret: SECRET,
    product: "agency",
    method: "POST",
    path: "/internal/publish/batches",
    body: '{"externalSourceId":"del_1"}',
  });

  const nonces = new Set();
  const nonceStore = {
    async remember(nonce) {
      if (nonces.has(nonce)) return false;
      nonces.add(nonce);
      return true;
    },
  };

  const verified = await verifyChannelsAuthority(token, {
    secret: SECRET,
    product: "agency",
    method: "POST",
    path: "/internal/publish/batches",
    body: '{"externalSourceId":"del_1"}',
    nonceStore,
  });
  assert.equal(verified.product, "agency");

  await assert.rejects(
    verifyChannelsAuthority(token, {
      secret: SECRET,
      product: "agency",
      method: "POST",
      path: "/internal/publish/batches",
      body: '{"externalSourceId":"del_1"}',
      nonceStore,
    }),
    /replay/,
  );

  await assert.rejects(
    verifyChannelsAuthority(token, {
      secret: SECRET,
      product: "growth",
      method: "POST",
      path: "/internal/publish/batches",
      body: '{"externalSourceId":"del_1"}',
    }),
    /Invalid channels authority/,
  );
});

test("webhook signature verification checks digest and freshness", () => {
  const body = JSON.stringify({ eventId: "evt_1", type: "published" });
  const nowSec = 1_700_000_000;
  const sig = createChannelWebhookSignature(body, SECRET, nowSec);
  assert.equal(verifyChannelWebhookSignature(body, sig, SECRET, nowSec * 1000), true);
  assert.equal(verifyChannelWebhookSignature(`${body} `, sig, SECRET, nowSec * 1000), false);
  assert.equal(
    verifyChannelWebhookSignature(body, sig, SECRET, (nowSec + 400) * 1000),
    false,
  );
});

test("ChannelsClient signs requests and handles typed errors", async () => {
  const seen = [];
  const client = new ChannelsClient({
    url: "https://channels.internal/",
    secret: SECRET,
    product: "growth",
    fetchImpl: async (url, init) => {
      seen.push({ url: String(url), init });
      const header = init?.headers?.[CHANNELS_AUTHORITY_HEADER];
      assert.equal(typeof header, "string");
      const parsedUrl = new URL(String(url));
      const claims = await verifyChannelsAuthority(header, {
        secret: SECRET,
        product: "growth",
        method: init?.method ?? "GET",
        path: parsedUrl.pathname,
        body: typeof init?.body === "string" ? init.body : "",
      });
      assert.equal(claims.product, "growth");

      if (parsedUrl.pathname === "/internal/connections") {
        return new Response(
          JSON.stringify({
            connections: [
              {
                id: "conn_1",
                platform: "facebook",
                status: "connected",
                displayName: "Brand Page",
                mode: "kasitek_default",
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }

      return new Response(
        JSON.stringify({ error: "Not configured", code: "provider_not_configured" }),
        { status: 400, headers: { "content-type": "application/json" } },
      );
    },
  });

  const connections = await client.listConnections("org_123");
  assert.equal(connections.length, 1);
  assert.equal(connections[0]?.id, "conn_1");
  assert.equal(seen[0]?.url, "https://channels.internal/internal/connections?product=growth&tenantId=org_123");

  await assert.rejects(
    client.startOAuth({
      tenantId: "org_123",
      provider: "meta",
      returnUrl: "https://growth.example.com/connections",
    }),
    (error) =>
      error instanceof ChannelsRequestError &&
      error.status === 400 &&
      error.code === "provider_not_configured",
  );
});
