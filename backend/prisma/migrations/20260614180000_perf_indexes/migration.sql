-- Performance indexes for notification inbox and audit queries

CREATE INDEX IF NOT EXISTS "notifications_user_created_idx"
  ON "notifications" ("userId", "createdAt" DESC);

CREATE INDEX IF NOT EXISTS "notifications_user_unread_created_idx"
  ON "notifications" ("userId", "isRead", "createdAt" DESC);
