import type { Pool, PoolClient } from "pg";
import type {
  BillingCreditPackSummary,
  BillingProduct,
} from "@kasitek-labs/contracts";
import { taxBreakdown } from "./money.js";
import { missing } from "./util.js";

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
  product?: BillingProduct,
  currency?: string,
): Promise<BillingCreditPackSummary[]> {
  const result = await pool.query<CreditPackRow>(
    `SELECT ${CREDIT_PACK_COLUMNS}
       FROM billing.credit_packs
      WHERE active=true
        AND ($1::text IS NULL OR product_key=$1)
        AND ($2::text IS NULL OR currency=$2)
      ORDER BY product_key, display_order, amount_minor, key`,
    [product ?? null, currency?.toUpperCase() ?? null],
  );
  return result.rows.map(creditPackSummary);
}

export async function getCreditPack(
  pool: Pool | PoolClient,
  product: BillingProduct,
  key: string,
): Promise<CreditPackRow> {
  const result = await pool.query<CreditPackRow>(
    `SELECT ${CREDIT_PACK_COLUMNS}
       FROM billing.credit_packs
      WHERE product_key=$1 AND key=$2 AND active=true`,
    [product, key],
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
