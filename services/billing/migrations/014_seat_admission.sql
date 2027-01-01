-- Shared organization seats across KasiTek products.
--
-- A seat holder is a distinct person identity inside one billing account. A
-- holder stays counted while any product membership reference is active or
-- pending; releasing the final membership releases the seat. Identity fields
-- are deliberately only the existing verified Ory issuer/subject or the
-- normalized email used by product invitations/staff records. This is not a
-- general identity store: product services remain the source of truth for
-- their own membership rows and send stable membership references.

CREATE TABLE IF NOT EXISTS billing.seat_holders (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  identity_key text NOT NULL CHECK (length(identity_key) BETWEEN 3 AND 1024),
  identity_kind text NOT NULL CHECK (identity_kind IN ('ory', 'email')),
  issuer text,
  subject text,
  email_normalized text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'released')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (identity_kind = 'ory' AND issuer IS NOT NULL AND subject IS NOT NULL)
    OR (identity_kind = 'email' AND email_normalized IS NOT NULL)
  ),
  CHECK (
    (issuer IS NULL AND subject IS NULL)
    OR (issuer IS NOT NULL AND subject IS NOT NULL
        AND length(issuer) BETWEEN 1 AND 512
        AND length(subject) BETWEEN 1 AND 512)
  ),
  CHECK (
    email_normalized IS NULL
    OR (email_normalized = lower(email_normalized)
        AND length(email_normalized) BETWEEN 3 AND 320)
  ),
  UNIQUE (billing_account_id, identity_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS billing_seat_holders_email
  ON billing.seat_holders(billing_account_id, email_normalized)
  WHERE email_normalized IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS billing_seat_holders_ory
  ON billing.seat_holders(billing_account_id, issuer, subject)
  WHERE issuer IS NOT NULL AND subject IS NOT NULL;

CREATE INDEX IF NOT EXISTS billing_seat_holders_account
  ON billing.seat_holders(billing_account_id, status);

CREATE TABLE IF NOT EXISTS billing.seat_memberships (
  id text PRIMARY KEY,
  billing_account_id text NOT NULL REFERENCES billing.accounts(id) ON DELETE CASCADE,
  seat_holder_id text NOT NULL REFERENCES billing.seat_holders(id) ON DELETE CASCADE,
  product_key text NOT NULL REFERENCES billing.catalog_products(key) ON DELETE RESTRICT,
  tenant_id text NOT NULL CHECK (length(tenant_id) BETWEEN 1 AND 256),
  membership_ref text NOT NULL CHECK (length(membership_ref) BETWEEN 1 AND 240),
  status text NOT NULL CHECK (status IN ('active', 'pending', 'released')),
  role text,
  email_normalized text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  released_at timestamptz,
  release_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (product_key, tenant_id, membership_ref)
);

CREATE INDEX IF NOT EXISTS billing_seat_memberships_account
  ON billing.seat_memberships(billing_account_id, status);

CREATE INDEX IF NOT EXISTS billing_seat_memberships_holder
  ON billing.seat_memberships(seat_holder_id, status);
