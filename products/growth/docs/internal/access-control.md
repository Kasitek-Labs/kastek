---
title: Workspace access and billing
last_reviewed: 2027-01-01
owner: engineering
---

# Workspace access and billing

Growth access is derived from a signed entitlement snapshot issued by the central billing
service. Growth does not keep a local plan catalog, subscription table, AI usage ledger, or
entitlement table.

## Product boundary

- `services/billing/` owns billing accounts, plans, prices, subscriptions, invoices, AI usage,
  usage, Paystack, and reconciliation.
- Growth owns the meaning of its capability keys, its product permissions, and the code paths
  that enforce them.
- Growth links an organization to a billing account through the billing service's
  `(product='growth', tenant_id=<orgId>)` link.

See the [central billing architecture](./architecture/central-billing.md) and
[billing support runbook](./runbooks/billing-support.md).

## Capability registry

Growth's canonical registry is `api/src/services/billing.ts`:

- `feature.agents.manage`
- `feature.analytics.view`
- `feature.campaigns.manage`
- `feature.campaigns.send`
- `feature.bookings.access`
- `feature.contacts.access`
- `feature.content.manage`
- `feature.content.publish`
- `feature.inbox.access`
- `feature.templates.manage`

A backend operation calls `requireCapability`. The signed snapshot answers whether the current
plan includes the key. Frontend navigation reads the same snapshot through the billing summary;
it is guidance, not authorization.

During the seven-day payment-failure `grace` state, paid features remain usable while credits,
caps and usage/resource limits are still enforced. `read_only` denies write capabilities and
mutation methods on read-access keys: inbox and contacts keep GET/HEAD reads while POST, PATCH,
PUT and DELETE are denied by the route capability guard. `none` denies access entirely.
Scheduled social publication and campaign workers force a fresh capability check before
provider I/O even when a job has no delegated agent authority.

## Meters

Growth meters are `agent_deployments`, `campaign_recipients`, `social_publishes`, and
`public_api_requests`. Plan limits use `limit.<meter>`. Growth writes usage to
`BillingUsageOutbox`; the `billing-usage-forwarder` worker sends it to central billing.
Successful social publication state and its `social_publishes` usage intent commit in one
database transaction; the same applies to accepted campaign recipient sends and
`campaign_recipients`. A confirmed provider publish whose local commit fails becomes an explicit
ambiguous `UNKNOWN` job with the provider ID stored for reconciliation instead of a blind retry.

## Marketing workspace roles and billing gates

Phase 5 marketing routes use the Growth organisation membership role:

- `OWNER` and `ADMIN` may edit, approve reviews, manage campaign lifecycle, schedule, dispatch, retry, reconcile and delete planning campaigns.
- `MEMBER` may edit campaign briefs, content drafts, links and contacts, but review decisions, lifecycle, schedule, dispatch, retry, reconcile and delete require owner/admin.
- Removed members and sessions without an active organisation membership are denied. Cross-organisation resource IDs are not found (`404`), and campaign/client mismatches for linked or copied content are rejected (`409`).
- Unknown roles are denied marketing writes in the service layer. The real Growth database enum is `OrgRole` (`OWNER`, `ADMIN`, `MEMBER`); reviewer/read-only/over-limit denial behavior is exercised with isolated service/fixture tests and mocked UI tests because those roles are not stored in the real Growth enum.
- Draft saves cannot change authoritative review status. Review records bind to creative snapshot hashes and destinations; creative changes invalidate open approvals and hold affected schedules before dispatch.
- When billing enforcement is configured (`BILLING_SERVICE_URL`, `BILLING_SERVICE_SECRET`, `BILLING_SNAPSHOT_SECRET`), marketing writes require `feature.content.manage`, manage/approve/schedule/lifecycle actions also require `feature.content.publish`, and occurrence dispatch requires available `social_publishes` meter capacity. Billing failures deny the action before any provider boundary call.
- Agency does not inherit Growth marketing capabilities. Agency marketing paths return explicit `501 capability_unavailable` and the shared dashboard renders an unavailable state without calling Growth.

## Resolution order

The billing service merges active plan entitlements and account grants. Boolean access is ORed;
numeric limits use the largest active value. Growth caches the signed snapshot for at most 60
seconds and invalidates it after checkout, subscription actions, and usage writes.

## Adding paid access

1. Add a stable capability constant in Growth's registry.
2. Guard the backend operation with `requireCapability`.
3. Add the capability to the relevant plan in central billing.
4. Expose the same key to frontend controls when useful.
5. Add a meter only when usage is limited or billable.
6. Test both allowed and denied backend paths.

Do not infer access from a plan name, a browser payment return, or a local database row.
