import assert from "node:assert/strict";
import test from "node:test";
import { PlatformBillingListQuery, PlatformBillingReconciliationDto, PlatformBillingSubscriptionParams } from "./platform-billing.dto.mts";

test("platform billing list is bounded and accepts only known query fields", () => {
  assert.deepEqual(PlatformBillingListQuery.parse({}), { limit: 20, offset: 0 });
  assert.deepEqual(PlatformBillingListQuery.parse({ limit: "100", offset: "25", status: "PAST_DUE", search: " Acme " }), { limit: 100, offset: 25, status: "PAST_DUE", search: "Acme" });
  assert.throws(() => PlatformBillingListQuery.parse({ limit: "1000" }));
  assert.throws(() => PlatformBillingListQuery.parse({ organizationId: "other-tenant" }));
});

test("manual reconciliation requires a bounded reason and cannot select provider mode or product", () => {
  assert.deepEqual(PlatformBillingReconciliationDto.parse({ reason: "Review ambiguous test operation", limit: 40 }), { reason: "Review ambiguous test operation", limit: 40 });
  assert.throws(() => PlatformBillingReconciliationDto.parse({ reason: "short" }));
  assert.throws(() => PlatformBillingReconciliationDto.parse({ reason: "Review pending operation", product: "IRAVYA_PROCUREMENT", providerMode: "RAZORPAY_LIVE" }));
});

test("subscription detail route requires a UUID identifier", () => {
  assert.throws(() => PlatformBillingSubscriptionParams.parse({ subscriptionId: "sub_abc" }));
});
