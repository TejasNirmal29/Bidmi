-- Recreate the partial unique guard removed by schema reconciliation.
-- One verified source payment attribution may back at most one reserved or
-- consumed upgrade credit, including during concurrent reservation attempts.
CREATE UNIQUE INDEX IF NOT EXISTS "billing_upgrade_reservations_attribution_single_use_idx"
  ON "billing_upgrade_credit_reservations"("sourceAttributionId")
  WHERE "status" IN ('RESERVED', 'CONSUMED');
