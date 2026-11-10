ALTER TABLE "plans" ADD COLUMN "isInternal" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "organizations" ADD COLUMN "isIravyaVendorTenant" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "vendors" ADD COLUMN "isIravyaProcurementOnly" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "plans" (
  "id", "code", "name", "description", "sortOrder",
  "featureVendorPortal", "featureRfq", "featureBidSubmission", "featureNegotiations",
  "featureBudget", "featurePurchaseOrders", "featureApprovalWorkflow",
  "featureAdvancedAnalytics", "featureEmailNotifications", "featureReminders",
  "featureAuditLogs", "featureRbac", "featureMfa", "featureWhiteLabel",
  "isActive", "isInternal", "createdAt", "updatedAt"
) VALUES (
  gen_random_uuid()::text, 'IRAVYA_VENDOR_PORTAL', 'Iravya Procurement Supplier Portal',
  'Internal plan for suppliers invited to Iravya Procurement sourcing only.', 9999,
  true, false, false, false, false, false, false, false, false, false, false, false, false, false,
  true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
) ON CONFLICT ("code") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "featureVendorPortal" = true,
  "featureRfq" = false,
  "featureBidSubmission" = false,
  "featureNegotiations" = false,
  "featureBudget" = false,
  "featurePurchaseOrders" = false,
  "featureApprovalWorkflow" = false,
  "featureAdvancedAnalytics" = false,
  "featureEmailNotifications" = false,
  "featureReminders" = false,
  "featureAuditLogs" = false,
  "featureRbac" = false,
  "featureMfa" = false,
  "featureWhiteLabel" = false,
  "isInternal" = true,
  "updatedAt" = CURRENT_TIMESTAMP;
