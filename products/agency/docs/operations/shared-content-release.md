# Shared content management release record

**Change:** Shared marketing content across Agency and Growth: shared contracts and Content Studio,
Agency content management, Growth migration, provider extraction, `services/channels`, repurposing,
agency-wide content queue, delivery exports and insight reporting.
**Owner:** iamenochchirima
**Date:** 6 December 2026
**Risk:** High. Adds shared packages and a new service, a new Agency migration, provider OAuth and
publishing paths, and cross-product content contracts.
**Branch:** `feat/shared-content-management`

## Milestones

| Milestone | Commit | State |
| --- | --- | --- |
| M0 shared UI and studio boundary | `6c7b04430` | complete |
| M1 contracts and Content Studio | `4e7d2654c` | complete |
| M2 Agency content management | `cf3fca80c` | complete |
| M3 Growth content migration | `208421b2b` | complete |
| M4a provider extraction | `4d47927af` | complete |
| M4b channels service | `bac3eeffd` | complete |
| M4c Agency/Growth channels cutover | `08c93ee20` | complete |
| M5 repurposing, queue, delivery and metrics | `d64bbba80`, `ebdad3ae2` | complete |

Merging to `main` and production deployment are excluded until separately authorized.

## Affected services and surfaces

- `packages/contracts` — content schemas, DTOs, platform constraints and channels service contracts.
- `packages/ui` — shared Content Studio, calendar, feed, composer, previews, media, templates and
  repurpose dialog.
- `packages/channel-providers` — stateless provider OAuth, publishing and insights adapters.
- `packages/server-support` — channels authority and HTTP client.
- `services/channels` — provider apps, OAuth connections, token encryption, publishing, webhooks
  and insights.
- `products/agency/api` and `products/agency/web` — Agency Content section, agency content queue,
  repurpose, delivery exports and campaign metrics.
- `products/growth/api` and `products/growth/web` — Growth Content Studio and channels cutover.
- Agency and Growth PostgreSQL schemas, plus the independent channels database.

## Schema and migration order

1. Apply `services/channels/migrations/001_channels.sql`.
2. Apply `services/channels/migrations/002_app_tenant.sql`.
3. Apply `products/agency/api/migrations/20261206120000_shared_content_management.sql`.

The Agency migration is additive. It adds content columns and the ordered deliverable-asset
junction. Existing deliverables, versions, comments and approvals remain; backfill is not required.
Growth uses existing social tables and metadata projections.

## Configuration

- `CHANNELS_SERVICE_URL`, `CHANNELS_SERVICE_SECRET`, `CHANNELS_WEBHOOK_SECRET` on Agency and Growth.
- `CHANNELS_DATABASE_URL`, `CHANNELS_INTERNAL_SECRET`, `CHANNELS_ENCRYPTION_KEY`,
  `CHANNELS_PUBLIC_URL` and provider app credentials on `services/channels`.
- Optional `CONTENT_DELIVERY_WEBHOOK_URL` and `CONTENT_DELIVERY_WEBHOOK_SECRET` on Agency.

Without channels configuration, content drafting and approvals still work. Social connect and
publish controls are hidden or return a clear unavailable error.

## Analytics, logs and reporting

- Engagement mutations continue to write bounded `audit_logs` entries.
- Repurpose and delivery events are audited; delivery logs exclude message bodies and credentials.
- Channels insights write aggregate rows to `workspace_campaign_metrics` with source `integration`.
- Growth keeps its existing social insight observations and analytics path.
- No content body, token or delivery secret is added to structured logs.

## Verification

- `pnpm build:shared`, `pnpm build:channels`, `pnpm build:agency`, `pnpm build:growth` — pass.
- `pnpm test:shared` — pass (61 server-support, 6 channel-provider, 42 shared UI).
- `pnpm verify:boundaries` — pass, 3124 files.
- `pnpm test:agency` with disposable PostgreSQL — 35 passed, 4 skipped.
- `pnpm test:growth` — 215 passed, 99 skipped.
- `pnpm test:channels` with disposable PostgreSQL — 9 passed.
- `pnpm --filter tenant-portal typecheck` — pass.
- `pnpm --filter client typecheck` — pass.
- `pnpm --filter tenant-portal lint` — pass.
- `pnpm --filter client test:frontend` — 52 passed.
- Local browser: `/app/content`, `/clients/:id/content`, repurpose to a linked draft, email delivery
  panel, download `email-delivery.json`, and delivery-hook fallback message all verified.

## Rollback

- Revert the application artifacts to the previous commit.
- Disable the Agency and Growth channels configuration to return to local Growth provider behavior.
- Leave additive content and channels tables in place; the previous builds do not read them.
- Do not delete deliverables, approvals, published posts, provider connections or insight records
  as part of rollback.

## Known exclusions

- Live provider OAuth, publishing and insights were verified with provider fixtures and sandbox
  adapters, not production provider apps.
- Production deployment is excluded.
- Merging `feat/shared-content-management` to `main` requires separate owner authorization.
