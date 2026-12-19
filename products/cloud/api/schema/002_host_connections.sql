ALTER TABLE cloud_control.hosts
  ADD COLUMN IF NOT EXISTS routing_mode text NOT NULL DEFAULT 'direct',
  ADD COLUMN IF NOT EXISTS device_id text,
  ADD COLUMN IF NOT EXISTS owner_account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS server_identity jsonb,
  ADD COLUMN IF NOT EXISTS last_check jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'hosts_routing_mode_check'
  ) THEN
    ALTER TABLE cloud_control.hosts
      ADD CONSTRAINT hosts_routing_mode_check CHECK (routing_mode IN ('direct', 'proxy'));
  END IF;
END $$;

-- Preserve existing external host IDs and deep links. Existing non-loopback
-- external records were verified by the backend and keep the proxy route;
-- loopback records stay direct so they are never sent through the cloud.
UPDATE cloud_control.hosts
SET routing_mode = 'proxy'
WHERE kind = 'external'
  AND endpoint_url IS NOT NULL
  AND routing_mode = 'direct'
  AND endpoint_url NOT ILIKE 'http://localhost%'
  AND endpoint_url NOT ILIKE 'http://127.0.0.1%'
  AND endpoint_url NOT ILIKE 'http://[::1]%';

CREATE TABLE IF NOT EXISTS cloud_control.connection_selections (
  account_id uuid NOT NULL REFERENCES cloud_control.accounts(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  device_id text NOT NULL,
  host_id uuid REFERENCES cloud_control.hosts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, workspace_id, device_id)
);

CREATE INDEX IF NOT EXISTS connection_selections_host_id ON cloud_control.connection_selections (host_id);
