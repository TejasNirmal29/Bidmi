-- Track per-invitee "closing soon" reminder emails so the cron is idempotent.
ALTER TABLE "rfq_vendors" ADD COLUMN "closingReminderSentAt" TIMESTAMP(3);

-- Partial index matches the cron filter (unsent reminders only).
CREATE INDEX "rfq_vendors_closing_reminder_pending_idx"
  ON "rfq_vendors"("rfqId")
  WHERE "closingReminderSentAt" IS NULL;
