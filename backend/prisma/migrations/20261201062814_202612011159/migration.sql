/*
  Warnings:

  - You are about to drop the `billing_external_test_mutation_intents` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `billing_upgrade_external_test_counters` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[organizationId]` on the table `organization_subscriptions` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[providerOrderId]` on the table `plan_change_payment_operations` will be added. If there are existing duplicate values, this will fail.
  - A unique constraint covering the columns `[paymentId]` on the table `plan_change_payment_operations` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "billing_payment_contexts" DROP CONSTRAINT "billing_payment_contexts_payment_org_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_razorpay_mock_webhook_events" DROP CONSTRAINT "billing_upgrade_razorpay_mock_event_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_razorpay_mock_webhook_events" DROP CONSTRAINT "billing_upgrade_razorpay_mock_webhook_event_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_consents" DROP CONSTRAINT "billing_upgrade_synthetic_consent_quote_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_consents" DROP CONSTRAINT "billing_upgrade_synthetic_consents_actorUserId_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_credit_reservations" DROP CONSTRAINT "billing_upgrade_synthetic_credit_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_credit_reservations" DROP CONSTRAINT "billing_upgrade_synthetic_credit_quote_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_credit_reservations" DROP CONSTRAINT "billing_upgrade_synthetic_credit_source_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_invoice_ledger" DROP CONSTRAINT "billing_upgrade_synthetic_invoice_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_invoice_outbox" DROP CONSTRAINT "billing_upgrade_synthetic_invoice_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_operations" DROP CONSTRAINT "billing_upgrade_synthetic_operation_quote_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_operations" DROP CONSTRAINT "billing_upgrade_synthetic_operation_subscription_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_operations" DROP CONSTRAINT "billing_upgrade_synthetic_operations_actorUserId_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_payments" DROP CONSTRAINT "billing_upgrade_synthetic_payment_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_payments" DROP CONSTRAINT "billing_upgrade_synthetic_payment_quote_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_provider_steps" DROP CONSTRAINT "billing_upgrade_synthetic_step_operation_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_quotes" DROP CONSTRAINT "billing_upgrade_synthetic_quote_payment_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_quotes" DROP CONSTRAINT "billing_upgrade_synthetic_quote_subscription_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_quotes" DROP CONSTRAINT "billing_upgrade_synthetic_quotes_destinationPlanPriceId_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_quotes" DROP CONSTRAINT "billing_upgrade_synthetic_quotes_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "billing_upgrade_synthetic_quotes" DROP CONSTRAINT "billing_upgrade_synthetic_quotes_sourcePlanPriceId_fkey";

-- DropIndex
DROP INDEX "billing_upgrade_reservations_attribution_single_use_idx";

-- DropIndex
DROP INDEX "billing_upgrade_execution_diff_order_unique";

-- DropIndex
DROP INDEX "billing_upgrade_execution_diff_payment_unique";

-- DropIndex
DROP INDEX "billing_upgrade_execution_invoice_unique";

-- DropIndex
DROP INDEX "billing_upgrade_execution_provider_replacement_unique";

-- DropIndex
DROP INDEX "billing_upgrade_execution_recovery_idx";

-- DropIndex
DROP INDEX "billing_upgrade_provider_steps_reconcile_idx";

-- DropIndex
DROP INDEX "billing_upgrade_synthetic_credit_source_single_use_idx";

-- DropIndex
DROP INDEX "budget_transactions_po_spend_unique";

-- DropIndex
DROP INDEX "organization_subscriptions_one_current_per_org";

-- DropIndex
DROP INDEX "organization_subscriptions_one_trial_catalog_per_org";

-- DropIndex
DROP INDEX "plan_change_payment_operations_payment_unique";

-- DropIndex
DROP INDEX "plan_change_payment_operations_provider_order_key";

-- DropIndex
DROP INDEX "plans_one_public_default_idx";

-- DropIndex
DROP INDEX "purchase_orders_one_active_live_root_per_rfq";

-- DropIndex
DROP INDEX "purchase_orders_one_open_revision_per_parent";

-- DropIndex
DROP INDEX "rfq_vendors_closing_reminder_pending_idx";

-- DropIndex
DROP INDEX "subscription_plan_change_requests_one_open_per_org";

-- DropIndex
DROP INDEX "users_platform_email_key";

-- DropIndex
DROP INDEX "vendors_iravya_directory_categories_gin_idx";

-- DropIndex
DROP INDEX "vendors_organizationId_gstNumber_key";

-- DropIndex
DROP INDEX "vendors_organizationId_panNumber_key";

-- DropIndex
DROP INDEX "vendors_supplyCategories_gin_idx";

-- AlterTable
ALTER TABLE "billing_payment_contexts" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_provider_steps" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_razorpay_mock_webhook_events" ALTER COLUMN "availableAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_synthetic_credit_reservations" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_synthetic_invoice_outbox" ALTER COLUMN "nextAttemptAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_synthetic_operations" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP,
ALTER COLUMN "updatedAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_synthetic_provider_steps" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "billing_upgrade_synthetic_quotes" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "plan_change_payment_operations" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- DropTable
DROP TABLE "billing_external_test_mutation_intents";

-- DropTable
DROP TABLE "billing_upgrade_external_test_counters";

-- CreateIndex
CREATE INDEX "billing_upgrade_execution_recovery_idx" ON "billing_upgrade_execution_operations"("status", "nextRetryAt", "leaseExpiresAt");

-- CreateIndex
CREATE INDEX "billing_upgrade_provider_steps_reconcile_idx" ON "billing_upgrade_provider_steps"("organizationId", "status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "organization_subscriptions_one_current_per_org" ON "organization_subscriptions"("organizationId") WHERE (status IN ('TRIALING', 'PENDING_AUTHORIZATION', 'ACTIVE', 'PAST_DUE', 'SCHEDULED_CANCELLATION'));

-- CreateIndex
CREATE UNIQUE INDEX "plan_change_payment_operations_provider_order_key" ON "plan_change_payment_operations"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "plan_change_payment_operations_payment_unique" ON "plan_change_payment_operations"("paymentId");

-- RenameForeignKey
ALTER TABLE "billing_upgrade_audit_events" RENAME CONSTRAINT "billing_upgrade_audit_org_fkey" TO "billing_upgrade_audit_events_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_credit_reservations" RENAME CONSTRAINT "billing_upgrade_reservations_org_fkey" TO "billing_upgrade_credit_reservations_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_execution_operations" RENAME CONSTRAINT "billing_upgrade_execution_operation_org_fkey" TO "billing_upgrade_execution_operations_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_quotes" RENAME CONSTRAINT "billing_upgrade_quotes_destination_price_fkey" TO "billing_upgrade_quotes_destinationPlanPriceId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_quotes" RENAME CONSTRAINT "billing_upgrade_quotes_org_fkey" TO "billing_upgrade_quotes_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_quotes" RENAME CONSTRAINT "billing_upgrade_quotes_source_price_fkey" TO "billing_upgrade_quotes_sourcePlanPriceId_fkey";

-- RenameForeignKey
ALTER TABLE "billing_upgrade_source_attributions" RENAME CONSTRAINT "billing_upgrade_attributions_org_fkey" TO "billing_upgrade_source_attributions_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "organization_subscriptions" RENAME CONSTRAINT "organization_subscriptions_trial_catalog_fkey" TO "organization_subscriptions_trialCatalogEntryId_fkey";

-- RenameForeignKey
ALTER TABLE "plan_change_payment_operations" RENAME CONSTRAINT "plan_change_payment_operations_org_fkey" TO "plan_change_payment_operations_organizationId_fkey";

-- RenameForeignKey
ALTER TABLE "plan_change_payment_operations" RENAME CONSTRAINT "plan_change_payment_operations_price_fkey" TO "plan_change_payment_operations_planPriceId_fkey";

-- RenameForeignKey
ALTER TABLE "plan_change_payment_operations" RENAME CONSTRAINT "plan_change_payment_operations_request_fkey" TO "plan_change_payment_operations_planChangeRequestId_fkey";

-- RenameForeignKey
ALTER TABLE "plan_change_payment_operations" RENAME CONSTRAINT "plan_change_payment_operations_subscription_fkey" TO "plan_change_payment_operations_subscriptionId_fkey";

-- AddForeignKey
ALTER TABLE "billing_payment_contexts" ADD CONSTRAINT "billing_payment_contexts_paymentId_organizationId_fkey" FOREIGN KEY ("paymentId", "organizationId") REFERENCES "payment_transactions"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "billing_payment_contexts_org_provider_sub_idx" RENAME TO "billing_payment_contexts_organizationId_providerSubscriptio_idx";

-- RenameIndex
ALTER INDEX "billing_payment_contexts_payment_org_unique" RENAME TO "billing_payment_contexts_paymentId_organizationId_key";

-- RenameIndex
ALTER INDEX "trial_catalog_entries_enabled_effective_idx" RENAME TO "trial_catalog_entries_enabled_effectiveFrom_effectiveUntil_idx";
