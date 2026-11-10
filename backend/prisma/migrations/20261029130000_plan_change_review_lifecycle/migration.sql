ALTER TABLE "subscription_plan_change_requests"
  DROP CONSTRAINT "subscription_plan_change_requests_status_check";

ALTER TABLE "subscription_plan_change_requests"
  ADD CONSTRAINT "subscription_plan_change_requests_status_check"
  CHECK ("status" IN ('REQUESTED','APPROVED','REJECTED','WITHDRAWN','PROCESSING','COMPLETED','FAILED'));

DROP INDEX "subscription_plan_change_requests_one_open_per_org";
CREATE UNIQUE INDEX "subscription_plan_change_requests_one_open_per_org"
  ON "subscription_plan_change_requests"("organizationId")
  WHERE "status" IN ('REQUESTED','APPROVED','PROCESSING');
