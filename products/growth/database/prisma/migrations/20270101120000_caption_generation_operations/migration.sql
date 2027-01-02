-- Durable Ripple caption generation operations and settlement recovery.
-- The operation row binds an idempotency key to its normalized request and
-- stores provider output, cost basis and pending settlement state so crashes,
-- timeouts and replays do not repeat provider work or fabricate charges.
CREATE TABLE IF NOT EXISTS "CaptionGenerationOperation" (
  "id" text PRIMARY KEY,
  "orgId" text NOT NULL REFERENCES "Organization"("id") ON DELETE CASCADE,
  "operationKey" text NOT NULL,
  "reference" text NOT NULL,
  "requestHash" text NOT NULL,
  "mode" text NOT NULL,
  "model" text NOT NULL,
  "status" text NOT NULL DEFAULT 'CREATED' CHECK ("status" IN (
    'CREATED', 'RESERVED', 'PROVIDER_IN_FLIGHT', 'SETTLEMENT_PENDING',
    'SETTLED', 'UNRESOLVED_COST', 'PROVIDER_AMBIGUOUS', 'RELEASED'
  )),
  "settlementStatus" text NOT NULL DEFAULT 'none' CHECK ("settlementStatus" IN (
    'none', 'pending', 'settled', 'unresolved_cost', 'released',
    'reconciliation_required'
  )),
  "reconciliationRequired" boolean NOT NULL DEFAULT false,
  "reservationId" text,
  "reservedMicroUsd" text,
  "reserveMicroUsd" text NOT NULL,
  "pricingBasis" jsonb NOT NULL,
  "providerResult" jsonb,
  "providerUsage" jsonb,
  "providerCostMicroUsd" text,
  "billedMicroUsd" text,
  "costSource" text,
  "receipt" jsonb,
  "settlementMethod" text,
  "settlementAttempts" integer NOT NULL DEFAULT 0 CHECK ("settlementAttempts" >= 0),
  "nextAttemptAt" timestamptz NOT NULL DEFAULT now(),
  "lastError" text,
  "providerStartedAt" timestamptz,
  "providerCompletedAt" timestamptz,
  "settledAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "CaptionGenerationOperation_orgId_operationKey_key"
    UNIQUE ("orgId", "operationKey"),
  CONSTRAINT "CaptionGenerationOperation_reference_key" UNIQUE ("reference")
);

CREATE INDEX IF NOT EXISTS "CaptionGenerationOperation_status_nextAttemptAt_idx"
  ON "CaptionGenerationOperation" ("status", "nextAttemptAt");
CREATE INDEX IF NOT EXISTS "CaptionGenerationOperation_orgId_createdAt_idx"
  ON "CaptionGenerationOperation" ("orgId", "createdAt");
