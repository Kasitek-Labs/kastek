CREATE SCHEMA IF NOT EXISTS spectra;

CREATE TABLE spectra.accounts (
  id uuid PRIMARY KEY,
  issuer text NOT NULL,
  subject text NOT NULL,
  email text NOT NULL,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);

CREATE TABLE spectra.workspaces (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  slug text NOT NULL UNIQUE,
  kind text NOT NULL DEFAULT 'team' CHECK (kind IN ('personal', 'team')),
  personal_account_id uuid UNIQUE REFERENCES spectra.accounts(id) ON DELETE CASCADE,
  max_cases_per_run integer NOT NULL DEFAULT 100 CHECK (max_cases_per_run BETWEEN 1 AND 1000),
  max_concurrent_runs integer NOT NULL DEFAULT 4 CHECK (max_concurrent_runs BETWEEN 1 AND 100),
  max_cost_usd numeric(12, 4) NOT NULL DEFAULT 25 CHECK (max_cost_usd >= 0),
  max_runs_per_day integer NOT NULL DEFAULT 200 CHECK (max_runs_per_day BETWEEN 1 AND 100000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE spectra.workspace_members (
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES spectra.accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'runner', 'viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, account_id)
);

CREATE TABLE spectra.workspace_invitations (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner', 'editor', 'runner', 'viewer')),
  token_hash text NOT NULL UNIQUE,
  invited_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  accepted_at timestamptz,
  accepted_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE spectra.workspace_secrets (
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  ciphertext text NOT NULL,
  created_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, name)
);

CREATE TABLE spectra.suites (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  cases jsonb NOT NULL DEFAULT '[]'::jsonb,
  sample boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX suites_workspace_idx ON spectra.suites (workspace_id, created_at);

CREATE TABLE spectra.targets (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  kind text NOT NULL CHECK (kind IN ('fixture', 'http-json')),
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  sample boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX targets_workspace_idx ON spectra.targets (workspace_id, created_at);

CREATE TABLE spectra.runs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  suite_id uuid NOT NULL REFERENCES spectra.suites(id) ON DELETE RESTRICT,
  suite_version integer NOT NULL,
  suite_snapshot jsonb NOT NULL,
  target_id uuid NOT NULL REFERENCES spectra.targets(id) ON DELETE RESTRICT,
  target_snapshot jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  idempotency_key text,
  total_cases integer NOT NULL DEFAULT 0,
  completed_cases integer NOT NULL DEFAULT 0,
  passed_cases integer NOT NULL DEFAULT 0,
  pass_rate numeric(6, 4),
  cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  reserved_cases integer NOT NULL DEFAULT 0,
  reserved_cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  created_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  error text,
  baseline_run_id uuid
);
CREATE UNIQUE INDEX runs_workspace_idempotency_idx ON spectra.runs (workspace_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX runs_workspace_created_idx ON spectra.runs (workspace_id, created_at DESC);

CREATE TABLE spectra.trials (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES spectra.runs(id) ON DELETE CASCADE,
  case_id text NOT NULL,
  case_title text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  input jsonb NOT NULL,
  expected jsonb NOT NULL,
  grader jsonb NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'passed', 'failed', 'error', 'cancelled')),
  attempt integer NOT NULL DEFAULT 0,
  dispatch_attempted_at timestamptz,
  worker_id text,
  lease_expires_at timestamptz,
  actual text,
  grades jsonb NOT NULL DEFAULT '[]'::jsonb,
  passed boolean,
  latency_ms integer,
  cost_usd numeric(12, 6),
  error text,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX trials_run_idx ON spectra.trials (run_id, position);
CREATE INDEX trials_claim_idx ON spectra.trials (status, lease_expires_at);

CREATE TABLE spectra.run_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES spectra.runs(id) ON DELETE CASCADE,
  seq integer NOT NULL,
  type text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, seq)
);

CREATE TABLE spectra.baselines (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  suite_id uuid NOT NULL REFERENCES spectra.suites(id) ON DELETE CASCADE,
  run_id uuid NOT NULL REFERENCES spectra.runs(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX baselines_active_idx ON spectra.baselines (workspace_id, suite_id) WHERE active;
CREATE INDEX baselines_suite_idx ON spectra.baselines (workspace_id, suite_id, created_at DESC);

CREATE TABLE spectra.usage_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  run_id uuid REFERENCES spectra.runs(id) ON DELETE SET NULL,
  trial_id uuid REFERENCES spectra.trials(id) ON DELETE SET NULL,
  kind text NOT NULL,
  quantity numeric(16, 6) NOT NULL DEFAULT 1,
  unit text NOT NULL,
  cost_usd numeric(12, 6) NOT NULL DEFAULT 0,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX usage_events_trial_unique ON spectra.usage_events (run_id, trial_id, kind) WHERE trial_id IS NOT NULL;
CREATE INDEX usage_events_workspace_idx ON spectra.usage_events (workspace_id, created_at DESC);

CREATE TABLE spectra.artifacts (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  run_id uuid REFERENCES spectra.runs(id) ON DELETE CASCADE,
  name text NOT NULL,
  content_type text NOT NULL DEFAULT 'application/json',
  sha256 text NOT NULL,
  storage_key text NOT NULL,
  size_bytes integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX artifacts_workspace_run_idx ON spectra.artifacts (workspace_id, run_id);

CREATE TABLE spectra.audit_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  account_id uuid REFERENCES spectra.accounts(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_workspace_idx ON spectra.audit_events (workspace_id, created_at DESC);
