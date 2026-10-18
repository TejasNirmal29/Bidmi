ALTER TABLE "iravya_procurement_subscriptions"
  ADD COLUMN "sync_version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "iravya_procurement_subscriptions"
  ADD CONSTRAINT "iravya_procurement_subscriptions_sync_version_check"
  CHECK ("sync_version" > 0);

CREATE TABLE "iravya_procurement_sync_outbox" (
  "id" TEXT NOT NULL,
  "organization_id" TEXT NOT NULL,
  "subscription_version" INTEGER NOT NULL,
  "batch_number" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "status" VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "next_attempt_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "locked_at" TIMESTAMP(3),
  "last_error" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_procurement_sync_outbox_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "iravya_procurement_sync_outbox_status_check"
    CHECK ("status" IN ('PENDING', 'PROCESSING', 'DELIVERED', 'DEAD')),
  CONSTRAINT "iravya_procurement_sync_outbox_attempts_check"
    CHECK ("attempts" >= 0),
  CONSTRAINT "iravya_procurement_sync_outbox_version_check"
    CHECK ("subscription_version" > 0),
  CONSTRAINT "iravya_procurement_sync_outbox_batch_check"
    CHECK ("batch_number" >= 0),
  CONSTRAINT "iravya_procurement_sync_outbox_org_version_batch_key"
    UNIQUE ("organization_id", "subscription_version", "batch_number"),
  CONSTRAINT "iravya_procurement_sync_outbox_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "iravya_procurement_sync_outbox_due_idx"
  ON "iravya_procurement_sync_outbox" ("status", "next_attempt_at", "created_at");
