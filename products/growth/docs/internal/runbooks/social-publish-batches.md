---
title: Social publish batches
owner: platform-integrations
last_reviewed: 2027-01-01
---

# Social publish batches

## Admission

The batch admission endpoint is the only batch effect boundary. It recomputes the Core preflight
against the draft, verifies the approval snapshot when an Agent starts the batch, and requires an
idempotency key. A blocked target prevents all provider jobs from being queued. Do not manually
queue individual jobs to bypass a blocked preflight.

## Status handling

Use the batch status endpoint or canonical operation
`content.posts.publish_batch.status`. Treat the aggregate and target states as the
source of truth:

- `SUCCEEDED`: every target has a confirmed provider result.
- `PARTIAL`: at least one target is confirmed and another failed or is blocked.
- `PROCESSING`: at least one target is queued or being reconciled.
- `BLOCKED`: preflight prevented provider effects.
- `FAILED`: no target is confirmed and the attempted targets failed.
- `UNKNOWN`: a provider may have accepted the request but Core did not receive confirmation.

Admission returns a durable batch identity; it is not a confirmed publication. The client or
agent reads that batch explicitly until it reaches a confirmed, partial or unknown outcome.
Growth owns the provider queue and receipts. Shared Agents uses Restate for execution; there is
no retained Temporal workflow or guaranteed automatic originating-channel notification.
Inspect `content.publish_batch.status_refreshed`, the per-job records and the batch directly.

Interrupted `PROCESSING` jobs become `UNKNOWN` through bounded recovery. Recovery never blindly
requeues a potentially completed provider request. Missing IDs, unreadable confirmations and
lost network responses are also indeterminate. A later authoritative provider result can
reconcile the batch; absent evidence, retain `UNKNOWN` and investigate the provider record.

Do not retry an `UNKNOWN` target. First reconcile it with the provider and record a confirmed
external ID or a provider-confirmed failure. Never retry a target whose job is `PUBLISHED`.
The legacy per-job retry and run-now actions enforce the same rule; a provider-confirmed failure
clears the indeterminate marker before it becomes retryable.

For confirmed failures, use `content.posts.publish_batch.retry` after a new approval,
or `POST /api/social/publish-batches/{batchId}/retry` from the authorized web surface. The retry
operation reuses the original target set, leaves published targets untouched, and requeues only
confirmed failed jobs. If no retryable target remains, the request is rejected instead of creating
a duplicate attempt.

Provider authentication failures are reported as reconnect-required target results. TikTok's
direct-post consent is carried by an approved multi-destination batch; single-destination publishing
still requires its explicit `tiktokConsent` metadata. This prevents an approved batch from failing
after admission solely because the provider adapter lost the batch's approval context.

## Billing and scheduled worker admission

Before any scheduled provider call, the social publishing worker rechecks the current signed
`feature.content.publish` capability and atomically reserves one unit of the `social_publishes`
monthly count through Billing, including for ordinary jobs with no delegated agent authority.
Delegated jobs still require their independent reviewed authority, membership, credential scope
and rollout flags. A paid feature remains allowed during the seven-day payment-failure `grace`
state, but `read_only` and `none` deny provider work and credit, cap and usage limits still
apply. A revoked plan or exhausted count fails the job without calling the provider.

The worker writes local publication success and the idempotent `social_publishes` count commit
outbox row in one database transaction. The usage forwarder commits the Billing count reservation
rather than recording a second usage event. If that commit fails after the provider confirmed the
post, the job becomes `UNKNOWN` with an explicit `_kasitek_publish_ambiguity` record and saved
provider ID; the count hold stays pending for reconciliation. The worker reconciles that
provider-confirmed record without calling the provider again; it never auto-repeats the
publication. Replaying a published job leaves the single usage intent unchanged. Definitive
provider failure releases the count hold, and a later retry reserves a new attempt key while
keeping the same business usage key. Campaign recipient sends use the same reservation, state and
outbox commit pattern for `campaign_recipients`, and a local commit failure after provider
acceptance is marked `provider_outcome_unknown` rather than requeued for duplicate delivery.

The Billing admission checks committed usage plus pending holds under a shared lock for the
capability's current reset period. Fresh months start from zero, while a delayed confirmation
records usage in the period it reserved.

## Observability and rollback

Search Core logs for `content.publish_batch.preflight`,
`content.publish_batch.admitted`, `content.publish_batch.idempotent_replay`, and
`content.publish_batch.retry_admitted`, and `content.publish_batch.status_refreshed`. These events include organization, post or batch ID,
counts, and bounded status fields; they must not include content, media URLs, tokens, or provider
payloads.

To disable the feature, stop granting or admitting the batch capability for new requests. Leave
existing batches in the worker/status path so confirmed, partial, and unknown results can be
reconciled. Keep the single-destination compatibility path available unless the incident affects
the provider adapter itself.

Agent effects can be disabled with `GROWTH_AGENT_EFFECTS_ENABLED=false`; the worker checks this
before a delegated job reaches a provider. Access can additionally be disabled with
`GROWTH_AGENT_ACCESS_ENABLED=false`. Revoked grants and changed account identities also block
unclaimed delegated work. Routine token refresh preserves the admitted account identity.
Keep receipts and use status/reconciliation when disabling admission. See
[agent access operations](../operations/growth-agent-access.md).

## Release record

| Field | Decision |
| --- | --- |
| Change | Recheck scheduled social publishing capability before provider I/O, keep paid features during grace, atomically reserve monthly counts through central Billing, commit publication state with a durable count commit outbox intent, and reconcile provider-confirmed ambiguity without repeating provider calls. Campaign recipient sends use the same reservation and transaction pattern. |
| Owner | Growth engineering |
| Risk | Standard; financial usage recording and entitlement enforcement. |
| Affected services and user surfaces | Growth API social publishing worker, WhatsApp campaign worker, Growth billing guards and shared worker admission. No UI change. |
| Platform release version or release ID | Not applicable locally; identify by commit and tested artifact during an authorized release. |
| API/schema/migration changes | Billing migration `013_monthly_count_admission.sql` adds `billing.count_reservations` and `/internal/counts/reserve`, `/commit`, and `/release`. Existing `SocialPublishJob.metadata`, `BillingUsageOutbox`, and `WhatsappCampaignRecipient.errorCode` hold ambiguity and usage state. |
| Feature flag or rollout method | Existing `GROWTH_AGENT_ACCESS_ENABLED`, `GROWTH_AGENT_EFFECTS_ENABLED` and central billing configuration. |
| Analytics events and success metrics | No new analytics events; existing worker completion/failure logs and billing usage outbox. |
| Logs, metrics, dashboards, and alerts | Existing structured worker logs; ambiguity and reconciliation failures log operation/job identifiers without content, tokens or provider payloads. |
| User, API, internal, and operational documentation | This runbook, [workspace access and billing](../access-control.md), [central billing](../architecture/central-billing.md), and [credit billing coverage](../architecture/credit-billing-coverage.md). |
| Validation evidence | Focused Node 24 PostgreSQL tests for revoked-plan zero provider calls, grace and paid-plan allowance, atomic publication/usage rollback, provider-confirmed reconciliation without a second provider call, replay idempotency, definitive failure release and retry attempt keys, campaign worker usage, and Growth typecheck/build; Billing Node 24 PostgreSQL count admission concurrency, reset, duplicate, denial and web-search mapping tests. |
| Rollback or disable plan | Revert the commit and redeploy the prior Growth artifact. Existing `UNKNOWN` jobs remain blocked from blind retry; do not delete usage outbox rows or requeue confirmed publishes during rollback. |
| Post-release review date | Owner-scheduled after release; verify delayed usage and ambiguity reconciliation. |
