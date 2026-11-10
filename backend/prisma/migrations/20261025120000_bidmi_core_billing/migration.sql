-- Core BID MI billing foundation. This migration is additive and creates no
-- prices, customers, subscriptions, or changes to existing entitlements.
-- Iravya Procurement subscription tables are intentionally untouched.

CREATE TYPE "BillingInterval" AS ENUM ('MONTH', 'YEAR');
CREATE TYPE "BillingSubscriptionStatus" AS ENUM (
  'TRIALING', 'PENDING_AUTHORIZATION', 'ACTIVE', 'PAST_DUE',
  'SCHEDULED_CANCELLATION', 'CANCELED', 'EXPIRED'
);
CREATE TYPE "BillingPaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');
CREATE TYPE "BillingInvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'VOID');
CREATE TYPE "BillingWebhookStatus" AS ENUM ('RECEIVED', 'PROCESSING', 'PROCESSED', 'FAILED');
CREATE TYPE "BillingReconciliationStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'PARTIAL', 'FAILED');

CREATE TABLE "billing_customers" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "razorpayCustomerId" TEXT,
  "contactEmail" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "billing_customers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_customers_id_organizationId_key" UNIQUE ("id", "organizationId"),
  CONSTRAINT "billing_customers_organizationId_key" UNIQUE ("organizationId"),
  CONSTRAINT "billing_customers_razorpayCustomerId_key" UNIQUE ("razorpayCustomerId"),
  CONSTRAINT "billing_customers_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "plan_prices" (
  "id" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "interval" "BillingInterval" NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "amountMinor" INTEGER,
  "isApproved" BOOLEAN NOT NULL DEFAULT false,
  "razorpayPlanId" TEXT,
  "taxPolicy" JSONB,
  "effectiveFrom" TIMESTAMP(3),
  "effectiveUntil" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "plan_prices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "plan_prices_planId_fkey" FOREIGN KEY ("planId")
    REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "plan_prices_planId_interval_version_key" UNIQUE ("planId", "interval", "version"),
  CONSTRAINT "plan_prices_razorpayPlanId_key" UNIQUE ("razorpayPlanId"),
  CONSTRAINT "plan_prices_valid_amount_check" CHECK ("amountMinor" IS NULL OR "amountMinor" >= 0),
  CONSTRAINT "plan_prices_approved_requires_configuration_check" CHECK (
    NOT "isApproved" OR (
      "amountMinor" IS NOT NULL AND "effectiveFrom" IS NOT NULL
      AND "razorpayPlanId" IS NOT NULL AND length("currency") = 3
    )
  ),
  CONSTRAINT "plan_prices_effective_period_check" CHECK (
    "effectiveUntil" IS NULL OR "effectiveFrom" IS NULL OR "effectiveUntil" > "effectiveFrom"
  )
);

CREATE TABLE "organization_subscriptions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "billingCustomerId" TEXT NOT NULL,
  "planPriceId" TEXT NOT NULL,
  "status" "BillingSubscriptionStatus" NOT NULL DEFAULT 'PENDING_AUTHORIZATION',
  "idempotencyKey" TEXT NOT NULL,
  "razorpaySubscriptionId" TEXT,
  "currentPeriodStart" TIMESTAMP(3),
  "currentPeriodEnd" TIMESTAMP(3),
  "trialEndsAt" TIMESTAMP(3),
  "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "organization_subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "organization_subscriptions_id_organizationId_key" UNIQUE ("id", "organizationId"),
  CONSTRAINT "organization_subscriptions_organizationId_idempotencyKey_key" UNIQUE ("organizationId", "idempotencyKey"),
  CONSTRAINT "organization_subscriptions_razorpaySubscriptionId_key" UNIQUE ("razorpaySubscriptionId"),
  CONSTRAINT "organization_subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "organization_subscriptions_customer_org_fkey" FOREIGN KEY ("billingCustomerId", "organizationId")
    REFERENCES "billing_customers"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "organization_subscriptions_planPriceId_fkey" FOREIGN KEY ("planPriceId")
    REFERENCES "plan_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "organization_subscriptions_version_check" CHECK ("version" > 0),
  CONSTRAINT "organization_subscriptions_period_check" CHECK (
    "currentPeriodEnd" IS NULL OR "currentPeriodStart" IS NULL
    OR "currentPeriodEnd" >= "currentPeriodStart"
  )
);

-- One current core subscription per organization. Historical canceled/expired
-- subscriptions remain queryable; the index closes concurrent create races.
CREATE UNIQUE INDEX "organization_subscriptions_one_current_per_org"
  ON "organization_subscriptions"("organizationId")
  WHERE "status" IN ('TRIALING', 'PENDING_AUTHORIZATION', 'ACTIVE', 'PAST_DUE', 'SCHEDULED_CANCELLATION');
CREATE INDEX "organization_subscriptions_organizationId_status_idx"
  ON "organization_subscriptions"("organizationId", "status");
CREATE INDEX "organization_subscriptions_status_currentPeriodEnd_idx"
  ON "organization_subscriptions"("status", "currentPeriodEnd");
CREATE INDEX "plan_prices_isApproved_effectiveFrom_effectiveUntil_idx"
  ON "plan_prices"("isApproved", "effectiveFrom", "effectiveUntil");

CREATE TABLE "subscription_history" (
  "id" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "fromStatus" "BillingSubscriptionStatus",
  "toStatus" "BillingSubscriptionStatus" NOT NULL,
  "source" TEXT NOT NULL,
  "reason" TEXT,
  "metadata" JSONB,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "subscription_history_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscription_history_subscriptionId_idempotencyKey_key" UNIQUE ("subscriptionId", "idempotencyKey"),
  CONSTRAINT "subscription_history_subscriptionId_fkey" FOREIGN KEY ("subscriptionId")
    REFERENCES "organization_subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "subscription_history_subscriptionId_occurredAt_idx"
  ON "subscription_history"("subscriptionId", "occurredAt");

CREATE TABLE "payment_transactions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "razorpayPaymentId" TEXT,
  "amountMinor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" "BillingPaymentStatus" NOT NULL DEFAULT 'PENDING',
  "providerPayload" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "payment_transactions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_transactions_organizationId_idempotencyKey_key" UNIQUE ("organizationId", "idempotencyKey"),
  CONSTRAINT "payment_transactions_razorpayPaymentId_key" UNIQUE ("razorpayPaymentId"),
  CONSTRAINT "payment_transactions_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payment_transactions_subscriptionId_organizationId_fkey" FOREIGN KEY ("subscriptionId", "organizationId")
    REFERENCES "organization_subscriptions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "payment_transactions_amount_check" CHECK ("amountMinor" >= 0),
  CONSTRAINT "payment_transactions_currency_check" CHECK (length("currency") = 3)
);
CREATE INDEX "payment_transactions_organizationId_createdAt_idx" ON "payment_transactions"("organizationId", "createdAt");
CREATE INDEX "payment_transactions_subscriptionId_status_idx" ON "payment_transactions"("subscriptionId", "status");

CREATE TABLE "billing_invoices" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "paymentId" TEXT,
  "invoiceNumber" TEXT,
  "status" "BillingInvoiceStatus" NOT NULL DEFAULT 'DRAFT',
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "subtotalMinor" INTEGER NOT NULL,
  "taxMinor" INTEGER,
  "totalMinor" INTEGER NOT NULL,
  "taxBreakdown" JSONB,
  "billingSnapshot" JSONB NOT NULL,
  "issuedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_invoices_organizationId_invoiceNumber_key" UNIQUE ("organizationId", "invoiceNumber"),
  CONSTRAINT "billing_invoices_paymentId_key" UNIQUE ("paymentId"),
  CONSTRAINT "billing_invoices_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_invoices_subscriptionId_organizationId_fkey" FOREIGN KEY ("subscriptionId", "organizationId")
    REFERENCES "organization_subscriptions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_invoices_paymentId_fkey" FOREIGN KEY ("paymentId")
    REFERENCES "payment_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "billing_invoices_amount_check" CHECK (
    "subtotalMinor" >= 0 AND "totalMinor" >= 0 AND ("taxMinor" IS NULL OR "taxMinor" >= 0)
  ),
  CONSTRAINT "billing_invoices_issued_number_check" CHECK (
    "status" = 'DRAFT' OR "invoiceNumber" IS NOT NULL
  ),
  CONSTRAINT "billing_invoices_currency_check" CHECK (length("currency") = 3)
);
CREATE INDEX "billing_invoices_organizationId_createdAt_idx" ON "billing_invoices"("organizationId", "createdAt");

CREATE TABLE "billing_webhook_events" (
  "id" TEXT NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "rawBodySha256" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" "BillingWebhookStatus" NOT NULL DEFAULT 'RECEIVED',
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "lastErrorCode" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processedAt" TIMESTAMP(3),
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "billing_webhook_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_webhook_events_providerEventId_key" UNIQUE ("providerEventId"),
  CONSTRAINT "billing_webhook_events_attempt_count_check" CHECK ("attemptCount" >= 0)
);
CREATE INDEX "billing_webhook_events_status_receivedAt_idx" ON "billing_webhook_events"("status", "receivedAt");

CREATE TABLE "billing_audit_logs" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "action" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "details" JSONB,
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "billing_audit_logs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "billing_audit_logs_organizationId_fkey" FOREIGN KEY ("organizationId")
    REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "billing_audit_logs_organizationId_occurredAt_idx" ON "billing_audit_logs"("organizationId", "occurredAt");
CREATE INDEX "billing_audit_logs_entityType_entityId_idx" ON "billing_audit_logs"("entityType", "entityId");

CREATE TABLE "reconciliation_runs" (
  "id" TEXT NOT NULL,
  "status" "BillingReconciliationStatus" NOT NULL DEFAULT 'RUNNING',
  "scannedCount" INTEGER NOT NULL DEFAULT 0,
  "mismatchCount" INTEGER NOT NULL DEFAULT 0,
  "failureCode" TEXT,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "reconciliation_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reconciliation_runs_counts_check" CHECK ("scannedCount" >= 0 AND "mismatchCount" >= 0)
);
CREATE INDEX "reconciliation_runs_status_startedAt_idx" ON "reconciliation_runs"("status", "startedAt");
