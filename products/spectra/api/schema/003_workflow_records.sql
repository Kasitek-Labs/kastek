CREATE TABLE IF NOT EXISTS spectra.workflow_records (
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  collection text NOT NULL,
  id text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, collection, id)
);
CREATE INDEX IF NOT EXISTS workflow_records_collection_idx ON spectra.workflow_records (workspace_id, collection, created_at);
