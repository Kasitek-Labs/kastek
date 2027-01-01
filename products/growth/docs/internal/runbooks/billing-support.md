---
title: Billing Support
---

# Billing Support

> **Moved:** subscription billing support is owned by the central billing service.

Use the billing service admin API and database:

- `/admin/catalog`, `/admin/plans/:planKey`, and plan-version publish/retire
- `/admin/accounts` and `/admin/tenants/:product/:tenantId`
- `/admin/tenants/:product/:tenantId/credits` (AI usage balance)
- `/admin/reconciliation-issues`
- `/admin/notifications` (pending, sent and failed customer notices) and
  `/admin/notifications/:id/retry` (clears the worker claim and resets attempts; provider
  idempotency key suppresses duplicate delivery only when the configured provider honors it)

Payment-method updates use the Paystack hosted subscription management link through
`POST /internal/subscriptions/:id/manage-link`; no notification is emitted because Paystack does
not provide a verified payment-method-update event in this release. The
`payment_method_updated` template remains untriggered.
- `/admin/audit`

Identify the billing account, tenant link, checkout reference, subscription, and provider
identifiers. Check the latest checkout, invoice, AI usage ledger, webhook, and reconciliation issue
before changing state.

Do not edit subscription state directly. Correct a provider mismatch through reconciliation or a
verified provider event. Full refunds revoke unspent plan AI usage; partial refunds remain a
reconciliation issue.

The canonical reference is the [central billing architecture](../architecture/central-billing.md).
