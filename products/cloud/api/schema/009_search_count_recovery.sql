-- Durable search-count admission phases.
--
-- A search persists its count intent and stable idempotency key before calling
-- Billing reserveCount. The explicit reserve/provider phases let recovery tell
-- an unused pre-provider hold (safe to release) from ambiguous provider work
-- (which must stay reconciliation_required).

DO $$
DECLARE
  constraint_name text;
BEGIN
  SELECT conname INTO constraint_name
    FROM pg_constraint
   WHERE conrelid = 'cloud_control.billing_settlement_intents'::regclass
     AND contype = 'c'
     AND pg_get_constraintdef(oid) LIKE '%count_status%';
  IF constraint_name IS NOT NULL THEN
    EXECUTE format(
      'ALTER TABLE cloud_control.billing_settlement_intents DROP CONSTRAINT %I',
      constraint_name
    );
  END IF;
END $$;

ALTER TABLE cloud_control.billing_settlement_intents
  ADD CONSTRAINT billing_settlement_intents_count_status_check
  CHECK (count_status IN (
    'none', 'reserve_pending', 'held', 'provider_active',
    'commit_pending', 'release_pending',
    'committed', 'released', 'reconciliation_required'
  ));
