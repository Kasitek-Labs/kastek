CREATE SCHEMA IF NOT EXISTS cloud_control;

CREATE TABLE cloud_control.accounts (
  id uuid PRIMARY KEY,
  issuer text NOT NULL,
  subject text NOT NULL,
  email text NOT NULL,
  display_name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (issuer, subject)
);

CREATE TABLE cloud_control.workspaces (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE cloud_control.workspace_members (
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES cloud_control.accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, account_id)
);

CREATE TABLE cloud_control.hosts (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK (kind IN ('managed', 'external')),
  endpoint_url text,
  credential_ciphertext text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'connected', 'unreachable', 'disabled')),
  version text,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);

CREATE TABLE cloud_control.deployments (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  host_id uuid REFERENCES cloud_control.hosts(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'provisioning' CHECK (status IN ('provisioning', 'running', 'stopped', 'failed')),
  region text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, name)
);

CREATE TABLE cloud_control.usage_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  host_id uuid REFERENCES cloud_control.hosts(id) ON DELETE SET NULL,
  metric text NOT NULL,
  quantity numeric(20, 6) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX usage_events_workspace_occurred_at ON cloud_control.usage_events (workspace_id, occurred_at);

CREATE TABLE cloud_control.audit_events (
  id bigserial PRIMARY KEY,
  workspace_id uuid NOT NULL REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
