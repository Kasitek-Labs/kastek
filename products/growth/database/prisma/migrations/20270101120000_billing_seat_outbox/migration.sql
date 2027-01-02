-- Durable product-side outbox for shared organization seat admission and
-- release. Local membership/invitation changes and their desired central seat
-- state commit together; delivery retries with the same membership reference
-- and compensates local rollbacks without losing the release reference.

CREATE TABLE IF NOT EXISTS "BillingSeatOutbox" (
  id text PRIMARY KEY,
  "tenantId" text NOT NULL,
  "membershipRef" text NOT NULL,
  action text NOT NULL CHECK (action IN ('admit', 'release')),
  status text NOT NULL CHECK (status IN ('active', 'pending')),
  role text,
  "sourceType" text NOT NULL CHECK ("sourceType" IN ('member', 'invitation')),
  "sourceId" text NOT NULL,
  reason text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
  "deliveredAt" timestamptz,
  "lastError" text,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  UNIQUE ("tenantId", "membershipRef")
);

CREATE INDEX IF NOT EXISTS "BillingSeatOutbox_pending_idx"
  ON "BillingSeatOutbox" ("deliveredAt", "nextAttemptAt");

CREATE INDEX IF NOT EXISTS "BillingSeatOutbox_tenant_idx"
  ON "BillingSeatOutbox" ("tenantId");
