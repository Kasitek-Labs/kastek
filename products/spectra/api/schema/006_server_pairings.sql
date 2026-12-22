CREATE TABLE IF NOT EXISTS spectra.server_pairings (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES spectra.accounts(id) ON DELETE CASCADE,
  issuer text NOT NULL,
  ory_issuer text NOT NULL,
  ory_subject text NOT NULL,
  email text NOT NULL,
  display_name text NOT NULL,
  server_id text NOT NULL,
  server_url text NOT NULL,
  server_name text NOT NULL,
  server_public_jwk jsonb NOT NULL,
  server_key_thumbprint text NOT NULL,
  dpop_jwk jsonb NOT NULL,
  dpop_jkt text NOT NULL,
  local_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  effective_permissions jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL CHECK (status IN ('pending', 'active', 'revoked', 'expired')),
  challenge text,
  token_jti text,
  expires_at timestamptz NOT NULL,
  paired_at timestamptz,
  activated_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  last_token_issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS server_pairings_workspace_idx ON spectra.server_pairings (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS server_pairings_account_idx ON spectra.server_pairings (workspace_id, account_id);

CREATE TABLE IF NOT EXISTS spectra.pairing_replay_guards (
  scope text NOT NULL,
  jti_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (scope, jti_hash)
);
CREATE INDEX IF NOT EXISTS pairing_replay_guards_expiry_idx ON spectra.pairing_replay_guards (expires_at);

CREATE TABLE IF NOT EXISTS spectra.pairing_signing_keys (
  kid text PRIMARY KEY,
  public_jwk jsonb NOT NULL,
  encrypted_private_jwk text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'retired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  rotated_at timestamptz
);
