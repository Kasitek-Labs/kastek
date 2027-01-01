import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { BillingProduct } from "@kasitek-labs/contracts";
import { getAccountForTenant } from "./accounts.js";
import { audit } from "./auth.js";
import type { BillingConfig } from "./config.js";
import { parseTenantQuery } from "./entitlements.js";
import { getInvoiceForAccount, invoiceNotificationPayload } from "./invoices.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import {
  listNotifications,
  resendInvoiceNotification,
  retryNotification,
  type NotificationRow,
} from "./notifications.js";
import type { RawBodyRequest } from "./auth.js";
import { bad, missing, optionalText, text } from "./util.js";

function notificationView(row: NotificationRow) {
  return {
    id: row.id,
    billingAccountId: row.billing_account_id,
    eventKey: row.event_key,
    recipient: row.recipient,
    channel: row.channel,
    kind: row.kind,
    status: row.status,
    attempts: row.attempts,
    nextAttemptAt: row.next_attempt_at,
    lastError: row.last_error,
    providerMessageId: row.provider_message_id,
    sentAt: row.sent_at,
    createdAt: row.created_at,
    payload: row.payload,
  };
}

export function registerInvoiceApi(
  app: FastifyInstance,
  options: {
    pool: Pool;
    config: BillingConfig;
    productRequest: (
      request: RawBodyRequest,
    ) => Promise<{ product: BillingProduct; body: Record<string, unknown> }>;
    adminRequest: (
      request: RawBodyRequest,
      capability?: "admin:read" | "admin:write",
    ) => Promise<{
      actor: { id: string; role: string };
      body: Record<string, unknown>;
    }>;
  },
): void {
  const { pool, productRequest, adminRequest } = options;

  async function productInvoice(
    request: RawBodyRequest,
    invoiceId: string,
  ) {
    const { product } = await productRequest(request);
    const query = parseTenantQuery(request.query);
    if (query.product !== product) bad("Request product does not match authority");
    const { account } = await getAccountForTenant(pool, product, query.tenantId);
    return {
      account,
      invoice: await getInvoiceForAccount(pool, account.id, invoiceId),
    };
  }

  app.get("/internal/invoices/:id", async (request) => {
    const invoiceId = text((request.params as { id: string }).id, "Invoice id", 120);
    const { invoice } = await productInvoice(request as RawBodyRequest, invoiceId);
    return { invoice };
  });

  app.get("/internal/invoices/:id/pdf", async (request) => {
    const invoiceId = text((request.params as { id: string }).id, "Invoice id", 120);
    const { invoice } = await productInvoice(request as RawBodyRequest, invoiceId);
    const pdf = renderInvoicePdf(invoice);
    return {
      filename: `${invoice.invoiceNumber}.pdf`,
      contentType: "application/pdf" as const,
      base64: pdf.toString("base64"),
    };
  });

  app.post("/internal/invoices/:id/resend", async (request) => {
    const raw = request as RawBodyRequest;
    const { product, body } = await productRequest(raw);
    const query = parseTenantQuery({ product, tenantId: body.tenantId });
    const { account } = await getAccountForTenant(pool, product, query.tenantId);
    const invoiceId = text((request.params as { id: string }).id, "Invoice id", 120);
    const idempotencyKey = text(
      body.idempotencyKey,
      "Resend idempotency key",
      200,
    );
    const invoice = await getInvoiceForAccount(pool, account.id, invoiceId);
    return resendInvoiceNotification(
      pool,
      account.id,
      invoiceId,
      idempotencyKey,
      invoiceNotificationPayload(invoice),
    );
  });

  app.get("/admin/notifications", async (request) => {
    await adminRequest(request as RawBodyRequest, "admin:read");
    const query = request.query as {
      status?: unknown;
      accountId?: unknown;
      limit?: unknown;
    };
    const status =
      query.status === "pending" ||
      query.status === "sent" ||
      query.status === "failed"
        ? query.status
        : null;
    const accountId = optionalText(query.accountId, 120);
    const limit = Math.min(
      500,
      Math.max(1, Number(query.limit ?? 100) || 100),
    );
    const rows = await listNotifications(pool, { status, accountId, limit });
    return { notifications: rows.map(notificationView) };
  });

  app.post("/admin/notifications/:id/retry", async (request) => {
    const { actor } = await adminRequest(request as RawBodyRequest, "admin:write");
    const id = text((request.params as { id: string }).id, "Notification id", 120);
    let row: NotificationRow;
    try {
      row = await retryNotification(pool, id);
    } catch {
      missing("Notification not found");
    }
    await audit(pool, actor.id, "notification.retry", "billing_notification", id, {});
    return { retried: true, notification: notificationView(row) };
  });
}
