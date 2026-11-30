-- CreateTable
CREATE TABLE "plan_change_payment_operations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planChangeRequestId" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "planPriceId" TEXT NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "providerOrderId" TEXT,
    "providerSubscriptionId" TEXT,
    "idempotencyKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'AUTHORIZATION_PENDING',
    "paymentId" TEXT,
    "providerSignature" TEXT,
    "failureReason" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "plan_change_payment_operations_pkey" PRIMARY KEY ("id")
);

-- Constraint for status
ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_status_check"
    CHECK ("status" IN ('AUTHORIZATION_PENDING', 'PAYMENT_VERIFIED', 'PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'ENTITLEMENT_ACTIVATED', 'COMPLETED', 'FAILED', 'RECONCILIATION_REQUIRED', 'EXPIRED'));

-- Foreign Keys
ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_org_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_request_fkey"
    FOREIGN KEY ("planChangeRequestId") REFERENCES "subscription_plan_change_requests"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_subscription_fkey"
    FOREIGN KEY ("subscriptionId") REFERENCES "organization_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "plan_change_payment_operations"
    ADD CONSTRAINT "plan_change_payment_operations_price_fkey"
    FOREIGN KEY ("planPriceId") REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Unique and indexing
CREATE UNIQUE INDEX "plan_change_payment_operations_org_idempotency_key"
    ON "plan_change_payment_operations"("organizationId", "idempotencyKey");

CREATE UNIQUE INDEX "plan_change_payment_operations_provider_order_key"
    ON "plan_change_payment_operations"("providerOrderId") WHERE "providerOrderId" IS NOT NULL;

CREATE INDEX "plan_change_payment_operations_request_status_idx"
    ON "plan_change_payment_operations"("planChangeRequestId", "status");

CREATE INDEX "plan_change_payment_operations_payment_idx"
    ON "plan_change_payment_operations"("paymentId") WHERE "paymentId" IS NOT NULL;

CREATE INDEX "plan_change_payment_operations_status_expires_idx"
    ON "plan_change_payment_operations"("status", "expiresAt");

-- Update status check constraint on subscription_plan_change_requests
ALTER TABLE "subscription_plan_change_requests"
    DROP CONSTRAINT IF EXISTS "subscription_plan_change_requests_status_check";

ALTER TABLE "subscription_plan_change_requests"
    ADD CONSTRAINT "subscription_plan_change_requests_status_check"
    CHECK ("status" IN ('REQUESTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'PROCESSING', 'AUTHORIZATION_PENDING', 'PAYMENT_VERIFIED', 'PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'ENTITLEMENT_ACTIVATED', 'COMPLETED', 'FAILED', 'RECONCILIATION_REQUIRED', 'SCHEDULED'));

DROP INDEX IF EXISTS "subscription_plan_change_requests_one_open_per_org";
CREATE UNIQUE INDEX "subscription_plan_change_requests_one_open_per_org"
    ON "subscription_plan_change_requests"("organizationId")
    WHERE "status" IN ('REQUESTED', 'APPROVED', 'PROCESSING', 'AUTHORIZATION_PENDING', 'PAYMENT_VERIFIED', 'PROVIDER_UPDATE_PENDING', 'PROVIDER_CONFIRMED', 'ENTITLEMENT_ACTIVATED', 'SCHEDULED');
