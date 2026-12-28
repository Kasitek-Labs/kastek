import { redactSensitiveText } from "./connectionHelpers";
import type {
  CurlImportPreviewResponse,
  CurlPromotion,
  HttpActionMethod,
  ImportCommitOperation,
  OpenApiImportedOperation,
  OpenApiImportDiff,
  OpenApiImportDiffEntry,
  OpenApiImportPreviewResponse,
  OpenApiTagGroup,
} from "./types";

export interface OpenApiFilters {
  search: string;
  method: "" | HttpActionMethod;
  tag: string;
}

export function filterOpenApiOperations(
  operations: readonly OpenApiImportedOperation[],
  filters: OpenApiFilters,
): OpenApiImportedOperation[] {
  const query = filters.search.trim().toLowerCase();
  const method = filters.method;
  const tag = filters.tag;
  return operations.filter((operation) => {
    if (method && operation.method !== method) return false;
    if (tag && tag !== "__all__" && operation.primaryTag !== tag && !operation.tags.includes(tag)) {
      return false;
    }
    if (!query) return true;
    const haystack = [
      operation.name,
      operation.operationId ?? "",
      operation.summary ?? "",
      operation.description,
      operation.method,
      operation.path,
      ...operation.tags,
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function groupOpenApiOperations(
  operations: readonly OpenApiImportedOperation[],
): OpenApiTagGroup[] {
  const groups = new Map<string, OpenApiImportedOperation[]>();
  for (const operation of operations) {
    const tag = operation.primaryTag || "untagged";
    const existing = groups.get(tag);
    if (existing) existing.push(operation);
    else groups.set(tag, [operation]);
  }
  return [...groups.entries()]
    .map(([tag, groupOperations]) => ({ tag, operations: groupOperations }))
    .sort((left, right) => left.tag.localeCompare(right.tag));
}

export function openApiTagOptions(preview: OpenApiImportPreviewResponse): string[] {
  const tags = new Set<string>();
  for (const operation of preview.operations) {
    if (operation.primaryTag) tags.add(operation.primaryTag);
    for (const tag of operation.tags) tags.add(tag);
  }
  return [...tags].sort((left, right) => left.localeCompare(right));
}

export function defaultOpenApiSelection(preview: OpenApiImportPreviewResponse): Set<string> {
  const selected = new Set<string>();
  for (const operation of preview.operations) {
    if (operation.selectedByDefault) selected.add(operation.name);
  }
  return selected;
}

export function selectAllOpenApiOperations(
  operations: readonly OpenApiImportedOperation[],
  selected: boolean,
): Set<string> {
  const next = new Set<string>();
  if (selected) {
    for (const operation of operations) next.add(operation.name);
  }
  return next;
}

/**
 * Reconcile selection after a re-import preview while preserving choices for
 * operations that still exist. New operations follow the preview defaults.
 */
export function reconcileOpenApiSelection(
  previous: ReadonlySet<string>,
  previousNames: ReadonlySet<string>,
  preview: OpenApiImportPreviewResponse,
): Set<string> {
  const present = new Set(preview.operations.map((operation) => operation.name));
  const next = new Set<string>();
  for (const operation of preview.operations) {
    if (present.has(operation.name)) {
      if (previousNames.has(operation.name)) {
        if (previous.has(operation.name)) next.add(operation.name);
      } else if (operation.selectedByDefault) {
        next.add(operation.name);
      }
    }
  }
  return next;
}

export function buildOpenApiPreviewRequest(input: {
  mode: "paste" | "file" | "url";
  specText: string;
  specUrl: string;
}): { ok: true; body: { specText?: string; specUrl?: string } } | { ok: false; error: string } {
  if (input.mode === "url") {
    const url = input.specUrl.trim();
    if (!url) return { ok: false, error: "Enter an OpenAPI document URL." };
    if (!/^https?:\/\//i.test(url)) {
      return { ok: false, error: "Spec URL must start with http:// or https://." };
    }
    return { ok: true, body: { specUrl: url } };
  }
  const text = input.specText.trim();
  if (!text) {
    return {
      ok: false,
      error:
        input.mode === "file"
          ? "Choose an OpenAPI file or paste its contents."
          : "Paste an OpenAPI JSON or YAML document.",
    };
  }
  return { ok: true, body: { specText: input.specText } };
}

export interface OpenApiCommitOptions {
  writeRetry: "manual" | "deduplicated";
  idempotencyHeader?: string;
  hasConnection: boolean;
}

export function buildOpenApiCommitOperations(
  operations: readonly OpenApiImportedOperation[],
  selectedNames: ReadonlySet<string>,
  options: OpenApiCommitOptions,
): ImportCommitOperation[] {
  const result: ImportCommitOperation[] = [];
  for (const operation of operations) {
    if (!selectedNames.has(operation.name)) continue;
    const operationCommit: ImportCommitOperation = {
      name: operation.name,
      description: operation.description,
      httpAction: operation.draft,
      risk: operation.risk,
    };
    if (!options.hasConnection) {
      operationCommit.url = operation.url;
    }
    if (operation.risk !== "read") {
      if (options.writeRetry === "deduplicated") {
        const header = options.idempotencyHeader?.trim() || "Idempotency-Key";
        operationCommit.retry = { mode: "deduplicated" };
        operationCommit.idempotencyHeader = header;
      } else {
        operationCommit.retry = { mode: "manual" };
      }
    }
    result.push(operationCommit);
  }
  return result;
}

export interface DiffSummary {
  additions: number;
  edits: number;
  removals: number;
  unchanged: number;
  total: number;
  hasChanges: boolean;
}

export function summarizeOpenApiDiff(diff: OpenApiImportDiff | undefined): DiffSummary {
  const additions = diff?.additions.length ?? 0;
  const edits = diff?.edits.length ?? 0;
  const removals = diff?.removals.length ?? 0;
  const unchanged = diff?.unchanged.length ?? 0;
  return {
    additions,
    edits,
    removals,
    unchanged,
    total: additions + edits + removals + unchanged,
    hasChanges: additions + edits + removals > 0,
  };
}

export interface DiffDisplayRow {
  kind: "addition" | "edit" | "removal" | "unchanged";
  name: string;
  detail: string;
}

export function flattenOpenApiDiff(diff: OpenApiImportDiff | undefined): DiffDisplayRow[] {
  if (!diff) return [];
  const rows: DiffDisplayRow[] = [];
  const push = (kind: DiffDisplayRow["kind"], entries: OpenApiImportDiffEntry[]) => {
    for (const entry of entries) {
      let detail = "";
      if (kind === "edit" && entry.changes && entry.changes.length > 0) {
        detail = `Changed: ${entry.changes.join(", ")}`;
      } else if (kind === "addition") {
        detail = entry.operationId ? `New operation · ${entry.operationId}` : "New tool";
      } else if (kind === "removal") {
        detail = "Existing tool is absent from the new spec";
      } else {
        detail = "No changes";
      }
      rows.push({ kind, name: entry.name, detail });
    }
  };
  push("addition", diff.additions);
  push("edit", diff.edits);
  push("removal", diff.removals);
  push("unchanged", diff.unchanged);
  return rows;
}

export function openApiLikelyWriteCount(operations: readonly OpenApiImportedOperation[]): number {
  return operations.filter((operation) => operation.risk !== "read").length;
}

export interface CurlLiteralRow {
  id: string;
  location: CurlPromotion["location"];
  key: string;
  valueText: string;
  suggestedName: string;
  promotion: CurlPromotion;
}

export function curlLiteralId(location: CurlPromotion["location"], key: string): string {
  return `${location}:${key}`;
}

const SENSITIVE_LITERAL_KEY =
  /^(?:authorization|proxy-authorization|cookie|set-cookie|api[-_]?key|apikey|access[-_]?token|auth[-_]?token|refresh[-_]?token|id[-_]?token|client[-_]?secret|password|passwd|secret|token|x-api-key|x-auth-token)$/i;

function redactLiteralValue(key: string, text: string): string {
  if (SENSITIVE_LITERAL_KEY.test(key.trim())) return "[REDACTED]";
  return redactSensitiveText(text);
}

function formatLiteralValue(key: string, value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return redactLiteralValue(key, text ?? "");
}

export function buildCurlLiteralRows(preview: CurlImportPreviewResponse): CurlLiteralRow[] {
  const rows: CurlLiteralRow[] = [];
  for (const segment of preview.remainingLiterals.pathSegments) {
    const key = String(segment.index);
    rows.push({
      id: curlLiteralId("path", key),
      location: "path",
      key,
      valueText: redactSensitiveText(segment.value),
      suggestedName: segment.suggestedName,
      promotion: {
        location: "path",
        key,
        inputName: segment.suggestedName,
        required: true,
      },
    });
  }
  for (const [key, value] of Object.entries(preview.remainingLiterals.queryParams)) {
    rows.push({
      id: curlLiteralId("query", key),
      location: "query",
      key,
      valueText: formatLiteralValue(key, value),
      suggestedName: key,
      promotion: {
        location: "query",
        key,
        inputName: key.replace(/[^A-Za-z0-9_]/g, "_"),
        required: true,
      },
    });
  }
  for (const [key, value] of Object.entries(preview.remainingLiterals.headers)) {
    rows.push({
      id: curlLiteralId("header", key),
      location: "header",
      key,
      valueText: formatLiteralValue(key, value),
      suggestedName: key,
      promotion: {
        location: "header",
        key,
        inputName: key.replace(/[^A-Za-z0-9_]/g, "_").toLowerCase(),
        required: true,
      },
    });
  }
  for (const [key, value] of Object.entries(preview.remainingLiterals.bodyFields)) {
    rows.push({
      id: curlLiteralId("body", key),
      location: "body",
      key,
      valueText: formatLiteralValue(key, value),
      suggestedName: key,
      promotion: {
        location: "body",
        key,
        inputName: key.replace(/[^A-Za-z0-9_]/g, "_"),
        required: true,
      },
    });
  }
  return rows;
}

export function defaultCurlPromotionSelection(
  preview: CurlImportPreviewResponse,
): Set<string> {
  const selected = new Set<string>();
  const rows = buildCurlLiteralRows(preview);
  for (const row of rows) {
    // Headers are frequently protocol metadata; keep them fixed unless chosen.
    if (row.location !== "header") selected.add(row.id);
  }
  return selected;
}

export function selectedCurlPromotions(
  rows: readonly CurlLiteralRow[],
  selectedIds: ReadonlySet<string>,
): CurlPromotion[] {
  return rows
    .filter((row) => selectedIds.has(row.id))
    .map((row) => ({
      location: row.location,
      key: row.key,
      ...(row.promotion.inputName ? { inputName: row.promotion.inputName } : {}),
      ...(row.promotion.required !== undefined ? { required: row.promotion.required } : {}),
    }));
}

export function buildCurlCommitOperation(
  preview: CurlImportPreviewResponse,
  options: OpenApiCommitOptions,
): ImportCommitOperation {
  const operation: ImportCommitOperation = {
    name: preview.name,
    description: preview.description,
    httpAction: preview.draft,
    risk: preview.risk,
  };
  if (!options.hasConnection) {
    operation.url = preview.url;
  }
  if (preview.risk !== "read") {
    if (options.writeRetry === "deduplicated") {
      operation.retry = { mode: "deduplicated" };
      operation.idempotencyHeader = options.idempotencyHeader?.trim() || "Idempotency-Key";
    } else {
      operation.retry = { mode: "manual" };
    }
  }
  return operation;
}

export function curlCommandSummary(preview: CurlImportPreviewResponse): string {
  return `${preview.maskedRequest.method} ${preview.maskedRequest.url}`;
}

export function redactImportText(value: string): string {
  return redactSensitiveText(value);
}
