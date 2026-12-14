-- The 30-day Basic trial is a first-party signup offer. It must not depend on
-- Razorpay readiness, Finance approval, or an environment bridge toggle.
DO $$
DECLARE
  basic_plan_id TEXT;
  trial_catalog_id TEXT;
  recovered RECORD;
  subscription_id TEXT;
  changed_count INTEGER;
BEGIN
  SELECT id INTO basic_plan_id
  FROM plans
  WHERE code='BASIC' AND "isActive"=true AND "isInternal"=false
    AND "publicationStatus"='PUBLIC' AND "trialDurationDays"=30
  LIMIT 1;

  IF basic_plan_id IS NULL THEN
    RAISE EXCEPTION 'Cannot install BID MI free trial: active public BASIC plan with a 30-day trial is missing';
  END IF;

  INSERT INTO trial_catalog_entries (
    id,code,version,"planId","durationDays","monthlyRequestLimit","perOrganizationLimit",
    "paymentMethodRequired","postExpiryBehavior","policyVersion","trialDecisionRef",
    "entitlementDecisionRef","catalogDecisionRef","decouplingDecisionRef","effectiveFrom",enabled
  ) SELECT
    'bidmi-basic-free-trial-v1','BIDMI_BASIC_30D_NO_CARD',1,basic_plan_id,30,entitlement."monthlyRequestLimit",1,
    false,'SUSPEND','BIDMI_BASIC_30D_NO_CARD_V1','BIDMI_PRODUCT_TRIAL_TERMS_V1',
    'BIDMI_PRODUCT_BASIC_ENTITLEMENTS_V1','BIDMI_PRODUCT_TRIAL_CATALOG_V1',
    'BIDMI_PRODUCT_NO_CARD_TRIAL_V1',CURRENT_TIMESTAMP - INTERVAL '1 second',true
  FROM plan_procurement_entitlements entitlement
  WHERE entitlement."planId"=basic_plan_id
  ON CONFLICT (code,version) DO NOTHING;

  SELECT id INTO trial_catalog_id
  FROM trial_catalog_entries
  WHERE code='BIDMI_BASIC_30D_NO_CARD' AND version=1 AND "planId"=basic_plan_id
    AND "durationDays"=30 AND "perOrganizationLimit"=1 AND "paymentMethodRequired"=false
    AND "postExpiryBehavior"='SUSPEND' AND "policyVersion"='BIDMI_BASIC_30D_NO_CARD_V1'
    AND "trialDecisionRef"='BIDMI_PRODUCT_TRIAL_TERMS_V1'
    AND "entitlementDecisionRef"='BIDMI_PRODUCT_BASIC_ENTITLEMENTS_V1'
    AND "catalogDecisionRef"='BIDMI_PRODUCT_TRIAL_CATALOG_V1'
    AND "decouplingDecisionRef"='BIDMI_PRODUCT_NO_CARD_TRIAL_V1' AND enabled=true
    AND "effectiveFrom"<=CURRENT_TIMESTAMP AND ("effectiveUntil" IS NULL OR "effectiveUntil">CURRENT_TIMESTAMP)
  LIMIT 1;

  IF trial_catalog_id IS NULL THEN
    RAISE EXCEPTION 'BID MI Basic free-trial catalog key exists with inconsistent terms; add a new version instead of overwriting it';
  END IF;

  -- Recover recent verified self-service signups that were left on the closed
  -- onboarding plan when the old runtime approval flags prevented trial setup.
  FOR recovered IN
    SELECT DISTINCT ON (o.id)
      o.id AS organization_id,
      o."planId" AS onboarding_plan_id,
      bc.id AS billing_customer_id,
      cr.id AS registration_id,
      cr.email,
      cr.name AS owner_name,
      owner.id AS owner_user_id
    FROM organizations o
    JOIN plans current_plan ON current_plan.id=o."planId"
    JOIN billing_customers bc ON bc."organizationId"=o.id
    JOIN customer_registrations cr ON cr."organizationSlug"=o.slug
      AND cr."verifiedAt" IS NOT NULL AND cr."consumedAt" IS NOT NULL
    JOIN users owner ON owner."organizationId"=o.id AND owner.role='BUYER'
      AND owner."buyerPermission"='PROCUREMENT_ADMIN' AND owner."isActive"=true
    WHERE o.status='ACTIVE' AND o."deletedAt" IS NULL AND o."billingEnforced"=true
      AND o."createdAt">=CURRENT_TIMESTAMP - INTERVAL '30 days'
      AND current_plan.code='ONBOARDING_PENDING' AND current_plan."isInternal"=true
      AND EXISTS (SELECT 1 FROM billing_audit_logs failure
        WHERE failure."organizationId"=o.id AND failure.action='TRIAL_ACTIVATION_UNAVAILABLE')
      AND NOT EXISTS (SELECT 1 FROM organization_subscriptions prior WHERE prior."organizationId"=o.id)
      AND NOT EXISTS (SELECT 1 FROM payment_transactions payment WHERE payment."organizationId"=o.id)
      AND NOT EXISTS (SELECT 1 FROM iravya_procurement_subscriptions legacy WHERE legacy."organizationId"=o.id)
    ORDER BY o.id,cr."verifiedAt" DESC,owner."createdAt" ASC
  LOOP
    subscription_id := gen_random_uuid()::text;
    INSERT INTO organization_subscriptions (
      id,"organizationId","billingCustomerId","planPriceId","trialCatalogEntryId","idempotencyKey",
      status,version,"currentPeriodStart","currentPeriodEnd","trialEndsAt","createdAt","updatedAt"
    ) VALUES (
      subscription_id,recovered.organization_id,recovered.billing_customer_id,NULL,trial_catalog_id,
      'release-basic-trial:' || recovered.registration_id,'TRIALING',1,CURRENT_TIMESTAMP,
      CURRENT_TIMESTAMP + INTERVAL '30 days',CURRENT_TIMESTAMP + INTERVAL '30 days',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP
    ) ON CONFLICT DO NOTHING;

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    UPDATE organizations
    SET "planId"=basic_plan_id,"updatedAt"=CURRENT_TIMESTAMP
    WHERE id=recovered.organization_id AND "planId"=recovered.onboarding_plan_id;
    GET DIAGNOSTICS changed_count = ROW_COUNT;
    IF changed_count <> 1 THEN
      RAISE EXCEPTION 'Could not assign the restored Basic trial to organization %', recovered.organization_id;
    END IF;

    INSERT INTO subscription_history (
      id,"subscriptionId","idempotencyKey","toStatus",source,reason,metadata,"occurredAt"
    ) VALUES (
      gen_random_uuid()::text,subscription_id,'trial-start:' || subscription_id,'TRIALING',
      'RELEASE_TRIAL_RECOVERY','Restored the included 30-day Basic trial after signup activation was blocked by obsolete runtime flags.',
      jsonb_build_object('planCode','BASIC','durationDays',30,'trialCatalogCode','BIDMI_BASIC_30D_NO_CARD',
        'trialCatalogVersion',1,'source','RELEASE_TRIAL_RECOVERY'),CURRENT_TIMESTAMP
    ) ON CONFLICT ("subscriptionId","idempotencyKey") DO NOTHING;

    INSERT INTO billing_audit_logs (
      id,"organizationId","actorUserId",action,"entityType","entityId",details,"occurredAt"
    ) VALUES (
      gen_random_uuid()::text,recovered.organization_id,recovered.owner_user_id,'BASIC_TRIAL_RECOVERED_ON_RELEASE',
      'OrganizationSubscription',subscription_id,
      jsonb_build_object('planCode','BASIC','durationDays',30,'trialCatalogCode','BIDMI_BASIC_30D_NO_CARD',
        'reason','Recent verified signup had a TRIAL_ACTIVATION_UNAVAILABLE record and no subscription or payment.'),CURRENT_TIMESTAMP
    );

    UPDATE notifications
    SET "bodyText"='Your BASIC trial is active for 30 days. It will not automatically convert to a paid plan.'
    WHERE "organizationId"=recovered.organization_id
      AND "dedupeKey"='customer-onboarding:' || recovered.organization_id || ':welcome';
  END LOOP;
END $$;
