-- Repair visibility only; do not change receipts, charges or settlement state.
UPDATE "CaptionGenerationOperation"
SET "reconciliationRequired" = true, "updatedAt" = now()
WHERE status = 'SETTLED' AND "reconciliationRequired" = false
  AND (
    receipt->>'reconciliationRequired' = 'true'
    OR CASE WHEN receipt->>'shortfallMicroUsd' ~ '^[0-9]+$'
      THEN (receipt->>'shortfallMicroUsd')::numeric > 0 ELSE false END
  );
