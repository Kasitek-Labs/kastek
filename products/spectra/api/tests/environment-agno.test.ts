import test from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { OtlpTraceIngestor } from "@kasitek/evals-core";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session, TEST_SECRET_KEY } from "./helpers.js";

const DIGEST = "sha256:" + "c".repeat(64);
const POSTGRES_DIGEST = "sha256:" + "b".repeat(64);
const RUNTIME_REF = "localhost/spectra-agno-test:latest";
const PROVIDER_SECRET = "sk-provider-secret-value-1234567890";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

test("ephemeral Agno environment deploys the pinned Agno profile through AgentOS, injects per-trial OTLP env, executes and cleans up", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "agno-runner@example.com");
  await app.listen({ host: "127.0.0.1", port: 0 });
  const address = app.server.address();
  assert.ok(address && typeof address === "object");
  const appBaseUrl = `http://127.0.0.1:${address.port}`;
  const temp = await mkdtemp(join(tmpdir(), "spectra-agno-runner-"));
  const stateDir = join(temp, "state");
  const fakeBin = join(temp, "fake-podman");
  const rehearsalDir = resolve("tests/helpers/rehearsal");
  await writeFile(
    fakeBin,
    `#!/bin/sh\nexport EVALS_FAKE_PODMAN_STATE="${stateDir}"\nexec node "${join(rehearsalDir, "fake-podman.mjs")}" "$@"\n`,
  );
  await chmod(fakeBin, 0o755);
  const capabilitiesPath = join(temp, "host-capabilities.json");
  await writeFile(capabilitiesPath, JSON.stringify({
    capabilities: [{
      runnerId: "agno-test-runner",
      placement: "local",
      workspaceId: (await session(app, "agno-runner@example.com")).workspaceId,
      lifecycles: ["ephemeral"],
      adapters: ["agno"],
      capabilities: ["tool-calls"],
      available: true,
      resetModes: ["fresh"],
      approvedImages: [DIGEST, POSTGRES_DIGEST],
      approvedRuntimeRefs: [RUNTIME_REF],
      postgresImage: "postgres:16-alpine",
      postgresImageDigest: POSTGRES_DIGEST,
      maxConcurrency: 2,
    }],
  }));
  const bindingsPath = join(temp, "host-bindings.json");
  await writeFile(bindingsPath, JSON.stringify({ bindings: [] }));
  const previous = {
    capabilities: process.env.EVALS_HOST_CAPABILITIES_FILE,
    bindings: process.env.EVALS_HOST_BINDINGS_FILE,
    command: process.env.EVALS_CONTAINER_COMMAND,
  };
  process.env.EVALS_HOST_CAPABILITIES_FILE = capabilitiesPath;
  process.env.EVALS_HOST_BINDINGS_FILE = bindingsPath;
  process.env.EVALS_CONTAINER_COMMAND = fakeBin;

  try {
    const env = await app.inject({
      method: "POST",
      url: `${base}/environments`,
      headers,
      payload: {
        schemaVersion: "1.0",
        id: "env-agno-ephemeral",
        name: "Ephemeral Agno AgentOS",
        lifecycle: "ephemeral",
        adapter: { id: "agno", capabilities: ["tool-calls"] },
        runtimeRef: RUNTIME_REF,
        runtimeDigest: DIGEST,
        reset: { mode: "fresh" },
        retention: { mode: "destroy-on-completion" },
        resourceLimits: { cpu: 1, memoryMb: 512, diskMb: 512, pids: 128, timeoutSeconds: 60, maxCostUsd: 1 },
      },
    });
    assert.equal(env.statusCode, 201, env.body);

    const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
    const targetId = targets[0].id;
    const profile = await app.inject({
      method: "POST",
      url: `${base}/profiles`,
      headers,
      payload: {
        id: "agno-calc-profile",
        draft: {
          name: "Agno Live Profile",
          runtimeKind: "agno",
          instructions: "You are a precise arithmetic assistant. Always call the multiply tool for multiplication. Reply with only the final numeric result.",
          model: { provider: "openrouter", model: "openai/gpt-4o-mini" },
          tools: [{
            name: "multiply",
            type: "builtin",
            description: "Multiply two numbers",
            inputSchema: {
              type: "object",
              properties: { a: { type: "number" }, b: { type: "number" } },
              required: ["a", "b"],
            },
            toolkit: "calculator",
          }],
          targetId,
        },
      },
    });
    assert.equal(profile.statusCode, 201, profile.body);
    const published = await app.inject({ method: "POST", url: `${base}/profiles/agno-calc-profile/publish`, headers, payload: {} });
    assert.equal(published.statusCode, 201, published.body);

    const secret = await app.inject({ method: "PUT", url: `${base}/secrets`, headers, payload: { name: "agno-provider-key", value: PROVIDER_SECRET } });
    assert.equal(secret.statusCode, 200, secret.body);
    const connection = await app.inject({
      method: "POST",
      url: `${base}/connections/providers`,
      headers,
      payload: {
        id: "conn-agno-openrouter",
        name: "Agno OpenRouter",
        preset: "openrouter",
        baseUrl: "https://openrouter.ai/api/v1",
        model: "openai/gpt-4o-mini",
        authMode: "secret-ref",
        secretRef: "agno-provider-key",
      },
    });
    assert.equal(connection.statusCode, 201, connection.body);

    const suite = await app.inject({
      method: "POST",
      url: `${base}/suites`,
      headers,
      payload: {
        name: "Agno arithmetic",
        cases: [{
          id: "agno-calc",
          title: "Multiply",
          input: "Use the multiply tool to compute 19 * 23 and reply with only the number.",
          expected: "437",
          grader: { type: "contains", value: "437" },
        }],
      },
    });
    assert.equal(suite.statusCode, 201, suite.body);
    const suiteId = suite.json().suite.id;
    const submitted = await app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId,
        targetId,
        environmentId: "env-agno-ephemeral",
        environmentRevision: 1,
        profileId: "agno-calc-profile",
        profileRevision: 1,
        providerConnectionId: "conn-agno-openrouter",
        idempotencyKey: "agno-ephemeral-run",
      },
    });
    assert.equal(submitted.statusCode, 201, submitted.body);
    const runId = submitted.json().run.id;

    const ingestor = new OtlpTraceIngestor({ secret: TEST_SECRET_KEY });
    const policy = { allowHttpTargets: true, allowPrivateTargets: true, timeoutMs: 60_000 };
    let guard = 0;
    while (await runWorkerOnce({
      store,
      policy,
      evidenceStore,
      workerId: "agno-worker",
      resolveSecret: async (_workspaceId, name) => (name === "agno-provider-key" ? PROVIDER_SECRET : null),
      resolveOtlpToken: (input) => {
        const issued = ingestor.issueScopeToken({
          workspaceId: input.workspaceId,
          runId: input.runId,
          trialKey: input.trialId,
          taskId: input.caseId,
          trial: 1,
          suiteId: input.suiteId,
          ...(input.profileId ? { profileId: input.profileId } : {}),
        });
        return {
          token: issued.token,
          authorizationHeader: issued.authorizationHeader,
          endpoint: `${appBaseUrl}${issued.endpoint}`,
        };
      },
    })) {
      guard += 1;
      if (guard > 20) throw new Error("worker did not drain");
    }
    const detail = (await app.inject({ method: "GET", url: `${base}/runs/${runId}`, headers })).json();
    assert.equal(detail.run.status, "completed", JSON.stringify({ error: detail.run.error, trials: detail.trials.map((t: any) => ({ status: t.status, error: t.error })) }));
    assert.equal(detail.trials.length, 1);
    assert.equal(detail.trials[0].status, "passed", detail.trials[0].error ?? "");
    assert.equal(detail.trials[0].actual, "437");
    assert.equal(detail.environment.environmentId, "env-agno-ephemeral");
    assert.equal(detail.environment.environmentInfo.adapterId, "agno");
    assert.equal(detail.environment.environmentInfo.profileId, "agno-calc-profile");
    assert.equal(detail.environment.environmentInfo.profileRevision, 1);
    assert.equal(detail.environment.environmentInfo.deployedAgentId, "agno-live-profile");
    assert.equal(detail.environment.environmentInfo.deployedVersion, 1);
    assert.equal(detail.environment.environmentInfo.deploymentProtocol, "components");
    assert.equal(detail.environment.environmentInfo.otlpTraceInjected, true);
    assert.equal(detail.environment.environmentInfo.cleanupStatus, "cleaned");
    assert.ok(detail.trials[0].otlpEvidence, "per-trial OTLP spans attached to the Agno trial");
    assert.equal(detail.trials[0].otlpEvidence.schemaVersion, "ATIF-v2.0");
    assert.equal(detail.trials[0].canonical.trial.execution.atifV2.source, "converted");
    const trajectory = await app.inject({ method: "GET", url: `${base}/runs/${runId}/trials/${detail.trials[0].id}/trajectory`, headers });
    assert.equal(trajectory.statusCode, 200, trajectory.body);
    assert.equal(trajectory.json().sourceFormat, "ATIF-v2.0");
    assert.ok(trajectory.json().trajectory.steps.length >= 2);
    assert.equal(JSON.stringify(detail).includes(PROVIDER_SECRET), false, "provider secret is never persisted in run evidence");
    assert.equal(JSON.stringify(detail).includes("evals_otlp_v1."), false, "OTLP bearer token is never persisted in run evidence");

    const leases = (await app.inject({ method: "GET", url: `${base}/environment-leases`, headers })).json().leases as any[];
    assert.equal(leases.length, 1);
    assert.equal(leases[0].phase, "released");
    assert.equal(leases[0].cleanupStatus, "cleaned");
    assert.equal(leases[0].endpoint?.baseUrl?.startsWith("http://127.0.0.1:"), true);
    const quarantines = (await app.inject({ method: "GET", url: `${base}/environment-quarantines`, headers })).json().quarantines as any[];
    assert.equal(quarantines.length, 0);

    const agnoLog = (await readFile(join(stateDir, "logs", "agno-requests.jsonl"), "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.ok(agnoLog.some((entry) => entry.event === "request" && entry.path === "/components" && entry.method === "POST"), "profile deployed through real AgentOS /components API");
    assert.ok(agnoLog.some((entry) => entry.event === "request" && String(entry.path).endsWith("/runs") && entry.method === "POST"), "trial executed through real AgentOS run endpoint");
    const started = agnoLog.find((entry) => entry.event === "started");
    assert.equal(started?.securityKeyConfigured, true);
    assert.equal(started?.hasModelKey, true);
    assert.equal(started?.hasModelBaseUrl, true);
    assert.equal(started?.hasModelId, true);
    assert.equal(started?.hasOtlpEndpoint, true);
    assert.equal(started?.otlpProtocol, "http/json");
    assert.equal(started?.otlpService, "agno-agentos");
    assert.ok(agnoLog.some((entry) => entry.event === "otlp_export" && entry.ok === true), "runtime exported OTLP spans with the per-trial token");
  } finally {
    await app.close().catch(() => undefined);
    const restore = (key: string, value: string | undefined) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    };
    restore("EVALS_HOST_CAPABILITIES_FILE", previous.capabilities);
    restore("EVALS_HOST_BINDINGS_FILE", previous.bindings);
    restore("EVALS_CONTAINER_COMMAND", previous.command);
  }
});
