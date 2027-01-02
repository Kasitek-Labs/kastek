-- Additive payer identity linkage: a billing account may represent one verified
-- paying organization across products. The organization id is resolved by the
-- product from verified membership/tenant links; it is never derived from a
-- shared login or billing email. Existing rows stay unset until an operator or
-- the owning product resolves them; no links are merged or deleted here.

ALTER TABLE billing.accounts
  ADD COLUMN IF NOT EXISTS payer_organization_id text;

ALTER TABLE billing.accounts
  DROP CONSTRAINT IF EXISTS billing_accounts_payer_organization_id_check;

ALTER TABLE billing.accounts
  ADD CONSTRAINT billing_accounts_payer_organization_id_check
  CHECK (
    payer_organization_id IS NULL
    OR length(payer_organization_id) BETWEEN 1 AND 256
  );

-- Enforce one billing account per verified paying organization. Legacy rows
-- with NULL payer_organization_id remain separate and are reported for review.
CREATE UNIQUE INDEX IF NOT EXISTS billing_accounts_payer_organization
  ON billing.accounts(payer_organization_id)
  WHERE payer_organization_id IS NOT NULL;
