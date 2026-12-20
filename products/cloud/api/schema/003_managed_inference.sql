-- KasiTek hosted platform inference (managed "KasiTek Auto (Free)").
-- The upstream OpenRouter key never enters these tables. Only scoped,
-- revocable workspace grant token hashes are stored here, together with
-- redacted request accounting and bounded quota state.

CREATE TABLE IF NOT EXISTS cloud_control.inference_workspace_policies (
  workspace_id uuid PRIMARY KEY REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT true,
  daily_request_limit integer CHECK (daily_request_limit IS NULL OR daily_request_limit > 0),
  daily_token_limit bigint CHECK (daily_token_limit IS NULL OR daily_token_limit > 0),
  requests_per_minute integer CHECK (requests_per_minute IS NULL OR requests_per_minute > 0),
  max_concurrent integer CHECK (max_concurrent IS NULL OR max_concurrent > 0),
  updated_by_account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cloud_control.inference_grants (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  label text NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  token_hash text NOT NULL UNIQUE,
  token_prefix text NOT NULL CHECK (length(token_prefix) BETWEEN 4 AND 20),
  scope text NOT NULL DEFAULT 'inference:invoke' CHECK (scope = 'inference:invoke'),
  created_by_account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by_account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  last_used_at timestamptz
);

CREATE INDEX IF NOT EXISTS inference_grants_workspace_created
  ON cloud_control.inference_grants (workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cloud_control.inference_requests (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  grant_id uuid REFERENCES cloud_control.inference_grants(id) ON DELETE SET NULL,
  account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  status text NOT NULL CHECK (status IN ('reserved', 'completed', 'failed', 'cancelled')),
  requested_model text NOT NULL,
  actual_model text,
  stream boolean NOT NULL DEFAULT false,
  estimated_input_tokens integer NOT NULL DEFAULT 0 CHECK (estimated_input_tokens >= 0),
  max_output_tokens integer NOT NULL DEFAULT 0 CHECK (max_output_tokens >= 0),
  reserved_tokens integer NOT NULL DEFAULT 0 CHECK (reserved_tokens >= 0),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  total_tokens integer NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  upstream_status integer,
  error_code text,
  duration_ms integer,
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS inference_requests_workspace_created
  ON cloud_control.inference_requests (workspace_id, created_at DESC);
CREATE INDEX IF NOT EXISTS inference_requests_status_expires
  ON cloud_control.inference_requests (status, expires_at);
CREATE INDEX IF NOT EXISTS inference_requests_status_created
  ON cloud_control.inference_requests (status, created_at);

CREATE TABLE IF NOT EXISTS cloud_control.inference_daily_usage (
  scope text NOT NULL CHECK (scope IN ('workspace', 'global')),
  scope_id text NOT NULL,
  day date NOT NULL,
  requests integer NOT NULL DEFAULT 0 CHECK (requests >= 0),
  completed integer NOT NULL DEFAULT 0 CHECK (completed >= 0),
  failed integer NOT NULL DEFAULT 0 CHECK (failed >= 0),
  cancelled integer NOT NULL DEFAULT 0 CHECK (cancelled >= 0),
  input_tokens bigint NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens bigint NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  total_tokens bigint NOT NULL DEFAULT 0 CHECK (total_tokens >= 0),
  PRIMARY KEY (scope, scope_id, day)
);

-- Serialization row for cross-instance admission (quota, rate and
-- concurrency checks happen under this row lock in one transaction).
CREATE TABLE IF NOT EXISTS cloud_control.inference_global_state (
  id text PRIMARY KEY,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO cloud_control.inference_global_state (id)
VALUES ('global')
ON CONFLICT (id) DO NOTHING;
