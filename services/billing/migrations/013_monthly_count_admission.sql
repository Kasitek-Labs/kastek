-- Atomic monthly-count admission for published hard-limit meters.
-- A reservation holds quantity against a capability's reset window while the
-- product performs provider I/O. Confirmed success commits one usage event;
-- definitive failure releases the hold; ambiguous outcomes stay pending for
-- reconciliation instead of silently releasing or double-counting.

CREATE TABLE IF NOT EXISTS billing.count_reservations (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  tenant_id text NOT NULL CHECK (length(tenant_id) BETWEEN 1 AND 256),
  workspace_id text,
  meter_key text NOT NULL CHECK (length(meter_key) BETWEEN 1 AND 120),
  quantity bigint NOT NULL CHECK (quantity > 0),
  idempotency_key text NOT NULL UNIQUE,
  usage_idempotency_key text NOT NULL CHECK (length(usage_idempotency_key) BETWEEN 1 AND 240),
  reference text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'committed', 'released')),
  reset_policy text NOT NULL CHECK (reset_policy IN ('none', 'daily', 'monthly')),
  scope text NOT NULL CHECK (scope IN ('org', 'workspace')),
  period_start timestamptz NOT NULL,
  period_end timestamptz,
  usage_event_id text REFERENCES billing.usage_events(id) ON DELETE SET NULL,
  committed_at timestamptz,
  released_at timestamptz,
  release_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_count_reservations_scope
  ON billing.count_reservations(
    billing_account_id, product_key, meter_key, status,
    period_start, period_end, workspace_id
  );

CREATE INDEX IF NOT EXISTS billing_count_reservations_usage
  ON billing.count_reservations(usage_idempotency_key);

CREATE INDEX IF NOT EXISTS billing_count_reservations_account
  ON billing.count_reservations(billing_account_id, created_at DESC);
