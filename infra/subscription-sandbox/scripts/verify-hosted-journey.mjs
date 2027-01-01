#!/usr/bin/env node
/**
 * Read-only verification of the completed hosted Paystack test-mode journey
 * (subscription purchase, credit-pack purchase, genuine HTTPS webhooks,
 * duplicate replay, receipt mail and refund state).
 *
 * Reads ignored runtime state:
 *   .runtime/subscription-sandbox/hosted-journey-state.json
 * and writes redacted evidence:
 *   .runtime/subscription-sandbox/hosted-journey-evidence.json (mode 0600)
 *
 * No secrets, card details, raw provider payloads or tokens are printed.
 */
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, chmodSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const runtimeDir = resolve(root, ".runtime/subscription-sandbox");
const statePath = resolve(runtimeDir, "hosted-journey-state.json");
const evidencePath = resolve(runtimeDir, "hosted-journey-evidence.json");
const envPath = resolve(runtimeDir, "env");
const requireBilling = createRequire(resolve(root, "services/billing/package.json"));
const pg = requireBilling("pg");

if (!existsSync(statePath)) {
  console.error("Missing .runtime/subscription-sandbox/hosted-journey-state.json");
  process.exit(1);
}
const state = JSON.parse(readFileSync(statePath, "utf8"));
const env = Object.fromEntries(
  readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .map((line) => /^([A-Z0-9_]+)=(.*)$/.exec(line.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2].replace(/^["']|["']$/g, "")]),
);

function redact(value) {
  if (typeof value !== "string") return value;
  if (/^ks_[a-f0-9]{20,}$/i.test(value))
    return `${value.slice(0, 7)}…${value.slice(-4)}`;
  if (/^(acct_|chk_|sub_|inv_|ptx_|crg_|crl_|ntf_|plv_)[a-f0-9-]{16,}$/i.test(value))
    return `${value.slice(0, 9)}…${value.slice(-4)}`;
  if (/^\d{7,}$/.test(value)) return `${value.slice(0, 3)}…${value.slice(-3)}`;
  return value
    .replace(/\bks_[a-f0-9]{20,}\b/gi, (match) => `${match.slice(0, 7)}…${match.slice(-4)}`)
    .replace(
      /\b(?:acct|chk|sub|inv|ptx|crg|crl|ntf|plv)_[a-f0-9-]{16,}\b/gi,
      (match) => `${match.slice(0, 9)}…${match.slice(-4)}`,
    )
    .replace(/:("?)(\d{5,})\b/g, (_, quote, digits) => `:${quote}${digits.slice(0, 3)}…${digits.slice(-3)}`);
}

const pool = new pg.Pool({ connectionString: env.BILLING_DATABASE_URL });
const growthPool = new pg.Pool({ connectionString: env.GROWTH_SANDBOX_DATABASE_URL });
const checks = {};

async function paystack(path) {
  const response = await fetch(`https://api.paystack.co${path}`, {
    headers: { authorization: `Bearer ${env.PAYSTACK_TEST_SECRET_KEY}` },
    signal: AbortSignal.timeout(20_000),
  });
  const payload = await response.json().catch(() => null);
  return { httpStatus: response.status, ok: response.ok, payload };
}

try {
  const org = await growthPool.query(
    `SELECT o.id, o.name, om.role, u.email
       FROM "Organization" o
       JOIN "OrganizationMember" om ON om."orgId" = o.id
       JOIN "User" u ON u.id = om."userId"
      WHERE o.id = $1 AND u.email = $2`,
    [state.organizationId, state.mailbox],
  );
  checks.organization = {
    found: org.rows.length === 1,
    name: org.rows[0]?.name ?? null,
    role: org.rows[0]?.role ?? null,
    ownerEmail: org.rows[0]?.email ?? null,
    ownerRole: org.rows[0]?.role === "OWNER",
  };

  const account = await pool.query(
    `SELECT id, name, status, currency, billing_email, payer_organization_id
       FROM billing.accounts WHERE id = $1`,
    [state.accountId],
  );
  const links = await pool.query(
    `SELECT product, tenant_id, role, status
       FROM billing.account_links WHERE billing_account_id = $1 ORDER BY product`,
    [state.accountId],
  );
  checks.account = {
    found: account.rows.length === 1,
    status: account.rows[0]?.status ?? null,
    currency: account.rows[0]?.currency ?? null,
    billingEmail: account.rows[0]?.billing_email ?? null,
    payerOrganizationIdMatches: account.rows[0]?.payer_organization_id === state.organizationId,
    links: links.rows.map((row) => ({
      product: row.product,
      tenantId: redact(row.tenant_id),
      role: row.role,
      status: row.status,
    })),
  };

  const subscriptionCheckout = await pool.query(
    `SELECT reference, kind, status, expected_amount_minor::text AS amount_minor,
            expected_currency, completed_at, provider_transaction_id
       FROM billing.checkouts WHERE reference = $1`,
    [state.subscriptionCheckoutReference],
  );
  const packCheckout = await pool.query(
    `SELECT reference, kind, credit_pack_key, status,
            expected_amount_minor::text AS amount_minor, expected_currency,
            completed_at, provider_transaction_id
       FROM billing.checkouts WHERE reference = $1`,
    [state.packCheckoutReference],
  );
  checks.checkouts = {
    subscription: subscriptionCheckout.rows[0]
      ? {
          reference: redact(subscriptionCheckout.rows[0].reference),
          kind: subscriptionCheckout.rows[0].kind,
          status: subscriptionCheckout.rows[0].status,
          amountMinor: subscriptionCheckout.rows[0].amount_minor,
          currency: subscriptionCheckout.rows[0].expected_currency,
          completedAt: subscriptionCheckout.rows[0].completed_at,
          providerTransactionId: redact(subscriptionCheckout.rows[0].provider_transaction_id),
        }
      : null,
    pack: packCheckout.rows[0]
      ? {
          reference: redact(packCheckout.rows[0].reference),
          kind: packCheckout.rows[0].kind,
          packKey: packCheckout.rows[0].credit_pack_key,
          status: packCheckout.rows[0].status,
          amountMinor: packCheckout.rows[0].amount_minor,
          currency: packCheckout.rows[0].expected_currency,
          completedAt: packCheckout.rows[0].completed_at,
          providerTransactionId: redact(packCheckout.rows[0].provider_transaction_id),
        }
      : null,
  };

  const subscription = await pool.query(
    `SELECT s.id, s.status, s.cancel_at_period_end, s.current_period_start,
            s.current_period_end, s.provider, s.provider_subscription_id,
            s.provider_customer_id, p.key AS plan_key, pv.version
       FROM billing.subscriptions s
       JOIN billing.plan_versions pv ON pv.id = s.plan_version_id
       JOIN billing.plans p ON p.id = pv.plan_id
      WHERE s.billing_account_id = $1 AND s.product_key = 'kasitek'
      ORDER BY (s.status = 'active') DESC, s.updated_at DESC LIMIT 1`,
    [state.accountId],
  );
  checks.subscription = subscription.rows[0]
    ? {
        id: redact(subscription.rows[0].id),
        status: subscription.rows[0].status,
        planKey: subscription.rows[0].plan_key,
        planVersion: subscription.rows[0].version,
        cancelAtPeriodEnd: subscription.rows[0].cancel_at_period_end,
        currentPeriodEnd: subscription.rows[0].current_period_end,
        provider: subscription.rows[0].provider,
        providerSubscriptionIdPresent: Boolean(subscription.rows[0].provider_subscription_id),
        providerCustomerIdPresent: Boolean(subscription.rows[0].provider_customer_id),
      }
    : null;

  const invoiceRows = await pool.query(
    `SELECT id, invoice_number, status, currency, subtotal_minor::text AS subtotal_minor,
            tax_minor::text AS tax_minor, total_minor::text AS total_minor,
            paid_at, provider_transaction_id, checkout_id, subscription_id,
            snapshot->'payment'->>'reference' AS payment_reference
       FROM billing.invoices
      WHERE billing_account_id = $1 AND invoice_number = ANY($2::text[])
      ORDER BY invoice_number`,
    [state.accountId, [state.subscriptionInvoiceNumber, state.packInvoiceNumber]],
  );
  checks.invoices = invoiceRows.rows.map((row) => ({
    id: redact(row.id),
    number: row.invoice_number,
    status: row.status,
    currency: row.currency,
    subtotalMinor: row.subtotal_minor,
    taxMinor: row.tax_minor,
    totalMinor: row.total_minor,
    paidAt: row.paid_at,
    providerTransactionId: redact(row.provider_transaction_id),
    checkoutId: redact(row.checkout_id),
    subscriptionId: row.subscription_id ? redact(row.subscription_id) : null,
    paymentReference: redact(row.payment_reference),
  }));

  const providers = await pool.query(
    `SELECT provider_transaction_id, reference, kind, status,
            amount_minor::text AS amount_minor, currency, invoice_id, checkout_id
       FROM billing.provider_transactions
      WHERE billing_account_id = $1 ORDER BY created_at`,
    [state.accountId],
  );
  checks.providerTransactions = providers.rows.map((row) => ({
    id: redact(row.provider_transaction_id),
    reference: redact(row.reference),
    kind: row.kind,
    status: row.status,
    amountMinor: row.amount_minor,
    currency: row.currency,
    invoiceId: row.invoice_id ? redact(row.invoice_id) : null,
    checkoutId: row.checkout_id ? redact(row.checkout_id) : null,
  }));

  const credits = await pool.query(
    `SELECT a.id, a.balance::text AS balance, a.reserved_balance::text AS reserved_balance
       FROM billing.credit_accounts a WHERE a.billing_account_id = $1`,
    [state.accountId],
  );
  const grants = await pool.query(
    `SELECT g.id, g.source, g.amount::text AS amount, g.remaining::text AS remaining,
            g.reversed::text AS reversed, g.reference, g.starts_at, g.ends_at
       FROM billing.credit_grants g
       JOIN billing.credit_accounts a ON a.id = g.account_id
      WHERE a.billing_account_id = $1 ORDER BY g.created_at`,
    [state.accountId],
  );
  const ledger = await pool.query(
    `SELECT l.type, l.amount::text AS amount, l.balance_after::text AS balance_after,
            l.reference, l.idempotency_key, l.created_at
       FROM billing.credit_ledger l
       JOIN billing.credit_accounts a ON a.id = l.account_id
      WHERE a.billing_account_id = $1 ORDER BY l.created_at`,
    [state.accountId],
  );
  checks.wallet = {
    balanceMicroUsd: credits.rows[0]?.balance ?? null,
    reservedMicroUsd: credits.rows[0]?.reserved_balance ?? null,
    grants: grants.rows.map((row) => ({
      id: redact(row.id),
      source: row.source,
      amountMicroUsd: row.amount,
      remainingMicroUsd: row.remaining,
      reversedMicroUsd: row.reversed,
      reference: redact(row.reference),
      startsAt: row.starts_at,
      endsAt: row.ends_at,
    })),
    ledger: ledger.rows.map((row) => ({
      type: row.type,
      amountMicroUsd: row.amount,
      balanceAfterMicroUsd: row.balance_after,
      reference: redact(row.reference),
      createdAt: row.created_at,
    })),
  };

  const webhooks = await pool.query(
    `SELECT event_key, event_type, status, received_at, processed_at
       FROM billing.webhook_events
      WHERE received_at >= '2027-01-01T14:00:00Z'
      ORDER BY received_at`,
  );
  checks.webhooks = webhooks.rows.map((row) => ({
    eventKey: redact(row.event_key),
    type: row.event_type,
    status: row.status,
    receivedAt: row.received_at,
    processedAt: row.processed_at,
  }));

  const notifications = await pool.query(
    `SELECT event_key, kind, recipient, status, attempts, sent_at
       FROM billing.notifications WHERE billing_account_id = $1 ORDER BY created_at`,
    [state.accountId],
  );
  checks.notifications = notifications.rows.map((row) => ({
    eventKey: redact(row.event_key),
    kind: row.kind,
    recipient: row.recipient,
    status: row.status,
    attempts: row.attempts,
    sentAt: row.sent_at,
  }));

  const mail = await fetch("http://127.0.0.1:8025/api/v1/messages?limit=500")
    .then((response) => response.json())
    .catch(() => ({ messages: [] }));
  checks.capturedMail = (mail.messages ?? [])
    .filter((message) =>
      JSON.stringify(message.To ?? []).toLowerCase().includes(state.mailbox.toLowerCase()),
    )
    .map((message) => ({
      id: message.ID,
      subject: message.Subject,
      created: message.Created,
    }));

  const adjustment = await pool.query(
    `SELECT refunded_minor::text AS refunded_minor,
            dispute_loss_minor::text AS dispute_loss_minor,
            reversed_minor::text AS reversed_minor,
            charge_reference, invoice_id
       FROM billing.payment_adjustments
      WHERE billing_account_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [state.accountId],
  );
  const creditNotes = await pool.query(
    `SELECT credit_note_number, kind, status, currency, total_minor::text AS total_minor,
            reason, provider_reference, invoice_id, issued_at
       FROM billing.credit_notes
      WHERE billing_account_id = $1 ORDER BY issued_at DESC`,
    [state.accountId],
  );
  const refundTransaction = await pool.query(
    `SELECT provider_transaction_id, reference, kind, status,
            amount_minor::text AS amount_minor, currency
       FROM billing.provider_transactions
      WHERE billing_account_id = $1 AND kind = 'refund' ORDER BY created_at DESC LIMIT 1`,
    [state.accountId],
  );
  checks.refund = {
    adjustment: adjustment.rows[0]
      ? {
          refundedMinor: adjustment.rows[0].refunded_minor,
          disputeLossMinor: adjustment.rows[0].dispute_loss_minor,
          reversedMinor: adjustment.rows[0].reversed_minor,
          chargeReference: redact(adjustment.rows[0].charge_reference),
          invoiceId: redact(adjustment.rows[0].invoice_id),
        }
      : null,
    creditNotes: creditNotes.rows.map((row) => ({
      number: row.credit_note_number,
      kind: row.kind,
      status: row.status,
      currency: row.currency,
      totalMinor: row.total_minor,
      reason: row.reason,
      providerReference: redact(row.provider_reference),
      invoiceId: redact(row.invoice_id),
      issuedAt: row.issued_at,
    })),
    providerRefund: refundTransaction.rows[0]
      ? {
          id: redact(refundTransaction.rows[0].provider_transaction_id),
          reference: redact(refundTransaction.rows[0].reference),
          status: refundTransaction.rows[0].status,
          amountMinor: refundTransaction.rows[0].amount_minor,
          currency: refundTransaction.rows[0].currency,
        }
      : null,
  };

  if (state.refundId) {
    const refund = await paystack(`/refund/${encodeURIComponent(String(state.refundId))}`);
    const data = refund.payload?.data ?? {};
    checks.refund.provider = {
      httpStatus: refund.httpStatus,
      id: data.id ?? state.refundId,
      status: data.status ?? null,
      amountMinor: data.amount != null ? String(data.amount) : null,
      currency: data.currency ?? null,
      refundedAt: data.refunded_at ?? null,
    };
  }

  const endpointStatePath = resolve(runtimeDir, "paystack-webhook-endpoint.json");
  const endpointRaw = existsSync(endpointStatePath)
    ? readFileSync(endpointStatePath, "utf8").trim()
    : "";
  const endpointState = endpointRaw ? JSON.parse(endpointRaw) : null;
  const endpoints = await paystack("/integration/webhooks/endpoints?limit=50");
  const list = Array.isArray(endpoints.payload?.data) ? endpoints.payload.data : [];
  const tunnelUrl = existsSync(resolve(runtimeDir, "webhook-tunnel/url"))
    ? readFileSync(resolve(runtimeDir, "webhook-tunnel/url"), "utf8").trim()
    : null;
  checks.webhookRouting = {
    sandboxEndpoint: endpointState
      ? {
          code: endpointState.code,
          url: endpointState.url,
          enabled: endpointState.enabled,
          events: endpointState.events,
        }
      : null,
    apiEndpointStates: list
      .filter((item) => ["WHK_755958b7", "WHK_9839f174"].includes(item.webhook_url_code))
      .map((item) => ({
        code: item.webhook_url_code,
        name: item.name,
        url: item.webhook_url,
        enabled: Boolean(item.enabled),
      })),
    tunnelUrl: tunnelUrl ?? null,
  };

  const proxyLog = readFileSync(resolve(runtimeDir, "webhook-tunnel/proxy.log"), "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(
      (entry) =>
        entry &&
        entry.event === "proxy.forwarded" &&
        entry.path === "/webhooks/paystack" &&
        entry.time >= "2027-01-01T14:00:00.000Z",
    );
  checks.publicWebhookRoute = {
    forwardedDeliveries: proxyLog.map((entry) => ({
      time: entry.time,
      method: entry.method,
      path: entry.path,
      status: entry.status,
      requestBytes: entry.requestBytes,
      responseBytes: entry.responseBytes,
    })),
  };

  const failures = [];
  if (!checks.organization.ownerRole) failures.push("organization_owner_role");
  if (!checks.account.payerOrganizationIdMatches) failures.push("payer_organization_mismatch");
  if (checks.checkouts.subscription?.status !== "completed") failures.push("subscription_checkout_incomplete");
  if (checks.checkouts.pack?.status !== "completed") failures.push("pack_checkout_incomplete");
  if (checks.checkouts.subscription?.amountMinor !== "49900") failures.push("subscription_amount_mismatch");
  if (checks.checkouts.pack?.amountMinor !== "24900") failures.push("pack_amount_mismatch");
  if (checks.subscription?.status !== "active") failures.push("subscription_not_active");
  if (checks.subscription?.cancelAtPeriodEnd !== true) failures.push("cancel_at_period_end_missing");
  if (!checks.invoices.some((row) => row.number === state.subscriptionInvoiceNumber && row.status === "paid")) {
    failures.push("subscription_invoice_not_paid");
  }
  if (
    !checks.invoices.some(
      (row) => row.number === state.packInvoiceNumber && ["paid", "refunded"].includes(row.status),
    )
  ) {
    failures.push("pack_invoice_not_paid");
  }
  if (
    !checks.wallet.grants.some(
      (row) => row.source === "PURCHASE" && row.amountMicroUsd === "10000000",
    )
  ) {
    failures.push("purchase_grant_missing");
  }
  if (
    !checks.wallet.ledger.some(
      (row) => row.type === "grant" && row.amountMicroUsd === "10000000",
    )
  ) {
    failures.push("purchase_ledger_grant_missing");
  }
  const chargeEvents = checks.webhooks.filter((row) => row.type === "charge.success");
  if (chargeEvents.length !== 2) failures.push("charge_success_count");
  if (chargeEvents.some((row) => row.status !== "processed")) {
    failures.push("charge_success_unprocessed");
  }
  if (!checks.webhooks.some((row) => row.type === "subscription.not_renew" && row.status === "processed")) {
    failures.push("subscription_not_renew_missing");
  }
  if (
    !checks.notifications.some(
      (row) => row.kind === "invoice_receipt" && row.status === "sent" && row.recipient === state.mailbox,
    )
  ) {
    failures.push("receipt_notification_missing");
  }
  if (
    !checks.notifications.some(
      (row) => row.kind === "subscription_canceled" && row.status === "sent",
    )
  ) {
    failures.push("cancel_notification_missing");
  }
  if (!checks.webhookRouting.apiEndpointStates.some((item) => item.code === "WHK_9839f174" && item.enabled === true)) {
    failures.push("shared_dev_endpoint_not_restored");
  }
  if (checks.webhookRouting.apiEndpointStates.some((item) => item.code === "WHK_755958b7")) {
    failures.push("sandbox_endpoint_not_removed");
  }
  if (state.refundId) {
    if (checks.refund.provider?.status !== "processed") failures.push("refund_not_processed");
    if (checks.refund.adjustment?.refundedMinor !== "24900") failures.push("refund_adjustment_missing");
    if (
      !checks.refund.creditNotes.some(
        (row) => row.kind === "refund" && row.status === "issued" && row.totalMinor === "24900",
      )
    ) {
      failures.push("refund_credit_note_missing");
    }
    if (
      !checks.wallet.grants.some(
        (row) =>
          row.source === "PURCHASE" &&
          row.amountMicroUsd === "10000000" &&
          row.remainingMicroUsd === "0" &&
          row.reversedMicroUsd === "10000000",
      )
    ) {
      failures.push("purchase_grant_not_reversed");
    }
    if (
      !checks.wallet.ledger.some(
        (row) => row.type === "refund" && row.amountMicroUsd === "-10000000",
      )
    ) {
      failures.push("refund_ledger_entry_missing");
    }
    if (!checks.webhooks.some((row) => row.type === "refund.processed" && row.status === "processed")) {
      failures.push("refund_webhook_missing");
    }
    if (!checks.notifications.some((row) => row.kind === "refund" && row.status === "sent")) {
      failures.push("refund_notification_missing");
    }
    if (!checks.invoices.some((row) => row.number === state.packInvoiceNumber && row.status === "refunded")) {
      failures.push("pack_invoice_not_refunded");
    }
    if (checks.wallet.balanceMicroUsd !== "11000000") failures.push("wallet_balance_after_refund");
  }
  checks.result = { ok: failures.length === 0, failures };

  writeFileSync(evidencePath, `${JSON.stringify(checks, null, 2)}\n`, { mode: 0o600 });
  chmodSync(evidencePath, 0o600);
  console.log(JSON.stringify({ result: checks.result, reportFile: evidencePath }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await pool.end();
  await growthPool.end();
}
