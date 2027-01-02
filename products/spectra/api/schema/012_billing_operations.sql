-- Durable Spectra billing operations and separate wallet-charge fields.
-- Additive and non-destructive: reported cost remains in runs.cost_usd and
-- trials.cost_usd for analytics/run safety; wallet charges and holds are kept
-- separately so BYOK, external and Cloud-settled Nexus work never creates a
-- Spectra wallet debit.
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS billed_micro_usd bigint NOT NULL DEFAULT 0 CHECK (billed_micro_usd >= 0);
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS reserved_billed_micro_usd bigint NOT NULL DEFAULT 0 CHECK (reserved_billed_micro_usd >= 0);
ALTER TABLE spectra.trials ADD COLUMN IF NOT EXISTS billing jsonb;

CREATE TABLE IF NOT EXISTS spectra.billing_operations (
  reference text PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES spectra.runs(id) ON DELETE CASCADE,
  trial_id uuid REFERENCES spectra.trials(id) ON DELETE CASCADE,
  operation_kind text NOT NULL CHECK (operation_kind IN ('target', 'grader')),
  tenant_id text NOT NULL,
  funding_source text NOT NULL,
  charge_owner text NOT NULL,
  credential_source text NOT NULL,
  meter_key text NOT NULL DEFAULT 'spectra_ai_cost',
  reservation_id text,
  reserved_micro_usd bigint NOT NULL CHECK (reserved_micro_usd > 0),
  actual_base_micro_usd bigint,
  billed_micro_usd bigint,
  markup_bps integer NOT NULL CHECK (markup_bps BETWEEN 0 AND 10000),
  status text NOT NULL CHECK (status IN (
    'reserving', 'reserved', 'in_flight', 'settlement_pending', 'release_pending',
    'settled', 'released', 'reconciliation_required'
  )),
  upstream_charge_reference text,
  receipt jsonb,
  release_reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  released_at timestamptz
);
CREATE INDEX IF NOT EXISTS billing_operations_run_idx ON spectra.billing_operations (run_id, created_at);
CREATE INDEX IF NOT EXISTS billing_operations_trial_idx ON spectra.billing_operations (trial_id, created_at);
CREATE INDEX IF NOT EXISTS billing_operations_recovery_idx ON spectra.billing_operations (status, next_attempt_at);
