import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConnectionAuthPayload,
  buildConnectionPayload,
  buildRotateRequest,
  connectionAuthSummary,
  connectionFormFromView,
  createAuthForm,
  dependenciesSummary,
  emptyAuthHeaderRow,
  emptyConnectionForm,
  redactSensitiveText,
  stripAuthSecrets,
  stripConnectionFormSecrets,
  testResultSummary,
  validateAuthForm,
  validateConnectionForm,
  verificationLabel,
  type AuthFormState,
} from "../src/nexus-ui/features/http-tools/connectionHelpers.ts";
import {
  buildCreateToolPayload,
  buildNewVersionPayload,
  buildSelectedOutput,
  defaultRiskForMethod,
  draftFromSimpleActionForm,
  draftFromToolConfig,
  draftPreferredInitialMode,
  emptyInputRow,
  emptyResponseFieldRow,
  emptySimpleActionForm,
  emptyValueRow,
  flattenProjectedOutput,
  parseActionDraftText,
  parseFixedLiteral,
  fixedToText,
  sampleArgsFromInputFields,
  sampleArgsFromInputSchema,
  serializeActionDraft,
  simpleActionFormFromDraft,
  validateSimpleActionForm,
} from "../src/nexus-ui/features/http-tools/actionHelpers.ts";
import type {
  HttpActionDraft,
  HttpConnectionDependencies,
  HttpConnectionView,
} from "../src/nexus-ui/features/http-tools/types.ts";

function auth(overrides: Partial<AuthFormState> = {}): AuthFormState {
  return {
    ...createAuthForm("bearer"),
    ...overrides,
  };
}

function connectionView(overrides: Partial<HttpConnectionView> = {}): HttpConnectionView {
  return {
    id: "conn_1",
    tenantId: "tenant_1",
    projectId: "proj_1",
    environmentId: "env_1",
    name: "Billing API",
    baseUrl: "https://api.example.com",
    healthPath: "/health",
    authType: "bearer",
    hasAuth: true,
    secretRefId: "vault://billing/token",
    authConfig: { headerName: "Authorization", prefix: "Bearer" },
    status: "available",
    verificationState: "verified",
    testProof: "authenticated",
    lastHealthAt: "2026-01-01T00:00:00.000Z",
    lastErrorCode: null,
    revision: 3,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

test("connection validation covers every auth type", () => {
  assert.deepEqual(validateAuthForm(createAuthForm("none")), {});

  assert.equal(
    validateAuthForm(auth({ authType: "bearer", secret: "" })).secret,
    "Token is required.",
  );
  assert.deepEqual(validateAuthForm(auth({ authType: "bearer", secret: "tok" })), {});

  const apiKeyQueryMissing = validateAuthForm(
    auth({ authType: "api_key", location: "query", paramName: "", secret: "k" }),
  );
  assert.equal(apiKeyQueryMissing.paramName, "Query parameter name is required.");
  assert.deepEqual(
    validateAuthForm(
      auth({ authType: "api_key", location: "query", paramName: "api_key", secret: "k" }),
    ),
    {},
  );

  // Protected headers are allowed only for authorization in api_key mode.
  assert.match(
    validateAuthForm(
      auth({ authType: "api_key", location: "header", headerName: "Cookie", secret: "k" }),
    ).headerName ?? "",
    /protected/i,
  );
  assert.deepEqual(
    validateAuthForm(
      auth({
        authType: "api_key",
        location: "header",
        headerName: "Authorization",
        secret: "k",
      }),
    ),
    {},
  );

  assert.match(
    validateAuthForm(auth({ authType: "basic", username: "a:b", password: "p" })).username ?? "",
    /colon/i,
  );
  assert.equal(
    validateAuthForm(auth({ authType: "basic", username: "user", password: "" })).password,
    "Password is required.",
  );

  const customAuth = auth({
    authType: "custom_headers",
    headers: [emptyAuthHeaderRow()],
  });
  customAuth.headers[0] = {
    ...customAuth.headers[0]!,
    name: "X-Api-Token",
    value: "",
  };
  const headerErrors = validateAuthForm(customAuth);
  assert.equal(
    headerErrors[`header:${customAuth.headers[0]!.id}:secret`],
    "Header value is required.",
  );
  customAuth.headers[0] = {
    ...customAuth.headers[0]!,
    name: "Authorization",
    value: "secret",
  };
  assert.match(
    validateAuthForm(customAuth)[`header:${customAuth.headers[0]!.id}:name`] ?? "",
    /protected/i,
  );

  // Secret references replace inline secrets for every auth type.
  assert.deepEqual(
    validateAuthForm(
      auth({ authType: "bearer", secretMode: "secret_ref", secretRefId: "vault://token" }),
    ),
    {},
  );
  assert.equal(
    validateAuthForm(
      auth({ authType: "bearer", secretMode: "secret_ref", secretRefId: "" }),
    ).secretRefId,
    "Secret reference is required.",
  );
});

test("connection form validation enforces base URL and auth rules", () => {
  const httpsForm = {
    ...emptyConnectionForm(),
    name: "Orders",
    baseUrl: "https://orders.example.com",
    authType: "none" as const,
  };
  assert.deepEqual(validateConnectionForm(httpsForm), {});

  assert.match(
    validateConnectionForm({ ...httpsForm, name: "" }).name ?? "",
    /required/i,
  );
  assert.equal(
    validateConnectionForm({ ...httpsForm, baseUrl: "http://orders.example.com" }).baseUrl,
    "Use https, or http for a loopback host.",
  );
  assert.deepEqual(
    validateConnectionForm({ ...httpsForm, baseUrl: "http://localhost:8080" }),
    {},
  );
  assert.equal(
    validateConnectionForm({ ...httpsForm, baseUrl: "https://user:pass@orders.example.com" })
      .baseUrl,
    "Remove credentials from the URL.",
  );
  assert.match(
    validateConnectionForm({ ...httpsForm, healthPath: "health" }).healthPath ?? "",
    /start with/i,
  );

  // Preserving existing auth skips auth validation while editing.
  const editing = {
    ...httpsForm,
    authType: "bearer" as const,
    auth: auth({ authType: "bearer", secret: "" }),
  };
  assert.match(validateConnectionForm(editing)["auth.secret"] ?? "", /required/i);
  assert.deepEqual(validateConnectionForm(editing, { editing: true, keepExistingAuth: true }), {});
});

test("connection payload builders support every auth type and secret refs", () => {
  assert.deepEqual(buildConnectionAuthPayload(createAuthForm("none")), { authType: "none" });

  assert.deepEqual(
    buildConnectionAuthPayload(
      auth({
        authType: "bearer",
        secretMode: "inline",
        secret: "tok",
        headerName: "X-Token",
        prefix: "Token",
      }),
    ),
    { authType: "bearer", secret: "tok", headerName: "X-Token", prefix: "Token" },
  );
  assert.deepEqual(
    buildConnectionAuthPayload(
      auth({ authType: "bearer", secretMode: "secret_ref", secretRefId: " vault://t " }),
    ),
    { authType: "bearer", secretRefId: "vault://t" },
  );
  assert.deepEqual(
    buildConnectionAuthPayload(
      auth({ authType: "api_key", location: "query", paramName: "key", secret: "k" }),
    ),
    { authType: "api_key", location: "query", paramName: "key", secret: "k" },
  );
  assert.deepEqual(
    buildConnectionAuthPayload(
      auth({ authType: "basic", username: "alice", password: "pw" }),
    ),
    { authType: "basic", username: "alice", password: "pw" },
  );
  assert.deepEqual(
    buildConnectionAuthPayload(
      auth({ authType: "basic", username: "alice", secretMode: "secret_ref", secretRefId: "vault://pw" }),
    ),
    { authType: "basic", username: "alice", secretRefId: "vault://pw" },
  );

  const custom = auth({
    authType: "custom_headers",
    headers: [
      { id: "h1", name: "X-Api-Key", value: "inline", secretRefId: "", mode: "inline" },
      { id: "h2", name: "X-Signature", value: "", secretRefId: "vault://sig", mode: "secret_ref" },
    ],
  });
  assert.deepEqual(buildConnectionAuthPayload(custom), {
    authType: "custom_headers",
    headers: { "X-Api-Key": "inline" },
    headerSecretRefs: { "X-Signature": "vault://sig" },
  });

  const form = {
    ...emptyConnectionForm(),
    name: " Billing ",
    baseUrl: " https://api.example.com ",
    healthPath: " /health ",
    authType: "bearer" as const,
    auth: auth({ secret: "tok" }),
  };
  assert.deepEqual(buildConnectionPayload(form), {
    name: "Billing",
    baseUrl: "https://api.example.com",
    healthPath: "/health",
    auth: { authType: "bearer", secret: "tok" },
  });
  // keepExistingAuth omits auth unless includeAuth is explicit.
  assert.deepEqual(
    buildConnectionPayload({ ...form, keepExistingAuth: true }),
    { name: "Billing", baseUrl: "https://api.example.com", healthPath: "/health" },
  );
  assert.equal(
    buildConnectionPayload({ ...form, keepExistingAuth: true }, { includeAuth: true }).auth?.authType,
    "bearer",
  );

  assert.deepEqual(
    buildRotateRequest(auth({ secret: "new-token" })),
    { auth: { authType: "bearer", secret: "new-token" } },
  );
  assert.deepEqual(buildRotateRequest(auth({ secret: "new-token" }), " /me "), {
    auth: { authType: "bearer", secret: "new-token" },
    testPath: "/me",
  });
});

test("secrets are stripped from forms and never retained in metadata", () => {
  const form = {
    ...emptyConnectionForm(),
    name: "Billing",
    baseUrl: "https://api.example.com",
    authType: "custom_headers" as const,
    auth: auth({
      authType: "custom_headers",
      secret: "top-secret",
      password: "pw",
      headers: [
        { id: "h1", name: "X-Api-Key", value: "inline-secret", secretRefId: "vault://ref", mode: "inline" },
      ],
    }),
  };
  const stripped = stripConnectionFormSecrets(form);
  assert.equal(stripped.auth.secret, "");
  assert.equal(stripped.auth.password, "");
  assert.equal(stripped.auth.headers[0]?.value, "");
  assert.equal(stripped.auth.headers[0]?.name, "X-Api-Key");
  assert.equal(stripped.auth.headers[0]?.secretRefId, "vault://ref");
  // Original values are not mutated.
  assert.equal(form.auth.secret, "top-secret");

  const direct = stripAuthSecrets(form.auth);
  assert.equal(direct.secret, "");
  assert.equal(direct.password, "");
});

test("connection form hydrates existing views without exposing secret material", () => {
  const view = connectionView({
    authType: "custom_headers",
    authConfig: {
      headerNames: ["X-Api-Key"],
      headerSecretRefs: { "X-Second": "vault://second" },
    },
    secretRefId: null,
  });
  const form = connectionFormFromView(view);
  assert.equal(form.keepExistingAuth, true);
  assert.equal(form.auth.authType, "custom_headers");
  assert.deepEqual(
    form.auth.headers.map((row) => ({ name: row.name, mode: row.mode, ref: row.secretRefId })),
    [
      { name: "X-Api-Key", mode: "inline", ref: "" },
      { name: "X-Second", mode: "secret_ref", ref: "vault://second" },
    ],
  );
  assert.equal(form.auth.secret, "");
  assert.equal(form.auth.password, "");
});

test("connection summaries, dependency counts, and redaction", () => {
  assert.equal(
    connectionAuthSummary(connectionView({ authType: "none", authConfig: {} })),
    "No authentication",
  );
  assert.match(
    connectionAuthSummary(connectionView({ authType: "api_key", authConfig: { location: "query", paramName: "key" } })),
    /query key/,
  );
  assert.match(
    connectionAuthSummary(connectionView({ authType: "basic", authConfig: { username: "alice" } })),
    /alice/,
  );
  assert.equal(
    verificationLabel(connectionView({ verificationState: "verified", testProof: "authenticated" })),
    "Authenticated",
  );
  assert.equal(
    verificationLabel(connectionView({ status: "disabled", verificationState: "disabled" })),
    "Disabled",
  );
  assert.equal(verificationLabel(connectionView({ verificationState: "unverified", testProof: "none" })), "Unverified");

  const summary = testResultSummary({
    ok: false,
    status: "needs_auth",
    verificationState: "authentication_required",
    proof: "none",
    latencyMs: 12,
    message: "Authorization: Bearer abc123 failed",
  });
  assert.equal(summary.label, "Authentication failed");
  assert.equal(summary.tone, "danger");
  assert.ok(!summary.message.includes("abc123"));

  const deps: HttpConnectionDependencies = {
    tools: [{ id: "t1", name: "list_customers" }],
    agents: [{ id: "a1", name: "Support" }],
    deployments: [{ id: "d1", name: "prod", agentId: "a1" }],
  };
  assert.deepEqual(dependenciesSummary(deps), {
    toolCount: 1,
    agentCount: 1,
    deploymentCount: 1,
    hasReferences: true,
    disableInsteadOfDelete: true,
  });
  assert.deepEqual(dependenciesSummary({ tools: [], agents: [{ id: "a", name: "A" }], deployments: [] }), {
    toolCount: 0,
    agentCount: 1,
    deploymentCount: 0,
    hasReferences: true,
    disableInsteadOfDelete: false,
  });
  assert.equal(dependenciesSummary({ tools: [], agents: [], deployments: [] }).hasReferences, false);
  assert.equal(dependenciesSummary(null).hasReferences, false);

  assert.equal(
    redactSensitiveText("Authorization: Bearer super-secret-token"),
    "Authorization: Bearer [REDACTED]",
  );
  assert.ok(!redactSensitiveText("https://alice:pw@example.com/path").includes("pw"));
  assert.ok(!redactSensitiveText("api_key=abc123").includes("abc123"));
  assert.ok(!redactSensitiveText("--user bob:hunter2").includes("hunter2"));
  assert.ok(
    !redactSensitiveText("token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop")
      .includes("eyJhbGciOiJIUzI1NiJ9"),
  );
});

test("simple builder round-trips nested JSON body, mappings, response, pagination, and retry", () => {
  const form = {
    ...emptySimpleActionForm(),
    name: "create_ticket",
    description: "Create a ticket",
    method: "POST" as const,
    pathTemplate: "/v1/tickets/{ticketId}",
    connectionId: "conn_1",
    risk: "write" as const,
    requiresApproval: true,
    timeoutMs: "15000",
    maxResponseBytes: "262144",
    totalDeadlineMs: "30000",
    allowedHosts: "api.example.com, uploads.example.com",
    idempotencyHeader: "Idempotency-Key",
    retryMode: "deduplicated" as const,
    retryMaxAttempts: "3",
    retryBackoffMs: "250",
    inputs: [
      emptyInputRow({ name: "ticketId", type: "string", required: true, description: "Ticket id" }),
      emptyInputRow({ name: "payload", type: "object", required: false }),
      emptyInputRow({ name: "notify", type: "boolean", required: false }),
    ],
    pathParams: [
      emptyValueRow({ key: "ticketId", source: "input", input: "ticketId" }),
    ],
    queryParams: [
      emptyValueRow({ key: "notify", source: "input", input: "notify" }),
      emptyValueRow({ key: "dry_run", source: "fixed", fixed: "false" }),
    ],
    headers: [
      emptyValueRow({ key: "X-Tenant", source: "context", context: "tenantId" }),
    ],
    bodyMode: "json" as const,
    bodyFields: [
      emptyValueRow({ key: "customer.email", source: "input", input: "payload.email" }),
      emptyValueRow({ key: "customer.name", source: "fixed", fixed: "Ada Lovelace" }),
      emptyValueRow({ key: "metadata.retries", source: "fixed", fixed: "3" }),
      emptyValueRow({ key: "created_by", source: "context", context: "principalId" }),
    ],
    responseRootPath: "data",
    responseFields: [
      emptyResponseFieldRow({ key: "ticket_id", path: "id" }),
      emptyResponseFieldRow({ key: "status", path: "status" }),
    ],
    responseOutputSchemaText: '{"type":"object","properties":{"ticket_id":{"type":"string"}}}',
    responsePreviewMaxBytes: "4096",
  };

  assert.deepEqual(validateSimpleActionForm(form), {});
  const draft = draftFromSimpleActionForm(form);
  assert.equal(draft.name, "create_ticket");
  assert.equal(draft.httpAction.pathTemplate, "/v1/tickets/{ticketId}");
  assert.equal(draft.httpAction.method, "POST");
  assert.deepEqual(draft.httpAction.body, {
    mode: "json",
    fields: {
      "customer.email": { source: "input", input: "payload.email" },
      "customer.name": { source: "fixed", value: "Ada Lovelace" },
      "metadata.retries": { source: "fixed", value: 3 },
      created_by: { source: "context", field: "principalId" },
    },
  });
  assert.deepEqual(draft.httpAction.queryParams, {
    notify: { source: "input", input: "notify" },
    dry_run: { source: "fixed", value: false },
  });
  assert.deepEqual(draft.httpAction.headers, {
    "X-Tenant": { source: "context", field: "tenantId" },
  });
  assert.deepEqual(draft.httpAction.response, {
    rootPath: "data",
    fields: { ticket_id: "id", status: "status" },
    outputSchema: { type: "object", properties: { ticket_id: { type: "string" } } },
    previewMaxBytes: 4096,
  });
  assert.deepEqual(draft.retry, { mode: "deduplicated", maxAttempts: 3, backoffMs: 250 });
  assert.equal(draft.requiresApproval, true);
  assert.deepEqual(draft.allowedHosts, ["api.example.com", "uploads.example.com"]);

  const parsed = parseActionDraftText(serializeActionDraft(draft));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const roundTrip = draftFromSimpleActionForm(simpleActionFormFromDraft(parsed.draft));
  assert.deepEqual(roundTrip, draft);
});

test("simple builder handles template markers, form bodies, and pagination headers", () => {
  const form = emptySimpleActionForm({
    name: "search_contacts",
    method: "GET",
    pathTemplate: "/v1/contacts",
    connectionId: "conn_1",
    paginationEnabled: true,
    paginationCursorParam: "X-Cursor",
    paginationCursorLocation: "header",
    paginationNextCursorPath: "next",
    paginationItemsPath: "data.items",
    paginationMaxPages: "5",
  });
  const draft = draftFromSimpleActionForm(form);
  assert.deepEqual(draft.httpAction.pagination, {
    mode: "cursor",
    cursorParam: "X-Cursor",
    cursorLocation: "header",
    nextCursorPath: "next",
    itemsPath: "data.items",
    maxPages: 5,
  });
  assert.equal(draft.httpAction.body, undefined);
  assert.deepEqual(
    draftFromSimpleActionForm(simpleActionFormFromDraft(draft)),
    draft,
  );

  const templateDraft: HttpActionDraft = {
    name: "submit_form",
    httpAction: {
      method: "POST",
      pathTemplate: "/v1/form",
      inputs: [{ name: "name", type: "string", required: true }],
      body: {
        mode: "json",
        template: {
          name: { $input: "name" },
          nested: {
            constant: { $fixed: "x" },
            tenant: { $context: "tenantId" },
            count: 2,
          },
        },
      },
    },
  };
  const built = simpleActionFormFromDraft(templateDraft);
  assert.equal(built.bodyMode, "json");
  const rows = Object.fromEntries(built.bodyFields.map((row) => [row.key, row]));
  assert.deepEqual(rows.name, { ...rows.name, source: "input", input: "name" });
  assert.deepEqual(rows["nested.tenant"], {
    ...rows["nested.tenant"],
    source: "context",
    context: "tenantId",
  });
  assert.equal(rows["nested.count"]?.source, "fixed");
  assert.equal(rows["nested.count"]?.fixed, "2");

  const formDraft = draftFromSimpleActionForm(
    emptySimpleActionForm({
      name: "form_post",
      method: "POST",
      pathTemplate: "/v1/form",
      connectionId: "conn_1",
      bodyMode: "form",
      bodyFields: [emptyValueRow({ key: "email", source: "fixed", fixed: "a@b.co" })],
    }),
  );
  assert.deepEqual(formDraft.httpAction.body, {
    mode: "form",
    fields: { email: { source: "fixed", value: "a@b.co" } },
  });
  assert.equal(
    simpleActionFormFromDraft(formDraft).bodyFields[0]?.fixed,
    "a@b.co",
  );
});

test("simple builder validation catches mapping, retry, body, and schema problems", () => {
  const base = emptySimpleActionForm({
    name: "create_item",
    method: "POST",
    pathTemplate: "/v1/items",
    connectionId: "conn_1",
  });
  assert.match(validateSimpleActionForm(base).retry ?? "", /retry/i);

  const manual = {
    ...base,
    retryMode: "manual" as const,
  };
  assert.deepEqual(validateSimpleActionForm(manual), {});

  const dedupWithoutHeader = {
    ...base,
    retryMode: "deduplicated" as const,
  };
  assert.match(
    validateSimpleActionForm(dedupWithoutHeader).idempotencyHeader ?? "",
    /idempotency/i,
  );
  assert.deepEqual(
    validateSimpleActionForm({ ...dedupWithoutHeader, idempotencyHeader: "Idempotency-Key" }),
    {},
  );

  const readWithRetry = emptySimpleActionForm({
    name: "get_item",
    method: "GET",
    pathTemplate: "/v1/items/{id}",
    connectionId: "conn_1",
    inputs: [emptyInputRow({ name: "id" })],
    pathParams: [emptyValueRow({ key: "id", source: "input", input: "id" })],
  });
  assert.deepEqual(validateSimpleActionForm(readWithRetry), {});
  assert.equal(
    validateSimpleActionForm({ ...readWithRetry, bodyMode: "json" }).bodyFields,
    "GET actions cannot define a request body.",
  );
  assert.equal(
    validateSimpleActionForm({
      ...readWithRetry,
      pathParams: [emptyValueRow({ key: "id", source: "input", input: "missing" })],
    }).pathParams,
    'Mapping "id" references undeclared input "missing".',
  );
  assert.match(
    validateSimpleActionForm({
      ...readWithRetry,
      inputs: [emptyInputRow({ name: "id" }), emptyInputRow({ name: "id" })],
    }).inputs ?? "",
    /duplicate/i,
  );
  assert.match(
    validateSimpleActionForm({ ...readWithRetry, name: "bad name" }).name ?? "",
    /letters/i,
  );
  assert.match(
    validateSimpleActionForm({ ...readWithRetry, pathTemplate: "/v1/items" , connectionId: "" }).connectionId ?? "",
    /connection/i,
  );
  // Absolute URL works without a named connection.
  assert.deepEqual(
    validateSimpleActionForm({
      ...readWithRetry,
      pathTemplate: "https://api.example.com/v1/items/{id}",
      connectionId: "",
    }),
    {},
  );
  // Relative path works with an explicit absolute URL override.
  assert.deepEqual(
    validateSimpleActionForm({
      ...readWithRetry,
      pathTemplate: "/v1/items/{id}",
      connectionId: "",
      url: "https://api.example.com",
    }),
    {},
  );
  assert.equal(
    validateSimpleActionForm({
      ...readWithRetry,
      pathTemplate: "/v1/items/{id}",
      connectionId: "",
      url: "ftp://api.example.com",
    }).url,
    "URL must start with http:// or https://.",
  );
  assert.equal(
    validateSimpleActionForm({
      ...manual,
      paginationEnabled: true,
      paginationCursorParam: "cursor",
      paginationNextCursorPath: "next",
    }).pagination,
    "Cursor pagination is GET only.",
  );
});

test("draft parsing, preferred mode, tool config hydration, and save payloads", () => {
  const draft: HttpActionDraft = {
    name: "create_item",
    description: "Create item",
    connectionId: "conn_1",
    risk: "write",
    requiresApproval: true,
    idempotencyHeader: "Idempotency-Key",
    retry: { mode: "deduplicated" },
    timeoutMs: 10000,
    allowedHosts: ["api.example.com"],
    httpAction: {
      method: "POST",
      pathTemplate: "/v1/items",
      inputs: [{ name: "name", type: "string", required: true }],
      source: { kind: "openapi", operationId: "createItem" },
    },
  };
  const parsed = parseActionDraftText(JSON.stringify(draft));
  assert.equal(parsed.ok, true);
  assert.equal(parseActionDraftText("{").ok, false);
  assert.equal(parseActionDraftText("[]").ok, false);
  assert.equal(parseActionDraftText('{"name":"x","httpAction":{"method":"GET"}}').ok, false);
  assert.equal(parseActionDraftText('{"name":"x","httpAction":{"method":"TRACE","pathTemplate":"/","inputs":[]}}').ok, false);
  assert.equal(parseActionDraftText('{"name":"","httpAction":{"method":"GET","pathTemplate":"/","inputs":[]}}').ok, false);
  assert.equal(parseActionDraftText('{"name":"x","httpAction":{"method":"GET","pathTemplate":"/","inputs":{}}}').ok, false);

  assert.equal(draftPreferredInitialMode(null), "simple");
  assert.equal(draftPreferredInitialMode(draft), "simple");
  assert.equal(
    draftPreferredInitialMode({
      name: "complex",
      httpAction: {
        method: "GET",
        pathTemplate: "/",
        inputs: [{ name: "filter", type: "object", properties: [{ name: "a", type: "string" }] }],
      },
    }),
    "advanced",
  );

  const hydrated = draftFromToolConfig("create_item", {
    description: "Create item",
    connectionId: "conn_1",
    risk: "write",
    requiresApproval: true,
    retry: { mode: "deduplicated" },
    timeoutMs: 10000,
    maxResponseBytes: 1024,
    totalDeadlineMs: 20000,
    allowedHosts: ["api.example.com"],
    idempotencyHeader: "Idempotency-Key",
    source: { kind: "openapi", operationId: "createItem" },
    httpAction: draft.httpAction,
  });
  assert.equal(hydrated.name, "create_item");
  assert.equal(hydrated.connectionId, "conn_1");
  assert.equal(hydrated.timeoutMs, 10000);
  assert.equal(hydrated.httpAction.source?.operationId, "createItem");
  // Missing config yields a safe empty GET draft.
  const fallback = draftFromToolConfig("fallback", {});
  assert.equal(fallback.httpAction.method, "GET");
  assert.deepEqual(fallback.httpAction.inputs, []);

  const compiled = {
    inputSchema: { type: "object", properties: { name: { type: "string" } } },
    config: { httpAction: draft.httpAction, timeoutMs: 10000, risk: "write" },
    httpAction: draft.httpAction,
  };
  const createPayload = buildCreateToolPayload(draft, compiled);
  assert.equal(createPayload.name, "create_item");
  assert.equal(createPayload.kind, "http");
  assert.deepEqual(createPayload.inputSchema, compiled.inputSchema);
  assert.deepEqual(createPayload.config, compiled.config);
  assert.equal(createPayload.connectionId, "conn_1");
  assert.equal(createPayload.retry && (createPayload.retry as { mode: string }).mode, "deduplicated");
  assert.deepEqual(createPayload.allowedHosts, ["api.example.com"]);
  assert.equal(createPayload.idempotencyHeader, "Idempotency-Key");

  const versionPayload = buildNewVersionPayload(draft, compiled);
  assert.deepEqual(versionPayload.schema, compiled.inputSchema);
  assert.deepEqual(versionPayload.config, compiled.config);
  assert.deepEqual(versionPayload.httpAction, draft.httpAction);
  assert.equal(versionPayload.inputSchema, undefined);
});

test("fixed literal parsing and formatting preserve typed values", () => {
  assert.equal(parseFixedLiteral("true"), true);
  assert.equal(parseFixedLiteral("false"), false);
  assert.equal(parseFixedLiteral("null"), null);
  assert.equal(parseFixedLiteral("42"), 42);
  assert.equal(parseFixedLiteral("3.5"), 3.5);
  assert.deepEqual(parseFixedLiteral('{"a":1}'), { a: 1 });
  assert.equal(parseFixedLiteral("plain text"), "plain text");
  // Looks like JSON but is invalid: keep the original text.
  assert.equal(parseFixedLiteral("[not json"), "[not json");

  assert.equal(fixedToText("plain"), "plain");
  assert.equal(fixedToText("42"), '"42"');
  assert.equal(fixedToText("true"), '"true"');
  assert.equal(fixedToText(42), "42");
  assert.equal(fixedToText(true), "true");
  assert.equal(fixedToText({ a: 1 }), '{"a":1}');
});

test("sample arguments, output flattening, and selected output helpers", () => {
  assert.equal(defaultRiskForMethod("GET"), "read");
  assert.equal(defaultRiskForMethod("DELETE"), "destructive");
  assert.equal(defaultRiskForMethod("POST"), "write");

  assert.deepEqual(
    sampleArgsFromInputFields([
      { name: "id", type: "string", required: true },
      { name: "count", type: "integer" },
      { name: "flag", type: "boolean", default: true },
      { name: "status", type: "string", enum: ["open", "closed"] },
      {
        name: "filter",
        type: "object",
        properties: [
          { name: "limit", type: "number" },
          { name: "nested", type: "object", properties: [{ name: "label", type: "string" }] },
        ],
      },
      { name: "ids", type: "array" },
    ]),
    {
      id: "",
      count: 0,
      flag: true,
      status: "open",
      filter: { limit: 0, nested: { label: "" } },
      ids: [],
    },
  );

  assert.deepEqual(
    sampleArgsFromInputSchema({
      type: "object",
      properties: {
        id: { type: "string" },
        tags: { type: "array" },
        filter: {
          type: "object",
          properties: { active: { type: "boolean", default: true } },
        },
      },
    }),
    { id: "", tags: [], filter: { active: true } },
  );
  assert.deepEqual(sampleArgsFromInputSchema(undefined), {});

  const output = {
    ticket_id: "t_1",
    meta: { open: true, tags: ["a", "b"], empty: {} },
    items: [{ id: 1 }, { id: 2 }],
    missing: null,
  };
  const rows = flattenProjectedOutput(output);
  assert.deepEqual(
    rows.map((row) => [row.path, row.type, row.valueText]),
    [
      ["ticket_id", "string", "t_1"],
      ["meta.open", "boolean", "true"],
      ["meta.tags[0]", "string", "a"],
      ["meta.tags[1]", "string", "b"],
      ["meta.empty", "object", "{}"],
      ["items[0].id", "number", "1"],
      ["items[1].id", "number", "2"],
      ["missing", "null", "null"],
    ],
  );
  assert.deepEqual(flattenProjectedOutput(null), []);
  assert.deepEqual(flattenProjectedOutput([]), [{ path: "[]", value: [], valueText: "[]", type: "array" }]);

  const selected = buildSelectedOutput(rows, new Set(["ticket_id", "meta.open"]));
  assert.deepEqual(selected, { ticket_id: "t_1", "meta.open": true });
  assert.equal(buildSelectedOutput(rows, new Set()), null);
});

test("action drafts preserve signingSecretRef and reject raw secrets", () => {
  const form = emptySimpleActionForm({
    name: "signed_call",
    method: "POST",
    pathTemplate: "/v1/items",
    connectionId: "conn_1",
    retryMode: "manual",
    signingSecretRef: " sec_signing ",
  });
  const draft = draftFromSimpleActionForm(form);
  assert.equal(draft.signingSecretRef, "sec_signing");
  assert.equal(simpleActionFormFromDraft(draft).signingSecretRef, "sec_signing");
  assert.equal(
    draftFromSimpleActionForm(simpleActionFormFromDraft(draft)).signingSecretRef,
    "sec_signing",
  );

  const hydrated = draftFromToolConfig("signed_call", {
    signingSecretRef: "sec_signing",
    httpAction: draft.httpAction,
  });
  assert.equal(hydrated.signingSecretRef, "sec_signing");

  const compiled = {
    inputSchema: { type: "object", properties: {} },
    config: { httpAction: draft.httpAction, signingSecretRef: "sec_signing" },
  };
  assert.equal(buildCreateToolPayload(draft, compiled).signingSecretRef, "sec_signing");
  assert.equal(buildNewVersionPayload(draft, compiled).signingSecretRef, "sec_signing");

  const parsed = parseActionDraftText(serializeActionDraft(draft));
  assert.equal(parsed.ok, true);
  if (parsed.ok) assert.equal(parsed.draft.signingSecretRef, "sec_signing");
  assert.equal(
    parseActionDraftText(JSON.stringify({ ...draft, signingSecret: "raw-secret" })).ok,
    false,
  );
  assert.equal(
    parseActionDraftText(JSON.stringify({ ...draft, signingSecretRef: "   " })).ok,
    false,
  );
  assert.equal(
    parseActionDraftText(JSON.stringify({ ...draft, signingSecretRef: 5 })).ok,
    false,
  );
});

test("advanced input constraints survive builder edits without sharing nested state", () => {
  const draft: HttpActionDraft = {name:"nested",httpAction:{method:"POST",pathTemplate:"/jobs",
    inputs:[
      {name:"config",type:"object",required:true,properties:[{name:"count",type:"integer",default:0}]},
      {name:"items",type:"array",items:{type:"string",enum:["a","b"]},default:[]},
      {name:"enabled",type:"boolean",default:false},
      {name:"size",type:"integer",enum:[1,2],default:1},
    ],
  }};
  const before=structuredClone(draft);
  const form=simpleActionFormFromDraft(draft);
  assert.deepEqual(draftFromSimpleActionForm(form).httpAction.inputs,draft.httpAction.inputs);
  form.inputs[0].description="Edited";
  const after=draftFromSimpleActionForm(form);
  assert.equal(after.httpAction.inputs[0].description,"Edited");
  assert.deepEqual(after.httpAction.inputs[0].properties,draft.httpAction.inputs[0].properties);
  after.httpAction.inputs[0].properties![0].default=99;
  assert.deepEqual(draft,before);
});
