import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { test } from "node:test";
import { buildCloudApp } from "../src/app.js";
import { MemoryCloudStore } from "../src/store/memory.js";
import type { FetchLike } from "../src/hosts/verify.js";
import { sessionCookie, testConfig } from "./helpers.js";

const secretKey = "c".repeat(64);

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", (chunk) => {
      body += String(chunk);
    });
    request.on("end", () => resolve(body));
    request.on("error", reject);
  });
}

function listen(server: ReturnType<typeof createServer>): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("no port"));
        return;
      }
      resolve(address.port);
    });
  });
}

async function expectStatus(response: Response, expected: number): Promise<void> {
  if (response.status !== expected) {
    assert.fail(`${expected} !== ${response.status}: ${await response.text()}`);
  }
}

function close(server: ReturnType<typeof createServer>): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

/**
 * Local end-to-end check with a real HTTP upstream. Proves the gateway does
 * not add an output limit, forwards explicit limits unchanged, passes through
 * a large completion (>4096 tokens) and records actual usage.
 */
test("local gateway end-to-end forwards output limits and large completions over real HTTP", async () => {
  const received: Array<Record<string, unknown>> = [];
  const upstream = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    const raw = await readBody(request);
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    received.push(body);
    if (request.url?.endsWith("/models")) {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ data: [] }));
      return;
    }
    const words = Array.from({ length: 4500 }, (_, index) => `token${index}`).join(" ");
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        id: "chatcmpl-local-e2e",
        model: "local/free-e2e-model",
        choices: [
          {
            index: 0,
            message: { role: "assistant", content: words },
            finish_reason: "stop",
          },
        ],
        usage: {
          prompt_tokens: 17,
          completion_tokens: 4500,
          total_tokens: 4517,
        },
      }),
    );
  });
  const upstreamPort = await listen(upstream);
  const upstreamUrl = `http://127.0.0.1:${upstreamPort}/chat/completions`;

  // The app still talks over real HTTP; the local server is the controlled
  // upstream, so no external provider or production credential is involved.
  const fetchImpl: FetchLike = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.endsWith("/models")) {
      return fetch(`http://127.0.0.1:${upstreamPort}/models`, init);
    }
    return fetch(upstreamUrl, init);
  };

  const app = await buildCloudApp({
    config: testConfig({ CLOUD_OPENROUTER_API_KEY: "sk-or-local-e2e-not-real" }, secretKey),
    store: new MemoryCloudStore(),
    fetchImpl,
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const address = app.server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const cookie = sessionCookie("owner@example.com", "Owner");

  try {
    const session = await fetch(`${baseUrl}/api/v1/session`, { headers: { cookie } });
    assert.equal(session.status, 200);
    const sessionBody = (await session.json()) as {
      workspaces: Array<{ id: string }>;
    };
    const workspaceId = sessionBody.workspaces[0]!.id;

    const created = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/inference/grants`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ label: "local e2e" }),
    });
    await expectStatus(created, 201);
    const grant = (await created.json()) as { token: string };

    const callInference = (payload: Record<string, unknown>) =>
      fetch(`${baseUrl}/v1/inference/chat/completions`, {
        method: "POST",
        headers: { authorization: `Bearer ${grant.token}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });

    const omitted = await callInference({
      model: "openrouter/free",
      messages: [{ role: "user", content: "Give me a long answer" }],
    });
    await expectStatus(omitted, 200);
    const omittedBody = (await omitted.json()) as {
      choices: Array<{ message: { content: string }; finish_reason: string }>;
    };
    assert.equal(omittedBody.choices[0]!.message.content.split(" ").length, 4500);
    assert.equal(omittedBody.choices[0]!.finish_reason, "stop");
    assert.equal("max_tokens" in received[0]!, false);

    const explicitLow = await callInference({
      model: "openrouter/free",
      messages: [{ role: "user", content: "Be brief" }],
      max_tokens: 24,
    });
    await expectStatus(explicitLow, 200);
    assert.equal(received[1]?.max_tokens, 24);

    const explicitHigh = await callInference({
      model: "openrouter/free",
      messages: [{ role: "user", content: "Use the full model limit" }],
      max_completion_tokens: 32_768,
    });
    await expectStatus(explicitHigh, 200);
    assert.equal(received[2]?.max_tokens, 32_768);

    const usage = await fetch(`${baseUrl}/api/v1/workspaces/${workspaceId}/inference`, {
      headers: { cookie },
    });
    assert.equal(usage.status, 200);
    const status = (await usage.json()) as {
      inference: { allowance: { tokens: { used: number } } };
    };
    assert.ok(
      status.inference.allowance.tokens.used >= 4517 * 3,
      "reported upstream usage must be part of actual accounting",
    );
  } finally {
    await app.close();
    await close(upstream);
  }
});
