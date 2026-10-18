CREATE TYPE "IravyaSubscriptionStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'EXPIRED');
CREATE TYPE "IravyaProcurementTier" AS ENUM ('TRIAL', 'SILVER', 'GOLD', 'PLATINUM');
CREATE TYPE "IravyaOfferTier" AS ENUM ('L1', 'L2', 'L3');
CREATE TYPE "IravyaRequestStatus" AS ENUM ('DRAFT', 'PENDING_APPROVAL', 'CHANGES_REQUESTED', 'REJECTED', 'APPROVED', 'DELIVERY_FAILED', 'SENT_TO_RIPL', 'RESPONSE_RECEIVED', 'OFFER_SELECTED', 'IN_PROGRESS', 'COMPLETED');

CREATE TABLE "iravya_procurement_subscriptions" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "status" "IravyaSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
  "tier" "IravyaProcurementTier" NOT NULL DEFAULT 'TRIAL',
  "monthlyRequestLimit" INTEGER,
  "catalogIndustries" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "defaultIndustry" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "endsAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "iravya_procurement_subscriptions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "iravya_service_requests" (
  "id" TEXT NOT NULL,
  "requestCode" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "industry" TEXT NOT NULL,
  "department" TEXT NOT NULL,
  "projectReference" TEXT,
  "description" TEXT,
  "deliveryLocation" TEXT NOT NULL,
  "requiredBy" TIMESTAMP(3),
  "urgency" TEXT NOT NULL DEFAULT 'STANDARD',
  "status" "IravyaRequestStatus" NOT NULL DEFAULT 'DRAFT',
  "requesterId" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3),
  "approvedById" TEXT,
  "approvedAt" TIMESTAMP(3),
  "reviewNote" TEXT,
  "riplRequestId" TEXT,
  "deliveryAttempts" INTEGER NOT NULL DEFAULT 0,
  "lastDeliveryError" TEXT,
  "sentToRiplAt" TIMESTAMP(3),
  "responseReceivedAt" TIMESTAMP(3),
  "selectedTier" "IravyaOfferTier",
  "selectedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "iravya_service_requests_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "iravya_service_request_items" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "itemName" TEXT NOT NULL,
  "quantity" DECIMAL(12,3) NOT NULL,
  "unit" TEXT NOT NULL,
  "specification" TEXT,
  "sortPosition" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "iravya_service_request_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "iravya_service_request_attachments" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "displayName" TEXT NOT NULL,
  "fileUrl" TEXT NOT NULL,
  "mimeType" TEXT,
  "fileSizeBytes" INTEGER,
  CONSTRAINT "iravya_service_request_attachments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "iravya_service_offers" (
  "id" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "tier" "IravyaOfferTier" NOT NULL,
  "price" DECIMAL(15,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "serviceDetails" TEXT NOT NULL,
  "followUpDetails" TEXT NOT NULL,
  "responseTarget" TEXT,
  "exclusions" TEXT,
  "validUntil" TIMESTAMP(3),
  "proposalUrl" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_service_offers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "iravya_procurement_subscriptions_organizationId_key" ON "iravya_procurement_subscriptions"("organizationId");
CREATE UNIQUE INDEX "iravya_service_requests_organizationId_requestCode_key" ON "iravya_service_requests"("organizationId", "requestCode");
CREATE INDEX "iravya_service_requests_organizationId_status_createdAt_idx" ON "iravya_service_requests"("organizationId", "status", "createdAt");
CREATE INDEX "iravya_service_requests_requesterId_createdAt_idx" ON "iravya_service_requests"("requesterId", "createdAt");
CREATE INDEX "iravya_service_request_items_requestId_idx" ON "iravya_service_request_items"("requestId");
CREATE INDEX "iravya_service_request_attachments_requestId_idx" ON "iravya_service_request_attachments"("requestId");
CREATE UNIQUE INDEX "iravya_service_offers_requestId_tier_key" ON "iravya_service_offers"("requestId", "tier");
CREATE INDEX "iravya_service_offers_requestId_idx" ON "iravya_service_offers"("requestId");

ALTER TABLE "iravya_procurement_subscriptions" ADD CONSTRAINT "iravya_procurement_subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "iravya_service_requests" ADD CONSTRAINT "iravya_service_requests_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "iravya_service_requests" ADD CONSTRAINT "iravya_service_requests_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "iravya_service_requests" ADD CONSTRAINT "iravya_service_requests_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "iravya_service_request_items" ADD CONSTRAINT "iravya_service_request_items_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "iravya_service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "iravya_service_request_attachments" ADD CONSTRAINT "iravya_service_request_attachments_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "iravya_service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "iravya_service_offers" ADD CONSTRAINT "iravya_service_offers_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "iravya_service_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
