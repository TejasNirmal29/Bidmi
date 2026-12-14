ALTER TABLE billing_subscription_replacements
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'PLAN_CHANGE';

ALTER TABLE billing_subscription_replacements
  ADD CONSTRAINT billing_subscription_replacements_kind_check
  CHECK (kind IN ('PLAN_CHANGE','RENEWAL'));
