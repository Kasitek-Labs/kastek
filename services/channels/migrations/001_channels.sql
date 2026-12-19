CREATE SCHEMA IF NOT EXISTS channels;

CREATE TABLE IF NOT EXISTS channels.request_nonces (
  nonce text PRIMARY KEY,
  issuer text NOT NULL,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS channels_request_nonces_expires
  ON channels.request_nonces(expires_at);

CREATE TABLE IF NOT EXISTS channels.provider_apps (
  id text PRIMARY KEY,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  provider text NOT NULL CHECK (provider IN ('meta', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  client_id text NOT NULL CHECK (length(client_id) BETWEEN 1 AND 512),
  client_secret_enc text NOT NULL,
  callback_url text,
  enabled boolean NOT NULL DEFAULT true,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope_product, scope_tenant_id, provider)
);

CREATE INDEX IF NOT EXISTS channels_provider_apps_scope
  ON channels.provider_apps(scope_product, scope_tenant_id);

CREATE TABLE IF NOT EXISTS channels.connections (
  id text PRIMARY KEY,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  platform text NOT NULL CHECK (platform IN ('facebook', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  app_provider text NOT NULL CHECK (app_provider IN ('meta', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  mode text NOT NULL DEFAULT 'byoa' CHECK (mode IN ('byoa', 'kasitek_default')),
  status text NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'disconnected', 'needs_reauth')),
  display_name text NOT NULL CHECK (length(display_name) BETWEEN 1 AND 256),
  handle text,
  external_account_id text,
  avatar_url text,
  access_token_enc text,
  refresh_token_enc text,
  token_expires_at timestamptz,
  scopes text[] NOT NULL DEFAULT '{}',
  granted_capabilities text[] NOT NULL DEFAULT '{}',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS channels_connections_unique_external
  ON channels.connections(scope_product, scope_tenant_id, platform, external_account_id)
  WHERE external_account_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS channels_connections_scope
  ON channels.connections(scope_product, scope_tenant_id, platform, status);

CREATE TABLE IF NOT EXISTS channels.oauth_states (
  state text PRIMARY KEY,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  provider text NOT NULL CHECK (provider IN ('meta', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  target text,
  actor_id text,
  connection_id text REFERENCES channels.connections(id) ON DELETE SET NULL,
  mode text NOT NULL CHECK (mode IN ('byoa', 'kasitek_default')),
  redirect_uri text NOT NULL,
  return_url text NOT NULL,
  code_verifier text,
  dpop_private_key_enc text,
  dpop_nonce text,
  pds_url text,
  authorization_url text,
  expected_did text,
  requested_capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS channels_oauth_states_expires
  ON channels.oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS channels.publish_batches (
  id text PRIMARY KEY,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  external_source_id text NOT NULL,
  external_source_type text NOT NULL CHECK (external_source_type IN ('deliverable', 'social_post', 'content_item')),
  status text NOT NULL DEFAULT 'QUEUED',
  snapshot_hash text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS channels.publish_jobs (
  id text PRIMARY KEY,
  batch_id text REFERENCES channels.publish_batches(id) ON DELETE SET NULL,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  connection_id text NOT NULL REFERENCES channels.connections(id) ON DELETE RESTRICT,
  platform text NOT NULL CHECK (platform IN ('facebook', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 256),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'queued', 'processing', 'published', 'failed', 'canceled')),
  text text NOT NULL,
  media jsonb NOT NULL DEFAULT '[]'::jsonb,
  options jsonb NOT NULL DEFAULT '{}'::jsonb,
  scheduled_for timestamptz,
  published_at timestamptz,
  external_source_id text NOT NULL,
  external_source_type text NOT NULL CHECK (external_source_type IN ('deliverable', 'social_post', 'content_item')),
  external_post_id text,
  external_url text,
  callback_url text,
  error_code text,
  error_message text,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope_product, scope_tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS channels_publish_jobs_due
  ON channels.publish_jobs(status, scheduled_for, next_attempt_at);

CREATE INDEX IF NOT EXISTS channels_publish_jobs_source
  ON channels.publish_jobs(scope_product, scope_tenant_id, external_source_id);

CREATE TABLE IF NOT EXISTS channels.post_insights (
  id text PRIMARY KEY,
  scope_product text NOT NULL CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text NOT NULL CHECK (length(scope_tenant_id) BETWEEN 1 AND 256),
  connection_id text NOT NULL REFERENCES channels.connections(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('facebook', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  external_post_id text NOT NULL,
  external_source_id text,
  metric_key text NOT NULL,
  value bigint,
  previous_value bigint,
  availability text NOT NULL,
  provider_metric_key text,
  observed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connection_id, external_post_id, metric_key)
);

CREATE INDEX IF NOT EXISTS channels_post_insights_source
  ON channels.post_insights(scope_product, scope_tenant_id, external_source_id);

CREATE TABLE IF NOT EXISTS channels.webhook_events (
  id text PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('meta', 'instagram', 'threads', 'tiktok', 'bluesky', 'linkedin', 'x')),
  event_type text NOT NULL,
  scope_product text CHECK (scope_product IN ('agency', 'growth')),
  scope_tenant_id text,
  connection_id text REFERENCES channels.connections(id) ON DELETE SET NULL,
  callback_url text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'dispatched', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  dispatched_at timestamptz
);

CREATE INDEX IF NOT EXISTS channels_webhook_events_pending
  ON channels.webhook_events(status, received_at);
