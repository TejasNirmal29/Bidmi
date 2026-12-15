CREATE TYPE "AnnualPlanRequestStatus" AS ENUM ('PENDING', 'FULFILLED', 'CANCELLED');

CREATE TABLE "annual_plan_requests" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "requestedByUserId" TEXT NOT NULL,
  "planCode" TEXT NOT NULL,
  "interval" "BillingInterval" NOT NULL DEFAULT 'YEAR',
  "amountMinor" INTEGER NOT NULL,
  "note" TEXT,
  "status" "AnnualPlanRequestStatus" NOT NULL DEFAULT 'PENDING',
  "fulfilledByUserId" TEXT,
  "fulfilledAt" TIMESTAMPTZ(3),
  "fulfillmentReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "annual_plan_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "annual_plan_requests_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "annual_plan_requests_requestedByUserId_fkey"
    FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "annual_plan_requests_fulfilledByUserId_fkey"
    FOREIGN KEY ("fulfilledByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX "annual_plan_requests_organizationId_status_createdAt_idx"
  ON "annual_plan_requests"("organizationId", "status", "createdAt");

CREATE INDEX "annual_plan_requests_status_createdAt_idx"
  ON "annual_plan_requests"("status", "createdAt");

CREATE UNIQUE INDEX "annual_plan_requests_pending_org_plan_uidx"
  ON "annual_plan_requests"("organizationId", "planCode")
  WHERE "status" = 'PENDING';
