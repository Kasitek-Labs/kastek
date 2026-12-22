import assert from "node:assert/strict";
import test from "node:test";
import { setNexusTransport } from "../src/nexus-ui/api.ts";
import { openConsoleStream } from "../src/nexus-ui/stream.ts";

function installFetch(
  handler: (url: string, init?: RequestInit) => Promise<Response> | Response,
): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push(url);
    return handler(url, init);
  };
  setNexusTransport({
    apiUrl: (path) => `http://agent.test${path}`,
    uiUrl: (path) => `http://agent.test${path}`,
    credentials: "omit",
    fetchImpl,
  });
  return { calls, restore: () => setNexusTransport(null) };
}

async function streamUntilClosed(
  fetchHandler: (url: string, init?: RequestInit) => Promise<Response> | Response,
  options: { maxRetries?: number; baseDelayMs?: number } = {},
) {
  const fetchState = installFetch(fetchHandler);
  const controller = new AbortController();
  const states: string[] = [];
  let unauthorized = 0;
  let events = 0;
  let closeReason = "";
  const closed = new Promise<void>((resolve) => {
    const handle = openConsoleStream({
      url: "/ui/run-events/stream?runId=run-1&view=activity",
      signal: controller.signal,
      maxRetries: options.maxRetries ?? 4,
      baseDelayMs: options.baseDelayMs ?? 1,
      onUnauthorized: () => {
        unauthorized += 1;
        closeReason = "unauthorized";
      },
      onEvent: () => {
        events += 1;
      },
      onStateChange: (state) => {
        states.push(state);
        if (state === "closed") resolve();
      },
    });
    // Avoid an unhandled hanging promise when assertions fail; the handle is
    // closed by the transport on every tested response path.
    void handle;
  });
  await closed;
  return { fetchState, states, unauthorized, events, closeReason, controller };
}

test("stream authorization loss stops without reconnect churn", async () => {
  const result = await streamUntilClosed(() =>
    new Response(JSON.stringify({ error: { code: "FORBIDDEN", message: "No access" } }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }),
  );
  try {
    assert.equal(result.fetchState.calls.length, 1);
    assert.equal(result.unauthorized, 1);
    assert.equal(result.events, 0);
    assert.equal(result.states.at(-1), "closed");
  } finally {
    result.fetchState.restore();
  }
});

test("stream missing-run and validation failures stop without reconnect churn", async () => {
  for (const status of [400, 404, 409]) {
    const result = await streamUntilClosed(
      () =>
        new Response(JSON.stringify({ error: { code: `HTTP_${status}`, message: "Request failed" } }), {
          status,
          headers: { "content-type": "application/json" },
        }),
    );
    try {
      assert.equal(result.fetchState.calls.length, 1, `status ${status} should not retry`);
      assert.equal(result.unauthorized, 0);
      assert.equal(result.states.at(-1), "closed");
    } finally {
      result.fetchState.restore();
    }
  }
});

test("stream transport failures use bounded reconnects", async () => {
  const result = await streamUntilClosed(
    () => {
      throw new TypeError("network down");
    },
    { maxRetries: 2, baseDelayMs: 1 },
  );
  try {
    assert.equal(result.fetchState.calls.length, 3);
    assert.ok(result.states.filter((state) => state === "reconnecting").length >= 2);
    assert.equal(result.states.at(-1), "closed");
  } finally {
    result.fetchState.restore();
  }
});
