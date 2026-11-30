ALTER TABLE "organization_subscriptions"
  ADD COLUMN "providerPaidCount" INTEGER,
  ADD COLUMN "providerTotalCount" INTEGER,
  ADD COLUMN "providerChargeAt" TIMESTAMPTZ(3),
  ADD COLUMN "providerStartAt" TIMESTAMPTZ(3),
  ADD COLUMN "providerEndedAt" TIMESTAMPTZ(3),
  ADD COLUMN "providerSnapshotSubscriptionId" TEXT,
  ADD COLUMN "providerSnapshotEventAt" TIMESTAMPTZ(6),
  ADD COLUMN "providerSnapshotVerifiedAt" TIMESTAMPTZ(3);

ALTER TABLE "organization_subscriptions"
  ADD CONSTRAINT "organization_subscriptions_provider_cycle_counts_check"
  CHECK (
    ("providerPaidCount" IS NULL OR "providerPaidCount" >= 0)
    AND ("providerTotalCount" IS NULL OR "providerTotalCount" >= 0)
    AND ("providerPaidCount" IS NULL OR "providerTotalCount" IS NULL OR "providerPaidCount" <= "providerTotalCount")
  );

CREATE INDEX "organization_subscriptions_providerSnapshotVerifiedAt_idx"
  ON "organization_subscriptions"("providerSnapshotVerifiedAt");
