import type { Pool } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingCheckoutInput,
  BillingCheckoutResult,
  BillingCheckoutVerification,
  BillingCreditPackCheckoutInput,
  BillingCreditPackCheckoutResult,
} from "@kasitek-labs/contracts";
import type { BillingConfig } from "./config.js";
import { assertReturnUrl } from "./config.js";
import { getAccountForTenant } from "./accounts.js";
import { getActivePlanVersion, resolveProviderPriceCode } from "./catalog.js";
import { getCreditPack } from "./credit-packs.js";
import { currentFeatureEntitlement } from "./entitlements.js";
import { taxBreakdown } from "./money.js";
import type { BillingProvider } from "./paystack.js";
import { activateCheckout, checkoutForAccount, recordIssue } from "./subscriptions.js";
import { CHECKOUT_COLUMNS, type CheckoutRow } from "./types.js";
import { bad, conflict, forbidden, text } from "./util.js";

export async function createCheckout(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  input: BillingCheckoutInput,
): Promise<BillingCheckoutResult> {
  const { account } = await getAccountForTenant(pool, input.product, input.tenantId);
  const plan = await getActivePlanVersion(
    pool,
    text(input.planKey, "Plan key", 80),
    account.currency,
  );
  if (plan.product_key !== "kasitek")
    bad("Only unified kasitek plans can be checked out");
  if (BigInt(plan.amount_minor) <= 0n)
    bad("This plan does not have a checkout amount");
  const priceCode = await resolveProviderPriceCode(
    pool,
    plan.id,
    provider.name,
    plan.currency,
  );
  if (!priceCode)
    bad(`This plan is not connected to ${provider.name} yet`);
  const idempotencyKey = text(input.idempotencyKey, "Checkout idempotency key", 128);
  const email = account.billing_email;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    bad("The billing account email is invalid");
  const returnUrl = assertReturnUrl(
    text(input.returnUrl, "Checkout return URL", 2048),
    config.returnOrigins,
  );
  const expected = taxBreakdown(
    BigInt(plan.amount_minor),
    plan.tax_inclusive,
    plan.tax_rate_bps,
  ).totalMinor;

  const existing = await pool.query<CheckoutRow>(
    `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts
      WHERE billing_account_id=$1 AND provider=$2 AND idempotency_key=$3`,
    [account.id, provider.name, idempotencyKey],
  );
  if (existing.rows[0]) {
    const checkout = existing.rows[0];
    if (checkout.kind !== "subscription" || checkout.plan_version_id !== plan.id)
      conflict("Checkout idempotency key is already used for another plan");
    if (checkout.status === "completed" || checkout.status === "pending") {
      if (!checkout.authorization_url && checkout.status === "pending")
        conflict("Checkout is still being initialised");
      return {
        reference: checkout.reference,
        authorizationUrl: checkout.authorization_url ?? "",
        planKey: plan.plan_key,
        reused: true,
      };
    }
    conflict("Checkout already failed; use a new idempotency key");
  }

  const reference = `ks_${randomUUID().replaceAll("-", "")}`;
  const inserted = await pool.query<CheckoutRow>(
    `INSERT INTO billing.checkouts(
       id, reference, idempotency_key, billing_account_id, plan_version_id,
       product_key, provider, status, return_url, expected_amount_minor,
       expected_currency, expected_tax_inclusive, expected_tax_rate_bps
     ) VALUES($1,$2,$3,$4,$5,'kasitek',$6,'pending',$7,$8,$9,$10,$11)
     ON CONFLICT (billing_account_id, provider, idempotency_key) DO NOTHING
     RETURNING ${CHECKOUT_COLUMNS}`,
    [
      `chk_${randomUUID()}`,
      reference,
      idempotencyKey,
      account.id,
      plan.id,
      provider.name,
      returnUrl,
      expected.toString(),
      plan.currency,
      plan.tax_inclusive,
      plan.tax_rate_bps,
    ],
  );
  let checkout = inserted.rows[0];
  if (!checkout) {
    const current = await pool.query<CheckoutRow>(
      `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts
        WHERE billing_account_id=$1 AND provider=$2 AND idempotency_key=$3`,
      [account.id, provider.name, idempotencyKey],
    );
    checkout = current.rows[0];
    if (!checkout) conflict("Checkout could not be created");
    if (checkout.kind !== "subscription" || checkout.plan_version_id !== plan.id)
      conflict("Checkout idempotency key is already used for another checkout or plan");
    return {
      reference: checkout.reference,
      authorizationUrl: checkout.authorization_url ?? "",
      planKey: plan.plan_key,
      reused: true,
    };
  }

  try {
    const initialized = await provider.initializeCheckout({
      email,
      planCode: priceCode,
      amountMinor: expected,
      currency: plan.currency,
      reference,
      callbackUrl: returnUrl,
      metadata: {
        billingAccountId: account.id,
        product: "kasitek",
        originProduct: input.product,
        tenantId: input.tenantId,
        planKey: plan.plan_key,
        planVersion: plan.version,
      },
    });
    if (initialized.reference !== reference)
      throw new Error("Payment provider returned a different checkout reference");
    await pool.query(
      `UPDATE billing.checkouts
          SET authorization_url=$2, provider_response=$3::jsonb, updated_at=now()
        WHERE id=$1`,
      [checkout.id, initialized.authorizationUrl, JSON.stringify({ reference: initialized.reference })],
    );
    return {
      reference: initialized.reference,
      authorizationUrl: initialized.authorizationUrl,
      planKey: plan.plan_key,
      reused: false,
    };
  } catch (error) {
    await pool.query(
      `UPDATE billing.checkouts SET status='failed', updated_at=now() WHERE id=$1`,
      [checkout.id],
    );
    throw error;
  }
}

export async function createCreditPackCheckout(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  input: BillingCreditPackCheckoutInput,
): Promise<BillingCreditPackCheckoutResult> {
  const { account } = await getAccountForTenant(pool, input.product, input.tenantId);
  const pack = await getCreditPack(
    pool,
    text(input.packKey, "Credit pack key", 120),
  );
  const email = input.email?.trim() || account.billing_email;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    bad("The billing account email is invalid");
  const returnUrl = assertReturnUrl(
    text(input.returnUrl, "Checkout return URL", 2048),
    config.returnOrigins,
  );
  const idempotencyKey = text(input.idempotencyKey, "Checkout idempotency key", 128);
  const expected = taxBreakdown(
    BigInt(pack.amount_minor),
    pack.tax_inclusive,
    pack.tax_rate_bps,
  ).totalMinor;

  const existing = await pool.query<CheckoutRow>(
    `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts
      WHERE billing_account_id=$1 AND provider=$2 AND idempotency_key=$3`,
    [account.id, provider.name, idempotencyKey],
  );
  if (existing.rows[0]) {
    const checkout = existing.rows[0];
    if (checkout.kind !== "credit_pack" || checkout.credit_pack_key !== pack.key)
      conflict("Checkout idempotency key is already used for another checkout");
    if (checkout.status === "completed" || checkout.status === "pending") {
      if (!checkout.authorization_url && checkout.status === "pending")
        conflict("Checkout is still being initialised");
      return {
        reference: checkout.reference,
        authorizationUrl: checkout.authorization_url ?? "",
        packKey: pack.key,
        reused: true,
      };
    }
    conflict("Checkout already failed; use a new idempotency key");
  }

  const entitlement = await currentFeatureEntitlement(
    pool,
    account.id,
    input.product,
    "platform.feature.credit_topups",
  );
  if (!entitlement.allowed)
    forbidden("Credit top-ups are not included in this account's current plan");

  const reference = `ks_${randomUUID().replaceAll("-", "")}`;
  const inserted = await pool.query<CheckoutRow>(
    `INSERT INTO billing.checkouts(
       id, reference, idempotency_key, billing_account_id, kind, plan_version_id,
       credit_pack_key, product_key, provider, status, return_url,
       expected_amount_minor, expected_currency, expected_tax_inclusive,
       expected_tax_rate_bps
     ) VALUES($1,$2,$3,$4,'credit_pack',NULL,$5,'kasitek',$6,'pending',$7,$8,$9,$10,$11)
     ON CONFLICT (billing_account_id, provider, idempotency_key) DO NOTHING
     RETURNING ${CHECKOUT_COLUMNS}`,
    [
      `chk_${randomUUID()}`,
      reference,
      idempotencyKey,
      account.id,
      pack.key,
      provider.name,
      returnUrl,
      expected.toString(),
      pack.currency,
      pack.tax_inclusive,
      pack.tax_rate_bps,
    ],
  );
  let checkout = inserted.rows[0];
  if (!checkout) {
    const current = await pool.query<CheckoutRow>(
      `SELECT ${CHECKOUT_COLUMNS} FROM billing.checkouts
        WHERE billing_account_id=$1 AND provider=$2 AND idempotency_key=$3`,
      [account.id, provider.name, idempotencyKey],
    );
    checkout = current.rows[0];
    if (!checkout) conflict("Checkout could not be created");
    if (checkout.kind !== "credit_pack" || checkout.credit_pack_key !== pack.key)
      conflict("Checkout idempotency key is already used for another checkout");
    return {
      reference: checkout.reference,
      authorizationUrl: checkout.authorization_url ?? "",
      packKey: pack.key,
      reused: true,
    };
  }

  try {
    const initialized = await provider.initializeCheckout({
      email,
      amountMinor: expected,
      currency: pack.currency,
      reference,
      callbackUrl: returnUrl,
      metadata: {
        kind: "credit_pack",
        packKey: pack.key,
        creditsMicroUsd: pack.credits_micro_usd,
        billingAccountId: account.id,
        product: "kasitek",
        originProduct: input.product,
        tenantId: input.tenantId,
      },
    });
    if (initialized.reference !== reference)
      throw new Error("Payment provider returned a different checkout reference");
    await pool.query(
      `UPDATE billing.checkouts
          SET authorization_url=$2, provider_response=$3::jsonb, updated_at=now()
        WHERE id=$1`,
      [checkout.id, initialized.authorizationUrl, JSON.stringify({ reference: initialized.reference })],
    );
    return {
      reference: initialized.reference,
      authorizationUrl: initialized.authorizationUrl,
      packKey: pack.key,
      reused: false,
    };
  } catch (error) {
    await pool.query(
      `UPDATE billing.checkouts SET status='failed', updated_at=now() WHERE id=$1`,
      [checkout.id],
    );
    throw error;
  }
}

export async function verifyCheckout(
  pool: Pool,
  config: BillingConfig,
  provider: BillingProvider,
  input: {
    product: BillingCheckoutInput["product"];
    tenantId: string;
    reference: string;
  },
): Promise<BillingCheckoutVerification> {
  const { account } = await getAccountForTenant(pool, input.product, input.tenantId);
  const checkout = await checkoutForAccount(
    pool,
    account.id,
    text(input.reference, "Checkout reference", 256),
  );
  if (checkout.status === "completed") {
    const invoice = await pool.query<{ id: string; subscription_id: string | null }>(
      `SELECT id, subscription_id FROM billing.invoices WHERE checkout_id=$1`,
      [checkout.id],
    );
    return {
      reference: checkout.reference,
      status: "completed",
      subscriptionId: invoice.rows[0]?.subscription_id ?? null,
      invoiceId: invoice.rows[0]?.id ?? null,
      kind: checkout.kind,
      ...(checkout.kind === "credit_pack"
        ? { creditPackKey: checkout.credit_pack_key }
        : {}),
    };
  }
  if (checkout.status !== "pending")
    return {
      reference: checkout.reference,
      status: "failed",
      subscriptionId: null,
      invoiceId: null,
      kind: checkout.kind,
    };
  const verification = await provider.verifyTransaction(checkout.reference);
  if (verification.reference !== checkout.reference) {
    await recordIssue(pool, {
      billingAccountId: account.id,
      provider: provider.name,
      resourceType: "checkout",
      resourceId: checkout.reference,
      issueType: "reference_mismatch",
      details: {
        expectedReference: checkout.reference,
        receivedReference: verification.reference,
      },
    });
    conflict("Payment reference did not match the checkout");
  }
  if (!verification.successful)
    return {
      reference: checkout.reference,
      status: "pending",
      subscriptionId: null,
      invoiceId: null,
      kind: checkout.kind,
    };
  const activated = await activateCheckout(
    pool,
    config,
    provider,
    checkout,
    verification,
  );
  return {
    reference: checkout.reference,
    status: "completed",
    subscriptionId: activated.subscriptionId,
    invoiceId: activated.invoiceId,
    kind: activated.kind,
    ...(activated.kind === "credit_pack"
      ? {
          creditPackKey: activated.creditPackKey ?? null,
          creditsGrantedMicroUsd: activated.creditsGrantedMicroUsd ?? null,
        }
      : {}),
  };
}
