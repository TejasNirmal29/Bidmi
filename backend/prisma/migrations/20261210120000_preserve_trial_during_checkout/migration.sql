-- A trial can coexist with one paid subscription or pending checkout.
DROP INDEX "organization_subscriptions_one_current_per_org";
CREATE UNIQUE INDEX "organization_subscriptions_one_current_per_org"
ON "organization_subscriptions" ("organizationId")
WHERE status IN ('PENDING_AUTHORIZATION', 'ACTIVE', 'PAST_DUE', 'SCHEDULED_CANCELLATION');
CREATE UNIQUE INDEX "organization_subscriptions_one_trial_per_org"
ON "organization_subscriptions" ("organizationId") WHERE status = 'TRIALING';

-- Recover only unexpired trials explicitly ended by the former checkout path.
WITH repaired AS (
  UPDATE organization_subscriptions s SET status='TRIALING',version=version+1,"updatedAt"=now()
  WHERE s.status='EXPIRED' AND s."trialEndsAt">now()
    AND EXISTS (SELECT 1 FROM subscription_history h WHERE h."subscriptionId"=s.id
      AND h.reason='Replaced by paid subscription checkout' AND h."fromStatus"='TRIALING' AND h."toStatus"='EXPIRED')
    AND NOT EXISTS (SELECT 1 FROM organization_subscriptions other
      WHERE other."organizationId"=s."organizationId" AND other.status IN ('TRIALING','ACTIVE','PAST_DUE','SCHEDULED_CANCELLATION'))
    AND NOT EXISTS (SELECT 1 FROM payment_transactions pt WHERE pt."organizationId"=s."organizationId" AND pt.status='SUCCEEDED')
  RETURNING s.id
)
INSERT INTO subscription_history (id,"subscriptionId","idempotencyKey","fromStatus","toStatus",source,reason,"occurredAt")
SELECT gen_random_uuid()::text,id,'repair-trial-checkout:'||id,'EXPIRED','TRIALING','SYSTEM',
  'Restored original unexpired trial after abandoned checkout',now() FROM repaired;
