import test from "node:test";
import assert from "node:assert/strict";
import { FileEvidenceStore } from "../src/evidence.js";
import { runWorkerOnce, startWorkerLoop } from "../src/worker.js";
import { decodeSecretKey } from "../src/config.js";
import { as, createTestApp, seedTestCatalog, session, TEST_ORY_ISSUER, TEST_SECRET_KEY } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

test("first login provisions an empty personal workspace isolated per identity", async () => {
  const { app, store } = await createTestApp();
  const { body, workspaceId } = await session(app, "first@example.com", "First User");
  assert.equal(body.workspaces.length, 1);
  assert.equal(body.workspaces[0].role, "owner");
  assert.equal(body.workspaces[0].kind, "personal");

  const suites = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers: as("first@example.com") });
  assert.equal(suites.statusCode, 200);
  const suiteList = suites.json().suites as any[];
  assert.equal(suiteList.length, 0);

  const targets = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers: as("first@example.com") });
  const targetList = targets.json().targets as any[];
  assert.equal(targetList.length, 0);

  // A second session for the same identity resolves the same personal workspace.
  const again = await session(app, "first@example.com", "First User");
  assert.equal(again.workspaceId, workspaceId);
  assert.equal((await store.listWorkspaces(again.body.account.id)).length, 1);

  // A different identity gets an isolated workspace and catalog.
  const other = await session(app, "second@example.com", "Second User");
  assert.notEqual(other.workspaceId, workspaceId);
  const blocked = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/suites`,
    headers: as("second@example.com"),
  });
  assert.equal(blocked.statusCode, 404);
  void app.close();
});

test("sample run, baseline promotion, broken variant comparison and evidence export", async () => {
  const { app, store, config, evidenceStore } = await createTestApp();
  const { workspaceId } = await session(app, "owner@example.com");
  const headers = as("owner@example.com");
  const { suites, targets } = await seedTestCatalog(app, workspaceId, headers);
  const suiteId = suites[0].id;
  const goodId = targets.find((t) => t.config.variant === "good").id;
  const brokenId = targets.find((t) => t.config.variant === "broken").id;

  const submitted = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/runs`,
    headers,
    payload: { suiteId, targetId: goodId },
  });
  assert.equal(submitted.statusCode, 201);
  const goodRun = submitted.json().run;
  assert.equal(goodRun.status, "queued");
  assert.equal(goodRun.totalCases, 3);
  assert.equal(goodRun.baselineRunId, null);

  const workerOptions = { store, policy, evidenceStore };
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const goodDetail = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRun.id}`, headers })).json();
  assert.equal(goodDetail.run.status, "completed");
  assert.equal(goodDetail.run.passedCases, 3);
  assert.equal(goodDetail.run.passRate, 1);
  assert.equal(goodDetail.trials.length, 3);
  assert.ok(goodDetail.trials.every((trial: any) => trial.status === "passed" && trial.actual && trial.grades.length === 1));

  const artifacts = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRun.id}/artifacts`, headers })).json().artifacts;
  assert.equal(artifacts.length, 1);
  assert.equal(artifacts[0].sha256.length, 64);

  const promoted = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`,
    headers,
    payload: { runId: goodRun.id, label: "good agent" },
  });
  assert.equal(promoted.statusCode, 201);
  assert.equal(promoted.json().baseline.active, true);
  const baselineId = promoted.json().baseline.id;

  const brokenSubmitted = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/runs`,
    headers,
    payload: { suiteId, targetId: brokenId },
  });
  const brokenRun = brokenSubmitted.json().run;
  assert.equal(brokenRun.baselineRunId, goodRun.id);
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const comparison = (await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/compare`,
    headers,
  })).json().comparison;
  assert.equal(comparison.compatible, true);
  assert.equal(comparison.baselineRunId, goodRun.id);
  assert.equal(comparison.summary.regressed, 1);
  assert.equal(comparison.summary.unchangedPass, 2);
  const regressed = comparison.cases.filter((entry: any) => entry.classification === "regressed");
  assert.equal(regressed.length, 1);
  assert.equal(regressed[0].caseId, "refund-window");
  assert.match(regressed[0].explanation, /refund-window|refund window|30 days/i);
  assert.equal(regressed[0].baselineActual, "Refunds are available within 30 days.");
  assert.equal(regressed[0].candidateActual, "Refunds are available within 14 days.");

  // Evidence download returns the immutable document and never leaks secrets.
  const evidence = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/evidence`, headers });
  assert.equal(evidence.statusCode, 200);
  assert.match(evidence.headers["content-disposition"] ?? "", /attachment/);
  const document = JSON.parse(evidence.body);
  assert.equal(document.schemaVersion, "spectra.evidence.v1");
  assert.equal(document.comparison.summary.regressed, 1);
  assert.equal(document.trials.length, 3);

  // Stored artifact download is authorized and workspace-scoped.
  const artifact = artifacts[0];
  const download = await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/artifacts/${artifact.id}/download`,
    headers,
  });
  assert.equal(download.statusCode, 200);
  assert.equal(download.body.includes("spectra.evidence.v1"), true);

  // A different identity cannot read the workspace artifact, even with its id.
  const other = await session(app, "intruder@example.com");
  const denied = await app.inject({
    method: "GET",
    url: `/api/workspaces/${other.workspaceId}/artifacts/${artifact.id}/download`,
    headers: as("intruder@example.com"),
  });
  assert.equal(denied.statusCode, 404);

  // Renaming/editing suite cases bumps the version; comparisons against the v1 baseline are flagged incompatible.
  const edited = await app.inject({
    method: "PUT",
    url: `/api/workspaces/${workspaceId}/suites/${suiteId}`,
    headers,
    payload: { cases: [...suites[0].cases, { id: "extra", title: "Extra", input: "x", expected: "Hello! How can I help?", grader: { type: "equals" } }] },
  });
  assert.equal(edited.statusCode, 200);
  assert.equal(edited.json().suite.version, 2);
  const v2Run = (
    await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } })
  ).json().run;
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const incompatible = (
    await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${v2Run.id}/compare`, headers })
  ).json().comparison;
  assert.equal(incompatible.compatible, false);
  assert.ok(incompatible.reasons.some((reason: string) => /Suite versions differ/.test(reason)));
  assert.ok(incompatible.cases.every((entry: any) => entry.classification === "incompatible" || entry.classification === "added"));

  const baselines = (
    await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`, headers })
  ).json();
  assert.equal(baselines.active.id, baselineId);
  assert.equal(baselines.baselines.length, 1);
  void config;
  void evidenceStore;
  void FileEvidenceStore;
});

test("incomplete runs are flagged and only completed runs can become baselines", async () => {
  const { app, store } = await createTestApp();
  const { workspaceId } = await session(app, "owner@example.com");
  const headers = as("owner@example.com");
  await seedTestCatalog(app, workspaceId, headers);
  const suiteId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites[0].id;
  const goodId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers })).json().targets[0].id;
  const run = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } })).json().run;
  const early = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`,
    headers,
    payload: { runId: run.id },
  });
  assert.equal(early.statusCode, 409);
  const compare = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${run.id}/compare`, headers })).json().comparison;
  assert.equal(compare.baselineRunId, null);
  assert.equal(compare.compatible, false);
  assert.match(compare.reasons.join(" "), /No baseline/);
  void store;
});

test("roles, invitations, membership revocation and last-owner protection", async () => {
  const { app, store } = await createTestApp();
  const owner = await session(app, "owner@example.com", "Owner");
  const workspaceId = owner.workspaceId;
  const ownerHeaders = as("owner@example.com", "Owner");
  await seedTestCatalog(app, workspaceId, ownerHeaders);
  const suiteId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers: ownerHeaders })).json().suites[0].id;
  const goodId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers: ownerHeaders })).json().targets[0].id;

  // Invite as runner; token is returned once; email must match.
  const invite = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/invitations`,
    headers: ownerHeaders,
    payload: { email: "runner@example.com", role: "runner" },
  });
  assert.equal(invite.statusCode, 201);
  const token = invite.json().token;
  assert.ok(token.length >= 32);
  const inviteId = invite.json().invitation.id;

  // Wrong email cannot accept.
  const wrong = await app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: as("someone-else@example.com"),
    payload: { token },
  });
  assert.equal(wrong.statusCode, 403);

  const runner = await session(app, "runner@example.com", "Runner");
  const accepted = await app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: as("runner@example.com", "Runner"),
    payload: { token },
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(accepted.json().workspaceId, workspaceId);
  // Replay is rejected.
  const replay = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("runner@example.com"), payload: { token } });
  assert.equal(replay.statusCode, 404);
  const runnerHeaders = as("runner@example.com", "Runner");

  // Runner can read and submit runs, but cannot edit catalog or promote baselines.
  const run = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers: runnerHeaders, payload: { suiteId, targetId: goodId } });
  assert.equal(run.statusCode, 201);
  const editSuite = await app.inject({ method: "PUT", url: `/api/workspaces/${workspaceId}/suites/${suiteId}`, headers: runnerHeaders, payload: { name: "hacked" } });
  assert.equal(editSuite.statusCode, 403);
  const createTarget = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets`,
    headers: runnerHeaders,
    payload: { name: "x", kind: "fixture", config: { variant: "good" } },
  });
  assert.equal(createTarget.statusCode, 403);
  const audit = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/audit`, headers: runnerHeaders });
  assert.equal(audit.statusCode, 403);

  // Viewer is read-only.
  const viewerInvite = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/invitations`,
    headers: ownerHeaders,
    payload: { email: "viewer@example.com", role: "viewer" },
  });
  await session(app, "viewer@example.com");
  const viewerToken = viewerInvite.json().token;
  await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as("viewer@example.com"), payload: { token: viewerToken } });
  const viewerRun = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/runs`,
    headers: as("viewer@example.com"),
    payload: { suiteId, targetId: goodId },
  });
  assert.equal(viewerRun.statusCode, 403);
  const viewerRead = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs`, headers: as("viewer@example.com") });
  assert.equal(viewerRead.statusCode, 200);

  // Revoking the runner cancels their queued/running runs immediately and removes access.
  const before = (await store.getRun(workspaceId, run.json().run.id))!;
  assert.equal(before.status, "queued");
  const runnerAccount = await store.ensureAccount({ issuer: TEST_ORY_ISSUER, subject: "runner@example.com", email: "runner@example.com", displayName: "Runner" });
  const removed = await app.inject({
    method: "DELETE",
    url: `/api/workspaces/${workspaceId}/members/${runnerAccount.id}`,
    headers: ownerHeaders,
  });
  assert.equal(removed.statusCode, 200);
  assert.equal(removed.json().cancelledRuns, 1);
  const cancelled = (await store.getRun(workspaceId, run.json().run.id))!;
  assert.equal(cancelled.status, "cancelled");
  assert.match(cancelled.error ?? "", /access was revoked/);
  const afterRemoval = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs`, headers: runnerHeaders });
  assert.equal(afterRemoval.statusCode, 404);

  // Owner cannot demote or remove the last owner.
  const ownerAccount = await store.ensureAccount({ issuer: TEST_ORY_ISSUER, subject: "owner@example.com", email: "owner@example.com", displayName: "Owner" });
  const demote = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspaceId}/members/${ownerAccount.id}`,
    headers: ownerHeaders,
    payload: { role: "viewer" },
  });
  assert.equal(demote.statusCode, 409);
  const removeSelf = await app.inject({
    method: "DELETE",
    url: `/api/workspaces/${workspaceId}/members/${ownerAccount.id}`,
    headers: ownerHeaders,
  });
  assert.equal(removeSelf.statusCode, 409);

  // Invitation revocation.
  const pending = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/invitations`,
    headers: ownerHeaders,
    payload: { email: "pending@example.com", role: "editor" },
  });
  const revoked = await app.inject({
    method: "DELETE",
    url: `/api/workspaces/${workspaceId}/invitations/${pending.json().invitation.id}`,
    headers: ownerHeaders,
  });
  assert.equal(revoked.statusCode, 200);
  const revokedAccept = await app.inject({
    method: "POST",
    url: "/api/invitations/accept",
    headers: as("pending@example.com"),
    payload: { token: pending.json().token },
  });
  assert.equal(revokedAccept.statusCode, 404);
  void inviteId;
});

test("idempotent run submission and workspace quotas", async () => {
  const { app } = await createTestApp();
  const { workspaceId } = await session(app, "owner@example.com");
  const headers = { ...as("owner@example.com"), "idempotency-key": "submit-001" };
  await seedTestCatalog(app, workspaceId, as("owner@example.com"));
  const suiteId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites[0].id;
  const goodId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers })).json().targets.find((t: any) => t.config.variant === "good").id;
  const first = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } });
  assert.equal(first.statusCode, 201);
  const second = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } });
  assert.equal(second.statusCode, 200);
  assert.equal(second.json().created, false);
  assert.equal(second.json().run.id, first.json().run.id);
  const runs = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs`, headers })).json().runs;
  assert.equal(runs.length, 1);

  // Concurrency limit default 4: fill with 3 more distinct runs, fifth is rejected.
  for (let i = 0; i < 3; i += 1) {
    const response = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers: { ...as("owner@example.com"), "idempotency-key": `submit-00${i + 2}` },
      payload: { suiteId, targetId: goodId },
    });
    assert.equal(response.statusCode, 201);
  }
  const over = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/runs`,
    headers: as("owner@example.com"),
    payload: { suiteId, targetId: goodId },
  });
  assert.equal(over.statusCode, 429);
  assert.equal(over.json().error.code, "QUOTA_EXCEEDED");

  // Reduce cases limit below suite size → rejected. Cost limit for HTTP target → rejected.
  const lowered = await app.inject({
    method: "PATCH",
    url: `/api/workspaces/${workspaceId}`,
    headers: as("owner@example.com"),
    payload: { limits: { maxCasesPerRun: 2 } },
  });
  assert.equal(lowered.statusCode, 200);
  const tooBig = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/runs`,
    headers: as("owner@example.com"),
    payload: { suiteId, targetId: goodId },
  });
  assert.equal(tooBig.statusCode, 429);
  assert.match(tooBig.json().error.message, /case limit/);

  // Usage endpoint reflects reservations.
  const usage = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/usage`, headers })).json().usage;
  assert.equal(usage.runCount, 4);
  assert.equal(usage.activeRuns, 4);
  assert.equal(usage.limits.maxCasesPerRun, 2);
});

test("secrets are write-only, encrypted at rest and used by HTTP targets without leaking into runs", async () => {
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  const fakeFetch = (async (input: any, init: any) => {
    calls.push({ url: String(input), headers: init.headers, body: String(init.body) });
    return new Response(JSON.stringify({ data: { answer: "Hello! How can I help?" } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const { app, store, config, evidenceStore } = await createTestApp({}, {
    fetchImpl: fakeFetch,
    lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }],
    timeoutMs: 2000,
  });
  const { workspaceId } = await session(app, "owner@example.com");
  const headers = as("owner@example.com");
  await seedTestCatalog(app, workspaceId, headers);
  const suiteId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites[0].id;

  const secretPut = await app.inject({
    method: "PUT",
    url: `/api/workspaces/${workspaceId}/secrets`,
    headers,
    payload: { name: "agent-api-key", value: "super-secret-value" },
  });
  assert.equal(secretPut.statusCode, 200);
  assert.equal(JSON.stringify(secretPut.json()).includes("super-secret-value"), false);
  const listed = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/secrets`, headers });
  assert.equal(listed.body.includes("super-secret-value"), false);
  const ciphertext = await store.getSecretCiphertext(workspaceId, "agent-api-key");
  assert.ok(ciphertext && ciphertext.startsWith("v1.") && !ciphertext.includes("super-secret-value"));

  // Literal auth headers are rejected.
  const literal = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets`,
    headers,
    payload: {
      name: "bad",
      kind: "http-json",
      config: { url: "https://agent.example.com/respond", headers: { Authorization: "Bearer literal" } },
    },
  });
  assert.equal(literal.statusCode, 400);

  // Insecure HTTP and private destinations are rejected when policy disallows them.
  const httpRejected = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets`,
    headers,
    payload: { name: "http", kind: "http-json", config: { url: "http://agent.example.com/respond" } },
  });
  assert.equal(httpRejected.statusCode, 400);
  assert.equal(httpRejected.json().error.code, "insecure_url");
  const privateRejected = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets`,
    headers,
    payload: { name: "local", kind: "http-json", config: { url: "https://127.0.0.1/respond" } },
  });
  assert.equal(privateRejected.statusCode, 400);
  assert.equal(privateRejected.json().error.code, "private_destination");

  const created = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets`,
    headers,
    payload: {
      name: "Custom HTTP agent",
      kind: "http-json",
      config: {
        url: "https://agent.example.com/respond",
        method: "POST",
        requestTemplate: '{"message":"{{input}}"}',
        outputPath: "data.answer",
        secretRef: "agent-api-key",
        authHeader: "authorization",
        authPrefix: "Bearer ",
      },
    },
  });
  assert.equal(created.statusCode, 201);
  const targetId = created.json().target.id;

  // Explicit target test executes safely with the secret.
  const tested = await app.inject({
    method: "POST",
    url: `/api/workspaces/${workspaceId}/targets/${targetId}/test`,
    headers,
    payload: { input: "Say hello to a customer." },
  });
  assert.equal(tested.statusCode, 200);
  assert.equal(tested.json().ok, true);
  assert.equal(tested.json().actual, "Hello! How can I help?");
  assert.equal(calls[0]!.url, "https://agent.example.com/respond");
  assert.equal(calls[0]!.headers.authorization, "Bearer super-secret-value");
  assert.equal(JSON.parse(calls[0]!.body).message, "Say hello to a customer.");

  const run = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId } })).json().run;
  assert.equal(run.targetSnapshot.kind, "http-json");
  assert.equal(run.targetSnapshot.config.secretRef, "agent-api-key");
  assert.equal(JSON.stringify(run).includes("super-secret-value"), false);
  const workerOptions = { store, policy, evidenceStore, fetchImpl: fakeFetch, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }], resolveSecret: async (_w: string, name: string) => {
    const payload = await store.getSecretCiphertext(workspaceId, name);
    return payload ? (await import("../src/crypto.js")).decryptSecret(payload, decodeSecretKey(TEST_SECRET_KEY)) : null;
  } };
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const detail = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${run.id}`, headers })).json();
  // First case matches exactly; the other two fail because the fake agent always returns the greeting.
  assert.equal(detail.run.status, "completed");
  assert.equal(detail.run.passedCases, 1);
  assert.equal(detail.run.costUsd, 0.003);
  const persisted = JSON.stringify(detail);
  assert.equal(persisted.includes("super-secret-value"), false);
  assert.equal(JSON.stringify(await store.listEvents(run.id, 0)).includes("super-secret-value"), false);
  const usage = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/usage`, headers })).json().usage;
  assert.equal(usage.trialCount, 3);
  assert.equal(usage.costUsd, 0.003);
  assert.equal(usage.reservedCostUsd, 0);
  void config;
});

test("durable leases: requeue before dispatch, fail closed after uncertain dispatch, idempotent finalization and cancellation", async () => {
  const { app, store } = await createTestApp();
  const { workspaceId } = await session(app, "owner@example.com");
  const headers = as("owner@example.com");
  await seedTestCatalog(app, workspaceId, headers);
  const suiteId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites[0].id;
  const goodId = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers })).json().targets[0].id;
  const run = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } })).json().run;

  // Claim #1, no dispatch attempted, lease expires → requeued with attempt preserved.
  const firstClaim = await store.claimNextTrial("worker-a", 1000);
  assert.ok(firstClaim);
  assert.equal(firstClaim!.attempt, 1);
  // Claiming again never returns the in-flight trial; it claims another queued trial or nothing.
  const parallel = await store.claimNextTrial("worker-b", 1000);
  if (parallel) {
    assert.notEqual(parallel.id, firstClaim!.id);
    await store.completeTrial({
      trialId: parallel.id,
      workerId: "worker-b",
      status: "error",
      actual: null,
      grades: [],
      passed: false,
      latencyMs: 0,
      costUsd: 0,
      error: "test cleanup",
      completedAt: new Date().toISOString(),
    });
  }
  const expired = await store.expireLeases(new Date(Date.now() + 5000), 3);
  assert.equal(expired, 1);
  const requeued = (await store.getTrials(run.id)).find((trial) => trial.id === firstClaim!.id)!;
  assert.equal(requeued.status, "queued");
  assert.equal(requeued.attempt, 1);

  // Claim #2, mark dispatch attempted, lease expires → error, never replayed.
  const secondClaim = await store.claimNextTrial("worker-a", 1000);
  assert.equal(secondClaim!.id, firstClaim!.id);
  assert.equal(secondClaim!.attempt, 2);
  await store.markDispatchAttempted(secondClaim!.id, "worker-a");
  // Stale worker cannot complete after losing the lease.
  await store.expireLeases(new Date(Date.now() + 5000), 3);
  const failed = (await store.getTrials(run.id)).find((trial) => trial.id === firstClaim!.id)!;
  assert.equal(failed.status, "error");
  assert.match(failed.error ?? "", /manual retry required/);
  assert.equal(failed.attempt, 2);
  // A stale worker finalizing after loss is a no-op and never overwrites the error.
  const duplicate = await store.completeTrial({
    trialId: failed.id,
    workerId: "worker-a",
    status: "passed",
    actual: "ignored",
    grades: [],
    passed: true,
    latencyMs: 1,
    costUsd: 0,
    error: null,
    completedAt: new Date().toISOString(),
  });
  assert.equal(duplicate.trial.status, "error");
  assert.equal(duplicate.trial.actual, null);
  const usage = await store.getUsage(workspaceId);
  assert.equal(usage.trialCount, 2);

  // Cancel the run: queued/running trials become cancelled and workers cannot claim them.
  const cancelled = await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs/${run.id}/cancel`, headers });
  assert.equal(cancelled.statusCode, 200);
  assert.equal(cancelled.json().run.status, "cancelled");
  assert.ok(cancelled.json().trials.some((trial: any) => trial.status === "cancelled"));
  assert.ok(cancelled.json().trials.every((trial: any) => trial.status === "cancelled" || trial.status === "error"));
  assert.equal(await store.claimNextTrial("worker-c", 1000), null);
  const events = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${run.id}/events`, headers })).json().events;
  assert.ok(events.some((event: any) => event.type === "trial.requeued"));
  assert.ok(events.some((event: any) => event.type === "trial.failed"));
  assert.ok(events.some((event: any) => event.type === "run.cancelled"));

  // Worker loop drains a fresh run end-to-end and stops cleanly.
  const fresh = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } })).json().run;
  const loop = startWorkerLoop({ store, policy, workerId: "loop-worker", pollIntervalMs: 10, leaseSweepIntervalMs: 10 });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const current = await store.getRun(workspaceId, fresh.id);
    if (current?.status === "completed") break;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await loop.stop();
  const finished = await store.getRun(workspaceId, fresh.id);
  assert.equal(finished?.status, "completed");
  assert.equal(finished?.passedCases, 3);
});


test("create an empty suite before adding tasks", async () => {
  const { app } = await createTestApp();
  try {
    const { workspaceId } = await session(app, "suite-author@example.com");
    const result = await app.inject({
      method: "POST", url: `/api/workspaces/${workspaceId}/suites`,
      headers: as("suite-author@example.com"), payload: { name: "Customer support" },
    });
    assert.equal(result.statusCode, 201, result.body);
    assert.deepEqual(result.json().suite.cases, []);
    assert.equal(result.json().suite.name, "Customer support");
  } finally { await app.close(); }
});

test("a local suite can be run once without appearing in the saved suite list", async () => {
  const { app } = await createTestApp();
  try {
    const { workspaceId } = await session(app, "local-suite@example.com");
    const headers = as("local-suite@example.com");
    const { targets } = await seedTestCatalog(app, workspaceId, headers);
    const targetId = targets.find((t) => t.config.variant === "good")!.id;
    const payload = {
      name: "Throwaway check",
      description: "Local only",
      cases: [
        {
          id: "local-refund",
          title: "States the refund window",
          input: "What is your refund window?",
          expected: "Refunds are available within 30 days.",
          grader: { type: "contains", value: "30 days", ignoreCase: true },
        },
      ],
    };
    const submitted = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers,
      payload: { suite: payload, targetId },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const run = submitted.json().run;
    assert.equal(run.suiteSnapshot.name, "Throwaway check");
    assert.equal(run.suiteSnapshot.cases.length, 1);
    assert.equal(run.totalCases, 1);

    const listed = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers });
    assert.equal(listed.json().suites.some((suite: any) => suite.name === "Throwaway check"), false);

    const blocked = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers,
      payload: { suite: { ...payload, name: "Broken local" }, targetId, environmentId: "missing-env" },
    });
    assert.equal(blocked.statusCode, 404);
    const afterFailure = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers });
    assert.equal(afterFailure.json().suites.some((suite: any) => suite.name === "Broken local"), false);

    const noSuite = await app.inject({
      method: "POST",
      url: `/api/workspaces/${workspaceId}/runs`,
      headers,
      payload: { targetId },
    });
    assert.equal(noSuite.statusCode, 400);
  } finally {
    await app.close();
  }
});
