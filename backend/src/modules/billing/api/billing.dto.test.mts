import assert from "node:assert/strict";
import { test } from "node:test";
import { BillingCheckoutOperationParams, BillingPaginationQuery, CheckoutVerificationDto } from "./billing.dto.mts";

test("checkout verification accepts only provider payment, subscription and signature fields", () => {
  assert.equal(CheckoutVerificationDto.safeParse({
    razorpay_payment_id: "pay_abc123",
    razorpay_subscription_id: "sub_def456",
    razorpay_signature: "a".repeat(64),
  }).success, true);
  assert.equal(CheckoutVerificationDto.safeParse({
    razorpay_payment_id: "pay_abc123",
    razorpay_subscription_id: "sub_def456",
    razorpay_signature: "a".repeat(64),
    organizationId: "foreign-org",
  }).success, false);
  assert.equal(CheckoutVerificationDto.safeParse({
    razorpay_payment_id: "pay_abc123",
    razorpay_subscription_id: "sub_def456",
    razorpay_signature: "not-a-signature",
  }).success, false);
});

test("billing pagination has bounded defaults and operation IDs are UUIDs", () => {
  assert.deepEqual(BillingPaginationQuery.parse({}), { limit: 20, offset: 0 });
  assert.equal(BillingPaginationQuery.safeParse({ limit: "101", offset: "0" }).success, false);
  assert.equal(BillingPaginationQuery.safeParse({ limit: "10", offset: "-1" }).success, false);
  assert.equal(BillingCheckoutOperationParams.safeParse({ operationId: "00000000-0000-4000-8000-000000000001" }).success, true);
  assert.equal(BillingCheckoutOperationParams.safeParse({ operationId: "not-an-id" }).success, false);
});
