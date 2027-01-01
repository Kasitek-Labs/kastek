-- Immutable invoice snapshots and durable customer notification outbox.
--
-- 1) Invoices keep an immutable JSON snapshot of issuer, payer, billing
--    address, tax identifiers, currency, plan/line and payment reference.
--    Existing invoices are backfilled once from current account data; later
--    price or contact edits cannot rewrite them.
-- 2) A database trigger rejects updates to financial/snapshot columns on
--    invoices and to invoice lines. Only invoice status (refund markers) and
--    updated_at may change after issuance.
-- 3) Customer notifications are durable intents keyed by event + recipient +
--    channel so webhook/callback/reconciliation replays produce one delivery.

ALTER TABLE billing.invoices
  ADD COLUMN IF NOT EXISTS snapshot jsonb NOT NULL DEFAULT '{}'::jsonb;

UPDATE billing.invoices i
   SET snapshot = jsonb_build_object(
         'version', 1,
         'issuer', jsonb_build_object(
           'name', 'KasiTek',
           'addressLines', '[]'::jsonb,
           'taxId', NULL,
           'email', NULL,
           'website', NULL
         ),
         'payer', jsonb_build_object(
           'billingAccountId', i.billing_account_id,
           'name', a.name,
           'email', a.billing_email,
           'taxId', a.vat_number,
           'payerOrganizationId', a.payer_organization_id
         ),
         'billingAddress', a.billing_address,
         'taxIdentifiers', jsonb_build_object(
           'issuer', NULL,
           'customer', a.vat_number
         ),
         'payment', jsonb_build_object(
           'provider', i.provider,
           'providerInvoiceId', i.provider_invoice_id,
           'providerTransactionId', i.provider_transaction_id,
           'reference', i.provider_transaction_id
         )
       )
  FROM billing.accounts a
 WHERE a.id = i.billing_account_id
   AND i.snapshot = '{}'::jsonb;

CREATE OR REPLACE FUNCTION billing.guard_invoice_immutable()
RETURNS trigger AS $$
BEGIN
  IF NEW.invoice_number IS DISTINCT FROM OLD.invoice_number
     OR NEW.billing_account_id IS DISTINCT FROM OLD.billing_account_id
     OR NEW.subscription_id IS DISTINCT FROM OLD.subscription_id
     OR NEW.checkout_id IS DISTINCT FROM OLD.checkout_id
     OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.provider_invoice_id IS DISTINCT FROM OLD.provider_invoice_id
     OR NEW.provider_transaction_id IS DISTINCT FROM OLD.provider_transaction_id
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.subtotal_minor IS DISTINCT FROM OLD.subtotal_minor
     OR NEW.tax_minor IS DISTINCT FROM OLD.tax_minor
     OR NEW.total_minor IS DISTINCT FROM OLD.total_minor
     OR NEW.tax_rate_bps IS DISTINCT FROM OLD.tax_rate_bps
     OR NEW.tax_inclusive IS DISTINCT FROM OLD.tax_inclusive
     OR NEW.period_start IS DISTINCT FROM OLD.period_start
     OR NEW.period_end IS DISTINCT FROM OLD.period_end
     OR NEW.issued_at IS DISTINCT FROM OLD.issued_at
     OR NEW.due_at IS DISTINCT FROM OLD.due_at
     OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
     OR NEW.metadata IS DISTINCT FROM OLD.metadata
     OR NEW.snapshot IS DISTINCT FROM OLD.snapshot
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'billing invoice snapshot is immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS billing_invoices_immutable ON billing.invoices;
CREATE TRIGGER billing_invoices_immutable
  BEFORE UPDATE ON billing.invoices
  FOR EACH ROW EXECUTE FUNCTION billing.guard_invoice_immutable();

CREATE OR REPLACE FUNCTION billing.guard_invoice_line_immutable()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'billing invoice lines are immutable' USING ERRCODE = 'check_violation';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS billing_invoice_lines_immutable ON billing.invoice_lines;
CREATE TRIGGER billing_invoice_lines_immutable
  BEFORE UPDATE ON billing.invoice_lines
  FOR EACH ROW EXECUTE FUNCTION billing.guard_invoice_line_immutable();

CREATE TABLE IF NOT EXISTS billing.notifications (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  event_key text NOT NULL CHECK (length(event_key) BETWEEN 1 AND 400),
  recipient text NOT NULL CHECK (length(recipient) BETWEEN 3 AND 320),
  channel text NOT NULL DEFAULT 'email' CHECK (channel IN ('email')),
  kind text NOT NULL CHECK (kind IN (
    'invoice_receipt',
    'trial_expiry',
    'renewal_failure',
    'renewal_recovery',
    'subscription_canceled',
    'subscription_reactivated',
    'plan_change',
    'refund',
    'balance_low',
    'balance_exhausted',
    'payment_method_updated'
  )),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'failed')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  provider_message_id text,
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (event_key, recipient, channel)
);

CREATE INDEX IF NOT EXISTS billing_notifications_pending
  ON billing.notifications(status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS billing_notifications_account
  ON billing.notifications(billing_account_id, created_at DESC);
