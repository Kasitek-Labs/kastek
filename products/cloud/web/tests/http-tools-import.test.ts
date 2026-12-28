import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCurlCommitOperation,
  buildCurlLiteralRows,
  buildOpenApiCommitOperations,
  buildOpenApiPreviewRequest,
  curlCommandSummary,
  curlLiteralId,
  defaultCurlPromotionSelection,
  defaultOpenApiSelection,
  filterOpenApiOperations,
  flattenOpenApiDiff,
  groupOpenApiOperations,
  openApiLikelyWriteCount,
  openApiTagOptions,
  reconcileOpenApiSelection,
  redactImportText,
  selectAllOpenApiOperations,
  selectedCurlPromotions,
  summarizeOpenApiDiff,
} from "../src/nexus-ui/features/http-tools/importHelpers.ts";
import type {
  CurlImportPreviewResponse,
  HttpActionSpec,
  OpenApiImportedOperation,
  OpenApiImportPreviewResponse,
} from "../src/nexus-ui/features/http-tools/types.ts";

function spec(overrides: Partial<HttpActionSpec> = {}): HttpActionSpec {
  return {
    method: "GET",
    pathTemplate: "/v1/customers/{id}",
    inputs: [{ name: "id", type: "string", required: true }],
    ...overrides,
  };
}

function operation(
  overrides: Partial<OpenApiImportedOperation> = {},
): OpenApiImportedOperation {
  return {
    name: "get_customer",
    baseName: "get_customer",
    operationId: "getCustomer",
    method: "GET",
    path: "/v1/customers/{id}",
    url: "https://api.example.com/v1/customers/{id}",
    summary: "Get customer",
    description: "",
    tags: ["customers"],
    primaryTag: "customers",
    deprecated: false,
    risk: "read",
    requiresApproval: false,
    selectedByDefault: true,
    unresolvedMappings: [],
    warnings: [],
    draft: spec(),
    ...overrides,
  };
}

function preview(
  overrides: Partial<OpenApiImportPreviewResponse> = {},
): OpenApiImportPreviewResponse {
  return {
    openapiVersion: "3.1.0",
    title: "Billing API",
    specVersion: "1.0.0",
    specDigest: "sha256:abcdef0123456789",
    servers: [{ url: "https://api.example.com", rawUrl: "https://api.example.com" }],
    supportedSecuritySchemes: [],
    unsupportedSecuritySchemes: [],
    totalOperations: 2,
    operations: [operation()],
    groupsByTag: [],
    nameCollisions: [],
    warnings: [],
    ...overrides,
  };
}

test("OpenAPI operation filtering, grouping, and tag options", () => {
  const getCustomer = operation();
  const createCustomer = operation({
    name: "create_customer",
    baseName: "create_customer",
    operationId: "createCustomer",
    method: "POST",
    path: "/v1/customers",
    url: "https://api.example.com/v1/customers",
    summary: "Create customer",
    tags: ["customers", "writes"],
    primaryTag: "customers",
    risk: "write",
    requiresApproval: true,
    selectedByDefault: false,
    draft: spec({ method: "POST", pathTemplate: "/v1/customers", inputs: [] }),
  });
  const listInvoices = operation({
    name: "list_invoices",
    baseName: "list_invoices",
    operationId: "listInvoices",
    path: "/v1/invoices",
    url: "https://api.example.com/v1/invoices",
    summary: "List invoices",
    tags: ["billing"],
    primaryTag: "billing",
    selectedByDefault: true,
    draft: spec({ pathTemplate: "/v1/invoices", inputs: [] }),
  });
  const previewData = preview({
    operations: [getCustomer, createCustomer, listInvoices],
    totalOperations: 3,
  });

  assert.deepEqual(openApiTagOptions(previewData), ["billing", "customers", "writes"]);
  assert.deepEqual(
    groupOpenApiOperations(previewData.operations).map((group) => [
      group.tag,
      group.operations.map((entry) => entry.name),
    ]),
    [
      ["billing", ["list_invoices"]],
      ["customers", ["get_customer", "create_customer"]],
    ],
  );
  // Untagged operations collect under "untagged".
  assert.equal(
    groupOpenApiOperations([{ ...getCustomer, primaryTag: "", tags: [] }])[0]?.tag,
    "untagged",
  );

  assert.deepEqual(
    filterOpenApiOperations(previewData.operations, { search: "create", method: "", tag: "" }).map(
      (entry) => entry.name,
    ),
    ["create_customer"],
  );
  assert.deepEqual(
    filterOpenApiOperations(previewData.operations, { search: "customers", method: "GET", tag: "" }).map(
      (entry) => entry.name,
    ),
    ["get_customer"],
  );
  assert.deepEqual(
    filterOpenApiOperations(previewData.operations, { search: "", method: "", tag: "writes" }).map(
      (entry) => entry.name,
    ),
    ["create_customer"],
  );
  assert.deepEqual(
    filterOpenApiOperations(previewData.operations, { search: "", method: "", tag: "billing" }).map(
      (entry) => entry.name,
    ),
    ["list_invoices"],
  );
  // __all__ is treated like no tag filter.
  assert.equal(
    filterOpenApiOperations(previewData.operations, { search: "", method: "", tag: "__all__" }).length,
    3,
  );
  assert.equal(
    filterOpenApiOperations(previewData.operations, { search: "nope", method: "", tag: "" }).length,
    0,
  );

  assert.deepEqual([...defaultOpenApiSelection(previewData)], ["get_customer", "list_invoices"]);
  assert.deepEqual([...selectAllOpenApiOperations(previewData.operations, true)], [
    "get_customer",
    "create_customer",
    "list_invoices",
  ]);
  assert.equal(selectAllOpenApiOperations(previewData.operations, false).size, 0);
  assert.equal(openApiLikelyWriteCount(previewData.operations), 1);

  // Re-import reconciliation preserves previous selections, drops removed operations,
  // and applies defaults only to new operations.
  const nextPreview = preview({
    operations: [
      { ...getCustomer, selectedByDefault: true },
      { ...listInvoices, selectedByDefault: false },
      { ...createCustomer, name: "create_customer_new", selectedByDefault: false },
      { ...createCustomer, name: "delete_customer", baseName: "delete_customer", selectedByDefault: true },
    ],
  });
  const reconciled = reconcileOpenApiSelection(
    new Set(["get_customer", "list_invoices"]),
    new Set(["get_customer", "create_customer", "list_invoices"]),
    nextPreview,
  );
  assert.deepEqual([...reconciled], ["get_customer", "list_invoices", "delete_customer"]);
});

test("OpenAPI preview request builder validates source selection", () => {
  assert.deepEqual(
    buildOpenApiPreviewRequest({ mode: "paste", specText: "openapi: 3.1.0", specUrl: "" }),
    { ok: true, body: { specText: "openapi: 3.1.0" } },
  );
  assert.equal(
    buildOpenApiPreviewRequest({ mode: "paste", specText: "   ", specUrl: "" }).ok,
    false,
  );
  assert.equal(
    buildOpenApiPreviewRequest({ mode: "file", specText: "", specUrl: "" }).ok,
    false,
  );
  assert.deepEqual(
    buildOpenApiPreviewRequest({
      mode: "url",
      specText: "",
      specUrl: " https://api.example.com/openapi.json ",
    }),
    { ok: true, body: { specUrl: "https://api.example.com/openapi.json" } },
  );
  assert.equal(
    buildOpenApiPreviewRequest({ mode: "url", specText: "", specUrl: "ftp://example.com/spec" }).ok,
    false,
  );
  assert.equal(
    buildOpenApiPreviewRequest({ mode: "url", specText: "", specUrl: "" }).ok,
    false,
  );
});

test("OpenAPI commit operations apply connection, URL, and write retry rules", () => {
  const read = operation();
  const write = operation({
    name: "create_customer",
    method: "POST",
    risk: "write",
    requiresApproval: true,
    draft: spec({ method: "POST", pathTemplate: "/v1/customers", inputs: [] }),
  });
  const destructive = operation({
    name: "delete_customer",
    method: "DELETE",
    risk: "destructive",
    requiresApproval: true,
    draft: spec({ method: "DELETE", pathTemplate: "/v1/customers/{id}" }),
  });

  const withConnectionManual = buildOpenApiCommitOperations(
    [read, write],
    new Set(["get_customer", "create_customer"]),
    { writeRetry: "manual", idempotencyHeader: "Idempotency-Key", hasConnection: true },
  );
  assert.equal(withConnectionManual.length, 2);
  assert.equal(withConnectionManual[0]?.url, undefined);
  assert.equal(withConnectionManual[0]?.retry, undefined);
  assert.deepEqual(withConnectionManual[1]?.retry, { mode: "manual" });
  assert.equal(withConnectionManual[1]?.idempotencyHeader, undefined);
  assert.equal(withConnectionManual[1]?.risk, "write");
  assert.equal(withConnectionManual[1]?.httpAction.method, "POST");

  const withoutConnectionDedup = buildOpenApiCommitOperations(
    [read, write, destructive],
    new Set(["get_customer", "create_customer", "delete_customer"]),
    { writeRetry: "deduplicated", idempotencyHeader: "  ", hasConnection: false },
  );
  assert.equal(withoutConnectionDedup[0]?.url, "https://api.example.com/v1/customers/{id}");
  assert.deepEqual(withoutConnectionDedup[1]?.retry, { mode: "deduplicated" });
  assert.equal(withoutConnectionDedup[1]?.idempotencyHeader, "Idempotency-Key");
  assert.equal(withoutConnectionDedup[2]?.risk, "destructive");
  assert.equal(withoutConnectionDedup[2]?.url, "https://api.example.com/v1/customers/{id}");
  assert.equal(withoutConnectionDedup[2]?.idempotencyHeader, "Idempotency-Key");

  const customHeader = buildOpenApiCommitOperations([destructive], new Set(["delete_customer"]), {
    writeRetry: "deduplicated",
    idempotencyHeader: "X-Request-Key",
    hasConnection: true,
  });
  assert.equal(customHeader[0]?.idempotencyHeader, "X-Request-Key");
  assert.equal(buildOpenApiCommitOperations([read], new Set(), { writeRetry: "manual", hasConnection: true }).length, 0);
});

test("OpenAPI diff summary and flattening", () => {
  const diff = {
    additions: [{ name: "new_tool", operationId: "newTool" }],
    edits: [{ name: "get_customer", changes: ["description", "parameters"] }],
    removals: [{ name: "old_tool" }],
    unchanged: [{ name: "list_invoices" }],
  };
  assert.deepEqual(summarizeOpenApiDiff(diff), {
    additions: 1,
    edits: 1,
    removals: 1,
    unchanged: 1,
    total: 4,
    hasChanges: true,
  });
  assert.deepEqual(summarizeOpenApiDiff(undefined), {
    additions: 0,
    edits: 0,
    removals: 0,
    unchanged: 0,
    total: 0,
    hasChanges: false,
  });
  assert.equal(
    summarizeOpenApiDiff({
      additions: [],
      edits: [],
      removals: [],
      unchanged: [{ name: "same" }],
    }).hasChanges,
    false,
  );
  assert.deepEqual(flattenOpenApiDiff(diff), [
    { kind: "addition", name: "new_tool", detail: "New operation · newTool" },
    { kind: "edit", name: "get_customer", detail: "Changed: description, parameters" },
    { kind: "removal", name: "old_tool", detail: "Existing tool is absent from the new spec" },
    { kind: "unchanged", name: "list_invoices", detail: "No changes" },
  ]);
  assert.deepEqual(flattenOpenApiDiff(undefined), []);
});

function curlPreview(
  overrides: Partial<CurlImportPreviewResponse> = {},
): CurlImportPreviewResponse {
  return {
    name: "create_ticket",
    description: "Create a support ticket",
    url: "https://api.example.com/v1/tickets/42",
    risk: "write",
    requiresApproval: true,
    draft: {
      method: "POST",
      pathTemplate: "/v1/tickets/42",
      inputs: [],
      headers: { "Content-Type": { source: "fixed", value: "application/json" } },
    },
    inputSchema: { type: "object", properties: {} },
    detectedAuth: [
      {
        type: "bearer",
        location: "header",
        name: "Authorization",
        prefix: "Bearer",
        secretRedacted: true,
      },
    ],
    maskedRequest: {
      method: "POST",
      url: "https://api.example.com/v1/tickets/42",
      headers: { Authorization: "Bearer [REDACTED]", "Content-Type": "application/json" },
      queryParams: { dry_run: "false" },
      bodyMode: "json",
      body: { title: "Example", requester: "alice@example.com" },
    },
    remainingLiterals: {
      pathSegments: [{ index: 2, value: "42", suggestedName: "id" }],
      queryParams: { dry_run: "false" },
      headers: { "Content-Type": "application/json" },
      bodyFields: { title: "Example", "customer.email": "alice@example.com" },
    },
    warnings: [],
    ...overrides,
  };
}

test("cURL literal rows, default promotion selection, and promotion payloads", () => {
  const previewData = curlPreview();
  const rows = buildCurlLiteralRows(previewData);
  assert.deepEqual(
    rows.map((row) => [row.id, row.location, row.key, row.suggestedName]),
    [
      ["path:2", "path", "2", "id"],
      ["query:dry_run", "query", "dry_run", "dry_run"],
      ["header:Content-Type", "header", "Content-Type", "Content-Type"],
      ["body:title", "body", "title", "title"],
      ["body:customer.email", "body", "customer.email", "customer.email"],
    ],
  );
  assert.deepEqual(rows[0]?.promotion, {
    location: "path",
    key: "2",
    inputName: "id",
    required: true,
  });
  assert.equal(rows[3]?.valueText, "Example");

  const defaults = defaultCurlPromotionSelection(previewData);
  assert.deepEqual([...defaults], ["path:2", "query:dry_run", "body:title", "body:customer.email"]);

  const promotions = selectedCurlPromotions(rows, new Set(["path:2", "body:title"]));
  assert.deepEqual(promotions, [
    { location: "path", key: "2", inputName: "id", required: true },
    { location: "body", key: "title", inputName: "title", required: true },
  ]);
  assert.deepEqual(selectedCurlPromotions(rows, new Set()), []);
  assert.equal(curlLiteralId("body", "a.b"), "body:a.b");
  assert.equal(curlCommandSummary(previewData), "POST https://api.example.com/v1/tickets/42");
});

test("cURL literal display values redact credential-shaped material", () => {
  const previewData = curlPreview({
    remainingLiterals: {
      pathSegments: [],
      queryParams: { api_key: "secret-query-value" },
      headers: { Authorization: "Bearer secret-header-token" },
      bodyFields: { password: "secret-body-value" },
    },
  });
  const rows = buildCurlLiteralRows(previewData);
  assert.ok(!rows[0]?.valueText.includes("secret-query-value"));
  const headerRow = rows.find((row) => row.location === "header");
  assert.ok(headerRow);
  assert.ok(!headerRow!.valueText.includes("secret-header-token"));
  const bodyRow = rows.find((row) => row.location === "body");
  assert.ok(bodyRow);
  assert.ok(!bodyRow!.valueText.includes("secret-body-value"));
  assert.equal(redactImportText("Authorization: Bearer abc"), "Authorization: Bearer [REDACTED]");
});

test("cURL commit operation applies risk, connection, and retry rules", () => {
  const previewData = curlPreview();
  const withConnection = buildCurlCommitOperation(previewData, {
    writeRetry: "manual",
    hasConnection: true,
  });
  assert.equal(withConnection.name, "create_ticket");
  assert.equal(withConnection.risk, "write");
  assert.equal(withConnection.url, undefined);
  assert.deepEqual(withConnection.retry, { mode: "manual" });
  assert.equal(withConnection.httpAction, previewData.draft);

  const directDedup = buildCurlCommitOperation(previewData, {
    writeRetry: "deduplicated",
    idempotencyHeader: "X-Idempotency",
    hasConnection: false,
  });
  assert.equal(directDedup.url, previewData.url);
  assert.deepEqual(directDedup.retry, { mode: "deduplicated" });
  assert.equal(directDedup.idempotencyHeader, "X-Idempotency");

  const readPreview = curlPreview({
    name: "get_ticket",
    risk: "read",
    requiresApproval: false,
    draft: spec({ pathTemplate: "/v1/tickets/42", inputs: [] }),
  });
  const readCommit = buildCurlCommitOperation(readPreview, {
    writeRetry: "manual",
    hasConnection: false,
  });
  assert.equal(readCommit.retry, undefined);
  assert.equal(readCommit.url, readPreview.url);
  assert.equal(readCommit.risk, "read");
});
