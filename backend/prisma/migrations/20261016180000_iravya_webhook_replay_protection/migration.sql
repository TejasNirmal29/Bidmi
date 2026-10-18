CREATE TABLE "iravya_procurement_webhook_events" (
  "idempotency_key" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "iravya_procurement_webhook_events_pkey" PRIMARY KEY ("idempotency_key")
);

CREATE INDEX "iravya_procurement_webhook_events_created_at_idx"
  ON "iravya_procurement_webhook_events"("created_at");
