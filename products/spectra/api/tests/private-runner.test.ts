import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { Readable } from "node:stream";
import { loadRunnerStates, pairPrivateRunner, readRunnerPairingToken, runPrivateRunnerOnce } from "../src/private-runner.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

async function drain(store: any, evidenceStore: any) {
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
    // drain managed worker
  }
}

function makeFetch(routes: Record<string, FastifyInstance | ((url: string, init: any) => Response)>) {
  return (async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : String(input.url);
    const target = Object.keys(routes).sort((a, b) => b.length - a.length).find((origin) => url.startsWith(origin));
    if (!target) throw new Error(`No route for ${url}`);
    const handler = routes[target]!;
    if (typeof handler === "function") return handler(url, init);
    const origin = target.replace(/\/+$/, "");
    const path = url.slice(origin.length) || "/";
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(init.headers ?? {})) headers[key.toLowerCase()] = String(value);
    const response = await handler.inject({
      method: (init.method ?? "GET") as any,
      url: path,
      headers,
      ...(init.body !== undefined && init.method !== "GET" ? { payload: String(init.body) } : {}),
    });
    return new Response(response.body, { status: response.statusCode, headers: { "content-type": "application/json" } });
  }) as any;
}

async function workspace(app: FastifyInstance, email: string) {
  const { workspaceId } = await session(app, email, "Runner Test");
  const headers = as(email, "Runner Test");
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

async function createRunner(app: FastifyInstance, base: string, headers: Record<string, string>, body: Record<string, unknown>) {
  const response = await app.inject({ method: "POST", url: `${base}/runners`, headers, payload: body });
  assert.equal(response.statusCode, 201, response.body);
  return response.json() as { runner: any; pairingToken: string; pairingExpiresAt: string; serverId: string };
}

test("private runner matches managed fixture results, never falls back to managed execution, and isolates evidence", async () => {
  const a = await createTestApp({}, {});
  const b = await createTestApp({}, {});
  const originA = "https://spectra-a.test";
  const fetchA = makeFetch({ [originA]: a.app });
  const ownerA = await workspace(a.app, "runner-a@example.com");
  const ownerB = await workspace(b.app, "runner-b@example.com");

  const suite = (await a.app.inject({ method: "GET", url: `${ownerA.base}/suites`, headers: ownerA.headers })).json().suites[0];
  const targets = (await a.app.inject({ method: "GET", url: `${ownerA.base}/targets`, headers: ownerA.headers })).json().targets as any[];
  const brokenId = targets.find((target) => target.config.variant === "broken").id;
  const goodId = targets.find((target) => target.config.variant === "good").id;

  const runner = await createRunner(a.app, ownerA.base, ownerA.headers, { id: "private-runner-1", name: "Laptop runner" });
  assert.equal(runner.runner.status, "pending");
  assert.ok(Date.parse(runner.pairingExpiresAt) > Date.now());
  const grantTtl = Date.parse(runner.pairingExpiresAt) - Date.now();
  assert.ok(grantTtl > 250_000 && grantTtl <= 300_000 + 1000, "pairing token defaults to 300s (5 min) TTL");

  const dataDir = await mkdtemp(join(tmpdir(), "spectra-runner-"));
  const state = await pairPrivateRunner({ serverUrl: originA, dataDir, pairingToken: runner.pairingToken, fetchImpl: fetchA, name: "Laptop runner" });
  assert.equal(state.runnerId, "private-runner-1");
  assert.equal(state.workspaceId, ownerA.workspaceId);
  assert.ok(Date.parse(state.grantExpiresAt) - Date.now() <= 900_000 + 1000, "runner grant is short-lived");
  assert.equal((await loadRunnerStates(dataDir)).servers[state.serverId]?.runnerId, "private-runner-1");

  // Pairing tokens are single-use.
  const replay = await a.app.inject({ method: "POST", url: "/api/runners/register", payload: { pairingToken: runner.pairingToken } });
  assert.equal(replay.statusCode, 401);

  // Only a principal with run permission can submit and assign a private run.
  const submitted = await a.app.inject({
    method: "POST",
    url: `${ownerA.base}/runs`,
    headers: ownerA.headers,
    payload: { suiteId: suite.id, targetId: brokenId, runnerId: "private-runner-1" },
  });
  assert.equal(submitted.statusCode, 201);
  const privateRun = submitted.json().run;
  assert.equal(privateRun.executionMode, "private");
  assert.equal(privateRun.privateRunnerId, "private-runner-1");

  // A managed worker must not claim a private run even while its runner is offline.
  const managedClaim = await runWorkerOnce({ store: a.store, policy, evidenceStore: a.evidenceStore, workerId: "managed-1" });
  assert.equal(managedClaim, false);
  const stillQueued = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${privateRun.id}`, headers: ownerA.headers })).json();
  assert.equal(stillQueued.run.status, "queued");
  assert.equal(stillQueued.trials.every((trial: any) => trial.status === "queued"), true);

  // Outbound polling executes the run locally through the canonical engine.
  let processed = 0;
  for (let index = 0; index < 5; index += 1) {
    const result = await runPrivateRunnerOnce({ serverUrl: originA, dataDir, fetchImpl: fetchA, policy: { ...policy, allowHttpTargets: true }, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
    if (result.processed) processed += 1;
    if (processed === suite.cases.length) break;
  }
  assert.equal(processed, suite.cases.length);
  const privateDetail = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${privateRun.id}`, headers: ownerA.headers })).json();
  assert.equal(privateDetail.run.status, "completed");
  assert.equal(privateDetail.trials.length, suite.cases.length);
  assert.ok(privateDetail.trials.every((trial: any) => trial.canonical?.trialFingerprint));
  assert.ok(privateDetail.trials.every((trial: any) => trial.workerId === "runner:private-runner-1"));

  // Managed run of the identical fixture target for parity.
  const managedRun = (await a.app.inject({ method: "POST", url: `${ownerA.base}/runs`, headers: ownerA.headers, payload: { suiteId: suite.id, targetId: brokenId } })).json().run;
  assert.equal(managedRun.executionMode, "managed");
  await drain(a.store, a.evidenceStore);
  const managedDetail = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${managedRun.id}`, headers: ownerA.headers })).json();
  assert.equal(managedDetail.run.status, "completed");
  const byCase = (trials: any[]) => [...trials].sort((x, y) => x.position - y.position).map((trial) => ({
    caseId: trial.caseId,
    status: trial.status,
    passed: trial.passed,
    actual: trial.actual,
    fingerprint: trial.canonical.trialFingerprint,
    verdict: trial.canonical.verdict,
  }));
  assert.deepEqual(byCase(privateDetail.trials), byCase(managedDetail.trials));
  assert.equal(privateDetail.run.passedCases, managedDetail.run.passedCases);

  // Evidence keeps private runner provenance and remains workspace isolated.
  const privateEvidence = await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${privateRun.id}/evidence`, headers: ownerA.headers });
  assert.equal(privateEvidence.statusCode, 200);
  const privateDoc = privateEvidence.json();
  assert.equal(privateDoc.schemaVersion, "spectra.evidence.v1");
  assert.equal(privateDoc.run.privateRunnerId, "private-runner-1");
  assert.equal(privateDoc.run.executionMode, "private");
  const crossTenantEvidence = await b.app.inject({ method: "GET", url: `${ownerB.base}/runs/${privateRun.id}/evidence`, headers: ownerB.headers });
  assert.equal(crossTenantEvidence.statusCode, 404);
  const crossTenantRunner = await b.app.inject({ method: "GET", url: `${ownerB.base}/runners`, headers: ownerB.headers });
  assert.deepEqual(crossTenantRunner.json().runners, []);
  // The artifact lives only under workspace A's artifact directory.
  const artifactsA = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${privateRun.id}/artifacts`, headers: ownerA.headers })).json().artifacts;
  assert.ok(artifactsA.length >= 1);
  const artifactsB = (await b.app.inject({ method: "GET", url: `${ownerB.base}/runs`, headers: ownerB.headers })).json().runs;
  assert.deepEqual(artifactsB, []);

  // Revocation invalidates the grant immediately.
  const revoked = await a.app.inject({ method: "POST", url: `${ownerA.base}/runners/private-runner-1/revoke`, headers: ownerA.headers, payload: { reason: "laptop retired" } });
  assert.equal(revoked.json().runner.status, "revoked");
  const afterRevoke = await a.app.inject({ method: "POST", url: "/api/runners/poll", headers: { authorization: `Bearer ${state.grantToken}` }, payload: { runnerId: "private-runner-1" } });
  assert.equal(afterRevoke.statusCode, 401);
  const newPairing = await a.app.inject({ method: "POST", url: `${ownerA.base}/runners/private-runner-1/pairing-token`, headers: ownerA.headers, payload: {} });
  assert.equal(newPairing.statusCode, 409);
  void goodId;
});

test("private runner keeps target credentials local and never sends workspace secrets", async () => {
  const a = await createTestApp({}, {});
  const originA = "https://spectra-secret.test";
  const owner = await workspace(a.app, "runner-secret@example.com");
  const suite = (await a.app.inject({ method: "GET", url: `${owner.base}/suites`, headers: owner.headers })).json().suites[0];

  // A hosted workspace secret exists under the same name as the local credential.
  await a.app.inject({ method: "PUT", url: `${owner.base}/secrets`, headers: owner.headers, payload: { name: "agent-token", value: "hosted-secret-never-sent-to-runner" } });
  const targetResponse = await a.app.inject({
    method: "POST",
    url: `${owner.base}/targets`,
    headers: owner.headers,
    payload: { name: "Local credential agent", kind: "http-json", config: { url: "https://agent.example.test/run", secretRef: "agent-token", outputPath: "output", timeoutMs: 1000 } },
  });
  assert.equal(targetResponse.statusCode, 201, targetResponse.body);
  const targetId = targetResponse.json().target.id;

  const runner = await createRunner(a.app, owner.base, owner.headers, { id: "cred-runner" });
  const dataDir = await mkdtemp(join(tmpdir(), "spectra-runner-cred-"));
  const capturedRequests: string[] = [];
  const targetAuthorizations: string[] = [];
  const agentHandler = (url: string, init: any) => {
    targetAuthorizations.push(String(init.headers?.authorization ?? ""));
    const body = JSON.parse(String(init.body ?? "{}"));
    const input = String(body.input ?? body.prompt ?? JSON.stringify(body));
    capturedRequests.push(`${url} ${String(init.body ?? "")}`);
    let output = "Hello! How can I help?";
    if (input.includes("open")) output = "We are open Monday to Friday.";
    else if (input.includes("refund")) output = "Refunds are available within 30 days.";
    return new Response(JSON.stringify({ output }), { status: 200, headers: { "content-type": "application/json" } });
  };
  let pollBody = "";
  const baseFetch = makeFetch({ [originA]: a.app, "https://agent.example.test": agentHandler });
  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = String(input);
    if (url === `${originA}/api/runners/poll`) pollBody = String(init.body ?? "");
    return baseFetch(input, init);
  }) as any;

  await pairPrivateRunner({ serverUrl: originA, dataDir, pairingToken: runner.pairingToken, fetchImpl, name: "Credential runner" });

  // Hosted secret is not needed or resolved by the server for private runs.
  await a.app.inject({ method: "DELETE", url: `${owner.base}/secrets/agent-token`, headers: owner.headers });
  const run = (await a.app.inject({ method: "POST", url: `${owner.base}/runs`, headers: owner.headers, payload: { suiteId: suite.id, targetId, runnerId: "cred-runner" } })).json().run;

  let processed = 0;
  for (let index = 0; index < 6; index += 1) {
    const result = await runPrivateRunnerOnce({
      serverUrl: originA,
      dataDir,
      fetchImpl,
      policy: { ...policy, allowHttpTargets: true },
      lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }],
      env: { SPECTRA_RUNNER_SECRET_AGENT_TOKEN: "local-runner-only-secret" },
    });
    if (result.processed) processed += 1;
    if (processed === suite.cases.length) break;
  }
  assert.equal(processed, suite.cases.length);
  assert.ok(targetAuthorizations.length >= suite.cases.length);
  assert.ok(targetAuthorizations.every((header) => header === "Bearer local-runner-only-secret"));
  assert.equal(capturedRequests.some((entry) => entry.includes("hosted-secret-never-sent-to-runner")), false);
  const detail = (await a.app.inject({ method: "GET", url: `${owner.base}/runs/${run.id}`, headers: owner.headers })).json();
  assert.equal(detail.run.status, "completed");
  assert.equal(detail.run.passedCases, suite.cases.length);
  assert.equal(pollBody.includes("hosted-secret-never-sent-to-runner"), false);

  // Without a local credential the runner reports an honest error, never asking the host for secrets.
  const errorRunner = await createRunner(a.app, owner.base, owner.headers, { id: "no-cred-runner" });
  const errorDir = await mkdtemp(join(tmpdir(), "spectra-runner-nocred-"));
  const errorFetch = makeFetch({ [originA]: a.app });
  await pairPrivateRunner({ serverUrl: originA, dataDir: errorDir, pairingToken: errorRunner.pairingToken, fetchImpl: errorFetch });
  const errorRun = (await a.app.inject({ method: "POST", url: `${owner.base}/runs`, headers: owner.headers, payload: { suiteId: suite.id, targetId, runnerId: "no-cred-runner" } })).json().run;
  const firstJob = await runPrivateRunnerOnce({ serverUrl: originA, dataDir: errorDir, fetchImpl: errorFetch, policy: { ...policy, allowHttpTargets: true }, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }], env: {} });
  assert.equal(firstJob.processed, true);
  for (let index = 0; index < 3; index += 1) await runPrivateRunnerOnce({ serverUrl: originA, dataDir: errorDir, fetchImpl: errorFetch, policy: { ...policy, allowHttpTargets: true }, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }], env: {} });
  const errorDetail = (await a.app.inject({ method: "GET", url: `${owner.base}/runs/${errorRun.id}`, headers: owner.headers })).json();
  assert.equal(errorDetail.run.status, "failed");
  assert.ok(errorDetail.trials.every((trial: any) => trial.status === "error" && /secret_unavailable/.test(String(trial.error))));
  assert.equal(JSON.stringify(errorDetail).includes("local-runner-only-secret"), false);
});

test("offline recovery, grant revocation, mid-run runner switch and isolated servers with overlapping ids", async () => {
  const a = await createTestApp({}, {});
  const b = await createTestApp({}, {});
  const originA = "https://isolated-a.test";
  const originB = "https://isolated-b.test";
  const baseFetchA = makeFetch({ [originA]: a.app });
  const baseFetchB = makeFetch({ [originB]: b.app });
  const ownerA = await workspace(a.app, "switch-a@example.com");
  const ownerB = await workspace(b.app, "switch-b@example.com");
  const suiteA = (await a.app.inject({ method: "GET", url: `${ownerA.base}/suites`, headers: ownerA.headers })).json().suites[0];
  const suiteB = (await b.app.inject({ method: "GET", url: `${ownerB.base}/suites`, headers: ownerB.headers })).json().suites[0];
  const targetA = (await a.app.inject({ method: "GET", url: `${ownerA.base}/targets`, headers: ownerA.headers })).json().targets.find((target: any) => target.config.variant === "good");
  const targetB = (await b.app.inject({ method: "GET", url: `${ownerB.base}/targets`, headers: ownerB.headers })).json().targets.find((target: any) => target.config.variant === "good");

  // Two isolated servers use the same runner id and the same worker state directory.
  const dataDir = await mkdtemp(join(tmpdir(), "spectra-runner-shared-"));
  const runnerA = await createRunner(a.app, ownerA.base, ownerA.headers, { id: "shared", name: "Server A runner" });
  const runnerB = await createRunner(b.app, ownerB.base, ownerB.headers, { id: "shared", name: "Server B runner" });
  const stateA = await pairPrivateRunner({ serverUrl: originA, dataDir, pairingToken: runnerA.pairingToken, fetchImpl: baseFetchA });
  const stateB = await pairPrivateRunner({ serverUrl: originB, dataDir, pairingToken: runnerB.pairingToken, fetchImpl: baseFetchB });
  assert.notEqual(stateA.serverId, stateB.serverId);
  const states = await loadRunnerStates(dataDir);
  assert.equal(Object.keys(states.servers).length, 2);
  assert.equal(states.servers[stateA.serverId]?.runnerId, "shared");
  assert.equal(states.servers[stateB.serverId]?.runnerId, "shared");

  // Tokens are bound to their server identity.
  const crossed = await b.app.inject({ method: "POST", url: "/api/runners/poll", headers: { authorization: `Bearer ${stateA.grantToken}` }, payload: { runnerId: "shared" } });
  assert.equal(crossed.statusCode, 401);

  // Offline recovery: result upload fails transiently, is persisted, then flushed on reconnect.
  const runA = (await a.app.inject({ method: "POST", url: `${ownerA.base}/runs`, headers: ownerA.headers, payload: { suiteId: suiteA.id, targetId: targetA.id, runnerId: "shared" } })).json().run;
  const runB = (await b.app.inject({ method: "POST", url: `${ownerB.base}/runs`, headers: ownerB.headers, payload: { suiteId: suiteB.id, targetId: targetB.id, runnerId: "shared" } })).json().run;
  let failedUploads = 0;
  const flakyFetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    if (url.startsWith(originA) && url.includes("/api/runners/jobs/") && url.endsWith("/result") && failedUploads < 1) {
      failedUploads += 1;
      throw new Error("network offline");
    }
    return baseFetchA(input, init);
  }) as any;
  const offline = await runPrivateRunnerOnce({ serverUrl: originA, dataDir, fetchImpl: flakyFetch, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
  assert.equal(offline.processed, false);
  assert.equal(offline.pending, true);
  assert.ok(offline.trialId);
  const persisted = (await loadRunnerStates(dataDir)).servers[stateA.serverId]!;
  assert.equal(persisted.pendingResults.length, 1);
  assert.equal(persisted.pendingResults[0]!.trialId, offline.trialId);
  assert.equal((await loadRunnerStates(dataDir)).servers[stateB.serverId]!.pendingResults.length, 0);

  // Reconnect flushes the pending result and picks up the next job.
  const reconnected = await runPrivateRunnerOnce({ serverUrl: originA, dataDir, fetchImpl: baseFetchA, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
  assert.equal(reconnected.flushed, 1);
  assert.equal(reconnected.processed, true);
  // B's runner state and server are untouched by A's recovery.
  const detailBAfter = (await b.app.inject({ method: "GET", url: `${ownerB.base}/runs/${runB.id}`, headers: ownerB.headers })).json();
  assert.equal(detailBAfter.run.status, "queued");

  // Finish run A's remaining job and verify no duplicates.
  for (let index = 0; index < 3; index += 1) {
    const result = await runPrivateRunnerOnce({ serverUrl: originA, dataDir, fetchImpl: baseFetchA, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
    if (result.processed) break;
  }
  const detailA = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${runA.id}`, headers: ownerA.headers })).json();
  assert.equal(detailA.run.status, "completed");
  assert.equal(detailA.trials.length, suiteA.cases.length);
  assert.equal(detailA.trials.filter((trial: any) => trial.canonical?.trialFingerprint).length, suiteA.cases.length);
  assert.equal((await loadRunnerStates(dataDir)).servers[stateA.serverId]!.pendingResults.length, 0);

  // Server B's run is completed only by B's runner; A's runner never sees it.
  let bProcessed = 0;
  for (let index = 0; index < 6; index += 1) {
    const result = await runPrivateRunnerOnce({ serverUrl: originB, dataDir, fetchImpl: baseFetchB, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
    if (result.processed) bProcessed += 1;
    if (bProcessed === suiteB.cases.length) break;
  }
  assert.equal(bProcessed, suiteB.cases.length);
  const detailB = (await b.app.inject({ method: "GET", url: `${ownerB.base}/runs/${runB.id}`, headers: ownerB.headers })).json();
  assert.equal(detailB.run.status, "completed");
  const evidenceB = (await b.app.inject({ method: "GET", url: `${ownerB.base}/runs/${runB.id}/evidence`, headers: ownerB.headers })).json();
  assert.equal(evidenceB.run.id, runB.id);
  assert.equal(JSON.stringify(evidenceB).includes(runA.id), false);

  // Mid-run switch: runner "shared" claims the first trial, ownership moves to a second runner for the rest.
  const runner2 = await createRunner(a.app, ownerA.base, ownerA.headers, { id: "second", name: "Second runner" });
  const dataDir2 = await mkdtemp(join(tmpdir(), "spectra-runner-second-"));
  const secondState = await pairPrivateRunner({ serverUrl: originA, dataDir: dataDir2, pairingToken: runner2.pairingToken, fetchImpl: baseFetchA });
  const switchRun = (await a.app.inject({ method: "POST", url: `${ownerA.base}/runs`, headers: ownerA.headers, payload: { suiteId: suiteA.id, targetId: targetA.id, runnerId: "shared" } })).json().run;
  const firstPoll = await a.app.inject({ method: "POST", url: "/api/runners/poll", headers: { authorization: `Bearer ${stateA.grantToken}` }, payload: { runnerId: "shared" } });
  assert.equal(firstPoll.statusCode, 200);
  const firstJob = firstPoll.json().job;
  assert.ok(firstJob?.trialId);
  // A stale lease is still held by the first runner; switch ownership for remaining queued trials.
  const switched = await a.app.inject({ method: "POST", url: `${ownerA.base}/runs/${switchRun.id}/runner`, headers: ownerA.headers, payload: { runnerId: "second" } });
  assert.equal(switched.statusCode, 200);
  assert.equal(switched.json().run.privateRunnerId, "second");
  let secondProcessed = 0;
  for (let index = 0; index < 6; index += 1) {
    const result = await runPrivateRunnerOnce({ serverUrl: originA, dataDir: dataDir2, fetchImpl: baseFetchA, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
    if (result.processed) secondProcessed += 1;
    if (secondProcessed === suiteA.cases.length - 1) break;
  }
  assert.equal(secondProcessed, suiteA.cases.length - 1);
  // The first runner's in-flight result is still accepted under its own lease.
  assert.ok(firstJob.input);
  const workerResult = await a.app.inject({
    method: "POST",
    url: `/api/runners/jobs/${firstJob.trialId}/result`,
    headers: { authorization: `Bearer ${stateA.grantToken}` },
    payload: { runId: switchRun.id, actual: firstJob.expected },
  });
  assert.equal(workerResult.statusCode, 200, workerResult.body);
  assert.equal(workerResult.json().trial.workerId, "runner:shared");
  const switchDetail = (await a.app.inject({ method: "GET", url: `${ownerA.base}/runs/${switchRun.id}`, headers: ownerA.headers })).json();
  assert.equal(switchDetail.run.status, "completed");
  assert.equal(switchDetail.trials.length, suiteA.cases.length);
  assert.equal(switchDetail.trials.find((trial: any) => trial.id === firstJob.trialId).workerId, "runner:shared");
  assert.ok(switchDetail.trials.filter((trial: any) => trial.id !== firstJob.trialId).every((trial: any) => trial.workerId === "runner:second"));
  assert.equal(secondState.runnerId, "second");
});

test("runner result uploads reject forged fingerprints and cross-run trials", async () => {
  const a = await createTestApp({}, {});
  const origin = "https://spectra-forge.test";
  const fetchImpl = makeFetch({ [origin]: a.app });
  const owner = await workspace(a.app, "runner-forge@example.com");
  const suite = (await a.app.inject({ method: "GET", url: `${owner.base}/suites`, headers: owner.headers })).json().suites[0];
  const target = (await a.app.inject({ method: "GET", url: `${owner.base}/targets`, headers: owner.headers })).json().targets.find((item: any) => item.config.variant === "good");
  const runner = await createRunner(a.app, owner.base, owner.headers, { id: "forge-runner" });
  const dataDir = await mkdtemp(join(tmpdir(), "spectra-runner-forge-"));
  const state = await pairPrivateRunner({ serverUrl: origin, dataDir, pairingToken: runner.pairingToken, fetchImpl });
  const run = (await a.app.inject({ method: "POST", url: `${owner.base}/runs`, headers: owner.headers, payload: { suiteId: suite.id, targetId: target.id, runnerId: "forge-runner" } })).json().run;
  const poll = await a.app.inject({ method: "POST", url: "/api/runners/poll", headers: { authorization: `Bearer ${state.grantToken}` }, payload: { runnerId: "forge-runner" } });
  const job = poll.json().job;
  assert.ok(job?.trialId);
  const forged = await a.app.inject({
    method: "POST",
    url: `/api/runners/jobs/${job.trialId}/result`,
    headers: { authorization: `Bearer ${state.grantToken}` },
    payload: { runId: run.id, actual: job.expected, canonicalFingerprint: "0".repeat(64) },
  });
  assert.equal(forged.statusCode, 409);
  assert.equal(forged.json().error.code, "RUNNER_FINGERPRINT_MISMATCH");
  // Wrong run association is rejected.
  const otherRun = (await a.app.inject({ method: "POST", url: `${owner.base}/runs`, headers: owner.headers, payload: { suiteId: suite.id, targetId: target.id } })).json().run;
  const mismatched = await a.app.inject({
    method: "POST",
    url: `/api/runners/jobs/${job.trialId}/result`,
    headers: { authorization: `Bearer ${state.grantToken}` },
    payload: { runId: otherRun.id, actual: job.expected },
  });
  assert.equal(mismatched.statusCode, 404);
});

test("partial private run loses remaining trials after disconnect/revoke without managed fallback and can be reassigned", async () => {
  const a = await createTestApp({}, {});
  const origin = "https://partial-private.test";
  const fetchImpl = makeFetch({ [origin]: a.app });
  const owner = await workspace(a.app, "partial@example.com");
  const suite = (await a.app.inject({ method: "GET", url: `${owner.base}/suites`, headers: owner.headers })).json().suites[0];
  const targets = (await a.app.inject({ method: "GET", url: `${owner.base}/targets`, headers: owner.headers })).json().targets as any[];
  const goodId = targets.find((target) => target.config.variant === "good").id;
  const runnerA = await createRunner(a.app, owner.base, owner.headers, { id: "partial-a", name: "Partial runner A" });
  const dataDirA = await mkdtemp(join(tmpdir(), "spectra-runner-partial-a-"));
  const stateA = await pairPrivateRunner({ serverUrl: origin, dataDir: dataDirA, pairingToken: runnerA.pairingToken, fetchImpl });
  const run = (await a.app.inject({ method: "POST", url: `${owner.base}/runs`, headers: owner.headers, payload: { suiteId: suite.id, targetId: goodId, runnerId: "partial-a" } })).json().run;
  assert.equal(run.executionMode, "private");

  // Runner A claims and uploads only the first trial, then disconnects before revoke.
  const first = await runPrivateRunnerOnce({ serverUrl: origin, dataDir: dataDirA, fetchImpl, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
  assert.equal(first.processed, true);
  const partial = (await a.app.inject({ method: "GET", url: `${owner.base}/runs/${run.id}`, headers: owner.headers })).json();
  assert.equal(partial.run.status === "completed", false);
  assert.equal(partial.trials.filter((trial: any) => trial.status === "passed").length, 1);
  assert.equal(partial.trials.filter((trial: any) => trial.status === "queued").length, suite.cases.length - 1);

  // Job inspection reports outbound inputs vs returned results explicitly.
  const jobsA = (await a.app.inject({ method: "GET", url: `${owner.base}/runners/partial-a/jobs`, headers: owner.headers })).json().jobs as any[];
  const returnedJob = jobsA.find((job) => job.status === "passed");
  assert.ok(returnedJob);
  assert.equal(typeof returnedJob.outbound.input, "string");
  assert.equal(typeof returnedJob.outbound.expected, "string");
  assert.equal(returnedJob.outbound.credentialMode, "none");
  assert.equal(returnedJob.returned.passed, true);
  assert.equal(typeof returnedJob.returned.actual, "string");
  assert.match(returnedJob.returned.canonicalFingerprint, /^[a-f0-9]{64}$/);
  assert.ok(jobsA.filter((job) => job.status === "queued").every((job) => job.returned === null));

  // No managed worker can pick up the remaining private trials while offline.
  assert.equal(await runWorkerOnce({ store: a.store, policy, evidenceStore: a.evidenceStore, workerId: "managed-fallback" }), false);
  const afterNoFallback = (await a.app.inject({ method: "GET", url: `${owner.base}/runs/${run.id}`, headers: owner.headers })).json();
  assert.equal(afterNoFallback.trials.filter((trial: any) => trial.status === "queued").length, suite.cases.length - 1);

  // Revocation immediately rejects polls and further result uploads from the old grant.
  const revoked = await a.app.inject({ method: "POST", url: `${owner.base}/runners/partial-a/revoke`, headers: owner.headers, payload: { reason: "Disconnected mid-run" } });
  assert.equal(revoked.json().runner.status, "revoked");
  const rejectedPoll = await a.app.inject({ method: "POST", url: "/api/runners/poll", headers: { authorization: `Bearer ${stateA.grantToken}` }, payload: { runnerId: "partial-a" } });
  assert.equal(rejectedPoll.statusCode, 401);
  const queuedTrial = afterNoFallback.trials.find((trial: any) => trial.status === "queued");
  const rejectedResult = await a.app.inject({
    method: "POST",
    url: `/api/runners/jobs/${queuedTrial.id}/result`,
    headers: { authorization: `Bearer ${stateA.grantToken}` },
    payload: { runId: run.id, actual: queuedTrial.expected },
  });
  assert.equal(rejectedResult.statusCode, 401);
  assert.equal((await a.app.inject({ method: "POST", url: `${owner.base}/runs/${run.id}/runner`, headers: owner.headers, payload: { runnerId: "partial-a" } })).statusCode, 409);
  assert.equal(await runWorkerOnce({ store: a.store, policy, evidenceStore: a.evidenceStore, workerId: "managed-fallback-2" }), false);

  // A newly paired runner can take over the queued remainder; the earlier result is retained.
  const runnerB = await createRunner(a.app, owner.base, owner.headers, { id: "partial-b", name: "Partial runner B" });
  const dataDirB = await mkdtemp(join(tmpdir(), "spectra-runner-partial-b-"));
  await pairPrivateRunner({ serverUrl: origin, dataDir: dataDirB, pairingToken: runnerB.pairingToken, fetchImpl });
  const reassigned = await a.app.inject({ method: "POST", url: `${owner.base}/runs/${run.id}/runner`, headers: owner.headers, payload: { runnerId: "partial-b" } });
  assert.equal(reassigned.statusCode, 200);
  assert.equal(reassigned.json().run.privateRunnerId, "partial-b");
  let processed = 0;
  for (let index = 0; index < 6; index += 1) {
    const result = await runPrivateRunnerOnce({ serverUrl: origin, dataDir: dataDirB, fetchImpl, policy, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
    if (result.processed) processed += 1;
    if (processed === suite.cases.length - 1) break;
  }
  assert.equal(processed, suite.cases.length - 1);
  const completed = (await a.app.inject({ method: "GET", url: `${owner.base}/runs/${run.id}`, headers: owner.headers })).json();
  assert.equal(completed.run.status, "completed");
  assert.equal(completed.trials.length, suite.cases.length);
  const firstTrialId = returnedJob.trialId;
  assert.equal(completed.trials.find((trial: any) => trial.id === firstTrialId).workerId, "runner:partial-a");
  assert.ok(completed.trials.filter((trial: any) => trial.id !== firstTrialId).every((trial: any) => trial.workerId === "runner:partial-b"));
});

test("private runner bounds pairing TTL to 300s, consumes token atomically once, and reads env/stdin tokens without logging", async () => {
  const a = await createTestApp({}, {});
  const origin = "https://spectra-runner-enroll.test";
  const fetchImpl = makeFetch({ [origin]: a.app });
  const owner = await workspace(a.app, "runner-ttl@example.com");

  // Requesting a larger TTL is clamped to 300s.
  const runner = await createRunner(a.app, owner.base, owner.headers, {
    id: "ttl-runner",
    pairingTtlSeconds: 3600,
  });
  const ttlMs = Date.parse(runner.pairingExpiresAt) - Date.now();
  assert.ok(ttlMs > 250_000 && ttlMs <= 300_000 + 1000, "pairing TTL is clamped to 300s max");

  // Concurrent registration attempts with the same token allow exactly one winner.
  const [r1, r2] = await Promise.all([
    a.app.inject({ method: "POST", url: "/api/runners/register", payload: { pairingToken: runner.pairingToken, name: "Winner" } }),
    a.app.inject({ method: "POST", url: "/api/runners/register", payload: { pairingToken: runner.pairingToken, name: "Competing" } }),
  ]);
  const statuses = [r1.statusCode, r2.statusCode].sort((x, y) => x - y);
  assert.deepEqual(statuses, [200, 401]);

  // Reading pairing token via env var works cleanly.
  const envRunner = await createRunner(a.app, owner.base, owner.headers, { id: "env-runner" });
  const envToken = await readRunnerPairingToken({ env: { SPECTRA_RUNNER_PAIRING_TOKEN: `  ${envRunner.pairingToken}\n` } });
  assert.equal(envToken, envRunner.pairingToken);
  const envDir = await mkdtemp(join(tmpdir(), "spectra-runner-env-"));
  const envState = await pairPrivateRunner({
    serverUrl: origin,
    dataDir: envDir,
    env: { SPECTRA_RUNNER_PAIRING_TOKEN: envRunner.pairingToken },
    fetchImpl,
  });
  assert.equal(envState.runnerId, "env-runner");

  // Reading pairing token via stdin (--token-stdin) works cleanly.
  const stdinRunner = await createRunner(a.app, owner.base, owner.headers, { id: "stdin-runner" });
  const stdinToken = await readRunnerPairingToken({
    tokenStdin: true,
    env: {},
    stdin: Readable.from([`${stdinRunner.pairingToken}\n`]),
  });
  assert.equal(stdinToken, stdinRunner.pairingToken);
  const stdinDir = await mkdtemp(join(tmpdir(), "spectra-runner-stdin-"));
  const stdinState = await pairPrivateRunner({
    serverUrl: origin,
    dataDir: stdinDir,
    tokenStdin: true,
    env: {},
    stdin: Readable.from([`${stdinRunner.pairingToken}\n`]),
    fetchImpl,
  });
  assert.equal(stdinState.runnerId, "stdin-runner");

  // Error messages never echo the pairing token.
  await assert.rejects(
    () =>
      pairPrivateRunner({
        serverUrl: origin,
        env: { SPECTRA_RUNNER_PAIRING_TOKEN: stdinRunner.pairingToken },
        fetchImpl,
      }),
    (err: unknown) => {
      assert.ok(err instanceof Error);
      assert.equal(err.message.includes(stdinRunner.pairingToken), false);
      return true;
    },
  );
  await a.app.close();
});
