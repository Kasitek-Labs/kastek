import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

test("codex/opencode target configs are validated, reject inline secrets and fail closed without an authorized runner", async () => {
  const { app } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "runtime-owner@example.com");
  const rejectedSecret = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Codex secret", kind: "codex", config: { command: "codex", apiKey: "sk-secret-value" } },
  });
  assert.equal(rejectedSecret.statusCode, 400);
  assert.match(rejectedSecret.json().error.message, /not allowed|credentials/i);
  const rejectedOptionSecret = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Codex secret option", kind: "codex", config: { command: "codex", options: { OPENAI_API_KEY: "sk-secret-value" } } },
  });
  assert.equal(rejectedOptionSecret.statusCode, 400);
  assert.match(rejectedOptionSecret.json().error.message, /credentials/i);
  const rejectedTimeout = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Codex slow", kind: "codex", config: { command: "codex", timeoutMs: 1 } },
  });
  assert.equal(rejectedTimeout.statusCode, 201);
  assert.equal(rejectedTimeout.json().target.config.timeoutMs, 500);
  const rejectedVerifierField = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Codex verifier secret", kind: "codex", config: { command: "codex", options: { verifier: { command: "node", env: { API_KEY: "sk-secret" } } } } },
  });
  assert.equal(rejectedVerifierField.statusCode, 400);
  const rejectedVerifierShape = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Codex verifier bad args", kind: "codex", config: { command: "codex", options: { verifier: { command: "node", args: "not-an-array" } } } },
  });
  assert.equal(rejectedVerifierShape.statusCode, 400);
  assert.match(rejectedVerifierShape.json().error.message, /verifier\.args/i);
});

test("worker executes a codex runtime target in an isolated workspace with runtime evidence and ATIF-ready canonical output", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "runtime-run@example.com");
  const dir = await mkdtemp(join(tmpdir(), "spectra-fake-codex-"));
  const script = join(dir, "fake-codex.mjs");
  await writeFile(script, `#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("codex-cli 0.179.0"); process.exit(0); }
const prompt = args.at(-1) ?? "";
const reply = prompt.includes("refund") ? "Refunds are available within 30 days." : prompt.includes("open") ? "We are open Monday to Friday." : "Hello! How can I help?";
console.log(JSON.stringify({ type: "message", role: "assistant", content: reply }));
console.log(JSON.stringify({ type: "tool_call", id: "call-1", name: "shell", arguments: { cmd: "npm test" }, status: "ok", result: { exit: 0 } }));
console.log(JSON.stringify({ type: "model_call", inputTokens: 12, outputTokens: 4, costUsd: 0.001 }));
console.log(JSON.stringify({ type: "final", content: reply }));
writeFileSync(join(process.cwd(), "result.txt"), reply);
`);
  await chmod(script, 0o755);
  const verifierScript = join(dir, "verify.mjs");
  await writeFile(verifierScript, `import { readFileSync } from "node:fs";
const result = readFileSync("result.txt", "utf8");
if (!result.trim()) { console.error("result.txt is empty"); process.exit(2); }
console.log("verified workspace output: " + result.trim());
`);
  const createdTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: {
      name: "Local Codex",
      kind: "codex",
      config: {
        command: script,
        version: "0.179.0",
        timeoutMs: 10_000,
        options: { verifier: { command: process.execPath, args: [verifierScript], timeoutMs: 5000 } },
      },
    },
  });
  assert.equal(createdTarget.statusCode, 201, createdTarget.body);
  const targetId = createdTarget.json().target.id;
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const suiteId = suites[0].id;
  const submitted = await app.inject({
    method: "POST",
    url: `${base}/runs`,
    headers,
    payload: { suiteId, targetId, idempotencyKey: "runtime-codex-run" },
  });
  assert.equal(submitted.statusCode, 201, submitted.body);
  const runId = submitted.json().run.id;
  const policy = { allowHttpTargets: false, allowPrivateTargets: true, timeoutMs: 5000 };
  const prevEnv = {
    allowLocal: process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS,
    allowedRuntime: process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS,
    allowedVerifier: process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS,
  };
  process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS = "true";
  process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS = script;
  process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS = process.execPath;
  const billingCalls: unknown[] = [];
  const billing = {
    reserveCredits: async (...args: unknown[]) => { billingCalls.push(["reserveCredits", ...args]); throw new Error("no reserve expected"); },
    settleCreditReservation: async (...args: unknown[]) => { billingCalls.push(["settleCreditReservation", ...args]); throw new Error("no settle expected"); },
    releaseCreditReservation: async (...args: unknown[]) => { billingCalls.push(["releaseCreditReservation", ...args]); throw new Error("no release expected"); },
  };
  try {
    while (await runWorkerOnce({ store, policy, evidenceStore, billing: billing as never, markupBps: 1500 })) {
      // drain
    }
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.trials.length, 3);
    assert.ok(detail.trials.every((trial: any) => trial.status === "passed"));
    const greetingTrial = detail.trials.find((trial: any) => trial.caseId === "greeting");
    const canonical = greetingTrial.canonical;
    assert.ok(canonical?.trial?.execution, "canonical execution retained");
    assert.equal(canonical.trial.execution.finalOutput, "Hello! How can I help?");
    assert.equal(canonical.trial.execution.toolCalls.length, 1);
    assert.equal(canonical.trial.execution.runtimeEvidence.secretsRedacted, true);
    assert.equal(canonical.trial.execution.runtimeEvidence.exitStatus, 0);
    assert.equal(billingCalls.length, 0);
    assert.equal(detail.run.billedMicroUsd, "0");
    assert.equal(detail.trials[0].billing.find((entry: any) => entry.operationKind === "target").chargeOwner, "none");
    assert.equal(detail.trials[0].billing.find((entry: any) => entry.operationKind === "target").fundingSource, "customer_byok");
    assert.ok(detail.trialRuntimes, "runtime provenance exposed");
    const runtimeInfo = detail.trialRuntimes[greetingTrial.id];
    assert.equal(runtimeInfo.kind, "codex");
    assert.equal(runtimeInfo.version, "0.179.0");
    assert.equal(runtimeInfo.cleanupStatus, "cleaned");
    assert.equal(runtimeInfo.verifierExitCode, 0);
    assert.equal(runtimeInfo.verifierResults[0].name, "independent verifier");
    assert.equal(runtimeInfo.verifierResults[0].status, "passed");
    assert.match(runtimeInfo.verifierResults[0].detail, /exit 0.*verified workspace output: Hello! How can I help\?/);
    assert.ok(greetingTrial.canonical.trial.execution.runtimeEvidence.verifier, "structured verifier evidence retained");
    assert.ok(greetingTrial.canonical.trial.execution.runtimeEvidence.filesystemDiff.some((entry: any) => entry.path === "result.txt" && entry.change === "added"));

    // Fail closed when SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS is not enabled (even if allowPrivateTargets is true).
    delete process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS;
    const second = await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId, idempotencyKey: "runtime-codex-denied" } });
    assert.equal(second.statusCode, 201, second.body);
    await runWorkerOnce({ store, policy: { allowHttpTargets: false, allowPrivateTargets: true, timeoutMs: 5000 }, evidenceStore });
    const denied = (await app.inject({ method: "GET", url: `${base}/runs/${second.json().run.id}`, headers })).json();
    assert.ok(denied.trials.some((trial: any) => trial.status === "error" && /runtime_runner_required|SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS/i.test(String(trial.error))));
  } finally {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS", prevEnv.allowLocal);
    restore("SPECTRA_ALLOWED_RUNTIME_COMMANDS", prevEnv.allowedRuntime);
    restore("SPECTRA_ALLOWED_VERIFIER_COMMANDS", prevEnv.allowedVerifier);
  }
  void workspaceId;
});

test("worker fails closed when the independent verifier exits nonzero and surfaces its output", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "runtime-verifier-fail@example.com");
  const dir = await mkdtemp(join(tmpdir(), "spectra-fake-codex-fail-"));
  const script = join(dir, "fake-codex.mjs");
  await writeFile(script, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("codex-cli 0.179.0"); process.exit(0); }
console.log(JSON.stringify({ type: "final", content: "Hello! How can I help?" }));
`);
  await chmod(script, 0o755);
  const verifierScript = join(dir, "verify-fail.mjs");
  await writeFile(verifierScript, `console.error("expected suite to fail: 1 assertion failed"); process.exit(3);\n`);
  const createdTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: {
      name: "Local Codex failing verifier",
      kind: "codex",
      config: {
        command: script, version: "0.179.0", timeoutMs: 10_000,
        options: { verifier: { command: process.execPath, args: [verifierScript], timeoutMs: 5000 } },
      },
    },
  });
  assert.equal(createdTarget.statusCode, 201, createdTarget.body);
  const targetId = createdTarget.json().target.id;
  const suite = (await app.inject({
    method: "POST", url: `${base}/suites`, headers,
    payload: {
      name: "Verifier failure suite", cases: [{
        id: "greeting", title: "Greeting", input: "Say hello.", expected: "Hello! How can I help?",
        grader: { type: "contains", value: "Hello" },
      }],
    },
  })).json().suite;
  const submitted = await app.inject({
    method: "POST", url: `${base}/runs`, headers,
    payload: { suiteId: suite.id, targetId, idempotencyKey: "runtime-codex-verifier-fail" },
  });
  assert.equal(submitted.statusCode, 201, submitted.body);
  const runId = submitted.json().run.id;
  const policy = { allowHttpTargets: false, allowPrivateTargets: true, timeoutMs: 5000 };
  const prevEnv = {
    allowLocal: process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS,
    allowedRuntime: process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS,
    allowedVerifier: process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS,
  };
  process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS = "true";
  process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS = script;
  process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS = process.execPath;
  try {
    while (await runWorkerOnce({ store, policy, evidenceStore })) { /* drain */ }
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "completed");
    assert.equal(detail.trials[0].status, "failed");
    assert.equal(detail.trials[0].error, null);
    assert.match(String(detail.trials[0].grades?.[0]?.message ?? detail.trials[0].canonical?.trial?.grades?.[0]?.message), /independent verifier failed.*exit 3/i);
    const runtimeInfo = detail.trialRuntimes[detail.trials[0].id];
    assert.equal(runtimeInfo.verifierExitCode, 3);
    assert.equal(runtimeInfo.verifierResults[0].status, "failed");
    assert.match(runtimeInfo.verifierResults[0].detail, /exit 3.*expected suite to fail: 1 assertion failed/);
    assert.equal(detail.trials[0].canonical.trial.execution.status, "completed");
  } finally {
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS", prevEnv.allowLocal);
    restore("SPECTRA_ALLOWED_RUNTIME_COMMANDS", prevEnv.allowedRuntime);
    restore("SPECTRA_ALLOWED_VERIFIER_COMMANDS", prevEnv.allowedVerifier);
  }
});

test("local runtime targets reject unallowlisted commands, unallowlisted verifiers, and gated hostAuthSeed", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "runtime-hardening@example.com");
  const suite = (await app.inject({
    method: "POST", url: `${base}/suites`, headers,
    payload: { name: "Hardening suite", cases: [{ id: "c1", title: "C1", input: "hi", expected: "ok", grader: { type: "contains", value: "ok" } }] },
  })).json().suite;
  const prevEnv = {
    allowLocal: process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS,
    allowedRuntime: process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS,
    allowedVerifier: process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS,
    allowAuthSeed: process.env.SPECTRA_ALLOW_HOST_AUTH_SEED,
  };
  const restore = (key: string, value: string | undefined) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  };
  const policy = { allowHttpTargets: false, allowPrivateTargets: true, timeoutMs: 5000 };
  process.env.SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS = "true";
  delete process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS;
  delete process.env.SPECTRA_ALLOWED_VERIFIER_COMMANDS;
  delete process.env.SPECTRA_ALLOW_HOST_AUTH_SEED;
  try {
    // 1. Unallowlisted runtime command
    const badCmdTarget = (await app.inject({
      method: "POST", url: `${base}/targets`, headers,
      payload: { name: "Shell target", kind: "codex", config: { command: "/bin/sh", timeoutMs: 5000 } },
    })).json().target.id;
    const badCmdRun = (await app.inject({
      method: "POST", url: `${base}/runs`, headers,
      payload: { suiteId: suite.id, targetId: badCmdTarget, idempotencyKey: "hardening-bad-cmd" },
    })).json().run.id;
    await runWorkerOnce({ store, policy, evidenceStore });
    const badCmdDetail = (await app.inject({ method: "GET", url: `${base}/runs/${badCmdRun}`, headers })).json();
    assert.equal(badCmdDetail.trials[0].status, "error");
    assert.match(String(badCmdDetail.trials[0].error), /not allowed|SPECTRA_ALLOWED_RUNTIME_COMMANDS/i);

    // 2. Unallowlisted verifier command
    const badVerifierTarget = (await app.inject({
      method: "POST", url: `${base}/targets`, headers,
      payload: { name: "Verifier target", kind: "codex", config: { command: "codex", timeoutMs: 5000, options: { verifier: { command: "/bin/sh", args: ["-c", "echo hi"] } } } },
    })).json().target.id;
    const badVerifierRun = (await app.inject({
      method: "POST", url: `${base}/runs`, headers,
      payload: { suiteId: suite.id, targetId: badVerifierTarget, idempotencyKey: "hardening-bad-verifier" },
    })).json().run.id;
    await runWorkerOnce({ store, policy, evidenceStore });
    const badVerifierDetail = (await app.inject({ method: "GET", url: `${base}/runs/${badVerifierRun}`, headers })).json();
    assert.equal(badVerifierDetail.trials[0].status, "error");
    assert.match(String(badVerifierDetail.trials[0].error), /verifier.*not allowed|SPECTRA_ALLOWED_VERIFIER_COMMANDS/i);

    // 3. hostAuthSeed without explicit host opt-in
    const dir = await mkdtemp(join(tmpdir(), "spectra-auth-seed-"));
    const script = join(dir, "fake-codex.mjs");
    await writeFile(script, `#!/usr/bin/env node\nif (process.argv.includes("--version")) { console.log("codex-cli 0.179.0"); process.exit(0); }\nconsole.log(JSON.stringify({ type: "final", content: "ok" }));\n`);
    await chmod(script, 0o755);
    process.env.SPECTRA_ALLOWED_RUNTIME_COMMANDS = script;
    const seedTarget = (await app.inject({
      method: "POST", url: `${base}/targets`, headers,
      payload: { name: "Seed target", kind: "codex", config: { command: script, version: "0.179.0", timeoutMs: 5000, options: { hostAuthSeed: true } } },
    })).json().target.id;
    const seedRun = (await app.inject({
      method: "POST", url: `${base}/runs`, headers,
      payload: { suiteId: suite.id, targetId: seedTarget, idempotencyKey: "hardening-auth-seed" },
    })).json().run.id;
    await runWorkerOnce({ store, policy, evidenceStore });
    const seedDetail = (await app.inject({ method: "GET", url: `${base}/runs/${seedRun}`, headers })).json();
    assert.equal(seedDetail.trials[0].status, "error");
    assert.match(String(seedDetail.trials[0].error), /host auth seeding is disabled|SPECTRA_ALLOW_HOST_AUTH_SEED/i);
  } finally {
    restore("SPECTRA_ALLOW_LOCAL_RUNTIME_TARGETS", prevEnv.allowLocal);
    restore("SPECTRA_ALLOWED_RUNTIME_COMMANDS", prevEnv.allowedRuntime);
    restore("SPECTRA_ALLOWED_VERIFIER_COMMANDS", prevEnv.allowedVerifier);
    restore("SPECTRA_ALLOW_HOST_AUTH_SEED", prevEnv.allowAuthSeed);
  }
});
