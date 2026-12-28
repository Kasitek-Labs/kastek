import { nextHttpToolsRowId } from "./connectionHelpers";
import type {
  HttpActionBodySpec,
  HttpActionDraft,
  HttpActionFieldType,
  HttpActionInputField,
  HttpActionMethod,
  HttpActionPaginationSpec,
  HttpActionResponseSpec,
  HttpActionSourceMeta,
  HttpActionSpec,
  HttpActionValueSource,
  HttpContextField,
  HttpToolRisk,
  JsonObject,
  JsonValue,
} from "./types";

export interface SimpleInputRow {
  id: string;
  name: string;
  type: HttpActionFieldType;
  required: boolean;
  description: string;
  /** Constraints that remain authoritative when editing flat input rows. */
  constraints?: Pick<HttpActionInputField, "properties" | "items" | "enum" | "default">;
}

export type ValueSourceKind = "input" | "fixed" | "context";

export interface SimpleValueRow {
  id: string;
  key: string;
  source: ValueSourceKind;
  input: string;
  fixed: string;
  context: HttpContextField;
}

export interface SimpleResponseFieldRow {
  id: string;
  key: string;
  path: string;
}

export type RetryMode = "" | "none" | "deduplicated" | "manual";

export interface SimpleActionForm {
  name: string;
  description: string;
  method: HttpActionMethod;
  pathTemplate: string;
  connectionId: string;
  url: string;
  risk: HttpToolRisk | "";
  requiresApproval: boolean;
  timeoutMs: string;
  maxResponseBytes: string;
  totalDeadlineMs: string;
  allowedHosts: string;
  idempotencyHeader: string;
  signingSecretRef: string;
  retryMode: RetryMode;
  retryMaxAttempts: string;
  retryBackoffMs: string;
  inputs: SimpleInputRow[];
  pathParams: SimpleValueRow[];
  queryParams: SimpleValueRow[];
  headers: SimpleValueRow[];
  bodyMode: "none" | "json" | "form";
  bodyFields: SimpleValueRow[];
  responseRootPath: string;
  responseFields: SimpleResponseFieldRow[];
  responseOutputSchemaText: string;
  responsePreviewMaxBytes: string;
  paginationEnabled: boolean;
  paginationCursorParam: string;
  paginationCursorLocation: "query" | "header";
  paginationNextCursorPath: string;
  paginationItemsPath: string;
  paginationMaxPages: string;
  sourceMeta?: HttpActionSourceMeta;
}

export const HTTP_METHODS: readonly HttpActionMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

export const HTTP_RISK_OPTIONS: ReadonlyArray<{ value: HttpToolRisk; label: string }> = [
  { value: "read", label: "Read" },
  { value: "write", label: "Write" },
  { value: "destructive", label: "Destructive" },
  { value: "external", label: "External" },
  { value: "financial", label: "Financial" },
  { value: "admin", label: "Admin" },
];

export const HTTP_INPUT_TYPES: readonly HttpActionFieldType[] = [
  "string",
  "number",
  "integer",
  "boolean",
  "array",
  "object",
];

export const CONTEXT_FIELDS: readonly HttpContextField[] = [
  "tenantId",
  "principalId",
  "runId",
  "callId",
];

const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UNSAFE_KEYS = new Set(["__proto__", "prototype", "constructor"]);

function setRecordValue<T>(target: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function looksLikeJsonLiteral(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("{") || trimmed.startsWith("[") || trimmed.startsWith('"')) return true;
  if (/^(true|false|null)$/.test(trimmed)) return true;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(trimmed)) return true;
  return false;
}

export function parseFixedLiteral(text: string): JsonValue {
  if (looksLikeJsonLiteral(text)) {
    try {
      return JSON.parse(text.trim()) as JsonValue;
    } catch {
      // Fall through to treating the value as a literal string.
    }
  }
  return text;
}

export function fixedToText(value: JsonValue): string {
  if (typeof value === "string") {
    return looksLikeJsonLiteral(value) ? JSON.stringify(value) : value;
  }
  return JSON.stringify(value);
}

export function emptyInputRow(partial: Partial<SimpleInputRow> = {}): SimpleInputRow {
  return {
    id: nextHttpToolsRowId("input"),
    name: "",
    type: "string",
    required: true,
    description: "",
    ...partial,
  };
}

export function emptyValueRow(partial: Partial<SimpleValueRow> = {}): SimpleValueRow {
  return {
    id: nextHttpToolsRowId("value"),
    key: "",
    source: "input",
    input: "",
    fixed: "",
    context: "tenantId",
    ...partial,
  };
}

export function emptyResponseFieldRow(
  partial: Partial<SimpleResponseFieldRow> = {},
): SimpleResponseFieldRow {
  return {
    id: nextHttpToolsRowId("output"),
    key: "",
    path: "",
    ...partial,
  };
}

export function emptySimpleActionForm(
  overrides: Partial<SimpleActionForm> = {},
): SimpleActionForm {
  return {
    name: "",
    description: "",
    method: "GET",
    pathTemplate: "/",
    connectionId: "",
    url: "",
    risk: "",
    requiresApproval: false,
    timeoutMs: "",
    maxResponseBytes: "",
    totalDeadlineMs: "",
    allowedHosts: "",
    idempotencyHeader: "",
    signingSecretRef: "",
    retryMode: "",
    retryMaxAttempts: "",
    retryBackoffMs: "",
    inputs: [],
    pathParams: [],
    queryParams: [],
    headers: [],
    bodyMode: "none",
    bodyFields: [],
    responseRootPath: "",
    responseFields: [],
    responseOutputSchemaText: "",
    responsePreviewMaxBytes: "",
    paginationEnabled: false,
    paginationCursorParam: "",
    paginationCursorLocation: "query",
    paginationNextCursorPath: "",
    paginationItemsPath: "",
    paginationMaxPages: "",
    ...overrides,
  };
}

export function defaultRiskForMethod(method: HttpActionMethod): HttpToolRisk {
  if (method === "GET") return "read";
  if (method === "DELETE") return "destructive";
  return "write";
}

export function effectiveRiskForForm(form: Pick<SimpleActionForm, "method" | "risk">): HttpToolRisk {
  if (form.risk) return form.risk;
  return defaultRiskForMethod(form.method);
}

export function isWriteRisk(risk: HttpToolRisk): boolean {
  return risk !== "read";
}

function sourceRowFromValueSource(key: string, source: HttpActionValueSource): SimpleValueRow {
  if (source.source === "input") {
    return emptyValueRow({ key, source: "input", input: source.input });
  }
  if (source.source === "context") {
    return emptyValueRow({ key, source: "context", context: source.field });
  }
  return emptyValueRow({ key, source: "fixed", fixed: fixedToText(source.value) });
}

function sourceFromRow(row: SimpleValueRow): HttpActionValueSource {
  if (row.source === "input") {
    return { source: "input", input: row.input.trim() };
  }
  if (row.source === "context") {
    return { source: "context", field: row.context };
  }
  return { source: "fixed", value: parseFixedLiteral(row.fixed) };
}

function recordToRows(
  record: Record<string, HttpActionValueSource> | undefined,
): SimpleValueRow[] {
  if (!record) return [];
  return Object.entries(record).map(([key, source]) => sourceRowFromValueSource(key, source));
}

function rowsToRecord(rows: SimpleValueRow[]): Record<string, HttpActionValueSource> {
  const record: Record<string, HttpActionValueSource> = {};
  for (const row of rows) {
    const key = row.key.trim();
    if (!key) continue;
    setRecordValue(record, key, sourceFromRow(row));
  }
  return record;
}

function flattenJsonTemplate(
  node: JsonValue,
  prefix: string,
  rows: SimpleValueRow[],
): void {
  if (node !== null && typeof node === "object" && !Array.isArray(node)) {
    const keys = Object.keys(node);
    if (keys.length === 1) {
      const onlyKey = keys[0]!;
      const marker = node[onlyKey];
      if (onlyKey === "$input" && typeof marker === "string") {
        rows.push(emptyValueRow({ key: prefix, source: "input", input: marker }));
        return;
      }
      if (onlyKey === "$fixed") {
        rows.push(emptyValueRow({ key: prefix, source: "fixed", fixed: fixedToText(marker) }));
        return;
      }
      if (onlyKey === "$context" && typeof marker === "string") {
        rows.push(
          emptyValueRow({
            key: prefix,
            source: "context",
            context: marker as HttpContextField,
          }),
        );
        return;
      }
    }
    if (keys.length === 0) {
      if (prefix) {
        rows.push(emptyValueRow({ key: prefix, source: "fixed", fixed: "{}" }));
      }
      return;
    }
    for (const key of keys) {
      const nextPrefix = prefix ? `${prefix}.${key}` : key;
      flattenJsonTemplate(node[key] as JsonValue, nextPrefix, rows);
    }
    return;
  }
  if (prefix) {
    rows.push(emptyValueRow({ key: prefix, source: "fixed", fixed: fixedToText(node) }));
  }
}

function bodyRowsFromSpec(body: HttpActionBodySpec | undefined): {
  bodyMode: "none" | "json" | "form";
  bodyRows: SimpleValueRow[];
} {
  if (!body || body.mode === "none") {
    return { bodyMode: "none", bodyRows: [] };
  }
  if (body.mode === "form") {
    return { bodyMode: "form", bodyRows: recordToRows(body.fields) };
  }
  const rows: SimpleValueRow[] = [];
  if (body.template) {
    flattenJsonTemplate(body.template, "", rows);
  }
  const explicitRows = recordToRows(body.fields);
  const byKey = new Map<string, SimpleValueRow>();
  for (const row of [...rows, ...explicitRows]) {
    const existing = byKey.get(row.key);
    if (existing) {
      byKey.set(row.key, { ...row, id: existing.id });
    } else {
      byKey.set(row.key, row);
    }
  }
  return { bodyMode: "json", bodyRows: [...byKey.values()] };
}

function inputRowsFromFields(fields: readonly HttpActionInputField[]): SimpleInputRow[] {
  return fields.map((field) =>
    emptyInputRow({
      name: field.name,
      type: field.type,
      required: field.required === true,
      description: field.description ?? "",
      constraints: structuredClone({
        ...(field.properties !== undefined ? { properties: field.properties } : {}),
        ...(field.items !== undefined ? { items: field.items } : {}),
        ...(field.enum !== undefined ? { enum: field.enum } : {}),
        ...(field.default !== undefined ? { default: field.default } : {}),
      }),
    }),
  );
}

function parseOptionalPositiveInt(value: string): number | undefined {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function simpleActionFormFromDraft(draft: HttpActionDraft): SimpleActionForm {
  const spec = draft.httpAction;
  const { bodyMode, bodyRows } = bodyRowsFromSpec(spec.body);
  const response = spec.response;
  const pagination: HttpActionPaginationSpec | undefined = spec.pagination;
  const retry = draft.retry;
  const retryMode: RetryMode =
    retry && (retry.mode === "none" || retry.mode === "deduplicated" || retry.mode === "manual")
      ? retry.mode
      : retry && typeof retry.maxAttempts === "number"
        ? "deduplicated"
        : "";
  const form = emptySimpleActionForm({
    name: draft.name ?? "",
    description: draft.description ?? "",
    method: spec.method,
    pathTemplate: spec.pathTemplate,
    connectionId: draft.connectionId ?? "",
    url: draft.url ?? "",
    risk: draft.risk ?? "",
    requiresApproval: draft.requiresApproval === true,
    timeoutMs: draft.timeoutMs !== undefined ? String(draft.timeoutMs) : "",
    maxResponseBytes:
      draft.maxResponseBytes !== undefined ? String(draft.maxResponseBytes) : "",
    totalDeadlineMs:
      draft.totalDeadlineMs !== undefined ? String(draft.totalDeadlineMs) : "",
    allowedHosts: draft.allowedHosts ? draft.allowedHosts.join(", ") : "",
    idempotencyHeader: draft.idempotencyHeader ?? "",
    signingSecretRef: draft.signingSecretRef ?? "",
    retryMode,
    retryMaxAttempts:
      retry && typeof retry.maxAttempts === "number" ? String(retry.maxAttempts) : "",
    retryBackoffMs:
      retry && typeof retry.backoffMs === "number" ? String(retry.backoffMs) : "",
    inputs: inputRowsFromFields(spec.inputs ?? []),
    pathParams: recordToRows(spec.pathParams),
    queryParams: recordToRows(spec.queryParams),
    headers: recordToRows(spec.headers),
    bodyMode,
    bodyFields: bodyRows,
    responseRootPath: response?.rootPath ?? "",
    responseFields: response?.fields
      ? Object.entries(response.fields).map(([key, path]) =>
          emptyResponseFieldRow({ key, path }),
        )
      : [],
    responseOutputSchemaText: response?.outputSchema
      ? JSON.stringify(response.outputSchema, null, 2)
      : "",
    responsePreviewMaxBytes:
      response?.previewMaxBytes !== undefined ? String(response.previewMaxBytes) : "",
    paginationEnabled: pagination !== undefined,
    paginationCursorParam: pagination?.cursorParam ?? "",
    paginationCursorLocation: pagination?.cursorLocation ?? "query",
    paginationNextCursorPath: pagination?.nextCursorPath ?? "",
    paginationItemsPath: pagination?.itemsPath ?? "",
    paginationMaxPages:
      pagination?.maxPages !== undefined ? String(pagination.maxPages) : "",
  });
  if (spec.source) form.sourceMeta = { ...spec.source };
  return form;
}

export function draftFromSimpleActionForm(form: SimpleActionForm): HttpActionDraft {
  const pathTemplate = form.pathTemplate.trim();
  const inputs: HttpActionInputField[] = [];
  for (const row of form.inputs) {
    const name = row.name.trim();
    if (!name) continue;
    inputs.push({
      ...structuredClone(row.constraints ?? {}),
      name,
      type: row.type,
      ...(row.required ? { required: true } : {}),
      ...(row.description.trim() ? { description: row.description.trim() } : {}),
    });
  }

  const pathParams = rowsToRecord(form.pathParams);
  const queryParams = rowsToRecord(form.queryParams);
  const headers = rowsToRecord(form.headers);

  let body: HttpActionBodySpec | undefined;
  if (form.bodyMode === "json") {
    const fields = rowsToRecord(form.bodyFields);
    body = {
      mode: "json",
      ...(Object.keys(fields).length > 0 ? { fields } : {}),
    };
  } else if (form.bodyMode === "form") {
    body = { mode: "form", fields: rowsToRecord(form.bodyFields) };
  }

  let response: HttpActionResponseSpec | undefined;
  if (
    form.responseRootPath.trim() ||
    form.responseFields.length > 0 ||
    form.responseOutputSchemaText.trim() ||
    form.responsePreviewMaxBytes.trim()
  ) {
    response = {};
    if (form.responseRootPath.trim()) response.rootPath = form.responseRootPath.trim();
    const fields: Record<string, string> = {};
    for (const row of form.responseFields) {
      const key = row.key.trim();
      const path = row.path.trim();
      if (!key || !path) continue;
      setRecordValue(fields, key, path);
    }
    if (Object.keys(fields).length > 0) response.fields = fields;
    if (form.responseOutputSchemaText.trim()) {
      const parsed = tryParseJson(form.responseOutputSchemaText);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        response.outputSchema = parsed as Record<string, unknown>;
      }
    }
    const previewMaxBytes = parseOptionalPositiveInt(form.responsePreviewMaxBytes);
    if (previewMaxBytes !== undefined) response.previewMaxBytes = previewMaxBytes;
    if (Object.keys(response).length === 0) response = undefined;
  }

  let pagination: HttpActionPaginationSpec | undefined;
  if (form.paginationEnabled) {
    pagination = {
      mode: "cursor",
      cursorParam: form.paginationCursorParam.trim(),
      cursorLocation: form.paginationCursorLocation,
      nextCursorPath: form.paginationNextCursorPath.trim(),
      ...(form.paginationItemsPath.trim() ? { itemsPath: form.paginationItemsPath.trim() } : {}),
      ...(parseOptionalPositiveInt(form.paginationMaxPages) !== undefined
        ? { maxPages: parseOptionalPositiveInt(form.paginationMaxPages)! }
        : {}),
    };
  }

  const httpAction: HttpActionSpec = {
    method: form.method,
    pathTemplate,
    inputs,
    ...(Object.keys(pathParams).length > 0 ? { pathParams } : {}),
    ...(Object.keys(queryParams).length > 0 ? { queryParams } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(body !== undefined ? { body } : {}),
    ...(response !== undefined ? { response } : {}),
    ...(pagination !== undefined ? { pagination } : {}),
    ...(form.sourceMeta ? { source: { ...form.sourceMeta } } : {}),
  };

  const timeoutMs = parseOptionalPositiveInt(form.timeoutMs);
  const maxResponseBytes = parseOptionalPositiveInt(form.maxResponseBytes);
  const totalDeadlineMs = parseOptionalPositiveInt(form.totalDeadlineMs);
  const allowedHosts = form.allowedHosts
    .split(/[,\n]/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  let retry: HttpActionDraft["retry"];
  if (form.retryMode) {
    retry = { mode: form.retryMode };
    const maxAttempts = parseOptionalPositiveInt(form.retryMaxAttempts);
    const backoffMs = parseOptionalPositiveInt(form.retryBackoffMs);
    if (maxAttempts !== undefined) retry.maxAttempts = maxAttempts;
    if (backoffMs !== undefined) retry.backoffMs = backoffMs;
  }

  return {
    name: form.name.trim(),
    ...(form.description.trim() ? { description: form.description.trim() } : {}),
    ...(form.url.trim() ? { url: form.url.trim() } : {}),
    ...(form.connectionId.trim() ? { connectionId: form.connectionId.trim() } : {}),
    ...(form.risk ? { risk: form.risk } : {}),
    ...(form.requiresApproval ? { requiresApproval: true } : {}),
    ...(timeoutMs !== undefined ? { timeoutMs } : {}),
    ...(maxResponseBytes !== undefined ? { maxResponseBytes } : {}),
    ...(totalDeadlineMs !== undefined ? { totalDeadlineMs } : {}),
    ...(allowedHosts.length > 0 ? { allowedHosts } : {}),
    ...(form.idempotencyHeader.trim()
      ? { idempotencyHeader: form.idempotencyHeader.trim() }
      : {}),
    ...(form.signingSecretRef.trim()
      ? { signingSecretRef: form.signingSecretRef.trim() }
      : {}),
    ...(retry ? { retry } : {}),
    httpAction,
  };
}

export function serializeActionDraft(draft: HttpActionDraft): string {
  return JSON.stringify(draft, null, 2);
}

/**
 * Nested input schemas (object properties, arrays, enums, defaults) cannot be
 * edited losslessly in the flat builder, so open those drafts in JSON mode.
 */
export function draftPreferredInitialMode(draft: HttpActionDraft | null | undefined): "simple" | "advanced" {
  if (!draft) return "simple";
  const complexInput = (draft.httpAction.inputs ?? []).some(
    (field) =>
      (field.properties && field.properties.length > 0) ||
      field.items !== undefined ||
      (field.enum && field.enum.length > 0) ||
      field.default !== undefined,
  );
  return complexInput ? "advanced" : "simple";
}

export type ParseDraftResult =
  | { ok: true; draft: HttpActionDraft }
  | { ok: false; error: string };

export function parseActionDraftText(text: string): ParseDraftResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid JSON: ${error instanceof Error ? error.message : "Unable to parse."}`,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, error: "The action document must be a JSON object." };
  }
  const candidate = parsed as Record<string, unknown>;
  const rawAction = candidate.httpAction;
  if (!rawAction || typeof rawAction !== "object" || Array.isArray(rawAction)) {
    return { ok: false, error: "The action document must include an httpAction object." };
  }
  const action = rawAction as Record<string, unknown>;
  if (typeof action.method !== "string" || !HTTP_METHODS.includes(action.method as HttpActionMethod)) {
    return { ok: false, error: "httpAction.method must be GET, POST, PUT, PATCH, or DELETE." };
  }
  if (typeof action.pathTemplate !== "string" || action.pathTemplate.trim().length === 0) {
    return { ok: false, error: "httpAction.pathTemplate must be a non-empty string." };
  }
  if (!Array.isArray(action.inputs)) {
    return { ok: false, error: "httpAction.inputs must be an array." };
  }
  if (typeof candidate.name !== "string" || candidate.name.trim().length === 0) {
    return { ok: false, error: "name is required." };
  }
  if (candidate.signingSecret !== undefined) {
    return {
      ok: false,
      error: "Raw signingSecret is not accepted in drafts. Use a signingSecretRef.",
    };
  }
  if (
    candidate.signingSecretRef !== undefined &&
    (typeof candidate.signingSecretRef !== "string" ||
      candidate.signingSecretRef.trim().length === 0)
  ) {
    return { ok: false, error: "signingSecretRef must be a non-empty secret reference ID." };
  }
  return { ok: true, draft: candidate as unknown as HttpActionDraft };
}

export function validateSimpleActionForm(form: SimpleActionForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!form.name.trim()) {
    errors.name = "Action name is required.";
  } else if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(form.name.trim())) {
    errors.name = "Use letters, numbers, underscores, dots, or hyphens.";
  }
  const pathTemplate = form.pathTemplate.trim();
  const explicitUrl = form.url.trim();
  if (!pathTemplate) {
    errors.pathTemplate = "Path or URL template is required.";
  } else if (
    !pathTemplate.startsWith("/") &&
    !/^https?:\/\//i.test(pathTemplate)
  ) {
    errors.pathTemplate = "Start with / or a full http(s) URL.";
  } else if (/\s/.test(pathTemplate)) {
    errors.pathTemplate = "Path template cannot contain whitespace.";
  } else if (!form.connectionId.trim() && !/^https?:\/\//i.test(pathTemplate)) {
    if (!/^https?:\/\//i.test(explicitUrl)) {
      errors.connectionId = "Choose a named connection or enter a full https:// URL.";
    } else if (/\s/.test(explicitUrl)) {
      errors.url = "URL cannot contain whitespace.";
    }
  }
  if (explicitUrl && !/^https?:\/\//i.test(explicitUrl)) {
    errors.url = "URL must start with http:// or https://.";
  } else if (explicitUrl && /\s/.test(explicitUrl)) {
    errors.url = "URL cannot contain whitespace.";
  }

  const inputNames = new Set<string>();
  for (const row of form.inputs) {
    const name = row.name.trim();
    if (!name) {
      errors.inputs = "Every input needs a name.";
      continue;
    }
    if (!IDENTIFIER_RE.test(name) || UNSAFE_KEYS.has(name)) {
      errors.inputs = `Input name "${name}" is invalid.`;
    } else if (inputNames.has(name)) {
      errors.inputs = `Duplicate input "${name}".`;
    }
    inputNames.add(name);
  }

  const checkRows = (label: string, rows: SimpleValueRow[], allowDots: boolean) => {
    const seen = new Set<string>();
    for (const row of rows) {
      const key = row.key.trim();
      if (!key) {
        if (row.source !== "fixed" || row.fixed !== "" || row.input || row.key) {
          errors[label] = "Every mapping row needs a key.";
        }
        continue;
      }
      if (allowDots) {
        const segments = key.split(".");
        if (segments.some((segment) => !segment || UNSAFE_KEYS.has(segment))) {
          errors[label] = `Mapping key "${key}" contains an invalid path segment.`;
        }
      } else if (UNSAFE_KEYS.has(key)) {
        errors[label] = `Mapping key "${key}" is not allowed.`;
      }
      if (seen.has(key)) errors[label] = `Duplicate mapping key "${key}".`;
      seen.add(key);
      if (row.source === "input") {
        const root = row.input.trim().includes(".") ? row.input.trim().split(".")[0]! : row.input.trim();
        if (!row.input.trim()) {
          errors[label] = `Mapping "${key}" needs an input source.`;
        } else if (!inputNames.has(row.input.trim()) && !inputNames.has(root)) {
          errors[label] = `Mapping "${key}" references undeclared input "${row.input.trim()}".`;
        }
      }
      if (row.source === "context" && !CONTEXT_FIELDS.includes(row.context)) {
        errors[label] = `Mapping "${key}" has an unsupported context field.`;
      }
      if (row.source === "fixed" && /\r|\n/.test(row.fixed) && label === "headers") {
        errors[label] = `Header "${key}" value cannot contain new lines.`;
      }
    }
  };
  checkRows("pathParams", form.pathParams, false);
  checkRows("queryParams", form.queryParams, false);
  checkRows("headers", form.headers, false);
  checkRows("bodyFields", form.bodyFields, form.bodyMode === "json");

  if (form.method === "GET" && form.bodyMode !== "none") {
    errors.bodyFields = "GET actions cannot define a request body.";
  }
  const risk = effectiveRiskForForm(form);
  if (isWriteRisk(risk)) {
    if (!form.retryMode || form.retryMode === "none") {
      errors.retry =
        "Non-read actions must declare retry behavior: manual reconciliation or deduplicated with an idempotency header.";
    } else if (form.retryMode === "deduplicated" && !form.idempotencyHeader.trim()) {
      errors.idempotencyHeader = "Deduplicated writes require an idempotency header.";
    }
  }

  if (form.responseOutputSchemaText.trim()) {
    const parsed = tryParseJson(form.responseOutputSchemaText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || typeof (parsed as Record<string, unknown>).type !== "string") {
      errors.responseOutputSchemaText = "Output schema must be a JSON object with a type.";
    }
  }
  if (form.paginationEnabled) {
    if (form.method !== "GET") {
      errors.pagination = "Cursor pagination is GET only.";
    } else if (!form.paginationCursorParam.trim()) {
      errors.pagination = "Cursor parameter is required.";
    } else if (!form.paginationNextCursorPath.trim()) {
      errors.pagination = "Next cursor path is required.";
    }
  }
  return errors;
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function draftFromToolConfig(
  toolName: string,
  config: Record<string, unknown>,
): HttpActionDraft {
  const rawAction =
    config.httpAction && typeof config.httpAction === "object" && !Array.isArray(config.httpAction)
      ? (config.httpAction as HttpActionSpec)
      : undefined;
  if (!rawAction) {
    return {
      name: toolName,
      httpAction: { method: "GET", pathTemplate: "/", inputs: [] },
    };
  }
  const draft: HttpActionDraft = {
    name: toolName,
    httpAction: rawAction,
  };
  if (typeof config.description === "string") draft.description = config.description;
  if (typeof config.url === "string") draft.url = config.url;
  if (typeof config.connectionId === "string") draft.connectionId = config.connectionId;
  if (typeof config.risk === "string") draft.risk = config.risk as HttpToolRisk;
  if (typeof config.requiresApproval === "boolean") {
    draft.requiresApproval = config.requiresApproval;
  }
  if (typeof config.timeoutMs === "number") draft.timeoutMs = config.timeoutMs;
  if (typeof config.maxResponseBytes === "number") draft.maxResponseBytes = config.maxResponseBytes;
  if (typeof config.totalDeadlineMs === "number") draft.totalDeadlineMs = config.totalDeadlineMs;
  if (Array.isArray(config.allowedHosts)) {
    draft.allowedHosts = config.allowedHosts.filter(
      (entry): entry is string => typeof entry === "string",
    );
  }
  if (typeof config.idempotencyHeader === "string") {
    draft.idempotencyHeader = config.idempotencyHeader;
  }
  if (typeof config.signingSecretRef === "string" && config.signingSecretRef.trim()) {
    draft.signingSecretRef = config.signingSecretRef.trim();
  }
  if (config.retry && typeof config.retry === "object" && !Array.isArray(config.retry)) {
    draft.retry = config.retry as HttpActionDraft["retry"];
  }
  if (config.source && typeof config.source === "object" && !Array.isArray(config.source)) {
    const source = config.source as Record<string, unknown>;
    if (typeof source.kind === "string" && typeof source.operationId === "string") {
      rawAction.source = {
        kind: source.kind as HttpActionSourceMeta["kind"],
        operationId: source.operationId,
      };
    }
  }
  return draft;
}

export function buildCreateToolPayload(
  draft: HttpActionDraft,
  compiled: {
    inputSchema: Record<string, unknown>;
    config: Record<string, unknown>;
  },
): Record<string, unknown> {
  return {
    name: draft.name.trim(),
    kind: "http",
    inputSchema: compiled.inputSchema,
    config: compiled.config,
    httpAction: draft.httpAction,
    ...(draft.connectionId ? { connectionId: draft.connectionId } : {}),
    ...(draft.risk ? { risk: draft.risk } : {}),
    ...(draft.retry ? { retry: draft.retry } : {}),
    ...(draft.url ? { url: draft.url } : {}),
    ...(draft.allowedHosts ? { allowedHosts: draft.allowedHosts } : {}),
    ...(draft.idempotencyHeader ? { idempotencyHeader: draft.idempotencyHeader } : {}),
    ...(draft.signingSecretRef ? { signingSecretRef: draft.signingSecretRef } : {}),
  };
}

export function buildNewVersionPayload(
  draft: HttpActionDraft,
  compiled: {
    inputSchema: Record<string, unknown>;
    config: Record<string, unknown>;
    httpAction?: HttpActionSpec;
  },
): Record<string, unknown> {
  return {
    schema: compiled.inputSchema,
    config: compiled.config,
    httpAction: compiled.httpAction ?? draft.httpAction,
    ...(draft.connectionId ? { connectionId: draft.connectionId } : {}),
    ...(draft.risk ? { risk: draft.risk } : {}),
    ...(draft.retry ? { retry: draft.retry } : {}),
    ...(draft.url ? { url: draft.url } : {}),
    ...(draft.allowedHosts ? { allowedHosts: draft.allowedHosts } : {}),
    ...(draft.idempotencyHeader ? { idempotencyHeader: draft.idempotencyHeader } : {}),
    ...(draft.signingSecretRef ? { signingSecretRef: draft.signingSecretRef } : {}),
  };
}

export function sampleArgsFromInputFields(
  fields: readonly HttpActionInputField[],
): Record<string, JsonValue> {
  const out: Record<string, JsonValue> = {};
  for (const field of fields) {
    setRecordValue(out, field.name, sampleValueForField(field));
  }
  return out;
}

function sampleValueForField(field: Omit<HttpActionInputField, "name" | "required">): JsonValue {
  if (field.default !== undefined) return field.default;
  if (field.enum && field.enum.length > 0) return field.enum[0]!;
  switch (field.type) {
    case "string":
      return "";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    case "array":
      return [];
    case "object": {
      const out: JsonObject = {};
      for (const child of field.properties ?? []) {
        setRecordValue(out, child.name, sampleValueForField(child));
      }
      return out;
    }
  }
}

export function sampleArgsFromInputSchema(
  schema: Record<string, unknown> | undefined,
): Record<string, JsonValue> {
  if (!schema || typeof schema !== "object") return {};
  const properties = schema.properties;
  if (!properties || typeof properties !== "object" || Array.isArray(properties)) return {};
  const out: Record<string, JsonValue> = {};
  for (const [key, rawNode] of Object.entries(properties as Record<string, unknown>)) {
    if (!rawNode || typeof rawNode !== "object" || Array.isArray(rawNode)) continue;
    const node = rawNode as Record<string, unknown>;
    const type = typeof node.type === "string" ? node.type : "string";
    const field: Omit<HttpActionInputField, "name" | "required"> = {
      type: HTTP_INPUT_TYPES.includes(type as HttpActionFieldType)
        ? (type as HttpActionFieldType)
        : "string",
    };
    if (Array.isArray(node.enum)) field.enum = node.enum as JsonValue[];
    if ("default" in node) field.default = node.default as JsonValue;
    if (field.type === "object" && node.properties && typeof node.properties === "object") {
      const nested = node.properties as Record<string, unknown>;
      field.properties = Object.entries(nested).map(([name, child]) => ({
        name,
        ...(child && typeof child === "object" && !Array.isArray(child)
          ? { type: (((child as Record<string, unknown>).type as HttpActionFieldType) ?? "string") }
          : { type: "string" as const }),
      }));
      // Use full recursive schema parsing for nested fields.
      field.properties = parseSchemaProperties(nested);
    }
    setRecordValue(out, key, sampleValueForField(field));
  }
  return out;
}

function parseSchemaProperties(
  properties: Record<string, unknown>,
): HttpActionInputField[] {
  const fields: HttpActionInputField[] = [];
  for (const [name, rawNode] of Object.entries(properties)) {
    if (!rawNode || typeof rawNode !== "object" || Array.isArray(rawNode)) continue;
    const node = rawNode as Record<string, unknown>;
    const type = typeof node.type === "string" ? node.type : "string";
    const field: HttpActionInputField = {
      name,
      type: HTTP_INPUT_TYPES.includes(type as HttpActionFieldType)
        ? (type as HttpActionFieldType)
        : "string",
    };
    if (Array.isArray(node.enum)) field.enum = node.enum as JsonValue[];
    if ("default" in node) field.default = node.default as JsonValue;
    if (field.type === "object" && node.properties && typeof node.properties === "object") {
      field.properties = parseSchemaProperties(node.properties as Record<string, unknown>);
    }
    fields.push(field);
  }
  return fields;
}

export interface OutputFieldRow {
  path: string;
  value: JsonValue;
  valueText: string;
  type: string;
}

export function flattenProjectedOutput(output: JsonValue | null | undefined): OutputFieldRow[] {
  const rows: OutputFieldRow[] = [];
  if (output === null || output === undefined) return rows;
  const visit = (value: JsonValue, path: string) => {
    if (Array.isArray(value)) {
      if (value.length === 0) {
        rows.push({ path: path || "[]", value, valueText: "[]", type: "array" });
        return;
      }
      value.forEach((item, index) => visit(item, `${path}[${index}]`));
      return;
    }
    if (value !== null && typeof value === "object") {
      const keys = Object.keys(value);
      if (keys.length === 0) {
        rows.push({ path: path || "{}", value, valueText: "{}", type: "object" });
        return;
      }
      for (const key of keys) {
        visit(value[key] as JsonValue, path ? `${path}.${key}` : key);
      }
      return;
    }
    rows.push({
      path: path || "$",
      value,
      valueText: typeof value === "string" ? value : JSON.stringify(value),
      type: value === null ? "null" : typeof value,
    });
  };
  visit(output, "");
  return rows;
}

export function buildSelectedOutput(
  rows: readonly OutputFieldRow[],
  selectedPaths: ReadonlySet<string>,
): Record<string, JsonValue> | null {
  if (selectedPaths.size === 0) return null;
  const selected: Record<string, JsonValue> = {};
  for (const row of rows) {
    if (!selectedPaths.has(row.path)) continue;
    setRecordValue(selected, row.path, row.value);
  }
  return selected;
}

export function inputFieldsFromSimpleRows(rows: SimpleInputRow[]): HttpActionInputField[] {
  return rows
    .filter((row) => row.name.trim().length > 0)
    .map((row) => ({
      name: row.name.trim(),
      type: row.type,
      ...(row.required ? { required: true } : {}),
      ...(row.description.trim() ? { description: row.description.trim() } : {}),
    }));
}

export function formatJson(value: unknown): string {
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}
