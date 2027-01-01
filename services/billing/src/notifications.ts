import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { BillingConfig } from "./config.js";
import { formatMoney } from "./money.js";
import { jsonObject } from "./util.js";

export type NotificationKind =
  | "invoice_receipt"
  | "trial_expiry"
  | "renewal_failure"
  | "renewal_recovery"
  | "subscription_canceled"
  | "subscription_reactivated"
  | "plan_change"
  | "refund"
  | "balance_low"
  | "balance_exhausted"
  | "payment_method_updated";

export interface NotificationRow {
  id: string;
  billing_account_id: string;
  event_key: string;
  recipient: string;
  channel: string;
  kind: NotificationKind;
  payload: Record<string, unknown>;
  status: "pending" | "sent" | "failed";
  attempts: number;
  next_attempt_at: Date;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export const NOTIFICATION_COLUMNS = `id, billing_account_id, event_key, recipient,
  channel, kind, payload, status, attempts, next_attempt_at, last_error,
  provider_message_id, sent_at, created_at, updated_at`;

type Queryable = Pool | PoolClient;

function validEmail(value: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim());
}

/**
 * Insert a durable customer-notification intent. Deduplicated by event key,
 * recipient and channel so webhook/callback/reconciliation replays enqueue one
 * delivery. Called inside the financial transaction that commits the effect.
 */
export async function enqueueNotificationTx(
  db: Queryable,
  input: {
    billingAccountId: string;
    eventKey: string;
    recipient?: string | null;
    kind: NotificationKind;
    payload: Record<string, unknown>;
  },
): Promise<{ id: string; created: boolean } | null> {
  let recipient = input.recipient?.trim() ?? "";
  if (!recipient) {
    const account = await db.query<{ billing_email: string }>(
      `SELECT billing_email FROM billing.accounts WHERE id=$1`,
      [input.billingAccountId],
    );
    recipient = account.rows[0]?.billing_email?.trim() ?? "";
  }
  if (!validEmail(recipient)) return null;
  const id = `ntf_${randomUUID()}`;
  const result = await db.query<{ id: string }>(
    `INSERT INTO billing.notifications(
       id, billing_account_id, event_key, recipient, channel, kind, payload
     ) VALUES($1,$2,$3,$4,'email',$5,$6)
     ON CONFLICT (event_key, recipient, channel) DO NOTHING
     RETURNING id`,
    [
      id,
      input.billingAccountId,
      input.eventKey,
      recipient,
      input.kind,
      JSON.stringify(input.payload),
    ],
  );
  if (result.rows[0]) return { id: result.rows[0].id, created: true };
  const existing = await db.query<{ id: string }>(
    `SELECT id FROM billing.notifications
      WHERE event_key=$1 AND recipient=$2 AND channel='email'`,
    [input.eventKey, recipient],
  );
  return existing.rows[0]
    ? { id: existing.rows[0].id, created: false }
    : null;
}

export async function resendInvoiceNotification(
  pool: Pool,
  accountId: string,
  invoiceId: string,
  idempotencyKey: string,
  payload: Record<string, unknown>,
): Promise<{ queued: boolean; notificationId: string | null; replayed: boolean }> {
  const result = await enqueueNotificationTx(pool, {
    billingAccountId: accountId,
    eventKey: `invoice:${invoiceId}:resend:${idempotencyKey}`,
    kind: "invoice_receipt",
    payload: { ...payload, resend: true },
  });
  if (!result)
    return { queued: false, notificationId: null, replayed: false };
  return {
    queued: true,
    notificationId: result.id,
    replayed: !result.created,
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function textValue(payload: Record<string, unknown>, key: string): string {
  const value = payload[key];
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint")
    return String(value);
  return "";
}

function money(payload: Record<string, unknown>, key: string): string {
  const amount = textValue(payload, key);
  const currency = textValue(payload, "currency") || "ZAR";
  if (!/^-?\d+$/.test(amount)) return "";
  try {
    return formatMoney(BigInt(amount), currency);
  } catch {
    return "";
  }
}

function microUsd(value: unknown): string {
  const raw = String(value ?? "0");
  if (!/^-?\d+$/.test(raw)) return "$0.00";
  const amount = BigInt(raw);
  const negative = amount < 0n;
  const abs = negative ? -amount : amount;
  const whole = abs / 1_000_000n;
  const fraction = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, 2);
  return `${negative ? "-" : ""}$${whole.toString()}.${fraction}`;
}

function dateValue(payload: Record<string, unknown>, key: string): string {
  const value = textValue(payload, key);
  if (!value) return "";
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime())
    ? parsed.toISOString().slice(0, 10)
    : "";
}

function linkWith(appUrl: string, path: string, params: Record<string, string>): string {
  const url = new URL(path, appUrl.endsWith("/") ? appUrl : `${appUrl}/`);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

export interface RenderedNotification {
  subject: string;
  text: string;
  html: string;
}

export function renderNotification(
  notification: Pick<NotificationRow, "kind" | "payload" | "recipient">,
  appUrl: string,
): RenderedNotification {
  const payload = jsonObject(notification.payload);
  let subject = "KasiTek billing update";
  let lines: string[] = [];
  let actionLabel = "Open billing";
  let actionUrl = linkWith(appUrl, "/billing", {});

  switch (notification.kind) {
    case "invoice_receipt": {
      const invoiceNumber = textValue(payload, "invoiceNumber") || "invoice";
      const description = textValue(payload, "description") || "KasiTek subscription";
      const total = money(payload, "totalMinor");
      const subtotal = money(payload, "subtotalMinor");
      const tax = money(payload, "taxMinor");
      const taxRate = Number(textValue(payload, "taxRateBps") || "0");
      const periodStart = dateValue(payload, "periodStart");
      const periodEnd = dateValue(payload, "periodEnd");
      const paymentReference = textValue(payload, "paymentReference");
      const issued = dateValue(payload, "issuedAt");
      subject = `Receipt ${invoiceNumber} — ${description}`;
      lines = [
        `KasiTek invoice ${invoiceNumber}`,
        `Plan: ${description}`,
        issued ? `Issued: ${issued}` : "",
        periodStart && periodEnd ? `Service period: ${periodStart} to ${periodEnd}` : "",
        subtotal ? `Subtotal: ${subtotal}` : "",
        taxRate > 0 ? `Tax (${(taxRate / 100).toFixed(2)}%): ${tax}` : `Tax (0%): ${tax || formatMoney(0n, textValue(payload, "currency") || "ZAR")}`,
        `Total: ${total}`,
        paymentReference ? `Payment reference: ${paymentReference}` : "",
        payload.resend === true
          ? "This is a resent copy of your invoice."
          : "",
      ];
      actionLabel = "View invoice";
      actionUrl = linkWith(appUrl, "/billing", {
        invoice: textValue(payload, "invoiceId"),
      });
      break;
    }
    case "trial_expiry":
      subject = "Your KasiTek trial has ended";
      lines = [
        `Your ${textValue(payload, "planName") || "KasiTek"} trial ended on ${dateValue(payload, "endedAt") || "the scheduled date"}.`,
        textValue(payload, "fallbackPlanName")
          ? `Your organization is now on ${textValue(payload, "fallbackPlanName")}.`
          : "Choose a paid plan to restore paid features.",
      ];
      actionLabel = "Choose a plan";
      actionUrl = linkWith(appUrl, "/billing", { notice: "trial_expired" });
      break;
    case "renewal_failure": {
      const grace = dateValue(payload, "graceEndsAt");
      subject = "Payment failed for your KasiTek subscription";
      lines = [
        `We could not renew ${textValue(payload, "planName") || "your KasiTek subscription"}.`,
        money(payload, "amountMinor")
          ? `Amount due: ${money(payload, "amountMinor")}`
          : "",
        grace
          ? `Paid features remain available during the grace period ending ${grace}. Update payment to avoid losing access.`
          : "Update payment to restore renewal.",
      ];
      actionLabel = "Update payment";
      actionUrl = linkWith(appUrl, "/billing", {
        notice: "renewal_failed",
        recovery: "1",
      });
      break;
    }
    case "renewal_recovery":
      subject = "Your KasiTek subscription is active again";
      lines = [
        `${textValue(payload, "planName") || "Your KasiTek subscription"} is active again.`,
        money(payload, "amountMinor")
          ? `Amount paid: ${money(payload, "amountMinor")}`
          : "",
        textValue(payload, "invoiceNumber")
          ? `Invoice: ${textValue(payload, "invoiceNumber")}`
          : "",
      ];
      actionLabel = "View billing";
      actionUrl = linkWith(appUrl, "/billing", { notice: "renewal_recovered" });
      break;
    case "subscription_canceled": {
      const effective = dateValue(payload, "effectiveAt");
      subject = "Your KasiTek subscription is canceled";
      lines = [
        `${textValue(payload, "planName") || "Your KasiTek subscription"} has been canceled.`,
        effective ? `Access ends: ${effective}` : "Access has ended.",
        "You can resubscribe from billing when you are ready.",
      ];
      actionLabel = "Resubscribe";
      actionUrl = linkWith(appUrl, "/billing", { notice: "canceled" });
      break;
    }
    case "subscription_reactivated":
      subject = "Your KasiTek subscription is active";
      lines = [
        `${textValue(payload, "planName") || "Your KasiTek subscription"} will continue to renew.`,
        dateValue(payload, "renewsAt")
          ? `Next renewal: ${dateValue(payload, "renewsAt")}`
          : "",
      ];
      actionLabel = "View billing";
      actionUrl = linkWith(appUrl, "/billing", { notice: "reactivated" });
      break;
    case "plan_change": {
      const action = textValue(payload, "action") || "scheduled";
      const from = textValue(payload, "fromPlanName");
      const to = textValue(payload, "toPlanName");
      subject =
        action === "applied"
          ? `Your KasiTek plan changed to ${to || "a new plan"}`
          : action === "canceled"
            ? "Your scheduled KasiTek plan change was canceled"
            : `Your KasiTek plan change is scheduled`;
      lines = [
        from && to
          ? action === "canceled"
            ? `Scheduled plan change from ${from} to ${to} was canceled.`
            : `Plan change: ${from} to ${to}.`
          : to
            ? `Target plan: ${to}.`
            : "Your KasiTek plan has changed.",
        dateValue(payload, "effectiveAt")
          ? `${action === "canceled" ? "Scheduled effective date" : "Effective date"}: ${dateValue(payload, "effectiveAt")}`
          : "",
        action === "canceled"
          ? "Your current plan continues to renew."
          : textValue(payload, "fallbackPlanName")
            ? `Your organization moves to ${textValue(payload, "fallbackPlanName")} until the target plan is paid.`
            : "",
        money(payload, "amountDueMinor") && textValue(payload, "amountDueMinor") !== "0"
          ? `Amount due: ${money(payload, "amountDueMinor")}`
          : "",
        action === "scheduled"
          ? "Complete the new checkout before the effective date to activate the target paid plan."
          : "",
      ];
      actionLabel = action === "scheduled" ? "Review plan change" : "View billing";
      actionUrl = linkWith(appUrl, "/billing", { notice: `plan_${action}` });
      break;
    }
    case "refund":
      subject = `Refund processed for invoice ${textValue(payload, "invoiceNumber") || ""}`.trim();
      lines = [
        `A refund of ${money(payload, "amountMinor")} was processed for invoice ${textValue(payload, "invoiceNumber") || ""}.`,
        textValue(payload, "status") ? `Invoice status: ${textValue(payload, "status")}` : "",
        textValue(payload, "reference")
          ? `Payment reference: ${textValue(payload, "reference")}`
          : "",
      ];
      actionLabel = "View invoice";
      actionUrl = linkWith(appUrl, "/billing", {
        invoice: textValue(payload, "invoiceId"),
      });
      break;
    case "balance_low":
      subject = "Your KasiTek AI credit balance is low";
      lines = [
        `Remaining AI credit: ${microUsd(payload.availableMicroUsd)}.`,
        "Top up or review your plan before managed AI work stops.",
      ];
      actionLabel = "Top up credits";
      actionUrl = linkWith(appUrl, "/billing", { notice: "low_balance" });
      break;
    case "balance_exhausted":
      subject = "Your KasiTek AI credits are exhausted";
      lines = [
        `Available AI credit: ${microUsd(payload.availableMicroUsd)}.`,
        "Managed AI work stops at zero. Top up credits or review your plan to continue.",
      ];
      actionLabel = "Top up credits";
      actionUrl = linkWith(appUrl, "/billing", {
        notice: "exhausted_balance",
        topup: "1",
      });
      break;
    case "payment_method_updated":
      subject = "Your KasiTek payment method was updated";
      lines = ["Your payment method for KasiTek billing was updated."];
      actionLabel = "View billing";
      actionUrl = linkWith(appUrl, "/billing", { notice: "payment_method_updated" });
      break;
  }

  const bodyLines = lines.filter(Boolean);
  const text = [
    ...bodyLines,
    "",
    `${actionLabel}: ${actionUrl}`,
    "",
    "This message was sent to the billing contact for your KasiTek organization.",
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f7f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#1c1c1a"><div style="max-width:560px;margin:0 auto;padding:36px 24px"><div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#6b6b66">KasiTek Billing</div><h1 style="font-size:21px;font-weight:600;line-height:1.3;margin:18px 0 12px">${escapeHtml(subject)}</h1>${bodyLines.map((line) => `<p style="font-size:15px;line-height:1.55;color:#3a3a36;margin:0 0 10px">${escapeHtml(line)}</p>`).join("")}<p style="margin:20px 0 0"><a href="${escapeHtml(actionUrl)}" style="display:inline-block;background:#1c1c1a;color:#f7f6f3;text-decoration:none;padding:12px 18px;border-radius:8px;font-size:14px">${escapeHtml(actionLabel)}</a></p><p style="font-size:12px;line-height:1.6;color:#6b6b66;margin:22px 0 0">Sent to ${escapeHtml(notification.recipient)}. Sign in to your KasiTek organization to view billing documents.</p></div></body></html>`;
  return { subject, text, html };
}

export async function listNotifications(
  pool: Pool,
  filters: {
    status?: "pending" | "sent" | "failed" | null;
    accountId?: string | null;
    limit?: number;
  } = {},
): Promise<NotificationRow[]> {
  const result = await pool.query<NotificationRow>(
    `SELECT ${NOTIFICATION_COLUMNS}
       FROM billing.notifications
      WHERE ($1::text IS NULL OR status=$1)
        AND ($2::text IS NULL OR billing_account_id=$2)
      ORDER BY created_at DESC, id DESC
      LIMIT $3`,
    [
      filters.status ?? null,
      filters.accountId ?? null,
      Math.min(500, Math.max(1, filters.limit ?? 100)),
    ],
  );
  return result.rows;
}

export async function retryNotification(
  pool: Pool,
  notificationId: string,
): Promise<NotificationRow> {
  const result = await pool.query<NotificationRow>(
    `UPDATE billing.notifications
        SET status='pending', attempts=0, next_attempt_at=now(),
            last_error=NULL, updated_at=now(),
            claim_token=NULL, claim_expires_at=NULL
      WHERE id=$1 AND status IN ('failed','pending')
      RETURNING ${NOTIFICATION_COLUMNS}`,
    [notificationId],
  );
  if (!result.rows[0]) throw new Error("Notification not found");
  return result.rows[0];
}

function mailErrorCode(error: unknown): string {
  if (error instanceof Error && /^mail_http_\d{3}$/.test(error.message))
    return error.message;
  if (error instanceof Error && error.name === "TimeoutError") return "mail_timeout";
  return "mail_request_failed";
}

export async function processNotificationOutbox(
  pool: Pool,
  config: BillingConfig,
  options: { limit?: number; now?: Date } = {},
): Promise<{ sent: number; failed: number; attempted: number }> {
  const now = options.now ?? new Date();
  const limit = Math.min(500, Math.max(1, options.limit ?? 100));
  if (!config.mail) return { sent: 0, failed: 0, attempted: 0 };
  const mail = config.mail;
  const claimToken = `ntc_${randomUUID()}`;
  const claimExpiresAt = new Date(now.getTime() + mail.leaseSeconds * 1000);
  const claimed = await pool.query<NotificationRow & { claim_token: string }>(
    `UPDATE billing.notifications
        SET claim_token=$1, claim_expires_at=$2, updated_at=$3
      WHERE id IN (
        SELECT id
          FROM billing.notifications
         WHERE status='pending' AND next_attempt_at <= $3
           AND (claim_expires_at IS NULL OR claim_expires_at <= $3)
         ORDER BY next_attempt_at, created_at, id
         LIMIT $4
         FOR UPDATE SKIP LOCKED
      )
     RETURNING ${NOTIFICATION_COLUMNS}, claim_token`,
    [claimToken, claimExpiresAt, now, limit],
  );
  let sent = 0;
  let failed = 0;
  for (const row of claimed.rows) {
    try {
      const rendered = renderNotification(row, mail.appUrl);
      let response: Response;
      try {
        response = await fetch(mail.endpoint, {
          method: "POST",
          headers: {
            authorization: `Bearer ${mail.apiKey}`,
            "content-type": "application/json",
            "idempotency-key": row.id,
          },
          body: JSON.stringify({
            from: mail.from,
            to: [row.recipient],
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
          }),
          signal: AbortSignal.timeout(5_000),
        });
      } catch (error) {
        if (error instanceof Error && error.name === "TimeoutError")
          throw new Error("mail_timeout");
        throw new Error("mail_request_failed");
      }
      if (![200, 201].includes(response.status))
        throw new Error(`mail_http_${response.status}`);
      const body = (await response.json().catch(() => null)) as
        | { id?: unknown }
        | null;
      const providerMessageId =
        typeof body?.id === "string" ? body.id.slice(0, 200) : null;
      const ack = await pool.query(
        `UPDATE billing.notifications
            SET status='sent', attempts=attempts+1, sent_at=$2, updated_at=$2,
                last_error=NULL, provider_message_id=$3,
                claim_token=NULL, claim_expires_at=NULL
          WHERE id=$1 AND status='pending' AND claim_token=$4`,
        [row.id, now, providerMessageId, row.claim_token],
      );
      if (ack.rowCount) sent++;
    } catch (error) {
      const attempts = row.attempts + 1;
      const status =
        attempts >= mail.maxAttempts ? "failed" : "pending";
      const delaySeconds = Math.min(3600, 2 ** Math.min(attempts, 10));
      const nextAttemptAt = new Date(now.getTime() + delaySeconds * 1000);
      const ack = await pool.query(
        `UPDATE billing.notifications
            SET status=$2, attempts=$3, next_attempt_at=$4,
                last_error=$5, updated_at=$6,
                claim_token=NULL, claim_expires_at=NULL
          WHERE id=$1 AND status='pending' AND claim_token=$7`,
        [
          row.id,
          status,
          attempts,
          nextAttemptAt,
          mailErrorCode(error),
          now,
          row.claim_token,
        ],
      );
      if (ack.rowCount) failed++;
    }
  }
  return { sent, failed, attempted: claimed.rowCount ?? 0 };
}

/**
 * Emit low/exhausted wallet notices when the latest ledger entry crosses the
 * configured threshold. The latest ledger id is part of the event key, while
 * comparing the previous balance prevents repeat notices on later debits.
 */
export async function enqueueBalanceNotifications(
  pool: Pool,
  config: BillingConfig,
): Promise<number> {
  const threshold = BigInt(config.lowBalanceThresholdMicroUsd);
  const accounts = await pool.query<{
    billing_account_id: string;
    credit_account_id: string;
  }>(
    `SELECT c.billing_account_id, c.id AS credit_account_id
       FROM billing.credit_accounts c
       JOIN billing.accounts a ON a.id=c.billing_account_id
      WHERE a.status='active'
      ORDER BY c.updated_at DESC
      LIMIT 500`,
  );
  let created = 0;
  for (const account of accounts.rows) {
    const ledger = await pool.query<{ id: string; balance_after: string }>(
      `SELECT id, balance_after::text
         FROM billing.credit_ledger
        WHERE account_id=$1
        ORDER BY created_at DESC, id DESC
        LIMIT 2`,
      [account.credit_account_id],
    );
    const latest = ledger.rows[0];
    const previous = ledger.rows[1];
    if (!latest) continue;
    const current = BigInt(latest.balance_after);
    const prior = previous ? BigInt(previous.balance_after) : null;
    let kind: "balance_low" | "balance_exhausted" | null = null;
    if (current <= 0n && (prior === null || prior > 0n))
      kind = "balance_exhausted";
    else if (
      threshold > 0n &&
      current > 0n &&
      current <= threshold &&
      prior !== null &&
      prior > threshold
    )
      kind = "balance_low";
    if (!kind) continue;
    const result = await enqueueNotificationTx(pool, {
      billingAccountId: account.billing_account_id,
      eventKey: `balance:${account.billing_account_id}:${kind}:${latest.id}`,
      kind,
      payload: {
        availableMicroUsd: current.toString(),
        balanceMicroUsd: current.toString(),
        thresholdMicroUsd: threshold.toString(),
      },
    });
    if (result?.created) created++;
  }
  return created;
}
