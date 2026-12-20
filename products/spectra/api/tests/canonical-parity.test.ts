import test from "node:test";
import assert from "node:assert/strict";
import {
  canonicalTrialFingerprint,
  compileHostedPlan,
  executeHostedTrial,
  migrateSpectraEvidenceV1ToV2,
  readSpectraEvidence,
  type HostRuntimeOptions,
} from "@kasitek/evals-host";
import { FileEvidenceStore } from "../src/evidence.js";
import { runWorkerOnce } from "../src/worker.js";
import { decodeSecretKey } from "../src/config.js";
import { as, createTestApp, session, TEST_SECRET_KEY } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

function runtime(): HostRuntimeOptions {
  return {
    storage: { recordTrial() {} },
    network: {
      policy,
      fetch,
      lookup: async () => [{ address: "203.0.113.5", family: 4 }],
    },
    credentials: { async resolve() { return null; } },
  };
}

test("managed worker consumes the canonical engine and preserves provenance and v1 evidence compatibility", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { workspaceId } = await session(app, "parity@example.com");
  const headers = as("parity@example.com");
  const suites = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id;
  const goodId = targets.find((target) => target.config.variant === "good").id;
  const brokenId = targets.find((target) => target.config.variant === "broken").id;

  const goodRun = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: goodId } })).json().run;
  const workerOptions = { store, policy, evidenceStore };
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const goodDetail = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${goodRun.id}`, headers })).json();
  assert.equal(goodDetail.run.status, "completed");
  assert.equal(goodDetail.run.passedCases, 3);
  assert.equal(goodDetail.trials.length, 3);
  for (const trial of goodDetail.trials) {
    assert.equal(trial.status, "passed");
    assert.equal(trial.canonical.engineVersion, "0.2.0");
    assert.match(trial.canonical.planDigest, /^[a-f0-9]{64}$/);
    assert.match(trial.canonical.suiteHash, /^[a-f0-9]{64}$/);
    assert.match(trial.canonical.trialFingerprint, /^[a-f0-9]{64}$/);
    assert.equal(trial.canonical.score, 1);
    assert.equal(trial.canonical.verdict, "passed");
  }

  // Direct host execution on the identical fixture yields the same canonical verdict/score/fingerprint.
  const greeting = goodDetail.trials.find((trial: any) => trial.caseId === "greeting");
  const directSuite = {
    id: suites[0].id,
    name: suites[0].name,
    version: suites[0].version,
    cases: suites[0].cases,
  };
  const directTarget = {
    id: "host-direct-fixture",
    name: "Direct canonical fixture",
    kind: "fixture" as const,
    config: { variant: "good" as const, responses: { "Say hello to a customer.": "Hello! How can I help?" } },
  };
  const compiled = compileHostedPlan({ suite: directSuite, target: directTarget, now: "2026-12-15T00:00:00.000Z" });
  assert.equal(compiled.ok, true);
  const direct = await executeHostedTrial(runtime(), {
    plan: compiled.plan!,
    runId: "direct-run",
    suite: directSuite,
    target: directTarget,
    taskId: "greeting",
    trial: 1,
    now: () => "2026-12-15T00:00:01.000Z",
  });
  assert.equal(direct.passed, true);
  assert.equal(direct.score, greeting.canonical.score);
  assert.equal(canonicalTrialFingerprint(direct), greeting.canonical.trialFingerprint);

  // Baseline then broken variant: failing case parities and comparison carries canonical fingerprint.
  await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/suites/${suiteId}/baselines`, headers, payload: { runId: goodRun.id } });
  const brokenRun = (await app.inject({ method: "POST", url: `/api/workspaces/${workspaceId}/runs`, headers, payload: { suiteId, targetId: brokenId } })).json().run;
  while (await runWorkerOnce(workerOptions)) {
    // drain
  }
  const brokenDetail = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}`, headers })).json();
  const refund = brokenDetail.trials.find((trial: any) => trial.caseId === "refund-window");
  assert.equal(refund.status, "failed");
  assert.equal(refund.canonical.verdict, "failed");
  assert.equal(refund.canonical.score, 0);
  const directBrokenTarget = {
    id: "host-direct-broken",
    name: "Direct broken fixture",
    kind: "fixture" as const,
    config: {
      variant: "broken" as const,
      responses: { "What is your refund window?": "Refunds are available within 14 days." },
    },
  };
  const compiledBroken = compileHostedPlan({ suite: directSuite, target: directBrokenTarget, now: "2026-12-15T00:00:00.000Z" });
  const directBroken = await executeHostedTrial(runtime(), {
    plan: compiledBroken.plan!,
    runId: "direct-broken-run",
    suite: directSuite,
    target: directBrokenTarget,
    taskId: "refund-window",
    trial: 1,
  });
  assert.equal(directBroken.passed, false);
  assert.equal(canonicalTrialFingerprint(directBroken), refund.canonical.trialFingerprint);

  const comparison = (await app.inject({
    method: "GET",
    url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/compare`,
    headers,
  })).json().comparison;
  assert.equal(comparison.summary.regressed, 1);
  assert.match(comparison.canonical.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(comparison.canonical.engineVersion, "0.2.0");

  // Versioned evidence export: v1 stays intact, explicit v2 migration preserves payload.
  const v1Response = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/evidence`, headers });
  assert.equal(v1Response.statusCode, 200);
  const v1 = JSON.parse(v1Response.body);
  assert.equal(v1.schemaVersion, "spectra.evidence.v1");
  assert.equal(v1.engine.name, "@kasitek/evals-host");
  const read = readSpectraEvidence(v1Response.body);
  assert.equal(read.schemaVersion, "spectra.evidence.v1");
  const v2Response = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/evidence?format=v2`, headers });
  assert.equal(v2Response.statusCode, 200);
  const v2 = JSON.parse(v2Response.body);
  assert.equal(v2.schemaVersion, "spectra.evidence.v2");
  assert.equal(v2.sourceSchemaVersion, "spectra.evidence.v1");
  assert.deepEqual(v2.trials, v1.trials);
  assert.equal(v2.canonical.comparisonFingerprint, comparison.canonical.fingerprint);
  const migratedAgain = migrateSpectraEvidenceV1ToV2(v1Response.body, { migratedAt: v2.migratedAt });
  assert.deepEqual(migratedAgain.trials, v2.trials);
  assert.equal(readSpectraEvidence(v2Response.body).schemaVersion, "spectra.evidence.v2");

  const artifact = (await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/runs/${brokenRun.id}/artifacts`, headers })).json().artifacts[0];
  const download = await app.inject({ method: "GET", url: `/api/workspaces/${workspaceId}/artifacts/${artifact.id}/download`, headers });
  assert.equal(download.statusCode, 200);
  assert.equal(readSpectraEvidence(download.body).schemaVersion, "spectra.evidence.v1");
  void decodeSecretKey;
  void TEST_SECRET_KEY;
  void FileEvidenceStore;
});
