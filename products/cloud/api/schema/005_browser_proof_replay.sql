-- Short-lived digests only. Concurrent Cloud API instances share the same replay window.
CREATE TABLE cloud_control.browser_proofs (
  proof_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX browser_proofs_expiry ON cloud_control.browser_proofs(expires_at);
