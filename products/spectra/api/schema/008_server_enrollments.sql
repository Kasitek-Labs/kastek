CREATE TABLE IF NOT EXISTS spectra.server_enrollments (
  id uuid PRIMARY KEY,
  product text NOT NULL DEFAULT 'spectra' CHECK (product = 'spectra'),
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES spectra.accounts(id) ON DELETE CASCADE,
  issuer text NOT NULL,
  name text NOT NULL,
  expected_server_url text,
  token_hash text NOT NULL UNIQUE,
  requested_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL CHECK (status IN ('pending', 'awaiting_confirmation', 'connected', 'cancelled', 'expired')),
  claimed_server_id text,
  claimed_server_name text,
  claimed_server_url text,
  claimed_server_public_jwk jsonb,
  claimed_server_key_thumbprint text,
  approved_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  server_version text,
  capabilities jsonb,
  claimed_at timestamptz,
  pairing_id uuid REFERENCES spectra.server_pairings(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  cancelled_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS server_enrollments_workspace_idx ON spectra.server_enrollments (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS server_enrollments_account_idx ON spectra.server_enrollments (workspace_id, account_id);
CREATE INDEX IF NOT EXISTS server_enrollments_pairing_idx ON spectra.server_enrollments (pairing_id) WHERE pairing_id IS NOT NULL;
