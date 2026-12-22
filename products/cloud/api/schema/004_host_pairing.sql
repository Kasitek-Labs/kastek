-- Secure Nexus server pairing.
--
-- External hosts no longer store a static Agent Server credential. Each
-- framed link records the exact server identity, Cloud issuer/workspace and
-- the local permission ceiling approved by the Agent Server administrator.
-- Existing console links keep their ID, name, endpoint and selection so they
-- can be re-paired safely, but their legacy credential is cleared and the
-- link is disabled until a new single-use pairing completes.

ALTER TABLE cloud_control.hosts
  ADD COLUMN IF NOT EXISTS pairing_id text,
  ADD COLUMN IF NOT EXISTS pairing_status text NOT NULL DEFAULT 'unpaired',
  ADD COLUMN IF NOT EXISTS server_id text,
  ADD COLUMN IF NOT EXISTS server_origin text,
  ADD COLUMN IF NOT EXISTS server_public_jwk jsonb,
  ADD COLUMN IF NOT EXISTS permission_ceiling jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS cloud_issuer text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hosts_pairing_status_check'
  ) THEN
    ALTER TABLE cloud_control.hosts
      ADD CONSTRAINT hosts_pairing_status_check
      CHECK (pairing_status IN ('unpaired', 'active', 'revoked'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hosts_paired_no_credential_check'
  ) THEN
    ALTER TABLE cloud_control.hosts
      ADD CONSTRAINT hosts_paired_no_credential_check
      CHECK (pairing_status <> 'active' OR credential_ciphertext IS NULL);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS hosts_pairing_id_unique
  ON cloud_control.hosts(pairing_id)
  WHERE pairing_id IS NOT NULL;

-- Legacy links must re-pair. Never trust or retain the static bearer key,
-- and make it impossible for the old link to remain "connected".
UPDATE cloud_control.hosts
SET credential_ciphertext = NULL,
    pairing_status = 'unpaired',
    status = 'disabled',
    last_check = NULL,
    last_checked_at = NULL
WHERE kind = 'external'
  AND (pairing_status <> 'active' OR pairing_id IS NULL);

-- Short-lived pending pairing state for browser-direct exchanges. The raw
-- pairing code is never stored; only its SHA-256 hash is kept for binding.
CREATE TABLE IF NOT EXISTS cloud_control.pending_pairings (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES cloud_control.accounts(id) ON DELETE CASCADE,
  routing_mode text NOT NULL CHECK (routing_mode IN ('direct', 'proxy')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  endpoint_url text NOT NULL,
  device_id text,
  pairing_id text NOT NULL,
  server_id text NOT NULL,
  server_origin text NOT NULL,
  server_public_jwk jsonb NOT NULL,
  cloud_issuer text NOT NULL,
  cloud_workspace_id text NOT NULL,
  permission_ceiling jsonb NOT NULL,
  permissions jsonb NOT NULL,
  grant_jti text NOT NULL,
  code_hash text NOT NULL,
  dpop_jkt text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS pending_pairings_expires
  ON cloud_control.pending_pairings(expires_at);
