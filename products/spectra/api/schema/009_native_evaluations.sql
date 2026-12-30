-- Native Agent Server evaluations: suite requirements, canonical tasks,
-- run readiness/coverage/recheck/pinned resource records and trial setup error
-- classification. Additive and non-destructive; legacy suites and runs keep
-- working through their existing cases/snapshot columns.
ALTER TABLE spectra.suites ADD COLUMN IF NOT EXISTS requirements jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE spectra.suites ADD COLUMN IF NOT EXISTS tasks jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS requested_task_ids jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS executed_task_ids jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS skipped_tasks jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS coverage jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS admission jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS execution_recheck jsonb;
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS pinned_resources jsonb;

ALTER TABLE spectra.trials ADD COLUMN IF NOT EXISTS error_kind text;
ALTER TABLE spectra.trials ADD COLUMN IF NOT EXISTS setup_error jsonb;
