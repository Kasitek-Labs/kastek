#!/usr/bin/env node
/**
 * Path-isolated local proxy for the subscription sandbox Paystack webhook.
 *
 * Exposes only POST /webhooks/paystack on 127.0.0.1:4511 and forwards raw
 * request bytes to the local Billing API. Every other path or method returns
 * 404 so a public quick tunnel never exposes the rest of the Billing API.
 *
 * Logs method, path class, status and byte count only. Bodies, headers and
 * signatures are never logged or stored.
 */
import http from "node:http";

const listenHost = process.env.WEBHOOK_PROXY_HOST ?? "127.0.0.1";
const listenPort = Number(process.env.WEBHOOK_PROXY_PORT ?? "4511");
const billingHost = process.env.WEBHOOK_PROXY_BILLING_HOST ?? "127.0.0.1";
const billingPort = Number(process.env.WEBHOOK_PROXY_BILLING_PORT ?? "4510");
const maxBytes = Number(process.env.WEBHOOK_PROXY_MAX_BYTES ?? "262144");
const allowedPath = "/webhooks/paystack";

function log(event) {
  process.stdout.write(`${JSON.stringify({ time: new Date().toISOString(), ...event })}\n`);
}

function reject(response, status, message) {
  const body = JSON.stringify({ error: message });
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
  });
  response.end(body);
}

const server = http.createServer((request, response) => {
  let pathname = "";
  try {
    pathname = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
  } catch {
    reject(response, 400, "Bad request");
    return;
  }
  if (request.method !== "POST" || pathname !== allowedPath) {
    log({ event: "proxy.rejected", method: request.method, status: 404 });
    reject(response, 404, "Not found");
    return;
  }

  const chunks = [];
  let total = 0;
  let aborted = false;
  request.on("data", (chunk) => {
    if (aborted) return;
    total += chunk.length;
    if (total > maxBytes) {
      aborted = true;
      reject(response, 413, "Payload too large");
      request.destroy();
      return;
    }
    chunks.push(chunk);
  });
  request.on("error", () => {
    if (!aborted) {
      aborted = true;
      reject(response, 400, "Bad request");
    }
  });
  request.on("end", () => {
    if (aborted) return;
    const body = Buffer.concat(chunks);
    const upstream = http.request(
      {
        host: billingHost,
        port: billingPort,
        method: "POST",
        path: allowedPath,
        headers: {
          "content-type": request.headers["content-type"] ?? "application/json",
          "content-length": body.length,
          ...(typeof request.headers["x-paystack-signature"] === "string"
            ? { "x-paystack-signature": request.headers["x-paystack-signature"] }
            : {}),
        },
        timeout: 15_000,
      },
      (upstreamResponse) => {
        const responseChunks = [];
        upstreamResponse.on("data", (chunk) => responseChunks.push(chunk));
        upstreamResponse.on("end", () => {
          const upstreamBody = Buffer.concat(responseChunks);
          response.writeHead(upstreamResponse.statusCode ?? 502, {
            "content-type":
              upstreamResponse.headers["content-type"] ?? "application/json",
            "content-length": upstreamBody.length,
            "cache-control": "no-store",
          });
          response.end(upstreamBody);
          log({
            event: "proxy.forwarded",
            method: "POST",
            path: allowedPath,
            status: upstreamResponse.statusCode ?? 502,
            requestBytes: body.length,
            responseBytes: upstreamBody.length,
          });
        });
      },
    );
    upstream.on("timeout", () => {
      upstream.destroy(new Error("upstream timeout"));
    });
    upstream.on("error", () => {
      if (!response.headersSent) reject(response, 502, "Bad gateway");
      else response.destroy();
      log({ event: "proxy.upstream_failed", status: 502 });
    });
    upstream.end(body);
  });
});

server.requestTimeout = 20_000;
server.headersTimeout = 20_000;

server.listen(listenPort, listenHost, () => {
  log({
    event: "proxy.listening",
    listen: `${listenHost}:${listenPort}`,
    target: `${billingHost}:${billingPort}`,
    path: allowedPath,
  });
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2_000).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
