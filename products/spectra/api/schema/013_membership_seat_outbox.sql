-- Durable product-side outbox for shared organization seats on managed
-- Spectra local memberships (personal/team workspaces and local invitations).
-- Core-derived memberships remain covered by Core organization seat admission.

CREATE TABLE IF NOT EXISTS spectra.membership_seat_outbox (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  tenant_id text NOT NULL,
  membership_ref text NOT NULL,
  action text NOT NULL CHECK (action IN ('admit', 'release')),
  status text NOT NULL CHECK (status IN ('active', 'pending')),
  role text,
  source_type text NOT NULL CHECK (source_type IN ('member', 'invitation')),
  source_id text NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, membership_ref)
);

CREATE INDEX IF NOT EXISTS membership_seat_outbox_pending
  ON spectra.membership_seat_outbox (next_attempt_at, created_at)
  WHERE delivered_at IS NULL;

CREATE INDEX IF NOT EXISTS membership_seat_outbox_workspace
  ON spectra.membership_seat_outbox (workspace_id);
