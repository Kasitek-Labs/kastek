-- Durable Cloud billing settlement and search-count intents.
--
-- Provider work happens before Billing settlement. A priced result is persisted
-- here under the original reservation identity before any settlement attempt,
-- so a Billing outage, lost acknowledgement or API process restart can replay
-- settlement without repeating provider work or leaking prompt/provider data.

CREATE TABLE IF NOT EXISTS cloud_control.billing_settlement_intents (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('inference', 'search')),
  reference text NOT NULL,
  status text NOT NULL CHECK (status IN (
    'in_flight', 'settlement_pending', 'release_pending',
    'settled', 'released', 'reconciliation_required'
  )),
  reservation_id text,
  reserved_micro_usd text,
  actual_micro_usd text,
  meter_key text,
  pricing_basis jsonb,
  usage jsonb,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  receipt jsonb,
  release_reason text,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  count_status text NOT NULL DEFAULT 'none' CHECK (count_status IN (
    'none', 'held', 'commit_pending', 'release_pending',
    'committed', 'released', 'reconciliation_required'
  )),
  count_idempotency_key text,
  count_usage_idempotency_key text,
  count_reservation_id text,
  count_release_reason text,
  count_attempts integer NOT NULL DEFAULT 0 CHECK (count_attempts >= 0),
  count_next_attempt_at timestamptz NOT NULL DEFAULT now(),
  count_last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  released_at timestamptz,
  UNIQUE (workspace_id, reference)
);

CREATE INDEX IF NOT EXISTS billing_settlement_intents_pending
  ON cloud_control.billing_settlement_intents (status, next_attempt_at);
CREATE INDEX IF NOT EXISTS billing_settlement_intents_workspace_created
  ON cloud_control.billing_settlement_intents (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS billing_settlement_intents_count_pending
  ON cloud_control.billing_settlement_intents (count_status, count_next_attempt_at)
  WHERE count_status IN ('commit_pending', 'release_pending', 'reconciliation_required');
