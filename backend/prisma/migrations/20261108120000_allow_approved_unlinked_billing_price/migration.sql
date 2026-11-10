-- Commercial approval and provider linking are separate Platform Admin actions.
-- Keep approved prices inactive until a provider mapping is linked, while still
-- requiring the provider Plan ID and effective date to be set together.
ALTER TABLE "plan_prices"
  DROP CONSTRAINT "plan_prices_approved_requires_configuration_check";

ALTER TABLE "plan_prices"
  ADD CONSTRAINT "plan_prices_approved_requires_configuration_check" CHECK (
    NOT "isApproved" OR (
      "amountMinor" IS NOT NULL
      AND length("currency") = 3
      AND (
        ("razorpayPlanId" IS NULL AND "effectiveFrom" IS NULL)
        OR ("razorpayPlanId" IS NOT NULL AND "effectiveFrom" IS NOT NULL)
      )
    )
  );
