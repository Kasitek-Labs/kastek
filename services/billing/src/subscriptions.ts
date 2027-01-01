import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { BillingProduct } from "@kasitek-labs/contracts";
import type { BillingConfig } from "./config.js";
import { transaction } from "./db.js";
import {
  getActivePlanVersion,
  getPlanVersionById,
  resolveProviderPriceCode,
  type PlanVersionRow,
} from "./catalog.js";
import {
  grantCreditsTx,
  revokeUnspentPlanCredits,
  revokeUnspentPlanCreditsTx,
  revokeUnspentPurchaseCreditsTx,
} from "./credits.js";
import { getCreditPackByKey } from "./credit-packs.js";
import { createInvoiceTx, findInvoiceByCheckout, markInvoiceRefunded } from "./invoices.js";
import { addMonth, taxBreakdown } from "./money.js";
import { enqueueNotificationTx } from "./notifications.js";
import type { BillingProvider, ProviderEvent, VerifiedTransaction } from "./paystack.js";
import {
  bumpEntitlementRevision,
} from "./accounts.js";
import type { CheckoutRow, SubscriptionRow } from "./types.js";
import { CHECKOUT_COLUMNS, SUBSCRIPTION_COLUMNS } from "./types.js";
import {
  bad,
  conflict,
  HttpError,
  missing,
  jsonStringify,
  optionalWire,
  wire,
} from "./util.js";

export interface ActivationResult {
  kind: "subscription" | "credit_pack";
  subscriptionId: string | null;
  invoiceId: string;
  status: "completed";
  creditPackKey?: string | null;
  creditsGrantedMicroUsd?: string | null;
}

function planGross(plan: PlanVersionRow): bigint {
  return taxBreakdown(
    BigInt(plan.amount_minor),
    plan.tax_inclusive,
    plan.tax_rate_bps,
  ).totalMinor;
}

async function planNotificationDetails(
  db: Pool | PoolClient,
  planVersionId: string,
): Promise<{ name: string; totalMinor: string; currency: string } | null> {
  const result = await db.query<{
    name: string;
    amount_minor: string;
    currency: string;
    tax_inclusive: boolean;
    tax_rate_bps: number;
  }>(
    `SELECT p.name, v.amount_minor::text, v.currency, v.tax_inclusive, v.tax_rate_bps
       FROM billing.plan_versions v
       JOIN billing.plans p ON p.id=v.plan_id
      WHERE v.id=$1`,
    [planVersionId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    name: row.name,
    totalMinor: taxBreakdown(
      BigInt(row.amount_minor),
      row.tax_inclusive,
      row.tax_rate_bps,
    ).totalMinor.toString(),
    currency: row.currency,
  };
}

async function planNameByKey(
  db: Pool | PoolClient,
  planKey: string,
): Promise<string | null> {
  const result = await db.query<{ name: string }>(
    `SELECT p.name FROM billing.plans p WHERE p.key=$1 LIMIT 1`,
    [planKey],
  );
  return result.rows[0]?.name ?? null;
}

async function invoiceNotificationDetails(
  db: Pool | PoolClient,
  invoiceId: string,
): Promise<{ invoiceNumber: string; currency: string } | null> {
  const result = await db.query<{ invoice_number: string; currency: string }>(
    `SELECT invoice_number, currency FROM billing.invoices WHERE id=$1`,
    [invoiceId],
  );
  const row = result.rows[0];
  return row ? { invoiceNumber: row.invoice_number, currency: row.currency } : null;
}

const GRACE_PERIOD_DAYS = 7;
const DAY_MS = 86_400_000;

function graceDeadline(now = new Date()): Date {
  return new Date(now.getTime() + GRACE_PERIOD_DAYS * DAY_MS);
}

function isManagedProviderSubscription(
  subscription: Pick<SubscriptionRow, "provider" | "provider_subscription_id">,
): boolean {
  return (
    Boolean(subscription.provider_subscription_id) &&
    subscription.provider != null &&
    !subscription.provider_subscription_id!.startsWith(`${subscription.provider}-charge:`)
  );
}

// Serializes subscription lifecycle transitions per billing account. The lock
// is always taken before subscription, checkout, wallet and account row locks
// so checkout activation, plan assignment, renewal and expiry cannot race into
// two active subscriptions or cancel a conversion that just completed.
async function lockSubscriptionLifecycleTx(
  client: PoolClient,
  accountId: string,
): Promise<void> {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    `subscription-assign:${accountId}`,
  ]);
}

export async function currentSubscription(
  pool: Pool | PoolClient,
  accountId: string,
  product: BillingProduct,
  forUpdate = false,
): Promise<SubscriptionRow | null> {
  const result = await pool.query<SubscriptionRow>(
    `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
      WHERE billing_account_id=$1 AND product_key=$2
        AND status IN ('trialing','active','past_due','grace')
      ORDER BY created_at DESC LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    [accountId, product],
  );
  return result.rows[0] ?? null;
}

export async function activateCheckout(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  checkout: CheckoutRow,
  verification: VerifiedTransaction,
): Promise<ActivationResult> {
  if (!verification.successful) conflict("Payment was not successful");
  if (verification.reference !== checkout.reference)
    conflict("Payment reference did not match the checkout");
  const expectedAmount = BigInt(checkout.expected_amount_minor);
  if (
    verification.amountMinor == null ||
    verification.amountMinor !== expectedAmount ||
    verification.currency?.toUpperCase() !== checkout.expected_currency
  ) {
    await recordIssue(pool, {
      billingAccountId: checkout.billing_account_id,
      provider: provider.name,
      resourceType: "checkout",
      resourceId: checkout.reference,
      issueType: "amount_mismatch",
      details: {
        expectedAmountMinor: expectedAmount.toString(),
        receivedAmountMinor: optionalWire(verification.amountMinor),
        expectedCurrency: checkout.expected_currency,
        receivedCurrency: verification.currency,
      },
    });
    conflict("Payment amount or currency did not match the checkout");
  }

  if (checkout.kind === "credit_pack")
    return activateCreditPackCheckout(pool, config, provider, checkout, verification);

  if (!checkout.plan_version_id)
    conflict("Subscription checkout is missing its plan version");
  const plan = await getPlanVersionById(pool, checkout.plan_version_id);
  if (plan.product_key !== "kasitek")
    conflict("Checkout plan must belong to the unified kasitek product");

  const resolvedPriceCode = await resolveProviderPriceCode(
    pool,
    plan.id,
    provider.name,
    plan.currency,
  );
  let providerSubscriptionId = verification.subscriptionId;
  if (
    !providerSubscriptionId &&
    verification.customerId &&
    resolvedPriceCode
  ) {
    const unmatched = await pool.query<{ resource_id: string }>(
      `SELECT resource_id
         FROM billing.reconciliation_issues
        WHERE provider=$1
          AND resource_type='subscription'
          AND issue_type='unmatched_subscription_created'
          AND status='open'
          AND details->>'customerId'=$2
          AND details->>'planCode'=$3
        ORDER BY detected_at DESC
        LIMIT 1`,
      [provider.name, verification.customerId, resolvedPriceCode],
    );
    if (unmatched.rows[0]?.resource_id) {
      providerSubscriptionId = unmatched.rows[0].resource_id;
    }
  }
  if (
    !providerSubscriptionId &&
    verification.providerCustomerId &&
    resolvedPriceCode
  ) {
    try {
      providerSubscriptionId = await provider.resolveSubscriptionId({
        providerCustomerId: verification.providerCustomerId,
        planCode: resolvedPriceCode,
      });
    } catch {
      // The subscription-created webhook remains the fallback for the code.
    }
  }

  let periodStart = new Date();
  let periodEnd = addMonth(periodStart);
  if (providerSubscriptionId) {
    try {
      const providerSubscription = await provider.verifySubscription(
        providerSubscriptionId,
      );
      if (providerSubscription.currentPeriodStart)
        periodStart = providerSubscription.currentPeriodStart;
      if (providerSubscription.currentPeriodEnd)
        periodEnd = providerSubscription.currentPeriodEnd;
    } catch {
      // The webhook remains authoritative for the subscription period; the
      // locally calculated month is corrected by reconciliation.
    }
  }

  const activation = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, checkout.billing_account_id);
    const locked = await client.query<CheckoutRow>(
      `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts WHERE id=$1 FOR UPDATE`,
      [checkout.id],
    );
    if (!locked.rows[0]) missing("Checkout not found");
    const current = locked.rows[0];
    if (current.status === "completed") {
      const invoice = await findInvoiceByCheckout(client, current.id);
      if (invoice?.subscription_id)
        return {
          result: {
            kind: "subscription" as const,
            subscriptionId: invoice.subscription_id,
            invoiceId: invoice.id,
            status: "completed" as const,
          },
          canceledProviderSubscriptions: [],
        };
      const subscription = await currentSubscription(
        client,
        current.billing_account_id,
        current.product_key,
      );
      if (!subscription) conflict("Completed checkout has no subscription");
      return {
        result: {
          kind: "subscription" as const,
          subscriptionId: subscription.id,
          invoiceId: invoice?.id ?? "",
          status: "completed" as const,
        },
        canceledProviderSubscriptions: [],
      };
    }
    if (current.status !== "pending") conflict("Checkout is not pending");

    const previousProviderSubscriptions = await client.query<{
      provider_subscription_id: string | null;
    }>(
      `SELECT provider_subscription_id FROM billing.subscriptions
        WHERE billing_account_id=$1 AND product_key='kasitek'
          AND provider=$2 AND provider_subscription_id IS NOT NULL`,
      [current.billing_account_id, provider.name],
    );
    const canceled = await client.query<{
      id: string;
      provider_subscription_id: string | null;
    }>(
      `UPDATE billing.subscriptions
          SET status='canceled', canceled_at=now(), cancel_at_period_end=false,
              scheduled_plan_version_id=NULL, updated_at=now()
        WHERE billing_account_id=$1 AND product_key='kasitek'
          AND status IN ('trialing','active','past_due','grace')
        RETURNING id, provider_subscription_id`,
      [current.billing_account_id],
    );
    for (const previous of canceled.rows)
      await revokeUnspentPlanCreditsTx(
        client,
        current.billing_account_id,
        "kasitek",
        previous.id,
        "Plan changed",
      );
    const subscriptionId = `sub_${randomUUID()}`;
    await client.query(
      `INSERT INTO billing.subscriptions(
         id, billing_account_id, plan_version_id, product_key, status, provider,
         provider_customer_id, provider_subscription_id,
         current_period_start, current_period_end, cancel_at_period_end
       ) VALUES($1,$2,$3,$4,'active',$5,$6,$7,$8,$9,false)`,
      [
        subscriptionId,
        current.billing_account_id,
        current.plan_version_id,
        current.product_key,
        provider.name,
        verification.customerId,
        providerSubscriptionId ?? `${provider.name}-charge:${current.reference}`,
        periodStart,
        periodEnd,
      ],
    );
    if (providerSubscriptionId) {
      await client.query(
        `UPDATE billing.reconciliation_issues
            SET status='resolved',
                billing_account_id=$3,
                resolved_at=now(),
                updated_at=now()
          WHERE provider=$1
            AND resource_type='subscription'
            AND resource_id=$2
            AND issue_type='unmatched_subscription_created'
            AND status='open'`,
        [provider.name, providerSubscriptionId, current.billing_account_id],
      );
    }
    const invoice = await createInvoiceTx(
      client,
      {
        billingAccountId: current.billing_account_id,
        subscriptionId,
        checkoutId: current.id,
        plan,
        periodStart,
        periodEnd,
        provider: provider.name,
        providerInvoiceId: null,
        providerTransactionId: verification.providerTransactionId ?? current.reference,
        status: "paid",
        metadata: { checkoutReference: current.reference },
      },
      config,
    );
    await client.query(
      `UPDATE billing.checkouts
          SET status='completed', completed_at=now(), provider_transaction_id=$2,
              provider_response=COALESCE(provider_response,'{}'::jsonb) || $3::jsonb,
              updated_at=now()
        WHERE id=$1`,
      [
        current.id,
        verification.providerTransactionId,
        JSON.stringify({
          customerId: verification.customerId,
          subscriptionId: providerSubscriptionId,
          amountMinor: expectedAmount.toString(),
          currency: checkout.expected_currency,
        }),
      ],
    );
    await client.query(
      `INSERT INTO billing.provider_transactions(
         id, billing_account_id, provider, provider_transaction_id, reference,
         kind, status, amount_minor, currency, invoice_id, subscription_id, checkout_id, payload
       ) VALUES($1,$2,$3,$4,$5,'charge','succeeded',$6,$7,$8,$9,$10,$11)
       ON CONFLICT (provider, provider_transaction_id) DO NOTHING`,
      [
        `ptx_${randomUUID()}`,
        current.billing_account_id,
        provider.name,
        verification.providerTransactionId ?? current.reference,
        current.reference,
        expectedAmount.toString(),
        checkout.expected_currency,
        invoice.id,
        subscriptionId,
        current.id,
        JSON.stringify({ reference: current.reference }),
      ],
    );
    if (BigInt(plan.amount_minor) > 0n)
      await grantPlanCredits(
        client,
        current.billing_account_id,
        current.product_key,
        plan,
        subscriptionId,
        periodStart,
        periodEnd,
        `plan:${subscriptionId}:${periodStart.toISOString()}`,
      );
    if (verification.customerId) {
      const account = await client.query<{ provider_customer_id: string | null }>(
        `SELECT provider_customer_id FROM billing.accounts WHERE id=$1 FOR UPDATE`,
        [current.billing_account_id],
      );
      if (account.rows[0] && !account.rows[0].provider_customer_id) {
        await client.query(
          `UPDATE billing.accounts
              SET provider_customer_id=$2, updated_at=now() WHERE id=$1`,
          [current.billing_account_id, verification.customerId],
        );
      } else if (
        account.rows[0] &&
        account.rows[0].provider_customer_id !== verification.customerId
      ) {
        await client.query(
          `INSERT INTO billing.reconciliation_issues(
             id, fingerprint, billing_account_id, provider, resource_type,
             resource_id, issue_type, details
           ) VALUES($1,$2,$3,$4,'account',$3,'provider_customer_mismatch',$5)
           ON CONFLICT (fingerprint) DO UPDATE SET
             details=EXCLUDED.details, status='open', updated_at=now()`,
          [
            `rci_${randomUUID()}`,
            `${provider.name}:account:${current.billing_account_id}:provider_customer_mismatch`,
            current.billing_account_id,
            provider.name,
            JSON.stringify({
              existingCustomerId: account.rows[0].provider_customer_id,
              receivedCustomerId: verification.customerId,
              checkoutReference: current.reference,
            }),
          ],
        );
      }
    }
    await bumpEntitlementRevision(client, current.billing_account_id);
    return {
      result: {
        kind: "subscription" as const,
        subscriptionId,
        invoiceId: invoice.id,
        status: "completed" as const,
      },
      canceledProviderSubscriptions: previousProviderSubscriptions.rows
        .map((row) => row.provider_subscription_id)
        .filter(
          (code): code is string =>
            code != null &&
            code !== providerSubscriptionId &&
            !code.startsWith(`${provider.name}-charge:`),
        ),
    };
  });

  for (const previousProviderSubscriptionId of activation.canceledProviderSubscriptions) {
    try {
      await provider.setSubscriptionEnabled(previousProviderSubscriptionId, false);
    } catch (error) {
      await recordIssue(pool, {
        billingAccountId: checkout.billing_account_id,
        provider: provider.name,
        resourceType: "subscription",
        resourceId: previousProviderSubscriptionId,
        issueType: "provider_subscription_disable_failed",
        details: {
          checkoutReference: checkout.reference,
          message: error instanceof Error ? error.message.slice(0, 500) : "unknown",
        },
      });
    }
  }

  return activation.result;
}

async function activateCreditPackCheckout(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  checkout: CheckoutRow,
  verification: VerifiedTransaction,
): Promise<ActivationResult> {
  if (!checkout.credit_pack_key)
    conflict("Credit pack checkout is missing its pack reference");
  const pack = await getCreditPackByKey(pool, checkout.credit_pack_key);
  if (pack.product_key !== checkout.product_key)
    conflict("Credit pack product does not match the checkout product");
  const expectedAmount = BigInt(checkout.expected_amount_minor);

  const activation = await transaction(pool, async (client) => {
    const locked = await client.query<CheckoutRow>(
      `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts WHERE id=$1 FOR UPDATE`,
      [checkout.id],
    );
    if (!locked.rows[0]) missing("Checkout not found");
    const current = locked.rows[0];
    if (current.status === "completed") {
      const invoice = await findInvoiceByCheckout(client, current.id);
      if (!invoice) conflict("Completed credit pack checkout has no invoice");
      return { invoiceId: invoice.id };
    }
    if (current.status !== "pending") conflict("Checkout is not pending");

    const now = new Date();
    const invoice = await createInvoiceTx(
      client,
      {
        billingAccountId: current.billing_account_id,
        subscriptionId: null,
        checkoutId: current.id,
        plan: {
          id: pack.id,
          plan_key: pack.key,
          plan_name: pack.name,
          product_key: pack.product_key,
          version: 1,
          currency: pack.currency,
          amount_minor: pack.amount_minor,
          tax_inclusive: pack.tax_inclusive,
          tax_rate_bps: pack.tax_rate_bps,
        },
        lineDescription: `${pack.name} — AI credit top-up`,
        periodStart: null,
        periodEnd: null,
        provider: provider.name,
        providerInvoiceId: null,
        providerTransactionId: verification.providerTransactionId ?? current.reference,
        status: "paid",
        metadata: {
          checkoutReference: current.reference,
          kind: "credit_pack",
          creditPackKey: pack.key,
          creditsMicroUsd: pack.credits_micro_usd,
        },
      },
      config,
    );
    await client.query(
      `UPDATE billing.checkouts
          SET status='completed', completed_at=now(), provider_transaction_id=$2,
              provider_response=COALESCE(provider_response,'{}'::jsonb) || $3::jsonb,
              updated_at=now()
        WHERE id=$1`,
      [
        current.id,
        verification.providerTransactionId,
        JSON.stringify({
          customerId: verification.customerId,
          amountMinor: expectedAmount.toString(),
          currency: checkout.expected_currency,
          creditPackKey: pack.key,
          creditsMicroUsd: pack.credits_micro_usd,
        }),
      ],
    );
    await client.query(
      `INSERT INTO billing.provider_transactions(
         id, billing_account_id, provider, provider_transaction_id, reference,
         kind, status, amount_minor, currency, invoice_id, subscription_id,
         checkout_id, payload
       ) VALUES($1,$2,$3,$4,$5,'charge','succeeded',$6,$7,$8,NULL,$9,$10)
       ON CONFLICT (provider, provider_transaction_id) DO NOTHING`,
      [
        `ptx_${randomUUID()}`,
        current.billing_account_id,
        provider.name,
        verification.providerTransactionId ?? current.reference,
        current.reference,
        expectedAmount.toString(),
        current.expected_currency,
        invoice.id,
        current.id,
        JSON.stringify({ reference: current.reference, kind: "credit_pack", creditPackKey: pack.key }),
      ],
    );
    const credits = BigInt(pack.credits_micro_usd);
    const endsAt =
      pack.expires_in_days != null
        ? new Date(now.getTime() + pack.expires_in_days * 86_400_000)
        : null;
    await grantCreditsTx(client, {
      billingAccountId: current.billing_account_id,
      product: current.product_key,
      source: "PURCHASE",
      amount: credits,
      endsAt: endsAt ?? undefined,
      reference: current.reference,
      idempotencyKey: `purchase:${current.reference}`,
      metadata: {
        kind: "credit_pack",
        creditPackKey: pack.key,
        creditPackName: pack.name,
        checkoutId: current.id,
        invoiceId: invoice.id,
        amountMinor: pack.amount_minor,
        currency: pack.currency,
      },
    });
    await client.query(
      `UPDATE billing.accounts
          SET entitlements_revision=entitlements_revision+1, updated_at=now()
        WHERE id=$1`,
      [current.billing_account_id],
    );
    return { invoiceId: invoice.id };
  });

  return {
    kind: "credit_pack",
    subscriptionId: null,
    invoiceId: activation.invoiceId,
    status: "completed",
    creditPackKey: pack.key,
    creditsGrantedMicroUsd: pack.credits_micro_usd,
  };
}

export async function grantPlanCredits(
  client: PoolClient,
  accountId: string,
  product: BillingProduct,
  plan: PlanVersionRow,
  subscriptionId: string,
  periodStart: Date,
  periodEnd: Date,
  idempotencyKey: string,
): Promise<void> {
  const credits = BigInt(plan.credits_per_period ?? "0");
  if (credits <= 0n) return;
  await grantCreditsTx(client, {
    billingAccountId: accountId,
    product,
    source: "PLAN",
    amount: credits,
    endsAt: periodEnd,
    reference: idempotencyKey,
    idempotencyKey,
    metadata: {
      subscriptionId,
      planKey: plan.plan_key,
      planVersionId: plan.id,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
    },
  });
}

async function assignPlanTx(
  client: PoolClient,
  input: {
    accountId: string;
    planKey: string;
    status?: "active" | "trialing";
    trialDays?: number;
    periodStart?: Date;
    periodEnd?: Date;
    scheduledPlanVersionId?: string | null;
    reason: string;
  },
): Promise<SubscriptionRow> {
  const account = await client.query<{ id: string; currency: string }>(
    `SELECT id, currency FROM billing.accounts WHERE id=$1`,
    [input.accountId],
  );
  if (!account.rows[0]) missing("Billing account not found");
  const plan = await getActivePlanVersion(client, input.planKey, account.rows[0].currency);
  const status = input.status ?? "active";
  const start = input.periodStart ?? new Date();
  const end =
    input.periodEnd ??
    (status === "trialing" && input.trialDays
      ? new Date(Date.now() + input.trialDays * 86_400_000)
      : addMonth(start));
  const canceled = await client.query<{ id: string }>(
    `UPDATE billing.subscriptions
        SET status='canceled', canceled_at=now(), cancel_at_period_end=false,
            scheduled_plan_version_id=NULL, updated_at=now()
      WHERE billing_account_id=$1 AND product_key=$2
        AND status IN ('trialing','active','past_due','grace')
      RETURNING id`,
    [input.accountId, plan.product_key],
  );
  for (const previous of canceled.rows)
    await revokeUnspentPlanCreditsTx(
      client,
      input.accountId,
      plan.product_key,
      previous.id,
      "Plan changed",
    );
  const subscriptionId = `sub_${randomUUID()}`;
  const result = await client.query<SubscriptionRow>(
    `INSERT INTO billing.subscriptions(
       id, billing_account_id, plan_version_id, scheduled_plan_version_id,
       product_key, status, current_period_start, current_period_end, trial_ends_at
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING ${SUBSCRIPTION_COLUMNS}`,
    [
      subscriptionId,
      input.accountId,
      plan.id,
      input.scheduledPlanVersionId ?? null,
      plan.product_key,
      status,
      start,
      status === "trialing" ? null : end,
      status === "trialing" ? end : null,
    ],
  );
  // Free plans carry a one-time starter PROMOTION grant created when the
  // account is opened. Assigning or falling back to Free must never issue a
  // repeat PLAN allowance. Paid plans and trials still receive period grants.
  const isFreePlan = BigInt(plan.amount_minor) <= 0n;
  if ((status === "active" || status === "trialing") && !isFreePlan)
    await grantPlanCredits(
      client,
      input.accountId,
      plan.product_key,
      plan,
      subscriptionId,
      start,
      end,
      `assigned:${subscriptionId}:${start.toISOString()}`,
    );
  await bumpEntitlementRevision(client, input.accountId);
  return result.rows[0]!;
}

export async function assignPlan(
  pool: Pool,
  input: {
    accountId: string;
    planKey: string;
    status?: "active" | "trialing";
    trialDays?: number;
    periodStart?: Date;
    periodEnd?: Date;
    reason: string;
  },
): Promise<SubscriptionRow> {
  return transaction(pool, async (client) => {
    // Serialize assignments on an advisory lock instead of locking the billing
    // account row before wallet mutations. Wallet transactions update
    // billing.accounts last, so account rows must only be locked after the
    // wallet lock order is established.
    await lockSubscriptionLifecycleTx(client, input.accountId);
    return assignPlanTx(client, input);
  });
}

export interface TrialEligibility {
  eligible: boolean;
  planKey: string | null;
  days: number;
  reason:
    | "available"
    | "not_configured"
    | "trial_active"
    | "trial_used"
    | "already_subscribed";
  subscriptionId?: string;
  trialEndsAt?: string | null;
}

export async function trialEligibility(
  pool: Pool | PoolClient,
  config: BillingConfig,
  accountId: string,
  _product?: BillingProduct,
): Promise<TrialEligibility> {
  const planKey = config.trialPlanKey;
  if (!planKey)
    return { eligible: false, planKey: null, days: config.trialDays, reason: "not_configured" };
  const history = await pool.query<{
    id: string;
    status: string;
    trial_ends_at: Date | null;
  }>(
    `SELECT s.id, s.status, s.trial_ends_at
       FROM billing.subscriptions s
      WHERE s.billing_account_id=$1 AND s.product_key='kasitek'
        AND s.trial_ends_at IS NOT NULL
      ORDER BY s.created_at DESC LIMIT 1`,
    [accountId],
  );
  const previous = history.rows[0];
  if (previous) {
    if (previous.status === "trialing")
      return {
        eligible: false,
        planKey,
        days: config.trialDays,
        reason: "trial_active",
        subscriptionId: previous.id,
        trialEndsAt: previous.trial_ends_at?.toISOString() ?? null,
      };
    return { eligible: false, planKey, days: config.trialDays, reason: "trial_used" };
  }
  const paid = await pool.query(
    `SELECT 1 FROM billing.subscriptions
      WHERE billing_account_id=$1 AND product_key='kasitek'
        AND status IN ('trialing','active','past_due','grace')
        AND provider_subscription_id IS NOT NULL
      LIMIT 1`,
    [accountId],
  );
  if (paid.rowCount)
    return { eligible: false, planKey, days: config.trialDays, reason: "already_subscribed" };
  return { eligible: true, planKey, days: config.trialDays, reason: "available" };
}

export async function startTrial(
  pool: Pool,
  config: BillingConfig,
  accountId: string,
  _product?: BillingProduct,
): Promise<{ started: true; subscription: SubscriptionRow }> {
  const lock = await pool.connect();
  try {
    await lock.query("SELECT pg_advisory_lock(hashtextextended($1, 0))", [
      `trial:${accountId}:kasitek`,
    ]);
    const eligibility = await trialEligibility(lock, config, accountId);
    if (!eligibility.eligible || !eligibility.planKey) {
      if (eligibility.reason === "trial_active")
        conflict("This organization already has an active trial");
      if (eligibility.reason === "trial_used")
        conflict("This organization has already used its trial");
      if (eligibility.reason === "already_subscribed")
        conflict("This organization already has a paid subscription");
      bad("A trial is not configured");
    }
    const subscription = await assignPlan(pool, {
      accountId,
      planKey: eligibility.planKey,
      status: "trialing",
      trialDays: eligibility.days,
      reason: "Self-serve trial",
    });
    return { started: true, subscription };
  } finally {
    await lock.query("SELECT pg_advisory_unlock(hashtextextended($1, 0))", [
      `trial:${accountId}:kasitek`,
    ]).catch(() => undefined);
    lock.release();
  }
}

export async function extendTrialSubscription(
  pool: Pool,
  accountId: string,
  subscriptionId: string,
  days: number,
): Promise<SubscriptionRow> {
  return transaction(pool, async (client) => {
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 FOR UPDATE`,
      [subscriptionId, accountId],
    );
    const subscription = result.rows[0];
    if (!subscription) missing("Subscription not found");
    if (subscription.status !== "trialing")
      conflict("Only a trialing subscription can be extended");
    const base = subscription.trial_ends_at && subscription.trial_ends_at > new Date()
      ? subscription.trial_ends_at
      : new Date();
    const trialEndsAt = new Date(base.getTime() + days * 86_400_000);
    await client.query(
      `UPDATE billing.subscriptions
          SET trial_ends_at=$2, updated_at=now() WHERE id=$1`,
      [subscriptionId, trialEndsAt],
    );
    await client.query(
      `UPDATE billing.credit_grants
          SET ends_at=$3
        WHERE account_id=(SELECT id FROM billing.credit_accounts WHERE billing_account_id=$1)
          AND product_key=$2 AND source='PLAN' AND metadata->>'subscriptionId'=$4
          AND remaining>0`,
      [accountId, subscription.product_key, trialEndsAt, subscriptionId],
    );
    await bumpEntitlementRevision(client, accountId);
    const updated = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1`,
      [subscriptionId],
    );
    return updated.rows[0]!;
  });
}

export async function endTrialSubscription(
  pool: Pool,
  config: BillingConfig,
  accountId: string,
  subscriptionId: string,
): Promise<{ ended: true; planKey: string | null; subscriptionId: string }> {
  const trial = await pool.query<{
    id: string;
    product_key: BillingProduct;
    status: string;
  }>(
    `SELECT id, product_key, status FROM billing.subscriptions
      WHERE id=$1 AND billing_account_id=$2`,
    [subscriptionId, accountId],
  );
  const subscription = trial.rows[0];
  if (!subscription) missing("Subscription not found");
  if (subscription.status !== "trialing")
    conflict("Only a trialing subscription can be ended");
  const freePlan = config.freePlanKey;
  if (!freePlan) {
    await cancelSubscription(pool, null, accountId, subscriptionId);
    return { ended: true, planKey: null, subscriptionId };
  }
  const assigned = await assignPlan(pool, {
    accountId,
    planKey: freePlan,
    status: "active",
    reason: "Trial ended by admin",
  });
  await revokeUnspentPlanCredits(
    pool,
    accountId,
    subscription.product_key,
    subscriptionId,
    "Trial ended early",
  );
  return { ended: true, planKey: freePlan, subscriptionId: assigned.id };
}

export async function cancelSubscription(
  pool: Pool,
  provider: BillingProvider | null,
  accountId: string,
  subscriptionId: string,
): Promise<{ canceled: boolean; cancelAtPeriodEnd: boolean }> {
  const subscription = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    if (!result.rows[0]) missing("Subscription not found");
    return result.rows[0];
  });
  if (subscription.status === "canceled")
    return { canceled: true, cancelAtPeriodEnd: false };
  const managedProviderSub = isManagedProviderSubscription(subscription);
  if (managedProviderSub && !provider)
    throw new HttpError(
      503,
      "Payment provider is required to cancel a paid subscription",
      "provider_unavailable",
    );
  if (managedProviderSub && provider)
    await provider.setSubscriptionEnabled(
      subscription.provider_subscription_id!,
      false,
    );
  const cancelAtPeriodEnd = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    const locked = result.rows[0];
    if (!locked) missing("Subscription not found");
    if (locked.status === "canceled") return false;
    const now = new Date();
    const cancelAtPeriodEnd =
      locked.status !== "trialing" &&
      locked.current_period_end != null &&
      locked.current_period_end.getTime() > now.getTime();
    if (cancelAtPeriodEnd) {
      await client.query(
        `UPDATE billing.subscriptions
            SET cancel_at_period_end=true, updated_at=now()
          WHERE id=$1 AND billing_account_id=$2`,
        [subscriptionId, accountId],
      );
    } else {
      await client.query(
        `UPDATE billing.subscriptions
            SET cancel_at_period_end=false, status='canceled',
                canceled_at=COALESCE(canceled_at, now()), updated_at=now()
          WHERE id=$1 AND billing_account_id=$2`,
        [subscriptionId, accountId],
      );
      if (locked.status === "trialing")
        await revokeUnspentPlanCreditsTx(
          client,
          accountId,
          locked.product_key,
          locked.id,
          "Trial canceled",
        );
    }
    const plan = await planNotificationDetails(client, locked.plan_version_id);
    await enqueueNotificationTx(client, {
      billingAccountId: accountId,
      eventKey: `subscription:${locked.id}:canceled:${cancelAtPeriodEnd ? (locked.current_period_end?.toISOString() ?? "period_end") : "immediate"}`,
      kind: "subscription_canceled",
      payload: {
        planName: plan?.name ?? null,
        effectiveAt: cancelAtPeriodEnd
          ? (locked.current_period_end?.toISOString() ?? null)
          : now.toISOString(),
      },
    });
    await bumpEntitlementRevision(client, accountId);
    return cancelAtPeriodEnd;
  });
  return { canceled: true, cancelAtPeriodEnd };
}

export async function reactivateSubscription(
  pool: Pool,
  provider: BillingProvider | null,
  accountId: string,
  subscriptionId: string,
): Promise<{ reactivated: boolean }> {
  const subscription = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    if (!result.rows[0]) missing("Subscription not found");
    return result.rows[0];
  });
  if (subscription.status === "canceled")
    conflict("Canceled subscriptions cannot be reactivated; start a new checkout");
  if (!["active", "past_due", "grace"].includes(subscription.status))
    conflict("Only an active subscription can be reactivated");
  if (
    subscription.cancel_at_period_end &&
    subscription.current_period_end &&
    subscription.current_period_end.getTime() <= Date.now()
  )
    conflict("Subscription period has ended; start a new checkout");
  const managedProviderSub = isManagedProviderSubscription(subscription);
  if (managedProviderSub && !provider)
    throw new HttpError(
      503,
      "Payment provider is required to reactivate a paid subscription",
      "provider_unavailable",
    );
  let nextProviderSubId = subscription.provider_subscription_id;
  let resumedNewProviderSubId: string | null = null;
  if (managedProviderSub && provider) {
    const resumed = await provider.setSubscriptionEnabled(
      subscription.provider_subscription_id!,
      true,
      { startDate: subscription.current_period_end },
    );
    if (resumed?.subscriptionId) {
      nextProviderSubId = resumed.subscriptionId;
      if (resumed.subscriptionId !== subscription.provider_subscription_id)
        resumedNewProviderSubId = resumed.subscriptionId;
    }
  }
  try {
    await transaction(pool, async (client) => {
      await lockSubscriptionLifecycleTx(client, accountId);
      const result = await client.query<SubscriptionRow>(
        `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
          WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
        [subscriptionId, accountId],
      );
      const locked = result.rows[0];
      if (!locked) missing("Subscription not found");
      if (locked.status === "canceled")
        conflict("Canceled subscriptions cannot be reactivated; start a new checkout");
      if (!["active", "past_due", "grace"].includes(locked.status))
        conflict("Only an active subscription can be reactivated");
      if (
        locked.cancel_at_period_end &&
        locked.current_period_end &&
        locked.current_period_end.getTime() <= new Date().getTime()
      )
        conflict("Subscription period has ended; start a new checkout");
      await client.query(
        `UPDATE billing.subscriptions
            SET cancel_at_period_end=false, scheduled_plan_version_id=NULL,
                canceled_at=NULL,
                status=CASE WHEN status IN ('past_due','grace') THEN status ELSE 'active' END,
                provider_subscription_id=COALESCE($3, provider_subscription_id),
                updated_at=now()
          WHERE id=$1 AND billing_account_id=$2`,
        [subscriptionId, accountId, nextProviderSubId],
      );
      if (locked.cancel_at_period_end || locked.scheduled_plan_version_id) {
        const plan = await planNotificationDetails(client, locked.plan_version_id);
        await enqueueNotificationTx(client, {
          billingAccountId: accountId,
          eventKey: `subscription:${locked.id}:reactivated:${locked.updated_at.toISOString()}`,
          kind: "subscription_reactivated",
          payload: {
            planName: plan?.name ?? null,
            renewsAt: locked.current_period_end?.toISOString() ?? null,
          },
        });
      }
      await bumpEntitlementRevision(client, accountId);
    });
  } catch (error) {
    if (resumedNewProviderSubId && provider) {
      try {
        await provider.setSubscriptionEnabled(resumedNewProviderSubId, false);
      } catch (disableError) {
        await recordIssue(pool, {
          billingAccountId: accountId,
          provider: provider.name,
          resourceType: "subscription",
          resourceId: resumedNewProviderSubId,
          issueType: "provider_subscription_disable_failed",
          details: {
            subscriptionId,
            message:
              disableError instanceof Error
                ? disableError.message.slice(0, 500)
                : "unknown",
          },
        });
      }
    }
    throw error;
  }
  return { reactivated: true };
}

export async function createSubscriptionManageLink(
  pool: Pool,
  provider: BillingProvider | null,
  accountId: string,
  subscriptionId: string,
): Promise<{ link: string; subscriptionId: string; provider: string }> {
  const result = await pool.query<SubscriptionRow>(
    `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
      WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek'`,
    [subscriptionId, accountId],
  );
  const subscription = result.rows[0];
  if (!subscription) missing("Subscription not found");
  if (
    !subscription.provider_subscription_id ||
    subscription.provider_subscription_id.startsWith(`${subscription.provider ?? "paystack"}-charge:`)
  )
    conflict("No provider subscription is available to manage; start a new checkout");
  if (!provider)
    throw new HttpError(
      503,
      "Payment provider is required to manage a paid subscription",
      "provider_unavailable",
    );
  if (!provider.subscriptionManageLink)
    throw new HttpError(
      503,
      "Payment provider does not support hosted subscription management",
      "provider_unavailable",
    );
  const managed = await provider.subscriptionManageLink(
    subscription.provider_subscription_id,
  );
  return {
    link: managed.link,
    subscriptionId: subscription.id,
    provider: provider.name,
  };
}

export async function scheduleDowngrade(
  pool: Pool,
  provider: BillingProvider | null,
  accountId: string,
  subscriptionId: string,
  targetPlanKey: string,
): Promise<{
  scheduled: boolean;
  planKey: string;
  planName: string;
  effectiveAt: string | null;
  amountDueMinor: string;
  currency: string;
  requiresPayment: boolean;
}> {
  const { subscription, targetPlan } = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    const sub = result.rows[0];
    if (!sub) missing("Subscription not found");
    if (!["active", "past_due", "grace"].includes(sub.status))
      conflict("Only an active subscription can schedule a downgrade");
    if (!sub.current_period_end)
      conflict("Subscription has no period end for scheduled downgrade");
    const account = await client.query<{ currency: string }>(
      `SELECT currency FROM billing.accounts WHERE id=$1`,
      [accountId],
    );
    const currentPlan = await getPlanVersionById(client, sub.plan_version_id);
    const target = await getActivePlanVersion(
      client,
      targetPlanKey,
      account.rows[0]?.currency,
    );
    if (target.product_key !== "kasitek")
      bad("Target plan must belong to the unified kasitek product");
    if (target.id === currentPlan.id)
      bad("Already subscribed to this plan");
    if (BigInt(target.amount_minor) >= BigInt(currentPlan.amount_minor))
      bad("Use checkout to upgrade to a higher-priced plan");
    return { subscription: sub, targetPlan: target };
  });

  const managedProviderSub = isManagedProviderSubscription(subscription);
  if (managedProviderSub && !provider)
    throw new HttpError(
      503,
      "Payment provider is required to schedule a downgrade on a paid subscription",
      "provider_unavailable",
    );
  if (managedProviderSub && provider) {
    await provider.setSubscriptionEnabled(
      subscription.provider_subscription_id!,
      false,
    );
  }

  const effectiveAt = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    const locked = result.rows[0];
    if (!locked) missing("Subscription not found");
    if (!["active", "past_due", "grace"].includes(locked.status))
      conflict("Only an active subscription can schedule a downgrade");
    await client.query(
      `UPDATE billing.subscriptions
          SET scheduled_plan_version_id=$2,
              cancel_at_period_end=true,
              updated_at=now()
        WHERE id=$1 AND billing_account_id=$3`,
      [subscriptionId, targetPlan.id, accountId],
    );
    const currentPlan = await planNotificationDetails(client, locked.plan_version_id);
    await enqueueNotificationTx(client, {
      billingAccountId: accountId,
      eventKey: `subscription:${locked.id}:plan_change:scheduled:${targetPlan.id}:${locked.current_period_end?.toISOString() ?? "period_end"}`,
      kind: "plan_change",
      payload: {
        action: "scheduled",
        fromPlanName: currentPlan?.name ?? null,
        toPlanName: targetPlan.plan_name,
        effectiveAt: locked.current_period_end?.toISOString() ?? null,
        amountDueMinor: planGross(targetPlan).toString(),
        currency: targetPlan.currency,
      },
    });
    await bumpEntitlementRevision(client, accountId);
    return locked.current_period_end?.toISOString() ?? null;
  });

  const targetPaid = BigInt(targetPlan.amount_minor) > 0n;
  return {
    scheduled: true,
    planKey: targetPlan.plan_key,
    planName: targetPlan.plan_name,
    effectiveAt,
    amountDueMinor: planGross(targetPlan).toString(),
    currency: targetPlan.currency,
    requiresPayment: targetPaid,
  };
}

export async function cancelScheduledDowngrade(
  pool: Pool,
  provider: BillingProvider | null,
  accountId: string,
  subscriptionId: string,
): Promise<{ canceled: boolean }> {
  const subscription = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, accountId);
    const result = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
        WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
      [subscriptionId, accountId],
    );
    if (!result.rows[0]) missing("Subscription not found");
    return result.rows[0];
  });
  if (!subscription.scheduled_plan_version_id) return { canceled: true };
  const managedProviderSub = isManagedProviderSubscription(subscription);
  if (managedProviderSub && !provider)
    throw new HttpError(
      503,
      "Payment provider is required to cancel a scheduled downgrade",
      "provider_unavailable",
    );
  let nextProviderSubId = subscription.provider_subscription_id;
  let resumedNewProviderSubId: string | null = null;
  if (managedProviderSub && provider) {
    const resumed = await provider.setSubscriptionEnabled(
      subscription.provider_subscription_id!,
      true,
      { startDate: subscription.current_period_end },
    );
    if (resumed?.subscriptionId) {
      nextProviderSubId = resumed.subscriptionId;
      if (resumed.subscriptionId !== subscription.provider_subscription_id)
        resumedNewProviderSubId = resumed.subscriptionId;
    }
  }
  try {
    await transaction(pool, async (client) => {
      await lockSubscriptionLifecycleTx(client, accountId);
      const result = await client.query<SubscriptionRow>(
        `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
          WHERE id=$1 AND billing_account_id=$2 AND product_key='kasitek' FOR UPDATE`,
        [subscriptionId, accountId],
      );
      const locked = result.rows[0];
      if (!locked) missing("Subscription not found");
      if (
        !locked.scheduled_plan_version_id ||
        !["active", "past_due", "grace"].includes(locked.status)
      )
        conflict("Scheduled downgrade is no longer active");
      const currentPlan = await planNotificationDetails(client, locked.plan_version_id);
      const targetPlan = await planNotificationDetails(
        client,
        locked.scheduled_plan_version_id,
      );
      await client.query(
        `UPDATE billing.subscriptions
            SET scheduled_plan_version_id=NULL,
                cancel_at_period_end=false,
                current_period_start=CASE WHEN provider_subscription_id IS NULL THEN NULL ELSE current_period_start END,
                current_period_end=CASE WHEN provider_subscription_id IS NULL THEN NULL ELSE current_period_end END,
                provider_subscription_id=COALESCE($3, provider_subscription_id),
                updated_at=now()
          WHERE id=$1 AND billing_account_id=$2`,
        [subscriptionId, accountId, nextProviderSubId],
      );
      await enqueueNotificationTx(client, {
        billingAccountId: accountId,
        eventKey: `subscription:${locked.id}:plan_change:canceled:${locked.scheduled_plan_version_id}:${locked.current_period_end?.toISOString() ?? "period_end"}`,
        kind: "plan_change",
        payload: {
          action: "canceled",
          fromPlanName: currentPlan?.name ?? null,
          toPlanName: targetPlan?.name ?? null,
          effectiveAt: locked.current_period_end?.toISOString() ?? null,
          currency: targetPlan?.currency ?? currentPlan?.currency ?? null,
        },
      });
      await bumpEntitlementRevision(client, accountId);
    });
  } catch (error) {
    if (resumedNewProviderSubId && provider) {
      try {
        await provider.setSubscriptionEnabled(resumedNewProviderSubId, false);
      } catch (disableError) {
        await recordIssue(pool, {
          billingAccountId: accountId,
          provider: provider.name,
          resourceType: "subscription",
          resourceId: resumedNewProviderSubId,
          issueType: "provider_subscription_disable_failed",
          details: {
            subscriptionId,
            message:
              disableError instanceof Error
                ? disableError.message.slice(0, 500)
                : "unknown",
          },
        });
      }
    }
    throw error;
  }
  return { canceled: true };
}

export async function applyDueScheduledDowngrades(
  pool: Pool,
  config: BillingConfig,
  limit = 100,
): Promise<number> {
  const due = await pool.query<{ id: string; billing_account_id: string }>(
    `SELECT s.id, s.billing_account_id
       FROM billing.subscriptions s
       JOIN billing.plan_versions cv ON cv.id=s.plan_version_id
       JOIN billing.plan_versions tv ON tv.id=s.scheduled_plan_version_id
      WHERE s.scheduled_plan_version_id IS NOT NULL
        AND s.current_period_end IS NOT NULL
        AND s.current_period_end <= now()
        AND s.status IN ('active', 'past_due', 'grace')
        AND (s.grace_ends_at IS NULL OR s.grace_ends_at <= now())
        AND NOT (cv.amount_minor <= 0 AND tv.amount_minor > 0)
      ORDER BY s.current_period_end
      LIMIT $1`,
    [Math.min(500, Math.max(1, limit))],
  );
  let applied = 0;
  for (const row of due.rows) {
    try {
      const changed = await transaction(pool, async (client) => {
        await lockSubscriptionLifecycleTx(client, row.billing_account_id);
        const locked = await client.query<SubscriptionRow>(
          `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
          [row.id],
        );
        const sub = locked.rows[0];
        if (
          !sub ||
          !sub.scheduled_plan_version_id ||
          !sub.current_period_end ||
          sub.current_period_end > new Date() ||
          !["active", "past_due", "grace"].includes(sub.status) ||
          (sub.grace_ends_at != null && sub.grace_ends_at > new Date())
        )
          return false;
        const targetPlan = await getPlanVersionById(client, sub.scheduled_plan_version_id);
        const currentPlan = await getPlanVersionById(client, sub.plan_version_id);
        const targetIsPaid = BigInt(targetPlan.amount_minor) > 0n;
        const planChangeEventKey = `subscription:${sub.id}:plan_change:applied:${targetPlan.id}:${sub.current_period_end.toISOString()}`;
        if (targetIsPaid) {
          if (BigInt(currentPlan.amount_minor) <= 0n) return false;
          // Paystack has no safe per-subscription in-place plan change API.
          // End the earned paid term and fall back to Free while preserving the
          // scheduled target and effective date; paid access and credits for the
          // target plan are granted only after a fresh verified checkout.
          if (!config.freePlanKey) {
            await client.query(
              `UPDATE billing.subscriptions
                  SET status='canceled', canceled_at=now(), cancel_at_period_end=false,
                      updated_at=now()
                WHERE id=$1`,
              [sub.id],
            );
            await revokeUnspentPlanCreditsTx(
              client,
              sub.billing_account_id,
              sub.product_key,
              sub.id,
              "Scheduled downgrade pending payment",
            );
            await recordIssue(client, {
              billingAccountId: sub.billing_account_id,
              provider: sub.provider ?? "paystack",
              resourceType: "subscription",
              resourceId: sub.id,
              issueType: "scheduled_downgrade_payment_required",
              details: {
                targetPlanKey: targetPlan.plan_key,
                effectiveAt: sub.current_period_end.toISOString(),
              },
            });
            await enqueueNotificationTx(client, {
              billingAccountId: sub.billing_account_id,
              eventKey: planChangeEventKey,
              kind: "plan_change",
              payload: {
                action: "applied",
                fromPlanName: currentPlan.plan_name,
                toPlanName: targetPlan.plan_name,
                effectiveAt: sub.current_period_end.toISOString(),
                amountDueMinor: planGross(targetPlan).toString(),
                currency: targetPlan.currency,
              },
            });
            await bumpEntitlementRevision(client, sub.billing_account_id);
            return true;
          }
          await assignPlanTx(client, {
            accountId: sub.billing_account_id,
            planKey: config.freePlanKey,
            status: "active",
            periodStart: sub.current_period_end,
            periodEnd: sub.current_period_end,
            scheduledPlanVersionId: targetPlan.id,
            reason: "Scheduled downgrade pending payment",
          });
          await enqueueNotificationTx(client, {
            billingAccountId: sub.billing_account_id,
            eventKey: planChangeEventKey,
            kind: "plan_change",
            payload: {
              action: "scheduled",
              fromPlanName: currentPlan.plan_name,
              toPlanName: targetPlan.plan_name,
              fallbackPlanName: await planNameByKey(client, config.freePlanKey),
              effectiveAt: sub.current_period_end.toISOString(),
              amountDueMinor: planGross(targetPlan).toString(),
              currency: targetPlan.currency,
            },
          });
          return true;
        }
        await client.query(
          `UPDATE billing.subscriptions
              SET status='canceled', canceled_at=now(), cancel_at_period_end=false,
                  scheduled_plan_version_id=NULL, updated_at=now()
            WHERE id=$1`,
          [sub.id],
        );
        await revokeUnspentPlanCreditsTx(
          client,
          sub.billing_account_id,
          sub.product_key,
          sub.id,
          "Scheduled downgrade applied",
        );
        const newSubId = `sub_${randomUUID()}`;
        const periodStart = sub.current_period_end;
        await client.query(
          `INSERT INTO billing.subscriptions(
             id, billing_account_id, plan_version_id, product_key, status,
             provider, current_period_start, current_period_end, cancel_at_period_end
           ) VALUES($1,$2,$3,'kasitek','active',NULL,$4,NULL,false)`,
          [newSubId, sub.billing_account_id, targetPlan.id, periodStart],
        );
        await enqueueNotificationTx(client, {
          billingAccountId: sub.billing_account_id,
          eventKey: planChangeEventKey,
          kind: "plan_change",
          payload: {
            action: "applied",
            fromPlanName: currentPlan.plan_name,
            toPlanName: targetPlan.plan_name,
            effectiveAt: periodStart.toISOString(),
            amountDueMinor: "0",
            currency: targetPlan.currency,
          },
        });
        await bumpEntitlementRevision(client, sub.billing_account_id);
        return true;
      });
      if (changed) applied++;
    } catch {
      // A later worker pass retries.
    }
  }
  return applied;
}

export async function applyDueCancellations(
  pool: Pool,
  limit = 100,
): Promise<number> {
  const due = await pool.query<{ id: string; billing_account_id: string }>(
    `SELECT id, billing_account_id FROM billing.subscriptions
      WHERE cancel_at_period_end=true
        AND scheduled_plan_version_id IS NULL
        AND current_period_end IS NOT NULL
        AND current_period_end <= now()
        AND status IN ('active', 'past_due', 'grace')
      ORDER BY current_period_end
      LIMIT $1`,
    [Math.min(500, Math.max(1, limit))],
  );
  let applied = 0;
  for (const row of due.rows) {
    try {
      const changed = await transaction(pool, async (client) => {
        await lockSubscriptionLifecycleTx(client, row.billing_account_id);
        const locked = await client.query<SubscriptionRow>(
          `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
          [row.id],
        );
        const sub = locked.rows[0];
        if (
          !sub ||
          !sub.cancel_at_period_end ||
          sub.scheduled_plan_version_id ||
          !sub.current_period_end ||
          sub.current_period_end > new Date() ||
          !["active", "past_due", "grace"].includes(sub.status)
        )
          return false;
        // Keep cancel_at_period_end=true so a late renewal charge can be
        // honored for its paid period without silently restarting renewal.
        await client.query(
          `UPDATE billing.subscriptions
              SET status='canceled', canceled_at=now(), updated_at=now()
            WHERE id=$1`,
          [sub.id],
        );
        await bumpEntitlementRevision(client, sub.billing_account_id);
        return true;
      });
      if (changed) applied++;
    } catch {
      // A later worker pass retries.
    }
  }
  return applied;
}

/**
 * A renewal webhook can arrive after the reconciliation poll already advanced the stored period.
 * When that happens the charge covers the stored period, not the one after it, so billing must not
 * skip a period and leave it without an invoice or grant.
 */
export function renewalPeriod(
  current: { periodStart: Date | null; periodEnd: Date | null },
  now: Date = new Date(),
): { start: Date; end: Date; recovered: boolean } {
  const { periodStart, periodEnd } = current;
  if (periodStart && periodEnd) {
    const interval = periodEnd.getTime() - periodStart.getTime();
    const elapsed = now.getTime() - periodStart.getTime();
    if (
      interval > 0 &&
      elapsed >= 0 &&
      elapsed < interval / 2 &&
      periodEnd.getTime() > now.getTime()
    )
      return { start: periodStart, end: periodEnd, recovered: true };
  }
  const start = periodEnd ?? now;
  return { start, end: addMonth(start), recovered: false };
}

export async function processRecurringCharge(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  event: Extract<ProviderEvent, { kind: "charge_succeeded" }>,
): Promise<boolean> {
  if (!event.subscriptionId) return false;
  const subscription = await pool.query<SubscriptionRow>(
    `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions
      WHERE provider=$1 AND provider_subscription_id=$2
      ORDER BY created_at DESC LIMIT 1`,
    [provider.name, event.subscriptionId],
  );
  if (!subscription.rows[0]) return false;
  const current = subscription.rows[0];
  const plan = await getPlanVersionById(pool, current.plan_version_id);
  const expected = planGross(plan);
  if (
    event.amountMinor == null ||
    event.amountMinor !== expected ||
    event.currency?.toUpperCase() !== plan.currency
  ) {
    await recordIssue(pool, {
      billingAccountId: current.billing_account_id,
      provider: provider.name,
      resourceType: "subscription",
      resourceId: current.id,
      issueType: "recurring_amount_mismatch",
      details: {
        expectedAmountMinor: expected.toString(),
        receivedAmountMinor: optionalWire(event.amountMinor),
        expectedCurrency: plan.currency,
        receivedCurrency: event.currency,
      },
    });
    return false;
  }
  const outcome = await transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, current.billing_account_id);
    const locked = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
      [current.id],
    );
    const sub = locked.rows[0];
    if (!sub) missing("Subscription not found");
    if (
      sub.status === "canceled" &&
      !sub.cancel_at_period_end &&
      !sub.grace_ends_at
    ) {
      // Refunds and terminal admin cancellations have already revoked access.
      // A late provider charge cannot silently resurrect them.
      await recordIssue(client, {
        billingAccountId: sub.billing_account_id,
        provider: provider.name,
        resourceType: "subscription",
        resourceId: sub.id,
        issueType: "renewal_after_terminal_cancellation",
        details: {
          reference: event.reference,
          transactionId: event.transactionId,
          invoiceId: event.invoiceId,
        },
      });
      return { processed: false };
    }
    const now = new Date();
    const period = renewalPeriod(
      {
        periodStart: sub.current_period_start,
        periodEnd: sub.current_period_end,
      },
      now,
    );
    const periodStart = period.start;
    const periodEnd = period.end;

    const existingInvoice = async (): Promise<string | null> => {
      if (event.invoiceId) {
        const byInvoice = await client.query<{ id: string }>(
          `SELECT id FROM billing.invoices
            WHERE provider=$1 AND provider_invoice_id=$2 LIMIT 1`,
          [provider.name, event.invoiceId],
        );
        if (byInvoice.rows[0]) return byInvoice.rows[0].id;
      }
      const byTransaction = await client.query<{ invoice_id: string | null }>(
        `SELECT invoice_id FROM billing.provider_transactions
          WHERE provider=$1 AND kind='charge'
            AND (provider_transaction_id=$2 OR reference=$3)
          ORDER BY created_at LIMIT 1`,
        [
          provider.name,
          event.transactionId ?? event.reference,
          event.reference,
        ],
      );
      if (byTransaction.rows[0]?.invoice_id) return byTransaction.rows[0].invoice_id;
      const byPeriod = await client.query<{ id: string }>(
        `SELECT id FROM billing.invoices
          WHERE subscription_id=$1 AND period_start=$2 LIMIT 1`,
        [sub.id, periodStart],
      );
      return byPeriod.rows[0]?.id ?? null;
    };

    const existingInvoiceId = await existingInvoice();
    if (existingInvoiceId) {
      // A retry can arrive after the period was already invoiced. It still has
      // to clear a past-due state; otherwise a recovered payment leaves the
      // workspace read-only. Preserve a cancellation requested at period end.
      if (
        sub.status === "past_due" ||
        sub.status === "grace" ||
        sub.grace_ends_at != null ||
        sub.status === "canceled"
      ) {
        const cancelAtPeriodEnd =
          sub.status === "canceled"
            ? !(sub.grace_ends_at != null && !sub.cancel_at_period_end)
            : sub.cancel_at_period_end;
        await client.query(
          `UPDATE billing.subscriptions
              SET status='active', grace_ends_at=NULL, canceled_at=NULL,
                  cancel_at_period_end=$2, updated_at=now()
            WHERE id=$1`,
          [sub.id, cancelAtPeriodEnd],
        );
        const invoiceDetails = await invoiceNotificationDetails(client, existingInvoiceId);
        await enqueueNotificationTx(client, {
          billingAccountId: sub.billing_account_id,
          eventKey: `subscription:${sub.id}:renewal_recovered:${existingInvoiceId}`,
          kind: "renewal_recovery",
          payload: {
            planName: plan.plan_name,
            amountMinor: expected.toString(),
            currency: plan.currency,
            invoiceId: existingInvoiceId,
            invoiceNumber: invoiceDetails?.invoiceNumber ?? null,
          },
        });
        await bumpEntitlementRevision(client, sub.billing_account_id);
      }
      return { processed: true };
    }
    if (period.recovered)
      await recordIssue(client, {
        billingAccountId: sub.billing_account_id,
        provider: provider.name,
        resourceType: "subscription",
        resourceId: sub.id,
        issueType: "renewal_period_recovered",
        details: {
          periodStart: periodStart.toISOString(),
          periodEnd: periodEnd.toISOString(),
          reference: event.reference,
        },
      });
    const cancelAtPeriodEnd =
      sub.status === "canceled"
        ? !(sub.grace_ends_at != null && !sub.cancel_at_period_end)
        : sub.cancel_at_period_end;
    const invoice = await createInvoiceTx(
      client,
      {
        billingAccountId: sub.billing_account_id,
        subscriptionId: sub.id,
        checkoutId: null,
        plan,
        periodStart,
        periodEnd,
        provider: provider.name,
        providerInvoiceId: event.invoiceId,
        providerTransactionId: event.transactionId ?? event.reference,
        status: "paid",
        metadata: { recurring: true, reference: event.reference },
      },
      config,
    );
    await client.query(
      `UPDATE billing.subscriptions
          SET status='active', current_period_start=$2, current_period_end=$3,
              grace_ends_at=NULL, cancel_at_period_end=$4, canceled_at=NULL,
              updated_at=now()
        WHERE id=$1`,
      [sub.id, periodStart, periodEnd, cancelAtPeriodEnd],
    );
    await client.query(
      `INSERT INTO billing.provider_transactions(
         id, billing_account_id, provider, provider_transaction_id, reference,
         kind, status, amount_minor, currency, invoice_id, subscription_id, payload
       ) VALUES($1,$2,$3,$4,$5,'charge','succeeded',$6,$7,$8,$9,$10)
       ON CONFLICT (provider, provider_transaction_id) DO NOTHING`,
      [
        `ptx_${randomUUID()}`,
        sub.billing_account_id,
        provider.name,
        event.transactionId ?? event.reference,
        event.reference,
        expected.toString(),
        plan.currency,
        invoice.id,
        sub.id,
        jsonStringify(event),
      ],
    );
    // A recovered period may already carry a plan grant from an earlier assignment or renewal.
    const alreadyGranted = await client.query(
      `SELECT 1 FROM billing.credit_grants g
         JOIN billing.credit_accounts c ON c.id = g.account_id
        WHERE c.billing_account_id=$1 AND g.product_key=$2 AND g.source='PLAN'
          AND g.metadata->>'subscriptionId'=$3
          AND (g.idempotency_key=$4 OR (g.ends_at IS NOT NULL
            AND g.ends_at BETWEEN $5::timestamptz - interval '1 minute' AND $5::timestamptz + interval '1 minute'))
        LIMIT 1`,
      [
        sub.billing_account_id,
        plan.product_key,
        sub.id,
        `plan:${sub.id}:${periodStart.toISOString()}`,
        periodEnd,
      ],
    );
    if (!alreadyGranted.rowCount)
      await grantPlanCredits(
        client,
        sub.billing_account_id,
        plan.product_key,
        plan,
        sub.id,
        periodStart,
        periodEnd,
        `plan:${sub.id}:${periodStart.toISOString()}`,
      );
    if (
      sub.status === "past_due" ||
      sub.status === "grace" ||
      sub.grace_ends_at != null ||
      sub.status === "canceled"
    ) {
      await enqueueNotificationTx(client, {
        billingAccountId: sub.billing_account_id,
        eventKey: `subscription:${sub.id}:renewal_recovered:${invoice.id}`,
        kind: "renewal_recovery",
        payload: {
          planName: plan.plan_name,
          amountMinor: expected.toString(),
          currency: plan.currency,
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoice_number,
        },
      });
    }
    await bumpEntitlementRevision(client, sub.billing_account_id);
    return { processed: true };
  });
  return outcome.processed;
}

export async function processRefund(
  pool: Pool,
  provider: BillingProvider,
  event: Extract<ProviderEvent, { kind: "refund_processed" }>,
): Promise<boolean> {
  const transactionRow = await pool.query<{
    billing_account_id: string;
    invoice_id: string | null;
    subscription_id: string | null;
    checkout_id: string | null;
    amount_minor: string;
    currency: string;
  }>(
    `SELECT billing_account_id, invoice_id, subscription_id, checkout_id,
            amount_minor::text, currency
       FROM billing.provider_transactions
      WHERE provider=$1 AND reference=$2 AND kind='charge'
      ORDER BY created_at DESC LIMIT 1`,
    [provider.name, event.transactionReference],
  );
  if (!transactionRow.rows[0]) return false;
  const original = transactionRow.rows[0];
  if (!original.invoice_id) {
    await recordIssue(pool, {
      billingAccountId: original.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "refund_without_invoice",
      details: { reference: event.transactionReference },
    });
    return false;
  }
  const total = BigInt(original.amount_minor);
  const refunded = event.amountMinor;
  if (refunded == null || refunded < total) {
    await transaction(pool, async (client) => {
      await markInvoiceRefunded(client, original.invoice_id!, "partially_refunded");
      const invoiceDetails = await invoiceNotificationDetails(client, original.invoice_id!);
      await enqueueNotificationTx(client, {
        billingAccountId: original.billing_account_id,
        eventKey: `invoice:${original.invoice_id}:refund:${event.transactionReference}:${refunded?.toString() ?? "partial"}`,
        kind: "refund",
        payload: {
          invoiceId: original.invoice_id,
          invoiceNumber: invoiceDetails?.invoiceNumber ?? null,
          amountMinor: (refunded ?? 0n).toString(),
          currency: original.currency,
          status: "partially_refunded",
          reference: event.transactionReference,
        },
      });
      await bumpEntitlementRevision(client, original.billing_account_id);
    });
    await recordIssue(pool, {
      billingAccountId: original.billing_account_id,
      provider: provider.name,
      resourceType: "transaction",
      resourceId: event.transactionReference,
      issueType: "partial_refund_processed",
      details: {
        refundedAmountMinor: optionalWire(refunded),
        transactionAmountMinor: total.toString(),
      },
    });
    return true;
  }
  const purchaseRevocations: Array<{
    product: BillingProduct;
    granted: bigint;
    revoked: bigint;
  }> = [];
  await transaction(pool, async (client) => {
    await markInvoiceRefunded(client, original.invoice_id!, "refunded");
    if (original.subscription_id) {
      const subscription = await client.query<{ product_key: BillingProduct }>(
        `SELECT product_key FROM billing.subscriptions WHERE id=$1`,
        [original.subscription_id],
      );
      await client.query(
        `UPDATE billing.subscriptions SET status='canceled', canceled_at=now(),
                cancel_at_period_end=false, updated_at=now()
          WHERE id=$1`,
        [original.subscription_id],
      );
      if (subscription.rows[0])
        await revokeUnspentPlanCreditsTx(
          client,
          original.billing_account_id,
          subscription.rows[0].product_key,
          original.subscription_id,
          "Full refund",
        );
    }
    if (!original.subscription_id && original.checkout_id) {
      const checkout = await client.query<{ product_key: BillingProduct; kind: string }>(
        `SELECT product_key, kind FROM billing.checkouts WHERE id=$1`,
        [original.checkout_id],
      );
      const checkoutRow = checkout.rows[0];
      if (checkoutRow?.kind === "credit_pack") {
        const revoked = await revokeUnspentPurchaseCreditsTx(
          client,
          original.billing_account_id,
          checkoutRow.product_key,
          event.transactionReference,
          "Full refund",
        );
        purchaseRevocations.push({ product: checkoutRow.product_key, ...revoked });
      }
    }
    await client.query(
      `INSERT INTO billing.provider_transactions(
         id, billing_account_id, provider, provider_transaction_id, reference,
         kind, status, amount_minor, currency, invoice_id, subscription_id, payload
       ) VALUES($1,$2,$3,$4,$5,'refund','succeeded',$6,$7,$8,$9,$10)
       ON CONFLICT (provider, provider_transaction_id) DO NOTHING`,
      [
        `ptx_${randomUUID()}`,
        original.billing_account_id,
        provider.name,
        `${provider.name}-refund-${event.transactionReference}`,
        event.transactionReference,
        total.toString(),
        original.currency,
        original.invoice_id,
        original.subscription_id,
        jsonStringify(event),
      ],
    );
    const invoiceDetails = await invoiceNotificationDetails(client, original.invoice_id!);
    await enqueueNotificationTx(client, {
      billingAccountId: original.billing_account_id,
      eventKey: `invoice:${original.invoice_id}:refund:${event.transactionReference}:full`,
      kind: "refund",
      payload: {
        invoiceId: original.invoice_id,
        invoiceNumber: invoiceDetails?.invoiceNumber ?? null,
        amountMinor: total.toString(),
        currency: original.currency,
        status: "refunded",
        reference: event.transactionReference,
      },
    });
    await bumpEntitlementRevision(client, original.billing_account_id);
  });
  for (const revocation of purchaseRevocations) {
    if (revocation.revoked < revocation.granted)
      await recordIssue(pool, {
        billingAccountId: original.billing_account_id,
        provider: provider.name,
        resourceType: "credit_pack",
        resourceId: event.transactionReference,
        issueType: "credit_pack_refund_consumed_credits",
        details: {
          product: revocation.product,
          grantedMicroUsd: revocation.granted.toString(),
          revokedMicroUsd: revocation.revoked.toString(),
          consumedMicroUsd: (revocation.granted - revocation.revoked).toString(),
        },
      });
  }
  return true;
}

export async function processProviderEvent(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  event: ProviderEvent,
): Promise<boolean> {
  switch (event.kind) {
    case "charge_succeeded": {
      const checkout = await pool.query<CheckoutRow>(
        `SELECT ${CHECKOUT_COLUMNS}
           FROM billing.checkouts WHERE provider=$1 AND reference=$2`,
        [provider.name, event.reference],
      );
      if (checkout.rows[0]) {
        await activateCheckout(pool, config, provider, checkout.rows[0], {
          successful: true,
          reference: event.reference,
          amountMinor: event.amountMinor,
          currency: event.currency,
          customerId: event.customerId,
          providerCustomerId: event.providerCustomerId,
          subscriptionId: event.subscriptionId,
          providerTransactionId: event.transactionId,
          providerAuthorizationId: null,
        });
        return true;
      }
      return processRecurringCharge(pool, config, provider, event);
    }
    case "subscription_created": {
      const existing = await pool.query<{
        id: string;
        billing_account_id: string;
        status: string;
        provider_subscription_id: string | null;
      }>(
        `SELECT s.id, s.billing_account_id, s.status, s.provider_subscription_id
           FROM billing.subscriptions s
           JOIN billing.plan_versions v ON v.id=s.plan_version_id
           LEFT JOIN billing.plan_provider_prices pp
             ON pp.plan_version_id=v.id AND pp.provider=$1 AND pp.active=true
          WHERE s.provider=$1 AND s.provider_customer_id=$2
            AND (v.paystack_plan_code=$3 OR pp.external_price_id=$3)
          ORDER BY (s.status IN ('trialing','active','past_due','grace')) DESC,
                   s.created_at DESC
          LIMIT 1`,
        [provider.name, event.customerId, event.planCode],
      );
      if (!existing.rows[0]) {
        await recordIssue(pool, {
          billingAccountId: null,
          provider: provider.name,
          resourceType: "subscription",
          resourceId: event.subscriptionId,
          issueType: "unmatched_subscription_created",
          details: event,
        });
        return false;
      }
      const matched = existing.rows[0];
      return transaction(pool, async (client) => {
        await lockSubscriptionLifecycleTx(client, matched.billing_account_id);
        const locked = await client.query<SubscriptionRow>(
          `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
          [matched.id],
        );
        const sub = locked.rows[0];
        if (!sub) return false;
        const placeholder =
          !sub.provider_subscription_id ||
          sub.provider_subscription_id.startsWith(`${provider.name}-charge:`);
        if (
          !placeholder &&
          sub.provider_subscription_id !== event.subscriptionId
        ) {
          await recordIssue(client, {
            billingAccountId: sub.billing_account_id,
            provider: provider.name,
            resourceType: "subscription",
            resourceId: sub.id,
            issueType: "subscription_code_mismatch",
            details: {
              existingSubscriptionId: sub.provider_subscription_id,
              receivedSubscriptionId: event.subscriptionId,
            },
          });
          return true;
        }
        if (placeholder) {
          await client.query(
            `UPDATE billing.subscriptions
                SET provider_subscription_id=$2,
                    status=CASE WHEN status='canceled' THEN 'canceled' ELSE 'active' END,
                    updated_at=now()
              WHERE id=$1`,
            [sub.id, event.subscriptionId],
          );
          if (sub.status === "canceled")
            await recordIssue(client, {
              billingAccountId: sub.billing_account_id,
              provider: provider.name,
              resourceType: "subscription",
              resourceId: sub.id,
              issueType: "subscription_created_after_cancel",
              details: { subscriptionId: event.subscriptionId },
            });
        }
        await bumpEntitlementRevision(client, sub.billing_account_id);
        return true;
      });
    }
    case "subscription_not_renewing":
      return applyProviderCancellation(
        pool,
        provider.name,
        event.subscriptionId,
      );
    case "subscription_disabled":
      return applyProviderCancellation(
        pool,
        provider.name,
        event.subscriptionId,
      );
    case "invoice_payment_failed":
      return applyPaymentFailure(pool, provider.name, event.subscriptionId);
    case "refund_processed":
      return processRefund(pool, provider, event);
    case "dispute_opened": {
      const charge = await pool.query<{
        billing_account_id: string;
        checkout_id: string | null;
      }>(
        `SELECT billing_account_id, checkout_id FROM billing.provider_transactions
          WHERE provider=$1 AND reference=$2 AND kind='charge'
          ORDER BY created_at DESC LIMIT 1`,
        [provider.name, event.transactionReference],
      );
      const chargeRow = charge.rows[0] ?? null;
      const disputed = await transaction(pool, async (client) => {
        if (!chargeRow?.checkout_id) return null;
        const checkout = await client.query<{ product_key: BillingProduct; kind: string }>(
          `SELECT product_key, kind FROM billing.checkouts WHERE id=$1`,
          [chargeRow.checkout_id],
        );
        const checkoutRow = checkout.rows[0];
        if (checkoutRow?.kind !== "credit_pack") return null;
        const revoked = await revokeUnspentPurchaseCreditsTx(
          client,
          chargeRow.billing_account_id,
          checkoutRow.product_key,
          event.transactionReference,
          "Payment disputed",
        );
        if (revoked.revoked > 0n) {
          await client.query(
            `UPDATE billing.accounts
                SET entitlements_revision=entitlements_revision+1, updated_at=now()
              WHERE id=$1`,
            [chargeRow.billing_account_id],
          );
        }
        return { product: checkoutRow.product_key, ...revoked };
      });
      await recordIssue(pool, {
        billingAccountId: chargeRow?.billing_account_id ?? null,
        provider: provider.name,
        resourceType: "transaction",
        resourceId: event.transactionReference,
        issueType: "dispute_opened",
        details: {
          ...event,
          ...(disputed
            ? {
                grantedMicroUsd: disputed.granted.toString(),
                revokedMicroUsd: disputed.revoked.toString(),
              }
            : {}),
        },
      });
      if (disputed && disputed.revoked < disputed.granted)
        await recordIssue(pool, {
          billingAccountId: chargeRow?.billing_account_id ?? null,
          provider: provider.name,
          resourceType: "credit_pack",
          resourceId: event.transactionReference,
          issueType: "credit_pack_dispute_consumed_credits",
          details: {
            product: disputed.product,
            grantedMicroUsd: disputed.granted.toString(),
            revokedMicroUsd: disputed.revoked.toString(),
            consumedMicroUsd: (disputed.granted - disputed.revoked).toString(),
          },
        });
      return true;
    }
    case "ignored":
      return false;
  }
}

async function applyProviderCancellation(
  pool: Pool,
  providerName: string,
  providerSubscriptionId: string,
): Promise<boolean> {
  const found = await pool.query<{ id: string; billing_account_id: string }>(
    `SELECT id, billing_account_id FROM billing.subscriptions
      WHERE provider=$1 AND provider_subscription_id=$2
      ORDER BY created_at DESC LIMIT 1`,
    [providerName, providerSubscriptionId],
  );
  if (!found.rows[0]) return false;
  return transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, found.rows[0]!.billing_account_id);
    const locked = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
      [found.rows[0]!.id],
    );
    const sub = locked.rows[0];
    if (!sub) return false;
    if (sub.status === "canceled") return true;
    const now = new Date();
    const periodEndFuture =
      sub.current_period_end != null &&
      sub.current_period_end.getTime() > now.getTime();
    if (periodEndFuture || sub.scheduled_plan_version_id) {
      // A provider disable/not-renew event after a local cancellation request
      // must not remove access the customer already paid for. The worker
      // sweep, or the scheduled downgrade pass, acts at period end.
      await client.query(
        `UPDATE billing.subscriptions
            SET cancel_at_period_end=true, updated_at=now()
          WHERE id=$1`,
        [sub.id],
      );
    } else {
      await client.query(
        `UPDATE billing.subscriptions
            SET status='canceled', cancel_at_period_end=false,
                canceled_at=COALESCE(canceled_at, now()), updated_at=now()
          WHERE id=$1`,
        [sub.id],
      );
    }
    await bumpEntitlementRevision(client, sub.billing_account_id);
    return true;
  });
}

async function applyPaymentFailure(
  pool: Pool,
  providerName: string,
  providerSubscriptionId: string,
): Promise<boolean> {
  const found = await pool.query<{ id: string; billing_account_id: string }>(
    `SELECT id, billing_account_id FROM billing.subscriptions
      WHERE provider=$1 AND provider_subscription_id=$2
      ORDER BY created_at DESC LIMIT 1`,
    [providerName, providerSubscriptionId],
  );
  if (!found.rows[0]) return false;
  return transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, found.rows[0]!.billing_account_id);
    const locked = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
      [found.rows[0]!.id],
    );
    const sub = locked.rows[0];
    if (!sub) return false;
    if (sub.status === "canceled") return true;
    const deadline = sub.grace_ends_at ?? graceDeadline(new Date());
    if (sub.status !== "past_due" || !sub.grace_ends_at) {
      await client.query(
        `UPDATE billing.subscriptions
            SET status='past_due', grace_ends_at=$2, updated_at=now()
          WHERE id=$1`,
        [sub.id, deadline],
      );
      const plan = await planNotificationDetails(client, sub.plan_version_id);
      await enqueueNotificationTx(client, {
        billingAccountId: sub.billing_account_id,
        eventKey: `subscription:${sub.id}:renewal_failed:${deadline.toISOString()}`,
        kind: "renewal_failure",
        payload: {
          planName: plan?.name ?? null,
          amountMinor: plan?.totalMinor ?? null,
          currency: plan?.currency ?? null,
          graceEndsAt: deadline.toISOString(),
        },
      });
      await bumpEntitlementRevision(client, sub.billing_account_id);
    }
    return true;
  });
}

export async function recordIssue(
  pool: Pool | PoolClient,
  input: {
    billingAccountId: string | null;
    provider: string;
    resourceType: string;
    resourceId: string;
    issueType: string;
    details: unknown;
  },
): Promise<void> {
  const fingerprint = `${input.provider}:${input.resourceType}:${input.resourceId}:${input.issueType}`;
  await pool.query(
    `INSERT INTO billing.reconciliation_issues(
       id, fingerprint, billing_account_id, provider, resource_type, resource_id,
       issue_type, details
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (fingerprint) DO UPDATE SET
       details=EXCLUDED.details, updated_at=now(),
       status=CASE WHEN billing.reconciliation_issues.status='resolved' THEN 'open' ELSE billing.reconciliation_issues.status END`,
    [
      `rci_${randomUUID()}`,
      fingerprint,
      input.billingAccountId,
      input.provider,
      input.resourceType,
      input.resourceId,
      input.issueType,
      jsonStringify(input.details ?? {}),
    ],
  );
}

export async function reconcileSubscription(
  pool: Pool,
  provider: BillingProvider,
  subscriptionId: string,
  config?: BillingConfig,
): Promise<{ updated: boolean; status: string }> {
  const subscription = await pool.query<SubscriptionRow>(
    `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1`,
    [subscriptionId],
  );
  if (!subscription.rows[0]?.provider_subscription_id)
    return { updated: false, status: "unmanaged" };
  const current = subscription.rows[0];
  if (current.status === "canceled")
    return { updated: false, status: "canceled" };
  const verified = await provider.verifySubscription(
    current.provider_subscription_id!,
  );
  const normalized = internalState(verified.state);
  if (!normalized) {
    await recordIssue(pool, {
      billingAccountId: current.billing_account_id,
      provider: provider.name,
      resourceType: "subscription",
      resourceId: current.id,
      issueType: "unknown_provider_status",
      details: { state: verified.state },
    });
    return { updated: false, status: verified.state };
  }
  return transaction(pool, async (client) => {
    await lockSubscriptionLifecycleTx(client, current.billing_account_id);
    const locked = await client.query<SubscriptionRow>(
      `SELECT ${SUBSCRIPTION_COLUMNS} FROM billing.subscriptions WHERE id=$1 FOR UPDATE`,
      [current.id],
    );
    const sub = locked.rows[0];
    if (!sub) missing("Subscription not found");
    if (sub.status === "canceled")
      return { updated: false, status: "canceled" };
    const now = new Date();
    let targetStatus: SubscriptionRow["status"] = sub.status;
    let targetCancel = sub.cancel_at_period_end;
    let targetGrace = sub.grace_ends_at;
    let targetCanceledAt = sub.canceled_at;
    switch (verified.state) {
      case "active":
        targetStatus = "active";
        targetGrace = null;
        // Preserve a local cancel-at-period-end request while the provider
        // catches up to the disable.
        break;
      case "non-renewing":
        targetCancel = true;
        if (sub.status === "past_due" || sub.status === "grace") {
          targetStatus = sub.status;
        } else {
          targetStatus = "active";
          targetGrace = null;
        }
        break;
      case "attention":
        targetStatus = "past_due";
        targetGrace = sub.grace_ends_at ?? graceDeadline(now);
        break;
      case "completed":
      case "cancelled":
        targetCancel = true;
        if (
          sub.current_period_end &&
          sub.current_period_end.getTime() > now.getTime()
        ) {
          if (sub.status === "trialing") targetStatus = "active";
        } else {
          targetStatus = "canceled";
          targetCancel = false;
          targetCanceledAt = sub.canceled_at ?? now;
        }
        break;
    }
    const verifiedStart = verified.currentPeriodStart;
    const verifiedEnd = verified.currentPeriodEnd;
    const periodStart = verifiedStart ?? sub.current_period_start;
    const periodEnd = verifiedEnd ?? sub.current_period_end;
    const periodAdvanced = Boolean(
      verifiedStart &&
        verifiedEnd &&
        (!sub.current_period_end ||
          (verifiedStart.getTime() >=
            sub.current_period_end.getTime() - 60_000 &&
            verifiedEnd.getTime() > sub.current_period_end.getTime())),
    );
    let recoveryInvoiceId: string | null = null;
    let recoveryInvoiceNumber: string | null = null;
    let recoveryPlanName: string | null = null;
    let recoveryAmount: string | null = null;
    let recoveryCurrency: string | null = null;
    if (
      periodAdvanced &&
      config &&
      verifiedStart &&
      verifiedEnd &&
      (verified.state === "active" || verified.state === "non-renewing")
    ) {
      const plan = await getPlanVersionById(client, sub.plan_version_id);
      recoveryPlanName = plan.plan_name;
      recoveryAmount = planGross(plan).toString();
      recoveryCurrency = plan.currency;
      const existingInvoice = await client.query<{ id: string; invoice_number: string }>(
        `SELECT id, invoice_number FROM billing.invoices
          WHERE ($1::text IS NOT NULL AND provider=$2 AND provider_invoice_id=$1)
             OR (subscription_id=$3 AND period_start=$4)
          LIMIT 1`,
        [
          verified.providerInvoiceId,
          provider.name,
          sub.id,
          verifiedStart,
        ],
      );
      if (existingInvoice.rows[0]) {
        recoveryInvoiceId = existingInvoice.rows[0].id;
        recoveryInvoiceNumber = existingInvoice.rows[0].invoice_number;
      } else {
        const expected = planGross(plan);
        const invoice = await createInvoiceTx(
          client,
          {
            billingAccountId: sub.billing_account_id,
            subscriptionId: sub.id,
            checkoutId: null,
            plan,
            periodStart: verifiedStart,
            periodEnd: verifiedEnd,
            provider: provider.name,
            providerInvoiceId: verified.providerInvoiceId,
            providerTransactionId: `${provider.name}-renewal:${verifiedStart.toISOString()}`,
            status: "paid",
            metadata: {
              recurring: true,
              renewalRecovered: true,
              providerInvoiceId: verified.providerInvoiceId,
            },
          },
          config,
        );
        recoveryInvoiceId = invoice.id;
        recoveryInvoiceNumber = invoice.invoice_number;
        await client.query(
          `INSERT INTO billing.provider_transactions(
             id, billing_account_id, provider, provider_transaction_id, reference,
             kind, status, amount_minor, currency, invoice_id, subscription_id, payload
           ) VALUES($1,$2,$3,$4,$5,'charge','succeeded',$6,$7,$8,$9,$10)
           ON CONFLICT (provider, provider_transaction_id) DO NOTHING`,
          [
            `ptx_${randomUUID()}`,
            sub.billing_account_id,
            provider.name,
            `${provider.name}-renewal:${verifiedStart.toISOString()}`,
            `${provider.name}-renewal:${verifiedStart.toISOString()}`,
            expected.toString(),
            plan.currency,
            invoice.id,
            sub.id,
            jsonStringify({
              recovered: true,
              providerInvoiceId: verified.providerInvoiceId,
              periodStart: verifiedStart.toISOString(),
              periodEnd: verifiedEnd.toISOString(),
            }),
          ],
        );
        const alreadyGranted = await client.query(
          `SELECT 1 FROM billing.credit_grants g
             JOIN billing.credit_accounts c ON c.id = g.account_id
            WHERE c.billing_account_id=$1 AND g.product_key=$2 AND g.source='PLAN'
              AND g.metadata->>'subscriptionId'=$3
              AND (g.idempotency_key=$4 OR (g.ends_at IS NOT NULL
                AND g.ends_at BETWEEN $5::timestamptz - interval '1 minute' AND $5::timestamptz + interval '1 minute'))
            LIMIT 1`,
          [
            sub.billing_account_id,
            plan.product_key,
            sub.id,
            `plan:${sub.id}:${verifiedStart.toISOString()}`,
            verifiedEnd,
          ],
        );
        if (!alreadyGranted.rowCount)
          await grantPlanCredits(
            client,
            sub.billing_account_id,
            plan.product_key,
            plan,
            sub.id,
            verifiedStart,
            verifiedEnd,
            `plan:${sub.id}:${verifiedStart.toISOString()}`,
          );
      }
      if (verified.state === "active") {
        targetStatus = "active";
        targetGrace = null;
      }
      await recordIssue(client, {
        billingAccountId: sub.billing_account_id,
        provider: provider.name,
        resourceType: "subscription",
        resourceId: sub.id,
        issueType: "renewal_recovered_by_reconciliation",
        details: {
          periodStart: verifiedStart.toISOString(),
          periodEnd: verifiedEnd.toISOString(),
          providerInvoiceId: verified.providerInvoiceId,
        },
      });
    }
    await client.query(
      `UPDATE billing.subscriptions
          SET status=$2, cancel_at_period_end=$3, grace_ends_at=$4,
              canceled_at=$5,
              current_period_start=COALESCE($6,current_period_start),
              current_period_end=COALESCE($7,current_period_end),
              updated_at=now()
        WHERE id=$1`,
      [
        sub.id,
        targetStatus,
        targetCancel,
        targetGrace,
        targetCanceledAt,
        periodStart,
        periodEnd,
      ],
    );
    if (
      (sub.status === "past_due" || sub.status === "grace") &&
      targetStatus === "active" &&
      recoveryInvoiceId
    ) {
      await enqueueNotificationTx(client, {
        billingAccountId: sub.billing_account_id,
        eventKey: `subscription:${sub.id}:renewal_recovered:${recoveryInvoiceId}`,
        kind: "renewal_recovery",
        payload: {
          planName: recoveryPlanName,
          amountMinor: recoveryAmount,
          currency: recoveryCurrency,
          invoiceId: recoveryInvoiceId,
          invoiceNumber: recoveryInvoiceNumber,
        },
      });
    }
    if (
      normalized.status !== sub.status ||
      verified.currentPeriodEnd?.getTime() !== sub.current_period_end?.getTime()
    )
      await recordIssue(client, {
        billingAccountId: sub.billing_account_id,
        provider: provider.name,
        resourceType: "subscription",
        resourceId: sub.id,
        issueType: "state_mismatch",
        details: {
          internalStatus: sub.status,
          providerState: verified.state,
          correctedStatus: targetStatus,
        },
      });
    await bumpEntitlementRevision(client, sub.billing_account_id);
    return { updated: true, status: targetStatus };
  });
}

function internalState(
  state: string,
): { status: "active" | "past_due" | "canceled"; cancelAtPeriodEnd: boolean } | null {
  switch (state) {
    case "active":
      return { status: "active", cancelAtPeriodEnd: false };
    case "non-renewing":
      return { status: "active", cancelAtPeriodEnd: true };
    case "attention":
      return { status: "past_due", cancelAtPeriodEnd: false };
    case "completed":
    case "cancelled":
      return { status: "canceled", cancelAtPeriodEnd: false };
    default:
      return null;
  }
}

export async function expireTrialsAndGrace(
  pool: Pool,
  config: BillingConfig,
): Promise<{ trialsExpired: number; graceExpired: number }> {
  const trials = await pool.query<{
    id: string;
    billing_account_id: string;
    product_key: BillingProduct;
  }>(
    `SELECT id, billing_account_id, product_key FROM billing.subscriptions
      WHERE status='trialing' AND trial_ends_at IS NOT NULL AND trial_ends_at<=now()
      LIMIT 100`,
  );
  let trialsExpired = 0;
  for (const trial of trials.rows) {
    const freePlan = config.freePlanKey;
    let expired = false;
    if (freePlan) {
      try {
        expired = await transaction(pool, async (client) => {
          await lockSubscriptionLifecycleTx(client, trial.billing_account_id);
          const locked = await client.query<{
            status: string;
            trial_ends_at: Date | null;
            plan_version_id: string;
          }>(
            `SELECT status, trial_ends_at, plan_version_id FROM billing.subscriptions
              WHERE id=$1 FOR UPDATE`,
            [trial.id],
          );
          const sub = locked.rows[0];
          if (
            !sub ||
            sub.status !== "trialing" ||
            !sub.trial_ends_at ||
            sub.trial_ends_at.getTime() > Date.now()
          )
            return false;
          const plan = await planNotificationDetails(client, sub.plan_version_id);
          await assignPlanTx(client, {
            accountId: trial.billing_account_id,
            planKey: freePlan,
            status: "active",
            reason: "Trial ended",
          });
          await enqueueNotificationTx(client, {
            billingAccountId: trial.billing_account_id,
            eventKey: `subscription:${trial.id}:trial_expired:${sub.trial_ends_at.toISOString()}`,
            kind: "trial_expiry",
            payload: {
              planName: plan?.name ?? null,
              endedAt: sub.trial_ends_at.toISOString(),
              fallbackPlanName: await planNameByKey(client, freePlan),
            },
          });
          return true;
        });
      } catch {
        expired = false;
      }
    }
    if (!expired) {
      expired = await transaction(pool, async (client) => {
        await lockSubscriptionLifecycleTx(client, trial.billing_account_id);
        const locked = await client.query<{
          status: string;
          trial_ends_at: Date | null;
          product_key: BillingProduct;
          plan_version_id: string;
        }>(
          `SELECT status, trial_ends_at, product_key, plan_version_id FROM billing.subscriptions
            WHERE id=$1 FOR UPDATE`,
          [trial.id],
        );
        const sub = locked.rows[0];
        if (
          !sub ||
          sub.status !== "trialing" ||
          !sub.trial_ends_at ||
          sub.trial_ends_at.getTime() > Date.now()
        )
          return false;
        const plan = await planNotificationDetails(client, sub.plan_version_id);
        await client.query(
          `UPDATE billing.subscriptions
              SET status='canceled', canceled_at=now(),
                  cancel_at_period_end=false, updated_at=now()
            WHERE id=$1`,
          [trial.id],
        );
        await revokeUnspentPlanCreditsTx(
          client,
          trial.billing_account_id,
          sub.product_key,
          trial.id,
          "Trial ended",
        );
        await enqueueNotificationTx(client, {
          billingAccountId: trial.billing_account_id,
          eventKey: `subscription:${trial.id}:trial_expired:${sub.trial_ends_at.toISOString()}`,
          kind: "trial_expiry",
          payload: {
            planName: plan?.name ?? null,
            endedAt: sub.trial_ends_at.toISOString(),
            fallbackPlanName: null,
          },
        });
        await bumpEntitlementRevision(client, trial.billing_account_id);
        return true;
      });
    }
    if (expired) trialsExpired++;
  }
  const grace = await pool.query<{ id: string; billing_account_id: string }>(
    `SELECT id, billing_account_id FROM billing.subscriptions
      WHERE status IN ('past_due','grace')
        AND grace_ends_at IS NOT NULL AND grace_ends_at<=now()
      LIMIT 100`,
  );
  let graceExpired = 0;
  for (const subscription of grace.rows) {
    const expired = await transaction(pool, async (client) => {
      await lockSubscriptionLifecycleTx(client, subscription.billing_account_id);
      const locked = await client.query<{
        status: string;
        grace_ends_at: Date | null;
        plan_version_id: string;
      }>(
        `SELECT status, grace_ends_at, plan_version_id FROM billing.subscriptions
          WHERE id=$1 FOR UPDATE`,
        [subscription.id],
      );
      const sub = locked.rows[0];
      if (
        !sub ||
        !["past_due", "grace"].includes(sub.status) ||
        !sub.grace_ends_at ||
        sub.grace_ends_at.getTime() > Date.now()
      )
        return false;
      const plan = await planNotificationDetails(client, sub.plan_version_id);
      await client.query(
        `UPDATE billing.subscriptions
            SET status='canceled', canceled_at=now(),
                cancel_at_period_end=false, updated_at=now()
          WHERE id=$1`,
        [subscription.id],
      );
      await enqueueNotificationTx(client, {
        billingAccountId: subscription.billing_account_id,
        eventKey: `subscription:${subscription.id}:canceled:grace_expired:${sub.grace_ends_at.toISOString()}`,
        kind: "subscription_canceled",
        payload: {
          planName: plan?.name ?? null,
          effectiveAt: sub.grace_ends_at.toISOString(),
        },
      });
      await bumpEntitlementRevision(client, subscription.billing_account_id);
      return true;
    });
    if (expired) graceExpired++;
  }
  return { trialsExpired, graceExpired };
}

export async function checkoutForAccount(
  pool: Pool,
  accountId: string,
  reference: string,
): Promise<CheckoutRow> {
  const result = await pool.query<CheckoutRow>(
    `SELECT ${CHECKOUT_COLUMNS}
       FROM billing.checkouts
      WHERE reference=$1 AND billing_account_id=$2`,
    [reference, accountId],
  );
  if (!result.rows[0]) missing("Checkout not found");
  return result.rows[0];
}
