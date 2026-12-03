CREATE TABLE IF NOT EXISTS brand_assets (
    id TEXT PRIMARY KEY,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    storage_key TEXT,
    bytes BYTEA,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (storage_key IS NOT NULL OR bytes IS NOT NULL)
);
