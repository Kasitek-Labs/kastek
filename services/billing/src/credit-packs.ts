import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingCreditPackSummary,
  BillingProduct,
} from "@kasitek-labs/contracts";
import { taxBreakdown } from "./money.js";
import { bad, conflict, missing, optionalText, slug, text } from "./util.js";

export interface CreditPackRow {
  id: string;
  key: string;
  product_key: BillingProduct;
  name: string;
  description: string | null;
  currency: string;
  amount_minor: string;
  tax_inclusive: boolean;
  tax_rate_bps: number;
  credits_micro_usd: string;
  expires_in_days: number | null;
  active: boolean;
  display_order: number;
}

export const CREDIT_PACK_COLUMNS = `id, key, product_key, name, description, currency,
  amount_minor::text, tax_inclusive, tax_rate_bps, credits_micro_usd::text,
  expires_in_days, active, display_order`;

export function creditPackSummary(pack: CreditPackRow): BillingCreditPackSummary {
  const gross = taxBreakdown(
    BigInt(pack.amount_minor),
    pack.tax_inclusive,
    pack.tax_rate_bps,
  ).totalMinor;
  return {
    key: pack.key,
    product: pack.product_key,
    name: pack.name,
    description: pack.description,
    currency: pack.currency,
    amountMinor: pack.amount_minor,
    taxInclusive: pack.tax_inclusive,
    taxRateBps: pack.tax_rate_bps,
    grossAmountMinor: gross.toString(),
    creditsMicroUsd: pack.credits_micro_usd,
    expiresInDays: pack.expires_in_days,
    displayOrder: pack.display_order,
    active: pack.active,
  };
}

export async function listCreditPacks(
  pool: Pool | PoolClient,
  options?: { product?: BillingProduct | null; currency?: string; includeInactive?: boolean },
): Promise<BillingCreditPackSummary[]> {
  const product = options?.product === undefined ? "kasitek" : options.product;
  const result = await pool.query<CreditPackRow>(
    `SELECT ${CREDIT_PACK_COLUMNS}
       FROM billing.credit_packs
      WHERE ($1::boolean OR active=true)
        AND ($2::text IS NULL OR product_key=$2)
        AND ($3::text IS NULL OR currency=$3)
      ORDER BY display_order, amount_minor, key`,
    [options?.includeInactive ?? false, product, options?.currency?.toUpperCase() ?? null],
  );
  return result.rows.map(creditPackSummary);
}

export async function getCreditPack(
  pool: Pool | PoolClient,
  key: string,
): Promise<CreditPackRow> {
  const result = await pool.query<CreditPackRow>(
    `SELECT ${CREDIT_PACK_COLUMNS}
       FROM billing.credit_packs
      WHERE product_key='kasitek' AND key=$1 AND active=true`,
    [key],
  );
  if (!result.rows[0]) missing("Credit pack not found");
  return result.rows[0];
}

export async function getCreditPackByKey(
  pool: Pool | PoolClient,
  key: string,
): Promise<CreditPackRow> {
  const result = await pool.query<CreditPackRow>(
    `SELECT ${CREDIT_PACK_COLUMNS} FROM billing.credit_packs WHERE key=$1`,
    [key],
  );
  if (!result.rows[0]) missing("Credit pack not found");
  return result.rows[0];
}

export interface CreditPackInput {
  key: string;
  product?: BillingProduct;
  name: string;
  description?: string | null;
  currency?: string;
  amountMinor: string;
  taxInclusive?: boolean;
  taxRateBps?: number;
  creditsMicroUsd: string;
  expiresInDays?: number | null;
  displayOrder?: number;
  active?: boolean;
}

function validatePackValues(input: {
  currency: string;
  amountMinor: string;
  taxRateBps: number;
  creditsMicroUsd: string;
  expiresInDays: number | null;
}): void {
  if (!/^[A-Z]{3}$/.test(input.currency)) bad("Credit pack currency is invalid");
  if (BigInt(input.amountMinor) <= 0n) bad("Credit pack amount must be positive");
  if (!Number.isInteger(input.taxRateBps) || input.taxRateBps < 0 || input.taxRateBps > 10_000)
    bad("Credit pack tax rate is invalid");
  if (BigInt(input.creditsMicroUsd) <= 0n) bad("Credit pack credits must be positive");
  if (input.expiresInDays !== null && (!Number.isInteger(input.expiresInDays) || input.expiresInDays <= 0))
    bad("Credit pack expiry days must be positive");
}

export async function createCreditPack(
  pool: Pool,
  input: CreditPackInput,
): Promise<BillingCreditPackSummary> {
  const key = slug(input.key, "Credit pack key");
  const product = input.product ?? "kasitek";
  const currency = (input.currency ?? "ZAR").toUpperCase();
  const taxInclusive = input.taxInclusive ?? false;
  const taxRateBps = input.taxRateBps ?? 0;
  const expiresInDays = input.expiresInDays ?? null;
  validatePackValues({
    currency,
    amountMinor: input.amountMinor,
    taxRateBps,
    creditsMicroUsd: input.creditsMicroUsd,
    expiresInDays,
  });
  const existing = await pool.query(`SELECT 1 FROM billing.credit_packs WHERE key=$1`, [key]);
  if (existing.rowCount) conflict("Credit pack key is already in use");
  const result = await pool.query<CreditPackRow>(
    `INSERT INTO billing.credit_packs(
       id, key, product_key, name, description, currency,
       amount_minor, tax_inclusive, tax_rate_bps, credits_micro_usd,
       expires_in_days, display_order, active
     ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
     RETURNING ${CREDIT_PACK_COLUMNS}`,
    [
      `crp_${randomUUID()}`,
      key,
      product,
      text(input.name, "Credit pack name", 120),
      optionalText(input.description, 2000),
      currency,
      input.amountMinor,
      taxInclusive,
      taxRateBps,
      input.creditsMicroUsd,
      expiresInDays,
      input.displayOrder ?? 0,
      input.active ?? true,
    ],
  );
  return creditPackSummary(result.rows[0]!);
}

export async function updateCreditPack(
  pool: Pool,
  packKey: string,
  input: Partial<Omit<CreditPackInput, "key">>,
): Promise<BillingCreditPackSummary> {
  const current = await getCreditPackByKey(pool, slug(packKey, "Credit pack key"));
  const currency = (input.currency ?? current.currency).toUpperCase();
  const amountMinor = input.amountMinor ?? current.amount_minor;
  const taxInclusive = input.taxInclusive ?? current.tax_inclusive;
  const taxRateBps = input.taxRateBps ?? current.tax_rate_bps;
  const creditsMicroUsd = input.creditsMicroUsd ?? current.credits_micro_usd;
  const expiresInDays = input.expiresInDays === undefined ? current.expires_in_days : input.expiresInDays;
  validatePackValues({ currency, amountMinor, taxRateBps, creditsMicroUsd, expiresInDays });
  const result = await pool.query<CreditPackRow>(
    `UPDATE billing.credit_packs
        SET name=$2, description=$3, currency=$4, amount_minor=$5,
            tax_inclusive=$6, tax_rate_bps=$7, credits_micro_usd=$8,
            expires_in_days=$9, display_order=$10, active=$11, updated_at=now()
      WHERE id=$1
      RETURNING ${CREDIT_PACK_COLUMNS}`,
    [
      current.id,
      input.name === undefined ? current.name : text(input.name, "Credit pack name", 120),
      input.description === undefined ? current.description : optionalText(input.description, 2000),
      currency,
      amountMinor,
      taxInclusive,
      taxRateBps,
      creditsMicroUsd,
      expiresInDays,
      input.displayOrder ?? current.display_order,
      input.active ?? current.active,
    ],
  );
  return creditPackSummary(result.rows[0]!);
}

export async function deactivateCreditPack(
  pool: Pool,
  packKey: string,
): Promise<{ deactivated: true; key: string }> {
  const key = slug(packKey, "Credit pack key");
  const result = await pool.query(
    `UPDATE billing.credit_packs SET active=false, updated_at=now() WHERE key=$1`,
    [key],
  );
  if (!result.rowCount) missing("Credit pack not found");
  return { deactivated: true, key };
}
