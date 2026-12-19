ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS private_runner_id text;
CREATE INDEX IF NOT EXISTS runs_private_runner_idx ON spectra.runs (workspace_id, private_runner_id) WHERE private_runner_id IS NOT NULL;
