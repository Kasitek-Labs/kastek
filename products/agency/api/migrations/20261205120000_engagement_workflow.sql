CREATE TABLE IF NOT EXISTS workspace_briefs (
  workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  business_summary TEXT NOT NULL DEFAULT '',
  audience TEXT NOT NULL DEFAULT '',
  offers JSONB NOT NULL DEFAULT '[]'::jsonb,
  channels TEXT[] NOT NULL DEFAULT '{}',
  goals TEXT[] NOT NULL DEFAULT '{}',
  brand_voice TEXT NOT NULL DEFAULT '',
  website TEXT,
  updated_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workspace_campaigns (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  objective TEXT NOT NULL DEFAULT '',
  brief TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'active', 'paused', 'completed', 'archived')),
  start_date DATE,
  end_date DATE,
  budget_minor BIGINT,
  currency TEXT NOT NULL DEFAULT 'USD',
  channels TEXT[] NOT NULL DEFAULT '{}',
  kpi JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  updated_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_workspace_campaigns_workspace_status
  ON workspace_campaigns(workspace_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS workspace_deliverables (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES workspace_campaigns(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'other',
  channel TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'internal_review', 'changes_requested', 'client_review', 'approved', 'scheduled', 'published', 'archived')),
  assignee_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  due_at TIMESTAMPTZ,
  content JSONB NOT NULL DEFAULT '{}'::jsonb,
  external_url TEXT,
  created_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  updated_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_deliverables_workspace_status
  ON workspace_deliverables(workspace_id, status, due_at ASC);

CREATE INDEX IF NOT EXISTS idx_workspace_deliverables_campaign
  ON workspace_deliverables(campaign_id, status, due_at ASC);

CREATE TABLE IF NOT EXISTS workspace_deliverable_versions (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES workspace_deliverables(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  content JSONB NOT NULL DEFAULT '{}'::jsonb,
  note TEXT,
  created_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (deliverable_id, version)
);

CREATE TABLE IF NOT EXISTS workspace_deliverable_comments (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES workspace_deliverables(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL CHECK (author_type IN ('tenant_user', 'client_user')),
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_deliverable_comments_deliverable
  ON workspace_deliverable_comments(deliverable_id, created_at ASC);

CREATE TABLE IF NOT EXISTS workspace_approval_events (
  id TEXT PRIMARY KEY,
  deliverable_id TEXT NOT NULL REFERENCES workspace_deliverables(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('tenant_user', 'client_user')),
  actor_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('submitted', 'approved', 'changes_requested')),
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_approval_events_deliverable
  ON workspace_approval_events(deliverable_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_assets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES workspace_campaigns(id) ON DELETE SET NULL,
  deliverable_id TEXT REFERENCES workspace_deliverables(id) ON DELETE SET NULL,
  kind TEXT NOT NULL DEFAULT 'other' CHECK (kind IN ('image', 'video', 'document', 'other')),
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  storage_key TEXT,
  bytes BYTEA,
  uploaded_by_tenant_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (storage_key IS NOT NULL OR bytes IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_workspace_assets_workspace
  ON workspace_assets(workspace_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workspace_campaign_metrics (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES workspace_campaigns(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'import', 'integration')),
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (period_end >= period_start)
);

CREATE INDEX IF NOT EXISTS idx_workspace_campaign_metrics_campaign
  ON workspace_campaign_metrics(campaign_id, period_end DESC);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  recipient_type TEXT NOT NULL CHECK (recipient_type IN ('tenant_user', 'client_user')),
  recipient_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient
  ON notifications(recipient_type, recipient_id, read_at, created_at DESC);

CREATE TABLE IF NOT EXISTS agency_business_assignments (
  agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  identity_id TEXT NOT NULL REFERENCES agency_identities(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'producer' CHECK (role IN ('lead', 'strategist', 'producer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (agency_id, workspace_id, identity_id)
);

CREATE INDEX IF NOT EXISTS idx_agency_business_assignments_workspace
  ON agency_business_assignments(workspace_id, role);
