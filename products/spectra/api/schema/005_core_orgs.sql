CREATE TABLE IF NOT EXISTS spectra.core_organisations (
  org_id text PRIMARY KEY,
  workspace_id uuid NOT NULL UNIQUE REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS spectra.core_org_memberships (
  org_id text NOT NULL REFERENCES spectra.core_organisations(org_id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES spectra.accounts(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES spectra.workspaces(id) ON DELETE CASCADE,
  PRIMARY KEY (org_id, account_id)
);
CREATE INDEX IF NOT EXISTS core_org_memberships_account_idx ON spectra.core_org_memberships (account_id);
