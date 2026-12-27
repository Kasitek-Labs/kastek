-- Cloud-initiated smooth Nexus server enrollment.
--
-- Enrollment tokens (nxe_...) are 256-bit random opaque tokens stored ONLY as
-- SHA-256 hex hashes (token_hash). Plaintext tokens are never persisted.
CREATE TABLE IF NOT EXISTS cloud_control.host_enrollments (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  created_by_account_id uuid NOT NULL REFERENCES cloud_control.accounts(id) ON DELETE CASCADE,
  product text NOT NULL DEFAULT 'nexus' CHECK (product = 'nexus'),
  token_hash text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'awaiting_confirmation', 'connected', 'cancelled', 'expired', 'failed')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  device_id text,
  routing_mode text CHECK (routing_mode IS NULL OR routing_mode IN ('direct', 'proxy')),
  expected_server_url text,
  requested_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  claimed_server_id text,
  claimed_server_origin text,
  claimed_server_public_jwk jsonb,
  claimed_server_key_thumbprint text,
  claimed_server_version text,
  claimed_capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  pairing_id text,
  approved_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  grant_jti text,
  dpop_jkt text,
  host_id uuid REFERENCES cloud_control.hosts(id) ON DELETE SET NULL,
  error_code text,
  error_message text,
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  confirmed_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS host_enrollments_workspace_status
  ON cloud_control.host_enrollments(workspace_id, status);

CREATE INDEX IF NOT EXISTS host_enrollments_expires
  ON cloud_control.host_enrollments(expires_at);
