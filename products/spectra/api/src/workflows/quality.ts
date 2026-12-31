import type { FastifyInstance } from "fastify";
import { decryptSecret, sha256Hex } from "../crypto.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { compareRunToBaseline } from "../engine.js";
import { casesToCanonicalTasks } from "../native/requirements.js";
import type { RunComparison, RunRecord, SuiteCase, TrialRecord } from "../types.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
  clone,
  getData,
  getParams,
  getQuery,
  listData,
  newId,
  nowIso,
  putData,
  str,
  workspaceParam,
} from "./util.js";

async function baselineForRun(deps: WorkflowDeps, workspaceId: string, run: RunRecord): Promise<RunRecord | null> {
  if (run.baselineRunId) {
    const baseline = await deps.store.getRun(workspaceId, run.baselineRunId);
    if (baseline) return baseline;
  }
  const active = await deps.store.getActiveBaseline(workspaceId, run.suiteId);
  if (active && active.runId !== run.id) return deps.store.getRun(workspaceId, active.runId);
  return null;
}

async function resolveHostedBaseline(deps: WorkflowDeps, workspaceId: string, run: RunRecord): Promise<Record<string, unknown>> {
  const active = await deps.store.getActiveBaseline(workspaceId, run.suiteId);
  if (!active) {
    return {
      status: "missing",
      runId: run.id,
      suiteId: run.suiteId,
      reason: "No active baseline exists for this suite",
      blockers: ["missing_baseline"],
    };
  }
  const baselineRun = await deps.store.getRun(workspaceId, active.runId);
  if (!baselineRun) {
    return { status: "incompatible", runId: run.id, suiteId: run.suiteId, baseline: active, reason: "Active baseline run is missing", blockers: ["baseline_run_missing"] };
  }
  if (baselineRun.status !== "completed") {
    return {
      status: "incompatible",
      runId: run.id,
      suiteId: run.suiteId,
      baseline: active,
      baselineRunId: baselineRun.id,
      reason: `Baseline run status is ${baselineRun.status}`,
      blockers: ["baseline_incomplete"],
    };
  }
  if (baselineRun.suiteVersion !== run.suiteVersion) {
    return {
      status: "incompatible",
      runId: run.id,
      suiteId: run.suiteId,
      baseline: active,
      baselineRunId: baselineRun.id,
      reason: `Baseline used suite version ${baselineRun.suiteVersion} but this run uses version ${run.suiteVersion}`,
      blockers: ["suite_version_changed"],
    };
  }
  return { status: "resolved", runId: run.id, suiteId: run.suiteId, baseline: active, baselineRunId: baselineRun.id, blockers: [] };
}

async function compareForRun(
  deps: WorkflowDeps,
  workspaceId: string,
  run: RunRecord,
): Promise<{ comparison: RunComparison | null; baselineRun: RunRecord | null; trials: TrialRecord[]; baselineTrials: TrialRecord[] }> {
  const trials = await deps.store.getTrials(run.id);
  const baselineRun = await baselineForRun(deps, workspaceId, run);
  if (!baselineRun) return { comparison: null, baselineRun: null, trials, baselineTrials: [] };
  const baselineTrials = await deps.store.getTrials(baselineRun.id);
  return { comparison: compareRunToBaseline(run, trials, baselineRun, baselineTrials), baselineRun, trials, baselineTrials };
}

interface Redaction {
  path: string;
  rule: string;
}

async function workspaceSecretValues(deps: WorkflowDeps, workspaceId: string): Promise<string[]> {
  if (!deps.secretKey) return [];
  const secrets = await deps.store.listSecrets(workspaceId);
  const values: string[] = [];
  for (const secret of secrets) {
    const ciphertext = await deps.store.getSecretCiphertext(workspaceId, secret.name);
    if (!ciphertext) continue;
    try {
      const value = decryptSecret(ciphertext, deps.secretKey);
      if (value.length >= 4) values.push(value);
    } catch {
      // A secret that cannot be decrypted is not included; it also cannot appear in captured output.
    }
  }
  return values;
}

function sanitizeText(text: string | null, secrets: string[]): { value: string | null; redactions: Redaction[] } {
  if (text === null) return { value: null, redactions: [] };
  let value = text;
  const redactions: Redaction[] = [];
  const rules: Array<{ rule: string; pattern: RegExp; replace: string }> = [
    { rule: "bearer-token", pattern: /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi, replace: "Bearer [REDACTED]" },
    { rule: "jwt", pattern: /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, replace: "[REDACTED:jwt]" },
    { rule: "api-key", pattern: /\bsk-[A-Za-z0-9_-]{8,}\b/g, replace: "[REDACTED:api-key]" },
    {
      rule: "credential-assignment",
      pattern: /\b(api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password|authorization)\b\s*([:=])\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi,
      replace: "$1$2[REDACTED]",
    },
  ];
  for (const rule of rules) {
    if (rule.pattern.test(value)) {
      rule.pattern.lastIndex = 0;
      value = value.replace(rule.pattern, rule.replace);
      redactions.push({ path: "content", rule: rule.rule });
    }
    rule.pattern.lastIndex = 0;
  }
  for (const secret of secrets) {
    if (value.includes(secret)) {
      value = value.split(secret).join("[REDACTED:workspace-secret]");
      redactions.push({ path: "content", rule: "workspace-secret" });
    }
  }
  return { value, redactions };
}

function captureCaseGrader(): SuiteCase["grader"] {
  return { type: "equals", ignoreCase: true };
}

export function registerQualityRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  // ----------------------------------------------------- baseline history
  app.get("/api/workspaces/:workspaceId/suites/:suiteId/baselines/history", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const suiteId = String(getParams(request).suiteId ?? "");
    const suite = await deps.store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    const baselines = await deps.store.listBaselines(workspaceId, suiteId);
    const active = await deps.store.getActiveBaseline(workspaceId, suiteId);
    const audit = await deps.store.listAudit(workspaceId, 500);
    const events = audit.filter((event) => event.targetType === "baseline" && (asRecord(event.metadata).suiteId === suiteId || event.targetId === active?.id));
    return { active, baselines, history: baselines, audit: events };
  });

  app.post("/api/workspaces/:workspaceId/suites/:suiteId/baselines/:baselineId/rollback", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const params = getParams(request);
    const suiteId = String(params.suiteId ?? "");
    const baselineId = String(params.baselineId ?? "");
    const body = bodyOf(request);
    const reason = str(body.reason, "reason", { max: 2000 })!;
    if (!(await deps.store.getSuite(workspaceId, suiteId))) throw notFound("Suite");
    const previous = await deps.store.getActiveBaseline(workspaceId, suiteId);
    const baseline = await deps.store.rollbackBaseline(workspaceId, suiteId, baselineId);
    if (!baseline) throw notFound("Baseline");
    await deps.audit(ctx, "baseline.rolled_back", "baseline", baseline.id, {
      suiteId,
      previousActiveId: previous?.id ?? null,
      reason,
    });
    return { baseline, active: baseline, previousActive: previous };
  });

  app.get("/api/workspaces/:workspaceId/runs/:runId/baseline-resolution", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const run = await deps.store.getRun(workspaceId, String(getParams(request).runId ?? ""));
    if (!run) throw notFound("Run");
    return { resolution: await resolveHostedBaseline(deps, workspaceId, run) };
  });

  app.get("/api/workspaces/:workspaceId/suites/:suiteId/baselines/resolve", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const params = getParams(request);
    const suiteId = String(params.suiteId ?? "");
    if (!(await deps.store.getSuite(workspaceId, suiteId))) throw notFound("Suite");
    const query = getQuery(request);
    const runId = typeof query.runId === "string" ? query.runId : String(params.runId ?? "");
    const run = await deps.store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    if (run.suiteId !== suiteId) throw badRequest("Run does not belong to this suite");
    return { resolution: await resolveHostedBaseline(deps, workspaceId, run) };
  });

  app.post("/api/workspaces/:workspaceId/suites/:suiteId/baselines/approve", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const suiteId = String(getParams(request).suiteId ?? "");
    if (!(await deps.store.getSuite(workspaceId, suiteId))) throw notFound("Suite");
    const body = bodyOf(request);
    const runId = str(body.runId, "runId", { max: 80 })!;
    const reason = str(body.reason, "reason", { max: 2000 })!;
    const label = str(body.label, "label", { max: 200, optional: true }) ?? "";
    const note = str(body.note, "note", { max: 2000, optional: true });
    const unexpected = Object.keys(body).filter((key) => !["runId", "reason", "label", "note", "expectedActiveId"].includes(key));
    if (unexpected.length > 0) throw badRequest(`Unexpected approval field(s): ${unexpected.join(", ")}`);
    const run = await deps.store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    if (run.suiteId !== suiteId) throw badRequest("Run does not belong to this suite");
    if (run.status !== "completed") throw conflict("RUN_INCOMPLETE", "Only completed runs can be approved as baselines");
    let expectedActiveId: string | null | undefined;
    if (Object.prototype.hasOwnProperty.call(body, "expectedActiveId")) {
      if (body.expectedActiveId === null) expectedActiveId = null;
      else if (typeof body.expectedActiveId === "string") expectedActiveId = body.expectedActiveId;
      else throw badRequest("expectedActiveId must be a baseline id or null");
    }
    const baseline = await deps.store.promoteBaseline({
      workspaceId,
      suiteId,
      runId,
      label,
      createdBy: ctx.account.id,
      ...(expectedActiveId !== undefined ? { expectedActiveBaselineId: expectedActiveId } : {}),
    });
    await deps.audit(ctx, "baseline.approved", "baseline", baseline.id, {
      suiteId,
      runId,
      label: baseline.label,
      reason,
      ...(note ? { note } : {}),
    });
    return { baseline, active: baseline, resolution: await resolveHostedBaseline(deps, workspaceId, run) };
  });

  // ---------------------------------------------------- regressions/triage
  app.post("/api/workspaces/:workspaceId/runs/:runId/regressions/sync", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const runId = String(getParams(request).runId ?? "");
    const run = await deps.store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const { comparison, baselineRun } = await compareForRun(deps, workspaceId, run);
    if (!comparison || !baselineRun) {
      return { regressions: [], created: 0, updated: 0, comparison: null, message: "Run has no baseline to compare; no regressions were created" };
    }
    let created = 0;
    let updated = 0;
    const results: Array<Record<string, unknown>> = [];
    for (const item of comparison.cases) {
      if (item.classification !== "regressed") continue;
      const id = sha256Hex(`${run.id}:${item.caseId}`).slice(0, 32);
      const existing = await getData(deps, workspaceId, "regressions", id);
      const timestamp = nowIso();
      if (existing) {
        const merged = {
          ...existing,
          runId: run.id,
          baselineRunId: baselineRun.id,
          caseId: item.caseId,
          title: item.title,
          expected: item.expected,
          baselineActual: item.baselineActual,
          candidateActual: item.candidateActual,
          explanation: item.explanation,
          updatedAt: timestamp,
        };
        await putData(deps, workspaceId, "regressions", id, merged);
        results.push({ ...merged, id });
        updated += 1;
      } else {
        const history = [{ id: newId(), action: "opened", from: null, to: "open", actorId: ctx.account.id, actorEmail: ctx.account.email, at: timestamp }];
        const record = {
          workspaceId,
          runId: run.id,
          baselineRunId: baselineRun.id,
          suiteId: run.suiteId,
          caseId: item.caseId,
          title: item.title,
          expected: item.expected,
          baselineActual: item.baselineActual,
          candidateActual: item.candidateActual,
          explanation: item.explanation,
          classification: "regressed",
          status: "open",
          ownerId: null,
          notes: [],
          waiver: null,
          history,
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        await putData(deps, workspaceId, "regressions", id, record);
        results.push({ ...record, id });
        created += 1;
      }
    }
    await deps.audit(ctx, "regressions.synced", "run", run.id, { created, updated, baselineRunId: baselineRun.id });
    return { regressions: results, created, updated, comparison: { compatible: comparison.compatible, summary: comparison.summary } };
  });

  app.get("/api/workspaces/:workspaceId/regressions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    let records = await listData(deps, workspaceId, "regressions");
    if (typeof query.status === "string") records = records.filter((record) => record.status === query.status);
    if (typeof query.runId === "string") records = records.filter((record) => record.runId === query.runId);
    if (typeof query.caseId === "string") records = records.filter((record) => record.caseId === query.caseId);
    if (typeof query.ownerId === "string") records = records.filter((record) => record.ownerId === query.ownerId);
    if (typeof query.q === "string" && query.q.trim()) {
      const q = query.q.trim().toLowerCase();
      records = records.filter((record) => [record.title, record.caseId, record.runId].some((value) => typeof value === "string" && value.toLowerCase().includes(q)));
    }
    records.sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    return { regressions: records };
  });

  app.get("/api/workspaces/:workspaceId/regressions/:regressionId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const regression = await getData(deps, workspaceId, "regressions", String(getParams(request).regressionId ?? ""));
    if (!regression) throw notFound("Regression");
    return { regression };
  });

  const transition = async (request: Parameters<typeof deps.canRun>[0], workspaceId: string, forcedAction?: string): Promise<Record<string, unknown>> => {
    const ctx = await deps.canRun(request, workspaceId);
    const regressionId = String(getParams(request).regressionId ?? "");
    const existing = await getData(deps, workspaceId, "regressions", regressionId);
    if (!existing) throw notFound("Regression");
    const body = bodyOf(request);
    const statusMap: Record<string, string> = { confirmed: "confirm", resolved: "resolve", waived: "waive", open: "reopen" };
    const action = forcedAction ?? (typeof body.action === "string" ? body.action : typeof body.status === "string" ? statusMap[body.status] ?? "" : "");
    const currentStatus = String(existing.status ?? "open");
    const timestamp = nowIso();
    const history = Array.isArray(existing.history) ? [...(existing.history as Array<Record<string, unknown>>)] : [];
    const note = typeof body.note === "string" ? body.note.trim() : "";
    const reason = typeof body.reason === "string" ? body.reason.trim() : "";
    const actor = { actorId: ctx.account.id, actorEmail: ctx.account.email, at: timestamp };
    let nextStatus = currentStatus;
    let patch: Record<string, unknown> = {};
    if (action === "assign") {
      const assigneeId = typeof body.assigneeId === "string" ? body.assigneeId : typeof body.ownerId === "string" ? body.ownerId : "";
      if (!assigneeId) throw badRequest("assigneeId is required to assign a regression");
      const membership = await deps.store.getMembership(workspaceId, assigneeId);
      if (!membership) throw badRequest("Assignee must be a member of this workspace");
      patch = { ownerId: assigneeId };
      history.push({ id: newId(), action: "assign", from: currentStatus, to: currentStatus, assigneeId, reason, note, ...actor });
    } else if (action === "note") {
      if (!note) throw badRequest("note is required");
      const notes = Array.isArray(existing.notes) ? [...(existing.notes as unknown[])] : [];
      notes.push({ id: newId(), note, ...actor });
      patch = { notes };
      history.push({ id: newId(), action: "note", from: currentStatus, to: currentStatus, note, ...actor });
    } else if (action === "confirm") {
      if (currentStatus !== "open") throw conflict("INVALID_TRANSITION", `Cannot confirm a regression from status ${currentStatus}`);
      nextStatus = "confirmed";
      history.push({ id: newId(), action: "confirm", from: currentStatus, to: nextStatus, reason, note, ...actor });
    } else if (action === "resolve") {
      if (!["open", "confirmed"].includes(currentStatus)) throw conflict("INVALID_TRANSITION", `Cannot resolve a regression from status ${currentStatus}`);
      if (!reason) throw badRequest("A reason is required to resolve a regression", "REASON_REQUIRED");
      nextStatus = "resolved";
      patch = { resolution: { reason, ...actor } };
      history.push({ id: newId(), action: "resolve", from: currentStatus, to: nextStatus, reason, note, ...actor });
    } else if (action === "waive") {
      if (!["open", "confirmed"].includes(currentStatus)) throw conflict("INVALID_TRANSITION", `Cannot waive a regression from status ${currentStatus}`);
      if (!reason) throw badRequest("A reason is required to waive a regression", "REASON_REQUIRED");
      nextStatus = "waived";
      patch = { waiver: { reason, ...actor } };
      history.push({ id: newId(), action: "waive", from: currentStatus, to: nextStatus, reason, note, ...actor });
    } else if (action === "reopen") {
      if (!["resolved", "waived", "confirmed"].includes(currentStatus)) throw conflict("INVALID_TRANSITION", `Cannot reopen a regression from status ${currentStatus}`);
      nextStatus = "open";
      history.push({ id: newId(), action: "reopen", from: currentStatus, to: nextStatus, reason, note, ...actor });
    } else {
      throw badRequest("action must be assign, confirm, note, resolve, waive, or reopen");
    }
    const updated: Record<string, unknown> = {
      ...existing,
      ...patch,
      status: nextStatus,
      history,
      updatedAt: timestamp,
    };
    if (nextStatus !== "waived" && action === "reopen") updated.waiver = existing.waiver ?? null;
    await putData(deps, workspaceId, "regressions", regressionId, updated);
    await deps.audit(ctx, `regression.${action}`, "regression", regressionId, { from: currentStatus, to: nextStatus, reason, assigneeId: patch.ownerId ?? null });
    return { regression: { ...updated, id: regressionId } };
  };

  app.post("/api/workspaces/:workspaceId/regressions/:regressionId/transition", async (request) => transition(request, workspaceParam(request)));
  app.patch("/api/workspaces/:workspaceId/regressions/:regressionId", async (request) => transition(request, workspaceParam(request)));

  // ----------------------------------------------------- captures/cases
  const previewForTrial = async (workspaceId: string, runId: string, caseId: string) => {
    const run = await deps.store.getRun(workspaceId, runId);
    if (!run) throw notFound("Run");
    const trials = await deps.store.getTrials(run.id);
    const trial = trials.find((item) => item.caseId === caseId);
    if (!trial) throw notFound("Trial");
    const secrets = await workspaceSecretValues(deps, workspaceId);
    const input = sanitizeText(trial.input, secrets);
    const expected = sanitizeText(trial.expected, secrets);
    const actual = sanitizeText(trial.actual, secrets);
    const error = sanitizeText(trial.error, secrets);
    const redactions = [
      ...input.redactions.map((item) => ({ ...item, path: "input" })),
      ...expected.redactions.map((item) => ({ ...item, path: "expected" })),
      ...actual.redactions.map((item) => ({ ...item, path: "actual" })),
      ...error.redactions.map((item) => ({ ...item, path: "error" })),
    ];
    return {
      run,
      trial,
      sanitized: { input: input.value, expected: expected.value, actual: actual.value, error: error.value },
      redactions,
      provenance: {
        runId: run.id,
        trialId: trial.id,
        caseId: trial.caseId,
        suiteId: run.suiteId,
        suiteVersion: run.suiteVersion,
        targetId: run.targetId,
        trialFingerprint: trial.canonical?.trialFingerprint ?? null,
        capturedAt: nowIso(),
      },
    };
  };

  app.post("/api/workspaces/:workspaceId/runs/:runId/captures/preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const runId = String(getParams(request).runId ?? "");
    const body = bodyOf(request);
    const caseId = str(body.caseId, "caseId")!;
    const preview = await previewForTrial(workspaceId, runId, caseId);
    return {
      preview: {
        trialId: preview.trial.id,
        input: preview.sanitized.input,
        expected: preview.sanitized.expected,
        actual: preview.sanitized.actual,
        error: preview.sanitized.error,
        redactions: preview.redactions,
        provenance: preview.provenance,
      },
    };
  });

  app.post("/api/workspaces/:workspaceId/captures", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const body = bodyOf(request);
    const runId = str(body.runId, "runId")!;
    const caseId = str(body.caseId, "caseId")!;
    const destinationSuiteId = typeof body.destinationSuiteId === "string" && body.destinationSuiteId ? body.destinationSuiteId : null;
    if (destinationSuiteId && !(await deps.store.getSuite(workspaceId, destinationSuiteId))) throw notFound("Suite");
    const preview = await previewForTrial(workspaceId, runId, caseId);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "captures", id)) throw conflict("CAPTURE_EXISTS", `Capture ${id} already exists`);
    const timestamp = nowIso();
    const title = typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 160) : preview.trial.caseTitle;
    const capture = {
      workspaceId,
      runId,
      trialId: preview.trial.id,
      caseId,
      title,
      input: preview.sanitized.input ?? "",
      expected: preview.sanitized.expected ?? "",
      actual: preview.sanitized.actual,
      error: preview.sanitized.error,
      redactions: preview.redactions,
      provenance: { ...preview.provenance, capturedBy: ctx.account.id },
      destinationSuiteId,
      status: "captured",
      draftCase: null,
      publishedCase: null,
      lastRerunRunId: null,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "captures", id, capture);
    await deps.audit(ctx, "capture.created", "capture", id, { runId, caseId, destinationSuiteId });
    return reply.code(201).send({ capture: { ...capture, id } });
  });

  app.get("/api/workspaces/:workspaceId/captures", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const query = getQuery(request);
    let captures = await listData(deps, workspaceId, "captures");
    if (typeof query.status === "string") captures = captures.filter((capture) => capture.status === query.status);
    captures.sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    return { captures };
  });

  app.get("/api/workspaces/:workspaceId/captures/:captureId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const capture = await getData(deps, workspaceId, "captures", String(getParams(request).captureId ?? ""));
    if (!capture) throw notFound("Capture");
    return { capture };
  });

  app.post("/api/workspaces/:workspaceId/captures/:captureId/draft-case", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const captureId = String(getParams(request).captureId ?? "");
    const capture = await getData(deps, workspaceId, "captures", captureId);
    if (!capture) throw notFound("Capture");
    const body = bodyOf(request);
    const suiteId = typeof body.suiteId === "string" && body.suiteId ? body.suiteId : typeof capture.destinationSuiteId === "string" && capture.destinationSuiteId ? capture.destinationSuiteId : "";
    if (!suiteId) throw badRequest("Choose a destination suite for the draft case");
    const suite = await deps.store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    if (capture.draftCase) {
      return { capture, draftCase: capture.draftCase, case: asRecord(capture.draftCase).case, created: false };
    }
    if (capture.publishedCase) throw conflict("CAPTURE_ALREADY_PUBLISHED", "Capture has already been published as a case");
    const caseId = typeof body.caseId === "string" && body.caseId.trim() ? body.caseId.trim() : `capture-${String(capture.id).slice(0, 8)}`;
    if (suite.cases.some((item) => item.id === caseId)) throw conflict("CASE_ID_CONFLICT", `Suite already contains case ${caseId}`);
    const timestamp = nowIso();
    const draftCaseRecord = {
      caseId,
      suiteId,
      case: {
        id: caseId,
        title: String(capture.title ?? "Captured case"),
        input: String(capture.input ?? ""),
        expected: typeof body.expected === "string" ? body.expected : String(capture.expected ?? ""),
        grader: captureCaseGrader(),
      } satisfies SuiteCase,
      status: "draft",
      suiteVersionAtDraft: suite.version,
      provenance: capture.provenance,
      createdAt: timestamp,
      createdBy: ctx.account.id,
    };
    const updated = { ...capture, destinationSuiteId: suiteId, draftCase: draftCaseRecord, status: "draft_ready", updatedAt: timestamp };
    await putData(deps, workspaceId, "captures", captureId, updated);
    await deps.audit(ctx, "capture.draft_case_created", "capture", captureId, { suiteId, caseId });
    return { capture: { ...updated, id: captureId }, draftCase: draftCaseRecord, case: draftCaseRecord.case, created: true };
  });

  app.post("/api/workspaces/:workspaceId/captures/:captureId/publish", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const captureId = String(getParams(request).captureId ?? "");
    const capture = await getData(deps, workspaceId, "captures", captureId);
    if (!capture) throw notFound("Capture");
    if (capture.publishedCase) {
      return reply.code(200).send({ capture, case: asRecord(capture.publishedCase).case, publishedCase: capture.publishedCase, alreadyPublished: true });
    }
    if (!capture.draftCase) throw conflict("DRAFT_REQUIRED", "Create and review a draft case before publishing");
    const body = bodyOf(request);
    if (body.confirm !== true) throw badRequest("Explicit confirmation (confirm: true) is required to publish a captured case", "CONFIRMATION_REQUIRED");
    const draft = asRecord(capture.draftCase);
    const suiteId = String(draft.suiteId ?? capture.destinationSuiteId ?? "");
    const suite = await deps.store.getSuite(workspaceId, suiteId);
    if (!suite) throw notFound("Suite");
    const capturedCase = asRecord(draft.case) as unknown as SuiteCase;
    if (suite.cases.some((item) => item.id === capturedCase.id)) throw conflict("CASE_ID_CONFLICT", `Suite already contains case ${capturedCase.id}`);
    const existingTasks = suite.tasks && suite.tasks.length > 0 ? suite.tasks : casesToCanonicalTasks(suite.cases);
    const updatedSuite = await deps.store.updateSuite(workspaceId, suiteId, {
      cases: [...suite.cases, capturedCase],
      tasks: [...existingTasks, ...casesToCanonicalTasks([capturedCase])],
    });
    if (!updatedSuite) throw notFound("Suite");
    const timestamp = nowIso();
    const publishedCase = {
      case: capturedCase,
      suiteId,
      suiteVersion: updatedSuite.version,
      publishedAt: timestamp,
      publishedBy: ctx.account.id,
      provenance: draft.provenance ?? capture.provenance,
    };
    const updated = { ...capture, status: "published", publishedCase, updatedAt: timestamp };
    await putData(deps, workspaceId, "captures", captureId, updated);
    await deps.audit(ctx, "capture.published", "capture", captureId, { suiteId, caseId: capturedCase.id, suiteVersion: updatedSuite.version });
    return reply.code(201).send({ capture: { ...updated, id: captureId }, case: capturedCase, publishedCase });
  });

  app.post("/api/workspaces/:workspaceId/captures/:captureId/rerun", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRun(request, workspaceId);
    const captureId = String(getParams(request).captureId ?? "");
    const capture = await getData(deps, workspaceId, "captures", captureId);
    if (!capture) throw notFound("Capture");
    const published = asRecord(capture.publishedCase);
    if (!published.case) throw conflict("CAPTURE_NOT_PUBLISHED", "Publish the captured case before rerunning");
    const body = bodyOf(request);
    const suiteId = String(published.suiteId);
    const originalRun = await deps.store.getRun(workspaceId, String(capture.runId));
    const targetId = typeof body.targetId === "string" && body.targetId ? body.targetId : originalRun?.targetId ?? "";
    if (!targetId) throw badRequest("targetId is required to rerun the captured case");
    const result = await deps.store.createRun({
      workspaceId,
      suiteId,
      targetId,
      idempotencyKey: typeof body.idempotencyKey === "string" && body.idempotencyKey ? body.idempotencyKey.slice(0, 160) : `capture-rerun:${String(capture.id)}`,
      createdBy: ctx.account.id,
      createdByEmail: ctx.account.email,
      createdByName: ctx.account.displayName,
    });
    if (result.created) {
      await putData(deps, workspaceId, "captures", captureId, { ...capture, lastRerunRunId: result.run.id, updatedAt: nowIso() });
      await deps.audit(ctx, "capture.rerun_started", "capture", captureId, { runId: result.run.id, suiteId, targetId });
    }
    return reply.code(result.created ? 202 : 200).send({ run: result.run, created: result.created });
  });

  void clone;
}
