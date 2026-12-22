-- Standalone CLI runtime targets (Codex, OpenCode) are authorized local/private
-- runner targets; credentials stay on the runner host, never in target config.
ALTER TABLE spectra.targets DROP CONSTRAINT IF EXISTS targets_kind_check;
ALTER TABLE spectra.targets
  ADD CONSTRAINT targets_kind_check CHECK (kind IN ('fixture', 'http-json', 'nexus', 'codex', 'opencode'));
