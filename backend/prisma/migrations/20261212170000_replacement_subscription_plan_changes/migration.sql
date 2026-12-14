CREATE TABLE billing_subscription_replacements (
  id UUID PRIMARY KEY,
  "organizationId" TEXT NOT NULL,
  "sourceSubscriptionId" TEXT NOT NULL,
  "sourceProviderSubscriptionId" TEXT NOT NULL,
  "targetPlanPriceId" TEXT NOT NULL,
  "targetProviderPlanId" TEXT NOT NULL,
  "replacementProviderSubscriptionId" TEXT,
  "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'CREATING',
  "providerOperationId" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  CONSTRAINT billing_subscription_replacements_status_check
    CHECK (status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED','APPLIED','CANCELED','FAILED')),
  CONSTRAINT billing_subscription_replacements_org_fkey
    FOREIGN KEY ("organizationId") REFERENCES organizations(id) ON DELETE RESTRICT,
  CONSTRAINT billing_subscription_replacements_source_fkey
    FOREIGN KEY ("sourceSubscriptionId","organizationId") REFERENCES organization_subscriptions(id,"organizationId") ON DELETE RESTRICT,
  CONSTRAINT billing_subscription_replacements_price_fkey
    FOREIGN KEY ("targetPlanPriceId") REFERENCES plan_prices(id) ON DELETE RESTRICT,
  CONSTRAINT billing_subscription_replacements_org_idem_key UNIQUE ("organizationId","idempotencyKey"),
  CONSTRAINT billing_subscription_replacements_provider_key UNIQUE ("replacementProviderSubscriptionId")
);

CREATE UNIQUE INDEX billing_subscription_replacements_one_pending_per_org
  ON billing_subscription_replacements("organizationId")
  WHERE status IN ('CREATING','AWAITING_AUTHORIZATION','AUTHORIZED','RECONCILIATION_REQUIRED');
CREATE INDEX billing_subscription_replacements_effective_idx
  ON billing_subscription_replacements(status,"effectiveAt");
