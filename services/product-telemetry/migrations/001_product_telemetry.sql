CREATE TABLE IF NOT EXISTS product_telemetry_migrations (
  name text PRIMARY KEY,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now()
);

-- Strictly anonymous append-only product telemetry events.
-- Never add IP addresses, request headers, user-agent strings, raw bodies,
-- account IDs, emails, workspace IDs, or customer content columns.
CREATE TABLE IF NOT EXISTS product_telemetry_events (
  id bigserial PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now(),
  received_day date NOT NULL DEFAULT ((now() AT TIME ZONE 'UTC')::date),
  schema_version text NOT NULL,
  event text NOT NULL,
  install_id uuid NOT NULL,
  product text NOT NULL,
  version text NOT NULL,
  os text NOT NULL,
  arch text NOT NULL,
  node_version text NOT NULL,
  deployment text NOT NULL,
  properties jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS idx_product_telemetry_events_day
  ON product_telemetry_events (received_day);

CREATE INDEX IF NOT EXISTS idx_product_telemetry_events_product_day
  ON product_telemetry_events (product, received_day);

CREATE INDEX IF NOT EXISTS idx_product_telemetry_events_event_day
  ON product_telemetry_events (event, received_day);

CREATE INDEX IF NOT EXISTS idx_product_telemetry_events_install_day
  ON product_telemetry_events (install_id, received_day);
