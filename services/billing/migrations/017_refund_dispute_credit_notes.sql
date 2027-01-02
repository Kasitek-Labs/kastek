-- Refund, dispute freeze and credit note support.
--
-- Additive migration:
-- 1) Credit grants track permanently reversed credits and currently frozen
--    credits. Frozen credits stay in the grant balance but cannot be spent or
--    reserved until the dispute freeze is released or finalized.
-- 2) payment_adjustments records cumulative provider refund and finalized
--    dispute loss amounts per original charge so duplicate or out-of-order
--    events cannot over-reverse credits.
-- 3) payment_disputes and payment_dispute_freezes record stable provider
--    dispute identity and the per-grant frozen share for open disputes.
-- 4) credit_notes are immutable documents linked to the original invoice.

ALTER TABLE billing.credit_grants
  ADD COLUMN IF NOT EXISTS frozen bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reversed bigint NOT NULL DEFAULT 0;

ALTER TABLE billing.credit_grants
  DROP CONSTRAINT IF EXISTS credit_grants_frozen_check;
ALTER TABLE billing.credit_grants
  ADD CONSTRAINT credit_grants_frozen_check
  CHECK (frozen >= 0 AND frozen <= remaining);

ALTER TABLE billing.credit_grants
  DROP CONSTRAINT IF EXISTS credit_grants_reversed_check;
ALTER TABLE billing.credit_grants
  ADD CONSTRAINT credit_grants_reversed_check
  CHECK (reversed >= 0 AND remaining + reversed <= amount);

CREATE TABLE IF NOT EXISTS billing.payment_adjustments (
  id text PRIMARY KEY,
  charge_transaction_id text NOT NULL UNIQUE
    REFERENCES billing.provider_transactions(id) ON DELETE RESTRICT,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  provider text NOT NULL,
  charge_reference text NOT NULL,
  invoice_id text REFERENCES billing.invoices(id) ON DELETE SET NULL,
  charge_amount_minor bigint NOT NULL CHECK (charge_amount_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  refunded_minor bigint NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0),
  dispute_loss_minor bigint NOT NULL DEFAULT 0 CHECK (dispute_loss_minor >= 0),
  reversed_minor bigint NOT NULL DEFAULT 0
    CHECK (reversed_minor >= 0 AND reversed_minor <= charge_amount_minor),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_payment_adjustments_account
  ON billing.payment_adjustments(billing_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing.payment_disputes (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_dispute_id text NOT NULL,
  charge_transaction_id text NOT NULL
    REFERENCES billing.provider_transactions(id) ON DELETE RESTRICT,
  charge_reference text NOT NULL,
  invoice_id text REFERENCES billing.invoices(id) ON DELETE SET NULL,
  amount_minor bigint NOT NULL CHECK (amount_minor >= 0),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'released', 'finalized')),
  provider_status text,
  resolution text,
  loss_amount_minor bigint CHECK (loss_amount_minor IS NULL OR loss_amount_minor >= 0),
  resolved_by text,
  resolution_reason text,
  resolved_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_dispute_id)
);

CREATE INDEX IF NOT EXISTS billing_payment_disputes_charge
  ON billing.payment_disputes(charge_transaction_id, status);
CREATE INDEX IF NOT EXISTS billing_payment_disputes_account
  ON billing.payment_disputes(billing_account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS billing.payment_dispute_freezes (
  id text PRIMARY KEY,
  dispute_id text NOT NULL REFERENCES billing.payment_disputes(id) ON DELETE CASCADE,
  grant_id text NOT NULL REFERENCES billing.credit_grants(id) ON DELETE CASCADE,
  frozen_micro_usd bigint NOT NULL DEFAULT 0 CHECK (frozen_micro_usd >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dispute_id, grant_id)
);

CREATE INDEX IF NOT EXISTS billing_payment_dispute_freezes_grant
  ON billing.payment_dispute_freezes(grant_id, frozen_micro_usd);

CREATE SEQUENCE IF NOT EXISTS billing.credit_note_number_seq;

CREATE TABLE IF NOT EXISTS billing.credit_notes (
  id text PRIMARY KEY,
  credit_note_number text NOT NULL UNIQUE,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  invoice_id text NOT NULL REFERENCES billing.invoices(id) ON DELETE RESTRICT,
  kind text NOT NULL CHECK (kind IN ('refund', 'dispute')),
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  subtotal_minor bigint NOT NULL CHECK (subtotal_minor >= 0),
  tax_minor bigint NOT NULL CHECK (tax_minor >= 0),
  total_minor bigint NOT NULL CHECK (total_minor > 0),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  provider text,
  provider_reference text,
  source_key text NOT NULL UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS billing_credit_notes_invoice
  ON billing.credit_notes(invoice_id, issued_at, id);
CREATE INDEX IF NOT EXISTS billing_credit_notes_account
  ON billing.credit_notes(billing_account_id, issued_at DESC);

CREATE OR REPLACE FUNCTION billing.guard_credit_note_immutable()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing credit notes are immutable' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS billing_credit_notes_immutable ON billing.credit_notes;
CREATE TRIGGER billing_credit_notes_immutable
  BEFORE UPDATE OR DELETE ON billing.credit_notes
  FOR EACH ROW EXECUTE FUNCTION billing.guard_credit_note_immutable();
