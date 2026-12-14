BEGIN;

ALTER TABLE billing_upgrade_synthetic_provider_steps
  DROP CONSTRAINT billing_upgrade_synthetic_provider_steps_step_check;
ALTER TABLE billing_upgrade_synthetic_provider_steps
  ADD CONSTRAINT billing_upgrade_synthetic_provider_steps_step_check
  CHECK (step IN ('REPLACEMENT_CREATE','REPLACEMENT_CANCELLATION','MANDATE_AUTHORIZATION','COLLECTION',
    'SOURCE_CANCELLATION','DIFFERENTIAL_ORDER_CREATE','DIFFERENTIAL_PAYMENT_VERIFY'));

COMMIT;
