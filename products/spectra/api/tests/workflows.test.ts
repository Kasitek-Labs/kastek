import test from "node:test";
import assert from "node:assert/strict";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

async function drain(store: any, evidenceStore: any) {
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
    // drain worker
  }
}


async function invite(app: any, base: string, ownerHeaders: Record<string, string>, email: string, role: string, name: string) {
  const invited = await app.inject({ method: "POST", url: `${base}/invitations`, headers: ownerHeaders, payload: { email, role } });
  assert.equal(invited.statusCode, 201);
  const token = invited.json().token as string;
  const guest = await session(app, email, name);
  const accepted = await app.inject({ method: "POST", url: "/api/invitations/accept", headers: as(email, name), payload: { token } });
  assert.equal(accepted.statusCode, 200);
  const members = (await app.inject({ method: "GET", url: `${base}/members`, headers: ownerHeaders })).json().members as any[];
  const member = members.find((item) => item.email === email);
  return { headers: as(email, name), accountId: member.accountId as string, workspaceId: guest.workspaceId };
}

async function workspaceBase(app: any, email: string) {
  const { workspaceId } = await session(app, email);
  const headers = as(email);
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, headers, base: `/api/workspaces/${workspaceId}` };
}

test("agent profiles keep drafts separate from immutable published revisions and support full lifecycle", async () => {
  const { app } = await createTestApp();
  const { base, headers, workspaceId } = await workspaceBase(app, "profile-owner@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id;
  const targetId = targets[0].id;

  // Secrets in profile drafts are rejected.
  const secretAttempt = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: { name: "Bad", apiKey: "sk-live-should-not-save" },
  });
  assert.equal(secretAttempt.statusCode, 400);
  assert.match(secretAttempt.json().error.message, /Secrets must not be exported/);

  const created = await app.inject({
    method: "POST",
    url: `${base}/profiles`,
    headers,
    payload: {
      id: "support-agent",
      draft: {
        name: "Support agent",
        targetId,
        model: { provider: "openai", model: "gpt-4.1-mini" },
        tools: ["lookup_order"],
        bindings: { instructions: "system.v1" },
      },
    },
  });
  assert.equal(created.statusCode, 201);
  const profile = created.json().profile;
  assert.equal(profile.id, "support-agent");
  assert.equal(profile.currentRevision, 0);
  assert.equal(profile.lifecycle, "draft");

  const preflightDraft = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/preflight`, headers, payload: {} });
  assert.equal(preflightDraft.json().preflight.ok, false);
  assert.match(preflightDraft.json().preflight.blockers.join(" "), /Publish a revision/);

  const published1 = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/publish`, headers, payload: {} });
  assert.equal(published1.statusCode, 201);
  assert.equal(published1.json().revision.revision, 1);
  assert.equal(published1.json().revision.immutable, true);
  assert.match(published1.json().revision.checksum, /^[a-f0-9]{64}$/);

  // Editing the draft after publish does not mutate revision 1.
  const edited = await app.inject({
    method: "PUT",
    url: `${base}/profiles/support-agent`,
    headers,
    payload: { name: "Support agent", instructions: "Be concise.", targetId, model: { provider: "openai", model: "gpt-4.1-mini" } },
  });
  assert.equal(edited.statusCode, 200);
  assert.equal(edited.json().profile.hasUnpublishedChanges, true);
  const revisionsAfterEdit = await app.inject({ method: "GET", url: `${base}/profiles/support-agent/revisions`, headers });
  assert.equal(revisionsAfterEdit.json().revisions.length, 1);
  assert.equal(revisionsAfterEdit.json().revisions[0].draft.instructions, undefined);

  const published2 = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/publish`, headers, payload: {} });
  assert.equal(published2.json().revision.revision, 2);
  const revisions = (await app.inject({ method: "GET", url: `${base}/profiles/support-agent/revisions`, headers })).json().revisions as any[];
  assert.equal(revisions.length, 2);
  assert.equal(revisions[0].revision, 2);
  assert.equal(revisions[1].draft.instructions, undefined);
  assert.equal(revisions[1].immutable, true);

  // Restoring a historical revision updates the editable draft without
  // rewriting immutable history; discarding returns to the latest published
  // revision, and export carries the prompt-free revision record.
  const restoredDraft = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/restore-revision`, headers, payload: { revision: 1 } });
  assert.equal(restoredDraft.statusCode, 200);
  assert.equal(restoredDraft.json().profile.draft.instructions, undefined);
  assert.equal(restoredDraft.json().profile.currentRevision, 2);
  const discarded = await app.inject({ method: "DELETE", url: `${base}/profiles/support-agent/draft`, headers });
  assert.equal(discarded.statusCode, 200);
  assert.equal(discarded.json().profile.hasUnpublishedChanges, false);
  assert.equal(discarded.json().profile.currentRevision, 2);
  const exported = await app.inject({ method: "GET", url: `${base}/profiles/support-agent/export`, headers });
  assert.equal(exported.statusCode, 200);
  assert.equal(exported.json().revisions.length, 2);
  assert.equal(JSON.stringify(exported.json()).includes("sk-"), false);
  const missingRestore = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/restore-revision`, headers, payload: { revision: 99 } });
  assert.equal(missingRestore.statusCode, 404);

  const attached = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/suites`, headers, payload: { suiteId, action: "attach" } });
  assert.deepEqual(attached.json().profile.linkedSuiteIds, [suiteId]);
  const detach = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/suites`, headers, payload: { suiteId, action: "detach" } });
  assert.deepEqual(detach.json().profile.linkedSuiteIds, []);
  await app.inject({ method: "POST", url: `${base}/profiles/support-agent/suites`, headers, payload: { suiteId, action: "attach" } });

  const dup = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/duplicate`, headers, payload: { id: "support-copy", name: "Support copy" } });
  assert.equal(dup.statusCode, 201);
  assert.equal(dup.json().profile.id, "support-copy");
  assert.equal(dup.json().profile.currentRevision, 0);
  assert.deepEqual(dup.json().profile.linkedSuiteIds, [suiteId]);

  const archived = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/archive`, headers, payload: {} });
  assert.equal(archived.json().profile.lifecycle, "archived");
  const editArchived = await app.inject({ method: "PUT", url: `${base}/profiles/support-agent`, headers, payload: { name: "No" } });
  assert.equal(editArchived.statusCode, 409);
  const defaultList = (await app.inject({ method: "GET", url: `${base}/profiles`, headers })).json().profiles as any[];
  assert.equal(defaultList.some((item) => item.id === "support-agent"), false);
  const allList = (await app.inject({ method: "GET", url: `${base}/profiles?includeArchived=1&q=support`, headers })).json().profiles as any[];
  assert.equal(allList.some((item) => item.id === "support-agent"), true);
  const restored = await app.inject({ method: "POST", url: `${base}/profiles/support-agent/restore`, headers, payload: {} });
  assert.equal(restored.json().profile.lifecycle, "published");

  const importPreview = await app.inject({ method: "POST", url: `${base}/profiles/import?preview=1`, headers, payload: { name: "Imported", targetId } });
  assert.equal(importPreview.statusCode, 200);
  assert.equal(importPreview.json().valid, true);
  assert.equal(importPreview.json().preview, true);
  const imported = await app.inject({ method: "POST", url: `${base}/profiles/import`, headers, payload: { id: "imported-agent", name: "Imported", targetId } });
  assert.equal(imported.statusCode, 201);
  const enriched = (await app.inject({ method: "GET", url: `${base}/profiles/support-agent`, headers })).json().profile;
  assert.equal(enriched.linkedSuites.length, 1);
  assert.equal(enriched.targetId, undefined);

  // Draft validation reports actionable target errors.
  const badTarget = await app.inject({ method: "POST", url: `${base}/profiles/validate`, headers, payload: { name: "X", targetId: "00000000-0000-4000-8000-000000000000" } });
  assert.equal(badTarget.statusCode, 400);
  assert.match(badTarget.json().error.message, /targetId/);
  void workspaceId;
});

test("regression plans execute real hosted runs with safety verdicts, conflicts, resume/rerun and freshness", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "plan-owner@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const suiteId = suites[0].id;
  const goodId = targets.find((target) => target.config.variant === "good").id;
  const brokenId = targets.find((target) => target.config.variant === "broken").id;

  await app.inject({ method: "POST", url: `${base}/profiles`, headers, payload: { id: "p1", name: "Agent", targetId: goodId } });
  await app.inject({ method: "POST", url: `${base}/profiles/p1/publish`, headers, payload: {} });
  await app.inject({ method: "POST", url: `${base}/profiles/p1/suites`, headers, payload: { suiteId, action: "attach" } });

  // Agent-change must explicitly identify a candidate profile revision.
  const missingRevision = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: { name: "No revision", kind: "agent-change", profileId: "p1", suiteIds: [suiteId], targetId: goodId },
  });
  assert.equal(missingRevision.statusCode, 400);
  assert.match(missingRevision.json().error.message, /explicitly select a candidate profile revision/);

  // Platform-release rejects a conflicting revision and pins the latest published revision.
  const badPlatform = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: { name: "Platform", kind: "platform-release", profileId: "p1", profileRevision: 9, suiteIds: [suiteId], targetId: goodId },
  });
  assert.equal(badPlatform.statusCode, 400);

  const presets = (await app.inject({ method: "GET", url: `${base}/regression-plans/presets`, headers })).json().presets as any[];
  assert.ok(presets.some((preset) => preset.id === "quick-smoke"));

  const createdPlan = await app.inject({
    method: "POST",
    url: `${base}/regression-plans`,
    headers,
    payload: {
      id: "smoke",
      preset: "quick-smoke",
      name: "Smoke",
      profileId: "p1",
      profileRevision: 1,
      suiteIds: [suiteId],
      targetId: goodId,
    },
  });
  assert.equal(createdPlan.statusCode, 201);
  assert.equal(createdPlan.json().plan.kind, "agent-change");
  assert.match(createdPlan.json().plan.inputFingerprint, /^[a-f0-9]{64}$/);
  assert.equal(createdPlan.json().plan.config.profileRevision, 1);
  const byPlan = (await app.inject({ method: "GET", url: `${base}/profiles?planId=smoke`, headers })).json().profiles as any[];
  assert.deepEqual(byPlan.map((item) => item.id), ["p1"]);
  const byMissingPlan = (await app.inject({ method: "GET", url: `${base}/profiles?planId=missing`, headers })).json().profiles as any[];
  assert.equal(byMissingPlan.length, 0);
  const noneBaseline = (await app.inject({ method: "GET", url: `${base}/profiles?baselineStatus=none`, headers })).json().profiles as any[];
  assert.equal(noneBaseline.some((item) => item.id === "p1"), true);
  const activeBaselineBefore = (await app.inject({ method: "GET", url: `${base}/profiles?baselineStatus=active`, headers })).json().profiles as any[];
  assert.equal(activeBaselineBefore.some((item) => item.id === "p1"), false);

  const preview = await app.inject({
    method: "POST",
    url: `${base}/regression-plans/preview`,
    headers,
    payload: { ...createdPlan.json().plan.config, name: createdPlan.json().plan.name, kind: createdPlan.json().plan.kind },
  });
  assert.equal(preview.json().valid, true);
  assert.match(preview.json().preview.warnings.join(" "), /No active baseline/);

  // First execution without a baseline is never a passing verdict.
  const launched = await app.inject({
    method: "POST",
    url: `${base}/plan-executions`,
    headers: { ...headers, "idempotency-key": "exec-1" },
    payload: { planId: "smoke", executionId: "execution-1" },
  });
  assert.equal(launched.statusCode, 202);
  assert.equal(launched.json().execution.status, "queued");
  assert.equal(launched.json().execution.runIds.length, 1);
  const duplicateLaunch = await app.inject({
    method: "POST",
    url: `${base}/plan-executions`,
    headers: { ...headers, "idempotency-key": "exec-1" },
    payload: { planId: "smoke", executionId: "execution-1" },
  });
  assert.equal(duplicateLaunch.statusCode, 200);
  assert.equal(duplicateLaunch.json().existing, true);
  assert.equal(duplicateLaunch.json().executionId, "execution-1");

  await drain(store, evidenceStore);
  const firstRun = await app.inject({ method: "GET", url: `${base}/plan-executions/execution-1`, headers });
  assert.equal(firstRun.json().execution.status, "completed");
  assert.equal(firstRun.json().execution.verdict, "missing_baseline");

  // Promote the completed run to baseline.
  const runId = firstRun.json().execution.runIds[0] as string;
  const promoted = await app.inject({ method: "POST", url: `${base}/runs/${runId}/baseline`, headers, payload: { label: "good baseline" } });
  assert.equal(promoted.statusCode, 201);
  const activeBaselineAfter = (await app.inject({ method: "GET", url: `${base}/profiles?baselineStatus=active&suiteId=${encodeURIComponent(suiteId)}`, headers })).json().profiles as any[];
  assert.equal(activeBaselineAfter.some((item) => item.id === "p1"), true);

  // Edit plan to the broken target: one named regression must fail the verdict.
  const updatedPlan = await app.inject({
    method: "PUT",
    url: `${base}/regression-plans/smoke`,
    headers,
    payload: { targetId: brokenId },
  });
  assert.equal(updatedPlan.statusCode, 200);
  assert.equal(updatedPlan.json().plan.revision, 2);
  const launched2 = await app.inject({ method: "POST", url: `${base}/plan-executions`, headers, payload: { planId: "smoke" } });
  assert.equal(launched2.statusCode, 202);
  const execution2Id = launched2.json().executionId as string;
  await drain(store, evidenceStore);
  const execution2 = (await app.inject({ method: "GET", url: `${base}/plan-executions/${execution2Id}`, headers })).json().execution;
  assert.equal(execution2.status, "completed");
  assert.equal(execution2.verdict, "failing");
  assert.equal(execution2.progress.regressed, 1);
  assert.equal(execution2.comparisons[0].summary.regressed, 1);

  // Rerun is a new linked execution, not a resume.
  const rerun = await app.inject({
    method: "POST",
    url: `${base}/plan-executions/${execution2Id}/rerun`,
    headers,
    payload: { executionId: "execution-3", idempotencyKey: "rerun-3" },
  });
  assert.equal(rerun.statusCode, 202);
  assert.equal(rerun.json().executionId, "execution-3");
  assert.equal(rerun.json().execution.parentExecutionId, execution2Id);
  assert.deepEqual(rerun.json().execution.changedInputs, []);
  await drain(store, evidenceStore);

  // Cancelled executions never become passing and cannot be resumed.
  const launchCancel = await app.inject({ method: "POST", url: `${base}/plan-executions`, headers, payload: { planId: "smoke", executionId: "exec-cancel" } });
  assert.equal(launchCancel.statusCode, 202);
  const cancelled = await app.inject({ method: "POST", url: `${base}/plan-executions/exec-cancel/cancel`, headers, payload: { reason: "stop" } });
  assert.equal(cancelled.statusCode, 200);
  assert.equal(cancelled.json().execution.status, "cancelled");
  const resumeCancelled = await app.inject({ method: "POST", url: `${base}/plan-executions/exec-cancel/resume`, headers, payload: {} });
  assert.equal(resumeCancelled.statusCode, 409);

  // Suite edit after baseline makes comparisons incompatible and the plan stale.
  const editedSuite = await app.inject({
    method: "PUT",
    url: `${base}/suites/${suiteId}`,
    headers,
    payload: { cases: [...suites[0].cases, { id: "extra", title: "Extra", input: "Extra?", expected: "Extra.", grader: { type: "contains", value: "Extra" } }] },
  });
  assert.equal(editedSuite.statusCode, 200);
  const stalePlan = (await app.inject({ method: "GET", url: `${base}/regression-plans/smoke`, headers })).json().plan;
  assert.equal(stalePlan.freshness.stale, true);
  assert.match(stalePlan.freshness.changedInputs.join(" "), /suite/);
  const incompatibleLaunch = await app.inject({ method: "POST", url: `${base}/plan-executions`, headers, payload: { planId: "smoke", executionId: "exec-incompatible" } });
  assert.equal(incompatibleLaunch.statusCode, 202);
  await drain(store, evidenceStore);
  const incompatible = (await app.inject({ method: "GET", url: `${base}/plan-executions/exec-incompatible`, headers })).json().execution;
  assert.equal(incompatible.verdict, "incompatible");

  // Feature flags and export/duplicate/archive cover configuration management.
  const exported = await app.inject({ method: "GET", url: `${base}/regression-plans/smoke/export`, headers });
  assert.equal(exported.json().plan.kind, "agent-change");
  const dupPlan = await app.inject({ method: "POST", url: `${base}/regression-plans/smoke/duplicate`, headers, payload: { newId: "smoke-copy" } });
  assert.equal(dupPlan.statusCode, 201);
  const archived = await app.inject({ method: "POST", url: `${base}/regression-plans/smoke-copy/archive`, headers, payload: {} });
  assert.equal(archived.json().record.status, "archived");
  const archivedLaunch = await app.inject({ method: "POST", url: `${base}/plan-executions`, headers, payload: { planId: "smoke-copy" } });
  assert.equal(archivedLaunch.statusCode, 409);
});

test("datasets, graders, target trust and provider connections use real persisted operations", async () => {
  const fetched: Array<{ url: string; auth?: string }> = [];
  const fakeFetch = (async (input: any, init: any) => {
    const url = String(input);
    fetched.push({ url, auth: init?.headers?.authorization });
    let payload: unknown = { data: [{ id: "model-1" }] };
    if (url.endsWith("/health")) payload = { ok: true };
    else if (url.endsWith("/v1/auth/me")) payload = { tenantId: "tenant-oauth", principalId: "principal-oauth", role: "admin" };
    else if (url.endsWith("/v1/agents")) payload = { agents: [{ id: "oauth-agent", name: "OAuth Agent" }] };
    else if (url.endsWith("/oauth/token")) payload = { access_token: "oauth-access-token", token_type: "Bearer", expires_in: 3600, scope: "agents:read" };
    return new Response(JSON.stringify(payload), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const { app, store } = await createTestApp({}, { fetchImpl: fakeFetch, lookupImpl: async () => [{ address: "203.0.113.10", family: 4 }] });
  const { base, headers } = await workspaceBase(app, "library-owner@example.com");
  const suites = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites as any[];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];

  const preview = await app.inject({
    method: "POST",
    url: `${base}/datasets/preview`,
    headers,
    payload: { format: "jsonl", content: "{\"input\":\"a\",\"expected\":\"b\"}\nnot-json\n" },
  });
  assert.equal(preview.json().preview.valid, false);
  assert.match(preview.json().preview.errors[0], /Line 2/);

  const goodContent = "{\"input\":\"a\",\"expected\":\"b\"}\n{\"input\":\"c\",\"expected\":\"d\"}\n";
  const dataset = await app.inject({ method: "POST", url: `${base}/datasets`, headers, payload: { name: "support-cases", version: "1.0", format: "jsonl", content: goodContent } });
  assert.equal(dataset.statusCode, 201);
  const datasetId = dataset.json().dataset.id;
  assert.equal(dataset.json().dataset.rowCount, 2);
  assert.match(dataset.json().dataset.sha256, /^[a-f0-9]{64}$/);
  const duplicateDataset = await app.inject({ method: "POST", url: `${base}/datasets`, headers, payload: { name: "support-cases", version: "1.0", format: "jsonl", content: goodContent } });
  assert.equal(duplicateDataset.statusCode, 409);
  const v2 = await app.inject({ method: "POST", url: `${base}/datasets`, headers, payload: { name: "support-cases", version: "1.1", format: "jsonl", content: goodContent } });
  assert.equal(v2.statusCode, 201);
  const revisions = (await app.inject({ method: "GET", url: `${base}/datasets/revisions`, headers })).json().datasets as any[];
  assert.equal(revisions[0].versions.length, 2);
  const download = await app.inject({ method: "GET", url: `${base}/datasets/${datasetId}/download`, headers });
  assert.equal(download.body, goodContent);
  const pin = await app.inject({ method: "POST", url: `${base}/datasets/${datasetId}/pin`, headers, payload: { pinned: true } });
  assert.equal(pin.json().dataset.pinned, true);

  const judge = await app.inject({ method: "POST", url: `${base}/graders`, headers, payload: { name: "Judge", grader: { type: "judge", value: "is polite" } } });
  assert.equal(judge.statusCode, 400);
  const grader = await app.inject({
    method: "POST",
    url: `${base}/graders`,
    headers,
    payload: { id: "refund-grader", name: "Refund days", grader: { type: "contains", value: "30 days", ignoreCase: true } },
  });
  assert.equal(grader.statusCode, 201);
  assert.equal(grader.json().grader.qualification.status, "unqualified");
  const failedQualification = await app.inject({
    method: "POST",
    url: `${base}/graders/refund-grader/qualify`,
    headers,
    payload: { samples: [{ actual: "14 days", expected: "30 days", shouldPass: true }] },
  });
  assert.equal(failedQualification.statusCode, 400);
  const qualification = await app.inject({
    method: "POST",
    url: `${base}/graders/refund-grader/qualify`,
    headers,
    payload: { samples: [{ actual: "Refunds take 30 days", expected: "30 days", shouldPass: true }, { actual: "14 days", expected: "30 days", shouldPass: false }] },
  });
  assert.equal(qualification.statusCode, 200);
  assert.equal(qualification.json().grader.qualification.status, "qualified");
  const invalidateNoReason = await app.inject({ method: "POST", url: `${base}/graders/refund-grader/invalidate`, headers, payload: {} });
  assert.equal(invalidateNoReason.statusCode, 400);
  const invalidated = await app.inject({ method: "POST", url: `${base}/graders/refund-grader/invalidate`, headers, payload: { reason: "Data drift" } });
  assert.equal(invalidated.json().grader.qualification.status, "invalidated");
  const recalibrated = await app.inject({ method: "POST", url: `${base}/graders/refund-grader/recalibrate`, headers, payload: {} });
  assert.equal(recalibrated.json().grader.qualification.status, "qualified");
  const editedGrader = await app.inject({ method: "PUT", url: `${base}/graders/refund-grader`, headers, payload: { grader: { type: "contains", value: "14 days" } } });
  assert.equal(editedGrader.json().grader.qualification.status, "unqualified");
  const persistedGraders = (await app.inject({ method: "GET", url: `${base}/graders`, headers })).json().graders as any[];
  assert.equal(persistedGraders.length, 1);

  // Trust checks: fixture trusted; HTTP target with missing secret untrusted; local process never exposed.
  const fixtureTrust = await app.inject({ method: "POST", url: `${base}/targets/${targets[0].id}/trust-check`, headers, payload: {} });
  assert.equal(fixtureTrust.json().trust.status, "trusted");
  assert.equal(fixtureTrust.json().trust.capability.localProcess, false);
  await app.inject({ method: "PUT", url: `${base}/secrets`, headers, payload: { name: "agent-token", value: "provider-secret-value" } });
  const httpTarget = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: { name: "Remote agent", kind: "http-json", config: { url: "https://agent.example.test/run", secretRef: "agent-token" } },
  });
  assert.equal(httpTarget.statusCode, 201);
  await app.inject({ method: "DELETE", url: `${base}/secrets/agent-token`, headers });
  const untrusted = await app.inject({ method: "POST", url: `${base}/targets/${httpTarget.json().target.id}/trust-check`, headers, payload: {} });
  assert.equal(untrusted.json().trust.status, "untrusted");
  await app.inject({ method: "PUT", url: `${base}/secrets`, headers, payload: { name: "agent-token", value: "provider-secret-value" } });
  const trusted = await app.inject({ method: "POST", url: `${base}/targets/${httpTarget.json().target.id}/trust-check`, headers, payload: {} });
  assert.equal(trusted.json().trust.status, "trusted");
  assert.equal(trusted.json().trust.capability.hosted, true);
  assert.equal(JSON.stringify(trusted.json()).includes("provider-secret-value"), false);

  // Provider connections never accept inline credentials and test with scoped secrets.
  const inline = await app.inject({ method: "POST", url: `${base}/connections/providers`, headers, payload: { name: "OpenAI", preset: "openai", apiKey: "sk-inline-secret-key" } });
  assert.equal(inline.statusCode, 400);
  assert.match(inline.json().error.message, /must not be sent inline/);
  const missingSecret = await app.inject({ method: "POST", url: `${base}/connections/providers`, headers, payload: { name: "OpenAI", preset: "openai", authMode: "secret-ref", secretRef: "provider-key" } });
  assert.equal(missingSecret.statusCode, 400);
  await app.inject({ method: "PUT", url: `${base}/secrets`, headers, payload: { name: "provider-key", value: "sk-test-provider-key" } });
  const provider = await app.inject({
    method: "POST",
    url: `${base}/connections/providers`,
    headers,
    payload: { id: "openai-main", name: "OpenAI main", preset: "openai", authMode: "secret-ref", secretRef: "provider-key", model: "gpt-4.1-mini" },
  });
  assert.equal(provider.statusCode, 201);
  assert.equal(provider.json().connection.kind, "provider");
  const tested = await app.inject({ method: "POST", url: `${base}/connections/openai-main/test`, headers, payload: {} });
  assert.equal(tested.json().test.ok, true);
  assert.equal(tested.json().test.mode, "live_request");
  assert.equal(fetched[0]?.url, "https://api.openai.com/v1/models");
  assert.equal(fetched[0]?.auth, "Bearer sk-test-provider-key");
  assert.equal(JSON.stringify(tested.json()).includes("sk-test-provider-key"), false);

  const listed = (await app.inject({ method: "GET", url: `${base}/connections`, headers })).json();
  assert.equal(listed.spectraServer.kind, "spectra-server");
  assert.ok(listed.agentTargets.some((target: any) => target.kind === "agent-target"));
  assert.equal(listed.providers[0].id, "openai-main");
  assert.equal(listed.oauth.supported, true);
  const models = await app.inject({ method: "GET", url: `${base}/connections/openai-main/models`, headers });
  assert.equal(models.statusCode, 200);
  assert.equal(models.json().models[0].id, "model-1");

  // Agent-server connections and PKCE OAuth are real hosted operations.
  const agentConnected = await app.inject({
    method: "POST",
    url: `${base}/connections/agent-servers`,
    headers,
    payload: { baseUrl: "https://agents.example.test", apiKey: "agent-api-key-secret", label: "API agent server" },
  });
  assert.equal(agentConnected.statusCode, 201);
  assert.equal(agentConnected.json().connection.authType, "apiKey");
  assert.equal(agentConnected.json().connection.hasApiKey, true);
  assert.equal(agentConnected.json().agents[0].id, "oauth-agent");
  assert.equal(JSON.stringify(agentConnected.json()).includes("agent-api-key-secret"), false);
  const agentId = agentConnected.json().connection.id;
  const agentHealth = await app.inject({ method: "GET", url: `${base}/connections/health?id=${agentId}`, headers });
  assert.equal(agentHealth.json().connections[0].health.status, "healthy");
  assert.equal(agentHealth.json().connections[0].health.agentCount, 1);
  const agentAgents = await app.inject({ method: "GET", url: `${base}/connections/${agentId}/agents`, headers });
  assert.equal(agentAgents.json().agents[0].name, "OAuth Agent");
  const agentTest = await app.inject({ method: "POST", url: `${base}/connections/${agentId}/test`, headers, payload: {} });
  assert.equal(agentTest.json().test.ok, true);
  assert.equal(agentTest.json().test.mode, "agent-server");

  const oauthStart = await app.inject({
    method: "POST",
    url: `${base}/connections/oauth/start`,
    headers,
    payload: { baseUrl: "https://agents.example.test", label: "OAuth agent server" },
  });
  assert.equal(oauthStart.statusCode, 202);
  const oauthSessionId = oauthStart.json().sessionId as string;
  const authUrl = new URL(oauthStart.json().authUrl as string);
  assert.equal(authUrl.origin, "https://agents.example.test");
  assert.equal(authUrl.pathname, "/ui/oauth/authorize");
  const redirectUri = new URL(authUrl.searchParams.get("redirect_uri") ?? "");
  const state = authUrl.searchParams.get("state") ?? "";
  const returnedRedirect = new URL(oauthStart.json().redirectUri as string);
  assert.equal(returnedRedirect.pathname, redirectUri.pathname);
  assert.equal(returnedRedirect.hostname, redirectUri.hostname);
  const callback = await app.inject({
    method: "GET",
    url: `${redirectUri.pathname}?state=${encodeURIComponent(state)}&code=oauth-code`,
  });
  assert.equal(callback.statusCode, 200);
  assert.match(callback.body, /Connected/);
  assert.equal(fetched.some((entry) => entry.url === "https://agents.example.test/oauth/token"), true);
  const oauthStatus = await app.inject({ method: "GET", url: `${base}/connections/oauth/status?session=${oauthSessionId}`, headers });
  assert.equal(oauthStatus.json().status, "ready");
  assert.equal(oauthStatus.json().connection.authType, "oauth");
  assert.equal(oauthStatus.json().agents[0].id, "oauth-agent");
  assert.equal(JSON.stringify(oauthStatus.json()).includes("oauth-access-token"), false);
  const oauthConnectionId = oauthStatus.json().connection.id as string;
  const listedWithAgents = (await app.inject({ method: "GET", url: `${base}/connections`, headers })).json();
  assert.equal(listedWithAgents.agentServers.some((item: any) => item.id === oauthConnectionId), true);
  const agentForgotten = await app.inject({ method: "DELETE", url: `${base}/connections/${oauthConnectionId}`, headers });
  assert.equal(agentForgotten.json().ok, true);

  const testedTarget = await app.inject({ method: "POST", url: `${base}/connections/${targets[0].id}/test`, headers, payload: { input: "ping" } });
  assert.equal(testedTarget.json().test.ok, true);
  assert.equal(testedTarget.json().test.mode, "agent-target");
  const forgotten = await app.inject({ method: "DELETE", url: `${base}/connections/openai-main`, headers });
  assert.equal(forgotten.json().ok, true);
  const connectionAfterDelete = await app.inject({ method: "GET", url: `${base}/connections/openai-main`, headers });
  assert.equal(connectionAfterDelete.statusCode, 404);

  const capabilities = (await app.inject({ method: "GET", url: "/api/capabilities" })).json();
  assert.equal(capabilities.apiVersion, "1.0");
  assert.equal(capabilities.features.profiles, true);
  assert.equal(capabilities.features.privateRunners, true);
  assert.equal(capabilities.features.connections.oauth, true);
  assert.equal(capabilities.localOnlyActions.processLaunch, false);
  void store;
  void suites;
});

test("hosted suites preview through the canonical engine, keep revision history and prevent stale edits", async () => {
  const { app } = await createTestApp();
  const { base, headers } = await workspaceBase(app, "suite-owner@example.com");

  const invalidPreview = await app.inject({
    method: "POST",
    url: `${base}/suites/preview`,
    headers,
    payload: {
      name: "Broken suite",
      cases: [
        { id: "dup", title: "First", input: "Hi", expected: "Hello", grader: { type: "equals" } },
        { id: "dup", title: "Duplicate", input: "Hi again", expected: "Hello", grader: { type: "equals" } },
        { id: "broken", title: "Broken", input: "", expected: "", grader: { type: "regex", value: "[" } },
      ],
    },
  });
  assert.equal(invalidPreview.statusCode, 200);
  const invalidBody = invalidPreview.json();
  assert.equal(invalidBody.ok, false);
  assert.ok(invalidBody.issues.some((issue: any) => issue.path === "cases[1].id"));
  assert.ok(invalidBody.issues.some((issue: any) => issue.path === "cases[2].input"));
  assert.ok(invalidBody.issues.some((issue: any) => issue.path === "cases[2].grader.value"));
  assert.ok(invalidBody.blockers.length >= 2);

  const preview = await app.inject({
    method: "POST",
    url: `${base}/suites/preview`,
    headers,
    payload: {
      name: "Policy suite",
      cases: [
        { id: "refund", title: "Refund window", input: "Refund window?", expected: "30 days", grader: { type: "equals", ignoreCase: true } },
        { id: "hours", title: "Support hours", input: "Hours?", expected: "9 to 5", grader: { type: "contains", value: "9 to 5" } },
      ],
    },
  });
  assert.equal(preview.statusCode, 200);
  const previewBody = preview.json();
  assert.equal(previewBody.ok, true);
  assert.match(previewBody.suiteHash, /^[a-f0-9]{64}$/);
  assert.equal(previewBody.trialIds.length, 2);
  assert.equal(previewBody.issues.length, 0);

  const created = await app.inject({
    method: "POST",
    url: `${base}/suites`,
    headers,
    payload: {
      name: "Policy suite",
      description: "Hosted policy checks",
      cases: [
        { id: "refund", title: "Refund window", input: "Refund window?", expected: "30 days", grader: { type: "equals", ignoreCase: true } },
        { id: "hours", title: "Support hours", input: "Hours?", expected: "9 to 5", grader: { type: "contains", value: "9 to 5" } },
      ],
    },
  });
  assert.equal(created.statusCode, 201);
  const suite = created.json().suite;

  const initialHistory = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/revisions`, headers })).json();
  assert.equal(initialHistory.currentVersion, 1);
  assert.equal(initialHistory.revisions.length, 1);
  assert.equal(initialHistory.revisions[0].version, 1);
  assert.equal(initialHistory.revisions[0].action, "created");

  const updated = await app.inject({
    method: "PUT",
    url: `${base}/suites/${suite.id}`,
    headers,
    payload: {
      expectedVersion: 1,
      description: "Updated hosted policy checks",
      cases: [
        { id: "refund", title: "Refund window", input: "Refund window?", expected: "30 days", grader: { type: "equals", ignoreCase: true } },
        { id: "hours", title: "Support hours", input: "Hours?", expected: "9 to 5 weekdays", grader: { type: "contains", value: "9 to 5" } },
      ],
    },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().suite.version, 2);

  const stale = await app.inject({
    method: "PUT",
    url: `${base}/suites/${suite.id}`,
    headers,
    payload: { expectedVersion: 1, name: "Stale write" },
  });
  assert.equal(stale.statusCode, 409);
  assert.equal(stale.json().error.code, "SUITE_STALE");
  assert.match(stale.json().error.message, /Reload/);

  const badCases = await app.inject({
    method: "PUT",
    url: `${base}/suites/${suite.id}`,
    headers,
    payload: { name: "Invalid", cases: [{ id: "x", title: "X", input: "", expected: "", grader: { type: "regex", value: "[" } }] },
  });
  assert.equal(badCases.statusCode, 400);
  assert.ok(Array.isArray(badCases.json().error.issues));
  assert.ok(badCases.json().error.issues.some((issue: any) => issue.path === "cases[0].input"));

  const history = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/revisions`, headers })).json();
  assert.equal(history.currentVersion, 2);
  assert.equal(history.revisions.length, 2);
  assert.equal(history.revisions[0].version, 2);
  assert.equal(history.revisions[1].version, 1);
  const v1 = history.revisions.find((entry: any) => entry.version === 1);

  const reverted = await app.inject({
    method: "POST",
    url: `${base}/suites/${suite.id}/revert`,
    headers,
    payload: { revisionId: v1.id },
  });
  assert.equal(reverted.statusCode, 200);
  assert.equal(reverted.json().suite.version, 3);
  assert.equal(reverted.json().suite.description, "Hosted policy checks");
  assert.equal(reverted.json().suite.cases[0].expected, "30 days");

  const afterRevert = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/revisions`, headers })).json();
  assert.equal(afterRevert.revisions.length, 3);
  assert.equal(afterRevert.revisions[0].action, "reverted");
  assert.equal(afterRevert.revisions[0].restoredFromVersion, 1);
  const audit = (await app.inject({ method: "GET", url: `${base}/audit?limit=50`, headers })).json().events as any[];
  assert.ok(audit.some((event) => event.action === "suite.reverted" && event.targetId === suite.id));

  const viewer = await invite(app, base, headers, "suite-viewer@example.com", "viewer", "Viewer");
  const viewerPreview = await app.inject({
    method: "POST",
    url: `${base}/suites/preview`,
    headers: viewer.headers,
    payload: { name: "Viewer", cases: suite.cases },
  });
  assert.equal(viewerPreview.statusCode, 200);
  const viewerWrite = await app.inject({ method: "PUT", url: `${base}/suites/${suite.id}`, headers: viewer.headers, payload: { name: "Nope" } });
  assert.equal(viewerWrite.statusCode, 403);

  const deleted = await app.inject({ method: "DELETE", url: `${base}/suites/${suite.id}`, headers });
  assert.equal(deleted.statusCode, 200);
  const missing = await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/revisions`, headers });
  assert.equal(missing.statusCode, 404);
});

test("profile creation keeps named knowledge collections in an unpublished draft", async () => {
  const { app } = await createTestApp();
  try {
    const { base, headers } = await workspaceBase(app, "wizard-owner@example.com");
    const knowledgeBases = [{ name: "Policy", description: "Support policies", documents: [] }];
    const result = await app.inject({ method: "POST", url: `${base}/profiles`, headers, payload: { draft: { name: "Support", instructions: "Help customers", model: { provider: "openai", model: "test-model" }, knowledgeBases }, publish: false } });
    assert.equal(result.statusCode, 201, result.body);
    assert.equal(result.json().profile.lifecycle, "draft");
    assert.equal(result.json().profile.currentRevision, 0);
    assert.deepEqual(result.json().profile.draft.knowledgeBases, knowledgeBases);
  } finally { await app.close(); }
});
