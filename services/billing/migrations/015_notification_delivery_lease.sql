-- Per-notice worker claim lease for the customer notification outbox.
--
-- Workers atomically claim due pending rows with SKIP LOCKED and hold the row
-- until completion. A crashed worker leaves its claim behind; the row becomes
-- claimable again after claim_expires_at so delivery can be retried without a
-- second worker sending the same pending notice concurrently. Delivery retries
-- reuse the stable notification id as the provider idempotency key.

ALTER TABLE billing.notifications
  ADD COLUMN IF NOT EXISTS claim_token text,
  ADD COLUMN IF NOT EXISTS claim_expires_at timestamptz;

CREATE INDEX IF NOT EXISTS billing_notifications_claimable
  ON billing.notifications(status, next_attempt_at, claim_expires_at);
