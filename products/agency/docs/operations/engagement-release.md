# Engagement workflow release record

**Change:** Agency engagement workflow — client brief, campaigns, deliverables, approvals, assets, reporting and notifications.
**Owner:** iamenochchirima
**Date:** 5 December 2026
**Risk:** High. New schema, new authorization paths, client-facing approval flow and a shared workspace/agency session switch.

## Affected services and surfaces

- `products/agency/api` — new migration and engagement controllers.
- `products/agency/web` — agency overview, client hub, workspace brief, campaigns, work, assets, approvals, reports and notifications.
- `products/agency/api-client` — typed engagement hooks.
- Agency PostgreSQL schema.
- Agency console, client workspace and customer portal navigation.

The customer portal (`/client`) remains customer-scoped. It is not the agency approval surface.

## Version and schema

- Platform release version: not assigned.
- Migration: `20261205120000_engagement_workflow.sql`.
- The migration is additive. No existing column or table is replaced.
- Asset bytes are limited to 2 MB. They use the configured Agency object store when present, with a PostgreSQL byte fallback for local development.

## Rollout

No production rollout has been performed and no production deployment is approved by this record.

For a future production release:

1. Apply the additive migration before the new web build.
2. Deploy the API and web artifacts from the same commit.
3. Enable the engagement navigation for a single agency first.
4. Verify client invite acceptance, workspace mode, campaign creation, deliverable submission, approval and reporting.
5. Expand to the remaining active agencies.

Use `TENANT_ENGAGEMENT_UI_ENABLED=false` to hide the engagement navigation and routes before rollout. `TENANT_ENGAGEMENT_UI_AGENCIES` limits the UI to an agency slug allowlist; add the first agency, verify it, then expand the list.

## Analytics and logs

- Each engagement mutation writes an `audit_logs` row under the workspace with actor, action, entity and bounded metadata.
- The API records request, route, status and correlation ID through the existing structured logging.
- No new Analytics contract events are registered in this slice. A production release should add event contracts for client created, brief saved, campaign created, deliverable submitted, approved, changes requested, published and report viewed.
- Logs must not contain deliverable content, comment bodies or asset bytes.

## Documentation

- `products/agency/README.md`
- `products/agency/docs/architecture/engagement-workflow.md`
- Linear plan: [Agency engagement UI — implementation plan](https://linear.app/kasitek/document/agency-engagement-ui-implementation-plan-a5a2dd87ced4)

## Validation

- API: `pnpm --dir products/agency/api test` — 33 passed, 4 skipped.
- Playwright: `pnpm --dir products/agency/web test:e2e` — 1 passed. Covers agency signup, verification, client creation and invite, client setup, Agency Client Hub content flow, Client Portal approvals, publish, report and flag-off navigation/route behavior.
- Web lint: `pnpm --dir products/agency/web lint` — pass.
- Web build: `pnpm --dir products/agency/web build` — pass.
- Boundaries: `pnpm verify:boundaries` — pass.
- Browser and Playwright: agency signup, email verification, client creation and invite, client setup, Client Portal approval, Agency Client Hub brief, campaign activation, deliverable internal review, client approval, publish, report, version comparison and agency overview. The customer portal creation flow is not covered by the current E2E after the Client Portal v1 cut.

## Rollback

- Revert the API and web artifacts to the previous release.
- Leave the additive engagement tables in place; they are not read by the previous build.
- Revoke any workspace or agency sessions created during the failed release if required.
- Do not delete customer or deliverable data as part of rollback.

## Post-release review

Seven days after a production rollout: review approval turnaround, failed uploads, notification delivery, permission denials and any workspace/agency session confusion. Record follow-up work before closing the release.
