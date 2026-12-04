CREATE TABLE agency_portal_designs (
  agency_id TEXT PRIMARY KEY REFERENCES agencies(id) ON DELETE CASCADE,
  draft JSONB NOT NULL,
  published JSONB,
  revision INTEGER NOT NULL CHECK (revision > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE brand_assets
  ADD COLUMN draft_agency_id TEXT REFERENCES agencies(id) ON DELETE CASCADE,
  ADD COLUMN published_at TIMESTAMPTZ;

CREATE INDEX brand_assets_draft_agency_idx
  ON brand_assets (draft_agency_id) WHERE draft_agency_id IS NOT NULL;
