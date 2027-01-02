-- Verified Core organization linkage for Nexus workspaces.
-- Additive: existing workspaces stay unlinked until an authenticated workspace
-- owner selects a Core organization after server-side membership and ownership
-- verification. The Core organization id becomes the billing payer id while
-- the Nexus workspace id remains the product tenant and attribution key.
CREATE TABLE IF NOT EXISTS cloud_control.organization_links (
  workspace_id uuid PRIMARY KEY REFERENCES cloud_control.workspaces(id) ON DELETE CASCADE,
  core_organization_id text NOT NULL CHECK (length(core_organization_id) BETWEEN 1 AND 256),
  core_organization_name text NOT NULL CHECK (length(core_organization_name) BETWEEN 1 AND 200),
  linked_by_account_id uuid REFERENCES cloud_control.accounts(id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Nexus billing links one product workspace per billing account (agents is a
-- single-tenant billing product), so one verified organization maps to one
-- Nexus workspace. Ambiguous or duplicate links are rejected, never merged.
CREATE UNIQUE INDEX IF NOT EXISTS organization_links_core_org_unique
  ON cloud_control.organization_links(core_organization_id);
