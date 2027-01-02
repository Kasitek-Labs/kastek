import type { Pool, PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type {
  BillingAccountEnsureInput,
  BillingAccountEnsureResult,
  BillingProduct,
} from "@kasitek-labs/contracts";
import type { BillingConfig } from "./config.js";
import { transaction } from "./db.js";
import { getActivePlanVersion } from "./catalog.js";
import { ensureCreditAccountTx, grantCreditsTx } from "./credits.js";
import { bad, conflict, missing, optionalText, slug, text } from "./util.js";

export interface AccountRow {
  id: string;
  name: string;
  status: string;
  currency: string;
  tax_rate_bps: number;
  vat_number: string | null;
  billing_email: string;
  billing_email_normalized: string;
  owner_issuer: string | null;
  owner_subject: string | null;
  payer_organization_id: string | null;
  billing_address: unknown;
  provider_customer_id: string | null;
  entitlements_revision: string;
  metadata: unknown;
}

const ACCOUNT_SELECT = `a.id, a.name, a.status, a.currency, a.tax_rate_bps, a.vat_number,
  a.billing_email, a.billing_email_normalized, a.owner_issuer, a.owner_subject,
  a.payer_organization_id, a.billing_address, a.provider_customer_id,
  a.entitlements_revision::text, a.metadata`;

export async function getProductTenantMode(
  pool: Pool | PoolClient,
  product: BillingProduct,
): Promise<"single" | "multi"> {
  const key = slug(product, "Product");
  const result = await pool.query<{ tenant_mode: "single" | "multi" }>(
    `SELECT tenant_mode FROM billing.catalog_products WHERE key=$1 AND active=true`,
    [key],
  );
  if (!result.rows[0]) bad(`Unknown or inactive product: ${key}`);
  return result.rows[0].tenant_mode;
}

export async function getAccountForTenant(
  pool: Pool | PoolClient,
  product: BillingProduct,
  tenantId: string,
): Promise<{ account: AccountRow; linkId: string; role: string }> {
  const cleanTenantId = text(tenantId, "Tenant id", 256);
  const result = await pool.query<AccountRow & { link_id: string; role: string }>(
    `SELECT ${ACCOUNT_SELECT}, l.id AS link_id, l.role
       FROM billing.account_links l
       JOIN billing.accounts a ON a.id=l.billing_account_id
      WHERE l.product=$1 AND l.tenant_id=$2 AND l.status='active'`,
    [product, cleanTenantId],
  );
  if (result.rows[0]) {
    const { link_id, role, ...account } = result.rows[0];
    return { account, linkId: link_id, role };
  }
  if (product === "kasitek") {
    const direct = await pool.query<AccountRow>(
      `SELECT ${ACCOUNT_SELECT}
         FROM billing.accounts a
        WHERE a.id=$1 AND a.status='active'`,
      [cleanTenantId],
    );
    if (direct.rows[0]) {
      return { account: direct.rows[0], linkId: direct.rows[0].id, role: "payer" };
    }
  }
  missing("Billing account is not linked for this tenant");
}

export async function getAccountById(
  pool: Pool | PoolClient,
  accountId: string,
): Promise<AccountRow> {
  const result = await pool.query<AccountRow>(
    `SELECT ${ACCOUNT_SELECT} FROM billing.accounts a WHERE a.id=$1`,
    [accountId],
  );
  if (!result.rows[0]) missing("Billing account not found");
  return result.rows[0];
}

export async function bumpEntitlementRevision(
  client: PoolClient,
  accountId: string,
): Promise<void> {
  await client.query(
    `UPDATE billing.accounts
        SET entitlements_revision=entitlements_revision+1, updated_at=now()
      WHERE id=$1`,
    [accountId],
  );
}

async function bindPayerOrganizationTx(
  client: PoolClient,
  account: AccountRow,
  payerOrganizationId: string,
): Promise<void> {
  if (account.payer_organization_id === payerOrganizationId) return;
  if (account.payer_organization_id)
    conflict(
      "Billing account is already linked to another verified paying organization",
    );
  const duplicate = await client.query<{ id: string }>(
    `SELECT id FROM billing.accounts
      WHERE payer_organization_id=$1 AND id<>$2 LIMIT 1`,
    [payerOrganizationId, account.id],
  );
  if (duplicate.rows[0])
    conflict(
      "Verified paying organization is already linked to another billing account",
    );
  await client.query(
    `UPDATE billing.accounts
        SET payer_organization_id=$2, updated_at=now()
      WHERE id=$1 AND payer_organization_id IS NULL`,
    [account.id, payerOrganizationId],
  );
  account.payer_organization_id = payerOrganizationId;
}

async function assertSingleProductSlotTx(
  client: PoolClient,
  tenantMode: "single" | "multi",
  accountId: string,
  product: BillingProduct,
  tenantId: string,
): Promise<void> {
  if (tenantMode !== "single") return;
  const productLink = await client.query(
    `SELECT 1 FROM billing.account_links
      WHERE billing_account_id=$1 AND product=$2 AND status='active'
        AND tenant_id<>$3`,
    [accountId, product, tenantId],
  );
  if (productLink.rowCount)
    conflict(
      `This billing account already has a ${product} workspace; use a different billing account`,
    );
}

export async function ensureAccount(
  pool: Pool,
  input: BillingAccountEnsureInput,
  config: BillingConfig,
): Promise<BillingAccountEnsureResult> {
  const product = slug(input.product, "Product");
  const tenantId = text(input.tenantId, "Tenant id", 256);
  const name = text(input.name, "Account name", 200);
  const email = text(input.billingEmail, "Billing email", 320);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    bad("Billing email is invalid");
  const normalizedEmail = email.trim().toLowerCase();
  const ownerIssuer = optionalText(input.ownerIssuer, 255);
  const ownerSubject = optionalText(input.ownerSubject, 255);
  if (Boolean(ownerIssuer) !== Boolean(ownerSubject))
    bad("Owner issuer and subject must be provided together");
  const payerOrganizationId = optionalText(input.payerOrganizationId, 256);

  return transaction(pool, async (client) => {
    const tenantMode = await getProductTenantMode(client, product);
    // Lock order: payer organization -> product tenant link -> account product.
    // Cross-product first activation for one verified organization serializes
    // on the payer organization lock; unrelated organizations never share it.
    if (payerOrganizationId) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `account-payer:${payerOrganizationId}`,
      ]);
    }
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `account-link:${product}:${tenantId}`,
    ]);
    const existing = await client.query<AccountRow & { link_id: string }>(
      `SELECT ${ACCOUNT_SELECT}, l.id AS link_id
         FROM billing.account_links l
         JOIN billing.accounts a ON a.id=l.billing_account_id
        WHERE l.product=$1 AND l.tenant_id=$2 AND l.status='active'`,
      [product, tenantId],
    );
    if (existing.rows[0]) {
      const account = existing.rows[0];
      if (payerOrganizationId)
        await bindPayerOrganizationTx(client, account, payerOrganizationId);
      return {
        accountId: account.id,
        product,
        tenantId,
        revision: account.entitlements_revision,
      };
    }

    let account: AccountRow | null = null;
    if (payerOrganizationId) {
      const byPayer = await client.query<AccountRow>(
        `SELECT ${ACCOUNT_SELECT}
           FROM billing.accounts a
          WHERE a.payer_organization_id=$1 AND a.status='active'
          ORDER BY a.created_at LIMIT 1`,
        [payerOrganizationId],
      );
      account = byPayer.rows[0] ?? null;
      if (!account && tenantId === payerOrganizationId) {
        // A legacy Core-linked account may predate payer_organization_id.
        // Adopt it only when exactly one account is mapped to this canonical
        // tenant; duplicates stay open for operator review instead of merging.
        const legacy = await client.query<AccountRow>(
          `SELECT ${ACCOUNT_SELECT}
             FROM billing.accounts a
            WHERE a.status='active' AND a.payer_organization_id IS NULL
              AND EXISTS (
                SELECT 1 FROM billing.account_links l
                 WHERE l.billing_account_id=a.id
                   AND l.tenant_id=$1 AND l.status='active'
              )
            ORDER BY a.created_at LIMIT 2`,
          [tenantId],
        );
        if (legacy.rows.length > 1)
          conflict(
            "Multiple billing accounts map to this verified organization; resolve duplicate links before continuing",
          );
        if (legacy.rows[0]) {
          await bindPayerOrganizationTx(client, legacy.rows[0], payerOrganizationId);
          account = legacy.rows[0];
        }
      }
    }

    if (account) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
        `account-product:${account.id}:${product}`,
      ]);
      await assertSingleProductSlotTx(client, tenantMode, account.id, product, tenantId);
      await client.query(
        `INSERT INTO billing.account_links(id, billing_account_id, product, tenant_id)
         VALUES($1,$2,$3,$4)`,
        [`lnk_${randomUUID()}`, account.id, product, tenantId],
      );
      await ensureFreePlanTx(client, config, account.id, account.currency);
      await bumpEntitlementRevision(client, account.id);
      const revision = await client.query<{ entitlements_revision: string }>(
        `SELECT entitlements_revision::text FROM billing.accounts WHERE id=$1`,
        [account.id],
      );
      return {
        accountId: account.id,
        product,
        tenantId,
        revision: revision.rows[0]!.entitlements_revision,
      };
    }

    const currency = (input.currency ?? config.defaultCurrency).toUpperCase();
    const accountId = `acct_${randomUUID()}`;
    await client.query(
      `INSERT INTO billing.accounts(
         id, name, currency, tax_rate_bps, billing_email,
         billing_email_normalized, owner_issuer, owner_subject,
         payer_organization_id, metadata
       ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        accountId,
        name,
        currency,
        config.taxRateBps,
        email,
        normalizedEmail,
        ownerIssuer,
        ownerSubject,
        payerOrganizationId,
        JSON.stringify(input.metadata ?? {}),
      ],
    );
    await client.query(
      `INSERT INTO billing.account_links(id, billing_account_id, product, tenant_id)
       VALUES($1,$2,$3,$4)`,
      [`lnk_${randomUUID()}`, accountId, product, tenantId],
    );
    await ensureCreditAccountTx(client, accountId);

    await ensureFreePlanTx(client, config, accountId, currency);
    await bumpEntitlementRevision(client, accountId);
    const result = await client.query<{ entitlements_revision: string }>(
      `SELECT entitlements_revision::text FROM billing.accounts WHERE id=$1`,
      [accountId],
    );
    return {
      accountId,
      product,
      tenantId,
      revision: result.rows[0]!.entitlements_revision,
    };
  });
}

export async function ensureFreePlanTx(
  client: PoolClient,
  config: BillingConfig,
  accountId: string,
  currency: string,
): Promise<void> {
  const freePlanKey = config.freePlanKey;
  if (!freePlanKey) return;
  try {
    const plan = await getActivePlanVersion(client, freePlanKey, currency);
    if (plan.product_key !== "kasitek")
      throw new Error(`Free plan ${freePlanKey} must belong to kasitek, got ${plan.product_key}`);
    const active = await client.query(
      `SELECT 1 FROM billing.subscriptions
        WHERE billing_account_id=$1 AND product_key='kasitek'
          AND status IN ('trialing','active','past_due','grace') LIMIT 1`,
      [accountId],
    );
    if (active.rowCount) return;
    const subscriptionId = `sub_${randomUUID()}`;
    await client.query(
      `INSERT INTO billing.subscriptions(
         id, billing_account_id, plan_version_id, product_key, status, provider
       ) VALUES($1,$2,$3,'kasitek','active',NULL)`,
      [subscriptionId, accountId, plan.id],
    );
    const credits = BigInt(plan.credits_per_period ?? "0");
    if (credits > 0n) {
      // Free starter credits are a one-time PROMOTION grant per verified
      // organization billing account, never a repeatable per-workspace grant.
      // A global daily promotion ceiling bounds total promotional exposure.
      const starterKey = `starter:kasitek:${accountId}`;
      const existingStarter = await client.query<{ id: string }>(
        `SELECT id FROM billing.credit_grants WHERE idempotency_key=$1`,
        [starterKey],
      );
      if (!existingStarter.rows[0] && config.promoDailyLimitMicroUsd > 0) {
        const daily = await client.query<{ total: string }>(
          `SELECT COALESCE(SUM(amount),0)::text AS total
             FROM billing.credit_grants
            WHERE source='PROMOTION' AND created_at >= date_trunc('day', now())`,
        );
        const usedToday = BigInt(daily.rows[0]?.total ?? "0");
        if (usedToday + credits <= BigInt(config.promoDailyLimitMicroUsd))
          await grantCreditsTx(client, {
            billingAccountId: accountId,
            product: "kasitek",
            source: "PROMOTION",
            amount: credits,
            reference: starterKey,
            idempotencyKey: starterKey,
            metadata: { starter: true, planKey: freePlanKey, subscriptionId, free: true },
          });
      }
    }
  } catch (error) {
    // A missing free plan must not block account creation. The account can
    // be assigned a plan through the admin API once the catalog exists.
    if (!(error instanceof Error) || !/not found/i.test(error.message))
      throw error;
  }
}

export async function linkTenant(
  pool: Pool,
  input: {
    accountId: string;
    product: BillingProduct;
    tenantId: string;
    role?: "payer" | "member";
  },
): Promise<unknown> {
  const product = slug(input.product, "Product");
  const tenantId = text(input.tenantId, "Tenant id", 256);
  return transaction(pool, async (client) => {
    const tenantMode = await getProductTenantMode(client, product);
    // Match ensureAccount lock order: tenant link before account product.
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `account-link:${product}:${tenantId}`,
    ]);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
      `account-product:${input.accountId}:${product}`,
    ]);
    const account = await client.query<{ id: string }>(
      `SELECT id FROM billing.accounts WHERE id=$1 FOR UPDATE`,
      [input.accountId],
    );
    if (!account.rows[0]) missing("Billing account not found");
    const existing = await client.query<{ id: string; billing_account_id: string }>(
      `SELECT id, billing_account_id FROM billing.account_links
        WHERE product=$1 AND tenant_id=$2 FOR UPDATE`,
      [product, tenantId],
    );
    if (tenantMode === "single") {
      const activeProductLink = await client.query<{ tenant_id: string }>(
        `SELECT tenant_id FROM billing.account_links
          WHERE billing_account_id=$1 AND product=$2 AND status='active'
            AND tenant_id<>$3 FOR UPDATE`,
        [input.accountId, product, tenantId],
      );
      if (activeProductLink.rows[0])
        conflict(
          `This billing account already has a ${product} workspace; use a different billing account`,
        );
    }
    if (existing.rows[0]) {
      if (existing.rows[0].billing_account_id !== input.accountId)
        conflict("Tenant is already linked to another billing account");
      await client.query(
        `UPDATE billing.account_links SET status='active', role=$2, updated_at=now() WHERE id=$1`,
        [existing.rows[0].id, input.role ?? "payer"],
      );
      await bumpEntitlementRevision(client, input.accountId);
      return { linked: true, reused: true };
    }
    await client.query(
      `INSERT INTO billing.account_links(id, billing_account_id, product, tenant_id, role)
       VALUES($1,$2,$3,$4,$5)`,
      [`lnk_${randomUUID()}`, input.accountId, product, tenantId, input.role ?? "payer"],
    );
    await bumpEntitlementRevision(client, input.accountId);
    return { linked: true, reused: false };
  });
}

export async function hasTenantRole(
  pool: Pool | PoolClient,
  product: BillingProduct,
  tenantId: string,
  roles: Array<"payer" | "member"> = ["payer", "member"],
): Promise<boolean> {
  const result = await pool.query(
    `SELECT 1 FROM billing.account_links
      WHERE product=$1 AND tenant_id=$2 AND status='active' AND role = ANY($3::text[])`,
    [product, tenantId, roles],
  );
  return (result.rowCount ?? 0) > 0;
}

export interface PayerLinkConflictReport {
  legacyUnmappedSharedAccounts: Array<{
    accountId: string;
    name: string;
    products: string[];
    tenantIds: string[];
  }>;
  singleModeDuplicateLinks: Array<{
    accountId: string;
    product: string;
    tenantIds: string[];
  }>;
  duplicatePayerOrganizations: Array<{
    payerOrganizationId: string;
    accountIds: string[];
  }>;
  ambiguousLegacyTenants: Array<{
    tenantId: string;
    accountIds: string[];
  }>;
}

/**
 * Report existing payer-link ambiguity without modifying rows. Operators decide
 * whether a legacy shared account represents one organization or needs a
 * preserving split.
 */
export async function detectPayerLinkConflicts(
  pool: Pool,
): Promise<PayerLinkConflictReport> {
  const [legacy, singleMode, duplicates, ambiguous] = await Promise.all([
    pool.query<{
      account_id: string;
      name: string;
      products: string[];
      tenant_ids: string[];
    }>(
      `SELECT a.id AS account_id, a.name,
              array_agg(DISTINCT l.product ORDER BY l.product) AS products,
              array_agg(DISTINCT l.tenant_id ORDER BY l.tenant_id) AS tenant_ids
         FROM billing.accounts a
         JOIN billing.account_links l
           ON l.billing_account_id=a.id AND l.status='active'
        WHERE a.status='active' AND a.payer_organization_id IS NULL
        GROUP BY a.id, a.name
       HAVING COUNT(DISTINCT l.product) > 1
        ORDER BY a.id`,
    ),
    pool.query<{
      account_id: string;
      product: string;
      tenant_ids: string[];
    }>(
      `SELECT a.id AS account_id, l.product,
              array_agg(l.tenant_id ORDER BY l.tenant_id) AS tenant_ids
         FROM billing.accounts a
         JOIN billing.account_links l
           ON l.billing_account_id=a.id AND l.status='active'
         JOIN billing.catalog_products p
           ON p.key=l.product AND p.tenant_mode='single'
        GROUP BY a.id, l.product
       HAVING COUNT(*) > 1
        ORDER BY a.id, l.product`,
    ),
    pool.query<{
      payer_organization_id: string;
      account_ids: string[];
    }>(
      `SELECT payer_organization_id,
              array_agg(id ORDER BY id) AS account_ids
         FROM billing.accounts
        WHERE payer_organization_id IS NOT NULL
        GROUP BY payer_organization_id
       HAVING COUNT(*) > 1
        ORDER BY payer_organization_id`,
    ),
    pool.query<{
      tenant_id: string;
      account_ids: string[];
    }>(
      `SELECT l.tenant_id,
              array_agg(DISTINCT l.billing_account_id ORDER BY l.billing_account_id) AS account_ids
         FROM billing.account_links l
        WHERE l.status='active'
          AND l.tenant_id IN (
            SELECT payer_organization_id FROM billing.accounts
             WHERE payer_organization_id IS NOT NULL
          )
        GROUP BY l.tenant_id
       HAVING COUNT(DISTINCT l.billing_account_id) > 1
        ORDER BY l.tenant_id`,
    ),
  ]);
  return {
    legacyUnmappedSharedAccounts: legacy.rows.map((row) => ({
      accountId: row.account_id,
      name: row.name,
      products: row.products,
      tenantIds: row.tenant_ids,
    })),
    singleModeDuplicateLinks: singleMode.rows.map((row) => ({
      accountId: row.account_id,
      product: row.product,
      tenantIds: row.tenant_ids,
    })),
    duplicatePayerOrganizations: duplicates.rows.map((row) => ({
      payerOrganizationId: row.payer_organization_id,
      accountIds: row.account_ids,
    })),
    ambiguousLegacyTenants: ambiguous.rows.map((row) => ({
      tenantId: row.tenant_id,
      accountIds: row.account_ids,
    })),
  };
}
