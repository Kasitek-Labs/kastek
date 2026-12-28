import test from "node:test";
import assert from "node:assert/strict";
import { encryptSecret } from "../src/crypto.js";
import { toolCallEvidenceForExecution } from "../src/run-evidence.js";
import { as, createTestApp, session, TEST_SECRET_KEY } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  return { workspaceId, headers: as(email), base: `/api/workspaces/${workspaceId}` };
}

const SECRET_KEY = Buffer.from(TEST_SECRET_KEY, "hex");

test("plan and quick-run installation linkage resolves server-owned snapshots and pins old revisions", async () => {
  const { app, store } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "run-linkage@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const sampleTargets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id as string;
  const fixtureTargetId = sampleTargets.find((target) => target.kind === "fixture").id as string;

  const createdProfile = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: { id: "installed-profile", name: "Installed profile", targetId: fixtureTargetId },
  });
  assert.equal(createdProfile.statusCode, 201, createdProfile.body);
  const published = await app.inject({ method: "POST", url: `${base}/profiles/installed-profile/publish`, headers, payload: {} });
  assert.equal(published.statusCode, 201, published.body);
  const revision1Checksum = published.json().revision.checksum as string;

  const connectionId = "conn-install-run";
  const installationId = "inst-install-run";
  const agentId = "agent-installed";
  const baseUrl = "https://agents.example.test";
  const now = new Date().toISOString();
  const destinationId = `destination:${connectionId}:tenant-install`;
  await store.putWorkflow(workspaceId, "agent_connections", connectionId, {
    id: connectionId,
    workspaceId,
    label: "Support destination",
    baseUrl,
    authType: "apiKey",
    encryptedApiKey: encryptSecret("agent-server-token", SECRET_KEY),
    tenantId: "tenant-install",
    principalId: "operator-install",
    role: "admin",
    serverVersion: "3.1.0",
    createdBy: "tester",
    createdAt: now,
    updatedAt: now,
  });
  const installationRecord = (revision: number, versionId: string, version: number, deploymentId: string, checksum: string) => ({
    schemaVersion: "1.0",
    id: installationId,
    workspaceId,
    profileId: "installed-profile",
    profileRevision: revision,
    contentHash: checksum,
    connectionId,
    destinationId,
    tenantId: "tenant-install",
    principalId: "operator-install",
    role: "admin",
    serverVersion: "3.1.0",
    baseUrl,
    destinationLabel: "Support destination",
    agentId,
    deployedAgentName: "Installed profile [spectra inst-install-run]",
    versionId,
    version,
    deploymentId,
    status: "installed",
    bindings: [],
    skippedToolConfigIds: [],
    selectedToolIds: [],
    permissions: [],
    capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
    references: {
      profileId: "installed-profile",
      profileRevision: revision,
      connectionId,
      destinationId,
      tenantId: "tenant-install",
      agentId,
      agentName: "Installed profile [spectra inst-install-run]",
      versionId,
      version,
      deploymentId,
    },
    createdAt: now,
    updatedAt: now,
  });
  await store.putWorkflow(workspaceId, "profile_installations", installationId, installationRecord(1, "version-1", 1, "deployment-1", revision1Checksum));
  await store.putWorkflow(workspaceId, "profile_deployments", "deployment-record-1", {
    id: "deployment-record-1",
    profileId: "installed-profile",
    revision: 1,
    contentHash: revision1Checksum,
    connectionId: destinationId,
    agentId,
    versionId: "version-1",
    version: 1,
    deploymentId: "deployment-1",
    status: "deployed",
    deployedAt: now,
  });
  const target = await store.createTarget({
    workspaceId,
    name: "Installed support agent",
    kind: "nexus",
    config: {
      connectionId,
      agentId,
      versionId: "version-1",
      deploymentId: "deployment-1",
      baseUrl,
      agentName: "Installed profile [spectra inst-install-run]",
      agentVersion: 1,
    },
    sample: false,
  });
  const environment = await app.inject({
    method: "POST",
    url: `${base}/environments`,
    headers,
    payload: {
      id: "env-connected-install",
      name: "Connected installation environment",
      lifecycle: "connected",
      adapter: { id: "nexus-agent-server" },
      connectionRef: connectionId,
    },
  });
  assert.equal(environment.statusCode, 201, environment.body);

  const basePlanPayload = {
    id: "installed-plan",
    name: "Installed plan",
    kind: "agent-change",
    profileId: "installed-profile",
    profileRevision: 1,
    suiteIds: [suiteId],
    targetId: target.id,
    environment: { id: "env-connected-install", revision: 1 },
    installation: { id: installationId },
  };

  // A target that does not point at the installed agent snapshot is rejected.
  const mismatchedTarget = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: { ...basePlanPayload, id: "installed-plan-bad-target", targetId: fixtureTargetId },
  });
  assert.equal(mismatchedTarget.statusCode, 400, mismatchedTarget.body);
  assert.match(mismatchedTarget.json().error.message, /Nexus target/i);

  // Cross-workspace installation ids are never resolved.
  const foreign = await workspaceBase(app, "foreign-install@example.com");
  await store.putWorkflow(foreign.workspaceId, "profile_installations", "foreign-installation", {
    ...installationRecord(1, "version-1", 1, "deployment-1", revision1Checksum),
    id: "foreign-installation",
    workspaceId: foreign.workspaceId,
  });
  const crossWorkspace = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: { ...basePlanPayload, id: "installed-plan-cross", installation: { id: "foreign-installation" } },
  });
  assert.equal(crossWorkspace.statusCode, 400, crossWorkspace.body);
  assert.match(crossWorkspace.json().error.message, /not found in this workspace/i);

  const createdPlan = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: basePlanPayload,
  });
  assert.equal(createdPlan.statusCode, 201, createdPlan.body);
  const created = createdPlan.json().plan;
  assert.equal(created.config.installation.id, installationId);
  assert.equal(created.config.installation.profileRevision, 1);
  assert.equal(created.config.installation.connectionId, connectionId);
  assert.equal(created.config.installation.agentId, agentId);
  assert.equal(created.config.installation.versionId, "version-1");
  assert.equal(created.config.installation.deploymentId, "deployment-1");
  assert.equal(created.pins.installation.deploymentId, "deployment-1");

  // Creating the plan and launching it never install or deploy a profile.
  const deploymentCountAfterPlan = (await store.listWorkflow(workspaceId, "profile_deployments")).length;
  const installationCountAfterPlan = (await store.listWorkflow(workspaceId, "profile_installations")).length;
  assert.equal(deploymentCountAfterPlan, 1);
  assert.equal(installationCountAfterPlan, 1);

  const firstLaunch = await app.inject({
    method: "POST",
    url: `${base}/plan-executions`,
    headers,
    payload: { planId: "installed-plan" },
  });
  assert.equal(firstLaunch.statusCode, 202, firstLaunch.body);
  const firstExecution = firstLaunch.json().execution;
  assert.equal(firstExecution.inputs.installation.id, installationId);
  assert.equal(firstExecution.inputs.installation.deploymentId, "deployment-1");
  const firstRunId = firstExecution.runIds[0] as string;
  const firstRunContext = await store.getWorkflow(workspaceId, "run_environments", firstRunId);
  assert.equal(firstRunContext?.data.installationId, installationId);
  assert.equal(firstRunContext?.data.connectionId, connectionId);
  assert.equal(firstRunContext?.data.agentId, agentId);
  assert.equal(firstRunContext?.data.deploymentId, "deployment-1");
  assert.equal(firstRunContext?.data.environmentId, "env-connected-install");
  assert.equal(firstRunContext?.data.profileRevision, 1);

  const quickRun = await app.inject({
    method: "POST",
    url: `${base}/runs`,
    headers,
    payload: {
      suiteId,
      targetId: target.id,
      environmentId: "env-connected-install",
      installation: { id: installationId, profileRevision: 1 },
      idempotencyKey: "quick-install-run-1",
    },
  });
  assert.equal(quickRun.statusCode, 201, quickRun.body);
  const quickRunContext = await store.getWorkflow(workspaceId, "run_environments", quickRun.json().run.id);
  assert.equal(quickRunContext?.data.installationId, installationId);
  assert.equal(quickRunContext?.data.deploymentId, "deployment-1");
  assert.equal(quickRunContext?.data.agentId, agentId);
  assert.equal((await store.listWorkflow(workspaceId, "profile_deployments")).length, 1);
  assert.equal((await store.listWorkflow(workspaceId, "profile_installations")).length, 1);

  // Upgrade the installation to revision 2. The existing plan must keep
  // executing the immutable revision-1 deployment snapshot, not follow latest.
  const edited = await app.inject({
    method: "PUT",
    url: `${base}/profiles/installed-profile`,
    headers,
    payload: {
      name: "Installed profile v2",
      instructions: "Use revised instructions.",
      model: { model: "openai/gpt-4.1-mini" },
      targetId: fixtureTargetId,
    },
  });
  assert.equal(edited.statusCode, 200, edited.body);
  const published2 = await app.inject({ method: "POST", url: `${base}/profiles/installed-profile/publish`, headers, payload: {} });
  assert.equal(published2.statusCode, 201, published2.body);
  const revision2Checksum = published2.json().revision.checksum as string;
  const upgradedAt = new Date(Date.now() + 1000).toISOString();
  await store.putWorkflow(workspaceId, "profile_installations", installationId, {
    ...installationRecord(2, "version-2", 2, "deployment-2", revision2Checksum),
    updatedAt: upgradedAt,
  });
  await store.putWorkflow(workspaceId, "profile_deployments", "deployment-record-2", {
    id: "deployment-record-2",
    profileId: "installed-profile",
    revision: 2,
    contentHash: revision2Checksum,
    connectionId: destinationId,
    agentId,
    versionId: "version-2",
    version: 2,
    deploymentId: "deployment-2",
    status: "deployed",
    deployedAt: upgradedAt,
  });
  const planAfterUpgrade = await app.inject({ method: "GET", url: `${base}/regression-plans/installed-plan`, headers });
  assert.equal(planAfterUpgrade.statusCode, 200, planAfterUpgrade.body);
  assert.equal(planAfterUpgrade.json().plan.freshness.stale, false, JSON.stringify(planAfterUpgrade.json().plan.freshness));

  const secondLaunch = await app.inject({
    method: "POST",
    url: `${base}/plan-executions`,
    headers,
    payload: { planId: "installed-plan" },
  });
  assert.equal(secondLaunch.statusCode, 202, secondLaunch.body);
  const secondRunId = secondLaunch.json().execution.runIds[0] as string;
  const secondRunContext = await store.getWorkflow(workspaceId, "run_environments", secondRunId);
  assert.equal(secondRunContext?.data.deploymentId, "deployment-1");
  assert.equal(secondRunContext?.data.versionId, "version-1");
  assert.equal(secondRunContext?.data.profileRevision, 1);
  assert.equal((await store.listWorkflow(workspaceId, "profile_deployments")).length, 2);

  // Once no deployment record for the pinned revision remains, launch fails
  // actionably instead of silently advancing to revision 2.
  await store.deleteWorkflow(workspaceId, "profile_deployments", "deployment-record-1");
  const missingSnapshotLaunch = await app.inject({
    method: "POST",
    url: `${base}/plan-executions`,
    headers,
    payload: { planId: "installed-plan" },
  });
  assert.equal(missingSnapshotLaunch.statusCode, 400, missingSnapshotLaunch.body);
  assert.match(missingSnapshotLaunch.json().error.message, /no .*deployment snapshot|pinned revision r1/i);

  const missingSnapshotQuick = await app.inject({
    method: "POST",
    url: `${base}/runs`,
    headers,
    payload: {
      suiteId,
      targetId: target.id,
      installation: { id: installationId, profileRevision: 1 },
      idempotencyKey: "quick-install-run-missing-snapshot",
    },
  });
  assert.equal(missingSnapshotQuick.statusCode, 400, missingSnapshotQuick.body);
  assert.match(missingSnapshotQuick.json().error.message, /revision r1|deployment snapshot/i);
});

test("run detail sanitizes known secret fields in tool-call evidence and reports availability explicitly", async () => {
  const { app, store } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "evidence-sanitize@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id as string;
  const targetId = targets.find((target) => target.kind === "fixture").id as string;

  const createdRun = await store.createRun({
    workspaceId,
    suiteId,
    targetId,
    idempotencyKey: "evidence-sanitize-run",
    createdBy: "tester",
    createdByEmail: "evidence-sanitize@example.com",
    createdByName: "Evidence Tester",
  });
  const trial = await store.claimNextTrial("evidence-worker", 30_000);
  assert.ok(trial);
  await store.completeTrial({
    trialId: trial.id,
    workerId: "evidence-worker",
    status: "passed",
    actual: "done",
    grades: [{ passed: true, message: "ok" }],
    passed: true,
    latencyMs: 1,
    costUsd: 0,
    error: null,
    completedAt: new Date().toISOString(),
    canonical: {
      engineVersion: "0.2.0",
      planId: "run:evidence:1",
      planDigest: "digest",
      suiteHash: "suite",
      trialFingerprint: "fingerprint",
      score: 1,
      passAtK: null,
      verdict: "passed",
      trial: {
        execution: {
          status: "completed",
          finalOutput: "done",
          transcript: [],
          toolCalls: [
            {
              id: "call-1",
              name: "ticket_lookup",
              arguments: { query: "ticket-123", apiKey: "sk-live-secret-value", header: "Bearer abcdef123456" },
              result: { ok: true, token: "provider-token-secret", customer: "ACME" },
              status: "ok",
            },
          ],
          approvals: [],
          metrics: { latencyMs: 1, turns: 1, toolCalls: 1 },
          atifV2: { coverage: { tools: "reported" } },
        },
      },
    },
  });

  const detail = await app.inject({ method: "GET", url: `${base}/runs/${createdRun.run.id}`, headers });
  assert.equal(detail.statusCode, 200, detail.body);
  const returnedTrial = detail.json().trials[0];
  assert.equal(returnedTrial.toolCallsAvailable, true);
  assert.equal(returnedTrial.toolCallsCount, 1);
  const toolCall = returnedTrial.canonical.trial.execution.toolCalls[0];
  assert.equal(toolCall.arguments.query, "ticket-123");
  assert.equal(toolCall.arguments.apiKey, "[REDACTED]");
  assert.equal(toolCall.arguments.header, "Bearer [REDACTED]");
  assert.equal(toolCall.result.customer, "ACME");
  assert.equal(toolCall.result.token, "[REDACTED]");
  assert.equal(JSON.stringify(detail.json()).includes("sk-live-secret-value"), false);
  assert.equal(JSON.stringify(detail.json()).includes("provider-token-secret"), false);

  const trajectory = await app.inject({
    method: "GET",
    url: `${base}/runs/${createdRun.run.id}/trials/${trial.id}/trajectory`,
    headers,
  });
  assert.equal(trajectory.statusCode, 200, trajectory.body);
  assert.equal(trajectory.json().toolCallsAvailable, true);
  assert.equal(trajectory.json().toolCallsCount, 1);
  assert.equal(JSON.stringify(trajectory.json()).includes("sk-live-secret-value"), false);
  assert.equal(JSON.stringify(trajectory.json()).includes("provider-token-secret"), false);

  assert.deepEqual(toolCallEvidenceForExecution({
    toolCalls: [],
    metrics: { toolCalls: 0 },
    atifV2: { coverage: { tools: "unavailable" } },
  }), {
    available: false,
    count: null,
    reason: "Runtime did not expose tool-call evidence for this trial.",
  });
  assert.deepEqual(toolCallEvidenceForExecution({
    toolCalls: [],
    metrics: { toolCalls: 0 },
  }), {
    available: true,
    count: 0,
  });
});
