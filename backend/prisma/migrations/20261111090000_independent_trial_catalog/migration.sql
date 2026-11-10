CREATE TABLE "trial_catalog_entries" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "planId" TEXT NOT NULL,
  "durationDays" INTEGER NOT NULL,
  "perOrganizationLimit" INTEGER NOT NULL DEFAULT 1,
  "paymentMethodRequired" BOOLEAN NOT NULL DEFAULT false,
  "postExpiryBehavior" TEXT NOT NULL DEFAULT 'SUSPEND',
  "policyVersion" TEXT NOT NULL,
  "trialDecisionRef" TEXT NOT NULL,
  "entitlementDecisionRef" TEXT NOT NULL,
  "catalogDecisionRef" TEXT NOT NULL,
  "decouplingDecisionRef" TEXT NOT NULL,
  "effectiveFrom" TIMESTAMPTZ(3) NOT NULL,
  "effectiveUntil" TIMESTAMPTZ(3),
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "trial_catalog_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "trial_catalog_entries_planId_fkey" FOREIGN KEY ("planId") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "trial_catalog_entries_valid_terms_check" CHECK ("durationDays" = 30 AND "perOrganizationLimit" = 1 AND "paymentMethodRequired" = false AND "postExpiryBehavior" = 'SUSPEND' AND ("effectiveUntil" IS NULL OR "effectiveUntil" > "effectiveFrom") AND length(trim("code")) > 0 AND "version" > 0 AND length(trim("policyVersion")) > 0 AND length(trim("trialDecisionRef")) > 0 AND length(trim("entitlementDecisionRef")) > 0 AND length(trim("catalogDecisionRef")) > 0 AND length(trim("decouplingDecisionRef")) > 0)
);
CREATE UNIQUE INDEX "trial_catalog_entries_code_version_key" ON "trial_catalog_entries"("code", "version");
CREATE INDEX "trial_catalog_entries_enabled_effective_idx" ON "trial_catalog_entries"("enabled", "effectiveFrom", "effectiveUntil");

ALTER TABLE "organization_subscriptions" ALTER COLUMN "planPriceId" DROP NOT NULL;
ALTER TABLE "organization_subscriptions" ADD COLUMN "trialCatalogEntryId" TEXT;
ALTER TABLE "organization_subscriptions" ADD CONSTRAINT "organization_subscriptions_trial_catalog_fkey"
  FOREIGN KEY ("trialCatalogEntryId") REFERENCES "trial_catalog_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "organization_subscriptions" ADD CONSTRAINT "organization_subscriptions_trial_paid_shape_check"
  CHECK (("planPriceId" IS NOT NULL AND "trialCatalogEntryId" IS NULL) OR ("planPriceId" IS NULL AND "trialCatalogEntryId" IS NOT NULL AND "status" = 'TRIALING' AND "razorpaySubscriptionId" IS NULL AND "providerStatus" IS NULL AND NOT "cancelAtPeriodEnd" AND "currentPeriodStart" IS NOT NULL AND "currentPeriodEnd" IS NOT NULL AND "trialEndsAt" = "currentPeriodEnd" AND "trialEndsAt" > "currentPeriodStart" AND "trialEndsAt" <= "currentPeriodStart" + INTERVAL '30 days'));
CREATE UNIQUE INDEX "organization_subscriptions_one_trial_catalog_per_org"
  ON "organization_subscriptions"("organizationId") WHERE "trialCatalogEntryId" IS NOT NULL;


CREATE FUNCTION prevent_trial_catalog_entry_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Trial catalog entries are immutable; insert a new version';
END;
$$;
CREATE TRIGGER trial_catalog_entries_immutable
  BEFORE UPDATE OR DELETE ON "trial_catalog_entries"
  FOR EACH ROW EXECUTE FUNCTION prevent_trial_catalog_entry_mutation();
