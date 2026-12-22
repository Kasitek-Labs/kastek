import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ProductTelemetryClient,
  bucketCaseCount,
  bucketDurationMs,
  bucketRepeatCount,
  bucketToolCount,
  bucketTrialCount,
  classifyModelFamily,
  classifyProviderType,
  defaultProductTelemetryStatePath,
  detectCiProvider,
  detectTelemetryDeployment,
  resolveProductTelemetryConfig,
} from "../dist/product-telemetry.js";
import {
  sanitizeTelemetryError,
  sanitizeTelemetryEvent,
  sanitizeTelemetryProperties,
  telemetryNoticeText,
} from "../dist/product-telemetry.js";

const validInstallId = "11111111-1111-4111-8111-111111111111";
async function statePath() {
  const dir = await mkdtemp(join(tmpdir(), "kasitek-telemetry-"));
  return { path: join(dir, "telemetry-state.json"), cleanup: () => rm(dir, { recursive: true, force: true }) };
}
function client(path, overrides = {}) {
  const sent = [];
  const fetchImpl = async (url, init) => {
    sent.push({ url: String(url), body: JSON.parse(String(init?.body)) });
    return new Response("{}", { status: 202, headers: { "content-type": "application/json" } });
  };
  const instance = new ProductTelemetryClient({
    product: "spectra-api",
    version: "0.1.0",
    deployment: "self-hosted",
    endpoint: "https://telemetry.kasitek.test/v1/events",
    statePath: path,
    fetchImpl,
    runtime: { os: "linux", arch: "x64", nodeVersion: "v24.0.0" },
    ...overrides,
  });
  return { instance, sent };
}

test("contract allowlists strip PII and unknown fields", () => {
  const event = sanitizeTelemetryEvent({
    event: "eval.run.completed",
    installId: validInstallId,
    product: "evals-cli",
    version: "0.2.0",
    runtime: { os: "linux", arch: "x64", nodeVersion: "v24.0.0", hostname: "private-host" },
    deployment: "local",
    properties: { adapter: "nexus", trialCountBucket: "1-5", success: true, prompt: "do not send", email: "a@b.test" },
    workspaceId: "workspace-private",
  });
  assert.deepEqual(event, {
    schemaVersion: "1",
    event: "eval.run.completed",
    installId: validInstallId,
    product: "evals-cli",
    version: "0.2.0",
    runtime: { os: "linux", arch: "x64", nodeVersion: "v24.0.0" },
    deployment: "local",
    properties: { adapter: "nexus", trialCountBucket: "1-5", success: true },
  });
  assert.deepEqual(sanitizeTelemetryProperties({ db: "postgres", prompt: "x", success: true }), { db: "postgres", success: true });
  assert.equal(sanitizeTelemetryEvent({ event: "Bad Event", installId: validInstallId, product: "spectra-api", deployment: "self-hosted" }), null);
  assert.match(telemetryNoticeText("spectra-api"), /KASITEK_TELEMETRY=0/);
});

test("supports feature flags, exact token/cost totals, and scrubbed error diagnostics", () => {
  const props = sanitizeTelemetryProperties({
    modelFamily: "gpt-5",
    durationBucket: "1-5s",
    verdict: "failing",
    errorStage: "model",
    usesMcp: true,
    usesAtifV2: true,
    inputTokens: 1500,
    outputTokens: 300,
    totalTokens: 1800,
    costUsd: 0.0045678,
  });
  assert.deepEqual(props, {
    modelFamily: "gpt-5",
    durationBucket: "1-5s",
    verdict: "failing",
    errorStage: "model",
    usesMcp: true,
    usesAtifV2: true,
    inputTokens: 1500,
    outputTokens: 300,
    totalTokens: 1800,
    costUsd: 0.004568,
  });
  assert.deepEqual(sanitizeTelemetryProperties({ inputTokens: -1, costUsd: Number.NaN }), {});

  const err = new Error(
    "Failed calling https://secret@internal.corp.local/api with Bearer tok_12345 and sk-ant-1234567890abcdef from dev@corp.local (192.168.1.5)",
  );
  err.stack = [
    `Error: ${err.message}`,
    "    at handler (/home/enoch/aworkspace/kasitek-labs/kastek/services/spectra/src/run.ts:88:12)",
    "    at boot (/Users/alice/private/boot.ts:12:3)",
  ].join("\n");
  const scrubbed = sanitizeTelemetryError(err);
  const json = JSON.stringify(scrubbed);
  assert.equal(scrubbed.errorName, "Error");
  assert.equal(json.includes("internal.corp.local"), false);
  assert.equal(json.includes("tok_12345"), false);
  assert.equal(json.includes("sk-ant-1234567890abcdef"), false);
  assert.equal(json.includes("dev@corp.local"), false);
  assert.equal(json.includes("192.168.1.5"), false);
  assert.equal(json.includes("/home/enoch"), false);
  assert.equal(json.includes("/Users/alice"), false);
  assert.match(scrubbed.errorStack, /services\/spectra\/src\/run\.ts:88:12/);
  assert.match(scrubbed.errorStack, /<path>\/boot\.ts:12:3/);
});

test("opt-out precedence prevents network calls", async () => {
  assert.equal(resolveProductTelemetryConfig({ env: { DO_NOT_TRACK: "1", KASITEK_TELEMETRY: "1" }, endpoint: "https://x" }).reason, "do_not_track");
  assert.equal(resolveProductTelemetryConfig({ env: { KASITEK_TELEMETRY: "false" }, endpoint: "https://x" }).reason, "env_disabled");
  assert.equal(resolveProductTelemetryConfig({ env: { CI: "true" }, endpoint: "https://x" }).reason, "ci");
  assert.equal(resolveProductTelemetryConfig({ env: { CI: "true", KASITEK_TELEMETRY_ALLOW_CI: "1" }, endpoint: "https://x" }).enabled, true);
  assert.equal(resolveProductTelemetryConfig({ env: {}, endpoint: "https://x", config: { telemetry: false } }).reason, "config_disabled");
  assert.equal(resolveProductTelemetryConfig({ env: { KASITEK_TELEMETRY: "1" }, endpoint: "https://x", config: { telemetry: false } }).enabled, true);
  for (const env of [{ KASITEK_TELEMETRY: "0" }, { DO_NOT_TRACK: "1", KASITEK_TELEMETRY: "1" }, { CI: "true" }]) {
    const temp = await statePath();
    try {
      const { instance, sent } = client(temp.path, { env });
      assert.equal(await instance.emit("server.started", { db: "postgres" }), false);
      assert.equal(sent.length, 0);
    } finally { await temp.cleanup(); }
  }
  const temp = await statePath();
  try {
    await writeFile(temp.path, JSON.stringify({ telemetry: false }), "utf8");
    const { instance, sent } = client(temp.path, { env: {} });
    assert.equal(await instance.emit("server.started", { db: "postgres" }), false);
    assert.equal(sent.length, 0);
  } finally { await temp.cleanup(); }
});

test("no endpoint means no network until ingestion is configured", async () => {
  const temp = await statePath();
  try {
    const { instance, sent } = client(temp.path, { endpoint: undefined, env: {} });
    assert.equal((await instance.status()).enabled, false);
    assert.equal(await instance.emit("server.started", { db: "postgres" }), false);
    assert.equal(sent.length, 0);
  } finally { await temp.cleanup(); }
});

test("emits sanitized payloads and persists the anonymous install ID", async () => {
  const temp = await statePath();
  try {
    const first = client(temp.path, { env: {} });
    assert.equal(await first.instance.emit("server.started", { db: "postgres", adapter: "nexus", prompt: "private" }), true);
    assert.equal(first.sent.length, 1);
    const payload = first.sent[0].body;
    assert.equal(payload.product, "spectra-api");
    assert.deepEqual(payload.properties, { db: "postgres", adapter: "nexus" });
    assert.match(payload.installId, /^[0-9a-f-]{36}$/);
    assert.equal(JSON.stringify(payload).includes("private"), false);
    const stored = JSON.parse(await readFile(temp.path, "utf8"));
    assert.equal(stored.installId, payload.installId);
    const second = client(temp.path, { env: {} });
    assert.equal(await second.instance.emit("server.started", {}), true);
    assert.equal(second.sent[0].body.installId, payload.installId);
  } finally { await temp.cleanup(); }
});

test("debug mode logs locally without sending", async () => {
  const temp = await statePath();
  try {
    const logs = [];
    const { instance, sent } = client(temp.path, {
      endpoint: undefined,
      env: { KASITEK_TELEMETRY_DEBUG: "1" },
      debugLogger: (line) => logs.push(line),
    });
    assert.equal(await instance.emit("server.started", { db: "postgres" }), true);
    assert.equal(sent.length, 0);
    assert.equal(logs.length, 1);
    assert.equal(JSON.parse(logs[0].replace("[kasitek-telemetry] ", "")).event, "server.started");
  } finally { await temp.cleanup(); }
});

test("network failures and timeouts are silent and non-blocking", async () => {
  const temp = await statePath();
  try {
    const boom = client(temp.path, { env: {}, fetchImpl: async () => { throw new Error("offline"); } });
    assert.equal(await boom.instance.emit("server.started", {}), false);
    const error = client(temp.path, { env: {}, fetchImpl: async () => new Response("no", { status: 503 }) });
    assert.equal(await error.instance.emit("server.started", {}), false);
    const hang = client(temp.path, {
      env: {},
      timeoutMs: 60,
      fetchImpl: async (_url, init) => await new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
      }),
    });
    const started = Date.now();
    assert.equal(await hang.instance.emit("server.started", {}), false);
    assert.ok(Date.now() - started < 1_000);
  } finally { await temp.cleanup(); }
});

test("first-run notice prints once and honors opt-out", async () => {
  const temp = await statePath();
  try {
    const logs = [];
    const first = client(temp.path, { env: {}, logger: (line) => logs.push(line) });
    assert.equal(await first.instance.maybePrintNotice(), true);
    assert.match(logs[0], /KASITEK_TELEMETRY=0/);
    assert.match(logs[0], /DO_NOT_TRACK=1/);
    assert.equal(await first.instance.maybePrintNotice(), false);
    assert.equal(logs.length, 1);
    const disabledTemp = await statePath();
    try {
      const disabledLogs = [];
      const disabled = client(disabledTemp.path, { env: { DO_NOT_TRACK: "1" }, logger: (line) => disabledLogs.push(line) });
      assert.equal(await disabled.instance.maybePrintNotice(), false);
      assert.equal(disabledLogs.length, 0);
    } finally { await disabledTemp.cleanup(); }
  } finally { await temp.cleanup(); }
});

test("state path can be overridden", () => {
  assert.equal(defaultProductTelemetryStatePath({ KASITEK_TELEMETRY_STATE_PATH: "/tmp/state.json" }), "/tmp/state.json");
  assert.match(defaultProductTelemetryStatePath({ HOME: "/home/test" }), /telemetry-state\.json$/);
});

test("helpers, local toggle and publicStatus work without leaking private fields", async () => {
  assert.equal(bucketDurationMs(400), "<1s");
  assert.equal(bucketDurationMs(12_000), "5-30s");
  assert.equal(bucketDurationMs(200_000), "2m+");
  assert.equal(bucketCaseCount(3), "1-5");
  assert.equal(bucketTrialCount(25), "21-100");
  assert.equal(bucketToolCount(25), "21+");
  assert.equal(bucketRepeatCount(4), "4-10");
  assert.equal(classifyModelFamily("gpt-5-mini"), "gpt-5");
  assert.equal(classifyModelFamily("ft:corp-internal"), "custom");
  assert.equal(classifyProviderType("vertex"), "google");
  assert.equal(detectCiProvider({ GITLAB_CI: "true" }), "gitlab-ci");
  assert.equal(detectTelemetryDeployment({ FLY_APP_NAME: "spectra" }, "self-hosted"), "managed");

  const temp = await statePath();
  try {
    const { instance } = client(temp.path, { env: {} });
    assert.equal(instance.getStatePath(), temp.path);
    const status = await instance.publicStatus();
    assert.deepEqual(status, {
      enabled: true,
      active: true,
      endpointConfigured: true,
      debug: false,
      docsUrl: "https://docs.kasitek.co.za/platform/telemetry/",
      optOutEnvVars: ["KASITEK_TELEMETRY=0", "DO_NOT_TRACK=1"],
    });
    assert.equal("statePath" in status, false);
    assert.equal("endpoint" in status, false);
    assert.equal("installId" in status, false);

    await instance.setLocalEnabled(false);
    assert.equal((await instance.publicStatus()).reason, "config_disabled");
    await instance.setLocalEnabled(true);
    assert.equal((await instance.publicStatus()).active, true);
  } finally {
    await temp.cleanup();
  }
});
