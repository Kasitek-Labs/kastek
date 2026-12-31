-- Per-job trial concurrency. Existing accepted runs keep serial execution
-- (default 1); new runs submitted through the API default to 4.
ALTER TABLE spectra.runs ADD COLUMN IF NOT EXISTS concurrency integer NOT NULL DEFAULT 1 CHECK (concurrency BETWEEN 1 AND 50);
