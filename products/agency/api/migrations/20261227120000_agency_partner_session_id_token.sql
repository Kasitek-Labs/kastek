ALTER TABLE agency_partner_sessions
    ADD COLUMN IF NOT EXISTS id_token TEXT;
