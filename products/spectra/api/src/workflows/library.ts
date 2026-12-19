import type { FastifyInstance } from "fastify";
import { sha256Hex } from "../crypto.js";
import { badRequest, conflict, notFound } from "../errors.js";
import { validateTargetUrl } from "../engine.js";
import type { HttpTargetConfig } from "../types.js";
import {
  type WorkflowDeps,
  asRecord,
  bodyOf,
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

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (char === '"') {
      if (quoted && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else quoted = !quoted;
    } else if (char === "," && !quoted) {
      out.push(current);
      current = "";
    } else current += char;
  }
  out.push(current);
  return out.map((value) => value.trim());
}

export interface DatasetParse {
  rows: unknown[];
  errors: string[];
  columns: string[];
}

export function parseDatasetContent(format: string, content: string): DatasetParse {
  const errors: string[] = [];
  let rows: unknown[] = [];
  let columns: string[] = [];
  if (format === "jsonl") {
    const lines = content.split(/\r?\n/);
    lines.forEach((line, index) => {
      if (!line.trim()) return;
      try {
        const parsed = JSON.parse(line);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) errors.push(`Line ${index + 1}: expected a JSON object`);
        else rows.push(parsed);
      } catch {
        errors.push(`Line ${index + 1}: invalid JSON`);
      }
    });
  } else if (format === "json") {
    try {
      const parsed = JSON.parse(content) as unknown;
      if (Array.isArray(parsed)) rows = parsed;
      else if (parsed && typeof parsed === "object" && Array.isArray((parsed as { rows?: unknown }).rows)) rows = (parsed as { rows: unknown[] }).rows;
      else if (parsed && typeof parsed === "object") rows = [parsed];
      else errors.push("JSON dataset must be an array, an object with rows, or a single object");
      if (rows.some((row) => !row || typeof row !== "object" || Array.isArray(row))) errors.push("Every JSON dataset row must be an object");
    } catch {
      errors.push("Content is not valid JSON");
    }
  } else if (format === "csv") {
    const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length === 0) errors.push("CSV dataset is empty");
    else {
      const header = parseCsvLine(lines[0]!);
      if (header.some((name) => !name)) errors.push("CSV header contains an empty column name");
      columns = header;
      lines.slice(1).forEach((line, index) => {
        const cells = parseCsvLine(line);
        if (cells.length !== header.length) {
          errors.push(`Row ${index + 2}: expected ${header.length} columns, got ${cells.length}`);
          return;
        }
        const row: Record<string, string> = {};
        header.forEach((name, columnIndex) => (row[name] = cells[columnIndex] ?? ""));
        rows.push(row);
      });
    }
  } else if (format === "yaml") {
    const lines = content.split(/\r?\n/).filter((line) => line.trim() && !line.trim().startsWith("#"));
    if (lines.length === 0) errors.push("YAML dataset is empty");
    else if (lines[0]!.trim().startsWith("- ")) {
      let current: Record<string, unknown> | null = null;
      for (let index = 0; index < lines.length; index += 1) {
        const line = lines[index]!;
        const trimmed = line.trim();
        if (trimmed.startsWith("- ")) {
          current = {};
          rows.push(current);
          const rest = trimmed.slice(2);
          const colon = rest.indexOf(":");
          if (colon === -1) errors.push(`Line ${index + 1}: expected key: value`);
          else current[rest.slice(0, colon).trim()] = rest.slice(colon + 1).trim().replace(/^["']|["']$/g, "");
        } else if (current && trimmed.includes(":")) {
          const colon = trimmed.indexOf(":");
          current[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim().replace(/^["']|["']$/g, "");
        } else errors.push(`Line ${index + 1}: unsupported YAML structure (use simple key: value lists)`);
      }
    } else {
      const row: Record<string, unknown> = {};
      for (let index = 0; index < lines.length; index += 1) {
        const trimmed = lines[index]!.trim();
        const colon = trimmed.indexOf(":");
        if (colon === -1) errors.push(`Line ${index + 1}: expected key: value`);
        else row[trimmed.slice(0, colon).trim()] = trimmed.slice(colon + 1).trim().replace(/^["']|["']$/g, "");
      }
      rows = [row];
    }
  } else {
    errors.push("format must be jsonl, json, csv, or yaml");
  }
  if (columns.length === 0 && rows.length > 0 && rows[0] && typeof rows[0] === "object" && !Array.isArray(rows[0])) {
    columns = [...new Set(rows.flatMap((row) => Object.keys(row as Record<string, unknown>)))];
  }
  return { rows, errors, columns };
}

function normalizeGraderDefinition(raw: Record<string, unknown>): { type: "contains" | "equals" | "regex"; value?: string; ignoreCase?: boolean; trim?: boolean } {
  const nested = raw.grader && typeof raw.grader === "object" ? asRecord(raw.grader) : raw;
  const type = nested.type;
  if (type !== "contains" && type !== "equals" && type !== "regex") {
    throw badRequest("Grader type must be contains, equals, or regex (LLM judge graders are not available in hosted deterministic grading)", "GRADER_INVALID");
  }
  const definition: { type: "contains" | "equals" | "regex"; value?: string; ignoreCase?: boolean; trim?: boolean } = { type };
  if (nested.value !== undefined) {
    if (typeof nested.value !== "string") throw badRequest("Grader value must be a string");
    definition.value = nested.value.slice(0, 10_000);
  }
  if (type !== "equals" && !definition.value) throw badRequest(`${type} grader requires a value`);
  if (nested.ignoreCase !== undefined) {
    if (typeof nested.ignoreCase !== "boolean") throw badRequest("ignoreCase must be boolean");
    definition.ignoreCase = nested.ignoreCase;
  }
  if (nested.trim !== undefined) {
    if (typeof nested.trim !== "boolean") throw badRequest("trim must be boolean");
    definition.trim = nested.trim;
  }
  if (type === "regex") {
    try {
      new RegExp(definition.value ?? "", definition.ignoreCase ? "i" : "");
    } catch {
      throw badRequest("Regular expression is invalid", "GRADER_INVALID");
    }
  }
  return definition;
}

function applyDeterministicGrader(definition: { type: string; value?: string; ignoreCase?: boolean; trim?: boolean }, actual: string, expected: string): boolean {
  let a = actual;
  let e = expected;
  if (definition.trim) {
    a = a.trim();
    e = e.trim();
  }
  const ignoreCase = definition.ignoreCase === true;
  if (definition.type === "equals") {
    const value = definition.value !== undefined ? definition.value : e;
    const left = ignoreCase ? a.toLowerCase() : a;
    const right = ignoreCase ? value.toLowerCase() : value;
    return left === right;
  }
  if (definition.type === "contains") {
    const haystack = ignoreCase ? a.toLowerCase() : a;
    const needle = ignoreCase ? String(definition.value ?? "").toLowerCase() : String(definition.value ?? "");
    return haystack.includes(needle);
  }
  try {
    return new RegExp(String(definition.value ?? ""), ignoreCase ? "i" : "").test(a);
  } catch {
    return false;
  }
}

export function registerLibraryRoutes(app: FastifyInstance, deps: WorkflowDeps): void {
  // ------------------------------------------------------------- datasets
  app.post("/api/workspaces/:workspaceId/datasets/preview", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const body = bodyOf(request);
    const format = typeof body.format === "string" ? body.format : "jsonl";
    const content = typeof body.content === "string" ? body.content : "";
    if (!content.trim()) throw badRequest("Dataset content is required");
    const parsed = parseDatasetContent(format, content);
    return {
      preview: {
        valid: parsed.errors.length === 0,
        format,
        rowCount: parsed.rows.length,
        columns: parsed.columns,
        sample: parsed.rows.slice(0, 5),
        errors: parsed.errors,
      },
    };
  });

  app.get("/api/workspaces/:workspaceId/datasets", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const datasets = (await listData(deps, workspaceId, "datasets")).sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    return { datasets };
  });

  app.get("/api/workspaces/:workspaceId/datasets/revisions", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const datasets = await listData(deps, workspaceId, "datasets");
    const byName = new Map<string, Array<Record<string, unknown>>>();
    for (const dataset of datasets) {
      const name = String(dataset.name ?? dataset.id);
      const list = byName.get(name) ?? [];
      list.push({ id: dataset.id, version: dataset.version, createdAt: dataset.createdAt, digest: dataset.sha256, rowCount: dataset.rowCount, pinned: dataset.pinned === true });
      byName.set(name, list);
    }
    return {
      datasets: [...byName.entries()]
        .map(([name, versions]) => ({ name, versions: versions.sort((a, b) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? ""))) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  });

  app.post("/api/workspaces/:workspaceId/datasets", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const name = str(body.name, "name", { max: 160 })!;
    const version = typeof body.version === "string" || typeof body.version === "number" ? String(body.version).trim() || "1" : "1";
    const format = typeof body.format === "string" ? body.format : "jsonl";
    if (typeof body.content !== "string" || !body.content.trim()) throw badRequest("Dataset content is required");
    const parsed = parseDatasetContent(format, body.content);
    if (parsed.errors.length > 0) throw badRequest(`Dataset preview failed: ${parsed.errors.slice(0, 5).join("; ")}`, "DATASET_INVALID");
    const existing = (await listData(deps, workspaceId, "datasets")).find((dataset) => dataset.name === name && String(dataset.version) === version);
    if (existing) throw conflict("DATASET_VERSION_EXISTS", `Dataset ${name} version ${version} already exists; published revisions are immutable`);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "datasets", id)) throw conflict("DATASET_EXISTS", `Dataset ${id} already exists`);
    const stored = await deps.evidenceStore.write(workspaceId, body.content, "text/plain; charset=utf-8");
    const timestamp = nowIso();
    const dataset = {
      workspaceId,
      name,
      version,
      format,
      sha256: sha256Hex(body.content),
      rowCount: parsed.rows.length,
      columns: parsed.columns,
      sample: parsed.rows.slice(0, 5),
      sizeBytes: stored.sizeBytes,
      storageKey: stored.storageKey,
      pinned: body.pinned === true,
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "datasets", id, dataset);
    await deps.audit(ctx, "dataset.created", "dataset", id, { name, version, sha256: dataset.sha256, rowCount: dataset.rowCount });
    return reply.code(201).send({ dataset: { ...dataset, id } });
  });

  app.get("/api/workspaces/:workspaceId/datasets/:datasetId", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const dataset = await getData(deps, workspaceId, "datasets", String(getParams(request).datasetId ?? ""));
    if (!dataset) throw notFound("Dataset");
    return { dataset };
  });

  app.get("/api/workspaces/:workspaceId/datasets/:datasetId/download", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const dataset = await getData(deps, workspaceId, "datasets", String(getParams(request).datasetId ?? ""));
    if (!dataset) throw notFound("Dataset");
    const content = await deps.evidenceStore.read(String(dataset.storageKey));
    const extension = dataset.format === "jsonl" ? "jsonl" : String(dataset.format ?? "txt");
    return reply
      .header("content-type", "text/plain; charset=utf-8")
      .header("content-disposition", `attachment; filename="${String(dataset.name).replace(/[^a-zA-Z0-9._-]/g, "_")}-${String(dataset.version)}.${extension}"`)
      .send(content);
  });

  app.post("/api/workspaces/:workspaceId/datasets/:datasetId/pin", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const datasetId = String(getParams(request).datasetId ?? "");
    const dataset = await getData(deps, workspaceId, "datasets", datasetId);
    if (!dataset) throw notFound("Dataset");
    const body = bodyOf(request);
    const pinned = body.pinned !== false;
    const updated = { ...dataset, pinned, updatedAt: nowIso() };
    await putData(deps, workspaceId, "datasets", datasetId, updated);
    await deps.audit(ctx, pinned ? "dataset.pinned" : "dataset.unpinned", "dataset", datasetId, { version: dataset.version });
    return { dataset: updated };
  });

  // -------------------------------------------------------------- graders
  app.get("/api/workspaces/:workspaceId/graders", async (request) => {
    const workspaceId = workspaceParam(request);
    await deps.canRead(request, workspaceId);
    const graders = (await listData(deps, workspaceId, "graders")).sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
    return { graders };
  });

  app.post("/api/workspaces/:workspaceId/graders", async (request, reply) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const body = bodyOf(request);
    const name = str(body.name, "name", { max: 160 })!;
    const definition = normalizeGraderDefinition(body);
    const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : newId();
    if (await getData(deps, workspaceId, "graders", id)) throw conflict("GRADER_EXISTS", `Grader ${id} already exists`);
    const timestamp = nowIso();
    const grader = {
      workspaceId,
      name,
      description: typeof body.description === "string" ? body.description.slice(0, 2000) : "",
      grader: definition,
      qualification: {
        status: "unqualified",
        method: null,
        calibratedAt: null,
        invalidatedAt: null,
        reason: "New grader definition has not been qualified yet",
        sampleCount: 0,
      },
      qualificationSamples: Array.isArray(body.samples) ? body.samples.slice(0, 100) : [],
      history: [{ action: "created", actorId: ctx.account.id, at: timestamp }],
      createdBy: ctx.account.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "graders", id, grader);
    await deps.audit(ctx, "grader.created", "grader", id, { name, type: definition.type });
    return reply.code(201).send({ grader: { ...grader, id } });
  });

  app.put("/api/workspaces/:workspaceId/graders/:graderId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const graderId = String(getParams(request).graderId ?? "");
    const existing = await getData(deps, workspaceId, "graders", graderId);
    if (!existing) throw notFound("Grader");
    const body = bodyOf(request);
    const name = body.name !== undefined ? str(body.name, "name", { max: 160 })! : String(existing.name);
    const definition = body.grader !== undefined || body.type !== undefined ? normalizeGraderDefinition(body) : (existing.grader as Record<string, unknown>);
    const definitionChanged = JSON.stringify(definition) !== JSON.stringify(existing.grader);
    const timestamp = nowIso();
    const history = Array.isArray(existing.history) ? [...(existing.history as Array<Record<string, unknown>>)] : [];
    history.push({ action: "updated", actorId: ctx.account.id, at: timestamp, definitionChanged });
    const updated = {
      ...existing,
      name,
      description: typeof body.description === "string" ? body.description.slice(0, 2000) : existing.description,
      grader: definition,
      qualification: definitionChanged
        ? { status: "unqualified", method: null, calibratedAt: null, invalidatedAt: null, reason: "Definition changed; recalibration required", sampleCount: 0 }
        : existing.qualification,
      qualificationSamples: Array.isArray(body.samples) ? body.samples.slice(0, 100) : existing.qualificationSamples ?? [],
      history,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "graders", graderId, updated);
    await deps.audit(ctx, "grader.updated", "grader", graderId, { definitionChanged });
    return { grader: { ...updated, id: graderId } };
  });

  const qualifyGrader = async (workspaceId: string, graderId: string, actorId: string, samplesOverride?: unknown): Promise<Record<string, unknown>> => {
    const existing = await getData(deps, workspaceId, "graders", graderId);
    if (!existing) throw notFound("Grader");
    const definition = asRecord(existing.grader) as { type: string; value?: string; ignoreCase?: boolean; trim?: boolean };
    if (definition.type !== "contains" && definition.type !== "equals" && definition.type !== "regex") {
      throw badRequest("Only deterministic graders can be qualified in the hosted library", "JUDGE_NOT_SUPPORTED");
    }
    const samples = Array.isArray(samplesOverride) ? samplesOverride : Array.isArray(existing.qualificationSamples) ? existing.qualificationSamples : [];
    const failures: string[] = [];
    for (let index = 0; index < samples.length; index += 1) {
      const sample = asRecord(samples[index]);
      if (typeof sample.actual !== "string" || typeof sample.expected !== "string" || typeof sample.shouldPass !== "boolean") {
        failures.push(`Sample ${index + 1}: actual, expected and shouldPass are required`);
        continue;
      }
      const passed = applyDeterministicGrader(definition, sample.actual, sample.expected);
      if (passed !== sample.shouldPass) failures.push(`Sample ${index + 1}: expected passed=${sample.shouldPass} but grader returned ${passed}`);
    }
    if (failures.length > 0) throw badRequest(`Grader qualification failed: ${failures.slice(0, 5).join("; ")}`, "QUALIFICATION_FAILED");
    const timestamp = nowIso();
    const history = Array.isArray(existing.history) ? [...(existing.history as Array<Record<string, unknown>>)] : [];
    history.push({ action: "qualified", actorId, at: timestamp, sampleCount: samples.length });
    const updated = {
      ...existing,
      qualificationSamples: samples,
      qualification: {
        status: "qualified",
        method: samples.length > 0 ? "deterministic_samples" : "deterministic_definition",
        calibratedAt: timestamp,
        invalidatedAt: null,
        reason: samples.length > 0 ? `Passed ${samples.length} qualification sample(s)` : "Deterministic definition validated",
        sampleCount: samples.length,
      },
      history,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "graders", graderId, updated);
    return updated;
  };

  app.post("/api/workspaces/:workspaceId/graders/:graderId/qualify", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const graderId = String(getParams(request).graderId ?? "");
    const body = bodyOf(request);
    const updated = await qualifyGrader(workspaceId, graderId, ctx.account.id, body.samples);
    await deps.audit(ctx, "grader.qualified", "grader", graderId, { qualification: updated.qualification });
    return { grader: { ...updated, id: graderId } };
  });

  app.post("/api/workspaces/:workspaceId/graders/:graderId/invalidate", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const graderId = String(getParams(request).graderId ?? "");
    const existing = await getData(deps, workspaceId, "graders", graderId);
    if (!existing) throw notFound("Grader");
    const body = bodyOf(request);
    const reason = str(body.reason, "reason", { max: 2000 })!;
    const timestamp = nowIso();
    const history = Array.isArray(existing.history) ? [...(existing.history as Array<Record<string, unknown>>)] : [];
    history.push({ action: "invalidated", actorId: ctx.account.id, at: timestamp, reason });
    const updated = {
      ...existing,
      qualification: {
        status: "invalidated",
        method: asRecord(existing.qualification).method ?? null,
        calibratedAt: asRecord(existing.qualification).calibratedAt ?? null,
        invalidatedAt: timestamp,
        reason,
        sampleCount: Number(asRecord(existing.qualification).sampleCount ?? 0),
      },
      history,
      updatedAt: timestamp,
    };
    await putData(deps, workspaceId, "graders", graderId, updated);
    await deps.audit(ctx, "grader.invalidated", "grader", graderId, { reason });
    return { grader: { ...updated, id: graderId } };
  });

  app.post("/api/workspaces/:workspaceId/graders/:graderId/recalibrate", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const graderId = String(getParams(request).graderId ?? "");
    const body = bodyOf(request);
    const updated = await qualifyGrader(workspaceId, graderId, ctx.account.id, body.samples);
    await deps.audit(ctx, "grader.recalibrated", "grader", graderId, { qualification: updated.qualification });
    return { grader: { ...updated, id: graderId } };
  });

  app.delete("/api/workspaces/:workspaceId/graders/:graderId", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canEdit(request, workspaceId);
    const graderId = String(getParams(request).graderId ?? "");
    const existing = await getData(deps, workspaceId, "graders", graderId);
    if (!existing) throw notFound("Grader");
    await deps.store.deleteWorkflow(workspaceId, "graders", graderId);
    await deps.audit(ctx, "grader.deleted", "grader", graderId);
    return { ok: true };
  });

  // ------------------------------------------------------ target trust
  app.post("/api/workspaces/:workspaceId/targets/:targetId/trust-check", async (request) => {
    const workspaceId = workspaceParam(request);
    const ctx = await deps.canRead(request, workspaceId);
    const targetId = String(getParams(request).targetId ?? "");
    const target = await deps.store.getTarget(workspaceId, targetId);
    if (!target) throw notFound("Target");
    const checks: Array<{ name: string; ok: boolean; message: string }> = [];
    const blockers: string[] = [];
    if (target.kind === "fixture") {
      checks.push({ name: "fixture", ok: true, message: "Deterministic fixture target runs inside the isolated worker" });
      checks.push({ name: "credentials", ok: true, message: "Fixture targets use no credentials" });
      return {
        trust: {
          status: "trusted",
          capability: { hosted: true, localProcess: false, network: false },
          checks,
          blockers,
          checkedAt: nowIso(),
        },
      };
    }
    const config = target.config as HttpTargetConfig;
    try {
      validateTargetUrl(config.url, deps.policy);
      checks.push({ name: "destination", ok: true, message: "Target URL passes outbound destination policy" });
    } catch (error) {
      blockers.push(error instanceof Error ? error.message : "Target URL is blocked by outbound policy");
      checks.push({ name: "destination", ok: false, message: blockers[blockers.length - 1]! });
    }
    if (config.secretRef) {
      const secret = await deps.store.getSecretCiphertext(workspaceId, config.secretRef);
      const ok = Boolean(secret);
      checks.push({ name: "secret_reference", ok, message: ok ? `Secret reference ${config.secretRef} resolves on this execution host` : `Secret reference ${config.secretRef} does not exist` });
      if (!ok) blockers.push(`Secret reference ${config.secretRef} is missing`);
    } else {
      checks.push({ name: "credentials", ok: true, message: "No secret reference configured; target must accept unauthenticated requests" });
    }
    checks.push({ name: "redirects", ok: true, message: "Redirects to private or loopback addresses are blocked by the worker" });
    checks.push({ name: "local_process", ok: true, message: "Arbitrary process launch is never exposed on managed workers" });
    const trust = {
      status: blockers.length === 0 ? "trusted" : "untrusted",
      capability: { hosted: blockers.length === 0, localProcess: false, network: true, httpsRequired: !deps.policy.allowHttpTargets },
      checks,
      blockers,
      checkedAt: nowIso(),
    };
    await putData(deps, workspaceId, "targets_meta", targetId, { trust });
    await deps.audit(ctx, "target.trust_checked", "target", targetId, { status: trust.status });
    return { trust };
  });

  void getQuery;
}
