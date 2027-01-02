#!/usr/bin/env node
/**
 * Manage only the subscription sandbox's ephemeral Paystack TEST-mode webhook
 * endpoint through Paystack's Webhook Endpoints API (pilot).
 *
 * - Uses the test secret key from the sandbox env; refuses non-test keys.
 * - Only creates/updates an endpoint named SANDBOX_ENDPOINT_NAME whose URL is
 *   an ephemeral https://<random>.trycloudflare.com/webhooks/paystack URL.
 * - Never modifies any other endpoint (for example the shared dev endpoint).
 * - Never prints the secret key or full webhook payloads.
 */
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const envFile = resolve(runtimeDir, "env");
const stateFile = resolve(runtimeDir, "paystack-webhook-endpoint.json");
const SANDBOX_ENDPOINT_NAME = "KasiTek Subscription Sandbox (ephemeral)";
const API_BASE = "https://api.paystack.co";
const EVENTS = [
  "charge.success",
  "subscription.create",
  "subscription.not_renew",
  "subscription.disable",
  "invoice.payment_failed",
  "refund.processed",
  "charge.dispute.create",
  "charge.dispute.resolve",
  "charge.dispute.remind",
];
const SANDBOX_URL_PATTERN = /^https:\/\/[a-z0-9-]+\.trycloudflare\.com\/webhooks\/paystack$/;

function parseEnvFile(path) {
  if (!existsSync(path)) return {};
  const values = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    )
      value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}

function sandboxEnv() {
  return { ...parseEnvFile(envFile), ...process.env };
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

function readState() {
  if (!existsSync(stateFile)) return null;
  try {
    return JSON.parse(readFileSync(stateFile, "utf8"));
  } catch {
    return null;
  }
}

function writeState(state) {
  mkdirSync(dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  chmodSync(stateFile, 0o600);
}

function sanitizeEndpoint(endpoint) {
  return {
    code: endpoint.webhook_url_code,
    name: endpoint.name,
    url: endpoint.webhook_url,
    enabled: endpoint.enabled,
    subscribeAll: endpoint.subscribe_all ?? undefined,
    eventCount: endpoint.event_count ?? undefined,
  };
}

async function api(method, path, body) {
  const env = sandboxEnv();
  if ((env.PAYSTACK_MODE ?? "test").trim().toLowerCase() !== "test")
    fail("PAYSTACK_MODE must be test");
  if (env.BILLING_SANDBOX !== "true" || env.BILLING_ENVIRONMENT !== "sandbox")
    fail("Refusing to manage webhook endpoints outside the sandbox env");
  if (env.PAYSTACK_LIVE_SECRET_KEY?.trim())
    fail("PAYSTACK_LIVE_SECRET_KEY must not be set in the sandbox");
  const key = env.PAYSTACK_TEST_SECRET_KEY?.trim();
  if (!key || !/^sk_test_/i.test(key))
    fail("A Paystack test secret key (sk_test_...) is required");
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  let payload;
  try {
    payload = await response.json();
  } catch {
    payload = { status: false, message: `HTTP ${response.status}` };
  }
  return { httpStatus: response.status, payload };
}

async function listEndpoints() {
  const { httpStatus, payload } = await api(
    "GET",
    "/integration/webhooks/endpoints?limit=50",
  );
  if (httpStatus === 403)
    return {
      unavailable: true,
      httpStatus,
      message:
        payload?.message ??
        "Webhook Endpoints API is not enabled for this integration (pilot)",
      endpoints: [],
    };
  if (httpStatus !== 200 || payload?.status !== true)
    throw new Error(
      `Listing webhook endpoints failed (HTTP ${httpStatus}): ${payload?.message ?? "unknown"}`,
    );
  return { unavailable: false, httpStatus, endpoints: payload.data ?? [] };
}

async function fetchSandboxEndpoint(code) {
  if (!code) return null;
  const { httpStatus, payload } = await api(
    "GET",
    `/integration/webhooks/endpoints/${encodeURIComponent(code)}`,
  );
  if (httpStatus === 404) return null;
  if (httpStatus !== 200 || payload?.status !== true)
    throw new Error(
      `Fetching webhook endpoint failed (HTTP ${httpStatus}): ${payload?.message ?? "unknown"}`,
    );
  return payload.data;
}

function requireOwnEndpoint(endpoint, code) {
  if (!endpoint)
    throw new Error(`Webhook endpoint ${code ?? "(none)"} was not found`);
  if (endpoint.name !== SANDBOX_ENDPOINT_NAME)
    throw new Error(
      "Refusing to modify a webhook endpoint that is not the sandbox endpoint",
    );
  return endpoint;
}

async function ensure(url) {
  if (!SANDBOX_URL_PATTERN.test(url ?? ""))
    fail(
      "URL must be an ephemeral HTTPS trycloudflare.com webhook URL ending in /webhooks/paystack",
    );
  const listed = await listEndpoints();
  if (listed.unavailable) {
    console.log(
      JSON.stringify(
        {
          configuredViaApi: false,
          fallback: "dashboard",
          httpStatus: listed.httpStatus,
          message: listed.message,
          preparedUrl: url,
          events: EVENTS,
        },
        null,
        2,
      ),
    );
    return;
  }
  const matches = listed.endpoints.filter((e) => e.name === SANDBOX_ENDPOINT_NAME);
  if (matches.length > 1)
    fail("More than one sandbox webhook endpoint exists; clean up extras first");
  const existing = matches[0] ?? null;
  const urlCollision = listed.endpoints.find(
    (e) =>
      e.webhook_url_code !== existing?.webhook_url_code &&
      String(e.webhook_url).toLowerCase() === url.toLowerCase(),
  );
  if (urlCollision)
    fail("Another webhook endpoint already uses the prepared sandbox URL");
  let result;
  if (existing) {
    result = await api(
      "PATCH",
      `/integration/webhooks/endpoints/${encodeURIComponent(existing.webhook_url_code)}`,
      { name: SANDBOX_ENDPOINT_NAME, url, events: EVENTS, enabled: true },
    );
  } else {
    result = await api("POST", "/integration/webhooks/endpoints", {
      name: SANDBOX_ENDPOINT_NAME,
      url,
      events: EVENTS,
    });
  }
  if (
    ![200, 201].includes(result.httpStatus) ||
    result.payload?.status !== true
  )
    throw new Error(
      `Saving sandbox webhook endpoint failed (HTTP ${result.httpStatus}): ${result.payload?.message ?? "unknown"}`,
    );
  const saved = result.payload.data;
  const state = {
    code: saved.webhook_url_code,
    name: saved.name,
    url: saved.webhook_url,
    enabled: saved.enabled,
    events: EVENTS,
    updatedAt: new Date().toISOString(),
  };
  writeState(state);
  console.log(
    JSON.stringify(
      {
        configuredViaApi: true,
        created: !existing,
        ...sanitizeEndpoint(saved),
        stateFile,
      },
      null,
      2,
    ),
  );
}

async function ping(explicitCode) {
  const state = readState();
  const code = explicitCode ?? state?.code;
  if (!code) fail("No sandbox webhook endpoint code; run ensure first");
  const endpoint = requireOwnEndpoint(await fetchSandboxEndpoint(code), code);
  const { httpStatus, payload } = await api(
    "POST",
    `/integration/webhooks/endpoints/${encodeURIComponent(code)}/ping`,
  );
  if (httpStatus !== 200 || payload?.status !== true)
    throw new Error(
      `Webhook ping failed (HTTP ${httpStatus}): ${payload?.message ?? "unknown"}`,
    );
  console.log(
    JSON.stringify(
      {
        endpoint: sanitizeEndpoint(endpoint),
        ping: {
          ok: payload.data?.ok ?? null,
          httpStatus: payload.data?.http_status ?? null,
          latencyMs: payload.data?.latency_ms ?? null,
        },
      },
      null,
      2,
    ),
  );
}

async function setEnabled(explicitCode, enabled) {
  const state = readState();
  const code = explicitCode ?? state?.code;
  if (!code) fail("No sandbox webhook endpoint code; run ensure first");
  requireOwnEndpoint(await fetchSandboxEndpoint(code), code);
  const { httpStatus, payload } = await api(
    "PATCH",
    `/integration/webhooks/endpoints/${encodeURIComponent(code)}`,
    { enabled },
  );
  if (httpStatus !== 200 || payload?.status !== true)
    throw new Error(
      `Updating sandbox webhook endpoint failed (HTTP ${httpStatus}): ${payload?.message ?? "unknown"}`,
    );
  if (state?.code === code) writeState({ ...state, enabled, updatedAt: new Date().toISOString() });
  console.log(JSON.stringify({ updated: true, ...sanitizeEndpoint(payload.data) }, null, 2));
}

async function remove(explicitCode) {
  const state = readState();
  const code = explicitCode ?? state?.code;
  if (!code) fail("No sandbox webhook endpoint code; run ensure first");
  requireOwnEndpoint(await fetchSandboxEndpoint(code), code);
  const { httpStatus, payload } = await api(
    "DELETE",
    `/integration/webhooks/endpoints/${encodeURIComponent(code)}`,
  );
  if (httpStatus !== 200 || payload?.status !== true)
    throw new Error(
      `Deleting sandbox webhook endpoint failed (HTTP ${httpStatus}): ${payload?.message ?? "unknown"}`,
    );
  if (existsSync(stateFile)) writeFileSync(stateFile, "", { mode: 0o600 });
  console.log(JSON.stringify({ deleted: true, code }, null, 2));
}

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const command = process.argv[2] ?? "list";
try {
  if (command === "list") {
    const listed = await listEndpoints();
    if (listed.unavailable) {
      console.log(
        JSON.stringify(
          {
            apiAvailable: false,
            httpStatus: listed.httpStatus,
            message: listed.message,
          },
          null,
          2,
        ),
      );
    } else {
      console.log(
        JSON.stringify(
          {
            apiAvailable: true,
            endpoints: listed.endpoints.map(sanitizeEndpoint),
            sandboxEndpointName: SANDBOX_ENDPOINT_NAME,
          },
          null,
          2,
        ),
      );
    }
  } else if (command === "ensure") {
    await ensure(argValue("--url"));
  } else if (command === "ping") {
    await ping(argValue("--code"));
  } else if (command === "enable") {
    await setEnabled(argValue("--code"), true);
  } else if (command === "disable") {
    await setEnabled(argValue("--code"), false);
  } else if (command === "delete") {
    await remove(argValue("--code"));
  } else {
    fail("Usage: paystack-webhook-endpoint.mjs <list|ensure --url URL|ping [--code C]|enable [--code C]|disable [--code C]|delete [--code C]>");
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : "Unknown error");
  process.exit(1);
}
