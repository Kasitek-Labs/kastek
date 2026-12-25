-- Unified KasiTek platform subscription schema (clean-slate pre-production):
-- 1) Remove leftover 006_sandbox_scope artifacts.
-- 2) Dynamic product registry with tenant_mode ('single' | 'multi') and FKs
--    replacing hardcoded product CHECK constraints.
-- 3) Formalized capability metadata (scope, reset_policy, enforcement).
-- 4) Separate billing interval ('monthly' | 'annual') from credit_grant_interval,
--    pre-VAT defaults (tax_rate_bps = 0, tax_inclusive = false), and
--    provider-agnostic billing.plan_provider_prices.
-- 5) Scheduled downgrades on billing.subscriptions.
-- 6) Optional per-product / per-workspace spend caps (billing.spend_caps).
-- 7) Purge stale *-sandbox-unlimited and legacy per-product plans/packs.

-- 1) Leftover 006_sandbox_scope cleanup
ALTER TABLE billing.accounts DROP COLUMN IF EXISTS environment;
ALTER TABLE billing.plans DROP COLUMN IF EXISTS audience;
DELETE FROM billing.schema_migrations WHERE name = '006_sandbox_scope.sql';

-- 2) Dynamic product registry
ALTER TABLE billing.catalog_products
  ADD COLUMN IF NOT EXISTS tenant_mode text NOT NULL DEFAULT 'single'
    CHECK (tenant_mode IN ('single', 'multi'));

INSERT INTO billing.catalog_products (key, name, description, tenant_mode, active)
VALUES
  (
    'kasitek',
    'KasiTek',
    'Unified KasiTek platform subscription covering all ecosystem products.',
    'single',
    true
  ),
  (
    'platform',
    'KasiTek Platform',
    'Shared organization seats, AI wallet, BYOK and platform capabilities.',
    'single',
    true
  )
ON CONFLICT (key) DO UPDATE SET
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  tenant_mode = EXCLUDED.tenant_mode,
  active = true,
  updated_at = now();

UPDATE billing.catalog_products
   SET tenant_mode = 'multi', updated_at = now()
 WHERE key = 'agency';

ALTER TABLE billing.account_links
  DROP CONSTRAINT IF EXISTS account_links_product_check;

ALTER TABLE billing.usage_events
  DROP CONSTRAINT IF EXISTS usage_events_product_check;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'account_links_product_fkey'
       AND conrelid = 'billing.account_links'::regclass
  ) THEN
    ALTER TABLE billing.account_links
      ADD CONSTRAINT account_links_product_fkey
      FOREIGN KEY (product) REFERENCES billing.catalog_products(key) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'usage_events_product_fkey'
       AND conrelid = 'billing.usage_events'::regclass
  ) THEN
    ALTER TABLE billing.usage_events
      ADD CONSTRAINT usage_events_product_fkey
      FOREIGN KEY (product) REFERENCES billing.catalog_products(key) ON DELETE RESTRICT;
  END IF;
END $$;

-- Single- vs multi-tenant uniqueness per (billing_account_id, product) is
-- enforced transactionally using billing.catalog_products.tenant_mode.
DROP INDEX IF EXISTS billing.billing_account_links_active_product;

-- 3) Formalized capability metadata
ALTER TABLE billing.capabilities
  ADD COLUMN IF NOT EXISTS scope text NOT NULL DEFAULT 'org'
    CHECK (scope IN ('org', 'workspace')),
  ADD COLUMN IF NOT EXISTS reset_policy text NOT NULL DEFAULT 'none'
    CHECK (reset_policy IN ('none', 'daily', 'monthly')),
  ADD COLUMN IF NOT EXISTS enforcement text NOT NULL DEFAULT 'hard_limit'
    CHECK (enforcement IN ('hard_limit', 'soft_limit', 'feature_flag'));

-- 4) Intervals, pre-VAT defaults, and provider-agnostic pricing map
ALTER TABLE billing.plan_versions
  DROP CONSTRAINT IF EXISTS plan_versions_interval_check;

ALTER TABLE billing.plan_versions
  ADD CONSTRAINT plan_versions_interval_check
  CHECK (interval IN ('monthly', 'annual'));

ALTER TABLE billing.plan_versions
  ADD COLUMN IF NOT EXISTS credit_grant_interval text NOT NULL DEFAULT 'monthly'
    CHECK (credit_grant_interval IN ('monthly', 'annual'));

ALTER TABLE billing.accounts
  ALTER COLUMN tax_rate_bps SET DEFAULT 0;

ALTER TABLE billing.plan_versions
  ALTER COLUMN tax_rate_bps SET DEFAULT 0,
  ALTER COLUMN tax_inclusive SET DEFAULT false;

ALTER TABLE billing.credit_packs
  ALTER COLUMN tax_rate_bps SET DEFAULT 0,
  ALTER COLUMN tax_inclusive SET DEFAULT false;

CREATE TABLE IF NOT EXISTS billing.plan_provider_prices (
  id text PRIMARY KEY,
  plan_version_id text NOT NULL REFERENCES billing.plan_versions(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider ~ '^[a-z0-9._-]{1,40}$'),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  external_price_id text NOT NULL CHECK (length(external_price_id) BETWEEN 1 AND 200),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_version_id, provider, currency)
);

CREATE INDEX IF NOT EXISTS billing_plan_provider_prices_lookup
  ON billing.plan_provider_prices(provider, currency, external_price_id)
  WHERE active = true;

INSERT INTO billing.plan_provider_prices (
  id, plan_version_id, provider, currency, external_price_id, active
)
SELECT
  'ppp_' || md5(v.id || ':paystack:' || v.currency),
  v.id,
  'paystack',
  v.currency,
  v.paystack_plan_code,
  true
FROM billing.plan_versions v
WHERE v.paystack_plan_code IS NOT NULL
  AND length(trim(v.paystack_plan_code)) > 0
ON CONFLICT (plan_version_id, provider, currency) DO UPDATE SET
  external_price_id = EXCLUDED.external_price_id,
  active = true,
  updated_at = now();

-- 5) Scheduled end-of-period downgrades
ALTER TABLE billing.subscriptions
  ADD COLUMN IF NOT EXISTS scheduled_plan_version_id text
    REFERENCES billing.plan_versions(id) ON DELETE RESTRICT;

-- 6) Optional per-product / per-workspace spend caps
CREATE TABLE IF NOT EXISTS billing.spend_caps (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  workspace_id text,
  monthly_limit_micro_usd bigint NOT NULL CHECK (monthly_limit_micro_usd >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS billing_spend_caps_unique
  ON billing.spend_caps(billing_account_id, product_key, COALESCE(workspace_id, ''));

ALTER TABLE billing.credit_reservations
  ADD COLUMN IF NOT EXISTS workspace_id text;

ALTER TABLE billing.usage_events
  ADD COLUMN IF NOT EXISTS workspace_id text;

CREATE INDEX IF NOT EXISTS billing_usage_events_spend_cap
  ON billing.usage_events(billing_account_id, product, workspace_id, occurred_at);

-- 7) Clean-slate pre-production purge of stale sandbox & legacy per-product catalog rows
DELETE FROM billing.credit_grants
 WHERE metadata->>'planKey' LIKE '%-sandbox-unlimited';

UPDATE billing.credit_accounts c
   SET balance = COALESCE((
         SELECT SUM(g.remaining)
           FROM billing.credit_grants g
          WHERE g.account_id = c.id
            AND g.remaining > 0
            AND g.starts_at <= now()
            AND (g.ends_at IS NULL OR g.ends_at > now())
       ), 0),
       updated_at = now()
 WHERE c.balance >= 100000000000;

DELETE FROM billing.subscriptions WHERE product_key <> 'kasitek';
DELETE FROM billing.checkouts WHERE product_key <> 'kasitek';
DELETE FROM billing.plans WHERE product_key <> 'kasitek';
DELETE FROM billing.credit_packs WHERE product_key <> 'kasitek';

UPDATE billing.accounts
   SET tax_rate_bps = 0, updated_at = now()
 WHERE vat_number IS NULL;
