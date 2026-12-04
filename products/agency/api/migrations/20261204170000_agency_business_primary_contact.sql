ALTER TABLE agency_businesses
  ADD COLUMN primary_contact_user_id TEXT REFERENCES tenant_users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_agency_businesses_primary_contact
  ON agency_businesses(primary_contact_user_id)
  WHERE primary_contact_user_id IS NOT NULL;
