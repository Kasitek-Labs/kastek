# Managed platform inference ("Nexus Default")

Status: current as of 2026-12-20.

Hosted Nexus provides one bounded free inference route through the Cloud API.
The module lives inside `products/cloud/api`; there is no separate inference
service. It serves free OpenRouter chat models, defaulting to the
`openrouter/free` router, through the fixed upstream endpoint
`https://openrouter.ai/api/v1/chat/completions`. The free chat model list is
read from `https://openrouter.ai/api/v1/models` and cached in memory. There is
no automatic paid fallback, no paid model override and no caller-supplied
upstream URL.

## Security model

- `CLOUD_OPENROUTER_API_KEY` is server-only. It is never returned by an API,
  stored in browser state, stored on an Agent Server, or forwarded from callers.
- The inference route accepts only a workspace-scoped, revocable Bearer grant
  token (`ksi_…`). A SHA-256 hash and display prefix are stored in
  `cloud_control.inference_grants`; the raw token is returned once on creation.
- Grants are bound to one workspace server-side. The inference route has no
  workspace parameter and ignores workspace headers such as `x-workspace-id`.
  `x-cloud-account-*` identity headers are rejected with `403`, and no identity
  header authenticates inference requests; only the workspace grant token does.
- Request bodies are narrowed to OpenAI-compatible chat fields. Forbidden
  fields (`provider`, `models`, `route`, `transforms`, `plugins`, `endpoint`,
  `base_url`, `api_key`, `fallbacks`) and any model other than
  `openrouter/free` or a model in the discovered free OpenRouter chat list are
  rejected. If the free list cannot be fetched, only `openrouter/free` is
  accepted. Upstream redirects are never followed.
- Only the platform key is sent upstream. Caller cookies, bearer grants and
  other credentials are not forwarded.
- Stored request accounting contains tokens, status, duration, model IDs and an
  error code. Prompt/response content, grant tokens and the platform key are
  not stored in accounting rows or audit metadata.
- Actual upstream model IDs are reported in the response `model` field,
  `x-kasitek-model` header, status `lastRequest.actualModel`, and Agent Server
  run/usage records when the upstream reports one.

## API

Dashboard routes require the normal authenticated session and workspace
membership. Grant/revoke/policy mutations require workspace `owner` or `admin`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/api/v1/workspaces/:workspaceId/inference` | Availability, allowance, policy, grants (prefixes only) and last redacted request. |
| `POST` | `/api/v1/workspaces/:workspaceId/inference/grants` | Create a scoped grant (`inference:invoke`). Returns the raw token once. |
| `POST` | `/api/v1/workspaces/:workspaceId/inference/grants/:grantId/revoke` | Revoke a grant immediately. |
| `PUT` | `/api/v1/workspaces/:workspaceId/inference/policy` | Enable/disable workspace entitlement or set bounded limit overrides. |
| `GET` | `/v1/inference/models` | Free OpenRouter chat models authenticated by grant Bearer token, default `openrouter/free` first, plus versioned route `constraints`. |
| `POST` | `/v1/inference/chat/completions` | OpenAI-compatible inference proxy authenticated by grant Bearer token. |

### Advertised constraints (v1)

`GET /v1/inference/models` adds a `constraints` object. It is additive: older
clients keep using `defaultModel`, `models[].contextLength` and the request
path unchanged.

```json
{
  "defaultModel": "openrouter/free",
  "models": [{ "id": "openrouter/free", "name": "Nexus Default", "free": true }],
  "constraints": {
    "version": 1,
    "accounting": "nexus-v1",
    "provider": "kasitek-cloud",
    "defaultModel": "openrouter/free",
    "accountingBytesPerToken": 4,
    "limits": {
      "maxInputTokens": 16000,
      "maxRequestBytes": 262144,
      "maxTools": 128,
      "maxMessages": 200,
      "contextWindow": null,
      "maxOutputTokens": null
    },
    "models": [{ "id": "openrouter/free", "contextWindow": null }]
  }
}
```

- `limits` is read from the same `CloudInferenceConfig` the request path
  enforces (`CLOUD_INFERENCE_MAX_INPUT_TOKENS`, `CLOUD_INFERENCE_MAX_REQUEST_BYTES`,
  `CLOUD_INFERENCE_MAX_MESSAGES`, the 128-tool sanitizer bound). `null` means
  "this route does not limit the field", never "unknown" — a client must not
  infer a larger gateway cap from a model's window.
- `accounting: "nexus-v1"` names the gateway estimate: `ceil(bytes/4)` of the
  normalized `{ messages, tools }` request, with `accountingBytesPerToken: 4`.
  This is the `estimatedInputTokens` reported in `INPUT_TOO_LARGE` details and
  used for quota reservations.
- `models[].contextWindow` carries the upstream catalogue window per model or
  `null` when unknown. Route-level `contextWindow`/`maxOutputTokens` are always
  `null` because output length is caller-controlled and the window is per model.
- Constraints are returned even when the upstream catalogue is unavailable,
  so the hard gateway cap is always discoverable.
- Bumping `version` signals a semantic change. Agents that do not recognise a
  version treat the limits as unknown and fall back to the conservative
  policy, rather than assuming "no limits".

`INPUT_TOO_LARGE` (HTTP 413) carries `details: { limit, estimated }`.
Requests exceeding the tool/message/body collection bounds return HTTP 400
with the sanitizer message.

Inference errors use `{ error: { code, message, details? } }` with
`x-kasitek-request-id`. Quota/rate limits return `429` with `retry-after`.
Representative codes: `AUTH_REQUIRED`, `INVALID_GRANT`, `GRANT_REVOKED`,
`GRANT_EXPIRED`, `MODEL_NOT_ALLOWED`, `UNSUPPORTED_INFERENCE_FIELD`,
`INFERENCE_NOT_CONFIGURED`, `INFERENCE_NOT_ENTITLED`,
`DAILY_REQUEST_QUOTA_EXCEEDED`, `DAILY_TOKEN_QUOTA_EXCEEDED`, `RATE_LIMITED`,
`CONCURRENCY_LIMIT`, `INFERENCE_TIMEOUT`, `INFERENCE_FREE_MODEL_UNAVAILABLE`,
`INFERENCE_UPSTREAM_AUTH_FAILED`, `INFERENCE_UPSTREAM_UNAVAILABLE`,
`INFERENCE_UPSTREAM_REDIRECT_BLOCKED`.

## Quotas and durable accounting

Output length is caller-controlled. The gateway does not apply a default output
limit and does not cap an explicit `max_tokens`/`max_completion_tokens`; a
supplied value is forwarded unchanged and an absent value is omitted so the
upstream model applies its own maximum. Consequently a reservation covers the
estimated input plus only an explicit caller output limit — never an assumed or
model-wide output capacity. Actual upstream usage is reconciled at
finalization, and the workspace/global concurrency limits bound in-flight work.

Every admitted request reserves estimated input tokens plus any explicit output
limit in one database transaction before any upstream call. The transaction
locks a global serialization row and the workspace policy row so admissions are
atomic across Cloud API instances:

1. Reclaims expired `reserved` requests (`RESERVATION_EXPIRED`).
2. Checks workspace enabled entitlement, workspace and global daily request
   limits, workspace and global daily token limits (including active
   reservations), workspace and global per-minute rate limits and workspace and
   global concurrency limits.
3. Inserts an `inference_requests` row and increments daily request counters.
4. Finalization updates the request row idempotently and adds actual tokens and
   outcome counters to workspace and global daily usage.

Streaming requests pass SSE bytes through while inspecting chunks for usage,
output size and the actual model. Client cancellation or the configured request
timeout aborts upstream work and finalizes the reservation as
`cancelled`/`CLIENT_CANCELLED` or `failed`/`UPSTREAM_TIMEOUT`. Reservations
carry an expiry (`request timeout + 10s`) so a crashed instance cannot leak
concurrency permanently.

Global limits are configurable but validated at startup so workspace defaults
cannot exceed per-workspace maxima and per-workspace maxima cannot exceed global
limits. Per-workspace policy overrides are validated against the configured
per-workspace maximums.

## Configuration

Server-only environment (see `api/.env.example`; never commit real values):

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLOUD_OPENROUTER_API_KEY` | unset | Required to enable platform inference. Alias: `CLOUD_INFERENCE_OPENROUTER_API_KEY`. |
| `CLOUD_PUBLIC_URL` | `http://HOST:PORT` | Public Cloud API origin that Agent Servers can reach for `/v1/inference`. Required in production when inference is configured. |
| `CLOUD_INFERENCE_ENABLED` | `true` | Operator kill switch. |
| `CLOUD_INFERENCE_GLOBAL_DAILY_REQUESTS` | `1000` | Global daily admitted requests. |
| `CLOUD_INFERENCE_GLOBAL_DAILY_TOKENS` | `2000000` | Global daily actual token budget. |
| `CLOUD_INFERENCE_GLOBAL_REQUESTS_PER_MINUTE` | `120` | Global fixed-window per-minute limit. |
| `CLOUD_INFERENCE_GLOBAL_MAX_CONCURRENT` | `20` | Global in-flight request limit. |
| `CLOUD_INFERENCE_WORKSPACE_DAILY_REQUESTS` | `50` | Default workspace daily requests. |
| `CLOUD_INFERENCE_WORKSPACE_DAILY_TOKENS` | `100000` | Default workspace daily tokens. |
| `CLOUD_INFERENCE_WORKSPACE_REQUESTS_PER_MINUTE` | `10` | Default workspace per-minute rate. |
| `CLOUD_INFERENCE_WORKSPACE_MAX_CONCURRENT` | `2` | Default workspace concurrency. |
| `CLOUD_INFERENCE_MAX_WORKSPACE_*` | see example | Configured ceilings for per-workspace policy overrides. |
| `CLOUD_INFERENCE_REQUEST_TIMEOUT_MS` | `60000` | Total upstream timeout (also aborts streams). |
| `CLOUD_INFERENCE_MAX_REQUEST_BYTES` | `262144` | Route body limit. |
| `CLOUD_INFERENCE_MAX_INPUT_TOKENS` | `16000` | Estimated input token limit. |
| `CLOUD_INFERENCE_MAX_MESSAGES` | `200` | Message count limit. |
| `CLOUD_INFERENCE_GRANT_TTL_DAYS` | `90` | Default/maximum grant lifetime. |
| `CLOUD_INFERENCE_MAX_GRANTS_PER_WORKSPACE` | `10` | Active grant cap per workspace. |

The former `CLOUD_INFERENCE_DEFAULT_MAX_OUTPUT_TOKENS` and
`CLOUD_INFERENCE_MAX_OUTPUT_TOKENS` variables are retired and no longer read;
deployments can remove them. Callers that need a specific output limit send
`max_tokens` or `max_completion_tokens` with the request.

Migration: `api/schema/003_managed_inference.sql` adds
`inference_workspace_policies`, `inference_grants`, `inference_requests`,
`inference_daily_usage` and `inference_global_state` under `cloud_control`.
Migrations run through `pnpm --filter @kasitek/cloud-api migrate` or when the
Postgres store starts.

## Local setup

1. Ensure Postgres is available and apply migrations:
   ```sh
   cd kastek
   pnpm --filter @kasitek/cloud-api migrate
   ```
2. Configure `products/cloud/api/.env` with `CLOUD_STORE=postgres`,
   `CLOUD_DATABASE_URL`, `CLOUD_SECRET_KEY`, `CLOUD_OPENROUTER_API_KEY`,
   and `CLOUD_PUBLIC_URL=http://127.0.0.1:4160`. Keep quotas at defaults or lower
   them for testing.
3. Start the Cloud API (`pnpm dev:cloud-api`) and hosted Nexus
   (`pnpm dev:cloud`).
4. On a self-hosted Agent Server, configure `KASITEK_INFERENCE_URL` to the
   Cloud API's reported inference endpoint
   (for example `http://127.0.0.1:4160/v1/inference`), configure
   `PROVIDER_ALLOW_LOCAL_ENDPOINTS=true` only if the endpoint is on a local/private
   network, then restart the server.
5. In hosted Nexus, sign into the workspace, open a connected Agent Server
   workspace, and enable **Nexus Default** under Settings → Model providers.
   The UI shows prompt routing disclosure, creates a scoped grant, stores only
   the grant on the Agent Server and lists allowance/actual model/errors.
   New KasiTek-managed workspaces with no existing provider configuration get
   **Nexus Default** as the workspace default automatically when available.
   Existing agents, defaults and BYOK connections are never silently redirected.
6. Headless self-hosted opt-in can create a grant with
   `POST /api/v1/workspaces/:id/inference/grants` (authenticated KasiTek session)
   and create a provider connection on the Agent Server with
   `presetId: "kasitek-auto"`, `apiKey: <grant>`,
   `model: "openrouter/free"` (or another `:free` model from
   `GET /v1/inference/models`). The upstream OpenRouter key is never configured
   on the Agent Server.

## Rollback

- Immediate containment: set `CLOUD_INFERENCE_ENABLED=false` (or remove
  `CLOUD_OPENROUTER_API_KEY`) and restart Cloud API. Existing grants remain
  stored but inference returns `503 INFERENCE_DISABLED`/`INFERENCE_NOT_CONFIGURED`.
- Revoke all active grants (`POST .../inference/grants/:id/revoke`) or disable
  the workspace policy (`PUT .../inference/policy { "enabled": false }`).
- On self-hosted Agent Servers, rotate/disable/delete the `kasitek-auto`
  provider connection or unset `KASITEK_INFERENCE_URL` and restart. Existing
  BYOK and legacy provider paths are untouched.
- Hosted Nexus then falls back to showing the platform inference configuration
  error and keeps BYOK provider management available.
- Schema rollback is optional and non-destructive until data is removed. The
  additive tables can be left in place; to remove them after all instances are
  on a version without this module:
  ```sql
  DROP TABLE IF EXISTS cloud_control.inference_daily_usage;
  DROP TABLE IF EXISTS cloud_control.inference_requests;
  DROP TABLE IF EXISTS cloud_control.inference_grants;
  DROP TABLE IF EXISTS cloud_control.inference_workspace_policies;
  DROP TABLE IF EXISTS cloud_control.inference_global_state;
  ```
  Remove the `003_managed_inference.sql` row from
  `cloud_control.schema_migrations` only if the migration file is also removed
  from a rollback build.

## Verification

Tests use a controlled fake upstream and mocked cloud endpoints; no live user
prompts or paid OpenRouter calls are made.

- `products/cloud/api/tests/inference.test.ts`: fixed endpoint, free model
  discovery and fallback, authorization/negative authorization,
  unredeemable/revoked/expired grants, role/workspace isolation, model
  restriction, secret redaction, streaming and tool calls, cancellation,
  timeout, quota/rate/concurrency/global races, upstream failure mapping and no
  paid fallback. Also proves an absent output limit is omitted, explicit
  limits are forwarded unchanged, and token quota admission uses actual
  accounting without reserving model capacity.
- `products/cloud/api/tests/inference.e2e.test.ts`: a real local HTTP server
  and a listening Cloud API prove over real HTTP that a >4096-token completion
  passes through, explicit `max_tokens`/`max_completion_tokens` values are
  forwarded unchanged and reported upstream usage is included in accounting.
- `products/cloud/api/tests/inference.postgres.test.ts` (with
  `CLOUD_TEST_DATABASE_URL`): two store instances sharing Postgres prove atomic
  accounting, durable allowance/actual model, hashed grant storage and stale
  reservation reclaim.
- `products/cloud/api/tests/inference-constraints.test.ts`: versioned
  constraints match the enforced configuration, track configuration changes,
  remain available when discovery fails, report unknown model windows
  explicitly and reject over-budget input locally with a typed 413.
- Agent Server `test/managed-inference.test.ts`: opt-in config, fixed
  endpoint, free model listing, default and explicit free model selection,
  BYOK/default isolation, streaming tool calls, cancellation, redacted errors
  and preflight checks.
- `products/cloud/web/tests/platform-inference.test.ts`: UI status, error,
  quota and cancellation labels.
