CREATE TYPE "EnterpriseInquiryStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'CLOSED');

CREATE TABLE "enterprise_inquiries" (
    "id" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "organization" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "message" TEXT NOT NULL,
    "status" "EnterpriseInquiryStatus" NOT NULL DEFAULT 'NEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "enterprise_inquiries_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "enterprise_inquiries_idempotencyKey_key" ON "enterprise_inquiries"("idempotencyKey");
CREATE INDEX "enterprise_inquiries_status_createdAt_idx" ON "enterprise_inquiries"("status", "createdAt");
CREATE INDEX "enterprise_inquiries_email_createdAt_idx" ON "enterprise_inquiries"("email", "createdAt");
