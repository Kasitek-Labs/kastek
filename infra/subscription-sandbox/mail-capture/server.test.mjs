import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMailBridgeServer } from "./server.mjs";

async function start(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    server,
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

async function fixture(options = {}) {
  const forwarded = [];
  const state = { failNext: 0 };
  const mailpit = await start(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString("utf8");
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/api/v1/send") {
      if (state.failNext > 0) {
        state.failNext--;
        response.writeHead(503, { "content-type": "application/json" });
        response.end(JSON.stringify({ error: "fixture outage" }));
        return;
      }
      forwarded.push(JSON.parse(body));
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ID: `msg_${forwarded.length}` }));
      return;
    }
    if (url.pathname === "/api/v1/info") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ Version: "fixture" }));
      return;
    }
    if (url.pathname === "/api/v1/messages" && request.method === "GET") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ total: 1, messages: [{ ID: "msg_1" }] }));
      return;
    }
    if (url.pathname === "/api/v1/message/msg_1") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ ID: "msg_1", Subject: "Fixture" }));
      return;
    }
    if (url.pathname === "/api/v1/messages" && request.method === "DELETE") {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ deleted: 1 }));
      return;
    }
    response.writeHead(404);
    response.end();
  });
  const directory = mkdtempSync(join(tmpdir(), "mail-bridge-test-"));
  const dedupFile = options.dedupFile ?? join(directory, "dedup.json");
  const startBridge = async () => {
    const bridgeServer = createMailBridgeServer({
      MAILPIT_URL: mailpit.url,
      MAIL_ALLOWED_DOMAINS: "kasitek.test",
      IDENTITY_EMAIL_SECRET: "fixture-identity-secret",
      MAIL_BRIDGE_DEDUP_FILE: dedupFile,
      ...(options.dedupMaxEntries
        ? { MAIL_BRIDGE_DEDUP_MAX_ENTRIES: String(options.dedupMaxEntries) }
        : {}),
      ...(options.dedupTtlMs
        ? { MAIL_BRIDGE_DEDUP_TTL_MS: String(options.dedupTtlMs) }
        : {}),
    });
    await new Promise((resolve) => bridgeServer.listen(0, "127.0.0.1", resolve));
    const address = bridgeServer.address();
    return {
      server: bridgeServer,
      url: `http://127.0.0.1:${address.port}`,
    };
  };
  let bridge = await startBridge();
  const result = {
    forwarded,
    state,
    dedupFile,
    bridgeUrl: bridge.url,
    restartBridge: async () => {
      await new Promise((resolve) => bridge.server.close(() => resolve()));
      bridge = await startBridge();
      result.bridgeUrl = bridge.url;
      return bridge.url;
    },
    close: async () => {
      await new Promise((resolve) => bridge.server.close(() => resolve()));
      await mailpit.close();
      rmSync(directory, { recursive: true, force: true });
    },
  };
  return result;
}

function resendBody(subject = "Verify your email") {
  return JSON.stringify({
    from: "KasiTek Sandbox <sandbox@kasitek.test>",
    to: ["customer-a@kasitek.test"],
    subject,
    text: "Follow the link",
    html: "<p>Follow the link</p>",
  });
}

test("capture bridge accepts allowed Resend-shaped mail and forwards to Mailpit", async () => {
  const f = await fixture();
  try {
    const response = await fetch(`${f.bridgeUrl}/emails`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: resendBody(),
    });
    assert.equal(response.status, 200);
    assert.equal(f.forwarded.length, 1);
    assert.deepEqual(f.forwarded[0].To, [{ Email: "customer-a@kasitek.test" }]);
    assert.equal(f.forwarded[0].Subject, "Verify your email");
  } finally {
    await f.close();
  }
});

test("capture bridge rejects recipients outside the test allowlist", async () => {
  const f = await fixture();
  try {
    for (const path of ["/emails", "/api/v1/send"]) {
      const response = await fetch(`${f.bridgeUrl}${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          from: "sandbox@kasitek.test",
          to: ["real-person@example.com"],
          To: [{ Email: "real-person@example.com" }],
          Subject: "Blocked",
          Text: "Blocked",
        }),
      });
      assert.equal(response.status, 403);
    }
    assert.equal(f.forwarded.length, 0);
  } finally {
    await f.close();
  }
});

test("capture bridge accepts Ory courier mail with the shared secret and rejects invalid secrets", async () => {
  const f = await fixture();
  try {
    const payload = {
      recipient: "owner-a@kasitek.test",
      template_type: "verification",
      subject: "Verify your email",
      template_data: { verification_url: "https://localhost:4456/verification?flow=fixture" },
    };
    const unauthorized = await fetch(`${f.bridgeUrl}/internal/identity/email`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-identity-email-secret": "wrong" },
      body: JSON.stringify(payload),
    });
    assert.equal(unauthorized.status, 401);
    const accepted = await fetch(`${f.bridgeUrl}/internal/identity/email`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-identity-email-secret": "fixture-identity-secret",
      },
      body: JSON.stringify(payload),
    });
    assert.equal(accepted.status, 200);
    assert.equal(f.forwarded.length, 1);
    assert.equal(f.forwarded[0].To[0].Email, "owner-a@kasitek.test");
    assert.match(f.forwarded[0].HTML, /verification\?flow=fixture/);
  } finally {
    await f.close();
  }
});

test("capture bridge exposes the Mailpit test inbox API and health", async () => {
  const f = await fixture();
  try {
    const health = await fetch(`${f.bridgeUrl}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, mailpit: "ok" });
    const messages = await fetch(`${f.bridgeUrl}/api/v1/messages`);
    assert.equal(messages.status, 200);
    assert.equal((await messages.json()).total, 1);
    const detail = await fetch(`${f.bridgeUrl}/api/v1/message/msg_1`);
    assert.equal(detail.status, 200);
    assert.equal((await detail.json()).ID, "msg_1");
    const cleared = await fetch(`${f.bridgeUrl}/api/v1/messages`, { method: "DELETE" });
    assert.equal(cleared.status, 200);
    assert.equal((await cleared.json()).deleted, 1);
  } finally {
    await f.close();
  }
});

test("capture bridge deduplicates accepted Resend mail by Idempotency-Key across restarts", async () => {
  const f = await fixture();
  const send = (key) =>
    fetch(`${f.bridgeUrl}/emails`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { "idempotency-key": key } : {}),
      },
      body: resendBody(),
    });
  try {
    const first = await send("ntf_stable_1");
    assert.equal(first.status, 200);
    const firstBody = await first.json();
    assert.equal(f.forwarded.length, 1);

    const duplicate = await send("ntf_stable_1");
    assert.equal(duplicate.status, 200);
    assert.deepEqual(await duplicate.json(), firstBody);
    assert.equal(f.forwarded.length, 1);

    await f.restartBridge();
    const afterRestart = await send("ntf_stable_1");
    assert.equal(afterRestart.status, 200);
    assert.deepEqual(await afterRestart.json(), firstBody);
    assert.equal(f.forwarded.length, 1);

    const distinct = await send("ntf_stable_2");
    assert.equal(distinct.status, 200);
    assert.equal(f.forwarded.length, 2);

    // A failed upstream attempt is not cached; the same key can retry.
    f.state.failNext = 1;
    const failed = await send("ntf_retry_after_failure");
    assert.equal(failed.status, 502);
    assert.equal(f.forwarded.length, 2);
    const retried = await send("ntf_retry_after_failure");
    assert.equal(retried.status, 200);
    const retriedBody = await retried.json();
    assert.equal(f.forwarded.length, 3);
    const replayed = await send("ntf_retry_after_failure");
    assert.equal(replayed.status, 200);
    assert.deepEqual(await replayed.json(), retriedBody);
    assert.equal(f.forwarded.length, 3);
  } finally {
    await f.close();
  }
});

test("capture bridge bounds and expires persisted idempotency entries", async () => {
  const f = await fixture({ dedupMaxEntries: 2, dedupTtlMs: 80 });
  const send = (key) =>
    fetch(`${f.bridgeUrl}/emails`, {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": key },
      body: resendBody(),
    });
  try {
    await send("ntf_a");
    await send("ntf_b");
    await send("ntf_c");
    assert.equal(f.forwarded.length, 3);
    const persisted = JSON.parse(readFileSync(f.dedupFile, "utf8"));
    assert.ok(Object.keys(persisted.entries).length <= 2);
    assert.equal(Object.hasOwn(persisted.entries, "ntf_a"), false);

    // Evicted key is accepted again and forwarded.
    await send("ntf_a");
    assert.equal(f.forwarded.length, 4);

    await new Promise((resolve) => setTimeout(resolve, 120));
    await send("ntf_a");
    assert.equal(f.forwarded.length, 5);
  } finally {
    await f.close();
  }
});
