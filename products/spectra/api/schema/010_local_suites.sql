-- Throwaway local suites run from the New job dialog are stored for run
-- provenance but hidden from the saved suite catalog.
ALTER TABLE spectra.suites ADD COLUMN IF NOT EXISTS ephemeral boolean NOT NULL DEFAULT false;
