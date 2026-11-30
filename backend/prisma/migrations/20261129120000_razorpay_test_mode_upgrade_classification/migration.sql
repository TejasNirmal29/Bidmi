BEGIN;

-- Keep local adapter-mock records distinct from operations that used the
-- bounded external Razorpay Test Mode provider. Existing rows retain their
-- historical executionClass and are not silently reclassified.
ALTER TABLE billing_upgrade_synthetic_quotes DROP CONSTRAINT "billing_upgrade_synthetic_quotes_executionClass_check";
ALTER TABLE billing_upgrade_synthetic_quotes ADD CONSTRAINT "billing_upgrade_synthetic_quotes_executionClass_check"
  CHECK ("executionClass" IN ('SYNTHETIC_ONLY','RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE'));

ALTER TABLE billing_upgrade_synthetic_operations DROP CONSTRAINT "billing_upgrade_synthetic_operations_executionClass_check";
ALTER TABLE billing_upgrade_synthetic_operations ADD CONSTRAINT "billing_upgrade_synthetic_operations_executionClass_check"
  CHECK ("executionClass" IN ('SYNTHETIC_ONLY','RAZORPAY_ADAPTER_MOCK','RAZORPAY_TEST_MODE'));

COMMIT;
