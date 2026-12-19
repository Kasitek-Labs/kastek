ALTER TABLE channels.oauth_states
  ADD COLUMN IF NOT EXISTS app_tenant_id text;
