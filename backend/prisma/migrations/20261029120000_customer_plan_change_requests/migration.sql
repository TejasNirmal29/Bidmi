CREATE TABLE "subscription_plan_change_requests" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "fromPlanPriceId" TEXT NOT NULL,
  "toPlanPriceId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'REQUESTED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "subscription_plan_change_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_plan_change_requests_status_check" CHECK ("status" IN ('REQUESTED','APPROVED','REJECTED','WITHDRAWN','COMPLETED')),
  CONSTRAINT "subscription_plan_change_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "subscription_plan_change_requests_subscription_org_fkey" FOREIGN KEY ("subscriptionId","organizationId") REFERENCES "organization_subscriptions"("id","organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "subscription_plan_change_requests_fromPlanPriceId_fkey" FOREIGN KEY ("fromPlanPriceId") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "subscription_plan_change_requests_toPlanPriceId_fkey" FOREIGN KEY ("toPlanPriceId") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "subscription_plan_change_requests_organizationId_idempotencyKey_key"
  ON "subscription_plan_change_requests"("organizationId","idempotencyKey");
CREATE UNIQUE INDEX "subscription_plan_change_requests_one_open_per_org"
  ON "subscription_plan_change_requests"("organizationId") WHERE "status"='REQUESTED';
CREATE INDEX "subscription_plan_change_requests_organizationId_status_createdAt_idx"
  ON "subscription_plan_change_requests"("organizationId","status","createdAt");
