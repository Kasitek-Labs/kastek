#!/usr/bin/env node
/**
 * Subscription sandbox Paystack TEST-mode readiness report (1.2 / 7.4 / 7.5).
 *
 * Read-only by default. It checks:
 *  - sandbox env/key mode (test only; no live key; loopback mail capture)
 *  - local Billing API/worker, Core, Console, Mailpit/bridge and Ory health
 *  - published plans/credit packs and their mapping against the Paystack test
 *    API (all published tiers; pack amount/currency mapping)
 *  - isolated HTTPS webhook route and the sandbox Paystack test webhook
 *    endpoint (Webhook Endpoints API) against a live signed ping delivered to
 *    the sandbox Billing service
 *  - controlled receipt mailbox readiness
 *
 * Output is redacted: no secret values, no full payloads, no tokens. The full
 * report is written with mode 0600 under .runtime/subscription-sandbox/.
 *
 * Optional flags:
 *   --probe-email   Test whether Paystack accepts a *.kasitek.test address
 *                   (test-mode transaction initialize for ZAR 1.00).
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const envFile = resolve(runtimeDir, "env");
const reportFile = resolve(runtimeDir, "paystack-readiness.json");
const emailProbeFile = resolve(runtimeDir, "paystack-email-probe.json");
const mailboxFile = resolve(runtimeDir, "controlled-mailbox.json");
const tunnelUrlFile = resolve(runtimeDir, "webhook-tunnel/url");
const endpointStateFile = resolve(runtimeDir, "paystack-webhook-endpoint.json");
const requireBilling = createRequire(resolve(root, "services/billing/package.json"));
const pg = requireBilling("pg");

const SANDBOX_ENDPOINT_NAME = "KasiTek Subscription Sandbox (ephemeral)";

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

const env = { ...parseEnvFile(envFile), ...process.env };
function writeJsonFile(path, value) {
  mkdirSync(runtimeDir, { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
}

function readJsonFile(path) {
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    return parsed;
  } catch {
    return null;
  }
}

function httpStatus(url, options = {}) {
  return new Promise((resolvePromise) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      resolvePromise({ ok: false, status: 0, error: "invalid_url" });
      return;
    }
    const client = parsed.protocol === "https:" ? https : http;
    const request = client.get(
      url,
      parsed.protocol === "https:" ? { rejectUnauthorized: false } : {},
      (response) => {
        response.resume();
        resolvePromise({ ok: true, status: response.statusCode ?? 0 });
      },
    );
    request.setTimeout(3000, () => request.destroy(new Error("timeout")));
    request.on("error", (error) =>
      resolvePromise({ ok: false, status: 0, error: error.message }),
    );
  });
}

function pidAlive(name) {
  const file = resolve(runtimeDir, `${name}.pid`);
  if (!existsSync(file)) return { name, alive: false, pidFile: `${name}.pid` };
  const pid = Number(readFileSync(file, "utf8").trim());
  if (!Number.isInteger(pid) || pid <= 0)
    return { name, alive: false, pidFile: `${name}.pid` };
  let alive = false;
  try {
    process.kill(pid, 0);
    alive = true;
  } catch {
    alive = false;
  }
  return { name, pid, alive, pidFile: `${name}.pid` };
}

function publicCurlStatus(url, options = {}) {
  const args = [
    "-s",
    "-o",
    "/dev/null",
    "-w",
    "%{http_code}",
    "--max-time",
    "10",
    // Earlier local resolver answers for a fresh trycloudflare hostname can be
    // stale/NXDOMAIN; public DNS is what Paystack resolves.
    "--doh-url",
    "https://1.1.1.1/dns-query",
  ];
  if (options.method) args.push("-X", options.method);
  for (const [name, value] of Object.entries(options.headers ?? {}))
    args.push("-H", `${name}: ${value}`);
  if (options.body !== undefined) args.push("--data", options.body);
  args.push(url);
  const result = spawnSync("curl", args, { encoding: "utf8", timeout: 15_000 });
  return Number((result.stdout ?? "").trim()) || 0;
}

async function paystackRequest(method, path, body) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: {
      authorization: `Bearer ${env.PAYSTACK_TEST_SECRET_KEY.trim()}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(20_000),
  });
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = { status: false, message: `non-JSON HTTP ${response.status}` };
  }
  return { httpStatus: response.status, payload };
}

function endpointSummary(endpoint) {
  return {
    code: endpoint.webhook_url_code,
    name: endpoint.name,
    url: endpoint.webhook_url,
    enabled: endpoint.enabled,
    subscribeAll: endpoint.subscribe_all ?? null,
    eventCount: endpoint.event_count ?? null,
  };
}

async function checkBackend() {
  const billingPort = env.BILLING_PORT || "4510";
  const mailpitPort = env.MAIL_BRIDGE_PORT || "4500";
  const targets = [
    ["billingLive", `http://127.0.0.1:${billingPort}/health/live`, 200],
    ["billingReady", `http://127.0.0.1:${billingPort}/health/ready`, 200],
    ["coreAuthMe", "http://127.0.0.1:4000/api/auth/me", 401],
    ["console", "http://127.0.0.1:5180/", 200],
    ["mailpitInfo", "http://127.0.0.1:8025/api/v1/info", 200],
    ["mailBridgeHealth", `http://127.0.0.1:${mailpitPort}/health`, 200],
    ["kratosReady", "https://localhost:4433/health/ready", 200],
    ["hydraAdminReady", "http://127.0.0.1:4445/health/ready", 200],
    ["identityBridgeHealth", "https://localhost:4455/health", 200],
    ["authUiConfig", "https://localhost:4456/config.json", 200],
  ];
  const services = {};
  let ok = true;
  for (const [name, url, expected] of targets) {
    const result = await httpStatus(url);
    const pass = result.status === expected;
    if (!pass) ok = false;
    services[name] = { pass, status: result.status, expected };
  }
  const processes = [
    "billing-api",
    "billing-worker",
    "mail-bridge",
    "core",
    "console",
  ].map(pidAlive);
  if (processes.some((item) => !item.alive)) ok = false;
  return {
    status: ok ? "pass" : "fail",
    services,
    processes: processes.map((item) => ({
      name: item.name,
      alive: item.alive,
    })),
  };
}

function checkConfigAndKey() {
  const key = env.PAYSTACK_TEST_SECRET_KEY?.trim() ?? "";
  const liveKey = env.PAYSTACK_LIVE_SECRET_KEY?.trim() ?? "";
  const mode = (env.PAYSTACK_MODE ?? "").trim().toLowerCase();
  const sandboxFlag =
    env.BILLING_SANDBOX?.trim().toLowerCase() === "true" ||
    env.BILLING_ENVIRONMENT === "sandbox";
  let mailEndpointHost = null;
  try {
    mailEndpointHost = new URL(env.RESEND_API_URL).hostname;
  } catch {
    mailEndpointHost = null;
  }
  const returnOrigins = (env.BILLING_RETURN_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const checks = {
    modeTest: mode === "test",
    sandboxFlag,
    testKeyPresent: /^sk_test_/i.test(key),
    liveKeyAbsent: liveKey === "",
    keyPrintedNever: true,
    localMailEndpoint:
      mailEndpointHost === "127.0.0.1" || mailEndpointHost === "localhost",
    mailBridgeLoopback: env.RESEND_API_URL === "http://127.0.0.1:4500/emails",
    consoleReturnOrigins:
      returnOrigins.includes("http://127.0.0.1:5180") &&
      returnOrigins.includes("http://localhost:5180"),
    billingEnvironment: env.BILLING_ENVIRONMENT ?? null,
    apiBaseHost: (() => {
      try {
        return new URL(env.PAYSTACK_API_BASE_URL ?? "https://api.paystack.co")
          .hostname;
      } catch {
        return null;
      }
    })(),
  };
  const dbUrl = env.BILLING_DATABASE_URL ?? "";
  let db = null;
  try {
    const parsed = new URL(dbUrl);
    db = {
      database: parsed.pathname.replace(/^\//, ""),
      host: parsed.searchParams.get("host") ?? parsed.hostname,
      port: parsed.port || parsed.searchParams.get("port") || null,
    };
    checks.disposableDatabase =
      db.database.startsWith("kasitek_subscription_") &&
      (db.host === "/var/run/postgresql" || db.host.startsWith("/")) &&
      String(db.port) === "5433";
    checks.notProductionDatabase =
      !["kasitek", "kasitek_billing_sandbox", "postgres"].includes(db.database);
  } catch {
    checks.disposableDatabase = false;
    checks.notProductionDatabase = false;
  }
  const ok = Object.values(checks).every((value) => value !== false);
  return {
    status: ok ? "pass" : "fail",
    checks,
    database: db,
    keyMode: {
      prefix: key ? key.slice(0, 8) : null,
      length: key.length,
      liveKeyPresent: Boolean(liveKey),
    },
  };
}

async function checkCatalog() {
  const pool = new pg.Pool({
    connectionString: env.BILLING_DATABASE_URL,
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  try {
    const plansResult = await pool.query(
      `SELECT p.key, p.name, p.status AS plan_status,
              v.id AS version_id, v.version, v.status AS version_status,
              v.interval, v.amount_minor::text AS amount_minor, v.currency,
              v.tax_rate_bps, v.tax_inclusive, v.credits_per_period::text AS credits_per_period,
              v.paystack_plan_code,
              pp.external_price_id
         FROM billing.plans p
         JOIN billing.plan_versions v ON v.plan_id=p.id
         LEFT JOIN billing.plan_provider_prices pp
           ON pp.plan_version_id=v.id AND pp.provider='paystack' AND pp.active=true
        WHERE p.status='active' AND v.status='active' AND v.active=true
        ORDER BY v.amount_minor, p.key`,
    );
    const packsResult = await pool.query(
      `SELECT key, name, amount_minor::text AS amount_minor, currency,
              tax_rate_bps, tax_inclusive, credits_micro_usd::text AS credits_micro_usd,
              expires_in_days, active, display_order
         FROM billing.credit_packs
        WHERE active=true
        ORDER BY display_order, amount_minor, key`,
    );
    const counts = {};
    for (const [name, query] of [
      ["accounts", "SELECT count(*)::int AS count FROM billing.accounts"],
      ["checkouts", "SELECT count(*)::int AS count FROM billing.checkouts"],
      ["subscriptions", "SELECT count(*)::int AS count FROM billing.subscriptions"],
      ["invoices", "SELECT count(*)::int AS count FROM billing.invoices"],
      ["notifications", "SELECT count(*)::int AS count FROM billing.notifications"],
      ["webhookEvents", "SELECT count(*)::int AS count FROM billing.webhook_events"],
    ]) {
      counts[name] = Number((await pool.query(query)).rows[0].count);
    }
    const pingEvents = await pool.query(
      `SELECT count(*)::int AS count FROM billing.webhook_events
        WHERE provider='paystack' AND event_type='ping' AND status IN ('ignored','processed')`,
    );
    counts.deliveredPingEvents = Number(pingEvents.rows[0].count);

    const plans = plansResult.rows.map((row) => ({
      key: row.key,
      name: row.name,
      version: row.version,
      interval: row.interval,
      amountMinor: row.amount_minor,
      currency: row.currency,
      taxRateBps: row.tax_rate_bps,
      taxInclusive: row.tax_inclusive,
      creditsPerPeriod: row.credits_per_period,
      paystackPlanCode: row.paystack_plan_code,
      providerPriceId: row.external_price_id,
    }));
    const packs = packsResult.rows.map((row) => ({
      key: row.key,
      name: row.name,
      amountMinor: row.amount_minor,
      currency: row.currency,
      taxRateBps: row.tax_rate_bps,
      taxInclusive: row.tax_inclusive,
      creditsMicroUsd: row.credits_micro_usd,
      expiresInDays: row.expires_in_days,
      providerMapping: "paystack transaction initialize amount+currency (no plan code)",
    }));

    // Compare published paid plan mappings with the Paystack test account.
    let providerPlans = [];
    let providerError = null;
    try {
      for (let page = 1; page <= 10; page++) {
        const response = await paystackRequest(
          "GET",
          `/plan?perPage=100&page=${page}`,
        );
        if (response.httpStatus !== 200 || response.payload?.status !== true) {
          providerError = `plan list HTTP ${response.httpStatus}: ${response.payload?.message ?? "unknown"}`;
          break;
        }
        const rows = Array.isArray(response.payload.data)
          ? response.payload.data
          : [];
        providerPlans.push(...rows);
        if (rows.length < 100) break;
      }
    } catch (error) {
      providerError = error instanceof Error ? error.message : "provider request failed";
    }
    const providerByCode = new Map(
      providerPlans.map((plan) => [String(plan.plan_code), plan]),
    );
    const paidPlans = plans.filter((plan) => BigInt(plan.amountMinor) > 0);
    const tierMappings = paidPlans.map((plan) => {
      const provider = plan.paystackPlanCode
        ? providerByCode.get(plan.paystackPlanCode)
        : null;
      const issues = [];
      if (!plan.paystackPlanCode) issues.push("missing_paystack_plan_code");
      if (plan.paystackPlanCode && !plan.providerPriceId)
        issues.push("missing_provider_price_row");
      if (plan.providerPriceId && plan.providerPriceId !== plan.paystackPlanCode)
        issues.push("provider_price_mismatch");
      if (!provider) issues.push("not_found_in_paystack_test_account");
      if (provider) {
        if (Number(provider.amount) !== Number(plan.amountMinor))
          issues.push("amount_mismatch");
        if (String(provider.currency).toUpperCase() !== plan.currency)
          issues.push("currency_mismatch");
        if (String(provider.interval).toLowerCase() !== String(plan.interval).toLowerCase())
          issues.push("interval_mismatch");
      }
      return {
        key: plan.key,
        planCode: plan.paystackPlanCode,
        amountMinor: plan.amountMinor,
        currency: plan.currency,
        interval: plan.interval,
        providerAmount: provider ? provider.amount : null,
        providerCurrency: provider ? provider.currency : null,
        providerInterval: provider ? provider.interval : null,
        matched: issues.length === 0,
        issues,
      };
    });
    const freePlans = plans.filter((plan) => BigInt(plan.amountMinor) === 0n);
    const catalogCodes = new Set(paidPlans.map((plan) => plan.paystackPlanCode));
    const extraProviderPlans = providerPlans
      .filter((plan) => !catalogCodes.has(String(plan.plan_code)))
      .map((plan) => ({
        name: plan.name,
        planCode: plan.plan_code,
        amount: plan.amount,
        currency: plan.currency,
      }));
    const packsOk =
      packs.length === 4 &&
      packs.every(
        (pack) =>
          BigInt(pack.amountMinor) > 0 &&
          pack.currency === "ZAR" &&
          pack.taxRateBps === 0 &&
          pack.taxInclusive === false &&
          BigInt(pack.creditsMicroUsd) > 0n,
      );
    const ok =
      !providerError &&
      tierMappings.length === 3 &&
      tierMappings.every((item) => item.matched) &&
      freePlans.length === 1 &&
      packsOk;
    return {
      status: ok ? "pass" : "fail",
      publishedPlans: plans,
      publishedPacks: packs,
      providerMapping: {
        testApiReadOnly: true,
        providerPlanCount: providerPlans.length,
        error: providerError,
        paidTiers: tierMappings,
        extraProviderPlansNotInCatalog: extraProviderPlans,
        packsMappingRule: "amount+currency per active pack (no provider plan code)",
        packsOk,
      },
      sandboxDataCounts: counts,
    };
  } finally {
    await pool.end();
  }
}

async function checkWebhook() {
  const preparedUrl = existsSync(tunnelUrlFile)
    ? `${readFileSync(tunnelUrlFile, "utf8").trim()}/webhooks/paystack`
    : null;
  const endpointState = readJsonFile(endpointStateFile);
  const local = {
    proxyInvalidSignature: await new Promise((resolvePromise) => {
      const body = "{}";
      const request = http.request(
        {
          host: "127.0.0.1",
          port: 4511,
          method: "POST",
          path: "/webhooks/paystack",
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            "x-paystack-signature": "0".repeat(128),
          },
          timeout: 5000,
        },
        (response) => {
          response.resume();
          resolvePromise(response.statusCode ?? 0);
        },
      );
      request.on("error", () => resolvePromise(0));
      request.on("timeout", () => {
        request.destroy();
        resolvePromise(0);
      });
      request.end(body);
    }),
    proxyNonWebhook: (await httpStatus("http://127.0.0.1:4511/health/ready")).status,
  };
  let publicRoute = {
    preparedUrl,
    webhookInvalidSignature: 0,
    nonWebhook: 0,
    ok: false,
  };
  if (preparedUrl) {
    publicRoute.webhookInvalidSignature = publicCurlStatus(preparedUrl, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-paystack-signature": "0".repeat(128),
      },
      body: "{}",
    });
    publicRoute.nonWebhook = publicCurlStatus(`${preparedUrl.replace(/\/webhooks\/paystack$/, "")}/health/ready`);
    publicRoute.ok =
      publicRoute.webhookInvalidSignature === 401 &&
      publicRoute.nonWebhook === 404;
  }

  let endpointList = null;
  let endpointsError = null;
  try {
    const response = await paystackRequest(
      "GET",
      "/integration/webhooks/endpoints?limit=50",
    );
    if (response.httpStatus === 403) {
      endpointList = { apiUnavailable: true, message: response.payload?.message ?? "pilot unavailable" };
    } else if (
      response.httpStatus === 200 &&
      response.payload?.status === true
    ) {
      endpointList = {
        apiUnavailable: false,
        endpoints: (response.payload.data ?? []).map(endpointSummary),
      };
    } else {
      endpointsError = `endpoint list HTTP ${response.httpStatus}: ${response.payload?.message ?? "unknown"}`;
    }
  } catch (error) {
    endpointsError =
      error instanceof Error ? error.message : "provider request failed";
  }
  let sandboxEndpoint = null;
  let isolation = null;
  if (endpointList?.endpoints) {
    const own = endpointList.endpoints.find(
      (endpoint) => endpoint.name === SANDBOX_ENDPOINT_NAME,
    );
    if (own) {
      const response = await paystackRequest(
        "GET",
        `/integration/webhooks/endpoints/${encodeURIComponent(own.code)}`,
      );
      if (response.httpStatus === 200 && response.payload?.status === true) {
        const data = response.payload.data;
        sandboxEndpoint = {
          code: data.webhook_url_code,
          name: data.name,
          url: data.webhook_url,
          enabled: data.enabled,
          eventCount: Object.values(data.events ?? {}).reduce(
            (total, list) => total + (Array.isArray(list) ? list.length : 0),
            0,
          ),
        };
      }
    }
    const otherEnabled = endpointList.endpoints.filter(
      (endpoint) =>
        endpoint.name !== SANDBOX_ENDPOINT_NAME && endpoint.enabled,
    );
    isolation = {
      otherEnabledTestEndpoints: otherEnabled,
      sandboxEndpointMatchesPreparedUrl:
        Boolean(sandboxEndpoint && preparedUrl) &&
        sandboxEndpoint.url === preparedUrl &&
        sandboxEndpoint.enabled === true,
      dashboardUrlNote:
        "Paystack also delivers test events to the dashboard test webhook URL, which this API does not expose. Set the test dashboard webhook URL to the prepared sandbox URL (or clear it) and pause other enabled test endpoints for sandbox-only routing.",
      sandboxOnlyRoutingReady: otherEnabled.length === 0,
    };
  }
  const pingDelivered = await (async () => {
    try {
      const pool = new pg.Pool({
        connectionString: env.BILLING_DATABASE_URL,
        max: 1,
        connectionTimeoutMillis: 5000,
      });
      try {
        const result = await pool.query(
          `SELECT count(*)::int AS count FROM billing.webhook_events
            WHERE provider='paystack' AND event_type='ping' AND status IN ('ignored','processed')`,
        );
        return Number(result.rows[0].count);
      } finally {
        await pool.end();
      }
    } catch {
      return 0;
    }
  })();
  const ok =
    local.proxyInvalidSignature === 401 &&
    local.proxyNonWebhook === 404 &&
    publicRoute.ok &&
    Boolean(sandboxEndpoint) &&
    sandboxEndpoint.enabled === true &&
    Boolean(preparedUrl) &&
    sandboxEndpoint.url === preparedUrl &&
    pingDelivered > 0 &&
    !endpointsError;
  return {
    status: ok ? "pass" : "fail",
    tunnelUrl: preparedUrl
      ? preparedUrl.replace(/\/webhooks\/paystack$/, "")
      : null,
    preparedWebhookUrl: preparedUrl,
    endpointStateFile: endpointState?.code ? endpointState : null,
    localRoute: local,
    publicRoute,
    endpointsApi: endpointList
      ? endpointList.apiUnavailable
        ? { available: false, message: endpointList.message }
        : { available: true, endpoints: endpointList.endpoints }
      : { available: false, error: endpointsError },
    sandboxEndpoint,
    isolation,
    genuineSignedPingEventsStored: pingDelivered,
  };
}

async function checkEmail() {
  const probeStored = readJsonFile(emailProbeFile);
  let probe = probeStored;
  if (process.argv.includes("--probe-email")) {
    const reference = `ks_readiness_probe_${randomUUID().replaceAll("-", "")}`;
    try {
      const response = await paystackRequest(
        "POST",
        "/transaction/initialize",
        {
          email: "probe-readiness@kasitek.test",
          amount: 100,
          currency: "ZAR",
          reference,
          metadata: { purpose: "sandbox-readiness-email-probe" },
        },
      );
      probe = {
        domain: "kasitek.test",
        accepted: response.httpStatus === 200 && response.payload?.status === true,
        httpStatus: response.httpStatus,
        message:
          response.payload?.status === true
            ? "test transaction initialize accepted the address"
            : String(response.payload?.message ?? "rejected"),
        checkedAt: new Date().toISOString(),
      };
      writeJsonFile(emailProbeFile, probe);
    } catch (error) {
      probe = {
        domain: "kasitek.test",
        accepted: false,
        httpStatus: 0,
        message: error instanceof Error ? error.message : "request failed",
        checkedAt: new Date().toISOString(),
      };
    }
  }
  const mailbox = readJsonFile(mailboxFile);
  return {
    appMailCapture: "local Mailpit capture for *.kasitek.test and allowlisted recipients",
    paystackReceiptMailbox: mailbox?.address
      ? { configured: true, addedToMailAllowlist: Boolean(mailbox.addedToMailAllowlist) }
      : {
          configured: false,
          ownerActionRequired:
            "Provide one owner-controlled test mailbox for Paystack receipts; Mailpit cannot capture Paystack-originated mail",
        },
    providerEmailDomainProbe: probe ?? {
      probed: false,
      note: "Run with --probe-email to test whether Paystack accepts a *.kasitek.test address",
    },
    noFakePaystackReceiptCapture: true,
  };
}

const backend = await checkBackend();
const config = checkConfigAndKey();
const catalog = await checkCatalog();
const webhook = await checkWebhook();
const email = await checkEmail();
const ownerSteps = [];
if (!email.paystackReceiptMailbox.configured) {
  ownerSteps.push({
    id: "controlled_test_mailbox",
    action:
      "Provide one owner-controlled mailbox address that can receive Paystack test-mode receipts (Paystack rejects *.kasitek.test addresses).",
  });
}
if (webhook.isolation && !webhook.isolation.sandboxOnlyRoutingReady) {
  ownerSteps.push({
    id: "webhook_dashboard_isolation",
    action:
      "In Paystack Dashboard (Test Mode) → Settings → API Keys & Webhooks, set the Test Webhook URL to the prepared sandbox URL (or clear it) for the test window and temporarily pause other enabled test endpoints so sandbox events do not also reach billing-dev.",
    preparedUrl: webhook.preparedWebhookUrl,
  });
}
if (email.providerEmailDomainProbe?.accepted === false) {
  ownerSteps.push({
    id: "fresh_user_email",
    action:
      "Use the controlled owner mailbox as the fresh product user's email for hosted checkout; the provider test API rejects *.kasitek.test addresses.",
  });
}
ownerSteps.push({
  id: "hosted_payment",
  action:
    "Complete one hosted subscription purchase and one credit-pack purchase through the real app with the official Paystack test card; a manual 3DS/captcha/login challenge needs owner takeover (test card 4084 0840 8408 4081, CVV 408, any future expiry; no OTP).",
});

const checks = { backend, config, catalog, webhook, email };
const technicalReady = [backend, config, catalog, webhook].every(
  (item) => item.status === "pass",
);
const report = {
  generatedAt: new Date().toISOString(),
  scope: "Paystack TEST mode sandbox readiness (1.2 / 7.4 / 7.5)",
  overall: technicalReady ? "technical_ready_owner_actions_pending" : "not_ready",
  technicalReady,
  checks,
  ownerSteps,
  notes: [
    "No live key, live Paystack API call, production endpoint, DNS or named tunnel change is used.",
    "Signed fake local webhook fixtures are not genuine Paystack deliveries; only signed ping events and live test-mode payment webhooks are genuine.",
    "Paystack receipts cannot be captured by Mailpit; application and Ory mail is captured locally.",
  ],
};
writeJsonFile(reportFile, report);
console.log(
  JSON.stringify(
    {
      overall: report.overall,
      technicalReady: report.technicalReady,
      checks: {
        backend: backend.status,
        config: config.status,
        catalog: catalog.status,
        webhook: webhook.status,
        email: {
          appMailCapture: email.appMailCapture,
          paystackReceiptMailbox:
            email.paystackReceiptMailbox.configured ?? "owner_action_required",
          providerEmailDomainProbe: email.providerEmailDomainProbe,
        },
      },
      publishedTiers: catalog.providerMapping.paidTiers.map((tier) => ({
        key: tier.key,
        planCode: tier.planCode,
        amountMinor: tier.amountMinor,
        matched: tier.matched,
        issues: tier.issues,
      })),
      publishedPacks: catalog.publishedPacks.map((pack) => ({
        key: pack.key,
        amountMinor: pack.amountMinor,
        currency: pack.currency,
        creditsMicroUsd: pack.creditsMicroUsd,
        providerMapping: pack.providerMapping,
      })),
      webhook: {
        preparedUrl: webhook.preparedWebhookUrl,
        sandboxEndpoint: webhook.sandboxEndpoint,
        publicRoute: webhook.publicRoute,
        genuineSignedPingEventsStored: webhook.genuineSignedPingEventsStored,
        sandboxOnlyRoutingReady: webhook.isolation?.sandboxOnlyRoutingReady ?? false,
        otherEnabledTestEndpoints:
          webhook.isolation?.otherEnabledTestEndpoints ?? null,
      },
      sandboxDataCounts: catalog.sandboxDataCounts,
      ownerSteps: ownerSteps.map((step) => step.id),
      reportFile,
    },
    null,
    2,
  ),
);
process.exitCode = technicalReady ? 0 : 1;
