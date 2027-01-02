import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingCreditNoteSummary,
  BillingInvoiceLine,
  BillingInvoiceParty,
  BillingInvoiceSummary,
  BillingProduct,
} from "@kasitek-labs/contracts";
import type { BillingConfig, BillingIssuerConfig } from "./config.js";
import { taxBreakdown } from "./money.js";
import { enqueueNotificationTx } from "./notifications.js";
import { jsonObject, missing, roundDivide, wire } from "./util.js";

export interface InvoicePlan {
  id: string;
  plan_key: string;
  plan_name: string;
  product_key: BillingProduct;
  version: number;
  currency: string;
  amount_minor: string;
  tax_inclusive: boolean;
  tax_rate_bps: number;
}

export interface CreateInvoiceInput {
  billingAccountId: string;
  subscriptionId: string | null;
  checkoutId: string | null;
  plan: InvoicePlan;
  lineDescription?: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  provider: string | null;
  providerInvoiceId: string | null;
  providerTransactionId: string | null;
  providerReference?: string | null;
  status: "draft" | "open" | "paid";
  metadata?: Record<string, unknown>;
}

export interface InvoiceRow {
  id: string;
  invoice_number: string;
  billing_account_id: string;
  subscription_id: string | null;
  checkout_id: string | null;
  provider: string | null;
  provider_invoice_id: string | null;
  provider_transaction_id: string | null;
  status: string;
  currency: string;
  subtotal_minor: string;
  tax_minor: string;
  total_minor: string;
  tax_rate_bps: number;
  tax_inclusive: boolean;
  period_start: Date | null;
  period_end: Date | null;
  issued_at: Date;
  due_at: Date | null;
  paid_at: Date | null;
  metadata: unknown;
  snapshot: unknown;
}

interface InvoiceLineRow {
  id: string;
  invoice_id: string;
  description: string;
  quantity: number;
  unit_amount_minor: string;
  amount_minor: string;
  product_key: BillingProduct | null;
  plan_key: string | null;
}

export interface CreditNoteRow {
  id: string;
  credit_note_number: string;
  billing_account_id: string;
  invoice_id: string;
  kind: "refund" | "dispute";
  status: "issued";
  currency: string;
  subtotal_minor: string;
  tax_minor: string;
  total_minor: string;
  reason: string;
  provider: string | null;
  provider_reference: string | null;
  source_key: string;
  issued_at: Date;
  snapshot: unknown;
  metadata: unknown;
}

export const CREDIT_NOTE_COLUMNS = `id, credit_note_number, billing_account_id,
  invoice_id, kind, status, currency, subtotal_minor::text, tax_minor::text,
  total_minor::text, reason, provider, provider_reference, source_key,
  issued_at, snapshot, metadata`;

function mapCreditNote(row: CreditNoteRow): BillingCreditNoteSummary {
  return {
    id: row.id,
    creditNoteNumber: row.credit_note_number,
    invoiceId: row.invoice_id,
    kind: row.kind,
    status: row.status,
    currency: row.currency,
    subtotalMinor: row.subtotal_minor,
    taxMinor: row.tax_minor,
    totalMinor: row.total_minor,
    reason: row.reason,
    provider: row.provider,
    providerReference: row.provider_reference,
    issuedAt: row.issued_at.toISOString(),
  };
}

interface InvoiceSnapshot {
  version: 1;
  issuer: BillingInvoiceParty & { addressLines: string[]; website: string | null };
  payer: BillingInvoiceParty & {
    billingAccountId: string;
    payerOrganizationId: string | null;
  };
  billingAddress: Record<string, unknown>;
  taxIdentifiers: { issuer: string | null; customer: string | null };
  payment: {
    provider: string | null;
    providerInvoiceId: string | null;
    providerTransactionId: string | null;
    reference: string | null;
  };
}

export const INVOICE_COLUMNS = `id, invoice_number, billing_account_id,
  subscription_id, checkout_id, provider, provider_invoice_id,
  provider_transaction_id, status, currency, subtotal_minor::text,
  tax_minor::text, total_minor::text, tax_rate_bps, tax_inclusive,
  period_start, period_end, issued_at, due_at, paid_at, metadata, snapshot`;

function issuerSnapshot(issuer: BillingIssuerConfig): InvoiceSnapshot["issuer"] {
  return {
    name: issuer.name,
    email: issuer.email,
    taxId: issuer.taxId,
    address: issuer.addressLines.join("\n") || null,
    addressLines: issuer.addressLines,
    website: issuer.website,
  };
}

function parseSnapshot(row: InvoiceRow): InvoiceSnapshot {
  const raw = jsonObject(row.snapshot);
  if (raw.version === 1 && raw.issuer && raw.payer) {
    const issuer = jsonObject(raw.issuer);
    const payer = jsonObject(raw.payer);
    return {
      version: 1,
      issuer: {
        name: typeof issuer.name === "string" ? issuer.name : "KasiTek",
        email: typeof issuer.email === "string" ? issuer.email : null,
        taxId: typeof issuer.taxId === "string" ? issuer.taxId : null,
        address: typeof issuer.address === "string" ? issuer.address : null,
        addressLines: Array.isArray(issuer.addressLines)
          ? issuer.addressLines.filter(
              (line): line is string => typeof line === "string",
            )
          : [],
        website: typeof issuer.website === "string" ? issuer.website : null,
      },
      payer: {
        name: typeof payer.name === "string" ? payer.name : "",
        email: typeof payer.email === "string" ? payer.email : "",
        taxId: typeof payer.taxId === "string" ? payer.taxId : null,
        address:
          typeof payer.address === "string" ? payer.address : null,
        billingAccountId:
          typeof payer.billingAccountId === "string"
            ? payer.billingAccountId
            : row.billing_account_id,
        payerOrganizationId:
          typeof payer.payerOrganizationId === "string"
            ? payer.payerOrganizationId
            : null,
      },
      billingAddress: jsonObject(raw.billingAddress),
      taxIdentifiers: {
        issuer:
          typeof jsonObject(raw.taxIdentifiers).issuer === "string"
            ? String(jsonObject(raw.taxIdentifiers).issuer)
            : null,
        customer:
          typeof jsonObject(raw.taxIdentifiers).customer === "string"
            ? String(jsonObject(raw.taxIdentifiers).customer)
            : null,
      },
      payment: {
        provider:
          typeof jsonObject(raw.payment).provider === "string"
            ? String(jsonObject(raw.payment).provider)
            : row.provider,
        providerInvoiceId:
          typeof jsonObject(raw.payment).providerInvoiceId === "string"
            ? String(jsonObject(raw.payment).providerInvoiceId)
            : row.provider_invoice_id,
        providerTransactionId:
          typeof jsonObject(raw.payment).providerTransactionId === "string"
            ? String(jsonObject(raw.payment).providerTransactionId)
            : row.provider_transaction_id,
        reference:
          typeof jsonObject(raw.payment).reference === "string"
            ? String(jsonObject(raw.payment).reference)
            : row.provider_transaction_id,
      },
    };
  }
  // Legacy/backfilled rows without a full snapshot still expose stored columns.
  return {
    version: 1,
    issuer: {
      name: "KasiTek",
      email: null,
      taxId: null,
      address: null,
      addressLines: [],
      website: null,
    },
    payer: {
      name: "",
      email: "",
      taxId: null,
      address: null,
      billingAccountId: row.billing_account_id,
      payerOrganizationId: null,
    },
    billingAddress: {},
    taxIdentifiers: { issuer: null, customer: null },
    payment: {
      provider: row.provider,
      providerInvoiceId: row.provider_invoice_id,
      providerTransactionId: row.provider_transaction_id,
      reference: row.provider_transaction_id,
    },
  };
}

function mapInvoice(
  row: InvoiceRow,
  lines: InvoiceLineRow[],
  creditNotes: CreditNoteRow[] = [],
): BillingInvoiceSummary {
  const snapshot = parseSnapshot(row);
  return {
    id: row.id,
    invoiceNumber: row.invoice_number,
    status: row.status as BillingInvoiceSummary["status"],
    currency: row.currency,
    subtotalMinor: row.subtotal_minor,
    taxMinor: row.tax_minor,
    totalMinor: row.total_minor,
    taxRateBps: row.tax_rate_bps,
    taxInclusive: row.tax_inclusive,
    periodStart: row.period_start?.toISOString() ?? null,
    periodEnd: row.period_end?.toISOString() ?? null,
    issuedAt: row.issued_at.toISOString(),
    paidAt: row.paid_at?.toISOString() ?? null,
    lines: lines.map((line) => ({
      id: line.id,
      description: line.description,
      quantity: line.quantity,
      unitAmountMinor: line.unit_amount_minor,
      amountMinor: line.amount_minor,
      product: line.product_key,
      planKey: line.plan_key,
    })),
    issuer: snapshot.issuer,
    payer: snapshot.payer,
    billingAddress: snapshot.billingAddress,
    taxIdentifiers: snapshot.taxIdentifiers,
    provider: snapshot.payment.provider,
    paymentReference:
      snapshot.payment.reference ??
      snapshot.payment.providerTransactionId ??
      row.provider_transaction_id,
    subscriptionId: row.subscription_id,
    checkoutId: row.checkout_id,
    creditNotes: creditNotes.map(mapCreditNote),
  };
}

export async function nextInvoiceNumber(
  client: PoolClient,
  prefix: string,
): Promise<string> {
  const result = await client.query<{ value: string }>(
    `SELECT nextval('billing.invoice_number_seq')::text AS value`,
  );
  const serial = String(result.rows[0]!.value).padStart(6, "0");
  return `${prefix}-${new Date().getUTCFullYear()}-${serial}`;
}

export async function createInvoiceTx(
  client: PoolClient,
  input: CreateInvoiceInput,
  config: Pick<BillingConfig, "invoicePrefix" | "issuer">,
): Promise<InvoiceRow> {
  const amount = BigInt(input.plan.amount_minor);
  const tax = taxBreakdown(amount, input.plan.tax_inclusive, input.plan.tax_rate_bps);
  const account = await client.query<{
    id: string;
    name: string;
    billing_email: string;
    billing_address: unknown;
    vat_number: string | null;
    payer_organization_id: string | null;
  }>(
    `SELECT id, name, billing_email, billing_address, vat_number, payer_organization_id
       FROM billing.accounts WHERE id=$1`,
    [input.billingAccountId],
  );
  if (!account.rows[0]) missing("Billing account not found");
  const payer = account.rows[0]!;
  const snapshot: InvoiceSnapshot = {
    version: 1,
    issuer: issuerSnapshot(config.issuer),
    payer: {
      billingAccountId: payer.id,
      name: payer.name,
      email: payer.billing_email,
      taxId: payer.vat_number,
      address:
        typeof jsonObject(payer.billing_address).line1 === "string"
          ? String(jsonObject(payer.billing_address).line1)
          : null,
      payerOrganizationId: payer.payer_organization_id,
    },
    billingAddress: jsonObject(payer.billing_address),
    taxIdentifiers: {
      issuer: config.issuer.taxId,
      customer: payer.vat_number,
    },
    payment: {
      provider: input.provider,
      providerInvoiceId: input.providerInvoiceId,
      providerTransactionId: input.providerTransactionId,
      reference:
        input.providerReference ??
        input.providerTransactionId ??
        input.providerInvoiceId,
    },
  };
  const id = `inv_${randomUUID()}`;
  const invoiceNumber = await nextInvoiceNumber(client, config.invoicePrefix);
  const result = await client.query<InvoiceRow>(
    `INSERT INTO billing.invoices(
       id, invoice_number, billing_account_id, subscription_id, checkout_id,
       provider, provider_invoice_id, provider_transaction_id, status, currency,
       subtotal_minor, tax_minor, total_minor, tax_rate_bps, tax_inclusive,
       period_start, period_end, issued_at, paid_at, metadata, snapshot
     ) VALUES(
       $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now(),
       CASE WHEN $9='paid' THEN now() ELSE NULL END,$18,$19
     )
     RETURNING ${INVOICE_COLUMNS}`,
    [
      id,
      invoiceNumber,
      input.billingAccountId,
      input.subscriptionId,
      input.checkoutId,
      input.provider,
      input.providerInvoiceId,
      input.providerTransactionId,
      input.status,
      input.plan.currency,
      tax.subtotalMinor.toString(),
      tax.taxMinor.toString(),
      tax.totalMinor.toString(),
      input.plan.tax_rate_bps,
      input.plan.tax_inclusive,
      input.periodStart,
      input.periodEnd,
      JSON.stringify(input.metadata ?? {}),
      JSON.stringify(snapshot),
    ],
  );
  const row = result.rows[0]!;
  const description =
    input.lineDescription ??
    (input.periodStart && input.periodEnd
      ? `${input.plan.plan_name} — ${input.periodStart.toISOString().slice(0, 10)} to ${input.periodEnd.toISOString().slice(0, 10)}`
      : `${input.plan.plan_name} — one billing period`);
  await client.query(
    `INSERT INTO billing.invoice_lines(
       id, invoice_id, product_key, plan_key, description, quantity,
       unit_amount_minor, amount_minor, period_start, period_end, metadata
     ) VALUES($1,$2,$3,$4,$5,1,$6,$6,$7,$8,$9)`,
    [
      `inl_${randomUUID()}`,
      id,
      input.plan.product_key,
      input.plan.plan_key,
      description,
      tax.subtotalMinor.toString(),
      input.periodStart,
      input.periodEnd,
      JSON.stringify({ planVersionId: input.plan.id, planVersion: input.plan.version }),
    ],
  );
  await enqueueNotificationTx(client, {
    billingAccountId: input.billingAccountId,
    recipient: payer.billing_email,
    eventKey: `invoice:${id}:receipt`,
    kind: "invoice_receipt",
    payload: {
      invoiceId: id,
      invoiceNumber,
      description,
      totalMinor: tax.totalMinor.toString(),
      subtotalMinor: tax.subtotalMinor.toString(),
      taxMinor: tax.taxMinor.toString(),
      currency: input.plan.currency,
      taxRateBps: input.plan.tax_rate_bps,
      periodStart: input.periodStart?.toISOString() ?? null,
      periodEnd: input.periodEnd?.toISOString() ?? null,
      issuedAt: row.issued_at.toISOString(),
      paymentReference:
        input.providerTransactionId ?? input.providerInvoiceId ?? null,
      status: input.status,
      planKey: input.plan.plan_key,
      planName: input.plan.plan_name,
    },
  });
  return row;
}

export async function findInvoiceByProviderInvoice(
  pool: Pool | PoolClient,
  provider: string,
  providerInvoiceId: string,
): Promise<InvoiceRow | null> {
  const result = await pool.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS}
       FROM billing.invoices WHERE provider=$1 AND provider_invoice_id=$2`,
    [provider, providerInvoiceId],
  );
  return result.rows[0] ?? null;
}

export async function findInvoiceByCheckout(
  pool: Pool | PoolClient,
  checkoutId: string,
): Promise<InvoiceRow | null> {
  const result = await pool.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS}
       FROM billing.invoices WHERE checkout_id=$1`,
    [checkoutId],
  );
  return result.rows[0] ?? null;
}

export async function markInvoiceRefunded(
  client: PoolClient,
  invoiceId: string,
  status: "refunded" | "partially_refunded",
): Promise<void> {
  await client.query(
    `UPDATE billing.invoices SET status=$2, updated_at=now() WHERE id=$1`,
    [invoiceId, status],
  );
}

export async function nextCreditNoteNumber(client: PoolClient): Promise<string> {
  const result = await client.query<{ value: string }>(
    `SELECT nextval('billing.credit_note_number_seq')::text AS value`,
  );
  const serial = String(result.rows[0]!.value).padStart(6, "0");
  return `CN-${new Date().getUTCFullYear()}-${serial}`;
}

export interface CreateCreditNoteInput {
  billingAccountId: string;
  invoiceId: string;
  kind: "refund" | "dispute";
  amountMinor: bigint;
  reason: string;
  provider: string;
  providerReference: string;
  sourceKey: string;
  metadata?: Record<string, unknown>;
}

export async function createCreditNoteTx(
  client: PoolClient,
  input: CreateCreditNoteInput,
): Promise<{ creditNote: CreditNoteRow; replayed: boolean } | null> {
  if (input.amountMinor <= 0n) return null;
  const existing = await client.query<CreditNoteRow>(
    `SELECT ${CREDIT_NOTE_COLUMNS} FROM billing.credit_notes WHERE source_key=$1`,
    [input.sourceKey],
  );
  if (existing.rows[0]) return { creditNote: existing.rows[0], replayed: true };
  const invoiceResult = await client.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS}
       FROM billing.invoices WHERE id=$1 AND billing_account_id=$2`,
    [input.invoiceId, input.billingAccountId],
  );
  const invoice = invoiceResult.rows[0];
  if (!invoice) missing("Invoice not found");
  const prior = await client.query<{ total: string; tax: string }>(
    `SELECT COALESCE(SUM(total_minor),0)::text AS total,
            COALESCE(SUM(tax_minor),0)::text AS tax
       FROM billing.credit_notes WHERE invoice_id=$1`,
    [invoice.id],
  );
  const invoiceTotal = BigInt(invoice.total_minor);
  const priorTotal = BigInt(prior.rows[0]?.total ?? "0");
  const remainingCreditable = invoiceTotal - priorTotal;
  if (remainingCreditable <= 0n) return null;
  const total =
    input.amountMinor < remainingCreditable ? input.amountMinor : remainingCreditable;
  if (total <= 0n) return null;
  const cumulativeTotal = priorTotal + total;
  const priorTax = BigInt(prior.rows[0]?.tax ?? "0");
  const invoiceTax = BigInt(invoice.tax_minor);
  const cumulativeTax =
    invoiceTotal > 0n
      ? roundDivide(invoiceTax * cumulativeTotal, invoiceTotal)
      : 0n;
  let tax = cumulativeTax > priorTax ? cumulativeTax - priorTax : 0n;
  if (tax > total) tax = total;
  const subtotal = total - tax;
  const id = `cno_${randomUUID()}`;
  const creditNoteNumber = await nextCreditNoteNumber(client);
  const snapshot = parseSnapshot(invoice);
  const result = await client.query<CreditNoteRow>(
    `INSERT INTO billing.credit_notes(
       id, credit_note_number, billing_account_id, invoice_id, kind, status,
       currency, subtotal_minor, tax_minor, total_minor, reason, provider,
       provider_reference, source_key, snapshot, metadata
     ) VALUES($1,$2,$3,$4,$5,'issued',$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
     RETURNING ${CREDIT_NOTE_COLUMNS}`,
    [
      id,
      creditNoteNumber,
      input.billingAccountId,
      invoice.id,
      input.kind,
      invoice.currency,
      subtotal.toString(),
      tax.toString(),
      total.toString(),
      input.reason,
      input.provider,
      input.providerReference,
      input.sourceKey,
      JSON.stringify({
        version: 1,
        invoiceId: invoice.id,
        invoiceNumber: invoice.invoice_number,
        kind: input.kind,
        reason: input.reason,
        provider: input.provider,
        providerReference: input.providerReference,
        issuer: snapshot.issuer,
        payer: snapshot.payer,
        currency: invoice.currency,
        subtotalMinor: subtotal.toString(),
        taxMinor: tax.toString(),
        totalMinor: total.toString(),
      }),
      JSON.stringify(input.metadata ?? {}),
    ],
  );
  return { creditNote: result.rows[0]!, replayed: false };
}

async function creditNotesByInvoice(
  pool: Pool | PoolClient,
  invoiceIds: string[],
): Promise<Map<string, CreditNoteRow[]>> {
  const byInvoice = new Map<string, CreditNoteRow[]>();
  if (!invoiceIds.length) return byInvoice;
  const notes = await pool.query<CreditNoteRow>(
    `SELECT ${CREDIT_NOTE_COLUMNS}
       FROM billing.credit_notes WHERE invoice_id = ANY($1::text[])
      ORDER BY issued_at, id`,
    [invoiceIds],
  );
  for (const note of notes.rows) {
    const list = byInvoice.get(note.invoice_id) ?? [];
    list.push(note);
    byInvoice.set(note.invoice_id, list);
  }
  return byInvoice;
}

export async function listCreditNotes(
  pool: Pool | PoolClient,
  invoiceId: string,
): Promise<BillingCreditNoteSummary[]> {
  const notes = await creditNotesByInvoice(pool, [invoiceId]);
  return (notes.get(invoiceId) ?? []).map(mapCreditNote);
}

async function invoiceLines(
  pool: Pool | PoolClient,
  invoiceIds: string[],
): Promise<Map<string, InvoiceLineRow[]>> {
  const byInvoice = new Map<string, InvoiceLineRow[]>();
  if (!invoiceIds.length) return byInvoice;
  const lines = await pool.query<InvoiceLineRow>(
    `SELECT id, invoice_id, description, quantity,
            unit_amount_minor::text, amount_minor::text, product_key, plan_key
       FROM billing.invoice_lines WHERE invoice_id = ANY($1::text[])
      ORDER BY id`,
    [invoiceIds],
  );
  for (const line of lines.rows) {
    const list = byInvoice.get(line.invoice_id) ?? [];
    list.push(line);
    byInvoice.set(line.invoice_id, list);
  }
  return byInvoice;
}

export async function listInvoices(
  pool: Pool,
  billingAccountId: string,
  limit = 100,
): Promise<BillingInvoiceSummary[]> {
  const invoices = await pool.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS}
       FROM billing.invoices WHERE billing_account_id=$1
      ORDER BY issued_at DESC, id DESC LIMIT $2`,
    [billingAccountId, Math.min(500, Math.max(1, limit))],
  );
  if (!invoices.rows.length) return [];
  const ids = invoices.rows.map((invoice) => invoice.id);
  const lines = await invoiceLines(pool, ids);
  const creditNotes = await creditNotesByInvoice(pool, ids);
  return invoices.rows.map((invoice) =>
    mapInvoice(
      invoice,
      lines.get(invoice.id) ?? [],
      creditNotes.get(invoice.id) ?? [],
    ),
  );
}

export async function getInvoiceForAccount(
  pool: Pool,
  billingAccountId: string,
  invoiceId: string,
): Promise<BillingInvoiceSummary> {
  const invoice = await pool.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS}
       FROM billing.invoices WHERE id=$1 AND billing_account_id=$2`,
    [invoiceId, billingAccountId],
  );
  if (!invoice.rows[0]) missing("Invoice not found");
  const lines = await invoiceLines(pool, [invoiceId]);
  const creditNotes = await creditNotesByInvoice(pool, [invoiceId]);
  return mapInvoice(
    invoice.rows[0],
    lines.get(invoiceId) ?? [],
    creditNotes.get(invoiceId) ?? [],
  );
}

export async function getInvoice(
  pool: Pool,
  invoiceId: string,
): Promise<BillingInvoiceSummary> {
  const invoice = await pool.query<InvoiceRow>(
    `SELECT ${INVOICE_COLUMNS} FROM billing.invoices WHERE id=$1`,
    [invoiceId],
  );
  if (!invoice.rows[0]) missing("Invoice not found");
  const lines = await invoiceLines(pool, [invoiceId]);
  const creditNotes = await creditNotesByInvoice(pool, [invoiceId]);
  return mapInvoice(
    invoice.rows[0],
    lines.get(invoiceId) ?? [],
    creditNotes.get(invoiceId) ?? [],
  );
}

export function invoiceTotal(invoice: InvoiceRow): string {
  return wire(invoice.total_minor);
}

export function invoiceNotificationPayload(
  invoice: BillingInvoiceSummary,
): Record<string, unknown> {
  const first = invoice.lines[0];
  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    description: first?.description ?? "KasiTek subscription",
    totalMinor: invoice.totalMinor,
    subtotalMinor: invoice.subtotalMinor,
    taxMinor: invoice.taxMinor,
    currency: invoice.currency,
    taxRateBps: invoice.taxRateBps,
    periodStart: invoice.periodStart,
    periodEnd: invoice.periodEnd,
    issuedAt: invoice.issuedAt,
    paymentReference: invoice.paymentReference,
    status: invoice.status,
    planKey: first?.planKey ?? null,
    planName: first?.description ?? "KasiTek subscription",
  };
}
