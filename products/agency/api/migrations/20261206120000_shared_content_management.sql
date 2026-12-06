ALTER TABLE workspace_deliverables
  ALTER COLUMN campaign_id DROP NOT NULL;

DO $$
DECLARE
  constraint_name TEXT;
BEGIN
  FOR constraint_name IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    WHERE t.relname = 'workspace_deliverables'
      AND t.relnamespace = current_schema()::regnamespace
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) LIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE workspace_deliverables DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE workspace_deliverables
  ADD CONSTRAINT workspace_deliverables_status_check
  CHECK (status IN (
    'draft',
    'internal_review',
    'changes_requested',
    'client_review',
    'approved',
    'scheduled',
    'processing',
    'published',
    'failed',
    'archived'
  ));

ALTER TABLE workspace_deliverables
  ADD COLUMN IF NOT EXISTS publish_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC',
  ADD COLUMN IF NOT EXISTS channel_format TEXT,
  ADD COLUMN IF NOT EXISTS content_group_id TEXT,
  ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_workspace_deliverables_publish_at
  ON workspace_deliverables(workspace_id, publish_at);

CREATE INDEX IF NOT EXISTS idx_workspace_deliverables_content_group
  ON workspace_deliverables(workspace_id, content_group_id);

CREATE TABLE IF NOT EXISTS workspace_deliverable_assets (
  deliverable_id TEXT NOT NULL REFERENCES workspace_deliverables(id) ON DELETE CASCADE,
  asset_id TEXT NOT NULL REFERENCES workspace_assets(id) ON DELETE CASCADE,
  position INTEGER NOT NULL DEFAULT 0,
  alt_text TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (deliverable_id, asset_id)
);

CREATE INDEX IF NOT EXISTS idx_workspace_deliverable_assets_asset
  ON workspace_deliverable_assets(asset_id);

ALTER TABLE workspace_assets
  ADD COLUMN IF NOT EXISTS display_name TEXT,
  ADD COLUMN IF NOT EXISTS default_alt_text TEXT,
  ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ;
