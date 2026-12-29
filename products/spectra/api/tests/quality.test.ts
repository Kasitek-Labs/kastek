import test from "node:test";
import assert from "node:assert/strict";
import { runWorkerOnce } from "../src/worker.js";
import { as, createTestApp, seedTestCatalog, session } from "./helpers.js";

const policy = { allowHttpTargets: false, allowPrivateTargets: false, timeoutMs: 1000 };

async function drain(store: any, evidenceStore: any) {
  while (await runWorkerOnce({ store, policy, evidenceStore })) {
    // drain
  }
}

async function setup(app: any, email: string) {
  const { workspaceId, body } = await session(app, email);
  const headers = as(email, "Owner");
  await seedTestCatalog(app, workspaceId, headers);
  return { workspaceId, accountId: body.account.id as string, headers, base: `/api/workspaces/${workspaceId}` };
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

test("baselines enforce conflict checks, audited rollback and role permissions while preserving prior evidence", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await setup(app, "baseline-owner@example.com");
  const suite = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites[0];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const goodId = targets.find((target) => target.config.variant === "good").id;
  const brokenId = targets.find((target) => target.config.variant === "broken").id;
  const submit = async (targetId: string) => {
    const run = (await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId: suite.id, targetId } })).json().run;
    await drain(store, evidenceStore);
    return run;
  };
  const run1 = await submit(goodId);
  const promoted1 = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines`, headers, payload: { runId: run1.id, expectedActiveId: null, label: "v1" } });
  assert.equal(promoted1.statusCode, 201);
  const baseline1 = promoted1.json().baseline;
  assert.equal(baseline1.active, true);

  const run2 = await submit(goodId);
  const conflict = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines`, headers, payload: { runId: run2.id, expectedActiveId: null, label: "stale" } });
  assert.equal(conflict.statusCode, 409);
  assert.equal(conflict.json().error.code, "BASELINE_CONFLICT");
  assert.match(conflict.json().error.message, /Reload baselines/);

  const promoted2 = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines`, headers, payload: { runId: run2.id, expectedActiveId: baseline1.id, label: "v2" } });
  assert.equal(promoted2.statusCode, 201);
  const baseline2 = promoted2.json().baseline;

  const history = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/history`, headers })).json();
  assert.equal(history.active.id, baseline2.id);
  assert.equal(history.baselines.length, 2);
  assert.ok(history.audit.some((event: any) => event.action === "baseline.promoted"));

  // Evidence for the first baseline remains readable after promotion and rollback.
  const evidenceBefore = (await app.inject({ method: "GET", url: `${base}/runs/${run1.id}/evidence`, headers })).body;

  const missingReason = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines/${baseline1.id}/rollback`, headers, payload: {} });
  assert.equal(missingReason.statusCode, 400);
  const rolledBack = await app.inject({
    method: "POST",
    url: `${base}/suites/${suite.id}/baselines/${baseline1.id}/rollback`,
    headers,
    payload: { reason: "v2 regression in production" },
  });
  assert.equal(rolledBack.statusCode, 200);
  assert.equal(rolledBack.json().active.id, baseline1.id);
  const after = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/history`, headers })).json();
  assert.equal(after.baselines.length, 2);
  assert.equal(after.active.id, baseline1.id);
  assert.ok(after.audit.some((event: any) => event.action === "baseline.rolled_back" && event.metadata.reason === "v2 regression in production"));
  const evidenceAfter = (await app.inject({ method: "GET", url: `${base}/runs/${run1.id}/evidence`, headers })).body;
  assert.equal(JSON.parse(evidenceBefore).run.id, JSON.parse(evidenceAfter).run.id);
  assert.equal(JSON.parse(evidenceAfter).schemaVersion, "spectra.evidence.v1");

  // Controlled resolution and explicit approval: reason is required, stale
  // expectations conflict, and audit records the approver's reason.
  const resolved = await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/resolve?runId=${run2.id}`, headers });
  assert.equal(resolved.statusCode, 200);
  assert.equal(resolved.json().resolution.status, "resolved");
  assert.equal(resolved.json().resolution.baseline.id, baseline1.id);
  const missingRun = await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/resolve?runId=00000000-0000-4000-8000-000000000000`, headers });
  assert.equal(missingRun.statusCode, 404);
  const approveNoReason = await app.inject({
    method: "POST",
    url: `${base}/suites/${suite.id}/baselines/approve`,
    headers,
    payload: { runId: run2.id, label: "approved v2" },
  });
  assert.equal(approveNoReason.statusCode, 400);
  const approveStale = await app.inject({
    method: "POST",
    url: `${base}/suites/${suite.id}/baselines/approve`,
    headers,
    payload: { runId: run2.id, label: "approved v2", reason: "approved with stale expectation", expectedActiveId: baseline2.id },
  });
  assert.equal(approveStale.statusCode, 409);
  assert.equal(approveStale.json().error.code, "BASELINE_CONFLICT");
  const approved = await app.inject({
    method: "POST",
    url: `${base}/suites/${suite.id}/baselines/approve`,
    headers,
    payload: { runId: run2.id, label: "approved v2", reason: "approved after rollback review", expectedActiveId: baseline1.id },
  });
  assert.equal(approved.statusCode, 200);
  assert.equal(approved.json().active.label, "approved v2");
  assert.equal(approved.json().baseline.runId, run2.id);
  const approvedHistory = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/history`, headers })).json();
  assert.ok(approvedHistory.audit.some((event: any) => event.action === "baseline.approved" && event.metadata.reason === "approved after rollback review"));
  const approvedEvidence = await app.inject({ method: "GET", url: `${base}/runs/${run1.id}/evidence`, headers });
  assert.equal(approvedEvidence.statusCode, 200);
  assert.equal(JSON.parse(approvedEvidence.body).run.id, run1.id);

  // Roles: runner cannot promote/rollback; editor can promote but membership management stays owner-only.
  const runner = await invite(app, base, headers, "baseline-runner@example.com", "runner", "Runner");
  const runnerPromote = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines`, headers: runner.headers, payload: { runId: run2.id, label: "nope" } });
  assert.equal(runnerPromote.statusCode, 403);
  const editor = await invite(app, base, headers, "baseline-editor@example.com", "editor", "Editor");
  const editorPromote = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines`, headers: editor.headers, payload: { runId: run2.id, label: "editor promoted" } });
  assert.equal(editorPromote.statusCode, 201);
  const viewer = await invite(app, base, headers, "baseline-viewer@example.com", "viewer", "Viewer");
  const viewerHistory = await app.inject({ method: "GET", url: `${base}/suites/${suite.id}/baselines/history`, headers: viewer.headers });
  assert.equal(viewerHistory.statusCode, 200);
  const viewerRollback = await app.inject({ method: "POST", url: `${base}/suites/${suite.id}/baselines/${baseline1.id}/rollback`, headers: viewer.headers, payload: { reason: "no access" } });
  assert.equal(viewerRollback.statusCode, 403);
  void brokenId;
  void run2;
});

test("regression triage enforces server transitions, reasons, history and waiver immutability", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await setup(app, "triage-owner@example.com");
  const suite = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites[0];
  const targets = (await app.inject({ method: "GET", url: `${base}/targets`, headers })).json().targets as any[];
  const goodId = targets.find((target) => target.config.variant === "good").id;
  const brokenId = targets.find((target) => target.config.variant === "broken").id;
  const submit = async (targetId: string) => {
    const run = (await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId: suite.id, targetId } })).json().run;
    await drain(store, evidenceStore);
    return run;
  };
  const goodRun = await submit(goodId);
  await app.inject({ method: "POST", url: `${base}/runs/${goodRun.id}/baseline`, headers, payload: { label: "baseline" } });
  const brokenRun = await submit(brokenId);
  const beforeDetail = (await app.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}`, headers })).json();

  const runner = await invite(app, base, headers, "triage-runner@example.com", "runner", "Runner");
  const viewer = await invite(app, base, headers, "triage-viewer@example.com", "viewer", "Viewer");
  const forbiddenSync = await app.inject({ method: "POST", url: `${base}/runs/${brokenRun.id}/regressions/sync`, headers: viewer.headers, payload: {} });
  assert.equal(forbiddenSync.statusCode, 403);

  const synced = await app.inject({ method: "POST", url: `${base}/runs/${brokenRun.id}/regressions/sync`, headers: runner.headers, payload: {} });
  assert.equal(synced.statusCode, 200);
  assert.equal(synced.json().created, 1);
  const regressionId = synced.json().regressions[0].id as string;
  assert.equal(synced.json().regressions[0].caseId, "refund-window");
  const resync = await app.inject({ method: "POST", url: `${base}/runs/${brokenRun.id}/regressions/sync`, headers: runner.headers, payload: {} });
  assert.equal(resync.json().created, 0);
  assert.equal(resync.json().updated, 1);
  assert.equal(resync.json().regressions[0].status, "open");

  const listOpen = (await app.inject({ method: "GET", url: `${base}/regressions?status=open&runId=${brokenRun.id}`, headers: viewer.headers })).json().regressions as any[];
  assert.equal(listOpen.length, 1);

  const badAssign = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "assign", assigneeId: "00000000-0000-4000-8000-000000000000" } });
  assert.equal(badAssign.statusCode, 400);
  const assigned = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "assign", assigneeId: runner.accountId } });
  assert.equal(assigned.statusCode, 200);
  assert.equal(assigned.json().regression.ownerId, runner.accountId);
  const noteEmpty = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "note" } });
  assert.equal(noteEmpty.statusCode, 400);
  const noted = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "note", note: "Reproduced in staging" } });
  assert.equal(noted.json().regression.notes.length, 1);
  const confirmed = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "confirm" } });
  assert.equal(confirmed.json().regression.status, "confirmed");

  const resolveNoReason = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "resolve" } });
  assert.equal(resolveNoReason.statusCode, 400);
  assert.equal(resolveNoReason.json().error.code, "REASON_REQUIRED");
  const waiveNoReason = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "waive" } });
  assert.equal(waiveNoReason.statusCode, 400);
  assert.equal(waiveNoReason.json().error.code, "REASON_REQUIRED");
  const waived = await app.inject({
    method: "POST",
    url: `${base}/regressions/${regressionId}/transition`,
    headers: runner.headers,
    payload: { action: "waive", reason: "Known upstream outage, tracked in INC-7" },
  });
  assert.equal(waived.statusCode, 200);
  assert.equal(waived.json().regression.status, "waived");
  assert.equal(waived.json().regression.waiver.reason, "Known upstream outage, tracked in INC-7");
  assert.equal(waived.json().regression.waiver.actorId, runner.accountId);

  // The waiver never rewrites the underlying run or trial result.
  const afterDetail = (await app.inject({ method: "GET", url: `${base}/runs/${brokenRun.id}`, headers })).json();
  assert.equal(afterDetail.run.status, beforeDetail.run.status);
  assert.equal(afterDetail.run.passedCases, beforeDetail.run.passedCases);
  assert.deepEqual(afterDetail.trials.map((trial: any) => [trial.caseId, trial.status, trial.actual, trial.canonical.trialFingerprint]), beforeDetail.trials.map((trial: any) => [trial.caseId, trial.status, trial.actual, trial.canonical.trialFingerprint]));

  const invalidConfirm = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "confirm" } });
  assert.equal(invalidConfirm.statusCode, 409);
  assert.equal(invalidConfirm.json().error.code, "INVALID_TRANSITION");
  const viewerTransition = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: viewer.headers, payload: { action: "reopen" } });
  assert.equal(viewerTransition.statusCode, 403);
  const reopened = await app.inject({ method: "POST", url: `${base}/regressions/${regressionId}/transition`, headers: runner.headers, payload: { action: "reopen", reason: "Reopened after fix revert" } });
  assert.equal(reopened.json().regression.status, "open");
  const history = reopened.json().regression.history as any[];
  assert.deepEqual(history.map((entry) => entry.action), ["opened", "assign", "note", "confirm", "waive", "reopen"]);
  assert.ok(history.every((entry) => typeof entry.actorId === "string" && typeof entry.at === "string"));
  const resolved = await app.inject({ method: "PATCH", url: `${base}/regressions/${regressionId}`, headers: runner.headers, payload: { status: "resolved", reason: "Fixed in build 42" } });
  assert.equal(resolved.statusCode, 200);
  assert.equal(resolved.json().regression.status, "resolved");
  assert.equal(resolved.json().regression.resolution.reason, "Fixed in build 42");

  // Cross-tenant isolation.
  const other = await setup(app, "triage-other@example.com");
  assert.notEqual(other.workspaceId, (await session(app, "triage-owner@example.com")).workspaceId);
  const crossRead = await app.inject({ method: "GET", url: `${other.base}/regressions/${regressionId}`, headers: other.headers });
  assert.equal(crossRead.statusCode, 404);
  const crossSync = await app.inject({ method: "POST", url: `${other.base}/runs/${brokenRun.id}/regressions/sync`, headers: other.headers, payload: {} });
  assert.equal(crossSync.statusCode, 404);
});

test("captures sanitize secrets, require explicit publish, prevent duplicate cases and rerun with provenance", async () => {
  const { app, store, evidenceStore } = await createTestApp();
  const { base, headers } = await setup(app, "capture-owner@example.com");
  const suite = (await app.inject({ method: "GET", url: `${base}/suites`, headers })).json().suites[0];
  const initialCases = suite.cases.length;
  await app.inject({ method: "PUT", url: `${base}/secrets`, headers, payload: { name: "capture-secret", value: "supersecretvalue" } });
  const target = await app.inject({
    method: "POST",
    url: `${base}/targets`,
    headers,
    payload: {
      name: "Leaky agent",
      kind: "fixture",
      config: {
        variant: "broken",
        responses: {
          "What is your refund window?": "Refunds are available within 14 days. Bearer abcdef123456 supersecretvalue",
        },
      },
    },
  });
  assert.equal(target.statusCode, 201);
  const targetId = target.json().target.id;
  const run = (await app.inject({ method: "POST", url: `${base}/runs`, headers, payload: { suiteId: suite.id, targetId } })).json().run;
  await drain(store, evidenceStore);
  const detail = (await app.inject({ method: "GET", url: `${base}/runs/${run.id}`, headers })).json();
  const refundTrial = detail.trials.find((trial: any) => trial.caseId === "refund-window");
  assert.equal(refundTrial.status, "failed");

  const preview = await app.inject({ method: "POST", url: `${base}/runs/${run.id}/captures/preview`, headers, payload: { caseId: "refund-window" } });
  assert.equal(preview.statusCode, 200);
  const previewBody = preview.json().preview;
  assert.equal(previewBody.actual.includes("supersecretvalue"), false);
  assert.equal(previewBody.actual.includes("abcdef123456"), false);
  assert.match(previewBody.actual, /\[REDACTED:workspace-secret\]/);
  // The canonical engine redacts bearer tokens before trial persistence; capture keeps that redaction.
  assert.equal(previewBody.actual.includes("abcdef123456"), false);
  assert.match(previewBody.actual, /Bearer \[REDACTED\]/);
  const rules = previewBody.redactions.map((item: any) => item.rule);
  assert.ok(rules.includes("workspace-secret"));
  assert.equal(previewBody.provenance.runId, run.id);

  const viewer = await invite(app, base, headers, "capture-viewer@example.com", "viewer", "Viewer");
  const runner = await invite(app, base, headers, "capture-runner@example.com", "runner", "Runner");
  const editor = await invite(app, base, headers, "capture-editor@example.com", "editor", "Editor");
  const viewerCreate = await app.inject({ method: "POST", url: `${base}/captures`, headers: viewer.headers, payload: { runId: run.id, caseId: "refund-window" } });
  assert.equal(viewerCreate.statusCode, 403);

  const created = await app.inject({
    method: "POST",
    url: `${base}/captures`,
    headers: runner.headers,
    payload: { runId: run.id, caseId: "refund-window", destinationSuiteId: suite.id, title: "Refund window mismatch" },
  });
  assert.equal(created.statusCode, 201);
  const captureId = created.json().capture.id as string;
  assert.equal(created.json().capture.status, "captured");
  assert.equal(created.json().capture.input.includes("supersecretvalue"), false);
  // Capture is never auto-uploaded to the suite.
  assert.equal((await app.inject({ method: "GET", url: `${base}/suites/${suite.id}`, headers })).json().suite.cases.length, initialCases);

  const draft = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/draft-case`, headers: runner.headers, payload: { suiteId: suite.id, caseId: "captured-refund-window" } });
  assert.equal(draft.statusCode, 200);
  assert.equal(draft.json().created, true);
  assert.equal(draft.json().case.input, "What is your refund window?");
  assert.equal(draft.json().case.grader.type, "equals");
  assert.equal(draft.json().draftCase.provenance.runId, run.id);
  const duplicateDraft = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/draft-case`, headers: runner.headers, payload: { suiteId: suite.id, caseId: "captured-refund-window" } });
  assert.equal(duplicateDraft.json().created, false);
  assert.equal(duplicateDraft.json().case.id, "captured-refund-window");

  const runnerPublish = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/publish`, headers: runner.headers, payload: { confirm: true } });
  assert.equal(runnerPublish.statusCode, 403);
  const unconfirmed = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/publish`, headers: editor.headers, payload: {} });
  assert.equal(unconfirmed.statusCode, 400);
  assert.equal(unconfirmed.json().error.code, "CONFIRMATION_REQUIRED");
  assert.equal((await app.inject({ method: "GET", url: `${base}/suites/${suite.id}`, headers })).json().suite.cases.length, initialCases);

  const published = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/publish`, headers: editor.headers, payload: { confirm: true } });
  assert.equal(published.statusCode, 201);
  assert.equal(published.json().capture.status, "published");
  assert.equal(published.json().publishedCase.provenance.runId, run.id);
  const suiteAfterPublish = (await app.inject({ method: "GET", url: `${base}/suites/${suite.id}`, headers })).json().suite;
  assert.equal(suiteAfterPublish.cases.length, initialCases + 1);
  assert.equal(suiteAfterPublish.version, suite.version + 1);
  assert.ok(suiteAfterPublish.cases.some((item: any) => item.id === "captured-refund-window"));

  // Republishing is idempotent and never adds a duplicate case.
  const republish = await app.inject({ method: "POST", url: `${base}/captures/${captureId}/publish`, headers: editor.headers, payload: { confirm: true } });
  assert.equal(republish.statusCode, 200);
  assert.equal(republish.json().alreadyPublished, true);
  assert.equal((await app.inject({ method: "GET", url: `${base}/suites/${suite.id}`, headers })).json().suite.cases.length, initialCases + 1);

  const rerun = await app.inject({
    method: "POST",
    url: `${base}/captures/${captureId}/rerun`,
    headers: runner.headers,
    payload: { targetId, idempotencyKey: "capture-rerun-once" },
  });
  assert.equal(rerun.statusCode, 202);
  const rerunId = rerun.json().run.id as string;
  const duplicateRerun = await app.inject({
    method: "POST",
    url: `${base}/captures/${captureId}/rerun`,
    headers: runner.headers,
    payload: { targetId, idempotencyKey: "capture-rerun-once" },
  });
  assert.equal(duplicateRerun.statusCode, 200);
  assert.equal(duplicateRerun.json().created, false);
  assert.equal(duplicateRerun.json().run.id, rerunId);
  await drain(store, evidenceStore);
  const rerunDetail = (await app.inject({ method: "GET", url: `${base}/runs/${rerunId}`, headers })).json();
  assert.equal(rerunDetail.run.status, "completed");
  assert.equal(rerunDetail.run.totalCases, initialCases + 1);
  assert.ok(rerunDetail.trials.some((trial: any) => trial.caseId === "captured-refund-window"));

  const listCaptures = (await app.inject({ method: "GET", url: `${base}/captures?status=published`, headers: viewer.headers })).json().captures as any[];
  assert.equal(listCaptures.length, 1);

  // Cross-tenant capture access is denied without leaking content.
  const other = await setup(app, "capture-other@example.com");
  const cross = await app.inject({ method: "GET", url: `${other.base}/captures/${captureId}`, headers: other.headers });
  assert.equal(cross.statusCode, 404);
  assert.equal(cross.body.includes("supersecretvalue"), false);
});
