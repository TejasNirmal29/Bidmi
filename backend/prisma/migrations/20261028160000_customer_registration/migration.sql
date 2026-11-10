-- Secure email-verified self-service buyer onboarding. No trial or paid
-- entitlement is created by this migration or the registration flow.
CREATE TABLE "customer_registrations" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "organizationName" TEXT NOT NULL,
    "organizationSlug" TEXT NOT NULL,
    "companyType" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "customer_registrations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "customer_registrations_email_key" ON "customer_registrations"("email");
CREATE UNIQUE INDEX "customer_registrations_organizationSlug_key" ON "customer_registrations"("organizationSlug");
CREATE UNIQUE INDEX "customer_registrations_tokenHash_key" ON "customer_registrations"("tokenHash");
CREATE INDEX "customer_registrations_expiresAt_consumedAt_idx" ON "customer_registrations"("expiresAt", "consumedAt");

-- Required only as a relational placeholder for newly registered tenants.
-- All capabilities and quotas are closed; no commercial terms are implied.
INSERT INTO "plans" (
  "id", "code", "name", "description", "sortOrder", "maxVendors",
  "maxSuperAdmins", "maxEmployees", "storageMb", "featureVendorPortal",
  "featureRfq", "featureBidSubmission", "featureNegotiations", "featureBudget",
  "featurePurchaseOrders", "featureApprovalWorkflow", "featureAdvancedAnalytics",
  "featureEmailNotifications", "featureReminders", "featureAuditLogs",
  "featureRbac", "featureMfa", "featureWhiteLabel", "isActive", "isInternal",
  "createdAt", "updatedAt"
) VALUES (
  '01900000-0000-7000-8000-000000000099', 'ONBOARDING_PENDING',
  'Pending billing setup', 'Internal placeholder; grants no product access.', 0,
  0, 0, 0, 0, false, false, false, false, false, false, false, false,
  false, false, false, false, false, false, true, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
) ON CONFLICT ("code") DO NOTHING;
