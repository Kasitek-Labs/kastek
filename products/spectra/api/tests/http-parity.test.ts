import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { pairPrivateRunner, runPrivateRunnerOnce } from "../src/private-runner.js";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, session } from "./helpers.js";

const policy = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 5_000 };

// Reference fingerprints captured from a canonical CLI bundle produced by the
// evals `cross-host-parity` test for the identical HTTP fixture and cases.
const REFERENCE_FINGERPRINTS: Record<string, string> = {
  equals: "be216e8013dbaf0961e59afb7670f9fee5fc019327c71431fae8a38cc3b769a4",
  contains: "eb8feef5fd5329dc2be312c36e9c93c5da8eac7de42c2cb24bece3d07387b493",
  regex: "370892590e3e91a4b2cc81be5e28bfb4978215d175fe9a530f51fa71657b55d0",
  failing: "23fae78a227692eb92c3dc118402536ad66675537dae4a5b4413717ac2c6e5f4",
  malformed: "9d59735411fab462b00b346b609acbe1b27929e73d905072938e9af494c80fc8",
};

const RESPONSES: Record<string, string> = {
  equals: "HELLO THERE",
  contains: "Refunds available within 30 days.",
  regex: "ORDER-42",
  failing: "wrong answer",
};

async function startAgent() {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      let input = "";
      try {
        input = String((JSON.parse(body || "{}") as { input?: unknown }).input ?? "");
      } catch {
        input = "";
      }
      if (input === "malformed") {
        res.writeHead(500);
        res.end();
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ output: RESPONSES[input] ?? "ok" }));
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
  const address = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolveClose) => {
      server.closeAllConnections();
      server.close(() => resolveClose());
    }),
  };
}

function makeFetch(origin: string, app: FastifyInstance) {
  return (async (input: any, init: any = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : String(input.url);
    if (!url.startsWith(origin)) return fetch(input, init);
    const path = url.slice(origin.length) || "/";
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(init.headers ?? {})) headers[key.toLowerCase()] = String(value);
    const response = await app.inject({
      method: (init.method ?? "GET") as any,
      url: path,
      headers,
      ...(init.body !== undefined && init.method !== "GET" ? { payload: String(init.body) } : {}),
    });
    return new Response(response.body, { status: response.statusCode, headers: { "content-type": "application/json" } });
  }) as any;
}

test("managed and private runners match canonical CLI fingerprints and cancellation semantics on identical HTTP fixtures", async () => {
  const agent = await startAgent();
  try {
    const ctx = await createTestApp({
      SPECTRA_ALLOW_HTTP_TARGETS: "true",
      SPECTRA_ALLOW_PRIVATE_TARGETS: "true",
    });
    const { app, store, evidenceStore } = ctx;
    const { workspaceId } = await session(app, "http-parity@example.com");
    const headers = as("http-parity@example.com");
    const base = `/api/workspaces/${workspaceId}`;

    const suiteResponse = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "HTTP parity suite",
        cases: [
          { id: "equals", title: "Equals case", input: "equals", expected: "Hello there" },
          { id: "contains", title: "Contains case", input: "contains", expected: "refund", grader: { type: "contains", value: "refund" } },
          { id: "regex", title: "Regex case", input: "regex", expected: "^order-[0-9]+$", grader: { type: "regex", value: "^order-[0-9]+$" } },
          { id: "failing", title: "Failing case", input: "failing", expected: "Hello there" },
          { id: "malformed", title: "Malformed case", input: "malformed", expected: "Hello there" },
        ],
      },
    });
    assert.equal(suiteResponse.statusCode, 201, suiteResponse.body);
    const suite = suiteResponse.json().suite;

    const targetResponse = await app.inject({
      method: "POST",
      url: `${base}/targets`,
      headers,
      payload: {
        name: "HTTP parity agent",
        kind: "http-json",
        config: {
          url: `${agent.url}/agent`,
          method: "POST",
          requestTemplate: '{"input":"{{input}}"}',
          outputPath: "output",
          timeoutMs: 5000,
        },
      },
    });
    assert.equal(targetResponse.statusCode, 201, targetResponse.body);
    const target = targetResponse.json().target;

    // Pair a private runner over the in-process Fastify app.
    const runnerResponse = await app.inject({
      method: "POST",
      url: `${base}/runners`,
      headers,
      payload: { id: "http-parity-runner", name: "HTTP parity runner" },
    });
    assert.equal(runnerResponse.statusCode, 201, runnerResponse.body);
    const runner = runnerResponse.json() as { pairingToken: string; serverId: string };
    const origin = "https://spectra-parity.test";
    const dataDir = await mkdtemp(join(tmpdir(), "spectra-http-parity-"));
    const bridge = makeFetch(origin, app);
    await pairPrivateRunner({
      serverUrl: origin,
      dataDir,
      pairingToken: runner.pairingToken,
      fetchImpl: bridge,
      name: "HTTP parity runner",
    });

    // Create the same run for managed and private execution.
    const privateRunResponse = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id, runnerId: "http-parity-runner" },
    });
    assert.equal(privateRunResponse.statusCode, 201, privateRunResponse.body);
    const privateRun = privateRunResponse.json().run;
    assert.equal(privateRun.executionMode, "private");

    const managedRunResponse = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: { suiteId: suite.id, targetId: target.id },
    });
    assert.equal(managedRunResponse.statusCode, 201, managedRunResponse.body);
    const managedRun = managedRunResponse.json().run;
    assert.equal(managedRun.executionMode, "managed");

    // Execute managed trials through the worker.
    while (await runWorkerOnce({ store, policy, evidenceStore, workerId: "managed-parity" })) {
      // drain
    }
    const managedDetail = (await app.inject({ method: "GET", url: `${base}/runs/${managedRun.id}`, headers })).json();
    assert.equal(managedDetail.run.status, "completed");
    assert.equal(managedDetail.trials.length, 5);

    // Execute private trials through the outbound runner worker.
    let processed = 0;
    for (let index = 0; index < 12; index += 1) {
      const result = await runPrivateRunnerOnce({
        serverUrl: origin,
        dataDir,
        fetchImpl: bridge,
        policy,
        lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
      });
      if (result.processed) processed += 1;
      if (processed === 5) break;
    }
    assert.equal(processed, 5);
    const privateDetail = (await app.inject({ method: "GET", url: `${base}/runs/${privateRun.id}`, headers })).json();
    assert.equal(privateDetail.run.status, "completed");
    assert.equal(privateDetail.trials.length, 5);

    const expected: Record<string, { status: string; passed: boolean; score: number; error?: string }> = {
      equals: { status: "passed", passed: true, score: 1 },
      contains: { status: "passed", passed: true, score: 1 },
      regex: { status: "passed", passed: true, score: 1 },
      failing: { status: "failed", passed: false, score: 0 },
      malformed: { status: "error", passed: false, score: 0, error: "HTTP target returned 500" },
    };
    const managedByCase = new Map(managedDetail.trials.map((trial: any) => [trial.caseId, trial]));
    const privateByCase = new Map(privateDetail.trials.map((trial: any) => [trial.caseId, trial]));
    for (const [caseId, expectedCase] of Object.entries(expected)) {
      const managedTrial = managedByCase.get(caseId) as any;
      const privateTrial = privateByCase.get(caseId) as any;
      assert.ok(managedTrial, `managed ${caseId}`);
      assert.ok(privateTrial, `private ${caseId}`);
      assert.equal(managedTrial.status, expectedCase.status, `managed ${caseId} status`);
      assert.equal(privateTrial.status, expectedCase.status, `private ${caseId} status`);
      assert.equal(managedTrial.passed, expectedCase.passed, `managed ${caseId} passed`);
      assert.equal(privateTrial.passed, expectedCase.passed, `private ${caseId} passed`);
      assert.equal(managedTrial.canonical.score, expectedCase.score);
      assert.equal(privateTrial.canonical.score, expectedCase.score);
      if (expectedCase.error) {
        assert.equal(managedTrial.error, expectedCase.error);
        assert.equal(privateTrial.error, expectedCase.error);
      }
      // Managed == private == canonical CLI/direct reference fingerprint.
      assert.equal(managedTrial.canonical.trialFingerprint, REFERENCE_FINGERPRINTS[caseId], `managed ${caseId} fingerprint`);
      assert.equal(privateTrial.canonical.trialFingerprint, REFERENCE_FINGERPRINTS[caseId], `private ${caseId} fingerprint`);
      assert.equal(managedTrial.canonical.trialFingerprint, privateTrial.canonical.trialFingerprint);
      assert.equal(managedTrial.canonical.verdict, privateTrial.canonical.verdict);
      // Canonical trial is preserved in evidence provenance. Graded failures
      // complete execution; malformed transport failures end as failed trials.
      const canonicalTrialStatus = expectedCase.status === "error" ? "failed" : "completed";
      assert.equal(managedTrial.canonical.trial.status, canonicalTrialStatus);
      assert.equal(privateTrial.canonical.trial.status, canonicalTrialStatus);
    }

    // Evidence for managed and private runs keeps provenance and canonical fingerprints.
    for (const runId of [managedRun.id, privateRun.id]) {
      const evidenceResponse = await app.inject({
        method: "GET",
        url: `${base}/runs/${runId}/evidence`,
        headers,
      });
      assert.equal(evidenceResponse.statusCode, 200, evidenceResponse.body);
      const document = evidenceResponse.json();
      assert.equal(document.schemaVersion, "spectra.evidence.v1");
      assert.equal(document.run.id, runId);
      assert.equal(document.engine.name, "@kasitek/evals-host");
      assert.equal(document.trials.length, 5);
      for (const trial of document.trials) {
        const key = String(trial.caseId ?? trial.case_id ?? trial.id ?? "");
        if (key in REFERENCE_FINGERPRINTS) {
          assert.equal(trial.canonical?.trialFingerprint ?? trial.canonical?.trial_fingerprint, REFERENCE_FINGERPRINTS[key]);
        }
      }
    }

    // Cancellation parity: cancelling before dispatch yields cancelled run/trials
    // and neither worker claims or executes them.
    const slowSuiteResponse = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "HTTP cancellation suite",
        cases: [{ id: "slow", title: "Slow case", input: "slow", expected: "slow done" }],
      },
    });
    assert.equal(slowSuiteResponse.statusCode, 201, slowSuiteResponse.body);
    const slowSuite = slowSuiteResponse.json().suite;

    for (const mode of ["managed", "private"] as const) {
      const queued = await app.inject({
        method: "POST",
        url: `${base}/runs`,
        headers,
        payload: {
          suiteId: slowSuite.id,
          targetId: target.id,
          ...(mode === "private" ? { runnerId: "http-parity-runner" } : {}),
        },
      });
      assert.equal(queued.statusCode, 201, queued.body);
      const run = queued.json().run;
      const cancelled = await app.inject({
        method: "POST",
        url: `${base}/runs/${run.id}/cancel`,
        headers,
      });
      assert.equal(cancelled.statusCode, 200, cancelled.body);
      const cancelledRun = cancelled.json().run;
      assert.equal(cancelledRun.status, "cancelled");
      assert.ok(cancelled.json().trials.every((trial: any) => trial.status === "cancelled"));
      if (mode === "managed") {
        assert.equal(await runWorkerOnce({ store, policy, evidenceStore, workerId: "managed-cancel" }), false);
      } else {
        const polled = await runPrivateRunnerOnce({
          serverUrl: origin,
          dataDir,
          fetchImpl: bridge,
          policy,
          lookupImpl: async () => [{ address: "127.0.0.1", family: 4 }],
        });
        assert.equal(polled.processed, false);
      }
      const detail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
      assert.equal(detail.run.status, "cancelled");
      assert.equal(detail.trials[0].status, "cancelled");
      // Pre-dispatch cancellation is ungraded: no pass verdict or canonical trial is fabricated.
      assert.notEqual(detail.trials[0].passed, true);
      assert.equal(detail.trials[0].canonical ?? null, null);
      const evidence = await app.inject({ method: "GET", url: `${base}/runs/${run.id}/evidence`, headers });
      assert.equal(evidence.statusCode, 200, evidence.body);
      assert.equal(evidence.json().run.status, "cancelled");
      assert.equal(evidence.json().trials[0].status, "cancelled");
    }
  } finally {
    await agent.close();
  }
});
