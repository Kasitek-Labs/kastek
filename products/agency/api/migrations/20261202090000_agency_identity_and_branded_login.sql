-- Agency-owned partner identity and branded login.
--
-- This is a single cutover. Agency has no existing clients, so the obsolete
-- Keycloak partner tables and partner user projections are removed here rather
-- than preserved behind a compatibility path.

CREATE TABLE IF NOT EXISTS agencies (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agency_branding (
    agency_id TEXT PRIMARY KEY REFERENCES agencies(id) ON DELETE CASCADE,
    display_name TEXT NOT NULL,
    logo_url TEXT,
    favicon_url TEXT,
    primary_color TEXT,
    secondary_color TEXT,
    support_email TEXT,
    email_sender_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS agency_domains (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    domain TEXT NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    dns_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (dns_status IN ('pending', 'verified', 'misconfigured')),
    verification_token TEXT NOT NULL,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_domains_domain
    ON agency_domains (lower(domain));

CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_domains_primary
    ON agency_domains (agency_id)
    WHERE is_primary;

CREATE INDEX IF NOT EXISTS idx_agency_domains_agency_id
    ON agency_domains (agency_id);

CREATE TABLE IF NOT EXISTS agency_identities (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    email_verified_at TIMESTAMPTZ,
    password_hash TEXT,
    role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'member')),
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
    display_name TEXT,
    last_login_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_agency_identities_agency_email
    ON agency_identities (agency_id, lower(email));

CREATE INDEX IF NOT EXISTS idx_agency_identities_email
    ON agency_identities (lower(email));

CREATE TABLE IF NOT EXISTS agency_passkeys (
    id TEXT PRIMARY KEY,
    identity_id TEXT NOT NULL REFERENCES agency_identities(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key BYTEA NOT NULL,
    counter BIGINT NOT NULL DEFAULT 0,
    transports TEXT[] NOT NULL DEFAULT '{}',
    aaguid TEXT,
    rp_id TEXT NOT NULL,
    name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_agency_passkeys_identity_id
    ON agency_passkeys (identity_id);

CREATE TABLE IF NOT EXISTS agency_login_tokens (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    identity_id TEXT REFERENCES agency_identities(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('login', 'verify_email')),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agency_login_tokens_identity_id
    ON agency_login_tokens (identity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_agency_login_tokens_expires_at
    ON agency_login_tokens (expires_at);

CREATE TABLE IF NOT EXISTS agency_login_attempts (
    id BIGSERIAL PRIMARY KEY,
    agency_id TEXT NOT NULL,
    key_hash TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('password', 'magic_link', 'signup')),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agency_login_attempts_lookup
    ON agency_login_attempts (agency_id, key_hash, occurred_at DESC);

CREATE TABLE IF NOT EXISTS agency_webauthn_challenges (
    flow_id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    identity_id TEXT REFERENCES agency_identities(id) ON DELETE CASCADE,
    challenge TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('registration', 'authentication')),
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agency_webauthn_challenges_expires_at
    ON agency_webauthn_challenges (expires_at);

CREATE TABLE IF NOT EXISTS agency_businesses (
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    created_by_identity_id TEXT REFERENCES agency_identities(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (agency_id, workspace_id)
);

CREATE INDEX IF NOT EXISTS idx_agency_businesses_workspace_id
    ON agency_businesses (workspace_id);

CREATE TABLE IF NOT EXISTS agency_business_requests (
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    identity_id TEXT NOT NULL REFERENCES agency_identities(id) ON DELETE CASCADE,
    request_key TEXT NOT NULL,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    request_fingerprint TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (agency_id, request_key)
);

CREATE TABLE IF NOT EXISTS agency_sessions (
    id TEXT PRIMARY KEY,
    agency_id TEXT NOT NULL REFERENCES agencies(id) ON DELETE CASCADE,
    identity_id TEXT NOT NULL REFERENCES agency_identities(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    auth_method TEXT NOT NULL CHECK (auth_method IN ('password', 'magic_link', 'passkey')),
    expires_at TIMESTAMPTZ NOT NULL,
    last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ,
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_agency_sessions_identity_id
    ON agency_sessions (identity_id, expires_at DESC);

-- Agency owners retain a workspace membership projection so existing workspace
-- role checks continue to work. The row is linked to an agency identity and is
-- never a credential: it has no password and cannot authenticate directly.
DELETE FROM tenant_users u
USING agency_partner_memberships m
WHERE m.tenant_user_id = u.id
  AND u.password_hash IS NULL;

ALTER TABLE tenant_users
    ADD COLUMN IF NOT EXISTS agency_identity_id TEXT REFERENCES agency_identities(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_tenant_users_agency_identity
    ON tenant_users (workspace_id, agency_identity_id)
    WHERE agency_identity_id IS NOT NULL;

ALTER TABLE tenant_users
    DROP CONSTRAINT IF EXISTS tenant_users_credential_or_agency_identity;
ALTER TABLE tenant_users
    ADD CONSTRAINT tenant_users_credential_or_agency_identity
    CHECK (password_hash IS NOT NULL OR agency_identity_id IS NOT NULL);

DROP TABLE IF EXISTS agency_partner_business_requests;
DROP TABLE IF EXISTS agency_partner_auth_flows;
DROP TABLE IF EXISTS agency_partner_sessions;
DROP TABLE IF EXISTS agency_partner_memberships;
DROP TABLE IF EXISTS agency_partners;
