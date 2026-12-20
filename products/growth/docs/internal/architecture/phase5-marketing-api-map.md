---
title: Phase 5 Marketing API Map (LI01)
owner: engineering
last_reviewed: 2026-12-20
---

# Phase 5 Marketing API Map (LI01)

This reference maps canonical data ownership, live HTTP endpoints, and the LI02
`SocialPostVariant` migration plan across Growth, Agency, the shared Channels
service, and the `kasitek-frontend` dashboard package.

Demo and Lab flows inside `kasitek-frontend` remain isolated from live APIs.
Real external pilot execution and production rollout (LI10) require separate,
explicit owner approval.

## Canonical data ownership

| Layer | Owns | Isolation boundary |
| --- | --- | --- |
| `products/growth/database` | Prisma schema (`schema.prisma`) and SQL migrations for Growth: `SocialChannelConnection`, `SocialOAuthAuthorization`, `SocialDataDeletionRequest`, `SocialWebhookEvent`, `SocialPost`, `SocialPostVariant`, `SocialPublishJob`, `SocialPublishBatch`, `SocialPublishBatchItem`, `SocialPostMedia`, `SocialPostVariantMedia`, `SocialPostInsightObservation`, `SocialPostInsightSyncState`, `ContentMediaAsset`, `ContentMediaRendition`, `ContentMediaLibraryMutation`, `ContentTemplate`, `ContentTemplateMedia`, `ContentTemplateMutation`, `GrowthMediaTransfer`, `WhatsappConnection`, `WhatsappContact`, `WhatsappContactListMembership`, `WhatsappTemplate`, `WhatsappCampaign`, `WhatsappCampaignRecipient`, `WhatsappSendEvent`. | Growth database only. Agency and Channels never read Growth tables directly. |
| `products/growth/api` | Human REST routes under `/api/*` (canonical path registry in `src/routes/paths.ts`, domain-grouped registrars in `src/routes/index.ts`), public/agent operation routes under `/v1/*` and `/mcp`, internal agent/operations routes under `/internal/*`, media staging (`GrowthMediaTransfer`), billing capability checks, and operation review gating (`/api/operations/reviews/*`, `/v1/operation-reviews/*`). | Authenticates workspace sessions, scoped API keys, OAuth MCP principals, or signed internal agent callers. |
| `products/agency/api` | Tenant/partner/client auth, client workspaces, partner businesses, leads, conversations, client portal reads, email sending settings, billing/usage summaries, analytics gateway, and agent/admin operations. Registrar groups live in `src/routes.ts`. | Separate database and sessions. Does **not** currently expose live social content, media upload, publishing, or WhatsApp marketing endpoints. |
| `services/channels` | Shared social provider runtime with its own PostgreSQL schema (`channels.*`): `provider_apps`, `connections`, `oauth_states`, `publish_batches`, `publish_jobs`, `post_insights`, `webhook_events`, `request_nonces`. Owns encrypted provider tokens, BYOA app overrides (including partner-scoped `appTenantId`), OAuth state exchange, publish job execution, provider webhooks, and insight syncs. | Scoped by `(product, tenant_id)` and signed `x-kasitek-channels-authority`. Growth and Agency never read `channels.*` directly. |
| `kasitek-frontend` (`packages/dashboard/src/shared`) | Dashboard UI, centralized typed API client (`src/shared/api/{routes,http,index}.ts` and `src/shared/api/domains/{auth,connections,inbox,marketing,agency}.ts`), and marketing simulation modules (`src/shared/marketing/` using workspace-scoped browser state and fixtures). | Boundary checks forbid raw `fetch()` calls and hardcoded `/api/` literals outside `src/shared/api/`. Demo/Lab mode keeps live API transport hard-blocked via `setLiveApiMode(false)` and `__KASITEK_DEMO_LAB__`. |

## Endpoint inventory

### Connections and OAuth

| Domain | Growth (`products/growth/api`) | Agency (`products/agency/api`) | Channels (`services/channels`) |
| --- | --- | --- | --- |
| Workspace connections | `GET /api/connections`, `PATCH /api/connections/:id/status`, `GET /api/connections/:id/access`, `GET /api/connections/:id/access/request`, `GET /v1/content/accounts` | Gap: no live channel connection endpoints | `GET /internal/connections`, `GET /internal/connections/:id`, `POST /internal/connections`, `POST /internal/connections/:id/disconnect`, `GET /internal/connections/:id/meta-pages`, `POST /internal/connections/:id/linkedin-page`, `GET /internal/connections/:id/tiktok-creator-info` |
| BYOA provider apps | Not exposed on Growth REST | Gap: no BYOA provider-app endpoints | `GET /internal/provider-apps`, `PUT /internal/provider-apps`, `DELETE /internal/provider-apps/:provider` |
| Social channel records | `GET /api/social/channels`, `POST /api/social/channels`, `PATCH /api/social/channels/:id`, `DELETE /api/social/channels/:id`, `POST /api/social/channels/:id/identity`, `GET /api/social/channels/:id/tiktok-creator-info` | Gap: no social channel endpoints | Backed by `/internal/connections*` above |
| Social OAuth flows | `GET /api/social/oauth/{instagram,linkedin,meta,threads,tiktok,x}/{start,callback,complete}`, `GET /api/social/oauth/bluesky/{start,callback,client-metadata,readiness}`, `POST /api/social/oauth/threads/{uninstall,data-deletion}`, `GET /api/social/oauth/threads/data-deletion/status/:confirmation_code` | Gap: no social OAuth endpoints | `POST /internal/oauth/start`, `POST /internal/oauth/callback` |
| Email OAuth & connections | `GET /api/email/providers`, `GET /api/email/connections`, `POST /api/email/connections/:id/sync`, `GET /api/email/oauth/:provider/{start,callback}` | `GET /api/workspace/email-sending` (read-only settings only) | Not applicable (email is outside `services/channels`) |
| WhatsApp connections | `GET /api/whatsapp/connections`, `POST /api/whatsapp/connections`, `GET /api/whatsapp/connections/:id/health`, `POST /api/whatsapp/connections/:id/refresh`, `POST /api/whatsapp/connections/:id/token`, `POST /api/whatsapp/onboarding/complete` | Gap: no WhatsApp connection endpoints | Not applicable (WhatsApp Cloud API is owned directly by Growth) |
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
| Variants | Embedded in `GET/POST/PATCH /api/social/posts*` payloads (`variants[]` in `social-post-response.ts`); no standalone `/variants` sub-resource yet. Currently keyed by `(postId, platform)`. | Gap: no variant endpoints | Passed per publish target in `POST /internal/publish/targets` and `POST /internal/publish/batches` |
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
| Approvals / reviews | `GET /api/operations/reviews/:id`, `POST /api/operations/reviews/:id/decision`, `GET /v1/operation-reviews/:id`, `POST /api/agents/reviews/:reviewId/decision`, `GET /api/agents/tasks/:taskId/reviews`, `PATCH /api/agents/tasks/:taskId/reviews/:reviewId`, `POST /api/agents/tasks/:taskId/reviews/:reviewId/decision`, `POST /api/admin/customers/:customerId/operations/:operationId/approve`, `POST /api/admin/operations/webhooks/replays/:commandId/approve` | Gap: no editorial/content review endpoints. Client-side editorial multi-stage review exists only in `kasitek-frontend` simulation (`review-engine.ts`). | Not applicable (approval happens before publish admission) |
| Eligibility / preflight | `GET /api/social/posts/:id/publish-batch/preflight`, `POST /api/whatsapp/campaigns/preflight`, `GET /api/connections/:id/access`, billing capability gates (`feature.content.manage`, `feature.content.publish`, `feature.campaigns.manage`, `feature.campaigns.send`, `feature.templates.manage`, `feature.analytics.view`), `content.actions.preview` | Gap: no live marketing preflight or channel eligibility endpoints | `POST /internal/publish/preflight` |
| Cancellation | `PATCH /api/social/publish-jobs/:id` (`action: "cancel"`), `PATCH /api/whatsapp/campaigns/:id` (`action: "cancel"`), `POST /api/agents/tasks/:taskId/cancel`, `content.jobs.cancel`, `content.posts.unschedule` | Gap: no content/campaign cancellation endpoints | `POST /internal/publish/jobs/:id/action` |
| Receipts / idempotency | Durable batch records (`SocialPublishBatch`, `SocialPublishBatchItem`), media/template mutation receipts (`ContentMediaLibraryMutation`, `ContentTemplateMutation`), `Idempotency-Key` on `POST /api/social/posts` and `POST /v1/operations/:operation`, admin customer operation receipts (`POST /api/admin/customers/:customerId/operations`) | Gap: no marketing publish receipt endpoints (only admin customer operation reads `GET /api/admin/customers/:customerId/operations/:operationId`) | `channels.request_nonces` for request replay protection and `channels.publish_batches` / `channels.publish_jobs` for execution status |
| Attribution | Gap: no dedicated live attribution endpoint exists in Growth, Agency, or Channels. Linked outcomes and attribution metrics currently live only as browser-side models in `kasitek-frontend/packages/dashboard/src/shared/marketing/` (`linked-outcomes.ts`, `outcomes.ts`, `metrics.ts`). | Gap: no attribution endpoints | Not applicable |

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

- **Demo/Lab isolation:** `kasitek-frontend` simulation/Lab workspaces must not
  call live Growth, Agency, or Channels endpoints.
- **LI10 approval gate:** Running a real external publishing pilot or deploying
  Phase 5 changes to production requires separate, explicit owner approval. This
  document does not authorize deployment, migrations, or external provider writes.

## Release record

```text
Change: LI01 Phase 5 marketing API map documentation and API route-organization refactor (paths.ts, routes/index.ts, Agency routes.ts)
Owner: engineering
Risk: low
Affected services and user surfaces: products/growth/api (internal route registration only, zero URL/method changes), products/agency/api (internal route registration grouping only), products/growth/docs/internal
Platform release version or release ID: not applicable (internal refactor and architecture reference; no production release cut)
API/schema/migration changes: not applicable (LI02 SQL in this document is a plan only and has not been applied)
Feature flag or rollout method: not applicable
Analytics events and success metrics: not applicable
Logs, metrics, dashboards, and alerts: not applicable
User, API, internal, and operational documentation: added products/growth/docs/internal/architecture/phase5-marketing-api-map.md
Validation evidence: @kasitek/growth-core typecheck, products/growth/api route-census.test.ts, node scripts/verify-internal-docs.mjs (exact results recorded in task report)
Rollback or disable plan: revert the route-index/paths/docs edits; no database or external state changes exist
Post-release review date: not applicable
```
