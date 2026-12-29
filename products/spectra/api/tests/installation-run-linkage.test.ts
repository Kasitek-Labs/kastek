import test from "node:test";
import assert from "node:assert/strict";
import { destinationFacts, destinationFingerprint } from "@kasitek/evals-core";
import { encryptSecret } from "../src/crypto.js";
import { toolCallEvidenceForExecution } from "../src/run-evidence.js";
import { as, createTestApp, seedTestCatalog, session, TEST_SECRET_KEY } from "./helpers.js";

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

const SECRET_KEY = Buffer.from(TEST_SECRET_KEY, "hex");
const PUBLIC_LOOKUP = async () => [{ address: "93.184.216.34", family: 4 }];

function createInstallationServerMock(options: {
  agentId: string;
  tenantId: string;
  versions: Array<{ id: string; version: number; config?: Record<string, unknown> }>;
  deployments: Array<{ id: string; version_id: string }>;
  tools: Array<Record<string, unknown>>;
}) {
  const state = {
    identityStatus: 200,
    identityThrow: false,
    agentStatus: 200,
    toolsStatus: 200,
    tools: structuredClone(options.tools),
    versions: structuredClone(options.versions),
    deployments: structuredClone(options.deployments),
    tenantId: options.tenantId,
  };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/v1/auth/me") {
      if (state.identityThrow) throw new Error("network disconnected");
      if (state.identityStatus !== 200) return json(state.identityStatus, { error: { message: "auth failed" } });
      return json(200, { tenantId: state.tenantId, principalId: "operator-install", role: "admin" });
    }
    if (url.pathname === `/v1/agents/${encodeURIComponent(options.agentId)}`) {
      if (state.agentStatus !== 200) return json(state.agentStatus, { error: { message: "agent check failed" } });
      return json(200, {
        agent: { id: options.agentId, name: "Installed support agent" },
        versions: state.versions,
        deployments: state.deployments,
      });
    }
    if (url.pathname === "/v1/tools") {
      if (state.toolsStatus !== 200) return json(state.toolsStatus, { error: { message: "tools check failed" } });
      return json(200, { tools: state.tools });
    }
    return json(404, { error: { message: `unexpected ${url.pathname}` } });
  };
  return { state, fetchImpl };
}

test("plan and quick-run installation linkage resolves server-owned snapshots and pins old revisions", async () => {
  const mock = createInstallationServerMock({
    agentId: "agent-installed",
    tenantId: "tenant-install",
    versions: [
      { id: "version-1", version: 1, config: { toolIds: [] } },
      { id: "version-2", version: 2, config: { toolIds: [] } },
    ],
    deployments: [
      { id: "deployment-1", version_id: "version-1" },
      { id: "deployment-2", version_id: "version-2" },
    ],
    tools: [],
  });
  const { app, store } = await createTestApp({}, { fetchImpl: mock.fetchImpl, lookupImpl: PUBLIC_LOOKUP });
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

test("pre-run installation verification blocks disconnected servers, revoked access, and changed tool schemas without republishing", async () => {
  const baseTool = {
    id: "tool-ticket-1",
    name: "ticket_lookup",
    kind: "http",
    schema: { type: "object", properties: { ticketId: { type: "string" } }, required: ["ticketId"] },
    config: { url: "https://tickets.example.test/lookup" },
    status: "ready",
  };
  const altTool = {
    ...baseTool,
    id: "tool-ticket-alt",
    config: { url: "https://tickets.example.test/lookup-alt" },
  };
  const boundFingerprint = destinationFingerprint(destinationFacts(baseTool));
  const mock = createInstallationServerMock({
    agentId: "agent-prerun",
    tenantId: "tenant-prerun",
    versions: [{ id: "version-1", version: 1, config: { toolIds: ["tool-ticket-1"] } }],
    deployments: [{ id: "deployment-1", version_id: "version-1" }],
    tools: [baseTool, altTool],
  });
  const { app, store } = await createTestApp({}, { fetchImpl: mock.fetchImpl, lookupImpl: PUBLIC_LOOKUP });
  const { base, headers, workspaceId } = await workspaceBase(app, "prerun-verify@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const suiteId = suites[0].id as string;

  await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: { id: "prerun-profile", name: "Prerun profile" },
  });
  const published = await app.inject({ method: "POST", url: `${base}/profiles/prerun-profile/publish`, headers, payload: {} });
  assert.equal(published.statusCode, 201, published.body);
  const checksum = published.json().revision.checksum as string;

  const now = new Date().toISOString();
  const connectionId = "conn-prerun";
  const installationId = "inst-prerun";
  const baseUrl = "https://agents.example.test";
  await store.putWorkflow(workspaceId, "agent_connections", connectionId, {
    id: connectionId,
    workspaceId,
    label: "Prerun server",
    baseUrl,
    authType: "apiKey",
    encryptedApiKey: encryptSecret("agent-server-token", SECRET_KEY),
    tenantId: "tenant-prerun",
    createdAt: now,
    updatedAt: now,
  });
  await store.putWorkflow(workspaceId, "profile_installations", installationId, {
    schemaVersion: "1.0",
    id: installationId,
    workspaceId,
    profileId: "prerun-profile",
    profileRevision: 1,
    contentHash: checksum,
    connectionId,
    destinationId: `destination:${connectionId}:tenant-prerun`,
    tenantId: "tenant-prerun",
    baseUrl,
    destinationLabel: "Prerun server",
    agentId: "agent-prerun",
    deployedAgentName: "Prerun profile",
    versionId: "version-1",
    version: 1,
    deploymentId: "deployment-1",
    status: "installed",
    bindings: [
      {
        toolConfigId: "tc-ticket",
        destinationToolId: "tool-ticket-1",
        destinationFingerprint: boundFingerprint,
        state: "verified",
      },
    ],
    skippedToolConfigIds: [],
    selectedToolIds: ["tool-ticket-1"],
    permissions: [],
    capabilities: { upgrade: true, rebind: true, uninstall: false, manageOnServer: true },
    references: {
      profileId: "prerun-profile",
      profileRevision: 1,
      connectionId,
      destinationId: `destination:${connectionId}:tenant-prerun`,
      tenantId: "tenant-prerun",
      agentId: "agent-prerun",
      agentName: "Prerun profile",
      versionId: "version-1",
      version: 1,
      deploymentId: "deployment-1",
    },
    createdAt: now,
    updatedAt: now,
  });
  await store.putWorkflow(workspaceId, "profile_deployments", "dep-prerun-1", {
    id: "dep-prerun-1",
    profileId: "prerun-profile",
    revision: 1,
    contentHash: checksum,
    connectionId: `destination:${connectionId}:tenant-prerun`,
    agentId: "agent-prerun",
    versionId: "version-1",
    version: 1,
    deploymentId: "deployment-1",
    status: "deployed",
    deployedAt: now,
  });
  const target = await store.createTarget({
    workspaceId,
    name: "Prerun installed agent",
    kind: "nexus",
    config: {
      connectionId,
      agentId: "agent-prerun",
      versionId: "version-1",
      deploymentId: "deployment-1",
      baseUrl,
      agentName: "Prerun profile",
      agentVersion: 1,
    },
    sample: false,
  });
  const launch = (idempotencyKey: string) =>
    app.inject({
      method: "POST",
      url: `${base}/runs`,
      headers,
      payload: {
        suiteId,
        targetId: target.id,
        installation: { id: installationId, profileRevision: 1 },
        idempotencyKey,
      },
    });

  // 1. Disconnected server blocks launch.
  mock.state.identityStatus = 503;
  const disconnected = await launch("prerun-disconnected");
  assert.equal(disconnected.statusCode, 400, disconnected.body);
  assert.match(disconnected.json().error.message, /disconnected|unreachable/i);
  assert.match(disconnected.json().error.message, /without republishing/i);
  mock.state.identityStatus = 200;

  // 2. Revoked server access blocks launch.
  mock.state.identityStatus = 401;
  const revokedServer = await launch("prerun-revoked-server");
  assert.equal(revokedServer.statusCode, 400, revokedServer.body);
  assert.match(revokedServer.json().error.message, /revoked|permission/i);
  mock.state.identityStatus = 200;

  // 3. Revoked bound tool blocks launch even when another tool with the same name exists.
  mock.state.tools = [{ ...baseTool, status: "needs_auth" }, altTool];
  const revokedTool = await launch("prerun-revoked-tool");
  assert.equal(revokedTool.statusCode, 400, revokedTool.body);
  assert.match(revokedTool.json().error.message, /needs_auth|revoked/i);
  assert.match(revokedTool.json().error.message, /different account|rebind/i);

  // 4. Removed bound tool blocks launch without falling back to the alternate account.
  mock.state.tools = [altTool];
  const removedTool = await launch("prerun-removed-tool");
  assert.equal(removedTool.statusCode, 400, removedTool.body);
  assert.match(removedTool.json().error.message, /removed or revoked/i);
  assert.match(removedTool.json().error.message, /without republishing/i);

  // 5. Changed tool schema blocks launch and recommends rebinding without republishing.
  mock.state.tools = [
    {
      ...baseTool,
      schema: {
        type: "object",
        properties: { ticketId: { type: "string" }, tenantScope: { type: "string" } },
        required: ["ticketId", "tenantScope"],
      },
    },
    altTool,
  ];
  const schemaDrift = await launch("prerun-schema-drift");
  assert.equal(schemaDrift.statusCode, 400, schemaDrift.body);
  assert.match(schemaDrift.json().error.message, /schema or configuration changed/i);
  assert.match(schemaDrift.json().error.message, /without republishing/i);

  assert.equal((await store.listRuns(workspaceId)).length, 0);
  const unchangedRev = await store.getWorkflow(workspaceId, "profile_revisions", "prerun-profile:1");
  assert.equal(unchangedRev?.data.checksum, checksum);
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
