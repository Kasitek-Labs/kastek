-- Typed Nexus target bindings reference authorized agent-server connections and
-- pin immutable agent revisions/deployments; no raw server keys are stored.
ALTER TABLE spectra.targets DROP CONSTRAINT IF EXISTS targets_kind_check;
ALTER TABLE spectra.targets
  ADD CONSTRAINT targets_kind_check CHECK (kind IN ('fixture', 'http-json', 'nexus'));
