-- Authoritative per-membership seat desired-state revision.
--
-- Products write a monotonically increasing outbox revision for each stable
-- membership reference. Billing records the latest applied revision for that
-- reference, including releases that arrive before any admission (a tombstone),
-- so a delayed older admit cannot resurrect a released seat and a delayed older
-- release cannot remove a newer active admission.

CREATE TABLE IF NOT EXISTS billing.seat_membership_revisions (
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  tenant_id text NOT NULL CHECK (length(tenant_id) BETWEEN 1 AND 256),
  membership_ref text NOT NULL CHECK (length(membership_ref) BETWEEN 1 AND 240),
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  revision bigint NOT NULL CHECK (revision > 0),
  action text NOT NULL CHECK (action IN ('admit', 'release')),
  membership_id text REFERENCES billing.seat_memberships(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_key, tenant_id, membership_ref)
);

CREATE INDEX IF NOT EXISTS billing_seat_membership_revisions_account
  ON billing.seat_membership_revisions(billing_account_id);
