import type { Pool } from "pg";

/** Fail closed before listening when the explicitly enabled webhook route lacks its durable schema. */
export async function assertBillingWebhookPersistenceReady(pool: Pick<Pool, "query">): Promise<void> {
  const relation = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass('public.billing_webhook_events') IS NOT NULL AS exists`,
  );
  if (!relation.rows[0]?.exists) {
    throw new Error("Billing webhook inbox migration is not installed");
  }
  const uniqueEventKey = await pool.query<{ exists: boolean }>(`
    SELECT EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname='public'
        AND tablename='billing_webhook_events'
        AND indexname='billing_webhook_events_providerEventId_key'
        AND indexdef ILIKE 'CREATE UNIQUE INDEX%'
    ) AS exists
  `);
  if (!uniqueEventKey.rows[0]?.exists) {
    throw new Error("Billing webhook event idempotency constraint is not installed");
  }
  await pool.query(`
    SELECT id,"providerEventId","eventType","rawBodySha256",payload,status,"attemptCount",
           "lastErrorCode","diagnosticsCode","leaseToken","leaseExpiresAt","nextAttemptAt",
           "lastAttemptAt","providerCreatedAt","receivedAt","processedAt","updatedAt"
    FROM billing_webhook_events
    LIMIT 0
  `);
  await pool.query(`SELECT 'QUARANTINED'::"BillingWebhookStatus"`);
}
