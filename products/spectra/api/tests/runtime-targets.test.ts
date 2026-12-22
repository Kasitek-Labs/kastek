import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, session } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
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
});

test("worker executes a codex runtime target in an isolated workspace with runtime evidence and ATIF-ready canonical output", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "runtime-run@example.com");
  const dir = await mkdtemp(join(tmpdir(), "spectra-fake-codex-"));
  const script = join(dir, "fake-codex.mjs");
  await writeFile(script, `#!/usr/bin/env node
const args = process.argv.slice(2);
if (args.includes("--version")) { console.log("codex-cli 0.179.0"); process.exit(0); }
const prompt = args.at(-1) ?? "";
const reply = prompt.includes("refund") ? "Refunds are available within 30 days." : prompt.includes("open") ? "We are open Monday to Friday." : "Hello! How can I help?";
console.log(JSON.stringify({ type: "message", role: "assistant", content: reply }));
console.log(JSON.stringify({ type: "tool_call", id: "call-1", name: "shell", arguments: { cmd: "npm test" }, status: "ok", result: { exit: 0 } }));
console.log(JSON.stringify({ type: "model_call", inputTokens: 12, outputTokens: 4, costUsd: 0.001 }));
console.log(JSON.stringify({ type: "final", content: reply }));
`);
  await chmod(script, 0o755);
  const createdTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Local Codex", kind: "codex", config: { command: script, version: "0.179.0", timeoutMs: 10_000 } },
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
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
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
  assert.ok(detail.trialRuntimes, "runtime provenance exposed");
  const runtimeInfo = detail.trialRuntimes[greetingTrial.id];
  assert.equal(runtimeInfo.kind, "codex");
  assert.equal(runtimeInfo.version, "0.179.0");
  assert.equal(runtimeInfo.cleanupStatus, "cleaned");

  // Fail closed when the worker is not authorized to run local processes.
  const second = await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId, targetId, idempotencyKey: "runtime-codex-denied" } });
  assert.equal(second.statusCode, 201, second.body);
  await runWorkerOnce({ store, policy: { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 5000 }, evidenceStore });
  const denied = (await app.inject({ method: "GET", url: `${base}/runs/${second.json().run.id}`, headers })).json();
  assert.ok(denied.trials.some((trial: any) => trial.status === "error" && /runtime_runner_required|authorized local\/private runner/i.test(String(trial.error))));
  void workspaceId;
});
