# Managed platform inference ("Nexus Default")

Status: current as of 2026-12-24.

Hosted Nexus provides a bounded managed inference route through the Cloud API.
The module lives inside `products/cloud/api`; there is no separate inference
service. It always serves free OpenRouter chat models, defaulting to the
`openrouter/free` router, through the fixed upstream endpoint
`https://openrouter.ai/api/v1/chat/completions`. The model catalogue is read
from `https://openrouter.ai/api/v1/models` and cached in memory.

When the central billing service is configured (`CLOUD_BILLING_*`), Nexus Cloud
also serves allowlisted paid models on a separate OpenRouter key using the
workspace AI credit wallet, and exposes a managed web-search proxy
(`POST /v1/search`). Without billing wiring, only `$0` free models are
available and callers cannot select paid models. There is no automatic paid
fallback, no caller-supplied upstream URL and no arbitrary paid model override.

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
  `base_url`, `api_key`, `fallbacks`) are rejected. Only `openrouter/free`,
  discovered free chat models, or allowlisted `free_credit`/`paid` models
  advertised by the catalogue are accepted. When billing is not configured,
  only free models are accepted. If the model list cannot be fetched, only
  `openrouter/free` is accepted. Upstream redirects are never followed.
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
| `GET` | `/api/v1/workspaces/:workspaceId/inference` | Availability, allowance, policy, grants (prefixes only), last redacted request and billing summary when configured. |
| `POST` | `/api/v1/workspaces/:workspaceId/inference/grants` | Create a scoped grant (`inference:invoke`). Returns the raw token once. |
| `POST` | `/api/v1/workspaces/:workspaceId/inference/grants/:grantId/revoke` | Revoke a grant immediately. |
| `PUT` | `/api/v1/workspaces/:workspaceId/inference/policy` | Enable/disable workspace entitlement or set bounded limit overrides. |
| `GET` | `/v1/inference/models` | Catalogue authenticated by grant Bearer token: free models first, then allowlisted free-credit and paid models with tier, availability and customer pricing, plus versioned route `constraints`. |
| `POST` | `/v1/inference/chat/completions` | OpenAI-compatible inference proxy authenticated by grant Bearer token. Free, free-credit and paid tiers use separate upstream keys and credit reservations. |
| `POST` | `/v1/search` | Managed web search authenticated by the same workspace grant token. Requires the `agents.feature.web_search` plan feature, paid/grace access and an atomic monthly `web_search` count admission, and reserves/settles credits on `agent_web_search_cost`. |
| `POST` | `/api/v1/workspaces/:workspaceId/hosts/:hostId/managed-search` | Provision or rotate managed search on a proxy-paired Agent Server using a scoped workspace grant. Preserves explicit BYOK selection and never returns the grant token. |
| `DELETE` | `/api/v1/workspaces/:workspaceId/hosts/:hostId/managed-search` | Revoke host managed-search grants and remove the remote credential when reachable, preserving BYOK credentials. |
| `GET` | `/api/v1/workspaces/:workspaceId/billing/overview` | Workspace billing snapshot, wallet split, usage breakdown, plans, credit packs, invoices and ledger (billing must be configured). |
| `POST` | `/api/v1/workspaces/:workspaceId/billing/checkout/subscription` | Owner/admin creates a Paystack subscription checkout for a plan. |
| `POST` | `/api/v1/workspaces/:workspaceId/billing/checkout/credit-pack` | Owner/admin creates a one-time Paystack credit pack checkout when the snapshot has `platform.feature.credit_topups` strictly `true` and active, trialing or grace access; central Billing enforces the same admission policy. |
| `POST` | `/api/v1/workspaces/:workspaceId/billing/checkout/:reference/verify` | Owner/admin verifies a Paystack return reference and refreshes the billing snapshot. |
| `POST` | `/api/v1/workspaces/:workspaceId/billing/subscription/cancel` | Owner/admin cancels at period end. |
| `POST` | `/api/v1/workspaces/:workspaceId/billing/subscription/reactivate` | Owner/admin reactivates a subscription scheduled to cancel. |
| `GET` | `/api/v1/workspaces/:workspaceId/billing/invoices` / `/billing/ledger` | Workspace invoices and credit ledger. |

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

Billing-managed requests add `PLAN_REQUIRED` (402, paid plan needed),
`INSUFFICIENT_CREDITS` (402, wallet balance cannot cover the reservation),
`BILLING_NOT_CONFIGURED` / `PAID_INFERENCE_NOT_CONFIGURED` (503),
`BILLING_UNAVAILABLE` (503), and search-specific `SEARCH_NOT_CONFIGURED`,
`SEARCH_UPSTREAM_UNAVAILABLE`, `SEARCH_UPSTREAM_REDIRECT_BLOCKED`,
`SEARCH_TIMEOUT` and `SEARCH_QUOTA_EXCEEDED` (429).

## Quotas and durable accounting

On the free tier, output length is caller-controlled. The gateway does not
apply a default output limit and does not cap an explicit
`max_tokens`/`max_completion_tokens`; a supplied value is forwarded unchanged
and an absent value is omitted so the upstream model applies its own maximum.
Consequently a free routing reservation covers the estimated input plus only
an explicit caller output limit — never an assumed or model-wide output
capacity. For billed (`free_credit`/`paid`) requests, an omitted `max_tokens`
is bounded by `CLOUD_INFERENCE_MAX_RESERVATION_OUTPUT_TOKENS` so the credit
reservation covers worst-case output; explicit limits are forwarded unchanged.
Actual upstream usage is reconciled at finalization, and the
workspace/global concurrency limits bound in-flight work.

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

## Billing-managed tiers, credits and web search

When `CLOUD_BILLING_SERVICE_URL`, `CLOUD_BILLING_SERVICE_SECRET` and
`CLOUD_BILLING_SNAPSHOT_SECRET` are set, Nexus Cloud uses the `agents` billing
product for plans and a micro-USD credit wallet (`$1.00 = 1,000,000`).

- **Model catalogue tiers.** Zero-price OpenRouter text models and
  `openrouter/free` are `free` and use `CLOUD_OPENROUTER_API_KEY`. Models in
  `CLOUD_INFERENCE_FREE_CREDIT_MODELS` (wholesale prices must stay within the
  configured per-million guardrails) are `free_credit`: usable on either the
  Free or a paid plan while the wallet has credits. Models in
  `CLOUD_INFERENCE_PAID_MODELS` are `paid`: they require an active, trialing or
  grace non-free plan and wallet credits. Both billed tiers use
  `CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY`. Unknown or unlisted slugs fail
  closed, as does the whole billed path when billing is not configured.
- **Pricing metadata.** OpenRouter wholesale prices (`pricing.prompt` /
  `pricing.completion` per token) are converted to integer micro-USD per
  1,000,000 tokens. `GET /v1/inference/models` exposes additive fields `tier`,
  `available`, `requiresCredits`, `requiresUpgrade` and post-markup
  `pricing: { inputMicroUsdPerMillion, outputMicroUsdPerMillion }`. Wholesale
  prices, upstream keys and `CLOUD_INFERENCE_MARKUP_BPS` are never returned.
  Agent Server maps the same metadata onto provider-connection models and lets
  managed overrides use any model advertised by the cached gateway catalogue.
- **Billing account and entitlements.** On first use Cloud resolves the
  workspace owner contact (`getWorkspaceBillingContact`) and calls
  `ensureAccount` with the shared OIDC issuer/subject and email, then reads the
  signed snapshot. When `CLOUD_CORE_API_URL` and `CLOUD_CORE_SERVICE_TOKEN` are
  configured, the workspace owner must first link the workspace to a Core
  organization they own. Cloud verifies the signed-in Ory issuer/subject
  through Core's `GET /v1/identities/:issuer/:subject/organisations` bridge and
  accepts only an explicit `OWNER` membership. The mapping is stored in
  `cloud_control.organization_links` and is immutable; its canonical Core
  organization id is sent as `payerOrganizationId`, while the Nexus workspace
  id remains the `agents` tenant and attribution key. Billing then shares one
  account, subscription and starter grant with Growth, Spectra and Vessel for
  that organization. Conflicting legacy links return a conflict instead of
  merging. When the Core variables are unset, standalone/self-hosted
  deployments keep workspace-scoped billing. The Free plan receives a one-time
  starter credit (`PROMOTION`) at account setup. Paid plans grant monthly
  `PLAN` credits; credit pack purchases grant non-expiring `PURCHASE` credits.
  Settled debits drain included/starter credits first, then top-ups.
- **Pre-flight reservations.** Billed requests reserve worst-case cost before
  local admission: estimated input tokens plus explicit `max_tokens`, or
  `CLOUD_INFERENCE_MAX_RESERVATION_OUTPUT_TOKENS` default output cap when the
  caller omits `max_tokens` (the gateway sets that `max_tokens` on billed
  requests only). The reservation is `ceil(((input * inputRate + output *
  outputRate) * (10000 + markupBps)) / (10000 * 1_000_000))` micro-USD, minimum
  1, with idempotency key `inference:<requestId>` and TTL request timeout +
  15s. Local admission failure, upstream error/timeout or client cancellation
  before output persists and releases the reservation. Completed responses and
  streams with measured partial output persist the priced actual cost from
  OpenRouter `usage.cost` (or token counts at catalogue rates) with markup in a
  durable settlement intent, then settle `agent_ai_cost`; the Cloud settlement
  worker replays pending intents after Billing outages, lost acknowledgements
  or restarts without repeating provider work. Title and summary calls through
  the same route follow the same single-charge path. Non-stream responses
  include `x-kasitek-cost-micro-usd`; streams include
  `x-kasitek-reserved-micro-usd`.
- **Managed web search.** `POST /v1/search` accepts
  `{ query, maxResults?, allowedDomains?, blockedDomains?, safeSearch? }` with
  the same workspace grant token as inference. It requires the
  `agents.feature.web_search` feature and a paid plan in `active`, `trialing`
  or `grace` access (paid features stay available during the seven-day grace
  period while wallet funds, monthly counts and caps remain enforced; expired
  or read-only access loses managed search). The monthly limit is read from
  the catalog key `limit.web_search_monthly`: `null` means unlimited, `0`
  explicitly denies every search, and a positive value denies once the
  `web_search` meter usage reaches the limit. It reserves
  `ceil(baseCostMicroUsd * (10000 + markupBps) / 10000)` and then atomically
  reserves one `web_search` count through the shared Billing count API before
  calling the configured provider (`tavily`, `brave` or `exa`) at its fixed
  endpoint. The durable settlement intent persists the stable
  `search-count:<requestId>` key before the remote reserve call, marks the
  reservation `held` after acknowledgement, and persists `provider_active`
  before any upstream request. It filters allowed/blocked domains, persists
  the priced settlement and count-commit intent, settles
  `agent_web_search_cost`, and commits the count once (writing the single
  `web_search` usage event; there is no separate `/internal/usage` call).
  Upstream errors, redirects, timeouts and quota denial release both the
  credit hold and count reservation. If an API process crashes or loses a
  reserve acknowledgement before provider work starts, the settlement worker
  replays the stable count key to release any unused Billing hold (missing
  rows are marked released) and releases the credit hold without calling the
  provider. A stale intent that reached `provider_active` stays
  `reconciliation_required` for both credit and count instead of releasing a
  hold that provider work may have consumed. Count release and commit use the
  stored key independently of the credit settlement, preserving committed
  usage counts and period boundaries across recovery and monthly reset.
  Responses include `x-kasitek-cost-micro-usd` and
  `x-kasitek-search-provider`. The workspace grant is bound server-side to its
  workspace; workspace headers are ignored. Cloud keeps no competing counter
  store; concurrent searches race through the shared atomic count admission so
  exactly one receives the final monthly slot.
- **Managed web search provisioning.** Cloud stores only the upstream
  Tavily/Brave/Exa key and exposes `search: { configured, endpoint }` in
  `GET /api/v1/workspaces/:workspaceId/inference`. A paired Agent Server opts
  in with `KASITEK_SEARCH_URL=<CLOUD_PUBLIC_URL>/v1/search` and advertises
  `webSearch.managedSearch` in `/v1/capabilities`. On proxy pairing Cloud
  best-effort provisions the Agent Server's `remote` search provider with a
  scoped workspace grant (label `Nexus search · <hostId>`) when the workspace
  is eligible and the host ceiling includes `web_search:manage`. Explicit
  routes `POST` and `DELETE`
  `/api/v1/workspaces/:workspaceId/hosts/:hostId/managed-search` provision or
  rotate (revoking the previous host search grant after the Agent Server
  accepts the new credential) and revoke (revoking grants and removing the
  remote credential while preserving BYOK rows). Provision and revoke
  operations serialize per workspace host through a store-backed lock (a
  PostgreSQL advisory lock in production), so concurrent rotations cannot
  overwrite and revoke each other's new credential. Direct paired hosts are
  provisioned by hosted Nexus through the paired transport. Existing BYOK
  search credentials and explicit provider selections are never overwritten;
  the browser flow also skips when a BYOK key or managed credential already
  exists. The upstream provider key never leaves Cloud, is never returned to
  browsers, and is never stored on the Agent Server.
- **BYOK.** Provider connections that store customer API keys never touch the
  workspace AI wallet.
- **Workspace billing UI.** The Cloud web **Billing & usage** page shows plan,
  wallet split, usage breakdown, invoices and ledger, and starts Paystack
  checkouts for plans and credit packs. Paystack returns to `/usage`; the page
  verifies the `reference`, refreshes the snapshot and clears the query. The
  **Buy credits** action and checkout handler require the billing snapshot's
  `platform.feature.credit_topups` to be strict boolean `true` with active,
  trialing or grace access; denied, missing or malformed values show the
  Console **Upgrade plan** link with the canonical `org` and `return` query
  instead of a purchase action.

## Configuration

Server-only environment (see `api/.env.example`; never commit real values):

| Variable | Default | Purpose |
| --- | --- | --- |
| `CLOUD_OPENROUTER_API_KEY` | unset | Required to enable platform inference. Alias: `CLOUD_INFERENCE_OPENROUTER_API_KEY`. |
| `CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY` | unset | Isolated upstream key for `free_credit` and `paid` models. |
| `CLOUD_INFERENCE_MARKUP_BPS` | `1500` | Server-only customer markup on model and search cost (basis points). |
| `CLOUD_INFERENCE_FREE_CREDIT_MODELS` | `[]` | JSON allowlist of paid OpenRouter slugs usable with starter/plan credits. |
| `CLOUD_INFERENCE_PAID_MODELS` | `[]` | JSON allowlist of paid slugs for paid plans. |
| `CLOUD_INFERENCE_FREE_CREDIT_MAX_INPUT_MICRO_USD_PER_M` / `..._OUTPUT_...` | `2000000` / `10000000` | Wholesale price guardrails that fail closed for free-credit models. |
| `CLOUD_INFERENCE_MAX_RESERVATION_OUTPUT_TOKENS` | `4096` | Worst-case output cap/reservation for billed requests without `max_tokens`. |
| `CLOUD_SEARCH_PROVIDER` / `CLOUD_SEARCH_API_KEY` | unset | Managed web-search provider (`tavily`, `brave`, `exa`) and server key. |
| `CLOUD_SEARCH_BASE_COST_MICRO_USD` | `5000` | Base provider cost per search before markup. |
| `CLOUD_SEARCH_TIMEOUT_MS` | `20000` | Managed search timeout. |
| `CLOUD_BILLING_SERVICE_URL` | unset | Billing service URL (`agents` product). |
| `CLOUD_BILLING_SERVICE_SECRET` | unset | Product authority secret; must match `BILLING_INTERNAL_SECRET`. |
| `CLOUD_BILLING_SNAPSHOT_SECRET` | unset | Signed snapshot verification; must match `BILLING_SNAPSHOT_SECRET`. |
| `CLOUD_CORE_API_URL` | unset | Core API origin for verified organization membership and billing-owner resolution. Set with `CLOUD_CORE_SERVICE_TOKEN`. |
| `CLOUD_CORE_SERVICE_TOKEN` | unset | Shared Core identity service token; must match `CORE_IDENTITY_SERVICE_TOKEN` and is never exposed to browsers. |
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
`api/schema/007_workspace_organizations.sql` adds the additive
`organization_links` mapping. `api/schema/008_settlement_intents.sql` adds
`billing_settlement_intents` for durable inference/search settlement and
search-count recovery. `api/schema/009_search_count_recovery.sql` extends the
count phase values with durable `reserve_pending` and `provider_active` states
for crash-safe reserve recovery. Migrations run through
`pnpm --filter @kasitek/cloud-api migrate` or when the Postgres store starts.

## Local setup

1. Ensure Postgres is available and apply migrations:
   ```sh
   cd kastek
   pnpm --filter @kasitek/cloud-api migrate
   ```
2. Configure `products/cloud/api/.env` with `CLOUD_STORE=postgres`,
   `CLOUD_DATABASE_URL`, `CLOUD_SECRET_KEY`, `CLOUD_OPENROUTER_API_KEY`, and
   `CLOUD_PUBLIC_URL=http://127.0.0.1:4160`. Keep quotas at defaults or lower
   them for testing. For billed models, credits and managed search also set
   `CLOUD_INFERENCE_PAID_OPENROUTER_API_KEY`, the tier allowlists,
   `CLOUD_SEARCH_*` and the three `CLOUD_BILLING_*` values matching the billing
   service, then seed/migrate and publish the `agents-starter` plan with a
   Paystack test plan code in `services/billing`.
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
  DROP TABLE IF EXISTS cloud_control.billing_settlement_intents;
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
- Agent Server `test/managed-web-search.test.ts`: `KASITEK_SEARCH_URL`
  validation, advertised capability, fixed endpoint restrictions, grant-backed
  search execution, rotation, revocation, BYOK preservation and tampered
  destination rejection; `test/nexus-pairing.test.ts` covers a paired manager
  search journey.
- Cloud `tests/managed-billing.test.ts`: paid/grace access, expired denial,
  exact `limit.web_search_monthly` zero/null/positive quota semantics, grant
  tenant binding and revocation. `tests/managed-search.test.ts` covers host
  provisioning, rotation, BYOK preservation, auto-provisioning and revocation.
  `tests/managed-search.e2e.test.ts` (with `CLOUD_SEARCH_E2E_DATABASE_URL`)
  runs a real paired Cloud and Agent Server against scripted provider fixtures.
  `tests/managed-search.postgres.test.ts` (with `CLOUD_TEST_DATABASE_URL`)
  proves per-host provisioning serialization across two Postgres-backed Cloud
  instances. `tests/settlement-recovery.test.ts` covers durable inference and
  search settlement intents, streaming partial output/cancellation, titles and
  summaries, redaction, Billing outage, lost acknowledgement and worker replay.
  `tests/settlement.integration.test.ts` (with `CLOUD_TEST_DATABASE_URL` and
  `CLOUD_SETTLEMENT_BILLING_DATABASE_URL`) runs the real `BillingClient`
  against the Billing API and Postgres for restart recovery, ack loss, expired
  holds, simultaneous final-slot search admission, reserve ack loss before
  local count acknowledgement, period-reset recovery with committed counts
  preserved, and ambiguous provider-started reconciliation.
- `products/cloud/web/tests/platform-inference.test.ts`: UI status, error,
  quota and cancellation labels.
- `products/cloud/api/tests/managed-billing.test.ts` and
  `model-catalog.test.ts`: tiered catalogue mapping, markup and guardrails,
  free-credit/paid gating, reserve/settle/release on success, stream, error,
  timeout and admission denial, managed search billing/limits, workspace
  billing routes and fail-closed disabled/unavailable behavior.
- `products/cloud/api/tests/inference.postgres.test.ts`: workspace owner
  billing-contact resolution against Postgres.
- `services/billing/tests/billing.test.ts`: credit pack checkout/VAT invoice,
  webhook activation, consumed-credit refund reconciliation, starter grant
  idempotency and promo ceiling, concurrent reservation races, shortfall
  clamping, release and expiry sweep.
- `products/cloud/web/tests/browser/billing.browser.test.mjs`: Playwright
  journey over Usage/Billing (wallet, paid credit-pack checkout, Free
  false/missing entitlement denial with Console upgrade link, organization
  linking, invoices, and responsive layouts).
- `agents/test/managed-inference-catalog.test.ts` and
  `managed-inference.test.ts`: gateway tier metadata mapping, allowlist cache
  and managed override validation.
- Local end-to-end verification runs the real Billing service and `BillingClient`
  against Postgres with a fake Paystack server and fake OpenRouter fetch:
  starter-credit inference, `402` plan gate, pack and subscription checkouts,
  paid inference, managed search and refund revocation.
