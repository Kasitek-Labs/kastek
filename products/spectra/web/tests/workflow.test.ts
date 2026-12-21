import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ApiError } from "../src/lib/managed";
import {
  WorkflowUnsupportedError,
  createDirectWorkflowClient,
  createManagedWorkflowClient,
  isDirtyText,
  isUnsupportedError,
  normalizeCapture,
  normalizeCapturePreview,
  normalizeConnections,
  normalizeDataset,
  normalizeDatasetPreview,
  normalizeDirectPlan,
  normalizeDirectProfileDetail,
  normalizeDirectProfileSummary,
  normalizeExecution,
  normalizeGrader,
  normalizeManagedPlan,
  normalizeManagedProfile,
  normalizePlanPreview,
  normalizeRegression,
  normalizeTrustCheck,
  workflowErrorMessage,
} from "../src/lib/workflow";
import type { DirectConnection } from "../src/lib/types";
import { clearAllDirectTokens, setDirectToken } from "../src/lib/direct";
import { createMemoryDpopKeyStore, generateDpopKey, setDpopKeyStore, storeDpopKey } from "../src/lib/dpop";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

const directConnection: DirectConnection = {
  id: "pair-workflow",
  pairingId: "pair-workflow",
  workspaceId: "11111111-1111-4111-8111-111111111111",
  name: "Local",
  baseUrl: "http://127.0.0.1:4320",
  apiVersion: "1.0",
  serverVersion: "0.2.0",
  workspaceName: "Local workspace",
  serverId: "esrv_workflow",
  serverName: "Workflow fixture",
  serverKeyThumbprint: "workflow-thumbprint",
  issuer: "http://127.0.0.1:3180",
  capabilities: ["profiles", "datasets", "regressionPlans"],
  permissions: ["read", "run", "write"],
  lastConnectedAt: "2026-12-20T00:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function recordFetch(
  handler: (url: string, init: RequestInit) => Response,
  calls: Array<{ url: string; init: RequestInit }>,
): typeof fetch {
  return (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

test("normalizers map managed profile summaries, revisions and plan freshness", () => {
  const profile = normalizeManagedProfile({
    id: "support-agent",
    name: "Support agent",
    description: "Replies",
    lifecycle: "draft",
    currentRevision: 2,
    latestChecksum: "abc",
    hasUnpublishedChanges: true,
    linkedSuites: [{ id: "support-smoke", name: "Smoke", version: 3 }],
    baseline: { status: "active" },
    plans: [{ id: "nightly" }],
    lastRun: { id: "run-1" },
    updatedAt: "2026-12-20T01:02:03.000Z",
    draft: { name: "Support agent" },
  });
  assert.equal(profile.id, "support-agent");
  assert.equal(profile.lifecycle, "draft");
  assert.equal(profile.currentRevision, 2);
  assert.equal(profile.hasUnpublishedChanges, true);
  assert.deepEqual(profile.linkedSuiteIds, ["support-smoke"]);
  assert.deepEqual(profile.affectedPlans, ["nightly"]);
  assert.equal(profile.baselineStatus, "active");
  assert.equal(profile.lastRunId, "run-1");

  const detail = normalizeDirectProfileDetail({
    profile: { id: "support-agent", title: "Support agent", revision: 2, contentHash: "h2" },
    draft: { id: "support-agent", title: "Draft" },
    lifecycle: { status: "draft", suites: ["smoke"], publishedRevision: 2, updatedAt: "2026-12-20T00:00:00.000Z" },
    revisions: [
      { revision: 1, contentHash: "h1", createdAt: "2026-12-18T00:00:00.000Z", title: "v1" },
      { revision: 2, contentHash: "h2", createdAt: "2026-12-19T00:00:00.000Z", title: "v2" },
    ],
    affectedPlans: [{ id: "nightly" }],
  });
  assert.deepEqual(detail.revisions.map((item) => item.revision), [2, 1]);
  assert.equal(detail.hasUnpublishedChanges, true);
  assert.deepEqual(detail.affectedPlans, ["nightly"]);
  assert.deepEqual(detail.linkedSuiteIds, ["smoke"]);

  const summary = normalizeDirectProfileSummary({
    profile: { id: "support-agent", title: "Support agent", revision: 2, contentHash: "h2" },
    lifecycle: { status: "published", suites: ["smoke"] },
    hasDraft: true,
    affectedPlans: ["nightly"],
    lastRunId: "run-9",
  });
  assert.equal(summary.hasUnpublishedChanges, true);
  assert.equal(summary.lastRunId, "run-9");
  assert.equal(summary.name, "Support agent");
});

test("normalizers map managed and direct regression plans and previews honestly", () => {
  const managed = normalizeManagedPlan({
    id: "nightly",
    name: "Nightly",
    description: "desc",
    kind: "agent-change",
    status: "active",
    revision: 4,
    config: { name: "Nightly", suiteIds: ["smoke"] },
    freshness: { stale: true, changedInputs: ["target changed"] },
    inputFingerprint: "fp",
    updatedAt: "2026-12-20T00:00:00.000Z",
  });
  assert.equal(managed.revision, 4);
  assert.equal(managed.freshness.stale, true);
  assert.deepEqual(managed.freshness.changedInputs, ["target changed"]);

  const direct = normalizeDirectPlan({
    id: "release",
    revision: 3,
    status: "published",
    plan: { id: "release", name: "Release", comparisonMode: "platform-release", suites: ["smoke"] },
    freshness: {
      staleProfiles: [{ profileId: "support", plannedRevision: 1, latestRevision: 2 }],
      staleSuites: [{ suiteId: "smoke", plannedHash: "a", currentHash: "b" }],
    },
  });
  assert.equal(direct.comparisonMode, "platform-release");
  assert.equal(direct.freshness.stale, true);
  assert.equal(direct.freshness.changedInputs.length, 2);

  const managedPreview = normalizePlanPreview(
    { valid: false, blockers: ["Target missing"], warnings: ["Stale profile"], checks: [{ name: "target", ok: false, message: "missing" }] },
    "managed",
  );
  assert.equal(managedPreview.valid, false);
  assert.deepEqual(managedPreview.blockers, ["Target missing"]);
  assert.deepEqual(managedPreview.warnings, ["Stale profile"]);
  assert.equal(managedPreview.checks[0]?.ok, false);

  const directPreview = normalizePlanPreview(
    { valid: true, preview: { ok: true, blockers: [], warnings: ["Reuses baseline"], checks: [], counts: { runs: 2 }, matrix: [{ profileId: "p", suiteId: "s", targetId: "t", cases: 3 }] } },
    "direct",
  );
  assert.equal(directPreview.valid, true);
  assert.deepEqual(directPreview.warnings, ["Reuses baseline"]);
  assert.equal(directPreview.matrix?.[0]?.cases, 3);
  assert.equal(directPreview.counts?.runs, 2);
});

test("normalizers map executions, datasets, graders, trust, regressions and captures", () => {
  const managedExecution = normalizeExecution(
    {
      id: "ex-1",
      planId: "plan-1",
      planRevision: 2,
      planName: "Nightly",
      status: "completed",
      verdict: "failing",
      blockers: ["Run cancelled"],
      runIds: ["run-1"],
      runs: [{ id: "run-1", suiteId: "smoke", status: "completed", passedCases: 2, totalCases: 3, passRate: 0.66 }],
      progress: { totalRuns: 1, completedRuns: 1, regressed: 1, minPassRate: 0.66 },
      createdAt: "2026-12-20T00:00:00.000Z",
    },
    "managed",
  );
  assert.equal(managedExecution.verdict, "failing");
  assert.equal(managedExecution.progress?.regressed, 1);
  assert.equal(managedExecution.runs[0]?.passRate, 0.66);

  const directExecution = normalizeExecution(
    {
      id: "ex-2",
      planId: "plan-1",
      planRevision: 1,
      status: "completed",
      plan: { id: "plan-1", name: "Release", comparisonMode: "platform-release" },
      jobs: [
        {
          runId: "run-2",
          status: "completed",
          job: { suiteId: "smoke" },
          attempts: [{ runId: "run-2", summary: { totalTasks: 4, passedTasks: 3, passAt1: 0.75 } }],
        },
      ],
      gateVerdict: { verdict: "fail", reasons: [{ severity: "error", message: "Regression found" }], newFailures: ["case-1"] },
    },
    "direct",
  );
  assert.equal(directExecution.verdict, "failing");
  assert.deepEqual(directExecution.blockers, ["Regression found"]);
  assert.equal(directExecution.progress?.regressed, 1);
  assert.equal(directExecution.runs[0]?.passRate, 0.75);

  const dataset = normalizeDataset({
    id: "ds-1",
    name: "Tickets",
    version: "2",
    format: "jsonl",
    sha256: "deadbeef",
    rowCount: 2,
    columns: ["input", "expected"],
    sample: [{ input: "hi", expected: "hello" }],
    pinned: true,
  });
  assert.equal(dataset.rowCount, 2);
  assert.equal(dataset.pinned, true);
  assert.equal(dataset.sha256, "deadbeef");

  const preview = normalizeDatasetPreview({
    preview: {
      valid: false,
      format: "jsonl",
      rowCount: 1,
      columns: ["input"],
      sample: [{ input: "x" }],
      diagnostics: [{ row: 2, code: "invalid_json", message: "Bad JSON" }],
    },
  });
  assert.equal(preview.valid, false);
  assert.match(preview.errors[0] ?? "", /Row 2: invalid_json Bad JSON/);

  const grader = normalizeGrader({
    id: "g-1",
    name: "Contains refund",
    description: "desc",
    grader: { type: "contains", value: "refund", ignoreCase: true },
    qualification: { status: "qualified", method: "deterministic_samples", calibratedAt: "2026-12-20T00:00:00.000Z", sampleCount: 2 },
    qualificationSamples: [{ actual: "We refund", expected: "", shouldPass: true }],
    history: [{ action: "created" }],
  });
  assert.equal(grader.grader.type, "contains");
  assert.equal(grader.qualification.status, "qualified");
  assert.equal(grader.qualification.sampleCount, 2);
  assert.equal(grader.qualificationSamples[0]?.shouldPass, true);

  const trust = normalizeTrustCheck({
    trust: { status: "trusted", capability: { network: false }, checks: [{ name: "fixture", ok: true }], blockers: [], checkedAt: "2026-12-20T00:00:00.000Z" },
  });
  assert.equal(trust.status, "trusted");
  assert.equal(trust.checks[0]?.ok, true);
  assert.equal(trust.capability?.network, false);

  const managedRegression = normalizeRegression(
    {
      regression: {
        id: "reg-1",
        runId: "run-1",
        baselineRunId: "run-0",
        suiteId: "smoke",
        caseId: "c1",
        title: "Order lookup",
        expected: "Track order",
        baselineActual: "Track order",
        candidateActual: "No idea",
        explanation: "Regressed",
        status: "waived",
        waiver: { reason: "Known flake", actorId: "u1" },
        resolution: null,
        history: [{ action: "waived", reason: "Known flake" }],
      },
    },
    "managed",
  );
  assert.equal(managedRegression.status, "waived");
  assert.equal(managedRegression.waiver?.reason, "Known flake");
  assert.equal(managedRegression.resolution, null);
  assert.equal(managedRegression.history?.length, 1);

  const directRegression = normalizeRegression(
    {
      regression: {
        id: "reg-2",
        candidateRunId: "run-2",
        taskId: "task-1",
        status: "resolved",
        deltaPp: 50,
        baselinePassed: 1,
        baselineAttempts: 1,
        candidatePassed: 0,
        candidateAttempts: 1,
        linkedFixRunId: "run-3",
        history: [{ action: "resolved" }],
      },
      triage: { owner: "local-owner" },
    },
    "direct",
  );
  assert.equal(directRegression.runId, "run-2");
  assert.equal(directRegression.caseId, "task-1");
  assert.equal(directRegression.ownerId, "local-owner");
  assert.equal(directRegression.resolution?.linkedFixRunId, "run-3");
  assert.equal(directRegression.waiver, null);

  const capture = normalizeCapture({
    capture: {
      id: "cap-1",
      runId: "run-1",
      caseId: "c1",
      title: "Capture",
      input: "in",
      expected: "exp",
      actual: "act",
      status: "draft_ready",
      redactions: [{ path: "input", rule: "email" }],
      provenance: { runId: "run-1", trialFingerprint: "fp" },
      destinationSuiteId: "smoke",
    },
  });
  assert.equal(capture.status, "draft_ready");
  assert.equal(capture.redactions[0]?.rule, "email");
  assert.equal(capture.provenance.trialFingerprint, "fp");

  const capturePreview = normalizeCapturePreview({
    trialId: "trial-1",
    execution: { input: "Where is my order?", expected: "Order status", actual: "Refund", error: null },
    redactions: [{ path: "input", reason: "email" }],
    provenance: { runId: "run-1", suiteId: "smoke" },
  });
  assert.equal(capturePreview.input, "Where is my order?");
  assert.equal(capturePreview.actual, "Refund");
  assert.equal(capturePreview.redactions[0]?.rule, "email");
});

test("connection normalizer keeps Spectra server, agent targets, providers, runners and agent servers distinct", () => {
  const managed = normalizeConnections(
    {
      spectraServer: { id: "ws-1", name: "Team", apiBase: "/api/workspaces/ws-1", authMode: "ory", rbac: { role: "owner" } },
      agentTargets: [{ id: "target-1", name: "Fixture", kind: "agent-target" }],
      providers: [{ id: "prov-1", name: "OpenAI", preset: "openai", baseUrl: "https://api.openai.com/v1", authMode: "secret-ref", secretRef: "OPENAI_API_KEY" }],
      privateRunners: [{ id: "runner-1", name: "CI", status: "active" }],
      oauth: { supported: false, replacement: "Use Ory PKCE" },
    },
    "managed",
  );
  assert.equal(managed.spectraServer?.name, "Team");
  assert.equal(managed.agentTargets.length, 1);
  assert.equal(managed.providers[0]?.secretRef, "OPENAI_API_KEY");
  assert.equal(managed.privateRunners[0]?.id, "runner-1");
  assert.equal(managed.oauth.supported, false);
  assert.match(managed.oauth.replacement ?? "", /Ory PKCE/);

  const direct = normalizeConnections(
    {
      spectraServer: { id: "http://127.0.0.1:4320", baseUrl: "http://127.0.0.1:4320" },
      connections: [{ id: "conn-1", label: "Agent server", baseUrl: "https://agents.example.com" }],
      agentTargets: [{ id: "target-2", name: "Direct target", adapter: "fixture" }],
    },
    "direct",
  );
  assert.equal(direct.spectraServer?.id, "http://127.0.0.1:4320");
  assert.equal(direct.agentServers?.length, 1);
  assert.equal(direct.agentServers?.[0]?.kind, "agent-server");
  assert.equal(direct.agentServers?.[0]?.label, "Agent server");
  assert.equal(direct.providers.length, 0);
  assert.equal(direct.privateRunners.length, 0);
  assert.equal(direct.oauth.supported, true);
});

test("managed workflow client issues workspace-scoped requests and surfaces API errors", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  globalThis.fetch = recordFetch((url, init) => {
    if (url.includes("/profiles/support/publish")) return jsonResponse({ error: { code: "PROFILE_INVALID", message: "Draft does not validate", issues: [{ path: "name", message: "required" }] } }, 400);
    if (url.includes("/profiles/support/revisions")) return jsonResponse({ revisions: [{ revision: 2, checksum: "h2", publishedAt: "2026-12-20T00:00:00.000Z" }] });
    if (url.includes("/profiles/support")) return jsonResponse({ profile: { id: "support", name: "Support", lifecycle: "published", currentRevision: 2, linkedSuiteIds: [] } });
    if (url.includes("/profiles?")) return jsonResponse({ profiles: [{ id: "support", name: "Support", lifecycle: "published", currentRevision: 2, linkedSuiteIds: [] }] });
    if (url.includes("/regression-plans/presets")) return jsonResponse({ presets: [{ id: "quick-smoke", name: "Quick smoke", comparisonMode: "agent-change" }] });
    if (url.includes("/regression-plans/plan-1/preview")) return jsonResponse({ preview: { ok: true, blockers: [], warnings: [], checks: [] } });
    if (url.includes("/regression-plans/plan-1")) return jsonResponse({ plan: { id: "plan-1", name: "Plan", kind: "agent-change", status: "active", revision: 1, config: { name: "Plan" }, freshness: { stale: false, changedInputs: [] } } });
    if (url.includes("/datasets/preview")) return jsonResponse({ preview: { valid: true, format: "jsonl", rowCount: 1, columns: ["input"], sample: [{ input: "x" }], errors: [] } });
    return jsonResponse({});
  }, calls);
  const client = createManagedWorkflowClient("ws-123");
  assert.equal(client.mode, "managed");
  assert.equal(client.capabilities.providers ?? true, true);
  assert.equal(client.capabilities.hostedConnections, true);
  assert.equal(client.capabilities.privateRunners, true);
  assert.equal(client.capabilities.oauth, "managed-replacement");

  const profiles = await client.listProfiles({ includeArchived: true, lifecycle: "published" });
  assert.equal(profiles[0]?.id, "support");
  const listCall = calls.at(-1)!;
  assert.match(listCall.url, /\/api\/workspaces\/ws-123\/profiles\?includeArchived=1&lifecycle=published$/);
  assert.equal(listCall.init.credentials, "include");

  const detail = await client.getProfile("support");
  assert.equal(detail.revisions[0]?.revision, 2);
  assert.equal(calls.some((call) => call.url.endsWith("/profiles/support/revisions")), true);

  const presets = await client.listPlanPresets();
  assert.equal(presets[0]?.id, "quick-smoke");
  assert.match(calls.at(-1)!.url, /\/api\/workspaces\/ws-123\/regression-plans\/presets$/);

  const preview = await client.previewSavedPlan("plan-1");
  assert.equal(preview.valid, true);

  const datasetPreview = await client.previewDataset({ format: "jsonl", content: '{"input":"x"}\n' });
  assert.equal(datasetPreview.rowCount, 1);
  const previewCall = calls.at(-1)!;
  assert.equal(previewCall.init.method, "POST");
  assert.deepEqual(JSON.parse(String(previewCall.init.body)), { format: "jsonl", content: '{"input":"x"}\n' });

  await assert.rejects(
    () => client.publishProfile("support"),
    (error: unknown) => error instanceof ApiError && error.status === 400 && error.code === "PROFILE_INVALID" && error.issues?.[0]?.path === "name",
  );

  // Managed validate turns ApiError issues into a validation result.
  globalThis.fetch = recordFetch(
    () => jsonResponse({ error: { code: "PROFILE_INVALID", message: "bad", issues: [{ path: "model", message: "required" }] } }, 400),
    calls,
  );
  const validation = await client.validateProfile({ name: "x" });
  assert.equal(validation.ok, false);
  assert.deepEqual(validation.issues, [{ path: "model", message: "required" }]);

  // Hosted agent-server OAuth and API-key connections are real routes.
  globalThis.fetch = recordFetch(
    (url) => {
      if (url.includes("/connections/oauth/start")) return jsonResponse({ sessionId: "oauth-session-1", authUrl: "https://agents.example.com/ui/oauth/authorize?state=s1" });
      if (url.includes("/connections/oauth/status")) {
        return jsonResponse({
          status: "ready",
          connection: { id: "agent-c1", label: "OAuth agent", baseUrl: "https://agents.example.com", authType: "oauth", hasApiKey: true },
          agents: [{ id: "agent-1", name: "Agent One" }],
        });
      }
      if (url.includes("/connections/agent-servers")) {
        return jsonResponse({ connection: { id: "agent-c2", label: "API agent", baseUrl: "https://agents.example.com", authType: "apiKey" }, agents: [{ id: "agent-2" }] });
      }
      if (url.includes("/connections/health")) {
        return jsonResponse({ connections: [{ id: "agent-c2", health: { status: "healthy", ok: true, agentCount: 1 } }] });
      }
      return jsonResponse({});
    },
    calls,
  );
  const oauthStarted = await client.startOauth({ baseUrl: "https://agents.example.com", label: "OAuth agent" });
  assert.equal(oauthStarted.sessionId, "oauth-session-1");
  assert.match(String(oauthStarted.authUrl), /\/ui\/oauth\/authorize/);
  const oauthReady = await client.oauthSession("oauth-session-1");
  assert.equal(oauthReady.status, "ready");
  const agentConnected = await client.connectAgentServer({ baseUrl: "https://agents.example.com", apiKey: "agent-key", label: "API agent" });
  assert.equal((agentConnected.connection as Record<string, unknown>).id, "agent-c2");
  const health = await client.connectionHealth("agent-c2");
  assert.equal((health[0].health as Record<string, unknown>).status, "healthy");
  assert.equal(calls.at(-1)!.url.endsWith("/connections/health?id=agent-c2"), true);
});

test("direct workflow client uses DPoP-paired security and maps legacy routes", async () => {
  setDpopKeyStore(createMemoryDpopKeyStore());
  clearAllDirectTokens();
  const key = await generateDpopKey();
  await storeDpopKey({ pairingId: directConnection.id, privateKey: key.privateKey, publicJwk: key.publicJwk, createdAt: new Date().toISOString() });
  setDirectToken(directConnection.id, "secret-token", Date.now() + 120_000, directConnection.permissions);
  const calls: Array<{ url: string; init: RequestInit }> = [];
  globalThis.fetch = recordFetch((url) => {
    if (url.includes("/api/agent-profiles/summaries")) return jsonResponse({ summaries: [{ profile: { id: "p1", title: "P1", revision: 1 }, lifecycle: { status: "published", suites: [] }, hasDraft: false }] });
    if (url.includes("/api/agent-profiles/p1/detail")) return jsonResponse({ profile: { id: "p1", title: "P1", revision: 1 }, lifecycle: { status: "published", suites: [] }, revisions: [] });
    if (url.includes("/api/regression-plans/presets")) return jsonResponse({ presets: [{ id: "full-release", name: "Full release", comparisonMode: "full-release" }] });
    if (url.includes("/api/regression-plans")) return jsonResponse({ plans: [{ id: "plan-1", revision: 2, status: "published", plan: { id: "plan-1", name: "Plan", comparisonMode: "full-release" }, freshness: {} }] });
    if (url.includes("/api/datasets/revisions")) return jsonResponse({ datasets: [{ name: "tickets", versions: [{ id: "d1", version: "1", digest: "abc", rowCount: 2 }] }] });
    if (url.includes("/api/datasets")) return jsonResponse({ datasets: [{ id: "d1", name: "tickets", version: "1", format: "jsonl", sha256: "abc", rowCount: 2 }] });
    if (url.includes("/api/regression-triage")) return jsonResponse({ items: [{ regression: { id: "r1", title: "Reg", status: "open", candidateRunId: "run-1", taskId: "task-1" }, triage: { owner: "local-owner" } }], counts: {} });
    if (url.includes("/api/captures/review")) return jsonResponse({ trialId: "t1", execution: { input: "in", expected: "exp", actual: "act" }, redactions: [], provenance: {} });
    if (url.includes("/api/connections")) return jsonResponse({ connections: [{ id: "c1", label: "Agent server", baseUrl: "https://agents.example.com" }] });
    if (url.includes("/api/suites?enriched=1")) return jsonResponse({ suites: [{ id: "support", path: "suites/support.yaml", title: "Support", taskCount: 1 }] });
    if (url.endsWith("/api/targets/preview")) return jsonResponse({ ok: true, capabilities: { transcript: true }, blockers: [], warnings: [] });
    if (url.includes("/api/targets")) return jsonResponse({ targets: [] });
    if (url.includes("/api/agent-profiles/p1")) return jsonResponse({ profile: { id: "p1" } });
    return jsonResponse({});
  }, calls);
  const client = createDirectWorkflowClient(directConnection, "secret-token");
  assert.equal(client.mode, "direct");
  assert.equal(client.capabilities.profiles, true);
  assert.equal(client.capabilities.datasets, true);
  assert.equal(client.capabilities.targetTrust, true);
  assert.equal(client.capabilities.targetLiveTest, false);
  assert.equal(client.capabilities.privateRunners, false);
  assert.equal(client.capabilities.oauth, "direct-agent");

  const profiles = await client.listProfiles({ includeArchived: true });
  assert.equal(profiles[0]?.id, "p1");
  const call = calls.at(-1)!;
  assert.equal(call.url, "http://127.0.0.1:4320/api/agent-profiles/summaries?includeArchived=1");
  assert.equal(call.init.credentials, "omit");
  assert.equal(call.init.redirect, "error");
  assert.equal((call.init.headers as Record<string, string>).authorization, "DPoP secret-token");
  assert.match((call.init.headers as Record<string, string>).dpop, /^eyJ/);
  assert.equal(call.init.cache, "no-store");

  const presets = await client.listPlanPresets();
  assert.equal(presets[0]?.id, "full-release");
  const plans = await client.listPlans(true);
  assert.equal(plans[0]?.revision, 2);
  assert.equal(plans[0]?.comparisonMode, "full-release");
  assert.match(calls.find((item) => item.url.includes("/api/regression-plans?"))!.url, /includeArchived=1$/);

  const revisions = await client.datasetRevisions();
  assert.equal(revisions[0]?.versions[0]?.digest, "abc");

  const datasets = await client.listDatasets();
  assert.equal(datasets[0]?.sha256, "abc");

  const regressions = await client.listRegressions({ q: "reg" });
  assert.equal(regressions[0]?.ownerId, "local-owner");

  const preview = await client.previewDirectCapture({ runId: "run-1", taskId: "task-1", trial: 2 });
  assert.equal(preview.provenance.source, "direct-capture-review");
  assert.match(calls.at(-1)!.url, /\/api\/captures\/review\?runId=run-1&taskId=task-1&trial=2$/);

  const overview = await client.connectionsOverview();
  assert.equal(overview.spectraServer?.id, directConnection.id);
  assert.equal(overview.agentServers?.length, 1);
  assert.equal(overview.providers.length, 0);
  assert.equal(overview.privateRunners.length, 0);

  // Direct triage requires a note for resolve and maps assign to a note/owner.
  const callsBefore = calls.length;
  await assert.rejects(() => client.transitionRegression("r1", { action: "resolve" }), /reason or note is required/i);
  assert.equal(calls.length, callsBefore);
  await client.transitionRegression("r1", { action: "assign", assigneeId: "local-owner", note: "taking it" });
  assert.deepEqual(JSON.parse(String(calls.at(-1)!.init.body)), { action: "note", owner: "local-owner", note: "taking it" });

  const trust = await client.trustCheck("t1");
  assert.equal(trust.status, "verified");
  assert.equal(trust.capability?.transcript, true);
  assert.match(calls.at(-1)!.url, /\/api\/targets\/preview$/);
  assert.deepEqual(JSON.parse(String(calls.at(-1)!.init.body)), { suitePath: "suites/support.yaml", targetId: "t1" });
});

test("direct workflow client reports unsupported capabilities instead of mocking hosted features", async () => {
  let fetchCalls = 0;
  globalThis.fetch = (async () => {
    fetchCalls += 1;
    return jsonResponse({});
  }) as typeof fetch;
  const client = createDirectWorkflowClient(directConnection, "tok");

  const expectUnsupported = async (fn: () => Promise<unknown>, replacement?: RegExp) => {
    await assert.rejects(fn, (error: unknown) => {
      assert.equal(error instanceof WorkflowUnsupportedError, true);
      assert.equal(isUnsupportedError(error), true);
      assert.equal((error as WorkflowUnsupportedError).code, "UNSUPPORTED");
      if (replacement) {
        const text = `${(error as WorkflowUnsupportedError).message} ${(error as WorkflowUnsupportedError).replacement ?? ""}`;
        assert.match(text, replacement);
      }
      return true;
    });
  };

  await expectUnsupported(() => client.listGraders(), /suite files/i);
  await expectUnsupported(() => client.createGrader({ name: "x" }));
  await expectUnsupported(() => client.qualifyGrader("g1"));
  await expectUnsupported(() => client.invalidateGrader("g1", "reason"));
  await expectUnsupported(() => client.pinDataset("d1", true), /immutable/i);
  await expectUnsupported(() => client.listCaptures(), /trial capture review/i);
  await expectUnsupported(() => client.publishCapture("c1", { confirm: true }));
  await expectUnsupported(() => client.syncRegressions("run-1"), /\/api\/regressions/i);
  await expectUnsupported(() => client.providerPresets(), /per Agents connection/i);
  await expectUnsupported(() => client.createProvider({}));
  await expectUnsupported(() => client.listRunners(), /hosted Spectra workspaces/i);
  await expectUnsupported(() => client.createRunner({}));
  await expectUnsupported(() => client.launchExecution({ planId: "plan-1", runnerId: "runner-1" }), /direct server/i);
  assert.equal(fetchCalls, 0);
});

test("json parsing and dirty-state helpers guard editors honestly", () => {
  assert.equal(isDirtyText("{\"a\": 1}", "{\"a\": 1}"), false);
  assert.equal(isDirtyText("{\"a\": 2}", "{\"a\": 1}"), true);
  assert.equal(workflowErrorMessage(new Error("boom")), "boom");
  assert.equal(workflowErrorMessage(new WorkflowUnsupportedError("no", "use this")), "no");
  assert.match(workflowErrorMessage(new WorkflowUnsupportedError("no")), /^no$/);
});

test("workflow client templates match managed and direct profile schemas", () => {
  const managed = createManagedWorkflowClient("ws");
  const managedTemplate = managed.newProfileTemplate("support");
  assert.equal(managedTemplate.name, "support");
  assert.equal(typeof managedTemplate.instructions, "string");
  assert.equal("id" in managedTemplate, false);
  assert.match(managed.profileDraftPlaceholder(), /"model"/);

  const direct = createDirectWorkflowClient(directConnection, "tok");
  const directTemplate = direct.newProfileTemplate("support");
  assert.equal(directTemplate.id, "support");
  assert.equal(directTemplate.title, "support");
  assert.equal(typeof directTemplate.agent, "object");
});
