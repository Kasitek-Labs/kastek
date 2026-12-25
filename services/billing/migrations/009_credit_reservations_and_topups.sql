-- Managed inference and managed web-search support:
-- 1) One-time credit top-up packs purchased with Paystack (ZAR price, micro-USD credit value).
-- 2) Credit-pack checkouts alongside existing subscription plan checkouts.
-- 3) Atomic pre-flight credit reservations backed by the existing
--    billing.credit_accounts.reserved_balance column.
-- 4) A dedicated micro-USD managed web-search cost meter for the agents product.

CREATE TABLE IF NOT EXISTS billing.credit_packs (
  id text PRIMARY KEY,
  key text NOT NULL UNIQUE,
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  name text NOT NULL,
  description text,
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint NOT NULL CHECK (amount_minor > 0),
  tax_inclusive boolean NOT NULL DEFAULT true,
  tax_rate_bps integer NOT NULL DEFAULT 1500 CHECK (tax_rate_bps BETWEEN 0 AND 10000),
  credits_micro_usd bigint NOT NULL CHECK (credits_micro_usd > 0),
  expires_in_days integer CHECK (expires_in_days IS NULL OR expires_in_days > 0),
  active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_credit_packs_product
  ON billing.credit_packs(product_key, active, display_order);

ALTER TABLE billing.checkouts
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'subscription';

ALTER TABLE billing.checkouts
  DROP CONSTRAINT IF EXISTS checkouts_kind_check;

ALTER TABLE billing.checkouts
  ADD CONSTRAINT checkouts_kind_check
  CHECK (kind IN ('subscription', 'credit_pack'));

ALTER TABLE billing.checkouts
  ALTER COLUMN plan_version_id DROP NOT NULL;

ALTER TABLE billing.checkouts
  ADD COLUMN IF NOT EXISTS credit_pack_key text REFERENCES billing.credit_packs(key) ON DELETE RESTRICT;

ALTER TABLE billing.checkouts
  DROP CONSTRAINT IF EXISTS checkouts_kind_target_check;

ALTER TABLE billing.checkouts
  ADD CONSTRAINT checkouts_kind_target_check
  CHECK (
    (kind = 'subscription' AND plan_version_id IS NOT NULL AND credit_pack_key IS NULL)
    OR (kind = 'credit_pack' AND plan_version_id IS NULL AND credit_pack_key IS NOT NULL)
  );

CREATE TABLE IF NOT EXISTS billing.credit_reservations (
  id text PRIMARY KEY,
  account_id text NOT NULL REFERENCES billing.credit_accounts(id) ON DELETE CASCADE,
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  reference text,
  idempotency_key text NOT NULL UNIQUE,
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd > 0),
  settled_micro_usd bigint NOT NULL DEFAULT 0 CHECK (settled_micro_usd >= 0),
  status text NOT NULL DEFAULT 'reserved'
    CHECK (status IN ('reserved', 'settled', 'released', 'expired')),
  expires_at timestamptz NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_credit_reservations_open
  ON billing.credit_reservations(status, expires_at);

CREATE INDEX IF NOT EXISTS billing_credit_reservations_account
  ON billing.credit_reservations(account_id, created_at DESC);

INSERT INTO billing.capabilities(
  key, product, name, description, kind, unit, value_type,
  display_group, display_order, visible_to_customer,
  implementation_status, credit_cost_per_unit, credit_cost_minimum, active
) VALUES
  ('agent_web_search_cost', 'agents', 'Web search usage',
   'Managed web search cost settled by agent tasks, in micro-USD.',
   'meter', 'micro_usd', 'decimal', 'Usage', 6, true, 'implemented', 1, 0, true)
ON CONFLICT (key) DO UPDATE SET
  unit=EXCLUDED.unit,
  value_type=EXCLUDED.value_type,
  credit_cost_per_unit=EXCLUDED.credit_cost_per_unit,
  credit_cost_minimum=EXCLUDED.credit_cost_minimum,
  implementation_status=EXCLUDED.implementation_status,
  description=EXCLUDED.description,
  active=true,
  updated_at=now();
