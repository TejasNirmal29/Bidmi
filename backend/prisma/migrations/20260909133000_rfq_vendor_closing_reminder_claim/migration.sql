-- Soft-claim column so crash mid-SMTP can reclaim after TTL without
-- treating a successful send as unfinished work.
ALTER TABLE "rfq_vendors" ADD COLUMN "closingReminderClaimedAt" TIMESTAMP(3);

-- Pending = not permanently sent (claim may be null or stale).
DROP INDEX IF EXISTS "rfq_vendors_closing_reminder_pending_idx";
CREATE INDEX "rfq_vendors_closing_reminder_pending_idx"
  ON "rfq_vendors"("rfqId")
  WHERE "closingReminderSentAt" IS NULL;
