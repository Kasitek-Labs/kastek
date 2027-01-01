---
title: Phase 5 Marketing API Map (LI01)
owner: engineering
last_reviewed: 2027-01-01
---

# Phase 5 Marketing API Map (LI01)

This reference maps canonical data ownership, live HTTP endpoints, the local
Phase 5 marketing implementation, and the LI02 `SocialPostVariant` migration plan
across Growth, Agency, the shared Channels service, and the `packages/dashboard`
dashboard package.

Demo and Lab flows inside `packages/dashboard` remain isolated from live APIs.
Phase 5 was verified only on local `main` against a local browser, local Growth
API, and a disposable migrated PostgreSQL database with a deterministic local
fake provider boundary. No external send, production migration, deployment, or
live pilot has been executed. Real external pilot execution and production
rollout (LI10) and QA05 still require separate, explicit owner approval.

## Social composer

The editor displays the resolved caption, link and media for a single target.
Edits to an existing account-specific value stay with that account. With multiple
targets, the main fields edit the common values and Customise edits one account.
Opening Browse media or Campaign & series leaves the draft unchanged.
Remove schedule clears the target date, time and per-account time overrides back
to an unscheduled draft. Internal title is optional for social posts, and
scheduling/review validation warnings appear only when a schedule is set or the
post is no longer a plain draft.
The same controls use the existing product adapter in each environment.

### Caption assistant

`✦ AI assist` opens an inline panel on the resolved caption. It sends the current
caption, selected media, selected account identities/platforms/formats, campaign
context, link and optional typed or transcribed direction to
`POST /api/caption-assist/generate`. The route uses the server-side
OpenRouter-compatible model configured by `CAPTION_ASSIST_API_KEY` /
`OPENROUTER_API_KEY`, `CAPTION_ASSIST_API_URL` and `CAPTION_ASSIST_MODEL`; local
non-production runs fall back to deterministic copy when no model is configured.
The browser never receives provider credentials.

Managed caption generation is wallet-funded when central billing is configured.
Before any provider I/O, the route requires an exact entry for the configured
model in `CAPTION_ASSIST_MODEL_PRICING_JSON`:

```json
{
  "openai/gpt-4o-mini": {
    "inputMicroUsdPerMillion": 150000,
    "outputMicroUsdPerMillion": 600000,
    "imageInputTokens": 2000,
    "maxInputTokens": 12000,
    "maxOutputTokens": 1800
  }
}
```

Each entry carries its own input/output rates, input and output bounds, and an
optional conservative per-image input-token allowance. Requests that exceed the
configured input bound are rejected before provider I/O. Billed image requests
are rejected before provider I/O when the model entry has no image pricing.
Preflight reserves the conservative upper cost from the bounded text bytes,
configured image tokens and request output budget (capped by the model's
`maxOutputTokens`); it does not use an arbitrary fixed hold. Settlement uses the
provider-reported cost or recorded input/output tokens at the configured model
rates. If measured usage is unavailable, the operation is retained as
`unresolved_cost` for reconciliation and no charge is fabricated. Wallet-funded
managed AI uses the approved 15% markup (`1500` basis points by default;
`CAPTION_ASSIST_MARKUP_BPS` is an isolated override). Unmanaged/local operation
without central billing and customer BYOK paths are exempt from wallet charging.

Caption operations are persisted in `CaptionGenerationOperation`. The row binds
the idempotency key and normalized request hash to the reservation, pricing
basis, provider result, cost basis and settlement/recovery state. Replaying the
same key and payload returns the completed result when available without
repeating provider work; reusing a key with a different payload is rejected.
Settlement failure remains durably `SETTLEMENT_PENDING` and is retried by the
`billing-usage-forwarder` worker (and on same-key retry). Billing settles
delivered usage natively once under the original reservation identity even if
the hold already expired, preserving the expired hold history and recording any
shortfall without consuming other active holds; explicitly released holds are
rejected. Provider timeouts/network ambiguity are marked `PROVIDER_AMBIGUOUS`
with reconciliation required and do not repeat provider work or release the
hold automatically. A provider rejection releases the hold and marks the
operation `RELEASED`.

`✦ Tailor per platform` appears only with two or more editable targets. It writes
approved variants to each target's existing `overrides.caption`; accounts with a
manual custom caption are flagged and unchecked by default. Per-account
`✦ Tailor for <Platform>` adapts only that account. Result previews are editable,
character counts expose platform limits, and applying requires an explicit action
with Undo. Read-only, scheduled and published content hides generation controls.
No generation call publishes, schedules, sends or mutates a provider.

Recorded direction is posted to `POST /api/caption-assist/transcribe`. Remote and
local voice-direction transcription are included in the subscription: neither
path debits or reserves wallet credit, and no separate speech price or quota is
invented. The route retains member/capability checks, multipart/audio validation
and the recording size limit, and logs `orgId` with the operational transcription
event. Configure a remote OpenAI-compatible transcription endpoint with
`CAPTION_ASSIST_TRANSCRIBE_URL` / `CAPTION_ASSIST_TRANSCRIBE_API_KEY` /
`CAPTION_ASSIST_TRANSCRIBE_MODEL`, or use the local optional
`CAPTION_ASSIST_WHISPER_MODEL` path with `faster-whisper`; recordings are bounded
and temporary files are removed after transcription.

## Canonical data ownership

| Layer | Owns | Isolation boundary |
| --- | --- | --- |
| `products/growth/database` | Prisma schema (`schema.prisma`) and SQL migrations for Growth: existing social/content/WhatsApp tables plus additive Phase 5 marketing tables introduced by `20261221090000_phase5_marketing_records` — `MarketingCampaign`, `MarketingCampaignContentLink`, `MarketingCampaignTransition`, `MarketingReview`, `MarketingReviewDecision`, `MarketingContact`, `MarketingAudienceSnapshot`, `MarketingAudienceSnapshotMember`, `MarketingOccurrence`, `MarketingDeliveryJob`, `MarketingProviderReceipt`, `MarketingOutcome`, and `MarketingOperationReceipt`. | Growth database only. Agency and Channels never read Growth tables directly. |
| `products/growth/api` | Human REST routes under `/api/*` (canonical path registry in `src/routes/paths.ts`, domain-grouped registrars in `src/routes/index.ts`), including the 34 Phase 5 `/api/marketing/*` routes; public/agent operation routes under `/v1/*` and `/mcp`; internal agent/operations routes under `/internal/*`; media staging (`GrowthMediaTransfer`); billing capability/meter checks; and operation review gating (`/api/operations/reviews/*`, `/v1/operation-reviews/*`). | Authenticates workspace sessions, scoped API keys, OAuth MCP principals, or signed internal agent callers. Marketing routes enforce active organisation membership, org/client ownership, revision and idempotency checks, and billing gates. |
| `products/agency/api` | Tenant/partner/client auth, client workspaces, partner businesses, leads, conversations, client portal reads, email sending settings, billing/usage summaries, analytics gateway, and agent/admin operations. Registrar groups live in `src/routes.ts`. It registers explicit matching routes for `/api/marketing` and `/api/marketing/*` that fail closed with `501 capability_unavailable` before any database access. | Separate database and sessions. Does **not** proxy Growth or expose live social content, media upload, publishing, WhatsApp marketing, or Phase 5 marketing records. Any future Agency live marketing capability requires a separate approved contract. |
| `services/channels` | Shared social provider runtime with its own PostgreSQL schema (`channels.*`): `provider_apps`, `connections`, `oauth_states`, `publish_batches`, `publish_jobs`, `post_insights`, `webhook_events`, `request_nonces`. Owns encrypted provider tokens, BYOA app overrides (including partner-scoped `appTenantId`), OAuth state exchange, publish job execution, provider webhooks, and insight syncs. | Scoped by `(product, tenant_id)` and signed `x-kasitek-channels-authority`. Growth and Agency never read `channels.*` directly. |
| `packages/dashboard` (`packages/dashboard/src/shared`) | Dashboard UI, centralized typed API client (`src/shared/api/{routes,http,index}.ts` and `src/shared/api/domains/{auth,connections,inbox,marketing,agency}.ts`), live marketing adapter and operations store (`src/shared/marketing/live-adapter.ts`, `marketing-store.tsx`), and marketing simulation modules. | Boundary checks forbid raw `fetch()` calls and hardcoded `/api/` literals outside `src/shared/api/`. Demo/Lab mode keeps live API transport hard-blocked via `setLiveApiMode(false)` and `__KASITEK_DEMO_LAB__` / `assertLiveApiAllowed`. Live screens never fall back to seeded fixtures on live API errors. Agency real-mode marketing routes render `AgencyMarketingUnavailable` without calling Growth or Agency marketing endpoints. |

## Endpoint inventory

### Connections and OAuth

| Domain | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Workspace connections | `GET /api/connections`, `PATCH /api/connections/:id/status`, `GET /api/connections/:id/access`, `GET /api/connections/:id/access/request`, `GET /v1/content/accounts` | Gap: no live channel connection endpoints | `GET /internal/connections`, `GET /internal/connections/:id`, `POST /internal/connections`, `POST /internal/connections/:id/disconnect`, `GET /internal/connections/:id/meta-pages`, `POST /internal/connections/:id/linkedin-page`, `GET /internal/connections/:id/tiktok-creator-info` |
| BYOA provider apps | Not exposed on Growth REST | Gap: no BYOA provider-app endpoints | `GET /internal/provider-apps`, `PUT /internal/provider-apps`, `DELETE /internal/provider-apps/:provider` |
| Social channel records | `GET /api/social/channels`, `POST /api/social/channels`, `PATCH /api/social/channels/:id`, `DELETE /api/social/channels/:id`, `POST /api/social/channels/:id/identity`, `GET /api/social/channels/:id/tiktok-creator-info` | Gap: no social channel endpoints | Backed by `/internal/connections*` above |
| Social OAuth flows | `GET /api/social/oauth/{instagram,linkedin,meta,threads,tiktok,x}/{start,callback,complete}`, `GET /api/social/oauth/bluesky/{start,callback,client-metadata,readiness}`, `POST /api/social/oauth/threads/{uninstall,data-deletion}`, `GET /api/social/oauth/threads/data-deletion/status/:confirmation_code` | Gap: no social OAuth endpoints | `POST /internal/oauth/start`, `POST /internal/oauth/callback` |
| Email OAuth & connections | `GET /api/email/providers`, `GET /api/email/connections`, `POST /api/email/connections/:id/sync`, `GET /api/email/oauth/:provider/{start,callback}` (`start` accepts optional `connectionId` to bind reconnect capacity to an existing connection) | `GET /api/workspace/email-sending` (read-only settings only) | Not applicable (email is outside `services/channels`) |
| WhatsApp connections | `GET /api/whatsapp/connections`, `POST /api/whatsapp/connections`, `GET /api/whatsapp/connections/:id/health`, `POST /api/whatsapp/connections/:id/refresh`, `POST /api/whatsapp/connections/:id/token`, `POST /api/whatsapp/onboarding/complete` (embedded signup binds capacity to the selected existing `phoneNumberId` when reconnecting) | Gap: no WhatsApp connection endpoints | Not applicable (WhatsApp Cloud API is owned directly by Growth) |
| Platform OAuth / MCP | `GET /.well-known/oauth-authorization-server`, `GET /.well-known/oauth-protected-resource`, `GET /.well-known/oauth-protected-resource/mcp`, `GET /oauth/authorize`, `POST /oauth/{register,revoke,token}`, `GET /api/oauth/connections`, `DELETE /api/oauth/connections/:id`, `GET /api/oauth/requests/:id`, `POST /api/oauth/requests/:id/decision` | Gap: no MCP/OAuth server endpoints | Not applicable |

### Media and content assets

| Domain | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Media upload & download | `POST /api/social/media`, `GET /api/social/media/:id`, `GET /api/social/media/:id/public` (signed expiring URL) | Gap: no media asset endpoints | Not applicable (Channels accepts media references/URLs at publish time) |
| Staged media transfers | `POST /v1/media-transfers`, `PUT /v1/media-transfers/:id` (plus `content.media.transfer.prepare`, `content.media.upload` operations) | Gap: no media transfer endpoints | Not applicable |
| Media library operations | `GET /v1/content/media/:id`, `GET /v1/content/media/:id/preview`; operations `content.media.{list,get,preview,update,usage}` via `POST /v1/operations/:operation` | Gap: no media library endpoints | Not applicable |

### Social posts, variants, publishing, and insights

| Domain | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Posts CRUD & activity | `GET /api/social/posts`, `POST /api/social/posts`, `GET /api/social/posts/:id`, `PATCH /api/social/posts/:id`, `DELETE /api/social/posts/:id`, `GET /api/social/posts/:id/activity`, `POST /api/social/posts/:id/update-published`; public v1: `GET /v1/content/posts`, `POST /v1/content/posts`, `GET /v1/content/posts/:id`, `PATCH /v1/content/posts/:id`, `GET /v1/content/posts/:id/activity` | Gap: no social post endpoints | Not applicable (Channels stores publish jobs, not editorial posts) |
| Variants | Embedded in `GET/POST/PATCH /api/social/posts*` payloads (`variants[]` in `social-post-response.ts`); no standalone `/variants` sub-resource yet. Per-account/per-format variants are supported with legacy platform default fallback (`channelConnectionId`/`format` migration `20261220210000_social_variant_account_targets`). | Gap: no Agency variant endpoints | Passed per publish target in `POST /internal/publish/targets` and `POST /internal/publish/batches` |
| Content templates | Operations `content.templates.{list,get,create,update,render,instantiate}` via `POST /v1/operations/:operation` | Gap: no content template endpoints | Not applicable |
| Publishing & preflight | `POST /api/social/posts/:id/publish`, `POST /api/social/posts/:id/publish-batch`, `GET /api/social/posts/:id/publish-batch`, `GET /api/social/posts/:id/publish-batch/preflight`, `POST /api/social/publish-batches/:id/retry`; operations `content.posts.{publish,publish_batch,publish_batch.preflight,publish_batch.status,publish_batch.retry,schedule,reschedule,unschedule,delete_published,update_published}` | Gap: no publish endpoints | `POST /internal/publish/preflight`, `POST /internal/publish/targets`, `POST /internal/publish/batches`, `POST /internal/published/update`, `POST /internal/published/delete` |
| Publish jobs & cancellation | `PATCH /api/social/publish-jobs/:id` with `action: "cancel" \| "retry" \| "run_now"`; operations `content.jobs.{cancel,retry}` | Gap: no publish job endpoints | `GET /internal/publish/jobs/:id`, `POST /internal/publish/jobs/:id/action` |
| Social insights | `GET /api/social/posts/insights`, `GET /api/social/posts/:id/insights`, `POST /api/social/posts/:id/insights/refresh`; operations `content.posts.insights`, `content.insights.report` | Gap: no social insights endpoints | `POST /internal/insights/sync`, `GET /internal/insights` |
| Provider webhooks | `GET /api/webhooks/meta`, `POST /api/webhooks/meta`, `POST /api/webhooks/tiktok` | Gap: no provider webhook endpoints | `GET /webhooks/meta`, `POST /webhooks/:provider` |

### WhatsApp templates, contacts, and campaigns

| Domain | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Contacts & lists | `GET /api/whatsapp/contacts`, `PATCH /api/whatsapp/contacts/:id`, `POST /api/whatsapp/contacts/import`, `GET /api/whatsapp/contacts/lists/:label/export`, `PATCH /api/whatsapp/contacts/lists/:label`, `DELETE /api/whatsapp/contacts/lists/:label`, `GET /v1/contacts` | Gap: no WhatsApp contact endpoints (only `GET /api/leads`, `GET /api/client/leads`) | Not applicable |
| Templates | `GET /api/whatsapp/templates`, `POST /api/whatsapp/templates`, `POST /api/whatsapp/connections/:id/templates/sync`, `GET /v1/templates` | Gap: no WhatsApp template endpoints | Not applicable |
| Campaigns | `GET /api/whatsapp/campaigns`, `POST /api/whatsapp/campaigns`, `POST /api/whatsapp/campaigns/preflight`, `GET /api/whatsapp/campaigns/:id`, `GET /api/whatsapp/campaigns/:id/summary`, `POST /api/whatsapp/campaigns/:id/launch`, `PATCH /api/whatsapp/campaigns/:id` (`pause`, `resume`, `cancel`, `retry_failed`, `repair_status`, `send_more`), `DELETE /api/whatsapp/campaigns/:id`, `GET /v1/campaigns`, `GET /v1/campaigns/:id` | Gap: no WhatsApp campaign endpoints | Not applicable |

### Analytics, approvals, eligibility, cancellation, receipts, and attribution

| Concern | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Analytics | `GET /api/analytics/catalog`, `POST /api/analytics/query`; operation `analytics.read` | `GET /api/analytics/catalog`, `POST /api/analytics/query`, `GET /api/client/analytics/catalog`, `POST /api/client/analytics/query` | Not applicable (Channels stores raw `channels.post_insights` only) |
| Approvals / reviews | Phase 5 `GET /api/marketing/reviews`, `GET /api/marketing/reviews/:id`, `POST /api/marketing/posts/:id/reviews`, `POST /api/marketing/reviews/:id/decision`; existing operation/agent review routes remain separate: `GET /api/operations/reviews/:id`, `POST /api/operations/reviews/:id/decision`, `GET /v1/operation-reviews/:id`, `POST /api/agents/reviews/:reviewId/decision`, `GET /api/agents/tasks/:taskId/reviews`, `PATCH /api/agents/tasks/:taskId/reviews/:reviewId`, `POST /api/agents/tasks/:taskId/reviews/:reviewId/decision`, `POST /api/admin/customers/:customerId/operations/:operationId/approve`, `POST /api/admin/operations/webhooks/replays/:commandId/approve` | Gap: no Agency editorial/content review endpoints. Agency client review remains unavailable in real mode; browser simulation remains separate. | Not applicable (approval happens before publish admission) |
| Eligibility / preflight | `POST /api/marketing/posts/:id/preflight`, `POST /api/marketing/posts/:id/schedule`, `POST /api/marketing/audience/snapshots`, `POST /api/marketing/audience/snapshots/:id/recheck`, `GET /api/social/posts/:id/publish-batch/preflight`, `POST /api/whatsapp/campaigns/preflight`, `GET /api/connections/:id/access`, billing capability gates (`feature.content.manage`, `feature.content.publish`, `feature.campaigns.manage`, `feature.campaigns.send`, `feature.templates.manage`, `feature.analytics.view`) and `social_publishes` meter, `content.actions.preview` | Gap: no live Agency marketing preflight, audience or channel eligibility endpoints | `POST /internal/publish/preflight` |
| Cancellation | `POST /api/marketing/occurrences/:id/hold`, `POST /api/marketing/occurrences/:id/resume`, `POST /api/marketing/occurrences/:id/cancel`, `POST /api/marketing/campaigns/:id/lifecycle` (`pause`/`resume`/`close`), `PATCH /api/social/publish-jobs/:id` (`action: "cancel"`), `PATCH /api/whatsapp/campaigns/:id` (`action: "cancel"`), `POST /api/agents/tasks/:taskId/cancel`, `content.jobs.cancel`, `content.posts.unschedule` | Gap: no Agency content/campaign cancellation endpoints | `POST /internal/publish/jobs/:id/action` |
| Receipts / idempotency | Phase 5 `GET /api/marketing/jobs`, `POST /api/marketing/jobs/:id/retry`, `POST /api/marketing/jobs/:id/reconcile`, `POST /api/marketing/occurrences/:id/dispatch`, durable `MarketingProviderReceipt` and `MarketingOperationReceipt`; existing batch records (`SocialPublishBatch`, `SocialPublishBatchItem`), media/template mutation receipts (`ContentMediaLibraryMutation`, `ContentTemplateMutation`), `Idempotency-Key` on `POST /api/social/posts` and `POST /v1/operations/:operation`, admin customer operation receipts (`POST /api/admin/customers/:customerId/operations`) | Gap: no Agency marketing delivery receipt/reconciliation endpoints (only admin customer operation reads `GET /api/admin/customers/:customerId/operations/:operationId`) | `channels.request_nonces` for request replay protection and `channels.publish_batches` / `channels.publish_jobs` for execution status |
| Attribution | Phase 5 `GET/POST /api/marketing/outcomes`, `GET /api/marketing/insights`, `GET /api/marketing/insights/export` with durable `MarketingOutcome` and `MarketingProviderReceipt` aggregation, period/timezone filtering, stale/unavailable states and CSV export. Browser simulation models remain in `packages/dashboard/src/shared/marketing/` for Demo/Lab only. | Gap: no live Agency attribution/insights endpoints | Not applicable |

## Implemented local Phase 5 marketing surface

### Persistence and local fake provider

- Migration `20261221090000_phase5_marketing_records` adds the additive Phase 5 tables listed in the ownership table. The Prisma schema mirrors the migration; all 110 Growth migrations apply cleanly to a fresh disposable local database.
- Campaigns and links store `orgId`, optional `clientId`, JSON brief/plan/phases/settings, and integer `revision`. Campaign lifecycle transitions and idempotency receipts are stored durably.
- Reviews are authoritative records bound to a creative snapshot hash, creative version, destinations, policy, actor, decision reason, and decision history. `_marketingReviewStatus` metadata mirrors server state for UI display but is private metadata: social draft saves cannot set or spoof it.
- Delivery uses durable occurrences and jobs with stable operation keys. Occasions created for a changed creative snapshot at the same scheduled time get a new occurrence key while the old held occurrence remains recorded.
- `src/services/marketing/provider.ts` is the deterministic local fake provider boundary. It makes no network call. `simulateOutcome` metadata (`FAIL`, `UNCERTAIN`, `RATE_LIMIT`; default confirmed) is used by local acceptance tests to inject provider outcomes.
- `marketingInsights` treats date-only `from`/`to` query values as local day boundaries in the requested IANA timezone; explicit ISO timestamps remain exact. Confirmed delivery and revenue come from durable receipts/outcomes; inferred revenue is excluded from confirmed totals and stale/held/unknown work is marked.

### Marketing API routes (Growth, 34 routes)

All routes require an authenticated Growth session with active organisation membership. Wrong-organisation IDs return `404`; missing/removed membership returns `403` for writes and list access as appropriate. `If-Match`/`expectedRevision` conflicts return `409`; `Idempotency-Key` replays return the stored response or `409` when reused with a different request.

- Campaigns and links: `GET/POST /api/marketing/campaigns`, `GET/PATCH/DELETE /api/marketing/campaigns/:id`, `POST /api/marketing/campaigns/:id/lifecycle`, `POST /api/marketing/campaigns/:id/links`, `DELETE /api/marketing/campaigns/:id/links/:postId`, `POST /api/marketing/campaigns/:id/links/copy`.
- Reviews: `GET /api/marketing/reviews`, `GET /api/marketing/reviews/:id`, `POST /api/marketing/posts/:id/reviews`, `POST /api/marketing/reviews/:id/decision`.
- Contacts and audience snapshots: `GET/POST /api/marketing/contacts`, `PATCH /api/marketing/contacts/:id`, `GET /api/marketing/audience/snapshots/:id`, `POST /api/marketing/audience/snapshots`, `POST /api/marketing/audience/snapshots/:id/recheck`.
- Preflight, schedule, occurrences and jobs: `POST /api/marketing/posts/:id/preflight`, `POST /api/marketing/posts/:id/schedule`, `GET /api/marketing/occurrences`, `GET /api/marketing/occurrences/:id`, `POST /api/marketing/occurrences/:id/{hold,resume,cancel,dispatch}`, `GET /api/marketing/jobs`, `POST /api/marketing/jobs/:id/{retry,reconcile}`.
- Outcomes and insights: `GET/POST /api/marketing/outcomes`, `GET /api/marketing/insights`, `GET /api/marketing/insights/export`.

### Permissions, billing and lifecycle behavior

- Real Growth `OrganizationMember.role` is the PostgreSQL `OrgRole` enum with `OWNER`, `ADMIN`, and `MEMBER`. `OWNER`/`ADMIN` may manage lifecycle, approve reviews, schedule, dispatch, retry, reconcile and delete planning campaigns; `MEMBER` may edit campaigns/drafts/contacts/links but cannot perform manage/approve actions. Unknown roles are denied writes in the service layer.
- Removed members lose all marketing access. Cross-organisation reads/writes return `404`. Campaigns with a `clientId` reject linking/copying content carrying a different `clientId` with `409`.
- When `BILLING_SERVICE_URL`, `BILLING_SERVICE_SECRET`, and `BILLING_SNAPSHOT_SECRET` are all configured, marketing writes require signed `feature.content.manage`; manage/approve/schedule/lifecycle actions also require `feature.content.publish`; occurrence dispatch checks the `social_publishes` meter. Without billing configuration local behaviour remains available for local verification only.
- Campaign lifecycle pause holds pending/queued jobs and occurrences; resume deliberately skips missed work by default or queues explicit future reschedules; close cancels pending/held work and preserves accepted receipts/history. All transitions are revision-checked and idempotent.
- Creative changes (caption, crop, media association or destination) immediately mark mismatched open/approved reviews `STALE`, hold affected pending/queued occurrences/jobs with `CREATIVE_CHANGED`, return the post to `DRAFT` for re-review/rescheduling, and leave published receipts and unaffected occurrences intact.
- Dispatch uses the local fake provider only; retry is allowed only for confirmed `FAILED` jobs; `HELD` or uncertain outcomes require explicit reconciliation; already-published targets are not resent. Provider receipts are deduplicated by `(orgId, provider, operationKey)` and updated on a successful retry/reconciliation while preserving the same job/source IDs.

### Shared dashboard live integration

- The shared dashboard uses only centralized API routes and domain clients under `src/shared/api/`. No live marketing screen calls raw `fetch()` or hardcoded `/api/` paths.
- `createGrowthLiveMarketingAdapter()` loads the workspace snapshot, maps DTOs to domain records, saves drafts with `If-Match`/idempotency, and calls the Phase 5 marketing endpoints. `createAgencyLiveMarketingAdapter()` throws `LiveCapabilityUnavailableError` before any request.
- The live marketing store keeps server revisions/idempotency keys, awaits authoritative API results, shows read-only/conflict/error states without seeded fallback, and exposes live occurrences/contacts/outcomes/insights to Campaigns, Audience, Launch, Publish queue and Results.
- Legacy `SocialPublishJob` rows with status `PENDING` are editable draft placeholders and are not rendered as active delivery attempts in the live marketing UI.
- Demo/Lab mode blocks all live API calls through the centralized client guard. Live failure states show errors and never populate seeded campaign/content fixtures.

### Agency marketing gap

Agency remains explicitly unavailable:

- Growth Phase 5 marketing tables and routes are not shared with Agency. Agency `products/agency/api` registers explicit `501 capability_unavailable` responses for `/api/marketing` and `/api/marketing/*` with a test proving zero PostgreSQL access and no Growth proxy.
- Shared dashboard Agency marketing deep links render `Marketing unavailable` in real mode without seeded data or Growth/Agency marketing calls. Signed-out and wrong-audience deep links are denied.
- Missing Agency contracts/ownership/follow-up: separate Agency marketing data model, tenant/client ownership, billing/entitlement contract, editorial approvals, audience/consent model, delivery job/outbox provider contract, receipts/reconciliation, and insights/attribution. None should be added by proxying Growth; each requires a separate approved contract.

### Local verification and test-claim correction

- **Real local stack helper (committed):** `bash packages/dashboard/test/e2e/phase5-stack.sh run` (or `pnpm --filter @kasitek-labs/dashboard test:e2e:real-stack` from the repository root) recreates the disposable local `phase5_accept` database, applies all 110 migrations, seeds owner/member/removed/foreign sessions and workspace fixtures, starts local Growth API (`:4010`) and Vite (`:3032`), and runs `test/e2e/phase5-real-stack.spec.ts` with `PHASE5_REAL_STACK=1`. It stops its own stack on exit.
- Real-stack Playwright coverage (4 tests) exercises browser → local API → migrated PostgreSQL for campaign create/partial brief/edit/link/copy/unlink/stale/wrong-workspace/restart; audience CSV/consent/exclusion/snapshot/dynamic growth/recheck/restart; owner/editor/removed/foreign access and lifecycle pause/resume/close/restart; authoritative review submit/request-change/resubmit/approve, direct-save spoof rejection, schedule idempotency, creative-change invalidation (caption and crop), queue restart, fake-provider dispatch/dedupe, failure/uncertain/rate-limit/revoked injection, outcomes/insights/export agreement and missing-data unavailable states. Browser network assertions show zero non-loopback requests.
- **Prior test-claim correction:** the earlier 158 unit tests and 64 browser tests included mocked routes, and the 12 isolated backend database tests did not by themselves prove full browser → API → migrated PostgreSQL journeys. New real-stack evidence above is required and now passes; old counts are superseded by the exact validation counts recorded in the release record and Linear plan evidence.
- Focused local checks: Growth API typecheck and `CORE_SOCIAL_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/postgres pnpm exec tsx --test tests/marketing-phase5.test.ts`; Agency API `tests/marketing-unavailable.test.ts`; frontend `pnpm exec tsc --noEmit`, `pnpm exec tsx --test test/*.test.ts`, mocked Phase 5 browser specs, full browser suite, and build; root `pnpm verify:boundaries`; `node scripts/verify-internal-docs.mjs`.
- This remains local-only. No push, deployment, production migration, external provider call, live pilot, or production data was used. `QA05` and `LI10` remain open. The owner-approved local artifact/commit, migration, target accounts, allowed actions, rollback procedure and incident review are recorded in the Linear Phase 5 plan for separate approval.

## LI02 `SocialPostVariant` migration plan

### Current schema constraint

In `products/growth/database/prisma/schema.prisma`, `SocialPostVariant` currently enforces:

```prisma
model SocialPostVariant {
  id       String         @id @default(cuid())
  postId   String
  platform SocialPlatform
  // ...
  @@unique([postId, platform])
  @@index([platform, status])
}
```

This prevents storing distinct copy, media overrides, or formats for two
connected accounts on the same platform (for example, two Instagram accounts or
a Facebook Page feed post and a Reel on the same account).

### Target additive schema

Add two nullable columns to `SocialPostVariant` and replace the table-level
unique constraint with partial unique indexes so legacy platform-only records
continue to work without breaking existing rows or queries:

```sql
ALTER TABLE "SocialPostVariant"
  ADD COLUMN IF NOT EXISTS "channelConnectionId" TEXT
    REFERENCES "SocialChannelConnection"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "format" TEXT;

-- Backfill format only when explicitly requested by a follow-up step;
-- legacy rows remain NULL (treated as platform-level default).

CREATE INDEX IF NOT EXISTS "SocialPostVariant_channelConnectionId_idx"
  ON "SocialPostVariant"("channelConnectionId");

CREATE UNIQUE INDEX IF NOT EXISTS "SocialPostVariant_postId_platform_legacy_key"
  ON "SocialPostVariant"("postId", "platform")
  WHERE "channelConnectionId" IS NULL AND "format" IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "SocialPostVariant_postId_platform_account_format_key"
  ON "SocialPostVariant"("postId", "platform", "channelConnectionId", COALESCE("format", ''))
  WHERE "channelConnectionId" IS NOT NULL OR "format" IS NOT NULL;
```

Drop the old `SocialPostVariant_postId_platform_key` unique index only after the
application release that writes `channelConnectionId` and `format` is live and
verified, avoiding a destructive change in the same deployment step as code
adoption.

### Backward compatibility with legacy records

1. **Reads:** Any row with `channelConnectionId IS NULL AND format IS NULL` is
   treated as the legacy platform-default variant. When resolving delivery for a
   `SocialPublishJob`, resolution order is:
   1. Exact match `(postId, platform, job.channelConnectionId, targetFormat)`.
   2. Account match `(postId, platform, job.channelConnectionId, NULL)`.
   3. Legacy platform fallback `(postId, platform, NULL, NULL)`.
2. **Writes:** Callers that omit `channelConnectionId` and `format` continue to
   upsert the legacy `(postId, platform)` fallback row until they adopt
   per-account/per-format variant creation.
3. **API responses:** `socialPostResponse` keeps all existing fields and adds
   nullable `channelConnectionId` and `format` fields once LI02 lands.
4. **Media overrides:** `SocialPostVariantMedia` references `variantId` (not
   `platform`), so per-account/per-format media overrides work without changing
   its table structure.

### Rollback SQL

Safe only before duplicate `(postId, platform)` rows are created (verify zero
collisions first):

```sql
-- Pre-check: must return 0 rows before restoring the legacy unique constraint.
SELECT "postId", "platform", COUNT(*)
FROM "SocialPostVariant"
GROUP BY "postId", "platform"
HAVING COUNT(*) > 1;

DROP INDEX IF EXISTS "SocialPostVariant_postId_platform_account_format_key";
DROP INDEX IF EXISTS "SocialPostVariant_postId_platform_legacy_key";
DROP INDEX IF EXISTS "SocialPostVariant_channelConnectionId_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "SocialPostVariant_postId_platform_key"
  ON "SocialPostVariant"("postId", "platform");

ALTER TABLE "SocialPostVariant"
  DROP COLUMN IF EXISTS "format",
  DROP COLUMN IF EXISTS "channelConnectionId";
```

If multi-account or multi-format rows already exist, archive or collapse those
extra rows to a backup table before running the rollback SQL so the legacy
unique index creation succeeds without data loss.

## Release constraints

- **Demo/Lab isolation:** `packages/dashboard` simulation/Lab workspaces must not
  call live Growth, Agency, or Channels endpoints.
- **LI10 approval gate:** Running a real external publishing pilot or deploying
  Phase 5 changes to production requires separate, explicit owner approval. This
  document does not authorize deployment, migrations, or external provider writes.

## Release record

```text
Change: Phase 5 local-only marketing records, Growth /api/marketing routes, shared dashboard live marketing integration, Agency explicit unavailability and local real-stack acceptance coverage
Owner: engineering
Risk: standard locally; high if ever promoted to production because this adds schema, delivery orchestration and provider-boundary behavior
Affected services and user surfaces: products/growth/database (additive migration), products/growth/api (34 marketing routes, social creative invalidation, org role reporting), products/agency/api (explicit 501 marketing routes), packages/dashboard (centralized clients, live marketing adapter/store/UI, Demo isolation, Agency unavailable guard), products/growth/docs/internal
Platform release version or release ID: not applicable (local-only implementation on local main; no production release, deployment, push or tag)
API/schema/migration changes: additive Growth migration 20261221090000_phase5_marketing_records; 34 Growth /api/marketing routes; Agency explicit 501 capability_unavailable routes; existing Growth /api/orgs response now includes membership role
Feature flag or rollout method: not applicable locally; no production rollout. Live provider boundary uses only deterministic local fake provider; billing enforcement activates only when all three BILLING_* variables are configured. Any external pilot requires separate LI10 approval
Analytics events and success metrics: not applicable locally; outcomes/receipts are durable product records rather than analytics events. Production analytics event schema remains not applicable until a separate release
Logs, metrics, dashboards, and alerts: local API structured request logs and existing Growth structured logging cover route outcomes; no new production dashboard or alert was added. Local fake provider has no external calls
User, API, internal, and operational documentation: updated products/growth/docs/internal/architecture/phase5-marketing-api-map.md and products/growth/docs/internal/access-control.md; release constraints and P5L12 evidence packet recorded in the Linear Phase 5 plan; public docs unchanged until an approved release
Validation evidence: local real-stack Playwright 4/4 passed via test/e2e/phase5-stack.sh run against 110 migrations and disposable PostgreSQL; Growth API typecheck and marketing-phase5.test.ts passed; Agency marketing-unavailable.test.ts passed; frontend typecheck, 163 unit tests, Phase 5 mocked browser specs, full browser suite, build and boundary checks recorded in the Linear evidence packet
Rollback or disable plan: local-only rollback by reverting the code commit(s) and dropping the additive Phase 5 tables via the migration's down SQL on the disposable local database; no external state exists. Production rollback is not authorized or tested; if a future approved release applies the additive migration, disable new marketing routes/UI first, preserve durable receipts, and use the migration rollback only after confirming no required records remain
Post-release review date: not applicable until a separate production release or local pilot is approved; QA05 and LI10 remain open
```
