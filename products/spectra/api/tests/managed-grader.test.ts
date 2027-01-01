import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { as, createTestApp, session } from "./helpers.js";
import { runWorkerOnce } from "../src/worker.js";
import { createManagedGraderProvider } from "../src/managed-grader.js";

const PROVIDER_MODEL = "fixture-judge-model";
const PROVIDER_KEY = "provider-fixture-key";
const RATES = {
  SPECTRA_MANAGED_GRADER_INPUT_MICRO_USD_PER_MILLION: "2000000",
  SPECTRA_MANAGED_GRADER_OUTPUT_MICRO_USD_PER_MILLION: "4000000",
  SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: "2048",
  SPECTRA_MANAGED_GRADER_MAX_OUTPUT_TOKENS: "128",
  SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: "4000",
  SPECTRA_MANAGED_GRADER_TIMEOUT_MS: "5000",
};

type ProviderMode = "ok" | "error" | "missing_usage" | "over_bounds" | "hold";

async function startProviderFixture(initialMode: ProviderMode = "ok") {
  let mode: ProviderMode = initialMode;
  let calls = 0;
  const requests: Array<{
    url: string;
    authorization?: string;
    body: Record<string, unknown>;
  }> = [];
  let releaseHold: (() => void) | undefined;
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const raw = Buffer.concat(chunks).toString("utf8");
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    calls += 1;
    requests.push({
      url: request.url ?? "/",
      authorization: typeof request.headers.authorization === "string" ? request.headers.authorization : undefined,
      body,
    });
    if (mode === "error") {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: { message: "fixture provider failed" } }));
      return;
    }
    if (mode === "hold" && calls === 1) {
      await new Promise<void>((resolve) => {
        releaseHold = resolve;
      });
    }
    const usage =
      mode === "missing_usage"
        ? undefined
        : mode === "over_bounds"
          ? { prompt_tokens: 100, completion_tokens: 999 }
          : { prompt_tokens: 100, completion_tokens: 20 };
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({
      id: `chatcmpl-fixture-${calls}`,
      choices: [{ message: { role: "assistant", content: JSON.stringify({ score: 0.95, label: "pass", reason: "fixture ok" }) } }],
      ...(usage ? { usage } : {}),
    }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    apiUrl: `http://127.0.0.1:${address.port}/v1`,
    requests,
    calls: () => calls,
    setMode(next: ProviderMode) { mode = next; },
    releaseHold() { releaseHold?.(); },
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function managedEnv(apiUrl: string, overrides: Partial<Record<string, string>> = {}) {
  return {
    SPECTRA_MANAGED_GRADER_API_URL: apiUrl,
    SPECTRA_MANAGED_GRADER_API_KEY: PROVIDER_KEY,
    SPECTRA_MANAGED_GRADER_MODEL: PROVIDER_MODEL,
    ...RATES,
    ...overrides,
  };
}

function createFakeBilling(options: {
  access?: string;
  spectraFeature?: boolean;
  dropNextSettleAck?: number;
} = {}) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const reservations = new Map<string, {
    id: string;
    idempotencyKey: string;
    status: "reserved" | "settled" | "released";
    reservedMicroUsd: bigint;
    chargedMicroUsd?: bigint;
  }>();
  const ledger: Array<{ reservationId: string; amountMicroUsd: string; reference: string | null }> = [];
  let balance = 1_000_000n;
  let reserved = 0n;
  let nextId = 0;
  let dropSettleAck = options.dropNextSettleAck ?? 0;
  const client = {
    snapshot: async (tenantId: string, force?: boolean) => {
      calls.push({ method: "snapshot", args: [tenantId, force] });
      return {
        version: 1,
        accountId: "acct_fixture",
        product: "spectra",
        tenantId,
        revision: "1",
        access: options.access ?? "active",
        plan: { key: "kasitek-free", name: "Free", version: 1 },
        subscription: null,
        features: { "feature.spectra.access": options.spectraFeature ?? true },
        limits: {},
        meters: {},
        credits: { balance: balance.toString(), reserved: reserved.toString(), available: (balance - reserved).toString(), currency: "USD", expiringAvailable: balance.toString(), purchasedAvailable: "0", totalAvailable: (balance - reserved).toString() },
        issuedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      };
    },
    reserveCredits: async (input: Record<string, unknown>) => {
      calls.push({ method: "reserveCredits", args: [input] });
      const idempotencyKey = String(input.idempotencyKey);
      const existing = [...reservations.values()].find((entry) => entry.idempotencyKey === idempotencyKey);
      const amount = BigInt(String(input.amountMicroUsd));
      if (existing) {
        return {
          reserved: existing.status === "reserved" || existing.status === "settled",
          replayed: true,
          reservationId: existing.id,
          status: existing.status,
          reservedMicroUsd: existing.reservedMicroUsd.toString(),
          availableMicroUsd: (balance - reserved).toString(),
          requiredMicroUsd: amount.toString(),
          rejectionReason: null,
        };
      }
      if (amount > balance - reserved) {
        return {
          reserved: false,
          replayed: false,
          reservationId: null,
          status: null,
          reservedMicroUsd: "0",
          availableMicroUsd: (balance - reserved).toString(),
          requiredMicroUsd: amount.toString(),
          rejectionReason: "insufficient_balance",
        };
      }
      nextId += 1;
      const id = `res_${nextId}`;
      reservations.set(id, { id, idempotencyKey, status: "reserved", reservedMicroUsd: amount });
      reserved += amount;
      return {
        reserved: true,
        replayed: false,
        reservationId: id,
        status: "reserved",
        reservedMicroUsd: amount.toString(),
        availableMicroUsd: (balance - reserved).toString(),
        requiredMicroUsd: amount.toString(),
        rejectionReason: null,
      };
    },
    settleCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "settleCreditReservation", args: [id, input] });
      const reservation = reservations.get(id);
      if (!reservation) throw new Error("reservation not found");
      if (reservation.status === "released") throw new Error("reservation was released");
      const actual = BigInt(String(input.actualMicroUsd));
      const replayed = reservation.status === "settled";
      if (!replayed) {
        reservation.status = "settled";
        reservation.chargedMicroUsd = actual;
        reserved -= reservation.reservedMicroUsd;
        balance -= actual;
        ledger.push({
          reservationId: id,
          amountMicroUsd: actual.toString(),
          reference: typeof input.reference === "string" ? input.reference : null,
        });
      }
      if (dropSettleAck > 0) {
        dropSettleAck -= 1;
        throw new Error("settlement acknowledgement lost after commit");
      }
      return {
        settled: true,
        replayed,
        reservationId: id,
        status: "settled",
        chargedMicroUsd: (reservation.chargedMicroUsd ?? actual).toString(),
        shortfallMicroUsd: "0",
        balance: balance.toString(),
        ledgerId: `led_${id}`,
      };
    },
    releaseCreditReservation: async (id: string, input: Record<string, unknown>) => {
      calls.push({ method: "releaseCreditReservation", args: [id, input] });
      const reservation = reservations.get(id);
      if (!reservation) throw new Error("reservation not found");
      if (reservation.status === "settled") throw new Error("reservation was already settled");
      const replayed = reservation.status === "released";
      if (!replayed) {
        reservation.status = "released";
        reserved -= reservation.reservedMicroUsd;
      }
      return { released: true, replayed, reservationId: id, status: "released" };
    },
  };
  return {
    client,
    calls,
    ledger,
    balance: () => balance,
    reserved: () => reserved,
  };
}

async function createManagedRun(input: {
  email: string;
  providerApiUrl: string;
  envOverrides?: Partial<Record<string, string>>;
  tasks?: unknown[];
}) {
  const ctx = await createTestApp(managedEnv(input.providerApiUrl, input.envOverrides));
  const { workspaceId } = await session(ctx.app, input.email, "Managed Test");
  const headers = as(input.email, "Managed Test");
  const base = `/api/workspaces/${workspaceId}`;
  const suitePayload = input.tasks ?? [
    {
      id: "case-0",
      title: "Case 0",
      turns: [{ content: "say hello" }],
      graders: [{ type: "llm_rubric", rubric: "The output must be ok.", min: 0.8, label: "managed rubric" }],
      requirementIds: [],
    },
  ];
  const suiteResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/suites`,
    headers,
    payload: { name: "Managed rubric suite", tasks: suitePayload },
  });
  assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
  const suite = suiteResponse.json().suite;
  const targetResponse = await ctx.app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Fixture target", kind: "fixture", config: { variant: "good" } },
  });
  assert.equal(targetResponse.statusCode, 201, targetResponse.body);
  const target = targetResponse.json().target;
  return { ctx, workspaceId, headers, base, suite, target };
}

async function submitRun(input: {
  ctx: Awaited<ReturnType<typeof createTestApp>>;
  base: string;
  headers: Record<string, string>;
  suiteId: string;
  targetId: string;
  payload?: Record<string, unknown>;
}) {
  const response = await input.ctx.app.inject({
    method: "POST",
    url: `${input.base}/runs`,
    headers: input.headers,
    payload: { suiteId: input.suiteId, targetId: input.targetId, ...(input.payload ?? {}) },
  });
  return response;
}

const POLICY = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5000 };

test("route -> worker -> bounded managed rubric provider bills one 15% grader charge and enforces provider request bounds", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling();
  const { ctx, workspaceId, headers, base, suite, target } = await createManagedRun({
    email: "managed-happy@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;

    let executed = 0;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-happy-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) executed += 1;
    assert.equal(executed, 1);

    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify(detail));
    assert.equal(detail.trials.length, 1);
    const trial = detail.trials[0];
    assert.equal(trial.status, "passed", JSON.stringify(trial.grades));
    assert.equal(provider.calls(), 1);
    const providerRequest = provider.requests[0]!;
    assert.equal(providerRequest.url, "/v1/chat/completions");
    assert.equal(providerRequest.authorization, `Bearer ${PROVIDER_KEY}`);
    assert.equal(providerRequest.body.model, PROVIDER_MODEL);
    assert.equal(providerRequest.body.max_tokens, 128);
    assert.equal(providerRequest.body.temperature, 0);
    const messages = providerRequest.body.messages as Array<{ role: string; content: string }>;
    assert.equal(messages[0]!.role, "system");
    assert.match(messages[0]!.content, /strict rubric judge/i);
    assert.match(messages[0]!.content, /The output must be ok\./);
    assert.equal(messages[1]!.role, "user");
    assert.match(messages[1]!.content, /say hello|ok/);

    const reserveCall = billing.calls.find((call) => call.method === "reserveCredits");
    assert.ok(reserveCall);
    assert.equal((reserveCall.args[0] as Record<string, unknown>).amountMicroUsd, "5300");
    const snapshotCall = billing.calls.find((call) => call.method === "snapshot");
    assert.equal((snapshotCall?.args as unknown[])[1], true, "current entitlement must be forced fresh");
    const settles = billing.calls.filter((call) => call.method === "settleCreditReservation");
    assert.equal(settles.length, 1);
    const settleInput = settles[0]!.args[1] as Record<string, unknown>;
    assert.equal(settleInput.actualMicroUsd, "322");
    assert.equal(settleInput.meterKey, "spectra_ai_cost");
    assert.equal(settleInput.reference, `spectra:grader:${run.id}:${trial.id}:primary`);
    assert.equal(billing.ledger.length, 1);
    assert.equal(billing.ledger[0]!.amountMicroUsd, "322");
    assert.equal(detail.run.billedMicroUsd, "322");
    assert.equal(detail.run.reservedBilledMicroUsd, "0");

    const graderBilling = trial.billing.find((entry: any) => entry.operationKind === "grader");
    assert.equal(graderBilling.chargeOwner, "spectra");
    assert.equal(graderBilling.fundingSource, "spectra_managed");
    assert.equal(graderBilling.status, "settled");
    assert.equal(graderBilling.billedMicroUsd, "322");
    assert.equal(graderBilling.actualBaseMicroUsd, "280");
    const targetBilling = trial.billing.find((entry: any) => entry.operationKind === "target");
    assert.equal(targetBilling.chargeOwner, "none");
    assert.equal(targetBilling.fundingSource, "free");

    const operation = await ctx.store.getBillingOperation(`spectra:grader:${run.id}:${trial.id}:primary`);
    assert.equal(operation?.status, "settled");
    assert.equal((operation?.metadata.bounds as Record<string, unknown>).model, PROVIDER_MODEL);
    assert.equal((operation?.metadata.bounds as Record<string, unknown>).maxOutputTokens, 128);
    const persisted = await ctx.store.getWorkflow(workspaceId, "managed_grader_results", operation!.reference);
    assert.equal(persisted?.data.status, "completed");
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("built and missing billing fail closed before the managed provider is called", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-billing-missing@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-billing-missing-worker",
      billing: null,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    });
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.trials[0].status, "error");
    assert.match(detail.trials[0].error ?? "", /billing_unavailable/);
    assert.equal(provider.calls(), 0);
    assert.equal(billing.calls.length, 0);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("revoked current entitlement fails closed before provider dispatch and wallet hold", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling({ access: "none" });
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-entitlement@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-entitlement-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.trials[0].status, "failed");
    const message = String(detail.trials[0].grades?.[0]?.message ?? "");
    assert.match(message, /entitlement_denied/);
    assert.equal(provider.calls(), 0);
    assert.equal(billing.calls.some((call) => call.method === "reserveCredits"), false);
    assert.equal(billing.calls.some((call) => call.method === "snapshot"), true);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("prompt exceeding configured input bound is rejected before provider HTTP or billing", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-prompt-bound@example.com",
    providerApiUrl: provider.apiUrl,
    envOverrides: {
      ...RATES,
      SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: "256",
      SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: "4000",
    },
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-prompt-bound-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    const message = String(detail.trials[0].grades?.[0]?.message ?? "");
    assert.match(message, /managed_grader_input_bound_exceeded/);
    assert.equal(provider.calls(), 0);
    assert.equal(billing.calls.length, 0);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("prompt over configured character limit is rejected before provider HTTP or billing", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-prompt-chars@example.com",
    providerApiUrl: provider.apiUrl,
    envOverrides: {
      ...RATES,
      SPECTRA_MANAGED_GRADER_MAX_PROMPT_CHARS: "300",
      SPECTRA_MANAGED_GRADER_MAX_INPUT_TOKENS: "2048",
    },
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-prompt-chars-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    const message = String(detail.trials[0].grades?.[0]?.message ?? "");
    assert.match(message, /managed_grader_prompt_too_long/);
    assert.equal(provider.calls(), 0);
    assert.equal(billing.calls.length, 0);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("provider HTTP failure is ambiguous: hold retained for reconciliation and no release or blind retry", async () => {
  const provider = await startProviderFixture("error");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-ambiguous@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-ambiguous-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    const trial = detail.trials[0];
    assert.match(String(trial.grades?.[0]?.message ?? ""), /managed_grader_provider_error/);
    assert.equal(provider.calls(), 1);
    const operation = await ctx.store.getBillingOperation(`spectra:grader:${run.id}:${trial.id}:primary`);
    assert.equal(operation?.status, "reconciliation_required");
    assert.equal(operation?.reservedMicroUsd, "5300");
    assert.equal(billing.calls.filter((call) => call.method === "settleCreditReservation").length, 0);
    assert.equal(billing.calls.filter((call) => call.method === "releaseCreditReservation").length, 0);
    assert.equal(billing.reserved(), 5300n);
    assert.equal(detail.run.billedMicroUsd, "0");
    assert.equal(detail.run.reservedBilledMicroUsd, "5300");
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("missing measured usage and over-bound usage retain reconciliation holds instead of settling the ceiling", async () => {
  const provider = await startProviderFixture("missing_usage");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite, target } = await createManagedRun({
    email: "managed-usage@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const firstSubmit = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(firstSubmit.statusCode, 201, firstSubmit.body);
    const firstRun = firstSubmit.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-usage-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const firstDetail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${firstRun.id}`, headers })).json();
    const firstTrial = firstDetail.trials[0];
    const firstOp = await ctx.store.getBillingOperation(`spectra:grader:${firstRun.id}:${firstTrial.id}:primary`);
    assert.equal(firstOp?.status, "reconciliation_required");
    assert.equal(firstOp?.metadata.reconciliationReason, "actual_cost_missing");
    assert.equal(firstOp?.reservedMicroUsd, "5300");
    assert.equal(billing.calls.filter((call) => call.method === "settleCreditReservation").length, 0);
    assert.equal(billing.reserved(), 5300n);
    assert.equal(billing.ledger.length, 0);

    provider.setMode("over_bounds");
    const secondSubmit = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(secondSubmit.statusCode, 201, secondSubmit.body);
    const secondRun = secondSubmit.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-usage-worker-2",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const secondDetail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${secondRun.id}`, headers })).json();
    const secondTrial = secondDetail.trials[0];
    const secondOp = await ctx.store.getBillingOperation(`spectra:grader:${secondRun.id}:${secondTrial.id}:primary`);
    assert.equal(secondOp?.status, "reconciliation_required");
    assert.equal(secondOp?.metadata.reconciliationReason, "provider_usage_exceeds_bounds");
    assert.equal(secondOp?.reservedMicroUsd, "5300");
    assert.equal(billing.calls.filter((call) => call.method === "settleCreditReservation").length, 0);
    assert.equal(billing.ledger.length, 0);
    assert.equal(billing.reserved(), 10_600n);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("durable provider result replays without a second HTTP call after settlement acknowledgement loss", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling({ dropNextSettleAck: 1 });
  const { ctx, workspaceId, base, headers, suite, target } = await createManagedRun({
    email: "managed-durable@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    const claimed = await runWorkerOnce({
      store: ctx.store,
      policy: POLICY,
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-durable-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    });
    assert.equal(claimed, true);
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    const trial = detail.trials[0];
    const reference = `spectra:grader:${run.id}:${trial.id}:primary`;
    const pending = await ctx.store.getBillingOperation(reference);
    assert.equal(pending?.status, "settlement_pending");
    assert.equal(provider.calls(), 1);
    assert.equal(billing.ledger.length, 1);
    assert.equal(billing.ledger[0]!.amountMicroUsd, "322");

    const replayProvider = createManagedGraderProvider({
      config: ctx.config.managedGrader!,
      store: ctx.store,
      billing: billing.client as never,
      markupBps: 1500,
      tenantId: workspaceId,
      workspaceId,
      runId: run.id,
      trialId: trial.id,
      keys: ["primary"],
    });
    const replay = await replayProvider.judge({
      rubric: "The output must be ok.",
      output: "ok",
      transcriptDigest: "fixture-digest",
    });
    assert.equal(replay.score, 0.95);
    assert.equal(provider.calls(), 1, "durable result prevents re-grading");
    const settled = await ctx.store.getBillingOperation(reference);
    assert.equal(settled?.status, "settled");
    assert.equal(billing.ledger.length, 1);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("runtime CLI target reuses the same bounded managed rubric grader and keeps target billing BYOK", async () => {
  const provider = await startProviderFixture("ok");
  const billing = createFakeBilling();
  const { ctx, base, headers, suite } = await createManagedRun({
    email: "managed-runtime@example.com",
    providerApiUrl: provider.apiUrl,
  });
  const dir = await mkdtemp(join(tmpdir(), "spectra-managed-runtime-"));
  const script = join(dir, "fake-codex.mjs");
  await writeFile(script, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("codex-cli 0.179.0"); process.exit(0); }
console.log(JSON.stringify({ type: "final", content: "done" }));
`);
  await chmod(script, 0o755);
  const previous = {
    allowLocal: process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS,
    allowedRuntime: process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS,
  };
  process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS = "true";
  process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS = script;
  try {
    const targetResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: { name: "Local Codex", kind: "codex", config: { command: script, version: "0.179.0", timeoutMs: 10_000 } },
    });
    assert.equal(targetResponse.statusCode, 201, targetResponse.body);
    const target = targetResponse.json().target;
    const submitted = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    while (await runWorkerOnce({
      store: ctx.store,
      policy: { allowHttpTargets: false, allowPrivateTargets: true, timeoutMs: 5000 },
      evidenceStore: ctx.evidenceStore,
      workerId: "managed-runtime-worker",
      billing: billing.client as never,
      markupBps: 1500,
      managedGrader: ctx.config.managedGrader,
    })) { /* drain */ }
    const detail = (await ctx.app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify(detail));
    assert.equal(detail.trials[0].status, "passed", JSON.stringify(detail.trials[0].grades));
    assert.equal(provider.calls(), 1);
    assert.equal(billing.ledger.length, 1);
    assert.equal(billing.ledger[0]!.amountMicroUsd, "322");
    const targetBilling = detail.trials[0].billing.find((entry: any) => entry.operationKind === "target");
    assert.equal(targetBilling.chargeOwner, "none");
    assert.equal(targetBilling.fundingSource, "customer_byok");
    const graderBilling = detail.trials[0].billing.find((entry: any) => entry.operationKind === "grader");
    assert.equal(graderBilling.chargeOwner, "spectra");
    assert.equal(graderBilling.status, "settled");
    assert.equal(graderBilling.billedMicroUsd, "322");
  } finally {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS", previous.allowLocal);
    restore("SPECTRA_ALLOWED_RUNTIME_COMMANDS", previous.allowedRuntime);
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});

test("run route enforces case, concurrency and daily limits before managed worker admission", async () => {
  const provider = await startProviderFixture("ok");
  const { ctx, workspaceId, base, headers, suite, target } = await createManagedRun({
    email: "managed-limits@example.com",
    providerApiUrl: provider.apiUrl,
  });
  try {
    await ctx.store.updateWorkspace(workspaceId, {
      limits: { maxCasesPerRun: 1, maxConcurrentRuns: 1, maxCostUsd: 5, maxRunsPerDay: 1 },
    });
    const twoCaseSuiteResponse = await ctx.app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Two cases",
        cases: [
          { id: "c1", title: "C1", input: "hi", expected: "ok", grader: { type: "equals" } },
          { id: "c2", title: "C2", input: "hi", expected: "ok", grader: { type: "equals" } },
        ],
      },
    });
    assert.equal(twoCaseSuiteResponse.statusCode, 201, twoCaseSuiteResponse.body);
    const tooManyCases = await submitRun({
      ctx,
      base,
      headers,
      suiteId: twoCaseSuiteResponse.json().suite.id,
      targetId: target.id,
    });
    assert.equal(tooManyCases.statusCode, 429);
    assert.match(String(tooManyCases.body), /case limit/i);

    const first = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id });
    assert.equal(first.statusCode, 201, first.body);
    const concurrent = await submitRun({ ctx, base, headers, suiteId: suite.id, targetId: target.id, payload: { idempotencyKey: "second" } });
    assert.equal(concurrent.statusCode, 429);
    assert.match(String(concurrent.body), /concurrency limit|daily run limit/i);
  } finally {
    await ctx.app.close();
    await ctx.store.close();
    await provider.close();
  }
});
