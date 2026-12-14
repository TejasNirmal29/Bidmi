-- Admin plan forms keep price terms with immutable, interval-specific price versions.
ALTER TABLE "plan_prices"
  ADD COLUMN "listAmountMinor" INTEGER,
  ADD COLUMN "requestedRazorpayPlanId" TEXT;

ALTER TABLE "plan_prices"
  ADD CONSTRAINT "plan_prices_list_amount_check" CHECK (
    "listAmountMinor" IS NULL OR (
      "listAmountMinor" >= 0 AND
      "amountMinor" IS NOT NULL AND
      "listAmountMinor" >= "amountMinor"
    )
  );

ALTER TABLE "organizations"
  ADD COLUMN "assignedPlanPriceId" TEXT;

ALTER TABLE "organizations"
  ADD CONSTRAINT "organizations_assignedPlanPriceId_fkey"
  FOREIGN KEY ("assignedPlanPriceId") REFERENCES "plan_prices"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "organizations_assignedPlanPriceId_idx"
  ON "organizations"("assignedPlanPriceId");

COMMENT ON COLUMN "plan_prices"."requestedRazorpayPlanId" IS
  'Admin-entered provider candidate; it is not an active mapping until approved and independently verified.';
