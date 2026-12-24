---
title: Usage and entitlements
description: Manage a Nexus workspace plan, AI credits, managed usage and invoices.
---

# Usage and entitlements

The **Billing & usage** page shows the workspace plan, AI credit wallet, monthly managed usage, invoices and credit activity.

## What the page shows

**Plan**

- Current plan name, billing status and renewal or cancellation date.
- Whether paid AI models and managed web search are included.
- Available higher plans with monthly ZAR prices and included credits.
- Owner/admin actions to upgrade or switch plans and cancel or reactivate the subscription.

**AI wallet**

- **Available**: total credits remaining after active reservations.
- **Included**: monthly plan credits and one-time starter credits. These are used first and may expire.
- **Top-up**: purchased credit packs. These do not expire and are used after included credits.
- **Reserved**: credits temporarily held for in-flight model or search calls.

**Usage this month**

- **AI models**: managed model usage settled from the wallet.
- **Web search**: managed web search usage settled from the wallet.
- **Total**: combined settled credit usage for the month.

**Invoices and credit ledger**

- Paid ZAR invoices with VAT breakdown and line items.
- Recent credit grants, usage debits, adjustments and expiries with running balance.

## Plans and credits

- **Free**: `$0` OpenRouter free models plus a one-time starter credit grant for selected fast paid models. When the credit runs out, free models remain available and paid models stop.
- **Paid plans**: unlock the paid model catalogue, managed web search and a monthly included credit allowance.
- **Top-up packs**: one-time ZAR purchases that add non-expiring credits to the workspace wallet.

Credits are denominated in USD and managed prices include the platform markup in the price shown on model pickers. A failed or cancelled model or search request releases its reservation. When a paid or starter-credit model cannot be used because of balance or plan limits, the response is HTTP `402` (`INSUFFICIENT_CREDITS` or `PLAN_REQUIRED`) and chat offers a direct link to buy credits or upgrade.

## Buy credits or change plan

1. Open **Billing & usage** from the account menu or **Settings**.
2. Use **Buy credits** to choose a top-up pack, or choose **Upgrade** on a paid plan.
3. Complete payment in Paystack (ZAR).
4. Paystack returns to **Billing & usage**, where Nexus verifies the payment, shows the result and refreshes the wallet. If verification does not finish immediately, refresh the page.

Only workspace owners and admins can start checkouts, verify payments or cancel/reactivate a subscription. Other members can view the page.

## Bring your own provider keys

Provider connections configured on an Agent Server use the customer's own API keys and do not debit the Nexus AI wallet. Nexus Default managed models and managed web search use the workspace wallet. Both can be used side by side in the same workspace.

## Common questions

**No usage recorded yet.** No managed model or web search calls have settled in the current month.

**Wallet shows Reserve or Top-up only.** Included monthly or starter credits were used up first; purchased top-up credits remain.

**Billing not configured.** Nexus is not connected to the central billing service. Free models remain available, but plans, credits, top-ups and managed web search are unavailable.

**Plan shows None.** The billing service has not returned an entitlement snapshot for this workspace yet.

**Usage does not match the model provider dashboard.** Nexus settles managed calls only; calls made with your own provider keys are not included.

For the billing platform overview, see [Platform billing and plans](/platform/billing/).
